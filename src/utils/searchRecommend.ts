import { SPEC_URNS, type SearchDoc } from '@shiguang/core';

/**
 * Picks up to `limit` real recommended items from `searchDocs` for the
 * netdisk-style search landing view, prioritizing items with visual media,
 * high-priority / active todos, and recent updates.
 */
export function pickRecommendedDocs(
  docs: SearchDoc[],
  specFilter: string,
  limit = 6
): SearchDoc[] {
  const knownSpecs = new Set<string>(Object.values(SPEC_URNS));
  const pool = docs.filter((doc) => {
    if (specFilter === 'all') return true;
    if (specFilter === 'unknown') return !knownSpecs.has(doc.spec_urn);
    return doc.spec_urn === specFilter;
  });

  const scored = pool.map((doc) => {
    let score = 0;
    if (doc.media_refs && doc.media_refs.length > 0) score += 3;
    if (doc.facets?.priority === 'high' || doc.facets?.priority === 'urgent') score += 2.5;
    if (doc.spec_urn === SPEC_URNS.IDEA || doc.spec_urn === SPEC_URNS.NOTE) score += 1.2;
    if (doc.facets?.status === 'in_progress' || doc.facets?.status === 'open') score += 1;
    const ts = Date.parse(doc.updated_at);
    return { doc, score, ts: Number.isFinite(ts) ? ts : 0 };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.ts - a.ts;
  });

  return scored.slice(0, Math.max(0, limit)).map((entry) => entry.doc);
}

/**
 * Extracts up to `limit` frequent, real tags across `searchDocs` for quick-search chips.
 */
export function extractSuggestedQueries(docs: SearchDoc[], limit = 6): string[] {
  const counts = new Map<string, number>();
  for (const doc of docs) {
    for (const rawTag of doc.tags ?? []) {
      const tag = rawTag.trim();
      if (!tag) continue;
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, Math.max(0, limit))
    .map(([tag]) => tag);
}
