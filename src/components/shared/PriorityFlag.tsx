import { Flag } from 'lucide-react';
import { TODO_PRIORITIES, normalizeTodoPriority, type TodoPriority } from '@shiguang/core';

/**
 * Item 88：待办优先级统一为**三档旗标识**（高 / 中 / 低，默认中档）。
 *
 * 全站共用同一套视觉与交互：
 * - `PriorityFlagBadge`：列表行 / 看板卡 / 表格字段 / 详情展示（旗子 + 短标签）；
 * - `PriorityFlagPicker`：详情侧栏 / 新建与编辑入口（三档可点选）；
 * - 旧值 `urgent` / `normal` 经 core `normalizeTodoPriority` 平滑映射为 `high` / `medium`。
 */

export const PRIORITY_FLAG_LABELS: Record<TodoPriority, string> = {
  high: '高',
  medium: '中',
  low: '低',
};

const PRIORITY_FLAG_TONE: Record<TodoPriority, { text: string; fill: boolean }> = {
  high: { text: 'text-status-danger', fill: true },
  medium: { text: 'text-status-warning', fill: true },
  low: { text: 'text-ink-muted', fill: false },
};

export function PriorityFlagIcon({
  priority,
  className = '',
}: {
  priority: TodoPriority;
  className?: string;
}) {
  const tone = PRIORITY_FLAG_TONE[priority];
  return (
    <Flag
      className={`shrink-0 ${tone.text} ${tone.fill ? 'fill-current' : ''} ${className}`.trim()}
      aria-hidden="true"
    />
  );
}

/** 旗帜徽标（列表行 / 表格字段 / 卡片 / 详情）。 */
export function PriorityFlagBadge({
  priority,
  labels = PRIORITY_FLAG_LABELS,
  showLabel = true,
  size = 'md',
  className = '',
}: {
  priority: unknown;
  labels?: Record<string, string>;
  showLabel?: boolean;
  /** Item 123：表格单元格内走徽标档（11/500，与 StatusCell / CategoryChip / .sg-tag 同源）；其余场景 12/500。 */
  size?: 'md' | 'sm';
  className?: string;
}) {
  const key = normalizeTodoPriority(priority);
  const label = labels[key] ?? PRIORITY_FLAG_LABELS[key];
  const tone = PRIORITY_FLAG_TONE[key];
  const textClass = size === 'sm' ? 'text-meta' : 'text-label';
  return (
    <span
      data-priority-flag={key}
      title={`优先级：${label}`}
      aria-label={`优先级：${label}`}
      className={`inline-flex shrink-0 items-center gap-0.5 ${textClass} font-medium ${tone.text} ${className}`.trim()}
    >
      <PriorityFlagIcon priority={key} className="h-3 w-3" />
      {showLabel && <span>{label}</span>}
    </span>
  );
}

/** 三档旗选择器（详情 hero / 新建与编辑字段）：三档并列，当前档高亮。 */
export function PriorityFlagPicker({
  value,
  onChange,
  disabled = false,
  ariaLabel = '优先级',
  className = '',
}: {
  value: unknown;
  onChange: (next: TodoPriority) => void;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const current = normalizeTodoPriority(value);
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-priority-picker={current}
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-md border border-line bg-surface p-0.5 ${className}`.trim()}
    >
      {TODO_PRIORITIES.map((priority) => {
        const tone = PRIORITY_FLAG_TONE[priority];
        const active = current === priority;
        const label = PRIORITY_FLAG_LABELS[priority];
        return (
          <button
            key={priority}
            type="button"
            data-priority-option={priority}
            aria-pressed={active}
            aria-label={`优先级：${label}`}
            title={`优先级：${label}`}
            disabled={disabled}
            onClick={() => onChange(priority)}
            className={`inline-flex h-6 min-w-7 items-center justify-center gap-0.5 rounded px-1.5 text-label font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 max-md:min-h-10 max-md:min-w-10 ${
              active
                ? `bg-surface-muted ${tone.text}`
                : 'text-ink-muted hover:bg-surface-muted/60 hover:text-ink'
            } disabled:cursor-not-allowed disabled:opacity-50`}
          >
            <PriorityFlagIcon priority={priority} className="h-3 w-3" />
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
}
