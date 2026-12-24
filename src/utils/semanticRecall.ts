import { rrfMerge, type SearchResult, type SearchDoc, type SemanticRetriever } from '@shiguang/core';

/**
 * Optional semantic recall + RRF fusion (ADR-003 §3.6 + 前端混合检索决策).
 * Kept as a pure/async helper so the mock-retriever merging behavior is unit
 * testable without a browser or embedding service.
 */

export const SEMANTIC_CANDIDATE_CAP = 120;
export const RRF_K = 60;

export async function semanticRecall(
  term: string,
  candidateIds: string[],
  docsById: Map<string, SearchDoc>,
  retriever: SemanticRetriever
): Promise<SearchResult[]> {
  if (!term.trim() || candidateIds.length === 0) return [];
  const embedding = await retriever.embedQuery(term);
  if (embedding.length === 0) return [];
  const ranked = await retriever.rankByCosine(embedding, candidateIds);
  const results: SearchResult[] = [];
  for (const { object_id, similarity } of ranked) {
    const doc = docsById.get(object_id);
    if (!doc || similarity <= 0) continue;
    results.push({ ...doc, score: similarity, matched_fields: [] });
  }
  return results;
}

/** Lexical results + optional semantic results -> RRF merged, deduped ranking. */
export function fuseSearchResults(
  lexical: SearchResult[],
  semantic: SearchResult[],
  enableSemantic: boolean
): SearchResult[] {
  if (!enableSemantic) return lexical;
  return rrfMerge(lexical, semantic, RRF_K);
}
