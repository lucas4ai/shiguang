import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { SPEC_URNS, type ShiguangObject } from '../../packages/core/src/index';
import { buildCandidateBlock } from '../../src/utils/candidateObjects';
import { buildAgentSchemaDigest } from '../../src/utils/agentOrchestrator';
import { AGENT_MAX_ROUNDS, AGENT_TOOL_NAMES } from '../../packages/core/src/agent-tools';
import { createApp } from './app';
import {
  AGENT_SYSTEM_INSTRUCTION,
  sanitizeAgentObservations,
  sanitizeAgentSteps,
  type AgentStep,
} from './agent';
import { formatOffsetSuffix, resolveTzOffsetMinutes } from './triage';

/**
 * Real-AI endpoint test for ADR-007 Phase A (`/api/ai/agent`):
 * - only fixture INPUT data; AI output is never fabricated or mocked;
 * - when the real endpoint is unreachable/returns no steps the test skips.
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

const ZHANG_SAN = 'obj_d4e5f6a7';
const MEETING_NOTE = 'obj_77b0c1d2';

function makeFixtureObject(
  object_id: string,
  spec_urn: string,
  payload: Record<string, unknown>
): ShiguangObject {
  return {
    object_id,
    spec_urn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000001000-00000-devT',
    created_at: '2026-12-25T00:00:00.000Z',
    updated_at: '2026-12-24T00:00:00.000Z',
  };
}

const CANDIDATE_OBJECTS: ShiguangObject[] = [
  makeFixtureObject(ZHANG_SAN, SPEC_URNS.CONTACT, {
    title: '张三',
    status: 'active',
    category: '同事',
  }),
  makeFixtureObject(MEETING_NOTE, SPEC_URNS.NOTE, {
    title: '周会纪要 12/19',
    content: '上次周会的会议纪要',
    status: 'draft',
  }),
];

const EXAMPLE_TEXT = '明天下午3点和张三开会，顺便把上次的会议纪要关联上';

interface AgentResponse {
  steps?: AgentStep[];
  answer?: string;
  done?: boolean;
  round?: number;
  observations?: Array<{ step_index: number; tool: string; ok: boolean; result_summary: string }>;
  corrections?: string[];
  provider?: string;
  model_name?: string;
  error?: string;
  code?: string;
}

async function callAgent(body: Record<string, unknown>, timeoutMs = 120_000): Promise<{ status: number; data: AgentResponse }> {
  const response = await fetch(`${base}/api/ai/agent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = (await response.json()) as AgentResponse;
  return { status: response.status, data };
}

test('AGENT_SYSTEM_INSTRUCTION injects the tool catalogue + time/creation/C5 red lines', () => {
  for (const name of AGENT_TOOL_NAMES) {
    assert.ok(AGENT_SYSTEM_INSTRUCTION.includes(name), `system instruction 应注入工具 ${name}`);
  }
  // 口语时段表（ADR-006 P0）+ 全字段新建契约（ADR-004 §2.2）
  assert.match(AGENT_SYSTEM_INSTRUCTION, /晚上 \/ 今晚 19:00/);
  assert.match(AGENT_SYSTEM_INSTRUCTION, /全字段/);
  // 禁止编造 object_id 与 C5 红线保持
  assert.match(AGENT_SYSTEM_INSTRUCTION, /禁止编造 object_id/);
  assert.match(AGENT_SYSTEM_INSTRUCTION, /合并 \/ 删除 \/ 转类型/);
});

test('POST /api/ai/agent validates empty text with invalid_request', async () => {
  const { status, data } = await callAgent({ text: '   ' });
  assert.equal(status, 400);
  assert.equal(data.code, 'invalid_request');
});

test('server sanitizeAgentSteps re-exports the shared whitelist sanitizer', () => {
  const { steps, corrections } = sanitizeAgentSteps([
    { tool: 'delete_object', args: { object_id: 'obj_x' } },
    { tool: 'search_objects', args: { query: '纪要' } },
  ]);
  assert.deepEqual(steps, [{ tool: 'search_objects', args: { query: '纪要' } }]);
  assert.equal(corrections.length, 1);
});

test('real AI endpoint: 明天下午3点和张三开会，顺便把上次的会议纪要关联上 → event 15:00 + attendee + references', async (t) => {
  const candidateBlock = buildCandidateBlock(EXAMPLE_TEXT, CANDIDATE_OBJECTS, { kind: 'home' });
  assert.ok(candidateBlock.block.includes(ZHANG_SAN), '候选块应包含联系人张三');
  assert.ok(candidateBlock.block.includes(MEETING_NOTE), '候选块应包含会议纪要笔记');

  const allowedSpecUrns = Object.values(SPEC_URNS);
  const now = new Date();
  const offsetMinutes = resolveTzOffsetMinutes(
    now,
    -now.getTimezoneOffset(),
    Intl.DateTimeFormat().resolvedOptions().timeZone
  );
  const offsetSuffix = formatOffsetSuffix(offsetMinutes);

  let res: { status: number; data: AgentResponse };
  try {
    res = await callAgent({
      text: EXAMPLE_TEXT,
      scope: '【范围选择：全部】本次输入可以按内容在全部已支持对象类型中自主分流。',
      candidates: candidateBlock.block,
      schema_digest: buildAgentSchemaDigest(allowedSpecUrns),
      rules_hint: '',
      settings: {},
      tz_offset_minutes: -now.getTimezoneOffset(),
      time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      allowed_spec_urns: allowedSpecUrns,
    });
  } catch (err) {
    t.skip(`真实 AI 端点不可达，跳过 /api/ai/agent：${err instanceof Error ? err.message : String(err)}`);
    return;
  }

  const steps = res.data.steps ?? [];
  if (res.status !== 200 || steps.length === 0) {
    t.skip(
      `真实 AI 端点不可用或未返回 steps（HTTP ${res.status}：${res.data.error ?? 'empty steps'}），不伪造响应。`
    );
    return;
  }

  assert.ok(steps.length <= 5, `steps 不超过 5 步，实际 ${steps.length}`);

  // 1) 日程：新建 event（若候选中有 event 也允许 patch_object 更新已有 event）
  const eventCreate = steps.find(
    (step) => step.tool === 'create_object' && step.args.spec_urn === SPEC_URNS.EVENT
  );
  const eventPatch = steps.find(
    (step) =>
      step.tool === 'patch_object' &&
      typeof step.args.object_id === 'string' &&
      step.args.object_id.startsWith('obj_ev')
  );
  const eventStep = eventCreate ?? eventPatch;
  assert.ok(eventStep, `应包含 event 的 create_object / patch_object，实际 steps=${JSON.stringify(steps)}`);
  const startAt = String((eventStep!.args.payload as Record<string, unknown>).start_at ?? '');
  assert.match(startAt, /T15:00:00[+-]\d{2}:\d{2}$/, `event start_at 应为当地 15:00，实际 ${startAt}`);
  assert.equal(startAt.slice(-6), offsetSuffix, 'start_at 必须沿用注入的时区偏移');
  if (eventCreate) {
    const payload = eventCreate.args.payload as Record<string, unknown>;
    for (const field of ['title', 'start_at', 'status', 'priority', 'all_day', 'reminder_at', 'key_points', 'media_refs']) {
      assert.ok(field in payload, `新建 event 全字段契约缺 ${field}`);
    }
    const title = String(payload.title ?? '');
    assert.ok(title.length > 0 && title.length <= 40, `title 应为精炼标题，实际 ${title}`);
    assert.ok(!/会议纪要/.test(title), `event 标题不应混入被关联的笔记标题：${title}`);
  }

  const eventRef = eventCreate
    ? eventCreate.args.temp_id
    : eventPatch?.args.object_id;

  const relatesTo = (step: AgentStep, dst: string, kind: string): boolean => {
    if (step.tool !== 'set_relation') return false;
    if (String(step.args.kind) !== kind) return false;
    const src = step.args.src as Record<string, unknown>;
    const dstRef = step.args.dst as Record<string, unknown>;
    const srcMatches =
      (eventRef && src.temp_id === eventRef) ||
      (typeof src.object_id === 'string' && (src.object_id === eventRef || src.object_id === 'obj_ev' || src.object_id.startsWith('obj_ev')));
    const dstMatches =
      dstRef.object_id === dst ||
      (typeof dstRef.title === 'string' && dstRef.title.includes(dst === ZHANG_SAN ? '张三' : '纪要'));
    return Boolean(srcMatches && dstMatches);
  };

  // 2) attendee：created event → 候选人 张三
  assert.ok(
    steps.some((step) => relatesTo(step, ZHANG_SAN, 'attendee')),
    `应有 set_relation(attendee → 张三)，实际 steps=${JSON.stringify(steps)}`
  );

  // 3) references：created event → 候选笔记「会议纪要」
  assert.ok(
    steps.some((step) => relatesTo(step, MEETING_NOTE, 'references')),
    `应有 set_relation(references → 会议纪要)，实际 steps=${JSON.stringify(steps)}`
  );

  // 4) 不允许出现 C5 破坏性工具
  for (const step of steps) {
    assert.ok(!['merge_objects', 'delete_object', 'convert_object', 'purge_object'].includes(step.tool));
  }
});

test('agent instruction describes the observation loop and its caps (≤3 rounds / ≤5 steps)', () => {
  assert.match(AGENT_SYSTEM_INSTRUCTION, /最多 3 轮规划/);
  assert.match(AGENT_SYSTEM_INSTRUCTION, /跨轮总步数 ≤ 5 步/);
  assert.match(AGENT_SYSTEM_INSTRUCTION, /【上轮执行结果】/);
  assert.match(AGENT_SYSTEM_INSTRUCTION, /"done":true/);
});

test('POST /api/ai/agent rejects an out-of-range round with invalid_request', async () => {
  const tooBig = await callAgent({ text: '明天下午3点和张三开会', round: AGENT_MAX_ROUNDS + 1 });
  assert.equal(tooBig.status, 400);
  assert.equal(tooBig.data.code, 'invalid_request');
  assert.deepEqual((tooBig.data as unknown as { details?: unknown }).details, {
    max_rounds: AGENT_MAX_ROUNDS,
  });

  for (const bad of [0, -1, 1.5, '2']) {
    const res = await callAgent({ text: '明天下午3点和张三开会', round: bad });
    assert.equal(res.status, 400, `round=${String(bad)} 应被拒绝`);
    assert.equal(res.data.code, 'invalid_request');
  }
});

test('server sanitizes observations shape before echoing them back', () => {
  const { observations, corrections } = sanitizeAgentObservations([
    { step_index: 1, tool: 'search_objects', ok: true, result_summary: '命中 2 条', junk: 'x' },
    { step_index: 'x', tool: 'create_object', ok: true, result_summary: 'bad index' },
  ]);
  assert.deepEqual(observations, [
    { step_index: 1, tool: 'search_objects', ok: true, result_summary: '命中 2 条' },
  ]);
  assert.equal(corrections.length, 1);
});

test('real AI endpoint: observation round 2 sees the previous round results', async (t) => {
  const candidateBlock = buildCandidateBlock(EXAMPLE_TEXT, CANDIDATE_OBJECTS, { kind: 'home' });
  const allowedSpecUrns = Object.values(SPEC_URNS);
  const now = new Date();

  let first: { status: number; data: AgentResponse };
  try {
    first = await callAgent({
      text: EXAMPLE_TEXT,
      scope: '【范围选择：全部】本次输入可以按内容在全部已支持对象类型中自主分流。',
      candidates: candidateBlock.block,
      schema_digest: buildAgentSchemaDigest(allowedSpecUrns),
      rules_hint: '',
      settings: {},
      tz_offset_minutes: -now.getTimezoneOffset(),
      time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      allowed_spec_urns: allowedSpecUrns,
      round: 1,
    });
  } catch (err) {
    t.skip(`真实 AI 端点不可达，跳过观察回路用例：${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  if (first.status !== 200 || (first.data.steps ?? []).length === 0) {
    t.skip(
      `真实 AI 端点不可用或未返回 steps（HTTP ${first.status}：${first.data.error ?? 'empty steps'}），不伪造响应。`
    );
    return;
  }
  assert.equal(first.data.round, 1);

  // 用第一轮真实输出构造 observation（不伪造模型输出，只回传执行结果摘要）
  const observations = (first.data.steps ?? []).map((step, index) => ({
    step_index: index + 1,
    tool: step.tool,
    ok: true,
    result_summary: `已完成 ${step.tool}（客户端执行成功）`,
  }));

  let second: { status: number; data: AgentResponse };
  try {
    second = await callAgent({
      text: EXAMPLE_TEXT,
      scope: '【范围选择：全部】本次输入可以按内容在全部已支持对象类型中自主分流。',
      candidates: candidateBlock.block,
      schema_digest: buildAgentSchemaDigest(allowedSpecUrns),
      rules_hint: '',
      settings: {},
      tz_offset_minutes: -now.getTimezoneOffset(),
      time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      allowed_spec_urns: allowedSpecUrns,
      observations,
      round: 2,
    });
  } catch (err) {
    t.skip(`真实 AI 端点不可达，跳过第二轮：${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  if (second.status !== 200) {
    t.skip(`第二轮真实端点不可用（HTTP ${second.status}），不伪造响应。`);
    return;
  }
  assert.equal(second.data.round, 2);
  // 第二轮：模型要么结束（空 steps / done），要么给出补充步骤（仍 ≤5 步，且无 C5 工具）
  const secondSteps = second.data.steps ?? [];
  assert.ok(secondSteps.length <= 5, `第二轮 steps 不超过 5 步，实际 ${secondSteps.length}`);
  for (const step of secondSteps) {
    assert.ok(
      !['merge_objects', 'delete_object', 'convert_object', 'purge_object', 'exec', 'network'].includes(
        step.tool
      ),
      `观察回路不得解锁 C5/exec 工具：${step.tool}`
    );
  }
  if (Array.isArray(second.data.observations)) {
    assert.equal(second.data.observations.length, observations.length);
  }
});

test('agent prompt：注册 4 个日历工具并强制「日历事实必须走工具查」+ 长期循环落 event', () => {
  for (const name of ['holiday_calendar', 'lunar_convert', 'lunar_info', 'recurrence_next']) {
    assert.ok(
      AGENT_SYSTEM_INSTRUCTION.includes(name),
      `agent 工具清单应包含 ${name}`
    );
  }
  assert.match(AGENT_SYSTEM_INSTRUCTION, /日历 \/ 农历 \/ 循环规则事实\*\*必须走工具查/);
  assert.match(AGENT_SYSTEM_INSTRUCTION, /法定节假日只有 2004–2027 年/);
  assert.match(AGENT_SYSTEM_INSTRUCTION, /长期循环提醒（生日 \/ 纪念日 \/ 节假日循环/);
  assert.match(AGENT_SYSTEM_INSTRUCTION, /create_object 用 \*\*event\*\*/);
});
