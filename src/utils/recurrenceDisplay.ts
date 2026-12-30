/**
 * 循环规则的展示模型（ADR-023）：把 `payload.recurrence_rule` / `recurrence`
 * 变成 UI 可直接渲染的文案 + 未来触发时刻 + 数据覆盖提示。
 *
 * 纯函数（零 DOM）：`now` 可注入，方便单测/快照。日期计算全部委托给
 * `@shiguang/core` 的 `nextOccurrences`（与调度/派生完全同一套逻辑，不重复实现）。
 */
import {
  describeRecurrenceRule,
  nextOccurrences,
  normalizeRecurrenceRule,
  recurrenceDataWarning,
  type RecurrenceOccurrence,
  type RecurrenceRule,
} from '@shiguang/core';

export interface RecurrenceDisplayInfo {
  /** 结构化规则（老数据只有自然语言 recurrence 时为 null）。 */
  rule: RecurrenceRule | null;
  /** 人类可读文案（有结构化规则时以规则为准，否则回落老 recurrence 字符串）。 */
  text: string;
  /** 未来 3 次触发（结构化规则才算得出；无则为空数组）。 */
  occurrences: RecurrenceOccurrence[];
  /** 最近一次触发的本地日历日 `YYYY-MM-DD`。 */
  nextDate: string | null;
  /** 最近一次触发的钟点 `HH:mm`。 */
  nextClock: string | null;
  /** 紧凑短标签：`12-30 14:30`（跨年带年份）。 */
  nextShort: string | null;
  /** 数据未覆盖年份等必须让用户看到的提示；无则 null。 */
  warning: string | null;
  /** 老数据：只有自由文本 recurrence、没有可执行规则。 */
  legacyTextOnly: boolean;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function shortDate(date: string, today: string): string {
  return date.slice(0, 4) === today.slice(0, 4) ? date.slice(5) : date;
}

/** 从 payload 构建展示信息；既没有结构化规则也没有 recurrence 文本 → null。 */
export function recurrenceDisplayInfo(
  payload: Record<string, unknown>,
  now: Date = new Date(),
  tzOffsetMinutes: number = -now.getTimezoneOffset()
): RecurrenceDisplayInfo | null {
  const rule = normalizeRecurrenceRule(payload?.recurrence_rule);
  const legacyText =
    typeof payload?.recurrence === 'string' && payload.recurrence.trim()
      ? payload.recurrence.trim()
      : null;
  if (!rule && !legacyText) return null;

  if (!rule) {
    return {
      rule: null,
      text: legacyText!,
      occurrences: [],
      nextDate: null,
      nextClock: null,
      nextShort: null,
      warning: null,
      legacyTextOnly: true,
    };
  }

  const occurrences = nextOccurrences(rule, { now, tzOffsetMinutes, limit: 3 });
  const first = occurrences[0] ?? null;
  const today = new Date(now.getTime() + tzOffsetMinutes * 60_000).toISOString().slice(0, 10);
  // 结构化规则存在时以规则文案为准（人改了规则后旧文案可能过期）
  const text = describeRecurrenceRule(rule);
  return {
    rule,
    text,
    occurrences,
    nextDate: first?.date ?? null,
    nextClock: first?.at.slice(11, 16) ?? null,
    nextShort: first ? `${shortDate(first.date, today)} ${first.at.slice(11, 16)}` : null,
    warning: recurrenceDataWarning(rule, now, tzOffsetMinutes),
    legacyTextOnly: false,
  };
}

/** 「2026-12-30 14:30 · 元旦前2天」 */
export function formatOccurrenceLine(occurrence: RecurrenceOccurrence): string {
  return `${occurrence.date} ${occurrence.at.slice(11, 16)} · ${occurrence.label}`;
}

/** 规则的「下一个触发」一句文案（列表 chip title / 详情用）。 */
export function recurrenceNextSentence(info: RecurrenceDisplayInfo | null): string {
  if (!info) return '';
  if (info.legacyTextOnly) return `重复：${info.text}（自然语言规则，暂不自动触发）`;
  if (!info.nextDate) return `循环：${info.text}（暂时算不出下一次触发）`;
  return `下次触发：${info.nextDate} ${info.nextClock}`;
}

/** 钟点展示 `14:30`。 */
export function formatClock(time: { hour: number; minute: number } | undefined): string {
  const hour = time?.hour ?? 9;
  const minute = time?.minute ?? 0;
  return `${pad2(hour)}:${pad2(minute)}`;
}

const FREQ_LABELS: Record<string, string> = {
  daily: '每天',
  workday: '每个工作日',
  weekly: '每周',
  monthly: '每月',
  yearly: '每年（阳历）',
  holiday: '法定节假日',
  lunar: '农历',
};

export function freqLabel(freq: string | undefined): string {
  return (freq && FREQ_LABELS[freq]) || '循环';
}

/** 「30 分钟前」不需要；这里只给 数据覆盖区间 文案。 */
export const RECURRENCE_COVERAGE_HINT = '法定节假日数据：中国大陆 2004–2027 年（含调休补班日）';
