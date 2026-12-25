import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_VISIBLE_TOAST_LINES,
  appendToast,
  groupToastLines,
  removeToast,
  removeToastLine,
  sliceToastLines,
  type ToastIdentity,
  type ToastLine,
} from './toastState';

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


test('sliceToastLines shows at most 4 lines and reports the hidden overflow', () => {
  const lines: ToastLine[] = Array.from({ length: 6 }, (_, i) => ({
    action: 'created' as const,
    specLabel: '待办',
    text: `待办 ${i}`,
    objectId: `obj_${i}`,
  }));
  const small = sliceToastLines(lines.slice(0, 3));
  assert.equal(small.visible.length, 3);
  assert.equal(small.hiddenCount, 0);
  const sliced = sliceToastLines(lines);
  assert.equal(sliced.visible.length, MAX_VISIBLE_TOAST_LINES);
  assert.equal(sliced.hiddenCount, 2);
  assert.equal(sliced.visible[0]!.objectId, 'obj_0');
});

test('removeToastLine removes one viewed line by index or objectId', () => {
  const lines: ToastLine[] = [
    { action: 'created', specLabel: '待办', text: 'A', objectId: 'obj_a' },
    { action: 'created', specLabel: '联系人', text: 'B', objectId: 'obj_b' },
    { action: 'updated', specLabel: '账单', text: 'C', objectId: 'obj_c' },
  ];
  assert.deepEqual(
    removeToastLine(lines, { index: 1 }).map((l) => l.objectId),
    ['obj_a', 'obj_c']
  );
  assert.deepEqual(
    removeToastLine(lines, { objectId: 'obj_a' }).map((l) => l.objectId),
    ['obj_b', 'obj_c']
  );
  // 不存在的行保持原样。
  assert.equal(removeToastLine(lines, { objectId: 'missing' }).length, 3);
});

test('groupToastLines groups by action in canonical order with per-group overflow', () => {
  const lines: ToastLine[] = [
    { action: 'updated', specLabel: '账单', text: '账单A（145 CNY）', objectId: 'obj_1' },
    { action: 'created', specLabel: '待办', text: '待办B（截止 12-28 周一、紧急）', objectId: 'obj_2' },
    { action: 'created', specLabel: '联系人', text: '张三（生日 03-05）', objectId: 'obj_3' },
    { action: 'deleted', specLabel: '待办', text: '重复C', objectId: 'obj_4' },
    { action: 'reminded', specLabel: '待办', text: '提醒：待办「交周报」已到提醒时间', objectId: 'obj_5' },
  ];
  const groups = groupToastLines(lines);
  assert.deepEqual(
    groups.map((g) => g.label),
    ['新增', '更新', '删除', '到点提醒']
  );
  assert.equal(groups[0]!.lines.length, 2);
  assert.equal(groups[1]!.lines.length, 1);
  assert.equal(groups[2]!.lines.length, 1);
  // 组内超 4 行截断并带「等 N 条」计数。
  const manyCreated: ToastLine[] = Array.from({ length: 6 }, (_, i) => ({
    action: 'created' as const,
    specLabel: '待办',
    text: `待办 ${i}`,
    objectId: `obj_m_${i}`,
  }));
  const capped = groupToastLines(manyCreated);
  assert.equal(capped.length, 1);
  assert.equal(capped[0]!.lines.length, MAX_VISIBLE_TOAST_LINES);
  assert.equal(capped[0]!.hiddenCount, 2);
  assert.deepEqual(groupToastLines([]), []);
});
