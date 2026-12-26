/**
 * Google-Photos-style square thumbnail tile with hover title/kind overlay.
 * Image blobs are the hero; objects without an image fall back to a quiet
 * media-kind icon placeholder. Click opens the object detail page.
 */
import React, { useState } from 'react';import {
  AudioLines,
  Check,
  FileText,
  Image as ImageIcon,
  Presentation,
  ReceiptText,
  Video,
} from 'lucide-react';
import type { BlobRecord, ShiguangObject } from '@shiguang/core';
import { formatMediaDuration, durationSecondsOf, mediaKindOf, capturedAtOf } from '../../features/media/mediaUtils';
import { formatShortTime, getObjectTitle } from '../../utils/format';

export interface MediaTileProps {
  obj: ShiguangObject;
  blobsById: Record<string, BlobRecord>;
  onSelect: (obj: ShiguangObject) => void;
  /** Extra class for grid gap contexts. */
  className?: string;
}

const KIND_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  whiteboard: Presentation,
  receipt: ReceiptText,
  photo: ImageIcon,
  audio: AudioLines,
  video: Video,
  document: FileText,
};

export function MediaTile({ obj, blobsById, onSelect, className = '' }: MediaTileProps) {
  const [failed, setFailed] = useState(false);
  const kind = mediaKindOf(obj);
  const title = getObjectTitle(obj);
  const refs = Array.isArray(obj.payload?.media_refs) ? (obj.payload?.media_refs as string[]) : [];
  const imageRef = refs.find((ref) => {
    const blob = blobsById[ref];
    return blob?.data_url && blob.mime_type.startsWith('image/');
  });
  const imageBlob = imageRef ? blobsById[imageRef] : undefined;
  const showImage = Boolean(imageBlob?.data_url) && !failed;
  const duration = durationSecondsOf(obj);
  const reviewed = typeof obj.payload?.reviewed_at === 'string' && obj.payload?.reviewed_at;

  const capturedLabel = formatShortTime(capturedAtOf(obj).capturedAt);

  const open = () => onSelect(obj);

  return (
    <button
      type="button"
      data-object-row={obj.object_id}
      onClick={open}
      aria-label={`查看${title}`}
      className={`group relative block w-full overflow-hidden rounded-lg bg-surface-muted text-left transition-[border-color] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] border border-line focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 hover:z-10 hover:border-accent/60 ${className}`}
    >
      {/* Square aspect via padding trick keeps cells equal height in the grid. */}
      <span className="block aspect-square w-full">
        {showImage && imageBlob?.data_url ? (
          <img
            src={imageBlob.data_url}
            alt={title}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setFailed(true)}
            className="h-full w-full object-cover transition-transform duration-340 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.03] motion-reduce:transition-none"
          />
        ) : (
          <span className="flex h-full w-full flex-col items-center justify-center gap-2 text-ink-muted">
            <MediaKindGlyph kind={kind} className="w-7 h-7 sm:w-8 sm:h-8" />
            <span className="max-w-[80%] truncate text-[11px] leading-4 px-2">{title}</span>
          </span>
        )}
      </span>

      {/* Hover overlay: quiet dark gradient with title + kind. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 hidden translate-y-1 flex-col gap-0.5 bg-gradient-to-t from-black/70 via-black/40 to-transparent px-2.5 pb-2 pt-6 opacity-0 transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100 sm:flex motion-reduce:transition-none"
      >
        <span className="truncate text-[12px] font-medium text-white">{title}</span>
        <span className="flex items-center gap-1.5 text-[10px] text-white/75">
          <span>{kind}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{capturedLabel}</span>
        </span>
      </span>

      {/* Small-screen always-visible label row. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-black/55 px-2 py-1 text-[10px] text-white sm:hidden"
      >
        <span className="truncate">{title}</span>
        <span className="shrink-0 tabular-nums">{capturedLabel}</span>
      </span>

      {/* Duration chip for audio/video. */}
      {duration !== null && (
        <span className="pointer-events-none absolute right-1.5 top-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white tabular-nums">
          {formatMediaDuration(duration)}
        </span>
      )}

      {/* Reviewed check dot. */}
      {reviewed && (
        <span
          aria-hidden="true"
          title="已回看"
          className="pointer-events-none absolute left-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-status-success text-white"
        >
          <Check className="h-2.5 w-2.5 stroke-[3]" />
        </span>
      )}
    </button>
  );
}

/** Placeholder glyph when no image blob is attached. */
export function MediaKindGlyph({
  kind,
  className = '',
}: {
  kind: string;
  className?: string;
}) {
  const Icon = KIND_ICON[kind] ?? ImageIcon;
  return <Icon className={className} aria-hidden="true" />;
}
