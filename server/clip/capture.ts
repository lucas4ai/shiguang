/**
 * 服务端网页抓取（剪藏存档链路，ADR-010）。
 *
 * `POST /api/clip/capture`：给定 URL → SSRF 校验 → fetch（跟随重定向，
 * 逐跳复验目标）→ charset 解码 → Readability 式正文提取 → Markdown。
 *
 * 安全约束：
 * - 仅 http/https；禁回环 / 私网 / 链路本地 / 云元数据端点（url-guard）；
 * - 15s 超时（AbortSignal.timeout）；响应体 ≤2MB（超限按截断处理）；
 * - 重定向逐跳复验 SSRF 规则（防 DNS rebinding 到内网）；
 * - 原始 HTML 截断后作为 Blob 存档建议返回（SingleFile 思路的轻量版）。
 */

import { extractClipContent, resolveCharset } from './extract';
import { guardFetchUrl } from './url-guard';

export const CAPTURE_TIMEOUT_MS = 15_000;
export const CAPTURE_MAX_BYTES = 2 * 1024 * 1024;
/** 跟随重定向的最大跳数（fetch 手动逐跳，用于逐跳 SSRF 复验）。 */
export const CAPTURE_MAX_REDIRECTS = 5;
export const CAPTURE_USER_AGENT = 'Mozilla/5.0 (compatible; ShiguangClip/1.0; +https://github.com/shiguang)';

export type CaptureFailureReason =
  | 'empty_url'
  | 'malformed_url'
  | 'protocol_not_allowed'
  | 'missing_host'
  | 'loopback_host'
  | 'private_address'
  | 'cloud_metadata'
  | 'redirect_blocked'
  | 'too_many_redirects'
  | 'non_html_content'
  | 'http_error'
  | 'timeout'
  | 'network_error';

export interface CaptureSuccess {
  ok: true;
  url: string;
  /** 跟随重定向后的最终 URL。 */
  finalUrl: string;
  title: string;
  siteName: string;
  author: string | null;
  publishedTime: string | null;
  description: string | null;
  contentMarkdown: string;
  contentChars: number;
  /** 正文提取策略（semantic / text_density / body_fallback）。 */
  strategy: string;
  /** 正文提取是否足够可信（过短时前端走「仅链接 + 警告」降级）。 */
  contentExtracted: boolean;
  /** 原始 HTML（≤ CAPTURE_MAX_BYTES 截断）——调用方决定是否存 Blob。 */
  rawHtml: string;
  fetchedAt: string;
}

export interface CaptureFailure {
  ok: false;
  url: string;
  reason: CaptureFailureReason;
  /** 人类可读的中文原因（前端提示用）。 */
  message: string;
  /** HTTP 状态码（http_error 时有值）。 */
  status?: number;
}

export type CaptureResult = CaptureSuccess | CaptureFailure;

function fail(url: string, reason: CaptureFailureReason, message: string, status?: number): CaptureFailure {
  return { ok: false, url, reason, message, ...(status !== undefined ? { status } : {}) };
}

const failureMessages: Record<CaptureFailureReason, string> = {
  empty_url: 'URL 不能为空。',
  malformed_url: 'URL 格式无效。',
  protocol_not_allowed: '仅支持 http/https 链接。',
  missing_host: 'URL 缺少主机名。',
  loopback_host: '禁止抓取本机 / 回环地址。',
  private_address: '禁止抓取内网 / 私有地址。',
  cloud_metadata: '禁止抓取云元数据端点。',
  redirect_blocked: '重定向目标不安全（内网 / 非法协议）。',
  too_many_redirects: '重定向次数过多。',
  non_html_content: '目标不是 HTML 页面（无法提取正文）。',
  http_error: '目标网页返回错误状态。',
  timeout: '抓取超时（15 秒）。',
  network_error: '网络错误：无法访问目标网页。',
};

export function captureFailureMessage(reason: CaptureFailureReason, status?: number): string {
  const base = failureMessages[reason];
  if (reason === 'http_error' && status) {
    return `目标网页返回 HTTP ${status}。`;
  }
  return base;
}

export interface CaptureFetchLike {
  (input: string, init?: RequestInit): Promise<Response>;
}

export interface CaptureOptions {
  /** 注入 fetch（测试）；默认全局 fetch。 */
  fetchImpl?: CaptureFetchLike;
  /** 注入时间戳（测试）。 */
  now?: () => Date;
  timeoutMs?: number;
  maxBytes?: number;
}

function isTimeoutError(err: unknown): boolean {
  if (!err) return false;
  const name = (err as { name?: string }).name ?? '';
  const code = (err as { code?: string }).code ?? '';
  const message = err instanceof Error ? err.message : '';
  return name === 'TimeoutError' || name === 'AbortError' || code === 'ABORT_ERR' || /timeout|timed out|aborted/i.test(message);
}

