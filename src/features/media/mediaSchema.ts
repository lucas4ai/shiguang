/**
 * 视觉（媒体）对象视图 schema（architecture-v3 §3.2 · design.md §24 · Item 137 / Item 149 阶段 1B）。
 *
 * 纯数据描述 + 声明的展示 hook：
 * - 字段：标题 / 媒体类型（enum，只读）/ 回看状态（status，可写，走既有 `onMarkReviewed`）/
 *   画面描述 / OCR 转写（hidden）/ 拍摄时间 / 已回看时间 / 地点（hidden）/ 时长（hidden）/ 标签 /
 *   更新时间；媒体引用 / 时间轴 / 抽取元数据进 filterOnlyFields（spec 全字段覆盖）；
 * - 画廊分组：派生 `captured_month`（YYYY-MM）可作分组维度（`groupableFields` 含
 *   `media_kind` / `review` / `captured_month`），支持图片墙按拍摄月份分节（design.md §24.5.1）；
 * - 封面 `renderCover`：图片 blob 封面 + 媒体类型图标角标 + 「未回看」角标 / 时长（无图片时回退
 *   类型图标占位）；`createMediaSchema({ blobsById })` 或页面注入 `renderCover`；
 * - 搜索补充 `searchText`：`payload.text` 数组（旧字段兼容）+ caption + ocr_text + 时间轴标签 +
 *   抽取元数据 + 标签；
 * - 旧键别名：`kind → media_kind`、`reviewed → review`、`updated → updated_at`；旧视图 `grid → gallery`。
 */
import { createElement, type ComponentType, type ReactNode } from 'react';
import {
  AudioLines,
  FileText,
  Image as ImageIcon,
  Presentation,
  ReceiptText,
  Video,
} from 'lucide-react';
import { SPEC_URNS, type BlobRecord, type ShiguangObject } from '@shiguang/core';
import type { ObjectViewSchema, ViewFieldDef } from '../../components/dataview/types';
import type { FieldDisplayContext } from '../../utils/fieldDisplay';
import {
  MEDIA_KIND_FILTERS,
  MEDIA_TIMELINE_GRANULARITY_STORAGE_KEY,
  capturedAtOf,
  durationSecondsOf,
  formatMediaDuration,
  locationOf,
  mediaKindLabelOf,
  mediaKindOf,
  mediaRefsOf,
  reviewedAtOf,
} from './mediaUtils';

const MEDIA_KIND_OPTIONS = MEDIA_KIND_FILTERS.filter((kind) => kind.id !== 'all').map((kind) => {
  const tone =
    kind.id === 'receipt'
      ? ('warning' as const)
      : kind.id === 'photo'
        ? ('info' as const)
        : kind.id === 'document'
          ? ('success' as const)
          : ('neutral' as const);
  return { value: kind.id, label: kind.label, tone };
});

const MEDIA_KIND_ICONS: Record<string, ComponentType<{ className?: string; 'aria-hidden'?: 'true' | boolean }>> = {
  whiteboard: Presentation,
  receipt: ReceiptText,
  photo: ImageIcon,
  audio: AudioLines,
  video: Video,
  document: FileText,
};

function mediaKindIconOf(kind: string) {
  return MEDIA_KIND_ICONS[kind] ?? FileText;
}

function stampOf(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** 时间轴（timestamps）可读文本：`00:05–00:12 开场`。 */
export function mediaTimestampsTextOf(obj: ShiguangObject): string | null {
  const raw = obj.payload?.timestamps;
  if (!Array.isArray(raw)) return null;
  const parts: string[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const label = typeof rec.label === 'string' ? rec.label.trim() : '';
    const start = typeof rec.start_ms === 'number' ? rec.start_ms : null;
    const end = typeof rec.end_ms === 'number' ? rec.end_ms : null;
    const range = start !== null && end !== null ? `${stampOf(start)}–${stampOf(end)}` : start !== null ? stampOf(start) : '';
    const text = [range, label].filter(Boolean).join(' ');
    if (text) parts.push(text);
  }
  return parts.length > 0 ? parts.join('；') : null;
}

/** 抽取元数据（extracted_meta）扁平化为可读文本（不输出对象 JSON）。 */
export function mediaExtractedMetaTextOf(obj: ShiguangObject): string | null {
  const meta = obj.payload?.extracted_meta;
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
  const parts: string[] = [];
  for (const [key, value] of Object.entries(meta as Record<string, unknown>)) {
    if (value === null || value === undefined) continue;
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      const text = String(value).trim();
      if (text) parts.push(`${key} ${text}`);
    } else if (Array.isArray(value)) {
      const joined = value
        .filter((v) => typeof v === 'string' || typeof v === 'number')
        .map((v) => String(v).trim())
        .filter(Boolean)
        .join(' ');
      if (joined) parts.push(`${key} ${joined}`);
    }
  }
  return parts.length > 0 ? parts.join('；') : null;
}

