import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SPEC_URNS, listSpecs } from '@shiguang/core';
import {
  DEFAULT_TODO_BOARD_PREFS,
  TODO_BOARD_COLUMN_MAX_WIDTH,
  TODO_BOARD_COLUMN_MIN_WIDTH,
  TODO_BOARD_COLUMN_WIDTH_PRESETS,
  TODO_BOARD_PREF_STORAGE_KEY,
  columnWidthPresetOf,
  groupTodoBoardItems,
  isDefaultTodoBoardPrefs,
  normalizeTodoBoardPrefs,
  parseTodoBoardPrefs,
  setBoardColumnWidth,
  setBoardColumnWidthPreset,
  visibleBoardStatuses,
} from '../features/todo/todoBoardPrefs';
import {
  columnAlignOf,
  isNumericOrDateColumn,
  type ObjectTableColumn,
} from '../components/shared/objectTableModel';
import { buildSchemaFormModel } from './schemaForm';

/**
 * Item 115 回归锁定（gap audit R29 P1-1 / P1-2 / P1-3 / P2-5）：
 * - P1-1 看板卡片去拥挤（快捷操作收进 ⋯ 菜单 / 默认 ≤4 行）+ 列宽（预设/拖拽/持久化）+
 *   空列占位 + 折叠列禁用提示 + 看板新建走一行式复合输入；
 * - P1-2 表格列界提升到可读对比（border-line 12%，不再 /40）+ 日期列别名（扣款日/收藏于）右对齐；
 * - P1-3 新建统一一行式复合输入（共享 QuickAddShell；TodoQuickAdd / ObjectQuickAdd 各对象页）
 *   + 弹窗标题随规格 + 字段提示无 ISO 8601 / RFC3339 术语；
 * - P2-5 attendee relation 排序对缺失 created_at 兜底（单测在 packages/core）。
 */

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const boardPrefsSrc = read('src/features/todo/todoBoardPrefs.ts');
const boardCard = read('src/components/todo/TodoBoardCard.tsx');
const boardConfig = read('src/components/todo/TodoBoardConfigControl.tsx');
const board = read('src/components/shared/Board.tsx');
const todoView = read('src/features/TodoView.tsx');
const dataView = read('src/design/dataView.ts');
const objectTable = read('src/components/shared/ObjectTable.tsx');
const tableModel = read('src/components/shared/objectTableModel.ts');
const quickAdd = read('src/components/todo/TodoQuickAdd.tsx');
const quickAddShell = read('src/components/shared/QuickAddShell.tsx');
const objectQuickAdd = read('src/components/shared/ObjectQuickAdd.tsx');
const modal = read('src/features/ObjectFormModal.tsx');
const schemaForm = read('src/utils/schemaForm.ts');
const app = read('src/App.tsx');

const col = (key: string, label: string): ObjectTableColumn => ({ key, label, render: () => null });

