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
import { TRIAGE_RESPONSE_SCHEMA, TRIAGE_SYSTEM_INSTRUCTION, extractJsonObject } from './prompt';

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
    '```json\n{"answer":"已改为每月 20 号。","items":[{"spec_urn":"urn:shiguang:object:bill:1","tags":[],"payload":{"due_at":"2026-07-20"}}]}\n```'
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

test('triage prompt routes cross-object intents to canonical command phrases with empty items', () => {
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /【跨对象操作意图/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /禁止.*编造 items/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /把「A」合并到「B」/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /删除「A」/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /把这条转成待办/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /"items": \[\]/);
  // answer 契约同时覆盖 object 问答与跨对象命令句式
  const properties = TRIAGE_RESPONSE_SCHEMA.properties as Record<string, Record<string, unknown>>;
  assert.match(String(properties.answer.description), /canonical deterministic command phrase/);
  assert.match(String(properties.answer.description), /items must be empty/);
  // 既有 object 作用域问答/修改规则仍然保持
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /【针对某个具体对象的输入/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /部分更新/);
});

test('triage prompt requires full-schema payload on object creation (explicit null included)', () => {
  // 新建 / 转置出新对象 → 按目标 spec 的 schema 全字段赋值
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /全字段/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /payload_schema\.properties/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /显式给 null/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /不要省略字段/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /不得编造/);
  // 两条规则互不冲突：新建=全字段，object 作用域=部分更新
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /部分更新[\s\S]*互不冲突|互不冲突[\s\S]*部分更新/);
  // 各 spec 说明标注「以 schema 全字段为准」
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /todo schema 全字段为准/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /bill schema 全字段为准/);
});

test('triage prompt and schema cover event / contact built-ins', () => {
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /urn:shiguang:object:event:1/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /urn:shiguang:object:contact:1/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /日程（event）分流/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /联系人（contact）分流/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /生日.*YYYY-MM-DD|birthday.*YYYY-MM-DD/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /anniversaries/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /all_day/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /reminder_at「2027-03-05T09:00:00\+08:00」/);
  const rootProps = TRIAGE_RESPONSE_SCHEMA.properties as Record<string, Record<string, unknown>>;
  const itemsSchema = rootProps.items;
  const itemSchema = itemsSchema.items as Record<string, Record<string, unknown>>;
  const itemProps = itemSchema.properties as Record<string, Record<string, unknown>>;
  const payloadProps = (itemProps.payload.properties ?? {}) as Record<string, Record<string, unknown>>;
  for (const key of [
    'start_at',
    'end_at',
    'all_day',
    'recurrence',
    'phone',
    'email',
    'organization',
    'birthday',
    'anniversaries',
  ]) {
    assert.ok(payloadProps[key], `payload schema declares ${key}`);
  }
});

test('sanitizeTodoPayload full（新建）保留可空字段的显式 null，不再删字段', () => {
  const nowLocal = '2026-12-25T10:00:00+08:00';
  const full = sanitizeTodoPayload(
    {
      title: 'OpenAI',
      status: 'open',
      reminder_at: null,
      due_at: null,
      recurrence: null,
      location: null,
      subtasks: [],
    },
    nowLocal,
    '+08:00'
  );
  assert.equal(full.reminder_at, null);
  assert.equal(full.due_at, null);
  assert.equal('reminder_at' in full, true);
  assert.equal('due_at' in full, true);
  assert.equal(full.recurrence, null);
  assert.equal(full.location, null);
  assert.deepEqual(full.subtasks, []);
  assert.equal(full.started_at, nowLocal);
  // 非法时间串仍然被清理
  const invalid = sanitizeTodoPayload({ title: 'x', due_at: '不是时间' }, nowLocal, '+08:00');
  assert.equal('due_at' in invalid, false);
});

test('sanitizeTodoPayload partial（对象作用域局部更新）不注入默认 title/status/priority/started_at', () => {
  const nowLocal = '2026-12-24T20:00:00+08:00';
  const partial = sanitizeTodoPayload(
    { reminder_at: '2026-12-25T10:00', status: 'bogus' },
    nowLocal,
    '+08:00',
    { partial: true }
  );
  assert.equal(partial.reminder_at, '2026-12-25T10:00+08:00');
  assert.equal('status' in partial, false);
  assert.equal('priority' in partial, false);
  assert.equal('started_at' in partial, false);
  assert.equal('title' in partial, false);
  // full（新建）模式仍然补齐默认值
  const full = sanitizeTodoPayload({ reminder_at: '2026-12-25T10:00' }, nowLocal, '+08:00');
  assert.equal(full.status, 'open');
  assert.equal(full.priority, 'normal');
  assert.equal(full.started_at, nowLocal);
});
