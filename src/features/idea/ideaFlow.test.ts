import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import {
  isIdeaPinned,
  ideaPinnedAt,
  sortIdeasForFlow,
} from './ideaFlow';

function makeIdea(id: string, payload: Record<string, unknown>, created = '2026-01-01T00:00:00.000Z'): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.IDEA,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: created,
    updated_at: typeof payload.updated_at === 'string' ? payload.updated_at : created,
  };
}

test('ideaPinnedAt / isIdeaPinned tolerate legacy and invalid payloads', () => {
  assert.equal(ideaPinnedAt(makeIdea('a', { pinned_at: '2026-12-23T09:00:00+08:00' })), '2026-12-23T09:00:00+08:00');
  assert.equal(ideaPinnedAt(makeIdea('b', {})), null);
  assert.equal(ideaPinnedAt(makeIdea('c', { pinned_at: 'oops' })), null);
  assert.equal(isIdeaPinned(makeIdea('d', { pinned_at: null })), false);
});

test('sortIdeasForFlow floats pinned ideas first then keeps the chosen sort', () => {
  const a = makeIdea('a', { title: 'A', updated_at: '2026-01-03T00:00:00.000Z' }, '2026-01-03T00:00:00.000Z');
  const b = makeIdea('b', { title: 'B', updated_at: '2026-01-02T00:00:00.000Z' }, '2026-01-01T00:00:00.000Z');
  const pinnedOld = makeIdea('p1', { title: 'P1', pinned_at: '2026-01-01T00:00:00.000Z', updated_at: '2025-12-01T00:00:00.000Z' });
  const pinnedNew = makeIdea('p2', { title: 'P2', pinned_at: '2026-01-05T00:00:00.000Z', updated_at: '2025-12-02T00:00:00.000Z' });

  const sorted = sortIdeasForFlow([a, pinnedOld, b, pinnedNew], 'updated');
  assert.deepEqual(
    sorted.map((o) => o.object_id),
    ['p2', 'p1', 'a', 'b']
  );

  const byCreated = sortIdeasForFlow([b, a], 'created');
  assert.deepEqual(byCreated.map((o) => o.object_id), ['a', 'b']);
});
