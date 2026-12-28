import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEC_URNS,
  buildAttendeeRelation,
  type ObjectRelation,
  type ShiguangObject,
} from '@shiguang/core';
import { handleEventObjectCommand } from './scopeHandler';
import {
  buildMonthCells,
  eventsForContact,
  eventsOnLocalDay,
  formatAttendeeSummary,
  formatEventTimeRange,
  groupEventsByTime,
  summarizeEventAttendees,
} from './eventUtils';
import type { ScopeActionContext } from '../../components/shared';

function makeEvent(payload: Record<string, unknown>, id = 'obj_e1'): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.EVENT,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: '开会', start_at: '2026-12-26T15:00:00+08:00', status: 'scheduled', ...payload },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-12-25T00:00:00.000Z',
    updated_at: '2026-12-25T00:00:00.000Z',
  };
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
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-12-25T00:00:00.000Z',
    updated_at: '2026-12-25T00:00:00.000Z',
  };
}

function ctxFor(target: ShiguangObject, text: string): { ctx: ScopeActionContext; patches: Record<string, unknown>[] } {
  const patches: Record<string, unknown>[] = [];
  const ctx = {
    scope: { kind: 'object', specUrn: target.spec_urn, objectId: target.object_id },
    text,
    extras: {},
    objects: [target],
    target,
    aiSettings: {} as never,
    patchObject: async () => {},
    patchObjectFields: async (_obj: ShiguangObject, fields: Record<string, unknown>) => {
      patches.push(fields);
    },
    createObject: async () => target,
    triage: async () => [],
    saveRaw: async () => ({}) as never,
    notify: () => {},
  } as unknown as ScopeActionContext;
  return { ctx, patches };
}

test('event object scope marks done / cancels / starts', async () => {
  const e = makeEvent({});
  const done = ctxFor(e, '把这条日程标记完成');
  const doneResult = await handleEventObjectCommand(done.ctx);
  assert.equal(doneResult?.handled, true);
  assert.deepEqual(done.patches, [{ status: 'done' }]);

  const cancel = ctxFor(e, '取消这条日程');
  await handleEventObjectCommand(cancel.ctx);
  assert.deepEqual(cancel.patches, [{ status: 'cancelled' }]);

  const start = ctxFor(e, '开始这条日程');
  await handleEventObjectCommand(start.ctx);
  assert.deepEqual(start.patches, [{ status: 'in_progress' }]);

  const noop = ctxFor(e, '今天天气不错');
  const noopResult = await handleEventObjectCommand(noop.ctx);
  assert.equal(noopResult?.handled, false);
});

test('eventUtils groups today / upcoming / past and formats ranges', () => {
  // 分桶按本地日历日：锚点用本地 Date 构造，任意机器时区下都是「今天 10:00」。
  const local = (m: number, d: number, h = 0, min = 0) =>
    new Date(2026, m - 1, d, h, min, 0, 0);
  const now = local(12, 25, 10, 0);
  const todayEvent = makeEvent(
    { title: '今天', start_at: local(12, 25, 15).toISOString(), end_at: local(12, 25, 17).toISOString() },
    'e_today'
  );
  const upcomingEvent = makeEvent(
    { title: '明天', start_at: local(12, 26, 9).toISOString() },
    'e_up'
  );
  const pastEvent = makeEvent(
    { title: '昨天', start_at: local(12, 24, 9).toISOString() },
    'e_past'
  );
  const allDay = makeEvent(
    {
      title: '全天',
      start_at: local(12, 26, 0).toISOString(),
      end_at: local(12, 27, 0).toISOString(),
      all_day: true,
    },
    'e_allday'
  );
  const buckets = groupEventsByTime([upcomingEvent, todayEvent, pastEvent, allDay], now);
  assert.deepEqual(buckets.today.map((o) => o.object_id), ['e_today']);
  assert.deepEqual(buckets.upcoming.map((o) => o.object_id), ['e_allday', 'e_up']);
  assert.deepEqual(buckets.past.map((o) => o.object_id), ['e_past']);
  assert.equal(formatEventTimeRange(todayEvent), '15:00–17:00');
  assert.equal(formatEventTimeRange(allDay), '全天');
  assert.equal(formatEventTimeRange(upcomingEvent), '09:00');

  const cells = buildMonthCells(2026, 11, now);
  assert.equal(cells.length, 42);
  assert.equal(cells.some((c) => c.isToday && c.date.getDate() === 25), true);
  assert.deepEqual(eventsOnLocalDay([todayEvent, upcomingEvent], now).map((o) => o.object_id), ['e_today']);
});

test('eventUtils summarizes attendees and lists contact attended events', () => {
  const contacts = [
    makeContact('ct_1', '张三'),
    makeContact('ct_2', '李四'),
    makeContact('ct_3', '王五'),
  ];
  const relations: ObjectRelation[] = [
    buildAttendeeRelation('e_today', 'ct_1', 'human', '2026-12-25T01:00:00.000Z'),
    buildAttendeeRelation('e_today', 'ct_2', 'human', '2026-12-25T02:00:00.000Z'),
    buildAttendeeRelation('e_today', 'ct_3', 'human', '2026-12-25T03:00:00.000Z'),
    buildAttendeeRelation('e_today', 'ct_1', 'human', '2026-12-25T04:00:00.000Z'),
    // non-contact / other kind / reverse direction are ignored
    buildAttendeeRelation('e_today', 'obj_missing', 'human', '2026-12-25T05:00:00.000Z'),
    {
      src_id: 'e_today',
      dst_id: 'ct_1',
      kind: 'references',
      actor_kind: 'human',
      created_at: '2026-12-25T06:00:00.000Z',
    },
  ];
  const summary = summarizeEventAttendees('e_today', relations, contacts);
  assert.deepEqual(summary.attendeeIds, ['ct_1', 'ct_2', 'ct_3']);
  assert.deepEqual(summary.names, ['张三', '李四', '王五']);
  assert.equal(summary.count, 3);
  assert.equal(summary.label, '张三、李四 +1');

  assert.equal(formatAttendeeSummary([], 2), '');
  assert.equal(formatAttendeeSummary(['张三'], 2), '张三');
  assert.equal(formatAttendeeSummary(['张三', '李四'], 2), '张三、李四');
  assert.equal(formatAttendeeSummary([' 张三 ', '', '李四', '王五'], 1), '张三 +2');
  assert.equal(summarizeEventAttendees('e_none', relations, contacts).count, 0);

  const early = makeEvent({ title: '早会', start_at: '2026-12-25T09:00:00+08:00' }, 'e_early');
  const late = makeEvent({ title: '晚会', start_at: '2026-12-26T09:00:00+08:00' }, 'e_late');
  const attendedRelations = [
    buildAttendeeRelation('e_early', 'ct_2', 'human', '2026-12-25T07:00:00.000Z'),
    buildAttendeeRelation('e_late', 'ct_2', 'human', '2026-12-25T08:00:00.000Z'),
    buildAttendeeRelation('e_late', 'ct_3', 'human', '2026-12-25T09:00:00.000Z'),
  ];
  assert.deepEqual(
    eventsForContact('ct_2', attendedRelations, [late, early]).map((o) => o.object_id),
    ['e_early', 'e_late']
  );
  assert.deepEqual(
    eventsForContact('ct_3', attendedRelations, [late, early]).map((o) => o.object_id),
    ['e_late']
  );
  assert.deepEqual(eventsForContact('ct_3', relations, []), []);
});
