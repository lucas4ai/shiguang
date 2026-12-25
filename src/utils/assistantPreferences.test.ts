import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ASSISTANT_PREFERENCES_META_KEY,
  buildPreferenceContext,
  clusterPreferenceCandidates,
  collectDistillFeedbackLogs,
  countDistillableFeedback,
  loadAssistedPreferences,
  saveAssistedPreferences,
  withPreferenceBlock,
  type PreferenceMetaRepository,
} from './assistantPreferences';
import { ASSISTED_PREFERENCES_META_KEY, type AiDebugLog, type AssistedPreference } from '@shiguang/core';

const NOW = '2026-06-01T00:00:00.000Z';

function makeLog(overrides: Partial<AiDebugLog> = {}): AiDebugLog {
  return {
    log_id: 'log_1',
    created_at: '2026-01-01T10:00:00.000Z',
    mode: 'triage',
    scope_kind: 'home',
    input_text: '明天下午三点和张博士开会',
    ...overrides,
  };
}

function makePref(overrides: Partial<AssistedPreference> = {}): AssistedPreference {
  return {
    id: 'pref_1',
    kind: 'naming',
    text: '笔记标题不要自动加日期前缀',
    evidence_log_ids: ['log_1'],
    confidence: 2,
    enabled: true,
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  };
}

/** 内存版 meta 仓储（IndexedDB / HTTP 仓储都只需这两个方法）。 */
function fakeRepo(initial: Record<string, unknown> = {}): PreferenceMetaRepository & {
  store: Map<string, unknown>;
} {
  const store = new Map(Object.entries(initial));
  return {
    store,
    getMeta: async <T,>(key: string) => (store.has(key) ? (store.get(key) as T) : null),
    setMeta: async (key: string, value: unknown) => {
      store.set(key, value);
    },
  };
}

test('meta key 与 core 保持一致（复用 /api/repo/meta/:key，不新增 store）', () => {
  assert.equal(ASSISTANT_PREFERENCES_META_KEY, 'assistant_preferences');
  assert.equal(ASSISTANT_PREFERENCES_META_KEY, ASSISTED_PREFERENCES_META_KEY);
});

test('loadAssistedPreferences：读 meta 并清洗，读失败 / 脏值按「没有偏好」处理', async () => {
  const repo = fakeRepo({ [ASSISTANT_PREFERENCES_META_KEY]: [makePref()] });
  const loaded = await loadAssistedPreferences(repo);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].text, '笔记标题不要自动加日期前缀');

  const dirty = fakeRepo({
    [ASSISTANT_PREFERENCES_META_KEY]: [{ kind: 'bogus', text: 'x' }, 'nope', makePref()],
  });
  assert.equal((await loadAssistedPreferences(dirty)).length, 1);

  assert.deepEqual(await loadAssistedPreferences(fakeRepo()), []);

  const broken: PreferenceMetaRepository = {
    getMeta: async () => {
      throw new Error('meta 读失败');
    },
    setMeta: async () => undefined,
  };
  assert.deepEqual(await loadAssistedPreferences(broken), []);
});

test('saveAssistedPreferences：写入 meta `assistant_preferences` 原样快照', async () => {
  const repo = fakeRepo();
  const prefs = [makePref(), makePref({ id: 'pref_2', text: '回答尽量短句' })];
  await saveAssistedPreferences(repo, prefs);
  const written = repo.store.get(ASSISTANT_PREFERENCES_META_KEY) as AssistedPreference[];
  assert.equal(written.length, 2);
  assert.deepEqual(
    written.map((pref) => pref.id),
    ['pref_1', 'pref_2']
  );
  // 写的是副本：调用方后续改数组不会污染已写入的值。
  prefs[0].text = '改过';
  assert.equal(written[0].text, '笔记标题不要自动加日期前缀');
});

