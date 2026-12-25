import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import {
  TASK_STATE_FILTERS,
  buildTaskCreatePayload,
  fuzzyMatchTaskTitle,
  isTaskObject,
  matchesTaskPermissionFilter,
  matchesTaskStateFilter,
  normalizeTaskTitle,
  sortTasks,
  taskPermissionCounts,
  taskStateCounts,
  taskStateOfObject,
} from './taskUtils';

function makeTask(
  objectId: string,
  payload: Record<string, unknown>,
  extra: Partial<ShiguangObject> = {}
): ShiguangObject {
  const now = '2026-02-01T08:00:00.000Z';
  return {
    object_id: objectId,
    spec_urn: SPEC_URNS.TASK,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: `任务 ${objectId}`, content: '目标', status: 'queued', ...payload },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: now,
    updated_at: now,
    ...extra,
  };
}

test('TASK_STATE_FILTERS covers all + 5 states in workflow order', () => {
  assert.deepEqual(
    TASK_STATE_FILTERS.map((f) => f.id),
    ['all', 'queued', 'awaiting_approval', 'running', 'completed', 'failed']
  );
});

test('taskStateCounts / taskPermissionCounts count scoped tasks', () => {
  const list = [
    makeTask('1', { status: 'awaiting_approval', permission_scope: 'network' }),
    makeTask('2', { status: 'running', permission_scope: 'exec' }),
    makeTask('3', { status: 'running', permission_scope: 'exec' }),
    makeTask('4', { status: 'queued' }),
  ];
  assert.deepEqual(taskStateCounts(list), {
    all: 4,
    queued: 1,
    awaiting_approval: 1,
    running: 2,
    completed: 0,
    failed: 0,
  });
  assert.deepEqual(taskPermissionCounts(list), {
    all: 4,
    local_read: 0,
    local_write: 0,
    network: 1,
    exec: 2,
  });
});

test('matchesTaskStateFilter / matchesTaskPermissionFilter + isTaskObject', () => {
  const task = makeTask('1', { status: 'failed', permission_scope: 'local_write' });
  const deleted = makeTask('2', {}, { deleted_at: '2026-02-02T00:00:00.000Z' });
  assert.equal(isTaskObject(task), true);
  assert.equal(isTaskObject(deleted), false);
  assert.equal(matchesTaskStateFilter(task, 'all'), true);
  assert.equal(matchesTaskStateFilter(task, 'failed'), true);
  assert.equal(matchesTaskStateFilter(task, 'running'), false);
  assert.equal(matchesTaskPermissionFilter(task, 'all'), true);
  assert.equal(matchesTaskPermissionFilter(task, 'local_write'), true);
  assert.equal(matchesTaskPermissionFilter(task, 'exec'), false);
  assert.equal(taskStateOfObject(makeTask('3', { status: 'bogus' })), 'queued');
});

test('sortTasks prioritizes awaiting_approval then running and leaves input untouched', () => {
  const queued = makeTask('q', { status: 'queued' }, { updated_at: '2026-02-03T00:00:00.000Z' });
  const done = makeTask('d', { status: 'completed' }, { updated_at: '2026-02-04T00:00:00.000Z' });
  const approval = makeTask('a', { status: 'awaiting_approval' }, { updated_at: '2026-02-02T00:00:00.000Z' });
  const running = makeTask('r', { status: 'running' });
  const input = [done, queued, running, approval];
  assert.deepEqual(
    sortTasks(input, 'status').map((o) => o.object_id),
    ['a', 'r', 'q', 'd']
  );
  assert.deepEqual(
    input.map((o) => o.object_id),
    ['d', 'q', 'r', 'a']
  );
  assert.deepEqual(
    sortTasks(input, 'updated').map((o) => o.object_id),
    ['d', 'q', 'a', 'r']
  );
});

test('normalizeTaskTitle / fuzzyMatchTaskTitle ignore punctuation and match partial titles', () => {
  assert.equal(normalizeTaskTitle('「调研 FTS5：中文分词」'), '调研fts5中文分词');
  const a = makeTask('a', { title: '调研 FTS5 中文分词方案' });
  const b = makeTask('b', { title: '整理周四白板' });
  const list = [a, b];
  assert.equal(fuzzyMatchTaskTitle(list, '「调研 FTS5」')?.object_id, 'a');
  assert.equal(fuzzyMatchTaskTitle(list, '白板')?.object_id, 'b');
  assert.equal(fuzzyMatchTaskTitle(list, '该任务'), null);
  assert.equal(fuzzyMatchTaskTitle(list, '完全不相关'), null);
});

test('buildTaskCreatePayload creates a safe queued task with local_read scope', () => {
  const payload = buildTaskCreatePayload('调研 FTS5', '对比三种分词器');
  assert.equal(payload.title, '调研 FTS5');
  assert.equal(payload.content, '对比三种分词器');
  assert.equal(payload.status, 'queued');
  assert.equal(payload.permission_scope, 'local_read');
  assert.deepEqual(payload.artifacts, []);
  assert.deepEqual(payload.logs, []);
  assert.equal(buildTaskCreatePayload('X', '').content, 'X');
});
