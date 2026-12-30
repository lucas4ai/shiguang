import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, applySyncOp, type ShiguangObject } from '@shiguang/core';
import { getObjectViewStorageKey, resolveStatus } from '../../design';
import {
  appendCandidateBlock,
  buildMergeTargetOps,
  buildObjectContextBlock,
  buildScopeHint,
  buildScopePlaceholder,
  filterTriageItemsByScope,
  formatTriageOutputLines,
  formatTriageOutputsNotice,
  parseTriageMessageLines,
  getScopeActionHandlers,
  mergeObjectScopedPayload,
  findObjectsByTitle,
  mergeObjectPayloads,
  parseConvertCommand,
  parseDeleteObjectCommand,
  parseLocalObjectCommand,
  parseMergeCommand,
  registerScopeActionHandler,
  resolveAllowedSpecUrns,
  resolveScopeTarget,
  runScopeActionHandlers,
} from './scopeActions';
import { CANDIDATE_BLOCK_HEADER } from '../../utils/candidateObjects';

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
  assert.deepEqual(resolveStatus(SPEC_URNS.EVENT, 'scheduled'), { label: '已安排', tone: 'info' });
  assert.deepEqual(resolveStatus(SPEC_URNS.EVENT, 'done'), { label: '已完成', tone: 'success' });
  assert.deepEqual(resolveStatus(SPEC_URNS.CONTACT, 'active'), { label: '活跃', tone: 'success' });
  assert.deepEqual(resolveStatus(SPEC_URNS.CONTACT, 'archived'), { label: '已归档', tone: 'muted' });
});

test('home scope defaults to all specs and honors multi-select', () => {
  assert.equal(resolveAllowedSpecUrns({ kind: 'home' }).length, 9);
  assert.deepEqual(
    resolveAllowedSpecUrns({ kind: 'home' }, [SPEC_URNS.TODO, SPEC_URNS.NOTE]),
    [SPEC_URNS.TODO, SPEC_URNS.NOTE]
  );
  assert.deepEqual(resolveAllowedSpecUrns({ kind: 'type', specUrn: SPEC_URNS.MEDIA }), [SPEC_URNS.MEDIA]);
  // object scope = 默认目标 + 允许跨对象：允许范围放开为全部已注册 spec。
  assert.equal(
    resolveAllowedSpecUrns({ kind: 'object', specUrn: SPEC_URNS.BILL, objectId: 'obj_1' }).length,
    9
  );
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
  assert.match(objHint, /可以跨对象处理/);
  assert.match(objHint, /不要重复创建已有对象/);
  assert.ok(!objHint.includes('作用域锁定'));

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
    due_at: '2026-07-20',
    status: 'unpaid',
    auto_renew: true,
    notes: '团队版，每月 20 号扣款',
  });
  const hint = buildScopeHint(
    { kind: 'object', specUrn: SPEC_URNS.BILL, objectId: 'obj_1' },
    [],
    bill
  );
  // 默认目标对象提示仍然存在。
  assert.match(hint, /【默认目标对象】/);
  assert.match(hint, /可以跨对象处理/);
  assert.match(hint, /只更新\/新建用户确实提到的对象/);
  assert.ok(!hint.includes('作用域锁定'));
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
    '"due_at": "2026-07-20"',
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

test('scope hint appends the 候选对象 block after the scope lock hint (ADR-006 P0)', () => {
  const block = CANDIDATE_BLOCK_HEADER + '\n- [obj_9] 联系人：郭飞';
  const hint = buildScopeHint({ kind: 'home' }, [], null, block);
  // 块拼在 scope 锁定提示之后。
  const lockIndex = hint.indexOf('【范围选择：全部】');
  const blockIndex = hint.indexOf('【候选对象】');
  assert.ok(lockIndex >= 0);
  assert.ok(blockIndex > lockIndex);
  assert.ok(hint.includes('- [obj_9] 联系人：郭飞'));

  const typeHint = buildScopeHint({ kind: 'type', specUrn: SPEC_URNS.EVENT }, [], null, block);
  assert.ok(typeHint.indexOf('【候选对象】') > typeHint.indexOf('【默认范围】'));

  // 空块 / 省略参数与既有调用逐字节一致。
  const plain = buildScopeHint({ kind: 'home' }, [], null);
  assert.equal(buildScopeHint({ kind: 'home' }, [], null, ''), plain);
  assert.equal(appendCandidateBlock(plain, ''), plain);
  assert.equal(appendCandidateBlock(plain, undefined), plain);
  assert.equal(appendCandidateBlock(plain, block), `${plain}\n${block}`);
});

