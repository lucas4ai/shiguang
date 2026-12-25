/**
 * AI 调试 / 反馈日志的纯函数内核（ADR-008）。
 *
 * 分工：这里只做「记录怎么长出来、怎么裁剪、怎么合并反馈」，
 * 落库 / 开关 / 导出都在 adapters 与 App 层。纯函数让单测不碰 IndexedDB。
 *
 * 关键约束：
 * - 单条日志体积可控：输入截断 4000、answer 截断 2000、steps 摘要化并限 40 条；
 * - 反馈是「编辑即存」的：`mergeFeedback` 只合并本次给出的字段，
 *   不清空用户之前写过的说明（拒绝撤销写 `wrong` 时不覆盖已写 note 由调用方保证）。
 */
import {
  AI_DEBUG_LOG_LIMITS,
  type AiDebugLog,
  type AiDebugLogFeedback,
  type AiDebugLogMode,
  type DebugLogVerdict,
} from './types';

/** Truncates by code point count so a 4000-char cap never splits a surrogate pair. */
export function truncateText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const chars = Array.from(trimmed);
  if (chars.length <= max) return trimmed;
  return `${chars.slice(0, Math.max(0, max - 1)).join('')}…`;
}

/** Compacts a step/correction line: one line, no runs of whitespace. */
export function foldLine(value: unknown, max: number = AI_DEBUG_LOG_LIMITS.stepText): string | undefined {
  if (typeof value !== 'string') return undefined;
  const compact = value.replace(/\s+/g, ' ').trim();
  if (!compact) return undefined;
  return truncateText(compact, max);
}

export function toStepList(
  values: readonly unknown[] | undefined,
  max = AI_DEBUG_LOG_LIMITS.steps
): string[] | undefined {
  if (!values || values.length === 0) return undefined;
  const out: string[] = [];
  for (const value of values) {
    const line = foldLine(value);
    if (!line) continue;
    out.push(line);
    if (out.length >= max) break;
  }
  return out.length > 0 ? out : undefined;
}

export function toCorrectionList(values: readonly unknown[] | undefined): string[] | undefined {
  if (!values || values.length === 0) return undefined;
  const out: string[] = [];
  for (const value of values) {
    const line = foldLine(value, AI_DEBUG_LOG_LIMITS.correctionText);
    if (!line) continue;
    out.push(line);
    if (out.length >= AI_DEBUG_LOG_LIMITS.corrections) break;
  }
  return out.length > 0 ? out : undefined;
}

function dedupeIds(values: readonly unknown[] | undefined): string[] | undefined {
  if (!values || values.length === 0) return undefined;
  const seen = new Set<string>();
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) seen.add(value.trim());
  }
  return seen.size > 0 ? Array.from(seen) : undefined;
}

export interface BuildAiDebugLogInput {
  logId: string;
  mode: AiDebugLogMode;
  scopeKind: AiDebugLog['scope_kind'];
  scopeLabel?: string;
  inputText: string;
  createdAt?: string;
  attachments?: number;
  context?: AiDebugLog['context'];
  request?: AiDebugLog['request'];
  response?: AiDebugLog['response'];
  result?: AiDebugLog['result'];
  feedback?: AiDebugLog['feedback'];
  userNoteAtCreation?: string;
}

/**
 * Normalizes one log record before it hits IndexedDB: every free-form string
 * is trimmed + truncated and every empty collection is dropped (absence means
 * "not recorded", which keeps rows small and export reads clean).
 */
export function buildAiDebugLog(input: BuildAiDebugLogInput): AiDebugLog {
  const log: AiDebugLog = {
    log_id: input.logId,
    created_at: input.createdAt ?? new Date().toISOString(),
    mode: input.mode,
    scope_kind: input.scopeKind,
    input_text: truncateText(input.inputText, AI_DEBUG_LOG_LIMITS.inputText) ?? '',
  };
  const scopeLabel = foldLine(input.scopeLabel, 80);
  if (scopeLabel) log.scope_label = scopeLabel;
  if (typeof input.attachments === 'number' && input.attachments > 0) {
    log.attachments = input.attachments;
  }
  if (input.context) {
    const candidates = dedupeIds(input.context.candidates);
    const specUrn = typeof input.context.spec_urn === 'string' ? input.context.spec_urn : undefined;
    const objectId =
      typeof input.context.object_id === 'string' ? input.context.object_id : undefined;
    const preferenceIds = dedupeIds(input.context.preference_ids);
    if (candidates || specUrn || objectId || preferenceIds) {
      log.context = {
        ...(candidates ? { candidates } : {}),
        ...(specUrn ? { spec_urn: specUrn } : {}),
        ...(objectId ? { object_id: objectId } : {}),
        ...(preferenceIds ? { preference_ids: preferenceIds } : {}),
      };
    }
  }
  if (input.request && typeof input.request.path === 'string') {
    log.request = {
      path: input.request.path,
      ...(typeof input.request.payload_chars === 'number' && input.request.payload_chars > 0
        ? { payload_chars: Math.round(input.request.payload_chars) }
        : {}),
    };
  }
  if (input.response) {
    const answer = truncateText(input.response.answer, AI_DEBUG_LOG_LIMITS.answer);
    const steps = toStepList(input.response.steps);
    const corrections = toCorrectionList(input.response.corrections);
    const error = foldLine(input.response.error, 400);
    const provider = foldLine(input.response.provider, 60);
    const model = foldLine(input.response.model, 80);
    const latency =
      typeof input.response.latency_ms === 'number' && input.response.latency_ms >= 0
        ? Math.round(input.response.latency_ms)
        : undefined;
    if (answer || steps || corrections || error || provider || model || latency !== undefined) {
      log.response = {
        ...(provider ? { provider } : {}),
        ...(model ? { model } : {}),
        ...(latency !== undefined ? { latency_ms: latency } : {}),
        ...(answer ? { answer } : {}),
        ...(steps ? { steps } : {}),
        ...(corrections ? { corrections } : {}),
        ...(error ? { error } : {}),
      };
    }
  }
  if (input.result) {
    const createdIds = dedupeIds(input.result.created_ids);
    const updatedIds = dedupeIds(input.result.updated_ids);
    const summary = foldLine(input.result.summary, 300);
    if (createdIds || updatedIds || summary) {
      log.result = {
        ...(createdIds ? { created_ids: createdIds } : {}),
        ...(updatedIds ? { updated_ids: updatedIds } : {}),
        ...(summary ? { summary } : {}),
      };
    }
  }
  if (input.feedback) log.feedback = normalizeFeedback(input.feedback);
  const note = truncateText(input.userNoteAtCreation, AI_DEBUG_LOG_LIMITS.note);
  if (note) log.user_note_at_creation = note;
  return log;
}

