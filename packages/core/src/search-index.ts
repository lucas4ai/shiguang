import type { SearchDoc } from './types';
import {
  SEARCH_FIELD_WEIGHTS,
  SEARCH_PHRASE_BONUS,
  getSearchFieldWeight,
  type SearchBucket,
} from './search-config';

/**
 * Unified lexical search layer (ADR-003 §3.1 / §3.2 + 检索字段与粒度最终决策).
 *
 * Pure, dependency-free functions shared by the IndexedDB inverted index and
 * the offline benchmark. Tokenizer rules reuse the latin-word + CJK-bigram
 * scheme of `tokenizeForRoute` (capture-router), extended for search with
 * NFKC normalization (full-width forms), hyphens and isolated single CJK
 * chars. Postings carry per-object field paths with weights resolved from
 * `search-config` (derived from the schema's `search_index`).
 */

/** Regexes shared with `tokenizeForRoute` so routing and search stay consistent. */
export const SEARCH_LATIN_WORD_RE = /[a-z0-9_-]{2,}/g;
export const SEARCH_CJK_RUN_RE = /[\u4e00-\u9fff]+/g;

/**
 * Field ids of the unified inverted index: structural buckets plus any
 * payload field path declared by a spec's `search_index` (e.g. `content`,
 * `subtasks[].text`, `extracted_meta`).
 */
export type SearchIndexField = SearchBucket | (string & {});

export { SEARCH_FIELD_WEIGHTS, SEARCH_PHRASE_BONUS };

/**
 * Unified search tokenizer: latin/digit words (>=2 chars, keeping `_` and
 * `-`, lowercased, pure digit runs kept whole) + CJK 2-gram sliding window.
 * Full-width latin/digits are folded via NFKC. Isolated single CJK chars are
 * kept so they stay findable; longer runs produce overlapping bigrams.
 * Deduped, order: latin words then CJK tokens.
 */
export function tokenizeSearch(text: string): string[] {
  const tokens = new Set<string>();
  const normalized = (text ?? '').normalize('NFKC').toLowerCase();
  for (const word of normalized.match(SEARCH_LATIN_WORD_RE) ?? []) {
    tokens.add(word);
  }
  for (const run of normalized.match(SEARCH_CJK_RUN_RE) ?? []) {
    if (run.length === 1) {
      tokens.add(run);
      continue;
    }
    for (let i = 0; i + 1 < run.length; i += 1) {
      tokens.add(run.slice(i, i + 2));
    }
  }
  return Array.from(tokens);
}

/**
 * Exact CJK phrase channel (>=3 contiguous CJK chars): a bigram index can
 * produce false positives for longer phrases, so the query's whole CJK runs
 * are checked verbatim against candidate docs and add a relevance bonus.
 */
export function extractCjkPhrases(text: string): string[] {
  return Array.from(
    new Set((text ?? '').match(SEARCH_CJK_RUN_RE)?.filter((run) => run.length >= 3) ?? [])
  );
}

/** Legacy doc fallback: builds the same per-field text map from flattened buckets. */
function legacyDocFields(doc: SearchDoc): Record<string, string> {
  return {
    title: doc.title ?? '',
    body: doc.body ?? '',
    tags: (doc.tags ?? []).join(' '),
    facets: Object.values(doc.facets ?? {}).join(' '),
    spec: doc.spec_urn ?? '',
    history: (doc.history_text ?? []).join(' '),
  };
}

/**
 * Per-document token map: token -> distinct field ids of THIS doc containing
 * the token. Uses `doc.fields` (per-payload-field projection) when present,
 * with a bucket-level fallback for docs written before the upgrade.
 */
export function buildDocTokenFields(doc: SearchDoc): Map<string, SearchIndexField[]> {
  const map = new Map<string, SearchIndexField[]>();
  const fields = doc.fields && Object.keys(doc.fields).length > 0 ? doc.fields : legacyDocFields(doc);
  for (const [field, text] of Object.entries(fields)) {
    if (!text) continue;
    for (const token of tokenizeSearch(text)) {
      const list = map.get(token);
      if (!list) {
        map.set(token, [field]);
      } else if (!list.includes(field)) {
        list.push(field);
      }
    }
  }
  return map;
}

export interface InvertedPosting {
  object_id: string;
  field: SearchIndexField;
  weight: number;
}

export interface InvertedTokenRow {
  token: string;
  postings: InvertedPosting[];
}

/** Row shape of the `doc_tokens` side table (per-doc token list for O(tokens) removal). */
export interface DocTokenRow {
  object_id: string;
  tokens: string[];
}

