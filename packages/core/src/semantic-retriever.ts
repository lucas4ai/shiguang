import type { PrivacyPolicy, SearchDoc } from './types';
import type { SearchResult } from './search-index';

/**
 * Semantic recall interface — RESERVED, NOT WIRED (ADR-003 §3.6).
 *
 * Lexical bigram retrieval is the only active query path today. This contract
 * prepares the optional semantic channel so it can be added later without
 * touching the retrieval contract:
 *
 * - Trigger: only as an OPTIONAL recall channel when lexical hits are empty
 *   or explicitly requested; never replaces the inverted index.
 * - Privacy: implementations MUST check `privacy.allow_vector` (see
 *   `vectorSearchAllowed`) before embedding or transferring any content.
 *   `local_only` objects never leave the device.
 * - Server side: `POST /api/ai/embed` (`src/services/aiClient.ts`) already
 *   exists with default `AI_EMBEDDING_BASE_URL=http://localhost:7860/v1`
 *   (WeMM, see `.env.example` / `docs/local-ai-services.md`).
 *
 * No implementation is registered in phase 1; keep query paths untouched.
 */
export interface SemanticRetriever {
  /**
   * Embed one query text into the provider's vector space.
   * Implementations must respect `privacy.allow_vector` and may return `[]`
   * when the embedding service is unavailable or disallowed.
   */
  embedQuery(text: string): Promise<number[]>;

  /**
   * Rank candidate object ids by cosine similarity between the query
   * embedding and each candidate's stored embedding. Implementations resolve
   * the stored embeddings for `candidateIds` themselves (object payload or a
   * dedicated vector store) and MUST skip candidates without one.
   */
  rankByCosine(
    embedding: number[],
    candidateIds: string[]
  ): Promise<Array<{ object_id: string; similarity: number }>>;
}

/**
 * Document text used for semantic embeddings (owner requirement 8):
 * 标题 + 摘要 + 标签 + 正文 of the projected SearchDoc, capped so one long note
 * never blows the embedding endpoint's input limit. Pure so the server indexer
 * and tests share one definition.
 */
export const EMBEDDING_TEXT_MAX_CHARS = 1200;

export function buildEmbeddingText(
  doc: Pick<SearchDoc, 'title' | 'body' | 'tags' | 'facets'> & { fields?: SearchDoc['fields'] },
  maxChars = EMBEDDING_TEXT_MAX_CHARS
): string {
  const summary = doc.fields?.summary ?? doc.facets?.summary ?? '';
  const tags = (doc.tags ?? []).join(' ');
  const parts: string[] = [];
  if (doc.title?.trim()) parts.push(`标题：${doc.title.trim()}`);
  if (summary?.trim()) parts.push(`摘要：${summary.trim()}`);
  if (tags.trim()) parts.push(`标签：${tags.trim()}`);
  if (doc.body?.trim()) parts.push(`正文：${doc.body.trim()}`);
  const text = parts.join('\n').trim();
  if (text.length <= maxChars) return text;
  return text.slice(0, maxChars);
}

/**
 * Cosine similarity in [-1, 1]; 0 for empty, mismatched or zero vectors.
 * Pure helper so implementations (and tests) share one definition.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / Math.sqrt(normA * normB);
}

export interface CosineCandidate {
  object_id: string;
  embedding?: number[] | null;
}

/**
 * Pure reference ranking used by `SemanticRetriever.rankByCosine`
 * implementations: cosine similarity against each candidate that carries an
 * embedding, similarity desc, ties by original order. Candidates without an
 * embedding are dropped.
 */
export interface RankOptions {
  /** Drop hits with similarity below this threshold (hybrid recall gate). */
  minSimilarity?: number;
  /** Keep at most `limit` hits after sorting (vector recall top-K). */
  limit?: number;
}

/**
 * Pure reference ranking used by `SemanticRetriever.rankByCosine`
 * implementations: cosine similarity against each candidate that carries an
 * embedding, similarity desc, ties by original order. Candidates without an
 * embedding are dropped. Optional `minSimilarity` / `limit` gate the recall.
 */
export function rankByCosineSimilarity(
  embedding: number[],
  candidates: CosineCandidate[],
  options?: RankOptions
): Array<{ object_id: string; similarity: number }> {
  if (embedding.length === 0) return [];
  const minSimilarity = options?.minSimilarity ?? 0;
  const ranked: Array<{ object_id: string; similarity: number }> = [];
  for (const candidate of candidates) {
    const vector = candidate.embedding;
    if (!vector || vector.length === 0) continue;
    const similarity = cosineSimilarity(embedding, vector);
    if (similarity <= 0 || similarity < minSimilarity) continue;
    ranked.push({ object_id: candidate.object_id, similarity });
  }
  ranked.sort((a, b) => b.similarity - a.similarity);
  const limit = options?.limit && options.limit > 0 ? options.limit : ranked.length;
  return ranked.slice(0, limit);
}

/**
 * Privacy gate for any vector work (ADR-003 §3.6): vector search requires an
 * explicit `allow_vector: true` and is forbidden for `local_only` objects.
 */
export function vectorSearchAllowed(privacy: PrivacyPolicy | undefined | null): boolean {
  if (!privacy) return false;
  if (privacy.local_only) return false;
  return privacy.allow_vector === true;
}

/**
 * Reciprocal Rank Fusion of lexical (bigram) and optional semantic result
 * lists. Deterministic, pure: merged ranking is RRF score desc, then
 * updated_at desc. Lexical metadata (`score`, `matched_fields`) wins on id
 * collisions; semantic-only hits carry `matched_fields: []`.
 */
export function rrfMerge(
  lexical: SearchResult[],
  semantic: SearchResult[],
  k = 60
): SearchResult[] {
  const byId = new Map<string, SearchResult>();
  const sources = new Map<string, { lexical: boolean; semantic: boolean }>();
  const mark = (id: string, source: 'lexical' | 'semantic') => {
    const entry = sources.get(id) ?? { lexical: false, semantic: false };
    entry[source] = true;
    sources.set(id, entry);
    return entry;
  };
  for (const hit of semantic) {
    mark(hit.object_id, 'semantic');
    byId.set(hit.object_id, hit);
  }
  for (const hit of lexical) {
    mark(hit.object_id, 'lexical');
    byId.set(hit.object_id, hit);
  }

  const rrf = new Map<string, number>();
  lexical.forEach((hit, index) => {
    rrf.set(hit.object_id, (rrf.get(hit.object_id) ?? 0) + 1 / (k + index + 1));
  });
  semantic.forEach((hit, index) => {
    rrf.set(hit.object_id, (rrf.get(hit.object_id) ?? 0) + 1 / (k + index + 1));
  });

  return Array.from(byId.values())
    .map((hit) => {
      const source = sources.get(hit.object_id);
      const semanticHit = semantic.find((s) => s.object_id === hit.object_id);
      const match_source = source?.lexical && source?.semantic
        ? 'hybrid'
        : source?.semantic
          ? 'semantic'
          : 'lexical';
      const similarity = semanticHit?.semantic_similarity ?? semanticHit?.score;
      return {
        ...hit,
        score: rrf.get(hit.object_id) ?? 0,
        match_source,
        ...(source?.semantic && typeof similarity === 'number' ? { semantic_similarity: similarity } : {}),
      } as SearchResult;
    })
    .sort((a, b) => b.score - a.score || (b.updated_at ?? '').localeCompare(a.updated_at ?? ''));
}
