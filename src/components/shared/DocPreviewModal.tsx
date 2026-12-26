/**
 * 文档在线阅读弹层（ADR-016）：零新依赖，直接用浏览器原生 PDF 阅读器
 * （`<iframe src="/api/doc/preview/:blob_id">`）或服务端安全转义的 HTML 阅读版。
 *
 * 工具栏只提供「全屏 / 新窗口 / 下载原件」；不引入 pdfjs，后续若需要文本选择
 * 与批注再考虑 pdfjs-dist。Esc 关闭，固定浮层不改变页面 flex 骨架。
 */
import { useEffect, useRef } from 'react';
import { Download, ExternalLink, Maximize2, X } from 'lucide-react';
import type { BlobRecord } from '@shiguang/core';
import { docPreviewUrl } from '../../services/docParseClient';

export interface DocPreviewModalProps {
  blob: BlobRecord;
  onClose: () => void;
}

export function DocPreviewModal({ blob, onClose }: DocPreviewModalProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const url = docPreviewUrl(blob.blob_id);
  // Prefer inline data_url for small/existing blobs; fall back to the raw
  // blob route (ADR-017 / F-03) when only metadata is present.
  const downloadUrl =
    blob.data_url || `/api/repo/blobs/${encodeURIComponent(blob.blob_id)}/raw`;
  const downloadName = blob.filename || '原始文件';

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const toggleFullscreen = () => {
    const target = frameRef.current;
    if (!target) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void target.requestFullscreen?.().catch(() => undefined);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`在线阅读 ${downloadName}`}
      className="fixed inset-0 z-50 flex flex-col bg-black/55 p-2 sm:p-5"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mx-auto flex h-full w-full max-w-5xl min-h-0 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-xl">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
          <span className="min-w-0 truncate text-sm font-medium text-ink" title={downloadName}>
            {downloadName}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleFullscreen}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-secondary hover:bg-surface-muted hover:text-ink"
              title="全屏阅读"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              全屏
            </button>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-secondary hover:bg-surface-muted hover:text-ink"
              title="在新标签页打开"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              新窗口
            </a>
            <a
              href={downloadUrl}
              download={downloadName}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-secondary hover:bg-surface-muted hover:text-ink"
              title="下载原始文件"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              原始文件
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭预览"
              className="rounded-md p-1 text-ink-secondary hover:bg-surface-muted hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div ref={frameRef} className="min-h-0 flex-1 bg-canvas">
          <iframe
            src={url}
            title={`预览 ${downloadName}`}
            className="h-full w-full border-0"
            sandbox="allow-same-origin allow-scripts"
          />
        </div>
      </div>
    </div>
  );
}
