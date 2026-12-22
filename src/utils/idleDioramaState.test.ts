import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeNextIdlePhase,
  isEligibleForIdleDiorama,
  type IdleEligibilityInput,
} from './idleDioramaState';

const BASE_IDLE: IdleEligibilityInput = {
  focused: false,
  hovered: false,
  hasText: false,
  hasAttachments: false,
  recording: false,
  transcribing: false,
  modalOpen: false,
  isDragging: false,
  dismissed: false,
};

test('isEligibleForIdleDiorama requires unfocused, unhovered, and empty composer', () => {
  assert.equal(isEligibleForIdleDiorama(BASE_IDLE), true);
  assert.equal(isEligibleForIdleDiorama({ ...BASE_IDLE, focused: true }), false);
  assert.equal(isEligibleForIdleDiorama({ ...BASE_IDLE, hovered: true }), false);
  assert.equal(isEligibleForIdleDiorama({ ...BASE_IDLE, hasText: true }), false);
  assert.equal(isEligibleForIdleDiorama({ ...BASE_IDLE, hasAttachments: true }), false);
  assert.equal(isEligibleForIdleDiorama({ ...BASE_IDLE, recording: true }), false);
  assert.equal(isEligibleForIdleDiorama({ ...BASE_IDLE, transcribing: true }), false);
  assert.equal(isEligibleForIdleDiorama({ ...BASE_IDLE, modalOpen: true }), false);
  assert.equal(isEligibleForIdleDiorama({ ...BASE_IDLE, isDragging: true }), false);
  assert.equal(isEligibleForIdleDiorama({ ...BASE_IDLE, dismissed: true }), false);
});

test('computeNextIdlePhase exits immediately on focus and settles on blur', () => {
  // Initial ambient state exits the instant user focuses
  assert.equal(
    computeNextIdlePhase('ambient', { ...BASE_IDLE, focused: true }),
    'exited'
  );

  // Losing focus while empty enters settling (waits for delay timer instead of snapping back)
  assert.equal(computeNextIdlePhase('exited', BASE_IDLE), 'settling');

  // Re-focusing during settling immediately exits again
  assert.equal(
    computeNextIdlePhase('settling', { ...BASE_IDLE, focused: true }),
    'exited'
  );

  // Once timer promotes to ambient, stays ambient while still eligible
  assert.equal(computeNextIdlePhase('ambient', BASE_IDLE), 'ambient');

  // Blur with draft text stays exited
  assert.equal(
    computeNextIdlePhase('exited', { ...BASE_IDLE, hasText: true }),
    'exited'
  );
});
