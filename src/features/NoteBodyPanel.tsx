import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import {
  Bold,
  Check,
  Code,
  Eye,
  Heading2,
  Italic,
  Link2,
  List,
  ListTree,
  PenLine,
  Quote,
} from 'lucide-react';
import type { BlobRecord, NoteRenderMode } from '@shiguang/core';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { extractMarkdownHeadings } from '../utils/markdown';

export type NoteBodyMode = 'read' | 'edit';

export interface NoteBodyPanelProps {
  value: string;
  onChange: (value: string) => void;
  onCommit: () => void;
  renderMode: NoteRenderMode;
  blobsById: Record<string, BlobRecord>;
  saving?: boolean;
  error?: string;
  saved?: boolean;
  dirty?: boolean;
  disabled?: boolean;
  /** Controlled body mode; falls back to local state when omitted. */
  mode?: NoteBodyMode;
  onModeChange?: (mode: NoteBodyMode) => void;
  /** Floating article outline toggle (read mode only, when >= 2 headings). */
  tocOpen?: boolean;
  onOpenToc?: () => void;
  onCloseToc?: () => void;
}

type FormatAction = 'bold' | 'italic' | 'heading' | 'list' | 'quote' | 'code' | 'link';

const FORMAT_ACTIONS: Array<{
  id: FormatAction;
  label: string;
  icon: ComponentType<{ className?: string }>;
}> = [
  { id: 'bold', label: '加粗', icon: Bold },
  { id: 'italic', label: '斜体', icon: Italic },
  { id: 'heading', label: '二级标题', icon: Heading2 },
  { id: 'list', label: '无序列表', icon: List },
  { id: 'quote', label: '引用', icon: Quote },
  { id: 'code', label: '行内代码', icon: Code },
  { id: 'link', label: '链接', icon: Link2 },
];

const AUTOSAVE_DELAY = 1200;

/**
 * Note body with two states only:
 * - read: frameless article prose (formulas, flowcharts, tables, task lists)
 * - edit: Markdown source on the left + live rendered preview on the right,
 *   with proportional scroll sync, formatting toolbar and debounced commit.
 */
