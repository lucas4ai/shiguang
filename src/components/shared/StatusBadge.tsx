import { DESIGN_TYPE_SCALE, STATUS_TONE_CLASS, type StatusTone } from '../../design/designTokens';
import { resolveStatus } from '../../design/statusSemantics';

export interface StatusBadgeProps {
  /** Pass `obj.spec_urn` to resolve the shared label/tone automatically. */
  specUrn?: string;
  /** Raw status value (e.g. `open`, `draft`, `spark`, `queued`). */
  status?: string | null;
  /** Explicit label overrides the semantic map. */
  label?: string;
  /** Explicit tone overrides the semantic map. */
  tone?: StatusTone;
  /** Show the semantic color dot. Default true. */
  dot?: boolean;
  className?: string;
}

/**
 * Quiet semantic status dot + text shared by all six objects.
 * No pill background: color is carried by a 6px dot so overlapping statuses
 * never turn a dense list into a rainbow of badges.
 */
export function StatusBadge({
  specUrn,
  status,
  label,
  tone,
  dot = true,
  className = '',
}: StatusBadgeProps) {
  const semantic = resolveStatus(specUrn ?? '', status);
  const resolvedTone = tone ?? semantic.tone;
  const resolvedLabel = label ?? semantic.label;
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 ${DESIGN_TYPE_SCALE.status} text-ink-secondary transition-colors duration-200 ${className}`}
      title={status ? `${resolvedLabel} (${status})` : resolvedLabel}
    >
      {dot && (
        <span
          aria-hidden="true"
          className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full transition-colors duration-200 ${STATUS_TONE_CLASS[resolvedTone]}`}
        />
      )}
      <span>{resolvedLabel}</span>
    </span>
  );
}
