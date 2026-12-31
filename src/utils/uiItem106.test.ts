import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import {
  columnOrderWithSelection,
  defaultColumnWidths,
  SELECT_COLUMN_ID,
  type ObjectTableColumn,
} from '../components/shared/objectTableModel';
import {
  groupByTimelineGranularity,
  readSavedTimelineGranularity,
  saveTimelineGranularity,
  TIMELINE_GRANULARITIES,
} from './timelineUtils';
import {
  NOTE_TIMELINE_GRANULARITY_STORAGE_KEY,
  NOTE_VIEW_MODES,
  groupNotesByTimeline,
  loadNoteViewMode,
  noteTimelineIso,
  saveNoteViewMode,
  sortNotesByTimeline,
} from './noteViews';

/**
 * Item 106 回归锁定（Owner 反馈 6 / 7）：
 * A. 笔记表格视图去掉左侧行选择键与批量选择条（仅待办 checkbox=完成 语义需要选择键）。
 * B. 笔记新增「流时间线」视图，复用视觉时间线抽出的共享组件 ObjectTimeline。
 * C. 视觉时间线首条卡片被日期分组头遮挡：`sticky top-14` 在内容滚动容器内把分组头下推 56px
 *    → 必须 `sticky top-0`，首条内容顶边不被遮挡，滚动后分组头吸顶在内容区顶边。
 */

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const notesView = read('src/features/note/NotesView.tsx');
const noteSchemaSrc = read('src/features/note/noteSchema.ts');
const dataViewModelSrc = read('src/components/dataview/dataViewModel.ts');
const dataViewSrc = read('src/components/dataview/DataView.tsx');
const dataViewTimelineSrc = read('src/components/dataview/DataViewTimeline.tsx');
const mediaView = read('src/features/media/MediaView.tsx');
const objectTimeline = read('src/components/shared/ObjectTimeline.tsx');
const objectTable = read('src/components/shared/ObjectTable.tsx');
const shell = read('src/components/shared/ObjectPageShell.tsx');
const mediaUtils = read('src/features/media/mediaUtils.ts');
const noteViews = read('src/utils/noteViews.ts');

function makeNote(
  id: string,
  extra: Partial<ShiguangObject> = {},
  payload: Record<string, unknown> = {}
): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.NOTE,
    schema_version: '1.2.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: id, content: '正文', ...payload },
    field_locks: {},
    version_hlc: '0000000000001-00000-item106',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z',
    ...extra,
  };
}

function withWindow<T>(fn: (store: Map<string, string>) => T): T {
  const map = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    },
  };
  try {
    return fn(map);
  } finally {
    delete (globalThis as { window?: unknown }).window;
  }
}

// ── A. 笔记表格去选择键 ────────────────────────────────────────────────────

test('Item 106 A: 笔记表格不再启用 selectable / rowSelection / 批量选择条', () => {
  assert.equal(/\bselectable\b/.test(notesView), false, 'NotesView 不应再出现 selectable');
  assert.equal(notesView.includes('rowSelection'), false, 'NotesView 不应再维护 rowSelection');
  assert.equal(notesView.includes('onSelectionChange'), false, 'NotesView 不应再接线选择回调');
  assert.equal(notesView.includes('selectionResetKey'), false, 'NotesView 不应再传 selectionResetKey');
  assert.equal(notesView.includes('data-table-selection-bar'), false, '笔记不应有批量选择条');
  assert.equal(notesView.includes('selectedNotes'), false, '笔记不应再保存已选列表');
  // Item 135：笔记迁移 v3 DataView（表格统一由 DataViewTable 渲染，无选择列）
  assert.match(notesView, /<ObjectPage/, '笔记使用 v3 通用对象页壳');
  assert.match(notesView, /onOpen=\{onSelect\}/, '整页详情打开方式保持既有（item 84 口径不变）');
  const dvTable = read('src/components/dataview/DataViewTable.tsx');
  assert.ok(!/rowSelection|selectable|data-table-selection-bar/.test(dvTable), 'DataViewTable 无行选择列 / 批量选择条');
  assert.ok(!/data-col-select|sg-todo-check/.test(dvTable), 'DataViewTable 表格左侧无选择键');
});

