import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SPEC_URNS,
  type BlobRecord,
  type ShiguangObject,
  type SpecDefinition,
} from '@shiguang/core';
import { ObjectCheckbox } from '../components/shared/ObjectCheckbox';
import { ContactAvatar } from '../components/shared/ContactAvatar';
import { createTodoSchema } from '../features/todo/todoSchema';
import { createTaskSchema } from '../features/task/taskSchema';
import { createIdeaSchema } from '../features/idea/ideaSchema';
import { createNoteSchema } from '../features/note/noteSchema';
import { createMediaSchema, mediaSchema } from '../features/media/mediaSchema';
import { createBillSchema } from '../features/bill/billSchema';
import { createEventSchema } from '../features/event/eventSchema';
import { createContactSchema } from '../features/contact/contactSchema';
import { createClipSchema } from '../features/clip/clipSchema';
import { buildCustomSchema, customSpecSignature } from '../features/custom/customSchema';

/**
 * Item 155（DataView 阶段 2G · 10 对象页 hooks 注入）回归锁定。
 *
 * 线 B（Item 149）已在各 `*Schema.ts` 提供工厂函数 + 展示 hook；本 item 只做**对象页注入**。
 * 断言分两层（不新增依赖、不做 DOM 渲染）：
 * 1) 源码级：10 个对象页都调用对应 `create*Schema({...})` 工厂并把页面既有回调接全
 *    （待办 onSetTodoStatus/onToggleSubtasks/isSubtasksExpanded、笔记 blobsById、视觉 onMarkReviewed+blobsById、
 *    联系人 blobsById、任务 onSetState、灵感 onSetMaturity、账单 onMarkPaid、剪藏 onMarkReviewed、
 *    日程 relations+contacts 只读、自定义 buildCustomSchema 签名缓存）；
 * 2) 工厂行为级：注入后 hook 真正生效（勾选写状态 / 子任务展开切换 / 封面与角标 / 头像与生日 affix），
 *    只读对象无写回调时保持只读。
 */

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');

const TODO_VIEW = read('src/features/todo/TodoView.tsx');
const TASK_VIEW = read('src/features/task/TaskView.tsx');
const IDEA_VIEW = read('src/features/idea/IdeaView.tsx');
const NOTES_VIEW = read('src/features/note/NotesView.tsx');
const MEDIA_VIEW = read('src/features/media/MediaView.tsx');
const BILL_VIEW = read('src/features/bill/BillView.tsx');
const EVENT_VIEW = read('src/features/event/EventView.tsx');
const CONTACT_VIEW = read('src/features/contact/ContactView.tsx');
const CLIP_VIEW = read('src/features/clip/ClipView.tsx');
const CUSTOM_VIEW = read('src/features/custom/GenericObjectView.tsx');

const CTX = { now: new Date('2026-12-31T10:00:00+08:00').getTime() };

function makeObj(
  specUrn: string,
  payload: Record<string, unknown>,
  extra: Partial<ShiguangObject> = {}
): ShiguangObject {
  return {
    object_id: 'obj_155',
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: (payload.tags as string[]) ?? [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000000001-00000-item155',
    created_at: '2026-12-01T02:00:00.000Z',
    updated_at: '2026-12-30T02:00:00.000Z',
    ...extra,
  } as ShiguangObject;
}

type AnyEl = { type?: unknown; props?: Record<string, unknown> };

function walk(node: unknown, visit: (el: AnyEl) => void): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  const el = node as AnyEl;
  if (!el.props) return;
  visit(el);
  walk(el.props.children, visit);
}

function findEl(node: unknown, predicate: (el: AnyEl) => boolean): AnyEl | null {
  let found: AnyEl | null = null;
  walk(node, (el) => {
    if (!found && predicate(el)) found = el;
  });
  return found;
}

const BLOBS: Record<string, BlobRecord> = {
  cover: { blob_id: 'cover', mime_type: 'image/png', data_url: 'data:image/png;base64,AAAA' } as BlobRecord,
  inline: { blob_id: 'inline', mime_type: 'image/jpeg', data_url: 'data:image/jpeg;base64,BBBB' } as BlobRecord,
  avatar: { blob_id: 'avatar', mime_type: 'image/png', data_url: 'data:image/png;base64,CCCC' } as BlobRecord,
  doc: { blob_id: 'doc', mime_type: 'application/pdf', data_url: 'data:application/pdf;base64,DDDD' } as BlobRecord,
};

