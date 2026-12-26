/**
 * Calendar block transitions (P1-8 / C7): the visual state machine behind
 * calendar-design §8 — an AI-said-it change (create / move / cancel) animates
 * the affected block for 180 ms, undo bounces it back, and
 * `prefers-reduced-motion` renders everything instantly.
 *
 * Pure string/state helpers — no React, no CSS-in-JS.
 */

/** Transition states a calendar block can carry after a one-line command. */
export type CalendarBlockState = 'settled' | 'enter' | 'move' | 'fade' | 'bounce';

/** Duration of the 180 ms transition (ms), shared with the CSS class. */
export const CALENDAR_TRANSITION_MS = 180;

/** CSS class per block state; empty string when settled. */
const STATE_CLASS: Record<CalendarBlockState, string> = {
  settled: '',
  enter: 'sg-cal-enter',
  move: 'sg-cal-move',
  fade: 'sg-cal-fade',
  bounce: 'sg-cal-bounce',
};

/** True when the environment asks for reduced motion (SSR-safe). */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Resolves the CSS class for a block state. Reduced motion collapses every
 * state to instant display (no animation class at all).
 */
export function calendarBlockClass(
  state: CalendarBlockState,
  reducedMotion = prefersReducedMotion()
): string {
  if (reducedMotion) return '';
  return STATE_CLASS[state];
}

/** Maps a one-line command kind to the block state it produces. */
export function stateForCommand(
  kind: 'create' | 'reschedule' | 'cancel'
): CalendarBlockState {
  if (kind === 'create') return 'enter';
  if (kind === 'reschedule') return 'move';
  return 'fade';
}

/** Maps an undo/reject of a previous command to the bounce-back state. */
export function stateForUndo(): CalendarBlockState {
  return 'bounce';
}

/**
 * When an object id's transition started, so the block can settle back to
 * `settled` after the 180 ms window (call sites store this in a Map).
 */
export function transitionDeadline(now: number = Date.now()): number {
  return now + CALENDAR_TRANSITION_MS;
}
