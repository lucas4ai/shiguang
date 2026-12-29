import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';

/**
 * F-07 最小认证（零新依赖，仅 `node:crypto`）：
 * - `checkStartupAuth`：非回环 HOST 必须有 `SHIGUANG_AUTH_TOKEN`，否则拒绝启动；
 * - `resolveAuthConfig`：从 env 解析认证开关 / token / AI 限流参数；
 * - `createAuthMiddleware`：`/api/*` 统一校验 bearer token（`timingSafeEqual`），
 *   仅放行 `GET /api/health` 与 `GET /api/repo/health` 两个运维探测端点；
 * - `SlidingWindowRateLimiter`：`/api/ai/*` 内存滑动窗口限流（每 IP/设备每分钟 N 次）。
 *
 * 回环兼容：HOST 为本机回环且未配置 token（或显式 `SHIGUANG_AUTH_ENABLED=false`）
 * 时 `enabled=false`，中间件直接放行，本机开发/单机行为不变。
 */

export const LOOPBACK_HOSTS = new Set([
  '127.0.0.1',
  'localhost',
  '::1',
  '[::1]',
  'localhost.localdomain',
]);

/** `HOST` 是否为回环地址（大小写不敏感；容忍 `[::1]` 括号写法；不把 0.0.0.0 / :: 当回环）。 */
export function isLoopbackHost(host: unknown): boolean {
  if (typeof host !== 'string') return false;
  let normalized = host.trim().toLowerCase();
  if (!normalized) return false;
  if (normalized.startsWith('[') && normalized.endsWith(']')) {
    normalized = normalized.slice(1, -1);
  }
  return LOOPBACK_HOSTS.has(normalized);
}

export interface AuthConfig {
  /** 是否启用 token 校验。回环且未配置 token / 显式关闭时为 false。 */
  enabled: boolean;
  /** 期望的 bearer token（已 trim）。 */
  token: string;
  /** `/api/ai/*` 每窗口允许的请求数。 */
  rateLimitPerMin: number;
  /** 限流窗口（毫秒），默认 60_000。 */
  rateLimitWindowMs: number;
}

export type AuthEnv = Record<string, string | undefined>;

const DEFAULT_AI_RATE_LIMIT_PER_MIN = 10;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;

function readExplicitlyDisabled(env: AuthEnv): boolean {
  return String(env.SHIGUANG_AUTH_ENABLED ?? '').trim().toLowerCase() === 'false';
}

/** 从环境变量解析认证/限流配置。 */
export function resolveAuthConfig(env: AuthEnv = process.env): AuthConfig {
  const token = String(env.SHIGUANG_AUTH_TOKEN ?? '').trim();
  const disabled = readExplicitlyDisabled(env);
  const rawLimit = Number.parseInt(String(env.AI_RATE_LIMIT_PER_MIN ?? '').trim(), 10);
  const rateLimitPerMin =
    Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : DEFAULT_AI_RATE_LIMIT_PER_MIN;
  return {
    enabled: !disabled && token.length > 0,
    token,
    rateLimitPerMin,
    rateLimitWindowMs: DEFAULT_RATE_LIMIT_WINDOW_MS,
  };
}

export interface StartupAuthCheck {
  ok: boolean;
  message?: string;
}

/**
 * 启动闸：非回环 HOST 必须配置 `SHIGUANG_AUTH_TOKEN`（且不允许用
 * `SHIGUANG_AUTH_ENABLED=false` 关闭认证）。回环地址无需 token。
 */
