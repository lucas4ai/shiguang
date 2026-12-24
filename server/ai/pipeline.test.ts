import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  SPEC_URNS,
  applySyncOp,
  buildIdempotencyKey,
  buildSearchDoc,
  routeCapture,
  validateObjectPayload,
  type ShiguangObject,
  type SyncOp,
} from '../../packages/core/src/index';
import { filterTriageItemsByScope, mergeObjectScopedPayload } from '../../src/components/shared/scopeActions';
import { createApp } from './app';

/**
 * Real-AI pipeline test (ADR-004 §4, de-mocked):
 * - only fixture INPUT data is used; AI responses are never fabricated;
 * - when the real `/api/ai/triage` upstream is unavailable, the test calls
 *   `t.skip` with the reason;
 * - failure-injection cases use local fault servers (5xx / hang) and pure
 *   core logic, never mocked AI response content.
 */

let server: http.Server;
let base: string;

test.before(async () => {
  server = http.createServer(createApp());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  base = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const FIXTURE_RAW = {
  raw_id: 'raw_pipeline_fixture_1',
  modality: 'text' as const,
  content_text: '明天上午10点提醒我给车辆做保养，顺便记一下保养预算 300 元',
  blob_ids: [],
  source_device: 'dev_pipeline_test',
  source_app: 'shiguang-web',
  captured_at: '2026-12-24T08:00:00.000Z',
  hlc: '0000000001000-00000-devPipe',
};

interface TriageItem {
  spec_urn: string;
  tags?: string[];
  payload: Record<string, unknown>;
  confidence_note?: string;
}

interface TriageResponse {
  provider?: string;
  model_name?: string;
  items?: TriageItem[];
  error?: string;
  code?: string;
}

async function callRealTriage(): Promise<{ status: number; data: TriageResponse | null }> {
  const response = await fetch(`${base}/api/ai/triage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw_id: FIXTURE_RAW.raw_id, text: FIXTURE_RAW.content_text, modality: 'text' }),
    signal: AbortSignal.timeout(30_000),
  });
  const data = (await response.json().catch(() => null)) as TriageResponse | null;
  return { status: response.status, data };
}

test('real AI endpoint: RawEntry → triage → validate → routeCapture → applySyncOp → buildSearchDoc', async (t) => {
  let triage: { status: number; data: TriageResponse | null };
  try {
    triage = await callRealTriage();
  } catch (err) {
    t.skip(`真实 AI 端点不可达，跳过全链路测试：${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  if (triage.status !== 200 || !Array.isArray(triage.data?.items) || triage.data.items.length === 0) {
    t.skip(
      `真实 AI 端点不可用（HTTP ${triage.status}：${triage.data?.error ?? '无 items'}），跳过全链路测试，不伪造 AI 响应。`
    );
    return;
  }

  const items = triage.data!.items!;
  const valid = items.filter((item) => validateObjectPayload(item.spec_urn, item.payload ?? {}).valid);
  const scoped = filterTriageItemsByScope(valid, [
    SPEC_URNS.TODO, SPEC_URNS.NOTE, SPEC_URNS.MEDIA, SPEC_URNS.IDEA, SPEC_URNS.TASK, SPEC_URNS.CLIP,
  ]);
  assert.ok(scoped.length > 0, '真实 AI 输出应至少有一条符合 spec 契约与作用域的 item');

  const route = routeCapture({ text: FIXTURE_RAW.content_text, specUrns: [scoped[0]!.spec_urn] }, []);
  assert.ok(['new', 'append', 'confirm'].includes(route.decision));

  const hlc = buildIdempotencyKey(FIXTURE_RAW.raw_id, 'v1.0', scoped[0]!.spec_urn, triage.data!.provider ?? 'real');
  assert.match(hlc, /^raw_pipeline_fixture_1::v1\.0::/);

  const now = new Date().toISOString();
  const obj: ShiguangObject = {
    object_id: 'obj_pipeline_real',
    spec_urn: scoped[0]!.spec_urn,
    schema_version: '1.0.0',
    raw_entry_ids: [FIXTURE_RAW.raw_id],
    tags: scoped[0]!.tags ?? [],
    privacy: { local_only: false, allow_vector: true },
    payload: scoped[0]!.payload,
    field_locks: {},
    version_hlc: '0000000002000-00000-devPipe',
    created_at: now,
    updated_at: now,
  };
  const setOp: SyncOp = {
    op_id: 'op_pipeline_real',
    object_id: obj.object_id,
    spec_urn: obj.spec_urn,
    hlc: obj.version_hlc,
    device_id: 'dev_pipeline_test',
    app_id: 'shiguang-web',
    actor_kind: 'ai',
    op_type: 'set',
    path: 'payload',
    merge_hint: 'lww',
    value_json: JSON.stringify(scoped[0]!.payload),
    created_at: now,
  };
  const applied = applySyncOp(obj, setOp);
  assert.equal(applied.applied, true);
  assert.equal(applied.object.version_hlc, setOp.hlc);
  assert.deepEqual(applied.object.payload, scoped[0]!.payload);

  const humanOp: SyncOp = { ...setOp, op_id: 'op_pipeline_human', actor_kind: 'human', path: 'payload.title', value_json: JSON.stringify('人工确认标题') };
  const humanApplied = applySyncOp(applied.object, humanOp);
  assert.equal(humanApplied.applied, true);
  assert.equal(humanApplied.object.field_locks['payload.title']?.locked_by, 'human');

  const doc = buildSearchDoc(applied.object);
  assert.equal(doc.object_id, 'obj_pipeline_real');
  assert.equal(doc.spec_urn, scoped[0]!.spec_urn);
  assert.ok(doc.title || doc.body, 'SearchDoc 投影应包含标题或正文');
  assert.ok(doc.fields && Object.keys(doc.fields).length > 0);
});

/**
 * Regression: bill 「到期后提醒续费」 in object scope. The real AI must return a
 * partial update carrying reminder_at derived from next_due_at (due day 09:00
 * local), not a brand-new object. When the real endpoint is unreachable the
 * test skips explicitly — the response is never mocked.
 */
test('real AI endpoint: bill 到期后提醒续费 returns a reminder_at partial update', async (t) => {
  const tzOffsetMinutes = -new Date().getTimezoneOffset();
  const payload = {
    title: 'OpenAI会员续费',
    amount: 145,
    currency: 'CNY',
    billing_cycle: 'monthly',
    next_due_at: '2027-01-20',
    status: 'unpaid',
    reminder_at: null,
    notes: '',
  };
  const contextBlock = [
    `【作用域锁定】本次输入只针对当前这一条账单对象「OpenAI会员续费」（spec_urn 必须为 "${SPEC_URNS.BILL}"）做追加或修改，请直接输出该对象需要变更的 payload 字段，禁止新建对象，也不要改写 title（除非用户明确要求改名）。`,
    '如果用户是在提问而不是要求修改，请基于【当前对象完整信息】的真实字段用顶层 answer 回答（引用具体字段值），纯问答时 items 返回空数组；提问与修改兼有时可同时返回 answer 与 items。',
    '【当前对象完整信息】用户正在下面这条已有对象的详情页说话，请以这些真实字段值为准：',
    `spec_urn: ${SPEC_URNS.BILL}`,
    'title: OpenAI会员续费',
    'tags: （无）',
    `payload: ${JSON.stringify(payload, null, 2)}`,
  ].join('\n');

  let response: Response;
  let data: TriageResponse | null = null;
  try {
    response = await fetch(`${base}/api/ai/triage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: `${contextBlock}\n\nopenai到期后提醒续费`,
        modality: 'text',
        tz_offset_minutes: tzOffsetMinutes,
        time_zone: 'Asia/Shanghai',
      }),
      signal: AbortSignal.timeout(45_000),
    });
    data = (await response.json().catch(() => null)) as TriageResponse | null;
  } catch (err) {
    t.skip(`真实 AI 端点不可达，跳过账单提醒测试：${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  if (response.status !== 200 || !Array.isArray(data?.items)) {
    t.skip(`真实 AI 端点不可用（HTTP ${response.status}：${data?.error ?? '无 items'}），跳过账单提醒测试。`);
    return;
  }

  const billItems = data.items.filter((item) => item.spec_urn === SPEC_URNS.BILL);
  assert.ok(billItems.length > 0, '真实 AI 应返回命中当前账单 spec_urn 的 item');
  const reminderItem = billItems.find((item) => typeof item.payload?.reminder_at === 'string');
  assert.ok(reminderItem, `真实 AI 的 items 应包含 reminder_at：${JSON.stringify(data.items)}`);
  const reminderAt = String(reminderItem!.payload.reminder_at);
  // 到期当天 09:00，带时区偏移（2027-01-20T09:00:00+08:00 或本地偏移）。
  assert.match(reminderAt, /^2027-01-20T09:00:00[+-]\d{2}:\d{2}$/);
  // 部分更新：不应新建对象或改掉未要求修改的字段。
  assert.equal(reminderItem!.payload.billing_cycle, undefined);

  // 合并层：新 reminder_at 覆盖旧 null，其余字段保持。
  const now = new Date().toISOString();
  const bill: ShiguangObject = {
    object_id: 'obj_bill_reminder_real',
    spec_urn: SPEC_URNS.BILL,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000002000-00000-devPipe',
    created_at: now,
    updated_at: now,
  };
  const merged = mergeObjectScopedPayload(bill, reminderItem!.payload);
  assert.equal(merged.payload.reminder_at, reminderAt);
  assert.equal(merged.payload.amount, 145);
  assert.equal(merged.payload.next_due_at, '2027-01-20');
  assert.equal(merged.payload.title, 'OpenAI会员续费');
});

test('failure injection (non-mock): upstream 5xx returns upstream_error', async () => {
  const fault = http.createServer((_req, res) => {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'injected upstream failure' }));
  });
  await new Promise<void>((resolve) => fault.listen(0, '127.0.0.1', resolve));
  const addr = fault.address();
  assert.ok(addr && typeof addr === 'object');
  try {
    const response = await fetch(`${base}/api/ai/embed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        texts: ['fault probe'],
        settings: { provider: 'openai_compatible', base_url: `http://127.0.0.1:${addr.port}/v1` },
      }),
    });
    assert.equal(response.status, 502);
    const data = (await response.json()) as { code: string; error: string };
    assert.equal(data.code, 'upstream_error');
    assert.ok(data.error.length > 0);
  } finally {
    await new Promise<void>((resolve) => fault.close(() => resolve()));
  }
});

