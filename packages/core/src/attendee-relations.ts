import type { ActorKind, ObjectRelation } from './types';

/**
 * event ↔ contact 参与者（attendee）关系约定（ADR-005 §7.2 / §7.7）：
 * - `src_id` = event 的 `object_id`
 * - `dst_id` = contact 的 `object_id`
 * - `kind`   = `'attendee'`
 *
 * 参与人只存在 relations store 中，不在 event payload 里存 `attendee_ids`；
 * 所有写入使用 `actor_kind: 'human'`（用户选择参与者）。
 */
export const ATTENDEE_RELATION_KIND = 'attendee' as const;

export function isAttendeeRelation(relation: ObjectRelation): boolean {
  return relation.kind === ATTENDEE_RELATION_KIND;
}

/** Builds one canonical attendee relation (src=event, dst=contact). */
export function buildAttendeeRelation(
  eventId: string,
  contactId: string,
  actorKind: ActorKind = 'human',
  createdAt: string = new Date().toISOString()
): ObjectRelation {
  return {
    src_id: eventId,
    dst_id: contactId,
    kind: ATTENDEE_RELATION_KIND,
    actor_kind: actorKind,
    created_at: createdAt,
  };
}

/**
 * Attendee relations for one event, deduped by `dst_id` and ordered by
 * `created_at` (then `dst_id` for deterministic ties).
 */
export function listEventAttendeeRelations(
  relations: readonly ObjectRelation[],
  eventId: string
): ObjectRelation[] {
  const matching = relations
    .filter(
      (rel) =>
        rel.kind === ATTENDEE_RELATION_KIND && rel.src_id === eventId && Boolean(rel.dst_id)
    )
    .sort(
      (a, b) =>
        (a.created_at ?? '').localeCompare(b.created_at ?? '') ||
        a.dst_id.localeCompare(b.dst_id)
    );
  const seen = new Set<string>();
  const result: ObjectRelation[] = [];
  for (const rel of matching) {
    if (seen.has(rel.dst_id)) continue;
    seen.add(rel.dst_id);
    result.push(rel);
  }
  return result;
}

/** Unique contact ids participating in an event (ordered, deduped). */
export function listEventAttendeeIds(
  relations: readonly ObjectRelation[],
  eventId: string
): string[] {
  return listEventAttendeeRelations(relations, eventId).map((rel) => rel.dst_id);
}

/**
 * Reverse lookup: attendee relations where `dst_id` is the given contact
 * (`src_id` = event id), deduped by event and ordered by creation time.
 */
export function listContactAttendeeRelations(
  relations: readonly ObjectRelation[],
  contactId: string
): ObjectRelation[] {
  const matching = relations
    .filter(
      (rel) =>
        rel.kind === ATTENDEE_RELATION_KIND && rel.dst_id === contactId && Boolean(rel.src_id)
    )
    .sort(
      (a, b) =>
        (a.created_at ?? '').localeCompare(b.created_at ?? '') ||
        a.src_id.localeCompare(b.src_id)
    );
  const seen = new Set<string>();
  const result: ObjectRelation[] = [];
  for (const rel of matching) {
    if (seen.has(rel.src_id)) continue;
    seen.add(rel.src_id);
    result.push(rel);
  }
  return result;
}

/** Unique event ids a contact attends (reverse lookup, deduped). */
export function listContactAttendeeEventIds(
  relations: readonly ObjectRelation[],
  contactId: string
): string[] {
  return listContactAttendeeRelations(relations, contactId).map((rel) => rel.src_id);
}

export interface AttendeeSelectionDiff {
  add: string[];
  remove: string[];
}

/** Diffs two attendee id selections (input order preserved, blanks/dupes dropped). */
export function diffAttendeeSelection(
  currentIds: readonly string[],
  nextIds: readonly string[]
): AttendeeSelectionDiff {
  const current = new Set(currentIds.filter(Boolean));
  const next = new Set(nextIds.filter(Boolean));
  const add: string[] = [];
  const seenAdd = new Set<string>();
  for (const id of nextIds) {
    if (!id || seenAdd.has(id) || current.has(id)) continue;
    seenAdd.add(id);
    add.push(id);
  }
  const remove: string[] = [];
  const seenRemove = new Set<string>();
  for (const id of currentIds) {
    if (!id || seenRemove.has(id) || next.has(id)) continue;
    seenRemove.add(id);
    remove.push(id);
  }
  return { add, remove };
}

export interface AttendeeRelationPlan {
  put: ObjectRelation[];
  remove: ObjectRelation[];
}

/**
 * Plans the writes/deletes needed to make `eventId`'s attendee set equal
 * `nextContactIds`. Pure — the repository/App applies the returned ops.
 */
export function planAttendeeRelationSync(
  eventId: string,
  existingRelations: readonly ObjectRelation[],
  nextContactIds: readonly string[],
  actorKind: ActorKind = 'human',
  createdAt: string = new Date().toISOString()
): AttendeeRelationPlan {
  const existing = listEventAttendeeRelations(existingRelations, eventId);
  const currentIds = existing.map((rel) => rel.dst_id);
  const { add, remove } = diffAttendeeSelection(currentIds, nextContactIds);
  const removeSet = new Set(remove);
  return {
    put: add.map((contactId) => buildAttendeeRelation(eventId, contactId, actorKind, createdAt)),
    remove: existing.filter((rel) => removeSet.has(rel.dst_id)),
  };
}
