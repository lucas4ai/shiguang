/**
 * 循环规则展示 + 编辑（ADR-023 / item 92）。
 *
 * 一个对象「长期存在、按规则反复触发提醒」的可视化入口：
 * - 规则文案（如「法定假期前2天 14:30（跳过普通周末，落在法定节假日内的周末保留）」）；
 * - 未来 3 次触发时刻（纯函数算，和调度用同一套逻辑）；
 * - 数据未覆盖年份的显式提示（不静默不响）；
 * - 轻量结构化编辑（频率 / 假期锚点 / 工作日过滤 / 农历 / 钟点），
 *   保存只写 `payload.recurrence_rule`，`reminder_at` 由 App 用 system op 派生
 *   （沿用联系人生日提醒的同款范式，避免给人肉手改的 reminder_at 加 human lock）。
 *
 * 移动端也完整可见（不隐藏任何列）。
 */
import { useEffect, useState } from 'react';
import { CalendarClock, Pencil, Repeat, RotateCcw, TriangleAlert, X } from 'lucide-react';
import type { RecurrenceRule } from '@shiguang/core';
import {
  formatClock,
  formatOccurrenceLine,
  RECURRENCE_COVERAGE_HINT,
  recurrenceDisplayInfo,
  type RecurrenceDisplayInfo,
} from '../../utils/recurrenceDisplay';

const WEEKDAYS: Array<{ value: number; label: string }> = [
  { value: 1, label: '一' },
  { value: 2, label: '二' },
  { value: 3, label: '三' },
  { value: 4, label: '四' },
  { value: 5, label: '五' },
  { value: 6, label: '六' },
  { value: 0, label: '日' },
];

const HOLIDAY_OPTIONS = [
  { value: '', label: '全部法定节假日' },
  { value: '元旦', label: '元旦' },
  { value: '春节', label: '春节' },
  { value: '清明', label: '清明' },
  { value: '劳动节', label: '劳动节' },
  { value: '端午', label: '端午' },
  { value: '中秋', label: '中秋' },
  { value: '国庆节', label: '国庆节' },
];

const FREQ_OPTIONS: Array<{ value: RecurrenceRule['freq']; label: string }> = [
  { value: 'holiday', label: '法定节假日锚点（假期前/后 N 天）' },
  { value: 'workday', label: '每个工作日' },
  { value: 'lunar', label: '农历（每年月日 / 每月农历日）' },
  { value: 'weekly', label: '每周固定星期' },
  { value: 'monthly', label: '每月固定几号' },
  { value: 'yearly', label: '每年阳历月日' },
  { value: 'daily', label: '每天' },
];

const INPUT =
  'rounded-md border border-line bg-canvas px-2 py-1 text-label text-ink tabular-nums focus:border-accent focus:outline-none';
const SELECT = `${INPUT} pr-6`;

function blankRule(): RecurrenceRule {
  return {
    version: 1,
    freq: 'holiday',
    interval: 1,
    holidayAnchor: 'before',
    anchorPoint: 'segmentStart',
    holidayNames: null,
    offsetDays: 2,
    offsetUnit: 'day',
    dayFilter: { skipWeekend: true, keepIfLegalHoliday: true },
    time: { hour: 14, minute: 30 },
    endsAt: null,
    text: null,
  };
}

/** 编辑态：把规则（或空白默认值）变成受控的草稿结构。 */
interface RuleDraft {
  freq: RecurrenceRule['freq'];
  interval: number;
  byWeekday: number[];
  byMonthDay: number;
  byMonth: number;
  lunarMonth: number;
  lunarDay: number;
  lunarLeap: 'skip' | 'keep';
  lunarMonthly: boolean;
  holidayAnchor: 'before' | 'after' | 'on';
  offsetDays: number;
  offsetUnit: 'day' | 'workday';
  holidayName: string;
  skipWeekend: boolean;
  keepIfLegalHoliday: boolean;
  workdayOnly: boolean;
  hour: number;
  minute: number;
}

