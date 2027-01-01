/**
 * 笔记对象视图 schema（architecture-v3 §3.2 · design.md §24 · Item 135 / Item 149 阶段 1B）。
 *
 * 纯数据描述 + 声明的展示 hook：
 * - 字段：标题 / 状态 / 分类 / 摘要 / 标签 / 字数 / 更新时间 + 创建时间 / 置顶 / 别名 / 正文 /
 *   要点（key_points）/ 渲染模式 / 阅读时长 / 最近编辑 / 已回看 / 提醒时间；封面与媒体引用
 *   （`cover_ref` / `media_refs`）进 filterOnlyFields（spec 全字段覆盖）；
 * - 展示 hook：封面 `renderCover`（`createNoteSchema({ blobsById })` → 首个图片 blob，缺省回退首字封面）、
 *   标题后 Pin（`renderTitleBadges`）；
 * - 默认视图集 `['list', 'gallery']`（首个 = 默认激活 list）；旧 `card → gallery` 视图别名保留；
 * - 旧中文列键 → 英文键别名（`legacyKeyAliases`）；
 * - 笔记列表页当前无字段写回回调：无 `writeField` → 看板/字段只读（`writableFields: []`）。
 */
import { createElement, type ReactNode } from 'react';
import { Pin } from 'lucide-react';
import {
  NOTE_STATUSES,
  SPEC_URNS,
  type BlobRecord,
  type NoteStatus,
  type ShiguangObject,
} from '@shiguang/core';
import type { ObjectViewSchema, ViewFieldDef } from '../../components/dataview/types';
import type { FieldDisplayContext } from '../../utils/fieldDisplay';
import { NOTE_STATUS_LABELS, getObjectTitle } from '../../utils/format';
import { getNoteMeta } from '../../utils/noteViews';

const NOTE_STATUS_TONES: Record<NoteStatus, 'neutral' | 'info' | 'success' | 'muted'> = {
  draft: 'neutral',
  writing: 'info',
  done: 'success',
  archived: 'muted',
};

/**
 * Item 159（B 线口径）：core 规范枚举 `NoteStatus = draft/writing/done/archived`；
 * 旧数据 / 冻结 seed 里存在曾用别名 `published`（旧「已发布」）。按「别名写进 options」裁定：
 * `published` 保留为可读、可分组、可筛选的独立状态（不静默回退成 draft）。
 */
export const NOTE_STATUS_ALIAS_OPTIONS = [
  { value: 'published', label: '已发布', tone: 'success' as const },
];

export const NOTE_STATUS_OPTIONS = [
  ...NOTE_STATUSES.map((status) => ({
    value: status,
    label: NOTE_STATUS_LABELS[status] ?? status,
    tone: NOTE_STATUS_TONES[status],
  })),
  ...NOTE_STATUS_ALIAS_OPTIONS,
];

/** 状态展示值：规范枚举原样；曾用别名 `published` 保留；其它非法值回退 `draft`（同 getNoteMeta）。 */
export function noteStatusOf(obj: ShiguangObject): string {
  const raw = obj.payload?.status;
  if (typeof raw === 'string') {
    if ((NOTE_STATUSES as readonly string[]).includes(raw)) return raw;
    if (raw === 'published') return 'published';
  }
  return getNoteMeta(obj).status;
}

export const NOTE_RENDER_MODE_OPTIONS = [
  { value: 'markdown', label: 'Markdown', tone: 'info' as const },
  { value: 'plain', label: '纯文本', tone: 'neutral' as const },
];

function stringsOf(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
    : [];
}

