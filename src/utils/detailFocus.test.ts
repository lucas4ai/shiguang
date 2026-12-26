import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OBJECT_ROW_ATTR,
  findObjectRow,
  resolveRowFocusTarget,
  shouldBackOnEscape,
} from './detailFocus';

/** 极简 DOM 桩：只实现 findObjectRow / resolveRowFocusTarget 用到的接口。 */
interface StubEl {
  tagName: string;
  attrs: Record<string, string>;
  hidden?: boolean;
  focusable?: boolean;
  child?: StubEl;
  getAttribute(name: string): string | null;
  closest(selector: string): StubEl | null;
  getClientRects(): ArrayLike<unknown>;
  matches(selector: string): boolean;
  querySelector(selector: string): StubEl | null;
}

function stubEl(opts: {
  tagName?: string;
  attrs?: Record<string, string>;
  hidden?: boolean;
  focusable?: boolean;
  child?: StubEl;
}): StubEl {
  const tagName = opts.tagName ?? 'DIV';
  const el: StubEl = {
    tagName,
    attrs: opts.attrs ?? {},
    hidden: opts.hidden,
    focusable: opts.focusable,
    child: opts.child,
    getAttribute: (name) => el.attrs[name] ?? null,
    closest: (selector) => (selector === '[hidden]' && el.hidden ? el : null),
    getClientRects: () => (el.hidden ? [] : [{}]),
    matches: (selector) => {
      if (selector.includes('button')) return el.focusable === true && tagName === 'BUTTON';
      return false;
    },
    querySelector: () => el.child ?? null,
  };
  return el;
}

function row(id: string, opts: { hidden?: boolean; focusable?: boolean; tagName?: string } = {}) {
  return stubEl({ attrs: { [OBJECT_ROW_ATTR]: id }, ...opts });
}

test('shouldBackOnEscape: 只接管非合成期的 Escape', () => {
  assert.equal(shouldBackOnEscape({ key: 'Escape' }), true);
  assert.equal(shouldBackOnEscape({ key: 'Esc' }), false);
  assert.equal(shouldBackOnEscape({ key: 'Enter' }), false);
  assert.equal(shouldBackOnEscape({ key: 'Escape', isComposing: true }), false);
  assert.equal(shouldBackOnEscape({ key: 'Escape', keyCode: 229 }), false);
});

test('findObjectRow: 跳过 keep-alive 隐藏 pane 里的同名行', () => {
  const hiddenPaneRow = row('obj-1', { hidden: true });
  const visibleRow = row('obj-2');
  const rows = [hiddenPaneRow, visibleRow];
  assert.equal(findObjectRow(rows, 'obj-1'), null);
  assert.equal(findObjectRow(rows, 'obj-2'), visibleRow);
  assert.equal(findObjectRow(rows, 'obj-3'), null);
});

test('resolveRowFocusTarget: 行自身可聚焦用行，否则用第一个可聚焦后代', () => {
  const buttonRow = row('a', { tagName: 'BUTTON', focusable: true });
  assert.equal(resolveRowFocusTarget(buttonRow), buttonRow);

  const descendant = stubEl({ tagName: 'BUTTON', focusable: true });
  const divRow = stubEl({ attrs: { [OBJECT_ROW_ATTR]: 'b' }, child: descendant });
  assert.equal(resolveRowFocusTarget(divRow), descendant);

  const emptyRow = stubEl({ attrs: { [OBJECT_ROW_ATTR]: 'c' } });
  assert.equal(resolveRowFocusTarget(emptyRow), null);
});
