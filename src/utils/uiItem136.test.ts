import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SPEC_URNS } from '@shiguang/core';
import { groupableFieldsOf, viewTypeAvailability } from '../components/dataview/dataViewModel';
import { billSchema, createBillSchema } from '../features/bill/billSchema';
import { eventSchema, createEventSchema } from '../features/event/eventSchema';
import { contactSchema } from '../features/contact/contactSchema';

/**
 * Item 136（v3.0 阶段 3B · 对象接入：账单 / 日程 / 联系人）验收回归：
 * A. 三对象 schema 落库 + 字段/kind/options/只读看板/派生只进筛选口径；
 * B. 三对象页面薄壳（<ObjectPage schema/>；无旧 AppFlowy 六视图 / TableConfig / BoardConfig / ObjectQuickAdd / ObjectTable 引用）；
 * C. 共享层只读边界内的最小可选扩展（ObjectPage.headerStrip / groupableFieldsOf 只读排除 / 只读看板可见提示）；
 * D. 三对象零 raw 值路径（fieldDisplay 唯一出口，display/options 中文化）；
 * E. 规范同步 + 验收文档 + 截图 / metrics 全绿 + 零新依赖 + CDP 脚本覆盖。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const exists = (rel: string) => fs.existsSync(path.join(root, rel));

const design = read('docs/design/design.md');
const arch = read('docs/design/architecture-v3.md');
const acceptance = read('docs/design/ui-item136-acceptance.md');
const metrics = JSON.parse(read('docs/design/ui-item136-shots/metrics.json')) as {
  checks: Record<string, boolean>;
  failedChecks: string[];
  shots: Array<{ name: string; note: string }>;
  objects: Record<string, { views: Record<string, { rawMatches: unknown[] }>; boardReadonly: { handlesInBoard: number; hintText: string } }>;
};
const pkg = JSON.parse(read('package.json')) as { dependencies: Record<string, string> };

const OBJECTS = [
  { key: 'bill', urn: SPEC_URNS.BILL, schemaFile: 'src/features/bill/billSchema.ts', viewFile: 'src/features/bill/BillView.tsx', label: '账单', createLabel: '新建账单' },
  { key: 'event', urn: SPEC_URNS.EVENT, schemaFile: 'src/features/event/eventSchema.ts', viewFile: 'src/features/event/EventView.tsx', label: '日程', createLabel: '新建日程' },
  { key: 'contact', urn: SPEC_URNS.CONTACT, schemaFile: 'src/features/contact/contactSchema.ts', viewFile: 'src/features/contact/ContactView.tsx', label: '联系人', createLabel: '新建联系人' },
] as const;

test('136-A: 三对象 schema 落库 — 只读看板（无写入口 / 字段 writable:false / 分组不可写）+ 派生只进筛选', () => {
  for (const schema of [billSchema, eventSchema, contactSchema]) {
    assert.ok(schema.fields.length >= 8, `${schema.label} 字段数量不足`);
    assert.ok(schema.boardField, `${schema.label} 缺 boardField`);
    assert.ok(schema.timelineField, `${schema.label} 缺 timelineField`);
    assert.ok(schema.feedField, `${schema.label} 缺 feedField`);
    // 只读对象：字段全部 writable: false，无通用写入口
    for (const def of schema.fields) {
      assert.notEqual(def.writable, true, `${schema.label}.${def.key} 不应可写`);
      assert.notEqual(def.kind, 'derived', `${schema.label}.${def.key} 派生字段不得进入 fields`);
    }
    // 分组下拉无可用可写字段 → 工具栏提示「该对象无可用状态字段」；看板类型仍可用
    // Item 146 §24.8.1：分组能力 ≠ 可写能力 —— 只读对象同样可分组（含 boardField）
    const groupKeys = groupableFieldsOf(schema).map((f) => f.key);
    assert.ok(groupKeys.length > 0, `${schema.label} 只读对象应可分组`);
    assert.ok(groupKeys.includes(schema.boardField!), `${schema.label} boardField 应可分组`);
    assert.equal(viewTypeAvailability(schema, 'board').available, true, `${schema.label} 只读看板应可用`);
    // 派生字段只在 filterOnlyFields
    for (const def of schema.filterOnlyFields ?? []) {
      assert.ok(!schema.fields.some((f) => f.key === def.key), `${schema.label}.${def.key} 派生项不得同时出现在 fields`);
      assert.equal(def.writable, false, `${schema.label}.${def.key} 派生项应只读`);
    }
  }
  // 账单：写入口仅 status→paid toggle，status 字段仍 writable:false（看板只读）
  const writableBill = createBillSchema({ onMarkPaid: () => undefined });
  assert.equal(typeof writableBill.writeField, 'function');
  assert.equal(writableBill.fields.find((f) => f.key === 'status')!.writable, false);
  assert.equal(billSchema.writeField, undefined);
  // 日程：派生时间桶（今天/即将/已过）只在 filterOnlyFields
  assert.deepEqual(eventSchema.filterOnlyFields!.map((f) => f.key), ['time_bucket', 'media_refs'], 'Item 146/149：time_bucket（可分组）+ media_refs（筛选出口）');
  assert.deepEqual(eventSchema.filterOnlyFields![0]!.options!.map((o) => o.label), ['今天', '即将', '已过']);
  assert.equal(eventSchema.boardField, 'time_bucket');
  assert.ok(createEventSchema({ relations: [], contacts: [] }).fields.some((f) => f.key === 'attendees'));
  // 联系人：派生「近期生日 / 纪念日」只在 filterOnlyFields；看板按分类只读分列
  assert.deepEqual(contactSchema.filterOnlyFields!.map((f) => f.key), ['upcoming_celebration', 'avatar_ref', 'media_refs', 'key_points'], 'Item 146/149：联络/头像/媒体/要点均有出口');
  assert.equal(contactSchema.boardField, 'category');
  // 枚举字段中文选项（零 raw 英文枚举展示）
  const labels = (schema: typeof billSchema, key: string) =>
    (schema.fields.find((f) => f.key === key)?.options ?? []).map((o) => o.label);
  assert.deepEqual(labels(billSchema, 'status'), ['未支付', '已支付', '已取消']);
  // Item 159（§24.5.1 #5）：派生「已逾期」只进 filterOnlyFields 的 overdue 三态选项
  assert.deepEqual(
    (billSchema.filterOnlyFields ?? []).find((f) => f.key === 'overdue')?.options?.map((o) => o.label),
    ['已逾期', '未逾期', '无截止']
  );
  assert.deepEqual(labels(billSchema, 'billing_cycle'), ['一次性', '每月', '每季度', '每年']);
  assert.deepEqual(labels(eventSchema, 'status'), ['已安排', '进行中', '已完成', '已取消']);
  assert.deepEqual(labels(contactSchema, 'status'), ['活跃', '已归档']);
});

test('136-B: 三对象页面薄壳 — <ObjectPage schema/>，无旧六视图 / 旧配置控件 / 内联新建输入 / 旧 ObjectTable', () => {
  for (const o of OBJECTS) {
    const src = read(o.viewFile);
    assert.ok(exists(o.schemaFile), `缺少 ${o.schemaFile}`);
    assert.match(src, /<ObjectPage/, `${o.viewFile} 应使用通用对象页壳`);
    assert.match(src, /create\w*Schema\(\{?/, `${o.viewFile} 使用 schema 工厂`);
    assert.match(src, new RegExp(`createLabel="${o.createLabel}"`), `${o.viewFile} 顶栏新建入口保留`);
    for (const banned of ['AppFlowyView', 'TableConfigControl', 'BoardConfigControl', 'ObjectQuickAdd', 'ObjectTable', '<ObjectPageShell', '<ListTools']) {
      assert.ok(!src.includes(banned), `${o.viewFile} 不应再引用旧实现 ${banned}`);
    }
    assert.ok(!src.includes('<ObjectQuickAdd'), `${o.viewFile} 不应渲染内联新建输入`);
  }
  // App.tsx 未改（仍传同一组 props）
  const app = read('src/App.tsx');
  assert.match(app, /<BillView[\s\S]{0,600}onMarkPaid=\{handleMarkBillPaid\}/);
  assert.match(app, /<EventView[\s\S]{0,700}onSetStatus=/);
  assert.match(app, /<ContactView[\s\S]{0,500}onSelect=/);
  // 既有导出名保留
  const contactView = read('src/features/contact/ContactView.tsx');
  for (const name of ['CONTACT_VIEWS', 'CONTACT_SORT_OPTIONS', 'sortContactsBy', 'ContactCardBody']) {
    assert.match(contactView, new RegExp(`export (function|const) ${name}`), `ContactView 缺少兼容导出 ${name}`);
  }
  // 既有能力保留：账单摘要条 / 日程参与者+地点+时间 / 联系人生日横幅
  assert.match(read('src/features/bill/BillView.tsx'), /HeaderStrip[\s\S]{0,260}本月已付/);
  const eventSchemaSrc = read('src/features/event/eventSchema.ts');
  for (const key of ['attendees', 'location', 'time', 'recurrence']) {
    assert.match(eventSchemaSrc, new RegExp(`key: '${key}'`), `eventSchema 缺少字段 ${key}`);
  }
  assert.match(eventSchemaSrc, /summarizeEventAttendees/);
  const contactViewSrc = read('src/features/contact/ContactView.tsx');
  assert.match(contactViewSrc, /listUpcomingContactCelebrations/);
  assert.match(contactViewSrc, /近期生日 \/ 纪念日/);
  assert.match(contactViewSrc, /headerStrip=\{headerStrip\}/);
});

test('136-C: 共享层最小可选扩展 — headerStrip / 只读分组排除 / 只读看板提示', () => {
  const objectPage = read('src/features/ObjectPage.tsx');
  assert.match(objectPage, /headerStrip\?: ReactNode/);
  assert.match(objectPage, /data-object-header-strip/);
  assert.match(objectPage, /headerStrip \? \([\s\S]{0,160}shrink-0/);
  const model = read('src/components/dataview/dataViewModel.ts');
  const groupFn = model.slice(model.indexOf('export function groupableFieldsOf'), model.indexOf('export function supportsGroupBy'));
  assert.ok(groupFn.length > 0, 'groupableFieldsOf 实现存在');
  assert.ok(!groupFn.includes('writable !== false'), 'Item 146：分组能力不得看 writable');
  assert.match(groupFn, /filterOnlyFields/);
  assert.match(groupFn, /schema\.boardField/);
  assert.match(groupFn, /schema\.groupableFields/);
  assert.match(model, /boardDragWritable/);
  const toolbar = read('src/components/dataview/DataViewToolbar.tsx');
  assert.match(toolbar, /boardReadOnly = isBoard && groupDisabled/);
  assert.match(toolbar, /该对象无可用状态字段 · 只读看板/);
  assert.match(toolbar, /data-dataview-board-hint/);
  // 可写对象（待办）看板仍正常：status/priority 显式 writable:true
  const todoSchema = read('src/features/todo/todoSchema.ts');
  assert.match(todoSchema, /writable: true/);
});

test('136-D: 三对象零 raw 值路径 — schema 字段 display/options 全部中文化，派生项只在 filterOnlyFields', () => {
  for (const o of OBJECTS) {
    const src = read(o.schemaFile);
    assert.match(src, /ObjectViewSchema<ShiguangObject>/, `${o.schemaFile} 应导出 ObjectViewSchema`);
    assert.match(src, /specUrn: SPEC_URNS\./, `${o.schemaFile} 应绑定 specUrn`);
    assert.ok(!src.includes('dangerouslySetInnerHTML'));
    assert.ok(!/\.tsx$/.test(o.schemaFile), 'schema 应为纯数据 .ts（无 JSX）');
  }
  // DataViewFieldCells 唯一出口（复用既有 data-field-key 锚点）
  const cells = read('src/components/dataview/DataViewFieldCells.tsx');
  assert.match(cells, /displayOf\(schema, def, obj, ctx\)/);
  assert.match(cells, /data-field-key=\{def\.key\}/);
  // 账单金额右对齐 / 日程时间右对齐 / 联系人生日右对齐（数值日期 tabular）
  assert.equal(billSchema.fields.find((f) => f.key === 'amount')!.kind, 'money');
  assert.equal(eventSchema.fields.find((f) => f.key === 'time')!.align, 'right');
  assert.equal(contactSchema.fields.find((f) => f.key === 'birthday')!.kind, 'date');
});

test('136-E: 规范同步 + 验收文档 + 截图 / metrics 全绿 + 零新依赖 + CDP 脚本覆盖', () => {
  // 规范同步
  assert.match(design, /### 24\.13 Item 136 落地记录/);
  assert.match(design, /只读看板/);
  assert.match(arch, /3B ✅ 已完成（Item 136 落库）/);
  // 验收文档
  assert.match(acceptance, /Item 136/);
  assert.match(acceptance, /data_views_v2/);
  assert.match(acceptance, /verify-item136-cdp/);
  assert.match(acceptance, /三对象 schema 摘要/);
  assert.match(acceptance, /遗留/);
  // metrics 全绿（三对象六视图 + 看板只读）
  assert.deepEqual(metrics.failedChecks, []);
  const failed = Object.entries(metrics.checks).filter(([, v]) => !v).map(([k]) => k);
  assert.deepEqual(failed, [], `metrics 未通过项：${failed.join(', ')}`);
  assert.ok(Object.keys(metrics.checks).length >= 45, 'metrics 断言数量不足');
  assert.ok(metrics.shots.length >= 30, '截图数量不足');
  for (const o of OBJECTS) {
    for (const id of ['table', 'board', 'gallery', 'list', 'feed', 'timeline']) {
      assert.deepEqual(metrics.objects[o.key]?.views[id]?.rawMatches, [], `${o.key}.${id} 视图存在 raw 值`);
    }
    assert.equal(metrics.objects[o.key]?.boardReadonly.handlesInBoard, 0, `${o.key} 只读看板不应有拖拽手柄`);
    assert.match(metrics.objects[o.key]?.boardReadonly.hintText ?? '', /该对象无可用状态字段/);
  }
  for (const shot of metrics.shots) {
    assert.ok(exists(`docs/design/ui-item136-shots/${shot.name}.png`), `缺少截图 ${shot.name}.png`);
  }
  // 代表性截图
  for (const name of [
    'pc-1440-light-bill-view-table',
    'pc-1440-light-event-view-board',
    'pc-1440-light-contact-view-table',
    'pc-1440-dark-bill-table',
    'pc-drag-bill-01-column-reorder',
    'mobile-390-light-contact-cards',
  ]) {
    assert.ok(exists(`docs/design/ui-item136-shots/${name}.png`), `缺少截图 ${name}.png`);
  }
  // 零新依赖
  for (const banned of ['ag-grid-community', 'react-data-grid', 'vitest', '@testing-library/react', 'zustand', 'framer-motion']) {
    assert.ok(!(banned in pkg.dependencies), `禁止新增依赖 ${banned}`);
  }
  // CDP 脚本覆盖关键段
  const cdp = read('scripts/verify-item136-cdp.mjs');
  for (const token of [
    'appflowy_views_v1',
    'shiguang_columns_bill',
    'shiguang_board_bill',
    'data-col-drop',
    'data-col-resize-indicator',
    'data-row-drop',
    'data-dataview-board-hint',
    'boardReadonlyNoHandles',
    'boardCrossColNoWrite',
    'data-dataview-table-cards',
    '该对象无可用状态字段',
  ]) {
    assert.ok(cdp.includes(token), `verify-item136-cdp.mjs 缺少覆盖 ${token}`);
  }
});
