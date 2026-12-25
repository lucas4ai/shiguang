/**
 * 反馈驱动偏好学习（ADR-014）的 App 侧粘合层。
 *
 * 三件事：
 * 1. `loadAssistedPreferences` / `saveAssistedPreferences`：meta `assistant_preferences`
 *    读写（复用 `/api/repo/meta/:key`，不新增 store / 路由）。
 * 2. `buildPreferenceContext`：把偏好呈成 prompt 注入块 + 实际注入的 id 列表
 *    （id 列表写进 AI 调试日志 `context.preference_ids`，便于追溯「哪条偏好影响了这次回答」）。
 * 3. `distillPreferenceCandidates` / `clusterPreferenceCandidates`：从带反馈的日志提炼
 *    候选（真实模型优先，端点不可达时暴露错误让 UI 提示，离线聚类作为兜底）。
 *
 * 纯逻辑集中在这里，UI（`src/features/settings/PreferenceLearningPanel.tsx`）只渲染。
 */
import {
  ASSISTED_PREFERENCES_META_KEY,
  groupFeedbackByPattern,
  sanitizeAssistedPreferences,
  sanitizePreferenceCandidates,
  selectPreferencesForPrompt,
  type AssistedPreference,
  type PreferenceCandidate,
} from '@shiguang/core';
import { distillPreferences, PreferenceDistillError } from '../services/aiClient';
import type { AiDebugLog } from '@shiguang/core';

export const ASSISTANT_PREFERENCES_META_KEY = ASSISTED_PREFERENCES_META_KEY;
export { PreferenceDistillError };

/** meta 读取用的仓储最小接口（IndexedDB / HTTP 仓储都满足）。 */
export interface PreferenceMetaRepository {
  getMeta<T>(key: string): Promise<T | null>;
  setMeta(key: string, value: unknown): Promise<void>;
}

/** 从 meta 读偏好（脏数据由 core 清洗；读失败按「没有偏好」处理，不影响主流程）。 */
export async function loadAssistedPreferences(
  repository: PreferenceMetaRepository
): Promise<AssistedPreference[]> {
  try {
    const raw = await repository.getMeta<unknown>(ASSISTANT_PREFERENCES_META_KEY);
    return sanitizeAssistedPreferences(raw);
  } catch {
    return [];
  }
}

/** 写回 meta（偏好列表是纯本地数据，不参与同步 / 对象内核）。 */
export async function saveAssistedPreferences(
  repository: PreferenceMetaRepository,
  preferences: readonly AssistedPreference[]
): Promise<void> {
  // 深一层浅拷贝：调用方后续改条目对象不会污染已写入的值。
  await repository.setMeta(
    ASSISTANT_PREFERENCES_META_KEY,
    preferences.map((pref) => ({ ...pref, evidence_log_ids: [...pref.evidence_log_ids] }))
  );
}

export interface PreferenceContext {
  /** `【偏好】…` 块；没有启用条目时为空串（调用方无需分支）。 */
  block: string;
  /** 实际进入 block 的偏好 id（写进调试日志 context.preference_ids）。 */
  ids: string[];
  /** 因 300 字上限被截掉的偏好 id。 */
  skippedIds: string[];
}

/**
 * 把偏好块接到任意提示块末尾（`scopeHint` / `rules_hint`）。空块 / 无启用偏好
 * 时原样返回基础提示，调用方无需分支。偏好只走每轮上下文注入，不写进服务端
 * system prompt 常量（避免跨会话 / 跨用户污染）。
 */
export function withPreferenceBlock(base: string, block: string): string {
  if (!block) return base;
  return base ? `${base}\n${block}` : block;
}

/** 每轮上下文注入用：只取 enabled 条目，≤300 字，按 confidence 截断。 */
export function buildPreferenceContext(
  preferences: readonly AssistedPreference[]
): PreferenceContext {
  const selection = selectPreferencesForPrompt(preferences);
  return { block: selection.block, ids: selection.ids, skippedIds: selection.skippedIds };
}

