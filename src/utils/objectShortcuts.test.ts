import test from 'node:test';
import assert from 'node:assert/strict';
import { isNewChord,
  isCompositionKeyEvent,
  isFindChord,
  isHelpKey,
  isPlainLetterKey,
  isUndoChord,
  pickNextCycleIndex,
  shouldBlockShortcut,
  type ShortcutKeyEvent,
} from './objectShortcuts';

function keyEvent(overrides: Partial<ShortcutKeyEvent> = {}): ShortcutKeyEvent {
  return {
    key: 'n',
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...overrides,
  };
}

test('single-letter guard: editable focus blocks plain letters', () => {
  const input = { tagName: 'INPUT' } as HTMLElement;
  const div = { tagName: 'DIV', isContentEditable: false } as HTMLElement;
  assert.equal(shouldBlockShortcut(keyEvent(), input), true);
  assert.equal(shouldBlockShortcut(keyEvent(), div), false);
  assert.equal(shouldBlockShortcut(keyEvent(), null), false);
});

test('single-letter guard: composition events are always blocked', () => {
  const composing = keyEvent({ isComposing: true });
  assert.equal(isCompositionKeyEvent(composing), true);
  assert.equal(isCompositionKeyEvent(keyEvent({ keyCode: 229 })), true);
  assert.equal(isCompositionKeyEvent(keyEvent()), false);
  // 合成期即使焦点已在输入框也屏蔽（双保险）
  assert.equal(shouldBlockShortcut(composing, null), true);
});

test('isPlainLetterKey: only bare letters, modifiers rejected', () => {
  assert.equal(isPlainLetterKey(keyEvent({ key: 'n' }), 'n'), true);
  assert.equal(isPlainLetterKey(keyEvent({ key: 'N' }), 'n'), true);
  assert.equal(isPlainLetterKey(keyEvent({ key: 'n', metaKey: true }), 'n'), false);
  assert.equal(isPlainLetterKey(keyEvent({ key: 'n', ctrlKey: true }), 'n'), false);
  assert.equal(isPlainLetterKey(keyEvent({ key: 'n', shiftKey: true }), 'n'), false);
  assert.equal(isPlainLetterKey(keyEvent({ key: 'Enter' }), 'n'), false);
  assert.equal(isPlainLetterKey(keyEvent({ key: 'v' }), 'v'), true);
});

test('chord predicates: ⌘/Ctrl accepted, ⌥/Shift rejected', () => {
  const mac = keyEvent({ key: 'k', metaKey: true });
  const win = keyEvent({ key: 'K', ctrlKey: true });
  assert.equal(isFindChord(mac), true);
  assert.equal(isFindChord(win), true);
  assert.equal(isFindChord(keyEvent({ key: 'k', metaKey: true, altKey: true })), false);
  assert.equal(isFindChord(keyEvent({ key: 'k', shiftKey: true })), false);
  const undoMac = keyEvent({ key: 'z', metaKey: true });
  const undoWin = keyEvent({ key: 'Z', ctrlKey: true });
  assert.equal(isUndoChord(undoMac), true);
  assert.equal(isUndoChord(undoWin), true);
  assert.equal(isUndoChord(keyEvent({ key: 'z', shiftKey: true })), false);
});

test('new chord: ⌘/Ctrl+N only without Alt/Shift', () => {
  assert.equal(isNewChord({ key: 'n', metaKey: true, ctrlKey: false, altKey: false, shiftKey: false }), true);
  assert.equal(isNewChord({ key: 'N', metaKey: false, ctrlKey: true, altKey: false, shiftKey: false }), true);
  assert.equal(isNewChord({ key: 'n', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false }), false);
  assert.equal(isNewChord({ key: 'n', metaKey: true, ctrlKey: false, altKey: false, shiftKey: true }), false);
});

test('help key: ? without Ctrl/Alt', () => {
  assert.equal(isHelpKey(keyEvent({ key: '?' })), true);
  assert.equal(isHelpKey(keyEvent({ key: '?', ctrlKey: true })), false);
  assert.equal(isHelpKey(keyEvent({ key: '/' })), false);
});

test('pickNextCycleIndex cycles and handles empty / out-of-range', () => {
  assert.equal(pickNextCycleIndex(0, 3), 1);
  assert.equal(pickNextCycleIndex(2, 3), 0);
  assert.equal(pickNextCycleIndex(-1, 3), 0);
  assert.equal(pickNextCycleIndex(9, 3), 0);
  assert.equal(pickNextCycleIndex(0, 1), 0);
  assert.equal(pickNextCycleIndex(0, 0), -1);
});
