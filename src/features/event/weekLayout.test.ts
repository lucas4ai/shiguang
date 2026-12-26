/**
 * P1-7 pure-function tests: week grid geometry (48px/hour, min height 22px),
 * overlap track capping at 3 tracks, cross-day slicing and the now-line.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import {
  WEEK_HOUR_PX,
  WEEK_MAX_TRACKS,
  WEEK_MIN_BLOCK_PX,
  blockHeightPx,
  buildWeekDayEvents,
  groupWeekOverlaps,
  layoutWeekDay,
  minutesOfDay,
  nowLinePx,
  sliceEventDays,
  trackWidthPercent,
} from './weekLayout';

function makeEvent(id: string, payload: Record<string, unknown>): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.EVENT,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: id, status: 'scheduled', ...payload },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-12-25T00:00:00.000Z',
    updated_at: '2026-12-25T00:00:00.000Z',
  } as ShiguangObject;
}

/** Builds a local-wall-clock ISO instant with the machine's own UTC offset. */
function mkIso(
  y: number,
  mo: number,
  d: number,
  h: number,
  mi: number
): string {
  const local = new Date(y, mo, d, h, mi);
  const offsetMin = -local.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${y}-${pad(mo + 1)}-${pad(d)}T${pad(h)}:${pad(mi)}:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

test('minutesOfDay / blockHeightPx: 48px per hour, minimum 22px', () => {
  assert.equal(minutesOfDay(new Date(2026, 11, 25, 15, 30)), 930);
  assert.equal(blockHeightPx(60), WEEK_HOUR_PX); // 1h = 48px
  assert.equal(blockHeightPx(30), 24); // half hour scales
  assert.equal(blockHeightPx(15), WEEK_MIN_BLOCK_PX); // 15min lifted to min height
  assert.equal(blockHeightPx(0), WEEK_MIN_BLOCK_PX);
});

test('buildWeekDayEvents slices cross-day events to the visible day', () => {
  // Local dates keep the assertions time-zone independent: construct the day
  // and the event instants in the same local frame.
  const day = new Date(2026, 11, 26); // Dec 26 local
  const mkIso = (y: number, mo: number, d: number, h: number, mi: number) => {
    // Build a local instant then render it with the machine's offset.
    const local = new Date(y, mo, d, h, mi);
    const offsetMin = -local.getTimezoneOffset();
    const sign = offsetMin >= 0 ? '+' : '-';
    const abs = Math.abs(offsetMin);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${y}-${pad(mo + 1)}-${pad(d)}T${pad(h)}:${pad(mi)}:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
  };
  const crossDay = makeEvent('cross', {
    start_at: mkIso(2026, 11, 25, 22, 0),
    end_at: mkIso(2026, 11, 26, 2, 0),
  });
  const inside = makeEvent('inside', {
    start_at: mkIso(2026, 11, 26, 9, 0),
    end_at: mkIso(2026, 11, 26, 10, 0),
  });
  const allDay = makeEvent('ad', {
    all_day: true,
    start_at: mkIso(2026, 11, 26, 0, 0),
    end_at: mkIso(2026, 11, 27, 0, 0),
  });
  const events = buildWeekDayEvents([crossDay, inside, allDay], day);
  assert.deepEqual(events.map((e) => e.id), ['cross', 'inside']);
  // cross-day slice runs 22:00 Dec25 → clamped to day start: 0–120min.
  const cross = events.find((e) => e.id === 'cross')!;
  assert.equal(cross.startMin, 0);
  assert.equal(cross.durationMin, 120);
  const inEv = events.find((e) => e.id === 'inside')!;
  assert.equal(inEv.startMin, 540);
  assert.equal(inEv.durationMin, 60);
});

test('groupWeekOverlaps: intersecting events share a cluster, disjoint do not', () => {
  const ev = (id: string, startMin: number, durationMin: number) => ({
    id,
    obj: makeEvent(id, {}),
    startMin,
    durationMin,
  });
  const groups = groupWeekOverlaps([
    ev('a', 540, 60), // 9:00–10:00
    ev('b', 570, 30), // 9:30–10:00 overlaps a
    ev('c', 600, 60), // 10:00–11:00 disjoint from a/b (start == end)
  ]);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].events.map((e) => e.id), ['a', 'b']);
  assert.deepEqual(groups[1].events.map((e) => e.id), ['c']);
});

