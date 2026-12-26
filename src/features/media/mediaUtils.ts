/**
 * Pure helpers shared by the media grid / timeline views, the detail
 * lightbox and the media scope handlers. No React imports — everything
 * here is unit-testable with `node --test`.
 */
import type { BlobRecord, ShiguangObject } from '@shiguang/core';

export type MediaKindFilter =
  | 'all'
  | 'whiteboard'
  | 'receipt'
  | 'photo'
  | 'audio'
  | 'video'
  | 'document';

export const MEDIA_KIND_FILTERS: readonly { id: MediaKindFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'whiteboard', label: '白板' },
  { id: 'receipt', label: '票据' },
  { id: 'photo', label: '照片' },
  { id: 'audio', label: '音频' },
  { id: 'video', label: '视频' },
  { id: 'document', label: '文档' },
];

/** Chinese label lookup that tolerates unknown kinds. */
export function mediaKindLabelOf(kind: string): string {
  const hit = MEDIA_KIND_FILTERS.find((f) => f.id === kind);
  return hit && hit.id !== 'all' ? hit.label : kind || '媒体';
}

export function mediaKindOf(obj: ShiguangObject): string {
  const raw = obj.payload?.media_kind;
  return typeof raw === 'string' && raw ? raw : 'photo';
}

export function isMediaObject(obj: ShiguangObject): boolean {
  return obj.spec_urn === 'urn:shiguang:object:media:1' && !obj.deleted_at;
}

/** Blob refs attached to a media object, tolerating non-array values. */
export function mediaRefsOf(obj: ShiguangObject): string[] {
  const refs = obj.payload?.media_refs;
  return Array.isArray(refs) ? refs.filter((r): r is string => typeof r === 'string') : [];
}

export interface MediaTimestampMeta {
  /** ISO timestamp used for grid ordering / timeline bucketing. */
  capturedAt: string;
  /** True when captured_at came from the payload (v1.1) rather than the envelope. */
  explicit: boolean;
}

/**
 * Captured time resolution: `payload.captured_at` (拍摄时间, v1.1) first,
 * then the envelope `created_at` as a fallback. `captured_at` is a pure
 * payload field and stays backward compatible with 1.0.0 objects.
 */
export function capturedAtOf(obj: ShiguangObject): MediaTimestampMeta {
  const raw = obj.payload?.captured_at;
  if (typeof raw === 'string' && raw && !Number.isNaN(new Date(raw).getTime())) {
    return { capturedAt: raw, explicit: true };
  }
  return { capturedAt: obj.created_at, explicit: false };
}

export function capturedTimestampOf(obj: ShiguangObject): number {
  return new Date(capturedAtOf(obj).capturedAt).getTime();
}

/** Reviewed state is derived from `reviewed_at` (shared media/clip semantic). */
export function reviewedAtOf(obj: ShiguangObject): string | null {
  const raw = obj.payload?.reviewed_at;
  return typeof raw === 'string' && raw ? raw : null;
}

export function isReviewed(obj: ShiguangObject): boolean {
  return reviewedAtOf(obj) !== null;
}

/** Audio / video length in seconds, when present. */
export function durationSecondsOf(obj: ShiguangObject): number | null {
  const raw = obj.payload?.duration_s;
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : null;
}

