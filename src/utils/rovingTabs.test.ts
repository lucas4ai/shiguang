import test from 'node:test';
import assert from 'node:assert/strict';
import { getRovingTabIndex, rovingTabIndex } from './rovingTabs';

test('rovingTabIndex only lets the active tab into the Tab order', () => {
  assert.equal(rovingTabIndex(true), 0);
  assert.equal(rovingTabIndex(false), -1);
});

test('getRovingTabIndex wraps with arrows and jumps with Home/End', () => {
  const total = 4;
  assert.equal(getRovingTabIndex(0, { key: 'ArrowRight' }, total), 1);
  assert.equal(getRovingTabIndex(3, { key: 'ArrowRight' }, total), 0);
  assert.equal(getRovingTabIndex(0, { key: 'ArrowLeft' }, total), 3);
  assert.equal(getRovingTabIndex(2, { key: 'Home' }, total), 0);
  assert.equal(getRovingTabIndex(2, { key: 'End' }, total), 3);
});

test('getRovingTabIndex ignores unrelated keys, modifiers and empty groups', () => {
  assert.equal(getRovingTabIndex(0, { key: 'Enter' }, 3), null);
  assert.equal(getRovingTabIndex(0, { key: 'a' }, 3), null);
  assert.equal(getRovingTabIndex(0, { key: 'ArrowRight', metaKey: true }, 3), null);
  assert.equal(getRovingTabIndex(0, { key: 'ArrowRight', ctrlKey: true }, 3), null);
  assert.equal(getRovingTabIndex(0, { key: 'ArrowRight' }, 0), null);
});
