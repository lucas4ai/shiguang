/**
 * 依据卡证据行（P1-2 ②）：字段 chips 升格为「字段名：值」证据行。
 *
 * 纯函数、零 DOM 依赖：值只从目标对象的**真实 payload** 取（经
 * `formatFieldValue` 压平对象 / 数组），最长 40 字截断；payload 没有该
 * 字段或值为空 → 只列字段名，**不编造值**（ADR-011 白名单语义：不伪造
 * 来源）。字段名去空白、去重并截到同样上限。
 *
 * 单测见 `answerEvidence.test.ts`。
 */
import { formatFieldValue } from './schemaForm';

export interface AnswerEvidenceRow {
  field: string;
  /** 空字符串 = payload 没有该字段 / 值为空（渲染时只列字段名）。 */
  value: string;
}

export const ANSWER_EVIDENCE_VALUE_MAX = 40;

function clean(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function truncate(raw: string): string {
  const value = clean(raw);
  if (!value) return '';
  return value.length > ANSWER_EVIDENCE_VALUE_MAX
    ? `${value.slice(0, ANSWER_EVIDENCE_VALUE_MAX - 1)}…`
    : value;
}

/**
 * 字段名列表 + 目标对象 payload → 证据行列表。
 * `payload` 传 null（对象已删除 / 不在列表）时每行只保留字段名。
 */
export function buildAnswerEvidenceRows(
  fields: readonly string[],
  payload: Record<string, unknown> | null
): AnswerEvidenceRow[] {
  const rows: AnswerEvidenceRow[] = [];
  const seen = new Set<string>();
  for (const field of fields) {
    const key = clean(field).slice(0, ANSWER_EVIDENCE_VALUE_MAX);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const rawValue = payload ? payload[key] : undefined;
    const value =
      rawValue === undefined || rawValue === null ? '' : formatFieldValue(rawValue);
    rows.push({ field: key, value: truncate(value) });
  }
  return rows;
}
