/**
 * Idea card-flow helpers: Memos-style column count / compact mode persistence
 * and pinned-first ordering. Pure + unit-testable, no React imports.
 *
 * - `shiguang_idea_columns` — 1 / 2 / 3 CSS columns count (default 3).
 * - `shiguang_idea_compact` — compact card mode toggle (default off).
 * - `payload.pinned_at` (ISO 8601, idea.v1 merge_rules lww) pins a card to
 *   the top of the flow; unpinned cards keep the chosen time sort.
 */
import { ideaPinnedAtOf, type ShiguangObject } from '@shiguang/core';

export type IdeaColumnCount = 1 | 2 | 3;

export const IDEA_COLUMN_OPTIONS: readonly IdeaColumnCount[] = [1, 2, 3];

export const IDEA_COLUMNS_STORAGE_KEY = 'shiguang_idea_columns';
export const IDEA_COMPACT_STORAGE_KEY = 'shiguang_idea_compact';

export function readIdeaColumns(): IdeaColumnCount {
  if (typeof window === 'undefined') return 3;
  const saved = Number.parseInt(window.localStorage.getItem(IDEA_COLUMNS_STORAGE_KEY) ?? '', 10);
  return saved === 1 || saved === 2 || saved === 3 ? saved : 3;
}

export function readIdeaCompact(): boolean {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem(IDEA_COMPACT_STORAGE_KEY) === '1';
}

export function saveIdeaColumns(count: IdeaColumnCount): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(IDEA_COLUMNS_STORAGE_KEY, String(count));
}

export function saveIdeaCompact(compact: boolean): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(IDEA_COMPACT_STORAGE_KEY, compact ? '1' : '0');
}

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
