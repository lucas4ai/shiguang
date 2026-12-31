import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import {
  applyViewFilter,
  applyViewSort,
  autoFitColumnWidth,
  buildFilterFields,
  buildFilterGroup,
  clampColumnWidth,
  createViewForSchema,
  defaultBuiltinViews,
  defaultColumnWidthOf,
  displayOf,
  ensureBuiltinViews,
  fieldValueOf,
  filterValueOf,
  groupRowsByField,
  legacyStorageKeySuffixes,
  mergeManualOrder,
  moveIdToPosition,
  readLegacyViewSeed,
  reorderKeysByBoundary,
  resolveInsertIndex,
  resolveViewFields,
  sanitizeViewForSchema,
  stepIdOrder,
  updateManualOrderForMove,
  viewTypeAvailability,
} from './dataViewModel';
import { normalizeViewConfig, VIEW_CONFIG_LIMITS, type ViewConfig } from '../../utils/viewConfig';
import { createTodoSchema, todoSchema } from '../../features/todo/todoSchema';

function makeTodo(
  id: string,
  payload: Record<string, unknown>,
  extra: Partial<ShiguangObject> = {}
): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.TODO,
    schema_version: '1.1.0',
    raw_entry_ids: [],
    tags: (payload.tags as string[]) ?? [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: id, status: 'open', priority: 'medium', ...payload },
    field_locks: {},
    version_hlc: '0001',
    created_at: '2026-12-20T00:00:00.000Z',
    updated_at: '2026-12-31T00:00:00.000Z',
    ...extra,
  };
}

const NOW = new Date(2026, 11, 31, 12, 0, 0);
const CTX = { now: NOW.getTime() };

test('fieldDisplay 出口：枚举/优先级/日期/子任务中文标签，零 raw 值', () => {
  const todo = makeTodo('a', {
    title: '写验收脚本',
    status: 'in_progress',
    priority: 'high',
    due_at: '2026-12-31T18:00:00+08:00',
    subtasks: [
      { id: 's1', text: '拖拽', done: true },
      { id: 's2', text: '面板', done: false },
    ],
  });
  const field = (key: string) => todoSchema.fields.find((f) => f.key === key)!;
  assert.equal(displayOf(todoSchema, field('status'), todo, CTX).text, '进行中');
  assert.equal(displayOf(todoSchema, field('priority'), todo, CTX).text, '高');
  assert.equal(displayOf(todoSchema, field('subtasks'), todo, CTX).text, '1/2');
  const due = displayOf(todoSchema, field('due_at'), todo, CTX).text;
  assert.ok(!/T\d\d:/.test(due), `日期不输出原始 ISO：${due}`);
  assert.ok(/12-31|今天/.test(due));
  // 旧 raw 值平滑映射（todo/normal → 未开始/中）
  const legacy = makeTodo('b', { status: 'todo', priority: 'normal' });
  assert.equal(displayOf(todoSchema, field('status'), legacy, CTX).text, '未开始');
  assert.equal(displayOf(todoSchema, field('priority'), legacy, CTX).text, '中');
  // 空值占位 —
  const empty = makeTodo('c', { subtasks: [] });
  assert.equal(displayOf(todoSchema, field('subtasks'), empty, CTX).text, '—');
  assert.equal(fieldValueOf(todoSchema, field('updated_at'), empty), '2026-12-31T00:00:00.000Z');
});

