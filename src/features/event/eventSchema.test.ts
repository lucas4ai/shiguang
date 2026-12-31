import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ObjectRelation, type ShiguangObject } from '@shiguang/core';
import { FIELD_KINDS, fieldDisplay } from '../../utils/fieldDisplay';
import {
  buildDefaultViewFor,
  defaultBuiltinViews,
  displayOf,
  filterDefsOf,
  filterValueOf,
  groupableFieldsOf,
  resolveViewFields,
  viewTypeAvailability,
} from '../../components/dataview/dataViewModel';
import {
  createEventSchema,
  eventSchema,
  eventStatusOf,
  eventTimeBucketOf,
} from './eventSchema';

/**
 * Item 136 日程 schema：派生时间桶只进筛选（只读看板分组）/ 参与者 refs 解析 / 循环与时间文案 / 零 raw。
 */
const NOW = new Date('2026-12-31T10:00:00+08:00');

function makeEvent(payload: Record<string, unknown>, id = 'obj_event'): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.EVENT,
    schema_version: '1.3.0',
    raw_entry_ids: [],
    tags: (payload.tags as string[]) ?? [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '3000000000001-00001-test',
    created_at: '2026-12-01T02:00:00.000Z',
    updated_at: '2026-12-30T02:00:00.000Z',
  } as ShiguangObject;
}

function makeContact(id: string, title: string): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.CONTACT,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title, status: 'active' },
    field_locks: {},
    version_hlc: '3000000000001-00001-test',
    created_at: '2026-12-01T02:00:00.000Z',
    updated_at: '2026-12-30T02:00:00.000Z',
  } as ShiguangObject;
}

const CTX = { now: NOW.getTime() };

test('eventSchema: 字段 kind 合法 / 状态中文 / 时间桶只进 filterOnlyFields（不进数据列）', () => {
  assert.equal(eventSchema.specUrn, SPEC_URNS.EVENT);
  assert.equal(eventSchema.label, '日程');
  assert.equal(eventSchema.boardField, 'time_bucket');
  assert.equal(eventSchema.timelineField, 'start_at');
  assert.equal(eventSchema.feedField, 'updated_at');
  for (const def of eventSchema.fields) {
    assert.ok(FIELD_KINDS.includes(def.kind as never), `${def.key} kind=${def.kind}`);
    assert.notEqual(def.kind, 'derived');
    assert.notEqual(def.writable, true, `${def.key} 只读对象不应可写`);
    if (def.kind === 'status' || def.kind === 'priority') {
      assert.ok((def.options?.length ?? 0) > 0);
      for (const opt of def.options ?? []) assert.notEqual(opt.label, opt.value);
    }
  }
  // 派生时间桶只在 filterOnlyFields，不进入数据列 / 字段配置 / 视图字段顺序
  const keys = eventSchema.fields.map((f) => f.key);
  assert.ok(!keys.includes('time_bucket'));
  const derived = eventSchema.filterOnlyFields!.find((f) => f.key === 'time_bucket')!;
  assert.equal(derived.writable, false);
  assert.deepEqual(derived.options!.map((o) => o.label), ['今天', '即将', '已过']);
  const resolved = resolveViewFields(eventSchema, defaultBuiltinViews(eventSchema)[0]!);
  assert.ok(!resolved.order.includes('time_bucket'));
  // 筛选面板：数据字段 + 派生时间桶
  const filterKeys = filterDefsOf(eventSchema).map((e) => `${e.kind}:${e.def.key}`);
  assert.ok(filterKeys.includes('derived:time_bucket'));
  // 只读看板：Item 146：只读对象同样可分组（status/priority + filterOnly 派生 time_bucket）；board 类型仍可用
  const eventGroupable = groupableFieldsOf(eventSchema).map((f) => f.key);
  assert.ok(eventGroupable.includes('status'), '只读 status 可分组');
  assert.ok(eventGroupable.includes('priority'), '只读 priority 可分组');
  assert.ok(eventGroupable.includes('time_bucket'), 'filterOnlyFields 派生枚举 time_bucket 可分组');
  assert.equal(viewTypeAvailability(eventSchema, 'board').available, true);
  assert.equal(eventSchema.writeField, undefined);
  // 看板默认配置按派生时间桶分组
  const board = buildDefaultViewFor(eventSchema, 'board');
  assert.equal(board.groupBy, 'time_bucket');
});