test('buildPreferenceContext：只取启用条目，返回注入 id 与截断 id', () => {
  const empty = buildPreferenceContext([]);
  assert.equal(empty.block, '');
  assert.deepEqual(empty.ids, []);

  const disabledOnly = buildPreferenceContext([makePref({ enabled: false })]);
  assert.equal(disabledOnly.block, '');
  assert.deepEqual(disabledOnly.ids, []);

  const context = buildPreferenceContext([
    makePref({ id: 'p_low', kind: 'format', text: `低 ${'甲'.repeat(95)}`, confidence: 1 }),
    makePref({ id: 'p_high', kind: 'format', text: `高 ${'乙'.repeat(95)}`, confidence: 3 }),
    makePref({ id: 'p_off', enabled: false }),
  ]);
  assert.ok(context.block.startsWith('【偏好】'));
  assert.deepEqual(context.ids, ['p_high', 'p_low'].filter((id) => context.ids.includes(id)));
  assert.ok(context.ids.includes('p_high'));
  assert.ok(!context.ids.includes('p_off'));
  assert.ok(context.ids.length + context.skippedIds.length === 2);
});

test('withPreferenceBlock：无偏好块时原样返回，有偏好块时追加换行', () => {
  assert.equal(withPreferenceBlock('【默认范围】…', ''), '【默认范围】…');
  assert.equal(withPreferenceBlock('', ''), '');
  assert.equal(withPreferenceBlock('', '【偏好】\n- 回答短句'), '【偏好】\n- 回答短句');
  assert.equal(
    withPreferenceBlock('【默认范围】…', '【偏好】\n- 回答短句'),
    '【默认范围】…\n【偏好】\n- 回答短句'
  );
});

test('collectDistillFeedbackLogs：只取 👎/🤔 且带说明的日志，且不传对象全文', () => {
  const logs: AiDebugLog[] = [
    makeLog({ log_id: 'log_ok', feedback: { verdict: 'ok', note: '很好' } }),
    makeLog({ log_id: 'log_nonote', feedback: { verdict: 'wrong' } }),
    makeLog({
      log_id: 'log_a',
      scope_label: '笔记 · 周会纪要',
      feedback: { verdict: 'wrong', note: '标题多余' },
      request: { path: '/api/ai/triage', payload_chars: 1234 },
      response: { answer: '已创建', steps: ['创建 note'], corrections: ['拒绝 paid_at'], error: '超时' },
      result: { summary: '新建 1 条', created_ids: ['obj_1'] },
    }),
  ];
  const collected = collectDistillFeedbackLogs(logs);
  assert.deepEqual(
    collected.map((item) => item.log_id),
    ['log_a']
  );
  const entry = collected[0];
  assert.equal(entry.feedback.verdict, 'wrong');
  assert.equal(entry.feedback.note, '标题多余');
  assert.equal(entry.scope_label, '笔记 · 周会纪要');
  assert.equal(entry.request?.path, '/api/ai/triage');
  assert.equal(entry.response?.answer, '已创建');
  assert.deepEqual(entry.response?.steps, ['创建 note']);
  assert.deepEqual(entry.response?.corrections, ['拒绝 paid_at']);
  assert.equal(entry.response?.error, '超时');
  assert.equal(entry.result?.summary, '新建 1 条');
  // 对象全文 / 创建 id 不上传。
  const serialized = JSON.stringify(collected);
  assert.ok(!serialized.includes('payload_chars'));
  assert.ok(!serialized.includes('obj_1'));
  assert.equal(countDistillableFeedback(logs), 1);
  assert.equal(countDistillableFeedback([]), 0);
});

test('clusterPreferenceCandidates：离线兜底聚类，不调模型、候选需用户采纳', () => {
  const logs: AiDebugLog[] = [
    makeLog({ log_id: 'log_a', feedback: { verdict: 'wrong', note: '提醒时间设错了，应该提前一天' } }),
    makeLog({ log_id: 'log_b', feedback: { verdict: 'unsure', note: '提醒时间设错了，应该提前一天' } }),
  ];
  const outcome = clusterPreferenceCandidates(logs);
  assert.equal(outcome.source, 'offline');
  assert.equal(outcome.considered, 2);
  assert.equal(outcome.rejected, 0);
  assert.equal(outcome.candidates.length, 1);
  assert.equal(outcome.candidates[0].kind, 'timing');
  assert.deepEqual(outcome.candidates[0].evidence_log_ids.sort(), ['log_a', 'log_b']);

  const empty = clusterPreferenceCandidates([]);
  assert.deepEqual(empty.candidates, []);
  assert.equal(empty.considered, 0);
});
