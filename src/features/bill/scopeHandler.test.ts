import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import { registerScopeActionHandler, unregisterScopeActionHandler, type ScopeActionContext } from '../../components/shared/scopeActions';
import {
  applyBillMarkPaid,
  handleBillObjectCommand,
  handleBillTypeCommand,
} from './scopeHandler';

const BILL_URN = SPEC_URNS.BILL;

function makeBill(payload: Record<string, unknown>, id = 'obj_bill_1'): ShiguangObject {
  const now = '2026-12-24T00:00:00.000Z';
  return {
    object_id: id,
    spec_urn: BILL_URN,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { currency: 'CNY', billing_cycle: 'one_time', status: 'unpaid', ...payload },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: now,
    updated_at: now,
  };
}

function makeCtx(overrides: Partial<ScopeActionContext> = {}): {
  ctx: ScopeActionContext;
  patches: Array<{ id: string; fields: Record<string, unknown> }>;
  created: Array<{ specUrn: string; payload: Record<string, unknown> }>;
} {
  const patches: Array<{ id: string; fields: Record<string, unknown> }> = [];
  const created: Array<{ specUrn: string; payload: Record<string, unknown> }> = [];
  const ctx: ScopeActionContext = {
    scope: { kind: 'type', specUrn: BILL_URN },
    text: '',
    extras: {},
    objects: [],
    target: null,
    aiSettings: {
      mode: 'builtin',
      provider_label: 'test',
      base_url: '',
      model_name: '',
      prompt_version: 'v1.0',
      auto_triage_on_capture: false,
    },
    patchObject: async () => {},
    patchObjectFields: async (obj, fields) => {
      patches.push({ id: obj.object_id, fields });
    },
    createObject: async (specUrn, payload) => {
      created.push({ specUrn, payload });
      return makeBill(payload, `obj_new_${created.length}`);
    },
    triage: async () => [],
    saveRaw: async () => {
      throw new Error('not expected in tests');
    },
    notify: () => undefined,
    ...overrides,
  };
  return { ctx, patches, created };
}

