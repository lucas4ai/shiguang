import React from 'react';
import {
  Ban,
  CalendarDays,
  Check,
  ChevronRight,
  Clock,
  Flag,
  Lock,
  ExternalLink,
  ArrowUpRight,
  Image as ImageIcon,
  MapPin,
  Phone,
  Pin,
  Play,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react';
import {
  SPEC_URNS,
  normalizeTodoStatus,
  type BlobRecord,
  type ShiguangObject,
  type TaskArtifactItem,
  type TodoStatus,
} from '@shiguang/core';
import {
  CONTACT_STATUS_LABELS,
  EVENT_STATUS_LABELS,
  MEDIA_KIND_LABELS,
  MATURITY_LABELS,
  NOTE_STATUS_LABELS,
  PRIORITY_LABELS,
  TASK_STATE_LABELS,
  TODO_STATUS_LABELS,
  formatDueMeta,
  formatShortTime,
  getObjectTitle,
  getSpecLabel,
} from '../utils/format';
import { TYPE_SCALE } from '../utils/typography';
import { countNoteWords, estimateReadingMinutes, stripMarkdown } from '../utils/markdown';
import { safeExternalUrl } from '../features/clip/clipUtils';
import { countNestedSubtasks, readNestedSubtasks } from '../features/todo/todoUtils';
import { SubtaskList } from './todo/SubtaskList';

export interface ObjectCardProps {
  obj: ShiguangObject;
  blobsById: Record<string, BlobRecord>;
  onSelect: (obj: ShiguangObject) => void;
  onSetTodoStatus: (obj: ShiguangObject, next: TodoStatus) => void | Promise<void>;
  onToggleSubtask: (obj: ShiguangObject, subtaskId: string) => void | Promise<void>;
  /** 子任务就地重命名（层级视图）；缺省时点击子任务文本切换完成态。 */
  onRenameSubtask?: (obj: ShiguangObject, subtaskId: string, text: string) => void | Promise<void>;
  onAdvanceIdea?: (obj: ShiguangObject) => void | Promise<void>;
  onApproveTask?: (obj: ShiguangObject) => void | Promise<void>;
  onDelete?: (obj: ShiguangObject) => void | Promise<void>;
  compactBoard?: boolean;
}

function ImageWithFallback({
  src,
  alt,
  className = '',
}: {
  src?: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = React.useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-2 bg-surface-muted text-ink-muted ${className}`}
      >
        <ImageIcon className="w-5 h-5" aria-hidden="true" />
        <span className="text-xs truncate max-w-[90%]">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover bg-surface-muted ${className}`}
    />
  );
}

function CardMetaHeader({ obj, extra }: { obj: ShiguangObject; extra?: string[] }) {
  const lockedCount = Object.keys(obj.field_locks ?? {}).filter(
    (k) => obj.field_locks[k]?.locked_by === 'human'
  ).length;

  const segments = [
    getSpecLabel(obj.spec_urn),
    ...(extra ?? []),
    formatShortTime(obj.updated_at),
  ].filter(Boolean);

  return (
    <div className={`flex items-start justify-between gap-2 ${TYPE_SCALE.rowMeta} text-ink-muted`}>
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0 tabular-nums">
        {segments.map((seg, i) => (
          <React.Fragment key={`${seg}-${i}`}>
            {i > 0 && <span aria-hidden="true">·</span>}
            <span className={i === 0 ? 'font-medium text-ink-secondary' : 'whitespace-nowrap'}>{seg}</span>
          </React.Fragment>
        ))}
        {obj.privacy?.local_only && (
          <>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">仅本地</span>
          </>
        )}
      </div>
      {lockedCount > 0 && (
        <span
          className={`inline-flex items-center gap-1 ${TYPE_SCALE.rowMeta} text-accent whitespace-nowrap shrink-0 tabular-nums`}
          title={`已有 ${lockedCount} 个字段由人工锁定，AI 重解析时不会覆盖`}
        >
          <Lock className="w-3 h-3" aria-hidden="true" />
          已锁 {lockedCount}
        </span>
      )}
    </div>
  );
}

