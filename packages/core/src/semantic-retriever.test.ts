import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEmbeddingText,
  cosineSimilarity,
  rankByCosineSimilarity,
  rrfMerge,
  vectorSearchAllowed,
} from './semantic-retriever';
import type { SearchResult } from './search-index';

test('cosineSimilarity: identical, orthogonal and mismatched vectors', () => {
  assert.equal(cosineSimilarity([1, 0, 1], [1, 0, 1]), 1);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  assert.equal(cosineSimilarity([1, 2], [1]), 0);
  assert.equal(cosineSimilarity([], []), 0);
  assert.equal(cosineSimilarity([0, 0], [1, 1]), 0);
  assert.ok(Math.abs(cosineSimilarity([1, 1], [1, 0]) - Math.SQRT1_2) < 1e-12);
});

test('rankByCosineSimilarity: similarity desc, drops candidates without embeddings', () => {
  const ranked = rankByCosineSimilarity([1, 0], [
    { object_id: 'weak', embedding: [0.4, 0.9] },
    { object_id: 'strong', embedding: [1, 0] },
    { object_id: 'no-embedding' },
    { object_id: 'empty', embedding: [] },
    { object_id: 'orthogonal', embedding: [0, 1] },
  ]);
  assert.deepEqual(ranked.map((r) => r.object_id), ['strong', 'weak']);
  assert.equal(ranked[0]!.similarity, 1);
  assert.ok(ranked[1]!.similarity > 0 && ranked[1]!.similarity < 1);
});

test('rankByCosineSimilarity: empty query embedding ranks nothing', () => {
  assert.deepEqual(rankByCosineSimilarity([], [{ object_id: 'a', embedding: [1] }]), []);
});

test('vectorSearchAllowed: requires explicit allow_vector and forbids local_only', () => {
  assert.equal(vectorSearchAllowed({ local_only: false, allow_vector: true }), true);
  assert.equal(vectorSearchAllowed({ local_only: false, allow_vector: false }), false);
  assert.equal(vectorSearchAllowed({ local_only: true, allow_vector: true }), false);
  assert.equal(vectorSearchAllowed(undefined), false);
  assert.equal(vectorSearchAllowed({ local_only: false } as never), false);
});

function hit(id: string, score: number, matched_fields: SearchResult['matched_fields'] = ['title']): SearchResult {
  return {
    object_id: id,
    spec_urn: 'urn:shiguang:object:note:1',
    title: id,
    body: '',
    facets: {},
    media_refs: [],
    tags: [],
    updated_at: '2026-01-01T00:00:00.000Z',
    score,
    matched_fields,
  };
}

test('rrfMerge: fuses lexical + semantic ranks, dedupes and keeps lexical metadata', () => {
  const merged = rrfMerge([hit('a', 9), hit('b', 4)], [hit('b', 0.95), hit('c', 0.8, [])]);
  // b appears in both lists -> highest RRF score; a in lexical only; c in semantic only
  assert.deepEqual(merged.map((m) => m.object_id), ['b', 'a', 'c']);
  assert.deepEqual(merged[0]!.matched_fields, ['title']);
  assert.deepEqual(merged[2]!.matched_fields, []);
  assert.ok(merged[0]!.score > merged[1]!.score);
});

test('rrfMerge: empty lexical falls back to semantic ranking', () => {
  const merged = rrfMerge([], [hit('x', 0.9), hit('y', 0.7)]);
  assert.deepEqual(merged.map((m) => m.object_id), ['x', 'y']);
});

test('rrfMerge: marks match_source per channel and carries semantic similarity', () => {
  const semanticHit: SearchResult = { ...hit('b', 0.93, []), semantic_similarity: 0.93, match_source: 'semantic' };
  const merged = rrfMerge([hit('a', 9), hit('b', 4)], [semanticHit, hit('c', 0.8, [])]);
  const byId = new Map(merged.map((m) => [m.object_id, m]));
  assert.equal(byId.get('a')!.match_source, 'lexical');
  assert.equal(byId.get('b')!.match_source, 'hybrid');
  assert.equal(byId.get('b')!.semantic_similarity, 0.93);
  assert.equal(byId.get('c')!.match_source, 'semantic');
  assert.equal(byId.get('c')!.semantic_similarity, 0.8);
});

test('buildEmbeddingText composes title/summary/tags/body and truncates', () => {
  const doc = {
    object_id: 'obj1',
    spec_urn: 'urn:shiguang:object:note:1',
    title: '报销流程',
    body: '差旅发票贴票后提交财务',
    tags: ['财务', '流程'],
    facets: {},
    media_refs: [],
    updated_at: '2026-01-01T00:00:00.000Z',
    fields: { title: '报销流程', summary: '一张发票怎么报销', content: '差旅发票贴票后提交财务' },
  };
  const text = buildEmbeddingText(doc);
  assert.match(text, /标题：报销流程/);
  assert.match(text, /摘要：一张发票怎么报销/);
  assert.match(text, /标签：财务 流程/);
  assert.match(text, /正文：差旅发票贴票后提交财务/);
  assert.ok(text.length <= 1200);
  const capped = buildEmbeddingText(doc, 12);
  assert.equal(capped.length, 12);
  assert.equal(buildEmbeddingText({ title: '', body: '', tags: [], facets: {} }), '');
});

test('rankByCosineSimilarity honours minSimilarity and limit', () => {
  const candidates = [
    { object_id: 'a', embedding: [1, 0] },
    { object_id: 'b', embedding: [0.8, 0.6] },
    { object_id: 'c', embedding: [0.2, 0.98] },
  ];
  assert.deepEqual(
    rankByCosineSimilarity([1, 0], candidates, { minSimilarity: 0.5 }).map((r) => r.object_id),
    ['a', 'b']
  );
  assert.deepEqual(
    rankByCosineSimilarity([1, 0], candidates, { limit: 1 }).map((r) => r.object_id),
    ['a']
  );
});
