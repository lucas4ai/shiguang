import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type SearchDoc } from '@shiguang/core';
import { extractSuggestedQueries, pickRecommendedDocs } from './searchRecommend';

const SAMPLE_DOCS: SearchDoc[] = [
  {
    object_id: 'o1',
    spec_urn: SPEC_URNS.NOTE,
    title: '普通笔记',
    body: '笔记正文',
    tags: ['笔记', '架构'],
    facets: {},
    media_refs: [],
    updated_at: '2026-12-20T10:00:00.000Z',
  },
  {
    object_id: 'o2',
    spec_urn: SPEC_URNS.MEDIA,
    title: '白板拓扑图',
    body: '视觉内容',
    tags: ['架构', '白板'],
    facets: { media_kind: 'whiteboard' },
    media_refs: ['blob:1'],
    updated_at: '2026-12-21T08:00:00.000Z',
  },
  {
    object_id: 'o3',
    spec_urn: SPEC_URNS.TODO,
    title: '高优待办',
    body: '需要跟进',
    tags: ['同步', '架构'],
    facets: { priority: 'high', status: 'in_progress' },
    media_refs: [],
    updated_at: '2026-12-21T09:00:00.000Z',
  },
];

test('pickRecommendedDocs ranks media & high-priority items first and respects specFilter', () => {
  const all = pickRecommendedDocs(SAMPLE_DOCS, 'all', 2);
  assert.equal(all.length, 2);
  assert.equal(all[0].object_id, 'o3');
  assert.equal(all[1].object_id, 'o2');

  const notesOnly = pickRecommendedDocs(SAMPLE_DOCS, SPEC_URNS.NOTE, 6);
  assert.deepEqual(
    notesOnly.map((d) => d.object_id),
    ['o1']
  );
});

test('extractSuggestedQueries orders unique tags by frequency', () => {
  const tags = extractSuggestedQueries(SAMPLE_DOCS, 3);
  assert.equal(tags[0], '架构');
  assert.equal(tags.length, 3);
});
