import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyFeedbackToLog,
  buildAiDebugLog,
  buildAiDebugLogExport,
  filterAiDebugLogs,
  foldLine,
  mergeFeedback,
  normalizeFeedback,
  sortAiDebugLogs,
  summarizeAiDebugLog,
  summarizeDebugLogStats,
  toCorrectionList,
  toStepList,
  truncateText,
} from './ai-debug-log';
import { AI_DEBUG_LOG_LIMITS, type AiDebugLog } from './types';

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

test('truncateText：截断保留省略号，不切断代理对', () => {
  assert.equal(truncateText('  你好  ', 10), '你好');
  assert.equal(truncateText('', 10), undefined);
  assert.equal(truncateText(undefined, 10), undefined);
  assert.equal(truncateText(123, 10), undefined);
  const long = 'a'.repeat(20);
  const cut = truncateText(long, 10);
  assert.equal(cut, `${'a'.repeat(9)}…`);
  assert.equal(Array.from(cut ?? '').length, 10);
  // 每个 emoji 占两个 UTF-16 code unit，按码点截断不会切出半个星号。
  const emoji = '😀'.repeat(5);
  const emojiCut = truncateText(emoji, 3);
  assert.equal(Array.from(emojiCut ?? '').length, 3);
  assert.ok(!(emojiCut ?? '').includes('\uFFFD'));
});

test('foldLine / toStepList / toCorrectionList：摘要化 + 上限', () => {
  assert.equal(foldLine('  多个   空格\n换行  '), '多个 空格 换行');
  assert.equal(foldLine('   '), undefined);
  assert.deepEqual(toStepList(['第一步\n细节', '  ', 42, '第二步']), ['第一步 细节', '第二步']);
  assert.equal(toStepList([]), undefined);
  const many = Array.from({ length: AI_DEBUG_LOG_LIMITS.steps + 5 }, (_, i) => `step ${i}`);
  assert.equal(toStepList(many)?.length, AI_DEBUG_LOG_LIMITS.steps);
  assert.deepEqual(toCorrectionList(['object_id 不在候选里']), ['object_id 不在候选里']);
  assert.equal(toCorrectionList(undefined), undefined);
});

test('buildAiDebugLog：截断输入/answer、摘要化 steps、丢弃空集合', () => {
  const log = buildAiDebugLog({
    logId: 'log_build',
    mode: 'agent',
    scopeKind: 'type',
    scopeLabel: '笔记',
    inputText: 'x'.repeat(AI_DEBUG_LOG_LIMITS.inputText + 100),
    createdAt: '2026-01-02T00:00:00.000Z',
    attachments: 2,
    context: {
      candidates: ['obj_a', 'obj_a', 'obj_b'],
      spec_urn: 'urn:shiguang:object:note:1',
      preference_ids: ['pref_1', 'pref_1', ' ', 'pref_2'],
    },
    request: { path: '/api/ai/agent', payload_chars: 1234.7 },
    response: {
      provider: 'google',
      model: 'gemini-x',
      latency_ms: 987.6,
      answer: 'y'.repeat(AI_DEBUG_LOG_LIMITS.answer + 50),
      steps: ['create todo "买菜"', '   '],
      corrections: ['item#1 object_id=obj_z not in candidates → created instead'],
    },
    result: { created_ids: ['obj_a'], updated_ids: [], summary: '新建 1 条' },
  });
  assert.equal(log.log_id, 'log_build');
  assert.equal(log.created_at, '2026-01-02T00:00:00.000Z');
  assert.equal(log.mode, 'agent');
  assert.equal(log.scope_kind, 'type');
  assert.equal(log.scope_label, '笔记');
  assert.equal(Array.from(log.input_text).length, AI_DEBUG_LOG_LIMITS.inputText);
  assert.equal(log.attachments, 2);
  assert.deepEqual(log.context?.candidates, ['obj_a', 'obj_b']);
  assert.equal(log.context?.object_id, undefined);
  // ADR-014：实际注入的偏好 id 去重保存，便于追溯「哪条偏好影响了这次回答」。
  assert.deepEqual(log.context?.preference_ids, ['pref_1', 'pref_2']);
  assert.equal(log.request?.payload_chars, 1235);
  assert.equal(Array.from(log.response?.answer ?? '').length, AI_DEBUG_LOG_LIMITS.answer);
  assert.deepEqual(log.response?.steps, ['create todo "买菜"']);
  assert.equal(log.response?.latency_ms, 988);
  assert.deepEqual(log.result?.created_ids, ['obj_a']);
  // 空 updated_ids 被丢弃（缺省 = 没更新过，比空数组更省字节）
  assert.equal(log.result?.updated_ids, undefined);
  assert.equal(log.feedback, undefined);
});

