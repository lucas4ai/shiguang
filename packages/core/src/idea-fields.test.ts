import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IDEA_MATURITIES,
  advanceIdeaMaturity,
  appendIdeaBody,
  isIdeaMaturity,
  mergeIdeaLinkedObjectIds,
  ideaPinnedAtOf,
  normalizeIdeaMaturity,
} from './idea-fields';

test('advanceIdeaMaturity walks the spark → growing → ready ladder', () => {
  assert.equal(advanceIdeaMaturity('spark'), 'growing');
  assert.equal(advanceIdeaMaturity('growing'), 'ready');
  assert.equal(advanceIdeaMaturity('ready'), null);
  assert.equal(advanceIdeaMaturity('archived'), null);
});

test('normalizeIdeaMaturity validates values and falls back gracefully', () => {
  assert.equal(normalizeIdeaMaturity('growing'), 'growing');
  assert.equal(normalizeIdeaMaturity(undefined), 'spark');
  assert.equal(normalizeIdeaMaturity('nonsense'), 'spark');
  assert.equal(normalizeIdeaMaturity('nonsense', 'ready'), 'ready');
  assert.equal(normalizeIdeaMaturity(null, 'archived'), 'archived');
  assert.deepEqual(IDEA_MATURITIES, ['spark', 'growing', 'ready', 'archived']);
  assert.equal(isIdeaMaturity('ready'), true);
  assert.equal(isIdeaMaturity('Ready'), false);
});

test('appendIdeaBody joins fragments with a blank line and trims edges', () => {
  assert.equal(appendIdeaBody('第一段', '第二段'), '第一段\n\n第二段');
  assert.equal(appendIdeaBody('第一段\n', '  第二段  '), '第一段\n\n第二段');
  assert.equal(appendIdeaBody(undefined, '开局'), '开局');
  assert.equal(appendIdeaBody(null, '开局'), '开局');
  assert.equal(appendIdeaBody('已有', '  '), '已有');
});

test('mergeIdeaLinkedObjectIds unions ids in order and drops duplicates', () => {
  assert.deepEqual(
    mergeIdeaLinkedObjectIds(['obj_a', 'obj_b'], ['obj_b', 'obj_c', '  ', 'obj_a']),
    ['obj_a', 'obj_b', 'obj_c']
  );
  assert.deepEqual(mergeIdeaLinkedObjectIds(undefined, ['obj_x']), ['obj_x']);
  assert.deepEqual(mergeIdeaLinkedObjectIds('bad-value', ['obj_x']), ['obj_x']);
  assert.deepEqual(mergeIdeaLinkedObjectIds(['obj_a'], []), ['obj_a']);
});

test('ideaPinnedAtOf normalizes pinned_at and tolerates legacy payloads', () => {
  assert.equal(ideaPinnedAtOf({ pinned_at: '2026-12-23T10:00:00+08:00' }), '2026-12-23T10:00:00+08:00');
  assert.equal(ideaPinnedAtOf({ pinned_at: null }), null);
  assert.equal(ideaPinnedAtOf({}), null);
  assert.equal(ideaPinnedAtOf(undefined), null);
  assert.equal(ideaPinnedAtOf({ pinned_at: 'not-a-date' }), null);
});