/**
 * 提炼入参：只传用户输入 + 三态 + 说明 + 作用域/路径 + 产出摘要，
 * 不传对象全文。只取 `wrong` / `unsure` 且带说明的记录（👍 是正例，不是证据）。
 */
export function collectDistillFeedbackLogs(logs: readonly AiDebugLog[]): Array<{
  log_id: string;
  created_at: string;
  mode: string;
  scope_label?: string;
  input_text: string;
  feedback: { verdict: string; note: string };
  request?: { path: string };
  response?: { answer?: string; steps?: string[]; corrections?: string[]; error?: string };
  result?: { summary?: string };
}> {
  const out: ReturnType<typeof collectDistillFeedbackLogs> = [];
  for (const log of logs) {
    const verdict = log.feedback?.verdict;
    const note = log.feedback?.note?.trim();
    if (verdict !== 'wrong' && verdict !== 'unsure') continue;
    if (!note) continue;
    out.push({
      log_id: log.log_id,
      created_at: log.created_at,
      mode: log.mode,
      ...(log.scope_label ? { scope_label: log.scope_label } : {}),
      input_text: log.input_text,
      feedback: { verdict, note },
      ...(log.request?.path ? { request: { path: log.request.path } } : {}),
      ...(log.response
        ? {
            response: {
              ...(log.response.answer ? { answer: log.response.answer } : {}),
              ...(log.response.steps ? { steps: log.response.steps } : {}),
              ...(log.response.corrections ? { corrections: log.response.corrections } : {}),
              ...(log.response.error ? { error: log.response.error } : {}),
            },
          }
        : {}),
      ...(log.result?.summary ? { result: { summary: log.result.summary } } : {}),
    });
  }
  return out;
}

/** 可提炼的反馈条数（UI 上「从反馈提炼（N 条反馈）」用）。 */
export function countDistillableFeedback(logs: readonly AiDebugLog[]): number {
  return collectDistillFeedbackLogs(logs).length;
}

export interface DistillOutcome {
  candidates: PreferenceCandidate[];
  /** 参与提炼的反馈条数（服务端回显）。 */
  considered: number;
  /** 被服务端清洗丢弃的候选数。 */
  rejected: number;
  provider?: string;
  model?: string;
  latencyMs?: number;
  source: 'model' | 'offline';
}

/**
 * 真实模型提炼。候选二次清洗（evidence 必须命中入参日志 id）后才交给 UI；
 * 失败抛 `PreferenceDistillError`，UI 提示「提炼失败，请稍后」并可切离线聚类。
 */
export async function distillPreferenceCandidates(
  logs: readonly AiDebugLog[],
  settings?: unknown
): Promise<DistillOutcome> {
  const feedbackLogs = collectDistillFeedbackLogs(logs);
  const allowedLogIds = feedbackLogs.map((log) => log.log_id);
  const response = await distillPreferences(feedbackLogs, settings ? { settings } : undefined);
  const candidates = sanitizePreferenceCandidates(response.preferences, { allowedLogIds });
  return {
    candidates,
    considered: response.considered,
    rejected: response.rejected + (response.preferences.length - candidates.length),
    ...(response.provider ? { provider: response.provider } : {}),
    ...(response.model_name ? { model: response.model_name } : {}),
    latencyMs: response.latency_ms,
    source: 'model',
  };
}

/** 离线兜底：不调用模型，按关键词场景聚类（候选仍需用户逐条采纳）。 */
export function clusterPreferenceCandidates(logs: readonly AiDebugLog[]): DistillOutcome {
  const feedbackLogs = collectDistillFeedbackLogs(logs);
  const candidates = groupFeedbackByPattern(logs);
  return {
    candidates,
    considered: feedbackLogs.length,
    rejected: 0,
    source: 'offline',
  };
}
