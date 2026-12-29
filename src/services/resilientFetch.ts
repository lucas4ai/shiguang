/**
 * R18（Owner 排查「Load failed」）：移动网络下的 AI 整理请求韧性层。
 *
 * - 超时：AbortController 控制单次尝试超时（默认 40s，AI triage 可能较慢）；
 * - 重试：仅对网络类失败（浏览器 TypeError「Load failed」/「Failed to fetch」/ 离线 / 超时）
 *   与网关类 502/503/504 做最多 1 次短退避重试（同一 raw_id 重发，服务端幂等键兜底）；
 * - 离线：发起前 `navigator.onLine === false` 直接抛离线错误（不空等超时）；
 * - 可读错误：`describeRequestFailure` 把浏览器裸错误（Load failed 等）映射为中文可读提示，
 *   并保留「已保留原件可重试」语义（失败任务由 ingestStore 挂 rawId 可重试，不丢数据）。
 */
import { authFetch } from './authToken';

export const TRIAGE_REQUEST_TIMEOUT_MS = 40_000;
export const DEFAULT_RETRY_DELAY_MS = 800;

export type RequestFailureKind = 'offline' | 'timeout' | 'network' | 'server' | 'aborted' | 'unknown';

export class RequestTimeoutError extends Error {
  readonly code = 'timeout';
  readonly timeoutMs: number;
  constructor(timeoutMs: number) {
    super(`请求超时（${Math.round(timeoutMs / 1000)}s）`);
    this.name = 'RequestTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

export class NetworkUnavailableError extends Error {
  readonly code = 'offline';
  constructor() {
    super('当前无网络');
    this.name = 'NetworkUnavailableError';
  }
}

export class RetryableHttpError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`HTTP ${status}`);
    this.name = 'RetryableHttpError';
    this.status = status;
  }
}

function messageOf(err: unknown): string {
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  return String(err ?? '');
}

/** 浏览器 / WebView 网络失败的裸文案（iOS Safari「Load failed」、Chrome「Failed to fetch」等）。 */
export function isNetworkLikeError(err: unknown): boolean {
  if (err instanceof RequestTimeoutError || err instanceof NetworkUnavailableError) return true;
  const text = messageOf(err).toLowerCase();
  if (!text) return false;
  return /load failed|failed to fetch|networkerror|network request failed|network error|internet connection|offline|err_network|err_internet|econnreset|etimedout|timed? ?out|abort/.test(
    text
  );
}

export function classifyRequestFailure(err: unknown): RequestFailureKind {
  if (err instanceof NetworkUnavailableError) return 'offline';
  if (err instanceof RequestTimeoutError) return 'timeout';
  if (err instanceof RetryableHttpError) return 'server';
  if (err instanceof DOMException && err.name === 'AbortError') return 'aborted';
  const text = messageOf(err).toLowerCase();
  if (/^aborterror|signal is aborted/.test(text)) return 'aborted';
  if (/timeout|timed out|etimedout/.test(text)) return 'timeout';
  if (isNetworkLikeError(err)) return 'network';
  return 'unknown';
}

/**
 * 把请求异常转成用户可读中文（不暴露裸 Load failed）：
 * - 离线 / 网络 → 「网络不稳定，已保留原件可重试」；
 * - 超时 → 「网络超时，已保留原件可重试」；
 * - 5xx → 「服务暂时不可用（HTTP 503），已保留原件可重试」；
 * - 其他（含服务端业务错误 data.error）原样返回（保留可操作说明）。
 */
export function describeRequestFailure(
  err: unknown,
  options?: { fallback?: string }
): string {
  const kind = classifyRequestFailure(err);
  switch (kind) {
    case 'offline':
      return '当前无网络，已保留原件可重试';
    case 'timeout':
      return '网络超时，已保留原件可重试';
    case 'network':
      return '网络不稳定，已保留原件可重试';
    case 'server': {
      const status = err instanceof RetryableHttpError ? err.status : 503;
      return `服务暂时不可用（HTTP ${status}），已保留原件可重试`;
    }
    case 'aborted':
      return '请求已取消，已保留原件可重试';
    default: {
      const raw = err instanceof Error ? err.message.trim() : String(err ?? '').trim();
      if (raw && !/^load failed$/i.test(raw) && !/^failed to fetch$/i.test(raw)) return raw;
      return options?.fallback ?? '整理失败，已保留原件可重试';
    }
  }
}

export interface ResilientFetchOptions {
  /** 单次尝试超时（ms）；<=0 表示不设超时。 */
  timeoutMs?: number;
  /** 网络类 / 502-504 失败后的重试次数（默认 1：最多尝试 2 次）。 */
  retries?: number;
  retryDelayMs?: number;
  /** 第 N 次重试前回调（日志 / 调试）。 */
  onRetry?: (attempt: number, reason: string) => void;
  /** 可注入 fetch（测试用）；默认走 authFetch（附 Authorization + 401 处理）。 */
  fetchImpl?: typeof fetch;
  online?: () => boolean;
  sleep?: (ms: number) => Promise<void>;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

/**
 * 带超时 + 有限重试的 authFetch。返回 Response（不主动消费 body）。
 * 外部 signal 取消时直接抛 AbortError（不重试）。
 */
export async function resilientFetch(
  input: string,
  init: RequestInit = {},
  options: ResilientFetchOptions = {}
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? TRIAGE_REQUEST_TIMEOUT_MS;
  const retries = Math.max(0, options.retries ?? 1);
  const retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  const online = options.online ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  const sleep = options.sleep ?? defaultSleep;
  const fetchImpl = options.fetchImpl;
  const externalSignal = init.signal ?? null;

  let lastError: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (!online()) {
      lastError = new NetworkUnavailableError();
      break;
    }
    if (externalSignal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const controller = new AbortController();
    let timedOut = false;
    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeoutMs)
        : null;
    const onExternalAbort = () => controller.abort();
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
    try {
      const response = fetchImpl
        ? await authFetch(input, { ...init, signal: controller.signal }, fetchImpl)
        : await authFetch(input, { ...init, signal: controller.signal });
      if (timer) clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
      if (isRetryableStatus(response.status) && attempt < retries) {
        lastError = new RetryableHttpError(response.status);
        options.onRetry?.(attempt + 1, `HTTP ${response.status}`);
        await sleep(retryDelayMs);
        continue;
      }
      return response;
    } catch (err) {
      if (timer) clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
      if (externalSignal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const normalized = timedOut ? new RequestTimeoutError(timeoutMs) : err;
      lastError = normalized;
      const retryable = isNetworkLikeError(normalized);
      if (retryable && attempt < retries) {
        options.onRetry?.(attempt + 1, describeRequestFailure(normalized));
        await sleep(retryDelayMs);
        continue;
      }
      throw normalized;
    }
  }
  throw lastError ?? new Error('整理失败');
}
