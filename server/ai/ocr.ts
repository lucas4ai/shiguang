/**
 * SiliconFlow PaddleOCR-VL proxy (owner requirement 7).
 *
 * Wire format (verified against the live endpoint 2026-12-29):
 *   POST {base_url}/chat/completions
 *   { model: 'PaddlePaddle/PaddleOCR-VL-1.5',
 *     messages: [{ role: 'user', content: [
 *       { type: 'text', text: '<instruction>' },
 *       { type: 'image_url', image_url: { url: 'data:image/png;base64,...' } } ] }] }
 * → `choices[0].message.content` carries the recognised text (Markdown / plain).
 *
 * The API key stays server-side (`SILICONFLOW_API_KEY`); the browser only ever
 * sends an image (multipart) or a stored `blob_id`, and receives normalised
 * text plus actionable error hints.
 */
import type { OcrEngineConfig } from './config';
import { truncate } from './net';

const IMAGE_MIME_RE = /^image\/(png|jpeg|jpg|webp|gif|bmp)$/i;

/** Instruction sent alongside the image; the model answers with text only. */
export const OCR_PROMPT =
  '请识别图片中的全部文字，按阅读顺序输出纯文本或 Markdown，不要添加解释。';

export type OcrFailureReason =
  | 'not_configured'
  | 'invalid_request'
  | 'payload_too_large'
  | 'auth_failed'
  | 'quota_exceeded'
  | 'model_unavailable'
  | 'upstream_timeout'
  | 'network_error'
  | 'upstream_error';

export interface OcrSuccess {
  ok: true;
  text: string;
  chars: number;
  truncated: boolean;
  provider: string;
  model: string;
  latency_ms: number;
}

export interface OcrFailure {
  ok: false;
  reason: OcrFailureReason;
  message: string;
  /** Actionable next step for the UI (key / quota / network / model name). */
  hint: string;
}

export type OcrResult = OcrSuccess | OcrFailure;

export function isImageMime(mimeType: string | undefined | null): boolean {
  return IMAGE_MIME_RE.test(String(mimeType ?? '').trim());
}

/** Decodes a base64 `data:` URL into bytes + mime type; null when malformed. */
export function decodeDataUrl(dataUrl: string): { data: Buffer; mimeType: string } | null {
  const match = /^data:([^;,]*)(?:;[^,]*)?;base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl ?? '');
  if (!match) return null;
  const base64 = match[2]!.replace(/\s+/g, '');
  if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
  let data: Buffer;
  try {
    data = Buffer.from(base64, 'base64');
  } catch {
    return null;
  }
  if (data.length === 0) return null;
  return { data, mimeType: match[1] || 'application/octet-stream' };
}

