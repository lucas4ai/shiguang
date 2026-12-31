import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, getSpec, type BlobRecord, type ShiguangObject, type SpecDefinition } from '@shiguang/core';
import { ObjectCheckbox } from '../components/shared/ObjectCheckbox';
import { ContactAvatar } from '../components/shared/ContactAvatar';
import { todoSchema, createTodoSchema, todoOverdueStateOf, TODO_OVERDUE_OPTIONS } from '../features/todo/todoSchema';
import { taskSchema, createTaskSchema } from '../features/task/taskSchema';
import { ideaSchema, createIdeaSchema } from '../features/idea/ideaSchema';
import { noteSchema, createNoteSchema, noteCoverBlobOf } from '../features/note/noteSchema';
import { mediaSchema, createMediaSchema } from '../features/media/mediaSchema';
import { billSchema, createBillSchema } from '../features/bill/billSchema';
import { eventSchema, createEventSchema, eventTimeBucketOf } from '../features/event/eventSchema';
import { contactSchema, createContactSchema } from '../features/contact/contactSchema';
import { clipSchema, createClipSchema } from '../features/clip/clipSchema';
import { buildCustomSchema, customFieldFromProperty } from '../features/custom/customSchema';
import type { ObjectViewSchema, ViewFieldDef } from '../components/dataview/types';
import { fieldDisplay, type FieldDef } from './fieldDisplay';

/**
 * Item 149（DataView 阶段 1B · 线 B）：10 对象 schema 字段补齐与展示扩展契约回归。
 *
 * 断言跟 design.md §24.3.1 / §24.5.1 / §24.8.1 + architecture-v3 §3.2.1 对齐：
 * 1) specFields ⊆ schema.fields ∪ filterOnlyFields（无静默漏字段）；
 * 2) owner 点名字段默认可见 / 不被 defaultHidden 隐藏；defaultHidden 只留次级字段；
 * 3) 旧键别名表（真实旧键）；
 * 4) searchText 行为（任务产物名 / 日志 / 权限、剪藏 key_points、视觉 payload.text、自定义数字 /
 *    布尔 / 枚举、账单周期中文、笔记 aliases / summary、日程 content / notes）；
 * 5) defaultViews 集合 / writableFields / groupableFields（只读对象分组不被禁用）；
 * 6) 展示 hook 声明（renderTitleLeading / renderTitleBadges / renderFieldAffix / renderCover）行为；
 * 7) 自定义非 string 数组字段不再丢列、enum 不被标 writable:false。
 */

const NOW = new Date('2026-12-31T10:00:00+08:00');
const CTX = { now: NOW.getTime() };

/** 白名单（design.md §24.5.1）：二进制引用键允许被排除；本实现仍全部给出口，故下列快照仅作登记。 */
const BINARY_REF_WHITELIST = ['avatar_ref', 'media_refs', 'cover_ref'] as const;

