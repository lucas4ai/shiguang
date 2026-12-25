import { BookmarkCheck, Globe, Quote } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import { MetaChip, StatusBadge } from '../shared';
import { formatShortTime } from '../../utils/format';
import { DESIGN_TYPE_SCALE } from '../../design/designTokens';
import {
  clipCapturedAtOf,
  clipKeyPointsOf,
  clipSiteNameOf,
} from '../../features/clip/clipUtils';

export interface ClipCardProps {
  obj: ShiguangObject;
  onSelect: (obj: ShiguangObject) => void;
  className?: string;
}

/**
 * Pocket-flavored compact card for the 稍后读 grid: title as the protagonist,
 * one quiet site chip, a highlight-count chip and the derived review state.
 */
export function ClipCard({ obj, onSelect, className = '' }: ClipCardProps) {
  const title = typeof obj.payload?.title === 'string' ? obj.payload.title : '';
  const keyPoints = clipKeyPointsOf(obj);
  const capturedAt = clipCapturedAtOf(obj).capturedAt;
  const siteName = clipSiteNameOf(obj);
  const reviewed = typeof obj.payload?.reviewed_at === 'string' && obj.payload.reviewed_at;

  return (
    <article
      className={`group cursor-pointer rounded-lg border border-line bg-surface p-3.5 transition-colors hover:border-line-strong focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40 ${className}`}
      onClick={() => onSelect(obj)}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.currentTarget === e.target) {
          onSelect(obj);
        }
      }}
      aria-label={`打开剪藏「${title || '未命名'}」，${reviewed ? '已回看' : '未回看'}，${keyPoints.length} 条摘录`}
    >
      <div className="flex items-center justify-between gap-2">
        <StatusBadge specUrn={obj.spec_urn} status={reviewed ? 'reviewed' : 'unreviewed'} />
        <span className={`${DESIGN_TYPE_SCALE.meta} tabular-nums shrink-0`}>
          {formatShortTime(capturedAt)}
        </span>
      </div>

      <h3
        className="mt-1.5 line-clamp-2 min-w-0 text-[14px] leading-6 font-medium text-ink"
        title={title || '未命名剪藏'}
      >
        {title || '未命名剪藏'}
      </h3>

      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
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
    </article>
  );
}
