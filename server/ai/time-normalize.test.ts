import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveReminderFromStart, normalizeEventReminder } from './time-normalize';

test('deriveReminderFromStart: 1 hour before, same offset', () => {
  assert.equal(deriveReminderFromStart('2026-12-25T19:00:00+08:00'), '2026-12-25T18:00:00+08:00');
  assert.equal(deriveReminderFromStart('2026-01-01T00:30:00+08:00'), '2025-12-31T23:30:00+08:00');
  assert.equal(deriveReminderFromStart('not-an-iso'), null);
});

test('normalizeEventReminder: only when asked or model gave one', () => {
  const base = { start_at: '2026-12-25T19:00:00+08:00', reminder_at: '2026-12-25T18:43:02+08:00' };
  // asked reminder (文本含提醒) overrides the model's drifted time
  assert.equal(
    (normalizeEventReminder(base, true) as { reminder_at: string }).reminder_at,
    '2026-12-25T18:00:00+08:00'
  );
  // model already gave a reminder → also normalized from start
  assert.equal(
    (normalizeEventReminder(base, false) as { reminder_at: string }).reminder_at,
    '2026-12-25T18:00:00+08:00'
  );
  // neither asked nor present → untouched
  const none = { start_at: '2026-12-25T19:00:00+08:00', reminder_at: null };
  assert.equal(normalizeEventReminder(none, false), none);
  // no start → untouched
  const noStart = { start_at: null, reminder_at: null };
  assert.equal(normalizeEventReminder(noStart, true), noStart);
});

import { normalizeEventStart } from './time-normalize';

// 用户时区固定 +08:00（服务端跑在 UTC/任意时区，时区由请求注入，测试同理）。
const USER_TZ = 480;

test('normalizeEventStart: spoken period overrides same-day drifted start_at', () => {
  const now = new Date('2026-12-25T11:20:00+08:00');
  const drifted = { start_at: '2026-12-25T19:36:52+08:00', reminder_at: null };
  const fixed = normalizeEventStart(drifted, '晚上我要跟郭飞聚餐，请提醒我', now, USER_TZ);
  assert.equal(fixed.start_at, '2026-12-25T19:00:00+08:00');
  // different day from the model → untouched (multi-day input safety)
  const otherDay = { start_at: '2026-12-26T15:00:00+08:00', reminder_at: null };
  assert.equal(normalizeEventStart(otherDay, '晚上聚餐', now, USER_TZ), otherDay);
  // no spoken time word → untouched
  assert.equal(normalizeEventStart(drifted, '随便记一笔', now, USER_TZ), drifted);
});

import { extractUserText, normalizeEventTimes } from './time-normalize';

test('extractUserText ignores client context blocks (timestamps inside scope payload must not count as clock)', () => {
  const text = '跟「张三」明天下午3点开会\n\n【范围选择：全部】...\n【当前对象完整信息】{"due_at":"2027-01-20T00:00:00+08:00"}';
  assert.equal(extractUserText(text), '跟「张三」明天下午3点开会');
  const p = { start_at: '2026-12-26T21:00:00+08:00', reminder_at: null };
  const out = normalizeEventTimes(p, text, false, new Date('2026-12-25T11:20:00+08:00'), USER_TZ);
  assert.equal(out.start_at, '2026-12-26T15:00:00+08:00');
});

import { normalizeSpokenClockFields } from './time-normalize';