test('resolveViewFields：view > spec > legacy columns > schema，标题恒首，未知/派生 key 丢弃', () => {
  const storage = new Map<string, string>();
  storage.set(
    'shiguang_field_order_v1',
    JSON.stringify({ [SPEC_URNS.TODO]: ['title', 'tags', 'priority'] })
  );
  const fakeStorage = { getItem: (k: string) => storage.get(k) ?? null };
  const view = normalizeViewConfig(
    {
      id: 'v',
      name: 'v',
      type: 'table',
      schemaUrn: SPEC_URNS.TODO,
      fields: { order: ['due_at', 'title', 'overdue', 'bogus'], hidden: ['title', 'tags', 'overdue', 'bogus'] },
    },
    SPEC_URNS.TODO
  )!;
  const resolved = resolveViewFields(todoSchema, view, fakeStorage);
  assert.equal(resolved.source, 'view');
  assert.deepEqual(resolved.order.slice(0, 3), ['title', 'due_at', 'status']);
  assert.ok(!resolved.order.includes('overdue'));
  assert.ok(!resolved.order.includes('bogus'));
  assert.equal(resolved.hidden.has('title'), false, '标题不可隐藏');
  assert.equal(resolved.hidden.has('overdue'), false);
  assert.ok(resolved.hidden.has('tags'));

  // 视图未设 order → 继承 spec 级（shiguang_field_order_v1）
  const inheritView = normalizeViewConfig({ id: 'v2', name: 'v2', type: 'table', schemaUrn: SPEC_URNS.TODO }, SPEC_URNS.TODO)!;
  const resolvedSpec = resolveViewFields(todoSchema, inheritView, fakeStorage);
  assert.equal(resolvedSpec.source, 'spec');
  assert.deepEqual(resolvedSpec.order.slice(0, 3), ['title', 'tags', 'priority']);

  // 无 spec 级 → schema 默认顺序
  const resolvedSchema = resolveViewFields(todoSchema, inheritView, { getItem: () => null });
  assert.equal(resolvedSchema.source, 'schema');
  assert.deepEqual(resolvedSchema.order.slice(0, 3), ['title', 'status', 'priority']);
});

test('ensureBuiltinViews：6 内置视图 + 旧偏好种子 + 自定义视图保留 + 派生字段清洗', () => {
  const storage = {
    getItem: (key: string) => {
      if (key === 'shiguang_columns_todo') {
        return JSON.stringify({ order: ['title', 'priority', 'due_at', 'status'], hidden: ['tags', 'overdue'] });
      }
      if (key === 'shiguang_board_todo') {
        return JSON.stringify({ collapsedColumns: ['done'] });
      }
      if (key === 'shiguang_todo_sort') return 'due';
      return null;
    },
  };
  assert.deepEqual(legacyStorageKeySuffixes(SPEC_URNS.TODO), [SPEC_URNS.TODO, 'todo']);
  const seed = readLegacyViewSeed(SPEC_URNS.TODO, storage);
  assert.deepEqual(seed.columnsOrder, ['title', 'priority', 'due_at', 'status']);
  assert.deepEqual(seed.columnsHidden, ['tags', 'overdue']);
  assert.deepEqual(seed.boardCollapsed, ['done']);
  assert.deepEqual(seed.tableSort, [{ field: 'due_at', direction: 'asc' }]);

  const existing: ViewConfig[] = [
    normalizeViewConfig(
      {
        id: 'af_custom',
        name: '旧看板',
        type: 'board',
        schemaUrn: SPEC_URNS.TODO,
        fields: { order: ['title', 'priority', 'overdue', 'ghost'], hidden: ['overdue', 'ghost'] },
        sort: [{ field: 'overdue', direction: 'asc' }, { field: 'priority', direction: 'desc' }],
        filter: { combinator: 'and', conditions: [{ id: 'c1', field: 'overdue', op: 'eq', value: 'true' }, { id: 'c2', field: 'status', op: 'eq', value: 'open' }] },
      },
      SPEC_URNS.TODO
    )!,
    normalizeViewConfig({ id: 'table', name: '表格', type: 'table', schemaUrn: SPEC_URNS.TODO }, SPEC_URNS.TODO)!,
  ];
  const views = ensureBuiltinViews(todoSchema, existing, seed);
  assert.deepEqual(views.map((v) => v.id), ['table', 'board', 'gallery', 'list', 'feed', 'timeline', 'af_custom']);
  const table = views.find((v) => v.id === 'table')!;
  assert.equal(table.name, '表格', '已有内置视图配置保留');
  assert.deepEqual(table.fields.order, [], '既有 table 不被种子覆盖');
  const board = views.find((v) => v.id === 'board')!;
  assert.deepEqual(board.collapsedColumns, ['done']);
  assert.equal(board.groupBy, 'status');
  const custom = views.find((v) => v.id === 'af_custom')!;
  assert.deepEqual(custom.fields.order, ['title', 'priority']);
  assert.deepEqual(custom.fields.hidden, []);
  assert.deepEqual(custom.sort, [{ field: 'priority', direction: 'desc' }]);
  assert.deepEqual(custom.filter?.conditions.map((c) => c.field), ['overdue', 'status'], '派生项仅保留在筛选条件里');
  assert.equal(views.find((v) => v.id === 'timeline')!.dateField, 'due_at');
  assert.equal(views.find((v) => v.id === 'feed')!.dateField, 'updated_at');

  // 全新对象（无既有）→ 种子直接进入内置 table
  const fresh = defaultBuiltinViews(todoSchema, seed);
  assert.deepEqual(fresh[0]!.fields.order.slice(0, 4), ['title', 'priority', 'due_at', 'status']);
  assert.deepEqual(fresh[0]!.fields.hidden, ['tags']);
  assert.deepEqual(fresh[0]!.sort, [{ field: 'due_at', direction: 'asc' }]);
});

