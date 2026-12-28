import test from 'node:test';
import assert from 'node:assert/strict';
import type { ShiguangObject } from '@shiguang/core';
import { buildLegendRanges, monthRangeKeys, weekRangeKeys } from './GlobalCalendarView';

const urn = (k: string) => `urn:shiguang:object:${k}:1`;
const mk = (id: string, spec: string, payload: Record<string, unknown>): ShiguangObject =>
  ({
    object_id: id,
    spec_urn: urn(spec),
    schema_version: 1,
    raw_entry_ids: [],
    tags: [],
    field_locks: {},
    version_hlc: '1',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    deleted_at: null,
    payload: { title: id, ...payload },
  }) as unknown as ShiguangObject;

test('monthRangeKeys covers the 42-cell grid starting Monday', () => {
  const range = monthRangeKeys({ year: 2026, month: 2 });
  assert.equal(range.kind, 'month');
  assert.equal(range.startKey, '2026-02-23');
  assert.equal(range.endKey, '2026-04-05');
});

test('weekRangeKeys covers Monday..Sunday around cursor day', () => {
  const range = weekRangeKeys({ year: 2026, month: 2, day: 4 });
  assert.equal(range.startKey, '2026-03-02');
  assert.equal(range.endKey, '2026-03-08');
});

test('buildLegendRanges aggregates entries per object type within the range', () => {
  const objects = [
    mk('e1', 'event', { start_at: '2026-03-03T10:00:00', end_at: '2026-03-03T11:00:00', status: 'scheduled' }),
    mk('e2', 'event', { start_at: '2026-05-03T10:00:00', end_at: '2026-05-03T11:00:00', status: 'scheduled' }),
    mk('t1', 'todo', { due_at: '2026-03-05', status: 'open' }),
    mk('b1', 'bill', { due_at: '2026-03-06', amount: 12, currency: 'CNY', status: 'unpaid' }),
    mk('c1', 'contact', { birthday: '03-07', status: 'active' }),
    mk('c2', 'contact', { birthday: '05-01', status: 'active' }),
  ];
  const range = monthRangeKeys({ year: 2026, month: 2 });
  const ranges = buildLegendRanges(objects, range, [urn('event'), urn('todo'), urn('bill'), urn('contact'), urn('note')]);
  const by = new Map(ranges.map((r) => [r.specUrn, r.entries]));
  assert.deepEqual(by.get(urn('event'))?.map((e) => e.objectId), ['e1']);
  assert.equal(by.get(urn('todo'))?.length, 1);
  assert.equal(by.get(urn('bill'))?.length, 1);
  assert.deepEqual(by.get(urn('contact'))?.map((e) => e.objectId), ['c1']);
  assert.equal(by.get(urn('note'))?.length ?? 0, 0);
  // 条目标题 = 对象标题，点击可直达详情
  assert.equal(by.get(urn('todo'))?.[0].title, 't1');
  assert.equal(by.get(urn('todo'))?.[0].obj.object_id, 't1');
});

test('legend visual mapping: each spec has a distinct icon (same source as calendar chips)', async () => {
  const { specCalendarVisual } = await import('./GlobalCalendarView');
  const specs = ['event', 'todo', 'bill', 'contact', 'note', 'task', 'idea', 'clip', 'media'];
  const icons = specs.map((s) => specCalendarVisual(urn(s)).icon);
  assert.equal(new Set(icons).size, specs.length, 'one dedicated icon per object type');
});