export function isDebugLogVerdict(value: unknown): value is DebugLogVerdict {
  return value === 'ok' || value === 'wrong' || value === 'unsure';
}

export function normalizeFeedback(
  feedback: AiDebugLogFeedback | undefined,
  now?: string
): AiDebugLogFeedback | undefined {
  if (!feedback) return undefined;
  const verdict = isDebugLogVerdict(feedback.verdict) ? feedback.verdict : undefined;
  const note = truncateText(feedback.note, AI_DEBUG_LOG_LIMITS.note);
  const updatedAt = typeof feedback.updated_at === 'string' ? feedback.updated_at : now;
  if (!verdict && !note) return undefined;
  return {
    ...(verdict ? { verdict } : {}),
    ...(note ? { note } : {}),
    updated_at: updatedAt ?? new Date().toISOString(),
  };
}

/**
 * 编辑即存：把本次面板里给出的字段合并进已有反馈。
 * - 传 `note: ''` 表示用户主动清空说明（只在显式传空串时生效，缺省不动）；
 * - 传 `verdict: undefined` 不动已有三态；
 * - 合并后为空则整块反馈删除（避免留下空对象）。
 */
export function mergeFeedback(
  current: AiDebugLogFeedback | undefined,
  patch: { verdict?: DebugLogVerdict | undefined; note?: string | undefined },
  now?: string
): AiDebugLogFeedback | undefined {
  const verdict = 'verdict' in patch ? patch.verdict : current?.verdict;
  const noteRaw = 'note' in patch ? patch.note : current?.note;
  const note = typeof noteRaw === 'string' ? truncateText(noteRaw, AI_DEBUG_LOG_LIMITS.note) : undefined;
  if (!isDebugLogVerdict(verdict) && !note) return undefined;
  return {
    ...(isDebugLogVerdict(verdict) ? { verdict } : {}),
    ...(note ? { note } : {}),
    updated_at: now ?? new Date().toISOString(),
  };
}

/** Applies a feedback patch to one log row (returns a new row). */
export function applyFeedbackToLog(
  log: AiDebugLog,
  patch: { verdict?: DebugLogVerdict | undefined; note?: string | undefined },
  now?: string
): AiDebugLog {
  const merged = mergeFeedback(log.feedback, patch, now);
  const next: AiDebugLog = { ...log };
  if (merged) next.feedback = merged;
  else delete next.feedback;
  return next;
}

/** Newest first (list pages rely on this order). */
export function compareAiDebugLogs(a: AiDebugLog, b: AiDebugLog): number {
  if (a.created_at !== b.created_at) return b.created_at.localeCompare(a.created_at);
  return b.log_id.localeCompare(a.log_id);
}

export function sortAiDebugLogs(logs: readonly AiDebugLog[]): AiDebugLog[] {
  return [...logs].sort(compareAiDebugLogs);
}

export interface DebugLogFilter {
  /** `all` shows everything; `with-feedback` only rows with a verdict or note. */
  feedback?: 'all' | 'with-feedback' | 'wrong' | 'unsure' | 'ok';
  /** Rows created at or after this ISO timestamp. */
  since?: string | null;
  mode?: AiDebugLogMode | 'all';
}

