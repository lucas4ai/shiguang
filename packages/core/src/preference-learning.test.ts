import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ASSISTED_PREFERENCE_LIMITS,
  adoptPreferences,
  buildPreferencePromptBlock,
  confidenceForEvidence,
  describePreferenceEvidence,
  foldPreferenceText,
  groupFeedbackByPattern,
  isAssistedPreferenceKind,
  mergePreferences,
  preferenceTextKey,
  removePreference,
  sanitizeAssistedPreferences,
  sanitizePreferenceCandidates,
  selectPreferencesForPrompt,
  setPreferenceEnabled,
  summarizePreferences,
  updatePreferenceText,
  validateCandidatePreference,
  type AssistedPreference,
} from './preference-learning';
import type { AiDebugLog } from './types';

const NOW = '2026-06-01T00:00:00.000Z';
const charCount = (value: string) => Array.from(value).length;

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

test('foldPreferenceText / preferenceTextKey：折叠空白、大小写无关去重键', () => {
  assert.equal(foldPreferenceText('  标题   不要加\n日期  '), '标题 不要加 日期');
  assert.equal(foldPreferenceText('   '), undefined);
  assert.equal(foldPreferenceText(42), undefined);
  assert.equal(preferenceTextKey('Due  Time'), preferenceTextKey('due time'));
});

test('confidenceForEvidence / isAssistedPreferenceKind：类型与置信度边界', () => {
  assert.equal(confidenceForEvidence(1), 1);
  assert.equal(confidenceForEvidence(2), 2);
  assert.equal(confidenceForEvidence(3), 2);
  assert.equal(confidenceForEvidence(4), 3);
  assert.equal(isAssistedPreferenceKind('naming'), true);
  assert.equal(isAssistedPreferenceKind('rgother'), false);
  assert.equal(isAssistedPreferenceKind(undefined), false);
});

test('validateCandidatePreference：形状清洗拒绝空文本 / 超长 / 未知 kind / 证据为空', () => {
  assert.deepEqual(validateCandidatePreference(null), { ok: false, reason: 'shape' });
  assert.deepEqual(validateCandidatePreference('x'), { ok: false, reason: 'shape' });
  assert.deepEqual(validateCandidatePreference({ kind: 'unknown', text: 'a', evidence_log_ids: ['l'] }), {
    ok: false,
    reason: 'kind',
  });
  assert.deepEqual(validateCandidatePreference({ kind: 'tone', text: '   ', evidence_log_ids: ['l'] }), {
    ok: false,
    reason: 'text',
  });
  assert.deepEqual(
    validateCandidatePreference({
      kind: 'tone',
      text: 'a'.repeat(ASSISTED_PREFERENCE_LIMITS.text + 1),
      evidence_log_ids: ['l'],
    }),
    { ok: false, reason: 'length' }
  );
  assert.deepEqual(validateCandidatePreference({ kind: 'tone', text: '短句更好', evidence_log_ids: [] }), {
    ok: false,
    reason: 'evidence',
  });
  // 正好 120 字可以过（上限含等号）。
  const ok = validateCandidatePreference({
    kind: 'tone',
    text: 'a'.repeat(ASSISTED_PREFERENCE_LIMITS.text),
    evidence_log_ids: ['l1', 'l1', ' ', 'l2'],
  });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.deepEqual(ok.candidate.evidence_log_ids, ['l1', 'l2']);
});

test('validateCandidatePreference：evidence 白名单与重复文本', () => {
  assert.deepEqual(
    validateCandidatePreference(
      { kind: 'timing', text: '提醒提前 30 分钟', evidence_log_ids: ['log_real', 'log_ghost'] },
      { allowedLogIds: ['log_real'] }
    ),
    { ok: false, reason: 'not_allowed' }
  );
  assert.deepEqual(
    validateCandidatePreference(
      { kind: 'timing', text: '提醒提前 30 分钟', evidence_log_ids: ['log_real'] },
      { existingTexts: ['提醒提前   30 分钟'] }
    ),
    { ok: false, reason: 'duplicate' }
  );
  const ok = validateCandidatePreference(
    { kind: 'timing', text: '提醒提前 30 分钟', evidence_log_ids: ['log_real'] },
    { allowedLogIds: ['log_real'] }
  );
  assert.equal(ok.ok, true);
});