function makeObj(
  specUrn: string,
  payload: Record<string, unknown>,
  extra: Partial<ShiguangObject> = {}
): ShiguangObject {
  return {
    object_id: 'obj_contract',
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: (payload.tags as string[]) ?? [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000000001-00000-item149',
    created_at: '2026-12-01T02:00:00.000Z',
    updated_at: '2026-12-30T02:00:00.000Z',
    ...extra,
  } as ShiguangObject;
}

const BUILTIN_SCHEMAS: Array<[string, ObjectViewSchema<ShiguangObject>]> = [
  ['todo', todoSchema],
  ['task', taskSchema],
  ['idea', ideaSchema],
  ['note', noteSchema],
  ['media', mediaSchema],
  ['bill', billSchema],
  ['event', eventSchema],
  ['contact', contactSchema],
  ['clip', clipSchema],
];

function allFieldKeys(schema: ObjectViewSchema<ShiguangObject>): string[] {
  return [
    ...schema.fields.map((f) => f.key),
    ...(schema.filterOnlyFields ?? []).map((f) => f.key),
  ];
}

// ── 1. spec 字段出口覆盖（禁止静默漏字段） ─────────────────────────────────

test('契约 1：9 个内置对象 spec 全字段 ⊆ schema.fields ∪ filterOnlyFields（无静默漏字段）', () => {
  for (const [name, schema] of BUILTIN_SCHEMAS) {
    const spec = getSpec(schema.specUrn);
    assert.ok(spec, `${name} 缺 spec 注册`);
    const specKeys = Object.keys(spec!.payload_schema.properties);
    const covered = new Set(allFieldKeys(schema));
    const missing = specKeys.filter((key) => !covered.has(key));
    assert.deepEqual(missing, [], `${name} spec 字段无出口：${missing.join(', ')}`);
    // 二进制引用键（白名单）亦全部有出口（登记快照，后续不得回退）
    const refKeys = specKeys.filter((key) => (BINARY_REF_WHITELIST as readonly string[]).includes(key));
    for (const key of refKeys) assert.ok(covered.has(key), `${name} 二进制引用键 ${key} 缺出口`);
  }
});

test('契约 1：旧审计「spec 缺失字段」清单补齐（待办 6 / 任务 7 / 灵感 1 / 笔记 9 / 视觉 4 / 账单 1 / 日程 6 / 联系人 7 / 剪藏 2）', () => {
  const expected: Record<string, string[]> = {
    todo: ['started_at', 'completed_at', 'cancelled_at', 'reminder_at', 'recurrence_rule', 'location'],
    task: ['completed_at', 'reminder_at', 'requested_by', 'estimate_minutes', 'runtime', 'approval_reasons', 'error_message'],
    idea: ['reminder_at'],
    note: ['content', 'key_points', 'media_refs', 'cover_ref', 'render_mode', 'reviewed_at', 'reminder_at', 'reading_minutes', 'last_edited_at'],
    media: ['media_refs', 'timestamps', 'extracted_meta', 'reviewed_at'],
    bill: ['currency'],
    event: ['end_at', 'key_points', 'media_refs', 'captured_at', 'reviewed_at', 'recurrence_rule'],
    contact: ['avatar_ref', 'is_self', 'nicknames', 'content', 'anniversaries', 'media_refs', 'key_points'],
    clip: ['key_points', 'reviewed_at'],
  };
  const byName = new Map(BUILTIN_SCHEMAS);
  for (const [name, keys] of Object.entries(expected)) {
    const schema = byName.get(name)!;
    const covered = new Set(allFieldKeys(schema));
    for (const key of keys) assert.ok(covered.has(key), `${name} 仍缺 spec 字段 ${key}`);
  }
});

test('契约 1：dataFields 不混入 derived（派生只进 filterOnlyFields）', () => {
  for (const [name, schema] of BUILTIN_SCHEMAS) {
    for (const def of schema.fields) {
      assert.notEqual(def.kind, 'derived', `${name}.${def.key} 数据列混入 derived`);
      assert.notEqual(def.derived, true, `${name}.${def.key} 数据列混入 derived`);
    }
    const dataKeys = new Set(schema.fields.map((f) => f.key));
    for (const def of schema.filterOnlyFields ?? []) {
      assert.ok(!dataKeys.has(def.key), `${name} filterOnly ${def.key} 重复进数据字段`);
    }
  }
});

// ── 2. owner 点名字段默认可见 / defaultHidden 收敛 ────────────────────────

test('契约 2：owner 点名可见字段恢复默认可见（不被 defaultHidden 隐藏）', () => {
  const hiddenKeysOf = (schema: ObjectViewSchema<ShiguangObject>) =>
    new Set([
      ...(schema.defaultHidden ?? []),
      ...schema.fields.filter((f) => f.defaultHidden).map((f) => f.key),
    ]);
  // 待办 tags 默认可见
  assert.ok(!hiddenKeysOf(todoSchema).has('tags'), '待办 tags 应默认可见');
  // 任务 tags / updated_at 可见
  assert.ok(!hiddenKeysOf(taskSchema).has('tags'), '任务 tags 应默认可见');
  assert.ok(!hiddenKeysOf(taskSchema).has('updated_at'), '任务 updated_at 保持可见');
  // 账单 currency 进 schema 且可见；隐藏仍是 4 个次级字段
  const billHidden = hiddenKeysOf(billSchema);
  assert.ok(!billHidden.has('currency'), '账单 currency 应可见');
  assert.deepEqual([...billHidden].sort(), ['auto_renew', 'notes', 'reminder_at', 'updated_at']);
  // 日程 priority / start_at 可见
  const eventHidden = hiddenKeysOf(eventSchema);
  assert.ok(!eventHidden.has('priority'), '日程 priority 应默认可见');
  assert.ok(!eventHidden.has('start_at'), '日程 start_at 应默认可见');
  // 剪藏 progress 默认可见
  assert.ok(!hiddenKeysOf(clipSchema).has('progress'), '剪藏 progress 应默认可见');
  // 联系人 birthday 可见（生日提示走 affix）
  assert.ok(!hiddenKeysOf(contactSchema).has('birthday'), '联系人生日应可见');
  // 视觉 media_kind / review 可见
  assert.ok(!hiddenKeysOf(mediaSchema).has('media_kind'));
  assert.ok(!hiddenKeysOf(mediaSchema).has('review'));
  // 笔记 word_count / 摘要可见
  assert.ok(!hiddenKeysOf(noteSchema).has('word_count'));
  assert.ok(!hiddenKeysOf(noteSchema).has('summary'));
});

test('契约 2：defaultHidden 只留真正次级字段（逐对象白名单收敛）', () => {
  const allowedHidden: Record<string, string[]> = {
    todo: ['notes', 'reminder_at', 'started_at', 'completed_at', 'cancelled_at', 'recurrence_rule', 'updated_at'],
    task: ['created_at', 'summary', 'completed_at', 'reminder_at', 'requested_by', 'estimate_minutes', 'runtime', 'approval_reasons', 'error_message'],
    idea: ['created_at', 'pinned_at', 'next_question', 'reminder_at'],
    note: ['created_at', 'pinned_at', 'aliases', 'content', 'key_points', 'render_mode', 'reading_minutes', 'reviewed_at', 'reminder_at', 'last_edited_at'],
    media: ['ocr_text', 'reviewed_at', 'location', 'duration_s', 'updated_at'],
    bill: ['auto_renew', 'reminder_at', 'notes', 'updated_at'],
    event: ['end_at', 'all_day', 'reminder_at', 'content', 'key_points', 'recurrence_rule', 'captured_at', 'reviewed_at', 'updated_at'],
    contact: ['summary', 'reminder_at', 'updated_at', 'is_self', 'nicknames', 'content', 'anniversaries'],
    clip: ['key_points', 'content', 'reviewed_at', 'updated_at'],
  };
  for (const [name, schema] of BUILTIN_SCHEMAS) {
    const hidden = schema.fields.filter((f) => f.defaultHidden).map((f) => f.key);
    const extraHidden = hidden.filter((key) => !(allowedHidden[name] ?? []).includes(key));
    assert.deepEqual(extraHidden, [], `${name} 把非次级字段标了 defaultHidden：${extraHidden.join(', ')}`);
  }
  const custom = buildCustomSchema(null, { specUrn: 'urn:shiguang:object:custom:x:1' });
  assert.deepEqual(custom.fields.filter((f) => f.defaultHidden).map((f) => f.key), ['updated_at']);
});

// ── 3. defaultViews 集合 ─────────────────────────────────────────────────

test('契约 3：defaultViews 按 §24.3.1 矩阵（笔记 list+gallery / 视觉 gallery / 其余 table）', () => {
  assert.deepEqual(todoSchema.defaultViews, ['table']);
  assert.deepEqual(taskSchema.defaultViews, ['table']);
  assert.deepEqual(ideaSchema.defaultViews, ['table']);
  assert.deepEqual(noteSchema.defaultViews, ['list', 'gallery']);
  assert.deepEqual(mediaSchema.defaultViews, ['gallery']);
  assert.deepEqual(billSchema.defaultViews, ['table']);
  assert.deepEqual(eventSchema.defaultViews, ['table']);
  assert.deepEqual(contactSchema.defaultViews, ['table']);
  assert.deepEqual(clipSchema.defaultViews, ['table']);
  const custom = buildCustomSchema(null, { specUrn: 'urn:shiguang:object:custom:x:1' });
  assert.deepEqual(custom.defaultViews, ['table']);
  // 视觉沿用 defaultViewId / defaultCardSize；笔记旧视图 card → gallery 保留
  assert.equal(mediaSchema.defaultViewId, 'gallery');
  assert.equal(mediaSchema.defaultCardSize, 's');
  assert.equal(noteSchema.legacyViewAliases?.card, 'gallery');
  assert.equal(mediaSchema.legacyViewAliases?.grid, 'gallery');
  assert.ok(!noteSchema.legacyViewAliases?.table, '不覆盖内置同名视图 id');
});

// ── 4. legacyKeyAliases（真实旧键 → 新键） ────────────────────────────────

test('契约 4：旧列 / 筛选键别名表（§24.5.1 逐对象）', () => {
  const expectAliases: Array<[ObjectViewSchema<ShiguangObject>, Record<string, string>, string]> = [
    [todoSchema, { due: 'due_at', updated: 'updated_at' }, 'todo'],
    [taskSchema, { permission: 'permission_scope', state: 'status', updated: 'updated_at' }, 'task'],
    [ideaSchema, { summary: 'content', trigger: 'trigger_context', updated: 'updated_at' }, 'idea'],
    [
      noteSchema,
      {
        标题: 'title',
        状态: 'status',
        分类: 'category',
        摘要: 'summary',
        标签: 'tags',
        字数: 'word_count',
        更新时间: 'updated_at',
      },
      'note',
    ],
    [mediaSchema, { kind: 'media_kind', reviewed: 'review', updated: 'updated_at' }, 'media'],
    [billSchema, { cycle: 'billing_cycle', due: 'due_at', updated: 'updated_at' }, 'bill'],
    [eventSchema, { notes: 'content', updated: 'updated_at' }, 'event'],
    [contactSchema, { updated: 'updated_at' }, 'contact'],
    [clipSchema, { site: 'site_name', captured: 'captured_at', updated: 'updated_at' }, 'clip'],
  ];
  for (const [schema, expected, name] of expectAliases) {
    for (const [oldKey, newKey] of Object.entries(expected)) {
      assert.equal(schema.legacyKeyAliases?.[oldKey], newKey, `${name} 别名 ${oldKey} → ${newKey} 缺失`);
      // 别名目标必须真实存在于 schema 出口
      assert.ok(allFieldKeys(schema).includes(newKey), `${name} 别名目标 ${newKey} 不在 schema 出口`);
    }
  }
  // 自定义：字段键即旧键，无需别名（缺省）
  const custom = buildCustomSchema(null, { specUrn: 'urn:shiguang:object:custom:x:1' });
  assert.equal(custom.legacyKeyAliases, undefined);
});

// ── 5. searchText 行为 ──────────────────────────────────────────────────

test('契约 5：任务 searchText 覆盖产物名 / 日志 / 权限（原值 + 中文标签）', () => {
  const obj = makeObj(SPEC_URNS.TASK, {
    title: '任务',
    status: 'running',
    permission_scope: 'local_write',
    artifacts: [{ name: '设计稿输出-终版', kind: 'file' }],
    logs: ['line-1', '读取字段契约'],
    summary: '摘要文本',
  });
  const text = taskSchema.searchText!(obj);
  assert.ok(text.includes('设计稿输出-终版'), '产物名不可搜');
  assert.ok(text.includes('读取字段契约'), '日志行不可搜');
  assert.ok(text.includes('local_write'), '权限原值不可搜');
  assert.ok(text.includes('本地写入'), '权限中文标签不可搜');
  assert.ok(text.includes('摘要文本'), '摘要不可搜');
});

test('契约 5：剪藏 searchText 覆盖全部 key_points（第 2 条起也可搜）', () => {
  const obj = makeObj(SPEC_URNS.CLIP, {
    title: '剪藏',
    site_name: '少数派',
    key_points: ['第一条高亮', '第二条高亮在正文外', '第三条高亮'],
    content: '离线快照正文',
  });
  const text = clipSchema.searchText!(obj);
  assert.ok(text.includes('第一条高亮'));
  assert.ok(text.includes('第二条高亮在正文外'), '第 2 条 key_point 不可搜');
  assert.ok(text.includes('第三条高亮'), '第 3 条 key_point 不可搜');
  assert.ok(text.includes('离线快照正文'));
  assert.ok(text.includes('少数派'));
});

test('契约 5：视觉 searchText 覆盖 payload.text 数组 + caption + ocr_text + tags', () => {
  const obj = makeObj(SPEC_URNS.MEDIA, {
    title: '票据',
    media_kind: 'receipt',
    caption: '手写票据',
    ocr_text: '房租 4200',
    text: ['旧文本一', '旧文本二'],
    extracted_meta: { merchant: '物业' },
  });
  const text = mediaSchema.searchText!(obj);
  assert.ok(text.includes('旧文本一'), 'payload.text 数组不可搜');
  assert.ok(text.includes('旧文本二'), 'payload.text 第 2 项不可搜');
  assert.ok(text.includes('手写票据'));
  assert.ok(text.includes('房租 4200'));
  assert.ok(text.includes('物业'));
  assert.ok(text.includes('票据'));
});

test('契约 5：账单 searchText 覆盖周期中文 label 与原文', () => {
  const obj = makeObj(SPEC_URNS.BILL, {
    title: '房租',
    amount: 1200,
    currency: 'CNY',
    billing_cycle: 'monthly',
    category: '居住',
    account: '招行',
    status: 'unpaid',
  });
  const text = billSchema.searchText!(obj);
  assert.ok(text.includes('每月'), '周期中文 label 不可搜');
  assert.ok(text.includes('monthly'), '周期原值不可搜');
  assert.ok(text.includes('居住'));
  assert.ok(text.includes('招行'));
});

test('契约 5：笔记 searchText 覆盖 aliases + summary + content + key_points', () => {
  const obj = makeObj(SPEC_URNS.NOTE, {
    title: '笔记',
    aliases: ['别名甲'],
    summary: '摘要乙',
    content: '正文丙',
    key_points: ['要点丁'],
  });
  const text = noteSchema.searchText!(obj);
  for (const token of ['别名甲', '摘要乙', '正文丙', '要点丁']) {
    assert.ok(text.includes(token), `笔记 searchText 缺 ${token}`);
  }
});

test('契约 5：灵感 searchText 覆盖 content + 旧 summary 键 + trigger_context', () => {
  const legacy = makeObj(SPEC_URNS.IDEA, {
    title: '念头',
    summary: '旧摘要键',
    trigger_context: '路上',
  });
  const text = ideaSchema.searchText!(legacy);
  assert.ok(text.includes('旧摘要键'), '旧 summary 键不可搜');
  assert.ok(text.includes('路上'));
  const obj = makeObj(SPEC_URNS.IDEA, { title: '念头', content: '正文', next_question: '值不值得' });
  assert.ok(ideaSchema.searchText!(obj).includes('值不值得'));
});

test('契约 5：日程 searchText 覆盖 content / 旧 notes 键 / key_points / 参与者', () => {
  const obj = makeObj(SPEC_URNS.EVENT, {
    title: '周会',
    content: '会议纪要内容',
    notes: '旧 notes 键内容',
    key_points: ['要点一'],
    location: '会议室 A',
  });
  const text = eventSchema.searchText!(obj);
  assert.ok(text.includes('会议纪要内容'));
  assert.ok(text.includes('旧 notes 键内容'), '旧 notes 键不可搜');
  assert.ok(text.includes('要点一'));
  assert.ok(text.includes('会议室 A'));
});

test('契约 5：联系人 searchText 覆盖 nicknames / anniversaries / 组织 / 电话', () => {
  const obj = makeObj(SPEC_URNS.CONTACT, {
    title: '张三',
    organization: '拾光',
    phone: '13800000000',
    nicknames: ['三哥'],
    anniversaries: [{ label: '结婚纪念日', date: '2015-06-01' }],
    key_points: ['要点'],
  });
  const text = contactSchema.searchText!(obj);
  for (const token of ['三哥', '结婚纪念日', '拾光', '13800000000', '要点']) {
    assert.ok(text.includes(token), `联系人 searchText 缺 ${token}`);
  }
});

test('契约 5：自定义 searchText 覆盖数字 / 布尔 / 枚举 / 金额等全部字段', () => {
  const spec: SpecDefinition = {
    spec_urn: 'urn:shiguang:object:custom:booklist:1',
    schema_version: '1.0.0',
    title: '书单',
    description: '',
    payload_schema: {
      type: 'object',
      required: ['title'],
      properties: {
        title: { type: 'string', title: '标题' },
        author: { type: 'string', title: '作者' },
        status: { type: 'string', enum: ['想读', '在读', '读完'], title: '状态' },
        finished_at: { type: 'string', format: 'date', title: '读完日期' },
        rating: { type: 'number', title: '评分' },
        price: { type: 'number', format: 'money', title: '价格' },
        favorite: { type: 'boolean', title: '收藏' },
      },
    },
    actions: [],
    search_index: { title_field: 'title', body_fields: [], facet_fields: [] },
    merge_rules: { title: 'lww' },
  } as unknown as SpecDefinition;
  const schema = buildCustomSchema(spec);
  const obj = makeObj(spec.spec_urn, {
    title: '设计心理学',
    author: '唐·诺曼',
    status: '在读',
    finished_at: '2026-12-28',
    rating: 9.2,
    price: 59,
    favorite: true,
  });
  const text = schema.searchText!(obj);
  for (const token of ['唐·诺曼', '在读', '9.2', '¥59', '是', '12-28']) {
    assert.ok(text.includes(token), `自定义 searchText 缺 ${token}（实际：${text}）`);
  }
});

test('契约 5：待办 searchText 覆盖子任务文本 / 备注 / 地点', () => {
  const obj = makeObj(SPEC_URNS.TODO, {
    title: '待办',
    notes: '备注内容',
    location: '杭州',
    subtasks: [{ id: 's1', text: '子任务文本甲', done: false }],
  });
  const text = todoSchema.searchText!(obj);
  for (const token of ['备注内容', '杭州', '子任务文本甲']) {
    assert.ok(text.includes(token), `待办 searchText 缺 ${token}`);
  }
});

// ── 6. groupableFields / writableFields（分组能力 ≠ 可写能力） ─────────────

test('契约 6：只读对象 groupableFields 声明齐全（不被 writable:false 禁用）', () => {
  // 只读对象：bill / event / contact / note / custom
  for (const schema of [billSchema, eventSchema, contactSchema, noteSchema]) {
    assert.ok((schema.groupableFields?.length ?? 0) > 0, `${schema.label} 只读对象缺可分组字段声明`);
    assert.deepEqual(schema.writableFields, [], `${schema.label} 只读对象 writableFields 应为空`);
    assert.equal(schema.writeField, undefined, `${schema.label} 只读对象不应有 writeField`);
  }
  // 日程 time_bucket（filterOnly 派生只读字段）可分组
  assert.ok(eventSchema.groupableFields?.includes('time_bucket'), '日程 time_bucket 必须可分组');
  assert.ok(eventSchema.filterOnlyFields?.some((f) => f.key === 'time_bucket'));
  assert.ok(!eventSchema.fields.some((f) => f.key === 'time_bucket'), 'time_bucket 仍只进筛选');
  // 联系人 category（自由文本 boardField）可分组
  assert.ok(contactSchema.groupableFields?.includes('category'));
  // 视觉月份分组维度 + media_kind / review
  assert.ok(mediaSchema.groupableFields?.includes('captured_month'), '视觉缺月份分组维度');
  assert.ok(mediaSchema.groupableFields?.includes('media_kind'));
  assert.ok(mediaSchema.groupableFields?.includes('review'));
  assert.ok(mediaSchema.filterOnlyFields?.some((f) => f.key === 'captured_month'));
  // 账单 status / billing_cycle
  assert.ok(billSchema.groupableFields?.includes('status'));
  assert.ok(billSchema.groupableFields?.includes('billing_cycle'));
  // 自定义：enum 字段可分组且不带 writable:false
  const spec: SpecDefinition = {
    spec_urn: 'urn:shiguang:object:custom:movie:1',
    schema_version: '1.0.0',
    title: '影单',
    description: '',
    payload_schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        genre: { type: 'string', enum: ['剧情', '科幻'] },
      },
    },
    actions: [],
    search_index: { title_field: 'title', body_fields: [], facet_fields: [] },
    merge_rules: { title: 'lww' },
  } as unknown as SpecDefinition;
  const custom = buildCustomSchema(spec);
  const genre = custom.fields.find((f) => f.key === 'genre')!;
  assert.notEqual(genre.writable, false, '自定义 enum 不应被标 writable:false');
  assert.deepEqual(custom.writableFields, [], '自定义对象只读 → writableFields 为空');
  assert.ok(custom.groupableFields?.includes('genre'), '自定义 enum 字段应可分组');
});

