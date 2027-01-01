import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  cellEditorCommitValue,
  cellEditorValueOf,
  isCellEditable,
} from '../components/dataview/DataViewCellEditor';
import {
  SELECTION_COL_WIDTH,
  isGroupCollapsed,
  toggleGroupCollapsed,
} from '../components/dataview/DataViewTable';
import { createTodoSchema } from '../features/todo/todoSchema';
import { createBillSchema } from '../features/bill/billSchema';
import { createIdeaSchema } from '../features/idea/ideaSchema';
import { ideaSchema } from '../features/idea/ideaSchema';
import { mediaSchema } from '../features/media/mediaSchema';
import { contactSchema } from '../features/contact/contactSchema';
import type { ShiguangObject } from '@shiguang/core';

/**
 * Item 157（DataView 阶段 3 · Notion 式六项交互 §24.6.1 + 对齐收尾）验收回归：
 * A. 行选择：可选选择列 / 全选 indeterminate / 行 checkbox / 计数 / 清除 / Shift·Ctrl 语义 / 可见行口径；
 * B. `+ 新建行`：表尾 + 分组每组末行入口 → ObjectPage 内 pane ObjectFormModal（分组预填，无内联输入）；
 * C. 表头列菜单：六项动作（sort-asc/sort-desc/hide/group/fields/autofit）+ 写回 view 状态 + Esc 归还焦点；
 * D. 右键菜单：role=menu / 单元格与分组行动作 / Esc+外部点击关闭 / 焦点归还 / 不拦截 checkbox·手柄·输入；
 * E. inline 编辑：可写判定（todo status ✓ / bill status ✗ / tags ✗）+ 提交/Esc/Enter + 双击不冒泡；
 * F. 分组折叠 + 选择联动：折叠隐藏行不计入计数但选中保留 + 每组选中计数在总计数前；
 * G. `--text-tag` 构建变量修复（@theme static 强制输出）+ DataView CSS 段。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const css = read('src/index.css');
const tableSrc = read('src/components/dataview/DataViewTable.tsx');
const dataViewSrc = read('src/components/dataview/DataView.tsx');
const objectPageSrc = read('src/features/ObjectPage.tsx');
const cellEditorSrc = read('src/components/dataview/DataViewCellEditor.tsx');
const columnMenuSrc = read('src/components/dataview/DataViewColumnMenu.tsx');
const contextMenuSrc = read('src/components/dataview/DataViewContextMenu.tsx');

const todoObj = {
  object_id: 'acc_todo_open',
  spec_urn: 'urn:shiguang:object:todo:1',
  schema_version: '1.0.0',
  raw_entry_ids: [],
  tags: [],
  privacy: { local_only: false, allow_vector: true },
  payload: { title: '待办 A', status: 'open', priority: 'high' },
  field_locks: {},
  version_hlc: '1',
  created_at: '',
  updated_at: '',
} as unknown as ShiguangObject;

const billObj = {
  object_id: 'acc_bill_1',
  spec_urn: 'urn:shiguang:object:bill:1',
  schema_version: '1.0.0',
  raw_entry_ids: [],
  tags: [],
  privacy: { local_only: false, allow_vector: true },
  payload: { title: '账单 A', status: 'unpaid', amount: 100 },
  field_locks: {},
  version_hlc: '1',
  created_at: '',
  updated_at: '',
} as unknown as ShiguangObject;

test('157-A: 行选择 — 可选选择列（center / indeterminate / Shift 范围 / Ctrl·Cmd / 已选计数 / 清除），计数与全选按可见行语义', () => {
  assert.equal(SELECTION_COL_WIDTH, 36);
  // DOM 契约钩子（冻结 contract DOM_CONTRACT）
  assert.match(tableSrc, /data-dataview-selection-bar/);
  assert.match(tableSrc, /data-selection-toggle/);
  assert.match(tableSrc, /aria-pressed=\{selectionOn\}/);
  assert.match(tableSrc, /data-selection-col/);
  assert.match(tableSrc, /data-column-align="center"/);
  assert.match(tableSrc, /data-select-all/);
  assert.match(tableSrc, /data-row-select=\{id\}/);
  assert.match(tableSrc, /data-selection-count/);
  assert.match(tableSrc, /data-selection-clear/);
  assert.match(tableSrc, /已选 \{selectedVisibleCount\} \/ 共 \{visibleIds\.length\}/);
  // 表头全选 indeterminate + 行复选框 aria-label
  assert.match(tableSrc, /selectAllRef\.current\.indeterminate = someSelected/);
  assert.match(tableSrc, /aria-label=\{`选择 \$\{schema\.getTitle\(obj\)\}`\}/);
  // Shift 范围 + Ctrl/Cmd 切换（additive）/ 普通点击切换
  assert.match(tableSrc, /mods\.shift && anchorIdRef\.current/);
  assert.match(tableSrc, /visibleIds\.slice\(lo, hi \+ 1\)/);
  assert.match(tableSrc, /shift: event\.shiftKey/);
  assert.match(tableSrc, /additive: event\.ctrlKey \|\| event\.metaKey/);
  // 选择列不进入 data-column-key / data-cell-key 度量（不破坏对齐矩阵）
  const selectionCellBlock = tableSrc.slice(tableSrc.indexOf('data-selection-col'), tableSrc.indexOf('data-selection-col') + 600);
  assert.ok(!selectionCellBlock.includes('data-cell-key'), '选择列 td 不得带 data-cell-key');
  // 全选/计数按可见行（分组折叠隐藏行不计数，但选中状态保留）
  assert.match(tableSrc, /const selectedVisibleCount = visibleIds\.filter\(\(id\) => selectedSet\.has\(id\)\)\.length/);
  assert.match(tableSrc, /setSelectedIds\(\(prev\) => prev\.filter\(\(id\) => !visibleIds\.includes\(id\)\)\)/);
  // 行 checkbox 行内点击不冒泡到 tr（不破坏行点击/拖拽）
  assert.match(tableSrc, /onClick=\{\(event\) => \{\s*event\.stopPropagation\(\);\s*handleRowSelect\(id, \{/);
  // hover/focus 显示（选中/半选常显；触控常显）
  assert.match(css, /\.sg-row-select\s*\{[\s\S]{0,80}opacity:\s*0;/);
  assert.match(css, /\[data-dataview-row\]:hover \.sg-row-select,[\s\S]{0,120}opacity:\s*1;/);
  assert.match(css, /\.sg-row-select:checked/);
  assert.match(css, /@media \(hover: none\)\s*\{\s*\.sg-row-select\s*\{\s*opacity:\s*1;/);
});

test('157-B: `+ 新建行` — 表尾 / 分组每组末行入口 → ObjectFormModal（分组预填 groupBy 值），表内无内联输入', () => {
  assert.match(tableSrc, /data-dataview-new-row/);
  assert.match(tableSrc, /data-new-row-group=\{groupValue\}/);
  assert.match(tableSrc, /const prefill =\s*\n?\s*view\.groupBy && groupValue !== undefined && groupValue !== ''\s*\n?\s*\? \{ \[view\.groupBy\]: groupValue \}/);
  // 分组时每组末行；未分组时表尾一行
  assert.match(tableSrc, /\{collapsed \? null : group\.items\.map\(renderRow\)\}\s*\n?\s*\{newRowRow\(group\.value\)\}/);
  assert.match(tableSrc, /\{!groups \? newRowRow\(\) : null\}/);
  // 空态入口（DataView 空态 children）+ 手机端入口不抢 desktop 契约钩子
  assert.match(dataViewSrc, /data-dataview-new-row/);
  assert.match(dataViewSrc, /\{newRowAction\}/);
  assert.match(tableSrc, /data-dataview-new-row-mobile/);
  // 表内不得出现内联文本输入框（§26.1）；新建行走宿主弹窗
  assert.ok(!tableSrc.includes('<textarea'), 'DataViewTable 不得内联文本输入');
  assert.ok(!/data-dataview-new-row[\s\S]{0,200}<input/.test(tableSrc), '新建行入口不得内联 input');
  // ObjectPage：pane 内 ObjectFormModal + 分组值 initialPayload 预填
  assert.match(objectPageSrc, /<ObjectFormModal/);
  assert.match(objectPageSrc, /initialSpecUrn=\{schema\.specUrn\}/);
  assert.match(objectPageSrc, /initialPayload=\{newRowForm\.prefill\}/);
  assert.match(objectPageSrc, /onCreateRow=\{readOnly \? undefined : handleCreateRow\}/);
  assert.match(objectPageSrc, /setNewRowForm\(\{ prefill \}\)/);
  assert.ok(!objectPageSrc.includes('<textarea'), 'ObjectPage 无内联输入');
  // DataView 透传 onCreateRow + onMutate（inline 编辑）
  assert.match(dataViewSrc, /onCreateRow\?: \(prefill\?: Record<string, unknown>\) => void;/);
  assert.match(dataViewSrc, /onMutate=\{mutate\}/);
  assert.match(dataViewSrc, /onCreateRow=\{onCreateRow\}/);
});

test('157-C: 表头列菜单 — 六项动作（asc/desc/hide/group/fields/autofit）+ 写回 view.sort/fields.hidden/groupBy/widths + Esc 焦点归还', () => {
  for (const action of ['sort-asc', 'sort-desc', 'hide', 'group', 'fields', 'autofit']) {
    assert.ok(columnMenuSrc.includes(`action: '${action}'`), `列菜单缺少动作 ${action}`);
  }
  assert.match(columnMenuSrc, /data-column-menu/);
  assert.match(columnMenuSrc, /role="menu"/);
  assert.match(columnMenuSrc, /role="menuitem"/);
  assert.match(columnMenuSrc, /data-column-action=\{item\.action\}/);
  assert.match(columnMenuSrc, /event\.key === 'Escape'[\s\S]{0,160}onClose\(true\)/);
  assert.match(columnMenuSrc, /event\.key === 'ArrowDown' \|\| event\.key === 'ArrowUp'/);
  assert.match(columnMenuSrc, /disabled: groupDisabled/);
  assert.match(columnMenuSrc, /groupReason \?\? '该字段不支持分组'/);
  // DataViewTable 接线：hover/focus/右键开菜单 + 写回视图状态
  assert.match(tableSrc, /<DataViewColumnMenu/);
  assert.match(tableSrc, /data-column-menu-trigger=\{def\.key\}/);
  assert.match(tableSrc, /aria-haspopup="menu"/);
  assert.match(tableSrc, /aria-expanded=\{isMenuOpen\}/);
  assert.match(tableSrc, /onMouseEnter=\{\(\) => \{\s*\n?\s*if \(!readOnly\) setOpenMenuKey\(def\.key\);/);
  assert.match(tableSrc, /onContextMenu=\{\(event\) => \{\s*\n?\s*if \(readOnly\) return;\s*\n?\s*event\.preventDefault\(\);/);
  // hideField → fields.hidden；applySort → view.sort；toggleGroupByField → groupBy；autofit → commitWidth
  assert.match(tableSrc, /onViewChange\(\{ fields: \{ hidden \} \}\)/);
  assert.match(tableSrc, /onViewChange\(\{ sort: \[\{ field: key, direction \}, \.\.\.rest\]\.slice\(0, 3\) \}\)/);
  assert.match(tableSrc, /if \(current\.groupBy === key\) \{\s*\n?\s*onViewChange\(\{ groupBy: null \}\);/);
  assert.match(tableSrc, /onViewChange\(\{ groupBy: key \}\)/);
  assert.match(tableSrc, /supportsGroupBy\(schema, current\.type\) && groupableFieldsOf\(schema\)\.some/);
  assert.match(tableSrc, /commitWidth\(def\.key, autoFitColumnWidth\(schema, def, rows, ctx\)\)/);
  // 字段配置复用工具条既有面板（不新造状态源）
  assert.match(tableSrc, /openFieldConfigPanel/);
  assert.match(tableSrc, /\[data-dataview-toolbar-btn="fields"\]/);
  // 列头点击循环排序 + aria-sort 保留
  assert.match(tableSrc, /aria-sort=\{ariaSort\}/);
  assert.match(tableSrc, /cycleSort\(def\.key\)/);
  assert.match(css, /\.sg-dataview-col-menu-trigger\s*\{[\s\S]{0,40}opacity:\s*0;/);
  assert.match(css, /\.sg-dataview-menu\s*\{[\s\S]{0,160}position:\s*absolute;[\s\S]{0,160}z-index:\s*30;/);
});

test('157-D: 右键菜单 — role=menu / 单元格与分组行动作 / Esc+外部点击关闭 / 焦点归还 / 不拦截 checkbox·手柄·输入', () => {
  assert.match(contextMenuSrc, /data-dataview-context-menu/);
  assert.match(contextMenuSrc, /role="menu"/);
  assert.match(contextMenuSrc, /role="menuitem"/);
  assert.match(contextMenuSrc, /data-context-action=\{action\.id\}/);
  assert.match(contextMenuSrc, /window\.addEventListener\('keydown', onKeyDown, true\)/);
  assert.match(contextMenuSrc, /window\.addEventListener\('mousedown', onPointerDown, true\)/);
  assert.match(contextMenuSrc, /event\.key === 'Escape'/);
  assert.match(tableSrc, /<DataViewContextMenu/);
  // 单元格动作：open / copy / hide / group / sort(+sort-desc)；分组行：toggle-group
  for (const id of ['open', 'copy', 'hide', 'group', 'sort', 'sort-desc', 'toggle-group']) {
    assert.ok(tableSrc.includes(`id: '${id}'`), `右键菜单缺少动作 ${id}`);
  }
  assert.match(tableSrc, /label: '打开详情'/);
  assert.match(tableSrc, /label: '复制值'/);
  assert.match(tableSrc, /label: collapsed \? '展开分组' : '折叠分组'/);
  assert.match(tableSrc, /label: '隐藏此列'/);
  assert.match(tableSrc, /label: grouped \? '取消分组' : '按此列分组'/);
  // Esc 关闭后焦点归还（td focusable）
  assert.match(tableSrc, /const closeContextMenu = useCallback\(\(\) => \{[\s\S]{0,220}ctxFocusRef\.current[\s\S]{0,120}\.focus\(\)/);
  assert.match(tableSrc, /tabIndex=\{-1\}/);
  assert.match(tableSrc, /ctxFocusRef\.current = host;/);
  // 不拦截 checkbox / 手柄 / 输入 / 编辑器
  const guard = "input, textarea, select, button, [data-drag-handle], [data-cell-editor]";
  assert.ok(tableSrc.split(guard).length - 1 >= 2, 'tr 与 td 右键均需过滤 checkbox/手柄/输入');
  assert.match(tableSrc, /target\.closest\('td\[data-cell-key\]'\)\) return;/);
  // 分组行右键
  assert.match(tableSrc, /onContextMenu=\{\(event\) => onContextMenu\?\.\(event, group\.value\)\}/);
  // 剪贴板 guard 降级
  assert.match(tableSrc, /navigator\.clipboard/);
  assert.match(tableSrc, /try \{\s*\n?\s*await clip\.writeText\(text\);/);
});

test('157-E: inline 编辑 — 可写判定（todo status ✓ / bill status ✗ / tags·subtasks ✗）+ 提交/Esc/Enter + 双击不冒泡', () => {
  const todoSchema = createTodoSchema({ onSetTodoStatus: () => undefined });
  assert.equal(isCellEditable(todoSchema, { key: 'status', kind: 'status', writable: true }), true);
  // priority 可写标记但不在 writableFields 集合 → 不可 inline 编辑
  assert.equal(isCellEditable(todoSchema, { key: 'priority', kind: 'priority', writable: true }), false);
  assert.equal(isCellEditable(todoSchema, { key: 'title', kind: 'text' }), false);
  // 只读对象（无 writeField / 空 writableFields）
  assert.equal(isCellEditable(contactSchema, { key: 'status', kind: 'status' }), false);
  assert.equal(isCellEditable(contactSchema, { key: 'title', kind: 'text' }), false);
  // 账单：writeField 支持 status→paid，但字段 writable:false → 不进 inline 编辑（验收冻结口径）
  const billSchema = createBillSchema({ onMarkPaid: () => undefined });
  assert.equal(isCellEditable(billSchema, { key: 'status', kind: 'status', writable: false }), false);
  // 灵感 status 可写
  const ideaWritable = createIdeaSchema({ onSetMaturity: () => undefined });
  assert.equal(isCellEditable(ideaWritable, { key: 'status', kind: 'status', writable: true }), true);
  // tags / subtasks kind 不支持 inline 编辑（本轮按只读处理）
  assert.equal(isCellEditable(todoSchema, { key: 'tags', kind: 'tags' }), false);
  assert.equal(isCellEditable(todoSchema, { key: 'subtasks', kind: 'subtasks' }), false);
  // 只读模式（canMutate=false）禁止编辑
  assert.equal(isCellEditable(todoSchema, { key: 'status', kind: 'status', writable: true }, false), false);

  // 编辑器取值 / 提交值
  assert.equal(cellEditorValueOf(todoSchema, todoSchema.fields.find((f) => f.key === 'status')!, todoObj), 'open');
  assert.equal(cellEditorValueOf(billSchema, billSchema.fields.find((f) => f.key === 'status')!, billObj), 'unpaid');
  assert.equal(cellEditorCommitValue({ kind: 'bool' }, 'true'), 'true');
  assert.equal(cellEditorCommitValue({ kind: 'text' }, '备注'), '备注');
  assert.equal(cellEditorCommitValue({ kind: 'datetime' }, ''), '');

  // 编辑器交互：Esc 取消 / Enter 提交 / 失焦提交（Esc 后不再提交）
  assert.match(cellEditorSrc, /data-cell-editor/);
  assert.match(cellEditorSrc, /event\.key === 'Enter'[\s\S]{0,120}finish\(true\)/);
  assert.match(cellEditorSrc, /event\.key === 'Escape'[\s\S]{0,120}finish\(false\)/);
  assert.match(cellEditorSrc, /onBlur: \(\) => finish\(true\)/);
  assert.match(cellEditorSrc, /if \(doneRef\.current\) return;/);
  assert.match(cellEditorSrc, /boardDragWritable\(schema, def\.key, true\)/);
  assert.match(cellEditorSrc, /style: \{ font: 'inherit', lineHeight: 'inherit', color: 'inherit' \}/);

  // 表格接线：td focusable + 双击/Enter 进编辑 + 可写单元格单击不打开详情（不可写仍冒泡 onOpen）
  assert.match(tableSrc, /const editable = canMutate && isCellEditable\(schema, def, canMutate\)/);
  assert.match(tableSrc, /data-cell-editable=\{editable \? 'true' : undefined\}/);
  assert.match(tableSrc, /data-cell-editing=\{isEditing \? 'true' : undefined\}/);
  assert.match(tableSrc, /if \(editable\) \{\s*\n?\s*event\.stopPropagation\(\);\s*\n?\s*event\.currentTarget\.focus\(\);/);
  assert.match(tableSrc, /onDoubleClick=\{\(event\) => \{\s*\n?\s*if \(!editable\) return;\s*\n?\s*event\.preventDefault\(\);\s*\n?\s*event\.stopPropagation\(\);\s*\n?\s*beginCellEdit\(id, def\.key\);/);
  assert.match(tableSrc, /event\.key === 'Enter' && editable/);
  assert.match(tableSrc, /<DataViewCellEditor/);
  assert.match(tableSrc, /onCommit=\{\(value\) => commitCellEdit\(obj, def\.key, value\)\}/);
  assert.match(tableSrc, /onCancel=\{\(\) => cancelCellEdit\(id, def\.key\)\}/);
  // 写回：onMutate 优先，回退 schema.writeField
  assert.match(tableSrc, /const mutate =\s*\n?\s*onMutate \?\?[\s\S]{0,180}schema\.writeField/);
  assert.match(tableSrc, /await mutate\(obj, fieldKey, value\)/);
});

test('157-F: 分组折叠 + 选择联动 — 折叠隐藏行不计入计数但选中保留；组头选中计数在总计数之前', () => {
  assert.match(tableSrc, /const visibleRows = useMemo\(\(\) => \{[\s\S]{0,320}if \(!collapsed\) for \(const obj of group\.items\) out\.push\(obj\)/);
  assert.match(tableSrc, /const groupSelected = group\.items\.filter\(\(obj\) =>\s*\n?\s*selectedSet\.has\(schema\.getId\(obj\)\)\s*\n?\s*\)\.length/);
  assert.match(tableSrc, /data-group-selected-count=\{group\.value\}/);
  assert.match(tableSrc, /已选 \{selectedCount\}/);
  // 组头文案仍以总计数结尾（验收脚本 /(\d+)\s*$/ 识别计数）
  assert.match(tableSrc, /已选 \{selectedCount\}[\s\S]{0,200}font-normal tabular-nums">\{group\.items\.length\}<\/span>/);
  // 折叠态保留选中（不清空 selectedIds）
  assert.ok(!/toggleGroup[\s\S]{0,200}setSelectedIds\(\[\]\)/.test(tableSrc), '折叠分组不得清空选中');
  assert.equal(isGroupCollapsed(['open'], 'open'), true);
  assert.deepEqual(toggleGroupCollapsed(['open'], 'open'), []);
});

test('157-G: --text-tag 构建变量修复（@theme static 强制输出 11/14）+ 字段 kind 契约缺口归因（schema 正确 datetime）', () => {
  // `--text-tag` 进构建产物：@theme static 强制输出（原有非 static @theme 被 Tailwind 裁剪）
  const staticBlock = css.slice(css.indexOf('@theme static {'), css.indexOf('/* docs/design/design.md v2.1 §8'));
  assert.match(staticBlock, /--text-tag:\s*11px;/);
  assert.match(staticBlock, /--text-tag--line-height:\s*14px;/);
  assert.match(staticBlock, /--text-ui:\s*14px;/);
  assert.match(css, /\.sg-tag \{[\s\S]{0,700}font-size: var\(--text-tag\);/);
  // 字段缺口：schema kind 语义正确（datetime）；Item 159 口径裁定：两键归入 filterOnlyFields
  // （§24.5.1 #1 系统/次级字段 → filterOnlyFields，与冻结 contract.mjs FIELD_CONTRACT 数据列清单一致）
  const ideaReminder = [...ideaSchema.fields, ...(ideaSchema.filterOnlyFields ?? [])].find(
    (f) => f.key === 'reminder_at'
  );
  const mediaReviewed = [...mediaSchema.fields, ...(mediaSchema.filterOnlyFields ?? [])].find(
    (f) => f.key === 'reviewed_at'
  );
  assert.equal(ideaReminder?.kind, 'datetime');
  assert.equal(mediaReviewed?.kind, 'datetime');
  assert.equal(ideaSchema.fields.some((f) => f.key === 'reminder_at'), false);
  assert.equal(mediaSchema.fields.some((f) => f.key === 'reviewed_at'), false);
});

test('157-H: 新交互文件不引入任意字号 / 直接 payload 直读 / 内联 HTML', () => {
  for (const [name, src] of [
    ['DataViewCellEditor.tsx', cellEditorSrc],
    ['DataViewColumnMenu.tsx', columnMenuSrc],
    ['DataViewContextMenu.tsx', contextMenuSrc],
  ] as const) {
    assert.ok(!/text-\[[0-9]+(px|rem)\]/.test(src), `${name} 存在任意字号字面量`);
    assert.ok(!/\.payload\b/.test(src), `${name} 不得直接读取 obj.payload`);
    assert.ok(!src.includes('dangerouslySetInnerHTML'), `${name} 不得直出 HTML`);
  }
  // 新文件零新依赖（只用 react / lucide-react / core）
  assert.match(columnMenuSrc, /from 'lucide-react'/);
  assert.ok(!/from '@tanstack|from '@radix-ui/.test(contextMenuSrc + columnMenuSrc + cellEditorSrc));
});
