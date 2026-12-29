/**
 * Multi-endpoint chat pool: pure rotation / cooldown / failure aggregation logic.
 *
 * Server-side chat may be served by several OpenAI-compatible endpoints and
 * models (e.g. ModelScope DeepSeek / GLM-5.3 plus the legacy Zhipu / Fuxinsoft
 * gateway). This module deliberately keeps all state transitions pure and
 * testable; `chat/rotating.ts` wires them to real `ChatProvider` instances.
 *
 * Policy:
 * - round-robin over configured candidates;
 * - a failed candidate is skipped on subsequent picks until `cooldown_ms` elapses;
 *   429 / 5xx / timeout / network / auth failures trigger cooldown; 4xx request
 *   errors still fail over to the next candidate but do NOT cool it down;
 * - if all configured candidates are cooling down, the one cooling least is
 *   tried once as a best-effort fallback (availability over hard failure);
 * - success clears the candidate's cooldown;
 * - a request only fails after every candidate has been tried, and the error
 *   preserves each candidate's failure reason (with secrets scrubbed).
 */
import { AIProviderError } from './types';

export interface PoolEntry {
  /** Stable candidate key (`base_url::model` or `gemini::model`), used for cooldowns. */
  key: string;
  configured: boolean;
}

export interface PoolState {
  cursor: number;
  /** candidate key → cooldown expiry timestamp (ms epoch) */
  cooldowns: Record<string, number>;
}

export interface PoolPick<T extends PoolEntry> {
  entry: T;
  index: number;
  state: PoolState;
  /** True when every configured candidate was cooling and we picked the earliest expiry. */
  fromCooldownFallback: boolean;
}

export interface PoolFailure {
  key: string;
  label: string;
  model: string;
  error: unknown;
}

export function createPoolState(): PoolState {
  return { cursor: 0, cooldowns: {} };
}

export function isCandidateCoolingDown(
  state: PoolState,
  key: string,
  now: number
): boolean {
  const until = state.cooldowns[key];
  return typeof until === 'number' && until > now;
}

function nextCursor(entries: readonly PoolEntry[], index: number): number {
  return entries.length > 0 ? (index + 1) % entries.length : 0;
}

/**
 * Pick the next configured, non-cooling candidate by round-robin from `state.cursor`.
 * Never mutates `state`: returns the next state instead.
 */
export function pickNextEntry<T extends PoolEntry>(
  entries: readonly T[],
  state: PoolState,
  now: number
): PoolPick<T> | null {
  const count = entries.length;
  if (count === 0) return null;
  const start = ((state.cursor % count) + count) % count;

  for (let offset = 0; offset < count; offset += 1) {
    const index = (start + offset) % count;
    const entry = entries[index]!;
    if (entry.configured && !isCandidateCoolingDown(state, entry.key, now)) {
      return {
        entry,
        index,
        state: { cursor: nextCursor(entries, index), cooldowns: { ...state.cooldowns } },
        fromCooldownFallback: false,
      };
    }
  }

  // Every configured candidate is cooling: try the one that recovers soonest.
  let bestIndex = -1;
  let bestUntil = Number.POSITIVE_INFINITY;
  for (let offset = 0; offset < count; offset += 1) {
    const index = (start + offset) % count;
    const entry = entries[index]!;
    if (!entry.configured) continue;
    const until = state.cooldowns[entry.key] ?? 0;
    if (until < bestUntil) {
      bestUntil = until;
      bestIndex = index;
    }
  }
  if (bestIndex < 0) return null;
  return {
    entry: entries[bestIndex]!,
    index: bestIndex,
    state: { cursor: nextCursor(entries, bestIndex), cooldowns: { ...state.cooldowns } },
    fromCooldownFallback: true,
  };
}

export function isTimeoutFailure(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof AIProviderError && err.status === 504) return true;
  if (!(err instanceof Error)) return false;
  return (
    err.name === 'TimeoutError' ||
    err.name === 'AbortError' ||
    /timeout|timed out|aborted/i.test(err.message)
  );
}

/**
 * Whether a candidate failure should put the candidate into short cooldown.
 * 429 / 5xx / timeout / network / auth (401/403) are transient or endpoint-specific;
 * a plain 400 (malformed request for this model) fails over without cooldown.
 */
export function isRetryableChatFailure(err: unknown): boolean {
  if (isTimeoutFailure(err)) return true;
  if (err instanceof AIProviderError) {
    if (err.status === 429 || err.status >= 500 || err.status === 401 || err.status === 403) {
      return true;
    }
    return false;
  }
  // Fetch / DNS / connection errors arrive as TypeError or generic Error.
  return true;
}

export function recordCandidateFailure(
  state: PoolState,
  key: string,
  err: unknown,
  now: number,
  cooldownMs: number
): PoolState {
  const cooldowns = { ...state.cooldowns };
  if (isRetryableChatFailure(err) && cooldownMs > 0) {
    cooldowns[key] = now + cooldownMs;
  }
  return { cursor: state.cursor, cooldowns };
}

export function recordCandidateSuccess(state: PoolState, key: string): PoolState {
  const cooldowns = { ...state.cooldowns };
  delete cooldowns[key];
  return { cursor: state.cursor, cooldowns };
}

/** Replace known secret values before logging or embedding upstream errors in API responses. */
export function scrubChatSecrets(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const secret of secrets) {
    const value = secret.trim();
    if (value.length >= 6) out = out.split(value).join('***');
  }
  // Defense in depth for ModelScope / OpenAI-style tokens echoed by a gateway.
  return out
    .replace(/ms-[0-9a-fA-F-]{16,}/g, '***')
    .replace(/\bsk-[A-Za-z0-9_-]{16,}/g, '***');
}

export function describePoolFailures(
  failures: readonly PoolFailure[],
  secrets: readonly string[] = []
): string {
  return failures
    .map(({ label, model, error }) => {
      const reason = scrubChatSecrets(
        error instanceof Error ? error.message : String(error),
        secrets
      ).slice(0, 240);
      return `${label}（${model}）：${reason}`;
    })
    .join(' | ');
}

/** Pick the HTTP status for the aggregated error so rate-limits / timeouts stay visible. */
export function aggregatedFailureStatus(failures: readonly PoolFailure[]): number {
  if (failures.length === 0) return 502;
  if (failures.every((f) => f.error instanceof AIProviderError && f.error.status === 429)) {
    return 429;
  }
  if (failures.every((f) => isTimeoutFailure(f.error))) return 504;
  return 502;
}
