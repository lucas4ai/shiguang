import React, { useId, useRef, useState } from 'react';
import { ArrowUp, FileText, Loader2, Lock, Plus, X } from 'lucide-react';
import type { BlobRecord } from '@shiguang/core';
import { CaptureComposer, detectModality } from '../../features/CaptureComposer';
import { DESIGN_TYPE_SCALE, BORDER, RADIUS } from '../../design/designTokens';
import { getSpecLabel } from '../../utils/format';
import { fileToBlobRecord } from '../../utils/crypto';
import {
  SUPPORTED_FILE_ACCEPT,
  buildValidationMessage,
  validateIncomingFiles,
} from '../../utils/dropFormats';
import { ScopeSelector } from './ScopeSelector';
import {
  buildScopePlaceholder,
  type ScopeComposerExtras,
  type ScopeComposerScope,
} from './scopeActions';

export type { ScopeComposerExtras, ScopeComposerScope } from './scopeActions';

export interface ScopeComposerProps {
  /** Scope lock for the three integration points: home / type / object. */
  scope: ScopeComposerScope;
  /** Unified submit signature; extras carries home multi-select and capture attachments. */
  onSubmit: (
    text: string,
    scope: ScopeComposerScope,
    extras?: ScopeComposerExtras
  ) => void | Promise<void>;
  submitting?: boolean;
  autoTriage?: boolean;
  /** Pauses home composer idle animations when its pane is hidden. */
  active?: boolean;
  /** Overrides the locked scope label on type/object pages (e.g. concrete object title). */
  scopeLabel?: string;
  placeholder?: string;
  className?: string;
}

/**
 * One bottom-scoped composer reused across all three surfaces:
 * - `home`: full CaptureComposer surface + multi-select scope picker (default 全部)
 * - `type`: sticky lightweight bar locked to one object type (all objects of that type)
 * - `object`: sticky lightweight bar locked to one concrete object
 *
 * Type/object bars share the full AI capability (text + image/audio/document
 * attachments), loading feedback and explicit error copy.
 */