test('applyViewFilter / applyViewSort：条件、派生「已逾期」、关键词、枚举顺序、manualOrder', () => {
  const rows = [
    makeTodo('a', { title: '甲', status: 'done', priority: 'low', due_at: '2026-12-20T00:00:00+08:00' }),
    makeTodo('b', { title: '乙 搜我', status: 'open', priority: 'high', due_at: '2026-12-25T00:00:00+08:00', tags: ['看板'] }),
    makeTodo('c', { title: '丙', status: 'in_progress', priority: 'medium', due_at: null }),
    makeTodo('d', { title: '丁', status: 'cancelled', priority: 'high', due_at: '2026-12-29T00:00:00+08:00' }),
  ];
  const view = (patch: Record<string, unknown> = {}) =>
    normalizeViewConfig({ id: 'v', name: 'v', type: 'table', schemaUrn: SPEC_URNS.TODO, ...patch }, SPEC_URNS.TODO)!;

  // 状态 eq
  const doneOnly = applyViewFilter(rows, todoSchema, view({ filter: { combinator: 'and', conditions: [{ id: '1', field: 'status', op: 'eq', value: 'done' }] } }), { now: NOW });
  assert.deepEqual(doneOnly.map((r) => r.object_id), ['a']);

  // 派生 overdue 只进筛选：true → 未终态且已逾期（b）
  const overdueOnly = applyViewFilter(rows, todoSchema, view({ filter: { combinator: 'and', conditions: [{ id: '1', field: 'overdue', op: 'eq', value: 'true' }] } }), { now: NOW });
  assert.deepEqual(overdueOnly.map((r) => r.object_id), ['b']);
  assert.equal(filterValueOf(todoSchema, rows[0]!, 'overdue'), 'false', '已完成不算逾期');
  assert.equal(filterValueOf(todoSchema, rows[1]!, 'overdue'), 'true');

  // 未完成 = ne done + ne cancelled（快捷筛选条同语义）
  const active = applyViewFilter(rows, todoSchema, view({
    filter: {
      combinator: 'and',
      conditions: [
        { id: '1', field: 'status', op: 'ne', value: 'done' },
        { id: '2', field: 'status', op: 'ne', value: 'cancelled' },
      ],
    },
  }), { now: NOW });
  assert.deepEqual(active.map((r) => r.object_id), ['b', 'c']);

  // 关键词
  const searched = applyViewFilter(rows, todoSchema, view({ filter: { combinator: 'and', conditions: [], query: '搜我' } }), { now: NOW });
  assert.deepEqual(searched.map((r) => r.object_id), ['b']);

  // 筛选字段模型：派生项只在筛选中出现
  const filterFields = buildFilterFields(todoSchema, rows);
  const overdueField = filterFields.find((f) => f.key === 'overdue');
  assert.ok(overdueField, '派生筛选项存在');
  assert.deepEqual(overdueField!.options.map((o) => o.label), ['是', '否']);
  assert.ok(filterFields.some((f) => f.key === 'tags' && f.options.length > 0));

  // 排序：状态按 options 顺序（open → in_progress → done → cancelled），空值在后
  const byStatus = applyViewSort(rows, todoSchema, view({ sort: [{ field: 'status', direction: 'asc' }] }));
  assert.deepEqual(byStatus.map((r) => r.object_id), ['b', 'c', 'a', 'd']);
  // 优先级 high → medium → low
  const byPriority = applyViewSort(rows, todoSchema, view({ sort: [{ field: 'priority', direction: 'asc' }] }));
  assert.deepEqual(byPriority.map((r) => r.object_id).sort(), ['a', 'b', 'c', 'd']);
  assert.equal(byPriority[0]!.object_id, 'b');
  // 截止时间升序，空值最后
  const byDue = applyViewSort(rows, todoSchema, view({ sort: [{ field: 'due_at', direction: 'asc' }] }));
  assert.deepEqual(byDue.map((r) => r.object_id), ['a', 'b', 'd', 'c']);
  // manualOrder（sort 为空时生效）
  const manual = applyViewSort(rows, todoSchema, view({ manualOrder: ['c', 'a', 'b', 'd'] }));
  assert.deepEqual(manual.map((r) => r.object_id), ['c', 'a', 'b', 'd']);
  // 有 sort 时忽略 manualOrder
  const sortedWins = applyViewSort(rows, todoSchema, view({ manualOrder: ['c', 'a', 'b', 'd'], sort: [{ field: 'status', direction: 'asc' }] }));
  assert.deepEqual(sortedWins.map((r) => r.object_id), ['b', 'c', 'a', 'd']);
});

