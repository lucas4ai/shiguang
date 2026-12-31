import test from 'node:test';
import assert from 'node:assert/strict';
import type { ShiguangObject, SpecDefinition } from '@shiguang/core';
import { fieldDisplay, type FieldDef } from '../../utils/fieldDisplay';
import {
  buildCustomSchema,
  customFieldFromProperty,
  customSpecSignature,
} from './customSchema';
import { generateCustomSpec } from './customSpec';

const CUSTOM_URN = 'urn:shiguang:object:custom:booklist:1';

const customSpec: SpecDefinition = {
  spec_urn: CUSTOM_URN,
  schema_version: '1.0.0',
  title: '书单',
  description: '用户自定义对象：书单',
  payload_schema: {
    type: 'object',
    required: ['title'],
    properties: {
      title: { type: 'string', title: '标题' },
      author: { type: 'string', title: '作者' },
      status: {
        type: 'string',
        enum: ['想读', '在读', '读完'],
        title: '阅读状态',
      },
      finished_at: { type: 'string', format: 'date', title: '读完日期' },
      added_at: { type: 'string', format: 'date-time', title: '收藏时间' },
      rating: { type: 'number', title: '评分' },
      price: { type: 'number', format: 'money', title: '价格' },
      favorite: { type: 'boolean', title: '收藏' },
      review: { type: 'string', format: 'textarea', title: '读后感' },
      tags: { type: 'array', items: { type: 'string' }, title: '标签' },
      authors: { type: 'array', items: { type: 'string' }, title: '合著者' },
      meta: { type: 'object', title: '元数据' },
    },
    additionalProperties: true,
  },
  actions: [],
  search_index: { title_field: 'title', body_fields: ['author'], facet_fields: [] },
  merge_rules: { title: 'lww' },
} as unknown as SpecDefinition;

function book(id: string, payload: Record<string, unknown>, tags: string[] = []): ShiguangObject {
  return {
    object_id: id,
    spec_urn: CUSTOM_URN,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags,
    privacy: { local_only: false, allow_vector: true },
    payload: { title: id, ...payload },
    field_locks: {},
    version_hlc: '0000000000001-00000-item137',
    created_at: '2026-12-20T02:00:00.000Z',
    updated_at: '2026-12-31T02:00:00.000Z',
  };
}

test('customSchema: 通用工厂把配方 property 映射为字段 kind（string→text / date / datetime / enum+options / tags / number / money / bool / longtext）', () => {
  const schema = buildCustomSchema(customSpec);
  assert.equal(schema.specUrn, CUSTOM_URN);
  assert.equal(schema.label, '书单');
  const byKey = new Map(schema.fields.map((f) => [f.key, f]));
  assert.deepEqual(
    schema.fields.map((f) => `${f.key}:${f.kind}`),
    [
      'title:text',
      'author:text',
      'status:enum',
      'finished_at:date',
      'added_at:datetime',
      'rating:number',
      'price:money',
      'favorite:bool',
      'review:longtext',
      'tags:tags',
      'authors:tags',
      'updated_at:datetime',
    ],
    'title 恒首列 / 未知 object 跳过 / tags 不重复追加 / updated_at 兜底'
  );
  // enum → 中文 options（值即用户输入标签）
  assert.deepEqual(byKey.get('status')!.options?.map((o) => o.label), ['想读', '在读', '读完']);
  // Item 146：enum 不再标 writable:false；只读由 writableFields: [] + 无 writeField 表达（枚举仍可分组）
  assert.equal(byKey.get('status')!.writable, undefined, 'enum 不 writable:false');
  assert.deepEqual(schema.writableFields, [], '只读对象 writableFields 为空');
  assert.equal(schema.writeField, undefined, '只读对象无写入口');
  assert.equal(schema.boardField, 'status', '看板默认分组 = 第一个 enum 字段');
  assert.equal(schema.timelineField, 'finished_at', '时间线默认 = 第一个 date/datetime 字段');
  assert.equal(schema.feedField, 'updated_at');
  assert.equal(byKey.get('updated_at')!.defaultHidden, true);
  assert.equal(byKey.get('review')!.maxChars, 60);
  // 派生筛选：有标签
  assert.equal((schema.filterOnlyFields ?? []).map((f) => `${f.key}:${f.kind}`).join('|'), 'has_tags:derived');
  assert.equal(schema.filterOnlyFields![0]!.display!(book('b1', {}, ['文学'])), true);
  assert.equal(schema.filterOnlyFields![0]!.display!(book('b2', {}, [])), false);
});

