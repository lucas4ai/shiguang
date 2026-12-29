import test from 'node:test';
import assert from 'node:assert/strict';
import { createGlobalShortcutHandler, UNDO_OUTSIDE_WINDOW_HINT } from './globalShortcuts';
import { pickNextCycleIndex } from './objectShortcuts';

interface HarnessOptions {
  isSearchView?: boolean;
  openDialog?: boolean;
  focusTag?: string | null;
  undoResult?: boolean;
}

function makeEvent(init: Partial<KeyboardEvent> & { target?: EventTarget | null }): KeyboardEvent {
  return {
    key: 'n',
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    keyCode: 0,
    target: null,
    preventDefault: () => {},
    ...init,
  } as unknown as KeyboardEvent;
}

function harness(options: HarnessOptions = {}) {
  const calls: string[] = [];
  const context = {
    isSearchView: () => options.isSearchView ?? false,
    onFind: () => calls.push('find'),
    onUndo: () => {
      calls.push('undo');
      return options.undoResult ?? false;
    },
    notify: (message: string) => calls.push(`notify:${message}`),
    onToggleHelp: () => calls.push('help'),
    onNew: () => calls.push('new'),
  };
  const jsdomShim = {
    querySelectorAll: (): Element[] => [],
    getElementById: (): Element | null => null,
  };
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: options.openDialog
      ? {
          querySelectorAll: (selector: string) =>
            selector === '[role="dialog"]'
              ? ([{ closest: () => null, getClientRects: () => [{}] }] as unknown as Element[])
              : ([] as Element[]),
          getElementById: () => null,
        }
      : jsdomShim,
  });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: undefined });
  const handler = createGlobalShortcutHandler(() => context);
  return {
    calls,
    press: (init: Partial<KeyboardEvent>) => handler(makeEvent(init)),
    cleanup: () => {
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        value: originalDocument,
      });
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: originalWindow,
      });
    },
  };
}

test('⌘K triggers find (and not blocked by input focus)', () => {
  const h = harness();
  try {
    h.press({ key: 'k', metaKey: true });
    assert.deepEqual(h.calls, ['find']);
    h.calls.length = 0;
    h.press({ key: 'K', ctrlKey: true });
    assert.deepEqual(h.calls, ['find']);
  } finally {
    h.cleanup();
  }
});

test('⌘Z inside the window triggers undo; outside window notifies', async () => {
  const ok = harness({ undoResult: true });
  try {
    ok.press({ key: 'z', ctrlKey: true });
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(ok.calls, ['undo']);
  } finally {
    ok.cleanup();
  }
  const miss = harness({ undoResult: false });
  try {
    miss.press({ key: 'z', metaKey: true });
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(miss.calls, ['undo', `notify:${UNDO_OUTSIDE_WINDOW_HINT}`]);
  } finally {
    miss.cleanup();
  }
});

test('plain letters route to N/T/V semantics and are blocked in inputs / composition', async () => {
  const h = harness();
  try {
    h.press({ key: 'n' });
    h.press({ key: 't' });
    h.press({ key: 'v' });
    // jsdom shim 没有 composer / 日历 / 视图条：全部 no-op 且吃掉默认行为。
    assert.deepEqual(h.calls, []);
    // 输入框里打字：不进入任何快捷键分支（无 calls 且不该 notify）。
    h.press({ key: 'n', target: { tagName: 'INPUT' } as unknown as EventTarget });
    h.press({ key: 't', target: { tagName: 'TEXTAREA' } as unknown as EventTarget });
    h.press({ key: 'v', target: { tagName: 'INPUT' } as unknown as EventTarget });
    assert.deepEqual(h.calls, []);
    // IME 合成期：屏蔽。
    h.press({ key: 'n', isComposing: true });
    h.press({ key: 'n', keyCode: 229 });
    assert.deepEqual(h.calls, []);
    // 带修饰键的字母不是快捷键（浏览器默认行为保留；⌘/Ctrl+N 由独立用例覆盖）。
    h.press({ key: 'n', shiftKey: true });
    h.press({ key: 'v', altKey: true });
    assert.deepEqual(h.calls, []);
  } finally {
    h.cleanup();
  }
});

test('⌘Z works inside inputs too (Todoist-style), blocked only during composition', async () => {
  const ok = harness({ undoResult: true });
  try {
    ok.press({ key: 'z', ctrlKey: true, target: { tagName: 'TEXTAREA' } as unknown as EventTarget });
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(ok.calls, ['undo']);
  } finally {
    ok.cleanup();
  }
  const composing = harness({ undoResult: true });
  try {
    composing.press({ key: 'z', ctrlKey: true, isComposing: true });
    await Promise.resolve();
    assert.deepEqual(composing.calls, []);
  } finally {
    composing.cleanup();
  }
});

test('? toggles the read-only help table', () => {
  const h = harness();
  try {
    h.press({ key: '?' });
    assert.deepEqual(h.calls, ['help']);
    h.calls.length = 0;
    h.press({ key: '?', target: { tagName: 'INPUT' } as unknown as EventTarget });
    assert.deepEqual(h.calls, []);
  } finally {
    h.cleanup();
  }
});

test('open dialog suspends every shortcut', () => {
  const h = harness({ openDialog: true });
  try {
    h.press({ key: 'k', metaKey: true });
    h.press({ key: 'z', ctrlKey: true });
    h.press({ key: 'n' });
    h.press({ key: '?' });
    assert.deepEqual(h.calls, []);
  } finally {
    h.cleanup();
  }
});

test('cycle helper keeps matching objectShortcuts contract', () => {
  assert.equal(pickNextCycleIndex(0, 2), 1);
  assert.equal(pickNextCycleIndex(1, 2), 0);
});

test('⌘/Ctrl+N triggers quick-create (works in inputs, blocked during composition)', () => {
  const h = harness();
  try {
    h.press({ key: 'n', metaKey: true });
    assert.deepEqual(h.calls, ['new']);
    h.calls.length = 0;
    h.press({ key: 'N', ctrlKey: true });
    assert.deepEqual(h.calls, ['new']);
    h.calls.length = 0;
    h.press({ key: 'n', ctrlKey: true, isComposing: true });
    assert.deepEqual(h.calls, []);
    h.calls.length = 0;
    h.press({ key: 'n', ctrlKey: true, shiftKey: true });
    assert.deepEqual(h.calls, []);
  } finally {
    h.cleanup();
  }
});
