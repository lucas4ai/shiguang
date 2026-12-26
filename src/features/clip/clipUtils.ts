/**
 * Pure helpers for the clip (剪藏) list / card / detail views and the clip
 * scope handlers. No React imports — everything here is unit-testable with
 * `node --test`, mirroring the `mediaUtils.ts` pattern.
 *
 * Semantics follow the object UI contract:
 * - `reviewed_at` (ISO | null) derives the shared 已回看/未回看 status.
 * - `source_url` is immutable; opening it is restricted to http/https.
 * - `key_points` (摘录要点) merges with `append`; human edits write the full
 *   array via `patchObject`, so dedupe-on-read keeps rows stable.
 * - `captured_at` / `progress` are optional unified core fields; `captured_at`
 *   falls back to the envelope `created_at` when absent.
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

/** Normalized excerpt/key-point list: strings only, trimmed, empty/dupes dropped. */
export function clipKeyPointsOf(obj: ShiguangObject): string[] {
  const raw = obj.payload?.key_points;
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

/** Offline snapshot markdown (`payload.content`, may be empty). */
export function clipContentOf(obj: ShiguangObject): string {
  const raw = obj.payload?.content;
  return typeof raw === 'string' ? raw : '';
}

/**
 * ADR-010 剪藏存档状态：content 非空（且不是「抓取失败」警告占位）→ 已存档；
 * 否则仅存链接。警告占位行由 `buildCaptureFallbackNote` 生成，以
 * `> ⚠️ 原文抓取失败` 开头——它不是正文，不应点亮「已存档」徽标。
 */
export type ClipArchiveStatus = 'archived' | 'link_only';

const CAPTURE_FALLBACK_NOTE_PREFIX = '> ⚠️ 原文抓取失败';

export function clipArchiveStatusOf(obj: ShiguangObject): ClipArchiveStatus {
  const content = clipContentOf(obj).trim();
  if (!content) return 'link_only';
  if (content.startsWith(CAPTURE_FALLBACK_NOTE_PREFIX)) return 'link_only';
  return 'archived';
}

export function isClipArchived(obj: ShiguangObject): boolean {
  return clipArchiveStatusOf(obj) === 'archived';
}

/** Reviewed timestamp from payload.reviewed_at; null when unset. */
export function clipReviewedAtOf(obj: ShiguangObject): string | null {
  const raw = obj.payload?.reviewed_at;
  return typeof raw === 'string' && raw ? raw : null;
}

export function isClipReviewed(obj: ShiguangObject): boolean {
  return clipReviewedAtOf(obj) !== null;
}

export interface ClipCapturedAtMeta {
  capturedAt: string;
  /** True when payload.captured_at is present; false = envelope fallback. */
  explicit: boolean;
}

/** 收藏/保存时间: payload.captured_at first, envelope created_at as fallback. */
export function clipCapturedAtOf(obj: ShiguangObject): ClipCapturedAtMeta {
  const raw = obj.payload?.captured_at;
  if (typeof raw === 'string' && raw && !Number.isNaN(new Date(raw).getTime())) {
    return { capturedAt: raw, explicit: true };
  }
  return { capturedAt: obj.created_at, explicit: false };
}

/** Reading progress clamped to 0-1; null when absent or not a number. */
export function clipProgressOf(obj: ShiguangObject): number | null {
  const raw = obj.payload?.progress;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  if (raw <= 0) return 0;
  if (raw >= 1) return 1;
  return raw;
}

/**
 * Appends one highlight (trimmed). Returns the next array, or null when the
 * text is blank / an exact duplicate (append merge keeps unions unique).
 */
export function appendClipKeyPoint(
  list: readonly string[],
  text: string
): string[] | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (list.some((item) => item === trimmed)) return null;
  return [...list, trimmed];
}

/** Removes the highlight at `index`; out-of-range indices return a copy. */
export function removeClipKeyPointAt(list: readonly string[], index: number): string[] {
  if (!Number.isInteger(index) || index < 0 || index >= list.length) return [...list];
  return list.filter((_, i) => i !== index);
}

/** Deterministic create payload for a new clip (scope handler / quick add). */
export function buildClipCreatePayload(
  url: string,
  title: string | null = null,
  options: { capturedAt?: string | null } = {}
): Record<string, unknown> {
  const host = clipHostnameOf(url);
  return {
    title: (title && title.trim()) || host || url,
    source_url: url,
    site_name: host ?? '',
    content: '',
    key_points: [],
    reviewed_at: null,
    captured_at: options.capturedAt ?? new Date().toISOString(),
    progress: null,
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
    const savedTs = new Date(clipCapturedAtOf(obj).capturedAt).getTime();
    const bestTs = best ? new Date(clipCapturedAtOf(best.obj).capturedAt).getTime() : 0;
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

/** Newest-first ordering by captured time (fallback created_at), then updated_at. */
export type ClipSortKey = 'captured_desc' | 'updated_desc' | 'title_asc';

/** Sorts clips by the chosen key (default = newest captured first). */
export function sortClipsBy(list: readonly ShiguangObject[], sortBy: ClipSortKey): ShiguangObject[] {
  const base = [...list];
  if (sortBy === 'title_asc') {
    return base.sort((a, b) =>
      String(a.payload?.title ?? '').localeCompare(String(b.payload?.title ?? ''), 'zh-CN') ||
      b.updated_at.localeCompare(a.updated_at)
    );
  }
  const inner = sortClipsByCapturedDesc(base);
  if (sortBy === 'captured_desc') return inner;
  return inner.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export const CLIP_SORT_OPTIONS: ReadonlyArray<{ value: ClipSortKey; label: string }> = [
  { value: 'captured_desc', label: '最新收藏' },
  { value: 'updated_desc', label: '最近更新' },
  { value: 'title_asc', label: '标题 A→Z' },
];

export function sortClipsByCapturedDesc(list: readonly ShiguangObject[]): ShiguangObject[] {
  return [...list].sort((a, b) => {
    const da = new Date(clipCapturedAtOf(a).capturedAt).getTime();
    const db = new Date(clipCapturedAtOf(b).capturedAt).getTime();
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
 * reviewed timestamps, progress, excerpt key points and the offline
 * snapshot (`content`). Pure string building so it is unit-testable without a DOM.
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
  lines.push(`- 收藏时间：${formatFullTime(clipCapturedAtOf(obj).capturedAt)}`);
  const reviewedAt = clipReviewedAtOf(obj);
  lines.push(
    reviewedAt ? `- 回看状态：已回看（${formatFullTime(reviewedAt)}）` : '- 回看状态：未回看'
  );
  const progress = clipProgressOf(obj);
  if (progress !== null) lines.push(`- 阅读进度：${Math.round(progress * 100)}%`);

  const keyPoints = clipKeyPointsOf(obj);
  if (keyPoints.length > 0) {
    lines.push('', '## 高亮摘录', '');
    for (const highlight of keyPoints) {
      lines.push(`> ${highlight.replace(/\n/gu, '\n> ')}`, '');
    }
  }

  const snapshot = clipContentOf(obj).trim();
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
