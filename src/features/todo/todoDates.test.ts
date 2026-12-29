import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMonthGrid,
  dayKeyOf,
  formatWhenForMessage,
  parseNaturalWhen,
  parseRelativeDelta,
  splitWhenFromText,
} from './todoDates';
import {
  buildTodoCreatePayload,
  buildTodoGroups,
  fuzzyMatchTodoTitle,
  isTodoClosed,
  matchesTodoFilter,
  nextTodoStatusFromCheckbox,
  resolveTodoStatusWord,
  sortTodos,
  todoGroupOf,
  type TodoSortKey,
} from './todoUtils';
import type { ShiguangObject } from '@shiguang/core';

// 2025-05-14 is a Wednesday.
const NOW = new Date(2025, 4, 14, 10, 0, 0, 0);

/** Builds a timezone-independent ISO string from local wall-clock parts. */
function localIso(y: number, m: number, d: number, h = 9, min = 0): string {
  return new Date(y, m - 1, d, h, min).toISOString();
}

function makeTodo(
  id: string,
  payload: Record<string, unknown>,
  updated = '2025-05-01T00:00:00.000Z'
): ShiguangObject {
  return {
    object_id: id,
    spec_urn: 'urn:shiguang:object:todo:1',
    schema_version: '1.2.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: 'hlc',
    created_at: updated,
    updated_at: updated,
  };
}

test('parseNaturalWhen resolves relative day phrases', () => {
  const today = parseNaturalWhen('今天', NOW);
  assert.equal(dayKeyOf(today!.date), '2025-05-14');

  const tomorrow = parseNaturalWhen('明天', NOW);
  assert.equal(dayKeyOf(tomorrow!.date), '2025-05-15');
  assert.equal(tomorrow!.hasTime, false);

  const dayAfter = parseNaturalWhen('大后天', NOW);
  assert.equal(dayKeyOf(dayAfter!.date), '2025-05-17');

  const inDays = parseNaturalWhen('3天后', NOW);
  assert.equal(dayKeyOf(inDays!.date), '2025-05-17');
});

test('parseNaturalWhen resolves weekday phrases (Monday-based weeks)', () => {
  // 周五 this week → 2025-05-16
  const friday = parseNaturalWhen('周五', NOW);
  assert.equal(dayKeyOf(friday!.date), '2025-05-16');

  // 下周一 → Monday of next calendar week → 2025-05-19
  const nextMonday = parseNaturalWhen('下周一', NOW);
  assert.equal(dayKeyOf(nextMonday!.date), '2025-05-19');

  // 下下周三 → 2025-05-28
  const nextNext = parseNaturalWhen('下下周三', NOW);
  assert.equal(dayKeyOf(nextNext!.date), '2025-05-28');
});

test('parseNaturalWhen combines date + clock time and applies periods', () => {
  const a = parseNaturalWhen('明天下午3点半', NOW);
  assert.equal(dayKeyOf(a!.date), '2025-05-15');
  assert.equal(a!.date.getHours(), 15);
  assert.equal(a!.date.getMinutes(), 30);
  assert.equal(a!.hasTime, true);

  const b = parseNaturalWhen('周五 14:00', NOW);
  assert.equal(dayKeyOf(b!.date), '2025-05-16');
  assert.equal(b!.date.getHours(), 14);

  const c = parseNaturalWhen('今天早上8点', NOW);
  assert.equal(c!.date.getHours(), 8);
});

test('parseNaturalWhen handles absolute dates and rolls past dates forward', () => {
  const d = parseNaturalWhen('6月1号', NOW);
  assert.equal(dayKeyOf(d!.date), '2025-06-01');

  const past = parseNaturalWhen('1月5号', NOW);
  assert.equal(dayKeyOf(past!.date), '2026-01-05');

  const iso = parseNaturalWhen('2025-07-04', NOW);
  assert.equal(dayKeyOf(iso!.date), '2025-07-04');
});