test('契约 6：可写对象 writableFields 与 writeField 能力一致', () => {
  assert.deepEqual(todoSchema.writableFields, [], '无 onSetTodoStatus 时待办只读');
  assert.deepEqual(createTodoSchema({ onSetTodoStatus: () => {} }).writableFields, ['status']);
  assert.deepEqual(createTaskSchema({ onSetState: () => {} }).writableFields, ['status']);
  assert.deepEqual(createIdeaSchema({ onSetMaturity: () => {} }).writableFields, ['status']);
  assert.deepEqual(createMediaSchema({ onMarkReviewed: () => {} }).writableFields, ['review']);
  assert.deepEqual(createClipSchema({ onMarkReviewed: () => {} }).writableFields, ['review']);
  assert.deepEqual(createBillSchema({ onMarkPaid: () => {} }).writableFields, ['status']);
  // 写入口存在时字段仍保持原 writable 口径（账单/日程/联系人只读字段不因写入口变可拖）
  assert.equal(createBillSchema({ onMarkPaid: () => {} }).fields.find((f) => f.key === 'status')!.writable, false);
  assert.deepEqual(createEventSchema().writableFields, []);
  assert.deepEqual(createContactSchema().writableFields, []);
});

// ── 7. 展示 hook：renderTitleLeading / renderTitleBadges / renderFieldAffix / renderCover ──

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

