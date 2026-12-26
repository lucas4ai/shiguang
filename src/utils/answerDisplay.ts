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

/**
 * object 作用域兜底引用（P0-2 ②）：模型没给 citations 但确实回答了当前
 * 对象时，补一条只用**真实 id / spec_urn / 标题**的引用，`fields: []`
 * （不编造字段）。只给 targetObjectId + 它的标题 / spec。
 */
export interface AnswerFallbackCitation {
  objectId: string;
  specUrn: string;
  title?: string;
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
 * - `fallbackCitation`（可选）：目标对象真实存在且模型未给**任何**可用引用时，
 *   补一条 `{object_id, spec_urn, title, fields: []}`（不编造 fields）。
 */
export function resolveClientAnswer(
  raw: unknown,
  allowedIds: Iterable<string>,
  fallbackCitation?: AnswerFallbackCitation
): ResolvedClientAnswer {
  const parsed = sanitizeAnswer(raw);
  if (!parsed) return { ...EMPTY_RESOLVED };
  const filtered = filterAnswerCitations(parsed.citations, allowedIds);
  let citations = filtered.citations;
  let dropped = filtered.dropped;
  let debugSummary = describeAnswerCitations(citations, dropped);
  if (citations.length === 0 && fallbackCitation) {
    const objectId = fallbackCitation.objectId.trim();
    const specUrn = fallbackCitation.specUrn.trim();
    const allowed = new Set<string>();
    for (const id of allowedIds) {
      if (typeof id === 'string' && id.trim()) allowed.add(id.trim());
    }
    // 兜底引用只能用真实 id：必须在这轮白名单内（候选 / 当前对象）。
    if (objectId && specUrn && allowed.has(objectId)) {
      const title = fallbackCitation.title?.trim();
      citations = [
        {
          object_id: objectId,
          spec_urn: specUrn,
          ...(title ? { title } : {}),
          fields: [],
        },
      ];
      debugSummary = describeAnswerCitations(citations, dropped);
    }
  }
  const answer: AnswerPayload = {
    text: parsed.text,
    ...(citations.length > 0 ? { citations } : {}),
  };
  return {
    answer,
    text: parsed.text,
    citations,
    dropped,
    corrections: filtered.corrections,
    ...(debugSummary !== undefined ? { debugSummary } : {}),
  };
}

// ---------------------------------------------------------------------------
// 回答卡独立状态（P0-2 ①）
// ---------------------------------------------------------------------------

/** 回答卡的作用域种类（home / type / search / object）：不再要求 objectId。 */
export type AnswerCardScope = 'home' | 'type' | 'object' | 'search';

/** 卡状态（P0-2 ①）：脱离 objectId 的独立产物，四个作用域共用同一张卡。 */
export interface AnswerCardState {
  scope: AnswerCardScope;
  /** 卡头标题（作用域描述 / 对象标题）。 */
  title: string;
  answer: string;
  /** ADR-011：已过白名单的回答引用（无引用时不占位）。 */
  citations: AnswerCitation[];
  /** 被丢弃的越界引用条数（>0 时卡内注明「M 条引用未通过校验」）。 */
  dropped: number;
  /** object 作用域：回答归属的对象 id（其它作用域为 null）。 */
  objectId: string | null;
  /** 同次返回里已应用的字段变更摘要（有 items 时）。 */
  changedSummary?: string;
}

/**
 * 回答卡状态构造（纯函数）：App.tsx 只需要一个入口，避免四处手写字段。
 * 正文为空 → null（不渲染空卡）。
 */
export function buildAnswerCardState(input: {
  scope: AnswerCardScope;
  title: string;
  resolved: ResolvedClientAnswer;
  objectId?: string | null;
  changedSummary?: string;
}): AnswerCardState | null {
  const clean = (input.resolved.text ?? '').trim();
  if (!clean) return null;
  // P0-7：渲染前统一过一次敏感原文拦截（纯函数，只影响正文，不动 citations）。
  const answer = redactSensitiveAnswer(clean).text;
  return {
    scope: input.scope,
    title: input.title.trim(),
    answer,
    citations: input.resolved.citations,
    dropped: input.resolved.dropped,
    objectId: input.objectId ?? null,
    ...(input.changedSummary ? { changedSummary: input.changedSummary } : {}),
  };
}

// ---------------------------------------------------------------------------
// 敏感原文二次拦截（P0-7）
// ---------------------------------------------------------------------------

/** 命中后用于替换的占位文案前缀（保留语义，不复述原文）。 */
export const SENSITIVE_ANSWER_MASK = '[已屏蔽敏感号码';

/** 占位符尾部（含尾号）。 */
const SENSITIVE_ANSWER_MASK_SUFFIX = ']';

/** 16–19 位连续数字（可带空格 / 短横线分隔），命中即视为疑似银行卡 / 证件号。 */
const LONG_DIGIT_RUN = /(\d)(?:[ -]?(\d)){15,18}/g;
/** 18 位身份证：17 位数字 + 校验位（X），前后不再紧贴数字。 */
const ID_CARD = /(?<![\dXx])\d{17}[\dXx](?![\d])/g;
/** 独立 16 位纯数字（银行卡常见长度），前后不再紧贴数字。 */
const BANK_CARD = /(?<![\dXx])\d{16}(?![\d])/g;

/** 从原始匹配串提取尾号后 4 位（去分隔符）。 */
function tailOf(raw: string): string {
  const digits = raw.replace(/[^\dXx]/g, '');
  return digits.slice(-4);
}

/**
 * 回答正文敏感原文二次拦截（P0-7 / D-5，确定性要求）：
 *
 * 模型已被提示词要求不复述证件号 / 银行卡号 / 密码 / 验证码，但**不能只靠提示词**
 * —— 渲染前再做一次纯函数拦截，把 16–19 位连续数字（含空格 / 短横线）替换成
 * 「[已屏蔽敏感号码·尾号 XXXX]」：保留尾号帮助用户定位对象，其余数字不再上屏。
 *
 * 只处理「看起来像卡号 / 证件号」的长数字串：年份、金额、手机号（≤11 位）、
 * 13 位毫秒时间戳（≤15 位）不受影响。纯函数（不修改入参）。
 */
export function redactSensitiveAnswer(text: string): {
  text: string;
  redacted: number;
} {
  if (!text) return { text: '', redacted: 0 };
  let redacted = 0;
  const replace = (match: string) => {
    redacted += 1;
    return `${SENSITIVE_ANSWER_MASK}·尾号 ${tailOf(match)}${SENSITIVE_ANSWER_MASK_SUFFIX}`;
  };
  let next = text.replace(ID_CARD, replace).replace(BANK_CARD, replace).replace(LONG_DIGIT_RUN, replace);
  // 连续替换可能产生重复占位（如 18 位身份证先命中再被长串命中）→ 合并相邻占位
  // （保留最后一个尾号）。
  next = next.replace(
    new RegExp(
      `(?:${SENSITIVE_ANSWER_MASK.replace(/[[\]]/g, '\\$&')}·尾号 [0-9Xx]{4}${SENSITIVE_ANSWER_MASK_SUFFIX.replace(']', '\\]')}\\s*){2,}`,
      'g'
    ),
    (group) => {
      const lastTail = /尾号 ([0-9Xx]{4})[^]*$/.exec(group)?.[1] ?? '';
      return `${SENSITIVE_ANSWER_MASK}·尾号 ${lastTail}${SENSITIVE_ANSWER_MASK_SUFFIX}`;
    }
  );
  return { text: next, redacted };
}
