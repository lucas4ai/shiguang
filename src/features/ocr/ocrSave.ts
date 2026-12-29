/**
 * OCR → 视觉对象落地（需求 7 的功能闭环最后一环）。
 *
 * 纯函数 `deriveOcrTitle` / `buildOcrMediaObject` 便于单测；`saveOcrAsMediaObject`
 * 负责把原始图片写进 Blob 仓储并把确认后的 OCR 文本写进 `payload.ocr_text`，
 * 走与手工新建视觉对象完全相同的 `@shiguang/core` 字段默认值。
 */
import {
  SPEC_URNS,
  getSpec,
  tickHLC,
  type BlobRecord,
  type ShiguangObject,
} from '@shiguang/core';
import { repository } from '../../adapters/repository';
import { fileToBlobRecord, randomId } from '../../utils/crypto';
import { applySpecCreationDefaults } from '../../utils/objectDefaults';

export interface OcrMediaInput {
  /** Confirmed (possibly edited) OCR text. */
  text: string;
  /** Attachment holding the recognised image. */
  blobId: string;
  /** `photo` | `receipt` | `whiteboard` | `document` (media_kind enum). */
  mediaKind: string;
  /** HLC node id (syncSettings.device_id or a stable fallback). */
  deviceId: string;
  now?: string;
  objectId?: string;
  /** Previous HLC for the same node; null starts a fresh clock. */
  lastHlc?: string | null;
}

/**
 * Title derived from OCR text: first non-empty line, trimmed of Markdown
 * markers and capped at 40 chars; falls back to a stable label.
 */
export function deriveOcrTitle(text: string, fallback = '图片文字识别'): string {
  const lines = (text ?? '').split(/\r?\n/);
  for (const raw of lines) {
    const cleaned = raw
      .replace(/^[\s#>*-]+/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) continue;
    return cleaned.length > 40 ? `${cleaned.slice(0, 40)}…` : cleaned;
  }
  return fallback;
}

export function buildOcrMediaObject(input: OcrMediaInput): ShiguangObject {
  const now = input.now ?? new Date().toISOString();
  const objectId = input.objectId ?? randomId('obj');
  const payload = applySpecCreationDefaults(SPEC_URNS.MEDIA, {
    title: deriveOcrTitle(input.text),
    media_kind: input.mediaKind || 'photo',
    caption: '',
    ocr_text: input.text,
    media_refs: [input.blobId],
    timestamps: [],
  });
  return {
    object_id: objectId,
    spec_urn: SPEC_URNS.MEDIA,
    schema_version: getSpec(SPEC_URNS.MEDIA)?.schema_version ?? '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: tickHLC(input.lastHlc ?? null, input.deviceId || 'browser'),
    created_at: now,
    updated_at: now,
  };
}

/**
 * Persists the source image as a content-addressed blob and creates a media
 * object carrying the confirmed OCR text. Triggers the server search/semantic
 * index automatically because it goes through `repository.putObject`.
 */
export async function saveOcrAsMediaObject(
  image: File | Blob,
  input: Omit<OcrMediaInput, 'blobId'>
): Promise<ShiguangObject> {
  const asFile =
    image instanceof File ? image : new File([image], 'ocr-image.png', { type: image.type || 'image/png' });
  const record = (await fileToBlobRecord(asFile)) as unknown as BlobRecord;
  await repository.putBlob(record);
  const obj = buildOcrMediaObject({ ...input, blobId: record.blob_id });
  await repository.putObject(obj);
  return obj;
}
