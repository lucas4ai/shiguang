import { Archive, ArchiveRestore, MapPin, Pin, PinOff, TrendingUp } from 'lucide-react';
import {
  IDEA_MATURITY_LABELS,
  advanceIdeaMaturity,
  type IdeaMaturity,
  type ShiguangObject,
} from '@shiguang/core';
import { MetaChip, StatusBadge, TagRow } from '../shared';
import { formatShortTime } from '../../utils/format';
import { TYPE_SCALE } from '../../utils/typography';
import { ideaDisplayTitle, ideaMaturityOf, ideaMaturityTone } from './ideaMaturity';

export interface IdeaCardProps {
  obj: ShiguangObject;
  onSelect: (obj: ShiguangObject) => void;
  /** 推进成熟度（spark→growing→ready）；缺省时隐藏该快捷操作。 */
  onAdvance?: (obj: ShiguangObject) => void | Promise<void>;
  /** 设为已归档；缺省时隐藏。 */
  onArchive?: (obj: ShiguangObject) => void | Promise<void>;
  /** 已归档卡片恢复为火花；缺省时隐藏。 */
  onRestore?: (obj: ShiguangObject) => void | Promise<void>;
  /** 置顶 / 取消置顶（payload.pinned_at，lww）；缺省时隐藏。 */
  onPin?: (obj: ShiguangObject) => void | Promise<void>;
  /** 是否已置顶（payload.pinned_at 命中）。 */
  pinned?: boolean;
  /** Memos 式紧凑模式：更小的内边距与两行正文截断。 */
  compact?: boolean;
  className?: string;
}

function ActionButton({
  label,
  onClick,
  icon: Icon,
}: {
  label: string;
  onClick: () => void;
  icon: React.ComponentType<{ className?: string }>;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="inline-flex min-h-6 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-ink-muted transition-colors hover:bg-accent-soft hover:text-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40"
    >
      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
      {label}
    </button>
  );
}

/**
 * Flomo-style quiet card for the idea masonry flow: content is the protagonist
 * (first lines), trigger context is a muted MetaChip, status is a semantic
 * dot badge, tags render as a restrained `#tag` row. Quick actions (置顶 /
 * 推进成熟度 / 归档) surface on hover — always visible on touch devices.
 * Pinned cards keep a small pin marker next to the status badge.
 */
export function IdeaCard({
  obj,
  onSelect,
  onAdvance,
  onArchive,
  onRestore,
  onPin,
  pinned = false,
  compact = false,
  className = '',
}: IdeaCardProps) {
  const status = ideaMaturityOf(obj);
  const content = typeof obj.payload.content === 'string' ? obj.payload.content.trim() : '';
  const trigger =
    typeof obj.payload.trigger_context === 'string' ? obj.payload.trigger_context.trim() : '';
  const nextMaturity = advanceIdeaMaturity(status);
  const showAdvance = Boolean(onAdvance && nextMaturity);
  const showArchive = Boolean(onArchive && status !== 'archived');
  const showRestore = Boolean(onRestore && status === 'archived');
  const showPin = Boolean(onPin);
  const hasActions = showAdvance || showArchive || showRestore || showPin;

  return (
    <article
      data-object-row={obj.object_id}
      className={`group break-inside-avoid cursor-pointer rounded-lg border bg-surface transition-colors hover:border-line-strong focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40 ${
        pinned ? 'border-accent/40 bg-accent-soft/30' : 'border-line'
      } ${compact ? 'p-3' : 'p-3 sm:p-4'} ${className}`}
      onClick={() => onSelect(obj)}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.currentTarget === e.target) {
          onSelect(obj);
        }
      }}
      aria-label={`灵感「${ideaDisplayTitle(obj)}」，${IDEA_MATURITY_LABELS[status]}${pinned ? '，已置顶' : ''}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5">
          {pinned && (
            <span title="已置顶" className="inline-flex shrink-0">
              <Pin className="w-3 h-3 text-accent" aria-label="已置顶" />
            </span>
          )}
          <StatusBadge
            specUrn={obj.spec_urn}
            status={status}
            tone={ideaMaturityTone(status)}
          />
        </span>
        <span className={`${TYPE_SCALE.rowMeta} text-ink-muted tabular-nums shrink-0`}>
          {formatShortTime(obj.updated_at)}
        </span>
      </div>

      <h3
        className={`mt-2 min-w-0 ${compact ? 'text-[13px] leading-5' : TYPE_SCALE.cardTitle} font-medium text-ink`}
        title={ideaDisplayTitle(obj)}
      >
        {ideaDisplayTitle(obj)}
      </h3>

      {content && (
        <p
          className={`mt-1.5 whitespace-pre-line text-[13px] text-ink-secondary ${
            compact ? 'leading-[1.6] line-clamp-2' : 'leading-[1.7] line-clamp-4'
          }`}
        >
          {content}
        </p>
      )}

      {(trigger || obj.tags.length > 0) && (
        <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 ${compact ? 'mt-2' : 'mt-2.5'}`}>
          {trigger && (
            <MetaChip icon={MapPin} tone="muted" className="max-w-full" title={`触发场景：${trigger}`}>
              <span className="truncate max-w-[240px]">{trigger}</span>
            </MetaChip>
          )}
        </div>
      )}
      {obj.tags.length > 0 && (
        <div className="mt-1.5">
          <TagRow tags={obj.tags} max={compact ? 3 : 4} ariaLabel="灵感标签" />
        </div>
      )}

      {hasActions && (
        <div
          className={`-mb-1 flex items-center justify-end gap-0.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 ${
            compact ? 'mt-1.5' : 'mt-2'
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          {showPin && (
            <ActionButton
              label={pinned ? '取消置顶' : '置顶'}
              onClick={() => onPin?.(obj)}
              icon={pinned ? PinOff : Pin}
            />
          )}
          {showAdvance && nextMaturity && (
            <ActionButton
              label={`推进至${IDEA_MATURITY_LABELS[nextMaturity as IdeaMaturity]}`}
              onClick={() => onAdvance?.(obj)}
              icon={TrendingUp}
            />
          )}
          {showArchive && (
            <ActionButton label="归档" onClick={() => onArchive?.(obj)} icon={Archive} />
          )}
          {showRestore && (
            <ActionButton
              label="恢复为火花"
              onClick={() => onRestore?.(obj)}
              icon={ArchiveRestore}
            />
          )}
        </div>
      )}
    </article>
  );
}