test('115-1 (P1-1): 看板列宽模型 —— 默认空、钳制 220–560、预设窄/中/宽、归一化与持久化隔离', () => {
  assert.equal(TODO_BOARD_PREF_STORAGE_KEY, 'shiguang_board_todo');
  assert.deepEqual(DEFAULT_TODO_BOARD_PREFS.columnWidths, {});
  assert.ok(isDefaultTodoBoardPrefs(DEFAULT_TODO_BOARD_PREFS));
  assert.deepEqual(TODO_BOARD_COLUMN_WIDTH_PRESETS, { narrow: 240, medium: 320, wide: 420 });

  const narrow = setBoardColumnWidthPreset(DEFAULT_TODO_BOARD_PREFS, 'open', 'narrow');
  assert.equal(narrow.columnWidths.open, 240);
  assert.equal(columnWidthPresetOf(narrow, 'open'), 'narrow');
  assert.equal(isDefaultTodoBoardPrefs(narrow), false);

  const wide = setBoardColumnWidth(DEFAULT_TODO_BOARD_PREFS, 'in_progress', 9999);
  assert.equal(wide.columnWidths.in_progress, TODO_BOARD_COLUMN_MAX_WIDTH);
  const tiny = setBoardColumnWidth(wide, 'in_progress', 10);
  assert.equal(tiny.columnWidths.in_progress, TODO_BOARD_COLUMN_MIN_WIDTH);
  // 拖拽得到的非预设宽度：preset 为 null（自定义 px 仍保留）
  assert.equal(columnWidthPresetOf(tiny, 'in_progress'), null);
  assert.equal(tiny.columnWidths.in_progress, 220);

  // 清除 = 恢复自适应
  const cleared = setBoardColumnWidth(tiny, 'in_progress', null);
  assert.equal(cleared.columnWidths.in_progress, undefined);
  assert.ok(isDefaultTodoBoardPrefs(cleared));

  // normalize：非法值丢弃、越界钳制、非数字忽略、损坏 JSON 回退默认
  const normalized = normalizeTodoBoardPrefs({
    columnWidths: { open: 300, done: 'wide', cancelled: 5, bogus: 400 },
  });
  assert.deepEqual(normalized.columnWidths, { open: 300, cancelled: TODO_BOARD_COLUMN_MIN_WIDTH });
  assert.deepEqual(normalizeTodoBoardPrefs(parseTodoBoardPrefs('nope')).columnWidths, {});

  // 列宽属于看板独立偏好（shiguang_board_todo），不写表格列偏好
  assert.ok(!/['\"]shiguang_columns_todo['\"]/.test(boardPrefsSrc));
  assert.match(boardPrefsSrc, /columnWidths/);
});

test('115-2 (P1-1): 看板列宽落地 —— Board 支持每列 px / 拖拽手柄 / 双击重置；TodoView 接入', () => {
  assert.match(board, /columnWidths\?: Partial<Record<string, number>>/);
  assert.match(board, /onColumnWidthChange\?: \(columnId: string, width: number\) => void/);
  assert.match(board, /onColumnWidthReset\?: \(columnId: string\) => void/);
  assert.match(board, /data-board-column-wrapper=\{col\.id\}/);
  assert.match(board, /data-board-column-width=/);
  assert.match(board, /data-board-column-resizer=\{col\.id\}/);
  assert.match(board, /role="separator"/);
  assert.match(board, /handleColumnResizeStart/);
  assert.match(board, /onDoubleClick[\s\S]{0,120}onColumnWidthReset\?\.\(col\.id\)/);
  assert.match(todoView, /columnWidths=\{normalizedBoardPrefs\.columnWidths\}/);
  assert.match(todoView, /onColumnWidthChange=\{\(status, px\) =>/);
  assert.match(todoView, /setBoardColumnWidth\(normalizedBoardPrefs, status as TodoStatus, px\)/);
  assert.match(todoView, /onColumnWidthReset=\{\(status\) =>/);
  // 配置面板：列宽 section + 窄/中/宽/自动预设
  assert.match(boardConfig, /data-board-config-section="column-widths"/);
  assert.match(boardConfig, /data-board-config-width=\{status\}/);
  assert.match(boardConfig, /data-board-config-width-preset=\{option\.value\}/);
  assert.match(boardConfig, /data-board-config-width-preset="auto"/);
  assert.match(boardConfig, /setBoardColumnWidthPreset/);
});

test('115-3 (P1-1): 看板卡片去拥挤 —— 快捷操作收进 ⋯ 菜单（hover 显现），默认 ≤4 行', () => {
  // 不再常驻操作行（旧 -ml-1 flex items-center gap-0.5 操作条）
  assert.ok(
    !/-ml-1 flex items-center gap-0\.5/.test(boardCard),
    '常驻快捷操作行已移除（卡面回到 ≤4 行）'
  );
  // ⋯ 触发按钮：桌面 hover / focus-within 显现，手机常显；点开共享 Popover 菜单
  assert.match(boardCard, /data-card-menu-trigger=\{obj\.object_id\}/);
  assert.match(boardCard, /aria-haspopup="menu"/);
  assert.match(boardCard, /sm:opacity-0 sm:group-hover:opacity-100/);
  assert.match(boardCard, /<Popover[\s\S]{0,300}role="menu"/);
  assert.match(boardCard, /dataAttributes=\{\{ 'data-card-menu': obj\.object_id \}\}/);
  // 菜单项覆盖 开始 / 完成 / 重开 / 取消
  assert.match(boardCard, /data-card-action=\{action\.next\}/);
  assert.match(boardCard, /data-card-action="cancelled"/);
  assert.match(boardCard, /label: '开始', next: 'in_progress'/);
  assert.match(boardCard, /label: '完成', next: 'done'/);
  assert.match(boardCard, /label: '重开', next: 'open'/);
  // 卡面信息层级仍为 4 个块（标题 / 元信息 / 标签 / 描述 1 行截断）
  assert.match(boardCard, /<BoardCardTitle muted=\{isClosed\} title=\{title\}>/);
  assert.match(boardCard, /<BoardCardMeta className="flex-nowrap">/);
  assert.match(boardCard, /data-board-card-tags/);
  assert.match(boardCard, /data-board-card-desc[\s\S]{0,120}truncate/);
  // 卡片外壳 base 仍为紧凑 12px padding + gap-2（comfortable 默认高度 ≤120px 的结构前提）
  // Item 115：默认卡片壳收紧到 p-2.5 / gap-1.5（4 行内容 ≤120px；compact 仍 p-2 / gap-1）
  assert.match(dataView, /base:\s*\n?\s*'group relative flex w-full min-w-0 flex-col gap-1\.5 rounded-lg border border-line bg-surface px-2\.5 py-2/);
});

test('115-4 (P1-1): 空列占位明确 + 折叠列禁用拖入提示', () => {
  // 每状态专属空列文案
  assert.match(todoView, /const BOARD_EMPTY_COPY: Record<TodoStatus, string> = \{/);
  assert.match(todoView, /open: '暂无未开始的待办'/);
  assert.match(todoView, /in_progress: '暂无进行中的待办'/);
  assert.match(todoView, /done: '暂无已完成的待办'/);
  assert.match(todoView, /cancelled: '暂无已取消的待办'/);
  assert.match(todoView, /emptyText: BOARD_EMPTY_COPY\[col\.status\]/);
  assert.match(board, /column\.emptyText \?\? emptyText/);
  // 折叠列：droppable 禁用 + 明确提示不可拖入
  assert.match(board, /disabled: !interactive \|\| collapsed/);
  assert.match(board, /data-board-collapsed-hint=\{column\.id\}/);
  assert.match(board, /已折叠 · 不可拖入，展开后可接收卡片/);
});

test('115-5 (P1-1): 看板「新建待办」改走一行式复合输入（表格/看板同一入口）', () => {
  // 看板渲染同样挂 TodoQuickAdd（空态与有数据均可达）
  assert.match(todoView, /const handleCreateClick = \(\) => \{[\s\S]{0,200}if \(onQuickCreate\) \{/);
  assert.match(todoView, /if \(onQuickCreate\) \{\s*\n\s*setQuickAddSignal\(\(value\) => value \+ 1\)/);
  // renderBoard 返回块里带 {quickAdd}
  const boardBlock = todoView.slice(todoView.indexOf('const renderBoard = () => {'));
  assert.match(boardBlock, /\{quickAdd\}\s*\n\s*<\/div>\s*\n\s*\);/);
  assert.match(boardBlock, /<EmptyState[\s\S]{0,220}\{quickAdd\}/);
  // 二级入口：完整字段弹窗保留为「更多字段」
  assert.match(quickAdd, /onOpenAdvanced=\{onOpenAdvanced\}/);
  assert.match(todoView, /<TodoQuickAdd[\s\S]{0,160}onOpenAdvanced=\{onCreate\}/);
  assert.match(quickAddShell, /data-quick-add-advanced/);
  // 同列排序稳定不变（既有 sortTodos + groupTodoBoardItems 语义）
  assert.match(todoView, /groupTodoBoardItems\(searched, todoStatusOf, visible\)/);
  const items = [
    { id: 'a', status: 'open' as const },
    { id: 'b', status: 'open' as const },
    { id: 'c', status: 'open' as const },
  ];
  assert.deepEqual(
    groupTodoBoardItems(items, (i) => i.status, ['open'])[0]!.items.map((i) => i.id),
    ['a', 'b', 'c']
  );
  assert.deepEqual(visibleBoardStatuses(DEFAULT_TODO_BOARD_PREFS), ['open', 'in_progress', 'done', 'cancelled']);
});

test('115-6 (P1-2): 表格列界提升到可读对比 + hover 加强；日期别名列右对齐', () => {
  // border-line/40（≈4.8%）→ border-line（12%，与 token 同源）
  assert.ok(!/border-r border-line\/40/.test(objectTable), '列间 hairline 不再用 /40 近透明');
  assert.equal((objectTable.match(/border-r border-line last:border-r-0/g) ?? []).length, 4);
  // 表头 hover / focus-within 加强边界
  assert.match(objectTable, /hover:border-r-line-strong focus-within:border-r-line-strong/);
  // 拖拽手柄 hover/focus/拖拽加强保持
  assert.match(objectTable, /group-hover\/th:bg-line-strong/);
  assert.match(objectTable, /resizingKey === column\.id\s*\?\s*'h-full bg-accent-solid'/);

  // 日期 / 数值列别名：扣款日、收藏于、到期
  assert.equal(isNumericOrDateColumn(col('due', '扣款日')), true);
  assert.equal(isNumericOrDateColumn(col('captured', '收藏于')), true);
  assert.equal(isNumericOrDateColumn(col('unknown', '到期日')), true);
  assert.equal(columnAlignOf(col('due', '扣款日')), 'right');
  assert.equal(columnAlignOf(col('captured', '收藏于')), 'right');
  assert.equal(columnAlignOf(col('due_at', '截止')), 'right');
  assert.equal(columnAlignOf(col('updated_at', '更新时间')), 'right');
  assert.equal(columnAlignOf(col('amount', '金额')), 'right');
  // 状态 / 优先级 / 标签 / 循环 = 枚举列 → 左对齐（Item 123 对齐矩阵；回看状态不是日期列）
  assert.equal(columnAlignOf(col('review', '回看')), 'left');
  assert.equal(columnAlignOf(col('status', '状态')), 'left');
  assert.equal(columnAlignOf(col('tags', '标签')), 'left');
  assert.equal(columnAlignOf(col('recurrence', '循环')), 'left');
  assert.match(tableModel, /扣款日\|收藏于/);
  // 9 对象页共用同一 ObjectTable；自定义对象页日期字段同样右对齐
  assert.match(read('src/features/custom/GenericObjectView.tsx'), /field\.kind === 'date'/);
  assert.match(objectTable, /align === 'right'\s*\?\s*'text-right tabular-nums'/);
});

test('115-7 (P1-3): 新建统一一行式复合输入（共享 QuickAddShell），对象页全部接入', () => {
  // 共享原语：聚焦展开 / Enter 提交 / Esc 收起或清空 / 失焦无草稿收起 / 二级入口
  assert.match(quickAddShell, /onFocus=\{\(\) => onExpandedChange\(true\)\}/);
  assert.match(quickAddShell, /event\.key === 'Enter'/);
  assert.match(quickAddShell, /event\.key === 'Escape'/);
  assert.match(quickAddShell, /!hasDraft/);
  assert.match(quickAddShell, /sticky bottom-0/);
  // 待办与通用对象共用同一原语
  assert.match(quickAdd, /<QuickAddShell/);
  assert.match(objectQuickAdd, /<QuickAddShell/);
  assert.match(objectQuickAdd, /'data-object-quick-add': specUrn/);
  assert.match(objectQuickAdd, /data-object-quick-add-input/);
  assert.match(objectQuickAdd, /data-object-quick-add-options/);
  assert.match(objectQuickAdd, /getDefaultPayload\(specUrn\)/);

  // 各对象页：接收 onQuickCreate、渲染 ObjectQuickAdd、新建按钮聚焦一行输入
  const views = [
    ['src/features/NotesView.tsx', 'SPEC_URNS.NOTE'],
    ['src/features/media/MediaView.tsx', 'SPEC_URNS.MEDIA'],
    ['src/features/idea/IdeaView.tsx', 'SPEC_URNS.IDEA'],
    ['src/features/task/TaskView.tsx', 'SPEC_URNS.TASK'],
    ['src/features/clip/ClipView.tsx', 'SPEC_URNS.CLIP'],
    ['src/features/bill/BillView.tsx', 'SPEC_URNS.BILL'],
    ['src/features/event/EventView.tsx', 'SPEC_URNS.EVENT'],
    ['src/features/contact/ContactView.tsx', 'SPEC_URNS.CONTACT'],
    ['src/features/custom/GenericObjectView.tsx', 'specUrn'],
  ] as const;
  for (const [file, urn] of views) {
    const src = read(file);
    assert.match(src, /onCreate\??: .*\r?\n[\s\S]{0,160}onQuickCreate\?:/, `${file} 声明 onQuickCreate`);
    assert.match(src, new RegExp(`<ObjectQuickAdd\\s+specUrn=\\{${urn.replace(/[.]/g, '\\.')}\\}`), `${file} 渲染 ObjectQuickAdd`);
    assert.match(src, /\{quickAdd\}\s*\n\s*<\/ObjectPageShell>/, `${file} quickAdd 常驻内容区底部`);
    assert.match(src, /onClick=\{handleCreateClick\}/, `${file} 新建按钮聚焦一行输入`);
  }
  // App 只传一个可选回调（最小化改动，不动 dock / 首页）
  assert.match(app, /const quickCreateForType = async \(payload: Record<string, unknown>, tags: string\[\]\) => \{/);
  assert.match(app, /handleCreateObject\(typeSpec, payload, tags, \{ navigate: false \}\)/);
  assert.ok((app.match(/onQuickCreate=\{quickCreateForType\}/g) ?? []).length >= 9);
});

test('115-8 (P1-3): 新建弹窗标题随规格 + 字段提示去技术术语', () => {
  // 标题 / aria-label / 提交按钮都随规格显示「新建待办 / 新建笔记 / …」
  assert.match(modal, /aria-label=\{`新建\$\{getSpecLabel\(specUrn\)\}`\}/);
  assert.match(modal, /<h2 className="text-section font-semibold text-ink">新建\{getSpecLabel\(specUrn\)\}<\/h2>/);
  assert.match(modal, /`创建\$\{getSpecLabel\(specUrn\)\}`/);
  assert.ok(!/aria-label="新建对象"/.test(modal), '弹窗不再一律「新建对象」');
  assert.ok(!/>新建对象<\/h2>/.test(modal));

  // 字段提示：所有已注册规格都不得残留 ISO 8601 / RFC3339 / YYYY-MM-DD / P1W 等技术术语
  assert.match(schemaForm, /export function humanizeFieldDescription/);
  const specs = listSpecs();
  assert.ok(specs.length >= 9, `列出全部规格（${specs.length}）`);
  for (const spec of specs) {
    const model = buildSchemaFormModel(spec.spec_urn);
    for (const field of model.fields) {
      const text = field.description ?? '';
      assert.ok(
        !/ISO\s?8601|RFC\s?3339|YYYY-MM-DD|MM-DD|date-only|\bP1W\b/.test(text),
        `${spec.spec_urn}.${field.key} 提示仍含技术术语：${text}`
      );
    }
  }
  // 自然语言示例（语义不变）：日期示例 2027-01-20 09:00；循环示例 每周 / 每两周
  const todo = buildSchemaFormModel(SPEC_URNS.TODO);
  assert.match(todo.fields.find((f) => f.key === 'due_at')!.description!, /例如 2027-01-20 09:00/);
  assert.match(todo.fields.find((f) => f.key === 'recurrence')!.description!, /例如：每天、每周一，或每隔两周/);
  const event = buildSchemaFormModel(SPEC_URNS.EVENT);
  assert.match(event.fields.find((f) => f.key === 'start_at')!.description!, /例如 2027-01-20 09:00/);
});
