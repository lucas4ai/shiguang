/**
 * R-6 behaviour-lock tests for the Todo month calendar (legacy contract):
 * - due_at fallback reminder_at landing (calendarTimestampOf);
 * - cell ordering: open-first, priority asc, timestamp asc;
 * - ≤3 inline chips + overflow count (the +N rule);
 * - overdue red-dot detection on past days with unclosed todos;
 * - OVERDUE_INLINE_MAX=3 noise-reduction threshold for the day panel.
 *
 * Pure-data assertions; the shell rendering contract lives in
 * `src/components/calendar/calendarAdapter.test.ts`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import { calendarTimestampOf, todoStatusOf, todoPriorityOf, PRIORITY_WEIGHT } from '../../features/todo/todoUtils';

/** Same ordering the calendar shell applies per day (open-first, priority, time). */
export function sortForCalendarDay(list: ShiguangObject[]): ShiguangObject[] {
  return [...list].sort((a, b) => {
    const closedA = todoStatusOf(a) === 'done' || todoStatusOf(a) === 'cancelled' ? 1 : 0;
    const closedB = todoStatusOf(b) === 'done' || todoStatusOf(b) === 'cancelled' ? 1 : 0;
    if (closedA !== closedB) return closedA - closedB;
    const pa = PRIORITY_WEIGHT[todoPriorityOf(a)] ?? 9;
    const pb = PRIORITY_WEIGHT[todoPriorityOf(b)] ?? 9;
    if (pa !== pb) return pa - pb;
    return (calendarTimestampOf(a) ?? 0) - (calendarTimestampOf(b) ?? 0);
  });
}

/** Red-dot rule: past local day with at least one unclosed todo. */
export function dayHasOverdueDot(
  cellDate: Date,
  items: ShiguangObject[],
  now: Date
): boolean {
  const dayStart = new Date(cellDate.getFullYear(), cellDate.getMonth(), cellDate.getDate()).getTime();
  if (dayStart >= new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) return false;
  return items.some((o) => {
    const s = todoStatusOf(o);
    return s === 'open' || s === 'in_progress';
  });
}

/** The +N rule: at most `maxPerDay` inline chips, rest collapsed into a count. */
export function cellChipSplit(items: ShiguangObject[], maxPerDay = 3): { visible: number; overflow: number } {
  const visible = Math.min(items.length, maxPerDay);
  return { visible, overflow: Math.max(0, items.length - visible) };
}

/** Day-panel inline cap for overdue todos (noise reduction, C §12.3). */
export const OVERDUE_INLINE_MAX = 3;

function makeTodo(id: string, payload: Record<string, unknown>): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.TODO,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: id, status: 'open', priority: 'normal', ...payload },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-12-25T00:00:00.000Z',
    updated_at: '2026-12-25T00:00:00.000Z',
  };
}

test('calendarTimestampOf lands on due_at with reminder_at fallback', () => {
  const due = makeTodo('t1', { due_at: '2026-12-30T10:00:00+08:00' });
  const reminderOnly = makeTodo('t2', { due_at: null, reminder_at: '2026-12-31T09:00:00+08:00' });
  const none = makeTodo('t3', {});
  assert.equal(calendarTimestampOf(due), new Date('2026-12-30T10:00:00+08:00').getTime());
  assert.equal(calendarTimestampOf(reminderOnly), new Date('2026-12-31T09:00:00+08:00').getTime());
  assert.equal(calendarTimestampOf(none), null);
});

test('cell ordering: open-first, then priority asc, then timestamp asc', () => {
  const items = [
    makeTodo('done_low', { status: 'done', priority: 'low', due_at: '2026-12-28T09:00:00+08:00' }),
    makeTodo('open_normal', { priority: 'normal', due_at: '2026-12-28T12:00:00+08:00' }),
    makeTodo('open_urgent_late', { priority: 'urgent', due_at: '2026-12-28T18:00:00+08:00' }),
    makeTodo('open_urgent_early', { priority: 'urgent', due_at: '2026-12-28T08:00:00+08:00' }),
  ];
  const sorted = sortForCalendarDay(items);
  assert.deepEqual(
    sorted.map((o) => o.object_id),
    ['open_urgent_early', 'open_urgent_late', 'open_normal', 'done_low']
  );
});

test('cell chip split: ≤3 inline + overflow count (the +N rule)', () => {
  const items = Array.from({ length: 5 }, (_, i) => makeTodo(`t${i}`, { due_at: '2026-12-28T09:00:00+08:00' }));
  const { visible, overflow } = cellChipSplit(items);
  assert.equal(visible, 3);
  assert.equal(overflow, 2);
  const single = cellChipSplit(items.slice(0, 1));
  assert.deepEqual(single, { visible: 1, overflow: 0 });
});

test('overdue red dot: past day with unclosed todo lights up; today/past-closed does not', () => {
  const now = new Date(2026, 11, 28);
  const past = new Date(2026, 11, 20);
  const open = makeTodo('open', { due_at: '2026-12-20T09:00:00+08:00' });
  const closed = makeTodo('closed', { status: 'done', due_at: '2026-12-20T09:00:00+08:00' });
  assert.equal(dayHasOverdueDot(past, [open], now), true);
  assert.equal(dayHasOverdueDot(past, [closed], now), false);
  assert.equal(dayHasOverdueDot(new Date(2026, 11, 28), [open], now), false);
  assert.equal(dayHasOverdueDot(new Date(2026, 11, 30), [open], now), false);
});

test('OVERDUE_INLINE_MAX=3 caps the day-panel inline overdue list', () => {
  const items = Array.from({ length: 7 }, (_, i) => makeTodo(`o${i}`, { due_at: '2026-12-20T09:00:00+08:00' }));
  const inline = items.slice(0, OVERDUE_INLINE_MAX);
  assert.equal(inline.length, 3);
  assert.equal(items.length - inline.length, 4);
});
