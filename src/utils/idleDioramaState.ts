export type IdleDioramaPhase = 'ambient' | 'settling' | 'exited';

export const IDLE_SETTLE_DELAY_MS = 2000;

export interface IdleEligibilityInput {
  focused: boolean;
  hovered: boolean;
  hasText: boolean;
  hasAttachments: boolean;
  recording: boolean;
  transcribing: boolean;
  modalOpen: boolean;
  isDragging: boolean;
  dismissed: boolean;
}

/**
 * Returns true only when the composer is completely unoccupied and unfocused,
 * allowing the ambient diorama to enter after the settle delay.
 */
export function isEligibleForIdleDiorama(state: IdleEligibilityInput): boolean {
  return (
    !state.focused &&
    !state.hovered &&
    !state.hasText &&
    !state.hasAttachments &&
    !state.recording &&
    !state.transcribing &&
    !state.modalOpen &&
    !state.isDragging &&
    !state.dismissed
  );
}

/**
 * Computes the next idle diorama phase synchronously whenever composer state changes.
 * - Any focus/engagement exits the idle overlay immediately ('exited').
 * - Losing focus while unoccupied enters 'settling' (waiting for the settle timer)
 *   rather than snapping the animation back immediately.
 * - Remains 'ambient' only if already 'ambient' and still eligible.
 */
export function computeNextIdlePhase(
  current: IdleDioramaPhase,
  state: IdleEligibilityInput
): IdleDioramaPhase {
  if (!isEligibleForIdleDiorama(state)) {
    return 'exited';
  }
  return current === 'ambient' ? 'ambient' : 'settling';
}
