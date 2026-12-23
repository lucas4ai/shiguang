/**
 * Pure helpers for the clip (剪藏) list / card / detail views and the clip
 * scope handlers. No React imports — everything here is unit-testable with
 * `node --test`, mirroring the `mediaUtils.ts` pattern.
 *
 * Semantics follow the object UI contract:
 * - `reviewed_at` (ISO | null) derives the shared 已回看/未回看 status.
 * - `source_url` is immutable; opening it is restricted to http/https.
 * - `highlights` merges with `append`; human edits write the full array via
 *   `patchObject`, so dedupe-on-read keeps rows stable.
 * - `saved_at` / `reading_progress` are v1.1 optional fields; both fall back
 *   gracefully on 1.0.0 objects (saved_at → envelope created_at).
 */
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import { formatFullTime } from '../../utils/format';

export const CLIP_URN = SPEC_URNS.CLIP;

export type ClipReviewFilter = 'all' | 'unreviewed' | 'reviewed';

export const CLIP_REVIEW_FILTERS: readonly { id: ClipReviewFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'unreviewed', label: '未回看' },
  { id: 'reviewed', label: '已回看' },
];

export function isClipObject(obj: ShiguangObject): boolean {
  return obj.spec_urn === CLIP_URN && !obj.deleted_at;
}

/** Returns the raw payload.source_url (may be empty; never throws). */
export function clipSourceUrlOf(obj: ShiguangObject): string {
  const raw = obj.payload?.source_url;
  return typeof raw === 'string' ? raw.trim() : '';
}

/**
 * Safe external URL: only http/https absolute URLs pass. Anything else
 * (javascript:, data:, relative, malformed) is rejected so source links can
 * never execute scripts in the app origin.
 */
export function safeExternalUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

/** Display hostname (www. stripped); null for unsafe / missing URLs. */
export function clipHostnameOf(url: string): string | null {
  const safe = safeExternalUrl(url);
  if (!safe) return null;
  try {
    const host = new URL(safe).hostname.replace(/^www\./i, '');
    return host || null;
  } catch {
    return null;
  }
}

/**
 * Extracts the first http/https URL from free text. The capture charset is
 * limited to RFC3986 URL characters so fullwidth punctuation and CJK text
 * glued to the link (e.g. 「https://a.com/x，标题」) terminate the URL; then
 * trailing sentence punctuation is trimmed (but not `)`, which legit URLs
 * like Wikipedia parentheses can end with).
 */