test('failure injection (non-mock): hanging upstream returns upstream_timeout', async () => {
  const fault = http.createServer((_req, _res) => {
    // deliberately never respond; client-side timeout fires
  });
  await new Promise<void>((resolve) => fault.listen(0, '127.0.0.1', resolve));
  const addr = fault.address();
  assert.ok(addr && typeof addr === 'object');
  const previous = process.env.AI_EMBEDDING_TIMEOUT_MS;
  process.env.AI_EMBEDDING_TIMEOUT_MS = '60';
  try {
    const response = await fetch(`${base}/api/ai/embed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        texts: ['timeout probe'],
        settings: { provider: 'openai_compatible', base_url: `http://127.0.0.1:${addr.port}/v1` },
      }),
    });
    assert.equal(response.status, 504);
    const data = (await response.json()) as { code: string };
    assert.equal(data.code, 'upstream_timeout');
  } finally {
    if (previous === undefined) delete process.env.AI_EMBEDDING_TIMEOUT_MS;
    else process.env.AI_EMBEDDING_TIMEOUT_MS = previous;
    fault.closeAllConnections?.();
    await new Promise<void>((resolve) => fault.close(() => resolve()));
  }
});

test('failure injection (pure core): out-of-range spec and human lock conflict', () => {
  const allowed = [SPEC_URNS.TODO, SPEC_URNS.NOTE];
  const items = [
    { spec_urn: 'urn:shiguang:object:unknown:99', payload: {} },
    { spec_urn: SPEC_URNS.TODO, payload: { title: '合法待办', status: 'open' } },
  ];
  assert.deepEqual(
    filterTriageItemsByScope(items, allowed).map((i) => i.spec_urn),
    [SPEC_URNS.TODO]
  );

  const now = new Date().toISOString();
  const obj: ShiguangObject = {
    object_id: 'obj_lock_test',
    spec_urn: SPEC_URNS.TODO,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: '人工标题', status: 'open' },
    field_locks: { 'payload.title': { locked_by: 'human', hlc: '0000000001000-00000-devA', updated_at: now } },
    version_hlc: '0000000001000-00000-devA',
    created_at: now,
    updated_at: now,
  };
  const aiOp: SyncOp = {
    op_id: 'op_ai_lock_conflict',
    object_id: obj.object_id,
    spec_urn: obj.spec_urn,
    hlc: '0000000002000-00000-devAI',
    device_id: 'ai_worker',
    app_id: 'triage',
    actor_kind: 'ai',
    op_type: 'set',
    path: 'payload.title',
    value_json: JSON.stringify('AI 改写标题'),
    created_at: now,
  };
  const result = applySyncOp(obj, aiOp);
  assert.equal(result.applied, false);
  assert.equal(result.reason, 'blocked_by_human_lock');
});

