import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_EXPIRY_POLICY_CONFIG,
  buildExpiryAcceptOps,
  buildExpiryDeferOps,
  buildExpiryDismissOps,
  evaluateExpiryPolicy,
  mergeExpiryPolicyConfig,
  resolveExpiryAnchorMs,
  type ExpiryPolicyConfig,
  type ExpiryPolicyState,
} from './expiry-policy';
import { SPEC_URNS, type ShiguangObject } from './types';

const NOW0 = new Date('2026-12-29T10:00:00+08:00');

function makeObj(
  id: string,
  specUrn: string,
  payload: Record<string, unknown>,
  extra: Partial<ShiguangObject> = {}
): ShiguangObject {
  return {
    object_id: id,
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-10-01T00:00:00+08:00',
    updated_at: '2026-10-01T00:00:00+08:00',
    ...extra,
  } as ShiguangObject;
}

const emptyState: ExpiryPolicyState = { pending: {} };

test('todo overdue: asks once, then silent timeout auto-archives (no fabricated done)', () => {
  const todo = makeObj('t1', SPEC_URNS.TODO, {
    title: '交周报',
    status: 'open',
    priority: 'normal',
    due_at: '2026-12-20T09:00:00+08:00',
  });
  const first = evaluateExpiryPolicy({
    now: NOW0,
    objects: [todo],
    config: DEFAULT_EXPIRY_POLICY_CONFIG,
    state: emptyState,
    tzOffsetMinutes: 480,
  });
  assert.equal(first.asks.length, 1);
  assert.equal(first.asks[0]!.rule_id, 'todo_overdue_ask');
  assert.ok(first.asks[0]!.copy.includes('交周报'));
  assert.equal(first.patches.length, 0);
  assert.equal(first.state.pending['t1']?.rule_id, 'todo_overdue_ask');

  // 同一天再次求值：不重复问
  const second = evaluateExpiryPolicy({
    now: new Date('2026-12-30T10:00:00+08:00'),
    objects: [todo],
    config: DEFAULT_EXPIRY_POLICY_CONFIG,
    state: first.state,
    tzOffsetMinutes: 480,
  });
  assert.equal(second.asks.length, 0);
  assert.ok(second.skipped.includes('t1:pending_confirmation'));

  // 沉默 7 天后：自动归档（不写 done）
  const timedOut = evaluateExpiryPolicy({
    now: new Date('2027-01-06T10:00:00+08:00'),
    objects: [todo],
    config: DEFAULT_EXPIRY_POLICY_CONFIG,
    state: first.state,
    tzOffsetMinutes: 480,
  });
  assert.equal(timedOut.asks.length, 0);
  assert.equal(timedOut.patches.length, 1);
  const patch = timedOut.patches[0]!;
  assert.equal(patch.object_id, 't1');
  assert.ok(patch.reason.startsWith('expiry:todo_overdue_ask:timeout'));
  assert.deepEqual(patch.ops, [{ path: 'payload.status', value: 'archived' }]);
  assert.equal(timedOut.state.pending['t1'], undefined);
});

test('bill never auto-paid; timeout archives keeping due_at/amount', () => {
  const bill = makeObj('b1', SPEC_URNS.BILL, {
    title: '云服务续费',
    status: 'unpaid',
    amount: 128,
    due_at: '2026-11-01', // date-only, long overdue (>30d)
  });
  const first = evaluateExpiryPolicy({
    now: NOW0,
    objects: [bill],
    config: DEFAULT_EXPIRY_POLICY_CONFIG,
    state: emptyState,
    tzOffsetMinutes: 480,
  });
  assert.equal(first.asks.length, 1);
  assert.equal(first.asks[0]!.escalated, true);
  assert.ok(first.asks[0]!.escalate_reasons.includes('bill_long_overdue'));

  const timedOut = evaluateExpiryPolicy({
    now: new Date('2027-01-20T10:00:00+08:00'),
    objects: [bill],
    config: DEFAULT_EXPIRY_POLICY_CONFIG,
    state: first.state,
    tzOffsetMinutes: 480,
  });
  assert.equal(timedOut.patches.length, 1);
  const ops = timedOut.patches[0]!.ops;
  assert.deepEqual(ops, [{ path: 'payload.status', value: 'archived' }]);
  assert.ok(!ops.some((op) => op.value === 'paid' && op.path === 'payload.status'));
  assert.ok(!ops.some((op) => op.path === 'payload.due_at' || op.path === 'payload.amount'));
});

