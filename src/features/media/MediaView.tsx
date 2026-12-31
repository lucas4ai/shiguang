/**
 * 视觉（媒体）页（Item 137 · 阶段 3C 对象接入 · 复用 Item 134 DataView）。
 *
 * 瘦身为：数据筛选 + 详情分支 + `createMediaSchema({ onMarkReviewed, renderCover })` + `<ObjectPage/>`：
 * - 六视图由 `DataView` 提供，全部经 `fieldDisplay`；
 * - 画廊（默认视图）封面走 `renderCover`（blob `data_url` 图片，图片卡片优先），缺省回退首字封面；
 * - 时间线复用 `DataViewTimeline`，按年/月/日分桶（`timelineGranularityKey` 沿用
 *   `shiguang_media_timeline_granularity`），条目前展示图片封面（图片卡片优先）；
 * - 看板默认按「媒体类型」分组（只读）；工具栏切「回看」分组可跨列拖拽写回 `reviewed_at`；
 * - 快捷筛选条：媒体类型 chips（全部/白板/票据/照片/音频/视频/文档）+ 未回看计数；
 * - 内联新建输入不再渲染——创建统一走底部 AI composer + 顶栏表单弹窗；
 * - 详情态仍内嵌 `MediaDetail` + `DetailPanelActions`（元数据 / AI 重新整理 / 删除 回调不丢）。
 */