test('eventSchema: 时间桶派生（今天 / 即将 / 已过）与 filter 取值一致', (t) => {
  // 派生时间桶按「当前时刻」分桶（eventSchema.display 不传 now）——用 mock timers 冻结时钟，
  // 避免墙钟跨日（Item 140 实测日 2027-01-01）导致既有断言变成「已过」的时间炸弹。
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const today = makeEvent({ title: '今天', start_at: '2026-12-31T15:00:00+08:00' }, 'e_today');
  const tomorrow = makeEvent({ title: '明天', start_at: '2027-01-01T09:00:00+08:00' }, 'e_tomorrow');
  const past = makeEvent({ title: '昨天', start_at: '2026-12-30T09:00:00+08:00' }, 'e_past');
  const timeless = makeEvent({ title: '无时间' }, 'e_none');
  assert.equal(eventTimeBucketOf(today, NOW), 'today');
  assert.equal(eventTimeBucketOf(tomorrow, NOW), 'upcoming');
  assert.equal(eventTimeBucketOf(past, NOW), 'past');
  assert.equal(eventTimeBucketOf(timeless, NOW), 'past');
  const derived = eventSchema.filterOnlyFields!.find((f) => f.key === 'time_bucket')!;
  assert.equal(displayOf(eventSchema, derived, today, CTX).text, '今天');
  assert.equal(filterValueOf(eventSchema, today, 'time_bucket'), 'today');
  assert.equal(filterValueOf(eventSchema, tomorrow, 'time_bucket'), 'upcoming');
  assert.equal(filterValueOf(eventSchema, past, 'time_bucket'), 'past');
});

test('eventSchema: 参与者 / 地点 / 时间范围 / 循环展示（fieldDisplay 中文，零 raw ISO / 对象 JSON）', () => {
  const g1 = makeContact('c1', '张三');
  const g2 = makeContact('c2', '李四');
  const relations: ObjectRelation[] = [
    { src_id: 'e1', dst_id: 'c1', kind: 'attendee', actor_kind: 'human', created_at: '2026-12-01T00:00:00.000Z' },
    { src_id: 'e1', dst_id: 'c2', kind: 'attendee', actor_kind: 'human', created_at: '2026-12-01T00:00:00.000Z' },
  ];
  const schema = createEventSchema({ relations, contacts: [g1, g2] });
  const ev = makeEvent(
    {
      title: '周会',
      status: 'scheduled',
      start_at: '2026-12-31T15:00:00+08:00',
      end_at: '2026-12-31T17:00:00+08:00',
      location: '会议室 A',
      recurrence_rule: { freq: 'weekly', interval: 1, byweekday: [4], start_at: '2026-12-01T09:00:00+08:00' },
      tags: ['工作'],
    },
    'e1'
  );
  const field = (key: string) => schema.fields.find((f) => f.key === key)!;
  const show = (key: string) => displayOf(schema, field(key), ev, CTX);

  assert.equal(eventStatusOf(ev), 'scheduled');
  assert.equal(show('status').text, '已安排');
  assert.equal(show('time').text, '15:00–17:00');
  assert.equal(show('time').align, 'right');
  assert.equal(show('location').text, '会议室 A');
  assert.equal(show('attendees').text, '张三、李四');
  assert.equal(show('attendees').align, 'left');
  assert.match(show('recurrence').text, /每周同一天 · 下次 (\d{4}-)?\d{2}-\d{2} \d{2}:\d{2}/);
  assert.equal(show('start_at').text, '今天 15:00');
  assert.equal(show('tags').chips?.length, 1);

  // 全天事件 → 文案「全天」
  const allDay = makeEvent({ title: '休假', all_day: true, start_at: '2026-12-31T00:00:00+08:00', end_at: '2027-01-01T00:00:00+08:00', status: 'done' }, 'e_all');
  assert.equal(displayOf(schema, field('time'), allDay, CTX).text, '全天');
  assert.equal(displayOf(schema, field('status'), allDay, CTX).text, '已完成');

  // 零 raw 值扫描
  for (const def of schema.fields) {
    const d = fieldDisplay(def as unknown as Parameters<typeof fieldDisplay>[0], def.display ? def.display(ev) : ev.payload?.[def.key], CTX);
    assert.ok(!/\[object Object\]/.test(d.text));
    assert.ok(!/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(d.text), `${def.key} 输出 raw ISO: ${d.text}`);
    assert.ok(!/^(scheduled|in_progress|done|cancelled|high|medium|low)$/.test(d.text), `${def.key} raw=${d.text}`);
  }
});

test('eventSchema: 无 relations/contacts 时参与者为占位 —（不输出对象 JSON）', () => {
  const ev = makeEvent({ title: '独立事件', start_at: '2026-12-31T15:00:00+08:00' });
  const attendees = eventSchema.fields.find((f) => f.key === 'attendees')!;
  const disp = displayOf(eventSchema, attendees, ev, CTX);
  assert.equal(disp.isPlaceholder, true);
  assert.equal(disp.text, '—');
});
