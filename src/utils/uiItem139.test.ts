import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SPEC_URNS } from '@shiguang/core';
import {
  boardWritable,
  buildDefaultViewFor,
  ensureBuiltinViews,
  groupableFieldsOf,
  viewTypeAvailability,
} from '../components/dataview/dataViewModel';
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
 * Item 139（v3.0 阶段 3 合并收口 · 135/136/137 三批并入 main）验收回归：
 * A. 共享层可选扩展并集（135 extraViews/legacyViewAliases/boardWritable + 136 headerStrip/只读分组排除/只读提示 +
 *    137 renderCover/defaultViewId/defaultCardSize/timelineGranularityKey）同时生效且向后兼容；
 * B. 全部 10 个对象页（待办/任务/灵感/笔记/账单/日程/联系人/剪藏/视觉/自定义）统一 `<ObjectPage/>` + schema；
 * C. 内联 QuickAdd 引用归零（src/features + App.tsx），旧组件文件保留不物理删除、无对象页引用；
 * D. 三批 CDP 验收证据复用 + item139 验收文档 + 规范记录落库。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const exists = (rel: string) => fs.existsSync(path.join(root, rel));

const ALL_VIEWS = [
  ['src/features/todo/TodoView.tsx', 'src/features/todo/todoSchema.ts', '待办'],
  ['src/features/task/TaskView.tsx', 'src/features/task/taskSchema.ts', '任务'],
  ['src/features/idea/IdeaView.tsx', 'src/features/idea/ideaSchema.ts', '灵感'],
  ['src/features/note/NotesView.tsx', 'src/features/note/noteSchema.ts', '笔记'],
  ['src/features/bill/BillView.tsx', 'src/features/bill/billSchema.ts', '账单'],
  ['src/features/event/EventView.tsx', 'src/features/event/eventSchema.ts', '日程'],
  ['src/features/contact/ContactView.tsx', 'src/features/contact/contactSchema.ts', '联系人'],
  ['src/features/clip/ClipView.tsx', 'src/features/clip/clipSchema.ts', '剪藏'],
  ['src/features/media/MediaView.tsx', 'src/features/media/mediaSchema.ts', '视觉'],
  ['src/features/custom/GenericObjectView.tsx', 'src/features/custom/customSchema.ts', '自定义配方'],
] as const;

test('139-A: 共享层可选扩展并集 — 135 / 136 / 137 三批扩展同时存在且向后兼容', () => {
  // 135：ExtraDataView / legacyViewAliases / boardWritable
  const types = read('src/components/dataview/types.ts');
  assert.match(types, /legacyViewAliases\?: Record<string, string>/);
  assert.match(types, /export interface ExtraDataView<T = ShiguangObject>/);
  // 137：renderCover / defaultViewId / defaultCardSize / timelineGranularityKey
  assert.match(types, /renderCover\?: \(obj: T\) => ReactNode/);
  assert.match(types, /defaultViewId\?: string/);
  assert.match(types, /defaultCardSize\?: 's' \| 'm' \| 'l'/);
  assert.match(types, /timelineGranularityKey\?: string/);
  // 136：ObjectPage.headerStrip + data-object-header-strip 固定摘要条
  const objectPage = read('src/features/ObjectPage.tsx');
  assert.match(objectPage, /headerStrip\?: ReactNode/);
  assert.match(objectPage, /data-object-header-strip/);
  // 135 的 extraViews 与 headerActions / toolbarExtras 共存
  assert.match(objectPage, /extraViews\?: ExtraDataView<T>\[\]/);
  assert.match(objectPage, /headerActions\?: ReactNode/);
  assert.match(objectPage, /toolbarExtras\?: \(api: DataViewFilterApi\) => ReactNode/);
  // 136 + Item 146：只读字段同样可分组（分组能力 ≠ 可写能力）；只读看板提示保留
  const model = read('src/components/dataview/dataViewModel.ts');
  const groupFn = model.slice(model.indexOf('export function groupableFieldsOf'), model.indexOf('export function supportsGroupBy'));
  assert.ok(groupFn.length > 0, 'groupableFieldsOf 实现存在');
  assert.ok(!groupFn.includes('writable !== false'), '分组能力不得看 writable');
  assert.match(model, /boardDragWritable/);
  assert.match(model, /options\.legacyTemplate \? 'm' : schema\.defaultCardSize \?\? 'm'/, '默认画廊吃 defaultCardSize；legacyTemplate 固定 m');
  const toolbar = read('src/components/dataview/DataViewToolbar.tsx');
  assert.match(toolbar, /boardReadOnly = isBoard && groupDisabled/);
  assert.match(toolbar, /该对象无可用状态字段 · 只读看板/);
  assert.match(toolbar, /boardWritable\?: boolean/);
  assert.match(toolbar, /当前看板只读（该对象没有可写的状态字段）/);
  // 135 的 extraViews 与 137 的 renderCover 在视图层并存
  const dataView = read('src/components/dataview/DataView.tsx');
  assert.match(dataView, /extraViews\?: ExtraDataView<T>\[\]/);
  assert.match(dataView, /boardWritable=\{!readOnly && Boolean\(onMutate \?\? schema\.writeField\)\}/);
  const gallery = read('src/components/dataview/DataViewGallery.tsx');
  assert.match(gallery, /schema\.renderCover/, '画廊封面走 renderCover（缺省回退首字）');
  const timeline = read('src/components/dataview/DataViewTimeline.tsx');
  assert.match(timeline, /TimelineGranularityControl/);
  assert.match(timeline, /groupByTimelineGranularity/);
  assert.match(timeline, /schema\.renderCover/);
  // 137 defaultViewId 与 135 legacyViewAliases / extraViewIds 在 useDataViewPrefs 同一读路径兼容
  const prefs = read('src/components/dataview/useDataViewPrefs.ts');
  assert.match(prefs, /function readSavedViewId<T extends ShiguangObject>\(schema: ObjectViewSchema<T>\)/);
  assert.match(prefs, /const fallback = defaultViewIdForSchema\(schema\)/);
  assert.match(prefs, /schema\.legacyViewAliases\?\.\[raw\]/);
  assert.match(prefs, /if \(extraViewIds\.includes\(activeId\)\) return;/);
  assert.match(prefs, /views\.find\(\(v\) => v\.id === defaultViewId\)/);
});