test('buildAiDebugLog：失败路径只记 error，不写空 response', () => {
  const log = buildAiDebugLog({
    logId: 'log_err',
    mode: 'triage',
    scopeKind: 'none',
    inputText: '   ',
    response: { error: 'HTTP 502' },
  });
  assert.equal(log.input_text, '');
  assert.equal(log.response?.error, 'HTTP 502');
  assert.equal(log.response?.answer, undefined);
  assert.equal(log.context, undefined);
  assert.equal(log.scope_label, undefined);
  // 未显式传 createdAt 时补当前时间（ISO8601）
  assert.ok(!Number.isNaN(Date.parse(log.created_at)));
});

test('mergeFeedback：三态 / note 编辑即存，空则整块删除', () => {
  const fixedNow = '2026-01-03T00:00:00.000Z';
  const first = mergeFeedback(undefined, { verdict: 'wrong', note: '应该关联到另一篇笔记' }, fixedNow);
  assert.equal(first?.verdict, 'wrong');
  assert.equal(first?.note, '应该关联到另一篇笔记');
  assert.equal(first?.updated_at, fixedNow);

  // 只改 verdict：note 保留
  const second = mergeFeedback(first, { verdict: 'ok' }, '2026-01-04T00:00:00.000Z');
  assert.equal(second?.verdict, 'ok');
  assert.equal(second?.note, '应该关联到另一篇笔记');
  assert.equal(second?.updated_at, '2026-01-04T00:00:00.000Z');

  // note 传空串 = 用户主动清空
  const third = mergeFeedback(second, { note: '' }, fixedNow);
  assert.equal(third?.note, undefined);
  assert.equal(third?.verdict, 'ok');

  // 全清 → 反馈整块消失
  const fourth = mergeFeedback(third, { verdict: undefined, note: undefined }, fixedNow);
  assert.equal(fourth, undefined);
});

test('normalizeFeedback：非法 verdict 被丢弃，note 截断', () => {
  assert.equal(normalizeFeedback(undefined), undefined);
  const bad = normalizeFeedback({ verdict: 'bad' as never, note: '' }, '2026-01-05T00:00:00.000Z');
  assert.equal(bad, undefined);
  const ok = normalizeFeedback(
    { verdict: 'unsure', note: 'n'.repeat(AI_DEBUG_LOG_LIMITS.note + 20) },
    '2026-01-05T00:00:00.000Z'
  );
  assert.equal(ok?.verdict, 'unsure');
  assert.equal(Array.from(ok?.note ?? '').length, AI_DEBUG_LOG_LIMITS.note);
  assert.equal(ok?.updated_at, '2026-01-05T00:00:00.000Z');
});

test('applyFeedbackToLog：不改原对象，verdict/note 落到 feedback 上', () => {
  const original = makeLog();
  const updated = applyFeedbackToLog(original, { verdict: 'wrong' }, '2026-01-06T00:00:00.000Z');
  assert.equal(original.feedback, undefined);
  assert.equal(updated.feedback?.verdict, 'wrong');
  assert.equal(updated.log_id, original.log_id);
  const cleared = applyFeedbackToLog(updated, { verdict: undefined }, '2026-01-07T00:00:00.000Z');
  assert.equal(cleared.feedback, undefined);
});

test('sortAiDebugLogs：created_at 倒序，同刻按 id 稳定', () => {
  const logs = [
    makeLog({ log_id: 'a', created_at: '2026-01-01T00:00:00.000Z' }),
    makeLog({ log_id: 'c', created_at: '2026-01-03T00:00:00.000Z' }),
    makeLog({ log_id: 'b', created_at: '2026-01-02T00:00:00.000Z' }),
    makeLog({ log_id: 'b2', created_at: '2026-01-02T00:00:00.000Z' }),
  ];
  assert.deepEqual(
    sortAiDebugLogs(logs).map((log) => log.log_id),
    ['c', 'b2', 'b', 'a']
  );
  // 入参不被排序修改
  assert.equal(logs[0].log_id, 'a');
});

