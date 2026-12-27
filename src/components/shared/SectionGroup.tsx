import React, { useId, useState, type ComponentType } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { DESIGN_TYPE_SCALE, MOTION } from '../../design/designTokens';

export interface SectionGroupProps {
  title: string;
  count?: number;
  /** Uncontrolled initial open state (default true). */
  defaultOpen?: boolean;
  /** Controlled open state. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  icon?: ComponentType<{ className?: string }>;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}

/**
 * Collapsible group reused by todo time buckets, note categories, media
 * timelines, etc. Keyboard accessible via a native button with
 * aria-expanded / aria-controls and a smooth 340ms expo-out grid collapse.
 */
export function SectionGroup({
  title,
  count,
  defaultOpen = true,
  open,
  onOpenChange,
  icon: Icon,
  rightSlot,
  children,
  className = '',
  bodyClassName = '',
}: SectionGroupProps) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isOpen = open ?? internalOpen;
  const bodyId = useId();

  const toggle = () => {
    const next = !isOpen;
    if (open === undefined) setInternalOpen(next);
    onOpenChange?.(next);
  };

  return (
    <section className={`space-y-1.5 ${className}`}>
      <div className="flex min-h-6 items-center justify-between gap-2" data-chrome>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={isOpen}
          aria-controls={bodyId}
          className="inline-flex min-h-6 items-center gap-1.5 rounded-md text-left hover:text-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          {isOpen ? (
            <ChevronDown className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
          )}
          {Icon && <Icon className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />}
          <span className={DESIGN_TYPE_SCALE.groupHeader}>{title}</span>
          {typeof count === 'number' && (
            <span className="text-[11px] leading-4 tabular-nums text-ink-muted">{count}</span>
          )}
        </button>
        {rightSlot && <div className="flex items-center gap-2 shrink-0">{rightSlot}</div>}
      </div>
      <div id={bodyId} role="region" aria-label={title} className={MOTION.collapseClass} data-open={isOpen ? 'true' : 'false'}>
        <div>
          <div className={bodyClassName}>{children}</div>
        </div>
      </div>
    </section>
  );
}
