import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  PREFERENCE_DISTILL_LIMITS,
  buildDistillUserText,
  parseDistillResponse,
  sanitizeDistillLogs,
  toDistillFeedbackLog,
} from './preferences';
import { createApp, type ApiErrorBody } from './app';

/**
 * 偏好提炼（ADR-014）契约测试。
 *
 * - 形状 / 白名单 / 非法 JSON：纯函数用例，不碰网络；
 * - HTTP 契约：空反馈数组、无可用证据、上游 5xx → 502 `upstream_error`；
 * - 真实端点用例遵守 skip 约定，**绝不 mock 模型响应、绝不伪造偏好**。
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

async function postJson(
  route: string,
  body: unknown
): Promise<{ status: number; data: ApiErrorBody | Record<string, unknown> }> {
  const response = await fetch(`${base}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await response.json()) as ApiErrorBody | Record<string, unknown>;
  return { status: response.status, data };
}

function makeLog(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    log_id: 'log_1',
    created_at: '2026-01-01T10:00:00.000Z',
    mode: 'triage',
    scope_kind: 'home',
    input_text: '明天下午三点和张博士开会',
    feedback: { verdict: 'wrong', note: '提醒时间设错了，应该提前一天' },
    ...overrides,
  };
}

/* -------------------------------------------------------------------------- *
 * 形状清洗
 * -------------------------------------------------------------------------- */

test('toDistillFeedbackLog：只接受 wrong/unsure 且带说明，丢弃对象全文', () => {
  assert.equal(toDistillFeedbackLog(null), null);
  assert.equal(toDistillFeedbackLog('x'), null);
  assert.equal(toDistillFeedbackLog({ log_id: '' }), null);
  // 👍 是正例，不构成「该改什么」的证据。
  assert.equal(toDistillFeedbackLog(makeLog({ feedback: { verdict: 'ok', note: '很好' } })), null);
  assert.equal(toDistillFeedbackLog(makeLog({ feedback: { verdict: 'wrong' } })), null);

  const cleaned = toDistillFeedbackLog(
    makeLog({
      scope_label: '笔记 · 周会纪要',
      request: { path: '/api/ai/triage', payload_chars: 9999 },
      response: {
        answer: '已创建',
        steps: ['创建 note', 'x'.repeat(400)],
        corrections: ['拒绝 paid_at'],
        error: '超时',
      },
      result: { summary: '新建 1 条', created_ids: ['obj_1'] },
      payload: { title: '私密标题' },
    })
  );
  assert.ok(cleaned);
  assert.equal(cleaned!.log_id, 'log_1');
  assert.equal(cleaned!.verdict, 'wrong');
  assert.equal(cleaned!.note, '提醒时间设错了，应该提前一天');
  assert.equal(cleaned!.scope_label, '笔记 · 周会纪要');
  assert.equal(cleaned!.request_path, '/api/ai/triage');
  assert.ok(cleaned!.response_summary?.length);
  // 对象全文 / 请求体量 / 创建 id 一律不出现在模型入参里。
  const serialized = JSON.stringify(cleaned);
  assert.ok(!serialized.includes('私密标题'));
  assert.ok(!serialized.includes('payload_chars'));
  assert.ok(!serialized.includes('obj_1'));
  // 长行按上限截断。
  for (const line of cleaned!.response_summary ?? []) {
    assert.ok(Array.from(line).length <= PREFERENCE_DISTILL_LIMITS.responseLineText + 4);
  }
});

test('sanitizeDistillLogs：按 log_id 去重并限 50 条', () => {
  assert.deepEqual(sanitizeDistillLogs(null), []);
  assert.deepEqual(sanitizeDistillLogs({}), []);
  const logs = sanitizeDistillLogs([
    makeLog({ log_id: 'log_a' }),
    makeLog({ log_id: 'log_a' }),
    makeLog({ log_id: 'log_b' }),
    makeLog({ log_id: 'log_ok', feedback: { verdict: 'ok', note: '好' } }),
  ]);
  assert.deepEqual(
    logs.map((log) => log.log_id),
    ['log_a', 'log_b']
  );
  const many = sanitizeDistillLogs(
    Array.from({ length: 80 }, (_, i) => makeLog({ log_id: `log_${i}` }))
  );
  assert.equal(many.length, PREFERENCE_DISTILL_LIMITS.logs);
});

test('parseDistillResponse：evidence 必须来自入参白名单，非法 JSON 抛错', () => {
  const parsed = parseDistillResponse(
    '{"preferences":[{"kind":"timing","text":"提醒提前一天","evidence_log_ids":["log_a"]}]}',
    ['log_a']
  );
  assert.equal(parsed.preferences.length, 1);
  assert.equal(parsed.rejected, 0);

  // 编造 evidence：整条候选丢弃（不静默删掉证据保留结论）。
  const ghost = parseDistillResponse(
    '{"preferences":[{"kind":"timing","text":"提醒提前一天","evidence_log_ids":["log_a","log_ghost"]}]}',
    ['log_a']
  );
  assert.equal(ghost.preferences.length, 0);
  assert.equal(ghost.rejected, 1);

  // 空数组合法（模型认为归纳不出可复用偏好）。
  const empty = parseDistillResponse('{"preferences":[]}', ['log_a']);
  assert.deepEqual(empty.preferences, []);
  assert.equal(empty.rejected, 0);

  // 缺 preferences 字段按空处理，不乱抛。
  assert.deepEqual(parseDistillResponse('{"other":1}', ['log_a']).preferences, []);

  // 非 JSON → 抛错（路由映射 502，绝不返回编造偏好）。
  assert.throws(() => parseDistillResponse('不是 JSON', ['log_a']));
});

