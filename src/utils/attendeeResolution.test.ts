import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, buildSelfContactObject, type ShiguangObject } from '@shiguang/core';
import {
  attendeeContactIdsFromResolution,
  buildAttendeeContactsPayload,
  buildContactPayloadForUnmatched,
  describeAttendeeFollowups,
  isAttendeeResolutionEmpty,
  pendingAttendeeActions,
  type AttendeeResolution,
} from './attendeeResolution';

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

test('buildAttendeeContactsPayload projects live contacts with whitelisted fields', () => {
  const self = buildSelfContactObject({ now: '2026-12-29T00:00:00.000Z' });
  const zhang = contact('obj_zhang', { title: '张三', nicknames: ['三哥', '  '], category: '朋友', is_self: false });
  const deleted = contact('obj_deleted', { title: '已删除' });
  deleted.deleted_at = '2026-02-01T00:00:00.000Z';
  const note: ShiguangObject = {
    ...contact('obj_note', { title: '笔记' }),
    spec_urn: SPEC_URNS.NOTE,
    payload: { title: '笔记', content: '' },
  };
  const purged = contact('obj_purged', { title: '已清除' });
  purged.purged_at = '2026-02-01T00:00:00.000Z';

  const payload = buildAttendeeContactsPayload([self, zhang, deleted, note, purged]);
  assert.equal(payload.length, 2);
  assert.deepEqual(payload[0], {
    object_id: 'obj_self_contact',
    title: '我',
    is_self: true,
  });
  assert.deepEqual(payload[1], {
    object_id: 'obj_zhang',
    title: '张三',
    nicknames: ['三哥'],
    category: '朋友',
  });
  // Respect the limit (self contact first if it appears first in the list).
  assert.equal(buildAttendeeContactsPayload([self, zhang], 1).length, 1);
});

test('attendeeContactIdsFromResolution joins resolved + default self, never ambiguous/unmatched', () => {
  const resolution: AttendeeResolution = {
    mentions: ['张三', '李四', '赵六'],
    resolved: [
      { mention: '张三', contact_id: 'obj_zhang', title: '张三', score: 1, match: 'exact' },
    ],
    ambiguous: [
      {
        mention: '李四',
        candidates: [
          { contact_id: 'obj_lisi_a', title: '李四', score: 1, match: 'exact' },
          { contact_id: 'obj_lisi_b', title: '李四', score: 1, match: 'exact' },
        ],
      },
    ],
    unmatched: [{ mention: '赵六', suggested_contact: { title: '赵六' } }],
    include_self: true,
    self_contact_id: 'obj_self_contact',
    actions: [],
  };
  assert.deepEqual(attendeeContactIdsFromResolution(resolution), ['obj_zhang', 'obj_self_contact']);
  // 去重：解析结果里的 id 重复不重复加入。
  const dup: AttendeeResolution = {
    ...resolution,
    resolved: [
      ...resolution.resolved,
      { mention: '张三', contact_id: 'obj_zhang', title: '张三', score: 1, match: 'exact' },
      { mention: '我', contact_id: 'obj_self_contact', title: '我', score: 1, match: 'self' },
    ],
  };
  assert.deepEqual(attendeeContactIdsFromResolution(dup), ['obj_zhang', 'obj_self_contact']);
  // include_self=false 不加「我」；self_contact_id 缺失时回退 fallback。
  assert.deepEqual(
    attendeeContactIdsFromResolution({ ...resolution, include_self: false }),
    ['obj_zhang']
  );
  assert.deepEqual(
    attendeeContactIdsFromResolution({ ...resolution, self_contact_id: null }, 'obj_fallback_self'),
    ['obj_zhang', 'obj_fallback_self']
  );
  assert.deepEqual(attendeeContactIdsFromResolution(null), []);
});

test('describeAttendeeFollowups explains ambiguous candidates and unmatched create action', () => {
  const resolution: AttendeeResolution = {
    mentions: ['李四', '赵六'],
    resolved: [],
    ambiguous: [
      {
        mention: '李四',
        candidates: [
          { contact_id: 'a', title: '李四（同事）', score: 1, match: 'exact' },
          { contact_id: 'b', title: '李四（同学）', score: 1, match: 'exact' },
        ],
      },
    ],
    unmatched: [{ mention: '赵六', suggested_contact: { title: '赵六' } }],
    include_self: true,
    self_contact_id: 'obj_self_contact',
    actions: [
      {
        type: 'choose_candidate',
        mention: '李四',
        candidates: [
          { contact_id: 'a', title: '李四（同事）', score: 1, match: 'exact' },
          { contact_id: 'b', title: '李四（同学）', score: 1, match: 'exact' },
        ],
      },
      {
        type: 'create_contact_and_join',
        mention: '赵六',
        suggested_contact: { title: '赵六' },
      },
    ],
  };
  const lines = describeAttendeeFollowups(resolution);
  assert.equal(lines.length, 2);
  assert.match(lines[0]!, /李四/);
  assert.match(lines[0]!, /李四（同事） \/ 李四（同学）/);
  assert.match(lines[0]!, /选择/);
  assert.match(lines[1]!, /赵六/);
  assert.match(lines[1]!, /新建/);

  const pending = pendingAttendeeActions(resolution);
  assert.deepEqual(pending.map((a) => a.type), ['choose_candidate', 'create_contact_and_join']);
  assert.equal(isAttendeeResolutionEmpty(resolution), false);
  assert.equal(isAttendeeResolutionEmpty(null), true);
});

test('buildContactPayloadForUnmatched fills contact defaults and keeps is_self false', () => {
  const payload = buildContactPayloadForUnmatched({ title: '赵六', is_self: true }, '赵六');
  assert.equal(payload.title, '赵六');
  assert.equal(payload.is_self, false);
  assert.equal(payload.status, 'active');
  assert.deepEqual(payload.nicknames, []);
  assert.equal(payload.birthday, null);
  assert.deepEqual(payload.anniversaries, []);
  // Missing title falls back to the mention.
  assert.equal(buildContactPayloadForUnmatched(null, '钱七').title, '钱七');
});
