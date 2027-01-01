import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type BlobRecord, type ShiguangObject } from '@shiguang/core';
import { fieldDisplay, type FieldDef } from '../../utils/fieldDisplay';
import { MEDIA_TIMELINE_GRANULARITY_STORAGE_KEY } from './mediaUtils';
import { MEDIA_FIELDS, createMediaSchema, mediaCoverBlobOf, mediaSchema } from './mediaSchema';

function media(id: string, payload: Record<string, unknown>, extra: Partial<ShiguangObject> = {}): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.MEDIA,
    schema_version: '1.1.1',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: id, media_kind: 'photo', media_refs: [], ...payload },
    field_locks: {},
    version_hlc: '0000000000001-00000-item137',
    created_at: '2026-12-20T02:00:00.000Z',
    updated_at: '2026-12-31T02:00:00.000Z',
    ...extra,
  };
}

const display = (key: string, obj: ShiguangObject, ctx = { now: Date.parse('2026-12-31T12:00:00+08:00') }) => {
  const def = MEDIA_FIELDS.find((f) => f.key === key)!;
  const value = def.display ? def.display(obj) : obj.payload?.[key];
  return fieldDisplay(def as unknown as FieldDef, value, ctx);
};

test('mediaSchema: 字段口径 + 默认画廊 + 时间线粒度键兼容', () => {
  assert.equal(mediaSchema.specUrn, SPEC_URNS.MEDIA);
  assert.equal(mediaSchema.label, '视觉');
  assert.equal(mediaSchema.boardField, 'media_kind');
  assert.equal(mediaSchema.timelineField, 'captured_at');
  assert.equal(mediaSchema.feedField, 'updated_at');
  assert.equal(mediaSchema.defaultViewId, 'gallery', '视觉默认视图 = 画廊（图片墙）');
  assert.equal(mediaSchema.defaultCardSize, 's', '画廊默认 S 尺寸（手机 2 列图片墙）');
  assert.equal(mediaSchema.timelineGranularityKey, 'shiguang_media_timeline_granularity');
  assert.equal(MEDIA_TIMELINE_GRANULARITY_STORAGE_KEY, 'shiguang_media_timeline_granularity');
  assert.deepEqual(
    MEDIA_FIELDS.map((f) => `${f.key}:${f.kind}`),
    [
      'title:text',
      'media_kind:enum',
      'review:status',
      'caption:longtext',
      'ocr_text:longtext',
      'captured_at:datetime',
      'location:text',
      'duration_s:text',
      'tags:tags',
      'updated_at:datetime',
    ]
  );
  assert.equal(
    MEDIA_FIELDS.filter((f) => f.defaultHidden).map((f) => f.key).join('|'),
    'ocr_text|location|duration_s|updated_at'
  );
  // 媒体类型 options 中文标签；看板默认只读分组字段 writable=false
  const kindDef = MEDIA_FIELDS.find((f) => f.key === 'media_kind')!;
  assert.equal(kindDef.writable, false);
  assert.deepEqual(kindDef.options?.map((o) => o.label).join('/'), '白板/票据/照片/音频/视频/文档');
  assert.equal(
    (mediaSchema.filterOnlyFields ?? []).map((f) => `${f.key}:${f.kind}`).join('|'),
    'reviewed_at:datetime|has_ocr:derived|captured_month:text|media_refs:refs|timestamps:text|extracted_meta:text'
  );
});

test('mediaSchema: 展示经 fieldDisplay — 媒体类型中文 / 回看状态 / 拍摄时间 / 时长，无 raw 值', () => {
  const receipt = media('m1', {
    title: '十二月房租票据',
    media_kind: 'receipt',
    caption: '一张手写票据',
    ocr_text: '房租 4200 元',
    captured_at: '2026-12-29T09:30:00+08:00',
    reviewed_at: '2026-12-30T10:00:00+08:00',
    location: '客厅',
    duration_s: 95,
  });
  const photo = media('m2', { title: '白板拓扑', media_kind: 'photo' });
  assert.equal(display('media_kind', receipt).text, '票据');
  assert.equal(display('media_kind', photo).text, '照片');
  assert.equal(display('review', receipt).text, '已回看');
  assert.equal(display('review', photo).text, '未回看');
  assert.equal(display('caption', receipt).text, '一张手写票据');
  assert.equal(display('captured_at', receipt).text, '12-29 09:30');
  // 缺省回退信封 created_at
  assert.equal(display('captured_at', photo).text, '12-20 10:00');
  assert.equal(display('duration_s', receipt).text, '1:35');
  assert.equal(display('duration_s', photo).isPlaceholder, true);
  for (const obj of [receipt, photo]) {
    for (const def of MEDIA_FIELDS) {
      const value = def.display ? def.display(obj) : obj.payload?.[def.key];
      const text = fieldDisplay(def as unknown as FieldDef, value as unknown, { now: Date.parse('2026-12-31T12:00:00+08:00') }).text;
      assert.ok(!/\[object Object\]/.test(text), `${def.key} 输出 [object Object]`);
      assert.ok(!/\b(whiteboard|receipt|photo|audio|video|document|reviewed|unreviewed)\b/.test(text), `${def.key} 输出 raw 枚举: ${text}`);
      assert.ok(!/\b20\d\d-\d\d-\d\dT\d\d/.test(text), `${def.key} 输出 raw ISO: ${text}`);
    }
  }
  const hasOcr = mediaSchema.filterOnlyFields!.find((f) => f.key === 'has_ocr')!.display!;
  assert.equal(hasOcr(receipt), true);
  assert.equal(hasOcr(photo), false);
});

test('mediaSchema: renderCover 由页面注入 + 封面色 blob 取 data_url；writeField 走 onMarkReviewed', () => {
  const blobs: Record<string, BlobRecord> = {
    audio: {
      blob_id: 'audio',
      mime_type: 'audio/mpeg',
      data_url: 'data:audio/mpeg;base64,AAAA',
      size_bytes: 4,
      created_at: '2026-12-20T00:00:00.000Z',
    } as unknown as BlobRecord,
    img: {
      blob_id: 'img',
      mime_type: 'image/png',
      data_url: 'data:image/png;base64,AAAA',
      size_bytes: 4,
      created_at: '2026-12-20T00:00:00.000Z',
    } as unknown as BlobRecord,
  };
  const obj = media('m3', { media_refs: ['audio', 'img'] });
  assert.equal(mediaCoverBlobOf(obj, blobs)?.blob_id, 'img', '跳过音频 blob，取首个图片 blob');
  assert.equal(mediaCoverBlobOf(media('m4', { media_refs: ['audio'] }), blobs), null);
  assert.equal(mediaCoverBlobOf(media('m5', {}), blobs), null);
  // renderCover 注入
  const withCover = createMediaSchema({ renderCover: () => 'COVER' });
  assert.equal(withCover.renderCover?.(obj), 'COVER');
  assert.equal(mediaSchema.renderCover, undefined);
  // writeField → onMarkReviewed
  const calls: Array<string | null> = [];
  const writable = createMediaSchema({
    onMarkReviewed: (_obj, reviewedAt) => {
      calls.push(reviewedAt);
    },
  });
  void writable.writeField!(obj, 'review', 'reviewed');
  void writable.writeField!(obj, 'review', 'unreviewed');
  void writable.writeField!(obj, 'media_kind', 'receipt');
  assert.equal(calls.length, 2);
  assert.ok(calls[0] && !Number.isNaN(new Date(calls[0]).getTime()));
  assert.equal(calls[1], null);
  assert.equal(mediaSchema.writeField, undefined);
});
