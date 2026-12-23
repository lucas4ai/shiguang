import test from 'node:test';
import assert from 'node:assert/strict';
import {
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
