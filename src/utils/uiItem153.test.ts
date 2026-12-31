import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import {
  BOARD_NO_GROUP_FIELD_REASON,
  boardColumnField,
  boardDragWritable,
  boardGroupHint,
  boardWritable,
  buildDefaultViewFor,
  groupByUnsupportedMessage,
  supportsGroupBy,
} from '../components/dataview/dataViewModel';
import { DataViewBoard } from '../components/dataview/DataViewBoard';
import { DataViewFeed } from '../components/dataview/DataViewFeed';
import {
  DataViewTimeline,
  dateValueForTimelineBucket,
} from '../components/dataview/DataViewTimeline';
import { createTodoSchema, todoSchema } from '../features/todo/todoSchema';
import { billSchema } from '../features/bill/billSchema';
import type { ObjectViewSchema } from '../components/dataview/types';
import type { FieldDisplayContext } from './fieldDisplay';
import type { ViewConfig } from './viewConfig';

/**
 * Item 153（v3 DataView 阶段 2E2 · 线 E）验收回归：
 * A. Board：分组字段统一 `boardColumnField`（view.groupBy ?? schema.boardField → groupable[0]）；
 *    无可用分组字段 → 只读/置灰空态 + 原因文案（不渲染空列 / 拖拽手柄）；只读 / writableFields 为空
 *    → 只读看板（无手柄、不可拖写）；可写对象保留跨列拖拽 + 列折叠持久化；
 * B. Feed / Timeline：不消费 groupBy（`supportsGroupBy` false），残留 `view.groupBy` 时忽略并显示
 *    可见说明「动态不支持分组」/「时间线暂不支持分组」；Feed 保持按时间倒序；Timeline 保持日期轴 /
 *    粒度 / renderCover / 无日期列 / 横向拖拽改日期（可写时）；
 * C. schema hooks 消费（renderTitleLeading / renderTitleBadges / renderFieldAffix / renderCover）。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');

const CTX: FieldDisplayContext = { now: new Date('2026-12-30T12:00:00+08:00').getTime() };

function makeObj(
  specUrn: string,
  payload: Record<string, unknown>,
  extra: Partial<ShiguangObject> = {}
): ShiguangObject {
  return {
    object_id: 'obj_153',
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000000001-00000-item153',
    created_at: '2026-12-01T02:00:00.000Z',
    updated_at: '2026-12-30T02:00:00.000Z',
    ...extra,
  } as ShiguangObject;
}

function todoObj(id: string, status: string, title: string, updatedAt?: string): ShiguangObject {
  return makeObj(
    SPEC_URNS.TODO,
    { title, status, due_at: '2026-12-20T09:00:00+08:00' },
    {
      object_id: id,
      ...(updatedAt ? { updated_at: updatedAt } : {}),
    }
  );
}

function renderBoard<T extends ShiguangObject>(
  schema: ObjectViewSchema<T>,
  rows: T[],
  view: ViewConfig,
  options: {
    onMutate?: (obj: T, fieldKey: string, value: string) => void;
    readOnly?: boolean;
  } = {}
): string {
  return renderToStaticMarkup(
    createElement(DataViewBoard as never, {
      schema,
      rows,
      view,
      ctx: CTX,
      onViewChange: () => {},
      onOpen: () => {},
      onMutate: options.onMutate,
      readOnly: options.readOnly ?? false,
    } as never)
  );
}

test('153-A1: board 分组字段选择 / 无可用分组字段 / 只读写回能力（A 线纯函数协调）', () => {
  // boardColumnField = view.groupBy ?? schema.boardField → groupable[0]（无效 groupBy 忽略）
  assert.equal(boardColumnField(todoSchema, null), 'status');
  assert.equal(boardColumnField(todoSchema, { groupBy: 'priority' }), 'priority');
  assert.equal(boardColumnField(todoSchema, { groupBy: 'deleted_field' }), 'status');
  assert.equal(boardColumnField(billSchema, null), 'status');
  assert.equal(boardColumnField(billSchema, { groupBy: 'billing_cycle' }), 'billing_cycle');

  // 无可用分组字段：boardGroupHint available=false + 清晰原因
  const noGroup: ObjectViewSchema<ShiguangObject> = {
    ...todoSchema,
    boardField: undefined,
    groupableFields: [],
    filterOnlyFields: [],
    fields: todoSchema.fields.filter((f) => f.kind !== 'status' && f.kind !== 'priority'),
  };
  const hint = boardGroupHint(noGroup, { groupBy: 'status' });
  assert.equal(hint.available, false);
  assert.equal(hint.field, null);
  assert.equal(hint.reason, BOARD_NO_GROUP_FIELD_REASON);

  // 写回能力：只读对象 / writableFields 为空 → 不可拖写；writableFields 限定字段
  assert.equal(boardWritable(billSchema, null, true), false, '只读账单看板不可跨列写回');
  assert.equal(boardWritable(todoSchema, null, true), false, '无 writeField 的待办不可写');
  const writableTodo = createTodoSchema({ onSetTodoStatus: () => {} });
  assert.deepEqual(writableTodo.writableFields, ['status']);
  assert.equal(boardWritable(writableTodo, { groupBy: 'status' }, true), true, '可写分组字段可拖');
  assert.equal(boardWritable(writableTodo, { groupBy: 'priority' }, true), false, '不在 writableFields → 只读');
  assert.equal(boardDragWritable(writableTodo, 'status', false), false, 'readOnly / 无写入口 → 不可写');
  assert.equal(boardDragWritable(writableTodo, 'priority', true), false);
});

test('153-A2: Board 无分组字段 → 只读/置灰空态（不渲染空列 / 拖拽手柄）+ 只读对象无手柄', () => {
  const noGroup: ObjectViewSchema<ShiguangObject> = {
    ...todoSchema,
    boardField: undefined,
    groupableFields: [],
    filterOnlyFields: [],
    fields: todoSchema.fields.filter((f) => f.kind !== 'status' && f.kind !== 'priority'),
  };
  const rows = [todoObj('t1', 'open', '待办一')];
  const boardView = buildDefaultViewFor(todoSchema, 'board');
  const html = renderBoard(noGroup, rows, boardView);
  assert.ok(html.includes('data-dataview-board-unavailable="true"'), '应渲染不可用空态');
  assert.ok(html.includes('data-board-unavailable-state'), '空态容器存在');
  assert.ok(html.includes(BOARD_NO_GROUP_FIELD_REASON), '展示 boardGroupHint 原因文案');
  assert.equal(html.includes('data-board-column='), false, '不误显示空列');
  assert.equal(html.includes('data-drag-handle'), false, '不渲染拖拽手柄');

  // 只读对象（无 writeField）：只读分列、无手柄、有只读提示
  const readonlyHtml = renderBoard(todoSchema, rows, boardView);
  assert.ok(readonlyHtml.includes('data-board-column="open"'), '只读对象仍可只读分列');
  assert.equal(readonlyHtml.includes('data-drag-handle'), false, '只读看板无拖拽手柄');
  assert.ok(readonlyHtml.includes('data-dataview-board-readonly-hint'), '显示只读提示');

  // writableFields 为空（即使字段 writable + 无 writeField）→ 只读
  const writableTodo = createTodoSchema({ onSetTodoStatus: () => {} });
  const writableViewHtml = renderBoard(
    todoSchema,
    rows,
    boardView,
    { onMutate: writableTodo.writeField as never }
  );
  // todoSchema 自身 writableFields 为空 → 即使传 onMutate 也不可拖写（只读）
  assert.equal(writableViewHtml.includes('data-drag-handle'), false, 'writableFields 为空 → 不可拖写');

  // 可写对象（createTodoSchema 注入 writeField + writableFields=['status']）：渲染手柄 + 跨列拖拽保留
  const writableHtml = renderBoard(writableTodo, rows, boardView);
  assert.ok(writableHtml.includes('data-drag-handle'), '可写看板卡片渲染拖拽手柄');
  assert.ok(writableHtml.includes('data-board-target') === false, '非拖拽态无目标高亮');
  // writable 分组字段切到 priority（不在 writableFields）→ 只读列，无手柄
  const priorityHtml = renderBoard(
    createTodoSchema({ onSetTodoStatus: () => {} }),
    rows,
    { ...boardView, groupBy: 'priority' },
    { readOnly: false }
  );
  assert.equal(priorityHtml.includes('data-drag-handle'), false, '不可写分组字段 → 只读列无手柄');
  assert.ok(priorityHtml.includes('data-board-column="high"'), '不可写分组仍只读分列');
});

test('153-A3: Board 源码契约 — boardColumnField / boardGroupHint / boardWritable + hooks 与折叠/分批不丢', () => {
  const board = read('src/components/dataview/DataViewBoard.tsx');
  assert.match(board, /boardColumnField\(schema, view\)/);
  assert.match(board, /boardGroupHint\(schema, view\)/);
  assert.match(board, /boardWritable\(schema, view, canMutate\)/);
  assert.match(board, /BOARD_NO_GROUP_FIELD_REASON/);
  assert.match(board, /data-dataview-board-unavailable/);
  assert.match(board, /groupRowsByField\(schema, rows, groupField, \{ keepEmpty: true \}\)/);
  assert.match(board, /writable \? \([\s\S]{0,160}<DragHandle/, '仅 writable 时渲染 DragHandle');
  assert.match(board, /onViewChange\(\{ collapsedColumns:/, '列折叠持久化保留');
  assert.match(board, /updateManualOrderForMove/, '列内排序 manualOrder 保留');
  assert.match(board, /data-board-more=\{col\.value\}/, '每列分批保留');
  assert.match(board, /targetBorder/);
  assert.match(board, /schema\.renderTitleLeading/);
  assert.match(board, /schema\.renderTitleBadges/);
  assert.match(board, /schema\.renderFieldAffix/);
  assert.match(board, /schema\.renderCover/);
  // 不再使用旧的裸回退表达式（统一走 A 线 boardColumnField）
  assert.ok(
    !/view\.groupBy \?\? schema\.boardField/.test(board),
    '分组字段不得再自写 view.groupBy ?? schema.boardField 回退'
  );
});

test('153-B1: Feed / Timeline 不支持分组（残留 groupBy 忽略 + 可见说明）', () => {
  assert.equal(supportsGroupBy(todoSchema, 'feed'), false);
  assert.equal(supportsGroupBy(todoSchema, 'timeline'), false);
  assert.equal(groupByUnsupportedMessage(todoSchema, 'feed'), '动态不支持分组');
  assert.equal(groupByUnsupportedMessage(todoSchema, 'timeline'), '时间线暂不支持分组');

  const feedSrc = read('src/components/dataview/DataViewFeed.tsx');
  const timelineSrc = read('src/components/dataview/DataViewTimeline.tsx');
  for (const src of [feedSrc, timelineSrc]) {
    assert.match(src, /groupByUnsupportedMessage\(schema, 'feed'\)|groupByUnsupportedMessage\(schema, 'timeline'\)/);
    assert.match(src, /data-dataview-group-hint/);
    assert.match(src, /schema\.renderTitleLeading/);
    assert.match(src, /schema\.renderTitleBadges/);
    assert.match(src, /schema\.renderFieldAffix/);
  }
  // 不消费 groupBy：feed/timeline 源码不得用 view.groupBy 做分桶/分组（只用于残留提示判定）
  assert.ok(!/groupRowsByField\([^)]*view\.groupBy/.test(feedSrc));
  assert.ok(!/groupRowsByField\([^)]*view\.groupBy/.test(timelineSrc));

  // Feed 残留 groupBy 提示 + 时间倒序
  const feedView: ViewConfig = { ...buildDefaultViewFor(todoSchema, 'feed'), groupBy: 'status' };
  const feedRows = [
    todoObj('f-old', 'open', '旧动态', '2026-12-01T00:00:00.000Z'),
    todoObj('f-new', 'open', '新动态', '2026-12-29T00:00:00.000Z'),
  ];
  const feedHtml = renderToStaticMarkup(
    createElement(DataViewFeed as never, {
      schema: todoSchema,
      rows: feedRows,
      view: feedView,
      ctx: CTX,
      onOpen: () => {},
    } as never)
  );
  assert.ok(feedHtml.includes('data-dataview-group-hint'), 'Feed 残留 groupBy 显示提示');
  assert.ok(feedHtml.includes('动态不支持分组'), '提示文案含「动态不支持分组」');
  assert.ok(feedHtml.indexOf('f-new') < feedHtml.indexOf('f-old'), 'Feed 保持按时间倒序');
  assert.equal(feedHtml.includes('data-dataview-group-header'), false, 'Feed 不渲染任何分组');
  assert.equal(feedHtml.includes('data-dataview-group-row'), false);

  // Feed 无残留 groupBy 不显示提示
  const feedPlainHtml = renderToStaticMarkup(
    createElement(DataViewFeed as never, {
      schema: todoSchema,
      rows: feedRows,
      view: buildDefaultViewFor(todoSchema, 'feed'),
      ctx: CTX,
      onOpen: () => {},
    } as never)
  );
  assert.equal(feedPlainHtml.includes('data-dataview-group-hint'), false);

  // Timeline 残留 groupBy 提示 + 日期轴列 + 无日期列
  const timelineView: ViewConfig = { ...buildDefaultViewFor(todoSchema, 'timeline'), groupBy: 'status' };
  const timelineRows = [
    todoObj('tl-dated', 'open', '有日期'),
    makeObj(SPEC_URNS.TODO, { title: '无日期', status: 'open' }, { object_id: 'tl-undated' }),
  ];
  const timelineHtml = renderToStaticMarkup(
    createElement(DataViewTimeline as never, {
      schema: todoSchema,
      rows: timelineRows,
      view: timelineView,
      ctx: CTX,
      onOpen: () => {},
    } as never)
  );
  assert.ok(timelineHtml.includes('data-dataview-group-hint'), 'Timeline 残留 groupBy 显示提示');
  assert.ok(timelineHtml.includes('时间线暂不支持分组'), '提示文案含「时间线暂不支持分组」');
  assert.ok(timelineHtml.includes('data-dataview-timeline-scroll'), '时间线横向滚动轴保留');
  assert.ok(timelineHtml.includes('data-timeline-column="__undated__"'), '无日期条目归入「无日期」列');
  assert.ok(timelineHtml.includes('data-timeline-column="2026-12-20"'), '有日期条目按日轴分列');
  assert.equal(timelineHtml.includes('data-drag-handle'), false, '只读时间线不渲染条目手柄');
});

test('153-B2: Timeline 能力保留 — 粒度键 / renderCover / 可写时横向拖拽改日期', () => {
  const timelineSrc = read('src/components/dataview/DataViewTimeline.tsx');
  assert.match(timelineSrc, /TimelineGranularityControl/);
  assert.match(timelineSrc, /groupByTimelineGranularity/);
  assert.match(timelineSrc, /timelineGranularityKey/);
  assert.match(timelineSrc, /schema\.renderCover/);
  assert.match(timelineSrc, /useDataViewDrag\(/);
  assert.match(timelineSrc, /boardDragWritable\(schema, dateKey, canMutate\)/);
  assert.equal(timelineSrc.includes('sticky top-'), false, '时间线不得内联 sticky top 分组头');

  // 目标日期列 key → 新日期值（保留原时间部分；无日期 / unknown 不可落位）
  const next = dateValueForTimelineBucket('2026-12-24', '2026-12-20T09:30:15+08:00');
  assert.equal(next, '2026-12-24T09:30:15+08:00');
  const month = dateValueForTimelineBucket('m2026-02', '2026-01-31T09:00:00+08:00');
  assert.equal(month, '2026-02-28T09:00:00+08:00', '跨月取目标月最后一天（clamp）');
  const year = dateValueForTimelineBucket('y2027', '2026-12-20T09:30:00+08:00');
  assert.equal(year, '2027-12-20T09:30:00+08:00');
  assert.equal(dateValueForTimelineBucket('__undated__', '2026-12-20T09:30:00+08:00'), null);
  assert.equal(dateValueForTimelineBucket('unknown', ''), null);

  // 可写日期字段（模拟注入）：渲染拖拽手柄；不可写（默认 todo schema）无手柄
  const dateWritableSchema: ObjectViewSchema<ShiguangObject> = {
    ...todoSchema,
    writableFields: ['due_at'],
    writeField: () => {},
  };
  const rows = [todoObj('tl-1', 'open', '可改期')];
  const view = buildDefaultViewFor(todoSchema, 'timeline');
  const writableHtml = renderToStaticMarkup(
    createElement(DataViewTimeline as never, {
      schema: dateWritableSchema,
      rows,
      view,
      ctx: CTX,
      onOpen: () => {},
    } as never)
  );
  assert.ok(writableHtml.includes('data-drag-handle'), '日期字段可写时条目渲染拖拽手柄');
  const readonlyHtml = renderToStaticMarkup(
    createElement(DataViewTimeline as never, {
      schema: dateWritableSchema,
      rows,
      view,
      ctx: CTX,
      onOpen: () => {},
      readOnly: true,
    } as never)
  );
  assert.equal(readonlyHtml.includes('data-drag-handle'), false, 'readOnly 时无拖拽手柄');
});

test('153-C: schema hooks 消费（renderTitleLeading / renderTitleBadges / renderFieldAffix / renderCover）', () => {
  const hookedSchema: ObjectViewSchema<ShiguangObject> = {
    ...todoSchema,
    renderTitleLeading: () => createElement('span', { 'data-hook-leading': '1' }, 'L'),
    renderTitleBadges: () => createElement('span', { 'data-hook-badge': '1' }, 'B'),
    renderFieldAffix: (fieldKey) =>
      fieldKey === 'title' ? null : createElement('span', { 'data-hook-affix': 'due' }, 'A'),
    renderCover: () => createElement('span', { 'data-hook-cover': '1' }, 'C'),
  };
  const rows = [todoObj('h1', 'open', '带 hooks')];
  const boardHtml = renderBoard(hookedSchema, rows, buildDefaultViewFor(todoSchema, 'board'));
  assert.ok(boardHtml.includes('data-hook-leading="1"'), 'Board 卡片消费 renderTitleLeading');
  assert.ok(boardHtml.includes('data-hook-badge="1"'), 'Board 卡片消费 renderTitleBadges');
  assert.ok(boardHtml.includes('data-hook-affix="due"'), 'Board 卡片字段消费 renderFieldAffix');
  assert.ok(boardHtml.includes('data-hook-cover="1"'), 'Board 卡片可选消费 renderCover');

  const feedHtml = renderToStaticMarkup(
    createElement(DataViewFeed as never, {
      schema: hookedSchema,
      rows,
      view: buildDefaultViewFor(todoSchema, 'feed'),
      ctx: CTX,
      onOpen: () => {},
    } as never)
  );
  assert.ok(feedHtml.includes('data-hook-leading="1"'), 'Feed 消费 renderTitleLeading');
  assert.ok(feedHtml.includes('data-hook-badge="1"'), 'Feed 消费 renderTitleBadges');
  assert.ok(feedHtml.includes('data-hook-affix="due"'), 'Feed 消费 renderFieldAffix');

  const timelineHtml = renderToStaticMarkup(
    createElement(DataViewTimeline as never, {
      schema: hookedSchema,
      rows,
      view: buildDefaultViewFor(todoSchema, 'timeline'),
      ctx: CTX,
      onOpen: () => {},
    } as never)
  );
  assert.ok(timelineHtml.includes('data-hook-leading="1"'), 'Timeline 消费 renderTitleLeading');
  assert.ok(timelineHtml.includes('data-hook-badge="1"'), 'Timeline 消费 renderTitleBadges');
  assert.ok(timelineHtml.includes('data-hook-cover="1"'), 'Timeline 消费 renderCover');
});
