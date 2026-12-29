/**
 * OCR 图片识字面板（需求 7 的界面闭环）。
 *
 * 上传 / 粘贴 / 拖入图片 → 服务端 SiliconFlow PaddleOCR-VL → 可编辑预览 →
 * 确认后保存为「视觉」对象（`payload.ocr_text`，原始图片存入 Blob 仓储）。
 *
 * 自包含组件（只依赖服务端 `/api/ai/ocr` 与 repository），当前挂在设置页
 * 「外部服务」组内，后续可直接复用进对象详情 / 新建对象而不必改这里。
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ClipboardPaste,
  Copy,
  Check,
  ImagePlus,
  RefreshCw,
  ScanText,
  Trash2,
} from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import { OcrError, ocrImageFile, OCR_ACCEPTED_MIME, OCR_MAX_IMAGE_BYTES, type OcrSuccess } from '../../services/ocrClient';
import { saveOcrAsMediaObject } from './ocrSave';
import { formatShortTime } from '../../utils/format';

const MEDIA_KIND_OPTIONS = [
  { id: 'photo', label: '照片 / 截图' },
  { id: 'receipt', label: '票据' },
  { id: 'whiteboard', label: '白板' },
  { id: 'document', label: '文档' },
] as const;

type Phase = 'idle' | 'running' | 'done' | 'error';

export interface OcrPanelProps {
  /** HLC node id used when writing the created media object. */
  deviceId?: string;
  /** Called after the confirmed text is saved as a media object. */
  onSaved?: (obj: ShiguangObject) => void | Promise<void>;
}

