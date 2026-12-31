import test from 'node:test';
import assert from 'node:assert/strict';
import { monthRangeKeys, weekRangeKeys } from './GlobalCalendarView';

const urn = (k: string) => `urn:shiguang:object:${k}:1`;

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

test('对象类型视觉映射：每个 spec 一个专属 icon（格子图标 / 面板分组同源）', async () => {
  const { specCalendarVisual } = await import('./GlobalCalendarView');
  const specs = ['event', 'todo', 'bill', 'contact', 'note', 'task', 'idea', 'clip', 'media'];
  const icons = specs.map((s) => specCalendarVisual(urn(s)).icon);
  assert.equal(new Set(icons).size, specs.length, 'one dedicated icon per object type');
});