test('sanitizePreferenceCandidates：批内去重、丢坏行、按上限截断', () => {
  const cleaned = sanitizePreferenceCandidates(
    [
      { kind: 'tone', text: '回答别太啰嗦', evidence_log_ids: ['l1'] },
      { kind: 'tone', text: '回答别太啰嗦', evidence_log_ids: ['l2'] },
      { kind: 'nope', text: 'x', evidence_log_ids: ['l1'] },
      { kind: 'format', text: '列表用短句', evidence_log_ids: ['l3'] },
      'garbage',
    ],
    { allowedLogIds: ['l1', 'l2', 'l3'] }
  );
  assert.deepEqual(
    cleaned.map((item) => item.text),
    ['回答别太啰嗦', '列表用短句']
  );
  assert.deepEqual(sanitizePreferenceCandidates(undefined), []);
  assert.equal(
    sanitizePreferenceCandidates(
      Array.from({ length: 5 }, (_, i) => ({
        kind: 'tone',
        text: `偏好 ${i}`,
        evidence_log_ids: ['l1'],
      })),
      { max: 2 }
    ).length,
    2
  );
});

test('buildPreferencePromptBlock：只用 enabled 条目，总字数 ≤300', () => {
  assert.equal(buildPreferencePromptBlock([]), '');
  assert.equal(
    buildPreferencePromptBlock([makePref({ enabled: false }), makePref({ id: 'p2', enabled: false })]),
    ''
  );
  const block = buildPreferencePromptBlock([
    makePref({ id: 'p1', text: '笔记标题不要自动加日期前缀' }),
    makePref({ id: 'p2', kind: 'format', text: '回答尽量短句' }),
  ]);
  assert.ok(block.startsWith('【偏好】'));
  assert.ok(block.includes('笔记标题不要自动加日期前缀'));
  assert.ok(block.includes('回答尽量短句'));
  assert.ok(charCount(block) <= ASSISTED_PREFERENCE_LIMITS.promptBlock);
  // 空文本 / 未知 kind 的脏条目不会进 prompt。
  const dirty = buildPreferencePromptBlock([
    makePref({ id: 'p3', text: '   ' }),
    makePref({ id: 'p4', kind: 'weird' as AssistedPreference['kind'], text: '别管我' }),
  ]);
  assert.equal(dirty, '');
});

test('buildPreferencePromptBlock：超出 300 字按 confidence 降序截断', () => {
  const prefs = [
    makePref({ id: 'low', kind: 'format', text: `低置信 ${'甲'.repeat(95)}`, confidence: 1 }),
    makePref({ id: 'high', kind: 'format', text: `高置信 ${'乙'.repeat(95)}`, confidence: 3 }),
    makePref({ id: 'mid', kind: 'format', text: `中置信 ${'丙'.repeat(95)}`, confidence: 2 }),
  ];
  const selection = selectPreferencesForPrompt(prefs);
  assert.ok(charCount(selection.block) <= ASSISTED_PREFERENCE_LIMITS.promptBlock);
  assert.deepEqual(selection.ids, ['high', 'mid']);
  assert.deepEqual(selection.skippedIds, ['low']);
  assert.ok(selection.block.indexOf('高置信') < selection.block.indexOf('中置信'));
  assert.equal(selection.block, buildPreferencePromptBlock(prefs));
  // 极端：一条就撑满上限时，仍不越界。
  const huge = buildPreferencePromptBlock([
    makePref({ id: 'h1', kind: 'format', text: '长'.repeat(ASSISTED_PREFERENCE_LIMITS.text) }),
    makePref({ id: 'h2', kind: 'format', text: '长'.repeat(ASSISTED_PREFERENCE_LIMITS.text) }),
    makePref({ id: 'h3', kind: 'format', text: '长'.repeat(ASSISTED_PREFERENCE_LIMITS.text) }),
  ]);
  assert.ok(charCount(huge) <= ASSISTED_PREFERENCE_LIMITS.promptBlock);
});

