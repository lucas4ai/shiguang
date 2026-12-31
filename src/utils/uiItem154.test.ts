import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  VIEW_DELETE_GUARD_MESSAGE,
  boardColumnField,
  buildDefaultViewFor,
  buildFilterFields,
  dataFieldsOf,
  defaultHiddenKeysOf,
  defaultViewsFor,
  ensureDefaultViews,
  groupByUnsupportedMessage,
  groupableFieldsOf,
  resolveViewFields,
  supportsGroupBy,
  viewDeleteGuard,
  viewTypeAvailability,
} from '../components/dataview/dataViewModel';
import type { ObjectViewSchema } from '../components/dataview/types';
import type { DataViewType } from './viewConfig';
import { todoSchema } from '../features/todo/todoSchema';
import { taskSchema } from '../features/task/taskSchema';
import { noteSchema } from '../features/note/noteSchema';
import { ideaSchema } from '../features/idea/ideaSchema';
import { billSchema } from '../features/bill/billSchema';
import { eventSchema } from '../features/event/eventSchema';
import { contactSchema } from '../features/contact/contactSchema';
import { clipSchema } from '../features/clip/clipSchema';
import { mediaSchema } from '../features/media/mediaSchema';
import { buildCustomSchema } from '../features/custom/customSchema';

/**
 * Item 154（v3 DataView 阶段 2F · 线 F：Toolbar + Tabs + FieldConfig/Sort/Filter 接线新契约）验收回归：
 *
 * A. 视图标签条（Tabs）：只渲染 `views`（默认集由 schema.defaultViews 决定，不再 6 内置全量）；
 *   右键/菜单删除走 A 线 `viewDeleteGuard`（所有视图含默认可删；仅剩 1 个时禁用 + 可见文案
 *   「至少保留 1 个视图」）；新增视图 6 类型 + board 无分组字段置灰原因；横滚渐隐/min-width 64 保持。
 * B. 工具栏（Toolbar）：分组控件字段 = `groupableFieldsOf`（只读 enum/status/priority 与
 *   `schema.groupableFields`，含 event `time_bucket` / media `captured_month`）；
 *   `supportsGroupBy` false（feed/timeline）→ disabled + 可见说明 `data-dataview-group-hint`；
 *   board 视图下分组 = 列字段（`boardColumnField`），options 并入 `boardField` / `view.groupBy`。
 * C. 筛选 / 排序：字段池 = 全部 `schema.fields`（含 defaultHidden）+ `filterOnlyFields`；
 *   派生字段只进筛选（overdue 三态 / time_bucket）；关键词搜索经 `searchTextOf` 唯一出口。
 * D. 字段配置（FieldConfig）：defaultHidden 字段仍列出（隐藏态可勾选恢复）并标「默认隐藏」；
 *   顺序 / 显隐 / 宽度写回 view.fields；派生字段不出现在面板。
 * E. 写域边界：DataView.tsx 现有 props 已足够（Tabs onDelete=prefs.deleteView / toolbar onViewChange）。
 */

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');

const tabs = read('src/components/dataview/DataViewTabs.tsx');
const toolbar = read('src/components/dataview/DataViewToolbar.tsx');
const fieldConfig = read('src/components/dataview/DataViewFieldConfig.tsx');
const sortPanel = read('src/components/dataview/DataViewSortPanel.tsx');
const filterPanel = read('src/components/dataview/DataViewFilterPanel.tsx');
const dataView = read('src/components/dataview/DataView.tsx');

const SCHEMAS: Array<[string, ObjectViewSchema]> = [
  ['待办', todoSchema as ObjectViewSchema],
  ['任务', taskSchema as ObjectViewSchema],
  ['灵感', ideaSchema as ObjectViewSchema],
  ['笔记', noteSchema as ObjectViewSchema],
  ['账单', billSchema as ObjectViewSchema],
  ['日程', eventSchema as ObjectViewSchema],
  ['联系人', contactSchema as ObjectViewSchema],
  ['剪藏', clipSchema as ObjectViewSchema],
  ['视觉', mediaSchema as ObjectViewSchema],
  ['自定义', buildCustomSchema(
    {
      spec_urn: 'urn:shiguang:object:custom:item154demo:1',
      schema_version: '1.0.0',
      title: '书单',
      description: '演示配方',
      payload_schema: {
        type: 'object',
        properties: {
          title: { type: 'string', title: '标题' },
          genre: { type: 'string', enum: ['fiction', 'nonfiction'], title: '类型' },
        },
      },
    } as unknown as Parameters<typeof buildCustomSchema>[0],
    { specUrn: 'urn:shiguang:object:custom:item154demo:1' }
  ) as ObjectViewSchema],
];

