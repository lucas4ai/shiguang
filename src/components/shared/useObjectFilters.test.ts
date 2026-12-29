import test from 'node:test';
import assert from 'node:assert/strict';
import type { ShiguangObject } from '@shiguang/core';
import {
  describeCondition,
  matchesFilterState,
  matchesObjectFilters,
  normalizeFilterState,
  objectFieldValue,
  operatorsForField,
  type ObjectFilterField,
  type ObjectFilterState,
} from './useObjectFilters';

const obj = (payload: Record<string, unknown>, tags: string[] = []): ShiguangObject =>
  ({
    object_id: 'o1',
    spec_urn: 'urn:shiguang:object:todo:1',
    payload,
    tags,
  }) as unknown as ShiguangObject;

test('matchesObjectFilters: status / priority / tags real filtering', () => {
  const row = obj({ status: 'open', priority: 'high' }, ['work', 'home']);
  assert.equal(matchesObjectFilters(row, {}), true);
  assert.equal(matchesObjectFilters(row, { status: 'open' }), true);
  assert.equal(matchesObjectFilters(row, { status: 'done' }), false);
  assert.equal(matchesObjectFilters(row, { priority: 'high' }), true);
  assert.equal(matchesObjectFilters(row, { priority: 'low' }), false);
  assert.equal(matchesObjectFilters(row, { tags: 'work' }), true);
  assert.equal(matchesObjectFilters(row, { tags: 'missing' }), false);
  assert.equal(matchesObjectFilters(row, { status: 'open', priority: 'high', tags: 'home' }), true);
  assert.equal(matchesObjectFilters(row, { status: 'open', priority: 'low' }), false);
  assert.equal(matchesObjectFilters(row, { status: 'all' as string }), true);
});

test('matchesObjectFilters uses custom getFieldValue for derived fields', () => {
  const row = obj({ state: 'queued' });
  const getter = (o: ShiguangObject, key: string) =>
    key === 'state' ? String(o.payload.state) : objectFieldValue(o, key);
  assert.equal(matchesObjectFilters(row, { state: 'queued' }, getter), true);
  assert.equal(matchesObjectFilters(row, { state: 'running' }, getter), false);
});

const fields: ObjectFilterField[] = [
  { key: 'status', label: '状态', options: [{ value: 'open', label: '未完成' }, { value: 'done', label: '已完成' }] },
  { key: 'tags', label: '标签', options: [{ value: 'work', label: 'work' }], type: 'tags' },
  { key: 'due_at', label: '截止', options: [] },
  { key: 'title', label: '标题', options: [] },
];

test('operatorsForField returns type-appropriate operators', () => {
  assert.deepEqual(operatorsForField(fields[0]!), ['eq', 'ne', 'is_empty', 'not_empty']);
  assert.ok(operatorsForField(fields[1]!).includes('has_tag'));
  assert.ok(operatorsForField(fields[2]!).includes('within_days'));
  assert.ok(operatorsForField(fields[3]!).includes('contains'));
});

test('matchesFilterState: AND / OR, text contains, enum eq, tags has_tag', () => {
  const row = obj({ status: 'open', title: '写周报', due_at: '2026-12-30T09:00:00+08:00' }, ['work', 'urgent']);
  const andState: ObjectFilterState = {
    combinator: 'and',
    conditions: [
      { id: 'a', field: 'status', op: 'eq', value: 'open' },
      { id: 'b', field: 'title', op: 'contains', value: '周报' },
      { id: 'c', field: 'tags', op: 'has_tag', value: 'work' },
    ],
  };
  assert.equal(matchesFilterState(row, andState), true);
  assert.equal(
    matchesFilterState(row, { ...andState, conditions: [...andState.conditions, { id: 'd', field: 'status', op: 'eq', value: 'done' }] }),
    false
  );
  const orState: ObjectFilterState = {
    combinator: 'or',
    conditions: [
      { id: 'a', field: 'status', op: 'eq', value: 'done' },
      { id: 'b', field: 'tags', op: 'not_has_tag', value: 'home' },
    ],
  };
  assert.equal(matchesFilterState(row, orState), true);
  assert.equal(matchesFilterState(row, { combinator: 'and', conditions: [] }), true);
});

test('matchesFilterState: date operators (within_days / overdue / today / before / after)', () => {
  const now = new Date(2026, 11, 28, 10, 0, 0);
  const soon = obj({ due_at: '2026-12-30T09:00:00+08:00', status: 'open' });
  const past = obj({ due_at: '2026-12-20T09:00:00+08:00', status: 'open' });
  const today = obj({ due_at: '2026-12-28T18:00:00+08:00', status: 'open' });
  const within7 = {
    combinator: 'and' as const,
    conditions: [{ id: 'a', field: 'due_at', op: 'within_days' as const, value: '7' }],
  };
  assert.equal(matchesFilterState(soon, within7, undefined, now), true);
  assert.equal(matchesFilterState(past, within7, undefined, now), false);
  const overdue = { combinator: 'and' as const, conditions: [{ id: 'a', field: 'due_at', op: 'overdue' as const, value: '' }] };
  assert.equal(matchesFilterState(past, overdue, undefined, now), true);
  assert.equal(matchesFilterState(soon, overdue, undefined, now), false);
  const onToday = { combinator: 'and' as const, conditions: [{ id: 'a', field: 'due_at', op: 'today' as const, value: '' }] };
  assert.equal(matchesFilterState(today, onToday, undefined, now), true);
  const before = { combinator: 'and' as const, conditions: [{ id: 'a', field: 'due_at', op: 'before' as const, value: '2026-12-25' }] };
  assert.equal(matchesFilterState(past, before, undefined, now), true);
  assert.equal(matchesFilterState(soon, before, undefined, now), false);
});

test('normalizeFilterState migrates legacy single-field values and drops unknown fields/ops', () => {
  const legacy = normalizeFilterState({ status: 'open', tags: 'work', title: 'x' }, fields);
  assert.equal(legacy.combinator, 'and');
  assert.deepEqual(
    legacy.conditions.map((c) => [c.field, c.op, c.value]),
    [['status', 'eq', 'open'], ['tags', 'has_tag', 'work'], ['title', 'eq', 'x']]
  );
  const modern = normalizeFilterState(
    { combinator: 'or', conditions: [{ id: '1', field: 'status', op: 'eq', value: 'done' }, { field: 'ghost', op: 'eq', value: 'x' }] },
    fields
  );
  assert.equal(modern.combinator, 'or');
  assert.equal(modern.conditions.length, 1);
  assert.equal(modern.conditions[0]!.field, 'status');
});

test('describeCondition renders readable chip text', () => {
  assert.equal(
    describeCondition({ id: '1', field: 'status', op: 'eq', value: 'open' }, fields),
    '状态 等于 未完成'
  );
  assert.equal(
    describeCondition({ id: '1', field: 'due_at', op: 'within_days', value: '7' }, fields),
    '截止 7 天内'
  );
  assert.equal(
    describeCondition({ id: '1', field: 'tags', op: 'has_tag', value: 'work' }, fields),
    '标签 含标签 #work'
  );
});