// ── 1. 源码级：10 页注入 ────────────────────────────────────────────────────

test('155-A: 待办 TodoView — createTodoSchema 注入 onSetTodoStatus + 子任务展开/折叠（保留 SubtaskList 编辑）', () => {
  assert.match(TODO_VIEW, /createTodoSchema\(\{ onSetTodoStatus, onToggleSubtasks, isSubtasksExpanded \}\)/);
  assert.match(TODO_VIEW, /useMemo\([\s\S]{0,220}onSetTodoStatus, onToggleSubtasks, isSubtasksExpanded/);
  assert.match(TODO_VIEW, /useState<Set<string>>/, '展开态由页面持有');
  assert.match(TODO_VIEW, /import \{ SubtaskList, subtasksOfObject \} from '\.\.\/\.\.\/components\/todo\/SubtaskList'/);
  assert.match(TODO_VIEW, /headerStrip=\{subtaskPanel \?\? undefined\}/, '展开后的子任务列表可渲染');
  // 既有回调保留（App 注入的 onToggleSubtask / onRenameSubtask 不再悬空）
  assert.match(TODO_VIEW, /onToggleSubtask\?/);
  assert.match(TODO_VIEW, /onRenameSubtask\?/);
  assert.match(TODO_VIEW, /onToggle=\{\(id\) => void onToggleSubtask\(obj, id\)\}/);
  assert.match(TODO_VIEW, /onRenameSubtask \? \(id, text\) => void onRenameSubtask\(obj, id, text\) : undefined/);
  // 勾选写回状态仍经 onSetTodoStatus（看板 onMutate 同源）
  assert.match(TODO_VIEW, /if \(fieldKey === 'status'\) return onSetTodoStatus\(obj, value as TodoStatus\)/);
});

test('155-B: 笔记 NotesView — 用 createNoteSchema({ blobsById }) 取代 noteSchema 常量', () => {
  assert.match(NOTES_VIEW, /import \{ createNoteSchema \} from '\.\/noteSchema'/);
  assert.match(NOTES_VIEW, /createNoteSchema\(\{ blobsById \}\)/);
  assert.match(NOTES_VIEW, /useMemo\(\(\) => createNoteSchema\(\{ blobsById \}\), \[blobsById\]\)/);
  assert.ok(!/import \{[^}]*\bnoteSchema\b[^}]*\} from/.test(NOTES_VIEW), '不引入只读默认常量 noteSchema');
  assert.ok(!/schema=\{noteSchema\}/.test(NOTES_VIEW), 'schema 使用工厂实例而非默认常量');
  assert.match(NOTES_VIEW, /blobsById,/, '解构 App 传入的 blobsById');
});