test('buildDistillUserText：紧凑证据列表，空入参有明确提示', () => {
  assert.equal(buildDistillUserText([]), '（本次没有可用的反馈证据）');
  const logs = sanitizeDistillLogs([makeLog({ log_id: 'log_a' })]);
  const text = buildDistillUserText(logs);
  assert.ok(text.includes('log_id: log_a'));
  assert.ok(text.includes('verdict: wrong'));
  assert.ok(text.includes('用户说明: 提醒时间设错了，应该提前一天'));
  assert.ok(text.includes('用户输入: 明天下午三点和张博士开会'));
  assert.ok(text.startsWith('共 1 条反馈日志'));
});

/* -------------------------------------------------------------------------- *
 * HTTP 契约
 * -------------------------------------------------------------------------- */

test('POST /api/ai/preferences/distill：空反馈 / 无证据 → 200 空候选且不调模型', async () => {
  const empty = await postJson('/api/ai/preferences/distill', { feedback_logs: [] });
  assert.equal(empty.status, 200);
  assert.deepEqual((empty.data as { preferences: unknown[] }).preferences, []);
  assert.equal((empty.data as { considered: number }).considered, 0);

  const nonArray = await postJson('/api/ai/preferences/distill', { feedback_logs: 'nope' });
  assert.equal(nonArray.status, 200);
  assert.deepEqual((nonArray.data as { preferences: unknown[] }).preferences, []);

  // 只有 👍 的日志不构成证据（不该打模型）。
  const onlyOk = await postJson('/api/ai/preferences/distill', {
    feedback_logs: [makeLog({ feedback: { verdict: 'ok', note: '很好' } })],
  });
  assert.equal(onlyOk.status, 200);
  assert.equal((onlyOk.data as { considered: number }).considered, 0);
  assert.deepEqual((onlyOk.data as { preferences: unknown[] }).preferences, []);
});

test('POST /api/ai/preferences/distill：上游 5xx → 502 upstream_error（不伪造偏好）', async () => {
  const fault = http.createServer((_req, res) => {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'injected distill failure' }));
  });
  await new Promise<void>((resolve) => fault.listen(0, '127.0.0.1', resolve));
  const addr = fault.address();
  assert.ok(addr && typeof addr === 'object');
  try {
    const { status, data } = await postJson('/api/ai/preferences/distill', {
      feedback_logs: [makeLog()],
      settings: {
        mode: 'custom_openai',
        base_url: `http://127.0.0.1:${addr.port}/v1`,
        model_name: 'distill-probe',
      },
    });
    assert.equal(status, 502);
    const body = data as ApiErrorBody;
    assert.equal(body.code, 'upstream_error');
    assert.ok(typeof body.error === 'string' && body.error.length > 0);
    // 错误响应里绝不能带 preferences（客户端据此判断「提炼失败」）。
    assert.equal((data as { preferences?: unknown }).preferences, undefined);
  } finally {
    await new Promise<void>((resolve) => fault.close(() => resolve()));
  }
});

test('POST /api/ai/preferences/distill：非法 settings 仍是 4xx/5xx 且不带候选', async () => {
  const { status, data } = await postJson('/api/ai/preferences/distill', {
    feedback_logs: [makeLog()],
    settings: { mode: 'custom_openai', base_url: 'file:///etc/passwd', model_name: 'x' },
  });
  assert.ok(status >= 400);
  assert.equal((data as { preferences?: unknown }).preferences, undefined);
  assert.ok(typeof (data as ApiErrorBody).code === 'string');
});

test('POST /api/ai/preferences/distill：真实端点归纳（不可达则显式 skip）', async (t) => {
  const { status, data } = await postJson('/api/ai/preferences/distill', {
    feedback_logs: [
      makeLog({
        log_id: 'log_real_1',
        input_text: '明天下午三点和张博士开会',
        feedback: { verdict: 'wrong', note: '提醒时间设错了，应该提前一天而不是提前 30 分钟' },
      }),
      makeLog({
        log_id: 'log_real_2',
        input_text: '下周要去上海出差三天',
        feedback: { verdict: 'unsure', note: '提醒还是没提前一天，时间不太好' },
      }),
    ],
  });
  if (status !== 200) {
    t.skip(
      `真实 AI 端点不可用（HTTP ${status}：${(data as ApiErrorBody).error ?? '无错误信息'}），跳过偏好提炼用例（不伪造偏好）。`
    );
    return;
  }
  const body = data as {
    preferences?: Array<{ kind?: string; text?: string; evidence_log_ids?: string[] }>;
    considered?: number;
  };
  assert.equal(body.considered, 2);
  assert.ok(Array.isArray(body.preferences));
  // 允许模型归纳不出偏好（空数组合法），但一旦给出就必须满足契约。
  for (const pref of body.preferences ?? []) {
    assert.ok(
      ['naming', 'format', 'scope', 'timing', 'tone', 'routing'].includes(pref.kind ?? ''),
      `未知 kind：${pref.kind}`
    );
    assert.ok(typeof pref.text === 'string' && pref.text.trim().length > 0);
    assert.ok(Array.from(pref.text ?? '').length <= 120);
    assert.ok((pref.evidence_log_ids ?? []).length > 0);
    for (const id of pref.evidence_log_ids ?? []) {
      assert.ok(['log_real_1', 'log_real_2'].includes(id), `证据 id 越界：${id}`);
    }
  }
});