test('switched scope changes buildScopeHint accordingly (default target vs switched object / type / home)', () => {
  const billA = makeObject(SPEC_URNS.BILL, { title: '房租', amount: 3200 }, { object_id: 'obj_a' });
  const billB = makeObject(
    SPEC_URNS.BILL,
    { title: 'OpenAI会员续费', amount: 145 },
    { object_id: 'obj_b' }
  );
  // 切到另一条同类对象：提示以切换后的 target 为准（不是原详情对象）。
  const switched = buildScopeHint(
    { kind: 'object', specUrn: SPEC_URNS.BILL, objectId: 'obj_b' },
    [],
    billB
  );
  assert.match(switched, /【默认目标对象】/);
  assert.match(switched, /OpenAI会员续费/);
  assert.ok(switched.includes('"amount": 145'));
  assert.ok(!switched.includes('房租'));
  assert.ok(!switched.includes('作用域锁定'));
  // 默认对象（原详情页）：仍是原对象自己的上下文，不受切换后的提示影响。
  const original = buildScopeHint(
    { kind: 'object', specUrn: SPEC_URNS.BILL, objectId: 'obj_a' },
    [],
    billA
  );
  assert.match(original, /房租/);
  assert.ok(original.includes('"amount": 3200'));
  assert.ok(!original.includes('OpenAI会员续费'));

  // 切到「全部对象 / 自由输入」：不再锁对象、不再注入对象上下文。
  const homeHint = buildScopeHint({ kind: 'home' }, [], billB);
  assert.match(homeHint, /【范围选择：全部】/);
  assert.ok(!homeHint.includes('【当前对象完整信息】'));

  // 切到其他类型：按该类型注入默认范围，而不是原对象。
  const eventHint = buildScopeHint({ kind: 'type', specUrn: SPEC_URNS.EVENT }, [], null);
  assert.match(eventHint, /【默认范围】/);
  assert.match(eventHint, /日程/);
  assert.ok(!eventHint.includes('【当前对象完整信息】'));
});