test('D-3: 口语钟点归一 — 保留模型日期只改钟点（A-event-2「改到下午4点」落 10:00）', () => {
  const rawText = '把这个日程改到下午4点\n\n【默认目标对象】……【当前对象完整信息】……';
  const now = new Date('2026-12-26T16:30:00+08:00');
  // 口语钟点压过模型错钟点：2027-01-01T10:00 → 16:00，日期与时区偏移不变。
  const fixed = normalizeSpokenClockFields(
    { start_at: '2027-01-01T10:00:00+08:00' },
    rawText,
    ['start_at', 'end_at'],
    now
  );
  assert.equal(fixed.start_at, '2027-01-01T16:00:00+08:00');
  // 明确钟点已正确 → 原样返回（不误改）。
  const correct = normalizeSpokenClockFields(
    { start_at: '2027-01-01T16:00:00+08:00' },
    rawText,
    ['start_at'],
    now
  );
  assert.equal(correct.start_at, '2027-01-01T16:00:00+08:00');
  // 「上午9点」→ 09:00（上午段不 +12）。
  const morning = normalizeSpokenClockFields(
    { start_at: '2027-01-01T10:00:00+08:00' },
    '上午9点开会',
    ['start_at'],
    now
  );
  assert.equal(morning.start_at, '2027-01-01T09:00:00+08:00');
  // 「晚上8点半」→ 20:30（半点）。
  const half = normalizeSpokenClockFields(
    { start_at: '2027-01-01T20:00:00+08:00' },
    '晚上8点半聚餐',
    ['start_at'],
    now
  );
  assert.equal(half.start_at, '2027-01-01T20:30:00+08:00');
  // 无时区后缀的 naive 字符串不动（归一由 sanitizeTodoPayload 偏移补全负责）。
  const naive = normalizeSpokenClockFields({ start_at: '2027-01-01T10:00:00' }, rawText, ['start_at'], now);
  assert.equal(naive.start_at, '2027-01-01T10:00:00');
  // null / 非时间字段不动。
  const nulls = normalizeSpokenClockFields({ start_at: null, title: 'x' }, rawText, ['start_at'], now);
  assert.equal(nulls.start_at, null);
  // 纯时段词（「下午」）也归一：14:00。
  const periodOnly = normalizeSpokenClockFields(
    { due_at: '2027-01-01T23:00:00+08:00' },
    '今天下午交',
    ['due_at'],
    now
  );
  assert.equal(periodOnly.due_at, '2027-01-01T14:00:00+08:00');
  // 无口语钟点 / 时段词 → 原样返回（不凭空造钟点）。
  const untouched = normalizeSpokenClockFields(
    { start_at: '2027-01-01T10:00:00+08:00' },
    '把这个日程改名',
    ['start_at'],
    now
  );
  assert.equal(untouched.start_at, '2027-01-01T10:00:00+08:00');
  // 注入上下文里的时间戳不算用户原话（extractUserText 切段）。
  const ctxOnly = normalizeSpokenClockFields(
    { start_at: '2027-01-01T10:00:00+08:00' },
    '改个名字\n\n【当前对象完整信息】payload {"start_at":"2027-01-01T18:00:00+08:00"}',
    ['start_at'],
    now
  );
  assert.equal(ctxOnly.start_at, '2027-01-01T10:00:00+08:00');
});

test('D-3: sanitizeItems 对 event / todo 局部更新应用口语钟点归一', async () => {
  const { sanitizeItems } = await import('./triage');
  const rawText = '把这个日程改到下午4点\n\n【默认目标对象】……';
  const items = sanitizeItems(
    [{ spec_urn: 'urn:shiguang:object:event:1', tags: [], payload: { start_at: '2027-01-01T10:00:00+08:00' } }],
    '2026-12-26T16:30:00+08:00',
    '+08:00',
    true,
    rawText
  );
  assert.equal(items[0]!.payload.start_at, '2027-01-01T16:00:00+08:00');
  // todo due_at 同样被归一。
  const todos = sanitizeItems(
    [{ spec_urn: 'urn:shiguang:object:todo:1', tags: [], payload: { due_at: '2027-01-01T10:00:00+08:00' } }],
    '2026-12-26T16:30:00+08:00',
    '+08:00',
    true,
    rawText
  );
  assert.equal(todos[0]!.payload.due_at, '2027-01-01T16:00:00+08:00');
});
