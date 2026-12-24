import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import { getObjectViewStorageKey, resolveStatus } from '../../design';
import {
  buildObjectContextBlock,
  buildScopeHint,
  buildScopePlaceholder,
  filterTriageItemsByScope,
  formatTriageOutputsNotice,
  getScopeActionHandlers,
  mergeObjectScopedPayload,
  parseLocalObjectCommand,
  registerScopeActionHandler,
  resolveAllowedSpecUrns,
  runScopeActionHandlers,
} from './scopeActions';

function makeObject(specUrn: string, payload: Record<string, unknown>, extra: Partial<ShiguangObject> = {}): ShiguangObject {
  return {
    object_id: 'obj_1',
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: ['已有'],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z',
    ...extra,
  };
}

test('object view storage key follows shiguang_view_<specUrn>', () => {
  assert.equal(
    getObjectViewStorageKey(SPEC_URNS.TODO),
    `shiguang_view_${SPEC_URNS.TODO}`
  );
});

test('status semantics resolve labels and tones across specs', () => {
  assert.deepEqual(resolveStatus(SPEC_URNS.TODO, 'done'), { label: '已完成', tone: 'success' });
  assert.deepEqual(resolveStatus(SPEC_URNS.NOTE, 'writing'), { label: '撰写中', tone: 'info' });
  assert.deepEqual(resolveStatus(SPEC_URNS.TASK, 'failed'), { label: '失败', tone: 'danger' });
  assert.deepEqual(resolveStatus(SPEC_URNS.IDEA, 'spark'), { label: '火花', tone: 'warning' });
});

test('home scope defaults to all specs and honors multi-select', () => {
  assert.equal(resolveAllowedSpecUrns({ kind: 'home' }).length, 7);
  assert.deepEqual(
    resolveAllowedSpecUrns({ kind: 'home' }, [SPEC_URNS.TODO, SPEC_URNS.NOTE]),
    [SPEC_URNS.TODO, SPEC_URNS.NOTE]
  );
  assert.deepEqual(resolveAllowedSpecUrns({ kind: 'type', specUrn: SPEC_URNS.MEDIA }), [SPEC_URNS.MEDIA]);
});

test('scope hints and triage filtering stay inside the locked scope', () => {
  const hint = buildScopeHint({ kind: 'home' }, [SPEC_URNS.TODO]);
  assert.match(hint, /只允许生成或处理以下对象类型：待办/);
  const typeHint = buildScopeHint({ kind: 'type', specUrn: SPEC_URNS.NOTE });
  assert.match(typeHint, /只针对笔记/);
  // 自定义对象走通用 triage 时，spec_urn 必须随作用域注入（ADR-005 定稿 §4.6）。
  assert.match(typeHint, /spec_urn 必须为 "urn:shiguang:object:note:1"/);
  const objHint = buildScopeHint(
    { kind: 'object', specUrn: SPEC_URNS.TODO, objectId: 'obj_1' },
    [],
    makeObject(SPEC_URNS.TODO, { title: '车辆保养' })
  );
  assert.match(objHint, /车辆保养/);
  assert.match(objHint, /禁止新建对象/);

  const filtered = filterTriageItemsByScope(
    [{ spec_urn: SPEC_URNS.TODO }, { spec_urn: SPEC_URNS.NOTE }],
    [SPEC_URNS.TODO]
  );
  assert.deepEqual(filtered, [{ spec_urn: SPEC_URNS.TODO }]);
});