test('parseNaturalWhen: time-only phrases land today or tomorrow when passed', () => {
  const future = parseNaturalWhen('14:30', NOW);
  assert.equal(dayKeyOf(future!.date), '2025-05-14');
  assert.equal(future!.date.getHours(), 14);

  const past = parseNaturalWhen('8点', NOW);
  assert.equal(dayKeyOf(past!.date), '2025-05-15');
  assert.equal(past!.date.getHours(), 8);
});

test('parseNaturalWhen returns null without time phrases', () => {
  assert.equal(parseNaturalWhen('买菜', NOW), null);
  assert.equal(parseNaturalWhen('', NOW), null);
});

test('splitWhenFromText strips consumed phrases from the title', () => {
  const r = splitWhenFromText('明天下午3点 开会', NOW);
  assert.equal(r.title, '开会');
  assert.equal(dayKeyOf(r.when!), '2025-05-15');
  assert.equal(r.hasTime, true);

  const plain = splitWhenFromText('写周报', NOW);
  assert.equal(plain.title, '写周报');
  assert.equal(plain.when, null);
});

test('parseRelativeDelta supports 天/周/月 units', () => {
  assert.deepEqual(parseRelativeDelta('一天'), { days: 1 });
  assert.deepEqual(parseRelativeDelta('两周'), { days: 14 });
  assert.deepEqual(parseRelativeDelta('3个月'), { days: 90 });
  assert.equal(parseRelativeDelta('香蕉'), null);
});

test('formatWhenForMessage renders relative day labels', () => {
  assert.equal(formatWhenForMessage(new Date(2025, 4, 14, 10, 0), NOW), '今天 10:00');
  assert.equal(formatWhenForMessage(new Date(2025, 4, 15, 9, 5), NOW), '明天 09:05');
  assert.equal(formatWhenForMessage(new Date(2025, 4, 15, 9, 5), NOW, false), '明天');
});

test('fuzzyMatchTodoTitle matches exactly, by inclusion, and prefers exact', () => {
  const todos = [
    makeTodo('a', { title: '车辆保养' }),
    makeTodo('b', { title: '给车辆做保养', updated: '2025-05-02T00:00:00.000Z' }),
  ];
  assert.equal(fuzzyMatchTodoTitle(todos, '车辆保养')?.obj.object_id, 'a');
  assert.equal(fuzzyMatchTodoTitle(todos, '保养')?.obj.object_id, 'a');
  assert.equal(fuzzyMatchTodoTitle(todos, '不存在的待办'), null);
  // Needle contains title: 买菜 includes 菜
  const buy = [makeTodo('x', { title: '菜' })];
  assert.equal(fuzzyMatchTodoTitle(buy, '买菜')?.obj.object_id, 'x');
});

test('resolveTodoStatusWord maps Chinese labels to todo enum values', () => {
  assert.equal(resolveTodoStatusWord('已完成'), 'done');
  assert.equal(resolveTodoStatusWord('完成'), 'done');
  assert.equal(resolveTodoStatusWord('进行中'), 'in_progress');
  assert.equal(resolveTodoStatusWord('取消'), 'cancelled');
  assert.equal(resolveTodoStatusWord('重新打开'), 'open');
  assert.equal(resolveTodoStatusWord('胡说'), null);
});

test('matchesTodoFilter groups open + in_progress under active', () => {
  assert.equal(matchesTodoFilter('open', 'active'), true);
  assert.equal(matchesTodoFilter('in_progress', 'active'), true);
  assert.equal(matchesTodoFilter('done', 'active'), false);
  assert.equal(matchesTodoFilter('cancelled', 'cancelled'), true);
});

test('sortTodos orders by priority weight then due time', () => {
  const list = [
    makeTodo('low', { title: '低', priority: 'low', due_at: localIso(2025, 5, 20) }),
    makeTodo('urgent', { title: '急', priority: 'urgent', due_at: localIso(2025, 5, 20) }),
    makeTodo('normal', { title: '常', priority: 'normal', due_at: localIso(2025, 5, 18) }),
  ];
  const sorted = sortTodos(list, 'priority' as TodoSortKey);
  assert.deepEqual(
    sorted.map((o) => o.object_id),
    ['urgent', 'normal', 'low']
  );
});

