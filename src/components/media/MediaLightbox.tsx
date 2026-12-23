/**
 * Lightroom-style full-screen media viewer for the media detail page:
 * aspect-preserving large image, click-to-zoom overlay, Esc to close,
 * keyboard prev/next between the object's image refs.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, X } from 'lucide-react';
import type { BlobRecord } from '@shiguang/core';

export interface MediaLightboxProps {
  /** Ordered image blob ids from the object's media_refs. */
  imageRefs: string[];
  blobsById: Record<string, BlobRecord>;
  /** Starting index when opened. */
  initialIndex?: number;
  onClose: () => void;
}

export function MediaLightbox({ imageRefs, blobsById, initialIndex = 0, onClose }: MediaLightboxProps) {
  const [index, setIndex] = useState(() => Math.min(Math.max(0, initialIndex), Math.max(0, imageRefs.length - 1)));
  const [zoomed, setZoomed] = useState(false);
  const prevButtonRef = useRef<HTMLButtonElement | null>(null);

  const images = useMemo(
    () =>
      imageRefs
        .map((ref) => blobsById[ref])
        .filter((blob): blob is BlobRecord => Boolean(blob?.data_url && blob.mime_type.startsWith('image/'))),
    [imageRefs, blobsById]
  );

  const active = images[index] ?? null;

  const goNext = useCallback(() => {
    if (images.length < 2) return;
    setIndex((cur) => (cur + 1) % images.length);
  }, [images.length]);

  const goPrev = useCallback(() => {
    if (images.length < 2) return;
    setIndex((cur) => (cur - 1 + images.length) % images.length);
  }, [images.length]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        goNext();
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goPrev();
        return;
      }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        setZoomed((z) => !z);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev, onClose]);

  // Focus the prev button on mount so keyboard users land inside the dialog.
  useEffect(() => {
    prevButtonRef.current?.focus();
  }, []);

  if (!active?.data_url) return null;

  const filename = active.filename || '未命名图片';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`大图查看：${filename}`}
      className="fixed inset-0 z-50 flex flex-col bg-black/90 backdrop-blur-sm"
    >
      {/* Top bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 shrink-0">
        <span className="truncate text-xs font-medium text-white/90 tabular-nums">
          {filename}
          {images.length > 1 ? `（${index + 1}/${images.length}）` : ''}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label={zoomed ? '恢复等比显示' : '放大查看原图'}
            title={zoomed ? '恢复等比显示（Enter）' : '放大查看原图（Enter）'}
            onClick={() => setZoomed((z) => !z)}
            className="rounded-md p-2 text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          >
            {zoomed ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            aria-label="关闭大图（Esc）"
            title="关闭（Esc）"
            onClick={onClose}
            className="rounded-md p-2 text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Stage */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto">
        {images.length > 1 && (
          <button
            ref={prevButtonRef}
            type="button"
            aria-label="上一张（←）"
            onClick={goPrev}
            className="absolute left-2 z-10 rounded-full bg-black/50 p-2.5 text-white/85 transition-colors hover:bg-black/70 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}
        <img
          src={active.data_url}
          alt={filename}
          referrerPolicy="no-referrer"
          onClick={() => setZoomed((z) => !z)}
          className={
            zoomed
              ? 'block max-w-none cursor-zoom-out select-none'
              : 'block max-h-full max-w-full cursor-zoom-in select-none object-contain motion-reduce:transform-none'
          }
          style={zoomed ? { width: 'min(200vw, 2400px)', height: 'auto' } : undefined}
        />
        {images.length > 1 && (
          <button
            type="button"
            aria-label="下一张（→）"
            onClick={goNext}
            className="absolute right-2 z-10 rounded-full bg-black/50 p-2.5 text-white/85 transition-colors hover:bg-black/70 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Filmstrip for multi-image objects */}
      {images.length > 1 && (
        <div className="flex items-center justify-center gap-2 overflow-x-auto px-4 py-3 shrink-0">
          {images.map((blob, i) => (
            <button
              key={blob.blob_id}
              type="button"
              aria-label={`查看第 ${i + 1} 张：${blob.filename || '未命名'}`}
              aria-current={i === index}
              onClick={() => setIndex(i)}
              className={`h-12 w-12 shrink-0 overflow-hidden rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                i === index ? 'border-white/80' : 'border-transparent opacity-60 hover:opacity-100'
              }`}
            >
              <img
                src={blob.data_url}
                alt=""
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
