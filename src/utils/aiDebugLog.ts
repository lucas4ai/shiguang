/**
 * AI 调试日志（ADR-008）的 App 侧粘合层：开关读写、作用域描述、
 * 「一次提交 = 一个 recorder」的累积器。
 *
 * 纯函数集中在这里，方便单测；真正的存储（IndexedDB）与 UI 在 App /
 * SettingsView / repository 里。记录器本身不写库：调用方拿 `finish()`
 * 的结果再 `putAiDebugLog`，这样「关闭开关」只需让 enabled=false，
 * 已有日志完全不受影响。
 */
import {
  AI_DEBUG_LOG_LIMITS,
  buildAiDebugLog,
  truncateText,
  type AiDebugLog,
  type AiDebugLogMode,
  type AiDebugLogFeedback,
} from '@shiguang/core';
import { getObjectTitle, getSpecLabel } from './format';
import type { ShiguangObject } from '@shiguang/core';

/** localStorage 键（首屏同步读取，避免闪现默认值）。 */
export const AI_DEBUG_LOGS_LOCAL_KEY = 'shiguang_ai_debug_logs_enabled';
/** IndexedDB meta 键（权威值；跨设备/清缓存后仍能保持用户选择）。 */
export const AI_DEBUG_LOGS_META_KEY = 'ai_debug_logs_enabled';

/** 默认开：ADR-008 §3 —— 内测阶段需要用户的反馈才能定位问题。 */
export const AI_DEBUG_LOGS_DEFAULT_ENABLED = true;

/** Reads the cached switch value; missing / unreadable falls back to 默认开. */
export function readDebugLogsEnabled(
  storage?: Pick<Storage, 'getItem'> | null
): boolean {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return AI_DEBUG_LOGS_DEFAULT_ENABLED;
  try {
    const raw = store.getItem(AI_DEBUG_LOGS_LOCAL_KEY);
    if (raw === '1') return true;
    if (raw === '0') return false;
    return AI_DEBUG_LOGS_DEFAULT_ENABLED;
  } catch {
    return AI_DEBUG_LOGS_DEFAULT_ENABLED;
  }
}

export function writeDebugLogsEnabledLocal(
  enabled: boolean,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return;
  try {
    store.setItem(AI_DEBUG_LOGS_LOCAL_KEY, enabled ? '1' : '0');
  } catch {
    // localStorage 不可用（隐私模式 / 配额）时保持内存态即可。
  }
}

/** 作用域描述：写进日志的 scope_kind / scope_label / context。 */
export interface DebugScopeDescriptor {
  scope_kind: AiDebugLog['scope_kind'];
  scope_label?: string;
  spec_urn?: string;
  object_id?: string;
}

export function describeDebugScope(input: {
  kind: 'home' | 'type' | 'object' | 'search';
  specUrn?: string;
  objectId?: string;
  target?: ShiguangObject | null;
  selectedSpecUrns?: readonly string[];
}): DebugScopeDescriptor {
  const { kind, target } = input;
  if (kind === 'search') return { scope_kind: 'search', scope_label: '检索' };
  if (kind === 'home') {
    const picked = input.selectedSpecUrns ?? [];
    return {
      scope_kind: 'home',
      scope_label:
        picked.length === 0 ? '首页 · 全部类型' : `首页 · ${picked.map(getSpecLabel).join('、')}`,
    };
  }
  if (kind === 'type') {
    const specUrn = input.specUrn;
    return {
      scope_kind: 'type',
      scope_label: specUrn ? getSpecLabel(specUrn) : '类型（未指定）',
      ...(specUrn ? { spec_urn: specUrn } : {}),
    };
  }
  const objectId = input.objectId ?? target?.object_id;
  const title = target ? getObjectTitle(target) : '';
  const specUrn = input.specUrn ?? target?.spec_urn;
  return {
    scope_kind: 'object',
    scope_label: `${specUrn ? getSpecLabel(specUrn) : '对象'}${title ? ` · ${title}` : ''}`,
    ...(specUrn ? { spec_urn: specUrn } : {}),
    ...(objectId ? { object_id: objectId } : {}),
  };
}

/** 测试/列表用：一次提交输入的一行摘要。 */
export function summarizeDebugInput(log: Pick<AiDebugLog, 'input_text'>): string {
  const text = truncateText(log.input_text, 60);
  return text ?? '（空输入）';
}

