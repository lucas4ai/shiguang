import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, getSpec, validateObjectPayload, type ShiguangObject } from '@shiguang/core';
import {
  capturedAtOf,
  dayLabelOf,
  durationSecondsOf,
  formatMediaDuration,
  groupMediaByDay,
  groupMediaByMonth,
  isReviewed,
  locationOf,
  matchesKindFilter,
  mediaCountByKind,
  mediaKindOf,
  mediaRefsOf,
  monthKeyOf,
  resolveMediaKindWord,
  sortMediaByCapturedDesc,
  buildMediaCreatePayload,
  fuzzyMatchMediaTitle,
} from './mediaUtils';

function makeMedia(
  payload: Record<string, unknown>,
  extra: Partial<ShiguangObject> = {}
): ShiguangObject {
  return {
    object_id: `obj_${Math.random().toString(36).slice(2, 8)}`,
    spec_urn: SPEC_URNS.MEDIA,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z',
    ...extra,
  };
}

test('media schema v1.1 adds captured_at / location / duration_s while keeping legacy payloads valid', () => {
  const spec = getSpec(SPEC_URNS.MEDIA);
  assert.equal(spec?.schema_version, '1.1.1');
  assert.ok(spec?.payload_schema.properties.captured_at);
  assert.ok(spec?.payload_schema.properties.location);
  assert.ok(spec?.payload_schema.properties.duration_s);
  assert.equal(spec?.merge_rules.captured_at, 'lww');
  assert.equal(spec?.merge_rules.location, 'lww');
  assert.equal(spec?.merge_rules.duration_s, 'lww');
  assert.equal(spec?.search_index.body_fields.length, 4); // additive: location + extracted_meta
  // Legacy 1.0.0 payloads (title + media_kind only) remain valid.
  assert.equal(validateObjectPayload(SPEC_URNS.MEDIA, { title: '旧媒体', media_kind: 'photo' }).valid, true);
  // v1.1 payload with the new optional fields is also valid.
  assert.equal(
    validateObjectPayload(SPEC_URNS.MEDIA, {
      title: '新媒体',
      media_kind: 'video',
      captured_at: '2026-01-01T00:00:00.000Z',
      location: '上海',
      duration_s: 95.5,
    }).valid,
    true
  );
});

test('media kind resolution tolerates missing and unknown kinds', () => {
  assert.equal(mediaKindOf(makeMedia({ title: 'A', media_kind: 'receipt' })), 'receipt');
  assert.equal(mediaKindOf(makeMedia({ title: 'B' })), 'photo');
  assert.equal(mediaKindOf(makeMedia({ title: 'C', media_kind: 'hologram' })), 'hologram');
});

test('captured_at prefers payload over envelope and falls back cleanly', () => {
  const explicit = capturedAtOf(
    makeMedia({ title: 'A', captured_at: '2025-06-01T08:30:00.000Z' })
  );
  assert.deepEqual(explicit, { capturedAt: '2025-06-01T08:30:00.000Z', explicit: true });

  const fallback = capturedAtOf(makeMedia({ title: 'B' }, { created_at: '2026-02-03T10:00:00.000Z' }));
  assert.deepEqual(fallback, { capturedAt: '2026-02-03T10:00:00.000Z', explicit: false });

  const invalid = capturedAtOf(makeMedia({ title: 'C', captured_at: 'not-a-date' }, { created_at: '2026-02-03T10:00:00.000Z' }));
  assert.equal(invalid.explicit, false);
});

test('month and day labels format in Chinese', () => {
  assert.equal(monthKeyOf('2026-12-24T10:00:00.000Z'), '2026年12月');
  assert.equal(monthKeyOf('garbage'), '未知时间');

  const now = new Date(2026, 11, 24, 12, 0, 0); // 2026-12-24 local noon
  const sameDay = new Date(2026, 11, 24, 9, 0, 0).toISOString();
  const yesterday = new Date(2026, 11, 23, 23, 0, 0).toISOString();
  const fourDaysAgo = new Date(2026, 11, 20, 8, 0, 0).toISOString();
  const twoYearsAgo = new Date(2024, 4, 1, 8, 0, 0).toISOString();
  assert.equal(dayLabelOf(sameDay, now), '今天');
  assert.equal(dayLabelOf(yesterday, now), '昨天');
  assert.equal(dayLabelOf(fourDaysAgo, now), '12-20（周日）');
  assert.equal(dayLabelOf(twoYearsAgo, now), '2024年05-01（周三）');
});

test('duration formatting handles m:ss and h:mm:ss', () => {
  assert.equal(formatMediaDuration(0), '0:00');
  assert.equal(formatMediaDuration(65), '1:05');
  assert.equal(formatMediaDuration(3725), '1:02:05');
});

test('durationSecondsOf only accepts positive finite numbers', () => {
  assert.equal(durationSecondsOf(makeMedia({ title: 'A', duration_s: 90 })), 90);
  assert.equal(durationSecondsOf(makeMedia({ title: 'B', duration_s: 0 })), null);
  assert.equal(durationSecondsOf(makeMedia({ title: 'C', duration_s: -5 })), null);
  assert.equal(durationSecondsOf(makeMedia({ title: 'D' })), null);
});

