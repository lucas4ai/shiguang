/**
 * calendarTransitions tests (P1-8 / C7): command → block state mapping,
 * CSS class resolution and the reduced-motion collapse.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CALENDAR_TRANSITION_MS,
  calendarBlockClass,
  stateForCommand,
  stateForUndo,
  transitionDeadline,
} from './calendarTransitions';

test('create → enter, reschedule → move, cancel → fade', () => {
  assert.equal(stateForCommand('create'), 'enter');
  assert.equal(stateForCommand('reschedule'), 'move');
  assert.equal(stateForCommand('cancel'), 'fade');
});

test('undo → bounce (回弹，无二次确认)', () => {
  assert.equal(stateForUndo(), 'bounce');
});

test('calendarBlockClass resolves the sg-cal-* classes for 180ms transitions', () => {
  assert.equal(calendarBlockClass('settled', false), '');
  assert.equal(calendarBlockClass('enter', false), 'sg-cal-enter');
  assert.equal(calendarBlockClass('move', false), 'sg-cal-move');
  assert.equal(calendarBlockClass('fade', false), 'sg-cal-fade');
  assert.equal(calendarBlockClass('bounce', false), 'sg-cal-bounce');
});

test('reduced-motion collapses every state to instant display (no animation class)', () => {
  for (const state of ['enter', 'move', 'fade', 'bounce'] as const) {
    assert.equal(calendarBlockClass(state, true), '', `${state} collapses under reduced motion`);
  }
});

test('transition deadline is now + 180ms', () => {
  assert.equal(transitionDeadline(1000), 1000 + CALENDAR_TRANSITION_MS);
  assert.equal(CALENDAR_TRANSITION_MS, 180);
});