function draftOf(rule: RecurrenceRule | null, fallback: RecurrenceRule): RuleDraft {
  const r = rule ?? fallback;
  const filter = r.dayFilter ?? {};
  return {
    freq: r.freq,
    interval: r.interval ?? 1,
    byWeekday: r.byWeekday && r.byWeekday.length > 0 ? r.byWeekday : [1],
    byMonthDay: r.byMonthDay?.[0] ?? 1,
    byMonth: r.byMonth ?? 1,
    lunarMonth: r.lunarMonth ?? 8,
    lunarDay: r.lunarDay ?? 15,
    lunarLeap: r.lunarLeap === 'keep' ? 'keep' : 'skip',
    lunarMonthly: r.freq === 'lunar' && (r.lunarMonth ?? null) === null,
    holidayAnchor: r.holidayAnchor ?? 'before',
    offsetDays: r.offsetDays ?? 0,
    offsetUnit: r.offsetUnit === 'workday' ? 'workday' : 'day',
    holidayName: r.holidayNames?.[0] ?? '',
    skipWeekend: filter.skipWeekend === true,
    keepIfLegalHoliday: filter.keepIfLegalHoliday === true,
    workdayOnly: filter.workdayOnly === true,
    hour: r.time?.hour ?? 9,
    minute: r.time?.minute ?? 0,
  };
}

function ruleFromDraft(d: RuleDraft): RecurrenceRule {
  const base: RecurrenceRule = {
    version: 1,
    freq: d.freq,
    interval: Math.max(1, Math.round(d.interval) || 1),
    time: { hour: Math.min(23, Math.max(0, d.hour)), minute: Math.min(59, Math.max(0, d.minute)) },
    endsAt: null,
    text: null,
  };
  if (d.freq === 'weekly') base.byWeekday = [...d.byWeekday].sort((a, b) => a - b);
  if (d.freq === 'monthly') base.byMonthDay = [d.byMonthDay];
  if (d.freq === 'yearly') {
    base.byMonth = d.byMonth;
    base.byMonthDay = [d.byMonthDay];
  }
  if (d.freq === 'lunar') {
    base.lunarMonth = d.lunarMonthly ? null : d.lunarMonth;
    base.lunarDay = d.lunarDay;
    base.lunarLeap = d.lunarLeap;
  }
  if (d.freq === 'holiday') {
    base.holidayAnchor = d.holidayAnchor;
    base.anchorPoint = d.holidayAnchor === 'after' ? 'segmentEnd' : 'segmentStart';
    base.holidayNames = d.holidayName ? [d.holidayName] : null;
    base.offsetDays = Math.max(0, Math.round(d.offsetDays) || 0);
    base.offsetUnit = d.offsetUnit;
  }
  if (d.freq === 'holiday' || d.freq === 'workday') {
    const filter: NonNullable<RecurrenceRule['dayFilter']> = {};
    if (d.skipWeekend) filter.skipWeekend = true;
    if (d.keepIfLegalHoliday) filter.keepIfLegalHoliday = true;
    if (d.workdayOnly) filter.workdayOnly = true;
    if (Object.keys(filter).length > 0) base.dayFilter = filter;
  }
  return base;
}

export interface RecurrenceSummaryProps {
  payload: Record<string, unknown>;
  /** 保存结构化规则（写 `payload.recurrence_rule`）；不传 → 只读展示。 */
  onSaveRule?: (rule: RecurrenceRule | null) => void | Promise<void>;
  /** 可注入的「当前时间」（测试用）。 */
  now?: Date;
}

