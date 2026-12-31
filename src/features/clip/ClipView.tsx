/**
 * 剪藏页（Item 137 · 阶段 3C 对象接入 · 复用 Item 134 DataView）。
 *
 * 瘦身为：数据筛选 + 详情分支 + `createClipSchema` + `<ObjectPage/>`：
 * - 六视图（表格/看板/画廊/列表/动态/时间线）由 `DataView` 提供，全部经 `fieldDisplay`；
 * - 看板默认按「回看」分组（`review` 可写 → 跨列拖拽写回 `payload.reviewed_at`）；
 * - 快捷筛选条：回看状态 chips（全部/未回看/已回看 + 计数，写入视图级 `view.filter`）；
 * - 摘录（longtext）/ 站点 / 存档 / 收藏时间 / 来源链接 / 阅读进度 / 离线快照 字段保留；
 * - 原站链接（url 字段）与抓取摘要（离线快照 / 摘录）随字段展示；
 * - 内联新建输入不再渲染——创建统一走底部 AI composer + 顶栏表单弹窗；
 * - 详情态仍内嵌 `ClipDetailView`（摘录增删 / 标记已回看 / 快照 / 重新抓取回调不丢）。
 */
import { useMemo } from 'react';
import { Bookmark, Download } from 'lucide-react';
import { type ShiguangObject } from '@shiguang/core';
import { ClipDetailView } from '../../components/clip/ClipDetailView';
import type { DataViewFilterApi } from '../../components/dataview/DataView';
import { objectCountText } from '../../components/shared/ObjectPageShell';
import { DENSITY } from '../../design';
import { triggerFileDownload } from '../../utils/format';
import { ObjectPage } from '../ObjectPage';
// Side-effect import: registers the clip scope handlers at module load so
// they also cover clip detail pages (where the list view is not mounted).
import './scopeHandler';
import {
  buildClipsMarkdownArchive,
  clipReviewCounts,
  isClipObject,
  type ClipReviewFilter,
} from './clipUtils';
import { createClipSchema } from './clipSchema';

export interface ClipViewProps {
  objects: ShiguangObject[];
  /** 打开一条剪藏（行 / 卡片点击）。 */
  onSelect: (obj: ShiguangObject) => void;
  /**
   * 当前详情对象 id（可选）。传入且命中时剪藏详情内嵌在本视图中渲染；
   * 缺省（undefined / null / 未命中）时仅渲染列表，onSelect 冒泡给宿主。
   */
  selectedObjectId?: string | null;
  /** 详情页返回列表。 */
  onBack?: () => void;
  /** 标记/取消已回看（payload.reviewed_at，建议接 applyHumanFieldPatch）。 */
  onMarkReviewed?: (obj: ShiguangObject, reviewedAt: string | null) => void | Promise<void>;
  /** 详情字段保存（等价 ObjectWorkspace 的 onSaveField）。缺省时详情只读。 */
  onSaveField?: (obj: ShiguangObject, path: string, value: unknown) => Promise<void>;
  /** 新建剪藏（页头按钮 → 打开 ObjectFormModal）。 */
  onCreate?: () => void;
  /** 旧一行式快速新建回调（阶段 3 起不再渲染内联输入；保留以兼容 App 既有 props）。 */
  onQuickCreate?: (payload: Record<string, unknown>, tags: string[]) => void | Promise<void>;
  /** 去记录页（空状态引导）。 */
  onGoCapture?: () => void;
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

const REVIEW_QUICK_OPTIONS: ReadonlyArray<{ value: ClipReviewFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'unreviewed', label: '未回看' },
  { value: 'reviewed', label: '已回看' },
];

