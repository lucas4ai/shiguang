/**
 * 剪藏对象视图 schema（architecture-v3 §3.2 · design.md §24 · Item 137 / Item 149 阶段 1B）。
 *
 * 纯数据描述（无 JSX 模板 / 无副作用）：
 * - 字段：标题 / 回看状态（可写，走既有 `onMarkReviewed`）/ 站点 / 摘录（excerpt）/ 存档状态 /
 *   标签 / 收藏时间 / 来源链接 / 阅读进度（默认可见）/ 要点（key_points）/ 离线快照 / 已回看时间 /
 *   更新时间；
 * - 搜索补充 `searchText`：`key_points` **全量**（不只第 1 条）+ 离线快照正文（截断）+ 站点；
 * - 派生筛选（filterOnlyFields）：`has_excerpt`（有摘录）；
 * - 看板默认按「回看」分组（`review` 可写 → 跨列拖拽写回 reviewed_at）；
 * - 旧键别名：`site → site_name`、`captured → captured_at`、`updated → updated_at`。
 */
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import type { ObjectViewSchema, ViewFieldDef } from '../../components/dataview/types';
import {
  clipCapturedAtOf,
  clipContentOf,
  clipKeyPointsOf,
  clipProgressOf,
  clipReviewedAtOf,
  clipSiteNameOf,
  clipSourceUrlOf,
  isClipArchived,
} from './clipUtils';

export const CLIP_FIELDS: ViewFieldDef<ShiguangObject>[] = [
  { key: 'title', label: '标题', kind: 'text', width: 260 },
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
    display: (obj) => (clipReviewedAtOf(obj as ShiguangObject) ? 'reviewed' : 'unreviewed'),
  },
  {
    key: 'site_name',
    label: '站点',
    kind: 'text',
    width: 120,
    display: (obj) => clipSiteNameOf(obj as ShiguangObject),
  },
  {
    key: 'excerpt',
    label: '摘录',
    kind: 'longtext',
    width: 240,
    maxChars: 50,
    display: (obj) => {
      const clip = obj as ShiguangObject;
      const points = clipKeyPointsOf(clip);
      if (points.length > 0) {
        return points.length > 1 ? `${points[0]} (+${points.length - 1})` : points[0];
      }
      const content = clipContentOf(clip).trim();
      return content ? content.slice(0, 200) : null;
    },
  },
  {
    key: 'archive',
    label: '存档',
    kind: 'enum',
    writable: false,
    width: 92,
    options: [
      { value: 'archived', label: '已存档', tone: 'success' },
      { value: 'link_only', label: '仅链接', tone: 'neutral' },
    ],
    display: (obj) => (isClipArchived(obj as ShiguangObject) ? 'archived' : 'link_only'),
  },
  { key: 'tags', label: '标签', kind: 'tags', width: 150 },
  {
    key: 'captured_at',
    label: '收藏于',
    kind: 'datetime',
    width: 140,
    display: (obj) => clipCapturedAtOf(obj as ShiguangObject).capturedAt,
  },
  {
    key: 'source_url',
    label: '来源链接',
    kind: 'url',
    width: 140,
    display: (obj) => clipSourceUrlOf(obj as ShiguangObject) || null,
  },
  {
    key: 'progress',
    label: '阅读进度',
    kind: 'progress',
    width: 110,
    display: (obj) => clipProgressOf(obj as ShiguangObject),
  },
  {
    key: 'key_points',
    label: '要点',
    kind: 'tags',
    defaultHidden: true,
    width: 180,
    display: (obj) => clipKeyPointsOf(obj as ShiguangObject),
  },
  {
    key: 'content',
    label: '离线快照',
    kind: 'longtext',
    defaultHidden: true,
    width: 200,
    maxChars: 60,
    display: (obj) => clipContentOf(obj as ShiguangObject).trim() || null,
  },
  {
    key: 'reviewed_at',
    label: '已回看时间',
    kind: 'datetime',
    defaultHidden: true,
    width: 132,
    display: (obj) => clipReviewedAtOf(obj as ShiguangObject),
  },
  { key: 'updated_at', label: '更新时间', kind: 'datetime', defaultHidden: true, width: 140 },
];

export interface ClipSchemaDeps {
  /** 标记/取消已回看（既有 `onMarkReviewed` → payload.reviewed_at human patch）。 */
  onMarkReviewed?: (obj: ShiguangObject, reviewedAt: string | null) => void | Promise<void>;
}

/** 搜索补充：key_points 全量 + 离线快照正文（截断）+ 站点 / 摘录（§24.5.1）。 */
export function clipSearchTextOf(obj: ShiguangObject): string {
  const clip = obj as ShiguangObject;
  const parts: string[] = [];
  for (const point of clipKeyPointsOf(clip)) {
    if (typeof point === 'string' && point.trim()) parts.push(point.trim());
  }
  const content = clipContentOf(clip).trim();
  if (content) parts.push(content.slice(0, 600));
  const site = clipSiteNameOf(clip);
  if (site) parts.push(site);
  const url = clipSourceUrlOf(clip);
  if (url) parts.push(url);
  for (const tag of clip.tags ?? []) {
    if (typeof tag === 'string' && tag.trim()) parts.push(tag.trim());
  }
  return parts.join(' ');
}

export function createClipSchema(deps: ClipSchemaDeps = {}): ObjectViewSchema<ShiguangObject> {
  const mark = deps.onMarkReviewed;
  const base: ObjectViewSchema<ShiguangObject> = {
    specUrn: SPEC_URNS.CLIP,
    label: '剪藏',
    getId: (obj) => obj.object_id,
    getTitle: (obj) => String(obj.payload?.title ?? '未命名剪藏'),
    getUpdatedAt: (obj) => String(obj.updated_at ?? ''),
    boardField: 'review',
    timelineField: 'captured_at',
    feedField: 'updated_at',
    fields: CLIP_FIELDS,
    filterOnlyFields: [
      {
        key: 'has_excerpt',
        label: '有摘录',
        kind: 'derived',
        writable: false,
        display: (obj) => clipKeyPointsOf(obj as ShiguangObject).length > 0,
      },
    ],
    defaultViews: ['table'],
    legacyKeyAliases: { site: 'site_name', captured: 'captured_at', updated: 'updated_at' },
    groupableFields: ['review', 'archive', 'site_name'],
    writableFields: mark ? ['review'] : [],
    searchText: clipSearchTextOf,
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

/** 默认（只读）剪藏 schema：供测试 / 快照复用；页面使用 `createClipSchema({ onMarkReviewed })`。 */
export const clipSchema: ObjectViewSchema<ShiguangObject> = createClipSchema();
