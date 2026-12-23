import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildNowContext,
  formatLocalIso,
  formatOffsetSuffix,
  resolveTzOffsetMinutes,
  sanitizeTodoPayload,
} from './triage';

test('formatOffsetSuffix handles positive, negative, and zero offsets', () => {
  assert.equal(formatOffsetSuffix(480), '+08:00');
  assert.equal(formatOffsetSuffix(-480), '-08:00');
  assert.equal(formatOffsetSuffix(330), '+05:30');
  assert.equal(formatOffsetSuffix(0), '+00:00');
});

test('buildNowContext shifts UTC clock and weekday to Asia/Shanghai (UTC+8)', () => {
  // 2026-12-22 20:00 UTC (Tuesday) is 2026-12-23 04:00 +08:00 (Wednesday)
  const utcNow = new Date('2026-12-22T20:00:00.000Z');
  assert.equal(formatLocalIso(utcNow, 480), '2026-12-23T04:00:00+08:00');

  const ctx = buildNowContext(utcNow, {
    tz_offset_minutes: 480,
    time_zone: 'Asia/Shanghai',
  });
  assert.equal(ctx, '当前时间：2026-12-23T04:00:00+08:00（用户时区：Asia/Shanghai，UTC+08:00，星期三）');
});

test('resolveTzOffsetMinutes derives offset from IANA time_zone when numeric offset is omitted', () => {
  const utcNow = new Date('2026-12-23T06:55:00.000Z');
  assert.equal(resolveTzOffsetMinutes(utcNow, undefined, 'Asia/Shanghai'), 480);
  assert.equal(resolveTzOffsetMinutes(utcNow, undefined, 'America/Los_Angeles'), -480);
});

test('sanitizeTodoPayload appends client offset to naive timestamps and preserves explicit offsets', () => {
  const nowLocal = '2026-12-23T14:55:00+08:00';
  const result = sanitizeTodoPayload(
    {
      title: '英语学习',
      status: 'open',
      reminder_at: '2026-12-23T20:00:00',
      due_at: '2026-12-30T20:00:00+08:00',
    },
    nowLocal,
    '+08:00'
  );
  assert.equal(result.reminder_at, '2026-12-23T20:00:00+08:00');
  assert.equal(result.due_at, '2026-12-30T20:00:00+08:00');
  assert.equal(result.started_at, nowLocal);
});
