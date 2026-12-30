import {
  NOTE_STATUSES,
  SPEC_URNS,
  type NoteStatus,
  type ShiguangObject,
} from '@shiguang/core';
import { countNoteWords, estimateReadingMinutes, stripMarkdown } from './markdown';
import { getObjectTitle } from './format';
import {
  groupByTimelineGranularity,
  type TimelineGranularity,
  type TimelineGroup,
} from './timelineUtils';

export type NoteViewMode = 'card' | 'table' | 'timeline';
export type NoteSortKey =
  | 'updated_desc'
  | 'created_desc'
  | 'title_asc'
  | 'words_desc'
  | 'category_asc';

export const NOTE_VIEW_MODES: readonly NoteViewMode[] = ['table', 'card', 'timeline'];

export const NOTE_SORT_OPTIONS: ReadonlyArray<{ value: NoteSortKey; label: string }> = [
  { value: 'updated_desc', label: '最近更新' },
  { value: 'created_desc', label: '最近创建' },
  { value: 'title_asc', label: '标题 A→Z' },
  { value: 'words_desc', label: '字数最多' },
  { value: 'category_asc', label: '按分类' },
];

// R5（owner 第五轮）：笔记恢复「表格 + 卡片」两档；表格仍是默认/主形态。
// Item 106：新增「时间线」档（复用视觉时间线共享组件）。
// 视图持久化统一 `shiguang_view_<specUrn>`（并兼容旧键 `shiguang_note_view_mode`）。
const VIEW_STORAGE_KEY = 'shiguang_view_urn:shiguang:object:note:1';
const LEGACY_VIEW_STORAGE_KEY = 'shiguang_note_view_mode';
const SORT_STORAGE_KEY = 'shiguang_note_sort';

export function loadNoteViewMode(): NoteViewMode {
  if (typeof window === 'undefined') return 'table';
  let saved = window.localStorage.getItem(VIEW_STORAGE_KEY);
  if (saved === null) {
    const legacy = window.localStorage.getItem(LEGACY_VIEW_STORAGE_KEY);
    if (legacy === 'list' || legacy === 'table' || legacy === 'card') {
      saved = legacy === 'card' ? 'card' : 'table';
      window.localStorage.setItem(VIEW_STORAGE_KEY, saved);
    }
  }
  return saved === 'card' || saved === 'timeline' ? saved : 'table';
}

export function saveNoteViewMode(mode: NoteViewMode): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(VIEW_STORAGE_KEY, mode);
}

export function loadNoteSort(): NoteSortKey {
  if (typeof window === 'undefined') return 'updated_desc';
  const saved = window.localStorage.getItem(SORT_STORAGE_KEY);
  return NOTE_SORT_OPTIONS.some((option) => option.value === saved)
    ? (saved as NoteSortKey)
    : 'updated_desc';
}

export function saveNoteSort(sort: NoteSortKey): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(SORT_STORAGE_KEY, sort);
}

export interface NoteMeta {
  category: string;
  status: NoteStatus;
  aliases: string[];
  tags: string[];
  pinnedAt: string | null;
  isPinned: boolean;
  wordCount: number;
  readingMinutes: number;
  updatedAt: string;
  createdAt: string;
  reviewedAt: string | null;
  lastEditedAt: string | null;
  summary: string;
  preview: string;
  coverRef: string | null;
  mediaRefs: string[];
}

function normalizeNoteStatus(value: unknown): NoteStatus {
  return typeof value === 'string' && (NOTE_STATUSES as readonly string[]).includes(value)
    ? (value as NoteStatus)
    : 'draft';
}

/**
 * Projects a note object into the metadata surface shared by list rows, table
 * cells and gallery cards. Legacy payloads missing v1.1/v1.2 fields still get
 * sensible derived values (word count / reading time / draft status).
 */
export function getNoteMeta(obj: ShiguangObject): NoteMeta {
  const p = obj.payload ?? {};
  const body = typeof p.content === 'string' ? p.content : '';
  const derivedWords = countNoteWords(body);
  const wordCount =
    typeof p.word_count === 'number' && Number.isFinite(p.word_count) && p.word_count > 0
      ? p.word_count
      : derivedWords;
  const readingMinutes =
    typeof p.reading_minutes === 'number' && Number.isFinite(p.reading_minutes) && p.reading_minutes > 0
      ? p.reading_minutes
      : estimateReadingMinutes(wordCount);
  const summary = typeof p.summary === 'string' ? p.summary.trim() : '';
  const previewSource = summary || stripMarkdown(body);
  const mediaRefs = Array.isArray(p.media_refs)
    ? (p.media_refs as unknown[]).filter((item): item is string => typeof item === 'string')
    : [];
  const aliases = Array.isArray(p.aliases)
    ? (p.aliases as unknown[]).filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
    : [];

  const pinnedAt = typeof p.pinned_at === 'string' && p.pinned_at && !Number.isNaN(new Date(p.pinned_at).getTime())
    ? p.pinned_at
    : null;
  return {
    category: typeof p.category === 'string' ? p.category.trim() : '',
    status: normalizeNoteStatus(p.status),
    aliases,
    tags: Array.isArray(obj.tags) ? obj.tags : [],
    pinnedAt,
    isPinned: pinnedAt !== null,
    wordCount,
    readingMinutes,
    updatedAt: obj.updated_at,
    createdAt: obj.created_at,
    reviewedAt: typeof p.reviewed_at === 'string' && p.reviewed_at ? p.reviewed_at : null,
    lastEditedAt: typeof p.last_edited_at === 'string' && p.last_edited_at ? p.last_edited_at : null,
    summary,
    preview: previewSource.length > 160 ? `${previewSource.slice(0, 160)}…` : previewSource,
    coverRef: typeof p.cover_ref === 'string' && p.cover_ref ? p.cover_ref : null,
    mediaRefs,
  };
}

