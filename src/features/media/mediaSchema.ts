/**
 * 视觉（媒体）对象视图 schema（architecture-v3 §3.2 · design.md §24 · Item 137 · 阶段 3C）。
 *
 * 纯数据描述（无 JSX / 无副作用）：
 * - 字段：标题 / 媒体类型（enum，只读）/ 回看状态（status，可写，走既有 `onMarkReviewed`）/
 *   画面描述（longtext）/ OCR 转写（hidden）/ 拍摄时间 / 地点（hidden）/ 标签 / 更新时间；
 * - 派生筛选：`has_ocr`（有 OCR / 转写文本）；
 * - 看板默认按「媒体类型」分组（只读；`media_kind` 无写入口），工具栏切「回看」分组可拖拽写回；
 * - 时间线 / 动态：拍摄时间（`captured_at`，缺省回退信封 `created_at`）/ 更新时间；
 * - 默认视图 = 画廊（图片墙）；`timelineGranularityKey` 沿用
 *   `shiguang_media_timeline_granularity`（年/月/日 粒度兼容）；
 * - 封面 `renderCover` 由页面按 blobsById 注入（blob data_url），缺省回退首字封面。
 */
import type { ReactNode } from 'react';
import { SPEC_URNS, type BlobRecord, type ShiguangObject } from '@shiguang/core';
import type { ObjectViewSchema, ViewFieldDef } from '../../components/dataview/types';
import {
  MEDIA_KIND_FILTERS,
  MEDIA_TIMELINE_GRANULARITY_STORAGE_KEY,
  capturedAtOf,
  durationSecondsOf,
  formatMediaDuration,
  locationOf,
  mediaKindOf,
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

export interface MediaSchemaDeps {
  /** 标记/取消已回看（既有 `onMarkReviewed` → payload.reviewed_at human patch）。 */
  onMarkReviewed?: (obj: ShiguangObject, reviewedAt: string | null) => void | Promise<void>;
  /** 画廊 / 时间线封面（页面按 blobsById 注入；缺省回退首字封面）。 */
  renderCover?: (obj: ShiguangObject) => ReactNode;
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

export function createMediaSchema(deps: MediaSchemaDeps = {}): ObjectViewSchema<ShiguangObject> {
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
    filterOnlyFields: [
      {
        key: 'has_ocr',
        label: '有 OCR 文本',
        kind: 'derived',
        display: (obj) => {
          const raw = (obj as ShiguangObject).payload?.ocr_text;
          return typeof raw === 'string' && raw.trim().length > 0;
        },
      },
    ],
    ...(deps.renderCover ? { renderCover: deps.renderCover } : {}),
  };
  const mark = deps.onMarkReviewed;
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

/** 默认（只读）视觉 schema：供测试 / 快照复用；页面使用 `createMediaSchema({ onMarkReviewed, renderCover })`。 */
export const mediaSchema: ObjectViewSchema<ShiguangObject> = createMediaSchema();
