/**
 * answer 契约（A3 / ADR-011）：可带对象数据来源引用。
 *
 * 三个纯函数，服务端与客户端共用同一份形状规则：
 *
 * 1. `sanitizeAnswer`：answer 的**形状清洗**。接受字符串（向后兼容）或
 *    `{ text, citations? }`；正文必须是非空字符串，`citations` 逐项清洗
 *    （`object_id` 非空 ≤64 字、`spec_urn` 非空、`title` ≤80 字可选、
 *    `fields` ≤12 项且每项 ≤64 字）。服务端**不做存在性校验**，也
 *    不解析对象 —— 它不存对象，白名单只在客户端。
 * 2. `filterAnswerCitations`：客户端**白名单过滤**。`object_id` 必须命中
 *    本次请求注入的候选 id 或 object 作用域的当前对象，越界 id 一律丢弃
 *    并返回一条可供 `ProcessingRun.output_corrections` 使用的说明。
 * 3. `describeAnswerCitations`：调试日志 / 审计用的单行摘要。
 *
 * 纯函数、零依赖，服务端与浏览器都能直接引用。
 */
import type { AnswerCitation, AnswerPayload } from './types';

/** 引用形状上限（与 items[].object_id 的 ≤64 字保持一致）。 */
export const ANSWER_CITATION_LIMITS = {
  /** object_id / spec_urn 的最大字符数。 */
  ref: 64,
  /** 单个引用最多带几个命中的字段名。 */
  fields: 12,
  /** 单个字段名的最大字符数。 */
  field: 64,
  /** title 最大字符数（超出截断而不是丢弃）。 */
  title: 80,
} as const;

function cleanRef(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > ANSWER_CITATION_LIMITS.ref) return undefined;
  return trimmed;
}

function cleanFields(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    const field = cleanRef(entry);
    if (!field || seen.has(field)) continue;
    seen.add(field);
    out.push(field);
    if (out.length >= ANSWER_CITATION_LIMITS.fields) break;
  }
  return out.length > 0 ? out : undefined;
}

/** 单条引用清洗：object_id 与 spec_urn 缺一即整条丢弃。 */
export function sanitizeAnswerCitation(raw: unknown): AnswerCitation | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  const objectId = cleanRef(record.object_id);
  const specUrn = cleanRef(record.spec_urn);
  if (!objectId || !specUrn) return undefined;
  const title =
    typeof record.title === 'string' && record.title.trim()
      ? Array.from(record.title.trim())
          .slice(0, ANSWER_CITATION_LIMITS.title)
          .join('')
      : undefined;
  const fields = cleanFields(record.fields);
  return {
    object_id: objectId,
    spec_urn: specUrn,
    ...(title ? { title } : {}),
    ...(fields ? { fields } : {}),
  };
}

/**
 * answer 形状清洗（服务端唯一入口，客户端读响应时同样先过一遍）：
 *
 * - `"文本"` → `{ text }`（旧模型 / 旧端点，完全兼容）；
 * - `{ text, citations }` → 清洗后同上，`citations` 全部非法则整块省略；
 * - 其它形状（数字 / 数组 / `{ citations: [...] }` 无 text / 空白文本）→ `undefined`。
 */
export function sanitizeAnswer(raw: unknown): AnswerPayload | undefined {
  if (typeof raw === 'string') {
    const text = raw.trim();
    return text ? { text } : undefined;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  const text = typeof record.text === 'string' ? record.text.trim() : '';
  if (!text) return undefined;
  const citations = Array.isArray(record.citations)
    ? record.citations
        .map((entry) => sanitizeAnswerCitation(entry))
        .filter((entry): entry is AnswerCitation => Boolean(entry))
    : [];
  return citations.length > 0 ? { text, citations } : { text };
}

/** 回答卡 / toast 只关心正文时用它，避免每处都判空。 */
export function answerTextOf(answer: AnswerPayload | undefined): string {
  return answer ? answer.text.trim() : '';
}

export interface FilterAnswerCitationsResult {
  /** 过滤后的引用（可能为空数组）。 */
  citations: AnswerCitation[];
  /** 每一项是被丢弃的越界 id 对应的 audit 说明（≤120 字）。 */
  corrections: string[];
  /** 被丢弃的引用条数（调试日志用）。 */
  dropped: number;
}

/**
 * 客户端白名单过滤（ADR-011 §3）：`object_id` 必须命中候选白名单
 * （`candidateIds` ∪ object 作用域当前对象）才保留。服务端不存对象，
 * 因此存在性 / 作用域校验只在这里做；越界 id 绝不渲染成可点击来源。
 */
export function filterAnswerCitations(
  citations: readonly unknown[] | undefined,
  allowedIds: Iterable<string>
): FilterAnswerCitationsResult {
  const allowed = new Set<string>();
  for (const id of allowedIds) {
    if (typeof id === 'string' && id.trim()) allowed.add(id.trim());
  }
  const kept: AnswerCitation[] = [];
  const corrections: string[] = [];
  const seen = new Set<string>();
  let dropped = 0;
  for (const raw of citations ?? []) {
    const citation = sanitizeAnswerCitation(raw);
    if (!citation) {
      dropped += 1;
      continue;
    }
    if (!allowed.has(citation.object_id)) {
      dropped += 1;
      const message = `回答引用 object_id=${citation.object_id} 不在候选/当前对象中（已丢弃）`.slice(
        0,
        120
      );
      if (!corrections.includes(message)) corrections.push(message);
      continue;
    }
    // 同一对象只保留第一条（回答卡一行一个来源）。
    if (seen.has(citation.object_id)) continue;
    seen.add(citation.object_id);
    kept.push(citation);
  }
  return { citations: kept, corrections, dropped };
}

/**
 * 调试日志 / 审计摘要：「回答引用 N 条（obj_a 标题、obj_b 标题）；丢弃 M 条越界引用」。
 * 没有任何引用时返回 undefined，调用方不必再判空。
 */
export function describeAnswerCitations(
  citations: readonly AnswerCitation[] | undefined,
  dropped = 0
): string | undefined {
  const kept = citations?.length ?? 0;
  if (kept === 0 && dropped === 0) return undefined;
  const parts: string[] = [];
  if (kept > 0) {
    const preview = (citations ?? [])
      .slice(0, 3)
      .map((citation) => citation.title?.trim() || citation.object_id)
      .join('、');
    parts.push(`回答引用 ${kept} 条（${preview}）`);
  }
  if (dropped > 0) parts.push(`丢弃 ${dropped} 条越界引用`);
  return `${parts.join('；')}`.slice(0, 160);
}
