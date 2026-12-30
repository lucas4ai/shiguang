/**
 * 文档在线阅读弹层（ADR-016）：零新依赖，直接用浏览器原生 PDF 阅读器
 * （`<iframe src="/api/doc/preview/:blob_id">`）或服务端安全转义的 HTML 阅读版。
 *
 * 工具栏只提供「全屏 / 新窗口 / 下载原件」；不引入 pdfjs，后续若需要文本选择
 * 与批注再考虑 pdfjs-dist。Esc 关闭，固定浮层不改变页面 flex 骨架。
 *
 * 焦点管理（P0-11，审计「高 9」）：`aria-modal` 必须配套真焦点陷阱，否则 SR 与
 * 键盘用户打开后仍停留在背景页面 —— 打开时聚焦工具栏首个按钮、Tab 在层内循环、
 * Esc 关闭、关闭后焦点归还触发按钮、背景 `inert`。
 */
import { useId, useRef } from 'react';
import { Download, ExternalLink, Maximize2, X } from 'lucide-react';
import type { BlobRecord } from '@shiguang/core';
import { docPreviewUrl } from '../../services/docParseClient';
import { withAuthTokenQuery } from '../../services/authToken';
import { useFocusTrap } from './useFocusTrap';

export interface DocPreviewModalProps {
  blob: BlobRecord;
  onClose: () => void;
}

export function DocPreviewModal({ blob, onClose }: DocPreviewModalProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const url = docPreviewUrl(blob.blob_id);
  // Prefer inline data_url for small/existing blobs; fall back to the raw
  // blob route (ADR-017 / F-03) when only metadata is present.
  const downloadUrl = withAuthTokenQuery(
    blob.data_url || `/api/repo/blobs/${encodeURIComponent(blob.blob_id)}/raw`
  );
  const downloadName = blob.filename || '原始文件';

  // P0-11：打开聚焦工具栏首元素、Tab 循环、Esc 关闭、关闭归还焦点、背景 inert。
  useFocusTrap(dialogRef, { active: true, onEscape: onClose });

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
      aria-labelledby={titleId}
      data-doc-preview-modal
      className="fixed inset-0 z-50 flex flex-col bg-surface p-0 sm:bg-black/55 sm:p-5"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="mx-auto flex h-full w-full max-w-5xl min-h-0 flex-col overflow-hidden rounded-none border-0 border-line bg-surface sm:rounded-xl sm:border"
      >
        <div data-doc-preview-toolbar className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-1.5 sm:py-2">
          <span
            id={titleId}
            className="min-w-0 truncate text-title font-medium text-ink"
            title={downloadName}
          >
            {downloadName}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={toggleFullscreen}
              className="inline-flex min-h-11 items-center gap-1 rounded-md px-2.5 py-1 text-label text-ink-secondary hover:bg-surface-muted hover:text-ink sm:min-h-0 sm:px-2"
              title="全屏阅读"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              全屏
            </button>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1 rounded-md px-2.5 py-1 text-label text-ink-secondary hover:bg-surface-muted hover:text-ink sm:min-h-0 sm:px-2"
              title="在新标签页打开"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              新窗口
            </a>
            <a
              href={downloadUrl}
              download={downloadName}
              className="inline-flex min-h-11 items-center gap-1 rounded-md px-2.5 py-1 text-label text-ink-secondary hover:bg-surface-muted hover:text-ink sm:min-h-0 sm:px-2"
              title="下载原始文件"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              原始文件
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭预览"
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md p-1 text-ink-secondary hover:bg-surface-muted hover:text-ink sm:min-h-0 sm:min-w-0"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        {/* P2-7 ⑥：弹层正文 `overscroll-behavior: contain`，滚到底不把背景页面一起带走。 */}
        <div ref={frameRef} className="sg-overlay-scroll min-h-0 flex-1 bg-canvas">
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
