import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTimelineEntries,
  deriveFieldChanges,
  filterTimelineEntries,
  getPathValue,
  type TimelineInput,
} from './activity-timeline';
import { SPEC_URNS, type ActivityLog, type ProcessingRun, type RawEntry, type ShiguangObject, type SyncOp } from './types';

function makeObj(id: string, title: string, dueAt = '2026-12-20T10:00:00.000Z'): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.TODO,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title, status: 'open', due_at: dueAt },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

function makeOp(overrides: Partial<SyncOp>): SyncOp {
  return {
    op_id: 'op_1',
    object_id: 'obj_todo',
    spec_urn: SPEC_URNS.TODO,
    hlc: '0000000001000-00000-devA',
    device_id: 'devA',
    app_id: 'shiguang-web',
    actor_kind: 'human',
    op_type: 'set',
    path: 'payload.due_at',
    merge_hint: 'lww',
    value_json: JSON.stringify('2026-12-25T10:00:00.000Z'),
    created_at: '2026-12-24T10:00:00.000Z',
    ...overrides,
  };
}

test('deriveFieldChanges: reverse-walks ops to reconstruct field-level old→new', () => {
  const objectsById = { obj_todo: makeObj('obj_todo', '车辆保养', '2026-12-25T10:00:00.000Z') };
  const ops = [
    makeOp({ op_id: 'op_new', hlc: '0000000002000-00000-devA', value_json: JSON.stringify('2026-12-25T10:00:00.000Z') }),
    makeOp({ op_id: 'op_old', hlc: '0000000001000-00000-devA', value_json: JSON.stringify('2026-12-20T10:00:00.000Z') }),
  ];
  const changes = deriveFieldChanges(ops, objectsById);
  assert.deepEqual(changes.get('op_new'), [
    { path: 'payload.due_at', old_value: '2026-12-20T10:00:00.000Z', new_value: '2026-12-25T10:00:00.000Z' },
  ]);
  assert.deepEqual(changes.get('op_old'), [
    { path: 'payload.due_at', old_value: undefined, new_value: '2026-12-20T10:00:00.000Z' },
  ]);
});

test('getPathValue: dotted paths and array indexes', () => {
  const root = { payload: { subtasks: [{ text: '第一步' }], status: 'open' }, tags: ['工作'] };
  assert.equal(getPathValue(root, 'payload.status'), 'open');
  assert.equal(getPathValue(root, 'payload.subtasks.0.text'), '第一步');
  assert.equal(getPathValue(root, 'tags'), root.tags);
  assert.equal(getPathValue(root, 'payload.missing'), undefined);
});

test('buildTimelineEntries: cross-store merge sorted desc with summaries and field changes', () => {
  const objectsById = { obj_todo: makeObj('obj_todo', '车辆保养') };
  const raw: RawEntry = {
    raw_id: 'raw_1', modality: 'text', content_text: '明天10点提醒车辆保养', blob_ids: [],
    source_device: 'devA', source_app: 'web', captured_at: '2026-12-24T09:00:00.000Z', hlc: '0000000000500-00000-devA',
  };
  const run: ProcessingRun = {
    run_id: 'run_1', raw_id: 'raw_1', idempotency_key: 'k1', provider: 'builtin',
    model_name: 'glm', prompt_version: 'v1.0', status: 'succeeded',
    outputs: [{ object_id: 'obj_todo', spec_urn: SPEC_URNS.TODO, action: 'updated' }],
    created_at: '2026-12-24T09:01:00.000Z',
  };
  const op = makeOp({});
  const log: ActivityLog = {
    log_id: 'log_1', kind: 'search', created_at: '2026-12-24T09:02:00.000Z',
    actor_kind: 'human', text: 'FTS5', scope: 'search', hit_count: 4,
  };
  const input: TimelineInput = {
    rawEntries: [raw], processingRuns: [run], syncOps: [op], activityLogs: [log], objectsById,
  };
  const entries = buildTimelineEntries(input);
  assert.deepEqual(entries.map((e) => e.kind), ['op', 'search', 'run', 'raw']);
  assert.match(entries[1]!.summary, /检索『FTS5』命中 4 条/);
  assert.match(entries[0]!.summary, /修改 车辆保养 的 payload\.due_at → 2026-12-25T10:00:00\.000Z/);
  assert.deepEqual(entries[0]!.field_changes?.[0]?.new_value, '2026-12-25T10:00:00.000Z');
  assert.match(entries[2]!.summary, /AI 分流（完成） → 车辆保养/);
  assert.match(entries[3]!.summary, /输入『明天10点提醒车辆保养』/);
});

test('buildTimelineEntries: a system ActivityLog (ADR-012 daily sweep) is not rendered as a search', () => {
  const entries = buildTimelineEntries({
    rawEntries: [],
    processingRuns: [],
    syncOps: [],
    activityLogs: [
      {
        log_id: 'log_sweep',
        kind: 'system',
        created_at: '2026-12-25T10:00:00.000Z',
        actor_kind: 'system',
        text: '每日结算：日程已结束，自动归档「周会」',
        scope: 'daily_sweep',
        hit_count: 2,
        spec_urn: SPEC_URNS.EVENT,
        object_ids: ['obj_ev'],
      },
    ],
    objectsById: { obj_ev: makeObj('obj_ev', '周会') },
  });
  assert.equal(entries.length, 1);
  const entry = entries[0]!;
  assert.equal(entry.kind, 'system');
  // 不是检索：无「命中 N 条」、不是『』引用式摘要。
  assert.doesNotMatch(entry.summary, /命中/);
  assert.match(entry.summary, /每日结算：日程已结束/);
  assert.match(entry.summary, /（1 个对象）/);
  assert.equal(entry.details, '系统自动·daily_sweep');
  // 不参与关键词检索（raw_text 不写入）。
  assert.equal(entry.raw_text, undefined);
  assert.deepEqual(entry.object_ids, ['obj_ev']);
});

test('filterTimelineEntries: actor, spec, time range and local keyword', () => {
  const objectsById = { obj_todo: makeObj('obj_todo', '车辆保养') };
  const entries = buildTimelineEntries({
    rawEntries: [{
      raw_id: 'raw_1', modality: 'text', content_text: '车辆保养提醒', blob_ids: [],
      source_device: 'devA', source_app: 'web', captured_at: '2026-12-24T09:00:00.000Z', hlc: 'h1',
    }],
    processingRuns: [],
    syncOps: [makeOp({ actor_kind: 'ai' })],
    activityLogs: [{
      log_id: 'log_1', kind: 'search', created_at: '2026-12-24T09:02:00.000Z',
      actor_kind: 'human', text: 'FTS5', scope: 'search', hit_count: 4,
    }],
    objectsById,
  });
  assert.equal(filterTimelineEntries(entries, { actor: 'ai' }).length, 1);
  assert.equal(filterTimelineEntries(entries, { specUrn: SPEC_URNS.TODO }).length, 1);
  assert.equal(filterTimelineEntries(entries, { keyword: 'fts5' })[0]!.kind, 'search');
  assert.equal(filterTimelineEntries(entries, { keyword: 'due_at' })[0]!.kind, 'op');
  assert.equal(filterTimelineEntries(entries, { range: '7d', now: Date.parse('2026-12-30T00:00:00.000Z') }).length, 3);
  assert.equal(filterTimelineEntries(entries, { range: '7d', now: Date.parse('2027-01-30T00:00:00.000Z') }).length, 0);
});
