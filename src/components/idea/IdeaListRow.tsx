import { type ShiguangObject } from '@shiguang/core';
import { IDEA_MATURITY_LABELS } from '@shiguang/core';
import { formatShortTime } from '../../utils/format';
import { TYPE_SCALE } from '../../utils/typography';
import { ideaDisplayTitle, ideaMaturityDotClass, ideaMaturityOf } from './ideaMaturity';

export interface IdeaListRowProps {
  obj: ShiguangObject;
  onSelect: (obj: ShiguangObject) => void;
}

/**
 * Compact idea row: status color dot + title (or content first line) + time.
 * Built for the dense 列表 view; opening happens via click / Enter.
 */
export function IdeaListRow({ obj, onSelect }: IdeaListRowProps) {
  const status = ideaMaturityOf(obj);
  const label = IDEA_MATURITY_LABELS[status];
  const title = ideaDisplayTitle(obj);
  return (
    <div
      data-object-row={obj.object_id}
      className="group flex cursor-pointer items-center gap-2.5 px-3 py-2.5 sm:px-4 sm:py-3 transition-colors hover:bg-surface-muted/70 focus-visible:outline-none focus-visible:bg-surface-muted/70"
      onClick={() => onSelect(obj)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.currentTarget === e.target) {
          onSelect(obj);
        }
      }}
      tabIndex={0}
      role="button"
      aria-label={`打开灵感「${title}」，${label}`}
    >
      <span
        aria-hidden="true"
        className={`h-1.5 w-1.5 shrink-0 rounded-full ${ideaMaturityDotClass(status)}`}
      />
      <span
        className={`min-w-0 flex-1 truncate ${TYPE_SCALE.cardTitle} ${
          status === 'archived' ? 'text-ink-muted' : 'text-ink'
        }`}
        title={title}
      >
        {title}
      </span>
      <span className={`${TYPE_SCALE.rowMeta} text-ink-muted tabular-nums shrink-0`}>
        {formatShortTime(obj.updated_at)}
      </span>
    </div>
  );
}
