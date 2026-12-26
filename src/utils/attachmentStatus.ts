/**
 * 附件状态机（P0-3）：每个附件一个**可见**状态，失败绝不静默。
 *
 * 断网 / 引擎不支持 / 超限三种降级都必须让用户看见，而不是只让「发送」按钮变灰：
 * - `uploading`：>4MB 走 `/api/repo/blobs/raw` 原始字节通道，带百分比进度；
 * - `uploaded`：字节已在仓储（小文件内联 data_url，提交时随 batch 落库）；
 * - `parsing` / `parsed`：本机 `POST /api/doc/parse`（ADR-016）解析正文；
 * - `parse_failed`：解析失败 → 「未解析正文，AI 仅能读文件名」+ 重试；
 * - `unreadable`：`/api/ai/triage` 的 `unreadable` 字段（P0-4 视觉降级）；
 * - `too_large`：超过 25MB 上限（服务端 `reason:'too_large'`，文案复用 `dropFormats`）。
 *
 * 纯函数 + 零 DOM 依赖，可直接单测。
 */

export type AttachmentStatus =
  | 'uploading'
  | 'uploaded'
  | 'parsing'
  | 'parsed'
  | 'parse_failed'
  | 'unreadable'
  | 'too_large';

export interface AttachmentState {
  status: AttachmentStatus;
  /** 0–100，仅 `uploading` 有意义。 */
  progress?: number;
  /** 具体原因（解析失败原因 / 超限提示）。 */
  message?: string;
}

export type AttachmentStatusMap = ReadonlyMap<string, AttachmentState>;

export type AttachmentTone = 'pending' | 'ok' | 'degraded' | 'failed';

export interface AttachmentStateDescription {
  label: string;
  tone: AttachmentTone;
  /** 是否处于「还没结束」的中间态（用于容器 `aria-busy`）。 */
  pending: boolean;
  /** 是否可以点「重试」（重调 `parseDoc`）。 */
  retryable: boolean;
}

/** 25MB 上限文案（与 `dropFormats.ts` / 服务端 413 口径一致）。 */
export const ATTACHMENT_TOO_LARGE_LABEL = '超过 25MB 上限，未解析正文';

export function withAttachmentState(
  map: AttachmentStatusMap,
  blobId: string,
  state: AttachmentState
): AttachmentStatusMap {
  const next = new Map(map);
  next.set(blobId, state);
  return next;
}

export function withoutAttachmentState(
  map: AttachmentStatusMap,
  blobId: string
): AttachmentStatusMap {
  if (!map.has(blobId)) return map;
  const next = new Map(map);
  next.delete(blobId);
  return next;
}

export function pickAttachmentState(
  map: AttachmentStatusMap,
  blobId: string
): AttachmentState | undefined {
  return map.get(blobId);
}

function clampPercent(value: number | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/** 每个状态的可见文案 + 语气 + 是否可重试；不传状态时返回 null（不占位）。 */
export function describeAttachmentState(
  state?: AttachmentState
): AttachmentStateDescription | null {
  if (!state) return null;
  switch (state.status) {
    case 'uploading': {
      const percent = clampPercent(state.progress);
      return {
        label: typeof percent === 'number' ? `上传中 ${percent}%` : '上传中…',
        tone: 'pending',
        pending: true,
        retryable: false,
      };
    }
    case 'uploaded':
      return { label: '已上传', tone: 'ok', pending: false, retryable: false };
    case 'parsing':
      return { label: '正文解析中…', tone: 'pending', pending: true, retryable: false };
    case 'parsed':
      return { label: '已解析正文', tone: 'ok', pending: false, retryable: false };
    case 'parse_failed':
      return {
        label: '未解析正文，AI 仅能读文件名',
        tone: 'failed',
        pending: false,
        retryable: true,
      };
    case 'unreadable':
      return {
        label: '当前引擎不支持视觉输入',
        tone: 'degraded',
        pending: false,
        retryable: false,
      };
    case 'too_large':
      return {
        label: state.message?.trim() || ATTACHMENT_TOO_LARGE_LABEL,
        tone: 'failed',
        pending: false,
        retryable: false,
      };
    default:
      return null;
  }
}

export interface AttachmentStatusTally {
  total: number;
  ok: number;
  degraded: number;
  failed: number;
  pending: number;
}

export function tallyAttachmentStates(
  states: Iterable<AttachmentState>
): AttachmentStatusTally {
  const tally: AttachmentStatusTally = { total: 0, ok: 0, degraded: 0, failed: 0, pending: 0 };
  for (const state of states) {
    tally.total += 1;
    const described = describeAttachmentState(state);
    if (!described) continue;
    if (described.pending) tally.pending += 1;
    else if (described.tone === 'ok') tally.ok += 1;
    else if (described.tone === 'degraded') tally.degraded += 1;
    else tally.failed += 1;
  }
  return tally;
}

/**
 * 最终汇总一行（屏幕阅读器播报用）：仍有中间态时返回 null（不预先播报），
 * 全部结束后播报「附件：成功 N 个 / 降级 M 个」。
 */
export function buildAttachmentSummaryLine(
  states: Iterable<AttachmentState>
): string | null {
  const tally = tallyAttachmentStates(states);
  if (tally.total === 0 || tally.pending > 0) return null;
  const parts: string[] = [`成功 ${tally.ok} 个`];
  const degraded = tally.degraded + tally.failed;
  if (degraded > 0) parts.push(`降级 ${degraded} 个`);
  return `附件：${parts.join(' / ')}`;
}

/** 由 `/api/doc/parse` 的失败结果映射状态（`reason` 是服务端业务失败原因）。 */
export function stateFromParseFailure(reason: string | undefined, message?: string): AttachmentState {
  if (reason === 'too_large') {
    return { status: 'too_large', message: message?.trim() || ATTACHMENT_TOO_LARGE_LABEL };
  }
  return { status: 'parse_failed', message: message?.trim() || undefined };
}

/** 上传进度换算百分比（服务端可能不回 total）。 */
export function uploadPercent(loaded: number, total: number): number | undefined {
  if (!Number.isFinite(loaded) || !Number.isFinite(total) || total <= 0) return undefined;
  return clampPercent((loaded / total) * 100);
}