test('layoutWeekDay caps overlap tracks at 3 and folds the rest into +N', () => {
  const ev = (id: string, startMin: number, durationMin: number) => ({
    id,
    obj: makeEvent(id, {}),
    startMin,
    durationMin,
  });
  const layouts = layoutWeekDay([
    ev('a', 540, 120),
    ev('b', 540, 60),
    ev('c', 540, 60),
    ev('d', 540, 60),
    ev('e', 540, 60),
  ]);
  assert.equal(layouts.length, 5);
  // Tracks capped at 3.
  for (const layout of layouts) {
    assert.equal(layout.trackCount, WEEK_MAX_TRACKS);
    assert.ok(layout.track < WEEK_MAX_TRACKS);
    assert.ok(trackWidthPercent(layout.trackCount) >= 100 / 3 - 0.01);
  }
  // First three occupy tracks 0–2; d/e fold into the stack tail.
  const byId = new Map(layouts.map((l) => [l.id, l]));
  assert.equal(byId.get('a')!.track, 0);
  assert.equal(byId.get('d')!.isStackTail, true);
  assert.equal(byId.get('e')!.isStackTail, true);
  // The stack tail carries the hidden count.
  const tail = layouts.find((l) => l.stackExtra > 0);
  assert.ok(tail, 'one block carries +N');
  assert.equal(tail.stackExtra, 2);
});

test('layoutWeekDay keeps non-overlapping events full-width', () => {
  const ev = (id: string, startMin: number, durationMin: number) => ({
    id,
    obj: makeEvent(id, {}),
    startMin,
    durationMin,
  });
  const layouts = layoutWeekDay([ev('a', 540, 60), ev('b', 600, 60)]);
  assert.equal(layouts.length, 2);
  assert.equal(layouts[0].trackCount, 1);
  assert.equal(trackWidthPercent(1), 100);
  // Geometry follows minutes.
  assert.equal(layouts[1].topPx, (600 / 60) * WEEK_HOUR_PX);
  assert.equal(layouts[1].heightPx, WEEK_HOUR_PX);
});

test('sliceEventDays expands cross-day and all-day intervals per local day', () => {
  // [start, end) semantics: the interval covers 28 10:00 → 30 12:00, so the
  // event occupies Dec 28, 29 and 30 in every time zone.
  const multiDay = makeEvent('m', {
    start_at: '2026-12-28T10:00:00+08:00',
    end_at: '2026-12-30T12:00:00+08:00',
  });
  const slices = sliceEventDays(multiDay);
  assert.ok(slices.length >= 3);
  assert.equal(slices.filter((s) => s.isStart).length, 1);
  assert.equal(slices.filter((s) => s.isEnd).length, 1);
  assert.equal(slices[0].isStart, true);
  assert.equal(slices[slices.length - 1].isEnd, true);
  // all_day: end is next-day local 00:00 → [start, end) covers exactly the start day.
  const allDay = makeEvent('ad', {
    all_day: true,
    start_at: mkIso(2026, 11, 28, 0, 0),
    end_at: mkIso(2026, 11, 29, 0, 0),
  });
  assert.deepEqual(sliceEventDays(allDay), [{ dayKey: '2026-12-28', isStart: true, isEnd: true }]);
  // Single-day timed event.
  const single = makeEvent('s', {
    start_at: mkIso(2026, 11, 28, 10, 0),
    end_at: mkIso(2026, 11, 28, 11, 0),
  });
  assert.deepEqual(sliceEventDays(single), [{ dayKey: '2026-12-28', isStart: true, isEnd: true }]);
});

test('nowLinePx positions the current-time line only on today', () => {
  const day = new Date(2026, 11, 25);
  assert.equal(nowLinePx(new Date(2026, 11, 25, 14, 30), day), (14.5 / 24) * 24 * WEEK_HOUR_PX);
  assert.equal(nowLinePx(new Date(2026, 11, 26, 9, 0), day), null);
});