test('forbid_writes blocks paid writes even if a rule tries close paid', () => {
  const bill = makeObj('b2', SPEC_URNS.BILL, {
    title: '保护账单',
    status: 'unpaid',
    due_at: '2026-01-01',
  });
  const config: ExpiryPolicyConfig = {
    ...DEFAULT_EXPIRY_POLICY_CONFIG,
    rules: [
      {
        id: 'bill_bad_close',
        spec_urn: SPEC_URNS.BILL,
        anchor: 'due_date_end',
        trigger_after_hours: 1,
        action: 'close',
        params: { close_status: 'paid' },
        forbid_writes: ['payload.status:paid'],
      },
    ],
  };
  const result = evaluateExpiryPolicy({
    now: NOW0,
    objects: [bill],
    config,
    state: emptyState,
    tzOffsetMinutes: 480,
  });
  assert.equal(result.patches.length, 0);
  assert.ok(result.skipped.includes('b2:protection'));
});

test('human-locked field is skipped (protection), other objects still converge', () => {
  const locked = makeObj(
    't2',
    SPEC_URNS.TODO,
    { title: '锁定待办', status: 'open', priority: 'normal', due_at: '2026-12-01T09:00:00+08:00' },
    { field_locks: { 'payload.status': { locked_by: 'human', hlc: 'x', updated_at: 'x' } } }
  );
  const config: ExpiryPolicyConfig = {
    ...DEFAULT_EXPIRY_POLICY_CONFIG,
    mode: 'auto',
    rules: [
      {
        id: 'todo_auto_archive',
        spec_urn: SPEC_URNS.TODO,
        when_status: ['open'],
        anchor: 'due_at',
        trigger_after_hours: 1,
        action: 'archive',
      },
    ],
  };
  const result = evaluateExpiryPolicy({
    now: NOW0,
    objects: [locked],
    config,
    state: emptyState,
    tzOffsetMinutes: 480,
  });
  assert.equal(result.patches.length, 0);
  assert.ok(result.skipped.includes('t2:protection'));
});

test('defer action moves due date and archives after max_defers exhausted during timeout', () => {
  const todo = makeObj('t3', SPEC_URNS.TODO, {
    title: '顺延待办',
    status: 'open',
    priority: 'high',
    due_at: '2026-12-20T09:00:00+08:00',
  });
  const config: ExpiryPolicyConfig = {
    ...DEFAULT_EXPIRY_POLICY_CONFIG,
    rules: [
      {
        id: 'todo_inline_defer',
        spec_urn: SPEC_URNS.TODO,
        when_status: ['open'],
        anchor: 'due_at',
        trigger_after_hours: 1,
        action: 'ask',
        confirm_timeout_days: 7,
        fallback_action: 'defer',
        defer_days: 2,
        max_defers: 3,
        ask_copy: '是否顺延？',
      },
    ],
  };
  const ask = evaluateExpiryPolicy({ now: NOW0, objects: [todo], config, state: emptyState, tzOffsetMinutes: 480 });
  assert.equal(ask.asks.length, 1);
  const timeout = evaluateExpiryPolicy({
    now: new Date('2027-01-10T10:00:00+08:00'),
    objects: [todo],
    config,
    state: ask.state,
    tzOffsetMinutes: 480,
  });
  assert.equal(timeout.patches.length, 1);
  const dueOp = timeout.patches[0]!.ops.find((op) => op.path === 'payload.due_at');
  assert.ok(dueOp && typeof dueOp.value === 'string');
  assert.ok(Date.parse(String(dueOp.value)) > Date.parse('2026-12-20T09:00:00+08:00'));

  // defer_count 已达上限 → 再走 fallback 归档
  const exhausted = evaluateExpiryPolicy({
    now: new Date('2027-02-01T10:00:00+08:00'),
    objects: [todo],
    config,
    state: { pending: { t3: { rule_id: 'todo_inline_defer', asked_at: '2027-01-01T00:00:00Z', defer_count: 3 } } },
    tzOffsetMinutes: 480,
  });
  assert.equal(exhausted.patches.length, 1);
  assert.deepEqual(exhausted.patches[0]!.ops, [{ path: 'payload.status', value: 'archived' }]);
});

