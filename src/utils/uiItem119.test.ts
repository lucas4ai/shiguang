import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CONTROL_HEIGHTS,
  CONTROL_TOKENS,
  DENSITY,
  DESIGN_TYPE_SCALE,
  OBJECT_SPACING,
  TABLE_TEXT,
  UNIFIED_SIZE_TOKENS,
} from '../design/designTokens';
import { UI_BUTTON, UI_DIALOG, UI_INPUT, UI_TABS, UI_TOOLTIP, UI_TYPOGRAPHY } from '../design/uiKit';
import { columnCellToneOf, columnAlignOf, isMetaCellColumn } from '../components/shared/objectTableModel';
import { DESIGN_CONTROL_HEIGHTS, DESIGN_TABLE_METRICS } from './typography';

/**
 * Item 119 回归锁定（design.md §4 表格规范 · §7 控件尺寸 · §3/§6 页面标题层级 · §5 辅助字段语义）：
 * A. 表格：表头 12/600/1.4 · 高 38 · 左右 13 · 颜色 secondary；行高 46；主信息 13/500 单行省略；
 *    普通字段 13/400；日期 / 计数 / 重复规则列 12/400 tabular-nums；tag 11/500 胶囊 999px；
 * B. 控件：小按钮 12/28/8px · 常规按钮·Tab 13/500/32/10–12px · 主操作·单行 Input 13/34/10–12px；
 *    AI 输入区 14/400 / 最小高 88px（手机输入 16 平台例外保留）；图标 16（紧凑表格 14）；热区 ≥32；
 * C. 页面标题：内容页主标题 18/600/1.35（display）；后台·列表大页主标题 20/600（hero）；
 *    弹窗 / 区块标题 16/600；卡片标题 14/21；
 * D. §5 辅助字段语义：Count 11/500 · Error 12/400 · Warning 12/500 · Filter Label 12/500 ·
 *    Table Header 12/600 · Tooltip/Keyboard Hint 11/400 · Empty State 13；
 * E. 表格列语义派生：日期 / 计数 / 重复规则列 → meta 档；主列 → primary；其余 → body。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const css = read('src/index.css');
const objectTable = read('src/components/shared/ObjectTable.tsx');
const model = read('src/components/shared/objectTableModel.ts');
const todo = read('src/features/todo/TodoView.tsx');
const dataViewFieldCells = read('src/components/dataview/DataViewFieldCells.tsx');
const dataViewTable = read('src/components/dataview/DataViewTable.tsx');
const todoSchemaSrc = read('src/features/todo/todoSchema.ts');
const notes = read('src/features/note/NotesView.tsx');
const noteSchemaSrc = read('src/features/note/noteSchema.ts');

test('119-A: 表格规范（design.md §4，Item 123 紧凑档 / Item 150 行高）— 表头 34/12/600·12/17/ink-muted；行 36；单元格三档语义；tag 11/14/500 胶囊', () => {
  // token 唯一来源（Item 123：38/13/46 → 36/12/40 + 单元格垂直 8）
  // Item 123 终版（Owner 二次收紧：36/12/40/8 → 34/12/36/6）
  assert.deepEqual(DESIGN_TABLE_METRICS, { headerHeight: 34, headerPx: 12, rowHeight: 36, cellPy: 6 });
  assert.match(css, /--table-header-height:\s*34px;/);
  assert.match(css, /--table-header-px:\s*12px;/);
  assert.match(css, /--table-row-height:\s*36px;/);
  assert.ok(UNIFIED_SIZE_TOKENS.table.rowHeight <= 38, '行高紧凑档 ≤38');
  // 表头单元格 CSS（与 Markdown 表格一致）
  assert.match(css, /\.sg-table-head-cell\s*\{[\s\S]*?height:\s*var\(--table-header-height\);[\s\S]*?padding-inline:\s*var\(--table-header-px\);[\s\S]*?font-size:\s*var\(--fs-12\);[\s\S]*?line-height:\s*var\(--sg-leading-label\);[\s\S]*?font-weight:\s*var\(--weight-semibold\);[\s\S]*?letter-spacing:\s*0;[\s\S]*?color:\s*var\(--sg-ink-muted\);/);
  assert.match(css, /\.sg-table-row\s*\{[\s\S]*?height:\s*var\(--table-row-height\);/);
  // ObjectTable 接线：表头 / 行 / 单元格
  assert.equal(OBJECT_SPACING.tableHeadY, 'h-[var(--table-header-height)]');
  assert.equal(OBJECT_SPACING.tableCellX, 'px-[var(--table-header-px)]');
  assert.equal(OBJECT_SPACING.tableCellY, 'py-[6px]');
  assert.match(TABLE_TEXT.header, /text-label font-semibold tracking-normal text-ink-muted/);
  assert.match(TABLE_TEXT.primary, /text-body font-medium text-ink/);
  assert.match(TABLE_TEXT.body, /text-body text-ink-secondary/);
  // Item 123（Owner 2026-12-31）：表格内数字（日期/计数/进度/重复规则）统一 14/400 tabular-nums（原 12）
  assert.match(TABLE_TEXT.meta, /text-body tabular-nums/);
  assert.match(TABLE_TEXT.empty, /text-body text-ink-muted/);
  assert.match(objectTable, /OBJECT_SPACING\.tableHeadY/);
  assert.match(objectTable, /OBJECT_SPACING\.tableCellX/);
  assert.match(objectTable, /sg-table-row/);
  assert.match(objectTable, /TABLE_TEXT\.primary/);
  assert.match(objectTable, /TABLE_TEXT\.meta/);
  assert.match(objectTable, /TABLE_TEXT\.body/);
  assert.match(objectTable, /columnCellToneOf\(col\)/);
  // 表头颜色走 ink-muted（dark #8a8f98 / light #63666f，AA；Item 123）
  assert.match(css, /\[data-object-table\] thead th\s*\{[\s\S]*?color:\s*var\(--sg-ink-muted\)/);
  assert.ok(!/\[data-object-table\] tbody td\s*\{[\s\S]{0,40}height:\s*40px/.test(css), '行高不再硬编码 40px');
  assert.ok(!/\[data-object-table\] tbody td:first-child/.test(css), '首列不再一刀切 ink/500');
  // 主信息单行省略 + 悬停看全文（title 由 cellTitle 驱动）
  assert.match(objectTable, /min-w-0 \$\{col\.align === 'right' \? '' : 'truncate'\}/);
  assert.match(objectTable, /col\.cellTitle\?\.\(obj\)/);
  // 紧凑表格图标 14px（排序指示）
  assert.match(objectTable, /ArrowUp className="h-3\.5 w-3\.5"/);
  assert.match(objectTable, /ChevronsUpDown className="h-3\.5 w-3\.5/);
  // tag 胶囊 11/14/500 圆角 999（--text-tag，§21.1.1 硬规则 4）
  assert.match(css, /\.sg-tag\s*\{[\s\S]*?border-radius:\s*999px;[\s\S]*?font-size:\s*var\(--text-tag\);[\s\S]*?font-weight:\s*500;/);
  // 各对象视图日期 / 计数 / 重复规则列掉到 14/400（text-body + tabular-nums），不再用 12px / 11px
  // Item 134：待办表格由 DataView 渲染（字段值统一走 fieldDisplay → DataViewFieldCells）
  assert.match(dataViewFieldCells, /text-body tabular-nums text-ink-secondary/);
  assert.match(todoSchemaSrc, /key: 'recurrence'[\s\S]{0,120}kind: 'text'/);
  assert.match(dataViewTable, /data-column-align/);
  assert.match(dataViewTable, /V3_VIEW\.table\.cellX/);
  // Item 135：笔记表格字段统一走 schema → fieldDisplay（DataViewFieldCells），日期/数字列 14/400 tabular
  assert.match(noteSchemaSrc, /key: 'updated_at'[\s\S]{0,80}kind: 'datetime'/);
  assert.match(noteSchemaSrc, /key: 'word_count'[\s\S]{0,120}kind: 'number'/);
  assert.match(notes, /<ObjectPage/, '笔记使用 v3 通用对象页壳');
  assert.ok(!/tabular-nums text-label/.test(todo) && !/text-label tabular-nums/.test(notes), '表格数字列不再用 12px（text-label）');
});

test('119-B: 表格列语义派生 — 日期/计数/重复规则 → meta 档；主列 → primary；其余 → body', () => {
  const col = (label: string, key?: string) => ({
    key,
    label,
    render: () => null,
  });
  // 主列
  assert.equal(columnCellToneOf(col('标题')) as string, 'primary');
  assert.equal(columnCellToneOf(col('名称')) as string, 'primary');
  // 日期 / 计数 / 重复规则
  for (const c of [
    col('截止', 'due'),
    col('更新时间', 'updated'),
    col('字数', 'word_count'),
    col('子任务', 'subtasks'),
    col('循环', 'recurrence'),
    col('重复规则'),
    col('扣款日', 'due'),
    col('收藏于', 'captured'),
    col('参与者', 'attendees'),
  ]) {
    assert.equal(columnCellToneOf(c) as string, 'meta', `${c.label} 应走 meta 档（14/400 tabular-nums）`);
    assert.ok(isMetaCellColumn(c), `${c.label} 应命中 meta 单元格判定`);
  }
  // 普通字段 stays body
  for (const c of [col('状态', 'status'), col('优先级', 'priority'), col('分类', 'category'), col('标签', 'tags')]) {
    assert.equal(columnCellToneOf(c) as string, 'body', `${c.label} 应为普通字段 13/400`);
  }
  // 对齐判定不受影响（数值/日期右对齐，主列左对齐）
  assert.equal(columnAlignOf(col('截止', 'due')), 'right');
  assert.equal(columnAlignOf(col('标题')), 'left');
  assert.match(model, /export function columnCellToneOf/);
});

test('119-C: 控件尺寸（design.md §7）— 28 / 32 / 34 走 token；13/500 常规；13/34 主操作与单行 Input；AI 输入 14/88', () => {
  assert.deepEqual(DESIGN_CONTROL_HEIGHTS, { sm: 28, md: 32, lg: 34 });
  assert.equal(CONTROL_HEIGHTS.sm, 'h-11 sm:h-[var(--control-height-sm)]');
  assert.equal(CONTROL_HEIGHTS.md, 'h-11 sm:h-[var(--control-height-md)]');
  assert.equal(CONTROL_HEIGHTS.lg, 'h-11 sm:h-[var(--control-height-lg)]');
  // 常规按钮 / Tab：13/500 · 32 · 左右 10px
  assert.equal(CONTROL_TOKENS.height, CONTROL_HEIGHTS.md);
  assert.match(CONTROL_TOKENS.text, /text-body font-medium/);
  assert.match(CONTROL_TOKENS.trigger, /sm:h-\[var\(--control-height-md\)\]/);
  assert.match(CONTROL_TOKENS.trigger, /px-2\.5 /);
  assert.match(CONTROL_TOKENS.trigger, /text-body font-medium/);
  // 单行 Input / 主操作按钮：13 · 34 · 左右 10–12px
  assert.match(CONTROL_TOKENS.field, /sm:h-\[var\(--control-height-lg\)\]/);
  assert.match(CONTROL_TOKENS.field, /px-2\.5 /);
  assert.match(CONTROL_TOKENS.field, /text-body /);
  assert.match(DENSITY.button.primary, /sm:h-\[var\(--control-height-lg\)\]/);
  assert.match(DENSITY.button.primary, /px-3 /);
  assert.match(DENSITY.button.primary, /text-body font-medium/);
  assert.match(DENSITY.button.secondary, /sm:h-\[var\(--control-height-md\)\]/);
  assert.match(DENSITY.button.secondary, /text-body font-medium/);
  // 图标按钮热区 ≥32×32（桌面 32）
  assert.match(DENSITY.button.icon, /sm:h-\[var\(--control-height-md\)\] sm:w-\[var\(--control-height-md\)\]/);
  // UI kit
  assert.match(UI_BUTTON.size.xs, /sm:h-\[var\(--control-height-sm\)\] px-2 text-label/);
  assert.match(UI_BUTTON.size.sm, /sm:h-\[var\(--control-height-md\)\] px-2\.5 text-body/);
  assert.match(UI_BUTTON.size.md, /sm:h-\[var\(--control-height-lg\)\] px-3 text-body/);
  assert.match(UI_BUTTON.iconSize.sm, /sm:h-\[var\(--control-height-md\)\] sm:w-\[var\(--control-height-md\)\]/);
  assert.match(UI_INPUT.size.sm, /sm:h-\[var\(--control-height-lg\)\]/);
  // Item 122（design.md v2.0 §10.2）：表单文本输入并入 Linear 的 8×12 内边距 → 左右 12（px-3）。
  assert.match(UI_INPUT.base, /px-3 text-body/);
  assert.match(UI_TABS.trigger, /text-body font-medium/);
  assert.match(UI_TABS.trigger, /sm:h-\[var\(--control-height-md\)\]/);
  // CSS 工具类（可测量口径）
  assert.match(css, /\.sg-control-sm\s*\{\s*min-height:\s*var\(--control-height-sm\);/);
  assert.match(css, /\.sg-control-md\s*\{\s*min-height:\s*var\(--control-height-md\);/);
  assert.match(css, /\.sg-control-lg\s*\{\s*min-height:\s*var\(--control-height-lg\);/);
  // 工具条按钮左右内边距不再被压回 6px（10–12px 生效）
  assert.ok(!/\[data-object-toolbar\] button:not\(\[role='tab'\]\)[\s\S]{0,120}padding-left:\s*var\(--sg-space-1-5\)/.test(css), '工具条按钮左右内边距回到 10–12px');
  // AI / 多模态输入区：14/400 · 最小高 88px（手机输入 16 平台例外保留）
  assert.match(DESIGN_TYPE_SCALE.composerInput, /text-body/);
  assert.match(css, /\.sg-composer-shell\[data-variant='full'\]\s*\{\s*min-height:\s*88px;/);
  assert.match(read('src/features/CaptureComposer.tsx'), /isBottom \? 'py-0\.5 sm:py-1 text-strong sm:text-body' : 'text-body'/);
  assert.match(css, /input:not\(\[type='checkbox'\]\)[\s\S]{0,260}font-size:\s*var\(--sg-text-strong\)/);
  assert.match(css, /\.sg-composer-shell \.sg-composer-textarea,\s*\n\s*\.sg-composer-shell \.sg-composer-mirror\s*\{[\s\S]{0,60}font-size:\s*var\(--sg-text-strong\)/);
  // 图标 16（工具条触发）/ 紧凑表格 14（上文已锁）；可交互热区 ≥32（checkbox ::after 外扩 16+2×8=32）
  assert.match(css, /\.sg-checkbox::after\s*\{[\s\S]*?inset:\s*-8px;/);
  assert.match(read('src/components/shared/ObjectCheckbox.tsx'), /sg-checkbox inline-flex h-5 w-5/);
  assert.match(read('src/components/shared/ListTools.tsx'), /SlidersHorizontal className="h-4 w-4"/);
  // 手机紧凑分段：保留 32 视觉 / 40 热区；Tab 文案 14/24 由组件 text-body 全站同档（§21.5 #4 禁断点覆盖字号/行高）
  assert.match(css, /\.sg-segment \.sg-segment__item\s*\{[\s\S]*?height:\s*32px;[\s\S]*?min-height:\s*32px;[\s\S]*?min-width:\s*40px;/);
  assert.ok(!/\.sg-segment \.sg-segment__item\s*\{[^}]*font-size:/.test(css), '断点不得覆盖 .sg-segment__item 字号（§21.5 #4）');
});

test('119-D: 页面标题层级（design.md §3/§6）— 内容页 18/600 · 后台列表大页 20/600 · 弹窗/区块 16/600 · 卡片 14/21', () => {
  for (const rel of [
    'src/features/SettingsView.tsx',
    'src/features/PendingReviewView.tsx',
    'src/features/SearchView.tsx',
    'src/features/HistoryView.tsx',
    'src/components/shared/TrashView.tsx',
  ]) {
    const src = read(rel);
    assert.match(src, /text-hero font-semibold/, `${rel} 大页主标题应为 20/600 hero 档`);
    assert.ok(!/text-display font-semibold[^"]*"[^>]*>\s*(设置|待确认|检索全部拾光|回收站)/.test(src), `${rel} 不应残留旧 18 档大页标题`);
  }
  // 内容页主标题 / 抽屉标题
  assert.match(DESIGN_TYPE_SCALE.detailTitle, /text-display font-semibold/);
  assert.match(read('src/features/ObjectWorkspace.tsx'), /font-display text-display font-semibold text-ink/);
  // 设置页外层区块标题 16/600（卡片标题仍 14/21）
  assert.match(read('src/features/SettingsView.tsx'), /<h3 className="text-section font-semibold tracking-normal text-ink">外观<\/h3>/);
  assert.match(read('src/features/SettingsView.tsx'), /<h3 className="text-title font-semibold text-ink">主题<\/h3>/);
  // 弹窗标题 16/600
  assert.match(UI_DIALOG.title, /text-section font-semibold/);
  assert.match(read('src/features/ObjectFormModal.tsx'), /<h2 className="text-section font-semibold text-ink">/);
  // 卡片标题 14/500/24（Item 159 按 design.md §21.3.1 同角色唯一档位收敛；原 text-title 16 已降档）
  assert.match(UI_TYPOGRAPHY.title, /text-title font-medium/);
  assert.match(DESIGN_TYPE_SCALE.cardTitle, /text-body font-medium/);
  // 旧 17/22/28 档残留清零（扫描 TSX 中的裸字号类）
  for (const rel of ['src/features/SettingsView.tsx', 'src/features/SearchView.tsx', 'src/features/PendingReviewView.tsx', 'src/features/HistoryView.tsx']) {
    const src = read(rel);
    assert.ok(!/\btext-\[(17|22|28)px\]/.test(src), `${rel} 不应残留旧 17/22/28px 裸字号`);
  }
});

test('119-E: 辅助字段语义（design.md §5）— Count 11/500 · Error 12/400 · Warning 12/500 · Filter Label 12/500 · Table Header 12/600 · Empty 13', () => {
  // Count 11/500
  assert.match(css, /\.sg-count\s*\{[\s\S]*?font-size:\s*var\(--sg-text-meta\);[\s\S]*?line-height:\s*var\(--sg-leading-meta\);[\s\S]*?font-weight:\s*500;[\s\S]*?font-variant-numeric:\s*tabular-nums;/);
  assert.match(read('src/components/shared/ObjectPageShell.tsx'), /sg-count hidden items-center gap-1 whitespace-nowrap text-ink-muted/);
  assert.match(read('src/components/shared/SectionGroup.tsx'), /<span className="sg-count text-ink-muted">\{count\}<\/span>/);
  assert.match(read('src/features/PendingReviewView.tsx'), /className="sg-count text-ink-muted" data-pending-count/);
  // Error 12/400 · Warning 12/500
  assert.match(css, /\.sg-error-text\s*\{[\s\S]*?font-size:\s*var\(--sg-text-label\);[\s\S]*?font-weight:\s*var\(--weight-regular\);[\s\S]*?color:\s*var\(--sg-status-danger\);/);
  assert.match(css, /\.sg-warning-text\s*\{[\s\S]*?font-size:\s*var\(--sg-text-label\);[\s\S]*?font-weight:\s*500;[\s\S]*?color:\s*var\(--sg-status-warning\);/);
  assert.match(read('src/components/shared/RecurrenceSummary.tsx'), /text-label font-medium text-status-warning/);
  assert.match(read('src/components/shared/QuickAddShell.tsx'), /role="alert" className="sg-error-text"/);
  // Filter Label 12/500
  assert.match(css, /\.sg-field-label\s*\{[\s\S]*?font-size:\s*var\(--sg-text-label\);[\s\S]*?font-weight:\s*500;/);
  // Table Header 12/600
  assert.match(TABLE_TEXT.header, /text-label font-semibold/);
  // Tooltip / Keyboard Hint 11/400
  assert.match(UI_TOOLTIP.content, /text-meta text-ink-secondary/);
  // Item 143（R31 P2-3）：全局 `.sg-kbd` 死样式（tsx 0 引用）已删除；快捷键帽由内联 `<kbd>` 承接。
  assert.ok(!/\.sg-kbd\s*\{/.test(css), '死样式 .sg-kbd 已删除（R31 P2-3）');
  assert.match(read('src/components/shared/ShortcutHelp.tsx'), /<kbd className="[^"]*font-mono[^"]*text-meta[^"]*text-ink-muted"/);
  // Description 12/400（字段描述走 label 档，不再 11）
  assert.match(read('src/components/SchemaPayloadForm.tsx'), /<p className="text-label text-ink-muted">\{field\.description\}<\/p>/);
  // Empty State 13（标题 13/500 + 说明 13/400）
  assert.match(DESIGN_TYPE_SCALE.emptyTitle, /text-body font-medium text-ink/);
  assert.match(DESIGN_TYPE_SCALE.emptyDesc, /text-body text-ink-muted/);
  // 表内空占位 / 状态 / 分类 chip 语义
  assert.match(TABLE_TEXT.empty, /text-body text-ink-muted/);
  // Item 123：StatusCell / CategoryChip 走 TABLE_TEXT.tag（11/500 徽标档）
  assert.match(TABLE_TEXT.tag, /text-meta font-medium/);
  assert.match(objectTable, /\$\{TABLE_TEXT\.tag\} text-ink-secondary/);
});

test('119-F: 圆角与间距收敛 + 日历模块零改动（item 118 并行）', () => {
  // 游离圆角值收敛到 design.md §7 体系（sm6/md8/lg12/xl16/pill999）
  assert.ok(!/rounded-\[10px\]/.test(read('src/components/shared/Toast.tsx')), 'Toast 10px 游离圆角 → rounded-lg 12');
  assert.ok(!/rounded-\[12px\]/.test(read('src/features/CaptureComposer.tsx')), 'composer 12px 游离圆角 → rounded-lg');
  // 间距步进 token 4/8/12/16/20/24/32 落库（--space-1..8）
  for (const [name, val] of [['--space-1', '4px'], ['--space-2', '8px'], ['--space-3', '12px'], ['--space-4', '16px'], ['--space-5', '20px'], ['--space-6', '24px'], ['--space-8', '32px']] as const) {
    assert.match(css, new RegExp(`${name}:\\s*${val};`));
  }
  // 圆角阶梯 sm6/md8/lg12/xl16/pill999
  assert.match(css, /--radius-sm:\s*6px;[\s\S]*?--radius-md:\s*8px;[\s\S]*?--radius-lg:\s*12px;[\s\S]*?--radius-xl:\s*16px;/);
  assert.match(css, /--radius-pill:\s*999px;/);
  // item 118 日历模块保持未动：不含 Item 119 token 引用
  for (const rel of ['src/features/GlobalCalendarView.tsx']) {
    const src = read(rel);
    assert.ok(!/CONTROL_HEIGHTS|TABLE_TEXT|sg-count|text-hero/.test(src), `${rel}（日历，item 118 并行）不应被 Item 119 改动`);
  }
});