test('139-A2: 并集行为 — 10 个对象 schema 同时满足分组排除 / 默认视图 / 卡片尺寸 / 只读看板口径', () => {
  // 可写对象仍有分组字段（135/待办试点不回归）
  assert.ok(groupableFieldsOf(todoSchema).length > 0, '待办仍有可写分组字段');
  assert.ok(groupableFieldsOf(taskSchema).length > 0, '任务仍有可写分组字段');
  assert.ok(groupableFieldsOf(ideaSchema).length > 0, '灵感仍有可写分组字段');
  // Item 146：只读对象同样可分组（含 boardField），看板视图仍可用且只读分列
  for (const schema of [billSchema, eventSchema, contactSchema]) {
    const keys = groupableFieldsOf(schema).map((f) => f.key);
    assert.ok(keys.length > 0, `${schema.label} 只读对象应可分组`);
    assert.ok(keys.includes(schema.boardField!), `${schema.label} boardField 可分组`);
    assert.equal(boardWritable(schema, null, true), false, `${schema.label} 只读对象不可跨列写回`);
    assert.equal(viewTypeAvailability(schema, 'board').available, true, `${schema.label} 只读看板可用`);
  }
  // 视觉看板按只读枚举字段（media_kind）分列；Item 146：只读枚举同样可分组（分组能力 ≠ 可写）
  assert.equal(mediaSchema.boardField, 'media_kind');
  assert.equal(mediaSchema.fields.find((f) => f.key === 'media_kind')?.writable, false, 'media_kind 只读');
  assert.ok(groupableFieldsOf(mediaSchema).some((f) => f.key === 'media_kind'), '只读枚举可分组');
  assert.equal(viewTypeAvailability(mediaSchema, 'board').available, true, '视觉看板可用');
  // 137 + Item 146：默认视图集（note = list+gallery，media = gallery+s，其余 = table）；画廊卡片尺寸默认 m
  for (const schema of [todoSchema, taskSchema, billSchema, eventSchema, contactSchema, clipSchema]) {
    const views = ensureBuiltinViews(schema, []);
    assert.deepEqual(
      views.map((v) => v.id),
      ['table'],
      `${schema.label} 默认视图集仅 table`
    );
    assert.equal(buildDefaultViewFor(schema, 'gallery').cardSize, 'm', `${schema.label} 默认画廊卡片 m`);
  }
  assert.deepEqual(ensureBuiltinViews(noteSchema, []).map((v) => v.id), ['list', 'gallery'], '笔记默认 list+gallery');
  const mediaViews = ensureBuiltinViews(mediaSchema, []);
  assert.deepEqual(mediaViews.map((v) => v.id), ['gallery'], '视觉默认仅 gallery');
  assert.equal(mediaViews[0]!.cardSize, 's', '视觉画廊默认 S（defaultCardSize 生效）');
  assert.equal(mediaSchema.defaultViewId, 'gallery');
  assert.equal(mediaSchema.timelineGranularityKey, 'shiguang_media_timeline_granularity');
  // 135：笔记 legacyViewAliases 保留（旧 card → gallery），内置同名视图不被别名覆盖
  assert.equal(noteSchema.legacyViewAliases?.card, 'gallery');
  assert.ok(!noteSchema.legacyViewAliases?.table, '不覆盖内置同名视图 id');
  // 137：自定义配方动态 schema 仍可用（含标题 / 兜底字段）
  const custom = buildCustomSchema(
    {
      spec_urn: 'urn:shiguang:object:custom:item139demo:1',
      schema_version: '1.0.0',
      title: '演示',
      description: '演示配方',
      payload_schema: {
        type: 'object',
        properties: {
          title: { type: 'string', title: '标题' },
          status: { type: 'string', enum: ['a', 'b'], title: '状态' },
        },
      },
      actions: [],
      search_index: { title_field: 'title', body_fields: [], facet_fields: [] },
      merge_rules: { title: 'lww' },
    } as unknown as Parameters<typeof buildCustomSchema>[0],
    { specUrn: 'urn:shiguang:object:custom:item139demo:1' }
  );
  assert.equal(custom.specUrn, 'urn:shiguang:object:custom:item139demo:1');
  assert.ok(custom.fields.length > 0);
  assert.ok(custom.fields.every((f) => f.kind !== 'derived'));
});

