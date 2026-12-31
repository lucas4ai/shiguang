import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import { FIELD_KINDS, fieldDisplay } from '../../utils/fieldDisplay';
import {
  buildDefaultViewFor,
  defaultBuiltinViews,
  displayOf,
  filterDefsOf,
  filterValueOf,
  groupableFieldsOf,
  resolveViewFields,
  viewTypeAvailability,
} from '../../components/dataview/dataViewModel';
import {
  contactHasUpcomingCelebration,
  contactSchema,
  contactStatusOf,
  contactTitleOf,
  createContactSchema,
} from './contactSchema';

/**
 * Item 136 联系人 schema：姓名/状态/分组/生日等列保留 / 只读看板按分类分列 /
 * 派生「近期生日 / 纪念日」只进筛选。
 */
const NOW = new Date('2026-12-31T10:00:00+08:00');

function makeContact(payload: Record<string, unknown>, id = 'obj_contact'): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.CONTACT,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: (payload.tags as string[]) ?? [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '3000000000001-00001-test',
    created_at: '2026-12-01T02:00:00.000Z',
    updated_at: '2026-12-30T02:00:00.000Z',
  } as ShiguangObject;
}

const CTX = { now: NOW.getTime() };

test('contactSchema: 字段 kind 合法 / 状态中文 / 派生筛选项只进筛选', () => {
  assert.equal(contactSchema.specUrn, SPEC_URNS.CONTACT);
  assert.equal(contactSchema.label, '联系人');
  assert.equal(contactSchema.boardField, 'category');
  assert.equal(contactSchema.feedField, 'updated_at');
  assert.equal(contactSchema.timelineField, 'updated_at');
  for (const def of contactSchema.fields) {
    assert.ok(FIELD_KINDS.includes(def.kind as never), `${def.key} kind=${def.kind}`);
    assert.notEqual(def.kind, 'derived');
    assert.notEqual(def.writable, true, `${def.key} 只读对象不应可写`);
    if (def.kind === 'status') {
      assert.deepEqual(def.options?.map((o) => o.label), ['活跃', '已归档']);
    }
  }
  // 派生「近期生日 / 纪念日」只在 filterOnlyFields
  assert.ok(!contactSchema.fields.some((f) => f.key === 'upcoming_celebration'));
  assert.equal(contactSchema.filterOnlyFields![0]!.key, 'upcoming_celebration');
  assert.ok(filterDefsOf(contactSchema).some((e) => e.kind === 'derived' && e.def.key === 'upcoming_celebration'));
  const resolved = resolveViewFields(contactSchema, defaultBuiltinViews(contactSchema)[0]!);
  assert.ok(!resolved.order.includes('upcoming_celebration'));
  // 只读看板：按分类只读分列；Item 146：只读对象同样可分组（status 枚举 + boardField category 自由文本）
  const contactGroupable = groupableFieldsOf(contactSchema).map((f) => f.key);
  assert.ok(contactGroupable.includes('status'), '只读 status 可分组');
  assert.ok(contactGroupable.includes('category'), 'boardField 自由文本 category 可分组');
  assert.equal(viewTypeAvailability(contactSchema, 'board').available, true);
  assert.equal(contactSchema.writeField, undefined);
  const board = buildDefaultViewFor(contactSchema, 'board');
  assert.equal(board.groupBy, 'category');
});

test('contactSchema: 既有列保留（姓名/分类/电话/邮箱/组织/所在地/生日/标签）+ 中文展示', () => {
  const c = makeContact({
    title: ' 张三 ',
    status: 'active',
    category: '朋友',
    phone: '13800000000',
    email: 'zhang@example.com',
    organization: '拾光工作室',
    location: '杭州',
    birthday: '1995-01-02',
    summary: '高中同学，喜欢摄影。',
    tags: ['同学', '摄影'],
  });
  const field = (key: string) => contactSchema.fields.find((f) => f.key === key)!;
  const show = (key: string) => displayOf(contactSchema, field(key), c, CTX);

  assert.equal(contactTitleOf(c), '张三');
  assert.equal(contactStatusOf(c), 'active');
  assert.equal(show('title').text, '张三');
  assert.equal(show('status').text, '活跃');
  assert.equal(show('category').text, '朋友');
  assert.equal(show('phone').text, '13800000000');
  assert.equal(show('email').text, 'zhang@example.com');
  assert.equal(show('organization').text, '拾光工作室');
  assert.equal(show('location').text, '杭州');
  // 生日含出生年份 → fieldDisplay date 跨年档输出 YYYY-MM-DD（不输出 raw ISO 时间戳）
  assert.equal(show('birthday').text, '1995-01-02');
  assert.equal(show('birthday').align, 'right');
  assert.equal(show('tags').chips?.length, 2);
  assert.equal(show('summary').text, '高中同学，喜欢摄影。');

  const archived = makeContact({ title: '旧友', status: 'archived' }, 'obj_arch');
  assert.equal(contactStatusOf(archived), 'archived');
  assert.equal(displayOf(contactSchema, field('status'), archived, CTX).text, '已归档');
  const legacy = makeContact({ title: '未标记' }, 'obj_legacy');
  assert.equal(contactStatusOf(legacy), 'active', '缺省 status → active');

  // 零 raw 值扫描
  for (const def of contactSchema.fields) {
    const d = fieldDisplay(def as unknown as Parameters<typeof fieldDisplay>[0], def.display ? def.display(c) : c.payload?.[def.key], CTX);
    assert.ok(!/\[object Object\]/.test(d.text));
    assert.ok(!/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(d.text));
    assert.ok(!/^(active|archived)$/.test(d.text), `${def.key} raw=${d.text}`);
  }
});

test('contactSchema: 派生「近期生日 / 纪念日」筛选口径（7 天内 / 归档排除）', () => {
  const soon = makeContact({ title: '甲', status: 'active', birthday: '1990-01-03' }, 'c_soon');
  const far = makeContact({ title: '乙', status: 'active', birthday: '1990-06-01' }, 'c_far');
  const archived = makeContact({ title: '丙', status: 'archived', birthday: '1990-01-03' }, 'c_arch');
  assert.equal(contactHasUpcomingCelebration(soon, NOW), true);
  assert.equal(contactHasUpcomingCelebration(far, NOW), false);
  assert.equal(contactHasUpcomingCelebration(archived, NOW), false);
  assert.equal(filterValueOf(contactSchema, soon, 'upcoming_celebration'), 'true');
  assert.equal(filterValueOf(contactSchema, far, 'upcoming_celebration'), 'false');
  assert.equal(createContactSchema().boardField, 'category');
});