function ClipQuickFilters({
  api,
  counts,
}: {
  api: DataViewFilterApi;
  counts: Record<ClipReviewFilter, number>;
}) {
  const activeCondition = api.conditions.find(
    (cond) => cond.field === 'review' && (cond.op === 'eq' || cond.op === 'ne')
  );
  const current: ClipReviewFilter =
    activeCondition && activeCondition.op === 'eq'
      ? (activeCondition.value as ClipReviewFilter)
      : 'all';
  return (
    <div data-clip-quick-filters className="flex flex-wrap items-center gap-1 sm:gap-1.5">
      <div role="group" aria-label="按回看状态快速筛选" className="flex shrink-0 items-center gap-1 sm:gap-1.5">
        {REVIEW_QUICK_OPTIONS.map((option) => {
          const active = current === option.value;
          return (
            <button
              key={option.value}
              type="button"
              data-clip-quick-review={option.value}
              aria-pressed={active}
              onClick={() => api.setQuickEq('review', option.value === 'all' ? null : option.value)}
              className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-md border px-2 text-label font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                active
                  ? 'border-accent/60 bg-accent-soft text-accent'
                  : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:bg-surface-muted hover:text-ink'
              }`}
            >
              {option.label}
              <span className="tabular-nums text-ink-muted">{counts[option.value]}</span>
            </button>
          );
        })}
      </div>
      {api.activeCount > 0 ? (
        <button
          type="button"
          data-clip-filter-clear
          onClick={api.clearFilters}
          className="inline-flex h-7 shrink-0 items-center rounded-md px-2 text-label font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          清空筛选
        </button>
      ) : null}
    </div>
  );
}

/**
 * 剪藏对象视图：Readwise 式摘录回看 + Pocket 式稍后读列表。
 * 回看状态筛选（含计数）走统一工具栏固定区；挂载时模块级注册剪藏专属
 * ScopeActionHandler（见 ./scopeHandler.ts）。
 */
export default function ClipView({
  objects,
  onSelect,
  selectedObjectId,
  onBack,
  onMarkReviewed,
  onSaveField,
  onCreate,
  onGoCapture,
}: ClipViewProps) {
  const clips = useMemo(() => objects.filter(isClipObject), [objects]);
  const schema = useMemo(() => createClipSchema({ onMarkReviewed }), [onMarkReviewed]);
  const counts = useMemo(() => clipReviewCounts(clips), [clips]);

  const selected =
    selectedObjectId != null
      ? (clips.find((o) => o.object_id === selectedObjectId) ?? null)
      : null;
  const showDetail = selectedObjectId != null && selected;

  /** 导出当前剪藏为 Markdown 归档（Blob 下载，零依赖）。 */
  const exportArchive = () => {
    if (clips.length === 0) return;
    const stamp = new Date().toISOString().slice(0, 10);
    triggerFileDownload(
      `shiguang-clips-${stamp}.md`,
      buildClipsMarkdownArchive(clips),
      'text/markdown;charset=utf-8'
    );
  };

  if (showDetail && selected) {
    return (
      <ClipDetailView
        obj={selected}
        onBack={onBack ?? (() => onSelect(selected))}
        onMarkReviewed={onMarkReviewed}
        onSaveField={onSaveField}
      />
    );
  }

  return (
    <ObjectPage
      schema={schema}
      rows={clips}
      icon={Bookmark}
      countText={objectCountText(clips.length, clips.length)}
      onOpen={onSelect}
      onCreate={onCreate}
      createLabel="新建剪藏"
      onGoCapture={() => focusBottomComposer(onGoCapture)}
      toolbarExtras={(api) => <ClipQuickFilters api={api} counts={counts} />}
      headerActions={
        <button
          type="button"
          data-clip-export
          onClick={exportArchive}
          disabled={clips.length === 0}
          title={`导出 ${clips.length} 篇剪藏为 Markdown（含高亮、快照与来源）`}
          aria-label={`导出 ${clips.length} 篇剪藏为 Markdown`}
          className={DENSITY.button.secondary}
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="sg-page-cta-label">导出 Markdown</span>
        </button>
      }
    />
  );
}
