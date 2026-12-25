/**
 * 客户端回答解析（ADR-011）：把 `/api/ai/triage` / `/api/ai/agent` 的
 * `answer`（字符串或 `{ text, citations? }`）走同一条 `sanitizeAnswer` →
 * 白名单 `filterAnswerCitations` 链路，产出 UI / 审计 / 调试日志所需字段。
 *
 * 纯函数，零 DOM 依赖；App.tsx 与单测共用。
 */
import {
  describeAnswerCitations,
  filterAnswerCitations,
  sanitizeAnswer,
  type AnswerCitation,
  type AnswerPayload,
} from '@shiguang/core';

export interface AnswerAllowedIdSources {
  /** 本次请求注入的候选对象 ids。 */
  candidateIds?: Iterable<string>;
  /** object 作用域的当前对象 id。 */
  targetObjectId?: string | null;
  /** 本轮新建 / 更新对象的 ids。 */
  outputIds?: Iterable<string>;
}

/**
 * 回答引用白名单（ADR-011 §3）：候选 ids ∪ object 作用域当前对象 id ∪
 * 本轮新建/更新对象 id。去空白、去重、忽略非字符串项。
 */
export function collectAnswerAllowedIds(sources: AnswerAllowedIdSources): Set<string> {
  const allowed = new Set<string>();
  const add = (value: unknown) => {
    if (typeof value !== 'string') return;
    const trimmed = value.trim();
    if (trimmed) allowed.add(trimmed);
  };
  for (const id of sources.candidateIds ?? []) add(id);
  add(sources.targetObjectId);
  for (const id of sources.outputIds ?? []) add(id);
  return allowed;
}

export interface ResolvedClientAnswer {
  /** 清洗 + 白名单过滤后的 answer（没有可展示正文时为 undefined）。 */
  answer?: AnswerPayload;
  /** 正文（toast / 日志 / 回答卡共用）。 */
  text: string;
  /** 白名单内的引用（已去重、每个对象一条）。 */
  citations: AnswerCitation[];
  /** 被丢弃的越界引用条数。 */
  dropped: number;
  /** 并入 ProcessingRun.output_corrections 的越界审计说明（每条 ≤120 字）。 */
  corrections: string[];
  /** 调试日志单行摘要；没有任何引用且无丢弃时为 undefined。 */
  debugSummary?: string;
}

const EMPTY_RESOLVED: ResolvedClientAnswer = {
  text: '',
  citations: [],
  dropped: 0,
  corrections: [],
};

/**
 * 解析模型 answer 并按白名单过滤引用：
 * - 字符串 / `{ text }` / `{ text, citations }` 形状兼容；
 * - 非法形状 → 空结果（不抛错）；
 * - 越界 citation 丢弃并产出 corrections；保留的 citations 仍按原顺序。
 */
export function resolveClientAnswer(
  raw: unknown,
  allowedIds: Iterable<string>
): ResolvedClientAnswer {
  const parsed = sanitizeAnswer(raw);
  if (!parsed) return { ...EMPTY_RESOLVED };
  const filtered = filterAnswerCitations(parsed.citations, allowedIds);
  const answer: AnswerPayload = {
    text: parsed.text,
    ...(filtered.citations.length > 0 ? { citations: filtered.citations } : {}),
  };
  return {
    answer,
    text: parsed.text,
    citations: filtered.citations,
    dropped: filtered.dropped,
    corrections: filtered.corrections,
    debugSummary: describeAnswerCitations(filtered.citations, filtered.dropped),
  };
}
