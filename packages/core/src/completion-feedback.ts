/**
 * 完成反馈纯函数内核（收尾实现 A：完成后的反馈效果）。
 *
 * 原则：只在原地、短暂、不打断、可关闭；尊重 prefers-reduced-motion。
 * 本模块只做**可测的确定性计算**（今日进度 / 连续天数 / 偶发文案 / 里程碑判定），
 * 不含 DOM / 仓储 / 计时器 / 音频；客户端副作用（动画、toast、声音、开关）在
 * `src/utils/completionFeedback.ts` 与 `src/components/shared/CompletionFeedbackLayer.tsx`。
 */
import { SPEC_URNS, type ShiguangObject } from './types';

export const ENCOURAGEMENT_LINES: readonly string[] = [
  '搞定一件',
  '又清掉一件',
  '干得漂亮',
  '这件事，收工',
  '向前一步',
  '清爽了一点',
];

/** 偶发文案间隔：每 5–8 次完成随机一句（同一会话不重复）。 */
export const ENCOURAGEMENT_MIN_GAP = 5;
export const ENCOURAGEMENT_MAX_GAP = 8;

/** 连续多日完成达到该天数即触发里程碑庆祝。 */
export const STREAK_MILESTONE_DAYS = 3;

/** 本地日界键（`YYYY-MM-DD`）：本地时间 = UTC + offsetMinutes。 */
export function localDayKey(value: string | Date, tzOffsetMinutes: number): string {
  const ms = typeof value === 'string' ? Date.parse(value) : value.getTime();
  if (!Number.isFinite(ms)) return '';
  const shifted = new Date(ms + tzOffsetMinutes * 60_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 待办截止日所属本地日键：date-only 直接取原值，ISO 按本地日界换算；非法返回 ''。 */
function todoDueDayKey(dueRaw: unknown, tzOffsetMinutes: number): string {
  if (typeof dueRaw !== 'string' || !dueRaw.trim()) return '';
  const text = dueRaw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  return localDayKey(text, tzOffsetMinutes);
}

function isLiveTodo(obj: ShiguangObject): boolean {
  return obj.spec_urn === SPEC_URNS.TODO && !obj.deleted_at && !obj.purged_at;
}

function statusOf(obj: ShiguangObject): string {
  const value = obj.payload?.status;
  return typeof value === 'string' ? value : '';
}

export interface TodayTodoProgress {
  /** 今天完成的待办数（completed_at 落在本地今天）。 */
  doneToday: number;
  /** 仍开着且截止日 ≤ 今天（今天到期 + 已逾期）的待办数。 */
  openToday: number;
  /** 今日分母 = doneToday + openToday。 */
  total: number;
  /** doneToday / total（total=0 时为 0）。 */
  ratio: number;
}

/**
 * 今日完成进度：分母 = 今天已完成的 + 仍开着且今天到期/已逾期的。
 * 无截止日期的待办不进分母（无截止日期 ≠ 今天到期）。
 */
export function computeTodayTodoProgress(
  objects: readonly ShiguangObject[],
  now: Date,
  tzOffsetMinutes: number
): TodayTodoProgress {
  const todayKey = localDayKey(now, tzOffsetMinutes);
  let doneToday = 0;
  let openToday = 0;
  for (const obj of objects) {
    if (!isLiveTodo(obj)) continue;
    const status = statusOf(obj);
    if (status === 'cancelled' || status === 'archived') continue;
    if (status === 'done') {
      const completedDay = localDayKey(String(obj.payload?.completed_at ?? ''), tzOffsetMinutes);
      if (completedDay && completedDay === todayKey) doneToday += 1;
      continue;
    }
    const dueDay = todoDueDayKey(obj.payload?.due_at, tzOffsetMinutes);
    if (dueDay && dueDay <= todayKey) openToday += 1;
  }
  const total = doneToday + openToday;
  return {
    doneToday,
    openToday,
    total,
    ratio: total > 0 ? doneToday / total : 0,
  };
}

/**
 * 连续多日完成天数：从今天（或最近一个完成日）往前数，连续每天至少完成 1 条待办。
 * 今天尚未完成时从昨天起算（保留连续记录），否则从今天起算。
 */
export function computeCompletionStreak(
  objects: readonly ShiguangObject[],
  now: Date,
  tzOffsetMinutes: number
): number {
  const days = new Set<string>();
  for (const obj of objects) {
    if (!isLiveTodo(obj)) continue;
    if (statusOf(obj) !== 'done') continue;
    const key = localDayKey(String(obj.payload?.completed_at ?? ''), tzOffsetMinutes);
    if (key) days.add(key);
  }
  if (days.size === 0) return 0;
  const DAY_MS = 86_400_000;
  const nowMs = now.getTime();
  let cursorMs = nowMs;
  if (!days.has(localDayKey(new Date(nowMs), tzOffsetMinutes))) {
    cursorMs = nowMs - DAY_MS;
    if (!days.has(localDayKey(new Date(cursorMs), tzOffsetMinutes))) return 0;
  }
  let streak = 0;
  // 最多回溯 366 天，防脏数据无限循环。
  for (let i = 0; i < 366; i += 1) {
    const key = localDayKey(new Date(cursorMs), tzOffsetMinutes);
    if (!days.has(key)) break;
    streak += 1;
    cursorMs -= DAY_MS;
  }
  return streak;
}

export interface EncouragementState {
  /** 本会话累计完成次数。 */
  completions: number;
  /** 下一次触发偶发文案的完成次数阈值。 */
  nextAt: number;
  /** 本会话已经用过的文案（同一会话不重复）。 */
  used: readonly string[];
}

function pickGap(rng: () => number): number {
  const span = ENCOURAGEMENT_MAX_GAP - ENCOURAGEMENT_MIN_GAP + 1;
  const value = Math.floor(Math.max(0, Math.min(0.999999, rng())) * span);
  return ENCOURAGEMENT_MIN_GAP + value;
}

export function initialEncouragementState(
  rng: () => number = Math.random
): EncouragementState {
  return { completions: 0, nextAt: pickGap(rng), used: [] };
}

/**
 * 推进一次「完成」计数；命中 5–8 次的随机间隔时给出一句未用过的短文案。
 * 文案池用尽后重置 used（仍保证相邻两次不重复）。
 */
export function advanceEncouragement(
  state: EncouragementState,
  rng: () => number = Math.random
): { state: EncouragementState; line: string | null } {
  const completions = state.completions + 1;
  if (completions < state.nextAt) {
    return { state: { ...state, completions }, line: null };
  }
  let pool = ENCOURAGEMENT_LINES.filter((line) => !state.used.includes(line));
  let used = [...state.used];
  if (pool.length === 0) {
    pool = [...ENCOURAGEMENT_LINES];
    used = [];
  }
  const index = Math.floor(Math.max(0, Math.min(0.999999, rng())) * pool.length);
  const line = pool[index] ?? pool[0]!;
  const nextUsed = [...used, line];
  return {
    state: {
      completions,
      nextAt: completions + pickGap(rng),
      used: nextUsed,
    },
    line,
  };
}

export type MilestoneKind = 'all_cleared' | 'streak';

/**
 * 里程碑庆祝判定（每天最多一次）：
 * - 当日待办全部清空（今天完成过 ≥1 条且今天到期/逾期未完成数归零）→ `all_cleared`
 * - 连续多日完成（≥ STREAK_MILESTONE_DAYS 天）→ `streak`
 * 同一天已经庆祝过（`lastCelebratedDayKey === dayKey`）→ null。
 */
export function decideMilestone(input: {
  dayKey: string;
  lastCelebratedDayKey: string | null;
  progress: TodayTodoProgress;
  consecutiveDays: number;
}): MilestoneKind | null {
  const { dayKey, lastCelebratedDayKey, progress, consecutiveDays } = input;
  if (!dayKey) return null;
  if (lastCelebratedDayKey && lastCelebratedDayKey === dayKey) return null;
  if (progress.doneToday <= 0) return null;
  if (progress.openToday === 0) return 'all_cleared';
  if (consecutiveDays >= STREAK_MILESTONE_DAYS) return 'streak';
  return null;
}

/** 里程碑文案（纯文本，无音效）。 */
export const MILESTONE_COPY: Record<MilestoneKind, string> = {
  all_cleared: '今天的待办全清空了',
  streak: `连续 ${STREAK_MILESTONE_DAYS} 天都有完成`,
};
