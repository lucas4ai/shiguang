import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SEARCH_FIELD_WEIGHTS,
  SEARCH_PHRASE_BONUS,
  SPEC_URNS,
  applyPhraseBonus,
  buildDocTokenFields,
  compareSearchResults,
  extractCjkPhrases,
  queryInvertedIndex,
  tokenPostingsForDoc,
  tokenizeSearch,
  type InvertedTokenRow,
  type SearchDoc,
} from './index';

function makeDoc(overrides: Partial<SearchDoc>): SearchDoc {
  return {
    object_id: 'obj_x',
    spec_urn: 'urn:shiguang:object:note:1',
    title: '',
    body: '',
    facets: {},
    media_refs: [],
    tags: [],
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('tokenizeSearch: latin words, lowercased, deduped, length floor', () => {
  assert.deepEqual(tokenizeSearch('Hello World hello'), ['hello', 'world']);
  assert.deepEqual(tokenizeSearch('A a the TODO_2024 v2'), ['the', 'todo_2024', 'v2']);
  // single latin char below the length floor is dropped
  assert.deepEqual(tokenizeSearch('x'), []);
});

test('tokenizeSearch: keeps _ and - in latin words, pure digit runs whole', () => {
  assert.deepEqual(tokenizeSearch('e2e-test A/B_testing'), ['e2e-test', 'b_testing']);
  assert.deepEqual(tokenizeSearch('2026 12345 7'), ['2026', '12345']);
});

test('tokenizeSearch: extracts exact CJK phrases (>=3 chars) for the bonus channel', () => {
  assert.deepEqual(extractCjkPhrases('时间管理法 sync 白板架构'), ['时间管理法', '白板架构']);
  assert.deepEqual(extractCjkPhrases('同步 协议'), []);
  assert.deepEqual(extractCjkPhrases(''), []);
});

test('tokenizeSearch: CJK bigrams with overlap', () => {
  assert.deepEqual(tokenizeSearch('时间管理'), ['时间', '间管', '管理']);
});

test('tokenizeSearch: mixed CJK+latin and punctuation boundaries', () => {
  const tokens = tokenizeSearch('使用React写笔记，keep focus!');
  assert.ok(tokens.includes('react'));
  assert.ok(tokens.includes('keep'));
  assert.ok(tokens.includes('focus'));
  assert.ok(tokens.includes('使用'));
  assert.ok(tokens.includes('写笔'));
  assert.ok(tokens.includes('笔记'));
  // punctuation never leaks into tokens
  for (const token of tokens) {
    assert.ok(!/[，！,!\s]/.test(token), `unexpected punctuation in token: ${token}`);
  }
});

test('tokenizeSearch: full-width forms folded via NFKC', () => {
  assert.deepEqual(tokenizeSearch('ＴＯＤＯ Ｎote１２３'), ['todo', 'note123']);
});

test('tokenizeSearch: isolated single CJK char stays searchable', () => {
  assert.deepEqual(tokenizeSearch('红。绿'), ['红', '绿']);
  // inside a longer run the same chars only appear via bigrams
  assert.deepEqual(tokenizeSearch('红色'), ['红色']);
});

test('tokenizeSearch: empty and whitespace-only input', () => {
  assert.deepEqual(tokenizeSearch(''), []);
  assert.deepEqual(tokenizeSearch('   '), []);
  assert.deepEqual(tokenizeSearch('，。！'), []);
  assert.deepEqual(tokenizeSearch(undefined as unknown as string), []);
});

test('buildDocTokenFields: maps tokens to their distinct source fields', () => {
  const doc = makeDoc({
    title: '同步协议',
    tags: ['协议'],
    body: 'protocol notes',
    facets: { status: 'open' },
    history_text: ['原始的历史记录'],
  });
  const map = buildDocTokenFields(doc);
  assert.deepEqual(map.get('同步'), ['title']);
  assert.deepEqual(map.get('协议'), ['title', 'tags']);
  assert.deepEqual(map.get('protocol'), ['body']);
  assert.deepEqual(map.get('open'), ['facets']);
  assert.deepEqual(map.get('原始'), ['history']);
  assert.deepEqual(map.get('历史'), ['history']);
  // spec_urn tokens are indexed under the spec field
  assert.deepEqual(map.get('shiguang'), ['spec']);
});

test('tokenPostingsForDoc derives weights from fields', () => {
  const postings = tokenPostingsForDoc(SPEC_URNS.NOTE, 'obj_1', ['title', 'body']);
  assert.deepEqual(postings, [
    { object_id: 'obj_1', field: 'title', weight: SEARCH_FIELD_WEIGHTS.title },
    { object_id: 'obj_1', field: 'body', weight: SEARCH_FIELD_WEIGHTS.body },
  ]);
});

function buildIndex(docs: SearchDoc[]): Map<string, InvertedTokenRow> {
  const rows = new Map<string, InvertedTokenRow>();
  for (const doc of docs) {
    for (const [token, fields] of buildDocTokenFields(doc)) {
      const row = rows.get(token) ?? { token, postings: [] };
      row.postings.push(...tokenPostingsForDoc(doc.spec_urn, doc.object_id, fields));
      rows.set(token, row);
    }
  }
  return rows;
}

function query(rows: Map<string, InvertedTokenRow>, term: string, includeHistory = false) {
  const tokens = tokenizeSearch(term);
  return queryInvertedIndex(tokens, tokens.map((t) => rows.get(t)), { includeHistory });
}

test('queryInvertedIndex: multi-word AND across latin and bigram tokens', () => {
  const docs = [
    makeDoc({ object_id: 'a', title: 'sync protocol 同步协议' }),
    makeDoc({ object_id: 'b', title: 'protocol only' }),
    makeDoc({ object_id: 'c', title: '同步 only' }),
  ];
  const rows = buildIndex(docs);
  const hits = query(rows, 'protocol 同步').map((h) => h.object_id);
  assert.deepEqual(hits, ['a']);
  assert.deepEqual(query(rows, 'protocol missing_token'), []);
});

test('queryInvertedIndex: title hit outranks body hit (field weighting)', () => {
  const docs = [
    makeDoc({ object_id: 'body_hit', title: 'unrelated', body: 'quantum notes' }),
    makeDoc({ object_id: 'title_hit', title: 'quantum 概率', body: 'other' }),
  ];
  const rows = buildIndex(docs);
  const ranked = query(rows, 'quantum').sort(compareSearchResults);
  const [first] = ranked;
  assert.equal(first!.object_id, 'title_hit');
  assert.equal(first!.score, SEARCH_FIELD_WEIGHTS.title);
  assert.deepEqual(first!.matched_fields, ['title']);
});

test('queryInvertedIndex: multi-field and multi-token hits accumulate', () => {
  const docs = [
    makeDoc({ object_id: 'multi', title: 'sync protocol', body: 'sync', tags: ['sync'] }),
    makeDoc({ object_id: 'single', title: 'sync' }),
  ];
  const rows = buildIndex(docs);
  const [first] = query(rows, 'sync');
  assert.equal(first!.object_id, 'multi');
  // one token hit in title + tags + body = 3 + 2.5 + 1
  assert.equal(first!.score, SEARCH_FIELD_WEIGHTS.title + SEARCH_FIELD_WEIGHTS.tags + SEARCH_FIELD_WEIGHTS.body);
  assert.deepEqual([...first!.matched_fields].sort(), ['body', 'tags', 'title']);

  const [both] = query(rows, 'sync protocol');
  assert.equal(both!.object_id, 'multi');
  assert.equal(both!.score, (3 + 2.5 + 1) + SEARCH_FIELD_WEIGHTS.title);
});

test('queryInvertedIndex: history excluded by default, included on demand', () => {
  const docs = [
    makeDoc({ object_id: 'live', title: 'visible note' }),
    makeDoc({ object_id: 'ghost', title: 'unrelated', history_text: ['archived 原始输入'] }),
  ];
  const rows = buildIndex(docs);
  assert.deepEqual(query(rows, 'archived'), []);
  assert.deepEqual(query(rows, '原始'), []);
  const withHistory = query(rows, 'archived', true);
  assert.deepEqual(withHistory.map((h) => h.object_id), ['ghost']);
  assert.equal(withHistory[0]!.score, SEARCH_FIELD_WEIGHTS.history);
  assert.deepEqual(withHistory[0]!.matched_fields, ['history']);
  // doc matching live fields AND history still counts live fields only
  const docs2 = [makeDoc({ object_id: 'both', title: 'archived note', history_text: ['archived old'] })];
  const rows2 = buildIndex(docs2);
  assert.deepEqual(query(rows2, 'archived')[0]!.matched_fields, ['title']);
  assert.deepEqual(query(rows2, 'archived', true)[0]!.matched_fields, ['title', 'history']);
});

test('queryInvertedIndex: spec field keeps type-name recall', () => {
  const rows = buildIndex([
    makeDoc({ object_id: 't1', spec_urn: 'urn:shiguang:object:todo:1', title: '买牛奶' }),
  ]);
  const hits = query(rows, 'todo');
  assert.deepEqual(hits.map((h) => h.object_id), ['t1']);
  assert.deepEqual(hits[0]!.matched_fields, ['spec']);
});

test('queryInvertedIndex: unknown token yields no candidates', () => {
  const rows = buildIndex([makeDoc({ object_id: 'a', title: 'hello' })]);
  assert.deepEqual(query(rows, 'zzqq'), []);
});

test('compareSearchResults: score desc, then updated_at desc', () => {
  const results = [
    { ...makeDoc({ object_id: 'old-high', updated_at: '2026-01-01T00:00:00.000Z' }), score: 5, matched_fields: ['title' as const] },
    { ...makeDoc({ object_id: 'new-high', updated_at: '2026-02-01T00:00:00.000Z' }), score: 5, matched_fields: ['title' as const] },
    { ...makeDoc({ object_id: 'low', updated_at: '2026-03-01T00:00:00.000Z' }), score: 1, matched_fields: [] },
  ];
  results.sort(compareSearchResults);
  assert.deepEqual(results.map((r) => r.object_id), ['new-high', 'old-high', 'low']);
});

test('buildDocTokenFields: per-field text map applies per-object weights', () => {
  const doc = makeDoc({
    spec_urn: SPEC_URNS.NOTE,
    fields: {
      title: '同步协议',
      aliases: '双链别名',
      content: '同步协议的正文',
      tags: '同步',
      history: '同步历史',
    },
  });
  const map = buildDocTokenFields(doc);
  assert.deepEqual(map.get('同步'), ['title', 'content', 'tags', 'history']);
  const postings = tokenPostingsForDoc(SPEC_URNS.NOTE, doc.object_id, map.get('同步')!);
  assert.deepEqual(postings.map((p) => [p.field, p.weight]), [
    ['title', 3],
    ['content', 1],
    ['tags', 2.5],
    ['history', 0.5],
  ]);
});

test('applyPhraseBonus: exact >=3 CJK phrase adds bonus, history invisible by default', () => {
  const docs = [
    makeDoc({ object_id: 'exact', fields: { title: '时间管理法笔记' } }),
    makeDoc({ object_id: 'false-positive', fields: { title: '时间管理方案' } }),
    makeDoc({ object_id: 'history-only', fields: { history: '时间管理法' } }),
  ];
  const results = docs.map((doc) => ({ ...doc, score: 1, matched_fields: ['title' as const] }));
  applyPhraseBonus(results, ['时间管理法']);
  assert.equal(results[0]!.score, 1 + SEARCH_PHRASE_BONUS);
  assert.equal(results[1]!.score, 1);
  assert.equal(results[2]!.score, 1);
  applyPhraseBonus(results, ['时间管理法'], { includeHistory: true });
  assert.equal(results[2]!.score, 1 + SEARCH_PHRASE_BONUS);
});
