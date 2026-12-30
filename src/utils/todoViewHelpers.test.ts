import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import {
  buildDuePresetISO,
  buildNextMondayISO,
  buildTodoGroups,
  computeTodoCounts,
  formatQuickDueLabel,
  getTodoGroupKey,
  sortTodos,
} from './todoViewHelpers';

function makeTodo(id: string, payload: Record<string, unknown>, updatedAt = '2026-12-22T10:00:00.000Z'): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.TODO,
    schema_version: '1.1.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: id, status: 'open', priority: 'normal', ...payload },
    field_locks: {},
    version_hlc: '0001',
    created_at: updatedAt,
    updated_at: updatedAt,
  };
}

test('computeTodoCounts excludes cancelled items from completion denominator', () => {
  const todos = [
    makeTodo('t1', { status: 'done' }),
    makeTodo('t2', { status: 'open' }),
    makeTodo('t3', { status: 'in_progress' }),
    makeTodo('t4', { status: 'cancelled' }),
  ];
  const counts = computeTodoCounts(todos);
  assert.deepEqual(counts, {
    all: 4,
    active: 2,
    in_progress: 1,
    done: 1,
    cancelled: 1,
    completionRate: 33,
  });
});

test('getTodoGroupKey routes overdue, today, tomorrow, future, none, done, cancelled accurately', () => {
  const now = new Date(2026, 11, 22, 10, 0, 0, 0);
  assert.equal(getTodoGroupKey(makeTodo('a', { status: 'done', due_at: buildDuePresetISO(-2, now) }), now), 'done');
  assert.equal(getTodoGroupKey(makeTodo('b', { status: 'cancelled', due_at: buildDuePresetISO(-2, now) }), now), 'cancelled');
  assert.equal(getTodoGroupKey(makeTodo('c', { due_at: buildDuePresetISO(-1, now) }), now), 'overdue');
  assert.equal(getTodoGroupKey(makeTodo('d', { due_at: buildDuePresetISO(0, now) }), now), 'today');
  assert.equal(getTodoGroupKey(makeTodo('e', { due_at: buildDuePresetISO(1, now) }), now), 'tomorrow');
  assert.equal(getTodoGroupKey(makeTodo('f', { due_at: buildDuePresetISO(4, now) }), now), 'future');
  assert.equal(getTodoGroupKey(makeTodo('g', { due_at: null }), now), 'none');
});

test('buildTodoGroups preserves canonical order and skips empty buckets', () => {
  const now = new Date(2026, 11, 22, 10, 0, 0, 0);
  const todos = [
    makeTodo('done', { status: 'done' }),
    makeTodo('future', { due_at: buildDuePresetISO(3, now) }),
    makeTodo('overdue', { due_at: buildDuePresetISO(-1, now) }),
  ];
  const groups = buildTodoGroups(todos, now);
  assert.deepEqual(
    groups.map((g) => g.key),
    ['overdue', 'future', 'done']
  );
});

test('sortTodos sorts by priority then due timestamp', () => {
  const now = new Date(2026, 11, 22, 10, 0, 0, 0);
  const list = [
    makeTodo('low', { priority: 'low', due_at: buildDuePresetISO(0, now) }),
    makeTodo('high-late', { priority: 'high', due_at: buildDuePresetISO(5, now) }),
    makeTodo('high-soon', { priority: 'high', due_at: buildDuePresetISO(1, now) }),
    makeTodo('legacy-urgent', { priority: 'urgent', due_at: null }),
    makeTodo('medium', { priority: 'normal', due_at: buildDuePresetISO(0, now) }),
  ];
  const sorted = sortTodos(list, 'priority');
  assert.deepEqual(
    sorted.map((t) => t.object_id),
    ['high-soon', 'high-late', 'legacy-urgent', 'medium', 'low']
  );
});

test('formatQuickDueLabel renders exact date labels instead of generic text', () => {
  const now = new Date(2026, 11, 22, 10, 0, 0, 0); // Tue Dec 22, 2026
  assert.equal(formatQuickDueLabel(null, now), null);
  assert.equal(formatQuickDueLabel(buildDuePresetISO(0, now), now), '今天');
  assert.equal(formatQuickDueLabel(buildDuePresetISO(1, now), now), '明天');
  assert.equal(formatQuickDueLabel(buildDuePresetISO(2, now), now), '后天');
  assert.equal(formatQuickDueLabel(buildNextMondayISO(now), now), '12月28日');
});
