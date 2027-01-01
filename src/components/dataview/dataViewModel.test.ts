import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import {
  BOARD_NO_GROUP_FIELD_REASON,
  LEGACY_KEY_ALIASES,
  VIEW_DELETE_GUARD_MESSAGE,
  applyLegacyKeyAliasesToView,
  applyViewFilter,
  applyViewSort,
  autoFitColumnWidth,
  boardColumnField,
  boardDragWritable,
  boardGroupHint,
  boardWritable,
  buildDefaultViewFor,
  buildFilterFields,
  buildFilterGroup,
  clampColumnWidth,
  createViewForSchema,
  defaultBuiltinViews,
  defaultColumnWidthOf,
  defaultHiddenKeysOf,
  defaultViewIdForSchema,
  dataFieldsOf,
  defaultViewsFor,
  defaultViewsForSchema,
  displayOf,
  ensureBuiltinViews,
  ensureDefaultViews,
  fieldValueOf,
  filterValueOf,
  groupByUnsupportedMessage,
  groupRowsByField,
  groupableFieldsOf,
  isBuiltinViewId,
  legacyKeyAliasesOf,
  legacyStorageKeySuffixes,
  mapLegacyKey,
  mergeManualOrder,
  migrateViewsV2,
  moveIdToPosition,
  readLegacyViewSeed,
  reorderKeysByBoundary,
  resolveInsertIndex,
  resolveViewFields,
  sameView,
  sanitizeViewForSchema,
  sanitizeViewForSchemaWithReport,
  searchTextOf,
  stepIdOrder,
  supportsGroupBy,
  updateManualOrderForMove,
  viewDeleteGuard,
  viewTypeAvailability,
} from './dataViewModel';
import { normalizeViewConfig, VIEW_CONFIG_LIMITS, type ViewConfig } from '../../utils/viewConfig';
import type { ObjectViewSchema } from './types';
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

