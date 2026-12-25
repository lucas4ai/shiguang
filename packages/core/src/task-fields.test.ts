import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, getSpec } from './index';
import {
  appendTaskArtifact,
  appendTaskLog,
  buildTaskLogLine,
  isTaskState,
  normalizeTaskPermissionScope,
  normalizeTaskState,
  resolveTaskStateWord,
  splitTaskLogTimestamp,
  taskArtifactsOf,
  taskLogsOf,
  taskPermissionScopeOf,
  taskStateOf,
} from './task-fields';

test('Task schema v1.2 unifies content/status and keeps requested_by / estimate_minutes', () => {
  const spec = getSpec(SPEC_URNS.TASK);
  assert.equal(spec?.schema_version, '1.2.0');
  assert.deepEqual(spec?.payload_schema.properties.requested_by, {
    type: ['string', 'null'],
    description: '发起人（谁请求执行该任务；v1.1 可选字段）',
  });
  assert.equal((spec?.payload_schema.properties.estimate_minutes as { type: unknown })?.type?.toString(), 'number,null');
  assert.equal((spec?.merge_rules as Record<string, string>).requested_by, 'lww');
  assert.equal((spec?.merge_rules as Record<string, string>).estimate_minutes, 'lww');
  assert.deepEqual(spec?.payload_schema.required, ['title', 'content', 'status']);
  assert.equal(spec?.payload_schema.additionalProperties, true);
  assert.ok(spec?.search_index.body_fields.includes('content'));
  assert.equal(spec?.search_index.body_fields.filter((f) => f === 'content').length, 1);
  assert.equal(spec?.merge_rules.content, 'crdt');
});

test('normalizeTaskState / normalizeTaskPermissionScope reject unknown values safely', () => {
  assert.equal(isTaskState('awaiting_approval'), true);
  assert.equal(isTaskState('unknown'), false);
  assert.equal(normalizeTaskState(undefined), 'queued');
  assert.equal(normalizeTaskState('finished', 'failed'), 'failed');
  assert.equal(normalizeTaskPermissionScope('network'), 'network');
  assert.equal(normalizeTaskPermissionScope('root'), null);
  assert.equal(taskStateOf({ payload: { status: 'running' } }), 'running');
  assert.equal(taskPermissionScopeOf({ payload: { permission_scope: 'exec' } }), 'exec');
});

test('taskArtifactsOf / taskLogsOf tolerate legacy and malformed payloads', () => {
  assert.deepEqual(taskArtifactsOf({ payload: {} }), []);
  assert.deepEqual(taskLogsOf({ payload: { logs: ['ok', 42, '', ' next '] } }), ['ok', ' next ']);
  assert.deepEqual(
    taskArtifactsOf({
      payload: { artifacts: [null, { name: '  ' }, { name: 'plan.md' }, { name: 'out.txt', kind: 'text', blob_id: 'blob:1' }] },
    }),
    [
      { name: 'plan.md', kind: '' },
      { name: 'out.txt', kind: 'text', blob_id: 'blob:1' },
    ]
  );
});

test('appendTaskLog / appendTaskArtifact preserve order and deduplicate', () => {
  assert.deepEqual(appendTaskLog(['01:12 开始'], '01:13 授权'), ['01:12 开始', '01:13 授权']);
  assert.deepEqual(appendTaskLog('legacy', '  '), []);
  const a = { name: 'a.md', kind: 'markdown' };
  assert.deepEqual(appendTaskArtifact([a], a), [a]);
  assert.deepEqual(appendTaskArtifact([a], { name: 'b.md', kind: 'markdown' }), [a, { name: 'b.md', kind: 'markdown' }]);
});

test('task artifacts carry the produced object_id (A2 task runtime) through read/append', () => {
  const produced = { name: '新建笔记「郭飞相关日程」', kind: 'urn:shiguang:object:note:1', object_id: 'obj_note_1' };
  const withObject = appendTaskArtifact([], produced);
  assert.deepEqual(withObject, [produced]);
  // 同形状（含 object_id）去重
  assert.deepEqual(appendTaskArtifact(withObject, produced), [produced]);
  // 读回时 object_id 被保留，非法值被丢弃
  const read = taskArtifactsOf({
    payload: {
      artifacts: [produced, { name: 'bad', kind: 'x', object_id: 123 }, { name: 'blob', kind: 'image', blob_id: 'blob_1' }],
    },
  });
  assert.equal(read.length, 3);
  assert.equal(read[0]!.object_id, 'obj_note_1');
  assert.equal('object_id' in read[1]!, false);
  assert.equal(read[2]!.blob_id, 'blob_1');
  assert.equal('object_id' in read[2]!, false);
});

test('buildTaskLogLine / splitTaskLogTimestamp handle the timeline format', () => {
  const line = buildTaskLogLine('人工已授权执行权限', new Date(2026, 1, 1, 9, 5));
  assert.equal(line, '09:05 人工已授权执行权限');
  assert.deepEqual(splitTaskLogTimestamp(line), {
    timestamp: '09:05',
    message: '人工已授权执行权限',
  });
  assert.deepEqual(splitTaskLogTimestamp('2026-02-01 09:05:11 完成'), {
    timestamp: '2026-02-01 09:05:11',
    message: '完成',
  });
  assert.deepEqual(splitTaskLogTimestamp('无时间戳的日志'), {
    timestamp: null,
    message: '无时间戳的日志',
  });
});

test('resolveTaskStateWord understands Chinese labels and raw enum values', () => {
  assert.equal(resolveTaskStateWord('running'), 'running');
  assert.equal(resolveTaskStateWord('执行中'), 'running');
  assert.equal(resolveTaskStateWord('完成'), 'completed');
  assert.equal(resolveTaskStateWord('已完成'), 'completed');
  assert.equal(resolveTaskStateWord('失败'), 'failed');
  assert.equal(resolveTaskStateWord('待授权'), 'awaiting_approval');
  assert.equal(resolveTaskStateWord('排队中'), 'queued');
  assert.equal(resolveTaskStateWord('随便什么'), null);
});
