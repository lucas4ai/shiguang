/**
 * 反馈驱动的偏好提炼（ADR-014）—— 服务端只做一件事：把用户反馈过的 AI 调试
 * 日志交给**真实模型**，归纳成候选偏好，并做严格形状清洗。
 *
 * 关键约束（绝不伪造偏好）：
 * - 入参由客户端从本地日志裁剪后传入（用户输入 + 三态 + 说明 + 作用域/路径 +
 *   产出摘要，**不含对象全文**）；这里再洗一遍形状与长度。
 * - 只接受 `verdict ∈ {wrong, unsure}` 且带 `note` 的记录作为证据。
 * - 模型输出的 `evidence_log_ids` 必须命中入参白名单，否则该条候选整条丢弃。
 * - 上游不可达 / 非法 JSON → 抛错，由路由映射 502 `upstream_error`（客户端提示
 *   「提炼失败，请稍后」）；永远不返回编造的偏好，也不在服务端落库。
 * - 服务端**不**把偏好写进 system prompt 常量（用户偏好只走每轮上下文注入，
 *   避免跨会话 / 跨用户污染）。
 */
import {
  sanitizePreferenceCandidates,
  type AssistedPreferenceKind,
  type PreferenceCandidate,
} from '../../packages/core/src/preference-learning';
import type { DebugLogVerdict } from '../../packages/core/src/types';
import { extractJsonObject } from './prompt';
import { resolveChatProvider, type ChatSettingsInput, type ResolvedChatProvider } from './registry';

/** 模型证据入参上限（客户端已裁剪，服务端再兜一遍）。 */
export const PREFERENCE_DISTILL_LIMITS = {
  logs: 50,
  inputText: 400,
  note: 400,
  responseLines: 4,
  responseLineText: 140,
} as const;

/** 一条反馈证据（服务端只认这个形状，多余字段一律丢弃）。 */
export interface DistillFeedbackLog {
  log_id: string;
  verdict: DebugLogVerdict;
  note: string;
  input_text: string;
  created_at?: string;
  mode?: string;
  scope_label?: string;
  request_path?: string;
  /** AI 产出摘要行（answer / steps / result / corrections / error）。 */
  response_summary?: string[];
}

function truncate(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const chars = Array.from(trimmed);
  if (chars.length <= max) return trimmed;
  return `${chars.slice(0, Math.max(0, max - 1)).join('')}…`;
}

function foldLine(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  return truncate(value.replace(/\s+/g, ' '), max);
}

function cleanLines(raw: unknown, max: number, maxText: number): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    const line = foldLine(item, maxText);
    if (!line) continue;
    out.push(line);
    if (out.length >= max) break;
  }
  return out;
}

function isFeedbackVerdict(value: unknown): value is DebugLogVerdict {
  return value === 'ok' || value === 'wrong' || value === 'unsure';
}

/**
 * 把客户端传来的一条日志清洗成最小证据；不可用（无 verdict / verdict=ok /
 * 无说明）返回 null —— ok 的日志是正例，不构成「需要改什么」的证据。
 */