test('契约 7：待办 hook — 行内勾选（renderTitleLeading）+ 子任务展开 + 完成态删除线 + due tone + 循环图标', () => {
  assert.equal(typeof todoSchema.renderTitleLeading, 'function');
  assert.equal(typeof todoSchema.renderFieldAffix, 'function');
  const open = makeObj(SPEC_URNS.TODO, { title: '写周报', status: 'open', priority: 'high' });
  const done = makeObj(SPEC_URNS.TODO, { title: '写周报', status: 'done' }, { object_id: 'obj_done' });
  // 勾选框（只读 schema：disabled）
  const leading = todoSchema.renderTitleLeading!(open, CTX);
  const checkbox = findEl(leading, (el) => el.type === ObjectCheckbox);
  assert.ok(checkbox, '待办 renderTitleLeading 应产出 ObjectCheckbox');
  assert.equal(checkbox!.props?.checked, false);
  assert.equal(checkbox!.props?.disabled, true, '未注入 onSetTodoStatus 时勾选框只读');
  // 注入写回调后可勾选，写回 done / open
  const writes: Array<[string, string]> = [];
  const writable = createTodoSchema({
    onSetTodoStatus: (obj, next) => void writes.push([obj.object_id, next]),
    isSubtasksExpanded: () => false,
    onToggleSubtasks: () => {},
  });
  const withSubtasks = makeObj(SPEC_URNS.TODO, {
    title: '带子任务',
    status: 'open',
    subtasks: [{ id: 's1', text: '子任务', done: false }],
  });
  const interactive = writable.renderTitleLeading!(withSubtasks, CTX);
  const cb2 = findEl(interactive, (el) => el.type === ObjectCheckbox)!;
  assert.equal(cb2.props?.disabled, false);
  (cb2.props?.onChange as () => void)();
  assert.deepEqual(writes[0], [withSubtasks.object_id, 'done']);
  const toggle = findEl(interactive, (el) => el.props?.['data-todo-subtask-toggle'] !== undefined);
  assert.ok(toggle, '有子任务且注入 onToggleSubtasks 时应渲染展开按钮');
  // 完成态标题删除线弱化（仅颜色/线）
  const closedTitle = todoSchema.renderFieldAffix!('title', done, CTX);
  const closedSpan = findEl(closedTitle, (el) => el.props?.['data-title-closed'] === 'true');
  assert.ok(closedSpan, '完成态标题应返回弱化标记');
  assert.match(String(closedSpan!.props?.className ?? ''), /line-through/);
  assert.equal(todoSchema.renderFieldAffix!('title', open, CTX), null, '未完成标题回退纯 fieldDisplay');
  // due_at 逾期 danger
  const overdueObj = makeObj(SPEC_URNS.TODO, { title: '逾期', status: 'open', due_at: '2026-12-20T09:00:00+08:00' });
  const dueAffix = todoSchema.renderFieldAffix!('due_at', overdueObj, CTX);
  assert.ok(findEl(dueAffix, (el) => el.props?.['data-due-tone'] === 'overdue'), '逾期 due_at 应有 danger tone');
  // recurrence 图标 + 下次时间
  const recObj = makeObj(SPEC_URNS.TODO, {
    title: '循环',
    status: 'open',
    recurrence_rule: { freq: 'daily', interval: 1, start_at: '2026-12-01T09:00:00+08:00' },
  });
  const recAffix = todoSchema.renderFieldAffix!('recurrence', recObj, CTX);
  const recCell = findEl(recAffix, (el) => el.props?.['data-recurrence-cell'] === 'true');
  assert.ok(recCell, '循环字段应产出图标 + 下次时间节点');
  assert.ok(JSON.stringify(recAffix).includes('下次'), '循环 affix 应含下次时间文案');
});

