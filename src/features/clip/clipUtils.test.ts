import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import {
  appendClipKeyPoint,
  buildClipCreatePayload,
  clipKeyPointsOf,
  clipHostnameOf,
  clipProgressOf,
  clipReviewCounts,
  clipArchiveStatusOf,
  clipCapturedAtOf,
  clipSiteNameOf,
  clipSourceUrlOf,
  extractClipUrl,
  fuzzyMatchClipTitle,
  groupClipsBySite,
  isClipArchived,
  isClipReviewed,
  matchesClipReviewFilter,
  normalizeClipTitle,
  removeClipKeyPointAt,
  safeExternalUrl,
  sortClipsByCapturedDesc,
} from './clipUtils';

function makeClip(payload: Record<string, unknown>, extra: Partial<ShiguangObject> = {}): ShiguangObject {
  return {
    object_id: `obj_${Math.random().toString(36).slice(2, 8)}`,
    spec_urn: SPEC_URNS.CLIP,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-02-01T08:00:00.000Z',
    updated_at: '2026-02-02T08:00:00.000Z',
    ...extra,
  };
}

test('safeExternalUrl only passes absolute http/https URLs', () => {
  assert.equal(safeExternalUrl('https://sqlite.org/fts5.html'), 'https://sqlite.org/fts5.html');
  assert.equal(safeExternalUrl('http://example.com/a?b=1#frag'), 'http://example.com/a?b=1#frag');
  assert.equal(safeExternalUrl('javascript:alert(1)'), null);
  assert.equal(safeExternalUrl('data:text/html,<b>x</b>'), null);
  assert.equal(safeExternalUrl('ftp://example.com/f'), null);
  assert.equal(safeExternalUrl('/relative/path'), null);
  assert.equal(safeExternalUrl('not a url'), null);
  assert.equal(safeExternalUrl(''), null);
});

test('clipHostnameOf strips www. and returns null for unsafe URLs', () => {
  assert.equal(clipHostnameOf('https://www.sqlite.org/fts5.html'), 'sqlite.org');
  assert.equal(clipHostnameOf('http://example.com'), 'example.com');
  assert.equal(clipHostnameOf('javascript:alert(1)'), null);
  assert.equal(clipHostnameOf(''), null);
});

test('extractClipUrl pulls the first URL and trims glued punctuation', () => {
  assert.equal(extractClipUrl('新建剪藏 https://sqlite.org/fts5.html。'), 'https://sqlite.org/fts5.html');
  assert.equal(
    extractClipUrl('收藏 https://example.com/a?x=1，SQLite 参考'),
    'https://example.com/a?x=1'
  );
  assert.equal(extractClipUrl('把车辆保养改到明天'), null);
  assert.equal(extractClipUrl('试试 javascript:alert(1)'), null);
});

test('clipSiteNameOf prefers site_name then hostname then 未知来源', () => {
  const named = makeClip({ source_url: 'https://www.sqlite.org/fts5.html', site_name: 'SQLite 文档' });
  assert.equal(clipSiteNameOf(named), 'SQLite 文档');
  const hostOnly = makeClip({ source_url: 'https://news.ycombinator.com/item?id=1' });
  assert.equal(clipSiteNameOf(hostOnly), 'news.ycombinator.com');
  const broken = makeClip({ source_url: 'not-a-url', site_name: '' });
  assert.equal(clipSiteNameOf(broken), '未知来源');
});

test('clipKeyPointsOf normalizes strings, trims and dedupes', () => {
  const obj = makeClip({
    key_points: ['  A 摘录 ', 'A 摘录', 42, '', 'B 摘录', null],
  });
  assert.deepEqual(clipKeyPointsOf(obj), ['A 摘录', 'B 摘录']);
  assert.deepEqual(clipKeyPointsOf(makeClip({ key_points: 'not-array' })), []);
  assert.deepEqual(clipKeyPointsOf(makeClip({})), []);
});

test('appendClipKeyPoint trims and rejects blank / exact duplicates', () => {
  assert.deepEqual(appendClipKeyPoint(['A'], ' B '), ['A', 'B']);
  assert.equal(appendClipKeyPoint(['A'], '   '), null);
  assert.equal(appendClipKeyPoint(['A'], 'A'), null);
});

test('removeClipKeyPointAt removes only the requested index', () => {
  assert.deepEqual(removeClipKeyPointAt(['A', 'B', 'C'], 1), ['A', 'C']);
  assert.deepEqual(removeClipKeyPointAt(['A'], 5), ['A']);
  assert.deepEqual(removeClipKeyPointAt(['A'], -1), ['A']);
});

test('clipCapturedAtOf falls back to envelope created_at on 1.0.0 objects', () => {
  const explicit = makeClip({ captured_at: '2026-03-05T00:00:00.000Z' });
  assert.deepEqual(clipCapturedAtOf(explicit), { capturedAt: '2026-03-05T00:00:00.000Z', explicit: true });
  const fallback = makeClip({});
  assert.deepEqual(clipCapturedAtOf(fallback), {
    capturedAt: '2026-02-01T08:00:00.000Z',
    explicit: false,
  });
  const invalid = makeClip({ captured_at: 'not-a-date' });
  assert.equal(clipCapturedAtOf(invalid).explicit, false);
});

