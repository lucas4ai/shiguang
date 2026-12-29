import { Archive, ArchiveRestore, Pin, PinOff, TrendingUp } from 'lucide-react';
import {
  IDEA_MATURITY_LABELS,
  advanceIdeaMaturity,
  type IdeaMaturity,
  type ShiguangObject,
} from '@shiguang/core';
import { StatusBadge } from '../shared';
import { BoardCardMeta, BoardCardTitle } from '../shared/Board';
import { Button } from '../ui/Button';
import { formatShortTime } from '../../utils/format';
import { ideaDisplayTitle, ideaMaturityOf, ideaMaturityTone } from './ideaMaturity';
import { isIdeaPinned } from '../../features/idea/ideaFlow';

export interface IdeaBoardCardProps {
  obj: ShiguangObject;
  onAdvance?: (obj: ShiguangObject) => void;
  onPin?: (obj: ShiguangObject) => void;
  onArchive?: (obj: ShiguangObject) => void;
  onRestore?: (obj: ShiguangObject) => void;
}

/** 灵感看板卡片正文（外壳由共享 Board 统一渲染；操作常显，不再 hover 才出现）。 */
export function IdeaBoardCard({ obj, onAdvance, onPin, onArchive, onRestore }: IdeaBoardCardProps) {
  const status = ideaMaturityOf(obj);
  const pinned = isIdeaPinned(obj);
  const title = ideaDisplayTitle(obj);
  const content = typeof obj.payload.content === 'string' ? obj.payload.content.trim() : '';
  const hasOwnTitle = typeof obj.payload.title === 'string' && obj.payload.title.trim().length > 0;
  const trigger =
    typeof obj.payload.trigger_context === 'string' ? obj.payload.trigger_context.trim() : '';
  const nextMaturity = advanceIdeaMaturity(status);
  const tags = (obj.tags ?? []).slice(0, 2);
  const extraTags = Math.max((obj.tags ?? []).length - tags.length, 0);
  const showArchive = Boolean(onArchive && status !== 'archived');
  const showRestore = Boolean(onRestore && status === 'archived');
  const showAdvance = Boolean(onAdvance && nextMaturity);
  const hasActions = Boolean(onPin) || showAdvance || showArchive || showRestore;

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5">
          {pinned && <Pin className="h-3 w-3 shrink-0 text-accent" aria-label="已置顶" />}
          <StatusBadge specUrn={obj.spec_urn} status={status} tone={ideaMaturityTone(status)} />
        </span>
        <span className="shrink-0 whitespace-nowrap text-meta leading-5 tabular-nums text-ink-muted">
          {formatShortTime(obj.updated_at)}
        </span>
      </div>

      <BoardCardTitle title={title}>{title}</BoardCardTitle>

      {hasOwnTitle && content && (
        <p className="line-clamp-1 text-meta leading-4 text-ink-secondary" title={content}>
          {content}
        </p>
      )}

      {(trigger || tags.length > 0) && (
        <BoardCardMeta>
          {trigger && (
            <span className="min-w-0 truncate" title={`触发场景：${trigger}`}>
              {trigger}
            </span>
          )}
          {tags.map((tag) => (
            <span key={tag} className="min-w-0 shrink-0 truncate" title={`#${tag}`}>
              #{tag}
            </span>
          ))}
          {extraTags > 0 && (
            <span className="shrink-0 tabular-nums" title={(obj.tags ?? []).slice(2).join('、')}>
              +{extraTags}
            </span>
          )}
        </BoardCardMeta>
      )}

      {hasActions && (
        <div data-board-no-drag className="-ml-1 flex items-center gap-0.5">
          {showAdvance && nextMaturity && (
            <Button
              variant="ghost"
              size="xs"
              onClick={(e) => {
                e.stopPropagation();
                onAdvance?.(obj);
              }}
              aria-label={`推进至${IDEA_MATURITY_LABELS[nextMaturity as IdeaMaturity]}「${title}」`}
              title={`推进至${IDEA_MATURITY_LABELS[nextMaturity as IdeaMaturity]}`}
            >
              <TrendingUp className="h-3 w-3" aria-hidden="true" />
              推进
            </Button>
          )}
          {showRestore && (
            <Button
              variant="ghost"
              size="xs"
              onClick={(e) => {
                e.stopPropagation();
                onRestore?.(obj);
              }}
              aria-label={`恢复为火花「${title}」`}
              title="恢复为火花"
            >
              <ArchiveRestore className="h-3 w-3" aria-hidden="true" />
              恢复
            </Button>
          )}
          {showArchive && (
            <Button
              variant="ghost"
              size="xs"
              icon
              onClick={(e) => {
                e.stopPropagation();
                onArchive?.(obj);
              }}
              aria-label={`归档灵感「${title}」`}
              title="归档"
              className="ml-auto"
            >
              <Archive className="h-3 w-3" aria-hidden="true" />
            </Button>
          )}
          {onPin && (
            <Button
              variant="ghost"
              size="xs"
              icon
              onClick={(e) => {
                e.stopPropagation();
                onPin(obj);
              }}
              aria-label={pinned ? `取消置顶「${title}」` : `置顶灵感「${title}」`}
              title={pinned ? '取消置顶' : '置顶'}
              className={showArchive ? '' : 'ml-auto'}
            >
              {pinned ? (
                <PinOff className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Pin className="h-3 w-3" aria-hidden="true" />
              )}
            </Button>
          )}
        </div>
      )}
    </>
  );
}