export function filterAiDebugLogs(
  logs: readonly AiDebugLog[],
  filter: DebugLogFilter = {}
): AiDebugLog[] {
  const feedback = filter.feedback ?? 'all';
  const mode = filter.mode ?? 'all';
  const since = filter.since ?? null;
  return logs.filter((log) => {
    if (mode !== 'all' && log.mode !== mode) return false;
    if (since && log.created_at < since) return false;
    if (feedback === 'all') return true;
    if (feedback === 'with-feedback') {
      return Boolean(log.feedback?.verdict || log.feedback?.note);
    }
    return log.feedback?.verdict === feedback;
  });
}

/** One-line 处理摘要 for list rows: 新建 / 更新 / answer / 错误. */
export function summarizeAiDebugLog(log: AiDebugLog): string {
  const parts: string[] = [];
  const created = log.result?.created_ids?.length ?? 0;
  const updated = log.result?.updated_ids?.length ?? 0;
  if (created > 0) parts.push(`新建 ${created} 条`);
  if (updated > 0) parts.push(`更新 ${updated} 条`);
  const answer = log.response?.answer;
  if (answer) parts.push(`回答 ${Array.from(answer).slice(0, 24).join('')}${Array.from(answer).length > 24 ? '…' : ''}`);
  const steps = log.response?.steps ?? [];
  if (steps.length > 0 && parts.length === 0) parts.push(`${steps.length} 个步骤`);
  if (log.response?.corrections?.length) parts.push(`${log.response.corrections.length} 处纠正`);
  if (log.response?.error) parts.push(`错误：${log.response.error}`);
  const summary = log.result?.summary;
  if (parts.length === 0 && summary) parts.push(summary);
  if (parts.length === 0) parts.push('未产生变更');
  return parts.join(' · ');
}

/** 设置页「导出 JSON」用的可读导出包（含字段说明）。 */
export interface AiDebugLogExport {
  format: 'shiguang-ai-debug-log-v1';
  exported_at: string;
  app_version?: string;
  schema: {
    store: 'ai_debug_logs';
    fields: Record<string, string>;
    verdicts: Record<DebugLogVerdict, string>;
    limits: typeof AI_DEBUG_LOG_LIMITS;
  };
  logs: AiDebugLog[];
}

export const AI_DEBUG_LOG_FIELD_DOCS: Record<string, string> = {
  log_id: '日志唯一 id',
  created_at: '这条日志产生的时间（ISO8601）',
  mode: '处理路径：triage=单轮 AI 分流；agent=多步 Agent；scope-command=作用域命令处理器；local-command=本地确定性命令',
  scope_kind: '输入作用域：home / type / object / search / none',
  scope_label: '作用域的人类可读标签（如对象标题、类型名）',
  input_text: '用户原始输入（截断 4000 字）',
  attachments: '随输入提交的附件数量',
  'context.candidates': '本次注入给 AI 的候选对象 id（ADR-006 §2.1.1）',
  'context.spec_urn': '锁定/限定的对象类型',
  'context.object_id': 'object 作用域下被寻址的对象 id',
  'context.preference_ids': '当轮实际注入提示词的偏好 id（ADR-014，可追溯）',
  'request.path': '请求的 HTTP 接口路径',
  'request.payload_chars': '请求体大致字符数（性能排查用）',
  'response.provider': 'AI 提供方标签',
  'response.model': '模型名',
  'response.latency_ms': '请求耗时（毫秒）',
  'response.answer': 'AI 直接回答文本（截断 2000 字）',
  'response.steps': '步骤/产出的摘要行（最多 40 条）',
  'response.corrections': '客户端拒绝执行的 AI 声明（纠正记录）',
  'response.error': '错误信息（失败时）',
  'result.created_ids': '本次新建的对象 id',
  'result.updated_ids': '本次更新的对象 id',
  'result.summary': '结果摘要文本',
  'feedback.verdict': '用户三态标记：ok=还行 / wrong=不对 / unsure=不确定',
  'feedback.note': '用户写的问题说明（「我发现的问题…」）',
  'feedback.updated_at': '反馈最后编辑时间',
  user_note_at_creation: '提交时用户顺手写下的说明（可选）',
};

export function buildAiDebugLogExport(
  logs: readonly AiDebugLog[],
  options: { exportedAt?: string; appVersion?: string } = {}
): AiDebugLogExport {
  return {
    format: 'shiguang-ai-debug-log-v1',
    exported_at: options.exportedAt ?? new Date().toISOString(),
    ...(options.appVersion ? { app_version: options.appVersion } : {}),
    schema: {
      store: 'ai_debug_logs',
      fields: AI_DEBUG_LOG_FIELD_DOCS,
      verdicts: { ok: '还行', wrong: '不对', unsure: '不确定' },
      limits: AI_DEBUG_LOG_LIMITS,
    },
    logs: sortAiDebugLogs(logs),
  };
}

/** 设置页顶部的统计行（开启/关闭时都给用户一个量感）。 */
export function summarizeDebugLogStats(logs: readonly AiDebugLog[]): {
  total: number;
  withFeedback: number;
  wrong: number;
} {
  let withFeedback = 0;
  let wrong = 0;
  for (const log of logs) {
    if (log.feedback?.verdict || log.feedback?.note) withFeedback += 1;
    if (log.feedback?.verdict === 'wrong') wrong += 1;
  }
  return { total: logs.length, withFeedback, wrong };
}
