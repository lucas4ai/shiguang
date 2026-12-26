import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveComposerEnterAction } from './CaptureComposer';

const base = {
  isBottom: true,
  canSubmit: true,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  composing: false,
};

test('bottom variant: bare Enter submits, Shift+Enter newlines (contract §4.2)', () => {
  assert.equal(resolveComposerEnterAction(base), 'submit');
  assert.equal(resolveComposerEnterAction({ ...base, shiftKey: true }), 'newline');
});

test('bottom variant: ⌘/Ctrl+Enter still submits', () => {
  assert.equal(resolveComposerEnterAction({ ...base, metaKey: true }), 'submit');
  assert.equal(resolveComposerEnterAction({ ...base, ctrlKey: true }), 'submit');
});

test('full variant (home): Enter/Shift+Enter newline, submit only via ⌘/Ctrl+Enter', () => {
  const full = { ...base, isBottom: false };
  assert.equal(resolveComposerEnterAction(full), 'newline');
  assert.equal(resolveComposerEnterAction({ ...full, shiftKey: true }), 'newline');
  assert.equal(resolveComposerEnterAction({ ...full, metaKey: true }), 'submit');
  assert.equal(resolveComposerEnterAction({ ...full, ctrlKey: true }), 'submit');
});

test('IME composition: Enter never submits (isComposing / keyCode 229)', () => {
  assert.equal(resolveComposerEnterAction({ ...base, composing: true }), 'none');
  assert.equal(
    resolveComposerEnterAction({ ...base, metaKey: true, composing: true }),
    'none'
  );
  // 合成刚结束的尾随 229 事件也不提交（Safari）。
  assert.equal(resolveComposerEnterAction({ ...base, composing: true }), 'none');
});

test('cannot submit (empty / uploading attachments): Enter does nothing', () => {
  assert.equal(resolveComposerEnterAction({ ...base, canSubmit: false }), 'none');
  assert.equal(
    resolveComposerEnterAction({ ...base, canSubmit: false, metaKey: true }),
    'none'
  );
  // full 变体不需要 canSubmit：换行是编辑行为，无内容也可换行。
  assert.equal(
    resolveComposerEnterAction({ ...base, canSubmit: false, isBottom: false }),
    'newline'
  );
});

test('alt+Enter in bottom variant stays newline (input-method escape hatch)', () => {
  assert.equal(resolveComposerEnterAction({ ...base, altKey: true }), 'newline');
});
