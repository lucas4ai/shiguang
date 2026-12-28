/**
 * Media object detail page: large image hero with lightbox, quiet caption /
 * OCR side panels, timestamp MetaChips, and a 标记已回看 action that writes
 * `payload.reviewed_at` through the shared patchObject pipeline.
 */
import { useMemo, useState } from 'react';
import {
  Calendar,
  Camera,
  Clock,
  Image as ImageIcon,
  MapPin,
  Maximize2,
  Play,
  Check,
} from 'lucide-react';
import type { BlobRecord, ShiguangObject } from '@shiguang/core';
import { MetaChip, StatusBadge, TagRow } from '../shared';
import { DocPreviewModal } from '../shared/DocPreviewModal';
import { isParseableDoc } from '../../services/docParseClient';
import { MediaLightbox } from './MediaLightbox';
import { MediaKindGlyph } from './MediaTile';
import {
  capturedAtOf,
  durationSecondsOf,
  formatMediaDuration,
  locationOf,
  mediaKindLabelOf,
  mediaKindOf,
  mediaRefsOf,
  reviewedAtOf,
} from '../../features/media/mediaUtils';
import { formatFullTime, formatShortTime, getObjectTitle } from '../../utils/format';
import { DESIGN_TYPE_SCALE, RADIUS, BORDER } from '../../design/designTokens';

export interface MediaDetailProps {
  obj: ShiguangObject;
  blobsById: Record<string, BlobRecord>;
  /** Writes payload.reviewed_at (or null) via the human OpLog pipeline. */
  onMarkReviewed: (obj: ShiguangObject, reviewedAt: string | null) => void | Promise<void>;
  className?: string;
}

