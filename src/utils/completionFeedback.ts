/**
 * 完成反馈客户端胶水（收尾实现 A）——纯计算在 `@shiguang/core/completion-feedback`，
 * 这里只负责：偏好开关（localStorage，默认动效开 / 声音关）、事件总线（让行 / 卡片 /
 * 工作区就地脉冲）、会话级偶发文案与里程碑节流、以及可选的轻量提示音。
 *
 * SSR/Node 安全：不直接依赖 `window` / `document`（scope handler 单测会在 Node 里导入）。
 */
import {
  SPEC_URNS,
  advanceEncouragement,
  computeCompletionStreak,
  computeTodayTodoProgress,
  decideMilestone,
  initialEncouragementState,
  localDayKey,
  type EncouragementState,
  type MilestoneKind,
  type ShiguangObject,
  type TodayTodoProgress,
} from '@shiguang/core';

/* -------------------------------------------------------------------------- *
 * 偏好开关（动效与庆祝 / 提示音）
 * -------------------------------------------------------------------------- */

export interface CompletionFeedbackPrefs {
  /** 动效与庆祝（默认开）。关闭后所有完成反馈动效 / 庆祝停用（文案与撤销仍保留）。 */
  motion: boolean;
  /** 完成提示音（默认关）。纯本地 WebAudio 短音，无外部资源。 */
  sound: boolean;
}

export const FEEDBACK_PREFS_KEY = 'shiguang_completion_feedback_prefs_v1';
export const DEFAULT_FEEDBACK_PREFS: CompletionFeedbackPrefs = { motion: true, sound: false };

type PrefsListener = (prefs: CompletionFeedbackPrefs) => void;
const prefsListeners = new Set<PrefsListener>();
let prefsCache: CompletionFeedbackPrefs | null = null;

function storage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readFeedbackPrefs(): CompletionFeedbackPrefs {
  if (prefsCache) return { ...prefsCache };
  if (typeof window === 'undefined') return { ...DEFAULT_FEEDBACK_PREFS };
  const raw = storage()?.getItem(FEEDBACK_PREFS_KEY);
  let next: CompletionFeedbackPrefs = { ...DEFAULT_FEEDBACK_PREFS };
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<CompletionFeedbackPrefs>;
      next = {
        motion: parsed.motion !== false,
        sound: parsed.sound === true,
      };
    } catch {
      next = { ...DEFAULT_FEEDBACK_PREFS };
    }
  }
  prefsCache = next;
  return { ...next };
}

export function writeFeedbackPrefs(patch: Partial<CompletionFeedbackPrefs>): CompletionFeedbackPrefs {
  const merged: CompletionFeedbackPrefs = { ...readFeedbackPrefs(), ...patch };
  prefsCache = merged;
  try {
    storage()?.setItem(FEEDBACK_PREFS_KEY, JSON.stringify(merged));
  } catch {
    // 本地存储不可用时仅本次会话生效
  }
  for (const listener of prefsListeners) listener({ ...merged });
  return { ...merged };
}

export function subscribeFeedbackPrefs(listener: PrefsListener): () => void {
  prefsListeners.add(listener);
  return () => {
    prefsListeners.delete(listener);
  };
}

export function prefersReducedMotion(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  } catch {
    return false;
  }
}

/** 动效是否生效：用户开关（默认开）且系统未要求 reduce motion。 */
export function motionEffectsEnabled(): boolean {
  return readFeedbackPrefs().motion && !prefersReducedMotion();
}

export function soundEffectsEnabled(): boolean {
  return readFeedbackPrefs().sound;
}

/* -------------------------------------------------------------------------- *
 * 对象状态流转分类（完成感 / 收好 / 纯流转）
 * -------------------------------------------------------------------------- */

/** `completion` = 待办勾选完成；`stowed` = 归档/剪藏收好；`transition` = 其它状态流转（只脉冲）。 */
export type StatusFeedbackKind = 'completion' | 'stowed' | 'transition' | null;

export function classifyStatusTransition(
  specUrn: string,
  fromStatus: string | null | undefined,
  toStatus: string | null | undefined
): StatusFeedbackKind {
  if (!specUrn || !toStatus || fromStatus === toStatus) return null;
  switch (specUrn) {
    case SPEC_URNS.TODO:
      return toStatus === 'done' ? 'completion' : null;
    case SPEC_URNS.NOTE:
    case SPEC_URNS.IDEA:
    case SPEC_URNS.CLIP:
    case SPEC_URNS.MEDIA:
    case SPEC_URNS.CONTACT:
      return toStatus === 'archived' ? 'stowed' : null;
    case SPEC_URNS.TASK:
      return toStatus === 'completed' ? 'transition' : null;
    case SPEC_URNS.EVENT:
      return toStatus === 'done' ? 'transition' : null;
    case SPEC_URNS.BILL:
      return toStatus === 'paid' ? 'transition' : null;
    default:
      return null;
  }
}

