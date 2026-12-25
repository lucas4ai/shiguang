import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEC_URNS,
  applySyncOp,
  buildNoteEditPatch,
  buildNotePayload,
  buildPurgeOp,
  buildRestoreOp,
  buildSoftDeleteOp,
  countNoteWords,
  estimateReadingMinutes,
  getSpec,
  notePinnedAtOf,
  validateObjectPayload,
  type NotePayload,
  type ShiguangObject,
} from './index';

function makeNote(): ShiguangObject {
  return {
    object_id: 'obj_n1',
    spec_urn: SPEC_URNS.NOTE,
    schema_version: '1.4.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: buildNotePayload({
      title: '架构笔记',
      content: '### 核心判断\n\n单层 **边框** 与留白。',
    }),
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

const opOpts = {
  opId: 'op_lifecycle',
  hlc: '0000000002000-00000-devA',
  deviceId: 'devA',
  createdAt: '2026-01-01T00:01:00.000Z',
};

test('Note schema v1.4 unifies content/status and keeps pinned_at metadata, rendering and derived fields', () => {
  const spec = getSpec(SPEC_URNS.NOTE);
  assert.equal(spec?.schema_version, '1.4.0');
  assert.equal(spec?.payload_schema.properties.pinned, undefined);
  assert.ok(spec?.payload_schema.properties.pinned_at);
  assert.ok(spec?.payload_schema.properties.content);
  assert.deepEqual(spec?.payload_schema.required, ['title', 'content']);
  assert.equal(spec?.merge_rules.pinned_at, 'lww');
  assert.ok(spec?.payload_schema.properties.render_mode);
  assert.ok(spec?.payload_schema.properties.word_count);
  assert.ok(spec?.payload_schema.properties.reading_minutes);
  assert.ok(spec?.payload_schema.properties.last_edited_at);
  assert.ok(spec?.payload_schema.properties.cover_ref);
  assert.ok(spec?.payload_schema.properties.status);
  assert.ok(spec?.payload_schema.properties.aliases);
  assert.equal(spec?.merge_rules.render_mode, 'lww');
  assert.equal(spec?.merge_rules.status, 'lww');
  assert.equal(spec?.merge_rules.content, 'crdt');
  assert.equal(spec?.merge_rules.aliases, 'append');
  assert.ok(spec?.actions.some((action) => action.name === 'toggle_pin'));
  assert.ok(spec?.actions.some((action) => action.name === 'set_status'));
  assert.ok(spec?.actions.some((action) => action.name === 'restore_note'));
  assert.ok(spec?.events?.includes('note.restored'));
  assert.ok(spec?.events?.includes('note.status_changed'));
  assert.ok(spec?.search_index.body_fields.includes('category'));
  assert.ok(spec?.search_index.body_fields.includes('aliases'));
  assert.ok(spec?.search_index.facet_fields.includes('status'));
  assert.ok(spec?.search_index.body_fields.includes('content'));

  assert.equal(validateObjectPayload(SPEC_URNS.NOTE, { title: '新笔记', content: '正文' }).valid, true);
  assert.equal(validateObjectPayload(SPEC_URNS.NOTE, { title: '旧笔记' }).valid, false);
});

test('Note word counting is CJK-aware and ignores Markdown syntax', () => {
  assert.equal(countNoteWords(''), 0);
  assert.equal(countNoteWords('### 标题 **加粗** `code` [链接](https://example.com)'), 7);
  assert.equal(countNoteWords('Hello world, 你好世界!'), 6);
  assert.equal(countNoteWords('```js\nconst ignored = true;\n```\n正文'), 2);
  assert.equal(estimateReadingMinutes(0), 0);
  assert.equal(estimateReadingMinutes(1), 1);
  assert.equal(estimateReadingMinutes(301), 2);
});