export function checkStartupAuth(env: AuthEnv = process.env): StartupAuthCheck {
  const host = String(env.HOST ?? '').trim() || '127.0.0.1';
  if (isLoopbackHost(host)) return { ok: true };
  const token = String(env.SHIGUANG_AUTH_TOKEN ?? '').trim();
  if (!token) {
    return {
      ok: false,
      message:
        `拒绝启动：HOST=${host} 不是回环地址，必须设置 SHIGUANG_AUTH_TOKEN 才能暴露到非回环地址` +
        '（生成方式：openssl rand -hex 32，写入 .env 或 --env-file 注入）。',
    };
  }
  if (readExplicitlyDisabled(env)) {
    return {
      ok: false,
      message:
        `拒绝启动：HOST=${host} 不是回环地址，不允许通过 SHIGUANG_AUTH_ENABLED=false 关闭认证；` +
        '仅本机回环地址可禁用 token 校验。',
    };
  }
  return { ok: true };
}

/** 挂载在 `req` 上的认证结果，供 health 等路由判断是否需要裁剪敏感字段。 */
export interface AuthRequestState {
  required: boolean;
  authenticated: boolean;
}

export type AuthRequest = Request & { auth?: AuthRequestState };

const EMBEDDED_QUERY_TOKEN_PATHS = [
  /^\/api\/doc\/preview\/[^/]+\/?$/,
  /^\/api\/repo\/blobs\/[^/]+\/raw\/?$/,
];

/**
 * 提取请求携带的 token：
 * 1. `Authorization: Bearer <token>`（主通道）；
 * 2. `X-Shiguang-Token: <token>`（兼容头）；
 * 3. `?token=<token>` 仅限浏览器直接导航的只读媒体/预览 GET
 *    （iframe / 新窗口 / 下载链接无法附加自定义请求头）。
 */
export function extractRequestToken(req: Request): string {
  const auth = req.headers.authorization;
  if (typeof auth === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
    if (match && match[1]) return match[1].trim();
  }
  const headerToken = req.headers['x-shiguang-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) return headerToken.trim();
  if (req.method === 'GET' || req.method === 'HEAD') {
    if (EMBEDDED_QUERY_TOKEN_PATHS.some((pattern) => pattern.test(req.path))) {
      const queryToken = req.query?.token;
      if (typeof queryToken === 'string' && queryToken.trim()) return queryToken.trim();
    }
  }
  return '';
}

/**
 * 恒定时间 token 比较：先各自 sha256 再 `timingSafeEqual`，
 * 避免长度差异泄漏与短 token 的逐字节时间差。
 */
export function tokenEquals(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

/** 运维探测白名单：仅匿名放行 GET/HEAD `/api/health` 与 `/api/repo/health`。 */
export function isPublicHealthRequest(req: Request): boolean {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  return req.path === '/api/health' || req.path === '/api/repo/health';
}

export function createAuthMiddleware(config: AuthConfig) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const request = req as AuthRequest;
    if (!config.enabled) {
      request.auth = { required: false, authenticated: true };
      next();
      return;
    }
    if (isPublicHealthRequest(req)) {
      // 运维探测匿名放行；若携带有效 token 则标记 authenticated，返回完整健康信息。
      const provided = extractRequestToken(req);
      request.auth = {
        required: true,
        authenticated: tokenEquals(provided, config.token),
      };
      next();
      return;
    }
    if (!req.path.startsWith('/api')) {
      request.auth = { required: true, authenticated: false };
      next();
      return;
    }
    const provided = extractRequestToken(req);
    if (tokenEquals(provided, config.token)) {
      request.auth = { required: true, authenticated: true };
      next();
      return;
    }
    request.auth = { required: true, authenticated: false };
    res.status(401).json({
      error: '未认证：请提供有效的 Authorization: Bearer <token>（SHIGUANG_AUTH_TOKEN）。',
      code: 'unauthorized',
    });
  };
}

// ---------------------------------------------------------------------------
// AI 路由滑动窗口限流（零依赖，内存 Map）
// ---------------------------------------------------------------------------

export const AI_RATE_LIMITED_PATHS = new Set([
  '/api/ai/triage',
  '/api/ai/attendees/resolve',
  '/api/ai/agent',
  '/api/ai/embed',
  '/api/ai/ocr',
  '/api/ai/transcribe',
  '/api/ai/transcribe/stream',
]);

