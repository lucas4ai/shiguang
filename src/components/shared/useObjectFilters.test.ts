import test from 'node:test';
import assert from 'node:assert/strict';
import type { ShiguangObject } from '@shiguang/core';
import { matchesObjectFilters, objectFieldValue } from './useObjectFilters';

const obj = (payload: Record<string, unknown>, tags: string[] = []): ShiguangObject =>
  ({
    object_id: 'o1',
    spec_urn: 'urn:shiguang:object:todo:1',
    payload,
    tags,
  }) as unknown as ShiguangObject;

test('matchesObjectFilters: status / priority / tags real filtering', () => {
  const row = obj({ status: 'open', priority: 'high' }, ['work', 'home']);
  assert.equal(matchesObjectFilters(row, {}), true);
  assert.equal(matchesObjectFilters(row, { status: 'open' }), true);
  assert.equal(matchesObjectFilters(row, { status: 'done' }), false);
  assert.equal(matchesObjectFilters(row, { priority: 'high' }), true);
  assert.equal(matchesObjectFilters(row, { priority: 'low' }), false);
  assert.equal(matchesObjectFilters(row, { tags: 'work' }), true);
  assert.equal(matchesObjectFilters(row, { tags: 'missing' }), false);
  assert.equal(matchesObjectFilters(row, { status: 'open', priority: 'high', tags: 'home' }), true);
  assert.equal(matchesObjectFilters(row, { status: 'open', priority: 'low' }), false);
  assert.equal(matchesObjectFilters(row, { status: 'all' as string }), true);
});

test('matchesObjectFilters uses custom getFieldValue for derived fields', () => {
  const row = obj({ state: 'queued' });
  const getter = (o: ShiguangObject, key: string) =>
    key === 'state' ? String(o.payload.state) : objectFieldValue(o, key);
  assert.equal(matchesObjectFilters(row, { state: 'queued' }, getter), true);
  assert.equal(matchesObjectFilters(row, { state: 'running' }, getter), false);
});