/** 拍摄月份（YYYY-MM，画廊月份分组维度）。 */
export function mediaCapturedMonthOf(obj: ShiguangObject): string | null {
  const capturedAt = capturedAtOf(obj).capturedAt;
  if (!capturedAt) return null;
  const d = new Date(capturedAt);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export const MEDIA_FIELDS: ViewFieldDef<ShiguangObject>[] = [
  { key: 'title', label: '标题', kind: 'text', width: 260 },
  {
    key: 'media_kind',
    label: '类型',
    kind: 'enum',
    writable: false,
    width: 96,
    options: MEDIA_KIND_OPTIONS,
    display: (obj) => mediaKindOf(obj as ShiguangObject),
  },
  {
    key: 'review',
    label: '回看',
    kind: 'status',
    writable: true,
    width: 96,
    options: [
      { value: 'unreviewed', label: '未回看', tone: 'neutral' },
      { value: 'reviewed', label: '已回看', tone: 'success' },
    ],
    display: (obj) => (reviewedAtOf(obj as ShiguangObject) ? 'reviewed' : 'unreviewed'),
  },
  {
    key: 'caption',
    label: '画面描述',
    kind: 'longtext',
    width: 240,
    maxChars: 60,
    display: (obj) => {
      const raw = obj.payload?.caption;
      return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
    },
  },
  {
    key: 'ocr_text',
    label: 'OCR / 转写',
    kind: 'longtext',
    defaultHidden: true,
    width: 200,
    maxChars: 60,
    display: (obj) => {
      const raw = obj.payload?.ocr_text;
      return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
    },
  },
  {
    key: 'captured_at',
    label: '拍摄时间',
    kind: 'datetime',
    width: 140,
    display: (obj) => capturedAtOf(obj as ShiguangObject).capturedAt,
  },
  {
    key: 'location',
    label: '地点',
    kind: 'text',
    defaultHidden: true,
    width: 120,
    display: (obj) => locationOf(obj as ShiguangObject),
  },
  {
    key: 'duration_s',
    label: '时长',
    kind: 'text',
    defaultHidden: true,
    width: 88,
    display: (obj) => {
      const seconds = durationSecondsOf(obj as ShiguangObject);
      return seconds === null ? null : formatMediaDuration(seconds);
    },
  },
  { key: 'tags', label: '标签', kind: 'tags', width: 150 },
  { key: 'updated_at', label: '更新时间', kind: 'datetime', defaultHidden: true, width: 140 },
];

/** 派生 / 二进制引用字段（只进筛选、不进数据列；spec 全字段出口）。 */
export const MEDIA_FILTER_ONLY_FIELDS: ViewFieldDef<ShiguangObject>[] = [
  {
    // Item 159：系统次级字段归 filterOnlyFields（§24.5.1 #1），kind 保持 datetime；
    // 与冻结 FIELD_CONTRACT（visual 数据列清单）一致。
    key: 'reviewed_at',
    label: '已回看时间',
    kind: 'datetime',
    writable: false,
    display: (obj) => reviewedAtOf(obj as ShiguangObject),
  },
  {
    key: 'has_ocr',
    label: '有 OCR 文本',
    kind: 'derived',
    writable: false,
    display: (obj) => {
      const raw = (obj as ShiguangObject).payload?.ocr_text;
      return typeof raw === 'string' && raw.trim().length > 0;
    },
  },
  {
    key: 'captured_month',
    label: '月份',
    kind: 'text',
    writable: false,
    display: (obj) => mediaCapturedMonthOf(obj as ShiguangObject) ?? undefined,
  },
  {
    key: 'media_refs',
    label: '媒体引用',
    kind: 'refs',
    writable: false,
    display: (obj) => mediaRefsOf(obj as ShiguangObject),
  },
  {
    key: 'timestamps',
    label: '时间轴',
    kind: 'text',
    writable: false,
    display: (obj) => mediaTimestampsTextOf(obj as ShiguangObject) ?? undefined,
  },
  {
    key: 'extracted_meta',
    label: '抽取元数据',
    kind: 'text',
    writable: false,
    display: (obj) => mediaExtractedMetaTextOf(obj as ShiguangObject) ?? undefined,
  },
];

export interface MediaSchemaDeps {
  /** 标记/取消已回看（既有 `onMarkReviewed` → payload.reviewed_at human patch）。 */
  onMarkReviewed?: (obj: ShiguangObject, reviewedAt: string | null) => void | Promise<void>;
  /** 画廊 / 时间线封面（页面按 blobsById 注入；缺省回退首字封面）。 */
  renderCover?: (obj: ShiguangObject) => ReactNode;
  /** 封面 blob 查询表（无 renderCover 时由 schema 自建「图片封面 + 类型/未回看角标」）。 */
  blobsById?: Record<string, BlobRecord>;
}

/** 图片封面数据：首个 image/* blob 的 data_url（不存在返回 null）。 */
export function mediaCoverBlobOf(
  obj: ShiguangObject,
  blobsById: Record<string, BlobRecord>
): BlobRecord | null {
  const refs = obj.payload?.media_refs;
  if (!Array.isArray(refs)) return null;
  for (const ref of refs) {
    if (typeof ref !== 'string') continue;
    const blob = blobsById[ref];
    if (blob?.data_url && blob.mime_type.startsWith('image/')) return blob;
  }
  return null;
}

/** 默认封面：图片 blob（含类型图标 / 未回看 / 时长角标）；无图 → 类型图标占位。 */
export function defaultMediaCover(
  obj: ShiguangObject,
  blobsById: Record<string, BlobRecord>
): ReactNode {
  const kind = mediaKindOf(obj);
  const Glyph = mediaKindIconOf(kind);
  const title = String(obj.payload?.title ?? '未命名视觉');
  const blob = mediaCoverBlobOf(obj, blobsById);
  const reviewed = Boolean(reviewedAtOf(obj));
  const duration = durationSecondsOf(obj);
  const kindLabel = mediaKindLabelOf(kind);
  const children: ReactNode[] = [];
  if (blob?.data_url) {
    children.push(
      createElement('img', {
        key: 'img',
        src: blob.data_url,
        alt: title,
        referrerPolicy: 'no-referrer',
        loading: 'lazy',
        className: 'h-full w-full object-cover',
      })
    );
  } else {
    children.push(
      createElement(
        'span',
        {
          key: 'glyph',
          'data-media-kind-icon': kind,
          className: 'flex h-full w-full flex-col items-center justify-center gap-2 text-ink-muted',
        },
        createElement(Glyph, {
          className: 'h-7 w-7',
          'aria-hidden': 'true',
        }),
        createElement('span', { className: 'max-w-[80%] truncate px-2 text-label' }, title)
      )
    );
  }
  // 类型图标角标（左上角）
  children.push(
    createElement(
      'span',
      {
        key: 'kind',
        'data-media-kind-overlay': kind,
        title: kindLabel,
        'aria-hidden': 'true',
        className:
          'pointer-events-none absolute left-1.5 top-1.5 inline-flex h-5 w-5 items-center justify-center rounded bg-black/55 text-white',
      },
      createElement(Glyph, { className: 'h-3 w-3' })
    )
  );
  if (!reviewed) {
    children.push(
      createElement('span', {
        key: 'unreviewed',
        'data-media-unreviewed': 'true',
        title: '未回看',
        'aria-hidden': 'true',
        className:
          'pointer-events-none absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-status-warning ring-2 ring-black/30',
      })
    );
  }
  if (duration !== null) {
    children.push(
      createElement(
        'span',
        {
          key: 'duration',
          className:
            'pointer-events-none absolute bottom-1.5 right-1.5 rounded bg-black/60 px-1.5 py-0.5 text-label font-medium tabular-nums text-white',
        },
        formatMediaDuration(duration)
      )
    );
  }
  return createElement(
    'div',
    { className: 'relative h-full w-full overflow-hidden', 'data-media-cover': blob ? 'image' : 'icon' },
    ...children
  );
}

/** 搜索补充：`payload.text` 数组 + caption + ocr_text + 时间轴 / 抽取元数据 + 标签（§24.5.1）。 */
export function mediaSearchTextOf(obj: ShiguangObject): string {
  const p = (obj.payload ?? {}) as Record<string, unknown>;
  const parts: string[] = [];
  if (Array.isArray(p.text)) {
    for (const item of p.text) {
      if (typeof item === 'string' && item.trim()) parts.push(item.trim());
    }
  }
  for (const key of ['caption', 'ocr_text'] as const) {
    const v = p[key];
    if (typeof v === 'string' && v.trim()) parts.push(v.trim());
  }
  const timestamps = mediaTimestampsTextOf(obj);
  if (timestamps) parts.push(timestamps);
  const meta = mediaExtractedMetaTextOf(obj);
  if (meta) parts.push(meta);
  for (const tag of obj.tags ?? []) {
    if (typeof tag === 'string' && tag.trim()) parts.push(tag.trim());
  }
  parts.push(mediaKindLabelOf(mediaKindOf(obj)));
  return parts.join(' ');
}

export function createMediaSchema(deps: MediaSchemaDeps = {}): ObjectViewSchema<ShiguangObject> {
  const mark = deps.onMarkReviewed;
  const blobsById = deps.blobsById;
  const renderCover =
    deps.renderCover ?? (blobsById ? (obj: ShiguangObject) => defaultMediaCover(obj, blobsById) : undefined);
  const renderFieldAffix = (
    fieldKey: string,
    obj: ShiguangObject,
    _ctx: FieldDisplayContext
  ): ReactNode | null => {
    if (fieldKey !== 'media_kind') return null;
    const kind = mediaKindOf(obj);
    const Glyph = mediaKindIconOf(kind);
    return createElement(
      'span',
      {
        'data-media-kind-affix': kind,
        'data-field-affix': 'media-kind',
        className: 'inline-flex min-w-0 items-center gap-1 text-ink-secondary',
      },
      createElement(Glyph, { className: 'h-3.5 w-3.5 shrink-0 text-ink-muted', 'aria-hidden': 'true' }),
      createElement('span', { className: 'min-w-0 truncate' }, mediaKindLabelOf(kind))
    );
  };
  const base: ObjectViewSchema<ShiguangObject> = {
    specUrn: SPEC_URNS.MEDIA,
    label: '视觉',
    getId: (obj) => obj.object_id,
    getTitle: (obj) => String(obj.payload?.title ?? '未命名视觉'),
    getUpdatedAt: (obj) => String(obj.updated_at ?? ''),
    boardField: 'media_kind',
    timelineField: 'captured_at',
    feedField: 'updated_at',
    defaultViewId: 'gallery',
    defaultCardSize: 's',
    timelineGranularityKey: MEDIA_TIMELINE_GRANULARITY_STORAGE_KEY,
    fields: MEDIA_FIELDS,
    filterOnlyFields: MEDIA_FILTER_ONLY_FIELDS,
    defaultViews: ['gallery'],
    legacyKeyAliases: { kind: 'media_kind', reviewed: 'review', updated: 'updated_at' },
    legacyViewAliases: { grid: 'gallery' },
    groupableFields: ['media_kind', 'review', 'captured_month'],
    writableFields: mark ? ['review'] : [],
    searchText: mediaSearchTextOf,
    renderFieldAffix,
    ...(renderCover ? { renderCover } : {}),
  };
  if (!mark) return base;
  return {
    ...base,
    writeField: (obj, fieldKey, value) => {
      if (fieldKey === 'review') {
        return mark(obj as ShiguangObject, value === 'reviewed' ? new Date().toISOString() : null);
      }
      return undefined;
    },
  };
}

/** 默认（只读）视觉 schema：供测试 / 快照复用；页面使用 `createMediaSchema({ onMarkReviewed, blobsById })`。 */
export const mediaSchema: ObjectViewSchema<ShiguangObject> = createMediaSchema();