test('filterAiDebugLogs：按反馈 / 模式 / 时间筛选', () => {
  const logs = [
    makeLog({ log_id: 'l1', created_at: '2026-01-01T00:00:00.000Z' }),
    makeLog({
      log_id: 'l2',
      created_at: '2026-01-02T00:00:00.000Z',
      mode: 'agent',
      feedback: { verdict: 'wrong', note: '应该新建笔记' },
    }),
    makeLog({
      log_id: 'l3',
      created_at: '2026-01-03T00:00:00.000Z',
      mode: 'agent',
      feedback: { verdict: 'ok' },
    }),
    makeLog({ log_id: 'l4', created_at: '2026-01-04T00:00:00.000Z', feedback: { note: '只是备注' } }),
  ];
  assert.equal(filterAiDebugLogs(logs).length, 4);
  assert.deepEqual(
    filterAiDebugLogs(logs, { feedback: 'with-feedback' }).map((l) => l.log_id),
    ['l2', 'l3', 'l4']
  );
  assert.deepEqual(
    filterAiDebugLogs(logs, { feedback: 'wrong' }).map((l) => l.log_id),
    ['l2']
  );
  assert.deepEqual(
    filterAiDebugLogs(logs, { mode: 'agent' }).map((l) => l.log_id),
    ['l2', 'l3']
  );
  assert.deepEqual(
    filterAiDebugLogs(logs, { since: '2026-01-03T00:00:00.000Z' }).map((l) => l.log_id),
    ['l3', 'l4']
  );
});

test('summarizeAiDebugLog：新建/更新/answer/步骤/纠正/错误', () => {
  assert.equal(
    summarizeAiDebugLog(
      makeLog({ result: { created_ids: ['a', 'b'], updated_ids: ['c'], summary: '不显示' } })
    ),
    '新建 2 条 · 更新 1 条'
  );
  assert.equal(
    summarizeAiDebugLog(makeLog({ response: { answer: '北京明天有雨。' } })),
    '回答 北京明天有雨。'
  );
  assert.equal(
    summarizeAiDebugLog(makeLog({ response: { steps: ['s1', 's2'] } })),
    '2 个步骤'
  );
  assert.equal(
    summarizeAiDebugLog(makeLog({ response: { corrections: ['拒绝一处'] } })),
    '1 处纠正'
  );
  assert.equal(summarizeAiDebugLog(makeLog({ response: { error: 'HTTP 500' } })), '错误：HTTP 500');
  assert.equal(summarizeAiDebugLog(makeLog()), '未产生变更');
  // 长 answer 在列表里截到 24 个码点 + 省略号
  const longAnswer = summarizeAiDebugLog(makeLog({ response: { answer: 'z'.repeat(40) } }));
  assert.equal(longAnswer, `回答 ${'z'.repeat(24)}…`);
});

test('summarizeDebugLogStats：统计条数 / 有反馈 / 不对', () => {
  const stats = summarizeDebugLogStats([
    makeLog({ log_id: 'a' }),
    makeLog({ log_id: 'b', feedback: { verdict: 'wrong' } }),
    makeLog({ log_id: 'c', feedback: { note: '只有说明' } }),
  ]);
  assert.deepEqual(stats, { total: 3, withFeedback: 2, wrong: 1 });
  assert.deepEqual(summarizeDebugLogStats([]), { total: 0, withFeedback: 0, wrong: 0 });
});

test('buildAiDebugLogExport：含 schema 版本 / 字段说明 / 倒序日志', () => {
  const bundle = buildAiDebugLogExport(
    [
      makeLog({ log_id: 'old', created_at: '2026-01-01T00:00:00.000Z' }),
      makeLog({ log_id: 'new', created_at: '2026-02-01T00:00:00.000Z' }),
    ],
    { exportedAt: '2026-03-01T00:00:00.000Z', appVersion: '0.0.1' }
  );
  assert.equal(bundle.format, 'shiguang-ai-debug-log-v1');
  assert.equal(bundle.exported_at, '2026-03-01T00:00:00.000Z');
  assert.equal(bundle.app_version, '0.0.1');
  assert.equal(bundle.schema.store, 'ai_debug_logs');
  assert.ok(bundle.schema.fields.input_text.includes('截断'));
  assert.ok(bundle.schema.fields['feedback.verdict'].includes('wrong'));
  assert.equal(bundle.schema.verdicts.wrong, '不对');
  assert.deepEqual(bundle.schema.limits, AI_DEBUG_LOG_LIMITS);
  assert.deepEqual(
    bundle.logs.map((log) => log.log_id),
    ['new', 'old']
  );
});