test('customSchema: 标题缺省 / 无 tags property 时补信封标签 / 无 enum 无日期时安全回退', () => {
  const plain: SpecDefinition = {
    spec_urn: 'urn:shiguang:object:custom:plain:1',
    schema_version: '1.0.0',
    title: '',
    description: '',
    payload_schema: {
      type: 'object',
      required: ['title'],
      properties: { title: { type: 'string' }, note: { type: 'string' } },
    },
    actions: [],
    search_index: { title_field: 'title', body_fields: [], facet_fields: [] },
    merge_rules: { title: 'lww' },
  } as unknown as SpecDefinition;
  const schema = buildCustomSchema(plain);
  assert.equal(schema.label, '自定义对象');
  assert.deepEqual(
    schema.fields.map((f) => `${f.key}:${f.kind}`),
    ['title:text', 'note:text', 'tags:tags', 'updated_at:datetime']
  );
  assert.equal(schema.boardField, undefined, '无 enum → board 只读无分组字段');
  assert.equal(schema.timelineField, 'updated_at');
  // 未注册 / 缺失 spec：仍有最小可用 schema（不崩）
  const missing = buildCustomSchema(null, { specUrn: CUSTOM_URN });
  assert.equal(missing.specUrn, CUSTOM_URN);
  assert.equal(missing.label, '自定义对象');
  assert.deepEqual(missing.fields.map((f) => f.key), ['title', 'tags', 'updated_at']);
  assert.equal(missing.getTitle(book('未命名', {})), '未命名');
  assert.equal(missing.getTitle(book('x', { title: '  ' })), '未命名');
});

test('customSchema: 展示经 fieldDisplay — 无 [object Object] / raw 枚举 / ISO；中文枚举与日期格式化', () => {
  const schema = buildCustomSchema(customSpec);
  const obj = book(
    '设计心理学',
    {
      author: '唐·诺曼',
      status: '在读',
      finished_at: '2026-12-28',
      added_at: '2026-12-20T09:00:00+08:00',
      rating: 9.2,
      price: 59,
      favorite: true,
      review: '第一行读后感\n第二行读后感',
    },
    ['心理学', '设计']
  );
  const ctx = { now: Date.parse('2026-12-31T12:00:00+08:00') };
  const show = (key: string) => {
    const def = schema.fields.find((f) => f.key === key)!;
    const raw = key === 'title' ? undefined : obj.payload?.[key];
    const value = def.display ? def.display(obj) : key === 'tags' ? obj.tags : def.key === 'title' ? schema.getTitle(obj) : raw;
    return fieldDisplay(def as unknown as FieldDef, value, ctx);
  };
  assert.equal(show('status').text, '在读');
  assert.equal(show('finished_at').text, '12-28');
  assert.equal(show('added_at').text, '12-20 09:00');
  assert.equal(show('price').text, '¥59');
  assert.equal(show('favorite').text, '是');
  assert.equal(show('tags').chips?.map((c) => c.label).join('/'), '心理学/设计');
  for (const def of schema.fields) {
    const value = def.display
      ? def.display(obj)
      : def.key === 'tags'
        ? obj.tags
        : def.key === 'title'
          ? schema.getTitle(obj)
          : obj.payload?.[def.key];
    const text = fieldDisplay(def as unknown as FieldDef, value as unknown, ctx).text;
    assert.ok(!/\[object Object\]/.test(text), `${def.key} 输出 [object Object]`);
    assert.ok(!/\b20\d\d-\d\d-\d\dT\d\d/.test(text), `${def.key} 输出 raw ISO: ${text}`);
  }
  // 未知枚举值 → 未设置（不输出 raw value）
  const drift = book('漂移值', { status: 'archived_raw' });
  const statusDef = schema.fields.find((f) => f.key === 'status')!;
  assert.equal(fieldDisplay(statusDef as unknown as FieldDef, drift.payload?.status, ctx).text, '未设置');
});

test('customSchema: 配方增删字段 → 签名与 schema 跟随（generateCustomSpec 生成的真实配方同源）', () => {
  const generated = generateCustomSpec({
    name: '影单',
    slug: 'movielist',
    fields: [
      { name: 'director', label: '导演', type: 'text' },
      { name: 'genre', label: '类型', type: 'enum', options: ['剧情', '科幻'] },
      { name: 'watched_on', label: '看片日期', type: 'date' },
      { name: 'score', label: '评分', type: 'number' },
    ],
  });
  const before = buildCustomSchema(generated);
  assert.deepEqual(
    before.fields.map((f) => `${f.key}:${f.kind}`),
    ['title:text', 'director:text', 'genre:enum', 'watched_on:date', 'score:number', 'tags:tags', 'updated_at:datetime']
  );
  assert.equal(before.boardField, 'genre');
  assert.equal(before.timelineField, 'watched_on');
  assert.deepEqual(before.fields.find((f) => f.key === 'genre')!.options?.map((o) => o.label), ['剧情', '科幻']);

  // 增删字段后的配方：签名变化 → schema 字段跟随
  const updated = generateCustomSpec({
    name: '影单',
    slug: 'movielist',
    fields: [
      { name: 'director', label: '导演', type: 'text' },
      { name: 'memo', label: '备注', type: 'text' },
      { name: 'watched_on', label: '看片日期', type: 'date' },
    ],
  });
  assert.notEqual(customSpecSignature(generated), customSpecSignature(updated));
  const after = buildCustomSchema(updated);
  assert.equal(after.fields.some((f) => f.key === 'genre'), false, '删除的 enum 字段从 schema 消失');
  assert.equal(after.fields.some((f) => f.key === 'memo'), true, '新增字段进入 schema');
  assert.equal(after.boardField, undefined, '无 enum → board 分组字段清空');
  assert.equal(after.timelineField, 'watched_on');
  assert.equal(customSpecSignature(null), 'missing');
  // 单 property 映射纯函数：无法映射时返回 null
  assert.equal(customFieldFromProperty(generated, 'title', { type: 'string' }), null);
  assert.equal(customFieldFromProperty(generated, 'blob', { type: 'object' }), null);
});
