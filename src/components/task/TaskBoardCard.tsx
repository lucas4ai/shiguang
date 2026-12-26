import { FileBox, ScrollText, ShieldCheck } from 'lucide-react';
import {
  TASK_PERMISSION_LABELS,
  normalizeTaskState,
  taskArtifactsOf,
  taskLogsOf,
  taskPermissionScopeOf,
  type ShiguangObject,
} from '@shiguang/core';
import { MetaChip, StatusBadge, TagRow } from '../shared';
import { formatShortTime, getObjectTitle } from '../../utils/format';
import { TYPE_SCALE } from '../../utils/typography';

export interface TaskBoardCardProps {
  obj: ShiguangObject;
  onSelect: (obj: ShiguangObject) => void;
}

/** Linear-style board card: content summary + traceable artifacts / logs counts. */
export function TaskBoardCard({ obj, onSelect }: TaskBoardCardProps) {
  const status = normalizeTaskState(obj.payload.status);
  const permission = taskPermissionScopeOf(obj);
  const artifacts = taskArtifactsOf(obj);
  const logs = taskLogsOf(obj);
  const title = getObjectTitle(obj);
  const content =
    typeof obj.payload.content === 'string' ? obj.payload.content.trim() : '';
  const awaiting = status === 'awaiting_approval';

  return (
    <article
      data-object-row={obj.object_id}
      role="button"
      tabIndex={0}
      aria-label={`打开任务「${title}」，${artifacts.length} 个产物，${logs.length} 条日志`}
      onClick={() => onSelect(obj)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.currentTarget === e.target) {
          onSelect(obj);
        }
      }}
      className={`cursor-pointer rounded-lg border bg-surface p-3 space-y-2 transition-colors hover:border-line-strong focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40 ${
        awaiting ? 'border-status-warning/60 bg-status-warning/[0.04]' : 'border-line'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <StatusBadge specUrn={obj.spec_urn} status={status} />
        <span className={`${TYPE_SCALE.rowMeta} text-ink-muted tabular-nums shrink-0`}>
          {formatShortTime(obj.updated_at)}
        </span>
      </div>

      <h4
        className={`${TYPE_SCALE.cardTitle} text-ink line-clamp-2`}
        title={title}
      >
        {title}
      </h4>

      {content && (
        <p className="text-[12px] leading-[1.6] text-ink-secondary line-clamp-2" title={content}>
          {content}
        </p>
      )}

      {obj.tags.length > 0 && <TagRow tags={obj.tags} max={3} ariaLabel="任务标签" />}

      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        {permission && (
          <MetaChip
            icon={ShieldCheck}
            tone={awaiting ? 'accent' : 'muted'}
            label={`权限范围：${TASK_PERMISSION_LABELS[permission]}`}
          >
            {TASK_PERMISSION_LABELS[permission]}
          </MetaChip>
        )}
        <MetaChip icon={FileBox} label={`${artifacts.length} 个产物`} tone="muted">
          {artifacts.length} 产物
        </MetaChip>
        <MetaChip icon={ScrollText} label={`${logs.length} 条日志`} tone="muted">
          {logs.length} 日志
        </MetaChip>
      </div>
    </article>
  );
}
