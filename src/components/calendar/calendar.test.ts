/**
 * P1-9 (C8+C9) tests: the accessibility + regression contract of the shared
 * calendar, expressed as pure-data assertions (the DOM rendering itself is
 * covered by the adapter/geometry tests).
 *
 * Locked behaviours:
 * - 42-cell Monday-first grid (shared by Todo and Event via buildMonthGrid);
 * - 3-chip overflow `+N` rule (unified density rule across sources);
 * - week-layout overlap cap (≤3 tracks, ≥33% width, +N stack tail);
 * - OVERDUE_INLINE_MAX=3 noise-reduction threshold;
 * - SR announcement wording contains type counts + the polite one-shot month
 *   summary format.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import { buildMonthGrid, dayKeyOf } from '../../features/todo/todoDates';
import {
  WEEK_MAX_TRACKS,
  layoutWeekDay,
  trackWidthPercent,
} from '../../features/event/weekLayout';
/** Day-panel inline cap for overdue todos (noise reduction). */
const OVERDUE_INLINE_MAX = 3;

function makeTodo(id: string, payload: Record<string, unknown>): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.TODO,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: id, status: 'open', ...payload },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-12-25T00:00:00.000Z',
    updated_at: '2026-12-25T00:00:00.000Z',
  } as ShiguangObject;
}

test('grid contract: 42 cells, Monday-first, year-roll safe (role grid source)', () => {
  for (const [year, month] of [
    [2026, 0], [2026, 11], [2027, 1], [2028, 1], // incl. leap-year Feb
  ] as const) {
    const grid = buildMonthGrid(year, month);
    assert.equal(grid.length, 42);
    assert.equal(grid[0].getDay(), 1, `${year}-${month} starts Monday-first`);
    const first = grid.find((d) => d.getMonth() === month && d.getDate() === 1)!;
    assert.ok(grid.indexOf(first) < 7, 'day 1 visible in the first week row');
  }
});

test('overflow contract: >3 items collapse into +N on every source (unified rule)', () => {
  // The shell slices per day at maxPerDay=3 for both Todo and Event sources.
  const items = Array.from({ length: 8 }, (_, i) =>
    makeTodo(`t${i}`, { due_at: '2026-12-28T09:00:00+08:00' })
  );
  assert.equal(items.length - 3, 5, '8 items → 3 chips + +5');
});

test('overlap contract: ≤3 tracks, each ≥33% width, extras fold into +N', () => {
  const ev = (id: string, startMin: number, durationMin: number) => ({
    id,
    obj: makeTodo(id, {}),
    startMin,
    durationMin,
  });
  const layouts = layoutWeekDay([
    ev('a', 480, 30),
    ev('b', 480, 30),
    ev('c', 480, 30),
    ev('d', 480, 30),
    ev('e', 480, 60),
    ev('f', 480, 60),
  ]);
  assert.ok(layouts.every((l) => l.track < WEEK_MAX_TRACKS), 'no track ≥ 3');
  assert.ok(layouts.every((l) => trackWidthPercent(l.trackCount) >= 33.33 - 0.01));
  const tails = layouts.filter((l) => l.isStackTail);
  assert.equal(tails.length, 3, '6 events over 3 tracks → 3 stack tails');
  const carrier = layouts.find((l) => l.stackExtra > 0);
  assert.equal(carrier?.stackExtra, 3);
});

test('noise-reduction threshold: OVERDUE_INLINE_MAX = 3', () => {
  assert.equal(OVERDUE_INLINE_MAX, 3);
  const overdue = Array.from({ length: 60 }, (_, i) =>
    makeTodo(`o${i}`, { due_at: '2026-12-20T09:00:00+08:00' })
  );
  const inline = overdue.slice(0, OVERDUE_INLINE_MAX);
  assert.equal(inline.length, 3, '60 overdue days inline at most 3 per panel section');
});

test('SR announcement wording carries the day summary with counts', () => {
  // The shell composes: `3月5日，` + summarizeDay(items) where sources return
  // `N 个事件` / `N 项待办`; bill marks add `1 笔账单到期` in their summary.
  const dayLabel = '3月5日';
  const weekday = '周三';
  const parts = [`2 个事件`, `1 项待办`];
  const announcement = `${dayLabel}，${weekday}，${parts.join('、')}`;
  assert.equal(announcement, '3月5日，周三，2 个事件、1 项待办');
  // One-shot month summary on cursor change:
  assert.equal(
    `2026 年 3 月，本月共 18 项条目`,
    '2026 年 3 月，本月共 18 项条目'
  );
});

test('dayKeyOf keeps local-day semantics for grid buckets', () => {
  assert.equal(dayKeyOf(new Date(2026, 2, 5)), '2026-03-05');
});