/* -------------------------------------------------------------------------- *
 * 事件总线：行 / 卡片 / 工作区就地脉冲（每次事件只播放一次）
 * -------------------------------------------------------------------------- */

export type CompletionEventKind = 'todo-completed' | 'object-stowed' | 'object-transition';

export interface CompletionEvent {
  id: string;
  kind: CompletionEventKind;
  objectId: string;
  specUrn: string;
  fromStatus?: string | null;
  toStatus?: string | null;
}

type EventListener = (event: CompletionEvent) => void;
const eventListeners = new Set<EventListener>();
let eventSeq = 0;

export function emitCompletionEvent(input: Omit<CompletionEvent, 'id'>): CompletionEvent {
  eventSeq += 1;
  const event: CompletionEvent = {
    ...input,
    id: `cf_${Date.now().toString(36)}_${eventSeq}`,
  };
  for (const listener of eventListeners) {
    try {
      listener(event);
    } catch {
      // 单个监听器失败不影响其它反馈
    }
  }
  return event;
}

export function subscribeCompletionEvents(listener: EventListener): () => void {
  eventListeners.add(listener);
  return () => {
    eventListeners.delete(listener);
  };
}

/* -------------------------------------------------------------------------- *
 * 会话级偶发文案 / 里程碑节流
 * -------------------------------------------------------------------------- */

const CELEBRATED_DAY_KEY = 'shiguang_feedback_celebrated_day_v1';

let encouragementState: EncouragementState = initialEncouragementState();

function readCelebratedDay(): string | null {
  try {
    return storage()?.getItem(CELEBRATED_DAY_KEY) ?? null;
  } catch {
    return null;
  }
}

function writeCelebratedDay(dayKey: string): void {
  try {
    storage()?.setItem(CELEBRATED_DAY_KEY, dayKey);
  } catch {
    // 忽略
  }
}

export interface CompletionMoment {
  progress: TodayTodoProgress;
  /** 本会话偶发短文案（每 5–8 次完成随机一句，不重复）。 */
  encouragement: string | null;
  /** 里程碑（当日清空 / 连续多日；每天最多一次）。 */
  milestone: MilestoneKind | null;
}

/**
 * 记录一次待办完成后的瞬间：今日进度、偶发文案、里程碑（每天最多一次）。
 * `objectsAfter` 是**完成写入之后**的实时对象快照。
 */
export function noteTodoCompletion(input: {
  objectsAfter: readonly ShiguangObject[];
  now: Date;
  tzOffsetMinutes: number;
  rng?: () => number;
  omitEncouragement?: boolean;
}): CompletionMoment {
  const { objectsAfter, now, tzOffsetMinutes } = input;
  const progress = computeTodayTodoProgress(objectsAfter, now, tzOffsetMinutes);
  const streak = computeCompletionStreak(objectsAfter, now, tzOffsetMinutes);
  const dayKey = localDayKey(now, tzOffsetMinutes);
  const milestone = decideMilestone({
    dayKey,
    lastCelebratedDayKey: readCelebratedDay(),
    progress,
    consecutiveDays: streak,
  });
  if (milestone) writeCelebratedDay(dayKey);

  let encouragement: string | null = null;
  if (!input.omitEncouragement) {
    const step = advanceEncouragement(encouragementState, input.rng);
    encouragementState = step.state;
    encouragement = step.line;
  }
  return { progress, encouragement, milestone };
}

/** 里程碑 / 偶发文案是否应发声（仅当设置里开启提示音；默认关）。 */
export function playCompletionChime(kind: 'completion' | 'milestone' | 'stowed'): void {
  if (!soundEffectsEnabled()) return;
  try {
    if (typeof window === 'undefined') return;
    const Ctor =
      (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext })
        .AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    const now = ctx.currentTime;
    const tones = kind === 'milestone' ? [523.25, 659.25] : kind === 'stowed' ? [392] : [587.33];
    tones.forEach((freq, index) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + index * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.045, now + index * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + index * 0.09 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + index * 0.09);
      osc.stop(now + index * 0.09 + 0.2);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 600);
  } catch {
    // 提示音失败静默（非核心反馈）
  }
}

/** 仅供测试：重置会话内状态（文案计数 / 缓存）。 */
export function resetCompletionFeedbackSessionForTests(): void {
  encouragementState = initialEncouragementState();
  prefsCache = null;
  eventSeq = 0;
}