test('ensureBuiltinViews（Item 146）：默认视图集 + 旧偏好种子 + 自定义视图保留 + 派生字段清洗 + 旧 board 改过则保留', () => {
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
  // Item 146 §24.3.1：待办默认集仅 table；af_custom 保留；其它 5 类型不再预创建
  assert.deepEqual(views.map((v) => v.id), ['af_custom', 'table'], '既有顺序保留（filterOnly 自定义在前、默认 table 在后）');
  const table = views.find((v) => v.id === 'table')!;
  assert.equal(table.name, '表格', '已有默认视图配置保留');
  assert.deepEqual(table.fields.order, [], '既有 table 不被种子覆盖');
  // 旧 board 种子只进入 buildDefaultViewFor('board')；若既有旧 board 存在且带 seed 配置（= 改过）则保留为可删迁移视图
  const board = buildDefaultViewFor(todoSchema, 'board', seed);
  assert.deepEqual(board.collapsedColumns, ['done']);
  assert.equal(board.groupBy, 'status');
  const preservedBoard = ensureBuiltinViews(todoSchema, [board]);
  assert.deepEqual(preservedBoard.map((v) => v.id), ['board'], '改过的旧 board 保留为可删迁移视图（不复活默认视图：用户可删除默认视图）');
  const custom = views.find((v) => v.id === 'af_custom')!;
  // Item 146：派生 overdue 移除；未知键 ghost 不静默丢弃（原样保留到 next load，由 sanitize 报告/丢弃）
  assert.deepEqual(custom.fields.order, ['title', 'priority', 'ghost']);
  assert.deepEqual(custom.fields.hidden, ['ghost']);
  assert.deepEqual(custom.sort, [{ field: 'priority', direction: 'desc' }]);
  assert.deepEqual(custom.filter?.conditions.map((c) => c.field), ['overdue', 'status'], '派生项仅保留在筛选条件里');
  assert.equal(buildDefaultViewFor(todoSchema, 'timeline').dateField, 'due_at');
  assert.equal(buildDefaultViewFor(todoSchema, 'feed').dateField, 'updated_at');

  // 全新对象（无既有）→ 只 seed 默认集 table，种子直接进入
  const fresh = defaultBuiltinViews(todoSchema, seed);
  assert.deepEqual(fresh.map((v) => v.id), ['table']);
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

  // 派生 overdue 只进筛选（Item 146 三态：overdue / upcoming / none，不再硬编码布尔）
  const overdueOnly = applyViewFilter(rows, todoSchema, view({ filter: { combinator: 'and', conditions: [{ id: '1', field: 'overdue', op: 'eq', value: 'overdue' }] } }), { now: NOW });
  assert.deepEqual(overdueOnly.map((r) => r.object_id), ['b']);
  assert.equal(filterValueOf(todoSchema, rows[0]!, 'overdue'), 'upcoming', '已完成（终态）不算逾期');
  assert.equal(filterValueOf(todoSchema, rows[1]!, 'overdue'), 'overdue', '未终态且已逾期');
  assert.equal(filterValueOf(todoSchema, rows[2]!, 'overdue'), 'none', '无截止 → none');
  const notOverdueOnly = applyViewFilter(rows, todoSchema, view({ filter: { combinator: 'and', conditions: [{ id: '1', field: 'overdue', op: 'eq', value: 'upcoming' }] } }), { now: NOW });
  assert.deepEqual(notOverdueOnly.map((r) => r.object_id), ['a', 'd'], '终态（done/cancelled）→ upcoming');
  const noDueOnly = applyViewFilter(rows, todoSchema, view({ filter: { combinator: 'and', conditions: [{ id: '1', field: 'overdue', op: 'eq', value: 'none' }] } }), { now: NOW });
  assert.deepEqual(noDueOnly.map((r) => r.object_id), ['c'], '无截止 → none');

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
  assert.deepEqual(overdueField!.options.map((o) => o.label), ['已逾期', '未逾期', '无截止']);
  assert.deepEqual(overdueField!.options.map((o) => o.value), ['overdue', 'upcoming', 'none']);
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
  const base = buildDefaultViewFor(todoSchema, 'board');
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

// ── Item 146（design.md §24.3.1 / §24.3.2 / §24.5.1 / §24.8.1）阶段 1A 纯函数契约 ──

test('Item 146 默认视图集：10 对象矩阵 + defaultViews 声明优先 + graph 不入默认集 + 默认隐藏统一', async () => {
  const { taskSchema } = await import('../../features/task/taskSchema');
  const { ideaSchema } = await import('../../features/idea/ideaSchema');
  const { noteSchema } = await import('../../features/note/noteSchema');
  const { mediaSchema } = await import('../../features/media/mediaSchema');
  const { billSchema } = await import('../../features/bill/billSchema');
  const { eventSchema } = await import('../../features/event/eventSchema');
  const { contactSchema } = await import('../../features/contact/contactSchema');
  const { clipSchema } = await import('../../features/clip/clipSchema');
  const { buildCustomSchema } = await import('../../features/custom/customSchema');

  const customSchema = buildCustomSchema(null, { specUrn: 'urn:shiguang:object:custom:demo:1' });
  const tableOnly = [
    ['todo', todoSchema],
    ['task', taskSchema],
    ['idea', ideaSchema],
    ['clip', clipSchema],
    ['bill', billSchema],
    ['event', eventSchema],
    ['contact', contactSchema],
    ['custom', customSchema],
  ] as const;
  for (const [name, schema] of tableOnly) {
    assert.deepEqual(defaultViewsForSchema(schema), ['table'], `${name} 默认集 = table`);
    assert.deepEqual(defaultViewsFor(schema).map((v) => v.id), ['table'], `${name} 只 seed table`);
    assert.deepEqual(schema.fields.map((f) => f.key).includes('graph'), false);
    assert.equal(defaultViewIdForSchema(schema), schema.defaultViewId ?? 'table', `${name} 默认激活`);
  }
  assert.deepEqual(defaultViewsForSchema(noteSchema), ['list', 'gallery'], '笔记默认集 list+gallery');
  assert.equal(defaultViewIdForSchema(noteSchema), 'list', '笔记默认激活 list');
  assert.deepEqual(defaultViewsForSchema(mediaSchema), ['gallery'], '视觉默认集 gallery');
  assert.equal(defaultViewIdForSchema(mediaSchema), 'gallery');
  assert.equal(defaultViewsFor(mediaSchema)[0]!.cardSize, 's', '视觉画廊卡片 S');

  // schema.defaultViews 声明优先；graph 不是 DataViewType → 被过滤后回退 urn 约定
  const declared: ObjectViewSchema<ShiguangObject> = { ...todoSchema, defaultViews: ['table', 'board'] };
  assert.deepEqual(defaultViewsForSchema(declared), ['table', 'board']);
  const graphOnly = { ...todoSchema, defaultViews: ['graph'] as unknown as ['table'] } as ObjectViewSchema<ShiguangObject>;
  assert.deepEqual(defaultViewsForSchema(graphOnly), ['table']);

  // defaultHidden 统一作用于所有默认视图，且新建视图继承；title 不可隐藏
  const hidden = defaultHiddenKeysOf(todoSchema);
  const fieldDefaultHidden = todoSchema.fields
    .filter((f) => f.defaultHidden && f.key !== 'title')
    .map((f) => f.key);
  assert.ok(fieldDefaultHidden.length > 0, '待办有次级字段 defaultHidden');
  assert.deepEqual(
    [...hidden].sort(),
    [...new Set([...(todoSchema.defaultHidden ?? []), ...fieldDefaultHidden])].filter((k) => k !== 'title').sort(),
    'defaultHidden = schema.defaultHidden ∪ fields[].defaultHidden'
  );
  assert.ok(!hidden.includes('title'), 'title 不入默认隐藏');
  for (const type of ['table', 'gallery', 'list', 'board'] as const) {
    assert.deepEqual([...buildDefaultViewFor(todoSchema, type).fields.hidden].sort(), [...hidden].sort(), `${type} 继承 defaultHidden`);
  }
  const withSchemaHidden = { ...todoSchema, defaultHidden: ['status'] };
  assert.ok(defaultHiddenKeysOf(withSchemaHidden).includes('status'), 'schema.defaultHidden 并入');
  assert.ok(buildDefaultViewFor(withSchemaHidden, 'gallery').fields.hidden.includes('status'), '所有默认视图统一');
  const createdGallery = createViewForSchema(todoSchema, { id: 'af_new', name: '新画廊', type: 'gallery' });
  assert.deepEqual([...createdGallery.fields.hidden].sort(), [...hidden].sort(), '新建视图继承 defaultHidden');
  const schemaWithTitleHidden = { ...todoSchema, defaultHidden: ['title', 'status'] };
  assert.ok(!defaultHiddenKeysOf(schemaWithTitleHidden).includes('title'), 'title 不可隐藏');
});

test('Item 146 删除守卫：所有视图可删（含默认），至少保留 1 个 + 可见提示文案', () => {
  const todoViews = defaultViewsFor(todoSchema);
  const board = buildDefaultViewFor(todoSchema, 'board');
  const two = [...todoViews, board];
  assert.deepEqual(viewDeleteGuard(two, 'table'), { allowed: true, message: null }, '默认视图可删');
  assert.deepEqual(viewDeleteGuard(two, 'board'), { allowed: true, message: null }, '迁移/自定义视图可删');
  assert.deepEqual(viewDeleteGuard(todoViews, 'table'), {
    allowed: false,
    message: '至少保留 1 个视图',
  });
  assert.equal(VIEW_DELETE_GUARD_MESSAGE, '至少保留 1 个视图');
  assert.deepEqual(viewDeleteGuard(todoViews, 'missing'), { allowed: false, message: null });
  assert.equal(isBuiltinViewId('table'), true, 'isBuiltinViewId 仅保留命名/图标语义');

  // 删除默认视图后不再复活（迁移不补齐缺失的默认成员）
  const noteLike = { ...todoSchema, specUrn: 'urn:shiguang:object:note:1' };
  const listOnly = [buildDefaultViewFor(noteLike, 'list')];
  assert.deepEqual(ensureDefaultViews(noteLike, listOnly).map((v) => v.id), ['list'], '用户删除 gallery 后不再自动复活');
  const todoAfterDeleteGallery = [buildDefaultViewFor(todoSchema, 'table')];
  assert.deepEqual(ensureDefaultViews(todoSchema, todoAfterDeleteGallery).map((v) => v.id), ['table']);
});

test('Item 146 v2 收敛迁移：旧 6 内置收敛 / 保留用户配置 / 幂等 / todo list 回退 / 别名与未知键', async () => {
  const { BUILTIN_VIEW_TYPES: TYPES } = await import('./dataViewModel');
  const legacySix = (schema: typeof todoSchema) =>
    TYPES.map((type) => buildDefaultViewFor(schema, type, {}, { legacyTemplate: true }));

  // a) 待办旧 6 内置（全未改）→ 仅保留默认集 table
  const todoOld = legacySix(todoSchema);
  assert.deepEqual(todoOld.map((v) => v.id), ['table', 'board', 'gallery', 'list', 'feed', 'timeline']);
  const converged = migrateViewsV2(todoSchema, todoOld);
  assert.deepEqual(converged.map((v) => v.id), ['table'], '未改旧内置收敛掉');
  assert.deepEqual(migrateViewsV2(todoSchema, converged).map((v) => v.id), ['table'], '二次运行幂等');
  assert.ok(sameView(converged[0]!, migrateViewsV2(todoSchema, converged)[0]!), '幂等 sameView');

  // b) 笔记 / 视觉旧 6 内置 → 只剩默认集（保留已保存配置与 id）
  const { noteSchema } = await import('../../features/note/noteSchema');
  const { mediaSchema } = await import('../../features/media/mediaSchema');
  const noteOld = legacySix(noteSchema as unknown as typeof todoSchema);
  const noteConverged = migrateViewsV2(noteSchema, noteOld);
  assert.deepEqual(noteConverged.map((v) => v.id).sort(), ['gallery', 'list'], '笔记只剩 list+gallery');
  const mediaOld = legacySix(mediaSchema as unknown as typeof todoSchema);
  const mediaConverged = migrateViewsV2(mediaSchema, mediaOld);
  assert.deepEqual(mediaConverged.map((v) => v.id), ['gallery'], '视觉只剩 gallery');
  assert.equal(mediaConverged[0]!.cardSize, 'm', '旧 pristine gallery 模板 cardSize m（legacyTemplate 不吃 defaultCardSize）');
  const mediaSavedS = mediaOld.map((v) => (v.id === 'gallery' ? { ...v, cardSize: 's' as const } : v));
  assert.equal(migrateViewsV2(mediaSchema, mediaSavedS)[0]!.cardSize, 's', '已保存 gallery 配置（s）保留');

  // c) 非默认集旧内置若用户改过（重命名 / sort / filter / fields.* / widths / manualOrder）→ 保留为可删迁移视图
  const mutated = todoOld.map((v) => {
    if (v.id === 'board') return { ...v, name: '我的看板', groupBy: 'priority' };
    if (v.id === 'gallery') return { ...v, sort: [{ field: 'priority' as const, direction: 'asc' as const }] };
    if (v.id === 'list') return { ...v, fields: { ...v.fields, order: ['title', 'status'], hidden: ['notes'] } };
    if (v.id === 'feed') return { ...v, manualOrder: ['a', 'b'] };
    if (v.id === 'timeline') return { ...v, fields: { ...v.fields, widths: { title: 300 } } };
    return v;
  });
  const kept = migrateViewsV2(todoSchema, mutated);
  assert.deepEqual(kept.map((v) => v.id), ['table', 'board', 'gallery', 'list', 'feed', 'timeline'], '改过的旧内置全部保留');
  assert.equal(kept.find((v) => v.id === 'board')!.name, '我的看板', '重命名保留');
  assert.equal(kept.find((v) => v.id === 'board')!.groupBy, 'priority', '分组配置保留');
  assert.deepEqual(kept.find((v) => v.id === 'gallery')!.sort, [{ field: 'priority', direction: 'asc' }]);
  assert.deepEqual(kept.find((v) => v.id === 'feed')!.manualOrder, ['a', 'b']);
  assert.equal(kept.find((v) => v.id === 'timeline')!.fields.widths.title, 300);

  // filter / collapsedColumns 也视为改过
  const filtered = todoOld.map((v) =>
    v.id === 'gallery'
      ? { ...v, filter: { combinator: 'and' as const, conditions: [{ id: 'c1', field: 'status', op: 'eq' as const, value: 'open' }] } }
      : v
  );
  assert.ok(migrateViewsV2(todoSchema, filtered).some((v) => v.id === 'gallery'), 'filter 改过保留');
  const collapsed = todoOld.map((v) => (v.id === 'board' ? { ...v, collapsedColumns: ['done'] } : v));
  assert.ok(migrateViewsV2(todoSchema, collapsed).some((v) => v.id === 'board'), 'collapsedColumns 改过保留');

  // d) 未改过但当前激活 → 保留一次；切走后再次读取收敛移除
  const activeTimeline = migrateViewsV2(todoSchema, todoOld, {}, { activeViewId: 'timeline' });
  assert.deepEqual(activeTimeline.map((v) => v.id), ['table', 'timeline'], '当前激活的未改旧视图保留一次');
  assert.deepEqual(
    migrateViewsV2(todoSchema, activeTimeline, {}, { activeViewId: 'table' }).map((v) => v.id),
    ['table'],
    '切走后再次读取收敛移除'
  );
  // todo 旧 list 例外：未改过即使激活也回退默认 table
  assert.deepEqual(
    migrateViewsV2(todoSchema, todoOld, {}, { activeViewId: 'list' }).map((v) => v.id),
    ['table'],
    'todo 旧未改 list → 回退 table'
  );
  // todo list 用户改过 → 保留并命中
  const todoModifiedList = todoOld.map((v) => (v.id === 'list' ? { ...v, name: '我的列表' } : v));
  assert.deepEqual(
    migrateViewsV2(todoSchema, todoModifiedList, {}, { activeViewId: 'list' }).map((v) => v.id),
    ['table', 'list'],
    'todo 改过的旧 list 保留命中'
  );

  // e) af_* 自定义 / 未知 id 保留（可删）；派生 overdue 移除；未知键不静默丢弃（原样保留到 next load）
  const customView = normalizeViewConfig(
    {
      id: 'af_keep',
      name: '自定义',
      type: 'table',
      schemaUrn: SPEC_URNS.TODO,
      fields: { order: ['title', 'overdue', 'mystery'], hidden: ['overdue', 'ghost'], widths: { ghost: 100, title: 240 } },
      sort: [{ field: 'overdue', direction: 'asc' }, { field: 'priority', direction: 'desc' }],
      filter: { combinator: 'and', conditions: [{ id: 'c1', field: 'overdue', op: 'eq', value: 'true' }] },
    },
    SPEC_URNS.TODO
  )!;
  const legacyUnknown = normalizeViewConfig(
    { id: 'old_custom_id', name: '未知 id', type: 'table', schemaUrn: SPEC_URNS.TODO },
    SPEC_URNS.TODO
  )!;
  const customMigrated = migrateViewsV2(todoSchema, [customView, legacyUnknown]);
  assert.deepEqual(customMigrated.map((v) => v.id), ['af_keep', 'old_custom_id'], '自定义 / 未知 id 保留');
  assert.deepEqual(customMigrated[0]!.fields.order, ['title', 'mystery'], '派生 overdue 移除，未知 mystery 原样保留');
  assert.deepEqual(customMigrated[0]!.fields.hidden, ['ghost'], '派生 overdue 移除，未知 ghost 原样保留');
  assert.deepEqual(customMigrated[0]!.fields.widths, { ghost: 100, title: 240 }, '未知 widths 保留');
  assert.deepEqual(customMigrated[0]!.sort, [{ field: 'priority', direction: 'desc' }], '派生态排序移除');
  assert.deepEqual(customMigrated[0]!.filter?.conditions.map((c) => c.field), ['overdue'], '派生筛选条件保留');

  // f) 别名映射（schema.legacyKeyAliases + 通用 LEGACY_KEY_ALIASES）
  const aliasedSchema = {
    ...todoSchema,
    legacyKeyAliases: { due: 'due_at', state: 'status', oldnote: 'notes' },
  };
  const oldStyledView = normalizeViewConfig(
    {
      id: 'table',
      name: '表格',
      type: 'table',
      schemaUrn: SPEC_URNS.TODO,
      fields: { order: ['title', 'due', 'oldnote', 'mystery'], hidden: ['updated', 'ghost'], widths: { due: 180 } },
      sort: [{ field: 'due', direction: 'asc' }, { field: 'updated', direction: 'desc' }],
      filter: { combinator: 'and', conditions: [{ id: 'c1', field: 'state', op: 'eq', value: 'open' }] },
      groupBy: 'state',
      dateField: 'due',
    },
    SPEC_URNS.TODO
  )!;
  assert.deepEqual(LEGACY_KEY_ALIASES, { updated: 'updated_at', created: 'created_at' });
  assert.equal(mapLegacyKey('updated', legacyKeyAliasesOf(aliasedSchema)), 'updated_at');
  assert.equal(mapLegacyKey('state', legacyKeyAliasesOf(aliasedSchema)), 'status');
  assert.equal(mapLegacyKey('mystery', legacyKeyAliasesOf(aliasedSchema)), 'mystery', '未映射 key 原样返回');
  assert.equal(legacyKeyAliasesOf(aliasedSchema).state, 'status');
  const aliasedOut = migrateViewsV2(aliasedSchema, [oldStyledView]);
  const aliasedTable = aliasedOut[0]!;
  assert.deepEqual(aliasedTable.fields.order, ['title', 'due_at', 'notes', 'mystery'], 'order 别名映射 + 未知保留');
  assert.deepEqual(aliasedTable.fields.hidden, ['updated_at', 'ghost'], '通用 updated 别名 + 未知保留');
  assert.deepEqual(aliasedTable.fields.widths, { due_at: 180 }, 'widths 别名映射');
  assert.deepEqual(aliasedTable.sort, [
    { field: 'due_at', direction: 'asc' },
    { field: 'updated_at', direction: 'desc' },
  ]);
  assert.equal(aliasedTable.filter?.conditions[0]!.field, 'status');
  assert.equal(aliasedTable.groupBy, 'status');
  assert.equal(aliasedTable.dateField, 'due_at');
  const aliasAgain = migrateViewsV2(aliasedSchema, aliasedOut);
  assert.ok(sameView(aliasedOut[0]!, aliasAgain[0]!), '别名迁移幂等');

  // 读取旧 columns 键时应用别名，未知键715原样保留
  const storage = {
    getItem: (key: string) => {
      if (key === 'shiguang_columns_todo') {
        return JSON.stringify({ order: ['title', 'due', 'oldnote', 'mystery'], hidden: ['updated', 'ghost'] });
      }
      return null;
    },
  };
  const aliasedSeed = readLegacyViewSeed(SPEC_URNS.TODO, storage, aliasedSchema);
  assert.deepEqual(aliasedSeed.columnsOrder, ['title', 'due_at', 'notes', 'mystery']);
  assert.deepEqual(aliasedSeed.columnsHidden, ['updated_at', 'ghost']);
});

test('Item 146 sanitize：别名映射 + 不得丢弃 schema 字段（含 defaultHidden）+ 未知键报告 + groupBy 校验', () => {
  const dirty = normalizeViewConfig(
    {
      id: 'v',
      name: 'v',
      type: 'table',
      schemaUrn: SPEC_URNS.TODO,
      fields: { order: ['title', 'notes', 'tags', 'updated_at', 'ghost'], hidden: ['notes', 'title', 'ghost'], widths: { tags: 150, ghost: 99 } },
      sort: [{ field: 'ghost', direction: 'asc' }, { field: 'due', direction: 'asc' }],
      filter: { combinator: 'and', conditions: [{ id: 'c1', field: 'ghost', op: 'eq', value: 'x' }, { id: 'c2', field: 'notes', op: 'contains', value: 'a' }] },
      groupBy: 'deleted_field',
    },
    SPEC_URNS.TODO
  )!;
  const schemaWithAlias = { ...todoSchema, legacyKeyAliases: { due: 'due_at' } };
  const report = sanitizeViewForSchemaWithReport(schemaWithAlias, dirty);
  assert.deepEqual(report.view.fields.order, ['title', 'notes', 'tags', 'updated_at'], 'defaultHidden 字段不得丢弃；未知 ghost 丢弃');
  assert.deepEqual(report.view.fields.hidden, ['notes'], 'title 不可隐藏；未知丢弃');
  assert.deepEqual(report.view.sort, [{ field: 'due_at', direction: 'asc' }], '旧键别名映射后保留');
  assert.deepEqual(report.view.filter?.conditions.map((c) => c.field), ['notes'], '未知筛选项丢弃，notes 保留');
  assert.equal(report.view.groupBy, null, 'table 无效 groupBy 清除');
  assert.ok(report.droppedKeys.includes('ghost'), '未知键记录到 droppedKeys（不静默）');
  assert.ok(report.droppedKeys.includes('deleted_field'), '无效 groupBy 记录');
  // board 视图无效 groupBy → 回退 boardField
  const boardDirty = normalizeViewConfig(
    { id: 'board', name: '看板', type: 'board', schemaUrn: SPEC_URNS.TODO, groupBy: 'deleted_field' },
    SPEC_URNS.TODO
  )!;
  assert.equal(sanitizeViewForSchema(todoSchema, boardDirty).groupBy, 'status', 'board 回退 boardField');
  // 有效 groupBy 保留
  const goodGroup = normalizeViewConfig(
    { id: 'g', name: 'g', type: 'table', schemaUrn: SPEC_URNS.TODO, groupBy: 'priority' },
    SPEC_URNS.TODO
  )!;
  assert.equal(sanitizeViewForSchema(todoSchema, goodGroup).groupBy, 'priority');
  // 字段仍存在但非 groupable（旧自由文本分组）→ 保留（不误清；下拉 options 会并入当前 groupBy）
  const legacyTextGroup = normalizeViewConfig(
    { id: 'g2', name: 'g2', type: 'table', schemaUrn: SPEC_URNS.TODO, groupBy: 'recurrence' },
    SPEC_URNS.TODO
  )!;
  assert.equal(sanitizeViewForSchema(todoSchema, legacyTextGroup).groupBy, 'recurrence');
  // collapsedGroups 参与 sanitize 保留（按组值存，与 groupBy 字段解耦）
  const withCollapsed = normalizeViewConfig(
    { id: 'cg', name: 'cg', type: 'table', schemaUrn: SPEC_URNS.TODO, groupBy: 'status', collapsedGroups: ['open', 'done'] },
    SPEC_URNS.TODO
  )!;
  assert.deepEqual(sanitizeViewForSchema(todoSchema, withCollapsed).collapsedGroups, ['open', 'done']);
  assert.deepEqual(sanitizeViewForSchema(todoSchema, withCollapsed).collapsedGroups, ['open', 'done']);
  assert.deepEqual(applyLegacyKeyAliasesToView(schemaWithAlias, withCollapsed).collapsedGroups, ['open', 'done']);
});

test('Item 146 searchTextOf：全 kind 显示文本 + enum/status raw value + schema.searchText + 派生不参与', async () => {
  const obj: ShiguangObject = {
    object_id: 'o1',
    spec_urn: SPEC_URNS.TODO,
    schema_version: '1.1.0',
    raw_entry_ids: [],
    tags: ['看板标签'],
    privacy: { local_only: false, allow_vector: true },
    payload: {
      title: '总标题',
      long: '长文本摘要内容',
      status: 'done',
      priority: 'high',
      category: 'cat_a',
      date: '2026-12-20T00:00:00.000Z',
      datetime: '2026-12-31T18:00:00+08:00',
      time: '09:30',
      number: 12345,
      money: 1280,
      percent: 60,
      progress: 3,
      bool: true,
      refs: [{ label: '张三' }, { label: '李四' }],
      url: 'https://example.com/very/long/path',
    },
    field_locks: {},
    version_hlc: '0001',
    created_at: '2026-12-20T00:00:00.000Z',
    updated_at: '2026-12-31T00:00:00.000Z',
  };
  const schema: ObjectViewSchema<ShiguangObject> = {
    specUrn: SPEC_URNS.TODO,
    label: '合成',
    getId: (o) => o.object_id,
    getTitle: (o) => String(o.payload?.title ?? ''),
    getUpdatedAt: (o) => String(o.updated_at ?? ''),
    fields: [
      { key: 'title', label: '标题', kind: 'text' },
      { key: 'long', label: '长文', kind: 'longtext', maxChars: 60 },
      {
        key: 'status',
        label: '状态',
        kind: 'status',
        options: [
          { value: 'open', label: '未开始' },
          { value: 'done', label: '已完成' },
        ],
      },
      {
        key: 'priority',
        label: '优先级',
        kind: 'priority',
        options: [
          { value: 'high', label: '高' },
          { value: 'low', label: '低' },
        ],
      },
      {
        key: 'category',
        label: '分类',
        kind: 'enum',
        options: [{ value: 'cat_a', label: '分类甲' }],
      },
      { key: 'date', label: '日期', kind: 'date' },
      { key: 'datetime', label: '时间', kind: 'datetime' },
      { key: 'time', label: '时刻', kind: 'time' },
      { key: 'number', label: '数量', kind: 'number' },
      { key: 'money', label: '金额', kind: 'money' },
      { key: 'percent', label: '百分比', kind: 'percent' },
      { key: 'progress', label: '进度', kind: 'progress' },
      { key: 'bool', label: '布尔', kind: 'bool' },
      { key: 'refs', label: '参与', kind: 'refs' },
      { key: 'url', label: '链接', kind: 'url' },
      { key: 'tags', label: '标签', kind: 'tags' },
    ],
    filterOnlyFields: [
      {
        key: 'overdue',
        label: '已逾期',
        kind: 'derived',
        display: () => 'derived_secret_value',
      },
    ],
    searchText: () => '产物名A 日志B 权限C',
  };
  const text = searchTextOf(schema, obj, CTX);
  assert.ok(text.includes('总标题'), '标题');
  assert.ok(text.includes('看板标签'), '标签');
  assert.ok(text.includes('长文本摘要内容'), '长文本');
  assert.ok(text.includes('已完成'), 'status 中文 label');
  assert.ok(text.includes('done'), 'status raw value');
  assert.ok(text.includes('高'), 'priority 中文 label');
  assert.ok(text.includes('high'), 'priority raw value');
  assert.ok(text.includes('分类甲'), 'enum options label');
  assert.ok(text.includes('cat_a'), 'enum raw value');
  assert.ok(text.includes('是'), 'bool 显示文本');
  assert.ok(text.includes('张三'), 'refs 显示文本（不输出对象 JSON）');
  assert.ok(text.includes('产物名A 日志B 权限C'), 'schema.searchText 补充');
  assert.ok(!text.includes('derived_secret_value'), '派生字段不参与搜索');
  for (const def of schema.fields) {
    if (def.key === 'title') continue;
    const disp = displayOf(schema, def, obj, CTX);
    if (disp.isPlaceholder || !disp.text || disp.text === '—') continue;
    if (disp.chips) continue;
    assert.ok(text.includes(disp.text), `${def.key} 的 fieldDisplay 文本应进入搜索：${disp.text}`);
  }
  // 真实 schema：任务权限中文 label + raw 原值都可搜（permission 旧键 → permission_scope）
  const { taskSchema } = await import('../../features/task/taskSchema');
  const task: ShiguangObject = {
    ...obj,
    spec_urn: SPEC_URNS.TASK,
    payload: { title: '任务甲', permission_scope: 'local_write', state: 'queued' },
  };
  const taskText = searchTextOf(taskSchema, task, CTX);
  assert.ok(taskText.includes('本地写入'), '权限中文 label 可搜');
  assert.ok(taskText.includes('local_write'), '权限 raw 原值可搜');
});

test('Item 146 筛选字段完整性 + overdue 三态（schema 选项驱动，不硬编码布尔）', async () => {
  const rows = [
    makeTodo('overdue1', { status: 'open', due_at: '2020-01-01T00:00:00+08:00' }),
    makeTodo('upcoming1', { status: 'open', due_at: '2030-01-01T00:00:00+08:00' }),
    makeTodo('none1', { status: 'done', due_at: null }),
  ];
  const threeState = {
    ...todoSchema,
    filterOnlyFields: [
      {
        key: 'overdue',
        label: '已逾期',
        kind: 'enum' as const,
        options: [
          { value: 'overdue', label: '已逾期', tone: 'danger' as const },
          { value: 'upcoming', label: '未逾期', tone: 'success' as const },
          { value: 'none', label: '无截止', tone: 'neutral' as const },
        ],
        display: (obj: ShiguangObject) => {
          const due = obj.payload?.due_at;
          if (typeof due !== 'string' || !due.trim()) return 'none';
          return new Date(due).getTime() < NOW.getTime() ? 'overdue' : 'upcoming';
        },
      },
    ],
  };
  const fields = buildFilterFields(threeState, rows);
  const overdue = fields.find((f) => f.key === 'overdue')!;
  assert.equal(overdue.type, 'enum');
  assert.deepEqual(overdue.options.map((o) => o.value), ['overdue', 'upcoming', 'none']);
  assert.deepEqual(overdue.options.map((o) => o.label), ['已逾期', '未逾期', '无截止']);
  assert.equal(filterValueOf(threeState, rows[0]!, 'overdue'), 'overdue', '走 schema.display 不硬编码布尔');
  assert.equal(filterValueOf(threeState, rows[1]!, 'overdue'), 'upcoming');
  assert.equal(filterValueOf(threeState, rows[2]!, 'overdue'), 'none');
  const view = (value: string) =>
    normalizeViewConfig(
      {
        id: 'v',
        name: 'v',
        type: 'table',
        schemaUrn: SPEC_URNS.TODO,
        filter: { combinator: 'and', conditions: [{ id: '1', field: 'overdue', op: 'eq', value }] },
      },
      SPEC_URNS.TODO
    )!;
  assert.deepEqual(
    applyViewFilter(rows, threeState, view('upcoming'), { now: NOW }).map((r) => r.object_id),
    ['upcoming1']
  );
  assert.deepEqual(
    applyViewFilter(rows, threeState, view('none'), { now: NOW }).map((r) => r.object_id),
    ['none1']
  );

  // 筛选字段列表 = 全部 schema.fields（含 defaultHidden）+ filterOnlyFields；派生不进数据列
  const todoFilterKeys = buildFilterFields(todoSchema, rows).map((f) => f.key);
  for (const def of todoSchema.fields) {
    assert.ok(todoFilterKeys.includes(def.key), `筛选字段缺失 ${def.key}（含 defaultHidden）`);
  }
  for (const def of todoSchema.filterOnlyFields ?? []) {
    assert.ok(todoFilterKeys.includes(def.key), `筛选字段缺失派生项 ${def.key}`);
  }
  assert.ok(!dataFieldsOf(todoSchema).some((f) => f.key === 'overdue'), '派生字段不进数据列');
});

test('Item 146 分组能力：只读可分组 / supportsGroupBy 矩阵 / board 协调 / groupRows 结构 + collapsedGroups', async () => {
  const { billSchema } = await import('../../features/bill/billSchema');
  const { eventSchema } = await import('../../features/event/eventSchema');
  const { contactSchema } = await import('../../features/contact/contactSchema');
  const { mediaSchema } = await import('../../features/media/mediaSchema');
  const { createTodoSchema } = await import('../../features/todo/todoSchema');

  // 只读对象同样可分组（writable:false 不再排除）
  assert.ok(groupableFieldsOf(billSchema).some((f) => f.key === 'status' && f.writable === false));
  assert.ok(groupableFieldsOf(eventSchema).some((f) => f.key === 'time_bucket'), 'filterOnlyFields 派生枚举可分组');
  assert.ok(groupableFieldsOf(contactSchema).some((f) => f.key === 'category'), 'boardField 自由文本可分组');
  assert.ok(groupableFieldsOf(mediaSchema).some((f) => f.key === 'media_kind' && f.writable === false));

  const synthetic = {
    ...todoSchema,
    boardField: undefined,
    fields: [
      { key: 'title', label: '标题', kind: 'text' as const },
      { key: 'ro', label: '只读枚举', kind: 'status' as const, writable: false, options: [{ value: 'a', label: '甲' }] },
      { key: 'plain', label: '文本', kind: 'text' as const },
      { key: 'noopt', label: '无选项', kind: 'enum' as const },
    ],
    filterOnlyFields: [
      { key: 'tb', label: '派生桶', kind: 'enum' as const, options: [{ value: 't', label: '今天' }], writable: false },
      { key: 'plainOnly', label: '只读文本项', kind: 'longtext' as const },
    ],
    groupableFields: ['plain'],
  };
  assert.deepEqual(groupableFieldsOf(synthetic).map((f) => f.key), ['ro', 'tb', 'plain'], 'enum/status + filterOnly + groupableFields 声明');

  // supportsGroupBy 支持矩阵 + 不可用说明
  for (const type of ['table', 'list', 'gallery', 'board'] as const) {
    assert.equal(supportsGroupBy(todoSchema, type), true, `${type} 支持分组`);
    assert.equal(groupByUnsupportedMessage(todoSchema, type), null);
  }
  for (const type of ['feed', 'timeline'] as const) {
    assert.equal(supportsGroupBy(todoSchema, type), false, `${type} 不支持分组`);
  }
  assert.equal(groupByUnsupportedMessage(todoSchema, 'feed'), '动态不支持分组');
  assert.equal(groupByUnsupportedMessage(todoSchema, 'timeline'), '时间线暂不支持分组');
  const restricted = { ...todoSchema, supportsGroupBy: ['table'] as ['table'] };
  assert.equal(supportsGroupBy(restricted, 'board'), false);
  assert.equal(groupByUnsupportedMessage(restricted, 'board'), '当前视图不支持分组');
  const withFeed = { ...todoSchema, supportsGroupBy: ['table', 'feed'] as ['table', 'feed'] };
  assert.equal(supportsGroupBy(withFeed, 'feed'), true);
  assert.equal(groupByUnsupportedMessage(withFeed, 'feed'), null);

  // boardColumnField / boardWritable / boardDragWritable / boardGroupHint
  assert.equal(boardColumnField(todoSchema, { groupBy: null }), 'status', 'board 回退 boardField');
  assert.equal(boardColumnField(todoSchema, { groupBy: 'priority' }), 'priority', 'view.groupBy 优先');
  assert.equal(boardColumnField(synthetic, { groupBy: null }), 'ro', '无 boardField 回退首个可分组字段');
  const noGroup = {
    ...todoSchema,
    boardField: undefined,
    fields: todoSchema.fields.filter((f) => f.kind !== 'status' && f.kind !== 'priority' && !f.options?.length),
    filterOnlyFields: [],
  };
  assert.equal(boardColumnField(noGroup, null), null);
  assert.deepEqual(boardGroupHint(noGroup), {
    field: null,
    available: false,
    reason: BOARD_NO_GROUP_FIELD_REASON,
  });
  assert.equal(viewTypeAvailability(noGroup, 'board').available, false);
  assert.equal(viewTypeAvailability(noGroup, 'board').reason, BOARD_NO_GROUP_FIELD_REASON);

  const writableTodo = createTodoSchema({ onSetTodoStatus: () => undefined });
  assert.equal(writableTodo.writableFields !== undefined, true, 'schema 声明 writableFields');
  assert.equal(boardDragWritable(writableTodo, 'status', true), true, 'writeField 支持 + 可写');
  assert.equal(boardDragWritable(writableTodo, 'priority', true), false, 'priority 非 writableFields（writeField 不支持）→ 不可拖');
  const scopedTodo = { ...writableTodo, writableFields: ['status'] };
  assert.equal(boardDragWritable(scopedTodo, 'status', true), true);
  assert.equal(boardDragWritable(scopedTodo, 'priority', true), false, 'writableFields 限定');
  assert.equal(boardDragWritable(writableTodo, 'status', false), false, 'canMutate=false 只读');
  assert.equal(boardWritable(writableTodo, { groupBy: 'status' }, true), true);
  assert.equal(boardWritable(scopedTodo, { groupBy: 'status' }, true), true, 'writableFields 内的分组字段可拖');
  assert.equal(boardWritable(scopedTodo, { groupBy: 'priority' }, true), false, '分组字段不可写 → 只读列');
  assert.equal(boardWritable(billSchema, null, true), false, '只读对象不可跨列写回');
  assert.equal(boardWritable(todoSchema, null, true), false, '默认 todoSchema 无 writeField → 只读');

  // groupRowsByField：enum 选项 label / 空值组 / 组内顺序 / 计数 / key / rows / collapsed
  const rows = [
    makeTodo('r1', { status: 'done' }),
    makeTodo('r2', { status: 'open' }),
    makeTodo('r3', { status: 'open' }),
    makeTodo('r4', { status: null }),
  ];
  const rawSchema = {
    ...todoSchema,
    fields: todoSchema.fields.map((f) => (f.key === 'status' ? { ...f, display: undefined } : f)),
  };
  const buckets = groupRowsByField(rawSchema, rows, 'status', { collapsedGroups: ['open'] });
  assert.deepEqual(buckets.map((b) => b.key), ['open', 'in_progress', 'done', 'cancelled', ''], '含空值组');
  const open = buckets.find((b) => b.key === 'open')!;
  assert.equal(open.label, '未开始', 'options 中文 label');
  assert.equal(open.count, 2);
  assert.deepEqual(open.rows.map((r) => r.object_id), ['r2', 'r3'], '组内顺序保持');
  assert.equal(open.rows, open.items, 'rows 与旧 items 同引用');
  assert.equal(open.collapsed, true, 'collapsedGroups 标记折叠');
  assert.equal(buckets.find((b) => b.key === 'done')!.collapsed, false);
  const empty = buckets.find((b) => b.key === '')!;
  assert.equal(empty.label, '未设置');
  assert.equal(empty.count, 1);
  assert.deepEqual(empty.rows.map((r) => r.object_id), ['r4']);
  // tone 来自 options
  assert.equal(buckets.find((b) => b.key === 'done')!.tone, 'success');

  // collapsedGroups 持久化（ViewConfig normalize / createViewConfig）
  const persisted = normalizeViewConfig(
    { id: 'v', name: 'v', type: 'table', schemaUrn: SPEC_URNS.TODO, collapsedGroups: ['open', 'open', 123, 'done'] },
    SPEC_URNS.TODO
  )!;
  assert.deepEqual(persisted.collapsedGroups, ['open', 'done'], '按组值去重持久化');
  const noneDefault = normalizeViewConfig({ id: 'v2', name: 'v2', type: 'table', schemaUrn: SPEC_URNS.TODO }, SPEC_URNS.TODO)!;
  assert.equal(noneDefault.collapsedGroups, undefined, '缺省不带 collapsedGroups');
});

test('Item 146 readViewsV2：已存在 v2 数据经 converge 幂等收敛并写回（不新增 v3 键）', async () => {
  const { readViewsV2 } = await import('../../utils/viewConfigMigration');
  const { VIEWS_V2_META_KEY } = await import('../../utils/viewConfig');
  const meta = new Map<string, unknown>();
  let writes = 0;
  const repo = {
    getMeta: async <T = unknown>(key: string): Promise<T | null> => (meta.get(key) ?? null) as T | null,
    setMeta: async (key: string, value: unknown) => {
      writes += 1;
      meta.set(key, value);
    },
  };
  const legacyState = {
    version: 2,
    views: {
      [SPEC_URNS.TODO]: ['table', 'board', 'gallery', 'list', 'feed', 'timeline'].map((type) =>
        buildDefaultViewFor(todoSchema, type as never, {}, { legacyTemplate: true })
      ),
    },
  };
  meta.set(VIEWS_V2_META_KEY, legacyState);
  const converge = (state: { version: 2; views: Record<string, ViewConfig[]> }) => ({
    ...state,
    views: {
      ...state.views,
      [SPEC_URNS.TODO]: migrateViewsV2(todoSchema, state.views[SPEC_URNS.TODO] ?? [], {}, { activeViewId: 'table' }),
    },
  });
  const first = await readViewsV2(repo, { converge });
  assert.equal(first.source, 'v2');
  assert.equal(first.converged, true, '旧 v2 6 内置收敛');
  assert.equal(first.persisted, true);
  assert.equal(writes, 1);
  assert.deepEqual(first.state.views[SPEC_URNS.TODO].map((v) => v.id), ['table']);
  assert.equal([...meta.keys()].includes('data_views_v3'), false, '不新增 data_views_v3 键');
  assert.equal((meta.get(VIEWS_V2_META_KEY) as { version: number }).version, 2, 'version 保持 2');
  // 二次读取幂等：不再写回
  const second = await readViewsV2(repo, { converge });
  assert.equal(second.converged, false);
  assert.equal(writes, 1, '二次读取幂等不写回');
  assert.deepEqual(second.state.views[SPEC_URNS.TODO].map((v) => v.id), ['table']);

  // v1 → v2 迁移也走 converge（并应用别名 options）：grid→table、旧键 due→due_at 映射
  const v1Meta = new Map<string, unknown>();
  v1Meta.set('appflowy_views_v1', {
    version: 1,
    views: {
      [SPEC_URNS.TODO]: [
        { id: 'table', name: '表格', type: 'grid', sorts: [{ field: 'due', direction: 'asc' }], settings: { fieldOrder: ['title', 'due', 'ghost'] } },
      ],
    },
  });
  const repo2 = {
    getMeta: async <T = unknown>(key: string): Promise<T | null> => (v1Meta.get(key) ?? null) as T | null,
    setMeta: async (key: string, value: unknown) => {
      v1Meta.set(key, value);
    },
  };
  const aliasedSchema = { ...todoSchema, legacyKeyAliases: { due: 'due_at' } };
  const v1Result = await readViewsV2(repo2, {
    keyAliases: { [SPEC_URNS.TODO]: { due: 'due_at' } },
    knownFields: { [SPEC_URNS.TODO]: ['title', 'due_at'] },
    converge: (state) => ({
      ...state,
      views: {
        ...state.views,
        [SPEC_URNS.TODO]: migrateViewsV2(aliasedSchema, state.views[SPEC_URNS.TODO] ?? [], {}),
      },
    }),
  });
  assert.equal(v1Result.source, 'v1');
  const view = v1Result.state.views[SPEC_URNS.TODO][0]!;
  assert.equal(view.type, 'table');
  assert.deepEqual(view.sort, [{ field: 'due_at', direction: 'asc' }], 'v1 旧排序键别名映射');
  assert.ok(view.fields.order.includes('due_at'), 'v1 旧列键别名映射');
  assert.equal(v1Meta.has(VIEWS_V2_META_KEY), true);
});

test('Item 146/149 集成：真实 schema 别名（笔记中文列键 / 时间 / 逾期旧布尔）/ groupableFields 声明', async () => {
  const { noteSchema } = await import('../../features/note/noteSchema');
  const { eventSchema } = await import('../../features/event/eventSchema');
  const { taskSchema } = await import('../../features/task/taskSchema');

  // 笔记中文列键 → 英文键（读取时映射，写回恒用新键）
  const noteLegacy = normalizeViewConfig(
    {
      id: 'table',
      name: '表格',
      type: 'table',
      schemaUrn: SPEC_URNS.NOTE,
      fields: { order: ['标题', '状态', '分类', '标签', '字数'], hidden: ['摘要', '更新时间'] },
      sort: [{ field: '字数', direction: 'desc' }],
      filter: { combinator: 'and', conditions: [{ id: 'c1', field: '状态', op: 'eq', value: 'draft' }] },
    },
    SPEC_URNS.NOTE
  )!;
  const noteOut = migrateViewsV2(noteSchema, [noteLegacy]);
  const noteTable = noteOut[0]!;
  assert.deepEqual(noteTable.fields.order, ['title', 'status', 'category', 'tags', 'word_count'], '笔记中文列键别名映射');
  assert.deepEqual(noteTable.fields.hidden, ['summary', 'updated_at']);
  assert.deepEqual(noteTable.sort, [{ field: 'word_count', direction: 'desc' }]);
  assert.equal(noteTable.filter?.conditions[0]!.field, 'status');
  assert.equal(applyLegacyKeyAliasesToView(noteSchema, noteLegacy).fields.order[0], 'title');

  // 旧 overdue 布尔筛选值 → 三态（todoSchema 三态 options）
  const boolTrueView = normalizeViewConfig(
    {
      id: 'table',
      name: '表格',
      type: 'table',
      schemaUrn: SPEC_URNS.TODO,
      filter: { combinator: 'and', conditions: [{ id: 'c1', field: 'overdue', op: 'eq', value: 'true' }] },
    },
    SPEC_URNS.TODO
  )!;
  const boolFalseView = {
    ...boolTrueView,
    filter: { combinator: 'and' as const, conditions: [{ id: 'c2', field: 'overdue', op: 'eq' as const, value: 'false' }] },
  };
  assert.equal(applyLegacyKeyAliasesToView(todoSchema, boolTrueView).filter?.conditions[0]!.value, 'overdue');
  assert.equal(applyLegacyKeyAliasesToView(todoSchema, boolFalseView).filter?.conditions[0]!.value, 'upcoming');
  const threeState = { ...boolTrueView, filter: { combinator: 'and' as const, conditions: [{ id: 'c3', field: 'overdue', op: 'eq' as const, value: 'none' }] } };
  assert.equal(applyLegacyKeyAliasesToView(todoSchema, threeState).filter?.conditions[0]!.value, 'none', '已三态值原样保留');
  // 未有 options 的 derived overdue（非待办合成 schema）不映射布尔
  const legacyBoolSchema = {
    ...todoSchema,
    filterOnlyFields: [{ key: 'overdue', label: '已逾期', kind: 'derived' as const, display: () => true }],
  };
  assert.equal(applyLegacyKeyAliasesToView(legacyBoolSchema, boolTrueView).filter?.conditions[0]!.value, 'true');

  // groupableFields 声明（自由文本 / 非 enum 字段）并入分组选项
  const eventKeys = groupableFieldsOf(eventSchema).map((f) => f.key);
  for (const key of ['time_bucket', 'status', 'priority', 'recurrence', 'location']) {
    assert.ok(eventKeys.includes(key), `event 分组字段含 ${key}`);
  }
  // 任务旧键 permission / state；todo 旧键 due 别名
  assert.equal(mapLegacyKey('permission', legacyKeyAliasesOf(taskSchema)), 'permission_scope');
  assert.equal(mapLegacyKey('state', legacyKeyAliasesOf(taskSchema)), 'status');
  assert.equal(mapLegacyKey('due', legacyKeyAliasesOf(todoSchema)), 'due_at');
  assert.equal(mapLegacyKey('updated', legacyKeyAliasesOf(taskSchema)), 'updated_at', '通用别名兜底');
});

test('Item 146 搜索回归（真实 schema）：任务 5 组查询 / 剪藏第 2 条 key_point / 视觉 payload.text / 自定义枚举与数字', async () => {
  const { taskSchema } = await import('../../features/task/taskSchema');
  const { clipSchema } = await import('../../features/clip/clipSchema');
  const { mediaSchema } = await import('../../features/media/mediaSchema');
  const { buildCustomSchema } = await import('../../features/custom/customSchema');
  const base: ShiguangObject = {
    object_id: 's1',
    spec_urn: taskSchema.specUrn,
    schema_version: '1.2.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: {},
    field_locks: {},
    version_hlc: '0001',
    created_at: '2026-12-20T00:00:00.000Z',
    updated_at: '2026-12-31T00:00:00.000Z',
  };
  const task: ShiguangObject = {
    ...base,
    payload: {
      title: '修搜索',
      content: '正文关键词',
      artifacts: [{ name: '产物名A' }],
      logs: ['日志关键词B'],
      permission_scope: 'local_write',
    },
  };
  const taskText = searchTextOf(taskSchema, task);
  for (const q of ['修搜索', '正文关键词', '产物名A', '日志关键词B', '本地写入', 'local_write']) {
    assert.ok(taskText.includes(q), `任务搜索应命中「${q}」`);
  }
  const clip: ShiguangObject = {
    ...base,
    spec_urn: clipSchema.specUrn,
    payload: { title: '剪藏', key_points: ['第一条要点', '第二条要点'] },
  };
  assert.ok(searchTextOf(clipSchema, clip).includes('第二条要点'), '剪藏第 2 条 key_point 可搜');
  const media: ShiguangObject = {
    ...base,
    spec_urn: mediaSchema.specUrn,
    payload: { title: '视觉', text: ['画面文字目标'] },
  };
  assert.ok(searchTextOf(mediaSchema, media).includes('画面文字目标'), '视觉 payload.text 可搜');
  const customSchema = buildCustomSchema({
    spec_urn: 'urn:shiguang:object:custom:searchdemo:1',
    schema_version: '1.0.0',
    title: '书单',
    description: '',
    payload_schema: {
      type: 'object',
      properties: {
        rating: { type: 'number' },
        status: { type: 'string', enum: ['想读', '读完'] },
      },
    },
  } as never);
  const custom: ShiguangObject = {
    ...base,
    spec_urn: customSchema.specUrn,
    payload: { title: '书', rating: 5, status: '想读' },
  };
  const customText = searchTextOf(customSchema, custom);
  assert.ok(customText.includes('想读'), '自定义枚举可搜');
  assert.ok(customText.includes('5'), '自定义数字可搜');
});

test('Item 154 回归：pristine 旧 6 内置不再因 schema 派生默认被误判「用户改过」（笔记/视觉收敛到默认集）', async () => {
  const { noteSchema } = await import('../../features/note/noteSchema');
  const { mediaSchema } = await import('../../features/media/mediaSchema');
  const pristine = (urn: string, id: string, type: string, name: string, extra: Record<string, unknown> = {}) =>
    normalizeViewConfig(
      {
        id,
        name,
        type,
        schemaUrn: urn,
        sort: [],
        filter: null,
        groupBy: null,
        fields: { order: [], hidden: [], widths: {} },
        density: 'default',
        cardSize: 'm',
        dateField: null,
        pageSize: 60,
        ...extra,
      },
      urn
    )!;

  // legacyTemplate 必须产出旧落库同形模板：table hidden: []（不吃 fields[].defaultHidden）；gallery cardSize m（不吃 defaultCardSize）
  assert.ok(defaultHiddenKeysOf(noteSchema).length > 0, '笔记 schema 有 defaultHidden 字段（非 legacyTemplate 才吃）');
  assert.deepEqual(buildDefaultViewFor(noteSchema, 'table', {}, { legacyTemplate: true }).fields.hidden, [], 'legacyTemplate table hidden=[]');
  assert.equal(mediaSchema.defaultCardSize, 's');
  assert.equal(buildDefaultViewFor(mediaSchema, 'gallery', {}, { legacyTemplate: true }).cardSize, 'm', 'legacyTemplate gallery cardSize=m');
  assert.equal(buildDefaultViewFor(mediaSchema, 'gallery').cardSize, 's', '非 legacyTemplate 新默认画廊仍吃 defaultCardSize');
  // 非 legacyTemplate 的默认视图仍统一继承 defaultHidden
  assert.ok(buildDefaultViewFor(noteSchema, 'table').fields.hidden.length > 0);

  // 笔记旧 6 内置 pristine → 只剩 list + gallery
  const noteOld = [
    pristine(SPEC_URNS.NOTE, 'table', 'table', '表格'),
    pristine(SPEC_URNS.NOTE, 'board', 'board', '看板', { groupBy: 'status' }),
    pristine(SPEC_URNS.NOTE, 'gallery', 'gallery', '画廊'),
    pristine(SPEC_URNS.NOTE, 'list', 'list', '列表'),
    pristine(SPEC_URNS.NOTE, 'feed', 'feed', '动态', { dateField: 'updated_at' }),
    pristine(SPEC_URNS.NOTE, 'timeline', 'timeline', '时间线', { dateField: 'updated_at' }),
  ];
  assert.deepEqual(
    migrateViewsV2(noteSchema, noteOld).map((v) => v.id).sort(),
    ['gallery', 'list'],
    '笔记 pristine 旧 table/board/feed/timeline 收敛掉'
  );
  // 二次读取幂等
  assert.deepEqual(migrateViewsV2(noteSchema, migrateViewsV2(noteSchema, noteOld)).map((v) => v.id).sort(), ['gallery', 'list']);

  // 视觉旧 6 内置 pristine（feed 旧 dateField captured_at ≠ schema.feedField updated_at）→ 只剩 gallery
  const mediaOld = [
    pristine(SPEC_URNS.MEDIA, 'table', 'table', '表格'),
    pristine(SPEC_URNS.MEDIA, 'board', 'board', '看板', { groupBy: 'media_kind' }),
    pristine(SPEC_URNS.MEDIA, 'gallery', 'gallery', '画廊'),
    pristine(SPEC_URNS.MEDIA, 'list', 'list', '列表'),
    pristine(SPEC_URNS.MEDIA, 'feed', 'feed', '动态', { dateField: 'captured_at' }),
    pristine(SPEC_URNS.MEDIA, 'timeline', 'timeline', '时间线', { dateField: 'captured_at' }),
  ];
  const mediaConverged = migrateViewsV2(mediaSchema, mediaOld);
  assert.deepEqual(mediaConverged.map((v) => v.id), ['gallery'], '视觉 pristine 旧 table/board/list/feed/timeline 收敛掉');
  // 视觉 gallery 保存的旧 pristine 配置保留（cardSize m 不被重写）
  assert.equal(mediaConverged[0]!.cardSize, 'm');

  // 用户仍被正确判定为「改过」：非默认旧内置带任意用户配置即保留（回归不被修法放宽）
  const noteMutated = noteOld.map((v) =>
    v.id === 'table' ? { ...v, sort: [{ field: 'updated_at', direction: 'desc' as const }] } : v
  );
  assert.ok(migrateViewsV2(noteSchema, noteMutated).some((v) => v.id === 'table'), '改过的旧 note table 仍保留');
  const mediaMutated = mediaOld.map((v) =>
    v.id === 'feed' ? { ...v, filter: { combinator: 'and' as const, conditions: [{ id: 'c1', field: 'review', op: 'eq' as const, value: 'unreviewed' }] } } : v
  );
  assert.ok(migrateViewsV2(mediaSchema, mediaMutated).some((v) => v.id === 'feed'), '改过的旧 media feed 仍保留');
  // 待办旧 board 改过（collapsedColumns/cardSize l）仍保留
  const todoOld = [
    pristine(SPEC_URNS.TODO, 'table', 'table', '表格'),
    pristine(SPEC_URNS.TODO, 'board', 'board', '看板', { groupBy: 'status', collapsedColumns: ['done'], cardSize: 'l' }),
  ];
  assert.deepEqual(migrateViewsV2(todoSchema, todoOld).map((v) => v.id), ['table', 'board']);
});

test('Item 164: selection 视图配置 — sanitize 保留开启 / 缺省关闭；copyFrom 复制；新建缺省关闭', () => {
  const base = normalizeViewConfig(
    { id: 'v_sel', name: '选择列', type: 'table', schemaUrn: SPEC_URNS.TODO, selection: true },
    SPEC_URNS.TODO
  )!;
  assert.equal(base.selection, true);
  const clean = sanitizeViewForSchema(todoSchema, base);
  assert.equal(clean.selection, true, 'sanitize 保留显式开启');
  const off = normalizeViewConfig(
    { id: 'v_sel_off', name: '选择列', type: 'table', schemaUrn: SPEC_URNS.TODO, selection: false },
    SPEC_URNS.TODO
  )!;
  assert.equal(sanitizeViewForSchema(todoSchema, off).selection, undefined, '缺省（false/省略）不落字段');
  const copy = createViewForSchema(todoSchema, { id: 'af_sel_copy', name: '副本', type: 'table', copyFrom: base });
  assert.equal(copy.selection, true, '复制视图继承开启态');
  const fresh = createViewForSchema(todoSchema, { id: 'af_sel_new', name: '新视图', type: 'table' });
  assert.equal(fresh.selection, undefined, '新建视图缺省关闭');
});