test('recurring object is notify-only (whole object never archived / closed / asked)', () => {
  const recurring = makeObj('t4', SPEC_URNS.TODO, {
    title: '每周复盘',
    status: 'open',
    priority: 'normal',
    due_at: '2026-12-01T09:00:00+08:00',
    recurrence: 'P1W',
  });
  const result = evaluateExpiryPolicy({
    now: NOW0,
    objects: [recurring],
    config: { ...DEFAULT_EXPIRY_POLICY_CONFIG, mode: 'auto' },
    state: emptyState,
    tzOffsetMinutes: 480,
  });
  assert.equal(result.patches.length, 0);
  assert.equal(result.asks.length, 0);
  assert.ok(result.notices.length >= 1, 'recurring object should still get a notify-only reminder');
  assert.ok(result.notices[0]!.text.includes('每周复盘'));
  const result2 = evaluateExpiryPolicy({
    now: NOW0,
    objects: [recurring],
    config: { ...DEFAULT_EXPIRY_POLICY_CONFIG, mode: 'ask' },
    state: emptyState,
    tzOffsetMinutes: 480,
  });
  assert.equal(result2.patches.length, 0);
  assert.equal(result2.asks.length, 0);
  assert.ok(result2.notices.length >= 1);
  assert.deepEqual(result2.state.pending, {}, 'recurring object never enters pending_confirmation');
});

test('objects without due anchor never expire (no deadline ≠ overdue)', () => {
  const noDue = makeObj('t5', SPEC_URNS.TODO, {
    title: ' someday',
    status: 'open',
    priority: 'normal',
    due_at: null,
  });
  const result = evaluateExpiryPolicy({
    now: NOW0,
    objects: [noDue],
    config: { ...DEFAULT_EXPIRY_POLICY_CONFIG, mode: 'auto' },
    state: emptyState,
    tzOffsetMinutes: 480,
  });
  assert.equal(result.patches.length, 0);
  assert.equal(result.asks.length, 0);
  assert.equal(result.notices.length, 0);
});

test('defaults match owner-pinned values: enabled, mode=ask, conservative thresholds, todo→archived', () => {
  assert.equal(DEFAULT_EXPIRY_POLICY_CONFIG.enabled, true);
  assert.equal(DEFAULT_EXPIRY_POLICY_CONFIG.mode, 'ask');
  assert.equal(DEFAULT_EXPIRY_POLICY_CONFIG.max_auto_actions_per_run, 50);
  assert.equal(DEFAULT_EXPIRY_POLICY_CONFIG.global_ask_cap_per_day, 1);
  assert.equal(DEFAULT_EXPIRY_POLICY_CONFIG.silence_window_hours, 24);

  const rules = DEFAULT_EXPIRY_POLICY_CONFIG.rules;
  const todoRule = rules.find((rule) => rule.id === 'todo_overdue_ask')!;
  assert.equal(todoRule.trigger_after_hours, 72, 'todo asks after 3 days overdue');
  assert.equal(todoRule.confirm_timeout_days, 7, 'todo archives after 7 silent days');
  assert.equal(todoRule.fallback_action, 'archive', 'todo silence archived, never done');
  // 不允许重复 todo 规则（否则哪个先命中不确定）；高优只升级提醒不改默认归宿。
  assert.equal(rules.filter((rule) => rule.spec_urn === SPEC_URNS.TODO).length, 1);
  assert.ok(todoRule.escalate_if?.includes('priority_high'));

  const billRule = rules.find((rule) => rule.id === 'bill_overdue_ask')!;
  assert.equal(billRule.trigger_after_hours, 720, 'bill asks after 30 days overdue');
  assert.equal(billRule.confirm_timeout_days, 14, 'bill silence archives after 14 days');
  assert.equal(billRule.fallback_action, 'archive');
  assert.ok(billRule.forbid_writes?.includes('payload.status:paid'), 'bill never auto-paid');

  assert.equal(rules.find((rule) => rule.id === 'note_stale_archive')!.trigger_after_hours, 2160);
  assert.equal(rules.find((rule) => rule.id === 'idea_stale_archive')!.trigger_after_hours, 2160);
  const eventRule = rules.find((rule) => rule.id === 'event_ended_done')!;
  assert.equal(eventRule.anchor, 'event_end');
  assert.equal(eventRule.grace_hours, 6);
});

test('mode=auto executes the fallback action immediately without asking', () => {
  const todo = makeObj('t8', SPEC_URNS.TODO, {
    title: '自动收敛',
    status: 'open',
    priority: 'normal',
    due_at: '2026-12-20T09:00:00+08:00',
  });
  const result = evaluateExpiryPolicy({
    now: NOW0,
    objects: [todo],
    config: mergeExpiryPolicyConfig({ mode: 'auto' }),
    state: emptyState,
    tzOffsetMinutes: 480,
  });
  assert.equal(result.asks.length, 0);
  assert.equal(result.patches.length, 1);
  assert.equal(result.patches[0]!.reason, 'expiry:todo_overdue_ask:auto');
  assert.deepEqual(result.patches[0]!.ops, [{ path: 'payload.status', value: 'archived' }]);
  assert.deepEqual(result.state.pending, {});
});