test('契约 7：待办 overdue 派生恢复三态（overdue / upcoming / none）', () => {
  const past = makeObj(SPEC_URNS.TODO, { title: '逾期', status: 'open', due_at: '2026-12-20T09:00:00+08:00' });
  const future = makeObj(SPEC_URNS.TODO, { title: '未逾期', status: 'open', due_at: '2027-01-05T09:00:00+08:00' });
  const none = makeObj(SPEC_URNS.TODO, { title: '无截止', status: 'open' });
  const donePast = makeObj(SPEC_URNS.TODO, { title: '已完成', status: 'done', due_at: '2026-12-20T09:00:00+08:00' });
  assert.equal(todoOverdueStateOf(past, NOW), 'overdue');
  assert.equal(todoOverdueStateOf(future, NOW), 'upcoming');
  assert.equal(todoOverdueStateOf(none, NOW), 'none');
  assert.equal(todoOverdueStateOf(donePast, NOW), 'upcoming', '终态待办不算逾期');
  assert.deepEqual(TODO_OVERDUE_OPTIONS.map((o) => o.value), ['overdue', 'upcoming', 'none']);
  assert.deepEqual(TODO_OVERDUE_OPTIONS.map((o) => o.label), ['已逾期', '未逾期', '无截止']);
  const overdueField = todoSchema.filterOnlyFields!.find((f) => f.key === 'overdue')!;
  assert.equal(overdueField.kind, 'derived');
  assert.equal(overdueField.display!(past), 'overdue');
  assert.equal(overdueField.display!(none), 'none');
});