test('object scope hint injects the full target payload as 当前对象完整信息', () => {
  const bill = makeObject(SPEC_URNS.BILL, {
    title: 'OpenAI会员续费',
    amount: 145,
    currency: 'CNY',
    billing_cycle: 'monthly',
    next_due_at: '2026-07-20',
    status: 'unpaid',
    auto_renew: true,
    notes: '团队版，每月 20 号扣款',
  });
  const hint = buildScopeHint(
    { kind: 'object', specUrn: SPEC_URNS.BILL, objectId: 'obj_1' },
    [],
    bill
  );
  // 作用域锁定提示仍然存在。
  assert.match(hint, /【作用域锁定】/);
  assert.match(hint, /禁止新建对象/);
  // 问答契约：要求提问时用 answer 回答，纯问答 items 为空。
  assert.match(hint, /answer/);
  assert.match(hint, /items 返回空数组/);
  // 完整对象上下文：spec_urn + title + 全量 payload 字段。
  assert.match(hint, /【当前对象完整信息】/);
  assert.match(hint, /spec_urn: urn:shiguang:object:bill:1/);
  assert.match(hint, /title: OpenAI会员续费/);
  assert.match(hint, /payload: \{/);
  for (const field of [
    '"amount": 145',
    '"currency": "CNY"',
    '"billing_cycle": "monthly"',
    '"next_due_at": "2026-07-20"',
    '"status": "unpaid"',
    '"auto_renew": true',
    '"notes": "团队版，每月 20 号扣款"',
  ]) {
    assert.ok(hint.includes(field), `hint 应包含字段 ${field}`);
  }
  // 非 object 作用域不注入对象上下文。
  assert.ok(!buildScopeHint({ kind: 'type', specUrn: SPEC_URNS.BILL }, [], bill).includes('【当前对象完整信息】'));
  assert.equal(buildObjectContextBlock(null), '');
});

test('mergeObjectScopedPayload appends text, unions arrays and respects human locks', () => {
  const target = makeObject(SPEC_URNS.TODO, {
    title: '车辆保养',
    status: 'open',
    notes: '原备注',
    subtasks: [{ id: 'sub_1', text: '预约门店', done: false }],
  }, {
    field_locks: { 'payload.status': { locked_by: 'human', hlc: 'h1', updated_at: '2026-01-01' } },
  });
  const merged = mergeObjectScopedPayload(
    target,
    {
      title: '不应覆盖',
      status: 'done',
      notes: '补上保养清单',
      subtasks: [{ id: 'sub_2', text: '带行驶证', done: false }],
    },
    ['车辆', '新标签']
  );
  assert.equal(merged.payload.title, '车辆保养');
  assert.equal(merged.payload.status, 'open');
  assert.equal(merged.payload.notes, '原备注\n\n补上保养清单');
  assert.equal((merged.payload.subtasks as unknown[]).length, 2);
  assert.deepEqual(merged.tags, ['已有', '车辆', '新标签']);
});

test('mergeObjectScopedPayload ignores server-injected todo defaults on existing objects', () => {
  const target = makeObject(SPEC_URNS.TODO, {
    title: '提交周报',
    status: 'done',
    priority: 'high',
    started_at: '2026-12-23T10:00:00+08:00',
    notes: '原备注',
  });
  const merged = mergeObjectScopedPayload(
    target,
    {
      title: '待办',
      status: 'open',
      priority: 'normal',
      started_at: new Date().toISOString(),
      due_at: '2026-12-24T18:00:00+08:00',
      notes: 'AI 补充',
    },
    []
  );
  assert.equal(merged.payload.status, 'done');
  assert.equal(merged.payload.priority, 'high');
  assert.equal(merged.payload.started_at, '2026-12-23T10:00:00+08:00');
  assert.equal(merged.payload.due_at, '2026-12-24T18:00:00+08:00');
  assert.equal(merged.payload.notes, '原备注\n\nAI 补充');
});

test('parseLocalObjectCommand covers status, append note and subtask', () => {
  const todo = makeObject(SPEC_URNS.TODO, { title: '车辆保养', status: 'open', notes: '原备注' });
  assert.deepEqual(parseLocalObjectCommand('标记为已完成', todo), {
    patch: { status: 'done' },
    merge: 'supersede',
  });
  assert.deepEqual(parseLocalObjectCommand('追加备注：周五上午去', todo), {
    patch: { notes: '周五上午去' },
    merge: 'append',
  });
  const subtask = parseLocalObjectCommand('加子任务 带行驶证', todo);
  assert.equal(subtask?.merge, 'append');
  assert.equal((subtask?.patch.subtasks as Array<{ text: string }>)[0].text, '带行驶证');
  assert.equal(parseLocalObjectCommand('随便说句话', todo), null);
});

test('ScopeActionHandler registry dispatches by priority and supports unregister', async () => {
  const scope = { kind: 'object' as const, specUrn: SPEC_URNS.TODO, objectId: 'obj_1' };
  const calls: string[] = [];
  const unregGeneric = registerScopeActionHandler('object:*', () => { calls.push('object:*'); });
  const unregSpecific = registerScopeActionHandler(`object:${SPEC_URNS.TODO}`, async () => {
    calls.push('object:todo');
    return { handled: true, message: 'handled' };
  });
  const handlers = getScopeActionHandlers(scope);
  assert.equal(handlers.length, 2);
  const result = await runScopeActionHandlers({ scope } as never);
  assert.equal(result?.message, 'handled');
  assert.deepEqual(calls, ['object:todo']);
  unregSpecific();
  unregGeneric();
  assert.equal(getScopeActionHandlers(scope).length, 0);
});

test('formatTriageOutputsNotice summarizes created and updated outputs', () => {
  assert.equal(formatTriageOutputsNotice([]), '');
  const notice = formatTriageOutputsNotice([
    { action: 'created', summary: '新建待办「提交周报」' },
    { action: 'updated', summary: '追加到已有对象「车辆保养」' },
  ]);
  assert.equal(
    notice,
    '已完成 AI 处理：新建 1 条（新建待办「提交周报」），更新 1 条（追加到已有对象「车辆保养」）。'
  );
  const many = formatTriageOutputsNotice([
    { action: 'created', summary: 'A' },
    { action: 'created', summary: 'B' },
    { action: 'created', summary: 'C' },
  ]);
  assert.match(many, /新建 3 条（A；B 等 3 项）/);
});

test('buildScopePlaceholder advertises AI capability and reacts to attachments', () => {
  const typeText = buildScopePlaceholder({
    kind: 'type',
    specLabel: '待办',
    lockedLabel: '全部待办',
  });
  assert.match(typeText, /对全部待办说点什么，AI 会规划时间、状态并更新/);
  assert.match(typeText, /把车辆保养改到明天/);

  const typeWithFiles = buildScopePlaceholder({
    kind: 'type',
    specLabel: '视觉',
    lockedLabel: '全部视觉',
    attachmentCount: 2,
  });
  assert.match(typeWithFiles, /2 个附件/);

  const objectText = buildScopePlaceholder({
    kind: 'object',
    specLabel: '待办',
    lockedLabel: '车辆保养',
  });
  assert.match(objectText, /对这条待办说点什么，AI 会帮你追加、修改、规划/);
  assert.match(objectText, /追加备注：先查 SQLite 文档/);

  const objectWithFiles = buildScopePlaceholder({
    kind: 'object',
    specLabel: '笔记',
    lockedLabel: '会议纪要',
    attachmentCount: 1,
  });
  assert.match(objectWithFiles, /加到「会议纪要」/);
});

test('mergeObjectScopedPayload supersedes a null reminder_at on a bill (partial update)', () => {
  const bill = makeObject(SPEC_URNS.BILL, {
    title: 'OpenAI会员续费',
    amount: 145,
    currency: 'CNY',
    billing_cycle: 'monthly',
    next_due_at: '2027-01-20',
    status: 'unpaid',
    reminder_at: null,
  });
  const merged = mergeObjectScopedPayload(bill, {
    reminder_at: '2027-01-20T09:00:00+08:00',
    notes: '到期日 2027-01-20 当天 09:00 提醒续费',
  });
  assert.equal(merged.payload.reminder_at, '2027-01-20T09:00:00+08:00');
  // 未涉及的字段原样保留
  assert.equal(merged.payload.amount, 145);
  assert.equal(merged.payload.next_due_at, '2027-01-20');
  assert.equal(merged.payload.status, 'unpaid');
  // reminder_at / notes 都不在受保护字段或 append 文本字段里：notes 原为空串时直接落地
  assert.equal(merged.payload.notes, '到期日 2027-01-20 当天 09:00 提醒续费');

  // 已有提醒时也能被新值覆盖（非 null → 非 null）
  const second = mergeObjectScopedPayload(
    { ...bill, payload: { ...bill.payload, reminder_at: '2027-01-20T09:00:00+08:00' } },
    { reminder_at: '2027-01-17T09:00:00+08:00' }
  );
  assert.equal(second.payload.reminder_at, '2027-01-17T09:00:00+08:00');
});

test('mergeObjectScopedPayload drops AI null reminder_at (cannot cancel by accident) and honors human locks', () => {
  const bill = makeObject(SPEC_URNS.BILL, {
    title: 'OpenAI会员续费',
    amount: 145,
    next_due_at: '2027-01-20',
    reminder_at: '2027-01-20T09:00:00+08:00',
  });
  // AI 回 null 不会抹掉已有提醒（取消提醒走确定性命令 patchObjectFields）
  const merged = mergeObjectScopedPayload(bill, { reminder_at: null });
  assert.equal(merged.payload.reminder_at, '2027-01-20T09:00:00+08:00');

  const locked = makeObject(
    SPEC_URNS.BILL,
    { title: '房租', amount: 3500, next_due_at: '2027-01-20', reminder_at: null },
    { field_locks: { 'payload.reminder_at': { locked_by: 'human', hlc: 'h1', updated_at: '2026-01-01' } } }
  );
  const kept = mergeObjectScopedPayload(locked, { reminder_at: '2027-01-20T09:00:00+08:00' });
  assert.equal(kept.payload.reminder_at, null);
});
