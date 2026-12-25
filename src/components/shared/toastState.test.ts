import test from 'node:test';
import assert from 'node:assert/strict';
import { appendToast, removeToast, type ToastIdentity } from './toastState';

interface T extends ToastIdentity {
  text: string;
}

test('appendToast keeps simultaneously arriving toasts', () => {
  const first: T = { id: 'a', text: '已保存原件' };
  const second: T = { id: 'b', text: '已完成 AI 处理' };
  const one = appendToast<T>([], first);
  assert.deepEqual(one.list.map((t) => t.id), ['a']);
  const two = appendToast<T>(one.list, second);
  assert.deepEqual(two.list.map((t) => t.id), ['a', 'b']);
  assert.deepEqual(two.dropped, []);
});

test('appendToast replaces the same id instead of duplicating', () => {
  const list: T[] = [
    { id: 'a', text: 'old' },
    { id: 'b', text: 'other' },
  ];
  const next = appendToast<T>(list, { id: 'a', text: 'new' });
  assert.deepEqual(next.list.map((t) => t.id), ['b', 'a']);
  assert.equal(next.list.find((t) => t.id === 'a')?.text, 'new');
});

test('appendToast drops the oldest toast beyond the stack cap', () => {
  const list: T[] = [
    { id: 'a', text: '1' },
    { id: 'b', text: '2' },
  ];
  const next = appendToast<T>(list, { id: 'c', text: '3' }, 2);
  assert.deepEqual(next.dropped.map((t) => t.id), ['a']);
  assert.deepEqual(next.list.map((t) => t.id), ['b', 'c']);
});

test('removeToast only removes the matching id', () => {
  const list: T[] = [
    { id: 'a', text: '1' },
    { id: 'b', text: '2' },
  ];
  assert.deepEqual(removeToast(list, 'a').map((t) => t.id), ['b']);
  assert.deepEqual(removeToast(list, 'missing').map((t) => t.id), ['a', 'b']);
});