export const NOTE_FIELDS: ViewFieldDef<ShiguangObject>[] = [
  { key: 'title', label: '标题', kind: 'text', width: 260 },
  {
    key: 'status',
    label: '状态',
    kind: 'status',
    options: NOTE_STATUS_OPTIONS,
    display: (obj) => noteStatusOf(obj as ShiguangObject),
  },
  {
    key: 'category',
    label: '分类',
    kind: 'text',
    maxChars: 16,
    width: 120,
    display: (obj) => getNoteMeta(obj as ShiguangObject).category || null,
  },
  {
    key: 'summary',
    label: '摘要',
    kind: 'longtext',
    maxChars: 60,
    width: 240,
    display: (obj) => getNoteMeta(obj as ShiguangObject).preview || null,
  },
  {
    key: 'tags',
    label: '标签',
    kind: 'tags',
    width: 150,
    display: (obj) => getNoteMeta(obj as ShiguangObject).tags,
  },
  {
    key: 'word_count',
    label: '字数',
    kind: 'number',
    width: 80,
    display: (obj) => getNoteMeta(obj as ShiguangObject).wordCount,
  },
  { key: 'updated_at', label: '更新时间', kind: 'datetime', width: 140 },
  { key: 'created_at', label: '创建时间', kind: 'datetime', defaultHidden: true, width: 140 },
  {
    key: 'pinned_at',
    label: '已置顶',
    kind: 'bool',
    defaultHidden: true,
    width: 88,
    display: (obj) => getNoteMeta(obj as ShiguangObject).isPinned,
  },
  {
    key: 'aliases',
    label: '别名',
    kind: 'tags',
    defaultHidden: true,
    width: 150,
    display: (obj) => getNoteMeta(obj as ShiguangObject).aliases,
  },
  {
    key: 'content',
    label: '正文',
    kind: 'longtext',
    maxChars: 80,
    defaultHidden: true,
    width: 220,
    display: (obj) => {
      const raw = (obj as ShiguangObject).payload?.content;
      return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
    },
  },
  {
    key: 'key_points',
    label: '要点',
    kind: 'tags',
    defaultHidden: true,
    width: 160,
    display: (obj) => stringsOf((obj as ShiguangObject).payload?.key_points),
  },
  {
    key: 'render_mode',
    label: '渲染模式',
    kind: 'enum',
    options: NOTE_RENDER_MODE_OPTIONS,
    defaultHidden: true,
    width: 100,
  },
  {
    key: 'reading_minutes',
    label: '阅读时长（分）',
    kind: 'number',
    defaultHidden: true,
    width: 100,
    display: (obj) => {
      const minutes = getNoteMeta(obj as ShiguangObject).readingMinutes;
      return minutes > 0 ? minutes : null;
    },
  },
  {
    key: 'reviewed_at',
    label: '已回看时间',
    kind: 'datetime',
    defaultHidden: true,
    width: 132,
    display: (obj) => getNoteMeta(obj as ShiguangObject).reviewedAt,
  },
  {
    key: 'reminder_at',
    label: '提醒时间',
    kind: 'datetime',
    defaultHidden: true,
    width: 132,
  },
  {
    key: 'last_edited_at',
    label: '最近编辑',
    kind: 'datetime',
    defaultHidden: true,
    width: 132,
    display: (obj) => getNoteMeta(obj as ShiguangObject).lastEditedAt,
  },
];

/** 封面 / 媒体引用（二进制引用键，进 filterOnlyFields 保证 spec 全字段出口）。 */
export const NOTE_FILTER_ONLY_FIELDS: ViewFieldDef<ShiguangObject>[] = [
  {
    key: 'cover_ref',
    label: '封面引用',
    kind: 'text',
    writable: false,
    display: (obj) => getNoteMeta(obj as ShiguangObject).coverRef ?? undefined,
  },
  {
    key: 'media_refs',
    label: '媒体引用',
    kind: 'refs',
    writable: false,
    display: (obj) => getNoteMeta(obj as ShiguangObject).mediaRefs,
  },
];

export interface NoteSchemaDeps {
  /** 封面 blob 查询表（payload.cover_ref → payload.media_refs 顺序取首个图片 blob）。 */
  blobsById?: Record<string, BlobRecord>;
  /** 直接注入封面渲染（优先级高于 blobsById；返回 null 回退首字封面）。 */
  renderCover?: (obj: ShiguangObject) => ReactNode;
}

