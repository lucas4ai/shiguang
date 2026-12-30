import { type ComponentType, type ReactNode } from 'react';
import { DESIGN_TYPE_SCALE, BORDER, RADIUS } from '../../design/designTokens';
import { TagChip, TagList } from './Tag';

export interface MetaChipProps {
  icon?: ComponentType<{ className?: string }>;
  children: ReactNode;
  /** Accessible label when the visible content is an abbreviation / count. */
  label?: string;
  title?: string;
  tone?: 'default' | 'accent' | 'muted';
  onClick?: () => void;
  className?: string;
}

/**
 * Quiet inline metadata chip (date, count, priority, category).
 * Deliberately avoids saturated pill backgrounds so rows stay calm.
 */
export function MetaChip({
  icon: Icon,
  children,
  label,
  title,
  tone = 'default',
  onClick,
  className = '',
}: MetaChipProps) {
  const toneClass =
    tone === 'accent'
      ? 'text-accent border-accent/30 bg-accent-soft/60'
      : tone === 'muted'
        ? 'text-ink-muted border-line/70'
        : 'text-ink-secondary border-line';
  // 桌面鼠标指针目标下限 24×24（WCAG 2.2 AA）：chip 11px 文字 + py-0.5 只有 22px，
  // 可交互 chip（onClick）统一补到 24px 视觉高度；纯展示 chip 保持紧凑节奏。
  const sizeClass = onClick ? 'min-h-6 py-0' : 'py-0.5';
  const classes = `inline-flex shrink-0 items-center gap-1 ${RADIUS.pill} border px-1.5 ${sizeClass} ${DESIGN_TYPE_SCALE.chip} tabular-nums ${toneClass} ${className}`;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        title={title}
        className={`${classes} hover:border-line-strong hover:text-ink transition-colors ${BORDER.focusRing}`}
      >
        {Icon && <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />}
        <span>{children}</span>
      </button>
    );
  }
  return (
    <span className={classes} aria-label={label} title={title}>
      {Icon && <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />}
      <span>{children}</span>
    </span>
  );
}

export interface TagRowProps {
  tags: string[];
  /** AI 打的标签（虚线 + AI 标记），与人工标签区分。 */
  aiTags?: string[];
  /** Max visible tags before collapsing into `+N`. */
  max?: number;
  onSelect?: (tag: string) => void;
  onRemove?: (tag: string) => void;
  ariaLabel?: string;
  emptyText?: string;
  className?: string;
}

/** 标签行（R13）：统一 TagChip 胶囊（稳定取色 + AI 标识 + 溢出收敛）。 */
export function TagRow({
  tags,
  aiTags,
  max = 6,
  onSelect,
  onRemove,
  ariaLabel = '标签',
  emptyText,
  className = '',
}: TagRowProps) {
  if (tags.length === 0) {
    return emptyText ? (
      <span className={`${DESIGN_TYPE_SCALE.meta} text-ink-muted ${className}`}>{emptyText}</span>
    ) : null;
  }
  const aiSet = new Set(aiTags ?? []);
  const visible = tags.slice(0, max);
  const overflow = tags.slice(max);
  return (
    <span
      className={`inline-flex flex-wrap items-center gap-1 ${className}`.trim()}
      role="list"
      aria-label={ariaLabel}
    >
      {visible.map((tag) => (
        <TagChip
          key={tag}
          tag={tag}
          tone={aiSet.has(tag) ? 'ai' : 'user'}
          onSelect={onSelect ? () => onSelect(tag) : undefined}
          onRemove={onRemove ? () => onRemove(tag) : undefined}
        />
      ))}
      {overflow.length > 0 && (
        <span
          role="listitem"
          className="whitespace-nowrap text-meta leading-4 text-ink-muted tabular-nums"
          title={overflow.map((t) => `#${t}`).join('、')}
        >
          +{overflow.length}
        </span>
      )}
    </span>
  );
}

/** @deprecated 使用 TagList；保留导出以兼容旧引用。 */
void TagList;