export interface NoteFilterOptions {
  sort: NoteSortKey;
  category: string | 'all';
  tag: string | 'all';
}

export interface NoteFacets {
  categories: Array<{ value: string; count: number }>;
  tags: Array<{ value: string; count: number }>;
  statuses: Array<{ value: NoteStatus; count: number }>;
}

export function collectNoteFacets(objects: ShiguangObject[]): NoteFacets {
  const categoryCounts = new Map<string, number>();
  const tagCounts = new Map<string, number>();
  const statusCounts = new Map<NoteStatus, number>();

  for (const obj of objects) {
    const meta = getNoteMeta(obj);
    if (meta.category) {
      categoryCounts.set(meta.category, (categoryCounts.get(meta.category) ?? 0) + 1);
    }
    for (const tag of meta.tags) {
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
    statusCounts.set(meta.status, (statusCounts.get(meta.status) ?? 0) + 1);
  }

  const byCountThenLabel = (
    a: [string, number],
    b: [string, number]
  ) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN');

  return {
    categories: Array.from(categoryCounts.entries())
      .sort(byCountThenLabel)
      .map(([value, count]) => ({ value, count })),
    tags: Array.from(tagCounts.entries())
      .sort(byCountThenLabel)
      .map(([value, count]) => ({ value, count })),
    statuses: NOTE_STATUSES.filter((status) => statusCounts.has(status)).map((status) => ({
      value: status,
      count: statusCounts.get(status) ?? 0,
    })),
  };
}

/**
 * Filters and sorts notes like a Notion/Obsidian database view: pinned notes
 * always float first, then the chosen sort order applies stably.
 */
export function filterAndSortNotes(
  objects: ShiguangObject[],
  options: NoteFilterOptions
): ShiguangObject[] {
  const { sort, category, tag } = options;
  const filtered = objects.filter((obj) => {
    if (obj.spec_urn !== SPEC_URNS.NOTE) return false;
    const meta = getNoteMeta(obj);
    if (category !== 'all' && meta.category !== category) return false;
    if (tag !== 'all' && !meta.tags.includes(tag)) return false;
    return true;
  });

  const titleOf = (obj: ShiguangObject) => getObjectTitle(obj);
  const metas = new Map(filtered.map((obj) => [obj.object_id, getNoteMeta(obj)]));

  return [...filtered].sort((a, b) => {
    const ma = metas.get(a.object_id)!;
    const mb = metas.get(b.object_id)!;
    const pinnedDelta = Number(mb.isPinned) - Number(ma.isPinned);
    if (pinnedDelta !== 0) return pinnedDelta;
    if (ma.pinnedAt && mb.pinnedAt && ma.pinnedAt !== mb.pinnedAt) {
      return mb.pinnedAt.localeCompare(ma.pinnedAt);
    }

    switch (sort) {
      case 'created_desc':
        return b.created_at.localeCompare(a.created_at);
      case 'title_asc':
        return titleOf(a).localeCompare(titleOf(b), 'zh-CN') || b.updated_at.localeCompare(a.updated_at);
      case 'words_desc':
        return mb.wordCount - ma.wordCount || b.updated_at.localeCompare(a.updated_at);
      case 'category_asc':
        return (
          (ma.category || '\uffff').localeCompare(mb.category || '\uffff', 'zh-CN') ||
          b.updated_at.localeCompare(a.updated_at)
        );
      case 'updated_desc':
      default:
        return b.updated_at.localeCompare(a.updated_at);
    }
  });
}

/** 笔记时间线粒度偏好键（与 `shiguang_note_sort` / 视觉粒度键同一命名惯例）。 */
export const NOTE_TIMELINE_GRANULARITY_STORAGE_KEY = 'shiguang_note_timeline_granularity';

/**
 * 笔记时间线口径：显式最后编辑时间 → `updated_at` → `created_at`
 * （沿用视觉 `captured_at` → `created_at` 的「显式时间优先」）。
 */
export function noteTimelineIso(obj: ShiguangObject): string {
  const edited = obj.payload?.last_edited_at;
  if (typeof edited === 'string' && edited && !Number.isNaN(new Date(edited).getTime())) {
    return edited;
  }
  if (obj.updated_at && !Number.isNaN(new Date(obj.updated_at).getTime())) {
    return obj.updated_at;
  }
  return obj.created_at;
}

/** 时间线按时间倒序（不参与置顶前置，保证分桶按时间先后排列）。 */
export function sortNotesByTimeline(objects: readonly ShiguangObject[]): ShiguangObject[] {
  const ts = (obj: ShiguangObject) => {
    const value = new Date(noteTimelineIso(obj)).getTime();
    return Number.isNaN(value) ? -Infinity : value;
  };
  return [...objects].sort((a, b) => {
    const ta = ts(a);
    const tb = ts(b);
    if (ta !== tb) return tb - ta;
    return b.updated_at.localeCompare(a.updated_at) || a.object_id.localeCompare(b.object_id);
  });
}

/** 笔记流时间线分组（按日/月/年，复用共享分组纯函数）。 */
export function groupNotesByTimeline(
  objects: readonly ShiguangObject[],
  granularity: TimelineGranularity,
  now: Date = new Date()
): TimelineGroup<ShiguangObject>[] {
  return groupByTimelineGranularity(sortNotesByTimeline(objects), granularity, noteTimelineIso, now);
}
