/**
 * `POST /api/ai/fetch-page` —— Agent 受控联网抓取端点（ADR-013）。
 *
 * 这是 agent 侧**唯一**的联网出口，与剪藏共用同一套抓取实现
 * （`server/clip/capture.ts`：SSRF 守卫 / 逐跳重定向复验 / 15s 超时 /
 * 2MB 上限 / charset 解码 / 正文提取 → Markdown）。
 *
 * 两道硬校验（都不依赖模型自觉）：
 * 1. `url` 必须**逐字出现在 `expected_text`（用户原始输入）里**——规范化后子串
 *    判定，模型凭空编造 / 拼接 URL 直接 400 `invalid_request`；
 * 2. 出站请求**只带 URL**：`expected_text` 只在本机内存里用于校验，绝不随抓取
 *    请求发出；请求体里没有本地对象 / 文件名 / prompt / 用户信息的任何位置。
 *
 * 响应：
 * - 成功 `{ ok: true, url, final_url, title, site_name, content_markdown, content_chars, fetched_at }`
 * - 业务失败（网络 / 404 / 非 HTML / 重定向被拒）200 + `{ ok:false, url, reason, message, status? }`
 * - 非法 URL / SSRF / URL 不在原文：400 `invalid_request`（`details.reason` 机器可读）
 */
import type { Express, Request, Response } from 'express';
import { checkFetchPageRequest } from '../../packages/core/src/fetch-gate';
import { captureClipContent, type CaptureFailureReason } from '../clip/capture';

export type SendApiErrorLike = (
  res: Response,
  status: number,
  error: string,
  code: 'invalid_request' | 'payload_too_large' | 'upstream_timeout' | 'upstream_error' | 'forbidden' | 'not_found' | 'internal_error',
  extra?: { provider?: string; details?: unknown }
) => void;

export interface FetchPageRouteOptions {
  /** 统一错误响应构造器（与 `server/ai/app.ts` 同一契约）。 */
  sendApiError: SendApiErrorLike;
  /** 注入抓取实现（测试）；默认 `captureClipContent`。 */
  capture?: typeof captureClipContent;
  /** 注入日志（测试 / 观测）；默认 `console.error`。 */
  logError?: (payload: Record<string, unknown>) => void;
}

/** SSRF / 协议拒绝 → 400（请求本身不合法），其余保持 200 + ok:false。 */
const BAD_REQUEST_REASONS = new Set<CaptureFailureReason>([
  'empty_url',
  'malformed_url',
  'protocol_not_allowed',
  'missing_host',
  'loopback_host',
  'private_address',
  'cloud_metadata',
]);

export function mountFetchPageRoute(app: Express, options: FetchPageRouteOptions): void {
  const capture = options.capture ?? captureClipContent;
  const logError = options.logError ?? ((payload) => console.error(JSON.stringify(payload)));

  app.post('/api/ai/fetch-page', async (req: Request, res: Response) => {
    try {
      const checked = checkFetchPageRequest({
        url: req.body?.url,
        expectedText: req.body?.expected_text,
      });
      if (!checked.ok) {
        options.sendApiError(res, 400, checked.message, 'invalid_request', {
          details: { reason: checked.reason },
        });
        return;
      }

      // 出站：只有 URL（captureClipContent 自己发请求，请求头固定 UA/Accept，
      // 不携带 expected_text 或任何本地数据）。
      const result = await capture(checked.url);

      if (!result.ok) {
        if (BAD_REQUEST_REASONS.has(result.reason)) {
          options.sendApiError(res, 400, result.message, 'invalid_request', {
            details: { reason: result.reason, url: result.url },
          });
          return;
        }
        res.json({
          ok: false,
          url: result.url,
          reason: result.reason,
          message: result.message,
          ...(result.status !== undefined ? { status: result.status } : {}),
        });
        return;
      }

      res.json({
        ok: true,
        url: result.url,
        final_url: result.finalUrl,
        title: result.title,
        site_name: result.siteName,
        content_markdown: result.contentMarkdown,
        content_chars: result.contentChars,
        fetched_at: result.fetchedAt,
      });
    } catch (err) {
      logError({
        route: '/api/ai/fetch-page',
        error: err instanceof Error ? err.message : String(err),
      });
      options.sendApiError(res, 500, '抓取失败：服务端内部错误。', 'internal_error');
    }
  });
}
