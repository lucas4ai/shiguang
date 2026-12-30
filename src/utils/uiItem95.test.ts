import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Item 95 回归锁定（Owner 2026-12-30「表格视图…调整宽度目前好像不支持」）：
 * 列宽拖拽本身自 R12 已存在，缺的是可发现性与重置入口 —— 本测试锁定：
 * 1. 跨列边界热区 + hover/focus/拖拽态可见手柄（不再完全透明）；
 * 2. 双击手柄恢复单列默认宽度（pointerdown 被 preventDefault 后浏览器不派发 dblclick，走自判双击）；
 * 3. 表格设置「恢复默认列宽」只清 widths（保留列顺序/显隐/排序），无自定义宽度时禁用；
 * 4. 拖拽期间 body 禁选 + col-resize；列宽仍走同一 prefs.widths 持久化（不另起存储）；
 * 5. 移动端（<md）表格隐藏为卡片降级，不出现列宽热区。
 */

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const objectTable = read('src/components/shared/ObjectTable.tsx');
const model = read('src/components/shared/objectTableModel.ts');
const config = read('src/components/shared/TableConfigControl.tsx');

test('Item 95: 列宽手柄可发现 —— 跨边界热区 + 可见竖条 hover/focus/拖拽态', () => {
  assert.match(
    objectTable,
    /className="absolute -right-1 bottom-0 top-0 z-10 flex w-2 cursor-col-resize touch-none items-center justify-center focus-visible:outline-none"/,
    '热区 8px 跨列边界（-right-1 / w-2），不是 6px 全透明贴边'
  );
  assert.match(objectTable, /role="separator"/);
  assert.match(objectTable, /aria-valuenow=/);
  assert.match(objectTable, /aria-keyshortcuts="ArrowLeft ArrowRight"/);
  assert.match(objectTable, /title=\{`拖动调整「\$\{col\.label\}」列宽（双击恢复默认，键盘 ←\/→）`\}/);
  assert.match(objectTable, /group-hover\/th:bg-line-strong/, 'hover 表头显示列边界竖条');
  assert.match(objectTable, /group-focus-within\/th:bg-accent-solid\/70/, '键盘聚焦手柄可见');
  assert.match(objectTable, /resizingKey === column\.id\s*\?\s*'h-full bg-accent-solid'/, '拖拽中高亮整条边界');
  assert.match(objectTable, /data-resizing=\{resizingKey === column\.id \? 'true' : undefined\}/);
  assert.match(objectTable, /data-resizing-column=\{resizingKey \?\? undefined\}/);
  assert.match(objectTable, /className=\{`group\/th group relative/, 'th 提供 group/th 作用域（不与列拖拽 grip 的 group 冲突）');
});

test('Item 95: 双击手柄恢复单列默认宽度 + 拖拽态 body 禁选', () => {
  assert.match(objectTable, /lastResizeDownRef/, '自判双击（pointerdown preventDefault 后无 dblclick）');
  assert.match(objectTable, /now - last\.time < 400/);
  assert.match(objectTable, /applyResetColumn\(key\)/, '双击走重置单列');
  assert.match(objectTable, /resetColumnWidth\(columns, prefs\.hidden, prefs\.widths, selectable, key\)/);
  assert.match(objectTable, /document\.body\.style\.userSelect = 'none'/, '拖拽期间禁选文本');
  assert.match(objectTable, /document\.body\.style\.cursor = 'col-resize'/);
  assert.match(objectTable, /setResizingKey\(key\)/);
  assert.match(objectTable, /setResizingKey\(null\)/);
  assert.match(model, /export function resetColumnWidth/);
});

test('Item 95: 恢复默认列宽只清 widths（保留顺序/显隐/排序），与配置同一套 prefs 持久化', () => {
  assert.match(config, /const hasCustomWidths = Object\.keys\(prefs\.widths \?\? \{\}\)\.length > 0;/);
  assert.match(config, /data-table-reset-widths/);
  assert.match(config, /disabled=\{!hasCustomWidths\}/);
  assert.match(config, /const \{ widths: _drop, \.\.\.rest \} = prefs;\s*onPrefsChange\(rest\);/, '只移除 widths 字段');
  assert.match(config, /恢复默认列宽/);
  assert.match(config, /data-table-resize-hint/, '设置面板提示列宽拖拽/双击');
  // 列宽持久化仍走 ObjectTable 既有 storageKey（shiguang_columns_<name>）与 ColumnPrefs.widths。
  assert.match(objectTable, /updatePrefs\(\{ \.\.\.prefs, widths: next \}\)/);
  assert.match(model, /widths\?: Record<string, number>/);
  // 列拖拽重排仍只写 order（不与 widths 冲突）。
  assert.match(objectTable, /updatePrefs\(\{ \.\.\.prefs, order \}\)/);
  // 排序点击仍挂独立按钮（与手柄区域分离）。
  assert.match(objectTable, /data-sort-button=\{column\.id\}/);
  assert.match(objectTable, /data-column-drag-handle=\{column\.id\}/);
  assert.match(objectTable, /data-column-resize=\{column\.id\}/);
});

test('Item 95: 移动端保持卡片降级，不渲染列宽热区', () => {
  assert.match(objectTable, /className="relative hidden min-w-0 overflow-hidden rounded-xl border border-line bg-surface shadow-\[var\(--sg-shadow-card\)\] md:block"/, '表格 <md 隐藏（调用方渲染卡片）');
  assert.match(objectTable, /touch-none/, '手柄禁用触摸滚动/误触（仅 md+ 生效）');
});
