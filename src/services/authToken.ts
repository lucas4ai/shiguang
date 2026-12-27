/**
 * F-07 客户端最小认证接线：
 * - token 存于 `localStorage["shiguang_auth_token"]`（登录页首次输入保存）；
 * - 所有 `/api/*` 请求统一附 `Authorization: Bearer <token>`；
 * - 收到 401 时清除本地 token 并通知订阅者（App 切到登录页）。
 *
 * 回环本机无认证模式下 localStorage 为空 → 不附加任何头，行为与之前完全一致。
 */

export const AUTH_TOKEN_STORAGE_KEY = 'shiguang_auth_token';

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function getAuthToken(): string {
  try {
    return storage()?.getItem(AUTH_TOKEN_STORAGE_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function setAuthToken(token: string): void {
  const trimmed = token.trim();
  if (!trimmed) {
    clearAuthToken();
    return;
  }
  try {
    storage()?.setItem(AUTH_TOKEN_STORAGE_KEY, trimmed);
  } catch {
    // 隐私模式 / 配额不足：本次会话内无法持久化，按未登录处理。
  }
}

export function clearAuthToken(): void {
  try {
    storage()?.removeItem(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function authHeaders(token: string = getAuthToken()): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function mergeHeaders(
  initial: HeadersInit | undefined,
  token: string
): Headers {
  const headers = new Headers(initial);
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return headers;
}

const unauthorizedListeners = new Set<() => void>();

/** 订阅 401 事件（返回取消订阅函数）。 */
export function onUnauthorized(listener: () => void): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

/** 401 统一处理：清除本地 token 并通知登录门。 */
export function notifyUnauthorized(): void {
  clearAuthToken();
  for (const listener of Array.from(unauthorizedListeners)) {
    try {
      listener();
    } catch {
      // 单个订阅者异常不影响其它订阅者
    }
  }
}

export function isUnauthorizedError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? '');
  return /→\s*401\b/.test(message) || /HTTP\s*401\b/.test(message);
}

/**
 * 带 token 的 fetch：自动附 `Authorization`（已有则保留）；
 * 401 时清除 token 并触发登录门。
 */
export async function authFetch(
  input: string | URL | Request,
  init: RequestInit = {},
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
  tokenOverride?: string
): Promise<Response> {
  const token = tokenOverride ?? getAuthToken();
  const headers = mergeHeaders(init.headers, token);
  const response = await fetchImpl(input, { ...init, headers });
  if (response.status === 401) notifyUnauthorized();
  return response;
}

/** 浏览器直接导航（iframe / 新窗口 / 下载）用的只读地址：追加 `?token=`。仅改 `/api/` 相对路径，data: URL 原样返回。 */
export function withAuthTokenQuery(url: string, token: string = getAuthToken()): string {
  if (!token || !url.startsWith('/api/')) return url;
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}token=${encodeURIComponent(token)}`;
}
