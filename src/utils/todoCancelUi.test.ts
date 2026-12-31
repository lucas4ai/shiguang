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
const boardCard = read('src/components/todo/TodoBoardCard.tsx');
const workspace = read('src/features/ObjectWorkspace.tsx');
const homePanel = read('src/features/home/HomeDigestPanel.tsx');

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

test('ObjectCard / TodoBoardCard: 勾选框对终态统一走 nextTodoStatusFromCheckbox', () => {
  assert.match(objectCard, /nextTodoStatusFromCheckbox\(status\)/);
  assert.match(boardCard, /nextTodoStatusFromCheckbox\(status\)/);
});

test('ObjectWorkspace 详情 hero: 已取消待办显示「重新打开待办」，不显示「完成待办」', () => {
  assert.match(workspace, /const cancelled = status === 'cancelled';/);
  assert.match(workspace, /aria-label=\{closed \? '重新打开待办' : '完成待办'\}/);
  assert.match(workspace, /\{cancelled && <Ban/);
  assert.doesNotMatch(workspace, /aria-label=\{done \? '重新打开待办' : '完成待办'\}/);
});

test('HomeDigestPanel: 「今天要处理的」行构建已抽到可单测的 homeDigestRows 模块', () => {
  assert.match(homePanel, /from '\.\/homeDigestRows'/);
  assert.match(homePanel, /buildHomeDigestRows\(reminders, objects, new Date\(\)\)/);
});