test('Item 106 A: ObjectTable opt-in 选择默认关闭；其它对象表格均无同类误用', () => {
  assert.match(objectTable, /selectable = false,/, 'ObjectTable 默认不渲染行选择列');
  const columns: ObjectTableColumn[] = [
    { key: '标题', label: '标题', render: () => null },
    { key: '状态', label: '状态', render: () => null },
  ];
  const order: string[] = ['标题', '状态'];
  assert.deepEqual(columnOrderWithSelection(columns, order, false), order, '非 selectable 不插入选择列');
  assert.equal(columnOrderWithSelection(columns, order, true)[0], SELECT_COLUMN_ID);
  const widths = defaultColumnWidths(columns, [], false);
  assert.equal(widths[SELECT_COLUMN_ID], undefined, '非 selectable 无选择列宽度');
  const sum = Object.values(widths).reduce((acc, v) => acc + v, 0);
  assert.ok(Math.abs(sum - 100) < 0.05, `非 selectable 数据列宽恒和 100（实测 ${sum}）`);

  const objectViews = [
    'src/features/TodoView.tsx',
    'src/features/task/TaskView.tsx',
    'src/features/NotesView.tsx',
    'src/features/idea/IdeaView.tsx',
    'src/features/clip/ClipView.tsx',
    'src/features/bill/BillView.tsx',
    'src/features/event/EventView.tsx',
    'src/features/contact/ContactView.tsx',
    'src/features/custom/GenericObjectView.tsx',
  ];
  for (const file of objectViews) {
    assert.equal(
      /\bselectable\b/.test(read(file)),
      false,
      `${file} 不应误用表格行选择键（Item 106 排查结果：只有笔记曾误用，已清理）`
    );
  }
});

// ── B. 笔记流时间线（复用视觉时间线共享组件） ─────────────────────────────

test('Item 106 B: 笔记视图含 timeline 档位且偏好走既有 shiguang_view_<specUrn> 键', () => {
  assert.ok(NOTE_VIEW_MODES.includes('timeline'), 'NOTE_VIEW_MODES 包含 timeline');
  assert.equal(NOTE_VIEW_MODES[0], 'table', '表格仍是默认视图');
  // Item 135：笔记流时间线由 DataView 内置 timeline 视图承载（schema.timelineField 提供默认日期字段）
  assert.match(noteSchemaSrc, /timelineField: 'updated_at'/, '笔记 schema 默认时间线字段 = updated_at');
  assert.match(dataViewModelSrc, /id: 'timeline'/, 'DataView 内置时间线视图');
  assert.match(dataViewModelSrc, /timeline: '时间线'/, '时间线中文标签');
  assert.match(dataViewTimelineSrc, /data-dataview-timeline/, 'DataViewTimeline 提供时间线视图');
  assert.match(notesView, /<ObjectPage/, '笔记页经 ObjectPage 渲染 DataView 六视图');
  withWindow(() => {
    saveNoteViewMode('timeline');
    assert.equal(loadNoteViewMode(), 'timeline', 'timeline 视图偏好可读取');
    saveNoteViewMode('card');
    assert.equal(loadNoteViewMode(), 'card');
  });
  // 视图持久化键与 useObjectView 既有命名惯例一致（同一键）。
  assert.match(noteViews, /VIEW_STORAGE_KEY = 'shiguang_view_urn:shiguang:object:note:1'/);
  assert.match(noteViews, /NOTE_TIMELINE_GRANULARITY_STORAGE_KEY = 'shiguang_note_timeline_granularity'/);
});

test('Item 106 B: 时间线时间口径（last_edited_at → updated_at → created_at）与倒序分桶', () => {
  const edited = makeNote('edited', { updated_at: '2026-01-05T00:00:00.000Z' }, { last_edited_at: '2026-01-09T08:00:00.000Z' });
  const updated = makeNote('updated', { updated_at: '2026-01-03T00:00:00.000Z' });
  const created = makeNote('created', { updated_at: 'bad-date', created_at: '2026-01-02T00:00:00.000Z' });
  assert.equal(noteTimelineIso(edited), '2026-01-09T08:00:00.000Z');
  assert.equal(noteTimelineIso(updated), '2026-01-03T00:00:00.000Z');
  assert.equal(noteTimelineIso(created), '2026-01-02T00:00:00.000Z');

  // 置顶笔记不前置：时间线严格按时间倒序（保证分桶按时间先后）。
  const pinnedOld = makeNote(
    'pinned',
    { updated_at: '2025-12-30T00:00:00.000Z' },
    { pinned_at: '2026-01-08T00:00:00.000Z' }
  );
  const sorted = sortNotesByTimeline([pinnedOld, updated, edited]);
  assert.deepEqual(sorted.map((n) => n.object_id), ['edited', 'updated', 'pinned']);

  const now = new Date('2026-01-09T12:00:00.000Z');
  const byDay = groupNotesByTimeline([pinnedOld, updated, edited], 'day', now);
  assert.equal(byDay.length, 3);
  assert.equal(byDay[0].items[0].object_id, 'edited');
  const byMonth = groupNotesByTimeline([pinnedOld, updated, edited], 'month', now);
  assert.deepEqual(byMonth.map((g) => g.key), ['m2026-01', 'm2025-12']);
  const byYear = groupNotesByTimeline([pinnedOld, updated, edited], 'year', now);
  assert.deepEqual(byYear.map((g) => g.key), ['y2026', 'y2025']);
});