export function ScopeComposer({
  scope,
  onSubmit,
  submitting = false,
  autoTriage = true,
  active = true,
  scopeLabel,
  placeholder,
  className = '',
}: ScopeComposerProps) {
  const [selectedSpecUrns, setSelectedSpecUrns] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [attachments, setAttachments] = useState<BlobRecord[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (scope.kind === 'home') {
    return (
      <div className={className} data-scope-kind="home">
        <CaptureComposer
          active={active}
          submitting={submitting}
          autoTriage={autoTriage}
          scopeControl={
            <ScopeSelector value={selectedSpecUrns} onChange={setSelectedSpecUrns} disabled={submitting} />
          }
          onSubmit={async (payload) => {
            await onSubmit(payload.text, scope, {
              blobs: payload.blobs,
              modality: payload.modality,
              localOnly: payload.localOnly,
              runTriage: payload.runTriage,
              selectedSpecUrns,
            });
          }}
        />
      </div>
    );
  }

  const specLabel = getSpecLabel(scope.specUrn ?? '');
  const lockedLabel =
    scopeLabel ?? (scope.kind === 'type' ? `全部${specLabel}` : `${specLabel} · 仅此对象`);
  const resolvedPlaceholder =
    placeholder ??
    buildScopePlaceholder({
      kind: scope.kind,
      specLabel,
      lockedLabel,
      attachmentCount: attachments.length,
    });
  const isBusy = submitting || busy;
  const canSubmit = !isBusy && (text.trim().length > 0 || attachments.length > 0);

  const handleFiles = async (fileList: FileList | File[] | null) => {
    if (!fileList) return;
    const files = Array.from(fileList);
    if (files.length === 0) return;
    const validation = validateIncomingFiles(files, attachments.length);
    setAttachmentError(buildValidationMessage(validation));
    if (validation.accepted.length === 0) return;
    const records = await Promise.all(validation.accepted.map((file) => fileToBlobRecord(file)));
    setAttachments((prev) => {
      const seen = new Set(prev.map((item) => item.blob_id));
      const merged = [...prev];
      for (const record of records) {
        if (!seen.has(record.blob_id)) {
          seen.add(record.blob_id);
          merged.push(record);
        }
      }
      return merged;
    });
    fileInputRef.current?.focus();
  };

  const removeAttachment = (blobId: string) => {
    setAttachments((prev) => prev.filter((item) => item.blob_id !== blobId));
  };

  const submit = async () => {
    if (!canSubmit) return;
    const value = text.trim();
    const blobs = attachments;
    setBusy(true);
    try {
      await onSubmit(value, scope, {
        blobs,
        modality: detectModality(value, blobs),
        runTriage: true,
      });
      setText('');
      setAttachments([]);
      setAttachmentError(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`sticky bottom-3 z-10 mt-4 ${className}`}
      data-scope-kind={scope.kind}
      data-scope-urn={scope.specUrn ?? ''}
      data-scope-object={scope.objectId ?? ''}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        aria-label={`作用域输入框：${lockedLabel}`}
        aria-busy={isBusy}
        className={`${RADIUS.composer} ${BORDER.hairline} bg-surface/95 backdrop-blur-md px-3 py-2 shadow-[0_10px_28px_-18px_rgba(15,23,42,0.28)] dark:shadow-[0_10px_28px_-18px_rgba(0,0,0,0.8)]`}
      >
        {attachments.length > 0 && (
          <div
            className="flex flex-wrap gap-1.5 pb-2 mb-2 border-b border-line/70"
            role="list"
            aria-label="已选附件"
          >
            {attachments.map((att) => (
              <span
                key={att.blob_id}
                role="listitem"
                className="inline-flex max-w-[220px] items-center gap-1.5 rounded-md border border-line bg-surface-muted/60 py-0.5 pl-1.5 pr-1 text-[11px] text-ink-secondary"
              >
                {att.mime_type.startsWith('image/') && att.data_url ? (
                  <img
                    src={att.data_url}
                    alt={att.filename || '图片附件'}
                    className="h-5 w-5 shrink-0 rounded object-cover"
                  />
                ) : (
                  <FileText className="w-3 h-3 shrink-0 text-ink-muted" aria-hidden="true" />
                )}
                <span className="truncate">{att.filename || '附件'}</span>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => removeAttachment(att.blob_id)}
                  aria-label={`移除 ${att.filename || '附件'}`}
                  className="rounded p-0.5 text-ink-muted transition-colors hover:bg-surface hover:text-ink disabled:opacity-45"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-accent-soft px-2 py-1 text-[11px] font-medium text-accent max-w-[180px] sm:max-w-[240px]"
            title={
              scope.kind === 'object'
                ? '作用域已锁定为该具体对象，不可修改'
                : '作用域已锁定为该对象类型，不可修改'
            }
          >
            <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{lockedLabel}</span>
          </span>

          <label htmlFor={inputId} className="sr-only">
            {resolvedPlaceholder}
          </label>
          <input
            id={inputId}
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              // Avoid submitting while an IME composition is in progress.
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submit();
              }
            }}
            disabled={isBusy}
            placeholder={resolvedPlaceholder}
            className={`min-w-0 flex-1 bg-transparent ${DESIGN_TYPE_SCALE.composerInput} text-ink placeholder:text-ink-muted focus:outline-none disabled:opacity-60`}
          />

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={SUPPORTED_FILE_ACCEPT}
            className="hidden"
            aria-hidden="true"
            tabIndex={-1}
            onChange={(e) => {
              void handleFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={isBusy}
            onClick={() => fileInputRef.current?.click()}
            aria-label="添加附件（图片、音频或文档）"
            title="添加附件（图片、音频或文档）"
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink disabled:opacity-45 disabled:cursor-not-allowed ${BORDER.focusRing}`}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="submit"
            disabled={!canSubmit}
            aria-label={isBusy ? '正在处理' : '发送'}
            aria-busy={isBusy}
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-white dark:text-slate-950 hover:bg-accent-hover disabled:opacity-35 disabled:cursor-not-allowed transition-colors ${BORDER.focusRing}`}
          >
            {isBusy ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <ArrowUp className="w-4 h-4 stroke-[2.25]" aria-hidden="true" />
            )}
          </button>
        </div>

        {isBusy && (
          <span className="sr-only" role="status" aria-live="polite">
            AI 正在处理…
          </span>
        )}
        {attachmentError && (
          <p role="alert" className="pt-1.5 text-[11px] leading-4 text-red-600 dark:text-red-400">
            {attachmentError}
          </p>
        )}
      </form>
    </div>
  );
}
