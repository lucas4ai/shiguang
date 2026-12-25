/**
 * A1 最小 Agent runner（ADR-007 Phase A）：/api/ai/agent
 *
 * 与 `/api/ai/triage` 的分工：
 * - triage 仍是 L1 单轮分流（`items[]`），保持完全兼容；
 * - agent 只服务「复合 / 多步」意图：模型看工具清单 → 输出 `steps[]`
 *   （`{tool, args}`，≤ AGENT_MAX_STEPS）→ 客户端 Orchestrator 顺序执行。
 *
 * 服务端仍然只是推理代理：不读写任何对象，只做 prompt 构建、形状清洗
 * （`sanitizeAgentSteps`）与 corrections 记录。工具清单由
 * `@shiguang/core` 的 `AGENT_TOOL_SPECS` 单一事实来源生成（C5：没有
 * merge / delete / convert / purge / exec / network）。
 */
import {
  AGENT_MAX_STEPS,
  AGENT_RELATION_KINDS,
  renderAgentToolCatalog,
  sanitizeAgentSteps,
  type AgentStep,
} from '../../packages/core/src/agent-tools';
import { resolveChatProvider, type ChatSettingsInput, type ResolvedChatProvider } from './registry';
import { TRIAGE_SYSTEM_INSTRUCTION, extractJsonObject } from './prompt';
import {
  buildNowContext,
  formatOffsetSuffix,
  resolveTzOffsetMinutes,
} from './triage';
import type { ChatContentPart } from './types';

export type { AgentStep };
export { sanitizeAgentSteps };

export interface AgentRunInput {
  text?: string;
  /** Scope hint / candidate block / intent rules block / object context. */
  scope?: string;
  /** Standalone 【候选对象】 block (also allowed inside `scope`). */
  candidates?: string;
  /** Compact schema digest for the allowed specs (client-built). */
  schema_digest?: string;
  /** Intent rule hint lines (client-built). */
  rules_hint?: string;
  settings?: ChatSettingsInput;
  tz_offset_minutes?: number;
  time_zone?: string;
  /** Object-scope inputs update the current object instead of creating one. */
  allowed_spec_urns?: string[];
  target_object_id?: string;
}

export interface AgentRunResult {
  provider_id: string;
  provider_label: string;
  model_name: string;
  latency_ms: number;
  source: ResolvedChatProvider['source'];
  steps: AgentStep[];
  answer?: string;
  corrections: string[];
}

/**
 * Agent 系统指令 = 共享 triage 硬规则（时间规划 / 时段表 / 全字段新建契约 /
 * C5 规范句式）+ agent 专属的工具与输出契约段。复用同一份规则文本，避免
 * 「时段表」「全字段契约」在两套 prompt 之间漂移。
 */
export const AGENT_SYSTEM_INSTRUCTION = `${TRIAGE_SYSTEM_INSTRUCTION}

【Agent 工具与输出契约（最高优先级，覆盖上面的 items[] 输出格式）】
你是执行型助理：本轮不要输出 items[]，而是把用户目标拆成最多 ${AGENT_MAX_STEPS} 步工具调用，输出 JSON：
{"steps":[{"tool":"<工具名>","args":{...}}],"answer":"<可选：给用户的一句说明>"}

1. 工具清单（唯一可用集合；清单外工具一律不存在，尤其是 合并 / 删除 / 转类型 / purge / exec / 网络请求）：
${renderAgentToolCatalog()}
2. 调用顺序：需要引用已有对象时先用 search_objects / get_object 找到它，再在后续步骤里用它的 object_id；用户说「顺便 / 并把 / 关联 / 提醒我 / 整理」时把每个子目标拆成独立步骤，最多 ${AGENT_MAX_STEPS} 步。
3. 禁止编造 object_id：object_id 只能逐字照抄【候选对象】块方括号里的 id、或【当前对象完整信息】里的当前对象 id。块里没有的对象一律当作不存在——宁可省略这一步并在 answer 里说明，也不要瞎编 id。
4. 本次 create_object / create_task 新建的对象：给它一个 temp_id（≤64 字，如 "ev1"），后续步骤用 {"temp_id":"ev1"} 作为 src / dst / object_id 引用它。
5. set_relation 的 kind 只能是 ${AGENT_RELATION_KINDS.join(' / ')}；attendee 只允许 日程(event) → 联系人(contact)。
6. 新建对象（create_object）仍然遵守上面的「全字段新建契约」：按目标 spec schema 输出全部 payload 字段，可空字段显式 null，数组给 []；时间沿用注入的时区偏移与口语时段表（「晚上」19:00、「下午3点」15:00，提醒默认提前 1 小时）。
7. create_task 只用于需要后续异步执行的长任务（status=queued，content=可验证的执行目标，默认 permission_scope=local_read）。
8. 纯问答 / 信息不足 / 跨对象生命周期意图（合并、删除、转类型）：steps 给空数组 []，answer 给出回答或规范句式（「把「A」合并到「B」」/「删除「A」」/「把这条转成待办」），禁止编造完成。
9. 只输出上述 JSON 对象，不要输出任何 items[] 或额外解释。`;

