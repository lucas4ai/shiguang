import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Database, Folder, Hash, ListTree, Pin, X } from 'lucide-react';
import type { BlobRecord, ShiguangObject } from '@shiguang/core';
import { NOTE_STATUS_LABELS, formatFullTime, getObjectTitle } from '../utils/format';
import { countNoteWords, estimateReadingMinutes, extractMarkdownHeadings } from '../utils/markdown';

export interface ArticleInfoPanelProps {
  obj: ShiguangObject;
  blobsById: Record<string, BlobRecord>;
  /** Live Markdown body (drafts while editing) used to derive headings. */
  markdown?: string;
  onOpenMetadata: () => void;
  onClose: () => void;
}

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[52px_1fr] items-start gap-2 py-1">
      <span className="text-ink-muted">{label}</span>
      <div className="min-w-0 leading-relaxed text-ink-secondary break-words">{children}</div>
    </div>
  );
}

/**
 * Floating article outline (TOC) overlay. Never occupies layout width: it is
 * portalled to document.body as a right-side drawer over the article with a
 * light mask, closes on outside click / Esc, and smooth-scrolls to anchors.
 * Quiet basic info is collapsed inside by default; full editing lives in 元数据.
 */
export function ArticleInfoPanel({
  obj,
  blobsById,
  markdown,
  onOpenMetadata,
  onClose,
}: ArticleInfoPanelProps) {
  const p = obj.payload ?? {};
  const body = markdown ?? (typeof p.content === 'string' ? p.content : '');
  const headings = useMemo(() => extractMarkdownHeadings(body), [body]);
  const [activeAnchor, setActiveAnchor] = useState<string | null>(headings[0]?.anchor ?? null);

  const category = typeof p.category === 'string' ? p.category.trim() : '';
  const status = typeof p.status === 'string' ? p.status : 'draft';
  const aliases = Array.isArray(p.aliases)
    ? (p.aliases as unknown[]).filter(
        (item): item is string => typeof item === 'string' && Boolean(item.trim())
      )
    : [];
  const tags = obj.tags ?? [];
  const words = typeof p.word_count === 'number' && p.word_count > 0
    ? p.word_count
    : countNoteWords(body);
  const minutes = typeof p.reading_minutes === 'number' && p.reading_minutes > 0
    ? p.reading_minutes
    : estimateReadingMinutes(words);
  const coverRef = typeof p.cover_ref === 'string' && p.cover_ref ? p.cover_ref : null;
  const cover = coverRef ? blobsById[coverRef] : undefined;
  const reviewedAt = typeof p.reviewed_at === 'string' && p.reviewed_at ? p.reviewed_at : null;
  const reminderAt = typeof p.reminder_at === 'string' && p.reminder_at ? p.reminder_at : null;
  const isPlain = p.render_mode === 'plain';

  useEffect(() => {
    setActiveAnchor(headings[0]?.anchor ?? null);
    if (isPlain || headings.length === 0) return;
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-md-heading]'));
    if (nodes.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActiveAnchor(visible[0].target.id);
      },
      { rootMargin: '-72px 0px -70% 0px', threshold: 0 }
    );
    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [headings, isPlain]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const jumpToHeading = (anchor: string) => {
    const target = Array.from(document.querySelectorAll<HTMLElement>('[data-md-heading]')).find(
      (node) => node.id === anchor
    );
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setActiveAnchor(anchor);
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end max-md:items-end" role="presentation">
      <div
        className="absolute inset-0 bg-black/15 backdrop-blur-[1px] dark:bg-black/45"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="文章目录"
        className="sg-drawer-enter relative z-10 m-3 flex max-h-[calc(100vh-1.5rem)] w-[min(320px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl border border-line bg-surface max-md:m-0 max-md:max-h-[80dvh] max-md:w-full max-md:max-w-none max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0 max-md:pb-[env(safe-area-inset-bottom,0px)] sm:m-4"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-3">
          <p className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-ink-muted">
            <ListTree className="w-3.5 h-3.5" />
            文章目录
          </p>
          <div className="flex items-center gap-1">
            <span className="text-[12px] tabular-nums text-ink-muted">{headings.length} 节</span>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭文章目录"
              title="关闭（Esc）"
              className="rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <nav aria-label="文章标题导航" className="px-3 py-3">
            {isPlain ? (
              <p className="px-1 text-[12px] leading-relaxed text-ink-muted">
                当前为纯文本渲染模式，切换到 Markdown 排版后显示目录。
              </p>
            ) : headings.length === 0 ? (
              <p className="px-1 text-[12px] leading-relaxed text-ink-muted">
                暂无标题，可在正文中使用 <code className="font-mono">##</code> 生成目录。
              </p>
            ) : (
              <ul className="space-y-0.5">
                {headings.map((heading) => {
                  const active = activeAnchor === heading.anchor;
                  return (
                    <li key={heading.anchor}>
                      <button
                        type="button"
                        onClick={() => jumpToHeading(heading.anchor)}
                        aria-current={active ? 'location' : undefined}
                        style={{ paddingLeft: `${10 + Math.max(0, heading.level - 1) * 12}px` }}
                        className={`block w-full truncate rounded-md py-1.5 pr-2 text-left text-xs leading-5 transition-colors ${
                          active
                            ? 'bg-accent-soft font-medium text-accent'
                            : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                        }`}
                      >
                        {heading.text}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </nav>

          <details className="group border-t border-line px-4 py-3 text-[12px]">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-ink-muted transition-colors hover:text-ink [&::-webkit-details-marker]:hidden">
              <span className="font-medium">基础信息</span>
              <span className="text-[12px] group-open:hidden">展开</span>
              <span className="hidden text-[12px] group-open:inline">收起</span>
            </summary>
            <dl className="mt-2 divide-y divide-line/60">
              <InfoRow label="分类">
                {category ? (
                  <span className="inline-flex items-center gap-1">
                    <Folder className="w-2.5 h-2.5 shrink-0 text-ink-muted" />
                    {category}
                  </span>
                ) : (
                  <span className="text-ink-muted">未分类</span>
                )}
              </InfoRow>
              <InfoRow label="标签">
                {tags.length > 0 ? (
                  <span className="flex flex-wrap gap-x-2 gap-y-0.5">
                    {tags.map((tag) => (
                      <span key={tag} className="inline-flex items-center">
                        <Hash className="w-2.5 h-2.5 shrink-0 text-ink-muted" />
                        {tag}
                      </span>
                    ))}
                  </span>
                ) : (
                  <span className="text-ink-muted">无标签</span>
                )}
              </InfoRow>
              <InfoRow label="状态">
                <span className="inline-flex items-center gap-1">
                  {typeof p.pinned_at === 'string' && p.pinned_at && (
                    <Pin className="w-2.5 h-2.5 text-accent" aria-label="已置顶" />
                  )}
                  {NOTE_STATUS_LABELS[status] ?? NOTE_STATUS_LABELS.draft}
                </span>
              </InfoRow>
              {aliases.length > 0 && <InfoRow label="别名">{aliases.join(' / ')}</InfoRow>}
              <InfoRow label="字数">
                <span className="tabular-nums">
                  {words} 字 · 约 {minutes} 分钟
                </span>
              </InfoRow>
              <InfoRow label="更新">{formatFullTime(obj.updated_at)}</InfoRow>
              <InfoRow label="创建">{formatFullTime(obj.created_at)}</InfoRow>
              {reviewedAt && <InfoRow label="回看">{formatFullTime(reviewedAt)}</InfoRow>}
              {reminderAt && <InfoRow label="提醒">{formatFullTime(reminderAt)}</InfoRow>}
            </dl>
            {cover?.data_url && (
              <img
                src={cover.data_url}
                alt={cover.filename || getObjectTitle(obj)}
                referrerPolicy="no-referrer"
                className="mt-2 max-h-28 w-full rounded-md border border-line object-cover"
              />
            )}
          </details>
        </div>

        <div className="shrink-0 border-t border-line px-3 py-2.5">
          <button
            type="button"
            onClick={onOpenMetadata}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-line bg-surface-muted/60 px-2.5 py-1.5 text-[12px] font-medium text-ink-secondary transition-colors hover:border-line-strong hover:bg-surface-muted hover:text-ink"
          >
            <Database className="w-3.5 h-3.5" />
            元数据 · 档案与属性编辑
          </button>
        </div>
      </aside>
    </div>,
    document.body
  );
}