test('buildTodoGroups buckets by due day relative to now', () => {
  const list = [
    makeTodo('overdue', { title: '逾期', status: 'open', due_at: localIso(2025, 5, 10, 9) }),
    makeTodo('today', { title: '今天', status: 'open', due_at: localIso(2025, 5, 14, 18) }),
    makeTodo('tomorrow', { title: '明天', status: 'open', due_at: localIso(2025, 5, 15, 9) }),
    makeTodo('future', { title: '未来', status: 'open', due_at: localIso(2025, 6, 1, 9) }),
    makeTodo('none', { title: '无日期', status: 'open' }),
    makeTodo('done', { title: '完成', status: 'done' }),
  ];
  const groups = buildTodoGroups(list, NOW);
  const keys = groups.map((g) => g.key);
  assert.deepEqual(keys, ['overdue', 'today', 'tomorrow', 'future', 'none', 'done']);
  assert.equal(groups[0].items[0].object_id, 'overdue');
});

test('buildTodoCreatePayload defaults an open todo with optional due date', () => {
  const base = buildTodoCreatePayload('开会', null);
  assert.equal(base.title, '开会');
  assert.equal(base.status, 'open');
  assert.equal(base.due_at, null);

  const withDue = buildTodoCreatePayload('开会', localIso(2025, 5, 15, 7));
  assert.equal(withDue.due_at, localIso(2025, 5, 15, 7));
});

test('buildMonthGrid returns a Monday-first 42-cell grid covering the month', () => {
  // May 2025 starts on Thursday.
  const cells = buildMonthGrid(2025, 4);
  assert.equal(cells.length, 42);
  assert.equal(cells[0].getDay(), 1); // Monday
  assert.equal(cells[0].getDate(), 28); // 2025-04-28
  assert.equal(dayKeyOf(cells[3]), '2025-05-01'); // Thursday slot
  const mayDays = cells.filter((c) => c.getMonth() === 4);
  assert.equal(mayDays.length, 31);
});

test('todoGroupOf / buildTodoGroups: cancelled is its own terminal bucket, never overdue/today', () => {
  assert.equal(todoGroupOf(makeTodo('c1', { status: 'cancelled', due_at: localIso(2025, 5, 10) }), NOW), 'cancelled');
  assert.equal(todoGroupOf(makeTodo('c2', { status: 'cancelled', due_at: localIso(2025, 5, 14, 18) }), NOW), 'cancelled');
  assert.equal(todoGroupOf(makeTodo('d1', { status: 'done', due_at: localIso(2025, 5, 10) }), NOW), 'done');

  const list = [
    makeTodo('overdue', { status: 'open', due_at: localIso(2025, 5, 10, 9) }),
    makeTodo('cancelled-overdue', { status: 'cancelled', due_at: localIso(2025, 5, 10, 9) }),
    makeTodo('done', { status: 'done' }),
  ];
  const groups = buildTodoGroups(list, NOW);
  assert.deepEqual(
    groups.map((g) => [g.key, g.items.map((o) => o.object_id)]),
    [
      ['overdue', ['overdue']],
      ['done', ['done']],
      ['cancelled', ['cancelled-overdue']],
    ]
  );
});

test('isTodoClosed / nextTodoStatusFromCheckbox: cancelled only reopens, never marks done', () => {
  assert.equal(isTodoClosed('open'), false);
  assert.equal(isTodoClosed('in_progress'), false);
  assert.equal(isTodoClosed('done'), true);
  assert.equal(isTodoClosed('cancelled'), true);
  assert.equal(nextTodoStatusFromCheckbox('open'), 'done');
  assert.equal(nextTodoStatusFromCheckbox('in_progress'), 'done');
  assert.equal(nextTodoStatusFromCheckbox('done'), 'open');
  assert.equal(nextTodoStatusFromCheckbox('cancelled'), 'open');
});