// ══ A. 视图标签条（Tabs）══════════════════════════════════════════════════════

test('154-A: Tabs 删除走 viewDeleteGuard（默认视图可删 / 仅剩 1 个禁用 + 可见文案），不再按 id 前缀', () => {
  // 不再按内置 id 禁止删除
  assert.ok(!tabs.includes('isBuiltinViewId'), 'DataViewTabs 不得再用 isBuiltinViewId 判定删除');
  assert.ok(!/['"]内置视图不可删除['"]/.test(tabs), '旧「内置视图不可删除」文案归零');
  assert.match(tabs, /import \{[\s\S]{0,320}viewDeleteGuard,[\s\S]{0,120}\} from '\.\/dataViewModel'/);
  assert.match(tabs, /VIEW_DELETE_GUARD_MESSAGE/);
  assert.match(tabs, /viewDeleteGuard\(views, menuView\.id\)/);
  assert.match(tabs, /disabled=\{!deleteGuard\.allowed\}/);
  assert.match(tabs, /deleteGuard\.message \?\? VIEW_DELETE_GUARD_MESSAGE/);
  assert.match(tabs, /data-tab-delete-hint/);
  // 菜单仍提供 重命名 / 复制 / 删除
  assert.match(tabs, /data-tab-action="rename"/);
  assert.match(tabs, /data-tab-action="duplicate"/);
  assert.match(tabs, /data-tab-action="delete"/);
  // 标签条只渲染 views + extraViews（BUILTIN_VIEW_TYPES 仅用于「+ 新增视图」类型选择）
  assert.equal((tabs.match(/BUILTIN_VIEW_TYPES\.map/g) ?? []).length, 1, 'BUILTIN_VIEW_TYPES 仅用于「+ 新增视图」类型选择');
  assert.match(tabs, /views\.map\(\(view, index\) => \{/);
  // 新增视图 6 类型 + 不可用置灰原因（board 无分组字段 / timeline·feed 无日期字段）
  assert.match(tabs, /viewTypeAvailability\(schema, type\)/);
  assert.match(tabs, /data-create-view-type=\{type\}/);
  assert.match(tabs, /aria-disabled=\{!availability\.available \|\| undefined\}/);
  assert.match(tabs, /availability\.reason/);
  assert.match(tabs, /onCreate\(\{ name, type: newType \}\)/);
  // 6B 能力保持：横向滚渐隐 / min-width 64 / 更多菜单 / 面板 clamp
  assert.match(tabs, /data-dataview-tabs-fade="left"/);
  assert.match(tabs, /data-dataview-tabs-fade="right"/);
  assert.match(tabs, /minWidth: 64/);
  assert.match(tabs, /data-dataview-views-menu/);
  assert.match(tabs, /data-dataview-create-panel/);
  assert.match(tabs, /clampPopoverLeft\(/);

  // 行为：viewDeleteGuard 只按数量判定
  assert.equal(VIEW_DELETE_GUARD_MESSAGE, '至少保留 1 个视图');
  const only = [buildDefaultViewFor(todoSchema as ObjectViewSchema, 'table')];
  const last = viewDeleteGuard(only, 'table');
  assert.equal(last.allowed, false, '仅剩 1 个视图时拒绝删除');
  assert.equal(last.message, VIEW_DELETE_GUARD_MESSAGE, '拒绝文案可见「至少保留 1 个视图」');
  const two = [...only, buildDefaultViewFor(todoSchema as ObjectViewSchema, 'list')];
  const delDefault = viewDeleteGuard(two, 'table');
  assert.equal(delDefault.allowed, true, '默认视图 table 在 ≥2 视图时可删除');
  assert.equal(delDefault.message, null);
  assert.equal(viewDeleteGuard(two, 'af_missing').allowed, false, '不存在的 id 不允许删除');
});

test('154-A2: 默认视图集契约 — 只 seed schema.defaultViews（1–2 个），视图类型覆盖 6 类可创建', () => {
  const expected: Record<string, DataViewType[]> = {
    待办: ['table'],
    任务: ['table'],
    灵感: ['table'],
    笔记: ['list', 'gallery'],
    账单: ['table'],
    日程: ['table'],
    联系人: ['table'],
    剪藏: ['table'],
    视觉: ['gallery'],
  };
  for (const [label, schema] of SCHEMAS) {
    const want = expected[label] ?? ['table'];
    const views = ensureDefaultViews(schema, []);
    assert.deepEqual(
      views.map((v) => v.id),
      want,
      `${label} 默认视图集 == [${want.join(', ')}]`
    );
    assert.ok(views.length <= 2, `${label} 默认标签数 ≤ 2`);
    assert.deepEqual(
      defaultViewsFor(schema).map((v) => v.id),
      want,
      `${label} defaultViewsFor 与默认集一致`
    );
  }
  // 笔记两个默认视图都继承 defaultHidden（统一作用域）
  const noteDefaults = defaultViewsFor(noteSchema as ObjectViewSchema);
  const noteHidden = defaultHiddenKeysOf(noteSchema as ObjectViewSchema);
  assert.ok(noteHidden.length > 0, '笔记存在默认隐藏字段');
  for (const view of noteDefaults) {
    for (const key of noteHidden) {
      assert.ok(view.fields.hidden.includes(key), `笔记 ${view.id} 继承默认隐藏 ${key}`);
    }
  }
  // 新增视图（board）可用性：无可分组字段对象置灰 + 原因
  const plain = buildCustomSchema(
    {
      spec_urn: 'urn:shiguang:object:custom:item154plain:1',
      schema_version: '1.0.0',
      title: '纯文本清单',
      description: '纯文本配方',
      payload_schema: {
        type: 'object',
        properties: { title: { type: 'string', title: '标题' } },
      },
    } as unknown as Parameters<typeof buildCustomSchema>[0],
    { specUrn: 'urn:shiguang:object:custom:item154plain:1' }
  ) as ObjectViewSchema;
  const boardAvail = viewTypeAvailability(plain, 'board');
  // 纯文本清单无 enum/boardField/groupableFields → board 置灰 + 可见原因
  if (plain.boardField || groupableFieldsOf(plain).length > 0) {
    assert.equal(boardAvail.available, true);
  } else {
    assert.equal(boardAvail.available, false, '无分组字段对象 board 置灰');
    assert.ok((boardAvail.reason ?? '').length > 0, 'board 置灰给出可见原因');
  }
});

// ══ B. 工具栏（Toolbar）分组控件 ══════════════════════════════════════════════

test('154-B: Toolbar 分组控件接线 supportsGroupBy / groupByUnsupportedMessage / groupableFieldsOf / boardColumnField', () => {
  assert.match(toolbar, /groupableFieldsOf/);
  assert.match(toolbar, /groupByUnsupportedMessage\(schema, view\.type\)/);
  assert.match(toolbar, /boardColumnField\(schema, view\)/);
  assert.match(toolbar, /findFieldDef/);
  // 不再「只按可分组字段数量禁用」；不支持分组类型 → 禁用 + 可见说明
  assert.ok(
    !toolbar.includes('const groupDisabled = groupable.length === 0'),
    '不再仅按 groupable 数量禁用（需并入 supportsGroupBy）'
  );
  assert.match(toolbar, /const groupDisabled = Boolean\(groupUnsupported\) \|\| groupOptions\.length === 0/);
  assert.match(toolbar, /data-dataview-group-hint/);
  assert.match(toolbar, /\{groupHint\}/);
  // 选项并集：groupableFieldsOf ∪ { view.groupBy, boardField }，board 不出现「不分组」空选项
  assert.match(toolbar, /for \(const key of \[view\.groupBy, isBoard \? boardColumn \?\? schema\.boardField \?\? null : null\]\)/);
  assert.match(toolbar, /\{isBoard \? null : <option value="">不分组<\/option>\}/);
  // 选中/清除写回 view.groupBy（持久化由 useDataViewPrefs.updateView 负责）
  assert.match(toolbar, /onViewChange\(\{ groupBy: event\.target\.value \? event\.target\.value : null \}\)/);
  // 分组能力 ≠ 可写能力：分组控件判定不看 writable / writeField
  const groupBlock = toolbar.slice(
    toolbar.indexOf('const groupable = groupableFieldsOf(schema)'),
    toolbar.indexOf('const groupLabel')
  );
  assert.ok(!/writable|writeField|boardWritable/.test(groupBlock), '分组控件禁用不得取决于可写能力');
  // 只读看板提示（136/139 锚点保持）
  assert.match(toolbar, /boardReadOnly = isBoard && groupDisabled/);
  assert.match(toolbar, /该对象无可用状态字段 · 只读看板/);
});

test('154-B2: 分组口径实测 — 10 对象 table/list/gallery/board 支持，feed/timeline 禁用 + 说明', () => {
  for (const [label, schema] of SCHEMAS) {
    for (const type of ['table', 'list', 'gallery', 'board'] as const) {
      assert.equal(supportsGroupBy(schema, type), true, `${label} ${type} 支持分组`);
      assert.equal(groupByUnsupportedMessage(schema, type), null, `${label} ${type} 无一等禁用说明`);
    }
    for (const type of ['feed', 'timeline'] as const) {
      assert.equal(supportsGroupBy(schema, type), false, `${label} ${type} 不支持分组`);
      const msg = groupByUnsupportedMessage(schema, type);
      assert.ok(msg && /不支持分组/.test(msg), `${label} ${type} 给出可见禁用说明（实测=${msg}）`);
    }
    assert.equal(groupByUnsupportedMessage(schema, 'feed'), '动态不支持分组');
    assert.equal(groupByUnsupportedMessage(schema, 'timeline'), '时间线暂不支持分组');
    // 只读对象同样可分组（分组能力 ≠ 可写能力）
    assert.ok(groupableFieldsOf(schema).length > 0, `${label} 应有可分组字段`);
  }
  // 只读 enum/status/priority 与 schema.groupableFields（event time_bucket / media captured_month）
  const keysOf = (schema: ObjectViewSchema) => groupableFieldsOf(schema).map((f) => f.key);
  for (const key of ['status', 'billing_cycle', 'category']) {
    assert.ok(keysOf(billSchema as ObjectViewSchema).includes(key), `账单可分组字段含 ${key}`);
  }
  assert.ok(keysOf(eventSchema as ObjectViewSchema).includes('time_bucket'), '日程 time_bucket 可作分组维度');
  assert.ok(keysOf(eventSchema as ObjectViewSchema).includes('priority'), '日程 priority 可分组（只读对象不禁用）');
  assert.ok(keysOf(contactSchema as ObjectViewSchema).includes('category'), '联系人 boardField(category) 可分组');
  assert.ok(keysOf(mediaSchema as ObjectViewSchema).includes('media_kind'), '视觉 media_kind 只读枚举可分组');
  assert.ok(keysOf(mediaSchema as ObjectViewSchema).includes('captured_month'), '视觉 captured_month 可分组');
  assert.ok(keysOf(todoSchema as ObjectViewSchema).includes('priority'), '待办 priority 可分组');
  // board 分组 = 列字段（view.groupBy ?? boardField ?? groupable[0]）
  assert.equal(boardColumnField(eventSchema as ObjectViewSchema, { groupBy: null }), 'time_bucket');
  assert.equal(boardColumnField(mediaSchema as ObjectViewSchema, { groupBy: null }), 'media_kind');
  assert.equal(boardColumnField(mediaSchema as ObjectViewSchema, { groupBy: 'review' }), 'review');
  assert.equal(boardColumnField(mediaSchema as ObjectViewSchema, { groupBy: 'deleted_key' }), 'media_kind', '无效 groupBy 回退 boardField');
});

// ══ C. 筛选 / 排序字段池 ═════════════════════════════════════════════════════

test('154-C: 筛选 / 排序字段池 = 全部 schema.fields（含 defaultHidden）+ filterOnlyFields；派生只进筛选', () => {
  // 面板接线：排序 = dataFieldsOf（数据字段全量）；筛选 = buildFilterFields（数据字段 + filterOnlyFields）
  assert.match(sortPanel, /const fields = dataFieldsOf\(schema\)/);
  assert.match(filterPanel, /const fields = buildFilterFields\(schema, rows\)/);
  assert.match(filterPanel, /optgroup label="派生筛选"/);
  assert.match(filterPanel, /optgroup label="字段"/);
  assert.match(fieldConfig, /resolveViewFields\(schema, view\)/);

  for (const [label, schema] of SCHEMAS) {
    const dataKeys = dataFieldsOf(schema).map((f) => f.key);
    const filterKeys = buildFilterFields(schema, []).map((f) => f.key);
    const filterOnlyKeys = (schema.filterOnlyFields ?? []).map((f) => f.key);
    const hiddenKeys = defaultHiddenKeysOf(schema);

    // defaultHidden 字段仍在排序/筛选字段池（不被静默裁掉）
    for (const key of hiddenKeys) {
      assert.ok(dataKeys.includes(key), `${label} defaultHidden ${key} 仍在数据字段（可排序）`);
      assert.ok(filterKeys.includes(key), `${label} defaultHidden ${key} 仍在筛选字段池`);
    }
    // 筛选字段池 ⊇ schema.fields ∪ filterOnlyFields（全量出口）
    for (const def of schema.fields) {
      assert.ok(filterKeys.includes(def.key), `${label} 筛选字段池缺 ${def.key}`);
    }
    for (const key of filterOnlyKeys) {
      assert.ok(filterKeys.includes(key), `${label} 筛选字段池缺派生项 ${key}`);
      assert.ok(!dataKeys.includes(key), `${label} 派生项 ${key} 不得进入数据字段 / 排序 / 字段配置`);
    }
    // 数据字段不含 derived
    for (const def of dataFieldsOf(schema)) {
      assert.notEqual(def.kind, 'derived', `${label}.${def.key} 派生字段不得入 schema.fields 数据池`);
      assert.notEqual(def.derived, true, `${label}.${def.key} derived 标记不得入数据池`);
    }
    // 字段配置列出所有数据字段（含 defaultHidden，隐藏态可勾选恢复）
    const view = defaultViewsFor(schema)[0]!;
    const resolved = resolveViewFields(schema, view);
    assert.deepEqual(
      [...resolved.order].sort(),
      [...dataKeys].sort(),
      `${label} 字段配置顺序含全部数据字段（含 defaultHidden）`
    );
    for (const key of hiddenKeys) {
      assert.ok(resolved.hidden.has(key), `${label} 默认视图 ${view.id} 隐藏 ${key}（可勾选恢复）`);
    }
  }

  // 派生筛选选项口径：待办 overdue 三态 / 日程 time_bucket 三档
  const todoFields = buildFilterFields(todoSchema as ObjectViewSchema, []);
  const overdue = todoFields.find((f) => f.key === 'overdue');
  assert.ok(overdue, '待办 overdue 派生筛选项存在');
  assert.deepEqual(
    (overdue!.options ?? []).map((o) => o.value),
    ['overdue', 'upcoming', 'none'],
    'overdue 恢复三态（已逾期 / 未逾期 / 无截止）'
  );
  const eventFields = buildFilterFields(eventSchema as ObjectViewSchema, []);
  const bucket = eventFields.find((f) => f.key === 'time_bucket');
  assert.ok(bucket, '日程 time_bucket 派生筛选项存在');
  assert.deepEqual(
    (bucket!.options ?? []).map((o) => o.value),
    ['today', 'upcoming', 'past'],
    'time_bucket 三档选项'
  );
});

test('154-C2: 关键词搜索唯一出口 searchTextOf（工具栏 query → view.filter.query → applyViewFilter）', () => {
  // 工具栏搜索框 → DataView api.setQuery → buildFilterGroup(combinator, conditions, next)
  assert.match(toolbar, /data-dataview-search/);
  assert.match(toolbar, /onChange=\{\(event\) => onQueryChange\(event\.target\.value\)\}/);
  assert.match(dataView, /buildFilterGroup\(combinator, conditions, next\)/);
  assert.match(dataView, /query=\{query\}/);
  // applyViewFilter 内统一走 searchTextOf（唯一出口）
  const applyFilter = read('src/components/dataview/dataViewModel.ts');
  const fn = applyFilter.slice(
    applyFilter.indexOf('export function applyViewFilter'),
    applyFilter.indexOf('export function applyViewSort')
  );
  assert.match(fn, /searchTextOf\(schema, obj\)/, 'applyViewFilter 关键词走 searchTextOf');
  assert.ok(!/obj\.payload/.test(fn), 'applyViewFilter 不直接读 payload（唯一出口）');
});

// ══ D. 字段配置（FieldConfig）════════════════════════════════════════════════

test('154-D: FieldConfig 列出 defaultHidden 字段（隐藏态可恢复）+ 标「默认隐藏」+ 写回 view.fields', () => {
  assert.match(fieldConfig, /defaultHiddenKeysOf\(schema\)/);
  assert.match(fieldConfig, /data-field-default-hidden=\{def\.key\}/);
  assert.match(fieldConfig, /默认隐藏/);
  // 显隐 / 顺序 / 宽度写回（6B 能力保持）
  assert.match(fieldConfig, /data-field-visible=\{def\.key\}/);
  assert.match(fieldConfig, /data-field-width=\{def\.key\}/);
  assert.match(fieldConfig, /onViewChange\(\{ fields: \{ hidden: \[\.\.\.hidden\] \} \}\)/);
  assert.match(fieldConfig, /onViewChange\(\{ fields: \{ order: next \} \}\)/);
  assert.match(fieldConfig, /onViewChange\(\{ fields: \{ widths: \{ \.\.\.view\.fields\.widths, \[key\]: clampColumnWidth\(width\) \} \} \}\)/);
  assert.match(fieldConfig, /<DragHandle/);
  assert.match(fieldConfig, /<DropIndicator/);
  // 面板高度 / 滚动 6B 保持（143 锚点同源）
  assert.match(fieldConfig, /data-dataview-field-config className="flex max-h-\[80vh\] w-\[300px\] flex-col"/);
  assert.match(fieldConfig, /data-dataview-field-list className="relative min-h-0 flex-1 overflow-y-auto p-1\.5"/);
  // defaultHidden 字段可被勾选恢复：checkbox 仅 title 禁用
  assert.match(fieldConfig, /disabled=\{isTitle\}/);
  assert.match(fieldConfig, /if \(hidden\.has\(key\)\) hidden\.delete\(key\)/);
});

// ══ E. 写域边界 / 既有接线 ═══════════════════════════════════════════════════

test('154-E: DataView 现有 props 足够（Tabs 删除守卫 + Toolbar 分组均无需改 DataView.tsx）', () => {
  assert.match(dataView, /onSelect=\{prefs\.setActiveViewId\}/);
  assert.match(dataView, /onCreate=\{prefs\.createView\}/);
  assert.match(dataView, /onRename=\{prefs\.renameView\}/);
  assert.match(dataView, /onDuplicate=\{prefs\.duplicateView\}/);
  assert.match(dataView, /onDelete=\{prefs\.deleteView\}/);
  assert.match(dataView, /onViewChange=\{updateView\}/);
  assert.match(dataView, /setQuery: \(next: string\) => \{[\s\S]{0,160}buildFilterGroup\(combinator, conditions, next\)/);
  // 空表 / 派生字段不进数据列（views 渲染只消费 dataFieldsOf / resolveViewFields）
  assert.match(dataView, /applyViewFilter\(rows, schema, view, \{ now: new Date\(\) \}\)/);
  assert.match(dataView, /applyViewSort\(filtered, schema, view\)/);
});