test('契约 7：任务 hook — 完成态标题弱化 + taskTitle 搜索补充', () => {
  assert.equal(typeof taskSchema.renderFieldAffix, 'function');
  const done = makeObj(SPEC_URNS.TASK, { title: '任务甲', status: 'completed' });
  const running = makeObj(SPEC_URNS.TASK, { title: '任务乙', status: 'running' });
  const affix = taskSchema.renderFieldAffix!('title', done, CTX);
  assert.ok(findEl(affix, (el) => el.props?.['data-title-closed'] === 'true'), '完成态任务标题应弱化');
  assert.equal(taskSchema.renderFieldAffix!('title', running, CTX), null);
});

test('契约 7：灵感 / 笔记标题 Pin（renderTitleBadges）；笔记封面（renderCover + cover_ref / media_refs）', () => {
  const pinnedIdea = makeObj(SPEC_URNS.IDEA, { title: '念头', status: 'spark', pinned_at: '2026-12-20T00:00:00.000Z' });
  const plainIdea = makeObj(SPEC_URNS.IDEA, { title: '念头', status: 'spark' });
  assert.ok(findEl(ideaSchema.renderTitleBadges!(pinnedIdea, CTX), (el) => el.props?.['data-title-badge'] === 'pin'));
  assert.equal(ideaSchema.renderTitleBadges!(plainIdea, CTX), null);
  const pinnedNote = makeObj(SPEC_URNS.NOTE, { title: '笔记', pinned_at: '2026-12-20T00:00:00.000Z' });
  assert.ok(findEl(noteSchema.renderTitleBadges!(pinnedNote, CTX), (el) => el.props?.['data-title-badge'] === 'pin'));
  // 封面：cover_ref 优先，其次 media_refs；无 blob 时 renderCover 返回 null（回退首字封面）
  const blobs: Record<string, BlobRecord> = {
    cover: { blob_id: 'cover', mime_type: 'image/png', data_url: 'data:image/png;base64,AAAA' } as BlobRecord,
    inline: { blob_id: 'inline', mime_type: 'image/jpeg', data_url: 'data:image/jpeg;base64,BBBB' } as BlobRecord,
    doc: { blob_id: 'doc', mime_type: 'application/pdf', data_url: 'data:application/pdf;base64,CCCC' } as BlobRecord,
  };
  const coverObj = makeObj(SPEC_URNS.NOTE, { title: '有封面', cover_ref: 'cover', media_refs: ['doc', 'inline'] });
  assert.equal(noteCoverBlobOf(coverObj, blobs)?.blob_id, 'cover', 'cover_ref 优先');
  const refOnly = makeObj(SPEC_URNS.NOTE, { title: '媒体封面', media_refs: ['doc', 'inline'] });
  assert.equal(noteCoverBlobOf(refOnly, blobs)?.blob_id, 'inline', '跳过非图片 blob，取首个图片 media_ref');
  assert.equal(noteCoverBlobOf(makeObj(SPEC_URNS.NOTE, { title: '无封面' }), blobs), null);
  const withCover = createNoteSchema({ blobsById: blobs });
  const coverNode = withCover.renderCover!(coverObj);
  assert.ok(findEl(coverNode, (el) => el.type === 'img'), '笔记 renderCover 应输出封面 img');
  assert.equal(withCover.renderCover!(makeObj(SPEC_URNS.NOTE, { title: '无封面' })), null, '无封面回退首字封面');
  assert.equal(noteSchema.renderCover, undefined, '缺省 noteSchema 无封面注入 → 回退首字');
  // 外部注入 renderCover 优先
  const injected = createNoteSchema({ renderCover: () => 'CUSTOM_COVER' });
  assert.equal(injected.renderCover!(coverObj), 'CUSTOM_COVER');
});