export function MediaDetail({ obj, blobsById, onMarkReviewed, className = '' }: MediaDetailProps) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [previewBlob, setPreviewBlob] = useState<BlobRecord | null>(null);

  const kind = mediaKindOf(obj);
  const kindLabel = mediaKindLabelOf(kind);
  const title = getObjectTitle(obj);
  const caption = typeof obj.payload?.caption === 'string' ? obj.payload.caption.trim() : '';
  const ocrText = typeof obj.payload?.ocr_text === 'string' ? obj.payload.ocr_text.trim() : '';
  const refs = mediaRefsOf(obj);
  const imageRefs = refs.filter((ref) => {
    const blob = blobsById[ref];
    return Boolean(blob?.data_url && blob.mime_type.startsWith('image/'));
  });
  const audioRefs = refs.filter((ref) => blobsById[ref]?.data_url?.startsWith('data:audio') || blobsById[ref]?.mime_type.startsWith('audio/'));
  const videoRefs = refs.filter((ref) => blobsById[ref]?.mime_type.startsWith('video/'));
  const captured = capturedAtOf(obj);
  const reviewedAt = reviewedAtOf(obj);
  const location = locationOf(obj);
  const duration = durationSecondsOf(obj);

  const heroImage = useMemo(() => {
    const ref = imageRefs[0];
    return ref ? blobsById[ref] : undefined;
  }, [imageRefs, blobsById]);

  return (
    <div className={`space-y-5 ${className}`}>
      {/* Hero: large image with click-to-zoom. */}
      <div className="relative overflow-hidden rounded-xl border border-line bg-surface-muted">
        {heroImage?.data_url ? (
          <button
            type="button"
            onClick={() => setLightboxIndex(0)}
            aria-label="放大查看大图"
            title="放大查看（Esc 关闭）"
            className="group relative block w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <img
              src={heroImage.data_url}
              alt={heroImage.filename || title}
              referrerPolicy="no-referrer"
              className="max-h-[min(62vh,560px)] w-full object-contain bg-surface-muted"
            />
            <span
              aria-hidden="true"
              className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-md bg-black/55 px-2.5 py-1.5 text-meta font-medium text-white opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              点击放大
            </span>
          </button>
        ) : (
          <div className="flex min-h-[220px] flex-col items-center justify-center gap-3 py-14 text-ink-muted">
            <MediaKindGlyph kind={kind} className="w-10 h-10" />
            <p className="text-meta">{audioRefs.length + videoRefs.length > 0 ? '音视频内容' : '该对象暂无可显示的图片附件'}</p>
          </div>
        )}
        {imageRefs.length > 1 && (
          <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1">
            {imageRefs.slice(0, 8).map((ref, i) => (
              <button
                key={ref}
                type="button"
                aria-label={`查看第 ${i + 1} 张图片`}
                onClick={() => setLightboxIndex(i)}
                className={`h-1.5 w-1.5 rounded-full transition-colors ${
                  i === 0 ? 'bg-white' : 'bg-white/40 hover:bg-white/70'
                }`}
              />
            ))}
            {imageRefs.length > 8 && (
              <span className="text-meta text-white/70 tabular-nums">+{imageRefs.length - 8}</span>
            )}
          </div>
        )}
      </div>

      {/* Audio / video inline playback for non-image kinds. */}
      {(audioRefs.length > 0 || videoRefs.length > 0) && (
        <div className={`space-y-2 ${RADIUS.panel} ${BORDER.hairline} bg-surface p-3.5`}>
          {audioRefs.map((ref) => {
            const blob = blobsById[ref];
            return blob?.data_url ? (
              <audio key={ref} controls src={blob.data_url} className="w-full h-9" aria-label={`播放音频 ${blob.filename || ''}`} />
            ) : null;
          })}
          {videoRefs.map((ref) => {
            const blob = blobsById[ref];
            return blob?.data_url ? (
              <video key={ref} controls src={blob.data_url} className="max-h-[420px] w-full rounded-md" aria-label={`播放视频 ${blob.filename || ''}`} />
            ) : null;
          })}
        </div>
      )}

      {/* Title + quiet meta row */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <h2 className={`${DESIGN_TYPE_SCALE.detailTitle} text-ink`}>{title}</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onMarkReviewed(obj, reviewedAt ? null : new Date().toISOString())}
              aria-pressed={Boolean(reviewedAt)}
              title={reviewedAt ? '取消已回看标记' : '标记为已回看'}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-meta font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                reviewedAt
                  ? 'border-status-success/40 bg-status-success/10 text-status-success'
                  : 'border-line bg-surface text-ink-secondary hover:border-accent/50 hover:bg-accent-soft hover:text-accent'
              }`}
            >
              {reviewedAt ? <Check className="w-3.5 h-3.5" /> : <span className="h-1.5 w-1.5 rounded-full bg-status-neutral" aria-hidden="true" />}
              {reviewedAt ? '已回看' : '标记已回看'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <MetaChip label={`媒体类型：${kindLabel}`} title={`媒体类型：${kindLabel}`}>
            <span className="inline-flex items-center gap-1">
              <MediaKindGlyph kind={kind} className="w-3 h-3" />
              {kindLabel}
            </span>
          </MetaChip>
          <MetaChip
            icon={Calendar}
            label={`拍摄时间 ${formatFullTime(captured.capturedAt)}`}
            title={
              captured.explicit
                ? `拍摄时间（payload.captured_at）${formatFullTime(captured.capturedAt)}`
                : `拍摄时间未知，使用创建时间 ${formatFullTime(captured.capturedAt)}`
            }
            tone={captured.explicit ? 'default' : 'muted'}
          >
            {formatShortTime(captured.capturedAt)}
          </MetaChip>
          {duration !== null && (
            <MetaChip icon={Play} label={`时长 ${formatMediaDuration(duration)}`} title={`时长 ${formatMediaDuration(duration)}`} tone="muted">
              {formatMediaDuration(duration)}
            </MetaChip>
          )}
          {location && (
            <MetaChip icon={MapPin} label={`地点 ${location}`} title={`地点 ${location}`} tone="muted">
              <span className="max-w-[140px] truncate">{location}</span>
            </MetaChip>
          )}
          {reviewedAt && (
            <MetaChip icon={Clock} label={`回看于 ${formatFullTime(reviewedAt)}`} title={`回看于 ${formatFullTime(reviewedAt)}`} tone="accent">
              已回看
            </MetaChip>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <StatusBadge
            specUrn={obj.spec_urn}
            status={reviewedAt ? 'reviewed' : 'unreviewed'}
          />
          <span className="text-meta text-ink-muted tabular-nums">
            创建于 {formatFullTime(obj.created_at)} · 更新于 {formatFullTime(obj.updated_at)}
          </span>
        </div>

        {obj.tags.length > 0 && <TagRow tags={obj.tags} ariaLabel="媒体标签" />}
      </div>

      {/* Quiet info panels: caption / OCR */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className={`${RADIUS.card} ${BORDER.hairline} bg-surface p-4 space-y-2`}>
          <h3 className="flex items-center gap-1.5 text-meta font-medium text-ink-secondary">
            <ImageIcon className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            画面描述
          </h3>
          {caption ? (
            <p className={`${DESIGN_TYPE_SCALE.body} whitespace-pre-wrap break-words`}>{caption}</p>
          ) : (
            <p className="text-meta text-ink-muted">暂无描述。</p>
          )}
        </section>
        <section className={`${RADIUS.card} ${BORDER.hairline} bg-surface p-4 space-y-2`}>
          <h3 className="flex items-center gap-1.5 text-meta font-medium text-ink-secondary">
            <Camera className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            OCR / 转写文本
          </h3>
          {ocrText ? (
            <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-surface-muted px-3 py-2.5 font-mono text-meta leading-5 text-ink-secondary">
              {ocrText}
            </pre>
          ) : (
            <p className="text-meta text-ink-muted">暂无识别文本。</p>
          )}
        </section>
      </div>

      {/* Related objects row (same-capture chain) */}
      {refs.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-meta font-medium text-ink-secondary">附件（{refs.length}）</h3>
          <div className="flex flex-wrap gap-2">
            {refs.map((ref) => {
              const blob = blobsById[ref];
              const missing = !blob;
              return (
                <div
                  key={ref}
                  className={`flex items-center gap-2 ${RADIUS.control} ${BORDER.hairline} bg-surface px-2.5 py-1.5 ${missing ? 'opacity-60' : ''}`}
                  title={blob?.filename || ref}
                >
                  {blob?.mime_type.startsWith('image/') && blob.data_url ? (
                    <img src={blob.data_url} alt="" className="h-8 w-8 rounded object-cover" />
                  ) : (
                    <MediaKindGlyph kind={kind} className="w-4 h-4 text-ink-muted" />
                  )}
                  <span className="max-w-[160px] truncate text-meta text-ink-muted">
                    {blob?.filename || '附件缺失'}
                  </span>
                  {blob && isParseableDoc(blob) && (
                    <button
                      type="button"
                      onClick={() => setPreviewBlob(blob)}
                      className="shrink-0 text-meta text-accent hover:underline"
                    >
                      预览
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {previewBlob && (
        <DocPreviewModal blob={previewBlob} onClose={() => setPreviewBlob(null)} />
      )}
      {lightboxIndex !== null && imageRefs.length > 0 && (
        <MediaLightbox
          imageRefs={imageRefs}
          blobsById={blobsById}
          initialIndex={Math.min(lightboxIndex, imageRefs.length - 1)}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </div>
  );
}
