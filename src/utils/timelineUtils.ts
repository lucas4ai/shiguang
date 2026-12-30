/**
 * Shared pure helpers for object「时间线」views (media / note / future objects).
 *
 * No React imports — everything here is unit-testable with `node --test`.
 * Object-specific timestamp resolution (media `captured_at`, note
 * `last_edited_at` / `updated_at`) stays in the caller and is injected via
 * `getIso`, so ordering + sticky-header bucketing keeps one single口径.
 */

export type TimelineGranularity = 'year' | 'month' | 'day';

export const TIMELINE_GRANULARITIES: readonly {
  id: TimelineGranularity;
  label: string;
}[] = [
  { id: 'year', label: '年' },
  { id: 'month', label: '月' },
  { id: 'day', label: '日' },
];

export const DEFAULT_TIMELINE_GRANULARITY: TimelineGranularity = 'day';

/** 2026年12月 style month label for timeline / grid section headers. */
export function monthKeyOf(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '未知时间';
  return `${date.getFullYear()}年${date.getMonth() + 1}月`;
}

/** 2026年 style year label for year-granularity timeline headers. */
export function yearKeyOf(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '未知时间';
  return `${date.getFullYear()}年`;
}

/** Timeline day bucket key: YYYY-MM-DD, or 'unknown' for invalid dates. */
export function dayKeyOf(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'unknown';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

/** Sticky timeline day label: 今天 / 昨天 / 2026-12-24（周六）. */
export function dayLabelOf(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '未知日期';
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayMs = 24 * 3600 * 1000;
  const diff = Math.round((startOfDay(date) - startOfDay(now)) / dayMs);
  if (diff === 0) return '今天';
  if (diff === -1) return '昨天';
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const weekday = weekdays[date.getDay()];
  const yearPrefix = y === now.getFullYear() ? '' : `${y}年`;
  return `${yearPrefix}${m}-${d}（${weekday}）`;
}

export interface TimelineGroup<T> {
  /** Stable bucket key (y2026 / m2026-12 / 2026-12-24 / unknown). */
  key: string;
  /** Sticky header label (2026年 / 2026年12月 / 今天 / 2026-12-24（周三）). */
  label: string;
  items: T[];
}

/**
 * Groups an (already newest-first) list by the chosen timeline granularity.
 * Input order is preserved inside each bucket, so the sticky timeline header
 * pattern keeps working unchanged for every object type.
 */
export function groupByTimelineGranularity<T>(
  list: readonly T[],
  granularity: TimelineGranularity,
  getIso: (item: T) => string,
  now: Date = new Date()
): TimelineGroup<T>[] {
  const buckets = new Map<string, TimelineGroup<T>>();
  for (const item of list) {
    const iso = getIso(item);
    const date = new Date(iso);
    const valid = !Number.isNaN(date.getTime());
    const key = !valid
      ? 'unknown'
      : granularity === 'year'
        ? `y${date.getFullYear()}`
        : granularity === 'month'
          ? `m${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
          : dayKeyOf(iso);
    const label = !valid
      ? '未知时间'
      : granularity === 'year'
        ? yearKeyOf(iso)
        : granularity === 'month'
          ? monthKeyOf(iso)
          : dayLabelOf(iso, now);
    const bucket = buckets.get(key) ?? { key, label, items: [] };
    bucket.items.push(item);
    buckets.set(key, bucket);
  }
  return Array.from(buckets.values());
}

/** Reads a persisted timeline granularity (`年/月/日`), falling back to 日. */
export function readSavedTimelineGranularity(storageKey: string): TimelineGranularity {
  if (typeof window === 'undefined') return DEFAULT_TIMELINE_GRANULARITY;
  const saved = window.localStorage.getItem(storageKey);
  return TIMELINE_GRANULARITIES.some((g) => g.id === saved)
    ? (saved as TimelineGranularity)
    : DEFAULT_TIMELINE_GRANULARITY;
}

/** Persists timeline granularity under the caller's storage key. */
export function saveTimelineGranularity(
  storageKey: string,
  granularity: TimelineGranularity
): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(storageKey, granularity);
}
