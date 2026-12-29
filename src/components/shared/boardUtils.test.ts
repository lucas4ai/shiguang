import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBoardPending,
  boardColumnOfItem,
  resolveBoardDropTarget,
  type BoardColumnData,
} from './boardUtils';

interface Item {
  id: string;
}

const columns: BoardColumnData<Item>[] = [
  { id: 'open', items: [{ id: 'a' }, { id: 'b' }] },
  { id: 'doing', items: [{ id: 'c' }] },
  { id: 'done', items: [] },
];
const getId = (item: Item) => item.id;

test('applyBoardPending moves an item into the pending target column without losing others', () => {
  const next = applyBoardPending(columns, { a: 'done' }, getId);
  assert.deepEqual(next[0]!.items.map(getId), ['b']);
  assert.deepEqual(next[1]!.items.map(getId), ['c']);
  assert.deepEqual(next[2]!.items.map(getId), ['a']);
  // 原列不被就地修改
  assert.deepEqual(columns[0]!.items.map(getId), ['a', 'b']);
});

test('applyBoardPending keeps items in place when the target column is filtered out', () => {
  const next = applyBoardPending(columns, { a: 'ghost' }, getId);
  assert.deepEqual(next[0]!.items.map(getId), ['a', 'b']);
  assert.deepEqual(next[2]!.items, []);
});

test('applyBoardPending returns a fresh copy with empty pending', () => {
  const next = applyBoardPending(columns, {}, getId);
  assert.notEqual(next, columns);
  assert.notEqual(next[0], columns[0]);
  assert.deepEqual(next.map((col) => col.items.map(getId)), [['a', 'b'], ['c'], []]);
});

test('boardColumnOfItem honours pending optimistic target first', () => {
  assert.equal(boardColumnOfItem(columns, 'a', getId), 'open');
  assert.equal(boardColumnOfItem(columns, 'a', getId, { a: 'done' }), 'done');
  assert.equal(boardColumnOfItem(columns, 'a', getId, { a: 'ghost' }), 'open');
  assert.equal(boardColumnOfItem(columns, 'nope', getId), null);
});

test('resolveBoardDropTarget accepts column ids and item ids', () => {
  assert.equal(resolveBoardDropTarget(columns, 'done', getId), 'done');
  assert.equal(resolveBoardDropTarget(columns, 'c', getId), 'doing');
  assert.equal(resolveBoardDropTarget(columns, null, getId), null);
  assert.equal(resolveBoardDropTarget(columns, 'unknown', getId), null);
  // pending 中的条目被解析到其乐观列
  assert.equal(resolveBoardDropTarget(columns, 'a', getId, { a: 'done' }), 'done');
});
