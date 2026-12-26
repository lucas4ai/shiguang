/**
 * `POST /api/doc/parse` 与 `GET /api/doc/preview/:blob_id`（ADR-016）。
 *
 * - 解析只读 `/api/repo` 的 Blob（`data_url`），结果按 `blob_id` 缓存在 meta
 *   `doc_parse_cache_v1`（≤64 条，按时间淘汰 + 内容指纹校验）；
 * - 预览提供安全转义的 HTML 阅读版，或在有本机 `soffice` 时把 PDF/Office
 *   转成 `application/pdf` inline（临时文件缓存 ≤24h）；
 * - 业务失败保持 HTTP 200 `{ ok:false, reason }`，入参非法 400，blob 不存在 404；
 * - 全程本地处理，不主动调用任何公网接口。
 */

import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import type { Express, Request, Response } from 'express';
import type { ApiErrorCode } from '../ai/app';
import type { ServerRepository } from '../repo/engine';
import {
  convertToPdfPreview,
  DOC_MAX_BYTES,
  DOC_PREVIEW_TTL_MS,
  parseDocument,
  type DocParseResult,
} from './parse';

export const DOC_PARSE_CACHE_KEY = 'doc_parse_cache_v1';
export const DOC_PARSE_CACHE_LIMIT = 64;
const FAILURE_CACHE_TTL_MS = 10 * 60 * 1000;

export interface DocParseCacheEntry {
  result: DocParseResult;
  cached_at: number;
  fingerprint: string;
}

export type DocParseCache = Record<string, DocParseCacheEntry>;

export interface DocRouteOptions {
  getRepository?: () => ServerRepository | null;
  sendApiError: (
    res: Response,
    status: number,
    error: string,
    code: ApiErrorCode,
    extra?: { provider?: string; details?: unknown }
  ) => void;
}