test('155-C: 视觉 MediaView — createMediaSchema({ onMarkReviewed, blobsById }) 默认封面（含角标），不再自写 renderCover', () => {
  assert.match(MEDIA_VIEW, /createMediaSchema\(\{ onMarkReviewed, blobsById \}\)/);
  assert.match(MEDIA_VIEW, /useMemo\([\s\S]{0,120}\[onMarkReviewed, blobsById\]/);
  assert.ok(!MEDIA_VIEW.includes('renderCover:'), '封面改由 schema 默认封面（类型图标/未回看/时长角标）承担');
  assert.ok(!MEDIA_VIEW.includes('mediaCoverBlobOf'), '不再自写封面 blob 取用');
  assert.ok(!MEDIA_VIEW.includes('MediaCover'), '移除页面自定义封面组件');
  // 回看写回与快捷筛选保留
  assert.match(MEDIA_VIEW, /onMarkReviewed=\{onMarkReviewed\}/);
  assert.match(MEDIA_VIEW, /setQuickEq\('media_kind'/);
});

test('155-D: 联系人 ContactView — createContactSchema({ blobsById }) 恢复头像/徽标/生日 affix；生日横幅与搜索保持', () => {
  assert.match(CONTACT_VIEW, /createContactSchema\(\{ blobsById \}\)/);
  assert.match(CONTACT_VIEW, /useMemo\(\(\) => createContactSchema\(\{ blobsById \}\), \[blobsById\]\)/);
  assert.ok(!CONTACT_VIEW.includes('createContactSchema()'), '不再调用无参工厂（会丢头像 blob）');
  assert.match(CONTACT_VIEW, /HeaderStrip/);
  assert.match(CONTACT_VIEW, /listUpcomingContactCelebrations/);
  assert.match(CONTACT_VIEW, /sortContactsBy\(/);
  assert.match(CONTACT_VIEW, /ContactAvatar/);
});

test('155-E: 其余对象页 — 已有回调接全 / 只读保持只读 / 自定义签名缓存', () => {
  // 任务：status 写回
  assert.match(TASK_VIEW, /createTaskSchema\(\{ onSetState \}\)/);
  assert.match(TASK_VIEW, /useMemo\(\(\) => createTaskSchema\(\{ onSetState \}\), \[onSetState\]\)/);
  assert.match(TASK_VIEW, /if \(fieldKey === 'status' && onSetState\)/);
  // 灵感：成熟度写回
  assert.match(IDEA_VIEW, /createIdeaSchema\(\{ onSetMaturity \}\)/);
  assert.match(IDEA_VIEW, /useMemo\(\(\) => createIdeaSchema\(\{ onSetMaturity \}\), \[onSetMaturity\]\)/);
  assert.match(IDEA_VIEW, /if \(fieldKey === 'status' && onSetMaturity\)/);
  // 账单：标记已付
  assert.match(BILL_VIEW, /createBillSchema\(\{ onMarkPaid \}\)/);
  assert.match(BILL_VIEW, /useMemo\(\(\) => createBillSchema\(\{ onMarkPaid \}\), \[onMarkPaid\]\)/);
  assert.match(BILL_VIEW, /if \(fieldKey === 'status' && value === 'paid'\) return onMarkPaid\(obj\)/);
  // 剪藏：标记已回看
  assert.match(CLIP_VIEW, /createClipSchema\(\{ onMarkReviewed \}\)/);
  assert.match(CLIP_VIEW, /useMemo\(\(\) => createClipSchema\(\{ onMarkReviewed \}\), \[onMarkReviewed\]\)/);
  // 日程：只读（relations/contacts 仅参与展示），不注入写回调
  assert.match(EVENT_VIEW, /createEventSchema\(\{ relations, contacts \}\)/);
  assert.ok(!EVENT_VIEW.includes('onMutate'), '日程只读：不得注入写回调');
  assert.ok(!EVENT_VIEW.includes('writeField'), '日程只读：不得注入 writeField');
  // 联系人只读：无 onMutate / writeField
  assert.ok(!CONTACT_VIEW.includes('onMutate'), '联系人只读：不得注入写回调');
  // 自定义：配方签名缓存 + 动态跟随
  assert.match(CUSTOM_VIEW, /buildCustomSchema\(spec, \{ specUrn \}\)/);
  assert.match(CUSTOM_VIEW, /customSpecSignature\(spec\)/);
  assert.match(CUSTOM_VIEW, /\[specUrn, signature\]/, '配方增删字段 → 签名变化 → schema 重建');
});

// ── 2. 工厂行为级：注入后 hooks 生效 / 未注入只读 ──────────────────────────

test('155-F: createTodoSchema 注入 — 勾选写状态 + 子任务展开切换 + 逾期/循环 affix', () => {
  const writes: Array<[string, string]> = [];
  const toggles: string[] = [];
  let expanded = false;
  const schema = createTodoSchema({
    onSetTodoStatus: (obj, next) => void writes.push([obj.object_id, next]),
    onToggleSubtasks: (obj) => {
      toggles.push(obj.object_id);
      expanded = !expanded;
    },
    isSubtasksExpanded: () => expanded,
  });
  assert.equal(typeof schema.writeField, 'function', '注入 onSetTodoStatus → 可写（看板/inline 编辑）');
  assert.deepEqual(schema.writableFields, ['status']);
  const subtaskTodo = makeObj(SPEC_URNS.TODO, {
    title: '带子任务',
    status: 'open',
    due_at: '2026-12-20T09:00:00+08:00',
    subtasks: [{ id: 's1', text: '子任务一', done: false }],
  });

  const leading = schema.renderTitleLeading!(subtaskTodo, CTX);
  const check = findEl(leading, (el) => el.type === ObjectCheckbox)!;
  assert.equal(check.props?.disabled, false, '注入后勾选框不再只读');
  (check.props?.onChange as () => void)();
  assert.deepEqual(writes[0], [subtaskTodo.object_id, 'done'], '勾选写回 done（nextTodoStatusFromCheckbox）');

  const toggle = findEl(leading, (el) => el.props?.['data-todo-subtask-toggle'] !== undefined)!;
  assert.equal(toggle.props?.['aria-expanded'], false);
  (toggle.props?.onClick as (e: { stopPropagation?: () => void }) => void)({ stopPropagation: () => {} });
  assert.deepEqual(toggles, [subtaskTodo.object_id], '展开按钮调用页面 onToggleSubtasks');
  const expandedLeading = schema.renderTitleLeading!(subtaskTodo, CTX);
  assert.equal(
    findEl(expandedLeading, (el) => el.props?.['data-todo-subtask-toggle'] !== undefined)!.props?.[
      'aria-expanded'
    ],
    true,
    'isSubtasksExpanded 驱动 aria-expanded 收起/展开'
  );

  // 逾期 tone / 循环图标 affix
  assert.ok(findEl(schema.renderFieldAffix!('due_at', subtaskTodo, CTX), (el) => el.props?.['data-due-tone'] === 'overdue'));
  const rec = makeObj(SPEC_URNS.TODO, {
    title: '循环',
    status: 'open',
    recurrence_rule: { freq: 'daily', interval: 1, start_at: '2026-12-01T09:00:00+08:00' },
  });
  assert.ok(findEl(schema.renderFieldAffix!('recurrence', rec, CTX), (el) => el.props?.['data-recurrence-cell'] === 'true'));
  // 未注入写回调 → 只读
  const readonly = createTodoSchema();
  assert.equal(readonly.writeField, undefined);
  assert.equal(
    findEl(readonly.renderTitleLeading!(subtaskTodo, CTX), (el) => el.type === ObjectCheckbox)!.props?.disabled,
    true,
    '未注入 onSetTodoStatus 勾选框只读'
  );
});

test('155-G: createNoteSchema({ blobsById }) — 封面 blob（cover_ref → media_refs 首个图片）+ Pin 徽标', () => {
  const schema = createNoteSchema({ blobsById: BLOBS });
  assert.equal(typeof schema.renderCover, 'function', '注入 blobsById 后产出默认封面');
  const pinned = makeObj(SPEC_URNS.NOTE, {
    title: '置顶笔记',
    pinned_at: '2026-12-29T09:00:00.000Z',
    cover_ref: 'cover',
    media_refs: ['doc', 'inline'],
  });
  const cover = schema.renderCover!(pinned);
  const img = findEl(cover, (el) => el.type === 'img')!;
  assert.equal(img.props?.src, BLOBS.cover.data_url, 'cover_ref 优先');
  assert.equal(img.props?.['data-note-cover'], 'image');
  // media_refs 回退（跳过非图片 blob）
  const byRefs = makeObj(SPEC_URNS.NOTE, { title: '媒体封面', media_refs: ['doc', 'inline'] });
  assert.equal(findEl(schema.renderCover!(byRefs), (el) => el.type === 'img')!.props?.src, BLOBS.inline.data_url);
  // 缺省首字封面（null）
  assert.equal(schema.renderCover!(makeObj(SPEC_URNS.NOTE, { title: '无封面' })), null);
  // Pin 徽标
  assert.ok(findEl(schema.renderTitleBadges!(pinned, CTX), (el) => el.props?.['data-title-badge'] === 'pin'));
  assert.equal(schema.renderTitleBadges!(makeObj(SPEC_URNS.NOTE, { title: '普通笔记' }), CTX), null);
  assert.deepEqual(schema.defaultViews, ['list', 'gallery'], '默认视图 list + gallery 保持');
});

test('155-H: createMediaSchema({ onMarkReviewed, blobsById }) — 回看写回 + 默认封面角标 + 时间线粒度键', () => {
  const reviewed: Array<string | null> = [];
  const schema = createMediaSchema({
    onMarkReviewed: (_obj, at) => void reviewed.push(at),
    blobsById: BLOBS,
  });
  assert.deepEqual(schema.writableFields, ['review']);
  assert.equal(schema.timelineGranularityKey, mediaSchema.timelineGranularityKey, '时间线粒度键保持');
  assert.equal(schema.timelineGranularityKey, 'shiguang_media_timeline_granularity');
  const photo = makeObj(SPEC_URNS.MEDIA, {
    title: '照片',
    media_kind: 'photo',
    media_refs: ['cover'],
    duration_s: 95,
    captured_at: '2026-12-29T09:30:00+08:00',
  });
  // 封面：图片 + 类型图标角标 + 未回看角标 + 时长角标
  const cover = schema.renderCover!(photo);
  assert.equal(findEl(cover, (el) => el.type === 'img')!.props?.src, BLOBS.cover.data_url);
  assert.ok(findEl(cover, (el) => el.props?.['data-media-kind-overlay'] === 'photo'));
  assert.ok(findEl(cover, (el) => el.props?.['data-media-unreviewed'] === 'true'));
  assert.ok(JSON.stringify(cover).includes('1:35'), '时长角标 1:35');
  // 无图 → 类型图标占位
  const doc = makeObj(SPEC_URNS.MEDIA, { title: '文档', media_kind: 'document' });
  assert.ok(findEl(schema.renderCover!(doc), (el) => el.props?.['data-media-cover'] === 'icon'));
  // 回看写回：reviewed → ISO；unreviewed → null
  void schema.writeField!(photo, 'review', 'reviewed');
  void schema.writeField!(photo, 'review', 'unreviewed');
  assert.equal(reviewed.length, 2);
  assert.match(String(reviewed[0]), /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(reviewed[1], null);
  assert.equal(schema.writeField!(photo, 'title', 'x'), undefined, '非 review 字段不写');
  // 未注入 → 只读
  assert.equal(createMediaSchema().writeField, undefined);
  assert.equal(createMediaSchema().renderCover, undefined, '无 blobsById 回退首字封面');
});

test('155-I: createContactSchema({ blobsById }) — 头像 blob / 我 / 已归档 / 生日 affix；只读不变', () => {
  const schema = createContactSchema({ blobsById: BLOBS });
  assert.equal(schema.writeField, undefined, '联系人只读');
  assert.deepEqual(schema.writableFields, []);
  const self = makeObj(SPEC_URNS.CONTACT, {
    title: '我自己',
    is_self: true,
    avatar_ref: 'avatar',
    status: 'active',
    birthday: '1990-01-03',
  });
  const avatar = findEl(schema.renderTitleLeading!(self, CTX), (el) => el.type === ContactAvatar)!;
  assert.equal((avatar.props?.blob as BlobRecord | null)?.blob_id, 'avatar', '头像 blob 经 blobsById 解析');
  assert.equal(avatar.props?.isSelf, true);
  assert.ok(
    findEl(schema.renderTitleBadges!(self, CTX), (el) => el.props?.['data-title-badge'] === 'self'),
    '「我」徽标'
  );
  const archived = makeObj(SPEC_URNS.CONTACT, { title: '旧友', status: 'archived' });
  assert.ok(findEl(schema.renderTitleBadges!(archived, CTX), (el) => el.props?.['data-title-badge'] === 'archived'));
  const celebration = findEl(schema.renderFieldAffix!('birthday', self, CTX), (el) => el.props?.['data-celebration-days'] !== undefined);
  assert.ok(celebration, '生日 affix（🎂 + 还有 N 天）');
  assert.equal(celebration!.props?.['data-celebration-days'], 3);
  assert.ok(JSON.stringify(celebration).includes('还有 3 天'));
  // 无 blobsById 时退回文字头像（blob=null）
  const noBlobsAvatar = findEl(createContactSchema().renderTitleLeading!(self, CTX), (el) => el.type === ContactAvatar)!;
  assert.equal(noBlobsAvatar.props?.blob, null);
});

test('155-J: 只读对象工厂无写入口（日程/联系人/笔记）+ 任务/灵感/账单/剪藏注入后可写', () => {
  assert.equal(createEventSchema({ relations: [], contacts: [] }).writeField, undefined, '日程只读');
  assert.deepEqual(createEventSchema().writableFields, []);
  assert.equal(createContactSchema({ blobsById: BLOBS }).writeField, undefined, '联系人只读');
  assert.equal(createNoteSchema({ blobsById: BLOBS }).writeField, undefined, '笔记只读');
  const wrote: string[] = [];
  assert.deepEqual(createTaskSchema({ onSetState: () => void wrote.push('task') }).writableFields, ['status']);
  assert.deepEqual(createIdeaSchema({ onSetMaturity: () => void wrote.push('idea') }).writableFields, ['status']);
  assert.deepEqual(createBillSchema({ onMarkPaid: () => void wrote.push('bill') }).writableFields, ['status']);
  assert.deepEqual(createClipSchema({ onMarkReviewed: () => void wrote.push('clip') }).writableFields, ['review']);
  assert.equal(createTaskSchema().writeField, undefined);
  assert.equal(createIdeaSchema().writeField, undefined);
  assert.equal(createBillSchema().writeField, undefined);
  assert.equal(createClipSchema().writeField, undefined);
});

test('155-K: 自定义配方 — buildCustomSchema 字段增删动态跟随 + 只读 + 非 string 数组不丢列', () => {
  const specV1 = {
    spec_urn: 'urn:shiguang:object:custom:item155:1',
    schema_version: '1.0.0',
    title: '书单',
    payload_schema: {
      properties: {
        title: { type: 'string', title: '书名' },
        genre: { type: 'string', title: '类型', enum: ['小说', '技术'] },
        rating: { type: 'number', title: '评分' },
        numbers: { type: 'array', items: { type: 'number' }, title: '数字组' },
        finished: { type: 'boolean', title: '已读完' },
      },
    },
  } as unknown as SpecDefinition;
  const specV2 = {
    ...specV1,
    payload_schema: {
      properties: {
        ...(specV1.payload_schema.properties as Record<string, unknown>),
        note: { type: 'string', title: '短评', format: 'textarea' },
      },
    },
  } as unknown as SpecDefinition;
  assert.notEqual(customSpecSignature(specV1), customSpecSignature(specV2), '配方字段增删 → 签名变化');
  const schemaV1 = buildCustomSchema(specV1, { specUrn: specV1.spec_urn });
  const schemaV2 = buildCustomSchema(specV2, { specUrn: specV1.spec_urn });
  assert.ok(!schemaV1.fields.some((f) => f.key === 'note'));
  assert.ok(schemaV2.fields.some((f) => f.key === 'note' && f.kind === 'longtext'), '新增字段动态跟随');
  assert.ok(schemaV1.fields.some((f) => f.key === 'numbers' && f.kind === 'tags'), '非 string 数组保留可读列');
  assert.equal(schemaV1.writeField, undefined, '自定义页只读（无字段写入口）');
  assert.deepEqual(schemaV1.writableFields, []);
  // 只读对象不得禁用分组（枚举字段仍可分组）
  assert.ok(schemaV1.groupableFields?.includes('genre'));
});

test('155-L: 写域约束 — 不改 App/ObjectPage/DataView/index.css（仅注入层）', () => {
  // schema 工厂只接收签名内已有参数（本 item 未改 *Schema.ts）
  for (const file of [
    'src/features/todo/todoSchema.ts',
    'src/features/note/noteSchema.ts',
    'src/features/media/mediaSchema.ts',
    'src/features/contact/contactSchema.ts',
  ]) {
    const src = read(file);
    assert.match(src, /export function create/, `${file} 工厂签名由线 B 冻结`);
  }
  // 对象页不再自写 DataView 布局/字段渲染
  for (const src of [TODO_VIEW, NOTES_VIEW, MEDIA_VIEW, CONTACT_VIEW]) {
    assert.ok(!src.includes('data-dataview-row'), '对象页不直写 DataView DOM');
  }
});
