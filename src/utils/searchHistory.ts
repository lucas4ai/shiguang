/** Recent search terms recorded when the search-scoped composer finds hits (ADR-003 B.2). */

const STORAGE_KEY = 'shiguang_search_history';
const MAX_TERMS = 20;

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function loadSearchHistory(): string[] {
  const store = storage();
  if (!store) return [];
  try {
    const parsed = JSON.parse(store.getItem(STORAGE_KEY) ?? '[]') as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, MAX_TERMS)
      : [];
  } catch {
    return [];
  }
}

export function recordSearchTerm(term: string): string[] {
  const clean = term.trim();
  if (!clean) return loadSearchHistory();
  const next = [clean, ...loadSearchHistory().filter((t) => t !== clean)].slice(0, MAX_TERMS);
  const store = storage();
  try {
    store?.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // private mode / quota — history is best-effort
  }
  return next;
}
