import { type ComponentType, type ReactNode } from 'react';
import { DESIGN_TYPE_SCALE, BORDER, RADIUS } from '../../design/designTokens';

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
  const classes = `inline-flex shrink-0 items-center gap-1 ${RADIUS.pill} border px-2 ${sizeClass} ${DESIGN_TYPE_SCALE.chip} tabular-nums ${toneClass} ${className}`;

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
  /** Max visible tags before collapsing into `+N`. */
  max?: number;
  onSelect?: (tag: string) => void;
  ariaLabel?: string;
  emptyText?: string;
  className?: string;
}

/** Restrained inline `#tag` row; no colored capsule stacking. */
export function TagRow({
  tags,
  max = 6,
  onSelect,
  ariaLabel = '标签',
  emptyText,
  className = '',
}: TagRowProps) {
  if (tags.length === 0) {
    return emptyText ? (
      <span className={`${DESIGN_TYPE_SCALE.meta} text-ink-muted ${className}`}>{emptyText}</span>
    ) : null;
  }
  const visible = tags.slice(0, max);
  const overflow = tags.slice(max);
  return (
    <span
      className={`inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 ${DESIGN_TYPE_SCALE.chip} text-ink-muted ${className}`}
      role="list"
      aria-label={ariaLabel}
    >
      {visible.map((tag) =>
        onSelect ? (
          <button
            key={tag}
            type="button"
            role="listitem"
            onClick={() => onSelect(tag)}
            className="whitespace-nowrap text-ink-secondary hover:text-accent transition-colors focus-visible:outline-none focus-visible:underline"
          >
            #{tag}
          </button>
        ) : (
          <span key={tag} role="listitem" className="whitespace-nowrap text-ink-secondary">
            #{tag}
          </span>
        )
      )}
      {overflow.length > 0 && (
        <span
          role="listitem"
          className="whitespace-nowrap text-ink-muted tabular-nums"
          title={overflow.map((t) => `#${t}`).join('、')}
        >
          +{overflow.length}
        </span>
      )}
    </span>
  );
}
