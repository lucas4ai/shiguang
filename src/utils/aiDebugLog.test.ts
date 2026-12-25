import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_DEBUG_LOGS_DEFAULT_ENABLED,
  AI_DEBUG_LOGS_LOCAL_KEY,
  REJECT_AUTO_NOTE,
  createDebugLogRecorder,
  describeDebugScope,
  describeFeedbackBadge,
  readDebugLogsEnabled,
  summarizeDebugInput,
  writeDebugLogsEnabledLocal,
} from './aiDebugLog';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';

function makeNote(overrides: Partial<ShiguangObject> = {}): ShiguangObject {
  return {
    object_id: 'obj_note_1',
    spec_urn: SPEC_URNS.NOTE,
    schema_version: '1.3.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: '周会纪要', content: '正文' },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function fakeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => (data.has(key) ? (data.get(key) as string) : null),
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

test('开关：默认开，1/0 覆盖默认，异常回退默认', () => {
  assert.equal(AI_DEBUG_LOGS_DEFAULT_ENABLED, true);
  assert.equal(readDebugLogsEnabled(fakeStorage()), true);
  assert.equal(readDebugLogsEnabled(fakeStorage({ [AI_DEBUG_LOGS_LOCAL_KEY]: '0' })), false);
  assert.equal(readDebugLogsEnabled(fakeStorage({ [AI_DEBUG_LOGS_LOCAL_KEY]: '1' })), true);
  // 脏值不当作关闭
  assert.equal(readDebugLogsEnabled(fakeStorage({ [AI_DEBUG_LOGS_LOCAL_KEY]: 'yes' })), true);
  const broken = {
    getItem: () => {
      throw new Error('blocked');
    },
  };
  assert.equal(readDebugLogsEnabled(broken as unknown as Storage), true);
  assert.equal(readDebugLogsEnabled(null), true);
});

test('开关持久化：写 1/0，写入失败不抛', () => {
  const store = fakeStorage();
  writeDebugLogsEnabledLocal(false, store);
  assert.equal(store.data.get(AI_DEBUG_LOGS_LOCAL_KEY), '0');
  writeDebugLogsEnabledLocal(true, store);
  assert.equal(store.data.get(AI_DEBUG_LOGS_LOCAL_KEY), '1');
  const broken = {
    setItem: () => {
      throw new Error('quota');
    },
  };
  assert.doesNotThrow(() => writeDebugLogsEnabledLocal(true, broken as unknown as Storage));
});

test('describeDebugScope：home/type/object/search 的标签与字段', () => {
  assert.deepEqual(describeDebugScope({ kind: 'search' }), {
    scope_kind: 'search',
    scope_label: '检索',
  });
  assert.deepEqual(describeDebugScope({ kind: 'home', selectedSpecUrns: [] }), {
    scope_kind: 'home',
    scope_label: '首页 · 全部类型',
  });
  const homeScoped = describeDebugScope({ kind: 'home', selectedSpecUrns: [SPEC_URNS.NOTE] });
  assert.equal(homeScoped.scope_kind, 'home');
  assert.ok((homeScoped.scope_label ?? '').includes('笔记'));

  const typeScope = describeDebugScope({ kind: 'type', specUrn: SPEC_URNS.TODO });
  assert.equal(typeScope.scope_kind, 'type');
  assert.equal(typeScope.spec_urn, SPEC_URNS.TODO);
  assert.ok((typeScope.scope_label ?? '').length > 0);

  const note = makeNote();
  const objectScope = describeDebugScope({
    kind: 'object',
    specUrn: SPEC_URNS.NOTE,
    objectId: note.object_id,
    target: note,
  });
  assert.equal(objectScope.scope_kind, 'object');
  assert.equal(objectScope.object_id, 'obj_note_1');
  assert.equal(objectScope.spec_urn, SPEC_URNS.NOTE);
  assert.ok((objectScope.scope_label ?? '').includes('周会纪要'));

  // target 缺省时仍能给出 scope_kind，不炸
  const bare = describeDebugScope({ kind: 'object' });
  assert.equal(bare.scope_kind, 'object');
  assert.equal(bare.object_id, undefined);
});

test('summarizeDebugInput：空输入与长输入截断', () => {
  assert.equal(summarizeDebugInput({ input_text: '   ' }), '（空输入）');
  assert.equal(summarizeDebugInput({ input_text: '明天三点开会' }), '明天三点开会');
  const summary = summarizeDebugInput({ input_text: 'x'.repeat(200) });
  assert.equal(Array.from(summary).length, 60);
  assert.ok(summary.endsWith('…'));
});

test('describeFeedbackBadge：三态 / 仅说明 / 无反馈', () => {
  assert.equal(describeFeedbackBadge(undefined), null);
  assert.deepEqual(describeFeedbackBadge({}), null);
  assert.deepEqual(describeFeedbackBadge({ verdict: 'ok' }), { text: '👍 还行', tone: 'ok' });
  assert.deepEqual(describeFeedbackBadge({ verdict: 'wrong' }), { text: '👎 不对', tone: 'wrong' });
  assert.deepEqual(describeFeedbackBadge({ verdict: 'unsure' }), {
    text: '🤔 不确定',
    tone: 'unsure',
  });
  assert.deepEqual(describeFeedbackBadge({ note: '应该关联到另一篇笔记' }), {
    text: '📝 有说明',
    tone: 'note',
  });
});

test('recorder：关闭时不产生任何日志（开关关后不写）', () => {
  const recorder = createDebugLogRecorder({
    enabled: false,
    logId: 'log_off',
    mode: 'triage',
    scope: { scope_kind: 'home', scope_label: '首页 · 全部类型' },
    inputText: '明天三点开会',
  });
  recorder.noteRequest('/api/ai/triage', { text: 'x' });
  recorder.noteResponse({ answer: '好的', provider: 'google', model: 'gemini' });
  recorder.noteStep('create todo');
  recorder.noteCorrection('item#1 dropped');
  recorder.noteResult({ createdIds: ['obj_a'] });
  recorder.noteError(new Error('boom'));
  assert.equal(recorder.enabled, false);
  assert.equal(recorder.finish(), null);
});

test('recorder：成功路径记录输入/请求/response/steps/result', () => {
  let clockMs = 1_000;
  const recorder = createDebugLogRecorder({
    enabled: true,
    logId: 'log_on',
    mode: 'agent',
    scope: { scope_kind: 'type', scope_label: '笔记', spec_urn: SPEC_URNS.NOTE },
    inputText: '把周会纪要整理成待办',
    attachments: 0,
    candidateIds: ['obj_a', 'obj_b'],
    userNote: '我发现它没关联笔记',
    now: () => clockMs,
  });
  recorder.noteRequest('/api/ai/agent', { text: '把周会纪要整理成待办' }, 1_000);
  clockMs = 1_320;
  recorder.noteResponse({ provider: 'google', model: 'gemini-2.5', answer: '  已整理  ' });
  recorder.noteStep('create todo "整理纪要"');
  recorder.noteStep('  ');
  recorder.notePreferenceIds(['pref_a', 'pref_a', ' ', 'pref_b']);
  recorder.noteCorrection('item#1 object_id=obj_z not in candidates → created instead');
  recorder.noteResult({ createdIds: ['obj_todo_1'], updatedIds: ['obj_todo_1', 'obj_note_1'], summary: '新建 1 条' });
  const log = recorder.finish();

  assert.ok(log);
  assert.equal(log!.log_id, 'log_on');
  assert.equal(log!.mode, 'agent');
  assert.equal(log!.scope_kind, 'type');
  assert.equal(log!.scope_label, '笔记');
  assert.equal(log!.input_text, '把周会纪要整理成待办');
  assert.equal(log!.created_at, new Date(1_000).toISOString());
  assert.equal(log!.request?.path, '/api/ai/agent');
  assert.ok((log!.request?.payload_chars ?? 0) > 0);
  assert.equal(log!.response?.latency_ms, 320);
  assert.equal(log!.response?.answer, '已整理');
  assert.deepEqual(log!.response?.steps, ['create todo "整理纪要"']);
  assert.equal(log!.response?.corrections?.length, 1);
  assert.deepEqual(log!.context?.candidates, ['obj_a', 'obj_b']);
  assert.equal(log!.context?.spec_urn, SPEC_URNS.NOTE);
  // ADR-014：实际注入的偏好 id 去重记录（便于追溯影响来源）。
  assert.deepEqual(log!.context?.preference_ids, ['pref_a', 'pref_b']);
  // created 优先，updated 不重复记同一个对象
  assert.deepEqual(log!.result?.created_ids, ['obj_todo_1']);
  assert.deepEqual(log!.result?.updated_ids, ['obj_note_1']);
  assert.equal(log!.result?.summary, '新建 1 条');
  assert.equal(log!.user_note_at_creation, '我发现它没关联笔记');
  assert.equal(log!.feedback, undefined);
});

test('recorder：失败路径只带 error，模式可切换（agent 回退 triage）', () => {
  const recorder = createDebugLogRecorder({
    enabled: true,
    logId: 'log_fail',
    mode: 'agent',
    scope: { scope_kind: 'home', scope_label: '首页 · 全部类型' },
    inputText: '复合指令',
  });
  recorder.setMode('triage');
  recorder.noteRequest('/api/ai/triage', { text: '复合指令' }, 0);
  recorder.noteError(new Error('HTTP 502'));
  const log = recorder.finish();
  assert.equal(log?.mode, 'triage');
  assert.equal(log?.response?.error, 'HTTP 502');
  assert.equal(log?.response?.steps, undefined);
  assert.equal(log?.result, undefined);
  // 记录器不写库：finish 多次结果一致（调用方只 put 一次）
  const again = recorder.finish();
  assert.equal(again?.log_id, 'log_fail');
});

test('recorder：finish 可带反馈；拒绝撤销自动记 wrong 且不覆盖已有 note', () => {
  const recorder = createDebugLogRecorder({
    enabled: true,
    logId: 'log_reject',
    mode: 'triage',
    scope: { scope_kind: 'home', scope_label: '首页 · 全部类型' },
    inputText: '明天三点开会',
  });
  recorder.noteResponse({ answer: '已创建日程' });
  const log = recorder.finish({
    feedback: { verdict: 'wrong', note: REJECT_AUTO_NOTE, updated_at: '2026-01-01T00:00:00.000Z' },
  });
  assert.equal(log?.feedback?.verdict, 'wrong');
  assert.equal(log?.feedback?.note, REJECT_AUTO_NOTE);
});