test('契约 7：视觉封面（图片 + 类型图标 / 未回看角标）与月份分组维度', () => {
  const blobs: Record<string, BlobRecord> = {
    img: { blob_id: 'img', mime_type: 'image/png', data_url: 'data:image/png;base64,AAAA' } as BlobRecord,
  };
  const schema = createMediaSchema({ blobsById: blobs });
  const photo = makeObj(SPEC_URNS.MEDIA, {
    title: '照片',
    media_kind: 'photo',
    media_refs: ['img'],
    captured_at: '2026-12-29T09:30:00+08:00',
  });
  const cover = schema.renderCover!(photo);
  assert.ok(findEl(cover, (el) => el.type === 'img'), '视觉封面应输出图片');
  assert.ok(findEl(cover, (el) => el.props?.['data-media-kind-overlay'] === 'photo'), '封面应带类型图标角标');
  assert.ok(findEl(cover, (el) => el.props?.['data-media-unreviewed'] === 'true'), '未回看应带角标');
  const reviewed = makeObj(SPEC_URNS.MEDIA, {
    title: '已回看',
    media_kind: 'photo',
    media_refs: ['img'],
    reviewed_at: '2026-12-30T09:30:00+08:00',
  });
  const coverReviewed = schema.renderCover!(reviewed);
  assert.equal(findEl(coverReviewed, (el) => el.props?.['data-media-unreviewed'] === 'true'), null, '已回看不再显示未回看角标');
  // 无图片 blob → 类型图标占位
  const doc = makeObj(SPEC_URNS.MEDIA, { title: '文档', media_kind: 'document' });
  const iconCover = schema.renderCover!(doc);
  assert.ok(findEl(iconCover, (el) => el.props?.['data-media-cover'] === 'icon'), '无图片时应回退类型图标占位');
  // 月份维度（YYYY-MM）
  const monthField = mediaSchema.filterOnlyFields!.find((f) => f.key === 'captured_month')!;
  assert.equal(monthField.display!(photo), '2026-12');
  // media_kind affix（图标 + 中文 label）
  const affix = mediaSchema.renderFieldAffix!('media_kind', photo, CTX);
  assert.ok(findEl(affix, (el) => el.props?.['data-media-kind-affix'] === 'photo'));
  assert.ok(JSON.stringify(affix).includes('照片'));
});

test('契约 7：账单 hook — 已取消金额删除线 / 到期日逾期 tone', () => {
  const cancelled = makeObj(SPEC_URNS.BILL, { title: '旧订阅', amount: 9, currency: 'CNY', status: 'cancelled' });
  const strike = billSchema.renderFieldAffix!('amount', cancelled, CTX);
  assert.ok(findEl(strike, (el) => el.props?.['data-money-strike'] === 'true'), '取消耗金额应返回删除线弱化');
  assert.match(String(findEl(strike, (el) => el.props?.['data-money-strike'] === 'true')!.props?.className), /line-through/);
  const unpaid = makeObj(SPEC_URNS.BILL, { title: '房租', amount: 1280, currency: 'CNY', status: 'unpaid' });
  assert.equal(billSchema.renderFieldAffix!('amount', unpaid, CTX), null, '未取消金额回退纯 fieldDisplay');
  const overdueBill = makeObj(SPEC_URNS.BILL, {
    title: '房租',
    amount: 1280,
    status: 'unpaid',
    due_at: '2026-12-20',
  });
  const dueAffix = billSchema.renderFieldAffix!('due_at', overdueBill, CTX);
  assert.ok(findEl(dueAffix, (el) => el.props?.['data-due-tone'] === 'overdue'), '逾期扣款日应有 danger tone');
  const soonBill = makeObj(SPEC_URNS.BILL, { title: '房租', amount: 1280, status: 'unpaid', due_at: '2026-12-31' });
  assert.ok(findEl(billSchema.renderFieldAffix!('due_at', soonBill, CTX), (el) => el.props?.['data-due-tone'] === 'soon'));
});

test('契约 7：联系人 hook — 头像（renderTitleLeading）+ 我/已归档徽标 + 生日 affix', () => {
  const blobs: Record<string, BlobRecord> = {
    avatar: { blob_id: 'avatar', mime_type: 'image/png', data_url: 'data:image/png;base64,AAAA' } as BlobRecord,
  };
  const schema = createContactSchema({ blobsById: blobs });
  const self = makeObj(SPEC_URNS.CONTACT, { title: '我自己', is_self: true, avatar_ref: 'avatar', status: 'active' });
  const leading = schema.renderTitleLeading!(self, CTX);
  const avatar = findEl(leading, (el) => el.type === ContactAvatar);
  assert.ok(avatar, '联系人 renderTitleLeading 应产出 ContactAvatar');
  assert.equal((avatar!.props?.blob as BlobRecord | null)?.blob_id, 'avatar', '头像 blob 由 blobsById 注入');
  assert.equal(avatar!.props?.isSelf, true);
  const badges = schema.renderTitleBadges!(self, CTX);
  assert.ok(JSON.stringify(badges).includes('我'), '本人联系人应有「我」徽标');
  const archived = makeObj(SPEC_URNS.CONTACT, { title: '旧友', status: 'archived' });
  const archivedBadges = schema.renderTitleBadges!(archived, CTX);
  assert.ok(JSON.stringify(archivedBadges).includes('已归档'), '归档联系人应有已归档徽标');
  // 生日 affix：7 天内 → 🎂 + 还有 N 天 + accent
  const soon = makeObj(SPEC_URNS.CONTACT, { title: '甲', status: 'active', birthday: '1990-01-03' });
  const affix = schema.renderFieldAffix!('birthday', soon, CTX);
  const celebration = findEl(affix, (el) => el.props?.['data-celebration-days'] !== undefined);
  assert.ok(celebration, '近期生日应返回生日 affix');
  assert.equal(celebration!.props?.['data-celebration-days'], 3);
  assert.match(String(celebration!.props?.className ?? ''), /text-accent/);
  assert.ok(JSON.stringify(affix).includes('还有 3 天'));
  const far = makeObj(SPEC_URNS.CONTACT, { title: '乙', status: 'active', birthday: '1990-06-01' });
  assert.equal(schema.renderFieldAffix!('birthday', far, CTX), null, '非近期生日回退纯 fieldDisplay');
});