export interface DebugLogRecorderInput {
  enabled: boolean;
  logId: string;
  mode: AiDebugLogMode;
  scope: DebugScopeDescriptor;
  inputText: string;
  attachments?: number;
  /** Candidate object ids injected into the request (ADR-006 §2.1.1). */
  candidateIds?: readonly string[];
  /**
   * Preference ids actually injected into this round's prompt block (ADR-014)：
   * 只记真正进入 `【偏好】` 块的条目（300 字上限外的不会出现），用于追溯
   * 「哪条偏好影响了这次回答」。提交路径拼好提示块后才能确定，也可用
   * `notePreferenceIds` 回填。
   */
  preferenceIds?: readonly string[];
  userNote?: string;
  now?: () => number;
}

export interface DebugLogRecorder {
  readonly logId: string;
  readonly enabled: boolean;
  /** Switches the recorded mode (agent may fall back to single-round triage). */
  setMode(mode: AiDebugLogMode): void;
  /** Records the outgoing HTTP request (path + approximate payload size). */
  noteRequest(path: string, payload: unknown, startedAtMs?: number): void;
  /** Records provider/model/latency/questionable answer text. */
  noteResponse(patch: {
    provider?: string;
    model?: string;
    answer?: string;
    latencyMs?: number;
    error?: string;
  }): void;
  /** Appends one human-readable step line (compacted + capped on finish). */
  noteStep(step: string): void;
  /**
   * 记录当轮实际注入提示词的偏好 id（ADR-014）：作用域提示块与注入条目
   * 在提交路径里拼好后才能确定，所以单独回填，而不是建记录器时传。
   */
  notePreferenceIds(ids: readonly string[]): void;
  /** Appends one client-side correction (refused AI claim, ADR-006 §2.5). */
  noteCorrection(correction: string): void;
  noteCorrections(corrections: readonly string[] | undefined): void;
  noteResult(patch: {
    createdIds?: readonly string[];
    updatedIds?: readonly string[];
    summary?: string;
  }): void;
  noteError(error: unknown): void;
  /** Builds the row; null when logging was switched off mid-flight. */
  finish(extra?: { feedback?: AiDebugLogFeedback }): AiDebugLog | null;
}

/**
 * Creates the per-submission accumulator. Disabled recorders are inert
 * (every method returns immediately) so call sites stay branch-free and
 * never pay for truncation when the user turned logging off.
 */
