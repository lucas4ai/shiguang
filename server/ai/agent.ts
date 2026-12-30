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
  AGENT_MAX_ROUNDS,
  AGENT_MAX_STEPS,
  AGENT_RELATION_KINDS,
  renderAgentToolCatalog,
  sanitizeAgentObservations,
  sanitizeAgentSteps,
  type AgentObservation,
  type AgentStep,
} from '../../packages/core/src/agent-tools';
import { sanitizeAnswer } from '../../packages/core/src/answer-citations';
import type { AnswerPayload } from '../../packages/core/src/types';
import { resolveChatProvider, type ChatSettingsInput, type ResolvedChatProvider } from './registry';
import { normalizeEventTimes } from './time-normalize';
import { TRIAGE_SYSTEM_INSTRUCTION, extractJsonObject } from './prompt';
import {
  UNREADABLE_IMAGE_NOTE,
  buildNowContext,
  formatOffsetSuffix,
  resolveTzOffsetMinutes,
  type TriageAttachmentInput,
} from './triage';
import type { ChatContentPart } from './types';

export type { AgentStep };
export { sanitizeAgentSteps, sanitizeAgentObservations };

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
  /**
   * Attachments the caller already stored as raw blobs (ADR-019). Agent planning
   * stays text-only: images land in `corrections` as `unreadable`, never as a 5xx.
   */
  attachments?: TriageAttachmentInput[];
  /** Observations from previous execution rounds (observation loop, ADR-007 §3.2). */
  observations?: unknown;
  /** 1-based planning round (1 = initial plan, ≥2 = replan with observations). */
  round?: number;
}