export function NoteBodyPanel({
  value,
  onChange,
  onCommit,
  renderMode,
  blobsById,
  saving = false,
  error,
  saved = false,
  dirty = false,
  disabled = false,
  mode: controlledMode,
  onModeChange,
  tocOpen = false,
  onOpenToc,
  onCloseToc,
}: NoteBodyPanelProps) {
  const [internalMode, setInternalMode] = useState<NoteBodyMode>(() =>
    value.trim().length === 0 ? 'edit' : 'read'
  );
  const mode = controlledMode ?? internalMode;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const syncingRef = useRef(false);
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const markdown = typeof value === 'string' ? value : '';
  const headings = useMemo(() => extractMarkdownHeadings(markdown), [markdown]);
  const showStatus = saving || Boolean(error) || dirty || saved;
  const canOpenToc =
    mode === 'read' &&
    renderMode !== 'plain' &&
    headings.length >= 2 &&
    Boolean(onOpenToc);

  const setMode = (next: NoteBodyMode) => {
    if (controlledMode === undefined) setInternalMode(next);
    onModeChange?.(next);
  };

  const switchMode = (next: NoteBodyMode) => {
    if (mode === next) return;
    if (mode === 'edit' && next === 'read') {
      commitRef.current();
    }
    if (next === 'edit' && tocOpen) {
      onCloseToc?.();
    }
    setMode(next);
  };

  // Debounced write-back while typing in edit mode; blur / mode switch / Ctrl+S flush too.
  useEffect(() => {
    if (mode !== 'edit' || disabled) return;
    const timer = window.setTimeout(() => {
      commitRef.current();
    }, AUTOSAVE_DELAY);
    return () => window.clearTimeout(timer);
  }, [markdown, mode, disabled]);

  // Flush pending edits if the panel unmounts mid-edit.
  useEffect(
    () => () => {
      if (modeRef.current === 'edit') commitRef.current();
    },
    []
  );

  const syncScroll = (from: 'editor' | 'preview') => {
    if (syncingRef.current) return;
    const src = from === 'editor' ? textareaRef.current : previewRef.current;
    const dst = from === 'editor' ? previewRef.current : textareaRef.current;
    if (!src || !dst) return;
    const srcMax = src.scrollHeight - src.clientHeight;
    const dstMax = dst.scrollHeight - dst.clientHeight;
    if (srcMax <= 0 || dstMax <= 0) return;
    syncingRef.current = true;
    dst.scrollTop = (src.scrollTop / srcMax) * dstMax;
    requestAnimationFrame(() => {
      syncingRef.current = false;
    });
  };

  const applyFormat = (action: FormatAction) => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = markdown.slice(start, end);
    let next = markdown;
    let cursorStart = start;
    let cursorEnd = end;

    if (action === 'bold' || action === 'italic' || action === 'code') {
      const wrap = action === 'bold' ? '**' : action === 'italic' ? '*' : '`';
      const inner = selected || (action === 'code' ? 'code' : '文本');
      next = `${markdown.slice(0, start)}${wrap}${inner}${wrap}${markdown.slice(end)}`;
      cursorStart = start + wrap.length;
      cursorEnd = cursorStart + inner.length;
    } else if (action === 'link') {
      const label = selected || '链接文字';
      const snippet = `[${label}](https://)`;
      next = `${markdown.slice(0, start)}${snippet}${markdown.slice(end)}`;
      cursorStart = start + snippet.length - 1;
      cursorEnd = cursorStart;
    } else {
      const prefix = action === 'heading' ? '## ' : action === 'list' ? '- ' : '> ';
      const lineStart = markdown.lastIndexOf('\n', start - 1) + 1;
      next = `${markdown.slice(0, lineStart)}${prefix}${markdown.slice(lineStart)}`;
      cursorStart = start + prefix.length;
      cursorEnd = end + prefix.length;
    }

    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(cursorStart, cursorEnd);
    });
  };

  const modeSwitch = (
    <div
      className="inline-flex items-center rounded-full border border-line bg-surface p-0.5 text-[11px]"
      role="group"
      aria-label="正文模式"
    >
      <button
        type="button"
        disabled={disabled}
        onClick={() => switchMode('read')}
        aria-pressed={mode === 'read'}
        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium transition-colors disabled:opacity-50 ${
          mode === 'read'
            ? 'bg-surface-muted text-ink'
            : 'text-ink-muted hover:text-ink'
        }`}
      >
        <Eye className="w-3 h-3" />
        阅读
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => switchMode('edit')}
        aria-pressed={mode === 'edit'}
        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium transition-colors disabled:opacity-50 ${
          mode === 'edit'
            ? 'bg-surface-muted text-ink'
            : 'text-ink-muted hover:text-ink'
        }`}
      >
        <PenLine className="w-3 h-3" />
        编辑
      </button>
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {mode === 'read' ? (
          <div className="flex min-h-[26px] items-center gap-1">
            {canOpenToc && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => (tocOpen ? onCloseToc?.() : onOpenToc?.())}
                aria-expanded={tocOpen}
                aria-label="打开文章目录"
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                  tocOpen
                    ? 'border-accent/50 bg-accent-soft text-accent'
                    : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink'
                }`}
              >
                <ListTree className="w-3.5 h-3.5" />
                目录
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-line bg-surface-muted/50 px-1.5 py-1">
            {FORMAT_ACTIONS.map((action) => {
              const ActionIcon = action.icon;
              return (
                <button
                  key={action.id}
                  type="button"
                  disabled={disabled}
                  title={action.label}
                  aria-label={action.label}
                  onClick={() => applyFormat(action.id)}
                  className="rounded p-1.5 text-ink-muted hover:bg-surface hover:text-ink disabled:opacity-50"
                >
                  <ActionIcon className="w-3.5 h-3.5" />
                </button>
              );
            })}
          </div>
        )}

        <div className="ml-auto flex items-center gap-2">
          {showStatus && (
            <span className="text-[10px] tabular-nums text-ink-muted">
              {saving && <span>保存中…</span>}
              {!saving && error && <span className="text-red-600 dark:text-red-400">{error}</span>}
              {!saving && !error && saved && (
                <span className="inline-flex items-center gap-0.5 text-accent">
                  <Check className="w-2.5 h-2.5" />
                  已保存
                </span>
              )}
              {!saving && !error && !saved && dirty && <span>未保存</span>}
            </span>
          )}
          {modeSwitch}
        </div>
      </div>

      {mode === 'read' ? (
        <div
          onDoubleClick={() => !disabled && switchMode('edit')}
          title="双击进入编辑"
          className="min-h-[180px] cursor-text"
        >
          {markdown.trim() ? (
            <MarkdownRenderer
              markdown={markdown}
              renderMode={renderMode}
              blobsById={blobsById}
              className="sg-md"
            />
          ) : (
            <p className="text-sm text-ink-muted">暂无正文，双击或点击「编辑」开始书写。</p>
          )}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-canvas focus-within:border-accent">
            <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-1.5 text-[10px] font-medium uppercase tracking-wide text-ink-muted">
              <span>Markdown 源码</span>
              <span className="hidden font-normal normal-case tracking-normal sm:inline">
                Ctrl/⌘+S 保存 · 公式 $$...$$ / $...$ · 流程图 ```mermaid
              </span>
            </div>
            <textarea
              ref={textareaRef}
              disabled={disabled}
              value={markdown}
              onChange={(e) => onChange(e.target.value)}
              onBlur={() => {
                if (!disabled) commitRef.current();
              }}
              onScroll={() => syncScroll('editor')}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                  e.preventDefault();
                  commitRef.current();
                }
              }}
              placeholder="用 Markdown 记录正文… 支持公式 $$...$$ 与流程图 ```mermaid"
              aria-label="笔记正文 Markdown"
              className="h-[380px] max-h-[70vh] w-full resize-none bg-transparent px-4 py-3 font-mono text-[13px] leading-7 text-ink placeholder:text-ink-muted focus:outline-none sm:h-[520px]"
            />
          </div>
          <div className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-surface-muted/20">
            <div className="border-b border-line px-3 py-1.5 text-[10px] font-medium uppercase tracking-wide text-ink-muted">
              实时预览
            </div>
            <div
              ref={previewRef}
              onScroll={() => syncScroll('preview')}
              className="h-[380px] max-h-[70vh] overflow-y-auto px-4 py-4 sm:h-[520px]"
            >
              {markdown.trim() ? (
                <MarkdownRenderer
                  markdown={markdown}
                  renderMode="markdown"
                  blobsById={blobsById}
                  className="sg-md"
                />
              ) : (
                <p className="text-xs text-ink-muted">左侧输入 Markdown，这里实时渲染。</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