/** Postings one document contributes for one token, with per-object field weights. */
export function tokenPostingsForDoc(
  specUrn: string,
  objectId: string,
  fields: SearchIndexField[]
): InvertedPosting[] {
  return fields.map((field) => ({
    object_id: objectId,
    field,
    weight: getSearchFieldWeight(specUrn, field),
  }));
}

export interface ScoredSearchCandidate {
  object_id: string;
  /** Accumulated field weights over all matched query tokens (+ phrase bonus). */
  score: number;
  /** Distinct fields that contributed (history only when explicitly included). */
  matched_fields: SearchIndexField[];
}

export interface InvertedQueryOptions {
  /** Default false: `history` postings are invisible to the AND-intersection. */
  includeHistory?: boolean;
}

/**
 * AND-intersect candidate ids across posting lists, then accumulate field
 * weights per candidate. Every returned candidate matched EVERY token in a
 * visible field, so with `includeHistory: false` history-only documents are
 * excluded by construction. Returns UNSORTED candidates; sort with
 * `compareSearchResults` once updated_at is known.
 */
export function queryInvertedIndex(
  tokens: string[],
  rows: Array<InvertedTokenRow | null | undefined>,
  options?: InvertedQueryOptions
): ScoredSearchCandidate[] {
  const includeHistory = options?.includeHistory ?? false;
  if (tokens.length === 0 || rows.length !== tokens.length) return [];

  const visible = rows.map((row) =>
    row ? row.postings.filter((p) => includeHistory || p.field !== 'history') : null
  );
  if (visible.some((list) => !list || list.length === 0)) return [];
  const lists = visible.filter((list): list is InvertedPosting[] => Boolean(list));

  // AND: start from the smallest visible list, filter through the others.
  let candidates = new Set<string>();
  let smallest = lists[0];
  for (const list of lists) {
    if (list.length < smallest.length) smallest = list;
  }
  for (const p of smallest) candidates.add(p.object_id);
  for (const list of lists) {
    if (list === smallest) continue;
    const next = new Set<string>();
    for (const p of list) {
      if (candidates.has(p.object_id)) next.add(p.object_id);
    }
    candidates = next;
    if (candidates.size === 0) return [];
  }

  const scored = new Map<string, { score: number; fields: Set<SearchIndexField> }>();
  for (const list of lists) {
    for (const p of list) {
      if (!candidates.has(p.object_id)) continue;
      let entry = scored.get(p.object_id);
      if (!entry) {
        entry = { score: 0, fields: new Set() };
        scored.set(p.object_id, entry);
      }
      entry.score += p.weight;
      entry.fields.add(p.field);
    }
  }

  return Array.from(scored.entries()).map(([object_id, entry]) => ({
    object_id,
    score: entry.score,
    matched_fields: Array.from(entry.fields),
  }));
}

/**
 * Adds the exact CJK phrase bonus to matching results (post-fetch); the
 * "history" field is invisible unless `includeHistory` is set.
 */
export function applyPhraseBonus(
  results: SearchResult[],
  phrases: string[],
  options?: { includeHistory?: boolean }
): void {
  if (phrases.length === 0 || results.length === 0) return;
  const includeHistory = options?.includeHistory ?? false;
  for (const result of results) {
    const fields = result.fields && Object.keys(result.fields).length > 0
      ? result.fields
      : legacyDocFields(result);
    for (const [field, text] of Object.entries(fields)) {
      if (field === 'history' && !includeHistory) continue;
      if (!text) continue;
      for (const phrase of phrases) {
        if (text.includes(phrase)) result.score += SEARCH_PHRASE_BONUS;
      }
    }
  }
}

export interface SearchResultMeta {
  score: number;
  matched_fields: SearchIndexField[];
  /** Hybrid recall: cosine similarity of the semantic hit (0–1). */
  semantic_similarity?: number;
  /** Hybrid recall: which channel(s) surfaced this hit (rrfMerge sets it). */
  match_source?: 'lexical' | 'semantic' | 'hybrid';
}

/** Query result: the stored SearchDoc plus lexical scoring metadata. */
export interface SearchResult extends SearchDoc, SearchResultMeta {}

/**
 * Final ordering (ADR-003 §3.2): score desc, then updated_at desc so equal
 * scores keep the "latest content first" semantics.
 */
export function compareSearchResults(
  a: { updated_at?: string; score?: number },
  b: { updated_at?: string; score?: number }
): number {
  const scoreA = a.score ?? 0;
  const scoreB = b.score ?? 0;
  if (scoreB !== scoreA) return scoreB - scoreA;
  return (b.updated_at ?? '').localeCompare(a.updated_at ?? '');
}
