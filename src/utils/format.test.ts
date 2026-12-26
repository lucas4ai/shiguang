import assert from 'node:assert/strict';
import test from 'node:test';
import { formatHourMinute, formatMonthDay, formatShortTime } from './format';

/** P2-7 ①：日期格式统一走 `Intl.DateTimeFormat`，`formatMonthDay` 仍输出 `MM-DD`。 */
test('formatMonthDay renders zero-padded MM-DD via Intl', () => {
  assert.equal(formatMonthDay(new Date(2026, 2, 5)), '03-05');
  assert.equal(formatMonthDay(new Date(2026, 11, 31)), '12-31');
});

test('formatHourMinute renders zero-padded 24h HH:mm', () => {
  assert.equal(formatHourMinute(new Date(2026, 2, 5, 9, 7)), '09:07');
  assert.equal(formatHourMinute(new Date(2026, 2, 5, 19, 0)), '19:00');
});

test('formatShortTime keeps 今天 for today and MM-DD HH:mm otherwise', () => {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 8, 5);
  assert.equal(formatShortTime(today.toISOString()), '今天 08:05');
  const other = new Date(2020, 0, 2, 13, 4);
  assert.equal(formatShortTime(other.toISOString()), '01-02 13:04');
  assert.equal(formatShortTime('not-a-date'), 'not-a-date');
});