export function toDistillFeedbackLog(raw: unknown): DistillFeedbackLog | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const logId = typeof record.log_id === 'string' ? record.log_id.trim() : '';
  if (!logId) return null;

  const feedback =
    record.feedback && typeof record.feedback === 'object' && !Array.isArray(record.feedback)
      ? (record.feedback as Record<string, unknown>)
      : {};
  const verdict = isFeedbackVerdict(feedback.verdict) ? feedback.verdict : undefined;
  if (verdict !== 'wrong' && verdict !== 'unsure') return null;
  const note = truncate(feedback.note, PREFERENCE_DISTILL_LIMITS.note);
  if (!note) return null;

  const response =
    record.response && typeof record.response === 'object' && !Array.isArray(record.response)
      ? (record.response as Record<string, unknown>)
      : {};
  const result =
    record.result && typeof record.result === 'object' && !Array.isArray(record.result)
      ? (record.result as Record<string, unknown>)
      : {};
  const request =
    record.request && typeof record.request === 'object' && !Array.isArray(record.request)
      ? (record.request as Record<string, unknown>)
      : {};

  const responseSummary: string[] = [];
  const answer = foldLine(response.answer, PREFERENCE_DISTILL_LIMITS.responseLineText);
  if (answer) responseSummary.push(`回答：${answer}`);
  for (const line of cleanLines(
    response.steps,
    PREFERENCE_DISTILL_LIMITS.responseLines,
    PREFERENCE_DISTILL_LIMITS.responseLineText
  )) {
    responseSummary.push(`步骤：${line}`);
  }
  for (const line of cleanLines(
    response.corrections,
    2,
    PREFERENCE_DISTILL_LIMITS.responseLineText
  )) {
    responseSummary.push(`被拒绝：${line}`);
  }
  const error = foldLine(response.error, PREFERENCE_DISTILL_LIMITS.responseLineText);
  if (error) responseSummary.push(`错误：${error}`);
  const resultSummary = foldLine(result.summary, PREFERENCE_DISTILL_LIMITS.responseLineText);
  if (resultSummary) responseSummary.push(`结论：${resultSummary}`);

  const createdAt = typeof record.created_at === 'string' ? record.created_at : undefined;
  const mode = foldLine(record.mode, 40);
  const scopeLabel = foldLine(record.scope_label, 80);
  const requestPath = foldLine(request.path, 80);

  return {
    log_id: logId,
    verdict,
    note,
    input_text: truncate(record.input_text, PREFERENCE_DISTILL_LIMITS.inputText) ?? '',
    ...(createdAt ? { created_at: createdAt } : {}),
    ...(mode ? { mode } : {}),
    ...(scopeLabel ? { scope_label: scopeLabel } : {}),
    ...(requestPath ? { request_path: requestPath } : {}),
    ...(responseSummary.length > 0 ? { response_summary: responseSummary.slice(0, 8) } : {}),
  };
}

/** 清洗客户端 `feedback_logs`：只留可用反馈证据，按 log_id 去重并限 50 条。 */
export function sanitizeDistillLogs(raw: unknown): DistillFeedbackLog[] {
  if (!Array.isArray(raw)) return [];
  const out: DistillFeedbackLog[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (out.length >= PREFERENCE_DISTILL_LIMITS.logs) break;
    const cleaned = toDistillFeedbackLog(item);
    if (!cleaned || seen.has(cleaned.log_id)) continue;
    seen.add(cleaned.log_id);
    out.push(cleaned);
  }
  return out;
}

export const PREFERENCE_DISTILL_SYSTEM_INSTRUCTION = `你是「拾光」的偏好归纳器。用户会给你一批 AI 处理日志：每条包含用户的原始输入、AI 的产出摘要，以及用户对这次处理的反馈（verdict 表示用户判定，note 是用户亲自写下的问题说明）。

任务：只根据这些反馈，归纳出**可复用的偏好条目**，让助手以后少犯同样的错。

规则：
1. 只归纳 note 明确指向的行为差异（命名习惯、信息格式、时间处理、对象分流、处理范围、回答语气）。不要推测用户没写过的事，也不要引用你自己以为合理的通用最佳实践。
2. 每条偏好必须可执行、可验证、一句话，用中文祈使句，不超过 120 字。例：「笔记标题不要自动加日期前缀」「提醒时间默认比事件开始提前 30 分钟」。
3. kind 只能取以下之一：
   - "naming"：标题 / 命名的习惯
   - "format"：正文排版、字段格式、长度
   - "scope"：一次处理应覆盖哪些对象 / 该不该拆分
   - "timing"：时间、时区、提醒、截止的处理
   - "tone"：回答语气 / 详略
   - "routing"：输入该归到哪个对象类型、别误判成什么
4. evidence_log_ids 必须逐字复制输入中出现过的 log_id，说明这条偏好从哪几条反馈归纳而来。不许编造 id，不许给空数组。
5. 不要输出同义重复条目；证据不足（偶发不满、无法归纳）时宁可不输出。
6. 全部反馈都归纳不出可复用偏好时，返回空数组。

只输出 JSON，形状严格如下：
{"preferences":[{"kind":"naming","text":"……","evidence_log_ids":["log_xxx"]}]}`;

/** 模型输入：紧凑的纯文本证据列表（无对象全文）。 */
export function buildDistillUserText(logs: readonly DistillFeedbackLog[]): string {
  if (logs.length === 0) return '（本次没有可用的反馈证据）';
  const blocks = logs.map((log, index) => {
    const lines = [
      `#${index + 1} log_id: ${log.log_id}`,
      `verdict: ${log.verdict}`,
      `用户说明: ${log.note}`,
      `用户输入: ${log.input_text || '（空）'}`,
      ...(log.created_at ? [`时间: ${log.created_at}`] : []),
      ...(log.scope_label ? [`作用域: ${log.scope_label}`] : []),
      ...(log.mode ? [`处理模式: ${log.mode}`] : []),
      ...(log.request_path ? [`接口: ${log.request_path}`] : []),
      ...(log.response_summary && log.response_summary.length > 0
        ? [`AI 产出摘要:\n${log.response_summary.map((line) => `- ${line}`).join('\n')}`]
        : []),
    ];
    return lines.join('\n');
  });
  return [`共 ${logs.length} 条反馈日志。请按系统说明归纳候选偏好。`, ...blocks].join('\n\n');
}