test('139-B: 全部 10 个对象页统一 ObjectPage + schema（三批并入后无残留）', () => {
  assert.equal(ALL_VIEWS.length, 10);
  for (const [viewFile, schemaFile, label] of ALL_VIEWS) {
    assert.ok(exists(viewFile), `缺少 ${viewFile}`);
    assert.ok(exists(schemaFile), `缺少 ${schemaFile}`);
    const src = read(viewFile);
    const schemaSrc = read(schemaFile);
    assert.match(src, /<ObjectPage/, `${label}使用 v3 通用对象页壳`);
    assert.match(src, /schema=\{/, `${label}向 ObjectPage 传递 schema`);
    assert.match(schemaSrc, /ObjectViewSchema/, `${schemaFile} 提供对象 schema`);
    for (const banned of [
      'AppFlowyView',
      'TableConfigControl',
      '<ObjectPageShell',
      '<ObjectTable',
      'ObjectQuickAdd',
      'TableSidePanel',
      'data-table-side-toggle',
      'rowGroup',
    ]) {
      assert.ok(!src.includes(banned), `${label}页不应再引用旧实现 ${banned}`);
    }
  }
  // 兼容 re-export shim 保持 App.tsx import 路径不变
  assert.match(read('src/features/TodoView.tsx'), /export \{ TodoView, type TodoViewProps \} from '\.\/todo\/TodoView'/);
  assert.match(read('src/features/NotesView.tsx'), /export \{ NotesView, type NotesViewProps \} from '\.\/note\/NotesView'/);
  const app = read('src/App.tsx');
  assert.match(app, /import \{ NotesView \} from '\.\/features\/NotesView'/);
  assert.match(app, /import \{ TodoView \} from '\.\/features\/TodoView'/);
  assert.match(app, /import TaskView from '\.\/features\/task\/TaskView'/);
  assert.match(app, /import BillView from '\.\/features\/bill\/BillView'/);
  assert.match(app, /import EventView from '\.\/features\/event\/EventView'/);
  assert.match(app, /import ContactView from '\.\/features\/contact\/ContactView'/);
  assert.match(app, /import ClipView from '\.\/features\/clip\/ClipView'/);
  assert.match(app, /import MediaView from '\.\/features\/media\/MediaView'/);
  assert.match(app, /import GenericObjectView from '\.\/features\/custom\/GenericObjectView'/);
  assert.match(app, /import IdeaView from '\.\/features\/idea\/IdeaView'/);
  // 10 个对象 schema 绑定既有 specUrn（自定义由 custom_specs 动态生成）
  for (const [name, schema] of [
    ['todo', todoSchema],
    ['task', taskSchema],
    ['idea', ideaSchema],
    ['note', noteSchema],
    ['bill', billSchema],
    ['event', eventSchema],
    ['contact', contactSchema],
    ['clip', clipSchema],
    ['media', mediaSchema],
  ] as const) {
    assert.match(schema.specUrn, /^urn:shiguang:object:/, `${name} schema 绑定 specUrn`);
  }
  assert.equal(todoSchema.specUrn, SPEC_URNS.TODO);
  assert.equal(mediaSchema.specUrn, SPEC_URNS.MEDIA);
});

test('139-C: 内联 QuickAdd 引用归零（src/features + App.tsx），旧文件保留不物理删除且无对象页引用', () => {
  const walk = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) out.push(...walk(rel));
      else out.push(rel);
    }
    return out;
  };
  const scanFiles = [...walk('src/features'), 'src/App.tsx'].filter((f) => /\.(ts|tsx)$/.test(f));
  const hits: string[] = [];
  for (const file of scanFiles) {
    const src = read(file);
    if (/ObjectQuickAdd|TodoQuickAdd|QuickAddShell/.test(src)) hits.push(file);
  }
  assert.deepEqual(hits, [], `以下文件仍引用内联 QuickAdd：${hits.join(', ')}`);
  // 待办页同样不再渲染内联输入
  assert.ok(!read('src/features/todo/TodoView.tsx').includes('QuickAdd'));
  // 旧组件文件保留（留给收尾 item 物理清理）
  for (const legacy of [
    'src/components/shared/ObjectTable.tsx',
    'src/components/shared/ObjectPageShell.tsx',
    'src/components/shared/Board.tsx',
    'src/components/shared/CardView.tsx',
    'src/components/shared/ObjectQuickAdd.tsx',
    'src/components/shared/QuickAddShell.tsx',
    'src/components/shared/ListTools.tsx',
    'src/components/shared/TableConfigControl.tsx',
    'src/components/todo/TodoQuickAdd.tsx',
    'src/features/views/AppFlowyViewContent.tsx',
    'src/features/views/AppFlowyViewControls.tsx',
    'src/features/views/useAppFlowyViews.ts',
  ]) {
    assert.ok(exists(legacy), `${legacy} 旧文件保留（留给收尾 item）`);
  }
  // 对象页实现文件不再引用旧 AppFlowy 视图（旧文件自身除外）
  for (const [viewFile, , label] of ALL_VIEWS) {
    assert.ok(!read(viewFile).includes('AppFlowyView'), `${label}页不再引用 AppFlowyView`);
  }
  // App 仍只传可选 onQuickCreate（向后兼容 props；页面不再渲染内联输入）
  assert.ok((read('src/App.tsx').match(/onQuickCreate=\{quickCreateForType\}/g) ?? []).length >= 9);
});