/** Pulls the assistant text out of an OpenAI-compatible chat completion body. */
export function extractOcrText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return '';
  const message = (choices[0] as { message?: { content?: unknown } }).message?.content;
  if (typeof message === 'string') return message;
  if (Array.isArray(message)) {
    return message
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text;
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

function failure(reason: OcrFailureReason, message: string, hint: string): OcrFailure {
  return { ok: false, reason, message, hint };
}

/** Validates the input before any network call; returns a failure or null. */
export function validateOcrInput(
  config: OcrEngineConfig,
  input: { data: Buffer; mimeType: string }
): OcrFailure | null {
  if (!config.enabled || !config.base_url || !config.model) {
    return failure(
      'not_configured',
      'OCR 服务尚未配置：需要服务端设置 SILICONFLOW_API_KEY。',
      '在服务端本地环境文件（.env）填写 SILICONFLOW_API_KEY 后重启服务。'
    );
  }
  if (!isImageMime(input.mimeType)) {
    return failure(
      'invalid_request',
      `不支持的图片格式：${input.mimeType || '未知'}。`,
      '支持 PNG / JPEG / WEBP / GIF / BMP。'
    );
  }
  if (!input.data || input.data.length === 0) {
    return failure('invalid_request', '图片内容为空。', '请重新选择或粘贴一张有效图片。');
  }
  if (input.data.length > config.max_bytes) {
    const limitMb = (config.max_bytes / 1024 / 1024).toFixed(1);
    return failure(
      'payload_too_large',
      `图片超过 ${limitMb}MB 上限（当前 ${(input.data.length / 1024 / 1024).toFixed(1)}MB）。`,
      '压缩图片或裁剪后再试；也可调大 SILICONFLOW_OCR_MAX_BYTES。'
    );
  }
  return null;
}

/**
 * Calls SiliconFlow PaddleOCR-VL for one image and returns normalised text.
 * Never throws: every failure is a typed `OcrFailure` with an actionable hint.
 */
export async function runOcrEngine(
  config: OcrEngineConfig,
  input: { data: Buffer; mimeType: string }
): Promise<OcrResult> {
  const invalid = validateOcrInput(config, input);
  if (invalid) return invalid;

  const started = Date.now();
  const dataUrl = `data:${input.mimeType.toLowerCase()};base64,${input.data.toString('base64')}`;

  let upstream: Response;
  try {
    upstream = await fetch(`${config.base_url}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.api_key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: config.model,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: OCR_PROMPT },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(config.timeout_ms),
    });
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    const timeout =
      err instanceof Error &&
      (err.name === 'TimeoutError' || /timeout|timed out|aborted/i.test(err.message));
    return timeout
      ? failure(
          'upstream_timeout',
          `OCR 请求超时（${Math.round(config.timeout_ms / 1000)}s），请稍后重试。`,
          '首次调用可能冷启动较慢；可稍后重试，或调大 SILICONFLOW_OCR_TIMEOUT_MS。'
        )
      : failure(
          'network_error',
          `无法连接 OCR 服务：${truncate(raw, 200)}`,
          '检查服务器到 api.siliconflow.cn 的网络 / 代理后重试。'
        );
  }

  if (!upstream.ok) {
    const body = await upstream.text().catch(() => '');
    const snippet = truncate(body, 320);
    if (upstream.status === 401 || upstream.status === 403) {
      return failure(
        'auth_failed',
        'OCR 密钥无效或无权限。',
        '核对服务端 SILICONFLOW_API_KEY 是否有效 / 是否有多余引号后重启服务。'
      );
    }
    if (upstream.status === 429) {
      return failure(
        'quota_exceeded',
        'OCR 服务限流或额度不足。',
        '稍等片刻再试；或在 SiliconFlow 控制台检查账户额度 / 免费模型配额。'
      );
    }
    if (/model.*(not\s*found|not\s*exist|invalid|unavailable)|model_not_found/i.test(body)) {
      return failure(
        'model_unavailable',
        `OCR 模型不可用：${snippet || config.model}`,
        '核对 SILICONFLOW_OCR_MODEL 是否与 SiliconFlow 模型列表一致（默认 PaddlePaddle/PaddleOCR-VL-1.5）。'
      );
    }
    return failure(
      'upstream_error',
      `OCR 服务返回 HTTP ${upstream.status}${snippet ? `：${snippet}` : ''}`,
      '稍后重试；若持续失败，在设置页「外部服务」检测 OCR 服务的连通性与模型可用性。'
    );
  }

  const payload = (await upstream.json().catch(() => null)) as unknown;
  const rawText = extractOcrText(payload).trim();
  if (!rawText) {
    return failure(
      'upstream_error',
      'OCR 服务未返回文本内容（图片可能不含文字）。',
      '换一张更清晰、含文字且文字方向正常的图片再试。'
    );
  }

  const truncated = rawText.length > config.max_chars;
  const text = truncated ? rawText.slice(0, config.max_chars) : rawText;
  return {
    ok: true,
    text,
    chars: text.length,
    truncated,
    provider: config.label,
    model: config.model,
    latency_ms: Date.now() - started,
  };
}