test('defer counts accumulate across timeouts and archive once max_defers is exhausted', () => {
  const todo = makeObj('t9', SPEC_URNS.TODO, {
    title: '顺延累计',
    status: 'open',
    priority: 'normal',
    due_at: '2026-12-20T09:00:00+08:00',
  });
  const config: ExpiryPolicyConfig = {
    ...DEFAULT_EXPIRY_POLICY_CONFIG,
    rules: [
      {
        id: 'todo_defer',
        spec_urn: SPEC_URNS.TODO,
        when_status: ['open'],
        anchor: 'due_at',
        trigger_after_hours: 1,
        action: 'ask',
        confirm_timeout_days: 1,
        fallback_action: 'defer',
        defer_days: 1,
        max_defers: 2,
        ask_copy: '是否顺延？',
      },
    ],
  };
  // 第一次问询
  const ask1 = evaluateExpiryPolicy({ now: NOW0, objects: [todo], config, state: emptyState, tzOffsetMinutes: 480 });
  assert.equal(ask1.asks.length, 1);
  // 沉默超时 → 顺延 1 天，deferCounts 记 1
  const timeout1 = evaluateExpiryPolicy({
    now: new Date('2026-12-31T10:00:00+08:00'),
    objects: [todo],
    config,
    state: ask1.state,
    tzOffsetMinutes: 480,
  });
  assert.equal(timeout1.patches.length, 1);
  assert.ok(timeout1.patches[0]!.ops.some((op) => op.path === 'payload.due_at'));
  assert.equal(timeout1.state.deferCounts?.['t9']?.count, 1);
  // 再次问询时带上已顺延次数
  const moved = makeObj('t9', SPEC_URNS.TODO, {
    title: '顺延累计',
    status: 'open',
    priority: 'normal',
    due_at: '2026-12-21T09:00:00+08:00',
  });
  const ask2 = evaluateExpiryPolicy({
    now: new Date('2027-01-05T10:00:00+08:00'),
    objects: [moved],
    config,
    state: timeout1.state,
    tzOffsetMinutes: 480,
  });
  assert.equal(ask2.asks.length, 1);
  assert.equal(ask2.asks[0]!.defer_count, 1);
  // 第二次超时 → 顺延到上限 2
  const timeout2 = evaluateExpiryPolicy({
    now: new Date('2027-01-07T10:00:00+08:00'),
    objects: [moved],
    config,
    state: ask2.state,
    tzOffsetMinutes: 480,
  });
  assert.equal(timeout2.state.deferCounts?.['t9']?.count, 2);
  // 第三次问询 + 超时 → 次数用尽，归档而不是继续顺延
  const ask3 = evaluateExpiryPolicy({
    now: new Date('2027-01-15T10:00:00+08:00'),
    objects: [moved],
    config,
    state: timeout2.state,
    tzOffsetMinutes: 480,
  });
  const timeout3 = evaluateExpiryPolicy({
    now: new Date('2027-01-17T10:00:00+08:00'),
    objects: [moved],
    config,
    state: ask3.state,
    tzOffsetMinutes: 480,
  });
  assert.deepEqual(timeout3.patches[0]!.ops, [{ path: 'payload.status', value: 'archived' }]);
});

test('config override merges default rules by id without dropping the rest', () => {
  const merged = mergeExpiryPolicyConfig({
    mode: 'auto',
    rules: [{ id: 'todo_overdue_ask', trigger_after_hours: 24 } as never],
  });
  assert.equal(merged.mode, 'auto');
  assert.equal(merged.rules.length, DEFAULT_EXPIRY_POLICY_CONFIG.rules.length);
  const todoRule = merged.rules.find((rule) => rule.id === 'todo_overdue_ask')!;
  assert.equal(todoRule.trigger_after_hours, 24);
  assert.equal(todoRule.fallback_action, 'archive', 'unspecified fields keep the default');
  assert.ok(merged.rules.some((rule) => rule.id === 'bill_overdue_ask'), 'other default rules retained');
  // 默认配置不被 merge 污染
  assert.equal(
    DEFAULT_EXPIRY_POLICY_CONFIG.rules.find((rule) => rule.id === 'todo_overdue_ask')!.trigger_after_hours,
    72
  );
});

