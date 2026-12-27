/**
 * 本地文档解析 / 在线阅读的客户端封装（ADR-016）。
 *
 * 只向本机服务端发送 `blob_id`，绝不把附件内容发到公网：
 * - `POST /api/doc/parse` → 解析结果（成功含 `text_markdown`，业务失败 `{ ok:false, reason }`）；
 * - `GET /api/doc/preview/:blob_id` → 新标签页打开安全 HTML / inline PDF 阅读。
 *
 * 解析出的正文保存在进程内小缓存（按 blob_id），供同轮 triage 请求拼入
 * `attachments[].extracted_text`，避免改动 BlobRecord / 仓储结构。
 */

import { authFetch, withAuthTokenQuery } from './authToken';

export type DocParserKind = 'native' | 'markitdown' | 'libreoffice';

export interface DocParseSuccess {
  ok: true;
  text_markdown: string;
  chars: number;
  truncated: boolean;
  parser: DocParserKind;
  title?: string;
  pages?: number;
  warnings: string[];
  cached?: boolean;
}

export interface DocParseFailure {
  ok: false;
  reason: string;
  message: string;
  warnings?: string[];
}

export type DocParseResult = DocParseSuccess | DocParseFailure;

export interface ParseDocOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const EXTRACTED_TEXT_CACHE_LIMIT = 64;
const extractedTextCache = new Map<string, string>();

export function rememberExtractedText(blobId: string, text?: string): void {
  if (!blobId) return;
  if (!text || !text.trim()) {
    extractedTextCache.delete(blobId);
    return;
  }
  extractedTextCache.delete(blobId);
  extractedTextCache.set(blobId, text);
  while (extractedTextCache.size > EXTRACTED_TEXT_CACHE_LIMIT) {
    const oldest = extractedTextCache.keys().next().value;
    if (oldest === undefined) break;
    extractedTextCache.delete(oldest);
  }
}

export function getExtractedText(blobId: string): string | undefined {
  return extractedTextCache.get(blobId);
}

const PARSEABLE_EXT_RE = /\.(pdf|docx?|xlsx?|pptx?|od[tsp]|rtf|epub|md|markdown|txt|csv|tsv|json|jsonl|ndjson|xml|ya?ml|toml|html?|css|js|jsx|mjs|cjs|ts|tsx|py|java|c|h|cpp|hpp|cs|go|rs|sh|sql|log|ini)$/i;
const PARSEABLE_MIME_RE = /^(text\/|application\/(pdf|json|xml|javascript|rtf|epub\+zip|msword|vnd\.))/i;

export function isParseableDoc(blob: { mime_type?: string; filename?: string }): boolean {
  if (blob.mime_type && /^(image|audio|video)\//i.test(blob.mime_type)) return false;
  return PARSEABLE_EXT_RE.test(blob.filename ?? '') || PARSEABLE_MIME_RE.test(blob.mime_type ?? '');
}

/** 请求 `/api/doc/parse`；业务失败返回 `{ ok:false }`，HTTP/网络异常抛 Error。 */
export async function parseDoc(
  blob_id: string,
  options: ParseDocOptions = {}
): Promise<DocParseResult> {
  const doFetch = options.fetchImpl ?? fetch;
  const response = await authFetch('/api/doc/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ blob_id }),
    signal: AbortSignal.timeout(options.timeoutMs ?? 35_000),
  }, doFetch);
  const data = (await response.json()) as DocParseResult | { error?: string; code?: string };
  if (!response.ok) {
    throw new Error((data as { error?: string }).error || `文档解析请求失败（HTTP ${response.status}）`);
  }
  const result = data as DocParseResult;
  if (result.ok) rememberExtractedText(blob_id, result.text_markdown);
  return result;
}

/** 在线阅读链接（`format=html` 强制安全 HTML 阅读版，`format=pdf` 优先 inline PDF）。 */
export function docPreviewUrl(blob_id: string, format?: 'html' | 'pdf'): string {
  const base = `/api/doc/preview/${encodeURIComponent(blob_id)}`;
  return withAuthTokenQuery(format ? `${base}?format=${format}` : base);
}
