import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SELF_CONTACT_DEFAULT_TITLE,
  SELF_CONTACT_OBJECT_ID,
  SPEC_URNS,
  buildDefaultSelfAttendeeRelation,
  buildSelfContactObject,
  defaultSelfContactId,
  findSelfContact,
  getSpec,
  isSelfContact,
  isSelfContactProtected,
  planSelfContactSeed,
  sanitizeSelfContactFlag,
  withDefaultSelfAttendee,
  type ShiguangObject,
} from '@shiguang/core';

function contact(objectId: string, payload: Record<string, unknown> = {}): ShiguangObject {
  return {
    object_id: objectId,
    spec_urn: SPEC_URNS.CONTACT,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: '张三', status: 'active', ...payload },
    field_locks: {},
    version_hlc: '0000000001000-00000-dev',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

test('contact schema declares is_self + nicknames with merge rules and search body fields', () => {
  const spec = getSpec(SPEC_URNS.CONTACT);
  assert.ok(spec);
  const props = spec!.payload_schema.properties;
  assert.ok('is_self' in props);
  assert.ok('nicknames' in props);
  assert.equal(spec!.merge_rules.is_self, 'lww');
  assert.equal(spec!.merge_rules.nicknames, 'append');
  assert.ok(spec!.search_index.body_fields.includes('nicknames'));
});

test('buildSelfContactObject builds the canonical 「我」 contact', () => {
  const obj = buildSelfContactObject({ now: '2026-12-29T02:00:00.000Z', deviceId: 'dev_a' });
  assert.equal(obj.object_id, SELF_CONTACT_OBJECT_ID);
  assert.equal(obj.spec_urn, SPEC_URNS.CONTACT);
  assert.equal(obj.payload.title, SELF_CONTACT_DEFAULT_TITLE);
  assert.equal(obj.payload.is_self, true);
  assert.equal(obj.payload.status, 'active');
  assert.deepEqual(obj.payload.nicknames, []);
  assert.equal(obj.payload.birthday, null);
  assert.equal(obj.payload.phone, null);
  assert.equal(obj.created_at, '2026-12-29T02:00:00.000Z');
  assert.equal(isSelfContact(obj), true);
  assert.equal(isSelfContactProtected(obj), true);
});

test('findSelfContact ignores non-self, deleted and non-contact objects; prefers canonical id', () => {
  const normal = contact('obj_other');
  const deleted = contact('obj_deleted_self', { is_self: true, title: '我' });
  deleted.deleted_at = '2026-02-01T00:00:00.000Z';
  const nonContact: ShiguangObject = {
    ...contact('obj_note'),
    spec_urn: SPEC_URNS.NOTE,
    payload: { title: '笔记', content: '', is_self: true },
  };
  assert.equal(findSelfContact([normal, deleted, nonContact]), null);

  const earlySelf = contact('obj_a_self', { is_self: true, title: '我' });
  earlySelf.created_at = '2025-01-01T00:00:00.000Z';
  const canonical = contact(SELF_CONTACT_OBJECT_ID, { is_self: true, title: '我' });
  const found = findSelfContact([normal, earlySelf, canonical]);
  assert.equal(found?.object_id, SELF_CONTACT_OBJECT_ID);

  // Without canonical id: earliest created_at wins deterministically.
  const later = contact('obj_z_self', { is_self: true, title: '我' });
  later.created_at = '2026-06-01T00:00:00.000Z';
  assert.equal(findSelfContact([later, earlySelf])?.object_id, 'obj_a_self');
});

test('planSelfContactSeed creates once and is idempotent over existing datasets', () => {
  const first = planSelfContactSeed({
    objects: [],
    now: '2026-12-29T02:00:00.000Z',
    deviceId: 'dev_a',
  });
  assert.ok(first.object);
  assert.ok(first.op);
  assert.equal(first.object!.payload.is_self, true);
  assert.equal(first.op!.object_id, first.object!.object_id);
  assert.equal(first.op!.actor_kind, 'system');
  assert.equal(first.op!.path, 'payload');
  assert.equal(first.op!.reason, 'self_contact_seed');

  // Existing dataset (e.g. upgraded install) with no self contact → backfill once.
  const legacy = [contact('obj_zhangsan')];
  const backfill = planSelfContactSeed({ objects: legacy, now: '2026-12-29T02:00:00.000Z' });
  assert.ok(backfill.object);

  // Already present → no-op.
  const second = planSelfContactSeed({ objects: [...legacy, first.object!] });
  assert.equal(second.object, null);
  assert.equal(second.op, null);
});

test('sanitizeSelfContactFlag enforces a single self contact on writes', () => {
  const self = contact(SELF_CONTACT_OBJECT_ID, { is_self: true, title: '我' });
  // Another contact trying to claim is_self gets demoted silently.
  const demoted = sanitizeSelfContactFlag({ title: '李四', is_self: true }, 'obj_lisi', [self]);
  assert.equal(demoted.is_self, false);
  // The self contact itself keeps its flag.
  const kept = sanitizeSelfContactFlag({ title: '我', is_self: true }, SELF_CONTACT_OBJECT_ID, [self]);
  assert.equal(kept.is_self, true);
  // No existing self contact → first claim wins.
  const first = sanitizeSelfContactFlag({ title: '我', is_self: true }, 'obj_new_self', [
    contact('obj_lisi'),
  ]);
  assert.equal(first.is_self, true);
  // Non-self payloads pass through untouched.
  const untouched = { title: '王五' };
  assert.equal(sanitizeSelfContactFlag(untouched, 'obj_wangwu', [self]), untouched);
});

test('default self attendee helpers: withDefaultSelfAttendee + relation builder', () => {
  const self = buildSelfContactObject({ now: '2026-12-29T02:00:00.000Z' });
  const other = contact('obj_zhangsan');
  const objects = [other, self];

  assert.equal(defaultSelfContactId(objects), self.object_id);
  assert.equal(defaultSelfContactId([other]), null);

  assert.deepEqual(withDefaultSelfAttendee(['obj_zhangsan'], objects), [
    self.object_id,
    'obj_zhangsan',
  ]);
  assert.deepEqual(withDefaultSelfAttendee([self.object_id, 'obj_zhangsan', 'obj_zhangsan'], objects), [
    self.object_id,
    'obj_zhangsan',
  ]);

  const rel = buildDefaultSelfAttendeeRelation('obj_event_1', objects, 'human', '2026-12-29T03:00:00.000Z');
  assert.deepEqual(rel, {
    src_id: 'obj_event_1',
    dst_id: self.object_id,
    kind: 'attendee',
    actor_kind: 'human',
    created_at: '2026-12-29T03:00:00.000Z',
  });
  assert.equal(buildDefaultSelfAttendeeRelation('obj_event_1', [other]), null);
});