export function RecurrenceSummary({ payload, onSaveRule, now }: RecurrenceSummaryProps) {
  const [editing, setEditing] = useState(false);
  const info: RecurrenceDisplayInfo | null = recurrenceDisplayInfo(payload, now ?? new Date());
  const [draft, setDraft] = useState<RuleDraft>(() => draftOf(info?.rule ?? null, blankRule()));

  useEffect(() => {
    if (editing) return;
    setDraft(draftOf(info?.rule ?? null, blankRule()));
    // 规则在外部被改（比如 AI 改写）→ 收起编辑态时同步草稿
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload.recurrence_rule, editing]);

  if (!info) return null;

  const patch = (next: Partial<RuleDraft>) => setDraft((prev) => ({ ...prev, ...next }));
  const save = async () => {
    if (!onSaveRule) return;
    await onSaveRule(ruleFromDraft(draft));
    setEditing(false);
  };
  const disable = async () => {
    if (!onSaveRule) return;
    await onSaveRule(null);
    setEditing(false);
  };

  return (
    <section
      data-recurrence-summary
      className="rounded-lg border border-line bg-canvas px-3 py-2.5 space-y-2"
    >
      <div className="flex items-start gap-2">
        <Repeat className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-label font-medium text-ink break-words">{info.text}</p>
          {info.legacyTextOnly ? (
            <p className="sg-subtle text-ink-muted">
              这是自然语言重复规则（老数据），暂不自动触发；点右侧「编辑」可改成结构化循环。
            </p>
          ) : info.nextDate ? (
            <p data-recurrence-next className="text-meta text-ink-secondary tabular-nums">
              下次触发：{info.nextDate} {info.nextClock}
            </p>
          ) : (
            <p className="text-label font-medium text-status-warning">暂时算不出下一次触发（放假安排未覆盖或已过期）</p>
          )}
        </div>
        {onSaveRule && !editing && (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-label text-ink-secondary hover:border-line-strong hover:text-ink"
            >
              <Pencil className="h-3 w-3" aria-hidden="true" />
              {info.legacyTextOnly ? '编辑' : '改规则'}
            </button>
          </div>
        )}
        {editing && (
          <button
            type="button"
            aria-label="取消编辑"
            onClick={() => setEditing(false)}
            className="rounded-md p-1 text-ink-muted hover:bg-surface-muted hover:text-ink"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {info.warning && (
        <p data-recurrence-warning className="flex items-start gap-1.5 text-label font-medium text-status-warning">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{info.warning}</span>
        </p>
      )}

      {!editing && info.occurrences.length > 1 && (
        <ul data-recurrence-occurrences className="space-y-0.5 border-t border-line/70 pt-2">
          {info.occurrences.map((o, i) => (
            <li key={o.at} className="flex items-center gap-1.5 text-meta text-ink-secondary tabular-nums">
              <CalendarClock className="h-3 w-3 shrink-0 text-ink-muted" aria-hidden="true" />
              <span className={i === 0 ? 'text-ink' : ''}>{formatOccurrenceLine(o)}</span>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <div className="space-y-2 border-t border-line/70 pt-2" data-recurrence-editor>
          <label className="flex flex-wrap items-center gap-2 text-meta text-ink-secondary">
            频率
            <select
              aria-label="循环频率"
              value={draft.freq}
              onChange={(e) => patch({ freq: e.target.value as RecurrenceRule['freq'] })}
              className={SELECT}
            >
              {FREQ_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>

          {draft.freq === 'weekly' && (
            <div className="flex flex-wrap items-center gap-1.5 text-meta text-ink-secondary">
              每周
              {WEEKDAYS.map((d) => {
                const active = draft.byWeekday.includes(d.value);
                return (
                  <button
                    key={d.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      patch({
                        byWeekday: active
                          ? draft.byWeekday.filter((v) => v !== d.value)
                          : [...draft.byWeekday, d.value],
                      })
                    }
                    className={`h-6 w-6 rounded-md border text-meta ${
                      active
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-line text-ink-muted hover:border-line-strong'
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          )}

          {draft.freq === 'monthly' && (
            <label className="flex items-center gap-2 text-meta text-ink-secondary">
              每月
              <input
                type="number"
                min={1}
                max={31}
                value={draft.byMonthDay}
                onChange={(e) => patch({ byMonthDay: Number(e.target.value) })}
                className={`${INPUT} w-16`}
              />
              日
            </label>
          )}

          {draft.freq === 'yearly' && (
            <div className="flex items-center gap-2 text-meta text-ink-secondary">
              每年
              <input
                type="number"
                min={1}
                max={12}
                value={draft.byMonth}
                onChange={(e) => patch({ byMonth: Number(e.target.value) })}
                className={`${INPUT} w-14`}
              />
              月
              <input
                type="number"
                min={1}
                max={31}
                value={draft.byMonthDay}
                onChange={(e) => patch({ byMonthDay: Number(e.target.value) })}
                className={`${INPUT} w-14`}
              />
              日
            </div>
          )}

          {draft.freq === 'holiday' && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-meta text-ink-secondary">
                <select
                  aria-label="假期范围"
                  value={draft.holidayName}
                  onChange={(e) => patch({ holidayName: e.target.value })}
                  className={SELECT}
                >
                  {HOLIDAY_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="假期锚点"
                  value={draft.holidayAnchor}
                  onChange={(e) => patch({ holidayAnchor: e.target.value as RuleDraft['holidayAnchor'] })}
                  className={SELECT}
                >
                  <option value="before">前几天</option>
                  <option value="after">后几天</option>
                  <option value="on">当天</option>
                </select>
                {draft.holidayAnchor !== 'on' && (
                  <>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      aria-label="偏移天数"
                      value={draft.offsetDays}
                      onChange={(e) => patch({ offsetDays: Number(e.target.value) })}
                      className={`${INPUT} w-14`}
                    />
                    <select
                      aria-label="偏移单位"
                      value={draft.offsetUnit}
                      onChange={(e) => patch({ offsetUnit: e.target.value as RuleDraft['offsetUnit'] })}
                      className={SELECT}
                    >
                      <option value="day">天（自然日）</option>
                      <option value="workday">个工作日</option>
                    </select>
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-ink-secondary">
                <label className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={draft.skipWeekend}
                    onChange={(e) => patch({ skipWeekend: e.target.checked })}
                    className="h-[14px] w-[14px] accent-[var(--sg-accent)]"
                  />
                  跳过普通周末
                </label>
                <label className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={draft.keepIfLegalHoliday}
                    onChange={(e) => patch({ keepIfLegalHoliday: e.target.checked })}
                    className="h-[14px] w-[14px] accent-[var(--sg-accent)]"
                  />
                  落点在法定假日内则保留
                </label>
                <label className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={draft.workdayOnly}
                    onChange={(e) => patch({ workdayOnly: e.target.checked })}
                    className="h-[14px] w-[14px] accent-[var(--sg-accent)]"
                  />
                  只要工作日（含调休补班日）
                </label>
              </div>
            </>
          )}

          {draft.freq === 'workday' && (
            <label className="inline-flex items-center gap-1 text-meta text-ink-secondary">
              <input
                type="checkbox"
                checked={draft.workdayOnly}
                onChange={(e) => patch({ workdayOnly: e.target.checked })}
                className="h-[14px] w-[14px] accent-[var(--sg-accent)]"
              />
              只要工作日（含调休补班日）
            </label>
          )}

          {draft.freq === 'lunar' && (
            <div className="flex flex-wrap items-center gap-2 text-meta text-ink-secondary">
              <label className="inline-flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={draft.lunarMonthly}
                  onChange={(e) => patch({ lunarMonthly: e.target.checked })}
                  className="h-[14px] w-[14px] accent-[var(--sg-accent)]"
                />
                每月（如初一 / 十五）
              </label>
              {!draft.lunarMonthly && (
                <label className="inline-flex items-center gap-1">
                  农历
                  <input
                    type="number"
                    min={1}
                    max={12}
                    aria-label="农历月"
                    value={draft.lunarMonth}
                    onChange={(e) => patch({ lunarMonth: Number(e.target.value) })}
                    className={`${INPUT} w-14`}
                  />
                  月
                </label>
              )}
              <label className="inline-flex items-center gap-1">
                <input
                  type="number"
                  min={1}
                  max={30}
                  aria-label="农历日"
                  value={draft.lunarDay}
                  onChange={(e) => patch({ lunarDay: Number(e.target.value) })}
                  className={`${INPUT} w-14`}
                />
                日
              </label>
              {!draft.lunarMonthly && (
                <select
                  aria-label="闰月策略"
                  value={draft.lunarLeap}
                  onChange={(e) => patch({ lunarLeap: e.target.value as RuleDraft['lunarLeap'] })}
                  className={SELECT}
                >
                  <option value="skip">闰月不算</option>
                  <option value="keep">闰月也算</option>
                </select>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-meta text-ink-secondary">
              钟点
              <input
                type="time"
                aria-label="触发钟点"
                value={formatClock({ hour: draft.hour, minute: draft.minute })}
                onChange={(e) => {
                  const [h, m] = e.target.value.split(':').map(Number);
                  patch({ hour: h ?? 9, minute: m ?? 0 });
                }}
                className={INPUT}
              />
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={disable}
                className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-label text-ink-muted hover:border-line-strong hover:text-ink"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                停用循环
              </button>
              <button
                type="button"
                onClick={save}
                className="rounded-md border border-accent bg-accent-solid px-2.5 py-1 text-label font-medium text-white dark:text-slate-950"
              >
                保存规则
              </button>
            </div>
          </div>
        </div>
      )}

      {!editing && (
        <p className="sg-subtle text-ink-muted">{RECURRENCE_COVERAGE_HINT}</p>
      )}
    </section>
  );
}
