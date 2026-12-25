import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import { handleEventObjectCommand } from './scopeHandler';
import { buildMonthCells, eventsOnLocalDay, formatEventTimeRange, groupEventsByTime } from './eventUtils';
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
  const now = new Date('2026-12-25T10:00:00+08:00');
  const todayEvent = makeEvent(
    { title: '今天', start_at: '2026-12-25T15:00:00+08:00', end_at: '2026-12-25T17:00:00+08:00' },
    'e_today'
  );
  const upcomingEvent = makeEvent({ title: '明天', start_at: '2026-12-26T09:00:00+08:00' }, 'e_up');
  const pastEvent = makeEvent({ title: '昨天', start_at: '2026-12-24T09:00:00+08:00' }, 'e_past');
  const allDay = makeEvent(
    {
      title: '全天',
      start_at: '2026-12-26T00:00:00+08:00',
      end_at: '2026-12-27T00:00:00+08:00',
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
