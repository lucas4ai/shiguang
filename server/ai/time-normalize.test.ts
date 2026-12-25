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

test('normalizeEventStart: spoken period overrides same-day drifted start_at', () => {
  const now = new Date('2026-12-25T11:20:00+08:00');
  const drifted = { start_at: '2026-12-25T19:36:52+08:00', reminder_at: null };
  const fixed = normalizeEventStart(drifted, '晚上我要跟郭飞聚餐，请提醒我', now);
  assert.equal(fixed.start_at, '2026-12-25T19:00:00+08:00');
  // different day from the model → untouched (multi-day input safety)
  const otherDay = { start_at: '2026-12-26T15:00:00+08:00', reminder_at: null };
  assert.equal(normalizeEventStart(otherDay, '晚上聚餐', now), otherDay);
  // no spoken time word → untouched
  assert.equal(normalizeEventStart(drifted, '随便记一笔', now), drifted);
});

import { extractUserText, normalizeEventTimes } from './time-normalize';

test('extractUserText ignores client context blocks (timestamps inside scope payload must not count as clock)', () => {
  const text = '跟「张三」明天下午3点开会\n\n【范围选择：全部】...\n【当前对象完整信息】{"due_at":"2027-01-20T00:00:00+08:00"}';
  assert.equal(extractUserText(text), '跟「张三」明天下午3点开会');
  const p = { start_at: '2026-12-26T21:00:00+08:00', reminder_at: null };
  const out = normalizeEventTimes(p, text, false, new Date('2026-12-25T11:20:00+08:00'));
  assert.equal(out.start_at, '2026-12-26T15:00:00+08:00');
});