/** 笔记封面 blob：cover_ref 优先，其次 media_refs 中的首个 image/* blob。 */
export function noteCoverBlobOf(
  obj: ShiguangObject,
  blobsById: Record<string, BlobRecord>
): BlobRecord | null {
  const meta = getNoteMeta(obj);
  const candidates = [meta.coverRef, ...meta.mediaRefs].filter((ref): ref is string => Boolean(ref));
  for (const ref of candidates) {
    const blob = blobsById[ref];
    if (blob?.data_url && blob.mime_type?.startsWith('image/')) return blob;
  }
  return null;
}

/** 搜索补充：aliases + summary + content + key_points 全量（design.md §24.5.1）。 */
export function noteSearchTextOf(obj: ShiguangObject): string {
  const meta = getNoteMeta(obj);
  const p = (obj.payload ?? {}) as Record<string, unknown>;
  const parts: string[] = [];
  for (const alias of meta.aliases) parts.push(alias);
  if (meta.summary) parts.push(meta.summary);
  const content = typeof p.content === 'string' ? p.content.trim() : '';
  if (content) parts.push(content);
  for (const point of stringsOf(p.key_points)) parts.push(point);
  return parts.join(' ');
}

export function createNoteSchema(deps: NoteSchemaDeps = {}): ObjectViewSchema<ShiguangObject> {
  const blobsById = deps.blobsById;
  const renderCover =
    deps.renderCover ??
    (blobsById
      ? (obj: ShiguangObject): ReactNode => {
          const blob = noteCoverBlobOf(obj, blobsById);
          if (!blob?.data_url) return null;
          return createElement('img', {
            src: blob.data_url,
            alt: blob.filename || getObjectTitle(obj),
            referrerPolicy: 'no-referrer',
            loading: 'lazy',
            className: 'h-full w-full object-cover',
            'data-note-cover': 'image',
          });
        }
      : undefined);

  const renderTitleBadges = (obj: ShiguangObject, _ctx: FieldDisplayContext): ReactNode => {
    if (!getNoteMeta(obj).isPinned) return null;
    return createElement(
      'span',
      {
        key: 'pin',
        'data-title-badge': 'pin',
        role: 'img',
        'aria-label': '已置顶',
        className: 'inline-flex shrink-0 items-center',
      },
      createElement(Pin, { className: 'h-3.5 w-3.5 text-accent', 'aria-hidden': 'true' })
    );
  };

  return {
    specUrn: SPEC_URNS.NOTE,
    label: '笔记',
    getId: (obj) => obj.object_id,
    getTitle: (obj) => getObjectTitle(obj),
    getUpdatedAt: (obj) => String(obj.updated_at ?? ''),
    boardField: 'status',
    timelineField: 'updated_at',
    feedField: 'updated_at',
    fields: NOTE_FIELDS,
    filterOnlyFields: NOTE_FILTER_ONLY_FIELDS,
    defaultViews: ['list', 'gallery'],
    // 旧中文列键 → 英文键（旧 NotesView 的 ObjectTableColumn.key 即中文标签）
    legacyKeyAliases: {
      标题: 'title',
      状态: 'status',
      分类: 'category',
      摘要: 'summary',
      标签: 'tags',
      字数: 'word_count',
      更新时间: 'updated_at',
      updated: 'updated_at',
    },
    // 旧笔记卡片视图 id 为 `card`（旧 shiguang_view_<note urn> / shiguang_note_view_mode），
    // 读到时映射到内置「画廊」视图（gallery）。
    legacyViewAliases: { card: 'gallery' },
    groupableFields: ['status', 'category'],
    writableFields: [],
    searchText: noteSearchTextOf,
    renderTitleBadges,
    ...(renderCover ? { renderCover } : {}),
  };
}

/** 默认（只读）笔记 schema：供测试 / 快照复用；页面注入封面时使用 `createNoteSchema({ blobsById })`。 */
export const noteSchema: ObjectViewSchema<ShiguangObject> = createNoteSchema();
