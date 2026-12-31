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
const notes = read('src/features/note/NotesView.tsx');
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
  // Item 135：笔记手机行迁入 DataViewTable <md 卡片降级（同一右端 chevron，81-1 已断言）
  assert.match(notes, /<ObjectPage/, '笔记使用 v3 通用对象页壳');
  assert.ok(!notes.includes('mobileNoteCards'), '笔记不再自写手机行');
  assert.ok(dvTable.indexOf('<ChevronRight') > dvTable.indexOf('data-dataview-table-cards'), '共享手机卡片行 chevron 在右端');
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

test('81-3: 标签胶囊字号 11/14（--text-tag，§21.1.1 硬规则 4），移动端不得覆盖行高，padding 0 .32rem', () => {
  const start = css.indexOf('.sg-tag {');
  assert.ok(start > 0);
  const block = css.slice(start, css.indexOf('}', start) + 1);
  assert.match(block, /font-size:\s*var\(--text-tag\);/, '基础字号走 --text-tag 语义档 11px（Item 150：不再硬编码 11px）');
  assert.match(block, /line-height:\s*var\(--text-tag--line-height\);/, '行高走 --text-tag--line-height（11/14，§21.1.1）');
  assert.match(block, /padding:\s*0 0\.32rem;/, '水平 padding 微调');
  assert.ok(!/font-size:\s*var\(--sg-text-meta\)/.test(block), '不再跟随 12px meta 档');
  // 移动端不得在断点覆盖 .sg-tag 行高（§21.1.1 fs-11 例外登记：已删 0.95rem），仅保留内边距收紧
  assert.match(css, /@media \(max-width: 767px\)[\s\S]*?\.sg-tag\s*\{[^}]*padding:\s*0 0\.32rem;/);
  assert.ok(!/\.sg-tag\s*\{[^}]*line-height:\s*0\.95rem/.test(css), '移动断点不得覆盖 .sg-tag 行高（§21.5 #6）');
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
