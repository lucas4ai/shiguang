import { useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  Check,
  Clock,
  Download,
  ExternalLink,
  Globe,
  Link as LinkIcon,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import { type ShiguangObject } from '@shiguang/core';
import { MarkdownRenderer } from '../MarkdownRenderer';
import { MetaChip, StatusBadge, TagRow } from '../shared';
import { formatFullTime, formatShortTime, getObjectTitle } from '../../utils/format';
import { DESIGN_TYPE_SCALE, RADIUS, BORDER } from '../../design/designTokens';
import {
  appendClipKeyPoint,
  buildClipMarkdown,
  clipCapturedAtOf,
  clipContentOf,
  clipKeyPointsOf,
  clipProgressOf,
  clipReviewedAtOf,
  clipSiteNameOf,
  clipSlugOf,
  clipSourceUrlOf,
  isClipArchived,
  removeClipKeyPointAt,
  safeExternalUrl,
} from '../../features/clip/clipUtils';
import { triggerFileDownload } from '../../utils/format';
import {
  captureClip,
  type ClipCaptureSuccess,
} from '../../services/clipCaptureClient';

export interface ClipDetailViewProps {
  obj: ShiguangObject;
  onBack: () => void;
  /** Human-patch pipeline for payload.reviewed_at (标记/取消已回看)。 */
  onMarkReviewed?: (obj: ShiguangObject, reviewedAt: string | null) => void | Promise<void>;
  /** 字段保存（等价 ObjectWorkspace 的 onSaveField / applyHumanFieldPatch）。缺省时详情只读。 */
  onSaveField?: (obj: ShiguangObject, path: string, value: unknown) => Promise<void>;
  className?: string;
}

/**
 * Clip detail page (对标 Readwise 的摘录阅读 + Pocket 的来源/快照感):
 * - 来源区：站点 / 原文链接（仅 http/https，rel noopener 安全外链）
 * - 高亮摘录：完整引用块列表，可逐条删除 / 追加（走 patchObject 全量数组）
 * - 离线快照：共享 MarkdownRenderer 只读渲染 + 「已存档 / 仅链接」徽标（ADR-010）
 * - 「标记已回看」按钮：reviewed_at 走信封允许的 human patch 语义
 * - 「重新抓取」：对当前 URL 重新调 /api/clip/capture 更新 content（用户触发，
 *   human op，尊重 crdt——source_url 不可变不受影响）
 */
export function ClipDetailView({
  obj,
  onBack,
  onMarkReviewed,
  onSaveField,
  className = '',
}: ClipDetailViewProps) {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [captureHint, setCaptureHint] = useState<string | null>(null);

  const title = getObjectTitle(obj);
  const siteName = clipSiteNameOf(obj);
  const safeUrl = safeExternalUrl(clipSourceUrlOf(obj));
  const rawUrl = clipSourceUrlOf(obj);
  const keyPoints = clipKeyPointsOf(obj);
  const content = clipContentOf(obj);
  const reviewedAt = clipReviewedAtOf(obj);
  const reviewed = reviewedAt !== null;
  const captured = clipCapturedAtOf(obj);
  const progress = clipProgressOf(obj);
  const editable = typeof onSaveField === 'function';
  const archived = isClipArchived(obj);

  const patchField = async (path: string, value: unknown) => {
    if (!onSaveField || busy) return;
    setBusy(true);
    try {
      await onSaveField(obj, path, value);
    } finally {
      setBusy(false);
    }
  };

  /**
   * 重新抓取（ADR-010）：对 source_url 重新调 /api/clip/capture，成功则
   * 用抓到的正文/标题/站点覆盖（用户显式触发 → human patch，crdt 语义下
   * 允许覆盖）；失败写入警告行并提示原因。
   */
  const refetchContent = async () => {
    if (capturing || !onSaveField) return;
    const url = clipSourceUrlOf(obj);
    if (!safeExternalUrl(url)) {
      setCaptureHint('这条剪藏的链接不是有效的 http/https 地址，无法重新抓取。');
      return;
    }
    setCapturing(true);
    setCaptureHint(null);
    try {
      const capture = await captureClip(url);
      if (capture.ok) {
        const data: ClipCaptureSuccess = capture;
        if (data.content_extracted && data.content_markdown.trim()) {
          await onSaveField(obj, 'payload.content', data.content_markdown);
          if (data.title) {
            // 仅当当前标题是 hostname 兜底时替换，避免覆盖用户手写标题。
            const currentTitle = typeof obj.payload?.title === 'string' ? String(obj.payload.title).trim() : '';
            const host = clipSiteNameOf(obj);
            if (host && currentTitle === host) {
              await onSaveField(obj, 'payload.title', data.title.slice(0, 120));
            }
          }
          if (data.site_name && !siteName.trim()) {
            await onSaveField(obj, 'payload.site_name', data.site_name.slice(0, 120));
          }
          setCaptureHint('已重新抓取并更新离线快照。');
        } else {
          setCaptureHint('抓取成功，但页面没有可提取的正文（可能是非文章页）。');
        }
      } else {
        setCaptureHint(`重新抓取失败（${capture.reason}）：${capture.message}`);
      }
    } catch (err) {
      setCaptureHint(
        `重新抓取失败：${err instanceof Error ? err.message : '抓取服务不可达'}`
      );
    } finally {
      setCapturing(false);
    }
  };

  /** reviewed_at 走 human patch（优先 onMarkReviewed，回退 onSaveField）。 */
  const toggleReviewed = () => {
    const next = reviewed ? null : new Date().toISOString();
    if (onMarkReviewed) {
      void onMarkReviewed(obj, next);
      return;
    }
    void patchField('payload.reviewed_at', next);
  };

  const commitHighlight = () => {
    const next = appendClipKeyPoint(keyPoints, draft);
    if (!next) {
      setHint(draft.trim() ? '该摘录已存在，无需重复添加。' : null);
      return;
    }
    setDraft('');
    setHint(null);
    void patchField('payload.key_points', next);
  };

  /** 导出这条剪藏为 Markdown（高亮 + 快照 + 来源，Blob 下载）。 */
  const exportMarkdown = () => {
    triggerFileDownload(`${clipSlugOf(title)}.md`, buildClipMarkdown(obj), 'text/markdown;charset=utf-8');
  };

  return (
    <div className={`space-y-5 ${className}`}>
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 -ml-2 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
        返回剪藏列表
      </button>

      {/* Title + reviewed toggle */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <h2 className={`${DESIGN_TYPE_SCALE.detailTitle} text-ink min-w-0`}>{title}</h2>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={exportMarkdown}
              aria-label="导出这条剪藏为 Markdown"
              title="导出 Markdown（高亮摘录 + 离线快照 + 来源信息）"
              className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              导出 Markdown
            </button>
            <button
              type="button"
              onClick={toggleReviewed}
              aria-pressed={reviewed}
              title={reviewed ? '取消已回看标记' : '标记为已回看'}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                reviewed
                  ? 'border-status-success/40 bg-status-success/10 text-status-success'
                  : 'border-line bg-surface text-ink-secondary hover:border-accent/50 hover:bg-accent-soft hover:text-accent'
              }`}
            >
              {reviewed ? (
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-status-neutral" aria-hidden="true" />
              )}
              {reviewed ? '已回看' : '标记已回看'}
            </button>
          </div>
        </div>

        {/* Quiet meta chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          <MetaChip icon={Globe} tone="muted" label={`来源站点：${siteName}`} title={`来源站点：${siteName}`}>
            <span className="max-w-[200px] truncate">{siteName}</span>
          </MetaChip>
          {safeUrl ? (
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[11px] leading-4 text-ink-secondary transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40`}
              title={`打开原文（新窗口）：${safeUrl}`}
              aria-label={`打开原文链接 ${safeUrl}`}
            >
              <LinkIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span className="max-w-[320px] truncate">{rawUrl}</span>
              <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
            </a>
          ) : (
            rawUrl && (
              <MetaChip icon={LinkIcon} tone="muted" label="来源链接" title="该来源不是安全的 http/https 链接，已禁止外跳">
                <span className="max-w-[220px] truncate">{rawUrl}</span>
              </MetaChip>
            )
          )}
          <MetaChip
            icon={Bookmark}
            tone={captured.explicit ? 'default' : 'muted'}
            label={`收藏时间 ${formatFullTime(captured.capturedAt)}`}
            title={
              captured.explicit
                ? `收藏时间（payload.captured_at）${formatFullTime(captured.capturedAt)}`
                : `收藏时间未知，使用创建时间 ${formatFullTime(captured.capturedAt)}`
            }
          >
            {formatShortTime(captured.capturedAt)}
          </MetaChip>
          {progress !== null && (
            <MetaChip
              icon={BookOpen}
              tone="muted"
              label={`阅读进度 ${Math.round(progress * 100)}%`}
              title={`阅读进度（payload.progress）${Math.round(progress * 100)}%`}
            >
              <span className="tabular-nums">已读 {Math.round(progress * 100)}%</span>
            </MetaChip>
          )}
          {reviewedAt && (
            <MetaChip
              icon={Clock}
              tone="accent"
              label={`回看于 ${formatFullTime(reviewedAt)}`}
              title={`回看于 ${formatFullTime(reviewedAt)}`}
            >
              回看于 {formatShortTime(reviewedAt)}
            </MetaChip>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <StatusBadge specUrn={obj.spec_urn} status={reviewed ? 'reviewed' : 'unreviewed'} />
          {/* ADR-010 存档徽标：已存档（content 非空）vs 仅链接 */}
          <span
            title={
              archived
                ? '已保存离线正文快照，原文变更/下线不影响回看'
                : '仅存了链接，没有离线快照：可在下方「重新抓取」或手动编辑正文'
            }
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] leading-4 font-medium ${
              archived
                ? 'border-status-success/40 bg-status-success/10 text-status-success'
                : 'border-line bg-surface-muted text-ink-muted'
            }`}
          >
            {archived ? (
              <>
                <BookOpen className="h-3 w-3" aria-hidden="true" />
                已存档
              </>
            ) : (
              <>
                <LinkIcon className="h-3 w-3" aria-hidden="true" />
                仅链接
              </>
            )}
          </span>
          <span className="text-[11px] leading-4 text-ink-muted tabular-nums">
            创建于 {formatFullTime(obj.created_at)} · 更新于 {formatFullTime(obj.updated_at)}
          </span>
        </div>

        {obj.tags.length > 0 && <TagRow tags={obj.tags} ariaLabel="剪藏标签" />}
      </div>

      {/* Highlights: full quote list, per-item remove + append input */}
      <section className={`space-y-2`}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
            <Bookmark className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            高亮摘录（{keyPoints.length}）
          </h3>
          {hint && <span className="text-[11px] text-ink-muted">{hint}</span>}
        </div>

        {keyPoints.length === 0 ? (
          <p className={`${RADIUS.card} ${BORDER.hairline} bg-surface px-3.5 py-3 text-xs text-ink-muted`}>
            还没有摘录，从原文里挑几句值得回看的话存进来。
          </p>
        ) : (
          <ul className="space-y-2">
            {keyPoints.map((highlight, index) => (
              <li
                key={`${index}-${highlight.slice(0, 24)}`}
                className={`group relative ${RADIUS.control} border-l-2 border-accent/50 bg-surface px-3.5 py-2.5`}
              >
                <blockquote className="whitespace-pre-wrap break-words text-[13px] leading-6 text-ink-secondary">
                  {highlight}
                </blockquote>
                {editable && (
                  <button
                    type="button"
                    aria-label={`删除摘录：${highlight.slice(0, 12)}${highlight.length > 12 ? '…' : ''}`}
                    title="删除该摘录"
                    disabled={busy}
                    onClick={() => void patchField('payload.key_points', removeClipKeyPointAt(keyPoints, index))}
                    className="absolute right-2 top-2 rounded-md p-1 text-ink-muted opacity-100 transition-colors hover:bg-surface-muted hover:text-red-600 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40 sm:opacity-0 sm:group-hover:opacity-100 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        {editable && (
          <div className="flex items-center gap-2">
            <input
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (hint) setHint(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  commitHighlight();
                }
              }}
              placeholder="追加高亮摘录，Enter 提交"
              aria-label="追加高亮摘录"
              disabled={busy}
              className={`min-w-0 flex-1 ${RADIUS.control} border border-line bg-surface px-3 py-2 text-[13px] text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none disabled:opacity-50`}
            />
            <button
              type="button"
              onClick={commitHighlight}
              disabled={busy || !draft.trim()}
              className={`inline-flex shrink-0 items-center gap-1.5 ${RADIUS.control} border border-line bg-surface px-3 py-2 text-xs font-medium text-ink-secondary transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-40`}
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              添加
            </button>
          </div>
        )}
      </section>

      {/* Snapshot: read-only shared markdown rendering + ADR-010 重新抓取 */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
            <BookOpen className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
            离线快照
          </h3>
          <div className="flex items-center gap-2">
            {captureHint && (
              <span
                className={`max-w-[280px] truncate text-[11px] ${
                  captureHint.startsWith('已重新抓取') ? 'text-status-success' : 'text-ink-muted'
                }`}
                title={captureHint}
              >
                {captureHint}
              </span>
            )}
            {editable && safeUrl && (
              <button
                type="button"
                onClick={() => void refetchContent()}
                disabled={capturing || busy}
                title="重新抓取原文并更新离线快照（正文用最新抓取结果替换）"
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-50 ${
                  archived
                    ? 'border-line bg-surface text-ink-secondary hover:border-accent/50 hover:bg-accent-soft hover:text-accent'
                    : 'border-accent/50 bg-accent-soft text-accent hover:border-accent'
                }`}
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${capturing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                重新抓取
              </button>
            )}
          </div>
        </div>
        {content.trim() ? (
          <div
            className={`${RADIUS.card} ${BORDER.hairline} bg-surface px-4 py-3 max-h-[720px] overflow-y-auto`}
          >
            <MarkdownRenderer markdown={content} />
          </div>
        ) : (
          <div
            className={`${RADIUS.card} ${BORDER.hairline} bg-surface px-3.5 py-3 text-xs text-ink-muted space-y-2`}
          >
            <p className="flex items-center gap-1.5">
              <LinkIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              这条剪藏只有链接，还没有离线快照：点上方「重新抓取」存档正文，或
              通过字段编辑手动粘贴正文。
            </p>
            {safeUrl && (
              <p className="text-ink-muted/80">原文可在新窗口打开：{safeUrl}</p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