/** Best-effort JSON schema hint for providers with native structured output. */
export const AGENT_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          tool: { type: 'string' },
          args: { type: 'object' },
        },
        required: ['tool', 'args'],
      },
    },
    answer: { type: 'string' },
  },
  required: ['steps'],
};

export function parseAgentAnswer(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed ? trimmed : undefined;
}

export async function runAIAgent(input: AgentRunInput): Promise<AgentRunResult> {
  const cleanText = typeof input.text === 'string' ? input.text.trim() : '';
  if (!cleanText) {
    throw new Error('输入内容不能为空。');
  }

  const { provider, source } = resolveChatProvider(input.settings);
  const now = new Date();
  const offsetMinutes = resolveTzOffsetMinutes(now, input.tz_offset_minutes, input.time_zone);
  const offsetSuffix = formatOffsetSuffix(offsetMinutes);

  const lines: string[] = [
    buildNowContext(now, {
      tz_offset_minutes: input.tz_offset_minutes,
      time_zone: input.time_zone,
    }),
    `原始文本：\n${cleanText}`,
  ];
  if (typeof input.scope === 'string' && input.scope.trim()) {
    lines.push(`【本轮上下文】\n${input.scope.trim()}`);
  }
  if (typeof input.candidates === 'string' && input.candidates.trim()) {
    lines.push(input.candidates.trim());
  }
  if (Array.isArray(input.allowed_spec_urns) && input.allowed_spec_urns.length > 0) {
    lines.push(`【允许的 spec_urn】\n${input.allowed_spec_urns.join('\n')}`);
  }
  if (typeof input.target_object_id === 'string' && input.target_object_id.trim()) {
    lines.push(`【当前对象 object_id】${input.target_object_id.trim()}`);
  }
  if (typeof input.rules_hint === 'string' && input.rules_hint.trim()) {
    lines.push(input.rules_hint.trim());
  }
  if (typeof input.schema_digest === 'string' && input.schema_digest.trim()) {
    lines.push(`【对象 schema 速查】\n${input.schema_digest.trim()}`);
  }
  lines.push(
    `请基于上述当前时间与上下文，输出 {"steps":[{"tool","args"}],"answer"}` +
      `（steps 最多 ${AGENT_MAX_STEPS} 步；时间沿用当前时区偏移 ${offsetSuffix}；object_id 只能来自候选或当前对象）。`
  );

  const content: ChatContentPart[] = [{ type: 'text', text: lines.join('\n\n') }];
  const result = await provider.complete({
    messages: [{ role: 'user', content }],
    system_instruction: AGENT_SYSTEM_INSTRUCTION,
    response_format: 'json_object',
    response_schema: AGENT_RESPONSE_SCHEMA,
    temperature: 0.2,
  });

  const parsed = extractJsonObject(result.text) as { steps?: unknown; items?: unknown; answer?: unknown };
  const sanitized = sanitizeAgentSteps(parsed.steps ?? []);
  const corrections = [...sanitized.corrections];
  if (parsed.steps === undefined && parsed.items !== undefined) {
    corrections.push('模型返回了 items[] 而非 steps[]，已忽略（客户端将回退 /api/ai/triage）');
  }
  const answer = parseAgentAnswer(parsed.answer);
  return {
    provider_id: provider.id,
    provider_label: provider.label,
    model_name: provider.model,
    latency_ms: result.latency_ms,
    source,
    steps: sanitized.steps,
    ...(answer ? { answer } : {}),
    corrections,
  };
}

