/**
 * Client wrapper for the server OCR proxy (`POST /api/ai/ocr`).
 *
 * Two input shapes, one contract:
 * - fresh image (upload / paste / drop) → multipart `file`;
 * - already stored attachment → JSON `{ blob_id }`.
 *
 * The browser never sees the SiliconFlow key: the server owns it and returns
 * normalised text plus an actionable `hint` on failure.
 */
import { authFetch } from './authToken';

export const OCR_ACCEPTED_MIME = 'image/png,image/jpeg,image/webp,image/gif,image/bmp';
/** Hard cap mirrored from the server (SILICONFLOW_OCR_MAX_BYTES default). */
export const OCR_MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export interface OcrSuccess {
  ok: true;
  text: string;
  chars: number;
  truncated: boolean;
  provider: string;
  model: string;
  latency_ms: number;
}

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

export class OcrError extends Error {
  readonly reason: OcrFailureReason;
  readonly hint: string;

  constructor(message: string, reason: OcrFailureReason, hint: string) {
    super(message);
    this.name = 'OcrError';
    this.reason = reason;
    this.hint = hint;
  }
}

export interface OcrCallOptions {
  fetchImpl?: typeof fetch;
  /** Client-side guard above the server timeout (server default 90s). */
  timeoutMs?: number;
  signal?: AbortSignal;
}

function reasonFromCode(code: unknown): OcrFailureReason {
  const value = typeof code === 'string' ? code : '';
  if (value === 'upstream_timeout') return 'upstream_timeout';
  if (value === 'not_found') return 'invalid_request';
  if (value === 'payload_too_large') return 'payload_too_large';
  if (value === 'invalid_request') return 'invalid_request';
  return 'upstream_error';
}

async function callOcr(
  path: string,
  init: RequestInit,
  options: OcrCallOptions
): Promise<OcrSuccess> {
  const doFetch = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await authFetch(
      path,
      {
        ...init,
        signal: options.signal ?? AbortSignal.timeout(options.timeoutMs ?? 120_000),
      },
      doFetch
    );
  } catch (err) {
    if (err instanceof Error && (err.name === 'TimeoutError' || /aborted|timeout/i.test(err.message))) {
      throw new OcrError(
        'OCR 请求超时，请稍后重试。',
        'upstream_timeout',
        '首次识别可能较慢；稍后再点一次「重试识别」。'
      );
    }
    throw new OcrError(
      '无法连接本机服务，请确认拾光服务正在运行。',
      'network_error',
      '检查服务是否启动、网络是否可达后重试。'
    );
  }

  const data = (await response.json().catch(() => null)) as
    | (Partial<OcrSuccess> & {
        error?: string;
        code?: string;
        details?: { reason?: string; hint?: string };
      })
    | null;

  if (!response.ok || !data || data.ok !== true) {
    const reason =
      (data?.details?.reason as OcrFailureReason | undefined) ?? reasonFromCode(data?.code);
    const hint =
      data?.details?.hint ||
      (reason === 'not_configured'
        ? '在服务端本地环境文件填写 SILICONFLOW_API_KEY 后重启服务。'
        : '可在设置页「外部服务」检测 OCR 服务状态。');
    throw new OcrError(data?.error || `OCR 识别失败（HTTP ${response.status}）。`, reason, hint);
  }

  return {
    ok: true,
    text: typeof data.text === 'string' ? data.text : '',
    chars: typeof data.chars === 'number' ? data.chars : (data.text ?? '').length,
    truncated: data.truncated === true,
    provider: data.provider ?? '',
    model: data.model ?? '',
    latency_ms: typeof data.latency_ms === 'number' ? data.latency_ms : 0,
  };
}

/** Recognises text in a fresh image (upload / paste / drag-drop). */
export async function ocrImageFile(
  file: File | Blob,
  options: OcrCallOptions & { filename?: string } = {}
): Promise<OcrSuccess> {
  const mime = (file.type || '').toLowerCase();
  if (mime && !mime.startsWith('image/')) {
    throw new OcrError('只支持图片文件（PNG / JPEG / WEBP / GIF / BMP）。', 'invalid_request', '换一张图片再试。');
  }
  if (file.size > OCR_MAX_IMAGE_BYTES) {
    throw new OcrError(
      `图片超过 ${(OCR_MAX_IMAGE_BYTES / 1024 / 1024).toFixed(0)}MB 上限。`,
      'payload_too_large',
      '压缩或裁剪图片后再试。'
    );
  }
  const form = new FormData();
  const filename =
    options.filename || (file instanceof File && file.name ? file.name : 'image.png');
  form.append('file', file, filename);
  return callOcr('/api/ai/ocr', { method: 'POST', body: form }, options);
}

/** Recognises text in an attachment that already lives in the server repo. */
export async function ocrStoredBlob(
  blobId: string,
  options: OcrCallOptions = {}
): Promise<OcrSuccess> {
  const id = (blobId ?? '').trim();
  if (!id) {
    throw new OcrError('缺少附件 ID。', 'invalid_request', '重新选择图片后再试。');
  }
  return callOcr(
    '/api/ai/ocr',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ blob_id: id }),
    },
    options
  );
}