export function OcrPanel({ deviceId = 'browser', onSaved }: OcrPanelProps) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [result, setResult] = useState<OcrSuccess | null>(null);
  const [editedText, setEditedText] = useState('');
  const [error, setError] = useState<{ message: string; hint: string } | null>(null);
  const [mediaKind, setMediaKind] = useState<string>('photo');
  const [saving, setSaving] = useState(false);
  const [savedObjectId, setSavedObjectId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Revoke the preview object URL when the image changes / panel unmounts.
  useEffect(() => {
    if (!imageFile) {
      setImagePreview(null);
      return;
    }
    const url = URL.createObjectURL(imageFile);
    setImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  const pickImage = useCallback((file: File | null | undefined) => {
    if (!file) return;
    if (!file.type.toLowerCase().startsWith('image/')) {
      setPhase('error');
      setResult(null);
      setError({ message: '只支持图片文件（PNG / JPEG / WEBP / GIF / BMP）。', hint: '换一张图片再试。' });
      return;
    }
    if (file.size > OCR_MAX_IMAGE_BYTES) {
      setPhase('error');
      setResult(null);
      setError({
        message: `图片超过 ${(OCR_MAX_IMAGE_BYTES / 1024 / 1024).toFixed(0)}MB 上限。`,
        hint: '压缩或裁剪图片后再试。',
      });
      return;
    }
    setImageFile(file);
    setResult(null);
    setEditedText('');
    setError(null);
    setSavedObjectId(null);
    setCopied(false);
    setPhase('idle');
  }, []);

  const runOcr = useCallback(async () => {
    if (!imageFile) return;
    setPhase('running');
    setError(null);
    setSavedObjectId(null);
    try {
      const res = await ocrImageFile(imageFile);
      setResult(res);
      setEditedText(res.text);
      setPhase('done');
    } catch (err) {
      setResult(null);
      setPhase('error');
      if (err instanceof OcrError) {
        setError({ message: err.message, hint: err.hint });
      } else {
        setError({
          message: err instanceof Error ? err.message : 'OCR 识别失败。',
          hint: '稍后重试，或在「外部服务」检测 OCR 服务状态。',
        });
      }
    }
  }, [imageFile]);

  // Ctrl/Cmd+V anywhere on the page while the panel is mounted (settings is the
  // only host today) feeds the first image on the clipboard into the panel.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      const image = files.find((f) => f.type.toLowerCase().startsWith('image/'));
      if (!image) return;
      e.preventDefault();
      pickImage(image);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [pickImage]);

  const reset = () => {
    setImageFile(null);
    setResult(null);
    setEditedText('');
    setError(null);
    setSavedObjectId(null);
    setCopied(false);
    setPhase('idle');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(editedText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  const saveAsMedia = async () => {
    if (!imageFile || !editedText.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const obj = await saveOcrAsMediaObject(imageFile, {
        text: editedText.trim(),
        mediaKind,
        deviceId,
      });
      setSavedObjectId(obj.object_id);
      setPhase('done');
      await onSaved?.(obj);
    } catch (err) {
      setError({
        message: err instanceof Error ? err.message : '保存失败。',
        hint: '确认本机服务与数据目录可用后重试。',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      className="rounded-lg border border-line bg-surface sg-card-pad space-y-3"
      data-ocr-panel
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="flex items-center gap-1.5 text-title font-semibold text-ink">
            <ScanText className="h-4 w-4 text-ink-muted" aria-hidden="true" />
            图片识字（OCR）
          </h3>
          <p className="text-meta text-ink-muted leading-relaxed max-w-2xl">
            上传、拖入或 <kbd className="rounded border border-line bg-surface-muted px-1">Ctrl/⌘+V</kbd>{' '}
            粘贴图片，由服务端 SiliconFlow PaddleOCR-VL 识别文字；确认后可保存为「视觉」对象
            （写入 OCR 文本，原图存为附件）。密钥只在服务端，浏览器不接触。
          </p>
        </div>
        {imageFile && (
          <button
            type="button"
            onClick={reset}
            className="inline-flex min-h-6 items-center gap-1 rounded text-meta text-ink-muted hover:text-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            清空
          </button>
        )}
      </div>

      {/* Drop / pick zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const file = Array.from(e.dataTransfer.files ?? []).find((f) =>
            f.type.toLowerCase().startsWith('image/')
          );
          pickImage(file);
        }}
        className={`flex flex-wrap items-center gap-3 rounded-lg border border-dashed px-3 py-3 transition-colors ${
          dragOver ? 'border-accent bg-accent-soft/40' : 'border-line-strong bg-surface-muted/40'
        }`}
        data-ocr-dropzone
      >
        {imagePreview ? (
          <img
            src={imagePreview}
            alt="待识别图片预览"
            className="h-16 w-16 rounded-md border border-line object-cover"
          />
        ) : (
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-accent-soft text-accent shrink-0">
            <ImagePlus className="h-4 w-4" aria-hidden="true" />
          </span>
        )}
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-meta text-ink-secondary truncate">
            {imageFile ? imageFile.name || '已粘贴的图片' : '拖入图片，或点击右侧选择文件'}
          </p>
          <p className="text-meta text-ink-muted tabular-nums">
            {imageFile
              ? `${(imageFile.size / 1024).toFixed(0)} KB · ${imageFile.type || 'image'}`
              : '支持 PNG / JPEG / WEBP / GIF / BMP，单张 ≤ 10MB'}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept={OCR_ACCEPTED_MIME}
            className="hidden"
            onChange={(e) => pickImage(e.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-meta font-medium text-ink hover:bg-surface-muted transition-colors"
          >
            <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
            选择图片
          </button>
          <button
            type="button"
            onClick={() => void runOcr()}
            disabled={!imageFile || phase === 'running'}
            data-ocr-run
            className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-1.5 text-meta font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors disabled:opacity-50"
          >
            {phase === 'running' ? (
              <>
                <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                识别中…
              </>
            ) : (
              <>
                <ScanText className="h-3.5 w-3.5" aria-hidden="true" />
                识别文字
              </>
            )}
          </button>
        </div>
      </div>

      {/* Error state: message + actionable hint + retry */}
      {phase === 'error' && error && (
        <div
          role="alert"
          data-ocr-error
          className="rounded-md border border-line bg-surface-muted/60 px-3 py-2 space-y-1"
        >
          <p className="text-meta font-medium text-red-600 dark:text-red-400">{error.message}</p>
          <p className="text-meta text-ink-muted leading-relaxed">{error.hint}</p>
          {imageFile && (
            <button
              type="button"
              onClick={() => void runOcr()}
              data-ocr-retry
              className="mt-1 inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-2.5 py-1 text-meta font-medium text-ink hover:bg-surface-muted transition-colors"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              重试识别
            </button>
          )}
        </div>
      )}

      {/* Preview / confirm */}
      {(phase === 'done' || result) && (
        <div className="space-y-2" data-ocr-preview>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-meta text-ink-muted tabular-nums">
              {result
                ? `${result.provider || 'OCR'} · ${result.model || '—'} · ${(result.latency_ms / 1000).toFixed(1)}s · ${editedText.length} 字`
                : ''}
              {result?.truncated ? ' · 已截断至上限' : ''}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void copyText()}
                disabled={!editedText.trim()}
                className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-2.5 py-1 text-meta text-ink hover:bg-surface-muted transition-colors disabled:opacity-50"
              >
                {copied ? (
                  <Check className="h-3 w-3 text-accent" aria-hidden="true" />
                ) : (
                  <Copy className="h-3 w-3" aria-hidden="true" />
                )}
                {copied ? '已复制' : '复制文本'}
              </button>
              <button
                type="button"
                onClick={() => void runOcr()}
                disabled={!imageFile || phase === 'running'}
                className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-2.5 py-1 text-meta text-ink hover:bg-surface-muted transition-colors disabled:opacity-50"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                重新识别
              </button>
            </div>
          </div>

          <label htmlFor="ocr-result-text" className="sr-only">
            OCR 识别结果（可编辑）
          </label>
          <textarea
            id="ocr-result-text"
            value={editedText}
            onChange={(e) => {
              setEditedText(e.target.value);
              setSavedObjectId(null);
            }}
            rows={8}
            className="w-full resize-y rounded-md border border-line bg-canvas px-3 py-2 font-mono text-meta leading-relaxed text-ink focus:border-accent focus:outline-none"
          />

          <div className="flex flex-wrap items-center gap-2.5">
            <label htmlFor="ocr-media-kind" className="text-meta text-ink-muted">
              保存为
            </label>
            <select
              id="ocr-media-kind"
              value={mediaKind}
              onChange={(e) => setMediaKind(e.target.value)}
              className="rounded-md border border-line bg-canvas px-2.5 py-1.5 text-meta text-ink focus:border-accent focus:outline-none"
            >
              {MEDIA_KIND_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void saveAsMedia()}
              disabled={saving || !editedText.trim() || !imageFile}
              data-ocr-save
              className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-meta font-medium text-ink hover:bg-surface-muted transition-colors disabled:opacity-50"
            >
              {saving ? '保存中…' : '保存为视觉对象'}
            </button>
            {savedObjectId && (
              <span role="status" className="text-meta text-accent">
                已保存（{savedObjectId}）· {formatShortTime(new Date().toISOString())}，可在「视觉」与检索中找到
              </span>
            )}
          </div>
        </div>
      )}

      {phase === 'idle' && imageFile && (
        <p className="text-meta text-ink-muted">
          图片已就绪，点「识别文字」调用服务端 OCR。
        </p>
      )}
      {imageFile && phase === 'done' && !savedObjectId && (
        <p className="text-meta text-ink-muted">
          可先修改文本再保存；保存后同时进入检索索引。
        </p>
      )}
    </section>
  );
}