function looksLikeHtml(contentType: string | null, body: string): boolean {
  if (contentType && /html/i.test(contentType)) return true;
  if (contentType && /(json|xml|text\/plain|javascript|css|image\/|audio\/|video\/|application\/pdf)/i.test(contentType)) {
    return false;
  }
  // content-type 缺失时按 body 前缀嗅探。
  const head = body.slice(0, 2000).trimStart().toLowerCase();
  return head.startsWith('<!doctype html') || head.startsWith('<html') || head.startsWith('<?xml');
}

/**
 * 逐跳重定向抓取：手动 follow 以便每一跳都过 SSRF 校验。
 * 返回最终 Response 与最终 URL；失败抛出结构化错误。
 */
async function fetchFollowingRedirects(
  url: string,
  options: CaptureOptions
): Promise<{ response: Response; finalUrl: string }> {
  const doFetch = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? CAPTURE_TIMEOUT_MS;
  let current = url;
  for (let hop = 0; hop <= CAPTURE_MAX_REDIRECTS; hop += 1) {
    const response = await doFetch(current, {
      redirect: 'manual',
      headers: {
        'User-Agent': CAPTURE_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (location) {
        let next: URL;
        try {
          next = new URL(location, current);
        } catch {
          return { response, finalUrl: current };
        }
        const guard = guardFetchUrl(next.toString());
        if (!guard.ok) {
          throw Object.assign(new Error(`redirect:${guard.reason}`), { captureReason: 'redirect_blocked' as const });
        }
        current = guard.url;
        continue;
      }
    }
    return { response, finalUrl: current };
  }
  throw Object.assign(new Error('too many redirects'), { captureReason: 'too_many_redirects' as const });
}

/** 读取响应体（≤ maxBytes 截断；二进制按 latin1 保真）。 */
async function readBodyCapped(response: Response, maxBytes: number): Promise<{ text: string; bytes: Buffer; truncated: boolean }> {
  const buffer = Buffer.from(await response.arrayBuffer());
  const truncated = buffer.byteLength > maxBytes;
  const capped = truncated ? buffer.subarray(0, maxBytes) : buffer;
  return { text: capped.toString('latin1'), bytes: capped, truncated };
}

/** 用推断出的 charset 解码 latin1 原文。 */
function decodeBody(raw: string, headers: Headers, buffer: Buffer): string {
  const head = raw.slice(0, 4096);
  const charset = resolveCharset(headers, head);
  try {
    const decoder = new TextDecoder(charset, { fatal: false });
    return decoder.decode(buffer);
  } catch {
    // 不支持的编码名：退回 utf-8（不抛错）。
    try {
      return new TextDecoder('utf-8', { fatal: false }).decode(buffer);
    } catch {
      return raw;
    }
  }
}

/**
 * 抓取一个网页并提取剪藏正文（Markdown）。永不抛错：失败返回
 * `{ ok: false, reason, message }`，由 HTTP 层映射为结构化错误。
 */
export async function captureClipContent(url: string, options: CaptureOptions = {}): Promise<CaptureResult> {
  const trimmed = url.trim();
  const guard = guardFetchUrl(trimmed);
  if (!guard.ok) {
    const reason = (guard.reason ?? 'malformed_url') as CaptureFailureReason;
    return fail(trimmed, reason, captureFailureMessage(reason));
  }

  try {
    const { response, finalUrl } = await fetchFollowingRedirects(guard.url, options);
    if (response.status < 200 || response.status >= 400) {
      return fail(finalUrl, 'http_error', captureFailureMessage('http_error', response.status), response.status);
    }
    const { text: raw, bytes, truncated } = await readBodyCapped(response, options.maxBytes ?? CAPTURE_MAX_BYTES);
    if (!looksLikeHtml(response.headers.get('content-type'), raw)) {
      return fail(finalUrl, 'non_html_content', captureFailureMessage('non_html_content'));
    }
    const html = decodeBody(raw, response.headers, bytes);

    const extracted = extractClipContent(html, finalUrl);
    const contentExtracted = extracted.contentChars >= 80;

    return {
      ok: true,
      url: guard.url,
      finalUrl,
      title: extracted.metadata.title,
      siteName: extracted.metadata.siteName,
      author: extracted.metadata.author,
      publishedTime: extracted.metadata.publishedTime,
      description: extracted.metadata.description,
      contentMarkdown: extracted.markdown,
      contentChars: extracted.contentChars,
      strategy: extracted.strategy,
      contentExtracted,
      rawHtml: truncated ? `${html.slice(0, options.maxBytes ?? CAPTURE_MAX_BYTES)}` : html,
      fetchedAt: (options.now ?? (() => new Date()))().toISOString(),
    };
  } catch (err) {
    const reason = (err as { captureReason?: CaptureFailureReason }).captureReason;
    if (reason === 'redirect_blocked' || reason === 'too_many_redirects') {
      return fail(guard.url, reason, captureFailureMessage(reason));
    }
    if (isTimeoutError(err)) {
      return fail(guard.url, 'timeout', captureFailureMessage('timeout'));
    }
    return fail(guard.url, 'network_error', captureFailureMessage('network_error'));
  }
}