export function isAIRateLimitedPath(path: string): boolean {
  return AI_RATE_LIMITED_PATHS.has(path);
}

export interface RateLimitResult {
  allowed: boolean;
  /** 当前窗口剩余可用次数（拒绝时为 0）。 */
  remaining: number;
  /** 拒绝时的建议重试秒数（≥1）；允许时为 0。 */
  retryAfterSec: number;
  limit: number;
}

/** 每 key 一个滑动窗口时间戳列表；`now` 可注入以便单测。 */
export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();

  readonly limit: number;
  readonly windowMs: number;

  constructor(limit: number, windowMs: number) {
    if (!Number.isFinite(limit) || limit <= 0) {
      throw new Error('SlidingWindowRateLimiter limit 必须为正数');
    }
    if (!Number.isFinite(windowMs) || windowMs <= 0) {
      throw new Error('SlidingWindowRateLimiter windowMs 必须为正数');
    }
    this.limit = limit;
    this.windowMs = windowMs;
  }

  consume(key: string, now: number = Date.now()): RateLimitResult {
    const cutoff = now - this.windowMs;
    const existing = this.hits.get(key) ?? [];
    const fresh = existing.filter((stamp) => stamp > cutoff);
    if (fresh.length >= this.limit) {
      const oldest = fresh[0] ?? now;
      const retryAfterMs = Math.max(0, oldest + this.windowMs - now);
      this.hits.set(key, fresh);
      if (this.hits.size > 1000) this.prune(now);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil(retryAfterMs / 1000)),
        limit: this.limit,
      };
    }
    fresh.push(now);
    this.hits.set(key, fresh);
    if (this.hits.size > 1000) this.prune(now);
    return {
      allowed: true,
      remaining: this.limit - fresh.length,
      retryAfterSec: 0,
      limit: this.limit,
    };
  }

  /** 丢弃窗口已完全过期的 key，避免长期运行时 Map 无限增长。 */
  prune(now: number = Date.now()): void {
    const cutoff = now - this.windowMs;
    for (const [key, stamps] of this.hits) {
      const last = stamps[stamps.length - 1];
      if (last === undefined || last <= cutoff) this.hits.delete(key);
    }
  }

  /** 诊断 / 测试用：当前受跟踪的 key 数。 */
  size(): number {
    return this.hits.size;
  }
}

/**
 * 限流 key：「每设备/IP」。使用 `req.ip`（socket 地址），若客户端带
 * `X-Device-Id` 则拼上设备标识（多设备共享一个 token 时互不挤占）；
 * 仅持有有效 token 的请求才会走到这里（认证在限流之前）。
 */
export function rateLimitKey(req: Request): string {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  const rawDevice = req.headers['x-device-id'];
  const device = typeof rawDevice === 'string' ? rawDevice.trim().slice(0, 64) : '';
  return device ? `${ip}|dev:${device}` : ip;
}

export function createRateLimitMiddleware(limiter: SlidingWindowRateLimiter) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!isAIRateLimitedPath(req.path)) {
      next();
      return;
    }
    const result = limiter.consume(rateLimitKey(req));
    if (result.allowed) {
      res.setHeader('X-RateLimit-Limit', String(result.limit));
      res.setHeader('X-RateLimit-Remaining', String(result.remaining));
      next();
      return;
    }
    res.setHeader('Retry-After', String(result.retryAfterSec));
    res.setHeader('X-RateLimit-Limit', String(result.limit));
    res.setHeader('X-RateLimit-Remaining', '0');
    res.status(429).json({
      error: `AI 调用过于频繁：每 ${Math.round(limiter.windowMs / 1000)} 秒最多 ${result.limit} 次，请 ${result.retryAfterSec} 秒后重试。`,
      code: 'rate_limited',
      details: {
        retry_after: result.retryAfterSec,
        limit: result.limit,
        window_ms: limiter.windowMs,
      },
    });
  };
}
