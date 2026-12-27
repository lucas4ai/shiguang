import { Archive, Globe, Link as LinkIcon } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import { MetaChip, StatusBadge } from '../shared';
import { formatShortTime } from '../../utils/format';
import { DESIGN_TYPE_SCALE } from '../../design/designTokens';
import {
  clipCapturedAtOf,
  clipKeyPointsOf,
  clipSiteNameOf,
  clipSourceUrlOf,
  isClipArchived,
  safeExternalUrl,
} from '../../features/clip/clipUtils';

export interface ClipListRowProps {
  obj: ShiguangObject;
  onSelect: (obj: ShiguangObject) => void;
}

/**
 * Readwise-style quiet row: source site / link chips first (安静不喧宾),
 * then the title, then up to two highlight excerpt blocks with a left accent
 * rule + `+N`. Review state and saved time complete the row.
 */
export function ClipListRow({ obj, onSelect }: ClipListRowProps) {
  const title = typeof obj.payload?.title === 'string' ? obj.payload.title : '';
  const keyPoints = clipKeyPointsOf(obj);
  const capturedAt = clipCapturedAtOf(obj).capturedAt;
  const siteName = clipSiteNameOf(obj);
  const safeUrl = safeExternalUrl(clipSourceUrlOf(obj));
  const reviewed = typeof obj.payload?.reviewed_at === 'string' && obj.payload.reviewed_at;
  const archived = isClipArchived(obj);

  return (
    <div
      data-object-row={obj.object_id}
      className="group cursor-pointer px-3 py-2.5 sm:px-4 sm:py-3 transition-colors hover:bg-surface-muted/70 focus-visible:outline-none focus-visible:bg-surface-muted/70"
      onClick={() => onSelect(obj)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.currentTarget === e.target) {
          onSelect(obj);
        }
      }}
      tabIndex={0}
      role="button"
      aria-label={`打开剪藏「${title || '未命名'}」`}
    >
      {/* Quiet meta line: review state + archive state + source + time */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <StatusBadge
          specUrn={obj.spec_urn}
          status={reviewed ? 'reviewed' : 'unreviewed'}
        />
        {/* ADR-010 存档徽标：已存档（content 非空）/ 仅链接 */}
        <span
          title={
            archived
              ? '已保存离线正文快照'
              : '仅存链接，无离线快照（详情页可重新抓取）'
          }
          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] leading-4 ${
            archived
              ? 'border-status-success/40 bg-status-success/10 text-status-success'
              : 'border-line bg-surface-muted text-ink-muted'
          }`}
        >
          {archived ? (
            <Archive className="h-3 w-3" aria-hidden="true" />
          ) : (
            <LinkIcon className="h-3 w-3" aria-hidden="true" />
          )}
          {archived ? '已存档' : '仅链接'}
        </span>
        <MetaChip icon={Globe} tone="muted" label={`来源站点：${siteName}`} title={`来源站点：${siteName}`}>
          <span className="max-w-[180px] truncate">{siteName}</span>
        </MetaChip>
        {safeUrl && (
          // stopPropagation keeps the row click from also opening the detail view.
          <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
            <MetaChip
              icon={LinkIcon}
              label={`打开原文链接 ${safeUrl}`}
              title={`打开原文：${safeUrl}`}
              onClick={() => window.open(safeUrl, '_blank', 'noopener,noreferrer')}
            >
              <span className="max-w-[220px] truncate">原文链接</span>
            </MetaChip>
          </span>
        )}
        <span className={`${DESIGN_TYPE_SCALE.meta} tabular-nums ml-auto shrink-0`}>
          {formatShortTime(capturedAt)}
        </span>
      </div>

      {/* Title */}
      <h3
        className={`mt-1.5 min-w-0 truncate text-[14px] leading-6 font-medium text-ink ${
          reviewed ? 'text-ink-secondary' : ''
        }`}
        title={title || '未命名剪藏'}
      >
        {title || '未命名剪藏'}
      </h3>

      {/* Readwise excerpt blocks: left accent rule quotes, max 2 + +N */}
      {keyPoints.length > 0 && (
        <div className="mt-2 space-y-1.5">
          {keyPoints.slice(0, 2).map((highlight, i) => (
            <blockquote
              key={`${i}-${highlight.slice(0, 16)}`}
              className="border-l-2 border-accent/50 pl-2.5 text-[12.5px] leading-5 text-ink-secondary line-clamp-2"
              title={highlight}
            >
              {highlight}
            </blockquote>
          ))}
          {keyPoints.length > 2 && (
            <p className="pl-2.5 text-[11px] leading-4 text-ink-muted tabular-nums">
              +{keyPoints.length - 2} 条摘录
            </p>
          )}
        </div>
      )}
    </div>
  );
}
