import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEC_URNS,
  applySyncOp,
  buildIdempotencyKey,
  buildMergedIntoRelation,
  buildRestoreOp,
  buildSearchDoc,
  buildSoftDeleteOp,
  buildTodoStatusPatch,
  getSpec,
  isMergedSource,
  listSpecs,
  compareHLC,
  mergedIntoReason,
  mergedIntoTargetId,
  formatConvertCommandAnswer,
  parseConvertIntent,
  receiveHLC,
  tickHLC,
  validateObjectPayload,
  type ShiguangObject,
  type SyncOp,
} from './index';

function makeTodo(): ShiguangObject {
  return {
    object_id: 'obj_t1',
    spec_urn: SPEC_URNS.TODO,
    schema_version: '1.0.0',
    raw_entry_ids: ['raw_1'],
    tags: ['工作'],
    privacy: { local_only: false, allow_vector: true },
    payload: {
      title: '初始待办',
      status: 'open',
      subtasks: [{ id: 's1', text: '第一步', done: false }],
      future_unknown_field: 'preserve_me',
    },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

test('HLC tick and receive advance causally and sort lexicographically', () => {
  const t1 = tickHLC(null, 'devA', 1000);
  const t2 = tickHLC(t1, 'devA', 900); // Clock skew backwards
  assert.ok(compareHLC(t2, t1) > 0);
  const t3 = receiveHLC(t1, '0000000005000-00002-devB', 'devA', 2000);
  assert.ok(compareHLC(t3, '0000000005000-00002-devB') > 0);
});

test('Human field lock blocks AI overwrites while preserving unknown fields', () => {
  const base = makeTodo();
  const humanOp: SyncOp = {
    op_id: 'op1',
    object_id: base.object_id,
    spec_urn: base.spec_urn,
    hlc: '0000000002000-00000-devA',
    device_id: 'devA',
    app_id: 'web',
    actor_kind: 'human',
    op_type: 'set',
    path: 'payload.title',
    merge_hint: 'lww',
    value_json: JSON.stringify('人工精修标题'),
    created_at: '2026-01-01T00:01:00.000Z',
  };

  const afterHuman = applySyncOp(base, humanOp);
  assert.equal(afterHuman.applied, true);
  assert.equal(afterHuman.object.payload.title, '人工精修标题');
  assert.equal(afterHuman.object.field_locks['payload.title']?.locked_by, 'human');
  assert.equal(afterHuman.object.payload.future_unknown_field, 'preserve_me');

  const aiOp: SyncOp = {
    op_id: 'op2',
    object_id: base.object_id,
    spec_urn: base.spec_urn,
    hlc: '0000000009000-00000-ai',
    device_id: 'ai',
    app_id: 'triage',
    actor_kind: 'ai',
    op_type: 'set',
    path: 'payload.title',
    merge_hint: 'lww',
    value_json: JSON.stringify('AI 试图覆盖'),
    created_at: '2026-01-01T00:02:00.000Z',
  };

  const afterAI = applySyncOp(afterHuman.object, aiOp);
  assert.equal(afterAI.applied, false);
  assert.equal(afterAI.reason, 'blocked_by_human_lock');
  assert.equal(afterAI.object.payload.title, '人工精修标题');
  assert.equal(afterAI.object.payload.future_unknown_field, 'preserve_me');
});

test('Append merge deduplicates tags and preserves existing items', () => {
  const base = makeTodo();
  const tagOp: SyncOp = {
    op_id: 'op_tag',
    object_id: base.object_id,
    spec_urn: base.spec_urn,
    hlc: '0000000003000-00000-devB',
    device_id: 'devB',
    app_id: 'miniapp',
    actor_kind: 'human',
    op_type: 'add',
    path: 'tags',
    merge_hint: 'append',
    value_json: JSON.stringify(['工作', '同步']),
    created_at: '2026-01-01T00:03:00.000Z',
  };
  const res = applySyncOp(base, tagOp);
  assert.deepEqual(res.object.tags, ['工作', '同步']);
});

test('Human full-array set replaces list fields while add ops keep appending', () => {
  const base = makeTodo();
  const toggleOp: SyncOp = {
    op_id: 'op_toggle',
    object_id: base.object_id,
    spec_urn: base.spec_urn,
    hlc: '0000000003100-00000-devB',
    device_id: 'devB',
    app_id: 'web',
    actor_kind: 'human',
    op_type: 'set',
    path: 'payload.subtasks',
    value_json: JSON.stringify([{ id: 's1', text: '第一步', done: true }]),
    created_at: '2026-01-01T00:04:00.000Z',
  };
  const replaced = applySyncOp(base, toggleOp);
  assert.deepEqual(replaced.object.payload.subtasks, [{ id: 's1', text: '第一步', done: true }]);

  const addOp: SyncOp = {
    op_id: 'op_add',
    object_id: base.object_id,
    spec_urn: base.spec_urn,
    hlc: '0000000003200-00000-devB',
    device_id: 'devB',
    app_id: 'ai',
    actor_kind: 'ai',
    op_type: 'add',
    path: 'payload.subtasks',
    value_json: JSON.stringify([{ id: 's2', text: '第二步', done: false }]),
    created_at: '2026-01-01T00:05:00.000Z',
  };
  const appended = applySyncOp(base, addOp);
  assert.equal((appended.object.payload.subtasks as unknown[]).length, 2);
});

test('Soft delete writes tombstone and purge prevents resurrection', () => {
  const base = makeTodo();
  const purgeOp: SyncOp = {
    op_id: 'op_purge',
    object_id: base.object_id,
    spec_urn: base.spec_urn,
    hlc: '0000000004000-00000-devA',
    device_id: 'devA',
    app_id: 'web',
    actor_kind: 'human',
    op_type: 'purge',
    path: '*',
    created_at: '2026-01-01T00:04:00.000Z',
  };
  const purged = applySyncOp(base, purgeOp);
  assert.ok(purged.object.purged_at);

  const resurrectOp: SyncOp = {
    op_id: 'op_res',
    object_id: base.object_id,
    spec_urn: base.spec_urn,
    hlc: '0000000009999-00000-devB',
    device_id: 'devB',
    app_id: 'web',
    actor_kind: 'human',
    op_type: 'set',
    path: 'payload.title',
    value_json: JSON.stringify('不应复活'),
    created_at: '2026-01-01T00:05:00.000Z',
  };
  const after = applySyncOp(purged.object, resurrectOp);
  assert.equal(after.applied, false);
  assert.equal(after.reason, 'already_purged');
});

test('Merge source tombstone cannot be restored; merged_into relation is typed and system-authored', () => {
  const base = makeTodo();
  const deleteOp = buildSoftDeleteOp(base, {
    opId: 'op_merge_del',
    hlc: '0000000006000-00000-devA',
    deviceId: 'devA',
    createdAt: '2026-01-01T00:07:00.000Z',
    actorKind: 'system',
    reason: mergedIntoReason('obj_target'),
  });
  const deleted = applySyncOp(base, deleteOp);
  assert.equal(deleted.applied, true);
  assert.equal(deleted.object.deleted_by, 'system');
  assert.equal(deleted.object.delete_reason, 'merged_into:obj_target');
  assert.equal(mergedIntoTargetId(deleted.object.delete_reason), 'obj_target');
  assert.equal(isMergedSource(deleted.object), true);

  const restoreOp = buildRestoreOp(deleted.object, {
    opId: 'op_merge_restore',
    hlc: '0000000007000-00000-devA',
    deviceId: 'devA',
    createdAt: '2026-01-01T00:08:00.000Z',
  });
  const restored = applySyncOp(deleted.object, restoreOp);
  assert.equal(restored.applied, false);
  assert.equal(restored.reason, 'merged_source_restore_forbidden');
  assert.ok(restored.object.deleted_at);

  const relation = buildMergedIntoRelation(
    'obj_source',
    'obj_target',
    '2026-01-01T00:07:00.000Z'
  );
  assert.deepEqual(relation, {
    src_id: 'obj_source',
    dst_id: 'obj_target',
    kind: 'merged_into',
    actor_kind: 'system',
    created_at: '2026-01-01T00:07:00.000Z',
  });

  // Normal (non-merge) soft delete remains restorable.
  const plainDeleted = applySyncOp(
    base,
    buildSoftDeleteOp(base, {
      opId: 'op_plain_del',
      hlc: '0000000006000-00000-devA',
      deviceId: 'devA',
      createdAt: '2026-01-01T00:07:00.000Z',
    })
  ).object;
  const plainRestored = applySyncOp(
    plainDeleted,
    buildRestoreOp(plainDeleted, {
      opId: 'op_plain_restore',
      hlc: '0000000007000-00000-devA',
      deviceId: 'devA',
      createdAt: '2026-01-01T00:08:00.000Z',
    })
  );
  assert.equal(plainRestored.applied, true);
  assert.equal(plainRestored.object.deleted_at, null);
});

test('Spec validation accepts unknown future specs and builds unified SearchDoc projections', () => {
  const unknownCheck = validateObjectPayload('urn:community:object:recipe:9', { name: '抹茶拿铁' });
  assert.equal(unknownCheck.valid, true);
  assert.equal(unknownCheck.unknownSpec, true);

  const doc = buildSearchDoc(makeTodo());
  assert.equal(doc.title, '初始待办');
  assert.ok(doc.body.includes('第一步'));
  assert.equal(doc.facets.status, 'open');

  assert.equal(
    buildIdempotencyKey('raw_1', 'v1.0', SPEC_URNS.TODO, 'gemini-helium'),
    'raw_1::v1.0::urn:shiguang:object:todo:1::gemini-helium'
  );
});

test('Human tag edits can replace and remove tags while AI additions still union', () => {
  const base = makeTodo();

  const setOp: SyncOp = {
    op_id: 'op_tag_set',
    object_id: base.object_id,
    spec_urn: base.spec_urn,
    hlc: '0000000004000-00000-devB',
    device_id: 'devB',
    app_id: 'web',
    actor_kind: 'human',
    op_type: 'set',
    path: 'tags',
    merge_hint: 'lww',
    value_json: JSON.stringify(['同步内核', '协议文档']),
    created_at: '2026-01-01T00:04:00.000Z',
  };
  const replaced = applySyncOp(base, setOp);
  assert.deepEqual(replaced.object.tags, ['同步内核', '协议文档']);
  assert.equal(replaced.reason, 'set_replaced');

  const removeOp: SyncOp = {
    ...setOp,
    op_id: 'op_tag_remove',
    hlc: '0000000004001-00000-devB',
    op_type: 'remove',
    value_json: JSON.stringify(['工作']),
    created_at: '2026-01-01T00:04:30.000Z',
  };
  const removed = applySyncOp(replaced.object, removeOp);
  assert.deepEqual(removed.object.tags, ['同步内核', '协议文档']);

  const aiAddOp: SyncOp = {
    ...setOp,
    op_id: 'op_tag_ai',
    hlc: '0000000004002-00000-aiworker',
    device_id: 'aiworker',
    actor_kind: 'ai',
    op_type: 'add',
    merge_hint: 'append',
    value_json: JSON.stringify(['AI补全标签']),
    created_at: '2026-01-01T00:05:00.000Z',
  };
  const appended = applySyncOp(removed.object, aiAddOp);
  assert.deepEqual(appended.object.tags, ['同步内核', '协议文档', 'AI补全标签']);
});

test('Workspace field patches touch only the addressed payload key', () => {
  const base = makeTodo();
  const patchOp: SyncOp = {
    op_id: 'op_body',
    object_id: base.object_id,
    spec_urn: base.spec_urn,
    hlc: '0000000005000-00000-devB',
    device_id: 'devB',
    app_id: 'web',
    actor_kind: 'human',
    op_type: 'set',
    path: 'payload.notes',
    merge_hint: 'lww',
    value_json: JSON.stringify('补充备注'),
    created_at: '2026-01-01T00:06:00.000Z',
  };
  const result = applySyncOp(base, patchOp);
  assert.equal(result.object.payload.notes, '补充备注');
  assert.equal(result.object.payload.title, base.payload.title);
  assert.equal(result.object.payload.status, base.payload.status);
  assert.equal(result.object.field_locks['payload.notes']?.locked_by, 'human');
});

test('Todo schema v1.2 adds lifecycle timestamps + recurrence/location while keeping legacy payloads valid', () => {
  const spec = getSpec(SPEC_URNS.TODO);
  assert.equal(spec?.schema_version, '1.2.1');
  assert.ok(spec?.payload_schema.properties.started_at);
  assert.ok(spec?.payload_schema.properties.cancelled_at);
  assert.equal(spec?.merge_rules.started_at, 'lww');
  assert.equal(spec?.merge_rules.cancelled_at, 'lww');
  // v1.2 optional fields (backward compatible)
  assert.ok(spec?.payload_schema.properties.recurrence);
  assert.ok(spec?.payload_schema.properties.location);
  assert.equal(spec?.merge_rules.recurrence, 'lww');
  assert.equal(spec?.merge_rules.location, 'lww');
  assert.ok(spec?.search_index.body_fields.includes('recurrence'));
  assert.ok(spec?.search_index.body_fields.includes('location'));
  assert.ok(spec?.actions.some((action) => action.name === 'start_todo'));
  assert.ok(spec?.actions.some((action) => action.name === 'cancel_todo'));
  assert.ok(spec?.events?.includes('todo.started'));
  assert.ok(spec?.events?.includes('todo.cancelled'));

  // Legacy 1.0.0 payloads missing started_at / cancelled_at remain valid.
  assert.equal(validateObjectPayload(SPEC_URNS.TODO, { title: '旧待办', status: 'open' }).valid, true);
});

test('Todo status transitions write and clear lifecycle timestamps deterministically', () => {
  const now = '2026-02-01T10:00:00.000Z';
  assert.deepEqual(buildTodoStatusPatch({ status: 'open' }, 'in_progress', now), {
    started_at: now,
    completed_at: null,
    cancelled_at: null,
  });
  assert.deepEqual(buildTodoStatusPatch({ status: 'in_progress' }, 'done', now), {
    completed_at: now,
    cancelled_at: null,
  });
  assert.deepEqual(buildTodoStatusPatch({ status: 'done' }, 'cancelled', now), {
    cancelled_at: now,
    completed_at: null,
  });
  assert.deepEqual(
    buildTodoStatusPatch(
      { status: 'cancelled', started_at: now, completed_at: null, cancelled_at: now },
      'open',
      now
    ),
    { started_at: null, completed_at: null, cancelled_at: null }
  );
  assert.deepEqual(buildTodoStatusPatch({ status: 'open' }, 'open', now), {});
});

test('all known specs declare a merge rule for every payload property', () => {
  const specs = listSpecs();
  assert.ok(specs.length >= 6, 'expected built-in specs to be registered');
  for (const spec of specs) {
    const properties = Object.keys(spec.payload_schema.properties ?? {});
    const missing = properties.filter((key) => !(key in spec.merge_rules));
    assert.deepEqual(
      missing,
      [],
      `${spec.spec_urn} is missing merge_rules for: ${missing.join(', ')}`
    );
  }
});

// ---------------------------------------------------------------------------
// D-1：转类型意图解析（parseConvertIntent / formatConvertCommandAnswer）
// 服务端兜底 server/ai/triage.ts 与客户端 parseConvertCommand 的同语义核心。
// ---------------------------------------------------------------------------

test('parseConvertIntent maps spoken convert phrases to spec urns (client parity)', () => {
  assert.deepEqual(parseConvertIntent('把这条账单转成待办'), {
    kind: 'convert',
    targetSpecUrn: SPEC_URNS.TODO,
    targetLabel: '待办',
  });
  assert.deepEqual(parseConvertIntent('把这条转成日程'), {
    kind: 'convert',
    targetSpecUrn: SPEC_URNS.EVENT,
    targetLabel: '日程',
  });
  assert.deepEqual(parseConvertIntent('把这个联系人改成笔记'), {
    kind: 'convert',
    targetSpecUrn: SPEC_URNS.NOTE,
    targetLabel: '笔记',
  });
  assert.deepEqual(parseConvertIntent('转为灵感'), {
    kind: 'convert',
    targetSpecUrn: SPEC_URNS.IDEA,
    targetLabel: '灵感',
  });
  assert.deepEqual(parseConvertIntent('把这个变成任务。'), {
    kind: 'convert',
    targetSpecUrn: SPEC_URNS.TASK,
    targetLabel: '任务',
  });
  // 立项 = 转成任务（客户端 parseConvertCommand 同款短语）。
  assert.deepEqual(parseConvertIntent('这个想法可以立项了，帮我建个任务'), {
    kind: 'convert',
    targetSpecUrn: SPEC_URNS.TASK,
    targetLabel: '任务',
  });
});

test('parseConvertIntent does not fire on ordinary edits / questions / context blocks', () => {
  // 普通修改与提问不命中。
  assert.equal(parseConvertIntent('把优先级改成紧急'), null);
  assert.equal(parseConvertIntent('这个账单金额多少'), null);
  assert.equal(parseConvertIntent('提醒我明天续费'), null);
  // 目标类型不在词表内不命中。
  assert.equal(parseConvertIntent('把这条转成个东西'), null);
  // 用户原文之后的【】注入上下文提到「转类型」不参与判定（调用方先切段）。
  assert.equal(parseConvertIntent('把优先级改成紧急\n\n【默认目标对象】……合并/删除/转类型等……'), null);
  // 空文本安全。
  assert.equal(parseConvertIntent(''), null);
});

test('formatConvertCommandAnswer emits the canonical phrase anchored to the title', () => {
  const intent = parseConvertIntent('把这条待办转成笔记');
  assert.ok(intent);
  const withTitle = formatConvertCommandAnswer(intent!, '交周报');
  assert.match(withTitle, /「交周报」转成笔记/);
  assert.match(withTitle, /请重新发送该指令/);
  // 标题缺失回退「这条」。
  const fallback = formatConvertCommandAnswer(intent!, '');
  assert.match(fallback, /把这条转成笔记/);
});
