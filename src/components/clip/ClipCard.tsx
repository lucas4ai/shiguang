import { Archive, BookmarkCheck, Globe, Quote } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import { MetaChip, StatusBadge } from '../shared';
import { formatShortTime } from '../../utils/format';
import { DESIGN_TYPE_SCALE } from '../../design/designTokens';
import { DATA_CARD } from '../../design/dataView';
import {
  clipCapturedAtOf,
  clipKeyPointsOf,
  clipSiteNameOf,
  isClipArchived,
} from '../../features/clip/clipUtils';

export interface ClipCardBodyProps {
  obj: ShiguangObject;
}

/**
 * 稍后读网格卡片正文（外壳由共享 `CardView` 统一渲染）：
 * 标题为主角，来源站点 chip + 摘录数 chip + 回看/存档状态。
 */
export function ClipCardBody({ obj }: ClipCardBodyProps) {
  const title = typeof obj.payload?.title === 'string' ? obj.payload.title : '';
  const keyPoints = clipKeyPointsOf(obj);
  const capturedAt = clipCapturedAtOf(obj).capturedAt;
  const siteName = clipSiteNameOf(obj);
  const reviewed = typeof obj.payload?.reviewed_at === 'string' && obj.payload.reviewed_at;
  const archived = isClipArchived(obj);

  return (
    <div data-clip-card className="flex h-full min-w-0 flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <StatusBadge specUrn={obj.spec_urn} status={reviewed ? 'reviewed' : 'unreviewed'} />
          {/* ADR-010 存档徽标 */}
          <span
            title={archived ? '已保存离线正文快照' : '仅存链接，无离线快照'}
            className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-meta leading-4 ${
              archived
                ? 'border-status-success/40 bg-status-success/10 text-status-success'
                : 'border-line bg-surface-muted text-ink-muted'
            }`}
          >
            {archived ? (
              <Archive className="h-3 w-3" aria-hidden="true" />
            ) : (
              <Globe className="h-3 w-3" aria-hidden="true" />
            )}
            {archived ? '已存档' : '仅链接'}
          </span>
        </div>
        <span className={`${DESIGN_TYPE_SCALE.meta} shrink-0 tabular-nums`}>
          {formatShortTime(capturedAt)}
        </span>
      </div>

      <h3 className={`line-clamp-2 min-w-0 ${DATA_CARD.title} whitespace-normal`} title={title || '未命名剪藏'}>
        {title || '未命名剪藏'}
      </h3>

      <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1">
        <MetaChip icon={Globe} tone="muted" label={`来源站点：${siteName}`} title={`来源站点：${siteName}`}>
          <span className="max-w-[140px] truncate">{siteName}</span>
        </MetaChip>
        <MetaChip
          icon={reviewed ? BookmarkCheck : Quote}
          tone={reviewed ? 'accent' : 'default'}
          label={`${keyPoints.length} 条摘录`}
          title={`${keyPoints.length} 条摘录`}
        >
          <span className="tabular-nums">{keyPoints.length} 条摘录</span>
        </MetaChip>
      </div>
    </div>
  );
}
