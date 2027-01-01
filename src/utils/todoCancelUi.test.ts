import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * 回归锁定（Owner 反馈：已取消的待办仍在提示「点完成」）。
 *
 * 取消（cancelled）是独立于完成（done）的终态：任何界面都不该对已取消待办
 * 提供「完成」动作 / 提示。逻辑口径由 todoDates.test.ts / homeDigest.test.ts /
 * composerSuggestions.test.ts 覆盖，这里锁组件层不变量（JSX 无法单测）。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const todoRow = read('src/components/todo/TodoRow.tsx');
const todoView = read('src/features/todo/TodoView.tsx');
const objectCard = read('src/components/ObjectCard.tsx');
const workspace = read('src/features/ObjectWorkspace.tsx');

test('TodoRow: 「完成」快捷动作只对活跃待办提供（终态只给重新打开）', () => {
  assert.match(todoRow, /if \(!isClosed\) quickActions\.push\(\{ key: 'done', label: '完成'/);
  assert.doesNotMatch(todoRow, /if \(status !== 'done'\) quickActions\.push/);
  assert.match(todoRow, /nextTodoStatusFromCheckbox\(status\)/);
});

test('TodoView: 待办页改由 DataView 渲染后，终态重开语义由共享卡片/详情承担（不自写 done→open 判断）', () => {
  // Item 134：TodoView 不再渲染自写勾选框列；终态重开语义在 TodoRow / TodoBoardCard / ObjectWorkspace 锁定
  assert.doesNotMatch(todoView, /status === 'done' \? 'open' : 'done'/);
  assert.match(todoView, /<ObjectPage/);
  assert.match(todoView, /createTodoSchema\(\{ onSetTodoStatus, onToggleSubtasks, isSubtasksExpanded \}\)/);
  assert.doesNotMatch(todoView, /sg-todo-check/);
});

test('ObjectCard: 勾选框对终态统一走 nextTodoStatusFromCheckbox（旧 TodoBoardCard 已删）', () => {
  assert.match(objectCard, /nextTodoStatusFromCheckbox\(status\)/);
  assert.equal(fs.existsSync(path.join(root, 'src/components/todo/TodoBoardCard.tsx')), false, '旧 TodoBoardCard 已删');
  assert.match(read('src/features/todo/todoSchema.ts'), /nextTodoStatusFromCheckbox\(status\)/, 'DataView 行内勾选（schema renderTitleLeading）同一出口');
});

test('ObjectWorkspace 详情 hero: 已取消待办显示「重新打开待办」，不显示「完成待办」', () => {
  assert.match(workspace, /const cancelled = status === 'cancelled';/);
  assert.match(workspace, /aria-label=\{closed \? '重新打开待办' : '完成待办'\}/);
  assert.match(workspace, /\{cancelled && <Ban/);
  assert.doesNotMatch(workspace, /aria-label=\{done \? '重新打开待办' : '完成待办'\}/);
});

test('记录页：待处理行构建由纯函数 buildHomeFacts（useHomeFacts）承担（Item 164：旧 HomeDigestPanel/homeDigestRows 已删）', () => {
  assert.match(read('src/features/home/useHomeFacts.ts'), /export function buildHomeFacts/);
  assert.match(read('src/features/home/RecordPage.tsx'), /data-home-block="pending"/);
});