test('groupFeedbackByPattern：只聚 👎/🤔 且带说明的反馈，按场景分类', () => {
  const logs: AiDebugLog[] = [
    makeLog({ log_id: 'log_ok', feedback: { verdict: 'ok', note: '时间不对' } }),
    makeLog({ log_id: 'log_nonote', feedback: { verdict: 'wrong' } }),
    makeLog({
      log_id: 'log_a',
      feedback: { verdict: 'wrong', note: '提醒时间设错了，应该提前一天' },
    }),
    makeLog({
      log_id: 'log_b',
      feedback: { verdict: 'unsure', note: '提醒时间设错了，应该提前一天' },
    }),
    makeLog({ log_id: 'log_c', feedback: { verdict: 'wrong', note: '标题不该自动加日期前缀' } }),
  ];
  const candidates = groupFeedbackByPattern(logs);
  assert.equal(candidates.length, 2);
  const timing = candidates.find((item) => item.kind === 'timing');
  assert.ok(timing);
  assert.deepEqual(timing!.evidence_log_ids.sort(), ['log_a', 'log_b']);
  assert.equal(timing!.confidence, 2);
  assert.ok(timing!.text.startsWith('时间与提醒：'));
  const naming = candidates.find((item) => item.kind === 'naming');
  assert.ok(naming);
  assert.deepEqual(naming!.evidence_log_ids, ['log_c']);
  assert.equal(naming!.confidence, 1);
  assert.equal(candidates[0].kind, 'timing');
  // 纯函数：同输入同输出。
  assert.deepEqual(groupFeedbackByPattern(logs), candidates);
  assert.deepEqual(groupFeedbackByPattern([]), []);
  assert.deepEqual(groupFeedbackByPattern(undefined as unknown as AiDebugLog[]), []);
});

test('groupFeedbackByPattern：无关键词命中时走兜底场景，不丢反馈', () => {
  const candidates = groupFeedbackByPattern([
    makeLog({ log_id: 'log_x', feedback: { verdict: 'wrong', note: '这条我完全不认同' } }),
  ]);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].kind, 'scope');
  assert.equal(candidates[0].text, '这条我完全不认同');
  assert.deepEqual(candidates[0].evidence_log_ids, ['log_x']);
});

test('mergePreferences：新候选默认不启用，同文本合并证据并提升置信度', () => {
  const existing = [
    makePref({ id: 'pref_keep', kind: 'format', text: '回答尽量短句', evidence_log_ids: ['log_1'], confidence: 2 }),
  ];
  const result = mergePreferences(
    existing,
    [
      { kind: 'format', text: '回答尽量短句', evidence_log_ids: ['log_1'] },
      { kind: 'format', text: '回答尽量短句', evidence_log_ids: ['log_2'] },
      { kind: 'tone', text: '语气别太正式', evidence_log_ids: ['log_3'] },
    ],
    { now: NOW }
  );
  assert.equal(result.preferences.length, 2);
  const kept = result.preferences.find((pref) => pref.id === 'pref_keep');
  assert.ok(kept);
  assert.deepEqual(kept!.evidence_log_ids, ['log_1', 'log_2']);
  assert.equal(kept!.confidence, 3);
  assert.equal(kept!.enabled, true, '合并不改变既有条目的启用状态');
  assert.deepEqual(result.updatedIds, ['pref_keep']);
  const created = result.preferences.find((pref) => pref.id !== 'pref_keep');
  assert.ok(created);
  assert.equal(created!.enabled, false, '新候选默认不启用');
  assert.equal(created!.created_at, NOW);
  assert.deepEqual(result.addedIds, [created!.id]);
});

test('mergePreferences：证据没增长时进 unchangedIds，且不刷新 updated_at', () => {
  const existing = [
    makePref({ id: 'pref_1', kind: 'format', text: '回答尽量短句', evidence_log_ids: ['log_1'], confidence: 3 }),
  ];
  const result = mergePreferences(existing, [
    { kind: 'format', text: '回答尽量短句', evidence_log_ids: ['log_1'] },
  ]);
  assert.deepEqual(result.addedIds, []);
  assert.deepEqual(result.updatedIds, []);
  assert.deepEqual(result.unchangedIds, ['pref_1']);
  assert.equal(result.preferences[0].updated_at, existing[0].updated_at);
});

test('adoptPreferences：只把被采纳的条目置为启用', () => {
  const existing = [
    makePref({ id: 'pref_on', text: '笔记标题不要自动加日期前缀', enabled: true }),
    makePref({ id: 'pref_off', kind: 'tone', text: '语气别太正式', enabled: false }),
  ];
  const adopted = [
    { kind: 'tone' as const, text: '语气别太正式', evidence_log_ids: ['log_9'] },
    { kind: 'timing' as const, text: '提醒默认提前一天', evidence_log_ids: ['log_8'] },
  ];
  const result = adoptPreferences(existing, adopted, { now: NOW });
  const byText = new Map(result.preferences.map((pref) => [pref.text, pref]));
  assert.equal(byText.get('语气别太正式')!.enabled, true);
  assert.equal(byText.get('提醒默认提前一天')!.enabled, true);
  assert.equal(byText.get('笔记标题不要自动加日期前缀')!.enabled, true);
  assert.equal(result.preferences.length, 3);
  assert.equal(result.preferences.find((p) => p.text === '提醒默认提前一天')!.evidence_log_ids.length, 1);
});