const DISTILL_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    preferences: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: {
            type: 'string',
            enum: ['naming', 'format', 'scope', 'timing', 'tone', 'routing'],
          },
          text: { type: 'string' },
          evidence_log_ids: { type: 'array', items: { type: 'string' } },
        },
        required: ['kind', 'text', 'evidence_log_ids'],
      },
    },
  },
  required: ['preferences'],
};

export interface ParsedDistillResponse {
  preferences: PreferenceCandidate[];
  /** 模型给出但被清洗丢弃的候选数（形状 / 证据白名单不合格）。 */
  rejected: number;
}

/**
 * 解析模型输出：非法 JSON 直接抛错（路由 → 502，绝不返回编造偏好）；
 * 逐条清洗并强制 `evidence_log_ids ⊆ 入参日志 id`。
 */
export function parseDistillResponse(
  rawText: string,
  allowedLogIds: readonly string[]
): ParsedDistillResponse {
  const parsed = extractJsonObject(rawText) as { preferences?: unknown };
  const rawList = Array.isArray(parsed.preferences) ? parsed.preferences : [];
  const preferences = sanitizePreferenceCandidates(rawList, { allowedLogIds });
  return { preferences, rejected: Math.max(0, rawList.length - preferences.length) };
}

export interface PreferenceDistillResult {
  preferences: PreferenceCandidate[];
  rejected: number;
  /** 参与提炼的证据条数（0 表示没有可用反馈）。 */
  considered: number;
  provider_id: string;
  provider_label: string;
  model_name: string;
  latency_ms: number;
  source: ResolvedChatProvider['source'];
}

export interface PreferenceDistillInput {
  /** Raw client payload `feedback_logs` — 形状清洗在这里做。 */
  feedbackLogs: unknown;
  settings?: ChatSettingsInput;
}

/**
 * 真实模型提炼。调用方负责把 `AIProviderError` 映射成统一错误契约
 * （`sendAIError` → 502 `upstream_error` / 504 `upstream_timeout`）。
 *
 * 没有可用反馈证据时**不请求模型**：直接返回空候选（`considered: 0`），
 * 让客户端提示「先给日志写反馈」，而不是让模型凭空发挥。
 */
export async function runPreferenceDistill(
  input: PreferenceDistillInput
): Promise<PreferenceDistillResult> {
  const logs = sanitizeDistillLogs(input.feedbackLogs);

  // 没有可用反馈证据：**不请求模型**（也不要求服务端配好端点），直接空候选，
  // 让客户端提示「先给日志写反馈」——绝不让模型凭空发挥。
  if (logs.length === 0) {
    return {
      preferences: [],
      rejected: 0,
      considered: 0,
      provider_id: 'none',
      provider_label: '（未调用模型）',
      model_name: '',
      latency_ms: 0,
      source: 'server_default',
    };
  }

  const { provider, source } = resolveChatProvider(input.settings);

  const result = await provider.complete({
    messages: [{ role: 'user', content: buildDistillUserText(logs) }],
    system_instruction: PREFERENCE_DISTILL_SYSTEM_INSTRUCTION,
    response_format: 'json_object',
    response_schema: DISTILL_RESPONSE_SCHEMA,
    // 归纳要稳定可复现，别让模型发挥。
    temperature: 0,
  });

  const { preferences, rejected } = parseDistillResponse(
    result.text,
    logs.map((log) => log.log_id)
  );

  return {
    preferences,
    rejected,
    considered: logs.length,
    provider_id: provider.id,
    provider_label: provider.label,
    model_name: provider.model,
    latency_ms: result.latency_ms,
    source,
  };
}

/** kind 白名单（客户端 / 路由复用，防未知 kind 进入 UI）。 */
export const PREFERENCE_KIND_WHITELIST: readonly AssistedPreferenceKind[] = [
  'naming',
  'format',
  'scope',
  'timing',
  'tone',
  'routing',
];