import { useMemo, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import {
  SPEC_URNS,
  type BlobRecord,
  type ShiguangObject,
} from '@shiguang/core';
import type { DataViewFilterApi } from '../../components/dataview/DataView';
import { MediaDetail } from '../../components/media/MediaDetail';
import { DetailPanelActions } from '../../components/shared/DetailPanel';
import { DetailScaffold } from '../../components/shared/DetailScaffold';
import { objectCountText } from '../../components/shared/ObjectPageShell';
import { ObjectPage } from '../ObjectPage';
// Side-effect import: registers the media scope handlers at module load so
// they also cover media detail pages (where the list view is not mounted).
import './scopeHandler';
import { MEDIA_KIND_FILTERS, reviewedAtOf } from './mediaUtils';
import { createMediaSchema, mediaCoverBlobOf } from './mediaSchema';

export interface MediaViewProps {
  objects: ShiguangObject[];
  blobsById: Record<string, BlobRecord>;
  onSelect: (obj: ShiguangObject) => void;
  /** Human-patch pipeline for payload.reviewed_at (标记/取消已回看). */
  onMarkReviewed: (obj: ShiguangObject, reviewedAt: string | null) => void | Promise<void>;
  onCreate: () => void;
  /** 旧一行式快速新建回调（阶段 3 起不再渲染内联输入；保留以兼容 App 既有 props）。 */
  onQuickCreate?: (payload: Record<string, unknown>, tags: string[]) => void | Promise<void>;
  onGoCapture: () => void;
  /** Currently selected media object (detail mode); null = list mode. */
  selectedObject?: ShiguangObject | null;
  /** Back from detail to the list. */
  onBackToList?: () => void;
  /** 侧边栏三图标组的元数据回调（可选）。 */
  onOpenMetadata?: () => void;
  metaPanelOpen?: boolean;
  /** 侧边栏三图标组的删除回调（二次确认后触发）。 */
  onDelete?: (obj: ShiguangObject) => void | Promise<void>;
  /** 用 AI 重新整理（无 raw_entry_ids 时禁用置灰）。 */
  onReparseObject?: (obj: ShiguangObject) => void | Promise<void>;
  reparseBusy?: boolean;
}

/** 聚焦底部 AI composer（§26.1 空态「跳到输入框」）；找不到时退回 onGoCapture。 */
function focusBottomComposer(fallback?: () => void): void {
  if (typeof document !== 'undefined') {
    const candidates = [...document.querySelectorAll<HTMLTextAreaElement>('[data-scope-kind] textarea')];
    const visible = candidates.find((el) => el.offsetParent !== null);
    if (visible) {
      visible.focus();
      return;
    }
  }
  fallback?.();
}

/** 图片封面（blob data_url）；无图 / 加载失败返回 null → 画廊 / 时间线回退首字封面。 */
function MediaCover({
  obj,
  blobsById,
}: {
  obj: ShiguangObject;
  blobsById: Record<string, BlobRecord>;
}) {
  const [failed, setFailed] = useState(false);
  const blob = mediaCoverBlobOf(obj, blobsById);
  if (!blob?.data_url || failed) return null;
  return (
    <img
      src={blob.data_url}
      alt={String(obj.payload?.title ?? '视觉')}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-full w-full object-cover"
    />
  );
}

function MediaQuickFilters({ api, counts }: { api: DataViewFilterApi; counts: Record<string, number> }) {
  const activeCondition = api.conditions.find(
    (cond) => cond.field === 'media_kind' && (cond.op === 'eq' || cond.op === 'ne')
  );
  const current = activeCondition && activeCondition.op === 'eq' ? activeCondition.value : 'all';
  return (
    <div data-media-quick-filters className="flex flex-wrap items-center gap-1 sm:gap-1.5">
      <div role="group" aria-label="按媒体类型快速筛选" className="flex shrink-0 items-center gap-1 sm:gap-1.5">
        {MEDIA_KIND_FILTERS.map((option) => {
          const active = current === option.id;
          return (
            <button
              key={option.id}
              type="button"
              data-media-quick-kind={option.id}
              aria-pressed={active}
              onClick={() => api.setQuickEq('media_kind', option.id === 'all' ? null : option.id)}
              className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-md border px-2 text-label font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                active
                  ? 'border-accent/60 bg-accent-soft text-accent'
                  : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:bg-surface-muted hover:text-ink'
              }`}
            >
              {option.label}
              <span className="tabular-nums text-ink-muted">{counts[option.id] ?? 0}</span>
            </button>
          );
        })}
      </div>
      {api.activeCount > 0 ? (
        <button
          type="button"
          data-media-filter-clear
          onClick={api.clearFilters}
          className="inline-flex h-7 shrink-0 items-center rounded-md px-2 text-label font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          清空筛选
        </button>
      ) : null}
    </div>
  );
}

export default function MediaView({
  objects,
  blobsById,
  onSelect,
  onMarkReviewed,
  onCreate,
  onGoCapture,
  selectedObject = null,
  onBackToList,
  onOpenMetadata,
  metaPanelOpen = false,
  onDelete,
  onReparseObject,
  reparseBusy = false,
}: MediaViewProps) {
  const mediaList = useMemo(
    () => objects.filter((obj) => obj.spec_urn === SPEC_URNS.MEDIA && !obj.deleted_at),
    [objects]
  );

  const schema = useMemo(
    () =>
      createMediaSchema({
        onMarkReviewed,
        renderCover: (obj) => <MediaCover obj={obj} blobsById={blobsById} />,
      }),
    [onMarkReviewed, blobsById]
  );

  const kindCounts = useMemo(() => {
    const counts: Record<string, number> = { all: mediaList.length };
    for (const kind of MEDIA_KIND_FILTERS) counts[kind.id] = 0;
    for (const obj of mediaList) {
      const kind = typeof obj.payload?.media_kind === 'string' ? obj.payload.media_kind : 'photo';
      if (counts[kind] !== undefined) counts[kind] += 1;
    }
    return counts;
  }, [mediaList]);

  const unreviewedCount = useMemo(
    () => mediaList.filter((obj) => reviewedAtOf(obj) === null).length,
    [mediaList]
  );

  // ── Detail mode ──────────────────────────────────────────────────────────
  if (selectedObject) {
    return (
      <DetailScaffold
        backLabel="返回视觉列表"
        onBack={() => onBackToList?.()}
        objectId={selectedObject.object_id}
        contentClassName="space-y-4"
        actions={
          <DetailPanelActions
            specLabel="视觉"
            metaPanelOpen={metaPanelOpen}
            onOpenMetadata={onOpenMetadata}
            onReparse={
              onReparseObject ? () => void onReparseObject(selectedObject) : undefined
            }
            reparseBusy={reparseBusy}
            hasRawEntry={(selectedObject.raw_entry_ids?.length ?? 0) > 0}
            onDelete={onDelete ? () => onDelete(selectedObject) : undefined}
            deleted={Boolean(selectedObject.deleted_at)}
          />
        }
      >
        <MediaDetail
          obj={selectedObject}
          blobsById={blobsById}
          onMarkReviewed={onMarkReviewed}
        />
      </DetailScaffold>
    );
  }

  // ── List mode ────────────────────────────────────────────────────────────
  return (
    <ObjectPage
      schema={schema}
      rows={mediaList}
      icon={ImageIcon}
      countText={objectCountText(mediaList.length, mediaList.length)}
      onOpen={onSelect}
      onCreate={onCreate}
      createLabel="新建视觉"
      onGoCapture={() => focusBottomComposer(onGoCapture)}
      toolbarExtras={(api) => (
        <div className="flex flex-wrap items-center gap-2">
          <MediaQuickFilters api={api} counts={kindCounts} />
          <p className="text-meta tabular-nums text-ink-muted">
            {unreviewedCount > 0 ? `${unreviewedCount} 个未回看` : '全部已回看'}
          </p>
        </div>
      )}
    />
  );
}
