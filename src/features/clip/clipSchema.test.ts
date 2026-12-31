import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import { fieldDisplay, type FieldDef } from '../../utils/fieldDisplay';
import { CLIP_FIELDS, clipSchema, createClipSchema } from './clipSchema';
import { clipReviewCounts, isClipReviewed } from './clipUtils';

function clip(id: string, payload: Record<string, unknown>, extra: Partial<ShiguangObject> = {}): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.CLIP,
    schema_version: '1.2.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: id, source_url: 'https://example.com/a', ...payload },
    field_locks: {},
    version_hlc: '0000000000001-00000-item137',
    created_at: '2026-12-20T02:00:00.000Z',
    updated_at: '2026-12-31T02:00:00.000Z',
    ...extra,
  };
}

const display = (key: string, obj: ShiguangObject, ctx = { now: Date.parse('2026-12-31T12:00:00+08:00') }) => {
  const def = CLIP_FIELDS.find((f) => f.key === key)!;
  const value = def.display ? def.display(obj) : obj.payload?.[key];
  return fieldDisplay(def as unknown as FieldDef, value, ctx);
};

test('clipSchema: 字段口径（标题 / 回看 / 站点 / 摘录 / 存档 / 标签 / 收藏时间 / 来源链接 / 进度 / 快照 / 更新时间）', () => {
  assert.equal(clipSchema.specUrn, SPEC_URNS.CLIP);
  assert.equal(clipSchema.label, '剪藏');
  assert.equal(clipSchema.boardField, 'review');
  assert.equal(clipSchema.timelineField, 'captured_at');
  assert.equal(clipSchema.feedField, 'updated_at');
  assert.deepEqual(
    CLIP_FIELDS.map((f) => `${f.key}:${f.kind}`),
    [
      'title:text',
      'review:status',
      'site_name:text',
      'excerpt:longtext',
      'archive:enum',
      'tags:tags',
      'captured_at:datetime',
      'source_url:url',
      'progress:progress',
      'key_points:tags',
      'content:longtext',
      'reviewed_at:datetime',
      'updated_at:datetime',
    ]
  );
  assert.equal(CLIP_FIELDS.filter((f) => f.defaultHidden).map((f) => f.key).join('|'), 'key_points|content|reviewed_at|updated_at');
  assert.equal(CLIP_FIELDS.find((f) => f.key === 'progress')!.defaultHidden, undefined, 'Item 146：progress 默认可见');
  // 派生筛选只进筛选面板
  assert.equal((clipSchema.filterOnlyFields ?? []).map((f) => `${f.key}:${f.kind}`).join('|'), 'has_excerpt:derived');
  assert.equal(CLIP_FIELDS.some((f) => f.kind === 'derived' || f.derived), false);
});

test('clipSchema: 展示经 fieldDisplay — 中文枚举 / 短日期 / 摘录摘要 / 站点与来源链接，无 raw 值', () => {
  const reviewed = clip('c1', {
    title: 'Readwise 式摘录回看',
    site_name: '少数派',
    key_points: ['第一条高亮', '第二条高亮'],
    reviewed_at: '2026-12-30T08:00:00+08:00',
    captured_at: '2026-12-29T08:00:00+08:00',
    content: '# 离线快照正文',
    progress: 0.6,
  });
  const linkOnly = clip('c2', { title: '仅链接收藏', progress: null });
  const unreviewed = clip('c3', { title: '未回看剪藏', key_points: [], content: '' });

  assert.equal(display('review', reviewed).text, '已回看');
  assert.equal(display('review', unreviewed).text, '未回看');
  assert.equal(display('archive', reviewed).text, '已存档');
  assert.equal(display('archive', unreviewed).text, '仅链接');
  assert.equal(display('site_name', reviewed).text, '少数派');
  // 站点缺省回退 hostname
  assert.equal(display('site_name', linkOnly).text, 'example.com');
  assert.equal(display('excerpt', reviewed).title, '第一条高亮 (+1)');
  assert.equal(display('excerpt', unreviewed).isPlaceholder, true);
  assert.equal(display('captured_at', reviewed).text, '12-29 08:00');
  assert.equal(display('source_url', reviewed).text, 'example.com');
  assert.equal(display('progress', reviewed).text, '60%');
  // 所有字段展示文本不含 raw 枚举 / ISO / [object Object]
  for (const obj of [reviewed, linkOnly, unreviewed]) {
    for (const def of CLIP_FIELDS) {
      const value = def.display ? def.display(obj) : obj.payload?.[def.key];
      const text = fieldDisplay(def as unknown as FieldDef, value as unknown, { now: Date.parse('2026-12-31T12:00:00+08:00') }).text;
      assert.ok(!/\[object Object\]/.test(text), `${def.key} 输出 [object Object]`);
      assert.ok(!/\b(unreviewed|reviewed|archived|link_only)\b/.test(text), `${def.key} 输出 raw 枚举: ${text}`);
      assert.ok(!/\b20\d\d-\d\d-\d\dT\d\d/.test(text), `${def.key} 输出 raw ISO: ${text}`);
    }
  }
  // 派生筛选项「有摘录」
  const hasExcerpt = clipSchema.filterOnlyFields![0]!.display!;
  assert.equal(hasExcerpt(reviewed), true);
  assert.equal(hasExcerpt(unreviewed), false);
});

test('clipSchema: writeField 走 onMarkReviewed（已回看 → ISO / 取消 → null）；缺省只读', () => {
  const calls: Array<{ id: string; value: string | null }> = [];
  const schema = createClipSchema({
    onMarkReviewed: (obj, reviewedAt) => {
      calls.push({ id: obj.object_id, value: reviewedAt });
    },
  });
  assert.equal(typeof schema.writeField, 'function');
  const obj = clip('c9', {});
  void schema.writeField!(obj, 'review', 'reviewed');
  void schema.writeField!(obj, 'review', 'unreviewed');
  void schema.writeField!(obj, 'archive', 'archived');
  assert.equal(calls.length, 2);
  assert.equal(calls[0]!.id, 'c9');
  assert.ok(calls[0]!.value && !Number.isNaN(new Date(calls[0]!.value).getTime()));
  assert.equal(calls[1]!.value, null);
  // 缺省（只读）schema 不提供写入口
  assert.equal(clipSchema.writeField, undefined);
  // 回看计数与 isClipReviewed 同源
  const list = [clip('a', { reviewed_at: '2026-12-30T08:00:00+08:00' }), clip('b', {})];
  assert.equal(isClipReviewed(list[0]!), true);
  assert.deepEqual(clipReviewCounts(list), { all: 2, unreviewed: 1, reviewed: 1 });
});