export function locationOf(obj: ShiguangObject): string | null {
  const raw = obj.payload?.location;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

/** Formats a duration in seconds as m:ss / h:mm:ss. */
export function formatMediaDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** 2026年12月 style month label for grid section headers. */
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

export function matchesKindFilter(obj: ShiguangObject, filter: MediaKindFilter): boolean {
  if (filter === 'all') return true;
  return mediaKindOf(obj) === filter;
}

export function mediaCountByKind(list: readonly ShiguangObject[]): Record<MediaKindFilter, number> {
  const counts = {
    all: list.length,
    whiteboard: 0,
    receipt: 0,
    photo: 0,
    audio: 0,
    video: 0,
    document: 0,
  } as Record<MediaKindFilter, number>;
  for (const obj of list) {
    const kind = mediaKindOf(obj);
    if (kind in counts) counts[kind as MediaKindFilter] += 1;
  }
  return counts;
}

export interface MediaMonthGroup {
  key: string;
  items: ShiguangObject[];
}

/** Google-Photos-style month buckets, newest first. */
export function groupMediaByMonth(list: readonly ShiguangObject[]): MediaMonthGroup[] {
  const buckets = new Map<string, ShiguangObject[]>();
  for (const obj of list) {
    const key = monthKeyOf(capturedAtOf(obj).capturedAt);
    const bucket = buckets.get(key) ?? [];
    bucket.push(obj);
    buckets.set(key, bucket);
  }
  return Array.from(buckets.entries()).map(([key, items]) => ({ key, items }));
}

export interface MediaDayGroup {
  key: string;
  items: ShiguangObject[];
}

/** Timeline day buckets (newest first); input should already be sorted desc. */
export function groupMediaByDay(list: readonly ShiguangObject[]): MediaDayGroup[] {
  const buckets = new Map<string, MediaDayGroup>();
  for (const obj of list) {
    const date = new Date(capturedAtOf(obj).capturedAt);
    const key = Number.isNaN(date.getTime())
      ? 'unknown'
      : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
          date.getDate()
        ).padStart(2, '0')}`;
    const bucket = buckets.get(key) ?? { key, items: [] };
    bucket.items.push(obj);
    buckets.set(key, bucket);
  }
  return Array.from(buckets.values());
}

/** Immich-style timeline granularity. */
export type MediaTimelineGranularity = 'year' | 'month' | 'day';

export const MEDIA_TIMELINE_GRANULARITIES: readonly {
  id: MediaTimelineGranularity;
  label: string;
}[] = [
  { id: 'year', label: '年' },
  { id: 'month', label: '月' },
  { id: 'day', label: '日' },
];

export function readMediaTimelineGranularity(): MediaTimelineGranularity {
  if (typeof window === 'undefined') return 'day';
  const saved = window.localStorage.getItem('shiguang_media_timeline_granularity');
  return MEDIA_TIMELINE_GRANULARITIES.some((g) => g.id === saved)
    ? (saved as MediaTimelineGranularity)
    : 'day';
}

export function saveMediaTimelineGranularity(granularity: MediaTimelineGranularity): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem('shiguang_media_timeline_granularity', granularity);
}

export interface MediaTimelineGroup {
  /** Stable bucket key (y2026 / m2026-12 / d2026-12-24 / unknown). */
  key: string;
  /** Sticky header label (2026年 / 2026年12月 / 今天 / 2026-12-24（周三）). */
  label: string;
  items: ShiguangObject[];
}

/**
 * Groups a (already newest-first) media list by the chosen timeline
 * granularity. Input order is preserved inside each bucket, so the sticky
 * timeline header pattern from the day view keeps working unchanged.
 */
export function groupMediaByGranularity(
  list: readonly ShiguangObject[],
  granularity: MediaTimelineGranularity
): MediaTimelineGroup[] {
  if (granularity === 'day') {
    return groupMediaByDay(list).map((group) => ({
      key: group.key,
      label: dayLabelOf(group.items[0] ? capturedAtOf(group.items[0]).capturedAt : new Date().toISOString()),
      items: group.items,
    }));
  }
  const buckets = new Map<string, MediaTimelineGroup>();
  for (const obj of list) {
    const capturedAt = capturedAtOf(obj).capturedAt;
    const date = new Date(capturedAt);
    const valid = !Number.isNaN(date.getTime());
    const key = !valid
      ? 'unknown'
      : granularity === 'year'
        ? `y${date.getFullYear()}`
        : `m${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    const label = !valid ? '未知时间' : granularity === 'year' ? yearKeyOf(capturedAt) : monthKeyOf(capturedAt);
    const bucket = buckets.get(key) ?? { key, label, items: [] };
    bucket.items.push(obj);
    buckets.set(key, bucket);
  }
  return Array.from(buckets.values());
}

/** Newest-first ordering by captured timestamp, then updated_at. */
export type MediaSortKey = 'captured_desc' | 'updated_desc' | 'title_asc';

