import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildNowContext,
  formatLocalIso,
  formatOffsetSuffix,
  parseTriageAnswer,
  resolveTzOffsetMinutes,
  sanitizeTodoPayload,
} from './triage';
import { TRIAGE_RESPONSE_SCHEMA, extractJsonObject } from './prompt';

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

test('extractJsonObject keeps the optional top-level answer alongside items', () => {
  const parsed = extractJsonObject(
    '{"answer":"下次扣款日 2026-07-20，金额 145.00 CNY。","items":[]}'
  );
  assert.equal(parsed.answer, '下次扣款日 2026-07-20，金额 145.00 CNY。');
  assert.deepEqual(parsed.items, []);

  const withUpdate = extractJsonObject(
    '```json\n{"answer":"已改为每月 20 号。","items":[{"spec_urn":"urn:shiguang:object:bill:1","tags":[],"payload":{"next_due_at":"2026-07-20"}}]}\n```'
  );
  assert.equal(withUpdate.answer, '已改为每月 20 号。');
  assert.equal((withUpdate.items ?? []).length, 1);

  const withoutAnswer = extractJsonObject('{"items":[]}');
  assert.equal(withoutAnswer.answer, undefined);
});

test('parseTriageAnswer trims strings and drops empty or non-string values', () => {
  assert.equal(parseTriageAnswer('  答案  '), '答案');
  assert.equal(parseTriageAnswer('   '), undefined);
  assert.equal(parseTriageAnswer(''), undefined);
  assert.equal(parseTriageAnswer(undefined), undefined);
  assert.equal(parseTriageAnswer(null), undefined);
  assert.equal(parseTriageAnswer({ text: 'x' }), undefined);
});

test('triage response schema allows an optional top-level answer string', () => {
  const properties = TRIAGE_RESPONSE_SCHEMA.properties as Record<string, Record<string, unknown>>;
  assert.equal(properties.answer.type, 'string');
  const required = TRIAGE_RESPONSE_SCHEMA.required as string[];
  assert.ok(required.includes('items'));
  assert.ok(!required.includes('answer'));
});
