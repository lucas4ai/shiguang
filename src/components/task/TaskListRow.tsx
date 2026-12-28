import { Clock, FileBox, ScrollText, ShieldCheck } from 'lucide-react';
import {
  TASK_PERMISSION_LABELS,
  normalizeTaskState,
  taskArtifactsOf,
  taskLogsOf,
  taskPermissionScopeOf,
  type ShiguangObject,
  type TaskPermissionScope,
} from '@shiguang/core';
import { MetaChip, StatusBadge } from '../shared';
import { formatShortTime, getObjectTitle } from '../../utils/format';
import { TYPE_SCALE } from '../../utils/typography';

export interface TaskListRowProps {
  obj: ShiguangObject;
  onSelect: (obj: ShiguangObject) => void;
  /** 点击权限 MetaChip 时按该权限范围筛选（可选）。 */
  onSelectPermission?: (scope: TaskPermissionScope) => void;
}

/**
 * Linear / GitHub Issues inspired compact task row:
 * semantic status badge + title + quiet trailing MetaChips (permission scope,
 * artifact count, log count, updated time). `awaiting_approval` rows get a
 * warning left rail so actions requiring consent never get lost in the list.
 */
export function TaskListRow({ obj, onSelect, onSelectPermission }: TaskListRowProps) {
  const status = normalizeTaskState(obj.payload.status);
  const permission = taskPermissionScopeOf(obj);
  const artifacts = taskArtifactsOf(obj);
  const logs = taskLogsOf(obj);
  const title = getObjectTitle(obj);
  const awaiting = status === 'awaiting_approval';

  return (
    <div
      data-object-row={obj.object_id}
      role="button"
      tabIndex={0}
      aria-label={`打开任务「${title}」，${awaiting ? '待授权，' : ''}${artifacts.length} 个产物，${logs.length} 条日志`}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        onSelect(obj);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.currentTarget === e.target) {
          onSelect(obj);
        }
      }}
      className={`group flex cursor-pointer items-center gap-2.5 py-2.5 pl-2.5 pr-3 sm:py-3 sm:pl-3 sm:pr-4 transition-colors hover:bg-surface-muted/70 focus-visible:outline-none focus-visible:bg-surface-muted/70 focus-visible:ring-1 focus-visible:ring-accent/40 ${
        awaiting
          ? 'border-l-2 border-l-status-warning bg-status-warning/[0.04] pl-2'
          : 'border-l-2 border-l-transparent'
      }`}
    >
      <StatusBadge specUrn={obj.spec_urn} status={status} />

      <span
        className={`min-w-0 flex-1 truncate ${TYPE_SCALE.cardTitle} ${
          status === 'completed' ? 'text-ink-muted' : 'text-ink'
        }`}
        title={title}
      >
        {title}
      </span>

      {awaiting && (
        <span
          className="hidden shrink-0 items-center gap-1 text-[12px] font-medium text-status-warning sm:inline-flex"
          title="该任务正在等待人工授权"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-status-warning" aria-hidden="true" />
          待授权
        </span>
      )}

      <div className="flex shrink-0 items-center gap-1.5">
        {permission &&
          (onSelectPermission ? (
            <MetaChip
              icon={ShieldCheck}
              tone={awaiting ? 'accent' : 'muted'}
              label={`按权限范围筛选：${TASK_PERMISSION_LABELS[permission]}`}
              title={`权限范围：${permission}（${TASK_PERMISSION_LABELS[permission]}），点击筛选`}
              onClick={() => onSelectPermission(permission)}
            >
              {TASK_PERMISSION_LABELS[permission]}
            </MetaChip>
          ) : (
            <MetaChip
              icon={ShieldCheck}
              tone={awaiting ? 'accent' : 'muted'}
              label={`权限范围：${TASK_PERMISSION_LABELS[permission]}`}
              title={`权限范围：${permission}（${TASK_PERMISSION_LABELS[permission]}）`}
            >
              {TASK_PERMISSION_LABELS[permission]}
            </MetaChip>
          ))}
        <span className="hidden items-center gap-1.5 sm:flex">
          <MetaChip
            icon={FileBox}
            label={`${artifacts.length} 个产物`}
            title={`产物 ${artifacts.length} 个`}
            tone="muted"
          >
            {artifacts.length} 产物
          </MetaChip>
          <MetaChip
            icon={ScrollText}
            label={`${logs.length} 条日志`}
            title={`执行日志 ${logs.length} 条`}
            tone="muted"
          >
            {logs.length} 日志
          </MetaChip>
        </span>
        <MetaChip
          icon={Clock}
          tone="muted"
          label={`更新于 ${formatShortTime(obj.updated_at)}`}
          title={`最近更新 ${formatShortTime(obj.updated_at)}`}
        >
          {formatShortTime(obj.updated_at)}
        </MetaChip>
      </div>
    </div>
  );
}