/** HTML / 属性安全转义：正文任何标签、脚本、事件属性都变成纯文本。 */
export function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderDocumentHtml(title: string, textMarkdown: string): string {
  const safeTitle = escapeHtml(title.trim() || '文档阅读');
  const safeBody = escapeHtml(textMarkdown);
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${safeTitle}</title>
<style>
body{margin:0;background:#faf9f6;color:#26231f;font:15px/1.75 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
main{max-width:820px;margin:0 auto;padding:32px 24px 64px}
h1{font-size:20px;line-height:1.4;margin:0 0 20px;padding-bottom:12px;border-bottom:1px solid #e6e1d8;word-break:break-word}
pre{margin:0;white-space:pre-wrap;word-break:break-word;font:inherit}
</style>
</head>
<body><main><h1>${safeTitle}</h1><pre>${safeBody}</pre></main></body>
</html>`;
}

/** 解析 BlobRecord.data_url（`data:<mime>;base64,<b64>`）。 */
export function decodeBlobDataUrl(dataUrl: string): { data: Buffer; mimeType: string } | null {
  const match = /^data:([^;,]*)(?:;[^,]*)?;base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl ?? '');
  if (!match) return null;
  const base64 = match[2]!.replace(/\s+/g, '');
  if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
  const data = Buffer.from(base64, 'base64');
  if (data.length === 0) return null;
  return { data, mimeType: match[1] || 'application/octet-stream' };
}

function fingerprintOfBytes(data: Buffer): string {
  return crypto.createHash('sha256').update(data).digest('hex').slice(0, 32);
}

async function readParseCache(repo: ServerRepository): Promise<DocParseCache> {
  const raw = await repo.getMeta<unknown>(DOC_PARSE_CACHE_KEY);
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as DocParseCache) : {};
}

async function writeParseCache(
  repo: ServerRepository,
  cache: DocParseCache,
  blobId: string,
  entry: DocParseCacheEntry
): Promise<void> {
  const next: DocParseCache = { ...cache, [blobId]: entry };
  const keys = Object.keys(next).sort((a, b) => (next[a]?.cached_at ?? 0) - (next[b]?.cached_at ?? 0));
  while (keys.length > DOC_PARSE_CACHE_LIMIT) {
    const oldest = keys.shift();
    if (oldest) delete next[oldest];
  }
  await repo.setMeta(DOC_PARSE_CACHE_KEY, next);
}

const PDF_EXT_RE = /\.pdf$/i;
const OFFICE_EXT_RE = /\.(docx?|xlsx?|pptx?|od[tsp]|rtf|epub)$/i;
const OFFICE_MIME_RE =
  /^application\/(msword|vnd\.(ms-|openxmlformats-officedocument\.|oasis\.opendocument\.)|rtf|epub\+zip)/i;

function isPdfBlob(blob: { filename?: string; mime_type?: string }): boolean {
  return PDF_EXT_RE.test(blob.filename ?? '') || (blob.mime_type ?? '').toLowerCase() === 'application/pdf';
}

function isOfficeBlob(blob: { filename?: string; mime_type?: string }): boolean {
  return OFFICE_EXT_RE.test(blob.filename ?? '') || OFFICE_MIME_RE.test(blob.mime_type ?? '');
}

interface ResolvedParse {
  parsed: DocParseResult;
  data: Buffer;
  mimeType: string;
  fingerprint: string;
  fromCache: boolean;
  title: string;
}

async function resolveParsedBlob(
  repo: ServerRepository,
  blobId: string,
  blob: { filename?: string; mime_type?: string; data_url?: string }
): Promise<ResolvedParse | null> {
  let data: Buffer | null = null;
  let mimeType = blob.mime_type || 'application/octet-stream';
  const decoded = typeof blob.data_url === 'string' ? decodeBlobDataUrl(blob.data_url) : null;
  if (decoded) {
    data = decoded.data;
    mimeType = decoded.mimeType || mimeType;
  } else {
    // Raw-uploaded / s3 blobs may have no inline data_url: read the original
    // bytes through the blob-store fallback (same path as GET /blobs/:id/raw).
    const resolved = await repo.getBlobBytesWithFallback(blobId);
    if (resolved) {
      data = Buffer.from(resolved.bytes);
      mimeType = resolved.mime_type || mimeType;
    }
  }
  if (!data || data.length === 0) return null;
  const fingerprint = fingerprintOfBytes(data);
  const cache = await readParseCache(repo);
  const hit = cache[blobId];
  const title =
    (blob.filename ?? '').replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').trim() || '文档阅读';
  if (hit && hit.fingerprint === fingerprint) {
    const age = Date.now() - hit.cached_at;
    if (hit.result.ok || age <= FAILURE_CACHE_TTL_MS) {
      return {
        parsed: hit.result,
        data,
        mimeType,
        fingerprint,
        fromCache: true,
        title,
      };
    }
  }
  const parsed = await parseDocument({
    data,
    filename: blob.filename,
    mime_type: mimeType,
  });
  await writeParseCache(repo, cache, blobId, { result: parsed, cached_at: Date.now(), fingerprint });
  return {
    parsed,
    data,
    mimeType,
    fingerprint,
    fromCache: false,
    title,
  };
}

// ---- PDF preview cache (temporary files, ≤24h) ------------------------------

function previewCacheDir(): string {
  return path.join(os.tmpdir(), 'shiguang-doc-preview');
}

function previewCachePath(blobId: string, fingerprint: string): string {
  const key = crypto.createHash('sha256').update(`${blobId}:${fingerprint}`).digest('hex');
  return path.join(previewCacheDir(), `${key}.pdf`);
}

async function readPdfPreviewCache(filePath: string): Promise<Buffer | null> {
  try {
    const stat = await fs.stat(filePath);
    if (Date.now() - stat.mtimeMs > DOC_PREVIEW_TTL_MS) {
      await fs.rm(filePath, { force: true }).catch(() => undefined);
      return null;
    }
    return await fs.readFile(filePath);
  } catch {
    return null;
  }
}

async function sweepExpiredPdfPreviews(dir: string): Promise<void> {
  try {
    const entries = await fs.readdir(dir);
    for (const name of entries.slice(0, 200)) {
      const full = path.join(dir, name);
      const stat = await fs.stat(full).catch(() => null);
      if (stat && Date.now() - stat.mtimeMs > DOC_PREVIEW_TTL_MS) {
        await fs.rm(full, { force: true }).catch(() => undefined);
      }
    }
  } catch {
    // 首次目录不存在：忽略
  }
}

async function getOrCreatePdfPreview(
  blobId: string,
  fingerprint: string,
  input: { data: Buffer; filename?: string; mime_type?: string }
): Promise<Buffer | null> {
  const target = previewCachePath(blobId, fingerprint);
  const cached = await readPdfPreviewCache(target);
  if (cached) return cached;
  const converted = await convertToPdfPreview(input);
  if (!converted.ok) return null;
  await fs.mkdir(previewCacheDir(), { recursive: true });
  await fs.writeFile(target, converted.data);
  void sweepExpiredPdfPreviews(previewCacheDir());
  return converted.data;
}

function sendHtmlPreview(res: Response, title: string, textMarkdown: string): void {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(renderDocumentHtml(title, textMarkdown));
}

function sendPreviewUnavailable(
  res: Response,
  reason: string,
  message: string,
  parsedPreview?: string
): void {
  res.status(200).json({
    ok: false,
    reason,
    message,
    ...(parsedPreview ? { parsed_preview: parsedPreview } : {}),
  });
}

export function mountDocRoutes(app: Express, options: DocRouteOptions): void {
  const getRepo = () => options.getRepository?.() ?? null;

  app.post('/api/doc/parse', async (req: Request, res: Response) => {
    const blobId = req.body?.blob_id;
    if (typeof blobId !== 'string' || !blobId.trim()) {
      options.sendApiError(res, 400, '请提供合法的 blob_id。', 'invalid_request', {
        details: { reason: 'empty_blob_id' },
      });
      return;
    }
    const repo = getRepo();
    if (!repo) {
      options.sendApiError(res, 502, '本地仓储不可用。', 'internal_error');
      return;
    }
    const blob = await repo.getBlob(blobId.trim());
    if (!blob) {
      options.sendApiError(res, 404, '附件不存在。', 'not_found');
      return;
    }
    if (blob.local_state === 'purged') {
      res.json({ ok: false, reason: 'invalid_blob', message: '附件原件已被清理，无法解析。' });
      return;
    }
    if (blob.size_bytes > DOC_MAX_BYTES) {
      res.json({ ok: false, reason: 'too_large', message: `文件超过 ${DOC_MAX_BYTES / (1024 * 1024)}MB 上限。` });
      return;
    }
    const resolved = await resolveParsedBlob(repo, blobId.trim(), blob);
    if (!resolved) {
      res.json({ ok: false, reason: 'invalid_blob', message: '附件 data_url 无效，无法解码。' });
      return;
    }
    res.json({ ...resolved.parsed, ...(resolved.fromCache ? { cached: true } : {}) });
  });

  app.get('/api/doc/preview/:blob_id', async (req: Request, res: Response) => {
    const blobId = String(req.params.blob_id || '').trim();
    if (!blobId) {
      options.sendApiError(res, 400, '请提供合法的 blob_id。', 'invalid_request', {
        details: { reason: 'empty_blob_id' },
      });
      return;
    }
    const repo = getRepo();
    if (!repo) {
      options.sendApiError(res, 502, '本地仓储不可用。', 'internal_error');
      return;
    }
    const blob = await repo.getBlob(blobId);
    if (!blob) {
      options.sendApiError(res, 404, '附件不存在。', 'not_found');
      return;
    }
    const resolved = await resolveParsedBlob(repo, blobId, blob);
    if (!resolved) {
      sendPreviewUnavailable(res, 'invalid_blob', '附件原件无效，无法预览。');
      return;
    }

    const parsedHtml = resolved.parsed.ok ? renderDocumentHtml(resolved.title, resolved.parsed.text_markdown) : undefined;
    const forceHtml = req.query.format === 'html';
    const forcePdf = req.query.format === 'pdf';

    const sendInlinePdf = (pdf: Buffer): void => {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'inline; filename="preview.pdf"');
      res.setHeader('Content-Length', String(pdf.length));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(pdf);
    };

    // 主路径 1：文件本身就是 PDF → 零转换直接 inline 返回（浏览器原生 PDF 阅读器）。
    if (isPdfBlob(blob) && !forceHtml) {
      sendInlinePdf(resolved.data);
      return;
    }

    // 可选增强：Office→PDF 仅在显式配置 SHIGUANG_SOFFICE_CMD 或 format=pdf 时尝试；
    // 失败静默降级到 HTML 阅读版，不报错。
    const tryOfficePdf =
      isOfficeBlob(blob) && !forceHtml && (forcePdf || Boolean(process.env.SHIGUANG_SOFFICE_CMD));
    if (tryOfficePdf) {
      const pdf = await getOrCreatePdfPreview(blobId, resolved.fingerprint, {
        data: resolved.data,
        filename: blob.filename,
        mime_type: blob.mime_type || resolved.mimeType,
      });
      if (pdf) {
        sendInlinePdf(pdf);
        return;
      }
    }

    // 主路径 2：非 PDF / 无 PDF 预览器但有解析正文 → 安全转义的 HTML 阅读版。
    if (parsedHtml && resolved.parsed.ok) {
      if (forcePdf) {
        sendPreviewUnavailable(
          res,
          'preview_unavailable',
          '本机未配置 LibreOffice，无法生成 PDF 预览；已返回 HTML 阅读版。',
          parsedHtml
        );
        return;
      }
      sendHtmlPreview(res, resolved.title, resolved.parsed.text_markdown);
      return;
    }
    sendPreviewUnavailable(
      res,
      'preview_unavailable',
      resolved.parsed.ok ? '没有可预览的正文。' : (resolved.parsed.message || '该文件不支持在线预览。')
    );
  });
}