test('Item 106 B: 时间线分组纯函数与粒度偏好共享（视觉 / 笔记同口径）', () => {
  assert.deepEqual(
    TIMELINE_GRANULARITIES.map((g) => `${g.id}:${g.label}`),
    ['year:年', 'month:月', 'day:日']
  );
  const items = [
    { id: 'a', iso: '2026-12-24T10:00:00+08:00' },
    { id: 'b', iso: '2026-12-23T09:00:00+08:00' },
    { id: 'c', iso: '2026-11-01T08:00:00+08:00' },
  ];
  const byMonth = groupByTimelineGranularity(items, 'month', (i) => i.iso, new Date('2026-12-24T12:00:00+08:00'));
  assert.deepEqual(byMonth.map((g) => `${g.key}|${g.label}|${g.items.length}`), [
    'm2026-12|2026年12月|2',
    'm2026-11|2026年11月|1',
  ]);
  const byDay = groupByTimelineGranularity(items, 'day', (i) => i.iso, new Date('2026-12-24T12:00:00+08:00'));
  assert.equal(byDay[0].key, '2026-12-24');
  assert.equal(byDay[0].label, '今天');

  // 视觉粒度偏好键沿用既有 key，逻辑与笔记共用 timelineUtils。
  assert.match(mediaUtils, /MEDIA_TIMELINE_GRANULARITY_STORAGE_KEY = 'shiguang_media_timeline_granularity'/);
  assert.match(mediaUtils, /groupByTimelineGranularity/);
  withWindow(() => {
    assert.equal(readSavedTimelineGranularity(NOTE_TIMELINE_GRANULARITY_STORAGE_KEY), 'day');
    saveTimelineGranularity(NOTE_TIMELINE_GRANULARITY_STORAGE_KEY, 'month');
    assert.equal(readSavedTimelineGranularity(NOTE_TIMELINE_GRANULARITY_STORAGE_KEY), 'month');
    saveTimelineGranularity(NOTE_TIMELINE_GRANULARITY_STORAGE_KEY, 'bogus' as never);
    assert.equal(readSavedTimelineGranularity(NOTE_TIMELINE_GRANULARITY_STORAGE_KEY), 'day', '非法值回退日');
  });
});

// ── C. 首条不被日期分组头遮挡（共享组件 + CSS/DOM 不变量） ────────────────