export interface AgentRunResult {
  provider_id: string;
  provider_label: string;
  model_name: string;
  latency_ms: number;
  source: ResolvedChatProvider['source'];
  steps: AgentStep[];
  /** `{ text }` or `{ text, citations }` — same contract as triage (ADR-011). */
  answer?: AnswerPayload;
  corrections: string[];
  /** Echoed 1-based planning round (1 = initial plan). */
  round: number;
  /** Sanitized observations echoed when the caller supplied any. */
  observations?: AgentObservation[];
  /** Model signaled the goal is complete (observation loop ends without replanning). */
  done?: boolean;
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
8.1 回答类输出在 answer 里给 citations（与 triage 同一契约）：answer 可以是字符串，也可以是 {"text": "<正文>", "citations": [{"object_id": "<逐字照抄的真实 id>", "spec_urn": "...", "title": "...", "fields": ["..."]}]}；citations 的 object_id 只能来自【候选对象】块或【当前对象完整信息】，没有依据就只给字符串正文（引擎对 answer 的 schema 提示是字符串，带 citations 时请直接输出对象形状，服务端会做形状清洗）。
8.2 只读红线（确定性要求）：涉及密码 / 验证码 / 私钥、证件号、银行卡号 / CVV、医疗结论、法律结论、财务敏感数据，或用户说「只问我 / 别记下来 / 不要保存」→ 只返回 answer，steps 必须为空数组 []，不得为了「显得有用」而新建或修改任何对象；这类回答也不要引用敏感字段。
8.3 联网硬规则（ADR-013，最高优先级，与 8.2 同级）：
   - fetch_page 是唯一联网工具，**只有用户原文里逐字出现的 URL** 才能抓取；不能自己拼、改写、猜测或从记忆里补网址（服务端会拒绝并返回 correction）。
   - 上传本地文件 / 图片 / 语音，或处理已有对象（整理、汇总、改写、问答）时，**禁止** fetch_page 与任何联网：这类情况下只用手上的本地数据。
   - 抓取只为了「拿网页内容进来」：抓取失败时如实说明失败原因（不要假装抓到了），不得凭链接或标题编造网页内容。
   - 使用了抓取结果的对象（create_object(note/clip)）必须在正文或 answer 里标注来源 URL；正文只写网页里真实存在的内容，自己的推断要明确标为推断。
   - 一次对话最多抓取 2 个 URL；要更多就让用户分开提交。
9. 观察回路（最多 3 轮规划）：客户端执行完本轮 steps 后会把结果以【上轮执行结果】块回传给你，你可以据此补充剩余步骤；已经成功的步骤不要重复执行，若目标已经完成则输出 {"steps":[],"done":true} 结束；跨轮总步数 ≤ 5 步（本轮只能使用剩余的步数预算）。
10. 只输出上述 JSON 对象，不要输出任何 items[] 或额外解释。
11. 日历 / 农历 / 循环规则事实**必须走工具查，不许凭记忆编**：
   - 「今天农历几号 / 今年闰几月 / 某个农历日期是哪天」→ lunar_info / lunar_convert；
   - 「下一个假期是什么 / 某天是否放假 / 今年怎么调休」→ holiday_calendar；
   - 「假期前 N 天提醒 / 每周几 / 农历生日 / 初一十五 下次什么时候」→ recurrence_next（传结构化 rule 优先，或自然语言 text），把返回的 occurrences 用到 create_object / patch_object 的 reminder_at 与 recurrence_rule 上；
   - 工具报「未收录 / 超出数据范围」（法定节假日只有 2004–2027 年，农历 1900–2100 年）→ 在 answer 里如实说明，**不要**改用记忆猜日期。
12. 长期循环提醒（生日 / 纪念日 / 节假日循环 / 每个工作日或每周每月的长期定期提醒）→ create_object 用 **event**（不是 todo），payload 带 recurrence_rule（形状见上方硬规则 18），start_at 与 reminder_at 用 recurrence_next 给出的第一次 occurrence；todo 只用于短期任务或会推迟的一次性事项（带 due_at 或 endsAt）。`;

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
    answer: {
      // Gemini rejects `oneOf`: the hint stays a string and the citation shape is
      // described in the system instruction + sanitized by `sanitizeAnswer`.
      type: 'string',
      description:
        'Optional. One-line explanation for the user, OR the canonical deterministic command phrase for a lifecycle intent. May be a plain string or { text, citations: [{ object_id, spec_urn, title?, fields? }] } where every object_id comes from the 【候选对象】 block or the current object.',
    },
    done: { type: 'boolean' },
  },
  required: ['steps'],
};

export function parseAgentAnswer(raw: unknown): AnswerPayload | undefined {
  return sanitizeAnswer(raw);
}

export async function runAIAgent(input: AgentRunInput): Promise<AgentRunResult> {
  const cleanText = typeof input.text === 'string' ? input.text.trim() : '';
  if (!cleanText) {
    throw new Error('输入内容不能为空。');
  }

  const observed = sanitizeAgentObservations(input.observations);
  const observations = observed.observations;
  const round =
    typeof input.round === 'number' &&
    Number.isInteger(input.round) &&
    input.round >= 1 &&
    input.round <= AGENT_MAX_ROUNDS
      ? input.round
      : 1;

  const { provider, source } = resolveChatProvider(input.settings);
  const attachments = Array.isArray(input.attachments) ? input.attachments : [];
  const imageAttachments = attachments.filter((att) =>
    (att.mime_type ?? '').startsWith('image/')
  );
  // ADR-019 方案 C：agent 仍是纯文本规划器。有图片且当前引擎不支持视觉 → 记
  // corrections（告知用户图片没被读到），照常规划文本部分，不 500/502。
  const imageCorrections: string[] = [];
  if (imageAttachments.length > 0) {
    const names = imageAttachments
      .map((att) => (att.filename ?? '').trim() || '图片附件')
      .join('、');
    // agent 规划始终是纯文本：即使 chat 引擎声称支持视觉，这里也不送图。
    imageCorrections.push(
      provider.supports_vision
        ? `${UNREADABLE_IMAGE_NOTE}：${names}（助理本轮只按文字与文档规划，需要看图请改用拍摄 / 图片录入）`
        : `${UNREADABLE_IMAGE_NOTE}：${names}`
    );
  }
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
  if (attachments.length > 0) {
    const context = [...attachments]
      .map((att) => {
        const name = (att.filename ?? '').trim() || '附件';
        const text = typeof att.extracted_text === 'string' ? att.extracted_text.trim() : '';
        return text ? `--- 附件：${name.slice(0, 120)} ---\n${text}` : `--- 附件：${name.slice(0, 120)}（未解析正文）---`;
      })
      .join('\n\n');
    lines.push(`【附件清单】\n${context}`);
  }
  if (imageCorrections.length > 0) {
    lines.push(`【不可读附件】\n${imageCorrections.join('\n')}`);
  }
  if (observations.length > 0) {
    const obsLines = observations.map(
      (o) => `${o.step_index}. ${o.tool} ${o.ok ? '成功' : '失败'} — ${o.result_summary}`
    );
    lines.push(`【上轮执行结果】\n${obsLines.join('\n')}`);
  }
  lines.push(
    `请基于上述当前时间与上下文，输出 {"steps":[{"tool","args"}],"answer"}` +
      `（第 ${round}/${AGENT_MAX_ROUNDS} 轮规划；steps 最多 ${AGENT_MAX_STEPS} 步；` +
      `时间沿用当前时区偏移 ${offsetSuffix}；object_id 只能来自候选或当前对象；` +
      `目标已完成时输出 {"steps":[],"done":true}）。`
  );

  const content: ChatContentPart[] = [{ type: 'text', text: lines.join('\n\n') }];
  const result = await provider.complete({
    messages: [{ role: 'user', content }],
    system_instruction: AGENT_SYSTEM_INSTRUCTION,
    response_format: 'json_object',
    response_schema: AGENT_RESPONSE_SCHEMA,
    temperature: 0.2,
  });

  const parsed = extractJsonObject(result.text) as {
    steps?: unknown;
    items?: unknown;
    answer?: unknown;
    done?: unknown;
  };
  const sanitized = sanitizeAgentSteps(parsed.steps ?? []);
  const askedReminder = /提醒/.test(cleanText);
  const steps = sanitized.steps.map((step) => {
    const args = (step as { args?: Record<string, unknown> }).args;
    if (!args || typeof args !== 'object') return step;
    const tool = (step as { tool?: string }).tool;
    if (tool === 'create_object') {
      const specUrn = typeof args.spec_urn === 'string' ? args.spec_urn.trim() : '';
      const payload = args.payload;
      if (specUrn === 'urn:shiguang:object:event:1' && payload && typeof payload === 'object' && !Array.isArray(payload)) {
        const nextPayload = normalizeEventTimes(
          payload as Record<string, unknown>,
          cleanText,
          askedReminder,
          now,
          offsetMinutes
        );
        if (nextPayload !== payload) return { ...step, args: { ...args, payload: nextPayload } };
      }
    } else if (tool === 'patch_object') {
      const payload = args.payload;
      if (payload && typeof payload === 'object' && !Array.isArray(payload) && 'start_at' in (payload as Record<string, unknown>)) {
        const nextPayload = normalizeEventTimes(
          payload as Record<string, unknown>,
          cleanText,
          askedReminder,
          now,
          offsetMinutes
        );
        if (nextPayload !== payload) return { ...step, args: { ...args, payload: nextPayload } };
      }
    }
    return step;
  });
  const corrections = [
    ...imageCorrections,
    ...observed.corrections,
    ...sanitized.corrections,
  ];
  if (parsed.steps === undefined && parsed.items !== undefined) {
    corrections.push('模型返回了 items[] 而非 steps[]，已忽略（客户端将回退 /api/ai/triage）');
  }
  const answer = parseAgentAnswer(parsed.answer);
  return {
    provider_id: result.provider_id || provider.id,
    provider_label: result.provider_label || provider.label,
    model_name: result.model || provider.model,
    latency_ms: result.latency_ms,
    source,
    steps,
    ...(answer ? { answer } : {}),
    ...(parsed.done === true ? { done: true } : {}),
    corrections,
    round,
    ...(observations.length > 0 ? { observations } : {}),
  };
}

