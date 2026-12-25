/**
 * `POST /api/clip/capture` —— 剪藏服务端抓取端点（ADR-010）。
 *
 * 请求：`{ url: string, save_archive?: boolean }`
 * 响应（成功）：
 * ```json
 * {
 *   "ok": true, "url": "...", "final_url": "...",
 *   "title": "...", "site_name": "...", "author": null, "published_time": null,
 *   "content_markdown": "# ...", "content_chars": 1234,
 *   "strategy": "semantic", "content_extracted": true,
 *   "html_blob_id": "blob:sha256:..." | null,
 *   "fetched_at": "ISO 8601"
 * }
 * ```
 * 失败：`{ ok: false, url, reason, message, status? }`（HTTP 仍返回 200，
 * 业务失败由前端降级为「仅链接」提示——网络失败不该打断剪藏创建流程；
 * 入参非法 / SSRF 拦截则走 400 `invalid_request`）。
 *
 * 原始 HTML 存档（SingleFile 思路轻量版）：`save_archive` 为 true 且抓取
 * 成功时，把截断后的 HTML 作为 Blob（`text/html`）写入 repository，
 * `html_blob_id` 回传——正文提取失败时原文仍可追溯。
 */

import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import { captureClipContent, CAPTURE_MAX_BYTES } from './capture';
import type { ServerRepository } from '../repo/engine';

const CLIP_HTML_MAX_BYTES = CAPTURE_MAX_BYTES;

export interface ClipCaptureRouteOptions {
  /** 仓储 getter（懒初始化，与 /api/repo 同一实例）。 */
  getRepository?: () => ServerRepository | null;
}

/** `blob:sha256:<hex>`：与服务端其余 blob id 规则一致。 */
function sha256BlobId(text: string): string {
  return `blob:sha256:${crypto.createHash('sha256').update(text, 'utf8').digest('hex')}`;
}

function slugifyTitle(title: string): string {
  const slug = title
    .trim()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'clip';
}

/** HTML 文本 → data URL（与 BlobRecord.data_url 契约一致）。 */
function htmlDataUrl(html: string): string {
  return `data:text/html;charset=utf-8;base64,${Buffer.from(html, 'utf8').toString('base64')}`;
}

export function mountClipCaptureRoutes(app: Express, options: ClipCaptureRouteOptions = {}): void {
  app.post('/api/clip/capture', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    const saveArchive = req.body?.save_archive !== false;
    if (!rawUrl.trim()) {
      res.status(400).json({
        error: '请提供要抓取的 URL。',
        code: 'invalid_request',
        details: { reason: 'empty_url' },
      });
      return;
    }

    const result = await captureClipContent(rawUrl);

    // SSRF / 协议拒绝属于「请求本身不合法」→ 400；网络类失败是业务结果，
    // 保持 200 + ok:false 让前端降级（不阻断剪藏创建）。
    if (!result.ok) {
      const badRequestReasons = new Set([
        'empty_url', 'malformed_url', 'protocol_not_allowed', 'missing_host',
        'loopback_host', 'private_address', 'cloud_metadata',
      ]);
      if (badRequestReasons.has(result.reason)) {
        res.status(400).json({
          error: result.message,
          code: 'invalid_request',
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

    // 原始 HTML Blob 存档（可选增强，失败不阻断响应）。
    let htmlBlobId: string | null = null;
    const repository = options.getRepository?.() ?? null;
    if (saveArchive && repository) {
      try {
        const capped = result.rawHtml.slice(0, CLIP_HTML_MAX_BYTES);
        const blobId = sha256BlobId(capped);
        await repository.putBlob({
          blob_id: blobId,
          mime_type: 'text/html',
          size_bytes: Buffer.byteLength(capped, 'utf8'),
          filename: `${slugifyTitle(result.title || 'clip')}.html`,
          data_url: htmlDataUrl(capped),
          local_state: 'present',
          created_at: result.fetchedAt,
        });
        htmlBlobId = blobId;
      } catch (err) {
        console.error(
          JSON.stringify({
            route: '/api/clip/capture',
            error: err instanceof Error ? err.message : String(err),
            detail: 'html archive blob write failed (non-fatal)',
          })
        );
      }
    }

    res.json({
      ok: true,
      url: result.url,
      final_url: result.finalUrl,
      title: result.title,
      site_name: result.siteName,
      author: result.author,
      published_time: result.publishedTime,
      description: result.description,
      content_markdown: result.contentMarkdown,
      content_chars: result.contentChars,
      strategy: result.strategy,
      content_extracted: result.contentExtracted,
      html_blob_id: htmlBlobId,
      fetched_at: result.fetchedAt,
    });
  });
}