test('clipProgressOf clamps to 0-1 and rejects non-numbers', () => {
  assert.equal(clipProgressOf(makeClip({ progress: 0.42 })), 0.42);
  assert.equal(clipProgressOf(makeClip({ progress: 1.7 })), 1);
  assert.equal(clipProgressOf(makeClip({ progress: -0.5 })), 0);
  assert.equal(clipProgressOf(makeClip({ progress: 'half' })), null);
  assert.equal(clipProgressOf(makeClip({})), null);
});

test('review state derives from reviewed_at', () => {
  const reviewed = makeClip({ reviewed_at: '2026-02-03T00:00:00.000Z' });
  const unreviewed = makeClip({});
  assert.equal(isClipReviewed(reviewed), true);
  assert.equal(isClipReviewed(unreviewed), false);
  assert.deepEqual(clipReviewCounts([reviewed, unreviewed]), {
    all: 2,
    unreviewed: 1,
    reviewed: 1,
  });
  assert.equal(matchesClipReviewFilter(reviewed, 'reviewed'), true);
  assert.equal(matchesClipReviewFilter(reviewed, 'unreviewed'), false);
  assert.equal(matchesClipReviewFilter(unreviewed, 'all'), true);
});

test('sortClipsByCapturedDesc orders by captured time then updated_at', () => {
  const old = makeClip({}, { created_at: '2026-01-01T00:00:00.000Z' });
  const mid = makeClip({ captured_at: '2026-01-15T00:00:00.000Z' });
  const fresh = makeClip({ captured_at: '2026-02-20T00:00:00.000Z' });
  const sorted = sortClipsByCapturedDesc([old, mid, fresh]);
  assert.deepEqual(
    sorted.map((o) => clipCapturedAtOf(o).capturedAt),
    ['2026-02-20T00:00:00.000Z', '2026-01-15T00:00:00.000Z', '2026-01-01T00:00:00.000Z']
  );
});

test('groupClipsBySite buckets by effective site name', () => {
  const a = makeClip({ source_url: 'https://sqlite.org/a', site_name: 'SQLite' });
  const b = makeClip({ source_url: 'https://sqlite.org/b', site_name: 'SQLite' });
  const c = makeClip({ source_url: 'https://example.com/c' });
  const groups = groupClipsBySite([a, b, c]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0]?.key, 'SQLite');
  assert.equal(groups[0]?.items.length, 2);
  assert.equal(groups[1]?.key, 'example.com');
});

test('buildClipCreatePayload derives title/site from hostname when title missing', () => {
  const payload = buildClipCreatePayload('https://www.sqlite.org/fts5.html', null, {
    capturedAt: '2026-03-01T00:00:00.000Z',
  });
  assert.equal(payload.title, 'sqlite.org');
  assert.equal(payload.site_name, 'sqlite.org');
  assert.equal(payload.source_url, 'https://www.sqlite.org/fts5.html');
  assert.equal(payload.captured_at, '2026-03-01T00:00:00.000Z');
  assert.equal(payload.reviewed_at, null);
  assert.deepEqual(payload.key_points, []);

  const titled = buildClipCreatePayload('https://example.com/x', '自定义标题');
  assert.equal(titled.title, '自定义标题');
});

test('fuzzyMatchClipTitle scores exact > contains and prefers newer ties', () => {
  const fts = makeClip({ title: 'SQLite FTS5 Extension 官方参考' });
  const older = makeClip({ title: 'SQLite FTS5 笔记' }, { created_at: '2026-01-01T00:00:00.000Z' });
  assert.equal(fuzzyMatchClipTitle([fts, older], 'SQLite FTS5 Extension 官方参考'), fts);
  assert.equal(fuzzyMatchClipTitle([fts], 'FTS5'), fts);
  assert.equal(fuzzyMatchClipTitle([fts], '不存在的标题'), null);
  assert.equal(fuzzyMatchClipTitle([fts], '   '), null);

  const tieNewer = makeClip({ title: '回看对象' }, { created_at: '2026-02-10T00:00:00.000Z' });
  const tieOlder = makeClip({ title: '回看对象' }, { created_at: '2026-01-10T00:00:00.000Z' });
  assert.equal(fuzzyMatchClipTitle([tieOlder, tieNewer], '回看对象'), tieNewer);
});

test('normalizeClipTitle strips punctuation and lowercases', () => {
  assert.equal(normalizeClipTitle('SQLite, FTS5！参考'), 'sqlitefts5参考');
  assert.equal(normalizeClipTitle('  '), '');
});

test('clipSourceUrlOf tolerates missing payloads', () => {
  assert.equal(clipSourceUrlOf(makeClip({ source_url: ' https://a.com ' })), 'https://a.com');
  assert.equal(clipSourceUrlOf(makeClip({})), '');
});

test('clipArchiveStatusOf distinguishes archived vs link-only (ADR-010)', () => {
  const archived = makeClip({ source_url: 'https://a.com', content: '# 正文\n\n段落内容。' });
  assert.equal(isClipArchived(archived), true);
  assert.equal(clipArchiveStatusOf(archived), 'archived');

  const empty = makeClip({ source_url: 'https://a.com', content: '' });
  assert.equal(isClipArchived(empty), false);

  const missing = makeClip({ source_url: 'https://a.com' });
  assert.equal(clipArchiveStatusOf(missing), 'link_only');

  // 抓取失败警告行是占位不是正文：仍算仅链接。
  const warned = makeClip({
    source_url: 'https://a.com',
    content: '> ⚠️ 原文抓取失败（http_error）：目标网页返回 HTTP 404。\n> 此条仅存链接。',
  });
  assert.equal(clipArchiveStatusOf(warned), 'link_only');
  assert.equal(isClipArchived(warned), false);
});