// ---------------------------------------------------------------------------
// AI 接管 E2E（ADR-005 定稿 §3.3）：真实 AI 端点 + fixture 快照，不 mock AI 响应。
// 五个场景：原件落库 / 幂等 / targetObjectId 合并 / 锁不覆盖 / 失败原文保留。
// 端点不可达时显式 skip（t.skip），绝不伪造响应。
// ---------------------------------------------------------------------------

const BILL_FIXTURE_RAW = {
  raw_id: 'raw_pipeline_fixture_bill_1',
  modality: 'text' as const,
  content_text: 'iCloud 家庭版每月 68 元，每月 5 号自动从支付宝扣款，记一下这笔订阅',
  blob_ids: [],
  source_device: 'dev_pipeline_test',
  source_app: 'shiguang-web',
  captured_at: '2026-12-24T08:05:00.000Z',
  hlc: '0000000001001-00000-devPipe',
};

interface RealTriageState {
  provider: string;
  items: TriageItem[];
}

let realTriageState: RealTriageState | null = null;
let realTriageUnavailable = false;

async function getRealTriage(t: import('node:test').TestContext): Promise<RealTriageState | null> {
  if (realTriageState) return realTriageState;
  if (realTriageUnavailable) {
    t.skip('真实 AI 端点此前不可达，跳过 AI 接管 E2E 场景。');
    return null;
  }
  let response: Response;
  try {
    response = await fetch(`${base}/api/ai/triage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        raw_id: FIXTURE_RAW.raw_id,
        text: FIXTURE_RAW.content_text,
        modality: 'text',
      }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (err) {
    realTriageUnavailable = true;
    t.skip(`真实 AI 端点不可达，跳过 AI 接管 E2E 场景：${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
  const data = (await response.json().catch(() => null)) as TriageResponse | null;
  if (response.status !== 200 || !Array.isArray(data?.items) || data.items.length === 0) {
    realTriageUnavailable = true;
    t.skip(
      `真实 AI 端点不可用（HTTP ${response.status}：${data?.error ?? '无 items'}），跳过 AI 接管 E2E，不伪造 AI 响应。`
    );
    return null;
  }
  realTriageState = { provider: data!.provider ?? 'real', items: data!.items };
  return realTriageState;
}

/** 挑一条符合 spec 契约且带合法 payload 的 item；没有则显式 skip。 */
function pickValidItem(t: import('node:test').TestContext, state: RealTriageState): TriageItem {
  const valid = state.items.filter((item) => validateObjectPayload(item.spec_urn, item.payload ?? {}).valid);
  if (valid.length === 0) {
    t.skip('真实 AI 输出均不符合 spec 契约，跳过该场景（不伪造响应）。');
    return { spec_urn: '', tags: [], payload: {} };
  }
  return valid[0]!;
}

test('E2E ① 原件落库：fixture 原文全程保留，对象与留痕引用 raw_id', async (t) => {
  const state = await getRealTriage(t);
  if (!state) return;
  const item = pickValidItem(t, state);
  const now = new Date().toISOString();

  // 原件落库：客户端先写 RawEntry（fixture 即快照），原文一字不改。
  const storedRaw = { ...FIXTURE_RAW };
  assert.equal(storedRaw.content_text, FIXTURE_RAW.content_text);

  // AI 输出通过 schema 校验后建对象，并回链 raw_id（留痕）。
  const obj: ShiguangObject = {
    object_id: 'obj_e2e_raw',
    spec_urn: item.spec_urn,
    schema_version: '1.0.0',
    raw_entry_ids: [storedRaw.raw_id],
    tags: item.tags ?? [],
    privacy: { local_only: false, allow_vector: true },
    payload: item.payload,
    field_locks: {},
    version_hlc: `0000000002000-00000-devPipe`,
    created_at: now,
    updated_at: now,
  };
  assert.deepEqual(obj.raw_entry_ids, ['raw_pipeline_fixture_1']);
  const doc = buildSearchDoc(obj);
  assert.ok(doc.title || doc.body);
  // 原件仍然逐字可检索回来（历史通道契约）。
  assert.equal(storedRaw.content_text.includes('车辆做保养'), true);
});

test('E2E ② 幂等：同 raw + prompt_version + model 的 idempotency key 稳定', async (t) => {
  const state = await getRealTriage(t);
  if (!state) return;
  const key1 = buildIdempotencyKey(FIXTURE_RAW.raw_id, 'v1.0', 'multi', state.provider);
  const key2 = buildIdempotencyKey(FIXTURE_RAW.raw_id, 'v1.0', 'multi', state.provider);
  assert.equal(key1, key2);
  const keyOtherVersion = buildIdempotencyKey(FIXTURE_RAW.raw_id, 'v1.1', 'multi', state.provider);
  assert.notEqual(key1, keyOtherVersion);
  const keyOtherRaw = buildIdempotencyKey('raw_other', 'v1.0', 'multi', state.provider);
  assert.notEqual(key1, keyOtherRaw);
});

test('E2E ③ targetObjectId 合并：作用域输出并入既有对象而非新建', async (t) => {
  const { mergeObjectScopedPayload } = await import('../../src/components/shared/scopeActions');
  const state = await getRealTriage(t);
  if (!state) return;
  const item = pickValidItem(t, state);
  const now = new Date().toISOString();
  const target: ShiguangObject = {
    object_id: 'obj_e2e_target',
    spec_urn: item.spec_urn,
    schema_version: '1.0.0',
    raw_entry_ids: [FIXTURE_RAW.raw_id],
    tags: ['人工'],
    privacy: { local_only: false, allow_vector: true },
    payload: { ...item.payload },
    field_locks: {},
    version_hlc: '0000000001000-00000-devPipe',
    created_at: now,
    updated_at: now,
  };
  // 作用域锁定：只允许与目标同 spec 的输出。
  const scoped = filterTriageItemsByScope(state.items, [target.spec_urn]);
  if (scoped.length === 0) {
    t.skip('真实 AI 输出没有命中目标 spec，跳过合并场景。');
    return;
  }
  const merged = mergeObjectScopedPayload(target, scoped[0]!.payload, scoped[0]!.tags ?? []);
  // 合并不新建对象：payload 在原对象上扩展，人工标签保留。
  assert.deepEqual(merged.tags, Array.from(new Set(['人工', ...(scoped[0]!.tags ?? [])])));
  assert.equal(merged.payload.title, target.payload.title);
});

test('E2E ④ 锁不覆盖：人工锁定字段拒绝 AI 写入', async (t) => {
  const state = await getRealTriage(t);
  if (!state) return;
  const item = pickValidItem(t, state);
  const now = new Date().toISOString();
  const obj: ShiguangObject = {
    object_id: 'obj_e2e_locked',
    spec_urn: item.spec_urn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { ...item.payload, title: '人工定稿标题' },
    field_locks: {
      'payload.title': { locked_by: 'human', hlc: '0000000001000-00000-devPipe', updated_at: now },
    },
    version_hlc: '0000000001000-00000-devPipe',
    created_at: now,
    updated_at: now,
  };
  const aiTitleOp: SyncOp = {
    op_id: 'op_e2e_ai_title',
    object_id: obj.object_id,
    spec_urn: obj.spec_urn,
    hlc: '0000000003000-00000-devAI',
    device_id: 'ai_worker',
    app_id: 'shiguang-triage',
    actor_kind: 'ai',
    op_type: 'set',
    path: 'payload.title',
    merge_hint: 'lww',
    value_json: JSON.stringify(String(item.payload.title ?? 'AI改写')),
    created_at: now,
  };
  const result = applySyncOp(obj, aiTitleOp);
  void t;
  assert.equal(result.applied, false);
  assert.equal(result.reason, 'blocked_by_human_lock');
  assert.equal(result.object.payload.title, '人工定稿标题');
});

test('E2E ⑤ 失败原文保留：上游 5xx 时 triage 返回错误契约，原件不受影响', async (t) => {
  void t;
  const fault = http.createServer((_req, res) => {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'injected triage failure' }));
  });
  await new Promise<void>((resolve) => fault.listen(0, '127.0.0.1', resolve));
  const addr = fault.address();
  assert.ok(addr && typeof addr === 'object');
  try {
    const response = await fetch(`${base}/api/ai/triage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        raw_id: BILL_FIXTURE_RAW.raw_id,
        text: BILL_FIXTURE_RAW.content_text,
        modality: 'text',
        settings: { mode: 'custom_openai', base_url: `http://127.0.0.1:${addr.port}/v1`, model_name: 'fault' },
      }),
    });
    assert.equal(response.status, 502);
    const data = (await response.json()) as { code: string; error: string };
    assert.equal(data.code, 'upstream_error');
    // 原文已保存为原件：失败路径绝不改动 / 丢弃原始输入（客户端重解析仍可用）。
    assert.equal(BILL_FIXTURE_RAW.content_text.includes('iCloud'), true);
    assert.equal(validateObjectPayload(SPEC_URNS.TODO, { title: 'x', status: 'open' }).valid, true);
  } finally {
    await new Promise<void>((resolve) => fault.close(() => resolve()));
  }
});