export function createDebugLogRecorder(input: DebugLogRecorderInput): DebugLogRecorder {
  const clock = input.now ?? (() => Date.now());
  const createdMs = clock();
  let mode = input.mode;
  let request: AiDebugLog['request'] | undefined;
  let requestStartedMs: number | null = null;
  const response: NonNullable<AiDebugLog['response']> = {};
  const steps: string[] = [];
  const corrections: string[] = [];
  let result: AiDebugLog['result'] | undefined;
  let preferenceIds: string[] = [];
  let firstResponseMs: number | null = null;

  const enabled = input.enabled;

  return {
    logId: input.logId,
    enabled,
    setMode(next) {
      if (!enabled) return;
      mode = next;
    },
    noteRequest(path, payload, startedAtMs) {
      if (!enabled) return;
      let chars: number | undefined;
      try {
        const serialized = JSON.stringify(payload);
        chars = typeof serialized === 'string' ? serialized.length : undefined;
      } catch {
        chars = undefined;
      }
      request = {
        path,
        ...(chars !== undefined ? { payload_chars: chars } : {}),
      };
      requestStartedMs = startedAtMs ?? clock();
    },
    noteResponse(patch) {
      if (!enabled) return;
      if (patch.provider) response.provider = patch.provider;
      if (patch.model) response.model = patch.model;
      if (typeof patch.answer === 'string' && patch.answer.trim()) {
        response.answer = patch.answer.trim();
      }
      if (typeof patch.error === 'string' && patch.error.trim()) {
        response.error = patch.error.trim();
      }
      const latency =
        typeof patch.latencyMs === 'number'
          ? patch.latencyMs
          : requestStartedMs !== null
            ? clock() - requestStartedMs
            : undefined;
      if (typeof latency === 'number' && Number.isFinite(latency) && latency >= 0) {
        response.latency_ms = latency;
        if (firstResponseMs === null) firstResponseMs = latency;
      }
    },
    noteStep(step) {
      if (!enabled) return;
      const line = step.trim();
      if (line) steps.push(line);
    },
    notePreferenceIds(ids) {
      if (!enabled || !ids || ids.length === 0) return;
      const seen = new Set<string>();
      const next: string[] = [];
      for (const id of ids) {
        if (typeof id !== 'string' || !id.trim() || seen.has(id)) continue;
        seen.add(id);
        next.push(id);
      }
      preferenceIds = next;
    },
    noteCorrection(correction) {
      if (!enabled) return;
      const line = correction.trim();
      if (line) corrections.push(line);
    },
    noteCorrections(list) {
      if (!enabled || !list) return;
      for (const item of list) {
        const line = typeof item === 'string' ? item.trim() : '';
        if (line) corrections.push(line);
      }
    },
    noteResult(patch) {
      if (!enabled) return;
      const created = Array.from(new Set((patch.createdIds ?? []).filter(Boolean)));
      const updated = Array.from(
        new Set((patch.updatedIds ?? []).filter(Boolean).filter((id) => !created.includes(id)))
      );
      const summary = truncateText(patch.summary, 300);
      if (created.length === 0 && updated.length === 0 && !summary) return;
      result = {
        ...(created.length > 0 ? { created_ids: created } : {}),
        ...(updated.length > 0 ? { updated_ids: updated } : {}),
        ...(summary ? { summary } : {}),
      };
    },
    noteError(error) {
      if (!enabled) return;
      const message =
        error instanceof Error ? error.message : typeof error === 'string' ? error : String(error);
      const trimmed = message.trim();
      if (trimmed) response.error = trimmed;
    },
    finish(extra) {
      if (!enabled) return null;
      const hasResponse =
        response.provider !== undefined ||
        response.model !== undefined ||
        response.latency_ms !== undefined ||
        response.answer !== undefined ||
        response.error !== undefined ||
        steps.length > 0 ||
        corrections.length > 0;
      return buildAiDebugLog({
        logId: input.logId,
        mode,
        scopeKind: input.scope.scope_kind,
        scopeLabel: input.scope.scope_label,
        inputText: input.inputText,
        createdAt: new Date(createdMs).toISOString(),
        attachments: input.attachments,
        context: {
          ...(input.candidateIds && input.candidateIds.length > 0
            ? { candidates: [...input.candidateIds] }
            : {}),
          ...(input.scope.spec_urn ? { spec_urn: input.scope.spec_urn } : {}),
          ...(input.scope.object_id ? { object_id: input.scope.object_id } : {}),
          ...(preferenceIds.length > 0 ? { preference_ids: [...preferenceIds] } : {}),
        },
        request,
        response: hasResponse
          ? {
              ...response,
              ...(steps.length > 0 ? { steps } : {}),
              ...(corrections.length > 0 ? { corrections } : {}),
            }
          : undefined,
        result,
        feedback: extra?.feedback,
        userNoteAtCreation: input.userNote,
      });
    },
  };
}

/** 拒绝撤销时自动写入的反馈说明（用户已写 note 时不覆盖）。 */
export const REJECT_AUTO_NOTE = '用户拒绝（30s 撤销）';

/** 三态按钮的展示文案（列表、toast 面板、详情共用）。 */
export const DEBUG_VERDICT_CHOICES: ReadonlyArray<{
  verdict: 'ok' | 'wrong' | 'unsure';
  label: string;
  emoji: string;
}> = [
  { verdict: 'ok', label: '还行', emoji: '👍' },
  { verdict: 'wrong', label: '不对', emoji: '👎' },
  { verdict: 'unsure', label: '不确定', emoji: '🤔' },
];

/** 一行反馈标记（列表用）；无反馈返回 null。 */
export function describeFeedbackBadge(
  feedback: AiDebugLogFeedback | undefined
): { text: string; tone: 'ok' | 'wrong' | 'unsure' | 'note' } | null {
  if (!feedback) return null;
  if (feedback.verdict === 'ok') return { text: '👍 还行', tone: 'ok' };
  if (feedback.verdict === 'wrong') return { text: '👎 不对', tone: 'wrong' };
  if (feedback.verdict === 'unsure') return { text: '🤔 不确定', tone: 'unsure' };
  if (feedback.note) return { text: '📝 有说明', tone: 'note' };
  return null;
}

/** 日志长度上限（导出说明里引用，保持与 core 一致）。 */
export const DEBUG_LOG_TEXT_LIMITS = AI_DEBUG_LOG_LIMITS;
