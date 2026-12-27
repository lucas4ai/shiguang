/**
 * 剪藏服务端抓取的客户端封装（ADR-010）。
 *
 * `POST /api/clip/capture`：URL → Markdown 正文 + 元数据。
 * - 成功：返回 title / site_name / content_markdown / html_blob_id 等；
 * - 业务失败（网络 / 404 / 反爬）：HTTP 200 + `{ ok:false, reason }`，
 *   剪藏仍可创建（仅链接降级），错误原因用于 content 头部警告行；
 * - 请求失败（400 / 5xx / 网络断）：抛出 Error（调用方决定静默降级）。
 */

import { authFetch } from './authToken';

export interface ClipCaptureSuccess {
  ok: true;
  url: string;
  final_url: string;
  title: string;
  site_name: string;
  author: string | null;
  published_time: string | null;
  description: string | null;
  content_markdown: string;
  content_chars: number;
  strategy: string;
  content_extracted: boolean;
  html_blob_id: string | null;
  fetched_at: string;
}

export interface ClipCaptureFailure {
  ok: false;
  url: string;
  reason: string;
  message: string;
  status?: number;
}

export type ClipCaptureResponse = ClipCaptureSuccess | ClipCaptureFailure;

export interface CaptureClipOptions {
  /** 是否把原始 HTML 存为 Blob（默认 true，服务端默认行为）。 */
  saveArchive?: boolean;
  /** 注入 fetch（测试）；默认全局。 */
  fetchImpl?: typeof fetch;
  /** 请求超时（客户端兜底；服务端本身有 15s 超时）。 */
  timeoutMs?: number;
}

export class ClipCaptureError extends Error {
  readonly reason: string;
  constructor(message: string, reason: string) {
    super(message);
    this.name = 'ClipCaptureError';
    this.reason = reason;
  }
}

/**
 * 抓取一个网页。业务失败不抛错（返回 `{ ok:false }`）；
 * 请求本身失败（网络断 / 400）抛 `ClipCaptureError`。
 */
export async function captureClip(
  url: string,
  options: CaptureClipOptions = {}
): Promise<ClipCaptureResponse> {
  const doFetch = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 20_000;
  try {
    const response = await authFetch('/api/clip/capture', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url,
        ...(options.saveArchive === false ? { save_archive: false } : {}),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    }, doFetch);
    const data = (await response.json()) as
      | ClipCaptureResponse
      | { error: string; code: string; details?: { reason?: string } };
    if (!response.ok) {
      const errorBody = data as { error?: string; code?: string; details?: { reason?: string } };
      throw new ClipCaptureError(
        errorBody.error || `抓取请求失败（HTTP ${response.status}）`,
        errorBody.details?.reason ?? 'request_failed'
      );
    }
    return data as ClipCaptureResponse;
  } catch (err) {
    if (err instanceof ClipCaptureError) throw err;
    throw new ClipCaptureError(
      err instanceof Error ? err.message : '抓取请求失败',
      'network_error'
    );
  }
}

/**
 * 抓取失败 / 未提取到正文时，写入 clip content 头部的降级警告行
 * （blockquote 形式，MarkdownRenderer 可渲染，读者一眼可见）。
 */
export function buildCaptureFallbackNote(reason: string, message: string): string {
  const trimmedReason = String(reason).trim() || 'unknown';
  const trimmedMessage = String(message).trim() || '原文抓取失败';
  return [
    `> ⚠️ 原文抓取失败（${trimmedReason}）：${trimmedMessage}`,
    '> 此条仅存链接；建议手动粘贴正文，或在详情页点「重新抓取」。',
    '',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Agent 受控联网抓取（ADR-013）：POST /api/ai/fetch-page
// ---------------------------------------------------------------------------

/**
 * 抓取一个网页供 agent 步骤使用（`fetch_page` 工具的唯一出口）。
 *
 * 出站门禁：请求体只有 `url` + `expected_text`（用户原文，服务端仅本地校验
 * URL 是否真的出现在原文里），**不含任何本地对象字段**。`purpose` 之类只进
 * 本地日志，永远不出站。
 *
 * 契约：
 * - 成功 `{ ok: true, url, final_url, title, site_name, content_markdown, content_chars, fetched_at }`；
 * - 业务失败（网络 / 404 / 非 HTML）HTTP 200 + `{ ok:false, reason, message }`；
 * - URL 不在原文 / 非法 URL / SSRF：400 → 抛 `ClipCaptureError`（`reason` 机器可读）。
 */
export type FetchPageResult =
  | {
      ok: true;
      url: string;
      final_url: string;
      title: string;
      site_name: string;
      content_markdown: string;
      content_chars: number;
      fetched_at: string;
    }
  | {
      ok: false;
      url: string;
      reason: string;
      message: string;
      status?: number;
    };

export interface FetchPageOptions {
  /** 注入 fetch（测试）；默认全局。 */
  fetchImpl?: typeof fetch;
  /** 客户端兜底超时（服务端本身 15s）。 */
  timeoutMs?: number;
}

/**
 * 请求 `/api/ai/fetch-page`。请求体严格为 `{ url, expected_text }`
 * （单测断言键集合），抛错与 `captureClip` 同一 `ClipCaptureError` 类型。
 */
export async function fetchPageForAgent(
  url: string,
  expectedText: string,
  options: FetchPageOptions = {}
): Promise<FetchPageResult> {
  const doFetch = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 25_000;
  try {
    const response = await authFetch('/api/ai/fetch-page', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, expected_text: expectedText }),
      signal: AbortSignal.timeout(timeoutMs),
    }, doFetch);
    const data = (await response.json()) as
      | FetchPageResult
      | { error: string; code: string; details?: { reason?: string } };
    if (!response.ok) {
      const errorBody = data as { error?: string; code?: string; details?: { reason?: string } };
      throw new ClipCaptureError(
        errorBody.error || `抓取请求失败（HTTP ${response.status}）`,
        errorBody.details?.reason ?? 'request_failed'
      );
    }
    return data as FetchPageResult;
  } catch (err) {
    if (err instanceof ClipCaptureError) throw err;
    throw new ClipCaptureError(
      err instanceof Error ? err.message : '抓取请求失败',
      'network_error'
    );
  }
}
