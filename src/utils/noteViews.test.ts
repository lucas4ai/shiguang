import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, buildNotePayload, type ShiguangObject } from '@shiguang/core';
import { collectNoteFacets, filterAndSortNotes, getNoteMeta } from './noteViews';

function makeNote(
  id: string,
  payload: Record<string, unknown>,
  extra: Partial<ShiguangObject> = {}
): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.NOTE,
    schema_version: '1.2.0',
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

test('getNoteMeta projects metadata and falls back for legacy payloads', () => {
  const legacy = makeNote('n1', {
    title: '旧笔记',
    content: '### 标题\n\n这是一段中文正文 with English words',
  });
  legacy.tags = ['设计', '规范'];
  const meta = getNoteMeta(legacy);
  assert.equal(meta.category, '');
  assert.equal(meta.status, 'draft');
  assert.deepEqual(meta.aliases, []);
  assert.deepEqual(meta.tags, ['设计', '规范']);
  assert.equal(meta.pinnedAt, null);
  assert.equal(meta.isPinned, false);
  assert.ok(meta.wordCount > 0);
  assert.equal(meta.readingMinutes, 1);
  assert.equal(meta.preview.startsWith('标题 这是一段中文正文'), true);

  const rich = makeNote('n2', buildNotePayload({
    title: '完整笔记',
    content: '正文',
    summary: ' 摘要内容 ',
    category: '产品设计',
    status: 'done',
    aliases: ['别名一', '别名二', ''],
    pinned_at: '2026-01-05T00:00:00.000Z',
    media_refs: ['blob:1'],
    reviewed_at: '2026-01-03T00:00:00.000Z',
  }));
  rich.tags = ['视觉'];
  const richMeta = getNoteMeta(rich);
  assert.equal(richMeta.category, '产品设计');
  assert.equal(richMeta.status, 'done');
  assert.deepEqual(richMeta.aliases, ['别名一', '别名二']);
  assert.equal(richMeta.pinnedAt, '2026-01-05T00:00:00.000Z');
  assert.equal(richMeta.isPinned, true);
  assert.equal(richMeta.summary, '摘要内容');
  assert.equal(richMeta.preview, '摘要内容');
  assert.equal(richMeta.coverRef, null);
  assert.equal(richMeta.reviewedAt, '2026-01-03T00:00:00.000Z');
  assert.deepEqual(richMeta.mediaRefs, ['blob:1']);
});

test('collectNoteFacets counts categories, tags and statuses', () => {
  const a = makeNote('a', buildNotePayload({ title: 'A', content: '', category: '设计', status: 'done' }));
  a.tags = ['视觉', '规范'];
  const b = makeNote('b', buildNotePayload({ title: 'B', content: 'x', category: '设计', status: 'draft' }));
  b.tags = ['视觉'];
  const c = makeNote('c', buildNotePayload({ title: 'C', content: 'x', category: '会议' }));
  const facets = collectNoteFacets([a, b, c]);
  assert.deepEqual(facets.categories, [
    { value: '设计', count: 2 },
    { value: '会议', count: 1 },
  ]);
  assert.deepEqual(facets.tags, [
    { value: '视觉', count: 2 },
    { value: '规范', count: 1 },
  ]);
  assert.deepEqual(facets.statuses, [
    { value: 'draft', count: 2 },
    { value: 'done', count: 1 },
  ]);
});

test('filterAndSortNotes filters by category/tag and keeps pinned notes first', () => {
  const older = makeNote(
    'older',
    buildNotePayload({ title: '老笔记', content: '短', category: '设计', status: 'draft' }),
    { updated_at: '2026-01-01T00:00:00.000Z', created_at: '2026-01-01T00:00:00.000Z' }
  );
  older.tags = ['视觉'];

  const newer = makeNote(
    'newer',
    buildNotePayload({ title: '新笔记', content: '更长的正文内容', category: '会议' }),
    { updated_at: '2026-01-03T00:00:00.000Z', created_at: '2026-01-03T00:00:00.000Z' }
  );
  newer.tags = ['会议纪要'];

  const pinned = makeNote(
    'pinned',
    buildNotePayload({ title: '置顶笔记', content: 'x', category: '设计', pinned_at: '2026-01-05T00:00:00.000Z' }),
    { updated_at: '2025-12-01T00:00:00.000Z', created_at: '2025-12-01T00:00:00.000Z' }
  );
  pinned.tags = ['视觉'];

  const otherSpec: ShiguangObject = {
    ...makeNote('todo', { title: '待办', status: 'open' }),
    spec_urn: SPEC_URNS.TODO,
  };

  const all = filterAndSortNotes([older, newer, pinned, otherSpec], {
    sort: 'updated_desc',
    category: 'all',
    tag: 'all',
  });
  assert.deepEqual(all.map((n) => n.object_id), ['pinned', 'newer', 'older']);

  const design = filterAndSortNotes([older, newer, pinned], {
    sort: 'updated_desc',
    category: '设计',
    tag: 'all',
  });
  assert.deepEqual(design.map((n) => n.object_id), ['pinned', 'older']);

  const visual = filterAndSortNotes([older, newer, pinned], {
    sort: 'title_asc',
    category: 'all',
    tag: '视觉',
  });
  assert.deepEqual(visual.map((n) => n.object_id), ['pinned', 'older']);

  const byWords = filterAndSortNotes([older, newer], {
    sort: 'words_desc',
    category: 'all',
    tag: 'all',
  });
  assert.deepEqual(byWords.map((n) => n.object_id), ['newer', 'older']);
});