test('reviewed and location derive from payload fields', () => {
  assert.equal(isReviewed(makeMedia({ title: 'A', reviewed_at: '2026-01-02T00:00:00.000Z' })), true);
  assert.equal(isReviewed(makeMedia({ title: 'B', reviewed_at: null })), false);
  assert.equal(isReviewed(makeMedia({ title: 'C' })), false);
  assert.equal(locationOf(makeMedia({ title: 'D', location: ' 上海 徐家汇 ' })), '上海 徐家汇');
  assert.equal(locationOf(makeMedia({ title: 'E', location: '' })), null);
});

test('mediaRefsOf filters non-string entries', () => {
  assert.deepEqual(
    mediaRefsOf(makeMedia({ title: 'A', media_refs: ['b1', 42, null, 'b2'] })),
    ['b1', 'b2']
  );
  assert.deepEqual(mediaRefsOf(makeMedia({ title: 'B', media_refs: 'b1' })), []);
});

test('kind filter and counts aggregate correctly', () => {
  const list = [
    makeMedia({ title: 'A', media_kind: 'photo' }),
    makeMedia({ title: 'B', media_kind: 'photo' }),
    makeMedia({ title: 'C', media_kind: 'receipt' }),
    makeMedia({ title: 'D', media_kind: 'unknown-kind' }),
  ];
  assert.equal(matchesKindFilter(list[0], 'all'), true);
  assert.equal(matchesKindFilter(list[0], 'photo'), true);
  assert.equal(matchesKindFilter(list[2], 'photo'), false);

  const counts = mediaCountByKind(list);
  assert.equal(counts.all, 4);
  assert.equal(counts.photo, 2);
  assert.equal(counts.receipt, 1);
  assert.equal(counts.whiteboard, 0);
});

test('month grouping buckets by captured_at and preserves order', () => {
  const list = [
    makeMedia({ title: 'A', captured_at: '2026-03-01T10:00:00.000Z' }),
    makeMedia({ title: 'B', captured_at: '2026-03-15T10:00:00.000Z' }),
    makeMedia({ title: 'C', captured_at: '2025-11-20T10:00:00.000Z' }),
  ];
  const sorted = sortMediaByCapturedDesc(list);
  // Descending: 2026-03-15 (B) → 2026-03-01 (A) → 2025-11-20 (C).
  assert.deepEqual(sorted.map((o) => o.payload.title), ['B', 'A', 'C']);

  const groups = groupMediaByMonth(sorted);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].key, '2026年3月');
  assert.equal(groups[0].items.length, 2);
  assert.equal(groups[1].key, '2025年11月');
});

test('day grouping buckets by calendar day', () => {
  // 本地日历日分桶：用本地 Date 构造同一/相邻日，任何时区下分组语义一致。
  const local = (m: number, d: number, h: number, min: number) =>
    new Date(2026, m - 1, d, h, min, 0, 0).toISOString();
  const list = [
    makeMedia({ title: 'A', captured_at: local(3, 1, 10, 0) }),
    makeMedia({ title: 'B', captured_at: local(3, 1, 23, 59) }),
    makeMedia({ title: 'C', captured_at: local(3, 2, 0, 1) }),
  ];
  const groups = groupMediaByDay(list);
  assert.equal(groups.length, 2);
  const day1 = groups.find((g) => g.items.some((obj) => obj.payload.title === 'A'))!;
  assert.deepEqual(day1.items.map((obj) => obj.payload.title), ['A', 'B']);
  assert.notEqual(day1.key, groups.find((g) => g.items.some((obj) => obj.payload.title === 'C'))!.key);
});

test('fuzzy title matching scores exact above contains', () => {
  const list = [
    makeMedia({ title: '白板架构评审' }),
    makeMedia({ title: '架构评审' }),
  ];
  const exact = fuzzyMatchMediaTitle(list, '白板架构评审');
  assert.equal(exact?.score, 3);
  assert.equal(exact?.obj.payload.title, '白板架构评审');

  const contains = fuzzyMatchMediaTitle(list, '架构评审');
  assert.ok(contains && contains.score >= 2);
  assert.equal(fuzzyMatchMediaTitle(list, '不存在'), null);
});

test('kind word resolution maps Chinese and English synonyms', () => {
  assert.equal(resolveMediaKindWord('白板'), 'whiteboard');
  assert.equal(resolveMediaKindWord('小票'), 'receipt');
  assert.equal(resolveMediaKindWord('照片'), 'photo');
  assert.equal(resolveMediaKindWord('录音'), 'audio');
  assert.equal(resolveMediaKindWord('录像'), 'video');
  assert.equal(resolveMediaKindWord('文档'), 'document');
  assert.equal(resolveMediaKindWord('不存在的类型'), null);
});

test('buildMediaCreatePayload produces a v1.1-compatible payload', () => {
  const payload = buildMediaCreatePayload('会议室白板', 'whiteboard', '核心拓扑');
  assert.equal(payload.title, '会议室白板');
  assert.equal(payload.media_kind, 'whiteboard');
  assert.equal(payload.caption, '核心拓扑');
  assert.deepEqual(payload.media_refs, []);
  assert.equal(payload.reviewed_at, null);
  assert.equal(payload.captured_at, undefined);
});