test('mode off / disabled degrades to notice-only (no writes, no asks)', () => {
  const todo = makeObj('t6', SPEC_URNS.TODO, {
    title: '归档测试',
    status: 'open',
    priority: 'normal',
    due_at: '2026-12-20T09:00:00+08:00',
  });
  const off = evaluateExpiryPolicy({
    now: NOW0,
    objects: [todo],
    config: mergeExpiryPolicyConfig({ mode: 'off' }),
    state: emptyState,
    tzOffsetMinutes: 480,
  });
  assert.equal(off.patches.length, 0);
  assert.equal(off.asks.length, 0);
  assert.ok(off.notices.length >= 1);
  assert.deepEqual(off.state.pending, {});
  assert.deepEqual(off.state.deferCounts ?? {}, {});
});

test('max_auto_actions_per_run caps auto patches; rest wait for next run', () => {
  const objects = Array.from({ length: 3 }, (_, i) =>
    makeObj(
      `n${i}`,
      SPEC_URNS.NOTE,
      {
        title: `草稿 ${i}`,
        status: 'draft',
      },
      { created_at: '2026-08-01T00:00:00+08:00' }
    )
  );
  const config = mergeExpiryPolicyConfig({ mode: 'auto', max_auto_actions_per_run: 2 });
  const result = evaluateExpiryPolicy({
    now: NOW0,
    objects,
    config,
    state: emptyState,
    tzOffsetMinutes: 480,
  });
  assert.equal(result.patches.length, 2);
  assert.ok(result.skipped.some((entry) => entry.endsWith(':max_auto_actions')));
});

test('event ended closes with done + reviewed_at; date-only bill anchor uses local day end', () => {
  const event = makeObj('e1', SPEC_URNS.EVENT, {
    title: '周会',
    status: 'scheduled',
    start_at: '2026-12-28T10:00:00+08:00',
    end_at: '2026-12-28T11:00:00+08:00',
  });
  const result = evaluateExpiryPolicy({
    now: NOW0,
    objects: [event],
    config: DEFAULT_EXPIRY_POLICY_CONFIG,
    state: emptyState,
    tzOffsetMinutes: 480,
  });
  assert.equal(result.patches.length, 1);
  assert.deepEqual(result.patches[0]!.ops.map((op) => op.path), ['payload.status', 'payload.reviewed_at']);
  assert.equal(result.patches[0]!.ops[0]!.value, 'done');

  const anchor = resolveExpiryAnchorMs(
    makeObj('b9', SPEC_URNS.BILL, { title: 'x', status: 'unpaid', due_at: '2026-12-28' }),
    DEFAULT_EXPIRY_POLICY_CONFIG.rules.find((rule) => rule.id === 'bill_overdue_ask')!,
    480
  );
  assert.equal(anchor, Date.parse('2026-12-28T23:59:59.999+08:00'));
});

test('deterministic: same input yields identical output', () => {
  const objects = [
    makeObj('t1', SPEC_URNS.TODO, { title: 'a', status: 'open', priority: 'normal', due_at: '2026-12-20T09:00:00+08:00' }),
    makeObj('e1', SPEC_URNS.EVENT, { title: 'b', status: 'scheduled', start_at: '2026-12-20T09:00:00+08:00' }),
  ];
  const run = () =>
    evaluateExpiryPolicy({
      now: NOW0,
      objects,
      config: DEFAULT_EXPIRY_POLICY_CONFIG,
      state: emptyState,
      tzOffsetMinutes: 480,
    });
  assert.deepEqual(run(), run());
});

test('user actions helpers: accept / dismiss / defer', () => {
  const todo = makeObj('t7', SPEC_URNS.TODO, { title: 'x', status: 'open', due_at: '2026-12-20T09:00:00+08:00' });
  assert.deepEqual(
    buildExpiryAcceptOps(todo, NOW0).map((op) => [op.path, op.value]),
    [['payload.status', 'done'], ['payload.completed_at', NOW0.toISOString()]]
  );
  assert.deepEqual(buildExpiryDismissOps(todo), [{ path: 'payload.status', value: 'archived' }]);
  const rule = DEFAULT_EXPIRY_POLICY_CONFIG.rules.find((entry) => entry.id === 'todo_overdue_ask')!;
  const deferOps = buildExpiryDeferOps({ ...todo, payload: { ...todo.payload, due_at: '2026-12-28T09:00:00+08:00' } }, { ...rule, defer_days: 2 }, NOW0);
  assert.equal(deferOps[0]!.path, 'payload.due_at');
  assert.ok(Date.parse(String(deferOps[0]!.value)) > Date.parse('2026-12-28T09:00:00+08:00'));
});
