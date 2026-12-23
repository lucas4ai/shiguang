import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import {
  MEDIA_TIMELINE_GRANULARITIES,
  groupMediaByGranularity,
  yearKeyOf,
} from './mediaUtils';

function makeMedia(id: string, capturedAt: string): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.MEDIA,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: id, media_kind: 'photo', captured_at: capturedAt },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z',
  };
}

test('yearKeyOf formats a Chinese year label', () => {
  assert.equal(yearKeyOf('2026-12-23T10:00:00+08:00'), '2026年');
  assert.equal(yearKeyOf('not-a-date'), '未知时间');
});

test('MEDIA_TIMELINE_GRANULARITIES offers 年/月/日', () => {
  assert.deepEqual(
    MEDIA_TIMELINE_GRANULARITIES.map((g) => `${g.id}:${g.label}`),
    ['year:年', 'month:月', 'day:日']
  );
});

test('groupMediaByGranularity buckets by year / month / day without reordering', () => {
  const list = [
    makeMedia('a', '2026-12-24T10:00:00+08:00'),
    makeMedia('b', '2026-12-23T09:00:00+08:00'),
    makeMedia('c', '2026-11-01T08:00:00+08:00'),
    makeMedia('d', '2025-05-05T08:00:00+08:00'),
  ];

  const byYear = groupMediaByGranularity(list, 'year');
  assert.deepEqual(
    byYear.map((g) => `${g.key}|${g.label}|${g.items.length}`),
    ['y2026|2026年|3', 'y2025|2025年|1']
  );

  const byMonth = groupMediaByGranularity(list, 'month');
  assert.deepEqual(
    byMonth.map((g) => `${g.key}|${g.label}|${g.items.length}`),
    ['m2026-12|2026年12月|2', 'm2026-11|2026年11月|1', 'm2025-05|2025年5月|1']
  );

  const byDay = groupMediaByGranularity(list, 'day');
  assert.deepEqual(
    byDay.map((g) => g.key),
    ['2026-12-24', '2026-12-23', '2026-11-01', '2025-05-05']
  );
  assert.equal(byDay[0].items.length, 1);
  assert.match(byDay[0].label, /今天|昨天|12-24/);
});
