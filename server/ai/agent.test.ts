import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { SPEC_URNS, type ShiguangObject } from '../../packages/core/src/index';
import { buildCandidateBlock } from '../../src/utils/candidateObjects';
import { buildAgentSchemaDigest } from '../../src/utils/agentOrchestrator';
import { AGENT_TOOL_NAMES } from '../../packages/core/src/agent-tools';
import { createApp } from './app';
import { AGENT_SYSTEM_INSTRUCTION, sanitizeAgentSteps, type AgentStep } from './agent';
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