test('groupRowsByField：按 options 顺序分桶，未知值显示中文标签（不输出 raw）', () => {
  const rows = [
    makeTodo('a', { status: 'done' }),
    makeTodo('b', { status: 'open' }),
    makeTodo('c', { status: 'weird_status' }),
  ];
  // 待办 status 有 display 归一化（weird → open）；无 display 的原始枚举验证未知桶
  const rawSchema = {
    ...todoSchema,
    fields: todoSchema.fields.map((f) => (f.key === 'status' ? { ...f, display: undefined } : f)),
  };
  const buckets = groupRowsByField(rawSchema, rows, 'status');
  assert.deepEqual(buckets.map((b) => b.value), ['open', 'in_progress', 'done', 'cancelled', 'weird_status']);
  assert.deepEqual(buckets.map((b) => b.label), ['未开始', '进行中', '已完成', '已取消', '未设置']);
  assert.equal(buckets.find((b) => b.value === 'weird_status')!.tone, undefined);
  assert.deepEqual(groupRowsByField(rawSchema, rows, 'status', { keepEmpty: false }).map((b) => b.value), ['open', 'done', 'weird_status']);
  // 有 display 归一化：weird_status → open 桶
  const normalizedBuckets = groupRowsByField(todoSchema, rows, 'status', { keepEmpty: false });
  assert.deepEqual(normalizedBuckets.map((b) => b.value), ['open', 'done']);
});

test('列宽：clamp 56–480 / 默认 / 自适应（含手柄与内边距余量）', () => {
  assert.equal(clampColumnWidth(10), VIEW_CONFIG_LIMITS.columnMinWidth);
  assert.equal(clampColumnWidth(9999), VIEW_CONFIG_LIMITS.columnMaxWidth);
  assert.equal(defaultColumnWidthOf({ key: 'title', kind: 'text' }), 260);
  assert.equal(defaultColumnWidthOf({ key: 'status', kind: 'status' }), 112);
  assert.equal(defaultColumnWidthOf({ key: 'x', kind: 'text', width: 300 }), 300);
  const rows = [makeTodo('a', { status: 'in_progress' }), makeTodo('b', { status: 'done' })];
  const fit = autoFitColumnWidth(todoSchema, todoSchema.fields.find((f) => f.key === 'status')!, rows, CTX);
  assert.ok(fit >= 88 && fit <= 480, `autofit=${fit}`);
  const longFit = autoFitColumnWidth(todoSchema, todoSchema.fields.find((f) => f.key === 'title')!, [
    makeTodo('x', { title: '一'.repeat(200) }),
  ], CTX);
  assert.equal(longFit, VIEW_CONFIG_LIMITS.columnMaxWidth);
});