export function extractClipUrl(text: string): string | null {
  const match = /https?:\/\/[A-Za-z0-9\-._~:\/?#[\]@!$&'()*+,;=%]+/i.exec(text);
  if (!match) return null;
  const trimmed = match[0].replace(/[.,;:!?'"”’]+$/u, '');
  return safeExternalUrl(trimmed);
}

/** site_name with hostname fallback, finally a quiet 未知来源. */
export function clipSiteNameOf(obj: ShiguangObject): string {
  const raw = obj.payload?.site_name;
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  return clipHostnameOf(clipSourceUrlOf(obj)) ?? '未知来源';
}

/** Normalized highlight list: strings only, trimmed, empty/dupes dropped. */
export function clipHighlightsOf(obj: ShiguangObject): string[] {
  const raw = obj.payload?.highlights;
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const text = item.trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
  }
  return out;
}

/** Snapshot markdown (may be empty). */
export function clipSnapshotOf(obj: ShiguangObject): string {
  const raw = obj.payload?.snapshot_md;
  return typeof raw === 'string' ? raw : '';
}

/** Reviewed timestamp from payload.reviewed_at; null when unset. */
export function clipReviewedAtOf(obj: ShiguangObject): string | null {
  const raw = obj.payload?.reviewed_at;
  return typeof raw === 'string' && raw ? raw : null;
}

export function isClipReviewed(obj: ShiguangObject): boolean {
  return clipReviewedAtOf(obj) !== null;
}

export interface ClipSavedAtMeta {
  savedAt: string;
  /** True when payload.saved_at (v1.1) is present; false = envelope fallback. */
  explicit: boolean;
}

/** 收藏时间: payload.saved_at (v1.1) first, envelope created_at as fallback. */
export function clipSavedAtOf(obj: ShiguangObject): ClipSavedAtMeta {
  const raw = obj.payload?.saved_at;
  if (typeof raw === 'string' && raw && !Number.isNaN(new Date(raw).getTime())) {
    return { savedAt: raw, explicit: true };
  }
  return { savedAt: obj.created_at, explicit: false };
}

/** Reading progress clamped to 0-1; null when absent or not a number. */
export function clipReadingProgressOf(obj: ShiguangObject): number | null {
  const raw = obj.payload?.reading_progress;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  if (raw <= 0) return 0;
  if (raw >= 1) return 1;
  return raw;
}

/**
 * Appends one highlight (trimmed). Returns the next array, or null when the
 * text is blank / an exact duplicate (append merge keeps unions unique).
 */
export function appendClipHighlight(
  list: readonly string[],
  text: string
): string[] | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (list.some((item) => item === trimmed)) return null;
  return [...list, trimmed];
}

/** Removes the highlight at `index`; out-of-range indices return a copy. */
export function removeClipHighlightAt(list: readonly string[], index: number): string[] {
  if (!Number.isInteger(index) || index < 0 || index >= list.length) return [...list];
  return list.filter((_, i) => i !== index);
}

/** Deterministic create payload for a new clip (scope handler / quick add). */
export function buildClipCreatePayload(
  url: string,
  title: string | null = null,
  options: { savedAt?: string | null } = {}
): Record<string, unknown> {
  const host = clipHostnameOf(url);
  return {
    title: (title && title.trim()) || host || url,
    source_url: url,
    site_name: host ?? '',
    snapshot_md: '',
    highlights: [],
    reviewed_at: null,
    saved_at: options.savedAt ?? new Date().toISOString(),
  };
}

const TITLE_PUNCT_RE = /[\s，,。！！？、：；·…—（）()【】\[\]{}"'`~!@#$%^&*+=|\\/<>?]/gu;

/** Normalizes a title for fuzzy comparison: lowercase + punctuation stripped. */
export function normalizeClipTitle(raw: string): string {
  return raw.toLowerCase().replace(TITLE_PUNCT_RE, '');
}

/**
 * Fuzzy-matches a user-supplied title against clip objects.
 * Exact normalized match (3) beats contains (2/1). Ties prefer the most
 * recently saved clip.
 */
export function fuzzyMatchClipTitle<T extends ShiguangObject>(
  objects: readonly T[],
  rawTitle: string
): T | null {
  const needle = normalizeClipTitle(rawTitle);
  if (!needle) return null;
  let best: { obj: T; score: number } | null = null;
  for (const obj of objects) {
    const title = typeof obj.payload?.title === 'string' ? obj.payload.title : '';
    if (!title.trim()) continue;
    const hay = normalizeClipTitle(title);
    if (!hay) continue;
    let score = 0;
    if (hay === needle) score = 3;
    else if (hay.includes(needle)) score = 2;
    else if (needle.includes(hay)) score = 1;
    if (score === 0) continue;
    const savedTs = new Date(clipSavedAtOf(obj).savedAt).getTime();
    const bestTs = best ? new Date(clipSavedAtOf(best.obj).savedAt).getTime() : 0;
    if (!best || score > best.score || (score === best.score && savedTs > bestTs)) {
      best = { obj, score };
    }
  }
  return best ? best.obj : null;
}

export function matchesClipReviewFilter(obj: ShiguangObject, filter: ClipReviewFilter): boolean {
  if (filter === 'all') return true;
  return filter === 'reviewed' ? isClipReviewed(obj) : !isClipReviewed(obj);
}

export function clipReviewCounts(list: readonly ShiguangObject[]): Record<ClipReviewFilter, number> {
  const counts: Record<ClipReviewFilter, number> = { all: list.length, unreviewed: 0, reviewed: 0 };
  for (const obj of list) {
    counts[isClipReviewed(obj) ? 'reviewed' : 'unreviewed'] += 1;
  }
  return counts;
}

/** Newest-first ordering by saved time (fallback created_at), then updated_at. */
export function sortClipsBySavedDesc(list: readonly ShiguangObject[]): ShiguangObject[] {
  return [...list].sort((a, b) => {
    const da = new Date(clipSavedAtOf(a).savedAt).getTime();
    const db = new Date(clipSavedAtOf(b).savedAt).getTime();
    if (da !== db) return db - da;
    return b.updated_at.localeCompare(a.updated_at);
  });
}

export interface ClipSiteGroup {
  key: string;
  items: ShiguangObject[];
}

/** Pocket-style site buckets; input should already be sorted newest-first. */
export function groupClipsBySite(list: readonly ShiguangObject[]): ClipSiteGroup[] {
  const buckets = new Map<string, ShiguangObject[]>();
  for (const obj of list) {
    const key = clipSiteNameOf(obj);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(obj);
    else buckets.set(key, [obj]);
  }
  return Array.from(buckets.entries()).map(([key, items]) => ({ key, items }));
}

const SLUG_UNSAFE_RE = /[^\p{L}\p{N}]+/gu;

/** Filesystem-safe slug for export filenames (CJK / latin kept, others → -). */
export function clipSlugOf(title: string): string {
  const slug = title
    .trim()
    .replace(SLUG_UNSAFE_RE, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'clip';
}

/**
 * Builds the Readeck-style Markdown export for one clip: source info, saved /
 * reviewed timestamps, reading progress, highlight excerpts and the offline
 * snapshot. Pure string building so it is unit-testable without a DOM.
 */
export function buildClipMarkdown(obj: ShiguangObject): string {
  const title = typeof obj.payload?.title === 'string' && obj.payload.title.trim()
    ? obj.payload.title.trim()
    : clipHostnameOf(clipSourceUrlOf(obj)) || '未命名剪藏';
  const lines: string[] = [`# ${title}`, ''];
  const sourceUrl = clipSourceUrlOf(obj);
  const siteName = clipSiteNameOf(obj);
  if (siteName) lines.push(`- 来源站点：${siteName}`);
  if (sourceUrl) lines.push(`- 原文链接：${sourceUrl}`);
  lines.push(`- 收藏时间：${formatFullTime(clipSavedAtOf(obj).savedAt)}`);
  const reviewedAt = clipReviewedAtOf(obj);
  lines.push(
    reviewedAt ? `- 回看状态：已回看（${formatFullTime(reviewedAt)}）` : '- 回看状态：未回看'
  );
  const progress = clipReadingProgressOf(obj);
  if (progress !== null) lines.push(`- 阅读进度：${Math.round(progress * 100)}%`);

  const highlights = clipHighlightsOf(obj);
  if (highlights.length > 0) {
    lines.push('', '## 高亮摘录', '');
    for (const highlight of highlights) {
      lines.push(`> ${highlight.replace(/\n/gu, '\n> ')}`, '');
    }
  }

  const snapshot = clipSnapshotOf(obj).trim();
  lines.push('', '## 离线快照', '');
  lines.push(snapshot || '_（未保存离线快照）_', '');

  const tags = Array.isArray(obj.tags) ? obj.tags : [];
  if (tags.length > 0) {
    lines.push(`标签：${tags.map((tag) => `#${tag}`).join(' ')}`, '');
  }
  return lines.join('\n');
}

/** Joins several clips into one archive file, separated by `---`. */
export function buildClipsMarkdownArchive(clips: readonly ShiguangObject[]): string {
  const header = [
    '# 拾光剪藏导出',
    '',
    `- 导出时间：${formatFullTime(new Date().toISOString())}`,
    `- 剪藏数量：${clips.length}`,
    '',
    '---',
    '',
  ].join('\n');
  const body = clips.map((obj) => buildClipMarkdown(obj)).join('\n\n---\n\n');
  return `${header}${body}\n`;
}
