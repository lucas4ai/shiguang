/**
 * Idea card-flow helpers: pinned-first ordering. Pure + unit-testable, no
 * React imports. (P2-4：列数 / 紧凑两个展示旋钮已砍，卡片流改响应式列
 * `columns-1 sm:columns-2 xl:columns-3`；`shiguang_idea_columns` /
 * `shiguang_idea_compact` 两个 localStorage 键废弃。)
 *
 * - `payload.pinned_at` (ISO 8601, idea.v1 merge_rules lww) pins a card to
 *   the top of the flow; unpinned cards keep the chosen time sort.
 */
import { ideaPinnedAtOf, type ShiguangObject } from '@shiguang/core';

/** Pinned-at ISO string of an idea, or null when unpinned / invalid. */
export function ideaPinnedAt(obj: ShiguangObject): string | null {
  return ideaPinnedAtOf(obj.payload);
}

export function isIdeaPinned(obj: ShiguangObject): boolean {
  return ideaPinnedAt(obj) !== null;
}

export type IdeaFlowSortKey = 'updated' | 'created';

/**
 * Sorts the card flow / list: pinned ideas first (newest pin first), then the
 * chosen time sort (both descending). Stable and dependency-free.
 */
export function sortIdeasForFlow(
  list: readonly ShiguangObject[],
  sort: IdeaFlowSortKey
): ShiguangObject[] {
  return [...list].sort((a, b) => {
    const pa = ideaPinnedAt(a);
    const pb = ideaPinnedAt(b);
    if (Boolean(pa) !== Boolean(pb)) return pa ? -1 : 1;
    if (pa && pb && pa !== pb) return pb.localeCompare(pa);
    return sort === 'created'
      ? b.created_at.localeCompare(a.created_at)
      : b.updated_at.localeCompare(a.updated_at);
  });
}
