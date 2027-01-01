import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DATA_VIEW_TYPES,
  VIEW_CONFIG_LIMITS,
  VIEWS_V2_META_KEY,
  createViewConfig,
  emptyDataViewsV2State,
  fieldAlignOf,
  findViewConfig,
  normalizeDataViewType,
  normalizeViewConfig,
  normalizeViewsV2State,
} from './viewConfig';

/**
 * Item 133（design.md v3.0 §24.4 / architecture-v3 §4）ViewConfig 类型 / 默认值 / 校验回归。
 */

test('viewConfig: 视图类型 — 6 类 + grid → table 兼容别名', () => {
  assert.deepEqual([...DATA_VIEW_TYPES], ['table', 'board', 'gallery', 'list', 'feed', 'timeline']);
  assert.equal(normalizeDataViewType('grid'), 'table');
  assert.equal(normalizeDataViewType('table'), 'table');
  assert.equal(normalizeDataViewType('board'), 'board');
  assert.equal(normalizeDataViewType('unknown'), 'table');
  assert.equal(normalizeDataViewType(null), 'table');
  assert.equal(VIEWS_V2_META_KEY, 'data_views_v2');
});

test('viewConfig: createViewConfig 默认值 — density default / cardSize m / pageSize 60 / 空 sort/filter/fields', () => {
  const view = createViewConfig({ id: 'af_1', name: '我的视图', schemaUrn: 'urn:shiguang:object:todo:1' });
  assert.equal(view.id, 'af_1');
  assert.equal(view.name, '我的视图');
  assert.equal(view.type, 'table');
  assert.equal(view.schemaUrn, 'urn:shiguang:object:todo:1');
  assert.deepEqual(view.sort, []);
  assert.equal(view.filter, null);
  assert.equal(view.groupBy, null);
  assert.equal(view.dateField, null);
  assert.deepEqual(view.fields, { order: [], hidden: [], widths: {} });
  assert.equal(view.density, 'default');
  assert.equal(view.cardSize, 'm');
  assert.equal(view.pageSize, 60);
  assert.equal(view.manualOrder, undefined);
  assert.equal(VIEW_CONFIG_LIMITS.defaultPageSize, 60);
});

test('viewConfig: normalizeViewConfig 校验 — id/schemaUrn 必填、name ≤16、sort ≤3 去重、widths 夹 56–480', () => {
  assert.equal(normalizeViewConfig({ schemaUrn: 'urn:a' }), null, '缺 id 无效');
  assert.equal(normalizeViewConfig({ id: 'v1' }), null, '缺 schemaUrn 无效');
  assert.equal(normalizeViewConfig('bad'), null);

  const view = normalizeViewConfig(
    {
      id: '  af_1  ',
      name: '这是一个超过十六个字的名字用来测试截断',
      type: 'grid',
      schemaUrn: 'urn:a',
      sort: [
        { field: 'status', direction: 'desc' },
        { field: 'status', direction: 'asc' },
        { field: 'priority', direction: 'wat' },
        { field: 'due_at', direction: 'asc' },
        { field: 'notes', direction: 'asc' },
      ],
      filter: { combinator: 'or', conditions: [{ id: 'c1', field: 'status', op: 'eq', value: 'open' }, { bad: true }], query: '  bug  ' },
      groupBy: '  status  ',
      dateField: '',
      fields: {
        order: ['status', 'status', 'priority', 123],
        hidden: ['notes', 'notes'],
        widths: { title: 10, status: 999, priority: 120.4, bad: 'x' },
      },
      density: 'compact',
      cardSize: 'comfortable',
      manualOrder: Array.from({ length: 250 }, (_, i) => `id_${i}`),
      pageSize: 5000,
      extraField: 'dropped',
    },
    'urn:fallback'
  );
  assert.ok(view);
  assert.equal(view!.id, 'af_1');
  assert.equal(view!.type, 'table');
  assert.equal([...view!.name].length, 16, 'name 截断 ≤16');
  assert.equal(view!.sort.length, 3, 'sort ≤3 级');
  assert.deepEqual(view!.sort[0], { field: 'status', direction: 'desc' });
  assert.deepEqual(view!.sort[1], { field: 'priority', direction: 'asc' }, '非法方向归一 asc');
  assert.equal(view!.filter?.combinator, 'or');
  assert.equal(view!.filter?.conditions.length, 1);
  assert.equal(view!.filter?.query, 'bug');
  assert.equal(view!.groupBy, 'status');
  assert.equal(view!.dateField, null);
  assert.deepEqual(view!.fields.order, ['status', 'priority']);
  assert.deepEqual(view!.fields.hidden, ['notes']);
  assert.deepEqual(view!.fields.widths, { title: 56, status: 480, priority: 120 });
  assert.equal(view!.density, 'compact');
  assert.equal(view!.cardSize, 'm', 'v1 comfortable 归一 m');
  assert.equal(view!.manualOrder?.length, 200, 'manualOrder ≤200');
  assert.equal(view!.pageSize, VIEW_CONFIG_LIMITS.pageSizeMax);
  assert.equal('extraField' in (view as unknown as Record<string, unknown>), false);
});