/** Sorts media by the chosen key (default = newest captured first). */
export function sortMediaBy(
  list: readonly ShiguangObject[],
  sortBy: MediaSortKey
): ShiguangObject[] {
  const base = [...list];
  if (sortBy === 'title_asc') {
    return base.sort((a, b) =>
      String(a.payload?.title ?? '').localeCompare(String(b.payload?.title ?? ''), 'zh-CN') ||
      b.updated_at.localeCompare(a.updated_at)
    );
  }
  const inner = sortMediaByCapturedDesc(base);
  if (sortBy === 'captured_desc') return inner;
  return inner.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export const MEDIA_SORT_OPTIONS: ReadonlyArray<{ value: MediaSortKey; label: string }> = [
  { value: 'captured_desc', label: '最新拍摄' },
  { value: 'updated_desc', label: '最近更新' },
  { value: 'title_asc', label: '标题 A→Z' },
];

export function sortMediaByCapturedDesc(list: readonly ShiguangObject[]): ShiguangObject[] {
  const next = [...list];
  next.sort((a, b) => {
    const da = capturedTimestampOf(a);
    const db = capturedTimestampOf(b);
    if (da !== db) return db - da;
    return b.updated_at.localeCompare(a.updated_at);
  });
  return next;
}

/** First image blob attached to the object, for square thumbnails. */
export function thumbnailBlobOf(
  obj: ShiguangObject,
  blobsById: Record<string, BlobRecord>
): BlobRecord | undefined {
  for (const ref of mediaRefsOf(obj)) {
    const blob = blobsById[ref];
    if (blob?.data_url && blob.mime_type.startsWith('image/')) return blob;
  }
  return undefined;
}

/** First playable blob (audio/video), for timeline playback. */
export function playableBlobOf(
  obj: ShiguangObject,
  blobsById: Record<string, BlobRecord>
): BlobRecord | undefined {
  for (const ref of mediaRefsOf(obj)) {
    const blob = blobsById[ref];
    if (blob?.data_url && (blob.mime_type.startsWith('audio/') || blob.mime_type.startsWith('video/'))) {
      return blob;
    }
  }
  return undefined;
}

const PUNCTUATION_RE = /[\s，。！？、：；·…—（）()【】\[\]{}"'`~!@#$%^&*+=|\\/<>?]/gu;

/** Normalizes a title for fuzzy comparison: lowercase + punctuation stripped. */
export function normalizeMediaTitle(raw: string): string {
  return raw.toLowerCase().replace(PUNCTUATION_RE, '');
}

export interface MediaTitleMatch<T extends ShiguangObject> {
  obj: T;
  score: number;
}

/**
 * Fuzzy-matches a user-supplied title against scoped media objects.
 * Exact normalized match (3) beats contains (2/1). Ties prefer the most
 * recently captured object.
 */
export function fuzzyMatchMediaTitle<T extends ShiguangObject>(
  objects: readonly T[],
  rawTitle: string
): MediaTitleMatch<T> | null {
  const needle = normalizeMediaTitle(rawTitle);
  if (!needle) return null;
  let best: MediaTitleMatch<T> | null = null;
  for (const obj of objects) {
    const title = typeof obj.payload?.title === 'string' ? obj.payload.title : '';
    if (!title.trim()) continue;
    const hay = normalizeMediaTitle(title);
    if (!hay) continue;
    let score = 0;
    if (hay === needle) score = 3;
    else if (hay.includes(needle)) score = 2;
    else if (needle.includes(hay)) score = 1;
    if (score === 0) continue;
    if (!best || score > best.score || (score === best.score && capturedTimestampOf(obj) > capturedTimestampOf(best.obj))) {
      best = { obj, score };
    }
  }
  return best;
}

/** Chinese kind word → media_kind enum, shared by scope handlers. */
export function resolveMediaKindWord(word: string): string | null {
  const compact = word.replace(/\s+/g, '');
  if (/^(白板|whiteboard)$/u.test(compact)) return 'whiteboard';
  if (/^(票据|小票|发票|收据|receipt)$/u.test(compact)) return 'receipt';
  if (/^(照片|图片|相片|photo|picture)$/u.test(compact)) return 'photo';
  if (/^(音频|录音|声音|语音|audio)$/u.test(compact)) return 'audio';
  if (/^(视频|录像|影片|video)$/u.test(compact)) return 'video';
  if (/^(文档|文件|文书|document)$/u.test(compact)) return 'document';
  return null;
}

/** Derives a create payload for a media object from a natural-language capture. */
export function buildMediaCreatePayload(
  title: string,
  mediaKind: string,
  caption: string | null = null
): Record<string, unknown> {
  return {
    title,
    media_kind: mediaKind,
    caption: caption ?? '',
    ocr_text: '',
    media_refs: [],
    timestamps: [],
    reviewed_at: null,
  };
}