test('139-D: 三批 CDP 验收证据复用 + item139 验收文档 + 规范记录落库', () => {
  // 三批实测 metrics 随合并保留（ui-item135/136/137-shot），并复用到 ui-item139-shots
  for (const item of ['134', '135', '136', '137']) {
    const metricsPath = `docs/design/ui-item139-shots/run-${item}/metrics.json`;
    assert.ok(exists(metricsPath), `缺少 ${metricsPath}`);
    const m = JSON.parse(read(metricsPath)) as {
      checks: Record<string, boolean>;
      failedChecks: string[];
      shots: Array<{ name: string }>;
    };
    assert.deepEqual(m.failedChecks, [], `run-${item} metrics 存在未通过项`);
    const failed = Object.entries(m.checks).filter(([, v]) => !v).map(([k]) => k);
    assert.deepEqual(failed, [], `run-${item} checks 未通过：${failed.join(', ')}`);
    assert.ok(m.shots.length > 0, `run-${item} 截图清单为空`);
    for (const shot of m.shots) {
      assert.ok(exists(`docs/design/ui-item139-shots/run-${item}/${shot.name}.png`), `缺少截图 run-${item}/${shot.name}.png`);
    }
  }
  const summary = JSON.parse(read('docs/design/ui-item139-shots/metrics.json')) as {
    checksPassed: number;
    failedChecks: string[];
    runs: Record<string, { checks: number; shots: number }>;
  };
  assert.deepEqual(summary.failedChecks, []);
  assert.ok(summary.checksPassed >= 195, `三批 CDP 合计校验数（${summary.checksPassed}）偏少`);
  assert.equal(Object.keys(summary.runs).length, 4);
  // 验收文档
  const acceptance = read('docs/design/ui-item139-acceptance.md');
  for (const token of [
    'Item 139',
    'lucas4ai/v3-phase3b',
    'lucas4ai/v3-phase3c',
    '共享层',
    'headerStrip',
    'renderCover',
    'legacyViewAliases',
    'verify-item134-cdp',
    'verify-item137-cdp',
    'pnpm check',
    '遗留',
  ]) {
    assert.ok(acceptance.includes(token), `ui-item139-acceptance.md 缺少 ${token}`);
  }
  // 规范记录：design.md 阶段 3 收口记录 + architecture-v3 阶段表与并集清单
  const design = read('docs/design/design.md');
  assert.match(design, /### 24\.14 Item 139 落地记录/);
  assert.match(design, /阶段 3 全部对象接入完成/);
  const arch = read('docs/design/architecture-v3.md');
  assert.match(arch, /3A ✅ 已完成/);
  assert.match(arch, /3B ✅ 已完成/);
  assert.match(arch, /3C ✅ 已完成/);
  assert.match(arch, /3 阶段合并收口（Item 139）/);
  assert.match(arch, /共享层最终接口并集/);
});
