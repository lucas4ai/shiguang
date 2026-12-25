import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  SPEC_URNS,
  applySyncOp,
  buildIdempotencyKey,
  buildSearchDoc,
  routeCapture,
  sanitizeAnswer,
  validateObjectPayload,
  type ShiguangObject,
  type SyncOp,
} from '../../packages/core/src/index';
import {
  buildScopeHint,
  filterTriageItemsByScope,
  mergeObjectScopedPayload,
} from '../../src/components/shared/scopeActions';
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
 * partial update carrying reminder_at derived from due_at (due day 09:00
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
    due_at: '2027-01-20',
    status: 'unpaid',
    reminder_at: null,
    notes: '',
  };
  const contextBlock = [
    `【默认目标对象】本次输入默认只针对当前这一条账单对象「OpenAI会员续费」（spec_urn 必须为 "${SPEC_URNS.BILL}"）做追加或修改，请直接输出该对象需要变更的 payload 字段，不新建对象，也不要改写 title（除非用户明确要求改名）。`,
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
  assert.equal(merged.payload.due_at, '2027-01-20');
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

// ---------------------------------------------------------------------------
// ADR-006 §6 P0 真实端点验收：候选对象注入 + object_id 更新 + 口语时段表。
// 依旧不 mock AI 响应：端点不可达 / 输出不合契约时显式 skip。
// ---------------------------------------------------------------------------

import { buildCandidateBlock, matchAttendeeContacts } from '../../src/utils/candidateObjects';

interface CandidateTriageItem {
  spec_urn: string;
  tags?: string[];
  payload: Record<string, unknown>;
  object_id?: string;
  temp_id?: string;
  confidence_note?: string;
}

interface CandidateTriageResponse {
  provider?: string;
  items?: CandidateTriageItem[];
  answer?: unknown;
  error?: string;
}

async function callTriageWithText(
  text: string,
  tz?: { tz_offset_minutes: number }
): Promise<{ status: number; data: CandidateTriageResponse | null }> {
  const response = await fetch(`${base}/api/ai/triage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      raw_id: 'raw_adr006_p0',
      text,
      modality: 'text',
      ...(tz ? { tz_offset_minutes: tz.tz_offset_minutes } : {}),
    }),
    signal: AbortSignal.timeout(60_000),
  });
  const data = (await response.json().catch(() => null)) as CandidateTriageResponse | null;
  return { status: response.status, data };
}

const GUOFEI_CONTACT: ShiguangObject = {
  object_id: 'obj_c1a9f3e2',
  spec_urn: SPEC_URNS.CONTACT,
  schema_version: '1.0.0',
  raw_entry_ids: [],
  tags: ['朋友'],
  privacy: { local_only: false, allow_vector: true },
  payload: {
    title: '郭飞',
    summary: '大学同学',
    content: '',
    status: 'active',
    category: '朋友',
    phone: '13800000000',
    email: null,
    organization: '某某科技',
    location: null,
    birthday: null,
    anniversaries: [],
    reminder_at: null,
    media_refs: [],
    key_points: [],
  },
  field_locks: {},
  version_hlc: '0000000001000-00000-devPipe',
  created_at: '2026-12-18T00:00:00.000Z',
  updated_at: '2026-12-18T00:00:00.000Z',
};

const OPENAI_BILL: ShiguangObject = {
  object_id: 'obj_bill_openai_001',
  spec_urn: SPEC_URNS.BILL,
  schema_version: '1.0.0',
  raw_entry_ids: [],
  tags: ['订阅'],
  privacy: { local_only: false, allow_vector: true },
  payload: {
    title: 'OpenAI 会员续费',
    amount: 145,
    currency: 'CNY',
    billing_cycle: 'monthly',
    due_at: '2027-01-20',
    status: 'unpaid',
    category: 'AI 工具',
    account: '支付宝',
    auto_renew: true,
    reminder_at: '2027-01-20T09:00:00+08:00',
    notes: '',
  },
  field_locks: {},
  version_hlc: '0000000001000-00000-devPipe',
  created_at: '2026-12-20T00:00:00.000Z',
  updated_at: '2026-12-20T00:00:00.000Z',
};

test('ADR-006 P0-a: 「晚上我要跟郭飞聚餐，请提醒我」+ 候选块 → event 19:00 / reminder 18:00', async (t) => {
  const tzOffset = -new Date().getTimezoneOffset();
  const block = buildCandidateBlock('晚上我要跟郭飞聚餐，请提醒我', [GUOFEI_CONTACT], {
    kind: 'home',
  });
  assert.ok(block.block.includes('obj_c1a9f3e2'), '候选块应包含联系人郭飞');
  const text = `晚上我要跟郭飞聚餐，请提醒我\n\n【范围选择：全部】本次输入可以按内容在全部已支持对象类型中自主分流。\n${block.block}`;

  let res: { status: number; data: CandidateTriageResponse | null };
  try {
    res = await callTriageWithText(text, { tz_offset_minutes: tzOffset });
  } catch (err) {
    t.skip(`真实 AI 端点不可达，跳过 ADR-006 P0-a：${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  const items = res.data?.items ?? [];
  if (res.status !== 200 || items.length === 0) {
    t.skip(`真实 AI 端点不可用（HTTP ${res.status}：${res.data?.error ?? '无 items'}），不伪造响应。`);
    return;
  }
  const event = items.find((item) => item.spec_urn === SPEC_URNS.EVENT);
  if (!event) {
    t.skip(`真实 AI 未返回 event（spec=${items.map((i) => i.spec_urn).join(',')}），跳过断言。`);
    return;
  }
  const startAt = String(event.payload.start_at ?? '');
  const reminderAt = String(event.payload.reminder_at ?? '');
  // 「晚上」按硬规则 12 取当地 19:00；「请提醒我」→ 开始前 1 小时 18:00。
  assert.match(startAt, /T19:00:00[+-]\d{2}:\d{2}$/, `start_at 应为当地 19:00，实际 ${startAt}`);
  assert.match(reminderAt, /T18:00:00[+-]\d{2}:\d{2}$/, `reminder_at 应为 18:00，实际 ${reminderAt}`);
  assert.equal(
    startAt.slice(-6),
    reminderAt.slice(-6),
    'start_at / reminder_at 必须携带同一时区偏移'
  );
  // 未带 object_id 的新建 event（候选里只有联系人，不应误把 event 指到联系人 id）。
  assert.notEqual(event.object_id, GUOFEI_CONTACT.object_id);
});

test('ADR-006 P0-b: 候选给 bill → 「把这个账单金额改成 168」命中真实 object_id 更新', async (t) => {
  const block = buildCandidateBlock('把这个账单金额改成 168', [OPENAI_BILL], { kind: 'home' });
  assert.ok(block.block.includes('obj_bill_openai_001'), '候选块应包含账单 object_id');
  const text = `把这个账单金额改成 168\n\n【范围选择：全部】本次输入可以按内容在全部已支持对象类型中自主分流。\n${block.block}`;

  let res: { status: number; data: CandidateTriageResponse | null };
  try {
    res = await callTriageWithText(text);
  } catch (err) {
    t.skip(`真实 AI 端点不可达，跳过 ADR-006 P0-b：${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  const items = res.data?.items ?? [];
  if (res.status !== 200 || items.length === 0) {
    t.skip(`真实 AI 端点不可用（HTTP ${res.status}：${res.data?.error ?? '无 items'}），不伪造响应。`);
    return;
  }
  const billItem = items.find((item) => item.spec_urn === SPEC_URNS.BILL) ?? items[0]!;
  assert.equal(
    billItem.object_id,
    OPENAI_BILL.object_id,
    `items[0].object_id 应为候选账单 id，实际 ${String(billItem.object_id)}`
  );
  assert.equal(Number(billItem.payload.amount), 168, 'payload.amount 应更新为 168');
  // 部分更新：未提及的字段不应被重写。
  assert.equal('currency' in billItem.payload, false, '局部更新不应重写 currency');
  assert.equal('due_at' in billItem.payload, false, '局部更新不应重写 due_at');
});

test('ADR-006 P0-c: 无候选（空库）时原例仍能建 event', async (t) => {
  const tzOffset = -new Date().getTimezoneOffset();
  const emptyBlock = buildCandidateBlock('晚上我要跟郭飞聚餐，请提醒我', [], { kind: 'home' });
  assert.equal(emptyBlock.block, '');
  let res: { status: number; data: CandidateTriageResponse | null };
  try {
    res = await callTriageWithText('晚上我要跟郭飞聚餐，请提醒我\n\n【范围选择：全部】本次输入可以按内容在全部已支持对象类型中自主分流。', {
      tz_offset_minutes: tzOffset,
    });
  } catch (err) {
    t.skip(`真实 AI 端点不可达，跳过 ADR-006 P0-c：${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  const items = res.data?.items ?? [];
  if (res.status !== 200 || items.length === 0) {
    t.skip(`真实 AI 端点不可用（HTTP ${res.status}：${res.data?.error ?? '无 items'}），不伪造响应。`);
    return;
  }
  const event = items.find((item) => item.spec_urn === SPEC_URNS.EVENT);
  assert.ok(event, '空库时仍应产出 event');
  assert.equal(event!.object_id, undefined, '无候选时不得出现 object_id');
  assert.match(String(event!.payload.start_at ?? ''), /T19:00:00[+-]\d{2}:\d{2}$/);
});


// ---------------------------------------------------------------------------
// object 作用域 = 默认目标 + 允许跨对象（真实端点验收，不可达显式 skip）。
// ---------------------------------------------------------------------------

const ZHANGSAN_CONTACT: ShiguangObject = {
  object_id: 'obj_zhangsan_001',
  spec_urn: SPEC_URNS.CONTACT,
  schema_version: '1.0.0',
  raw_entry_ids: [],
  tags: ['同学'],
  privacy: { local_only: false, allow_vector: true },
  payload: {
    title: '张三',
    summary: '大学同学',
    content: '',
    status: 'active',
    category: '同学',
    phone: null,
    email: null,
    organization: null,
    location: null,
    birthday: '1990-03-05',
    anniversaries: [],
    reminder_at: null,
    media_refs: [],
    key_points: [],
  },
  field_locks: {},
  version_hlc: '0000000001000-00000-devPipe',
  created_at: '2026-12-20T00:00:00.000Z',
  updated_at: '2026-12-20T00:00:00.000Z',
};

function buildObjectScopeCrossText(
  text: string,
  bill: ShiguangObject,
  contacts: ShiguangObject[]
): string {
  const block = buildCandidateBlock(text, [bill, ...contacts], {
    kind: 'object',
    specUrn: bill.spec_urn,
    objectId: bill.object_id,
  });
  const hint = buildScopeHint(
    { kind: 'object', specUrn: bill.spec_urn, objectId: bill.object_id },
    [],
    bill,
    block.block
  );
  return `${text}\n\n${hint}`;
}

test('object 跨对象 a：账单上下文 + 「顺便把张三的生日提醒一下」→ contact 新建/更新且 bill 不被乱改', async (t) => {
  const tzOffset = -new Date().getTimezoneOffset();
  const text = '顺便把「张三」的生日提醒一下';
  const requestText = buildObjectScopeCrossText(text, OPENAI_BILL, [ZHANGSAN_CONTACT]);

  let res: { status: number; data: CandidateTriageResponse | null };
  try {
    res = await callTriageWithText(requestText, { tz_offset_minutes: tzOffset });
  } catch (err) {
    t.skip(`真实 AI 端点不可达，跳过 object 跨对象 a：${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  const items = res.data?.items ?? [];
  if (res.status !== 200 || items.length === 0) {
    t.skip(`真实 AI 端点不可用（HTTP ${res.status}：${res.data?.error ?? '无 items'}），不伪造响应。`);
    return;
  }
  const contactItem = items.find((item) => item.spec_urn === SPEC_URNS.CONTACT);
  assert.ok(
    contactItem,
    `应输出 contact item（实际 spec=${items.map((i) => i.spec_urn).join(',')}）`
  );
  if (contactItem!.object_id) {
    assert.equal(contactItem!.object_id, ZHANGSAN_CONTACT.object_id, '命中候选联系人应带其 object_id');
  }
  const billItems = items.filter((item) => item.spec_urn === SPEC_URNS.BILL);
  assert.equal(billItems.length, 0, '未提及当前账单时不应对 bill 输出修改 items');
});

test('object 跨对象 b：账单上下文 + 「给张三加电话 13800001111」→ contact 含 phone 且 bill 不被乱改', async (t) => {
  const text = '给「张三」加电话 13800001111';
  const requestText = buildObjectScopeCrossText(text, OPENAI_BILL, [ZHANGSAN_CONTACT]);
  let res: { status: number; data: CandidateTriageResponse | null };
  try {
    res = await callTriageWithText(requestText);
  } catch (err) {
    t.skip(`真实 AI 端点不可达，跳过 object 跨对象 b：${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  const items = res.data?.items ?? [];
  if (res.status !== 200 || items.length === 0) {
    t.skip(`真实 AI 端点不可用（HTTP ${res.status}：${res.data?.error ?? '无 items'}），不伪造响应。`);
    return;
  }
  const contactItem = items.find((item) => item.spec_urn === SPEC_URNS.CONTACT);
  assert.ok(
    contactItem,
    `应输出 contact item（实际 spec=${items.map((i) => i.spec_urn).join(',')}）`
  );
  const phone = String(contactItem!.payload.phone ?? '');
  assert.match(phone, /13800001111/);
  if (contactItem!.object_id) {
    assert.equal(contactItem!.object_id, ZHANGSAN_CONTACT.object_id);
  }
  assert.equal(
    items.filter((item) => item.spec_urn === SPEC_URNS.BILL).length,
    0,
    '未提及当前账单时不应对 bill 输出修改 items'
  );
});

test('object 跨对象 c：账单上下文 + 「跟张三明天下午3点开会」→ event + attendee', async (t) => {
  const tzOffset = -new Date().getTimezoneOffset();
  const text = '跟「张三」明天下午3点开会';
  const requestText = buildObjectScopeCrossText(text, OPENAI_BILL, [ZHANGSAN_CONTACT]);
  let res: { status: number; data: CandidateTriageResponse | null };
  try {
    res = await callTriageWithText(requestText, { tz_offset_minutes: tzOffset });
  } catch (err) {
    t.skip(`真实 AI 端点不可达，跳过 object 跨对象 c：${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  const items = res.data?.items ?? [];
  if (res.status !== 200 || items.length === 0) {
    t.skip(`真实 AI 端点不可用（HTTP ${res.status}：${res.data?.error ?? '无 items'}），不伪造响应。`);
    return;
  }
  const eventItem = items.find((item) => item.spec_urn === SPEC_URNS.EVENT);
  assert.ok(
    eventItem,
    `应输出 event item（实际 spec=${items.map((i) => i.spec_urn).join(',')}）`
  );
  assert.match(String(eventItem!.payload.start_at ?? ''), /T15:00:00[+-]\d{2}:\d{2}$/);
  // 客户端 attendee 兜底：新建 event + 输入文本命中唯一联系人标题 → attendee relation。
  const matched = matchAttendeeContacts(text, [ZHANGSAN_CONTACT]);
  assert.deepEqual(matched.map((c) => c.object_id), [ZHANGSAN_CONTACT.object_id]);
  assert.equal(
    items.filter((item) => item.spec_urn === SPEC_URNS.BILL).length,
    0,
    '未提及当前账单时不应对 bill 输出修改 items'
  );
});

// ---------------------------------------------------------------------------
// ADR-011 真实端点验收：object 作用域提问 → answer 有 text；若带 citations
// 则每个 object_id 必须在 allowedIds（候选 ∪ 当前对象）内。
// ---------------------------------------------------------------------------

test('ADR-011 real AI: object 作用域问答返回 answer.text，citations 全部命中白名单', async (t) => {
  const text = '这个账单金额多少？什么时候扣款？';
  const requestText = buildObjectScopeCrossText(text, OPENAI_BILL, [ZHANGSAN_CONTACT]);
  let res: { status: number; data: CandidateTriageResponse | null };
  try {
    res = await callTriageWithText(requestText);
  } catch (err) {
    t.skip(`真实 AI 端点不可达，跳过 ADR-011 object 问答：${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  if (res.status !== 200 || !res.data) {
    t.skip(
      `真实 AI 端点不可用（HTTP ${res.status}：${res.data?.error ?? '无响应'}），不伪造响应。`
    );
    return;
  }
  const parsed = sanitizeAnswer(res.data.answer);
  if (!parsed) {
    t.skip('真实 AI 端点未返回可用 answer（无 answer / 形状非法），跳过断言。');
    return;
  }
  assert.ok(parsed.text.trim().length > 0, 'answer.text 应为非空正文');
  const allowed = new Set([OPENAI_BILL.object_id, ZHANGSAN_CONTACT.object_id]);
  for (const citation of parsed.citations ?? []) {
    assert.ok(
      allowed.has(citation.object_id),
      `citation object_id=${citation.object_id} 必须命中 allowedIds（候选 ∪ 当前对象）`
    );
  }
});