test('拖拽纯函数：插入下标 / 行序 / manualOrder / 列重排（标题锁定）/ 键盘步进', () => {
  assert.equal(resolveInsertIndex(10, [0, 20, 40]), 1);
  assert.equal(resolveInsertIndex(50, [0, 20, 40]), 3);
  assert.equal(resolveInsertIndex(-5, [0, 20, 40]), 0);

  assert.deepEqual(moveIdToPosition(['a', 'b', 'c'], 'a', 3), ['b', 'c', 'a']);
  assert.deepEqual(moveIdToPosition(['a', 'b', 'c'], 'c', 0), ['c', 'a', 'b']);
  assert.deepEqual(moveIdToPosition(['a', 'b', 'c'], 'b', 1), ['a', 'b', 'c']);

  assert.deepEqual(updateManualOrderForMove(['a', 'b', 'c'], ['a', 'b', 'c'], 'a', 3), ['b', 'c', 'a']);
  assert.deepEqual(mergeManualOrder(['d', 'a', 'b'], ['b', 'a']), ['b', 'a', 'd']);
  assert.deepEqual(stepIdOrder(['a', 'b', 'c'], 'b', 1), ['a', 'c', 'b']);
  assert.deepEqual(stepIdOrder(['a', 'b', 'c'], 'a', -1), ['a', 'b', 'c']);

  // 列重排：title 恒首，不可被拖动/不可被越过
  assert.deepEqual(reorderKeysByBoundary(['title', 'a', 'b', 'c'], 'c', 1), ['title', 'c', 'a', 'b']);
  assert.deepEqual(reorderKeysByBoundary(['title', 'a', 'b', 'c'], 'b', 0), ['title', 'b', 'a', 'c']);
  assert.deepEqual(reorderKeysByBoundary(['title', 'a', 'b'], 'title', 2), ['title', 'a', 'b']);
});

test('视图配置：create/sanitize/可用性/过滤组/写入回调', async () => {
  const base = defaultBuiltinViews(todoSchema)[1]!;
  const copy = createViewForSchema(todoSchema, { id: 'af_x', name: '副本', type: 'board', copyFrom: base });
  assert.equal(copy.id, 'af_x');
  assert.equal(copy.groupBy, 'status');
  assert.equal(copy.type, 'board');
  assert.equal(viewTypeAvailability(todoSchema, 'board').available, true);
  const noDateSchema = { ...todoSchema, fields: todoSchema.fields.filter((f) => f.kind !== 'datetime') };
  assert.equal(viewTypeAvailability(noDateSchema, 'timeline').available, false);
  assert.equal(viewTypeAvailability({ ...todoSchema, boardField: undefined, fields: todoSchema.fields.filter((f) => f.kind !== 'status' && f.kind !== 'priority') }, 'board').available, false);

  const dirty = normalizeViewConfig(
    {
      id: 'd',
      name: 'd',
      type: 'table',
      schemaUrn: SPEC_URNS.TODO,
      fields: { order: ['title', 'overdue', 'ghost'], hidden: ['overdue', 'ghost'] },
      sort: [{ field: 'overdue', direction: 'asc' }],
      filter: { combinator: 'and', conditions: [{ id: 'x', field: 'overdue', op: 'eq', value: 'true' }] },
    },
    SPEC_URNS.TODO
  )!;
  const clean = sanitizeViewForSchema(todoSchema, dirty);
  assert.deepEqual(clean.fields.order, ['title']);
  assert.deepEqual(clean.fields.hidden, []);
  assert.deepEqual(clean.sort, []);
  assert.deepEqual(clean.filter?.conditions.map((c) => c.field), ['overdue'], '派生筛选条件保留');
  assert.equal(sanitizeViewForSchema(todoSchema, clean), clean, '已是干净配置时返回同引用（不触发写回）');

  assert.equal(buildFilterGroup('and', [], ''), null);
  assert.deepEqual(buildFilterGroup('or', [], ' 搜 '), { combinator: 'or', conditions: [], query: '搜' });

  // writeField → 既有 onSetTodoStatus（看板跨列写回）
  const calls: Array<[string, string]> = [];
  const writable = createTodoSchema({
    onSetTodoStatus: (obj, next) => {
      calls.push([obj.object_id, next]);
    },
  });
  await Promise.resolve(writable.writeField!(makeTodo('t1', {}), 'status', 'done'));
  assert.deepEqual(calls, [['t1', 'done']]);
  assert.equal(todoSchema.writeField, undefined, '默认 schema 只读（无写入口）');
  // 选项中文 + tone
  assert.deepEqual(todoSchema.fields.find((f) => f.key === 'status')!.options!.map((o) => o.label), ['未开始', '进行中', '已完成', '已取消']);
  assert.deepEqual(todoSchema.filterOnlyFields!.map((f) => f.key), ['overdue']);
});
