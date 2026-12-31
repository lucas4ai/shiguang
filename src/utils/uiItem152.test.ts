import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { ShiguangObject } from '@shiguang/core';
import { groupRowsByField } from '../components/dataview/dataViewModel';
import { mediaSchema } from '../features/media/mediaSchema';
import { todoSchema } from '../features/todo/todoSchema';

/**
 * Item 152（v3 DataView 阶段 2E1 · List + Gallery 分组渲染与折叠）验收回归：
 * A. 分组渲染与折叠（两视图均消费 view.groupBy + collapsedGroups，分组头 32px + label + 计数，
 *    折叠 button + aria-expanded，键盘可达，折叠隐藏组内容，折叠状态写回 view.collapsedGroups）；
 * B. Gallery 月份分组（captured_month 派生 text 字段 → 按月分节 + data-gallery-month-group）；
 * C. schema 展示扩展消费（renderCover + 首字回退 / renderTitleLeading / renderTitleBadges /
 *    renderFieldAffix 非 null 替换纯文本并保留 data-field-key 锚点）；
 * D. 既有不变量不回归（cardSize S/M/L 列数、List 行高 40/56 + compact 32/48、窄屏不横溢、
 *    无 groupBy 保持平铺、DataView.tsx 零改动）。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');

const LIST = 'src/components/dataview/DataViewList.tsx';
const GALLERY = 'src/components/dataview/DataViewGallery.tsx';

test('152-A: List 分组渲染 + 折叠 + aria + collapsedGroups 写回', () => {
  const list = read(LIST);
  assert.match(list, /groupRowsByField\(schema, orderedRows, view\.groupBy/, 'List 消费 view.groupBy 分组');
  assert.match(list, /collapsedGroups: view\.collapsedGroups \?\? \[\]/, 'List 传入 collapsedGroups');
  assert.match(list, /data-dataview-group-header=\{group\.value\}/, 'List 分组头钩子（含组值）');
  assert.match(list, /data-group-toggle/, 'List 折叠按钮钩子');
  assert.match(list, /aria-expanded=\{!collapsed\}/, 'List 折叠按钮 aria-expanded 同步');
  assert.match(list, /type="button"/, '折叠控件为原生 button（Enter/Space 键盘可达）');
  assert.match(list, /style=\{\{ height: V3_VIEW\.groupRowHeight \}\}/, 'List 分组头高 32（V3_VIEW.groupRowHeight）');
  assert.match(list, /group\.label/, 'List 分组头 label');
  assert.match(list, /\{group\.count\}/, 'List 分组头计数');
  assert.match(list, /!collapsed \? group\.rows\.map\(renderRow\) : null/, 'List 折叠隐藏组内条目');
  assert.match(list, /onViewChange\(\{ collapsedGroups: \[\.\.\.set\] \}\)/, 'List 折叠写回 collapsedGroups');
  assert.match(list, /: orderedRows\.map\(renderRow\)/, 'List 无 groupBy 保持平铺');
  // 分组时禁用行拖拽（canReorder 已含 !view.groupBy）
  assert.match(list, /\(view\.sort\?\.length \?\? 0\) === 0 && !view\.groupBy/);
  // 既有拖拽原语/DOM 钩子保留
  for (const kept of ['<DragHandle', '<DropIndicator', 'useDataViewDrag(', 'handleHandleKeyDown', 'liveRegion', 'data-list-row', 'updateManualOrderForMove']) {
    assert.ok(list.includes(kept), `List 既有不变量缺失：${kept}`);
  }
});

test('152-A: Gallery 分组渲染 + 折叠 + aria + collapsedGroups 写回（无 DataView.tsx 改动）', () => {
  const gallery = read(GALLERY);
  assert.match(gallery, /groupRowsByField\(schema, rows, view\.groupBy/, 'Gallery 消费 view.groupBy 分组');
  assert.match(gallery, /collapsedGroups: view\.collapsedGroups \?\? \[\]/, 'Gallery 传入 collapsedGroups');
  assert.match(gallery, /data-dataview-group-header=\{group\.value\}/, 'Gallery 分组头钩子（含组值）');
  assert.match(gallery, /data-group-toggle/, 'Gallery 折叠按钮钩子');
  assert.match(gallery, /aria-expanded=\{!collapsed\}/, 'Gallery 折叠按钮 aria-expanded 同步');
  assert.match(gallery, /type="button"/, '折叠控件为原生 button');
  assert.match(gallery, /style=\{\{ height: V3_VIEW\.groupRowHeight \}\}/, 'Gallery 分组头高 32');
  assert.match(gallery, /group\.label/, 'Gallery 分组头 label');
  assert.match(gallery, /\{group\.count\}/, 'Gallery 分组头计数');
  assert.match(gallery, /!collapsed \? <div className=\{gridClass\}>\{group\.rows\.map\(renderCard\)\}<\/div> : null/, 'Gallery 折叠隐藏组内卡片');
  assert.match(gallery, /changeView\(\{ collapsedGroups: \[\.\.\.set\] \}\)/, 'Gallery 折叠写回 collapsedGroups');
  assert.match(gallery, /: rows\.map\(renderCard\)/, 'Gallery 无 groupBy 保持平铺网格');
  // 折叠写回：可接收 onViewChange，缺省自持 useDataViewPrefs 持久化（DataView.tsx 不改）
  assert.match(gallery, /onViewChange\?: \(patch: ViewConfigPatch\) => void/);
  assert.match(gallery, /const prefs = useDataViewPrefs\(schema\)/);
  assert.match(gallery, /prefs\.updateView\(view\.id, patch\)/);
  const dataView = read('src/components/dataview/DataView.tsx');
  assert.match(dataView, /<DataViewGallery schema=\{schema\} rows=\{sorted\} view=\{view\} ctx=\{ctx\} onOpen=\{onOpen\} \/>/, 'DataView.tsx 仍为原样调用（零改动）');
});

test('152-B: Gallery 月份分组（captured_month 派生 text 字段按月分节 + data-gallery-month-group）', () => {
  const gallery = read(GALLERY);
  assert.match(gallery, /view\.groupBy === 'captured_month'/, '识别 captured_month 月份分组');
  assert.match(gallery, /'data-gallery-month-group': group\.value/, '月份分组节提供 data-gallery-month-group 钩子');
  // 纯函数层：媒体 schema 的 captured_month 分组按月出桶（无 options → 动态桶，标签 YYYY-MM）
  const rows: ShiguangObject[] = [
    { object_id: 'm1', spec_urn: mediaSchema.specUrn, payload: { title: 'A', captured_at: '2026-10-03T08:00:00Z' } },
    { object_id: 'm2', spec_urn: mediaSchema.specUrn, payload: { title: 'B', captured_at: '2026-12-01T08:00:00Z' } },
    { object_id: 'm3', spec_urn: mediaSchema.specUrn, payload: { title: 'C', captured_at: '2026-10-20T08:00:00Z' } },
  ] as unknown as ShiguangObject[];
  const buckets = groupRowsByField(mediaSchema, rows, 'captured_month', { keepEmpty: false });
  assert.equal(buckets.length, 2, '两个月桶');
  assert.deepEqual(buckets.map((b) => b.count), [2, 1], '组内计数正确');
  assert.match(String(buckets[0]!.label), /^\d{4}-\d{2}$/, '月份组标签为 YYYY-MM');
  assert.equal(buckets[0]!.rows[0]!.object_id, 'm1');
  // 折叠标记（按组值）
  const collapsed = groupRowsByField(mediaSchema, rows, 'captured_month', {
    keepEmpty: false,
    collapsedGroups: [buckets[0]!.value],
  });
  assert.equal(collapsed[0]!.collapsed, true);
  assert.equal(collapsed[1]!.collapsed, false);
});

test('152-A2: 空值组显示（未设置桶）+ 月份分组完整（纯函数层）', () => {
  const rows: ShiguangObject[] = [
    { object_id: 'm1', spec_urn: mediaSchema.specUrn, payload: { title: '有日期', captured_at: '2026-10-03T08:00:00Z' } },
    { object_id: 'm2', spec_urn: mediaSchema.specUrn, payload: { title: '无日期' } },
  ] as unknown as ShiguangObject[];
  const buckets = groupRowsByField(mediaSchema, rows, 'captured_month', { keepEmpty: false });
  const emptyBucket = buckets.find((b) => b.value === '');
  assert.ok(emptyBucket, '空值行落入「未设置」组（keepEmpty:false 只过滤 0 行桶）');
  assert.equal(emptyBucket!.label, '未设置');
  assert.equal(emptyBucket!.count, 1);
  const datedBucket = buckets.find((b) => b.value !== '');
  assert.match(String(datedBucket!.label), /^\d{4}-\d{2}$/, '月份组标签为 YYYY-MM');
  assert.equal(datedBucket!.count, 1, '月份组计数精确');
  // 枚举分组：空桶（keepEmpty:false）被过滤、非空桶计数精确
  const todoRows: ShiguangObject[] = [
    { object_id: 't1', spec_urn: todoSchema.specUrn, payload: { title: '进行中', status: 'in_progress' } },
  ] as unknown as ShiguangObject[];
  const statusBuckets = groupRowsByField(todoSchema, todoRows, 'status', { keepEmpty: false });
  assert.equal(statusBuckets.length, 1, 'keepEmpty:false 只保留有行桶');
  assert.equal(statusBuckets[0]!.value, 'in_progress');
  assert.equal(statusBuckets[0]!.count, 1);
});

test('152-C: schema 展示扩展消费 — cover / titleLeading / titleBadges / fieldAffix 替换 + data-* 锚点', () => {
  for (const [file, src] of [
    [LIST, read(LIST)],
    [GALLERY, read(GALLERY)],
  ] as const) {
    assert.match(src, /schema\.renderTitleLeading \? schema\.renderTitleLeading\(obj, ctx\) : null/, `${file} 消费 renderTitleLeading`);
    assert.match(src, /schema\.renderTitleBadges \? schema\.renderTitleBadges\(obj, ctx\) : null/, `${file} 消费 renderTitleBadges`);
    assert.match(src, /schema\.renderFieldAffix \? schema\.renderFieldAffix\(fieldKey, obj, ctx\)/, `${file} 消费 renderFieldAffix`);
    assert.match(src, /data-field-key=\{def\.key\}/, `${file} affix 保留 data-field-key 锚点`);
    assert.match(src, /data-field-kind=\{def\.kind\}/, `${file} affix 保留 data-field-kind 锚点`);
    assert.match(src, /if \(affix !== null\)/, `${file} affix 非 null 替换纯文本`);
    assert.ok(!/\.payload\b/.test(src), `${file} 不得直接读 obj.payload（统一走 fieldDisplay/schema hook）`);
  }
  const gallery = read(GALLERY);
  assert.match(gallery, /schema\.renderCover \? schema\.renderCover\(obj\) : null/, 'Gallery 封面走 renderCover');
  assert.match(gallery, /cover \?\? <span>\{initial\}<\/span>/, 'Gallery 封面 null 回退首字');
  assert.match(gallery, /aspect-video/, '封面容器保持 16:9');
  assert.match(gallery, /data-field-affix="title"/, '标题 affix 替换锚点');
  // B 线 hook 已存在于 schema（消费前置）
  assert.equal(typeof mediaSchema.renderCover === 'function' || mediaSchema.renderCover === undefined, true);
  assert.equal(typeof todoSchema.renderFieldAffix, 'function', 'todoSchema 提供 renderFieldAffix');
  assert.equal(typeof todoSchema.renderTitleLeading, 'function', 'todoSchema 提供 renderTitleLeading');
});

test('152-D: cardSize S/M/L 列数 + 行高 40/56（compact 32/48）+ 移动 390 不横溢，不新增 CSS', () => {
  const gallery = read(GALLERY);
  assert.match(gallery, /s: 'grid-cols-2 md:grid-cols-3 xl:grid-cols-5'/, 'cardSize s 列数');
  assert.match(gallery, /m: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'/, 'cardSize m 列数（移动 1 列）');
  assert.match(gallery, /l: 'grid-cols-1 lg:grid-cols-2 xl:grid-cols-3'/, 'cardSize l 列数（移动 1 列）');
  assert.match(gallery, /data-card-size=\{view\.cardSize\}/, 'data-card-size 保留');
  assert.match(gallery, /min-w-0/, '窄屏不横溢（min-w-0）');
  const list = read(LIST);
  assert.match(list, /V3_VIEW\.listRowMetaHeight/, 'List 含 meta 行高 56');
  assert.match(list, /V3_VIEW\.listRowHeight/, 'List 单行行高 40');
  assert.match(list, /V3_VIEW\.listRowCompactMetaHeight/, 'List compact 含 meta 48');
  assert.match(list, /V3_VIEW\.listRowCompactHeight/, 'List compact 单行 32');
  assert.match(list, /data-density=\{view\.density\}/, 'List density 属性保留');
  // 写域约束：两个组件均不新增 `<style>` / index.css 注入
  for (const [file, src] of [[LIST, list], [GALLERY, gallery]] as const) {
    assert.ok(!/<style\b/.test(src), `${file} 不得内联新增 CSS 块`);
  }
});