function TagLine({ tags }: { tags: string[] }) {
  if (!tags?.length) return null;
  return (
    <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 ${TYPE_SCALE.rowMeta} text-ink-muted pt-1`}>
      {tags.map((tag, idx) => (
        <React.Fragment key={`${tag}-${idx}`}>
          {idx > 0 && <span aria-hidden="true">/</span>}
          <span>{tag}</span>
        </React.Fragment>
      ))}
    </div>
  );
}

const TODO_PRIORITY_TEXT: Record<string, string> = {
  urgent: 'text-rose-600 dark:text-rose-400',
  high: 'text-amber-600 dark:text-amber-400',
  normal: 'text-ink-muted/75',
  low: 'text-ink-muted/65',
};

function TodoCard({
  obj,
  onSelect,
  onSetTodoStatus,
  onToggleSubtask,
  onRenameSubtask,
  onDelete,
  compactBoard = false,
}: ObjectCardProps) {
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [subtasksOpen, setSubtasksOpen] = React.useState(false);
  const p = obj.payload;
  const status = normalizeTodoStatus(p.status);
  const isDone = status === 'done';
  const isCancelled = status === 'cancelled';
  const isClosed = isDone || isCancelled;
  const subtasks = readNestedSubtasks(p.subtasks);
  const { done: doneCount, total: subtaskTotal } = countNestedSubtasks(subtasks);
  const progress = subtaskTotal ? Math.round((doneCount / subtaskTotal) * 100) : 0;
  const statusLabel = TODO_STATUS_LABELS[status] ?? TODO_STATUS_LABELS.open;
  const priorityKey = typeof p.priority === 'string' && p.priority ? p.priority : 'normal';
  const priorityLabel = PRIORITY_LABELS[priorityKey] ?? priorityKey;
  const dueRaw = typeof p.due_at === 'string' && p.due_at ? p.due_at : null;
  const dueMeta = dueRaw ? formatDueMeta(dueRaw) : null;
  const dueOverdue = Boolean(dueMeta?.overdue && !isClosed);
  const dueSoon = Boolean(dueMeta?.soon && !isClosed && !dueMeta.overdue);
  const dueText = dueRaw
    ? isClosed
      ? formatShortTime(dueRaw)
      : dueMeta
        ? dueMeta.overdue
          ? `逾期：${dueMeta.text}`
          : compactBoard
            ? dueMeta.text
            : `截止 ${dueMeta.text}`
        : compactBoard
          ? formatShortTime(dueRaw)
          : `截止 ${formatShortTime(dueRaw)}`
    : null;
  const lockedCount = Object.keys(obj.field_locks ?? {}).filter(
    (k) => obj.field_locks[k]?.locked_by === 'human'
  ).length;

  const quickActions: Array<{
    label: string;
    next: TodoStatus;
    icon: React.ComponentType<{ className?: string }>;
  }> = [];
  if (status === 'open') quickActions.push({ label: '开始', next: 'in_progress', icon: Play });
  if (status === 'in_progress') quickActions.push({ label: '完成', next: 'done', icon: Check });
  if (status === 'done' || status === 'cancelled') {
    quickActions.push({ label: '重新打开', next: 'open', icon: RotateCcw });
  }
  if (status !== 'cancelled') quickActions.push({ label: '取消', next: 'cancelled', icon: Ban });

  const priorityTone = isClosed
    ? 'text-ink-muted/65'
    : TODO_PRIORITY_TEXT[priorityKey] ?? TODO_PRIORITY_TEXT.normal;

  return (
    <article
      className={`group cursor-pointer rounded-xl border border-line bg-surface ${
        compactBoard ? 'p-3.5' : TYPE_SCALE.rowPadding
      } transition-colors hover:border-line-strong ${
        isCancelled ? 'opacity-80' : ''
      }`}
      onClick={() => onSelect(obj)}
      onMouseLeave={() => {
        if (confirmDelete) setConfirmDelete(false);
      }}
    >
      {!compactBoard && (
        <CardMetaHeader
          obj={obj}
          extra={[
            statusLabel,
            ...(subtaskTotal ? [`${doneCount}/${subtaskTotal} 子任务`] : []),
          ]}
        />
      )}

      <div className={`${compactBoard ? '' : 'mt-2.5 '}flex items-start gap-2.5`}>
        <button
          type="button"
          aria-label={
            isClosed
              ? `重新打开待办「${getObjectTitle(obj)}」`
              : `完成待办「${getObjectTitle(obj)}」`
          }
          onClick={(e) => {
            e.stopPropagation();
            onSetTodoStatus(obj, isClosed ? 'open' : 'done');
          }}
          className={`sg-card-check relative mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border transition-colors ${
            isDone
              ? 'border-accent bg-accent text-white dark:text-slate-950'
              : isCancelled
                ? 'border-line-strong bg-surface-muted text-ink-muted hover:border-accent'
                : status === 'in_progress'
                  ? 'border-accent bg-accent-soft/80 hover:bg-accent-soft'
                  : priorityKey === 'urgent'
                    ? 'border-rose-400/90 dark:border-rose-500/80 bg-surface hover:bg-rose-50 dark:hover:bg-rose-950/30'
                    : priorityKey === 'high'
                      ? 'border-amber-400/90 dark:border-amber-500/80 bg-surface hover:bg-amber-50 dark:hover:bg-amber-950/30'
                      : 'border-line-strong bg-surface hover:border-accent'
          }`}
        >
          {isDone && <Check className="w-2.5 h-2.5 stroke-[3]" />}
          {isCancelled && <Ban className="w-2.5 h-2.5" />}
          {status === 'in_progress' && <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />}
        </button>

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <h3
              className={`min-w-0 ${compactBoard ? 'text-[14px] leading-[21px] font-medium' : TYPE_SCALE.cardTitle} ${
                isDone || isCancelled ? 'line-through text-ink-muted/75' : 'text-ink'
              }`}
            >
              {getObjectTitle(obj)}
            </h3>
            {!compactBoard && priorityKey !== 'normal' && (
              <span
                title={`优先级：${priorityLabel}`}
                className={`inline-flex shrink-0 items-center gap-1 pt-0.5 text-[12px] font-medium ${priorityTone}`}
              >
                <Flag
                  className={`w-3 h-3 ${
                    priorityKey === 'urgent' || priorityKey === 'high' ? 'fill-current' : ''
                  }`}
                  aria-hidden="true"
                />
                {priorityLabel}
              </span>
            )}
          </div>
          {(dueRaw || (compactBoard && (priorityKey !== 'normal' || lockedCount > 0)) || (!compactBoard && status === 'in_progress')) && (
            <div className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 ${TYPE_SCALE.rowMeta}`}>
              {!compactBoard && status === 'in_progress' && (
                <span className="inline-flex items-center gap-1 text-accent font-medium">
                  <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
                  进行中
                </span>
              )}
              {compactBoard && priorityKey !== 'normal' && (
                <span
                  title={`优先级：${priorityLabel}`}
                  className={`inline-flex shrink-0 items-center gap-1 font-medium ${priorityTone}`}
                >
                  <Flag
                    className={`w-3 h-3 ${
                      priorityKey === 'urgent' || priorityKey === 'high' ? 'fill-current' : ''
                    }`}
                    aria-hidden="true"
                  />
                  {priorityLabel}
                </span>
              )}
              {dueRaw && dueText && (
                <span
                  className={`inline-flex items-center gap-1 tabular-nums ${
                    isClosed
                      ? 'text-ink-muted/65'
                      : dueOverdue
                        ? 'text-rose-600 dark:text-rose-400 font-medium'
                        : dueSoon
                          ? 'text-accent font-medium'
                          : 'text-ink-muted'
                  }`}
                >
                  <Clock className="w-3 h-3" aria-hidden="true" />
                  {dueText}
                </span>
              )}
              {compactBoard && lockedCount > 0 && (
                <span
                  className="inline-flex items-center gap-0.5 text-ink-muted/75 tabular-nums ml-auto"
                  title={`已有 ${lockedCount} 个字段由人工锁定，AI 重解析时不会覆盖`}
                >
                  <Lock className="w-3 h-3" aria-hidden="true" />
                  {lockedCount}
                </span>
              )}
            </div>
          )}
          {typeof p.notes === 'string' && p.notes && (
            <p className="text-[13px] leading-5 text-ink-secondary line-clamp-2">{p.notes}</p>
          )}
          {subtaskTotal > 0 && (
            <div className="space-y-1 pt-1" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                data-card-subtask-toggle={obj.object_id}
                aria-expanded={subtasksOpen}
                aria-label={`${subtasksOpen ? '折叠' : '展开'}子任务「${getObjectTitle(obj)}」`}
                onClick={() => setSubtasksOpen((open) => !open)}
                className={`inline-flex items-center gap-1.5 rounded-md py-0.5 pr-1 text-left ${TYPE_SCALE.rowMeta} text-ink-muted tabular-nums transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40`}
              >
                <ChevronRight
                  className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${subtasksOpen ? 'rotate-90' : ''}`}
                  aria-hidden="true"
                />
                <span>
                  {doneCount}/{subtaskTotal} 子任务
                </span>
                <span
                  className="h-1 w-20 overflow-hidden rounded-full bg-surface-muted"
                  role="progressbar"
                  aria-valuenow={progress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="子任务完成进度"
                >
                  <span
                    className="block h-full rounded-full bg-accent transition-[width]"
                    style={{ width: `${progress}%` }}
                  />
                </span>
              </button>
              {subtasksOpen && (
                <div data-card-subtasks={obj.object_id} className="rounded-md border border-line/70 bg-canvas/60 px-1.5 py-1">
                  <SubtaskList
                    subtasks={subtasks}
                    onToggle={(id) => void onToggleSubtask(obj, id)}
                    onRename={
                      onRenameSubtask ? (id, text) => void onRenameSubtask(obj, id, text) : undefined
                    }
                    size="compact"
                  />
                </div>
              )}
            </div>
          )}
          <TagLine tags={obj.tags} />
          {(quickActions.length > 0 || onDelete) && (
            <div
              className={`flex flex-wrap items-center gap-1.5 pt-1 transition-opacity ${
                confirmDelete
                  ? 'opacity-100'
                  : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              {confirmDelete ? (
                <>
                  <button
                    type="button"
                    aria-label={`确认删除「${getObjectTitle(obj)}」`}
                    onClick={() => {
                      setConfirmDelete(false);
                      void onDelete?.(obj);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-2 py-1 text-[12px] font-medium text-rose-600 dark:text-rose-400 transition-colors hover:bg-rose-100 dark:hover:bg-rose-900/50"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                    确认删除
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="inline-flex items-center rounded-md border border-line px-2 py-1 text-[12px] text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink"
                  >
                    取消
                  </button>
                </>
              ) : (
                <>
                  {quickActions.map((action) => {
                    const ActionIcon = action.icon;
                    return (
                      <button
                        key={action.next}
                        type="button"
                        onClick={() => onSetTodoStatus(obj, action.next)}
                        className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[12px] font-medium text-ink-secondary transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent"
                      >
                        <ActionIcon className="w-3 h-3" aria-hidden="true" />
                        {action.label}
                      </button>
                    );
                  })}
                  {onDelete && (
                    <button
                      type="button"
                      aria-label={`删除「${getObjectTitle(obj)}」`}
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[12px] font-medium text-ink-muted transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:hover:border-rose-800 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                      删除
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

function NoteCard({ obj, blobsById, onSelect }: ObjectCardProps) {
  const p = obj.payload;
  const mediaRefs = Array.isArray(p.media_refs) ? (p.media_refs as string[]) : [];
  const coverRef = typeof p.cover_ref === 'string' && p.cover_ref ? p.cover_ref : null;
  const coverBlob = (coverRef ? blobsById[coverRef] : undefined) ??
    (mediaRefs[0] ? blobsById[mediaRefs[0]] : undefined);
  const keyPoints = Array.isArray(p.key_points) ? (p.key_points as string[]) : [];
  const pinnedAt = typeof p.pinned_at === 'string' && p.pinned_at ? p.pinned_at : null;
  const pinned = pinnedAt !== null;
  const summary = typeof p.summary === 'string' && p.summary.trim()
    ? p.summary
    : typeof p.content === 'string'
      ? stripMarkdown(p.content).slice(0, 140)
      : '';
  const wordCount = typeof p.word_count === 'number'
    ? p.word_count
    : typeof p.content === 'string'
      ? countNoteWords(p.content)
      : 0;
  const readingMinutes = typeof p.reading_minutes === 'number'
    ? p.reading_minutes
    : estimateReadingMinutes(wordCount);
  const noteStatus = typeof p.status === 'string' ? p.status : 'draft';
  const aliases = Array.isArray(p.aliases)
    ? (p.aliases as unknown[]).filter((item): item is string => typeof item === 'string' && Boolean(item))
    : [];

  return (
    <article
      className="cursor-pointer rounded-lg border border-line bg-surface p-4 transition-colors hover:border-line-strong sm:p-5"
      onClick={() => onSelect(obj)}
    >
      <CardMetaHeader
        obj={obj}
        extra={[
          ...(pinned ? ['置顶'] : []),
          NOTE_STATUS_LABELS[noteStatus] ?? NOTE_STATUS_LABELS.draft,
          ...(typeof p.category === 'string' && p.category ? [p.category] : []),
          ...(wordCount > 0 ? [`${wordCount} 字 · 约 ${readingMinutes} 分钟`] : []),
        ]}
      />
      <div className="mt-2.5 flex flex-col sm:flex-row gap-4">
        <div className="min-w-0 flex-1 space-y-2">
          <h3 className={`${TYPE_SCALE.cardTitle} flex items-center gap-1.5 text-ink`}>
            {pinned && <Pin className="w-3.5 h-3.5 shrink-0 text-accent" aria-label="已置顶" />}
            <span className="truncate">{getObjectTitle(obj)}</span>
          </h3>
          {summary && (
            <p className="text-[13px] leading-5 text-ink-secondary line-clamp-2">{summary}</p>
          )}
          {keyPoints.length > 0 && (
            <ul className={`space-y-1 ${TYPE_SCALE.rowMeta} text-ink-muted list-disc pl-4`}>
              {keyPoints.slice(0, 2).map((kp, idx) => (
                <li key={idx} className="leading-relaxed">
                  {kp}
                </li>
              ))}
            </ul>
          )}
          {aliases.length > 0 && (
            <p className={`${TYPE_SCALE.rowMeta} text-ink-muted truncate`}>
              别名：{aliases.join(' / ')}
            </p>
          )}
          <TagLine tags={obj.tags} />
        </div>
        {coverBlob?.data_url && (
          <ImageWithFallback
            src={coverBlob.data_url}
            alt={coverBlob.filename || getObjectTitle(obj)}
            className="w-full sm:w-32 h-24 rounded-md shrink-0 border border-line"
          />
        )}
      </div>
    </article>
  );
}

function MediaCard({ obj, blobsById, onSelect }: ObjectCardProps) {
  const p = obj.payload;
  const mediaRefs = Array.isArray(p.media_refs) ? (p.media_refs as string[]) : [];
  const firstBlob = mediaRefs[0] ? blobsById[mediaRefs[0]] : undefined;
  const kindLabel = MEDIA_KIND_LABELS[String(p.media_kind ?? 'photo')] ?? '媒体';

  return (
    <article
      className="cursor-pointer overflow-hidden rounded-lg border border-line bg-surface transition-colors hover:border-line-strong"
      onClick={() => onSelect(obj)}
    >
      {firstBlob && (
        <div className="border-b border-line bg-surface-muted">
          {firstBlob.mime_type.startsWith('audio/') && firstBlob.data_url ? (
            <div className="p-4" onClick={(e) => e.stopPropagation()}>
              <audio controls src={firstBlob.data_url} className="w-full h-9" />
            </div>
          ) : (
            <ImageWithFallback
              src={firstBlob.data_url}
              alt={getObjectTitle(obj)}
              className="w-full h-44 sm:h-48"
            />
          )}
        </div>
      )}
      <div className="p-4 sm:p-5 space-y-2">
        <CardMetaHeader obj={obj} extra={[kindLabel]} />
        <h3 className={`${TYPE_SCALE.cardTitle} text-ink`}>{getObjectTitle(obj)}</h3>
        {typeof p.caption === 'string' && p.caption && (
          <p className="text-[13px] leading-5 text-ink-secondary line-clamp-2">{p.caption}</p>
        )}
        {typeof p.ocr_text === 'string' && p.ocr_text && (
          <p className={`font-mono ${TYPE_SCALE.rowMeta} text-ink-muted line-clamp-2 bg-surface-muted rounded px-2.5 py-1.5`}>
            {p.ocr_text}
          </p>
        )}
        <TagLine tags={obj.tags} />
      </div>
    </article>
  );
}

function IdeaCard({ obj, onSelect, onAdvanceIdea }: ObjectCardProps) {
  const p = obj.payload;
  const status = String(p.status ?? 'spark');
  const statusLabel = MATURITY_LABELS[status] ?? '火花';
  const nextLabel = status === 'spark' ? '推进至孵化中' : status === 'growing' ? '标记为可立项' : null;

  return (
    <article
      className="cursor-pointer space-y-2.5 rounded-lg border border-line bg-surface p-4 transition-colors hover:border-line-strong sm:p-5"
      onClick={() => onSelect(obj)}
    >
      <CardMetaHeader obj={obj} extra={[`成熟度：${statusLabel}`]} />
      <h3 className={`${TYPE_SCALE.cardTitle} text-ink`}>{getObjectTitle(obj)}</h3>
      {typeof p.content === 'string' && p.content && (
        <p className="text-[13px] leading-5 text-ink-secondary line-clamp-2" title={typeof p.content === 'string' ? p.content.slice(0, 200) : undefined}>{p.content}</p>
      )}
      {typeof p.next_question === 'string' && p.next_question && (
        <p className={`${TYPE_SCALE.rowMeta} text-ink-muted`}>待验证：{p.next_question}</p>
      )}
      <div className="flex items-center justify-between gap-3 pt-1">
        <TagLine tags={obj.tags} />
        {nextLabel && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onAdvanceIdea?.(obj);
            }}
            className="inline-flex min-h-6 items-center text-xs font-medium text-accent hover:text-accent-hover whitespace-nowrap shrink-0 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            {nextLabel}
          </button>
        )}
      </div>
    </article>
  );
}

function TaskCard({ obj, onSelect, onApproveTask }: ObjectCardProps) {
  const p = obj.payload;
  const taskStatus = String(p.status ?? 'queued');
  const statusLabel = TASK_STATE_LABELS[taskStatus] ?? taskStatus;
  const artifacts = Array.isArray(p.artifacts) ? (p.artifacts as TaskArtifactItem[]) : [];

  return (
    <article
      className="cursor-pointer space-y-2.5 rounded-lg border border-line bg-surface p-4 transition-colors hover:border-line-strong sm:p-5"
      onClick={() => onSelect(obj)}
    >
      <CardMetaHeader
        obj={obj}
        extra={[
          statusLabel,
          ...(typeof p.permission_scope === 'string' ? [`权限 ${p.permission_scope}`] : []),
        ]}
      />
      <h3 className={`${TYPE_SCALE.cardTitle} text-ink`}>{getObjectTitle(obj)}</h3>
      {typeof p.content === 'string' && p.content && (
        <p className="text-[13px] leading-5 text-ink-secondary leading-relaxed line-clamp-2">{p.content}</p>
      )}
      {typeof p.summary === 'string' && p.summary && (
        <p className={`${TYPE_SCALE.rowMeta} text-ink-muted leading-relaxed`}>{p.summary}</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className={`flex items-center gap-2 ${TYPE_SCALE.rowMeta} text-ink-muted font-mono`}>
          {artifacts.map((a, idx) => (
            <span key={idx}>{a.name}</span>
          ))}
        </div>
        {taskStatus === 'awaiting_approval' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onApproveTask?.(obj);
            }}
            className="inline-flex items-center gap-1 rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors whitespace-nowrap shrink-0"
          >
            <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
            授权并继续
          </button>
        )}
      </div>
    </article>
  );
}

function ClipCard({ obj, onSelect }: ObjectCardProps) {
  const p = obj.payload;
  const keyPoints = Array.isArray(p.key_points) ? (p.key_points as string[]) : [];
  const sourceUrl = typeof p.source_url === 'string' ? p.source_url : '';
  const safeUrl = safeExternalUrl(sourceUrl);

  return (
    <article
      className="cursor-pointer space-y-2 rounded-lg border border-line bg-surface p-4 transition-colors hover:border-line-strong sm:p-5"
      onClick={() => onSelect(obj)}
    >
      <CardMetaHeader
        obj={obj}
        extra={[...(typeof p.site_name === 'string' && p.site_name ? [p.site_name] : [])]}
      />
      <div className="flex items-start justify-between gap-3">
        <h3 className={`${TYPE_SCALE.cardTitle} text-ink`}>{getObjectTitle(obj)}</h3>
        {sourceUrl && safeUrl && (
          <a
            href={safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`打开原链接「${getObjectTitle(obj)}」`}
            onClick={(e) => e.stopPropagation()}
            className="text-ink-muted hover:text-accent shrink-0 p-1 -m-1"
          >
            <ExternalLink className="w-4 h-4" />
          </a>
        )}
      </div>
      {typeof p.content === 'string' && p.content && (
        <p className="text-[13px] leading-5 text-ink-secondary line-clamp-2">{p.content}</p>
      )}
      {keyPoints[0] && (
        <p className={`${TYPE_SCALE.rowMeta} text-ink-muted line-clamp-1`}>摘录：{keyPoints[0]}</p>
      )}
      <TagLine tags={obj.tags} />
    </article>
  );
}

/**
 * Fallback read-only renderer for unknown third-party or higher-version specs.
 * Preserves unknown fields verbatim per Shiguang Protobuf-inspired evolution rules.
 */
function UnknownSpecFallbackCard({ obj, onSelect }: ObjectCardProps) {
  return (
    <article
      className="cursor-pointer space-y-2 rounded-lg border border-dashed border-line-strong bg-surface p-4 transition-colors hover:border-accent sm:p-5"
      onClick={() => onSelect(obj)}
    >
      <CardMetaHeader obj={obj} extra={['只读降级渲染', `v${obj.schema_version}`]} />
      <div className="flex items-start justify-between gap-3">
        <h3 className={`${TYPE_SCALE.cardTitle} text-ink`}>{getObjectTitle(obj)}</h3>
        <ArrowUpRight className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
      </div>
      <p className={`font-mono ${TYPE_SCALE.rowMeta} text-ink-muted truncate`}>{obj.spec_urn}</p>
      <pre className={`font-mono ${TYPE_SCALE.rowMeta} text-ink-secondary bg-surface-muted rounded p-2.5 overflow-x-auto max-h-24`}>
        {JSON.stringify(obj.payload, null, 2)}
      </pre>
      <TagLine tags={obj.tags} />
    </article>
  );
}

function EventCard({ obj, onSelect }: ObjectCardProps) {
  const p = obj.payload;
  const status = typeof p.status === 'string' ? p.status : 'scheduled';
  const allDay = p.all_day === true;
  const location = typeof p.location === 'string' ? p.location.trim() : '';
  const startRaw = typeof p.start_at === 'string' ? p.start_at : '';
  const endRaw = typeof p.end_at === 'string' ? p.end_at : '';
  const closed = status === 'done' || status === 'cancelled';
  return (
    <article
      className="cursor-pointer space-y-2 rounded-lg border border-line bg-surface p-4 transition-colors hover:border-line-strong sm:p-5"
      onClick={() => onSelect(obj)}
    >
      <CardMetaHeader obj={obj} extra={[EVENT_STATUS_LABELS[status] ?? status]} />
      <div className="flex items-start justify-between gap-3">
        <h3 className={`${TYPE_SCALE.cardTitle} ${closed ? 'text-ink-muted line-through' : 'text-ink'}`}>
          {getObjectTitle(obj)}
        </h3>
        <CalendarDays className="mt-0.5 w-4 h-4 shrink-0 text-ink-muted" aria-hidden="true" />
      </div>
      <div className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 ${TYPE_SCALE.rowMeta} text-ink-muted tabular-nums`}>
        {startRaw && (
          <span className="inline-flex items-center gap-1">
            <Clock className="w-3 h-3" aria-hidden="true" />
            {allDay ? '全天' : formatShortTime(startRaw)}
            {endRaw && !allDay ? ` – ${formatShortTime(endRaw)}` : ''}
          </span>
        )}
        {location && (
          <span className="inline-flex items-center gap-1">
            <MapPin className="w-3 h-3" aria-hidden="true" />
            {location}
          </span>
        )}
      </div>
      <TagLine tags={obj.tags} />
    </article>
  );
}

function ContactCard({ obj, onSelect }: ObjectCardProps) {
  const p = obj.payload;
  const status = typeof p.status === 'string' ? p.status : 'active';
  const category = typeof p.category === 'string' ? p.category.trim() : '';
  const organization = typeof p.organization === 'string' ? p.organization.trim() : '';
  const phone = typeof p.phone === 'string' ? p.phone.trim() : '';
  const birthday = typeof p.birthday === 'string' ? p.birthday.trim() : '';
  return (
    <article
      className="cursor-pointer space-y-2 rounded-lg border border-line bg-surface p-4 transition-colors hover:border-line-strong sm:p-5"
      onClick={() => onSelect(obj)}
    >
      <CardMetaHeader obj={obj} extra={[CONTACT_STATUS_LABELS[status] ?? status]} />
      <div className="flex items-start justify-between gap-3">
        <h3 className={`${TYPE_SCALE.cardTitle} text-ink`}>{getObjectTitle(obj)}</h3>
        <Users className="mt-0.5 w-4 h-4 shrink-0 text-ink-muted" aria-hidden="true" />
      </div>
      <div className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 ${TYPE_SCALE.rowMeta} text-ink-muted`}>
        {category && <span>{category}</span>}
        {organization && <span>{organization}</span>}
        {phone && (
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Phone className="w-3 h-3" aria-hidden="true" />
            {phone}
          </span>
        )}
        {birthday && <span className="tabular-nums">生日 {birthday.slice(5)}</span>}
      </div>
      {typeof p.summary === 'string' && p.summary && (
        <p className="text-[13px] leading-5 text-ink-secondary line-clamp-2">{p.summary}</p>
      )}
      <TagLine tags={obj.tags} />
    </article>
  );
}

const RENDERER_REGISTRY: Record<string, React.ComponentType<ObjectCardProps>> = {
  [SPEC_URNS.TODO]: TodoCard,
  [SPEC_URNS.NOTE]: NoteCard,
  [SPEC_URNS.MEDIA]: MediaCard,
  [SPEC_URNS.IDEA]: IdeaCard,
  [SPEC_URNS.TASK]: TaskCard,
  [SPEC_URNS.CLIP]: ClipCard,
  [SPEC_URNS.EVENT]: EventCard,
  [SPEC_URNS.CONTACT]: ContactCard,
};

export function ObjectCard(props: ObjectCardProps) {
  const Renderer = RENDERER_REGISTRY[props.obj.spec_urn] ?? UnknownSpecFallbackCard;
  return <Renderer {...props} />;
}