test('契约 7：日程 hook — priority affix（中文 label + 语义色）', () => {
  assert.equal(typeof eventSchema.renderFieldAffix, 'function');
  const urgent = makeObj(SPEC_URNS.EVENT, { title: '急事', status: 'scheduled', priority: 'urgent' });
  const affix = eventSchema.renderFieldAffix!('priority', urgent, CTX);
  assert.ok(findEl(affix, (el) => el.props?.['data-priority-affix'] === 'urgent'));
  assert.ok(JSON.stringify(affix).includes('紧急'));
  assert.equal(eventSchema.renderFieldAffix!('priority', makeObj(SPEC_URNS.EVENT, { title: '无' }), CTX), null);
  // priority options 覆盖 spec enum（low/normal/high/urgent）且中文
  const priority = eventSchema.fields.find((f) => f.key === 'priority')!;
  assert.deepEqual(
    priority.options?.map((o) => o.value).sort(),
    ['high', 'low', 'normal', 'urgent']
  );
  for (const opt of priority.options ?? []) assert.notEqual(opt.label, opt.value);
});

// ── 8. 自定义对象：非 string 数组字段不丢列 ───────────────────────────────

test('契约 8：自定义非 string 数组字段不再返回 null（number / boolean / enum / object items 均保留可读列）', () => {
  const spec: SpecDefinition = {
    spec_urn: 'urn:shiguang:object:custom:stats:1',
    schema_version: '1.0.0',
    title: '数据表',
    description: '',
    payload_schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        scores: { type: 'array', items: { type: 'number' }, title: '分数列表' },
        flags: { type: 'array', items: { type: 'boolean' }, title: '勾选列表' },
        levels: { type: 'array', items: { type: 'string', enum: ['低', '中', '高'] }, title: '等级列表' },
        people: {
          type: 'array',
          items: { type: 'object', properties: { name: { type: 'string' } } },
          title: '参与者',
        },
      },
    },
    actions: [],
    search_index: { title_field: 'title', body_fields: [], facet_fields: [] },
    merge_rules: { title: 'lww' },
  } as unknown as SpecDefinition;
  for (const key of ['scores', 'flags', 'levels', 'people']) {
    const mapped = customFieldFromProperty(spec, key, (spec.payload_schema.properties as Record<string, unknown>)[key]);
    assert.ok(mapped, `非 string 数组字段 ${key} 不应返回 null`);
  }
  const schema = buildCustomSchema(spec);
  const keys = schema.fields.map((f) => f.key);
  for (const key of ['scores', 'flags', 'levels', 'people']) {
    assert.ok(keys.includes(key), `自定义 schema 丢列：${key}`);
  }
  // object 类型 property 仍不可读 → 保持跳过
  assert.equal(customFieldFromProperty(spec, 'blob', { type: 'object' }), null);
  // 非 string 数组字段仍可读（不输出 [object Object]）
  const obj = makeObj(spec.spec_urn, {
    title: '数据',
    scores: [1, 2],
    flags: [true, false],
    levels: ['低', '高'],
    people: [{ name: '张三' }],
  });
  for (const def of schema.fields.filter((f) => ['scores', 'flags', 'levels', 'people'].includes(f.key))) {
    const d = fieldDisplay(def as unknown as FieldDef, obj.payload?.[def.key], CTX);
    assert.ok(!/\[object Object\]/.test(d.text), `${def.key} 输出 [object Object]`);
  }
});

// ── 9. 视觉 / 日程 既有字段行为不回退 ────────────────────────────────────

test('契约 9：日程 time_bucket 仍为派生筛选（今天 / 即将 / 已过）+ 只读看板分组字段', () => {
  const today = makeObj(SPEC_URNS.EVENT, { title: '今天', start_at: '2026-12-31T15:00:00+08:00' });
  assert.equal(eventTimeBucketOf(today, NOW), 'today');
  const derived = eventSchema.filterOnlyFields!.find((f) => f.key === 'time_bucket')!;
  assert.equal(derived.writable, false);
  assert.deepEqual(derived.options?.map((o) => o.label), ['今天', '即将', '已过']);
  assert.equal(eventSchema.boardField, 'time_bucket');
  // 日程全部数据字段只读（无 writable:true）
  for (const def of eventSchema.fields) assert.notEqual(def.writable, true, `日程 ${def.key} 不应可写`);
});

test('契约 9：媒体 / 剪藏 writeField 仍只认 review；媒体回看选项中文', () => {
  const reviewed: Array<string | null> = [];
  const media = createMediaSchema({ onMarkReviewed: (_obj, at) => void reviewed.push(at) });
  const obj = makeObj(SPEC_URNS.MEDIA, { title: '照片' });
  void media.writeField!(obj, 'review', 'reviewed');
  void media.writeField!(obj, 'review', 'unreviewed');
  void media.writeField!(obj, 'media_kind', 'receipt');
  assert.equal(reviewed.length, 2);
  assert.ok(reviewed[0] && !Number.isNaN(new Date(reviewed[0]).getTime()));
  assert.equal(reviewed[1], null);
  const clipObj = makeObj(SPEC_URNS.CLIP, { title: '剪藏', key_points: ['A', 'B'], progress: 0.6 });
  const clipProgress = clipSchema.fields.find((f) => f.key === 'progress')!;
  assert.equal(clipProgress.defaultHidden, undefined, '剪藏 progress 默认可见');
  const excerpt = clipSchema.fields.find((f) => f.key === 'excerpt')!;
  assert.equal(excerpt.display!(clipObj), 'A (+1)', '摘录展示首条要点 + 计数');
});

// ── 10. ALL: 字段 label 中文 & 枚举 options 非空 ──────────────────────────

test('契约 10：9 对象数据字段 label 中文非空 / 枚举 options 中文化 / 无 [object Object]（典型 obj）', () => {
  for (const [name, schema] of BUILTIN_SCHEMAS) {
    for (const def of schema.fields as ViewFieldDef<ShiguangObject>[]) {
      assert.ok(def.label.trim().length > 0, `${name}.${def.key} 缺中文列名`);
      if (def.kind === 'enum' || def.kind === 'status' || def.kind === 'priority') {
        assert.ok((def.options?.length ?? 0) > 0, `${name}.${def.key} 枚举缺 options`);
        for (const opt of def.options ?? []) {
          assert.ok(opt.label.trim().length > 0 && opt.label !== opt.value, `${name}.${def.key} 选项未中文化: ${opt.value}`);
        }
      }
    }
  }
});
