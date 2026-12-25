import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ObjectEmbedding, type SearchDoc, type ShiguangObject } from '@shiguang/core';
import { ApiSemanticRetriever, type SemanticRetrieverDeps } from '../services/semanticRetriever';
import { fuseSearchResults, semanticRecall } from './semanticRecall';

function makeDoc(id: string): SearchDoc {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.NOTE,
    title: id,
    body: '',
    facets: {},
    media_refs: [],
    tags: [],
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

function makeObj(id: string, allowVector = true, localOnly = false): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.NOTE,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: localOnly, allow_vector: allowVector },
    payload: { title: `标题 ${id}`, content: '正文内容' },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

test('semanticRecall + fuseSearchResults with a fixture SemanticRetriever', async () => {
  const docsById = new Map([['a', makeDoc('a')], ['b', makeDoc('b')], ['c', makeDoc('c')]]);
  const fixtureRetriever = {
    embedQuery: async (text: string) => (text === '语义' ? [1, 0] : []),
    rankByCosine: async () => [
      { object_id: 'c', similarity: 0.9 },
      { object_id: 'a', similarity: 0.6 },
    ],
  };
  const semantic = await semanticRecall('语义', ['a', 'b', 'c'], docsById, fixtureRetriever);
  assert.deepEqual(semantic.map((r) => r.object_id), ['c', 'a']);
  assert.equal(semantic[0]!.score, 0.9);
  assert.deepEqual(semantic[0]!.matched_fields, []);

  const lexical = [
    { ...makeDoc('a'), score: 5, matched_fields: ['title'] },
    { ...makeDoc('b'), score: 2, matched_fields: ['content'] },
  ];
  assert.deepEqual(fuseSearchResults(lexical, semantic, false).map((r) => r.object_id), ['a', 'b']);
  // RRF: both 'a' and 'c' appear in one semantic + lexical/semantic lists
  const fused = fuseSearchResults(lexical, semantic, true);
  assert.equal(fused.length, 3);
  assert.deepEqual(fused[0]!.matched_fields, ['title']); // lexical metadata wins for 'a'
  assert.ok(fused.some((r) => r.object_id === 'c'));
});

test('ApiSemanticRetriever: respects privacy.allow_vector and lazily caches embeddings', async () => {
  const objects: Record<string, ShiguangObject> = {
    allowed: makeObj('allowed', true, false),
    forbidden: makeObj('forbidden', false, false),
    localOnly: makeObj('localOnly', true, true),
  };
  const cache = new Map<string, ObjectEmbedding>();
  const docEmbeds: number[][] = [];
  let embedCalls = 0;

  const deps: SemanticRetrieverDeps = {
    embedTexts: async (texts) => {
      embedCalls += 1;
      if (texts.length === 1 && texts[0] === '语义') return [[1, 0]]; // query
      for (const _text of texts) docEmbeds.push([1, 0]);
      return texts.map(() => [1, 0]);
    },
    getObjects: async (ids) => ids.map((id) => objects[id] ?? null),
    getEmbedding: async (id) => cache.get(id) ?? null,
    putEmbedding: async (record) => {
      cache.set(record.object_id, record);
    },
  };

  const retriever = new ApiSemanticRetriever(deps);
  const query = await retriever.embedQuery('语义');
  assert.deepEqual(query, [1, 0]);

  const ranked = await retriever.rankByCosine(query, ['allowed', 'forbidden', 'localOnly']);
  assert.deepEqual(ranked.map((r) => r.object_id), ['allowed']);
  assert.equal(cache.size, 1);
  assert.equal(docEmbeds.length, 1);
  assert.equal(embedCalls, 2);

  // second call hits the cache: no additional embed call at all
  const ranked2 = await retriever.rankByCosine(query, ['allowed']);
  assert.deepEqual(ranked2.map((r) => r.object_id), ['allowed']);
  assert.equal(embedCalls, 2);
  assert.equal(docEmbeds.length, 1);
});

test('ApiSemanticRetriever: doc embed failure is silently skipped', async () => {
  const objects: Record<string, ShiguangObject> = { a: makeObj('a') };
  const retriever = new ApiSemanticRetriever({
    embedTexts: async (texts) => {
      if (texts[0] === '语义') return [[1, 0]];
      throw new Error('embedding service offline');
    },
    getObjects: async (ids) => ids.map((id) => objects[id] ?? null),
    getEmbedding: async () => null,
    putEmbedding: async () => undefined,
  });
  const ranked = await retriever.rankByCosine([1, 0], ['a']);
  assert.deepEqual(ranked, []);
});