test('setPreferenceEnabled / updatePreferenceText / removePreference', () => {
  const prefs = [makePref({ id: 'a' }), makePref({ id: 'b', kind: 'format', text: '回答尽量短句' })];
  const disabled = setPreferenceEnabled(prefs, 'a', false, NOW);
  assert.equal(disabled[0].enabled, false);
  assert.equal(disabled[0].updated_at, NOW);
  assert.equal(disabled[1].enabled, true);

  const renamed = updatePreferenceText(prefs, 'b', '  回答尽量短句，不要长段落  ', NOW);
  assert.equal(renamed[1].text, '回答尽量短句，不要长段落');
  assert.equal(renamed[0].text, prefs[0].text);
  assert.deepEqual(updatePreferenceText(prefs, 'b', '   ').map((p) => p.text), prefs.map((p) => p.text));
  const long = updatePreferenceText(prefs, 'b', 'x'.repeat(200));
  assert.ok(charCount(long[1].text) <= ASSISTED_PREFERENCE_LIMITS.text);

  assert.deepEqual(removePreference(prefs, 'a').map((pref) => pref.id), ['b']);
});

test('sanitizeAssistedPreferences：meta 脏数据被清洗（坏行丢弃、去重、补时间戳、安全默认）', () => {
  const cleaned = sanitizeAssistedPreferences(
    [
      { id: 'p1', kind: 'naming', text: '标题不加日期', evidence_log_ids: ['l1', 'l1'], confidence: 2, enabled: true },
      { id: 'p1', kind: 'tone', text: '重复 id 归并', evidence_log_ids: ['l2'], enabled: false },
      { kind: 'naming', text: '标题不加日期', evidence_log_ids: ['l3'], enabled: true },
      { kind: 'bogus', text: 'x', evidence_log_ids: ['l4'], enabled: true },
      { kind: 'tone', text: '   ', evidence_log_ids: ['l5'], enabled: true },
      { kind: 'tone', text: 'y'.repeat(200), evidence_log_ids: ['l6'], enabled: true },
      'not-an-object',
    ],
    NOW
  );
  assert.equal(cleaned.length, 2);
  assert.equal(cleaned[0].id, 'p1');
  assert.deepEqual(cleaned[0].evidence_log_ids, ['l1']);
  assert.equal(cleaned[0].created_at, NOW);
  assert.equal(cleaned[0].updated_at, NOW);
  assert.equal(cleaned[1].id, 'p1_1');
  assert.equal(cleaned[1].enabled, false);
  assert.deepEqual(sanitizeAssistedPreferences('nope'), []);
  // enabled 非 true 一律视为未启用。
  assert.equal(
    sanitizeAssistedPreferences([{ kind: 'tone', text: '具体一点', enabled: 'yes' }])[0].enabled,
    false
  );
});

test('summarizePreferences / describePreferenceEvidence：统计与「依据哪几条反馈」', () => {
  const prefs = [
    makePref({ id: 'a', evidence_log_ids: ['log_1', 'log_2'] }),
    makePref({ id: 'b', text: '回答别太啰嗦', kind: 'tone', enabled: false, evidence_log_ids: ['log_2'] }),
  ];
  assert.deepEqual(summarizePreferences(prefs), { total: 2, enabled: 1, disabled: 1, evidenceLogs: 2 });
  const evidence = describePreferenceEvidence(prefs[0], [
    makeLog({ log_id: 'log_1', input_text: '明天三点开会' }),
    makeLog({ log_id: 'log_2', input_text: '周报标题', feedback: { verdict: 'wrong', note: '标题多余前缀' } }),
  ]);
  assert.equal(evidence.length, 2);
  assert.equal(evidence[0].summary, '明天三点开会');
  assert.equal(evidence[1].note, '标题多余前缀');
  // 已删除的日志仍然列出来（不会静默吞掉证据）。
  const missing = describePreferenceEvidence({ evidence_log_ids: ['log_gone'] }, []);
  assert.equal(missing[0].summary, '（这条反馈已删除）');
});