test('「新建账单 X 元 每月Y号」creates a monthly bill with a timezone-less due date', async () => {
  const { ctx, created } = makeCtx();
  ctx.objects = [];
  const result = await handleBillTypeCommand(ctx);
  assert.equal(result?.handled, false);

  ctx.text = '新建账单 房租 3500 每月1号';
  const createdResult = await handleBillTypeCommand(ctx);
  assert.equal(createdResult?.handled, true);
  assert.equal(created.length, 1);
  const payload = created[0].payload;
  assert.equal(payload.billing_cycle, 'monthly');
  assert.match(String(payload.due_at), /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(payload.status, 'unpaid');
  assert.equal(payload.amount, 3500);
  assert.equal('merchant' in payload, false);
  assert.equal('paid_at' in payload, false);
});

test('「把 X 标记已付」lands as ONE atomic batch patch anchored on due_at', async () => {
  const bill = makeBill({
    title: 'iCloud 家庭版',
    amount: 68,
    billing_cycle: 'monthly',
    due_at: '2026-01-31',
  });
  const { ctx, patches } = makeCtx({ objects: [bill] });
  ctx.text = '把 iCloud 家庭版 标记已付';
  const result = await handleBillTypeCommand(ctx, new Date(2026, 0, 31));
  assert.equal(result?.handled, true);
  // 单次 patch 原子写：一次 batch，两个字段，无 paid_at。
  assert.equal(patches.length, 1);
  assert.deepEqual(Object.keys(patches[0].fields).sort(), ['due_at', 'status']);
  assert.equal(patches[0].fields.status, 'paid');
  assert.equal(patches[0].fields.due_at, '2026-02-28');
  assert.equal('paid_at' in patches[0].fields, false);
});

test('object-scope commands: 标记已付 and 改金额为 X', async () => {
  const bill = makeBill({ title: 'VPS', amount: 5, due_at: null });
  const { ctx, patches } = makeCtx({
    scope: { kind: 'object', specUrn: BILL_URN, objectId: bill.object_id },
    objects: [bill],
    target: bill,
  });
  ctx.text = '标记为已付';
  const paidResult = await handleBillObjectCommand(ctx, new Date(2026, 0, 10));
  assert.equal(paidResult?.handled, true);
  assert.equal(patches.length, 1);
  assert.equal(patches[0].fields.status, 'paid');
  // 一次性账单清空 due_at。
  assert.equal(patches[0].fields.due_at, null);

  ctx.text = '改金额为 9.9';
  patches.length = 0;
  const amountResult = await handleBillObjectCommand(ctx);
  assert.equal(amountResult?.handled, true);
  assert.equal(patches.length, 1);
  assert.equal(patches[0].fields.amount, 9.9);
  assert.match(amountResult?.message ?? '', /9\.90/);
});

test('object-scope「到期后提醒续费」sets reminder_at on the due day 09:00 local', async () => {
  const bill = makeBill({
    title: 'OpenAI会员续费',
    amount: 145,
    billing_cycle: 'monthly',
    due_at: '2027-01-20',
    reminder_at: null,
  });
  const { ctx, patches } = makeCtx({
    scope: { kind: 'object', specUrn: BILL_URN, objectId: bill.object_id },
    objects: [bill],
    target: bill,
  });
  ctx.text = 'openai到期后提醒续费';
  const result = await handleBillObjectCommand(ctx);
  assert.equal(result?.handled, true);
  assert.equal(patches.length, 1);
  assert.deepEqual(Object.keys(patches[0].fields), ['reminder_at']);
  const reminder = String(patches[0].fields.reminder_at);
  assert.match(reminder, /^2027-01-20T09:00:00[+-]\d{2}:\d{2}$/);
  assert.match(result?.message ?? '', /已为「OpenAI会员续费」设置提醒：2027-01-20 09:00/);
});

test('object-scope reminder understands 提前 N 天 / explicit clock / 设置提醒', async () => {
  const bill = makeBill({ title: '房租', amount: 3500, due_at: '2027-01-20' });
  const { ctx, patches } = makeCtx({
    scope: { kind: 'object', specUrn: BILL_URN, objectId: bill.object_id },
    objects: [bill],
    target: bill,
  });
  ctx.text = '提前3天提醒我续费';
  const early = await handleBillObjectCommand(ctx);
  assert.equal(early?.handled, true);
  assert.match(String(patches[0].fields.reminder_at), /^2027-01-17T09:00:00[+-]\d{2}:\d{2}$/);
  assert.match(early?.message ?? '', /2027-01-17 09:00/);

  patches.length = 0;
  ctx.text = '设置提醒 2027-01-19 20:30';
  const explicit = await handleBillObjectCommand(ctx);
  assert.equal(explicit?.handled, true);
  assert.match(String(patches[0].fields.reminder_at), /^2027-01-19T20:30:00[+-]\d{2}:\d{2}$/);

  patches.length = 0;
  ctx.text = '到期提醒';
  const due = await handleBillObjectCommand(ctx);
  assert.equal(due?.handled, true);
  assert.match(String(patches[0].fields.reminder_at), /^2027-01-20T09:00:00[+-]\d{2}:\d{2}$/);

  patches.length = 0;
  ctx.text = '取消提醒';
  const cancel = await handleBillObjectCommand(ctx);
  assert.equal(cancel?.handled, true);
  assert.equal(patches[0].fields.reminder_at, null);
  assert.match(cancel?.message ?? '', /已取消「房租」的续费提醒/);
});

test('object-scope reminder without due_at asks for a due date instead of guessing', async () => {
  const bill = makeBill({ title: '一次性会员', amount: 30, due_at: null, reminder_at: null });
  const { ctx, patches } = makeCtx({
    scope: { kind: 'object', specUrn: BILL_URN, objectId: bill.object_id },
    objects: [bill],
    target: bill,
  });
  ctx.text = '到期后提醒我续费';
  const result = await handleBillObjectCommand(ctx);
  assert.equal(result?.handled, true);
  assert.equal(patches.length, 0);
  assert.match(result?.message ?? '', /还没有下次扣款日/);

  // 显式给出日期时仍可直接落地。
  ctx.text = '提醒时间 2027-02-01 09:00';
  const explicit = await handleBillObjectCommand(ctx);
  assert.equal(explicit?.handled, true);
  assert.equal(patches.length, 1);
  assert.match(String(patches[0].fields.reminder_at), /^2027-02-01T09:00:00[+-]\d{2}:\d{2}$/);
});

test('non-reminder object text is still left to the AI path', async () => {
  const bill = makeBill({ title: 'VPS', amount: 5, due_at: '2027-01-20' });
  const { ctx } = makeCtx({
    scope: { kind: 'object', specUrn: BILL_URN, objectId: bill.object_id },
    objects: [bill],
    target: bill,
  });
  ctx.text = '这个月花销好像有点多';
  assert.equal((await handleBillObjectCommand(ctx))?.handled, false);
});

test('applyBillMarkPaid uses patchObjectFields (single atomic write)', async () => {
  const bill = makeBill({ title: '房租', billing_cycle: 'yearly', due_at: '2026-01-31' });
  const { ctx, patches } = makeCtx();
  const result = await applyBillMarkPaid(ctx, bill, new Date(2026, 0, 31));
  assert.equal(result?.handled, true);
  assert.equal(patches.length, 1);
  assert.equal(patches[0].id, bill.object_id);
  assert.equal(patches[0].fields.due_at, '2027-01-31');
  assert.match(result?.message ?? '', /下次扣款日 2027-01-31/);
});

test('bill scope handlers are registered under their scope keys', async () => {
  const { ctx } = makeCtx();
  ctx.text = '随便说句话';
  ctx.scope = { kind: 'type', specUrn: BILL_URN };
  const result = await handleBillTypeCommand(ctx);
  assert.equal(result?.handled, false);
  // 注册键存在（registerScopeActionHandler 幂等覆盖）。
  assert.doesNotThrow(() => registerScopeActionHandler(`type:${BILL_URN}`, handleBillTypeCommand));
  unregisterScopeActionHandler(`type:${BILL_URN}`);
});

test('type scope batch: 把两条 <名称> 都标记为已付 会同时更新两条同名账单', async () => {
  const a = makeBill(
    { title: 'OpenAI会员续费', amount: 145, billing_cycle: 'monthly', due_at: '2027-01-20' },
    'obj_bill_a'
  );
  const b = makeBill(
    { title: 'OpenAI 会员续费', amount: 145, billing_cycle: 'monthly', due_at: '2027-01-20' },
    'obj_bill_b'
  );
  const rent = makeBill(
    { title: '房租', amount: 3200, billing_cycle: 'monthly', due_at: '2027-01-05' },
    'obj_bill_rent'
  );
  const { ctx, patches } = makeCtx({ objects: [a, b, rent] });
  ctx.text = '把两条 OpenAI 会员续费都标记为已付';
  const result = await handleBillTypeCommand(ctx, new Date(2026, 11, 24));
  assert.equal(result?.handled, true);
  assert.deepEqual(patches.map((p) => p.id).sort(), ['obj_bill_a', 'obj_bill_b']);
  for (const p of patches) {
    assert.equal(p.fields.status, 'paid');
    assert.equal(p.fields.due_at, '2027-02-20');
  }
  assert.match(result?.message ?? '', /已将 2 条账单标记已付/);
});

test('type scope batch: 把所有未付账单标记为已付 只更新未付账单', async () => {
  const a = makeBill({ title: 'A', amount: 1, status: 'unpaid' }, 'obj_a');
  const b = makeBill({ title: 'B', amount: 2, status: 'paid' }, 'obj_b');
  const c = makeBill({ title: 'C', amount: 3, status: 'cancelled' }, 'obj_c');
  const { ctx, patches } = makeCtx({ objects: [a, b, c] });
  ctx.text = '把所有未付账单标记为已付';
  const result = await handleBillTypeCommand(ctx, new Date(2026, 11, 24));
  assert.equal(result?.handled, true);
  assert.deepEqual(patches.map((p) => p.id), ['obj_a']);
});

test('object scope: 不续费了 / 取消订阅 sets cancelled + auto_renew false + clears reminder', async () => {
  const bill = makeBill(
    {
      title: '域名续费',
      amount: 75,
      billing_cycle: 'yearly',
      auto_renew: true,
      reminder_at: '2027-03-01T09:00:00+08:00',
    },
    'obj_domain'
  );
  const { ctx, patches } = makeCtx({
    scope: { kind: 'object', specUrn: BILL_URN, objectId: bill.object_id },
    objects: [bill],
    target: bill,
  });
  ctx.text = '这个域名不续费了，取消掉';
  const result = await handleBillObjectCommand(ctx, new Date(2026, 11, 24));
  assert.equal(result?.handled, true);
  assert.equal(patches.length, 1);
  assert.deepEqual(patches[0].fields, {
    status: 'cancelled',
    auto_renew: false,
    reminder_at: null,
  });
  // 「取消提醒」仍由提醒分支处理，不应被取消订阅吞掉。
  patches.length = 0;
  ctx.text = '取消提醒';
  const reminder = await handleBillObjectCommand(ctx, new Date(2026, 11, 24));
  assert.equal(reminder?.handled, true);
  assert.deepEqual(patches[0].fields, { reminder_at: null });
});

test('object scope: 到期不再续费 / 关闭自动续费 / 不自动续费 / 停掉自动续费命中取消订阅并清空 reminder_at', async () => {
  const texts = [
    '这个到期后不再自动续费了',
    '到期不再续费',
    '到期不续费',
    '到期后不再续费',
    '关闭自动续费',
    '帮我停掉自动续费',
    '以后不续费了',
    '不自动续费',
  ];
  for (const text of texts) {
    const bill = makeBill(
      {
        title: 'OpenAI 会员订阅',
        amount: 145,
        billing_cycle: 'yearly',
        due_at: '2027-12-25',
        auto_renew: true,
        reminder_at: '2027-12-25T09:00:00+08:00',
      },
      'obj_openai'
    );
    const { ctx, patches } = makeCtx({
      scope: { kind: 'object', specUrn: BILL_URN, objectId: bill.object_id },
      objects: [bill],
      target: bill,
    });
    ctx.text = text;
    const result = await handleBillObjectCommand(ctx, new Date(2026, 11, 24));
    assert.equal(result?.handled, true, `「${text}」应命中取消订阅`);
    assert.equal(patches.length, 1, `「${text}」应只写一次字段`);
    assert.deepEqual(patches[0].fields, {
      status: 'cancelled',
      auto_renew: false,
      reminder_at: null,
    }, `「${text}」patch 字段`);
  }
});

test('object scope: 「取消提醒」「到期提醒我」仍走提醒分支而非取消订阅', async () => {
  const bill = makeBill(
    {
      title: 'OpenAI 会员订阅',
      amount: 145,
      billing_cycle: 'yearly',
      due_at: '2027-12-25',
      auto_renew: true,
      reminder_at: '2027-12-25T09:00:00+08:00',
    },
    'obj_openai'
  );
  const { ctx, patches } = makeCtx({
    scope: { kind: 'object', specUrn: BILL_URN, objectId: bill.object_id },
    objects: [bill],
    target: bill,
  });
  ctx.text = '取消到期提醒，但别关自动续费';
  const cancelledReminder = await handleBillObjectCommand(ctx, new Date(2026, 11, 24));
  assert.equal(cancelledReminder?.handled, true);
  assert.deepEqual(patches[0].fields, { reminder_at: null });

  patches.length = 0;
  ctx.text = '到期提醒我续费';
  const setReminder = await handleBillObjectCommand(ctx, new Date(2026, 11, 24));
  assert.equal(setReminder?.handled, true);
  // 提醒落在 due_at 当天本地 09:00（机器时区决定偏移后缀，墙钟不变）。
  assert.match(String(patches[0].fields.reminder_at), /^2027-12-25T09:00:00[+-]\d{2}:\d{2}$/);
  assert.equal('status' in patches[0].fields, false);
});

test('type scope: 空库「把所有未付账单标记为已付」给确定性提示，不落到 AI (P0-8)', async () => {
  let triageCalls = 0;
  const { ctx, patches } = makeCtx({
    objects: [],
    triage: async () => {
      triageCalls += 1;
      return [];
    },
    saveRaw: async () => {
      triageCalls += 1;
      return undefined as never;
    },
  });
  ctx.text = '把所有未付账单标记为已付';
  const result = await handleBillTypeCommand(ctx, new Date(2026, 11, 24));
  // 命令意图明确：handled=true 直接给提示，调用方不会再把这句话送给 triage。
  assert.equal(result?.handled, true);
  assert.equal(result?.message, '没有未付账单需要标记。');
  assert.equal(patches.length, 0);
  assert.equal(triageCalls, 0);
});

test('type scope: 全部已付时同样给提示（无可标记目标）', async () => {
  const paid = makeBill({ title: 'A', amount: 1, status: 'paid' }, 'obj_paid');
  const { ctx, patches } = makeCtx({ objects: [paid] });
  ctx.text = '把所有未付账单标记为已付';
  const result = await handleBillTypeCommand(ctx, new Date(2026, 11, 24));
  assert.equal(result?.handled, true);
  assert.equal(result?.message, '没有未付账单需要标记。');
  assert.equal(patches.length, 0);
});