test('Item 106 B/C（Item 135/137 校准）：视觉与笔记时间线均由 DataView 内置 timeline 承载，共享粒度控件与分桶原语不丢', () => {
  // Item 137：视觉时间线迁入 DataViewTimeline（横向轴 + 图片封面）；共享粒度控件
  // TimelineGranularityControl 与 timelineUtils 分桶逻辑不丢，粒度键沿用 shiguang_media_timeline_granularity。
  const mediaSchema = read('src/features/media/mediaSchema.ts');
  const dvTimeline = read('src/components/dataview/DataViewTimeline.tsx');
  assert.ok(dvTimeline.includes('TimelineGranularityControl'), 'DataView 时间线复用共享粒度控件');
  assert.match(dvTimeline, /groupByTimelineGranularity/, '时间线分桶与笔记同源（timelineUtils）');
  assert.match(dvTimeline, /schema\.renderCover/, '时间线支持封面（视觉图片卡片优先）');
  assert.equal(dvTimeline.includes('sticky top-'), false, 'DataView 时间线不内联 sticky 分组头样式');
  assert.match(dvTimeline, /data-dataview-timeline-scroll/, '时间线横向轴滚动（item 89 横排不劣化）');
  assert.match(mediaSchema, /timelineGranularityKey: MEDIA_TIMELINE_GRANULARITY_STORAGE_KEY/);
  assert.match(mediaSchema, /defaultViewId: 'gallery'/);
  assert.match(mediaView, /createMediaSchema\(/, '视觉页改用 mediaSchema');
  assert.match(mediaView, /<ObjectPage/, '视觉页迁入 v3 通用对象页壳');
  // Item 155：封面改由 createMediaSchema({ blobsById }) 默认封面（含类型/未回看/时长角标）承担
  assert.match(mediaView, /createMediaSchema\(\{ onMarkReviewed, blobsById \}\)/, '视觉画廊封面走 schema 默认封面（blobsById）');
  assert.equal(mediaView.includes('sticky top-'), false, 'MediaView 不得内联 sticky 分组头样式');

  // Item 135：笔记时间线迁入 DataView 内置 timeline（笔记页不再自写 ObjectTimeline / CardView）
  assert.match(notesView, /<ObjectPage/, '笔记使用 v3 通用对象页壳');
  assert.ok(!notesView.includes('ObjectTimeline'), '笔记不再自写时间线组件（由 DataViewTimeline 统一）');
  assert.ok(!/<CardView\b/.test(notesView), '笔记不再自写 CardView（由 DataViewGallery 统一）');
  assert.equal(notesView.includes('sticky top-'), false, '笔记页不得内联 sticky 分组头样式');
  assert.match(dataViewTimelineSrc, /data-dataview-timeline/, 'DataViewTimeline 承载笔记流时间线');
  assert.match(dataViewModelSrc, /id: 'timeline'[\s\S]{0,120}type: 'timeline'/, '内置 timeline 视图落库');
});

test('Item 106 C: 时间线粘性分组头必须在内容滚动容器内 sticky top-0（无 top-14 下推偏移）', () => {
  // 根因：分组头在 [data-object-content]（已位于固定工具条下方）内使用 `top-14`，
  // 吸顶约束把分组头往下推 56px，盖住第一行内容顶边（实测 overlap 48px）。
  assert.equal(objectTimeline.includes('sticky top-14'), false, '不得使用 sticky top-14（会把分组头下推到首行内容上）');
  const headerMatch = objectTimeline.match(/data-timeline-header[\s\S]{0,260}?className="([^"]+)"/);
  assert.ok(headerMatch, 'ObjectTimeline 渲染 data-timeline-header 分组头');
  const headerClass = headerMatch![1];
  assert.match(headerClass, /\bsticky\b/, '分组头 sticky');
  assert.match(headerClass, /\btop-0\b/, '分组头 top-0 对齐滚动容器顶边');
  assert.equal(/\btop-14\b/.test(headerClass), false, '分组头不得带 top-14 偏移');
  assert.match(headerClass, /(^|\s)z-\[5\](\s|$)/, '分组头 z-index 高于内容但低于浮层');
  assert.match(headerClass, /\bmb-2\b/, '分组头与下方首条内容保留间距（首条顶边完整可见）');
  assert.match(headerClass, /bg-canvas\/95/, '滚动时分组头背景遮挡下方内容');

  // 分组头先于内容容器渲染，且内容容器无负向上外边距（不会把首条内容拉到分组头下面）。
  const headerIdx = objectTimeline.indexOf('data-timeline-header');
  const itemsIdx = objectTimeline.indexOf('data-timeline-items');
  assert.ok(headerIdx > 0 && itemsIdx > headerIdx, 'DOM 顺序：分组头在内容之前');
  const itemsMatch = objectTimeline.match(/data-timeline-items[\s\S]{0,260}?className=\{([^}]+)\}/);
  assert.ok(itemsMatch, 'ObjectTimeline 渲染 data-timeline-items 内容容器');
  assert.equal(itemsMatch![1].includes('-mt-'), false, '内容容器不得用负上边距贴近分组头');
  assert.equal(objectTimeline.includes('-mt-'), false, '共享时间线组件不得用负上边距');

  // 滚动容器归属：内容区是唯一滚动容器（sticky 分组头相对它定位）。
  assert.match(shell, /data-object-content className="min-h-0 min-w-0 flex-1 overflow-y-auto pb-1"/);
  // Item 135/137：视觉与笔记均迁入 ObjectPage + DataView（唯一滚动容器 [data-object-content] 在 DataView 内）
  assert.match(mediaView, /<ObjectPage/, '视觉使用 v3 通用对象页壳');
  assert.match(notesView, /<ObjectPage/, '笔记使用 v3 通用对象页壳');
  assert.match(dataViewSrc, /data-object-content/, 'DataView 提供唯一滚动内容区');
  assert.match(dataViewSrc, /overflow-y-auto/, '内容区内部滚动（布局铁律）');
  assert.match(read('src/features/ObjectPage.tsx'), /<DataView/, '对象页由 ObjectPage + DataView 渲染');
});
