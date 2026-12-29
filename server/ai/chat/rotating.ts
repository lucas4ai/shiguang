/**
 * Rotating chat provider: applies the pure `chatPool` state machine to a list of
 * configured `ChatProvider` instances. Used by `registry.ts` for server-side chat
 * (triage / agent / preferences) so every chat caller shares one candidate pool,
 * cooldown state and failover behaviour without changing its call site.
 */
import {
  aggregatedFailureStatus,
  createPoolState,
  describePoolFailures,
  isRetryableChatFailure,
  pickNextEntry,
  recordCandidateFailure,
  recordCandidateSuccess,
  scrubChatSecrets,
  type PoolEntry,
  type PoolFailure,
  type PoolState,
} from '../chatPool';
import {
  AIProviderError,
  type ChatCompletionRequest,
  type ChatCompletionResult,
  type ChatProvider,
} from '../types';

export interface RotatingChatAttempt {
  index: number;
  label: string;
  model: string;
  ok: boolean;
  latency_ms: number;
  reason?: string;
  from_cooldown_fallback: boolean;
}

export interface RotatingChatProviderOptions {
  candidates: readonly ChatProvider[];
  label?: string;
  cooldown_ms?: number;
  /** Optional shared state (defaults to a module-level singleton for the process). */
  state?: PoolState;
  now?: () => number;
  secrets?: readonly string[];
  onAttempt?: (attempt: RotatingChatAttempt) => void;
}

export interface RotatingChatProvider extends ChatProvider {
  /** Live pool state (cursor + cooldowns), exposed for diagnostics. */
  readonly pool_state: PoolState;
  readonly candidate_labels: string[];
}

let serverPoolState: PoolState | null = null;

/** Shared process-wide state so cooldowns survive across HTTP requests. */
export function getServerChatPoolState(): PoolState {
  if (!serverPoolState) serverPoolState = createPoolState();
  return serverPoolState;
}

/** Test / diagnostics helper: clear cooldowns and reset round-robin cursor. */
export function resetServerChatPoolState(): void {
  serverPoolState = createPoolState();
}

export function createRotatingChatProvider(
  options: RotatingChatProviderOptions
): RotatingChatProvider {
  const candidates = options.candidates.filter((provider) => provider.configured);
  const entries: Array<PoolEntry & { provider: ChatProvider }> = candidates.map((provider) => ({
    key: `${provider.base_url}::${provider.model}`,
    configured: provider.configured,
    provider,
  }));
  const state = options.state ?? getServerChatPoolState();
  const now = options.now ?? Date.now;
  const cooldownMs = options.cooldown_ms && options.cooldown_ms > 0 ? options.cooldown_ms : 60_000;
  const secrets = options.secrets ?? [];
  const first = candidates[0];
  const label =
    options.label?.trim() ||
    (candidates.length > 1 ? `多模型轮询（${candidates.length} 候选）` : first?.label || 'AI 候选池');

  return {
    id: first?.id ?? 'openai_compatible',
    label,
    model: first?.model ?? '',
    base_url: first?.base_url ?? '',
    configured: candidates.length > 0,
    // Mixed text / vision pools must not send images on the main chat channel;
    // ADR-019 vision engine (AI_VISION_*) owns image inputs instead.
    supports_vision: candidates.length > 0 && candidates.every((provider) => provider.supports_vision),
    pool_state: state,
    candidate_labels: candidates.map((provider) => `${provider.label} · ${provider.model}`),
    async complete(req: ChatCompletionRequest): Promise<ChatCompletionResult> {
      if (candidates.length === 0) {
        throw new AIProviderError('chat', 'AI 候选池为空：请先在服务端配置 AI_CHAT_* 环境变量。', 503);
      }
      const failures: PoolFailure[] = [];
      let workingState = state;

      // At most one attempt per candidate; the pool picker skips cooling entries.
      for (let attempt = 0; attempt < candidates.length; attempt += 1) {
        const picked = pickNextEntry(entries, workingState, now());
        if (!picked) break;
        workingState = picked.state;
        state.cursor = workingState.cursor;
        const provider = picked.entry.provider;
        const started = now();
        try {
          const result = await provider.complete(req);
          workingState = recordCandidateSuccess(workingState, picked.entry.key);
          state.cursor = workingState.cursor;
          delete state.cooldowns[picked.entry.key];
          options.onAttempt?.({
            index: attempt,
            label: provider.label,
            model: provider.model,
            ok: true,
            latency_ms: now() - started,
            from_cooldown_fallback: picked.fromCooldownFallback,
          });
          return result;
        } catch (err) {
          const reason = scrubChatSecrets(err instanceof Error ? err.message : String(err), secrets);
          workingState = recordCandidateFailure(
            workingState,
            picked.entry.key,
            err,
            now(),
            cooldownMs
          );
          state.cursor = workingState.cursor;
          if (isRetryableChatFailure(err)) {
            state.cooldowns[picked.entry.key] = now() + cooldownMs;
          }
          failures.push({
            key: picked.entry.key,
            label: provider.label,
            model: provider.model,
            error: new AIProviderError(
              'chat',
              reason,
              err instanceof AIProviderError ? err.status : 502
            ),
          });
          options.onAttempt?.({
            index: attempt,
            label: provider.label,
            model: provider.model,
            ok: false,
            latency_ms: now() - started,
            reason: reason.slice(0, 200),
            from_cooldown_fallback: picked.fromCooldownFallback,
          });
        }
      }

      throw new AIProviderError(
        'chat',
        `全部 ${failures.length} 个 AI 候选均失败：${describePoolFailures(failures, secrets)}（失败候选冷却 ${Math.round(cooldownMs / 1000)}s 后重试）`,
        aggregatedFailureStatus(failures)
      );
    },
  };
}
