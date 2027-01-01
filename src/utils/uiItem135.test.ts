import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import { createTaskSchema, taskSchema, TASK_FIELDS } from '../features/task/taskSchema';
import { createIdeaSchema, ideaSchema, IDEA_FIELDS } from '../features/idea/ideaSchema';
import { noteSchema, NOTE_FIELDS } from '../features/note/noteSchema';
import {
  buildDefaultViewFor,
  buildFilterFields,
  dataFieldsOf,
  displayOf,
  ensureBuiltinViews,
  groupRowsByField,
  readLegacyViewSeed,
  sanitizeViewForSchema,
} from '../components/dataview/dataViewModel';
import { fieldDisplay, type FieldDef } from './fieldDisplay';

/**
 * Item 135（v3.0 阶段 3A · 任务 / 灵感 / 笔记对象接入）验收回归：
 * A. 三个对象 schema（字段 / 中文选项 / boardField / timelineField / feedField / writeField / 派生不进数据列）；
 * B. 六视图数据渲染统一走 fieldDisplay（零 raw 枚举 / ISO / [object Object]）；
 * C. 三个对象页瘦身为 schema + <ObjectPage/>（无内联 QuickAdd / 旧 AppFlowy / 旧配置控件 / 旧 ObjectTable）；
 * D. 灵感图谱 `graph` 例外（懒加载 + extraViews 扩展 + 移动端降级）；
 * E. 视图持久化与旧偏好迁移（data_views_v2 / 短名 columns·board / appflowy_views_v1 / 旧视图 id 别名）；
 * F. 共享层向后兼容（DataView / ObjectPage / Tabs / Toolbar 可选 props）；笔记只读看板提示；
 * G. 验收文档 + 截图 + metrics 全绿 + 零新依赖。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const exists = (rel: string) => fs.existsSync(path.join(root, rel));

function makeObj(
  id: string,
  specUrn: string,
  payload: Record<string, unknown>,
  extra: Partial<ShiguangObject> = {}
): ShiguangObject {
  return {
    object_id: id,
    spec_urn: specUrn,
    schema_version: '1.2.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000000001-00000-item135',
    created_at: '2026-12-20T02:00:00.000Z',
    updated_at: '2026-12-31T02:00:00.000Z',
    ...extra,
  };
}

// ── A. schema 契约 ────────────────────────────────────────────────────────

test('135-A: taskSchema — 字段 / 中文选项 / 看板·时间线·动态字段 / writeField → onSetState', async () => {
  assert.equal(taskSchema.specUrn, SPEC_URNS.TASK);
  assert.equal(taskSchema.label, '任务');
  assert.equal(taskSchema.boardField, 'status');
  assert.equal(taskSchema.timelineField, 'updated_at');
  assert.equal(taskSchema.feedField, 'updated_at');
  assert.equal(taskSchema.writeField, undefined, '缺省无写入口 = 只读');
  const keys = TASK_FIELDS.map((f) => f.key);
  for (const key of ['title', 'status', 'permission_scope', 'artifacts', 'logs', 'content', 'updated_at']) {
    assert.ok(keys.includes(key), `taskSchema 缺少字段 ${key}`);
  }
  const status = TASK_FIELDS.find((f) => f.key === 'status')!;
  assert.equal(status.kind, 'status');
  assert.equal(status.writable, true);
  for (const label of ['排队中', '待授权', '执行中', '已完成', '失败']) {
    assert.ok(status.options?.some((o) => o.label === label), `任务状态缺少中文标签 ${label}`);
  }
  const permission = TASK_FIELDS.find((f) => f.key === 'permission_scope')!;
  for (const label of ['本地读取', '本地写入', '网络请求', '受控执行']) {
    assert.ok(permission.options?.some((o) => o.label === label), `权限缺少中文标签 ${label}`);
  }
  // 产物 / 日志派生计数：0 → null（占位 —），非 0 → 数字
  const withMeta = makeObj('t1', SPEC_URNS.TASK, {
    title: '跑一次任务',
    status: 'running',
    permission_scope: 'network',
    artifacts: [{ name: 'out.md', kind: 'file' }],
    logs: ['line1', 'line2'],
    content: '执行目标正文',
  });
  const emptyMeta = makeObj('t2', SPEC_URNS.TASK, { title: '空任务', status: 'queued' });
  assert.equal(displayOf(taskSchema, TASK_FIELDS.find((f) => f.key === 'artifacts')!, withMeta).text, '1');
  assert.equal(displayOf(taskSchema, TASK_FIELDS.find((f) => f.key === 'logs')!, withMeta).text, '2');
  assert.equal(displayOf(taskSchema, TASK_FIELDS.find((f) => f.key === 'artifacts')!, emptyMeta).isPlaceholder, true);

  const calls: Array<[string, string]> = [];
  const schema = createTaskSchema({ onSetState: (obj, next) => void calls.push([obj.object_id, next]) });
  assert.ok(schema.writeField);
  await schema.writeField!(withMeta, 'status', 'completed');
  await schema.writeField!(withMeta, 'permission_scope', 'exec');
  assert.deepEqual(calls, [['t1', 'completed']]);
  // 未知状态归一化 → queued（不写非法值）
  await schema.writeField!(withMeta, 'status', 'bogus');
  assert.deepEqual(calls[1], ['t1', 'queued']);
});

test('135-A: ideaSchema — 字段 / 中文成熟度 / 看板·时间线·动态字段 / writeField → onSetMaturity', async () => {
  assert.equal(ideaSchema.specUrn, SPEC_URNS.IDEA);
  assert.equal(ideaSchema.boardField, 'status');
  assert.equal(ideaSchema.timelineField, 'created_at');
  assert.equal(ideaSchema.feedField, 'updated_at');
  assert.equal(ideaSchema.writeField, undefined);
  const status = IDEA_FIELDS.find((f) => f.key === 'status')!;
  assert.equal(status.kind, 'status');
  assert.equal(status.writable, true);
  for (const label of ['火花', '孵化中', '可立项', '已归档']) {
    assert.ok(status.options?.some((o) => o.label === label), `灵感成熟度缺少中文标签 ${label}`);
  }
  for (const key of ['title', 'status', 'content', 'trigger_context', 'tags', 'updated_at']) {
    assert.ok(IDEA_FIELDS.some((f) => f.key === key), `ideaSchema 缺少字段 ${key}`);
  }
  const calls: string[] = [];
  const schema = createIdeaSchema({ onSetMaturity: (_obj, next) => void calls.push(next) });
  await schema.writeField!(makeObj('i1', SPEC_URNS.IDEA, { title: '念头', status: 'spark' }), 'status', 'growing');
  await schema.writeField!(makeObj('i1', SPEC_URNS.IDEA, { title: '念头' }), 'content', 'x');
  assert.deepEqual(calls, ['growing']);
});

test('135-A: noteSchema — 字段 / 中文状态 / 只读看板（无 writeField）/ 旧 card 视图别名', async () => {
  assert.equal(noteSchema.specUrn, SPEC_URNS.NOTE);
  assert.equal(noteSchema.boardField, 'status');
  assert.equal(noteSchema.timelineField, 'updated_at');
  assert.equal(noteSchema.feedField, 'updated_at');
  assert.equal(noteSchema.writeField, undefined, '笔记列表页无字段写回回调 → 只读看板');
  assert.deepEqual(noteSchema.legacyViewAliases, { card: 'gallery' });
  const status = NOTE_FIELDS.find((f) => f.key === 'status')!;
  assert.equal(status.kind, 'status');
  assert.ok(!status.writable, '笔记状态列不声明可写（只读看板）');
  for (const label of ['草稿', '撰写中', '已定稿', '已归档', '已发布']) {
    assert.ok(status.options?.some((o) => o.label === label), `笔记状态缺少中文标签 ${label}`);
  }
  for (const key of ['title', 'status', 'category', 'summary', 'tags', 'word_count', 'updated_at']) {
    assert.ok(NOTE_FIELDS.some((f) => f.key === key), `noteSchema 缺少字段 ${key}`);
  }
  // 派生字段不进数据列（所有 schema）
  for (const [name, schema] of [
    ['task', taskSchema],
    ['idea', ideaSchema],
    ['note', noteSchema],
  ] as const) {
    const dataFields = dataFieldsOf(schema);
    assert.ok(dataFields.every((f) => f.kind !== 'derived' && !f.derived), `${name} 数据字段不得混入派生项`);
    assert.ok(
      (schema.filterOnlyFields ?? []).every((f) => !dataFields.some((d) => d.key === f.key)),
      `${name} 派生筛选项不得重复进数据字段`
    );
  }
});

// ── B. fieldDisplay 唯一出口 — 零 raw 值 ──────────────────────────────────

test('135-B: 三个 schema 全字段走 fieldDisplay — 零英文枚举 / ISO / [object Object]', () => {
  const task = makeObj(
    'v135_task_running',
    SPEC_URNS.TASK,
    {
      title: '接入任务 DataView',
      status: 'awaiting_approval',
      permission_scope: 'local_write',
      artifacts: [{ name: 'a.md', kind: 'file' }, { name: 'b.json', kind: 'file' }],
      logs: ['done step'],
      content: '把任务页迁到统一对象页壳',
      summary: '摘要内容',
    },
    { tags: ['接入', '任务'], created_at: '2026-12-21T03:04:05.000Z' }
  );
  const idea = makeObj(
    'v135_idea_growing',
    SPEC_URNS.IDEA,
    {
      title: '一个念头',
      status: 'growing',
      content: '灵感正文内容',
      trigger_context: '路上',
      next_question: '值不值得做',
    },
    { tags: ['想法'], created_at: '2026-12-22T03:04:05.000Z' }
  );
  const note = makeObj(
    'v135_note_writing',
    SPEC_URNS.NOTE,
    {
      title: '一篇笔记',
      status: 'writing',
      category: '研究',
      content: '**正文** Markdown 内容',
      word_count: 1234,
      last_edited_at: '2026-12-30T03:04:05.000Z',
    },
    { tags: ['笔记', '研究'] }
  );
  const rawPatterns = [
    /\[object Object\]/,
    /\b20\d\d-\d\d-\d\dT\d\d:\d\d/,
    /\bqueued\b/,
    /\bawaiting_approval\b/,
    /\brunning\b/,
    /\bcompleted\b/,
    /\bfailed\b/,
    /\blocal_read\b/,
    /\blocal_write\b/,
    /\bnetwork\b/,
    /\bexec\b/,
    /\bspark\b/,
    /\bgrowing\b/,
    /\bready\b/,
    /\barchived\b/,
    /\bdraft\b/,
    /\bwriting\b/,
    /\bdone\b/,
  ];
  for (const [name, schema, obj] of [
    ['task', taskSchema, task],
    ['idea', ideaSchema, idea],
    ['note', noteSchema, note],
  ] as const) {
    for (const def of dataFieldsOf(schema)) {
      const disp = displayOf(schema, def, obj);
      for (const re of rawPatterns) {
        assert.ok(!re.test(disp.text), `${name}.${def.key} 输出 raw 值：${disp.text}`);
      }
      for (const chip of disp.chips ?? []) {
        for (const re of rawPatterns) {
          assert.ok(!re.test(chip.label), `${name}.${def.key} chip 输出 raw 值：${chip.label}`);
        }
      }
    }
  }
  // 中文标签直出
  assert.equal(displayOf(taskSchema, TASK_FIELDS.find((f) => f.key === 'status')!, task).text, '待授权');
  assert.equal(displayOf(taskSchema, TASK_FIELDS.find((f) => f.key === 'permission_scope')!, task).text, '本地写入');
  assert.equal(displayOf(ideaSchema, IDEA_FIELDS.find((f) => f.key === 'status')!, idea).text, '孵化中');
  assert.equal(displayOf(noteSchema, NOTE_FIELDS.find((f) => f.key === 'status')!, note).text, '撰写中');
  assert.ok(/1\.?234|1,234/.test(displayOf(noteSchema, NOTE_FIELDS.find((f) => f.key === 'word_count')!, note).text));
  // 看板分组列标签中文（task / idea / note）
  const taskBuckets = groupRowsByField(
    taskSchema,
    [task, makeObj('t2', SPEC_URNS.TASK, { title: 'q', status: 'queued' })],
    'status'
  );
  assert.deepEqual(
    taskBuckets.map((b) => b.label),
    ['排队中', '待授权', '执行中', '已完成', '失败']
  );
  const ideaBuckets = groupRowsByField(ideaSchema, [idea], 'status');
  assert.deepEqual(
    ideaBuckets.map((b) => b.label),
    ['火花', '孵化中', '可立项', '已归档']
  );
  const noteBuckets = groupRowsByField(noteSchema, [note], 'status');
  assert.deepEqual(
    noteBuckets.map((b) => b.label),
    ['草稿', '撰写中', '已定稿', '已归档', '已发布']
  );
  // 筛选字段模型（派生 / 枚举中文）
  const taskFilters = buildFilterFields(taskSchema, [task]);
  const statusFilter = taskFilters.find((f) => f.key === 'status')!;
  assert.equal(statusFilter.type, 'enum');
  assert.ok(statusFilter.options.some((o) => o.label === '待授权'));
  // 未知枚举 → 未设置（不显示 raw value）
  const unknown = fieldDisplay(
    TASK_FIELDS.find((f) => f.key === 'status')! as unknown as FieldDef<unknown>,
    'weird_value'
  );
  assert.equal(unknown.text, '未设置');
});

// ── C. 三个对象页瘦身 ─────────────────────────────────────────────────────

test('135-C: TaskView / IdeaView / NotesView 薄壳 — schema + ObjectPage，无内联输入 / 旧 AppFlowy / 旧控件', () => {
  const taskView = read('src/features/task/TaskView.tsx');
  const ideaView = read('src/features/idea/IdeaView.tsx');
  const notesImpl = read('src/features/note/NotesView.tsx');
  const notesWrapper = read('src/features/NotesView.tsx');
  for (const [name, src] of [
    ['TaskView', taskView],
    ['IdeaView', ideaView],
    ['NotesView', notesImpl],
  ] as const) {
    assert.match(src, /<ObjectPage/, `${name} 使用 ObjectPage`);
    assert.ok(!/<ObjectQuickAdd/.test(src), `${name} 不再渲染 ObjectQuickAdd`);
    assert.ok(!/from '[^']*QuickAdd/.test(src), `${name} 不再引用 QuickAddShell`);
    assert.ok(!/<AppFlowyView/.test(src), `${name} 不再引用旧 AppFlowy 六视图`);
    assert.ok(!/<TableConfigControl/.test(src), `${name} 不再引用旧 TableConfigControl`);
    assert.ok(!/<ObjectTable\b/.test(src), `${name} 不再直接渲染旧 ObjectTable`);
    assert.ok(!src.includes('useObjectFilters'), `${name} 不再自写筛选状态`);
  }
  // 任务：schema + 既有详情 / 快捷筛选 / 回调
  assert.match(taskView, /createTaskSchema\(\{ onSetState \}\)/);
  assert.match(taskView, /<TaskQuickFilters/);
  assert.match(taskView, /toolbarExtras=\{toolbarExtras\}/);
  assert.match(taskView, /import '\.\/scopeHandler'/);
  assert.match(taskView, /<TaskDetailView/);
  assert.match(taskView, /onCreate=\{onCreate \? \(\) => onCreate\(\) : undefined\}/);
  assert.match(taskView, /createLabel="新建任务"/);
  assert.ok(!taskView.includes('TaskBoard'), '任务看板退役（由 DataViewBoard 接管）');
  // 灵感：schema + 既有详情 / 图谱例外
  assert.match(ideaView, /createIdeaSchema\(\{ onSetMaturity \}\)/);
  assert.match(ideaView, /<IdeaDetailView/);
  assert.match(ideaView, /registerIdeaScopeHandlers/);
  assert.match(ideaView, /extraViews=\{extraViews\}/);
  assert.match(ideaView, /lazy\(/);
  assert.match(ideaView, /id: 'graph'/);
  assert.match(ideaView, /label: '图谱'/);
  assert.match(ideaView, /data-idea-graph-mobile-fallback/);
  assert.ok(!ideaView.includes('<Board'), '旧 Board 不再引用');
  assert.ok(!ideaView.includes('IdeaBoardCard'), '旧看板卡片不再引用');
  // 笔记：schema + 兼容 wrapper + 无卡片/时间线旧实现
  assert.match(notesImpl, /noteSchema/);
  assert.match(notesImpl, /createLabel="新建笔记"/);
  assert.ok(!/<CardView\b/.test(notesImpl), '旧 CardView 退役（由 DataViewGallery 接管）');
  assert.ok(!notesImpl.includes('ObjectTimeline'), '旧时间线组件由 DataViewTimeline 接管');
  assert.ok(!/<ObjectTable/.test(notesImpl), '旧 ObjectTable 不再引用');
  assert.match(notesWrapper, /export \{ NotesView, type NotesViewProps \} from '\.\/note\/NotesView'/);
  const app = read('src/App.tsx');
  assert.match(app, /import \{ NotesView \} from '\.\/features\/NotesView'/);
  assert.match(app, /import TaskView from '\.\/features\/task\/TaskView'/);
  assert.match(app, /import IdeaView from '\.\/features\/idea\/IdeaView'/);
  // 任务快捷筛选条：状态 chips + 权限下拉 + 条件 chips + 清空
  const taskQuick = read('src/features/task/TaskQuickFilters.tsx');
  assert.match(taskQuick, /data-task-quick-filters/);
  assert.match(taskQuick, /data-task-quick-status=\{option\.value\}/);
  assert.match(taskQuick, /name="task-permission-quick"/);
  assert.match(taskQuick, /api\.setQuickEq\('permission_scope'/);
  assert.match(taskQuick, /buildFilterGroup\(api\.combinator/);
  assert.match(taskQuick, /data-task-filter-clear/);
});

// ── D. 共享层可选扩展（向后兼容） ─────────────────────────────────────────

test('135-D: DataView extraViews / legacyViewAliases / 只读看板提示 均为可选扩展，不破坏待办试点', () => {
  const types = read('src/components/dataview/types.ts');
  assert.match(types, /legacyViewAliases\?: Record<string, string>/);
  assert.match(types, /export interface ExtraDataView<T = ShiguangObject>/);
  const dataView = read('src/components/dataview/DataView.tsx');
  assert.match(dataView, /extraViews\?: ExtraDataView<T>\[\]/);
  assert.match(dataView, /extraViews=\{extraList\}/);
  assert.match(dataView, /activeExtra\.render\(\{ rows: sorted \}\)/);
  assert.match(dataView, /useDataViewPrefs\(schema, extraIds\)/);
  // 向后兼容：既有断言锚点保持（data-dataview-view 仍为内置 type；id 另用 data-dataview-view-id）
  assert.match(dataView, /data-dataview-view=\{view\.type\}/);
  assert.match(dataView, /data-dataview-view-id=\{activeExtra \? activeExtra\.id : view\.id\}/);
  assert.match(dataView, /boardWritable=\{!readOnly && Boolean\(onMutate \?\? schema\.writeField\)\}/);
  const objectPage = read('src/features/ObjectPage.tsx');
  assert.match(objectPage, /extraViews\?: ExtraDataView<T>\[\]/);
  assert.match(objectPage, /extraViews=\{extraViews\}/);
  const prefs = read('src/components/dataview/useDataViewPrefs.ts');
  assert.match(prefs, /extraViewIds: readonly string\[\] = EMPTY_EXTRA_VIEW_IDS/);
  assert.match(prefs, /if \(extraViewIds\.includes\(activeId\)\) return;/);
  assert.match(prefs, /schema\.legacyViewAliases\?\.\[raw\]/);
  assert.match(prefs, /!isBuiltinViewId\(raw\)/, '旧别名不得覆盖内置同名视图 id');
  const tabs = read('src/components/dataview/DataViewTabs.tsx');
  assert.match(tabs, /extraViews\?: ReadonlyArray<Pick<ExtraDataView<T>, 'id' \| 'label' \| 'icon'>>/);
  assert.match(tabs, /data-extra-view="true"/);
  assert.match(tabs, /onKeyDown=\{\(event\) => handleTabKeyDown\(event, views\.length \+ extraIndex\)\}/);
  const toolbar = read('src/components/dataview/DataViewToolbar.tsx');
  assert.match(toolbar, /boardWritable\?: boolean/);
  assert.match(toolbar, /当前看板只读（该对象没有可写的状态字段）/);
});

// ── E. 持久化 / 旧偏好迁移 ────────────────────────────────────────────────

test('135-E: 视图默认值 / 旧列与看板偏好种子（短名 task·idea·note）/ 清洗 / 别名映射', () => {
  const expectedDefaults: Record<string, string[]> = {
    task: ['table'],
    idea: ['table'],
    note: ['list', 'gallery'],
  };
  for (const [name, schema] of [
    ['task', taskSchema],
    ['idea', ideaSchema],
    ['note', noteSchema],
  ] as const) {
    const views = ensureBuiltinViews(schema, []);
    // Item 146 §24.3.1：只 seed 默认视图集（task/idea = table，note = list+gallery）
    assert.deepEqual(views.map((v) => v.id), expectedDefaults[name], `${name} 默认视图集`);
    // 非默认 6 类型仅由「+ 新增视图」创建：默认配置由同一 builder 生成
    assert.equal(buildDefaultViewFor(schema, 'board').groupBy, schema.boardField, `${name} board 默认分组`);
    assert.equal(buildDefaultViewFor(schema, 'timeline').dateField, schema.timelineField, `${name} timeline 默认日期字段`);
    assert.equal(buildDefaultViewFor(schema, 'feed').dateField, schema.feedField, `${name} feed 默认时间字段`);
    // 派生字段剔除
    const dirty = sanitizeViewForSchema(schema, {
      ...views[0]!,
      fields: { order: ['title', 'overdue', 'ghost'], hidden: ['overdue', 'tags'], widths: { ghost: 120, title: 260 } },
    });
    assert.ok(!dirty.fields.order.includes('overdue') && !dirty.fields.order.includes('ghost'));
    assert.ok(!dirty.fields.hidden.includes('overdue'));
    assert.equal(dirty.fields.widths.ghost, undefined);
  }
  // 旧列偏好短名种子（shiguang_columns_task / idea / note）
  const store = (map: Record<string, string>) => ({
    getItem: (key: string) => map[key] ?? null,
  });
  const taskSeed = readLegacyViewSeed(SPEC_URNS.TASK, store({
    shiguang_columns_task: JSON.stringify({ order: ['title', 'permission_scope', 'artifacts'], hidden: ['logs'] }),
    shiguang_board_task: JSON.stringify({ collapsedColumns: ['completed'] }),
  }));
  assert.deepEqual(taskSeed.columnsOrder, ['title', 'permission_scope', 'artifacts']);
  assert.deepEqual(taskSeed.columnsHidden, ['logs']);
  assert.deepEqual(taskSeed.boardCollapsed, ['completed']);
  const ideaSeed = readLegacyViewSeed(SPEC_URNS.IDEA, store({
    shiguang_columns_idea: JSON.stringify({ order: ['title', 'content', 'status'] }),
  }));
  assert.deepEqual(ideaSeed.columnsOrder, ['title', 'content', 'status']);
  const noteSeed = readLegacyViewSeed(SPEC_URNS.NOTE, store({
    shiguang_columns_note: JSON.stringify({ order: ['title', 'summary', 'word_count'], hidden: ['tags'] }),
  }));
  assert.deepEqual(noteSeed.columnsOrder, ['title', 'summary', 'word_count']);
  assert.deepEqual(noteSeed.columnsHidden, ['tags']);
  // 种子并入默认 table 视图（任务默认集 = table）
  const taskViews = ensureBuiltinViews(taskSchema, [], taskSeed);
  assert.deepEqual(taskViews.map((v) => v.id), ['table']);
  assert.deepEqual(taskViews[0]!.fields.order.slice(0, 3), ['title', 'permission_scope', 'artifacts']);
  assert.deepEqual(taskViews[0]!.fields.hidden, ['logs']);
  // 旧 shiguang_board_ 种子只在 board 视图存在时生效（旧数据迁移保留旧 board → collapsedColumns 保留）
  assert.deepEqual(buildDefaultViewFor(taskSchema, 'board', taskSeed).collapsedColumns, ['completed']);
  const oldBoard = buildDefaultViewFor(taskSchema, 'board', taskSeed);
  const migrated = ensureBuiltinViews(taskSchema, [oldBoard], taskSeed);
  assert.deepEqual(migrated.map((v) => v.id), ['board'], '改过的旧 board 作为可删迁移视图保留');
  assert.deepEqual(migrated[0]!.collapsedColumns, ['completed']);
});

// ── F. 文档 / 实测证据 / 零新依赖 ─────────────────────────────────────────

test('135-G: 验收文档 + 截图 + metrics 全绿 + 零新依赖', () => {
  assert.ok(exists('docs/design/ui-item135-acceptance.md'), '缺少验收报告 docs/design/ui-item135-acceptance.md');
  assert.ok(exists('scripts/verify-item135-cdp.mjs'), '缺少 CDP 验收脚本 scripts/verify-item135-cdp.mjs');
  const acceptance = read('docs/design/ui-item135-acceptance.md');
  for (const section of ['任务', '灵感', '笔记', 'taskSchema', 'ideaSchema', 'noteSchema']) {
    assert.ok(acceptance.includes(section), `验收报告缺少 ${section} 段落`);
  }
  const metricsPath = 'docs/design/ui-item135-shots/metrics.json';
  assert.ok(exists(metricsPath), '缺少 docs/design/ui-item135-shots/metrics.json');
  const metrics = JSON.parse(read(metricsPath)) as {
    checks: Record<string, boolean>;
    failedChecks: string[];
    shots: Array<{ name: string }>;
  };
  assert.deepEqual(metrics.failedChecks, [], 'CDP 验收存在未通过项');
  assert.ok(Object.values(metrics.checks).every(Boolean), 'CDP checks 存在 false');
  assert.ok(metrics.shots.length >= 16, `截图数量不足（${metrics.shots.length}）`);
  for (const shot of metrics.shots) {
    assert.ok(exists(`docs/design/ui-item135-shots/${shot.name}.png`), `缺少截图 ${shot.name}.png`);
  }
  // 零新依赖（依赖清单保持 R12 授权范围）
  const pkg = JSON.parse(read('package.json')) as { dependencies: Record<string, string> };
  for (const dep of ['@dnd-kit/core', '@tanstack/react-table', 'cytoscape', 'lucide-react', 'react']) {
    assert.ok(dep in pkg.dependencies, `依赖 ${dep} 缺失`);
  }
  assert.equal(Object.keys(pkg.dependencies).length, 20, 'dependencies 数量未变（零新依赖）');
});
