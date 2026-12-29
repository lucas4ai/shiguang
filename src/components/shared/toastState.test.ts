import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_VISIBLE_TOAST_LINES,
  appendToast,
  appendToastWithPin,
  groupToastLines,
  removeToast,
  removeToastLine,
  sliceToastLines,
  startToastDeadline,
  pauseToastDeadline,
  resumeToastDeadline,
  toastRemainingMs,
  isToastExpired,
  type ToastDeadlineFields,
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

test('appendToastWithPin keeps pinned undo batches when new notices overflow (P1-3)', () => {
  type P = T & { pinned: boolean };
  const pinnedBatch: P = { id: 'undo-1', text: '已新建 2 条', pinned: true };
  const notice1: P = { id: 'n1', text: 'notice', pinned: false };
  const notice2: P = { id: 'n2', text: 'notice', pinned: false };
  const notice3: P = { id: 'n3', text: 'notice', pinned: false };
  const notice4: P = { id: 'n4', text: 'notice', pinned: false };
  const start: P[] = [pinnedBatch, notice1, notice2, notice3];
  const { list, dropped } = appendToastWithPin<P>(start, notice4, (t) => t.pinned);
  // 4 条上限：新通知进来挤掉最旧的非撤销通知，pinned 批次永不丢。
  assert.deepEqual(list.map((t) => t.id), ['undo-1', 'n2', 'n3', 'n4']);
  assert.deepEqual(dropped.map((t) => t.id), ['n1']);
});

test('appendToastWithPin drops only non-pinned toasts and keeps canonical order', () => {
  type P = T & { pinned: boolean };
  const items: P[] = [
    { id: 'p1', text: 'batch1', pinned: true },
    { id: 'a', text: 'a', pinned: false },
    { id: 'b', text: 'b', pinned: false },
  ];
  const incoming: P = { id: 'c', text: 'c', pinned: false };
  const { list, dropped } = appendToastWithPin<P>(items, incoming, (t) => t.pinned, 3);
  assert.deepEqual(dropped.map((t) => t.id), ['a']);
  assert.deepEqual(list.map((t) => t.id), ['p1', 'b', 'c']);
});

test('appendToastWithPin returns everything when all toasts are pinned', () => {
  type P = T & { pinned: boolean };
  const items: P[] = [
    { id: 'p1', text: 'b1', pinned: true },
    { id: 'p2', text: 'b2', pinned: true },
  ];
  const incoming: P = { id: 'p3', text: 'b3', pinned: true };
  const { list, dropped } = appendToastWithPin<P>(items, incoming, (t) => t.pinned, 2);
  assert.deepEqual(dropped, []);
  assert.deepEqual(list.map((t) => t.id), ['p1', 'p2', 'p3']);
});

test('toast deadline: 30s window survives page switch (absolute deadline, not render reset)', () => {
  const started = startToastDeadline(30_000, 1_000);
  const toast: ToastDeadlineFields = { durationMs: 30_000, ...started };
  assert.equal(toast.expiresAt, 31_000);
  // 切页（卡片卸载）10s 后：剩余仍是 20s，不是重置回 30s。
  assert.equal(toastRemainingMs(toast, 11_000), 20_000);
  assert.equal(isToastExpired(toast, 30_999), false);
  assert.equal(isToastExpired(toast, 31_000), true);
});

test('toast deadline: pause freezes remaining, resume re-anchors absolute deadline', () => {
  const toast: ToastDeadlineFields = { durationMs: 30_000, ...startToastDeadline(30_000, 0) };
  const paused = { ...toast, ...pauseToastDeadline(toast, 10_000) };
  assert.equal(paused.expiresAt, undefined);
  assert.equal(paused.pausedMs, 20_000);
  // 暂停期间不 pointer 过期；剩余时间冻结。
  assert.equal(isToastExpired(paused, 999_999), false);
  assert.equal(toastRemainingMs(paused, 500_000), 20_000);

  const resumed = { ...paused, ...resumeToastDeadline(paused, 50_000) };
  assert.equal(resumed.pausedMs, undefined);
  assert.equal(resumed.expiresAt, 70_000);
  assert.equal(toastRemainingMs(resumed, 60_000), 10_000);
  assert.equal(isToastExpired(resumed, 70_000), true);

  // 无截止时间的 toast：paused/resume 都是空操作。
  const plain: ToastDeadlineFields = { durationMs: 0 };
  assert.equal(startToastDeadline(0, 100).expiresAt, undefined);
  assert.deepEqual(pauseToastDeadline(plain, 100), {});
  assert.equal(isToastExpired(plain, 999_999), false);
});
