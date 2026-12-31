import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  getCellAlign,
  alignClassOf,
  cellTextClassOf,
  placeholderClassOf,
  placeholderIsTabular,
  titleLeadingSlotOf,
} from '../components/dataview/DataViewFieldCells';
import {
  DATE_COLUMN_MIN_WIDTH,
  TIME_COLUMN_MIN_WIDTH,
  columnWidthOf,
  isGroupCollapsed,
  toggleGroupCollapsed,
} from '../components/dataview/DataViewTable';
import { groupRowsByField } from '../components/dataview/dataViewModel';
import { todoSchema } from '../features/todo/todoSchema';
import { contactSchema } from '../features/contact/contactSchema';
import { SPEC_URNS } from '@shiguang/core';

/**
 * Item 151（DataView 阶段 2D · 表格核心修复）验收回归：
 * A. 对齐唯一出口 getCellAlign（kind → align / justify / textAlign / tabular）；
 * B. 占位符同列实值档 + `text-ink-muted/70`；
 * C. gutter 24（桌面）/ 40（触控）+ sticky 表头 + 手柄不占流 + hover/focus 可见；
 * D. 表宽 max(100%, totalWidth) / 横向渐隐提示 / 日期列最小宽不截断；
 * E. 分组折叠（collapsedGroups 纯函数 + table/移动卡片渲染 + aria-expanded）；
 * F. schema 展示 hooks（renderFieldAffix / renderTitleLeading / renderTitleBadges）消费；
 * G. data-size 标记 + 单表实现不回归。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const css = read('src/index.css');
const cellsSrc = read('src/components/dataview/DataViewFieldCells.tsx');
const tableSrc = read('src/components/dataview/DataViewTable.tsx');

// 冻结契约对齐矩阵（scripts/acceptance/contract.mjs ALIGN_BY_KIND）。
const ALIGN_BY_KIND: Record<string, 'left' | 'right' | 'center'> = {
  text: 'left',
  longtext: 'left',
  enum: 'left',
  priority: 'left',
  status: 'left',
  tags: 'left',
  refs: 'left',
  url: 'left',
  number: 'right',
  money: 'right',
  percent: 'right',
  progress: 'right',
  date: 'right',
  datetime: 'right',
  time: 'right',
  subtasks: 'right',
  bool: 'center',
};

test('151-A: 对齐唯一出口 getCellAlign — 全 kind 与契约对齐矩阵一致，th/td 同源（center 分支非死代码）', () => {
  for (const [kind, expected] of Object.entries(ALIGN_BY_KIND)) {
    const info = getCellAlign({ kind: kind as never, key: 'f' });
    assert.equal(info.align, expected, `${kind} 应对齐 ${expected}`);
    if (expected === 'left') {
      assert.equal(info.textAlignClass, 'text-left');
      assert.equal(info.justifyClass, 'justify-start');
      assert.equal(info.tabular, false);
    } else if (expected === 'right') {
      assert.equal(info.textAlignClass, 'text-right');
      assert.equal(info.justifyClass, 'justify-end');
      assert.equal(info.tabular, true, `${kind} 右对齐必须 tabular-nums`);
      assert.match(info.rootClass, /tabular-nums/);
    } else {
      assert.equal(info.textAlignClass, 'text-center');
      assert.equal(info.justifyClass, 'justify-center');
      assert.equal(info.tabular, false);
    }
    assert.equal(alignClassOf({ kind: kind as never, align: undefined }), info.legacyClass);
  }
  // 显式 align 优先（自定义列 col.align）
  assert.equal(getCellAlign({ kind: 'number', align: 'left', key: 'x' }).align, 'left');
  assert.equal(getCellAlign({ kind: 'text', align: 'right', key: 'x' }).align, 'right');
  assert.equal(getCellAlign({ kind: 'text', align: 'center', key: 'x' }).align, 'center');
  // 操作 / 选择列居中（center 分支真实存在）
  assert.equal(getCellAlign({ kind: 'text', key: 'actions' }).align, 'center');
  assert.equal(getCellAlign({ kind: 'text', key: 'selection' }).align, 'center');
  assert.equal(getCellAlign({ kind: 'text', key: 'op', label: '操作' }).align, 'center');
  // tabular 判定与对齐一致
  assert.equal(placeholderIsTabular({ kind: 'datetime', align: undefined }), true);
  assert.equal(placeholderIsTabular({ kind: 'tags', align: undefined }), false);
});

test('151-B: 空值占位符继承同列实值字号档（title 14/500、status/enum/priority 12/500、tags 11/14、数值日期 14/24 tabular、meta 12/17）+ ink-muted/70', () => {
  // title / 主列
  assert.equal(cellTextClassOf({ kind: 'text' }, 'title'), 'text-body font-medium');
  // 徽标类（表格 12/500）
  for (const kind of ['status', 'enum', 'priority']) {
    assert.equal(cellTextClassOf({ kind: kind as never }, 'cell'), 'text-meta font-medium');
  }
  // 标签胶囊 11/14/500（DataView 显式 CSS 类，取 --sg-text-tag/--sg-leading-tag）
  assert.equal(cellTextClassOf({ kind: 'tags' }, 'cell'), 'sg-dataview-tag-text');
  assert.match(css, /\.sg-dataview-tag-text\s*\{[\s\S]*?font-size:\s*var\(--sg-text-tag\);\s*line-height:\s*var\(--sg-leading-tag\);/);
  assert.match(css, /\[data-dataview\] \.sg-tag[\s\S]{0,120}font-size:\s*var\(--sg-text-tag\);/);
  // 数值 / 日期 14/24 tabular-nums
  for (const kind of ['date', 'datetime', 'time', 'number', 'money', 'percent', 'progress', 'subtasks']) {
    assert.equal(cellTextClassOf({ kind: kind as never }, 'cell'), 'text-body tabular-nums');
  }
  // 正文 14/24
  assert.equal(cellTextClassOf({ kind: 'text' }, 'cell'), 'text-body');
  assert.equal(cellTextClassOf({ kind: 'refs' }, 'cell'), 'text-body');
  // meta 档 12/17
  assert.equal(cellTextClassOf({ kind: 'text' }, 'meta'), 'text-meta');
  assert.equal(cellTextClassOf({ kind: 'number' }, 'meta'), 'text-meta');
  // 占位统一 ink-muted/70，不绕过档位
  for (const [kind, size] of [
    ['text', 'title'],
    ['status', 'cell'],
    ['tags', 'cell'],
    ['date', 'cell'],
    ['text', 'meta'],
  ] as const) {
    const cls = placeholderClassOf({ kind: kind as never }, size);
    assert.match(cls, /text-ink-muted\/70/);
    assert.ok(cls.startsWith(cellTextClassOf({ kind: kind as never }, size)), `${kind}/${size} 占位须继承实值档`);
  }
  assert.ok(
    !/display\.isPlaceholder[\s\S]{0,120}<span className="text-ink-muted\/70">/.test(cellsSrc),
    '占位符不得回退裸 span（必须继承 size/kind 档）'
  );
  // 源码消费标记
  assert.match(cellsSrc, /data-size=\{size\}/);
  assert.match(cellsSrc, /data-placeholder="true"/);
  assert.match(cellsSrc, /text-ink-muted\/70/);
});

test('151-C: gutter 24（桌面）/ 40（触控）+ sticky 表头 + 手柄不占流 + hover/focus 可见', () => {
  assert.match(css, /--sg-dataview-gutter:\s*24px;/);
  assert.match(css, /@media \(hover: none\)[\s\S]{0,200}\[data-dataview-table-grid\][\s\S]{0,80}--sg-dataview-gutter:\s*40px;/);
  assert.match(css, /\.sg-dataview-th\s*\{[\s\S]*?position:\s*sticky;[\s\S]*?top:\s*0;[\s\S]*?z-index:\s*2;/);
  assert.match(css, /\.sg-dataview-row-handle,\s*\.sg-dataview-col-handle\s*\{[\s\S]*?position:\s*absolute;/);
  assert.match(css, /\[data-dataview-row\]:focus-within \.sg-drag-handle\s*\{[\s\S]*?opacity:\s*1;/);
  // 首列（标题）表头与单元格统一预留 gutter（paddingLeft calc(cellX + var(--sg-dataview-gutter))）
  assert.match(tableSrc, /paddingLeft: isFirstCol\s*\n?\s*\? `calc\(\$\{V3_VIEW\.table\.cellX\}px \+ var\(--sg-dataview-gutter\)/);
  assert.match(tableSrc, /paddingLeft: isFirstCol\s*\n?\s*\? `calc\(\$\{V3_VIEW\.table\.cellX\}px \+ var\(--sg-dataview-gutter\)[\s\S]{0,120}padLeft/);
  // 非首列：表头 label 与单元格文字同起点 cellX（列手柄 left: -8 绝对定位不占流）
  assert.match(css, /\.sg-dataview-col-handle\s*\{[\s\S]*?left:\s*-8px;/);
  assert.match(tableSrc, /: V3_VIEW\.table\.cellX,/);
  // 行手柄绝对定位在 gutter、tr 本体带 data-drag-row（且保留 data-dataview-row）
  assert.match(tableSrc, /data-dataview-row\s*\n?\s*data-drag-row/);
  assert.match(tableSrc, /className="sg-dataview-row-handle"/);
  assert.match(tableSrc, /className="sg-dataview-col-handle"/);
  // 表头不再硬编码 text-left（对齐走 getCellAlign）
  assert.ok(!/className="[^"]*text-left[^"]*"/.test(tableSrc.split('data-column-key')[1]?.slice(0, 400) ?? ''), 'th 不得硬编码 text-left');
  assert.match(tableSrc, /getCellAlign\(def\)/);
  assert.match(tableSrc, /data-column-align=\{alignInfo\.align\}/);
});

test('151-D: 表宽 max(100%, totalWidth) + 横向渐隐提示 + 日期列最小宽不截断', () => {
  assert.match(tableSrc, /width:\s*`max\(100%, \$\{totalWidth\}px\)`/);
  assert.match(tableSrc, /data-dataview-hscroll-hint/);
  assert.match(tableSrc, /const minWidth =\s*def\.kind === 'date' \|\| def\.kind === 'datetime'/);
  assert.ok(DATE_COLUMN_MIN_WIDTH >= 168, '日期列最小宽应 ≥168（含 gutter/padding 后 188）');
  assert.ok(TIME_COLUMN_MIN_WIDTH >= 160);
  // 显式 schema width（如 120/150）也会被抬到最小宽（不截断 16 字符）
  assert.equal(columnWidthOf({ key: 'due_at', kind: 'datetime', width: 150, label: '到期' } as never, {}), DATE_COLUMN_MIN_WIDTH);
  assert.equal(columnWidthOf({ key: 'birthday', kind: 'date', width: 120, label: '生日' } as never, {}), DATE_COLUMN_MIN_WIDTH);
  assert.equal(columnWidthOf({ key: 'updated_at', kind: 'datetime', width: 132, label: '更新' } as never, { updated_at: 140 }), DATE_COLUMN_MIN_WIDTH);
  // 非日期列尊重宽度
  assert.equal(columnWidthOf({ key: 'status', kind: 'status', width: 96, label: '状态' } as never, {}), 96);
  assert.equal(columnWidthOf({ key: 'status', kind: 'status', width: 96, label: '状态' } as never, { status: 120 }), 120);
  // 首列默认宽补偿 gutter 24 + 标题前导槽（保持文字可用宽与 schema 设计一致；显式存储宽不再重复补偿）
  assert.equal(columnWidthOf({ key: 'title', kind: 'text', width: 260, label: '标题' } as never, {}, { titleKey: 'title', leadingSlot: 46 }), 260 + 24 + 46);
  assert.equal(columnWidthOf({ key: 'title', kind: 'text', width: 260, label: '标题' } as never, { title: 300 }, { titleKey: 'title', leadingSlot: 46 }), 300);
  // 表头 label min 宽（不被裁切）：阅读时长（分）7 CJK ×12 + 32 = 116 (> schema 100)
  assert.ok(columnWidthOf({ key: 'reading_minutes', kind: 'number', width: 100, label: '阅读时长（分）' } as never, {}) >= 116);
  assert.equal(columnWidthOf({ key: 'reading_minutes', kind: 'number', width: 100, label: '阅读时长（分）' } as never, {}), 116);
});

test('151-E: 分组折叠 — collapsedGroups 纯函数 + 折叠隐藏行/组头仍在 + aria-expanded + 移动卡片同分组 + reload 持久化写回', () => {
  assert.equal(isGroupCollapsed(undefined, 'open'), false);
  assert.equal(isGroupCollapsed(['open'], 'open'), true);
  assert.deepEqual(toggleGroupCollapsed(undefined, 'open'), ['open']);
  assert.deepEqual(toggleGroupCollapsed(['open', 'done'], 'open'), ['done']);
  assert.deepEqual(toggleGroupCollapsed(['open'], 'done'), ['open', 'done']);
  // 真实 schema + groupRowsByField collapsedGroups 标记
  const rows = [
    { object_id: 'a', object_type: SPEC_URNS.TODO, version_hlc: '1', updated_at: '', tags: [], payload: { title: 'A', status: 'open' } },
    { object_id: 'b', object_type: SPEC_URNS.TODO, version_hlc: '2', updated_at: '', tags: [], payload: { title: 'B', status: 'done' } },
    { object_id: 'c', object_type: SPEC_URNS.TODO, version_hlc: '3', updated_at: '', tags: [], payload: { title: 'C' } },
  ] as never[];
  // 去掉 schema 的默认 display 归一（否则缺 status 会按默认 'open' 归一），验证真实空值组。
  const rawTodoSchema = {
    ...todoSchema,
    fields: todoSchema.fields.map((f) => (f.key === 'status' ? { ...f, display: undefined } : f)),
  };
  const buckets = groupRowsByField(rawTodoSchema, rows, 'status', {
    keepEmpty: false,
    collapsedGroups: ['open'],
  });
  const open = buckets.find((b) => b.value === 'open');
  const done = buckets.find((b) => b.value === 'done');
  assert.equal(open?.collapsed, true, 'open 组折叠标记');
  assert.equal(done?.collapsed, false);
  // 空值组成立（未设置）
  const emptyBucket = buckets.find((b) => b.value === '');
  assert.ok(emptyBucket && emptyBucket.label === '未设置', '空值组正常显示（未设置）');
  assert.equal(emptyBucket?.count, 1);
  // 写回 view.collapsedGroups + 组头/折叠控件 + 折叠隐藏行
  assert.match(tableSrc, /onViewChange\(\{\s*collapsedGroups: toggleGroupCollapsed/);
  assert.match(tableSrc, /data-dataview-group-header=\{group\.value\}/);
  assert.match(tableSrc, /data-dataview-group-row=\{group\.value\}/);
  assert.match(tableSrc, /data-group-toggle/);
  assert.match(tableSrc, /aria-expanded=\{!collapsed\}/);
  assert.match(tableSrc, /collapsed \? null : group\.items\.map\(renderRow\)/);
  assert.match(tableSrc, /collapsed \? null : group\.items\.map\([^)]*\)/);
  // 移动卡片同分组（cards 容器内出现 group header / toggle）
  const cardStart = tableSrc.indexOf('data-dataview-table-cards');
  const cardBlock = tableSrc.slice(cardStart, tableSrc.indexOf('桌面 ≥md', cardStart));
  assert.match(cardBlock, /data-dataview-group-header=\{entry\.value\}/);
  assert.match(cardBlock, /data-group-toggle/);
  assert.match(cardBlock, /aria-expanded=\{!entry\.collapsed\}/);
  // 组头文案以计数结尾（验收脚本 /(\d+)\s*$/ 识别计数）
  assert.match(tableSrc, /font-normal tabular-nums">\{group\.items\.length\}<\/span>/);
  // 只读可分组 / 分组折叠不依赖写入口（dataViewModel 能力 + table 只读不拦分组渲染）
  assert.ok(!/readOnly[\s\S]{0,60}groups/.test(tableSrc.split('const groups')[1]?.slice(0, 600) ?? ''), '分组渲染不被 readOnly 禁用');
});

test('151-F: schema 展示 hooks 消费 — renderFieldAffix 非 null 以节点为准，标题前导/徽标 + 完成弱化', () => {
  assert.match(cellsSrc, /schema\.renderFieldAffix/);
  assert.match(cellsSrc, /schema\.renderTitleLeading/);
  assert.match(cellsSrc, /schema\.renderTitleBadges/);
  assert.match(cellsSrc, /affix !== null && affix !== undefined \?/);
  // 标题前导槽（order: -1 视觉前置 + 固定槽宽，不挤动标题文字起点）
  assert.match(css, /\.sg-dataview-title-leading\s*\{[\s\S]*?order:\s*-1;/);
  assert.match(cellsSrc, /titleLeadingSlotOf\(schema\)/);
  assert.equal(titleLeadingSlotOf({ specUrn: SPEC_URNS.TODO, renderTitleLeading: () => null }), 46);
  assert.equal(titleLeadingSlotOf({ specUrn: SPEC_URNS.CONTACT, renderTitleLeading: () => null }), 24);
  assert.equal(titleLeadingSlotOf({ specUrn: SPEC_URNS.TODO }), 0);
  assert.equal(titleLeadingSlotOf(todoSchema), 46);
  assert.equal(titleLeadingSlotOf(contactSchema), 24);
  // 表头 title 预留同槽（表头 label 左起点 === 标题文字左起点）
  assert.match(tableSrc, /const padLeft = isTitle && titleLeadingSlot > 0 \? titleLeadingSlot : 0;/);
  assert.match(tableSrc, /padLeft > 0 \? ` \+ \$\{padLeft\}px` : ''/);
});

test('151-G: 数据属性锚点与既有单表实现不回归', () => {
  assert.match(cellsSrc, /data-field-key=\{def\.key\}/);
  assert.match(cellsSrc, /data-field-kind=\{def\.kind\}/);
  assert.match(cellsSrc, /data-field-placeholder=\{display\.isPlaceholder \? 'true' : undefined\}/);
  assert.match(cellsSrc, /data-size=\{size\}/);
  // 单表实现不回归
  assert.equal((tableSrc.match(/<table\b/g) ?? []).length, 1, 'DataViewTable 单表实现');
  // 行线 / 列线 hairline border-line/70（不再 /40 /60）
  assert.match(tableSrc, /border-r border-line\/70/);
  assert.match(tableSrc, /border-b border-line\/70/);
  assert.ok(!/border-line\/(40|60)/.test(tableSrc), '列线不得再用 /40 或 /60');
  // sticky 表头仅桌面表格，卡片无 sticky
  const cardStart = tableSrc.indexOf('data-dataview-table-cards');
  const cardBlock = tableSrc.slice(cardStart, tableSrc.indexOf('桌面 ≥md', cardStart));
  assert.ok(!/sg-dataview-th/.test(cardBlock), '移动卡片分支不套 sticky 表头');
});