test('viewConfig: filter 空条件且无 query → null；仅 query → 保留关键词组', () => {
  assert.equal(normalizeViewConfig({ id: 'v', schemaUrn: 'u', filter: { combinator: 'and', conditions: [] } })?.filter, null);
  const withQuery = normalizeViewConfig({ id: 'v', schemaUrn: 'u', filter: { combinator: 'and', conditions: [], query: '找' } });
  assert.deepEqual(withQuery?.filter, { combinator: 'and', conditions: [], query: '找' });
});

test('viewConfig: normalizeViewsV2State — 版本 / 结构校验，数组形态按 schemaUrn 分组，坏项丢弃', () => {
  assert.equal(normalizeViewsV2State(null), null);
  assert.equal(normalizeViewsV2State([]), null);
  assert.equal(normalizeViewsV2State({ version: 1, views: {} }), null, 'version 1 不可当 v2');
  assert.equal(normalizeViewsV2State({ version: 2 }), null);

  const mapState = normalizeViewsV2State({
    version: 2,
    views: {
      'urn:a': [
        { id: 'v1', name: '表格', type: 'table', schemaUrn: 'urn:a' },
        { id: '', name: '坏' },
      ],
      'urn:b': [{ id: 'v2', name: '看板', type: 'board', schemaUrn: 'urn:b' }],
    },
  });
  assert.ok(mapState);
  assert.equal(mapState!.version, 2);
  assert.equal(mapState!.views['urn:a'].length, 1);
  assert.equal(mapState!.views['urn:b'][0].type, 'board');

  const arrayState = normalizeViewsV2State({
    version: 2,
    views: [
      { id: 'b1', name: '表格', type: 'grid', schemaUrn: 'urn:x' },
      { id: 'b2', name: '列表', type: 'list', schemaUrn: 'urn:y' },
    ],
  });
  assert.deepEqual(arrayState?.views['urn:x'].map((v) => v.type), ['table']);
  assert.deepEqual(arrayState?.views['urn:y'].map((v) => v.id), ['b2']);

  assert.deepEqual(emptyDataViewsV2State(), { version: 2, views: {} });
});

test('viewConfig: findViewConfig / fieldAlignOf', () => {
  const state = normalizeViewsV2State({
    version: 2,
    views: { 'urn:a': [{ id: 'table', name: '表格', type: 'table', schemaUrn: 'urn:a' }] },
  });
  assert.equal(findViewConfig(state, 'urn:a', 'table')?.id, 'table');
  assert.equal(findViewConfig(state, 'urn:a', 'board'), null);
  assert.equal(findViewConfig(null, 'urn:a', 'table'), null);

  assert.equal(fieldAlignOf({ kind: 'number' }), 'right');
  assert.equal(fieldAlignOf({ kind: 'text' }), 'left');
  assert.equal(fieldAlignOf({ kind: 'number', align: 'left' }), 'left');
});

test('viewConfig Item 146: collapsedGroups 可选字段 — 归一化去重、缺省不带、create 透传', () => {
  const view = normalizeViewConfig(
    {
      id: 'v_cg',
      name: '分组视图',
      type: 'table',
      schemaUrn: 'urn:shiguang:object:todo:1',
      collapsedGroups: ['open', 'open', '  done  ', 42, ''],
    },
    'urn:shiguang:object:todo:1'
  )!;
  assert.deepEqual(view.collapsedGroups, ['open', 'done'], '按组值去重 + 去空白');
  const plain = normalizeViewConfig(
    { id: 'v_plain', name: '无折叠', type: 'table', schemaUrn: 'urn:shiguang:object:todo:1' },
    'urn:shiguang:object:todo:1'
  )!;
  assert.equal(plain.collapsedGroups, undefined, '缺省不带 collapsedGroups 键');
  const created = createViewConfig({
    id: 'v_created',
    name: '新建',
    schemaUrn: 'urn:shiguang:object:todo:1',
    collapsedGroups: ['upcoming'],
  });
  assert.deepEqual(created.collapsedGroups, ['upcoming']);
});

test('viewConfig: Item 164（§24.6.1 #1）selection 缺省关闭 —— 省略/false 归一为不落字段，仅 true 持久化', () => {
  const base = { id: 'v_sel', name: '选择列', schemaUrn: 'urn:a' };
  const omitted = normalizeViewConfig(base)!;
  assert.equal(omitted.selection, undefined, '缺省省略（= 关闭）');
  const falseView = normalizeViewConfig({ ...base, selection: false })!;
  assert.equal(falseView.selection, undefined, 'false 不落字段（缺省关闭）');
  const trueView = normalizeViewConfig({ ...base, selection: true })!;
  assert.equal(trueView.selection, true, 'true 持久化');
  const bogus = normalizeViewConfig({ ...base, selection: 'yes' })!;
  assert.equal(bogus.selection, undefined, '非布尔 true 不可开启');
  const created = createViewConfig({ id: 'af_sel', name: '选择列', schemaUrn: 'urn:a' });
  assert.equal(created.selection, undefined, '新建视图缺省关闭');
  const copied = createViewConfig({ ...trueView });
  assert.equal(copied.selection, true, 'createViewConfig 保留显式开启');
});
