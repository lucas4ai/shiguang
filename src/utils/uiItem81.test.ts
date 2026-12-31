import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Item 81 回归锁定：
 * - 移动端待办行折叠/展开（子任务）箭头从行左侧移到行右端（Apple 提醒事项式右端入口），
 *   左侧不再放 chevron；同源移动端列表行（笔记 / 检索结果）保持右端 chevron；
 * - 标签胶囊字号 12px → 11px，行高 / padding 同步微调（PC 与移动端同一套共享样式）；
 * - 移动端待办卡片列表不再叠加「今天 / 已完成 / 已取消」分组标题（Item 79 整改不回归）。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const css = read('src/index.css');
const todo = read('src/features/todo/TodoView.tsx');
const dvTable = read('src/components/dataview/DataViewTable.tsx');
const dvList = read('src/components/dataview/DataViewList.tsx');
const notes = read('src/features/NotesView.tsx');
const search = read('src/features/SearchView.tsx');
const tag = read('src/components/shared/Tag.tsx');

test('81-1: 移动端待办行 chevron 位于行右端（标题/字段之后），左侧不放 chevron', () => {
  // Item 134：移动端降级卡片由 DataViewTable 的 <md 分支渲染（同一 fieldDisplay 出口）
  const cardStart = dvTable.indexOf('data-dataview-table-cards');
  assert.ok(cardStart > 0, '存在移动端卡片降级分支');
  const cardBlock = dvTable.slice(cardStart, dvTable.indexOf('桌面 ≥md', cardStart));
  const titleAt = cardBlock.indexOf('<FieldCell');
  const chevronAt = cardBlock.indexOf('<ChevronRight');
  assert.ok(titleAt > 0 && chevronAt > titleAt, 'chevron 位于标题/字段之后（行右端）');
  assert.ok(!/<ChevronRight[\s\S]{0,120}<FieldCell/.test(cardBlock), '左侧不再放 chevron');
  // DataViewList 行同样右端 chevron
  assert.ok(dvList.indexOf('<FieldCell') < dvList.indexOf('<ChevronRight'));
});

test('81-2: 同源移动端列表行的展开入口统一在右端', () => {
  // 笔记手机行：chevron 在标题/摘要/时间之后
  const noteStart = notes.indexOf('const mobileNoteCards');
  const noteEnd = notes.indexOf('return (\n    <ObjectPageShell', noteStart);
  const noteRow = notes.slice(noteStart, noteEnd);
  assert.ok(noteRow.indexOf('formatShortTime(meta.updatedAt)') < noteRow.indexOf('<ChevronRight'), '笔记行 chevron 在右端');
  // 检索结果手机端：「打开」按钮里的右端 chevron
  assert.match(search, /hidden md:inline">打开<\/span>[\s\S]{0,160}<ChevronRight className="h-4 w-4 md:hidden"/);
  // 其余表格视图（账单/日程/剪藏/联系人/自定义/任务/灵感）手机卡片行无左侧 chevron
  for (const rel of [
    'src/features/bill/BillView.tsx',
    'src/features/event/EventView.tsx',
    'src/features/clip/ClipView.tsx',
    'src/features/contact/ContactView.tsx',
    'src/features/custom/GenericObjectView.tsx',
    'src/features/task/TaskView.tsx',
    'src/features/idea/IdeaView.tsx',
  ]) {
    assert.ok(!/ChevronRight/.test(read(rel)), `${rel} 无左侧 chevron 残留`);
  }
});

test('81-3: 标签胶囊字号调小（11px / 行高 1.05rem，移动端 0.95rem，padding 0 .32rem）', () => {
  const start = css.indexOf('.sg-tag {');
  assert.ok(start > 0);
  const block = css.slice(start, css.indexOf('}', start) + 1);
  assert.match(block, /font-size:\s*11px;/, '基础字号 11px（原 12px）');
  assert.match(block, /line-height:\s*1\.05rem;/, '行高同步收窄');
  assert.match(block, /padding:\s*0 0\.32rem;/, '水平 padding 微调');
  assert.ok(!/font-size:\s*var\(--sg-text-meta\)/.test(block), '不再跟随 12px meta 档');
  // 移动端再收一档（共享样式内，两端同一套变量/规则）
  assert.match(css, /@media \(max-width: 767px\)[\s\S]*?\.sg-tag\s*\{\s*line-height:\s*0\.95rem;\s*padding:\s*0 0\.32rem;/);
  assert.match(tag, /stroke-width|11px 字号/, '组件注释同步');
  // AI 小标识跟随缩小
  assert.match(css, /\.sg-tag__mark\s*\{[\s\S]*?font-size:\s*var\(--sg-text-tag-mark\);/);
});

test('81-4: 移动端待办卡片列表无「今天 / 已完成 / 已取消」分组标题（Item 79 不回归）', () => {
  const cardStart = dvTable.indexOf('data-dataview-table-cards');
  const cards = dvTable.slice(cardStart, dvTable.indexOf('桌面 ≥md', cardStart));
  assert.match(cards, /data-dataview-table-cards/);
  assert.ok(!/SectionGroup|分组|今天|已完成|已取消/.test(cards), '手机卡片列表不叠加分组标题');
  assert.ok(!/rowGroup/.test(todo), '待办页不再传 rowGroup 分组行');
});
