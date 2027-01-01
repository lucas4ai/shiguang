import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { ShiguangObject } from '@shiguang/core';
import {
  ensureDefaultViews,
  groupRowsByField,
  migrateViewsV2,
  defaultViewsFor,
} from '../components/dataview/dataViewModel';
import {
  billOverdueStateOf,
  billSchema,
  billStoredStatusOf,
} from '../features/bill/billSchema';
import { NOTE_STATUS_OPTIONS, noteSchema, noteStatusOf } from '../features/note/noteSchema';
import { ideaSchema } from '../features/idea/ideaSchema';
import { mediaSchema } from '../features/media/mediaSchema';
import { contactSchema } from '../features/contact/contactSchema';
import { todoSchema } from '../features/todo/todoSchema';
import { eventSchema } from '../features/event/eventSchema';
import { taskSchema } from '../features/task/taskSchema';
import { ObjectCreatedDetail, OBJECT_CREATED_EVENT } from '../features/ObjectPage';
import { TYPE_SCALE } from './typography';

/**
 * Item 159（DataView 收尾补丁 · 独立复验剩余真实 fail 清零）回归：
 * A. 迁移 / 偏好读写（A 线）：旧列种子并入未改动的默认视图（幂等）+ 首访渲染同步收敛；
 * B. schema / 枚举口径（B 线）：账单 status 存储态 + 派生 overdue 三态；笔记 published 曾用别名；
 *    idea.reminder_at / media.reviewed_at 归 filterOnlyFields（kind=datetime）；
 * C. 排版（C 线）：composer 14/24（无 leading-relaxed）、总览卡 14/500/24（无 leading-5）、
 *    卡片标题 token 14/500、新建行按钮 32 高 14/24/500；
 * D. 契约锚点：data-title-check / data-field-affix="<kind>" / data-title-badge="avatar"；
 * E. 157 遗留接线：移动卡片行选择 checkbox + 新建行后 App objects 切片合并。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');

const obj = (specUrn: string, payload: Record<string, unknown>, id = 'obj_1') =>
  ({
    object_id: id,
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '1',
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
  }) as unknown as ShiguangObject;

const TODO_URN = 'urn:shiguang:object:todo:1';
const BILL_URN = 'urn:shiguang:object:bill:1';
const NOTE_URN = 'urn:shiguang:object:note:1';

// ── A. A 线：迁移种子并入 + 首访同步 ────────────────────────────────────────

test('159-A1: 旧列键种子并入「未改动的默认视图」（升级后列顺序不丢；幂等）', () => {
  // 场景：boot 恢复 last_view 先以空种子落库默认 table（order=[]），旧 shiguang_columns_* 随后才可读。
  const pristine = defaultViewsFor(taskSchema, {});
  assert.equal(pristine[0]!.id, 'table');
  assert.deepEqual(pristine[0]!.fields.order, []);
  const seedOrder = ['title', 'permission_scope', 'artifacts', 'logs', 'content', 'updated_at'];
  const seed = { columnsOrder: seedOrder };
  const merged = migrateViewsV2(taskSchema, pristine, seed);
  assert.deepEqual(
    merged[0]!.fields.order.slice(0, seedOrder.length),
    seedOrder,
    '旧列序并回未改动的默认视图（剩余字段追在后面）'
  );
  // 幂等：同一输入二次运行结果相同
  const twice = migrateViewsV2(taskSchema, merged, seed);
  assert.deepEqual(twice.map((v) => v.id), merged.map((v) => v.id));
  assert.deepEqual(twice[0]!.fields.order, merged[0]!.fields.order);
  // 空集合（首次落库路径）本就带种子
  assert.deepEqual(
    ensureDefaultViews(taskSchema, [], seed)[0]!.fields.order.slice(0, seedOrder.length),
    seedOrder
  );
});

test('159-A2: 用户改过的视图不得被旧种子覆盖（并入只对 pristine 默认视图生效）', () => {
  const pristine = defaultViewsFor(taskSchema, {});
  const userView = {
    ...pristine[0]!,
    fields: { ...pristine[0]!.fields, order: ['title', 'status', 'updated_at'] },
  };
  const views = [userView, ...pristine.slice(1)];
  const merged = migrateViewsV2(taskSchema, views, { columnsOrder: ['title', 'content'] });
  const table = merged.find((v) => v.id === 'table')!;
  assert.deepEqual(table.fields.order, ['title', 'status', 'updated_at'], '用户列序保留');
  // 空种子不改变任何视图
  assert.deepEqual(migrateViewsV2(taskSchema, pristine, {}), pristine);
});

test('159-A3: 首访渲染同步收敛（useDataViewPrefs 在渲染期跑 ensureDefaultViews，而非仅 effect）', () => {
  const prefSrc = read('src/components/dataview/useDataViewPrefs.ts');
  // 首次渲染的 views 来自缓存 + 同步幂等收敛（不是只读缓存原值）
  assert.match(prefSrc, /const cachedViews = cache\?\.views\[schema\.specUrn\];/);
  assert.match(
    prefSrc,
    /const views = useMemo\(\(\) => \{[\s\S]{0,260}ensureDefaultViews\(schema, cachedViews, seed, \{[\s\S]{0,80}activeViewId: readSavedViewId\(schema\),/
  );
  assert.match(prefSrc, /return sameViews\(cachedViews, next\) \? cachedViews : next;/);
  // 持久化仍由 ready 后 effect 写回 data_views_v2（不改存储口径）
  assert.match(prefSrc, /if \(!sameViews\(current, next\)\) \{\s*setSpecViews\(schemaNow\.specUrn, next\);/);
});

test('159-A4: 旧 6 内置收敛为默认集 — 笔记 [list, gallery]（首访即可见）', () => {
  const legacyIds = ['table', 'board', 'list', 'gallery', 'feed', 'timeline'];
  const legacy = defaultViewsFor(noteSchema, {}).filter((v) => legacyIds.includes(v.id));
  // 旧六内置：默认集以外的为 pristine（未改动）→ 收敛
  const converged = ensureDefaultViews(noteSchema, legacy, {});
  assert.deepEqual(converged.map((v) => v.id), ['list', 'gallery']);
  assert.equal(converged.find((v) => v.id === 'gallery')!.type, 'gallery');
});

// ── B. B 线：schema / 枚举口径 ──────────────────────────────────────────────

test('159-B1: 账单 status 只展示存储态（unpaid/paid/cancelled），派生 overdue 只进筛选三态', () => {
  const options = billSchema.fields.find((f) => f.key === 'status')!.options ?? [];
  assert.deepEqual(
    options.map((o) => o.label),
    ['未支付', '已支付', '已取消'],
    'status 不再混入派生 overdue（§24.5.1 #5 / §24.8.1）'
  );
  const overdue = obj(BILL_URN, { title: '房租', status: 'unpaid', due_at: '2020-01-01' }, 'b1');
  const paid = obj(BILL_URN, { title: '会员', status: 'paid', due_at: '2020-01-01' }, 'b2');
  const cancelled = obj(BILL_URN, { title: '旧订阅', status: 'cancelled', due_at: '2020-01-01' }, 'b3');
  const noDue = obj(BILL_URN, { title: '无扣款日', status: 'unpaid' }, 'b4');
  assert.equal(billStoredStatusOf(overdue), 'unpaid', '逾期未付仍归 unpaid（分组口径与冻结 seed/MATRIX 一致）');
  // 分组桶 = 存储态
  const buckets = groupRowsByField(billSchema, [overdue, paid, cancelled], 'status');
  assert.deepEqual(
    buckets.map((b) => `${b.value}:${b.items.length}`),
    ['unpaid:1', 'paid:1', 'cancelled:1']
  );
  // 派生三态（filterOnlyFields）
  const derived = (billSchema.filterOnlyFields ?? []).find((f) => f.key === 'overdue');
  assert.ok(derived, 'bill.filterOnlyFields 含派生 overdue');
  assert.equal(derived!.kind, 'derived');
  assert.deepEqual(derived!.options?.map((o) => `${o.value}:${o.label}`), [
    'overdue:已逾期',
    'upcoming:未逾期',
    'none:无截止',
  ]);
  const now = new Date('2026-12-31T00:00:00+08:00');
  assert.equal(billOverdueStateOf(overdue, now), 'overdue');
  assert.equal(billOverdueStateOf(paid, now), 'overdue', '已付但扣款日已过仍属派生逾期（tone/筛选独立于 status）');
  assert.equal(billOverdueStateOf(cancelled, now), 'none', '已取消不计逾期');
  assert.equal(billOverdueStateOf(noDue, now), 'none', '无扣款日 → none');
  const upcoming = obj(BILL_URN, { title: '下月', status: 'unpaid', due_at: '2027-01-05' }, 'b5');
  assert.equal(billOverdueStateOf(upcoming, now), 'upcoming');
  // 派生字段不进数据列 / 字段配置
  assert.equal(billSchema.fields.some((f) => f.key === 'overdue'), false);
});

test('159-B2: 笔记 seed 曾用别名 published 保留为可读/可分组/可筛选状态（不静默回退 draft）', () => {
  assert.ok(
    NOTE_STATUS_OPTIONS.some((o) => o.value === 'published' && o.label === '已发布'),
    'options 含曾用别名 published（已发布）'
  );
  const published = obj(NOTE_URN, { title: '已发布笔记', status: 'published' }, 'n1');
  const draft = obj(NOTE_URN, { title: '草稿', status: 'draft' }, 'n2');
  assert.equal(noteStatusOf(published), 'published');
  assert.equal(noteStatusOf(draft), 'draft');
  assert.equal(noteStatusOf(obj(NOTE_URN, { title: '非法值', status: 'weird' }, 'n3')), 'draft');
  const buckets = groupRowsByField(noteSchema, [published, draft, published], 'status');
  assert.deepEqual(
    buckets.map((b) => `${b.label}:${b.items.length}`),
    ['草稿:1', '撰写中:0', '已定稿:0', '已归档:0', '已发布:2']
  );
});

test('159-B3: idea.reminder_at / media.reviewed_at 归 filterOnlyFields（kind=datetime），不进数据列', () => {
  const ideaReminder = (ideaSchema.filterOnlyFields ?? []).find((f) => f.key === 'reminder_at');
  const mediaReviewed = (mediaSchema.filterOnlyFields ?? []).find((f) => f.key === 'reviewed_at');
  assert.equal(ideaReminder?.kind, 'datetime');
  assert.equal(mediaReviewed?.kind, 'datetime');
  assert.equal(ideaSchema.fields.some((f) => f.key === 'reminder_at'), false);
  assert.equal(mediaSchema.fields.some((f) => f.key === 'reviewed_at'), false);
  // 仍可作筛选（filterOnlyFields 出口）
  assert.equal(typeof mediaReviewed?.display, 'function');
});

// ── C. C 线：排版 ───────────────────────────────────────────────────────────

test('159-C1: AI composer 四层输入统一 14/24（删除 leading-relaxed 22.75）', () => {
  const composer = read('src/features/CaptureComposer.tsx');
  assert.equal((composer.match(/leading-relaxed/g) ?? []).length, 0, '不得再出现 leading-relaxed');
  for (const hook of ['sg-mention-layer', 'sg-composer-textarea', 'mirrorRef', 'showAnimatedHint']) {
    assert.ok(composer.includes(hook), `composer 保留 ${hook}`);
  }
  // 手机 16/24 平台例外仍走既有断点输入控件规则（不写行高覆盖；验收 typography 脚本实测 16/24）
  assert.equal((read('src/features/CaptureComposer.tsx').match(/leading-[a-z0-9[\]]+/g) ?? []).length, 0, 'composer 不再写死行高工具类');
});

test('159-C2: 对象总览卡 + 卡片标题 token 收敛 14/500/24（无 16、无未登记行高）', () => {
  const overview = read('src/components/ObjectOverviewCard.tsx');
  assert.match(overview, /truncate text-body font-medium text-ink/);
  assert.match(overview, /truncate text-body text-ink-secondary/);
  assert.ok(!/leading-5/.test(overview), '总览卡不得再用未登记行高 leading-5（20px）');
  assert.ok(!/text-title/.test(overview), '总览卡不得 16');
  assert.match(TYPE_SCALE.cardTitle, /text-body font-medium/);
  // §26.3 单卡 ≤88：14/24 行高下 3 行 + 内边距 12 会到 93 → 垂直内边距 8（实测 87）
  assert.match(overview, /rounded-lg border border-line bg-surface px-3 py-2/);
  const card = read('src/components/ObjectCard.tsx');
  assert.ok(!/compactBoard \? 'text-title/.test(card), '看板紧凑卡标题不再 16');
});

test('159-C3: 表格「+ 新建行」按钮走 32 高档 14/24/500（与主列 14/500 口径一致）', () => {
  const table = read('src/components/dataview/DataViewTable.tsx');
  const block = table.slice(table.indexOf('data-dataview-new-row'), table.indexOf('data-dataview-new-row') + 900);
  assert.match(block, /inline-flex h-8 w-full items-center gap-1\.5 rounded-sm px-1 text-body font-medium/);
  assert.ok(!/h-8 w-full[^"]*text-meta/.test(block), '新建行按钮不得 12 档（32 高 → 14/24/500）');
});

// ── D. 契约锚点 ─────────────────────────────────────────────────────────────

const el = (node: unknown, pred: (props: Record<string, unknown>) => boolean): boolean => {
  const walk = (child: unknown): boolean => {
    if (!child) return false;
    if (Array.isArray(child)) return child.some(walk);
    if (typeof child !== 'object') return false;
    const c = child as Record<string, unknown>;
    const props = c.props as Record<string, unknown> | undefined;
    if (props && pred(props)) return true;
    return walk(props?.children ?? c.children);
  };
  return walk(node);
};

test('159-D1: 冻结 DOM 契约钩子 — data-title-check / data-title-badge=avatar / data-field-affix=<kind>', () => {
  const ctx = { now: Date.parse('2026-12-31T12:00:00+08:00'), tz: 'Asia/Shanghai' };
  const todo = obj(TODO_URN, { title: '待办', status: 'open' }, 't1');
  assert.ok(
    el(todoSchema.renderTitleLeading?.(todo, ctx), (p) => p['data-title-check'] !== undefined),
    '待办标题前完成勾选带 data-title-check（contract.mjs titleCheck）'
  );
  const contact = obj('urn:shiguang:object:contact:1', { title: '旧友', status: 'archived' }, 'c1');
  assert.ok(
    el(contactSchema.renderTitleLeading?.(contact, ctx), (p) => p['data-title-badge'] === 'avatar'),
    '联系人头像前导带 data-title-badge="avatar"'
  );
  // 字段 affix 依次带 data-field-affix="<kind>"
  const bill = obj(BILL_URN, { title: '房租', status: 'unpaid', amount: 100, due_at: '2020-01-01' }, 'b1');
  assert.ok(el(billSchema.renderFieldAffix?.('due_at', bill, ctx), (p) => p['data-field-affix'] === 'due-tone'));
  const cancelledBill = obj(BILL_URN, { title: '旧', status: 'cancelled', amount: 9 }, 'b2');
  assert.ok(el(billSchema.renderFieldAffix?.('amount', cancelledBill, ctx), (p) => p['data-field-affix'] === 'money-strike'));
  const event = obj('urn:shiguang:object:event:1', { title: '会', status: 'scheduled', priority: 'urgent' }, 'e1');
  assert.ok(el(eventSchema.renderFieldAffix?.('priority', event, ctx), (p) => p['data-field-affix'] === 'priority'));
  const media = obj('urn:shiguang:object:media:1', { title: '照片', media_kind: 'photo' }, 'm1');
  assert.ok(el(mediaSchema.renderFieldAffix?.('media_kind', media, ctx), (p) => p['data-field-affix'] === 'media-kind'));
  const soon = obj('urn:shiguang:object:contact:1', { title: '甲', status: 'active', birthday: '1990-01-02' }, 'c2');
  assert.ok(el(contactSchema.renderFieldAffix?.('birthday', soon, ctx), (p) => p['data-field-affix'] === 'celebration'));
});

// ── E. 157 遗留接线 ────────────────────────────────────────────────────────

test('159-E1: 移动卡片行选择 checkbox（同一 handleRowSelect / data-row-select 出口）', () => {
  const table = read('src/components/dataview/DataViewTable.tsx');
  const cardStart = table.indexOf('data-dataview-table-cards');
  const cards = table.slice(cardStart, table.indexOf('桌面 ≥md', cardStart));
  assert.match(cards, /data-row-select=\{id\}/, '移动卡片复选框带 data-row-select（同 id）');
  assert.match(cards, /data-row-select-mobile/, '移动卡片复选框可区分（不改变桌面脚本索引语义）');
  assert.match(cards, /handleRowSelect\(id, \{/, '复用同一选择语义（Shift 范围 / Ctrl·Cmd 追加）');
  assert.match(cards, /selectionOn \? \(/, '跟随选择开关（关闭即隐藏）');
  // 卡片 chevron 仍在标题/字段之后（uiItem81 不回归）
  assert.ok(cards.indexOf('<ChevronRight') > cards.indexOf('<FieldCell'), 'chevron 仍在右端');
});

test('159-E2: `+ 新建行` 创建后 App objects 切片合并（事件 → refreshObjectSlices）', () => {
  const page = read('src/features/ObjectPage.tsx');
  const app = read('src/App.tsx');
  assert.ok(page.includes(OBJECT_CREATED_EVENT));
  assert.match(page, /window\.dispatchEvent\(\s*new CustomEvent<ObjectCreatedDetail>\(OBJECT_CREATED_EVENT/);
  assert.match(app, /window\.addEventListener\(OBJECT_CREATED_EVENT, onObjectCreated\)/);
  assert.match(app, /void refreshObjectSlices\(objectId, detail\?\.op \? \[detail\.op\] : undefined\)/);
  assert.match(app, /window\.removeEventListener\(OBJECT_CREATED_EVENT, onObjectCreated\)/);
  // 类型契约：detail 携带 object + op（沿用既有单对象 patch 路径，不整表重读）
  const detail: ObjectCreatedDetail = {
    object: obj(TODO_URN, { title: '新行', status: 'open' }, 'new_1'),
    op: {
      op_id: 'op_1',
      object_id: 'new_1',
      spec_urn: TODO_URN,
      hlc: '1',
      device_id: 'dev',
      app_id: 'shiguang-web',
      actor_kind: 'human',
      op_type: 'set',
      path: 'payload',
      merge_hint: 'lww',
      value_json: '{}',
      created_at: '2026-12-31T00:00:00.000Z',
    },
  };
  assert.equal(detail.object.object_id, 'new_1');
});