test('Note payload and edit patch maintain derived fields automatically', () => {
  const base = makeNote();
  const initial = base.payload as NotePayload;
  assert.equal('pinned' in initial, false);
  assert.equal(initial.render_mode, 'markdown');
  assert.equal(initial.status, 'draft');
  assert.deepEqual(initial.aliases, []);
  assert.equal(initial.word_count, countNoteWords(initial.content));
  assert.equal(initial.reading_minutes, estimateReadingMinutes(initial.word_count));
  assert.equal(initial.last_edited_at, null);

  const normalized = buildNotePayload({
    title: '带元数据的笔记',
    content: '正文',
    status: 'invalid',
    aliases: [' 别名 ', '别名', '', 42],
    custom_future_field: 'kept',
  });
  assert.equal(normalized.status, 'draft');
  assert.deepEqual(normalized.aliases, ['别名']);
  assert.equal(normalized.custom_future_field, 'kept');

  const writing = buildNotePayload({ title: 'x', content: '', status: 'writing' });
  assert.equal(writing.status, 'writing');

  const patch = buildNoteEditPatch(
    initial,
    { content: '新增一段中文正文与 English words' },
    '2026-01-01T00:02:00.000Z'
  );
  assert.equal(patch.word_count, countNoteWords('新增一段中文正文与 English words'));
  assert.equal(patch.reading_minutes, 1);
  assert.equal(patch.last_edited_at, '2026-01-01T00:02:00.000Z');

  const pinPatch = buildNoteEditPatch(
    initial,
    { pinned_at: '2026-01-01T00:03:00.000Z' },
    '2026-01-01T00:03:00.000Z'
  );
  assert.equal('word_count' in pinPatch, false);
  assert.equal('last_edited_at' in pinPatch, false);
});

test('Soft delete writes tombstone metadata, restore reverses it, purge stays irreversible', () => {
  const base = makeNote();
  const reason = '整理归档';
  const deleted = applySyncOp(base, buildSoftDeleteOp(base, { ...opOpts, reason }));
  assert.equal(deleted.applied, true);
  assert.equal(deleted.object.deleted_at, opOpts.createdAt);
  assert.equal(deleted.object.deleted_by, 'human');
  assert.equal(deleted.object.delete_reason, reason);
  assert.equal(deleted.object.revision, 1);

  const restored = applySyncOp(deleted.object, buildRestoreOp(deleted.object, {
    ...opOpts,
    opId: 'op_restore',
    hlc: '0000000003000-00000-devA',
    createdAt: '2026-01-01T00:02:00.000Z',
  }));
  assert.equal(restored.applied, true);
  assert.equal(restored.reason, 'restored');
  assert.equal(restored.object.deleted_at, null);
  assert.equal(restored.object.deleted_by, null);
  assert.equal(restored.object.delete_reason, null);
  assert.equal(restored.object.restored_at, '2026-01-01T00:02:00.000Z');
  assert.equal(restored.object.revision, 2);

  const restoredAgain = applySyncOp(restored.object, buildRestoreOp(restored.object, {
    ...opOpts,
    opId: 'op_restore2',
    hlc: '0000000004000-00000-devA',
  }));
  assert.equal(restoredAgain.applied, false);
  assert.equal(restoredAgain.reason, 'not_deleted');

  const purged = applySyncOp(restored.object, buildPurgeOp(restored.object, {
    ...opOpts,
    opId: 'op_purge',
    hlc: '0000000005000-00000-devA',
  }));
  assert.equal(purged.object.purged_at, opOpts.createdAt);
  assert.equal(purged.object.deleted_by, 'human');
  assert.equal(purged.object.payload.content, undefined);

  const resurrect = applySyncOp(purged.object, buildRestoreOp(purged.object, {
    ...opOpts,
    opId: 'op_resurrect',
    hlc: '0000000006000-00000-devA',
  }));
  assert.equal(resurrect.applied, false);
  assert.equal(resurrect.reason, 'already_purged');
  assert.equal(resurrect.object.deleted_at, opOpts.createdAt);
});

test('notePinnedAtOf reads pinned_at as the single source of truth', () => {
  const pinAt = '2026-02-01T09:00:00.000Z';
  assert.equal(notePinnedAtOf({ pinned_at: pinAt }), pinAt);
  assert.equal(notePinnedAtOf({ pinned_at: pinAt, extra_field: false }), pinAt);
  assert.equal(notePinnedAtOf({ pinned_at: null }), null);
  assert.equal(notePinnedAtOf({ pinned_at: 'not-a-date' }), null);
  assert.equal(notePinnedAtOf({}), null);
  assert.equal(notePinnedAtOf(null), null);
});