test('resolveScopeTarget follows scope.objectId before the page fallback object', () => {
  const billA = makeObject(SPEC_URNS.BILL, { title: '房租' }, { object_id: 'obj_a' });
  const billB = makeObject(SPEC_URNS.BILL, { title: '会员' }, { object_id: 'obj_b' });
  const map = { obj_a: billA, obj_b: billB };
  // 切换后的 objectId 优先于当前详情对象。
  assert.equal(
    resolveScopeTarget({ kind: 'object', specUrn: SPEC_URNS.BILL, objectId: 'obj_b' }, map, billA),
    billB
  );
  // 未带 objectId 时回退到当前详情对象。
  assert.equal(
    resolveScopeTarget({ kind: 'object', specUrn: SPEC_URNS.BILL }, map, billA),
    billA
  );
  // 未知 objectId 也回退，不会返回 undefined。
  assert.equal(
    resolveScopeTarget({ kind: 'object', specUrn: SPEC_URNS.BILL, objectId: 'missing' }, map, billA),
    billA
  );
  // 非 object 作用域不解析 target（type / home 允许新建 / 分流）。
  assert.equal(resolveScopeTarget({ kind: 'type', specUrn: SPEC_URNS.BILL }, map, billA), null);
  assert.equal(resolveScopeTarget({ kind: 'home' }, map, billA), null);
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

test('parseTriageMessageLines extracts per-object lines from scope-command messages', () => {
  const parsed = parseTriageMessageLines(
    '已删除「重复账单A」（写入软删除墓碑，可在「全部对象 → 已删除」恢复）。'
  );
  assert.equal(parsed.lines.length, 1);
  assert.equal(parsed.lines[0]!.action, 'deleted');
  assert.equal(parsed.lines[0]!.text, '重复账单A');
  assert.ok(parsed.remainingMessage.includes('写入软删除墓碑'));
  assert.ok(!parsed.remainingMessage.includes('重复账单A）'));

  const none = parseTriageMessageLines('识别到删除意图，但当前环境不支持删除写入。');
  assert.equal(none.lines.length, 0);

  // 合并 → 更新(目标) + 删除(来源) 两组。
  const merged = parseTriageMessageLines(
    '已把「账单A」、「账单B」合并到「账单A」：字段取并集、备注追加，原对象已移入已删除（可恢复）。'
  );
  assert.deepEqual(
    merged.lines.map((l) => [l.action, l.text]),
    [
      ['updated', '账单A'],
      ['deleted', '账单B'],
    ]
  );
  assert.ok(merged.remainingMessage.includes('字段取并集'));

  // 转类型 → 新增(目标类型) + 删除(原对象)。
  const converted = parseTriageMessageLines('已把「想法X」转为任务，原对象已移入已删除（可恢复）。');
  assert.deepEqual(
    converted.lines.map((l) => [l.action, l.specLabel]),
    [
      ['created', '任务'],
      ['deleted', '对象'],
    ]
  );
  assert.equal(converted.lines[0]!.text, '想法X');
});

test('formatTriageOutputLines: one line per object with per-spec key fields and ≤60 chars', () => {
  const todo = makeObject(
    SPEC_URNS.TODO,
    {
      title: '提交周报',
      status: 'open',
      priority: 'urgent',
      due_at: '2026-12-28',
    },
    { object_id: 'obj_todo_1' }
  );
  const contact = makeObject(
    SPEC_URNS.CONTACT,
    { title: '张三', birthday: '1990-03-05', phone: '13800001111', category: '大学同学' },
    { object_id: 'obj_contact_1' }
  );
  const bill = makeObject(
    SPEC_URNS.BILL,
    { title: 'OpenAI会员续费', amount: 145, currency: 'CNY', due_at: '2027-01-20' },
    { object_id: 'obj_bill_1' }
  );
  const lines = formatTriageOutputLines([
    { action: 'created', spec_urn: SPEC_URNS.TODO, object_id: todo.object_id, object: todo },
    { action: 'updated', spec_urn: SPEC_URNS.CONTACT, object_id: contact.object_id, object: contact },
    { action: 'created', spec_urn: SPEC_URNS.BILL, object_id: bill.object_id, object: bill },
    { action: 'deleted', spec_urn: SPEC_URNS.TODO, object_id: 'obj_dup', title: '重复待办' },
  ]);
  assert.equal(lines.length, 4);
  assert.equal(lines[0]!.action, 'created');
  assert.equal(lines[0]!.specLabel, '待办');
  assert.equal(lines[3]!.action, 'deleted');
  assert.equal(lines[3]!.specLabel, '待办');
  assert.equal(lines[3]!.text, '重复待办');
  assert.equal(lines[0]!.objectId, 'obj_todo_1');
  assert.match(lines[0]!.text, /提交周报/);
  assert.match(lines[0]!.text, /截止 12-28 周一/);
  assert.match(lines[0]!.text, /高优先级/);

  assert.equal(lines[1]!.action, 'updated');
  assert.equal(lines[1]!.specLabel, '联系人');
  assert.match(lines[1]!.text, /张三/);
  assert.match(lines[1]!.text, /生日 03-05/);
  assert.match(lines[1]!.text, /电话 13800001111/);
  assert.match(lines[1]!.text, /大学同学/);

  assert.equal(lines[2]!.specLabel, '账单');
  assert.match(lines[2]!.text, /OpenAI会员续费/);
  assert.match(lines[2]!.text, /145 CNY/);
  assert.match(lines[2]!.text, /到期 01-20 周三/);

  // 单对象也走同格式（一行）。
  const single = formatTriageOutputLines([
    {
      action: 'created',
      spec_urn: SPEC_URNS.NOTE,
      object_id: 'obj_note_1',
      object: makeObject(SPEC_URNS.NOTE, { title: '会议纪要', summary: '周会讨论' }, { object_id: 'obj_note_1' }),
    },
  ]);
  assert.equal(single.length, 1);
  assert.equal(single[0]!.specLabel, '笔记');
  assert.equal(single[0]!.text, '会议纪要（周会讨论）');
  assert.equal(single[0]!.objectId, 'obj_note_1');

  // 超长多字段摘要整行截断到 ≤60 字。
  const longContact = makeObject(
    SPEC_URNS.CONTACT,
    {
      title: '超长标题'.repeat(10),
      phone: '1380000000013800000000',
      category: '很长很长的关系分类描述'.repeat(3),
      birthday: '1990-03-05',
    },
    { object_id: 'obj_long_contact' }
  );
  const capped = formatTriageOutputLines([
    { action: 'created', spec_urn: SPEC_URNS.CONTACT, object: longContact },
  ]);
  assert.ok(capped[0]!.text.length <= 60, `单行摘要应 ≤60 字，实际 ${capped[0]!.text.length}`);
  assert.ok(capped[0]!.text.endsWith('…'));
  assert.equal(capped[0]!.objectId, 'obj_long_contact');
  assert.deepEqual(formatTriageOutputLines([]), []);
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

test('buildScopePlaceholder mobile returns short copy (≤20 chars)', () => {
  const shortType = buildScopePlaceholder({
    kind: 'type',
    specLabel: '日程',
    lockedLabel: '全部日程',
    mobile: true,
  });
  assert.equal(shortType, '说点什么，AI 帮你处理');
  assert.ok(shortType.length <= 20);
  const shortObject = buildScopePlaceholder({
    kind: 'object',
    specLabel: '待办',
    lockedLabel: '车辆保养',
    mobile: true,
  });
  assert.ok(shortObject.length <= 20);
  const withFiles = buildScopePlaceholder({
    kind: 'type',
    specLabel: '视觉',
    lockedLabel: '全部视觉',
    attachmentCount: 2,
    mobile: true,
  });
  assert.ok(withFiles.length <= 20 && withFiles.includes('2 个附件'));
});

test('mergeObjectScopedPayload supersedes a null reminder_at on a bill (partial update)', () => {
  const bill = makeObject(SPEC_URNS.BILL, {
    title: 'OpenAI会员续费',
    amount: 145,
    currency: 'CNY',
    billing_cycle: 'monthly',
    due_at: '2027-01-20',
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
  assert.equal(merged.payload.due_at, '2027-01-20');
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

test('mergeObjectScopedPayload: 显式 null 清空可空字段（reminder_at 置空），required / human-locked 忽略', () => {
  const bill = makeObject(SPEC_URNS.BILL, {
    title: 'OpenAI会员续费',
    amount: 145,
    currency: 'CNY',
    billing_cycle: 'yearly',
    due_at: '2027-12-25',
    status: 'unpaid',
    auto_renew: true,
    reminder_at: '2027-12-25T09:00:00+08:00',
    notes: '团队版',
  });
  // AI 显式给 null = 清空该可空字段（「到期不再续费 → reminder_at 置空」）。
  const cleared = mergeObjectScopedPayload(bill, {
    auto_renew: false,
    reminder_at: null,
  });
  assert.equal(cleared.payload.reminder_at, null);
  assert.equal(cleared.payload.auto_renew, false);
  // 未涉及的字段原样保留。
  assert.equal(cleared.payload.amount, 145);
  assert.equal(cleared.payload.billing_cycle, 'yearly');
  assert.equal(cleared.payload.notes, '团队版');

  // bill.amount 是 required：null 被忽略，不得清空。
  const reqBill = mergeObjectScopedPayload(bill, { amount: null, title: null });
  assert.equal(reqBill.payload.amount, 145);
  assert.equal(reqBill.payload.title, 'OpenAI会员续费');

  // todo.title / todo.status 也是 required：null 被忽略。
  const todo = makeObject(SPEC_URNS.TODO, { title: '提交周报', status: 'open', notes: '原备注' });
  const reqTodo = mergeObjectScopedPayload(todo, { title: null, status: null, notes: null });
  assert.equal(reqTodo.payload.title, '提交周报');
  assert.equal(reqTodo.payload.status, 'open');
  // notes 对 todo 非 required 且未锁：null 清空生效。
  assert.equal(reqTodo.payload.notes, null);

  // human-locked 字段：null 被忽略。
  const locked = makeObject(
    SPEC_URNS.BILL,
    {
      title: '房租',
      amount: 3500,
      due_at: '2027-01-20',
      reminder_at: '2027-01-20T09:00:00+08:00',
    },
    {
      field_locks: {
        'payload.reminder_at': { locked_by: 'human', hlc: 'h1', updated_at: '2026-01-01' },
      },
    }
  );
  const lockedKept = mergeObjectScopedPayload(locked, { reminder_at: null });
  assert.equal(lockedKept.payload.reminder_at, '2027-01-20T09:00:00+08:00');

  // 非 null 值的写入也依然受 human lock 保护。
  const lockedWrite = mergeObjectScopedPayload(locked, { reminder_at: '2027-01-25T09:00:00+08:00' });
  assert.equal(lockedWrite.payload.reminder_at, '2027-01-20T09:00:00+08:00');

  // existing 已为 null：null 保持 no-op，不报错不新增字段。
  const noReminder = mergeObjectScopedPayload(
    { ...bill, payload: { ...bill.payload, reminder_at: null } },
    { reminder_at: null }
  );
  assert.equal(noReminder.payload.reminder_at, null);

  // 未知 spec：保守跳过 null 清空。
  const custom = makeObject('urn:shiguang:object:recipe:9', {
    title: '自定义',
    reminder_at: '2027-01-20T09:00:00+08:00',
  });
  const unknown = mergeObjectScopedPayload(custom, { reminder_at: null });
  assert.equal(unknown.payload.reminder_at, '2027-01-20T09:00:00+08:00');
});


test('parseLocalObjectCommand: 设成/改成/取消这个待办/标题改名/账单追加备注', () => {
  const todo = makeObject(SPEC_URNS.TODO, { title: '提交周报', status: 'open', priority: 'normal', notes: '' });
  assert.deepEqual(parseLocalObjectCommand('设成进行中', todo), {
    patch: { status: 'in_progress' },
    merge: 'supersede',
  });
  assert.deepEqual(parseLocalObjectCommand('取消这个待办', todo), {
    patch: { status: 'cancelled' },
    merge: 'supersede',
  });
  assert.deepEqual(parseLocalObjectCommand('把标题改成 周报终稿', todo), {
    patch: { title: '周报终稿' },
    merge: 'supersede',
  });
  const bill = makeObject(SPEC_URNS.BILL, { title: '房租', amount: 3200, notes: '原备注' });
  const append = parseLocalObjectCommand('追加备注：发票号 INV-9', bill);
  assert.equal(append?.merge, 'append');
  assert.deepEqual(append?.patch, { notes: '发票号 INV-9' });
  assert.deepEqual(parseLocalObjectCommand('改成已付', bill), {
    patch: { status: 'paid' },
    merge: 'supersede',
  });
});

test('mergeObjectScopedPayload: 追加文本不会重复已包含的原文', () => {
  const bill = makeObject(SPEC_URNS.BILL, { title: '房租', amount: 3200, notes: '团队版，5 人席位' });
  const merged = mergeObjectScopedPayload(bill, { notes: '团队版，5 人席位；发票号 INV-1' });
  assert.equal(merged.payload.notes, '团队版，5 人席位；发票号 INV-1');
  const mergedAgain = mergeObjectScopedPayload(bill, { notes: '发票号 INV-1' });
  assert.equal(mergedAgain.payload.notes, '团队版，5 人席位\n\n发票号 INV-1');
});

test('parseMergeCommand covers 合并到 / 重复合并 / 两句合并 / 去重', () => {
  assert.deepEqual(parseMergeCommand('把这条合并到「OpenAI会员续费」'), {
    kind: 'merge',
    useCurrent: true,
    targetTitle: 'OpenAI会员续费',
  });
  assert.deepEqual(parseMergeCommand('合并重复的账单'), {
    kind: 'merge',
    duplicatesHint: '账单',
    deleteDuplicates: false,
  });
  const pair = parseMergeCommand('把「OpenAI会员续费」和「OpenAI 会员续费」合并成一条');
  assert.equal(pair?.kind, 'merge');
  assert.equal(pair?.targetTitle, 'OpenAI会员续费');
  assert.equal(pair?.sourceTitle, 'OpenAI 会员续费');
  const loose = parseMergeCommand('我有两条一样的 OpenAI 会员续费账单，帮我删掉重复的那条');
  assert.equal(loose?.kind, 'merge');
  assert.equal(loose?.deleteDuplicates, true);
  assert.equal(parseMergeCommand('提醒我明天续费'), null);
  assert.equal(parseMergeCommand('取消提醒'), null);
});

test('parseDeleteObjectCommand only matches explicit delete verbs', () => {
  assert.deepEqual(parseDeleteObjectCommand('删除这个账单'), { kind: 'delete', useCurrent: true });
  assert.deepEqual(parseDeleteObjectCommand('删除「房租」这条账单'), { kind: 'delete', title: '房租' });
  assert.deepEqual(parseDeleteObjectCommand('删掉「提交周报」这个待办'), { kind: 'delete', title: '提交周报' });
  assert.equal(parseDeleteObjectCommand('删掉重复的 OpenAI 账单'), null);
  assert.equal(parseDeleteObjectCommand('取消提醒'), null);
});

test('parseConvertCommand maps spoken type words to spec urns', () => {
  assert.deepEqual(parseConvertCommand('把这条账单转成待办'), {
    kind: 'convert',
    targetSpecUrn: SPEC_URNS.TODO,
  });
  assert.deepEqual(parseConvertCommand('这个想法可以立项了，帮我建个任务'), {
    kind: 'convert',
    targetSpecUrn: SPEC_URNS.TASK,
  });
  assert.deepEqual(parseConvertCommand('把这条转成日程'), {
    kind: 'convert',
    targetSpecUrn: SPEC_URNS.EVENT,
  });
  assert.deepEqual(parseConvertCommand('把这条记录转成联系人'), {
    kind: 'convert',
    targetSpecUrn: SPEC_URNS.CONTACT,
  });
  assert.deepEqual(parseConvertCommand('把这条事件转成待办'), {
    kind: 'convert',
    targetSpecUrn: SPEC_URNS.TODO,
  });
  assert.deepEqual(parseConvertCommand('把这个联系人改成笔记'), {
    kind: 'convert',
    targetSpecUrn: SPEC_URNS.NOTE,
  });
  assert.equal(parseConvertCommand('这个账单金额多少'), null);
});

test('mergeObjectPayloads: union arrays/tags, append text, keep target scalars unless empty', () => {
  const target = makeObject(SPEC_URNS.TODO, {
    title: '预约牙医',
    status: 'open',
    priority: 'normal',
    notes: '周一上午诊所',
    subtasks: [{ id: 's1', text: '带医保卡', done: false }],
  }, { tags: ['工作'] });
  const source = makeObject(SPEC_URNS.TODO, {
    title: '预约牙医',
    status: 'open',
    priority: 'high',
    notes: '记得带医保卡号',
    subtasks: [{ id: 's1', text: '带医保卡', done: false }, { id: 's2', text: '提前十分钟到', done: false }],
    location: '口腔医院',
  }, { tags: ['生活'] });
  const merged = mergeObjectPayloads(target, source);
  assert.equal(merged.payload.title, '预约牙医');
  assert.equal(merged.payload.priority, 'normal');
  assert.equal(merged.payload.location, '口腔医院');
  assert.equal(merged.payload.notes, '周一上午诊所\n\n记得带医保卡号');
  assert.equal((merged.payload.subtasks as unknown[]).length, 2);
  assert.deepEqual(merged.tags.sort(), ['工作', '生活'].sort());
  assert.ok(merged.changedFields.includes('notes'));
  assert.ok(!merged.changedFields.includes('title'));
  // 标量冲突显式记录：目标胜出但不再静默丢弃源值
  assert.deepEqual(merged.conflicts, [{ field: 'priority', target: 'normal', source: 'high' }]);
});

test('mergeObjectPayloads reports scalar conflicts and keeps identity fields un-appended', () => {
  const target = makeObject(
    SPEC_URNS.BILL,
    {
      title: 'OpenAI会员续费',
      amount: 145,
      currency: 'CNY',
      billing_cycle: 'monthly',
      due_at: '2027-01-20',
      status: 'unpaid',
      account: 'a@corp.com',
      category: '订阅',
      notes: 'A',
    },
    { object_id: 'obj_t', tags: ['订阅'] }
  );
  const source = makeObject(
    SPEC_URNS.BILL,
    {
      title: 'OpenAI 会员续费',
      amount: 168,
      currency: 'CNY',
      billing_cycle: 'yearly',
      due_at: '2027-07-20',
      status: 'unpaid',
      account: 'b@corp.com',
      category: '工具',
      notes: 'B',
    },
    { object_id: 'obj_s', tags: ['AI'] }
  );
  const merged = mergeObjectPayloads(target, source);
  assert.equal(merged.payload.amount, 145);
  assert.equal(merged.payload.due_at, '2027-01-20');
  // account / category / source_url 是身份型字段，不得被换行拼接
  assert.equal(merged.payload.account, 'a@corp.com');
  assert.equal(merged.payload.category, '订阅');
  assert.equal(merged.payload.notes, 'A\n\nB');
  assert.deepEqual(
    merged.conflicts.map((c) => c.field).sort(),
    ['account', 'amount', 'billing_cycle', 'category', 'due_at'].sort()
  );
  assert.deepEqual(
    merged.conflicts.find((c) => c.field === 'amount'),
    { field: 'amount', target: 145, source: 168 }
  );
  // title 不作为冲突上报（同名/近似同名合并是常态）
  assert.ok(!merged.conflicts.some((c) => c.field === 'title'));
});

test('buildMergeTargetOps uses system ops so merge adds no human locks and preserves existing locks', () => {
  const target = makeObject(
    SPEC_URNS.TODO,
    { title: '预约牙医', status: 'open', priority: 'normal', notes: '周一上午诊所', location: '' },
    {
      object_id: 'obj_t',
      tags: ['工作'],
      raw_entry_ids: ['raw_t'],
      field_locks: {
        'payload.status': {
          locked_by: 'human',
          hlc: '0000000000500-00000-devA',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
      },
    }
  );
  const source = makeObject(
    SPEC_URNS.TODO,
    {
      title: '预约牙医',
      status: 'in_progress',
      priority: 'high',
      notes: '记得带医保卡',
      location: '口腔医院',
    },
    { object_id: 'obj_s', tags: ['生活'], raw_entry_ids: ['raw_s'] }
  );
  const merged = mergeObjectPayloads(target, source);
  let hlcSeq = 0;
  let opSeq = 0;
  const ops = buildMergeTargetOps(target, source, merged, {
    deviceId: 'devA',
    createdAt: '2026-01-02T00:00:00.000Z',
    nextHlc: () => `000000000900${hlcSeq++}-00000-devA`,
    nextOpId: () => `op_merge_${opSeq++}`,
  });
  // 目标已有人工锁字段不被合并覆盖
  assert.ok(!ops.some((op) => op.path === 'payload.status'));
  assert.ok(ops.length > 0);
  assert.ok(ops.every((op) => op.actor_kind === 'system'));
  let updated = target;
  for (const op of ops) {
    const result = applySyncOp(updated, op);
    assert.equal(result.applied, true, op.path);
    updated = result.object;
  }
  // 合并后 field_locks 与合并前完全一致：无新增 human 锁，既有锁保留
  assert.deepEqual(updated.field_locks, target.field_locks);
  assert.equal(updated.field_locks['payload.status']?.locked_by, 'human');
  assert.equal(updated.field_locks['payload.notes'], undefined);
  assert.equal(updated.payload.status, 'open');
  assert.equal(updated.payload.notes, '周一上午诊所\n\n记得带医保卡');
  assert.equal(updated.payload.location, '口腔医院');
  assert.deepEqual(updated.tags, ['工作', '生活']);
  assert.deepEqual(updated.raw_entry_ids, ['raw_t', 'raw_s']);
  assert.deepEqual(
    merged.conflicts.map((c) => c.field).sort(),
    ['priority', 'status'].sort()
  );
});

test('findObjectsByTitle matches ignoring spaces and punctuation', () => {
  const a = makeObject(SPEC_URNS.BILL, { title: 'OpenAI会员续费' }, { object_id: 'obj_a' });
  const b = makeObject(SPEC_URNS.BILL, { title: 'OpenAI 会员续费' }, { object_id: 'obj_b' });
  // 归一化后两条标题完全一致 → 都命中（调用方据此判定同名重复）
  assert.deepEqual(findObjectsByTitle([a, b], 'OpenAI会员续费').map((o) => o.object_id).sort(), ['obj_a', 'obj_b']);
  assert.deepEqual(findObjectsByTitle([a, b], 'openai 会员续费').map((o) => o.object_id).sort(), ['obj_a', 'obj_b']);
  const c = makeObject(SPEC_URNS.BILL, { title: '域名续费' }, { object_id: 'obj_c' });
  assert.deepEqual(findObjectsByTitle([a, b, c], '域名').map((o) => o.object_id), ['obj_c']);
  assert.equal(findObjectsByTitle([a, b], '不存在的东西').length, 0);
});

test('formatTriageOutputLines: P1-12 口语时段推断标注只附在有推断的行尾', () => {
  const event = makeObject(
    SPEC_URNS.EVENT,
    { title: '聚餐', start_at: '2026-12-27T19:00:00+08:00', location: '公司' },
    { object_id: 'obj_event_1' }
  );
  const lines = formatTriageOutputLines([
    {
      action: 'created',
      spec_urn: SPEC_URNS.EVENT,
      object_id: event.object_id,
      object: event,
      timeOfDayAnnotation: '按口语时段推断（明晚 → 19:00）',
    },
    { action: 'created', spec_urn: SPEC_URNS.EVENT, object_id: 'obj_event_2', object: event },
  ]);
  assert.equal(lines.length, 2);
  // 有推断 → 行尾附标注，且标题与关键字段仍在
  assert.match(lines[0]!.text, /聚餐/);
  assert.match(lines[0]!.text, /开始 12-27 19:00/);
  assert.ok(lines[0]!.text.endsWith('按口语时段推断（明晚 → 19:00）'), lines[0]!.text);
  // 无推断 → 不出现标注
  assert.doesNotMatch(lines[1]!.text, /按口语时段推断/);
});

test('formatTriageOutputLines: 标注存在时仍守住 60 字行上限（标注本身不被截断）', () => {
  const event = makeObject(
    SPEC_URNS.EVENT,
    {
      title: '跟欧阳在国贸三期做季度领域评审与路线对齐',
      start_at: '2026-12-27T19:00:00+08:00',
      location: '国贸三期 42 层会议室',
    },
    { object_id: 'obj_event_3' }
  );
  const annotation = '按口语时段推断（晚上 → 19:00）';
  const [line] = formatTriageOutputLines([
    { action: 'created', spec_urn: SPEC_URNS.EVENT, object_id: event.object_id, object: event, timeOfDayAnnotation: annotation },
  ]);
  assert.ok(line!.text.endsWith(annotation), line!.text);
  // 行总长 ≤ 60（正文被压到标注之前，标注完整保留）
  assert.ok(line!.text.length <= 60, `${line!.text.length}: ${line!.text}`);
});
