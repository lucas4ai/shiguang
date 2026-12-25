import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ATTENDEE_RELATION_KIND,
  buildAttendeeRelation,
  diffAttendeeSelection,
  listContactAttendeeEventIds,
  listContactAttendeeRelations,
  listEventAttendeeIds,
  listEventAttendeeRelations,
  planAttendeeRelationSync,
} from './attendee-relations';
import type { ObjectRelation } from './types';

test('attendee relation convention: src=event, dst=contact, kind=attendee, human actor', () => {
  const rel = buildAttendeeRelation('obj_event', 'obj_contact', 'human', '2026-12-25T00:00:00.000Z');
  assert.equal(rel.src_id, 'obj_event');
  assert.equal(rel.dst_id, 'obj_contact');
  assert.equal(rel.kind, ATTENDEE_RELATION_KIND);
  assert.equal(rel.actor_kind, 'human');
  assert.equal(rel.created_at, '2026-12-25T00:00:00.000Z');
});

test('attendee lookups dedupe, ignore other kinds/directions, and reverse-lookup contacts', () => {
  const relations: ObjectRelation[] = [
    buildAttendeeRelation('evt_a', 'ct_a', 'human', '2026-12-25T01:00:00.000Z'),
    // duplicate pair from a stale writer -> deduped
    buildAttendeeRelation('evt_a', 'ct_a', 'human', '2026-12-25T02:00:00.000Z'),
    buildAttendeeRelation('evt_a', 'ct_b', 'human', '2026-12-25T02:30:00.000Z'),
    buildAttendeeRelation('evt_b', 'ct_a', 'human', '2026-12-25T03:00:00.000Z'),
    // reverse direction / other kinds must not count as attendees
    buildAttendeeRelation('ct_c', 'evt_a', 'human', '2026-12-25T04:00:00.000Z'),
    {
      src_id: 'evt_a',
      dst_id: 'ct_d',
      kind: 'references',
      actor_kind: 'human',
      created_at: '2026-12-25T05:00:00.000Z',
    },
  ];
  assert.deepEqual(listEventAttendeeIds(relations, 'evt_a'), ['ct_a', 'ct_b']);
  assert.equal(listEventAttendeeRelations(relations, 'evt_a').length, 2);
  assert.deepEqual(listContactAttendeeEventIds(relations, 'ct_a'), ['evt_a', 'evt_b']);
  assert.deepEqual(listContactAttendeeEventIds(relations, 'ct_b'), ['evt_a']);
  assert.equal(listContactAttendeeRelations(relations, 'ct_a').length, 2);
});

test('planAttendeeRelationSync adds new contacts, removes deselected ones, keeps existing', () => {
  const existing: ObjectRelation[] = [
    buildAttendeeRelation('evt_a', 'ct_a', 'human', '2026-12-25T01:00:00.000Z'),
    buildAttendeeRelation('evt_a', 'ct_b', 'human', '2026-12-25T02:00:00.000Z'),
    buildAttendeeRelation('evt_other', 'ct_c', 'human', '2026-12-25T03:00:00.000Z'),
  ];
  const plan = planAttendeeRelationSync(
    'evt_a',
    existing,
    ['ct_b', 'ct_c', 'ct_c'], // duplicate in selection dropped
    'human',
    '2026-12-25T09:00:00.000Z'
  );
  assert.deepEqual(plan.put.map((r) => r.dst_id), ['ct_c']);
  assert.equal(plan.put[0]?.kind, 'attendee');
  assert.equal(plan.put[0]?.actor_kind, 'human');
  assert.equal(plan.put[0]?.created_at, '2026-12-25T09:00:00.000Z');
  assert.deepEqual(plan.remove.map((r) => r.dst_id), ['ct_a']);

  // No-op selection produces no writes or deletes.
  const same = planAttendeeRelationSync('evt_a', existing, ['ct_a', 'ct_b']);
  assert.deepEqual(same.put, []);
  assert.deepEqual(same.remove, []);

  // Deselecting everyone removes all attendees for that event only.
  const clear = planAttendeeRelationSync('evt_a', existing, []);
  assert.deepEqual(clear.put, []);
  assert.deepEqual(
    clear.remove.map((r) => r.dst_id).sort(),
    ['ct_a', 'ct_b']
  );
});

test('diffAttendeeSelection reports add/remove sets while ignoring blanks and duplicates', () => {
  assert.deepEqual(diffAttendeeSelection(['a', 'b', 'a'], ['b', 'c', 'c', '']), {
    add: ['c'],
    remove: ['a'],
  });
  assert.deepEqual(diffAttendeeSelection([], ['a']), { add: ['a'], remove: [] });
});
