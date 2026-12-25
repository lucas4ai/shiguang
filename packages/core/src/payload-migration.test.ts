import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeLegacyBundle, normalizeLegacyObject } from './payload-migration';
import { SPEC_URNS } from './types';
import type { ShiguangObject } from './types';

function legacyObject(
  specUrn: string,
  payload: Record<string, unknown>,
  extra: Partial<ShiguangObject> = {}
): ShiguangObject {
  return {
    object_id: 'obj_legacy',
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...extra,
  };
}

test('normalizeLegacyObject migrates note body_md/note_status/pinned to content/status/pinned_at', () => {
  const legacy = legacyObject(
    SPEC_URNS.NOTE,
    { title: '旧笔记', body_md: '# 正文', note_status: 'writing', pinned: true },
    { field_locks: { 'payload.body_md': { locked_by: 'human', hlc: 'h', updated_at: 't' }, 'payload.pinned': { locked_by: 'human', hlc: 'h', updated_at: 't' } } }
  );
  const result = normalizeLegacyObject(legacy, { now: '2026-03-01T00:00:00.000Z' });
  assert.equal(result.changed, true);
  assert.equal(result.object.schema_version, '1.4.0');
  assert.equal(result.object.payload.content, '# 正文');
  assert.equal(result.object.payload.status, 'writing');
  assert.equal(result.object.payload.pinned_at, '2026-03-01T00:00:00.000Z');
  assert.equal('body_md' in result.object.payload, false);
  assert.equal('note_status' in result.object.payload, false);
  assert.equal('pinned' in result.object.payload, false);
  assert.ok(result.object.field_locks['payload.content']);
  assert.equal('payload.body_md' in result.object.field_locks, false);
  assert.equal('payload.pinned' in result.object.field_locks, false);
  assert.deepEqual(result.relations, []);
});

test('normalizeLegacyObject migrates idea fields and extracts linked_object_ids into relations', () => {
  const legacy = legacyObject(SPEC_URNS.IDEA, {
    title: '旧灵感',
    body: '核心想法',
    maturity: 'growing',
    trigger_context: '白板前',
    source_trigger: '评审会',
    linked_object_ids: ['obj_a', 'obj_b', 'obj_a', ''],
  });
  const result = normalizeLegacyObject(legacy, { now: '2026-03-01T00:00:00.000Z' });
  assert.equal(result.object.schema_version, '1.1.0');
  assert.equal(result.object.payload.content, '核心想法');
  assert.equal(result.object.payload.status, 'growing');
  assert.equal(result.object.payload.trigger_context, '白板前（来源：评审会）');
  assert.equal('body' in result.object.payload, false);
  assert.equal('maturity' in result.object.payload, false);
  assert.equal('source_trigger' in result.object.payload, false);
  assert.equal('linked_object_ids' in result.object.payload, false);
  assert.deepEqual(
    result.relations.map((r) => [r.src_id, r.dst_id, r.kind]),
    [
      ['obj_legacy', 'obj_a', 'related_to'],
      ['obj_legacy', 'obj_b', 'related_to'],
    ]
  );
});

test('normalizeLegacyObject migrates task / clip / bill fields', () => {
  const task = normalizeLegacyObject(
    legacyObject(SPEC_URNS.TASK, { title: '旧任务', goal: '目标', state: 'running' })
  );
  assert.equal(task.object.schema_version, '1.2.0');
  assert.equal(task.object.payload.content, '目标');
  assert.equal(task.object.payload.status, 'running');

  const clip = normalizeLegacyObject(
    legacyObject(SPEC_URNS.CLIP, {
      title: '旧剪藏',
      source_url: 'https://example.com',
      snapshot_md: '快照',
      highlights: ['摘录一'],
      saved_at: '2026-02-01T00:00:00+08:00',
      reading_progress: 0.5,
    })
  );
  assert.equal(clip.object.schema_version, '1.2.0');
  assert.equal(clip.object.payload.content, '快照');
  assert.deepEqual(clip.object.payload.key_points, ['摘录一']);
  assert.equal(clip.object.payload.captured_at, '2026-02-01T00:00:00+08:00');
  assert.equal(clip.object.payload.progress, 0.5);

  const bill = normalizeLegacyObject(
    legacyObject(SPEC_URNS.BILL, { title: '旧账单', amount: 10, next_due_at: '2026-12-31' })
  );
  assert.equal(bill.object.schema_version, '1.1.0');
  assert.equal(bill.object.payload.due_at, '2026-12-31');
  assert.equal('next_due_at' in bill.object.payload, false);
});

test('normalizeLegacyObject leaves already-migrated and unknown-spec objects unchanged', () => {
  const fresh = legacyObject(
    SPEC_URNS.NOTE,
    { title: '新笔记', content: '正文', status: 'draft' },
    { schema_version: '1.4.0' }
  );
  const same = normalizeLegacyObject(fresh);
  assert.equal(same.changed, false);
  assert.equal(same.object, fresh);

  const unknown = legacyObject('urn:community:object:book:2', { title: '书', body_md: '保留' }, { schema_version: '2.0.0' });
  const untouched = normalizeLegacyObject(unknown);
  assert.equal(untouched.changed, false);
  assert.deepEqual(untouched.object.payload, { title: '书', body_md: '保留' });
});

test('normalizeLegacyBundle normalizes objects and merges extracted relations', () => {
  const bundle = {
    objects: [
      legacyObject(SPEC_URNS.IDEA, { title: '灵感', body: '想法', maturity: 'spark', linked_object_ids: ['obj_x'] }),
    ],
    relations: [{ src_id: 'obj_legacy', dst_id: 'obj_x', kind: 'related_to' as const, actor_kind: 'human' as const, created_at: 't' }],
  };
  const normalized = normalizeLegacyBundle(bundle, { now: '2026-03-01T00:00:00.000Z' });
  assert.equal(normalized.objects[0].payload.content, '想法');
  assert.equal(normalized.objects[0].payload.status, 'spark');
  assert.equal(normalized.relations.length, 1);
});
