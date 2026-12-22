import React from 'react';
import {
  Check,
  Lock,
  ExternalLink,
  ArrowUpRight,
  Image as ImageIcon,
  ShieldAlert,
} from 'lucide-react';
import {
  SPEC_URNS,
  type BlobRecord,
  type ShiguangObject,
  type SubtaskItem,
  type TaskArtifactItem,
} from '@shiguang/core';
import {
  MEDIA_KIND_LABELS,
  MATURITY_LABELS,
  PRIORITY_LABELS,
  TASK_STATE_LABELS,
  TODO_STATUS_LABELS,
  formatShortTime,
  getObjectTitle,
  getSpecLabel,
} from '../utils/format';

export interface ObjectCardProps {
  obj: ShiguangObject;
  blobsById: Record<string, BlobRecord>;
  selected: boolean;
  onSelect: (obj: ShiguangObject) => void;
  onToggleTodoDone: (obj: ShiguangObject) => void;
  onToggleSubtask: (obj: ShiguangObject, subtaskId: string) => void;
  onAdvanceIdea: (obj: ShiguangObject) => void;
  onApproveTask: (obj: ShiguangObject) => void;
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
    <div className="flex items-start justify-between gap-2 text-xs text-ink-muted">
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
          className="inline-flex items-center gap-1 text-xs text-accent whitespace-nowrap shrink-0 tabular-nums"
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
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted pt-1">
      {tags.map((tag, idx) => (
        <React.Fragment key={`${tag}-${idx}`}>
          {idx > 0 && <span aria-hidden="true">/</span>}
          <span>{tag}</span>
        </React.Fragment>
      ))}
    </div>
  );
}

function TodoCard({
  obj,
  selected,
  onSelect,
  onToggleTodoDone,
  onToggleSubtask,
}: ObjectCardProps) {
  const p = obj.payload;
  const isDone = p.status === 'done';
  const subtasks = Array.isArray(p.subtasks) ? (p.subtasks as SubtaskItem[]) : [];
  const doneCount = subtasks.filter((s) => s.done).length;
  const statusLabel = TODO_STATUS_LABELS[String(p.status ?? 'open')] ?? '待处理';
  const priorityLabel = p.priority ? PRIORITY_LABELS[String(p.priority)] : undefined;

  return (
    <article
      className={`group rounded-lg border bg-surface p-4 sm:p-5 transition-colors cursor-pointer ${
        selected
          ? 'border-accent'
          : 'border-line hover:border-line-strong'
      }`}
      onClick={() => onSelect(obj)}
    >
      <CardMetaHeader
        obj={obj}
        extra={[
          statusLabel,
          ...(priorityLabel && p.priority !== 'normal' ? [`优先级${priorityLabel}`] : []),
          ...(subtasks.length ? [`${doneCount}/${subtasks.length} 子任务`] : []),
        ]}
      />

      <div className="mt-2.5 flex items-start gap-3">
        <button
          type="button"
          aria-label={isDone ? `重新打开待办「${getObjectTitle(obj)}」` : `完成待办「${getObjectTitle(obj)}」`}
          onClick={(e) => {
            e.stopPropagation();
            onToggleTodoDone(obj);
          }}
          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
            isDone
              ? 'border-accent bg-accent text-white dark:text-slate-950'
              : 'border-line-strong bg-surface hover:border-accent'
          }`}
        >
          {isDone && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
        </button>

        <div className="min-w-0 flex-1 space-y-2">
          <h3
            className={`text-[15px] font-semibold leading-snug ${
              isDone ? 'line-through text-ink-muted' : 'text-ink'
            }`}
          >
            {getObjectTitle(obj)}
          </h3>
          {typeof p.notes === 'string' && p.notes && (
            <p className="text-sm text-ink-secondary line-clamp-2 leading-relaxed">{p.notes}</p>
          )}
          {subtasks.length > 0 && (
            <ul className="space-y-1.5 pt-1">
              {subtasks.slice(0, 3).map((st) => (
                <li key={st.id} className="flex items-start gap-2 text-sm">
                  <button
                    type="button"
                    aria-label={`切换子任务「${st.text}」`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleSubtask(obj, st.id);
                    }}
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                      st.done
                        ? 'border-accent bg-accent text-white dark:text-slate-950'
                        : 'border-line-strong bg-surface hover:border-accent'
                    }`}
                  >
                    {st.done && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                  </button>
                  <span className={st.done ? 'line-through text-ink-muted' : 'text-ink-secondary'}>
                    {st.text}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <TagLine tags={obj.tags} />
        </div>
      </div>
    </article>
  );
}

function NoteCard({ obj, blobsById, selected, onSelect }: ObjectCardProps) {
  const p = obj.payload;
  const mediaRefs = Array.isArray(p.media_refs) ? (p.media_refs as string[]) : [];
  const firstBlob = mediaRefs[0] ? blobsById[mediaRefs[0]] : undefined;
  const keyPoints = Array.isArray(p.key_points) ? (p.key_points as string[]) : [];

  return (
    <article
      className={`rounded-lg border bg-surface p-4 sm:p-5 transition-colors cursor-pointer ${
        selected ? 'border-accent' : 'border-line hover:border-line-strong'
      }`}
      onClick={() => onSelect(obj)}
    >
      <CardMetaHeader
        obj={obj}
        extra={[...(typeof p.category === 'string' && p.category ? [p.category] : [])]}
      />
      <div className="mt-2.5 flex flex-col sm:flex-row gap-4">
        <div className="min-w-0 flex-1 space-y-2">
          <h3 className="text-[15px] font-semibold leading-snug text-ink">{getObjectTitle(obj)}</h3>
          {typeof p.summary === 'string' && p.summary && (
            <p className="text-sm text-ink-secondary leading-relaxed line-clamp-2">{p.summary}</p>
          )}
          {keyPoints.length > 0 && (
            <ul className="space-y-1 text-xs text-ink-muted list-disc pl-4">
              {keyPoints.slice(0, 2).map((kp, idx) => (
                <li key={idx} className="leading-relaxed">
                  {kp}
                </li>
              ))}
            </ul>
          )}
          <TagLine tags={obj.tags} />
        </div>
        {firstBlob?.data_url && (
          <ImageWithFallback
            src={firstBlob.data_url}
            alt={firstBlob.filename || getObjectTitle(obj)}
            className="w-full sm:w-32 h-24 rounded-md shrink-0 border border-line"
          />
        )}
      </div>
    </article>
  );
}

function MediaCard({ obj, blobsById, selected, onSelect }: ObjectCardProps) {
  const p = obj.payload;
  const mediaRefs = Array.isArray(p.media_refs) ? (p.media_refs as string[]) : [];
  const firstBlob = mediaRefs[0] ? blobsById[mediaRefs[0]] : undefined;
  const kindLabel = MEDIA_KIND_LABELS[String(p.media_kind ?? 'photo')] ?? '媒体';

  return (
    <article
      className={`overflow-hidden rounded-lg border bg-surface transition-colors cursor-pointer ${
        selected ? 'border-accent' : 'border-line hover:border-line-strong'
      }`}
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
        <h3 className="text-[15px] font-semibold leading-snug text-ink">{getObjectTitle(obj)}</h3>
        {typeof p.caption === 'string' && p.caption && (
          <p className="text-sm text-ink-secondary line-clamp-2 leading-relaxed">{p.caption}</p>
        )}
        {typeof p.ocr_text === 'string' && p.ocr_text && (
          <p className="font-mono text-xs text-ink-muted line-clamp-2 bg-surface-muted rounded px-2.5 py-1.5">
            {p.ocr_text}
          </p>
        )}
        <TagLine tags={obj.tags} />
      </div>
    </article>
  );
}

function IdeaCard({ obj, selected, onSelect, onAdvanceIdea }: ObjectCardProps) {
  const p = obj.payload;
  const maturity = String(p.maturity ?? 'spark');
  const maturityLabel = MATURITY_LABELS[maturity] ?? '火花';
  const nextLabel = maturity === 'spark' ? '推进至孵化中' : maturity === 'growing' ? '标记为可立项' : null;

  return (
    <article
      className={`rounded-lg border bg-surface p-4 sm:p-5 transition-colors cursor-pointer space-y-2.5 ${
        selected ? 'border-accent' : 'border-line hover:border-line-strong'
      }`}
      onClick={() => onSelect(obj)}
    >
      <CardMetaHeader obj={obj} extra={[`成熟度：${maturityLabel}`]} />
      <h3 className="text-[15px] font-semibold leading-snug text-ink">{getObjectTitle(obj)}</h3>
      {typeof p.body === 'string' && p.body && (
        <p className="text-sm text-ink-secondary leading-relaxed line-clamp-3">{p.body}</p>
      )}
      {typeof p.next_question === 'string' && p.next_question && (
        <p className="text-xs text-ink-muted">待验证：{p.next_question}</p>
      )}
      <div className="flex items-center justify-between gap-3 pt-1">
        <TagLine tags={obj.tags} />
        {nextLabel && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onAdvanceIdea(obj);
            }}
            className="text-xs font-medium text-accent hover:text-accent-hover whitespace-nowrap shrink-0"
          >
            {nextLabel}
          </button>
        )}
      </div>
    </article>
  );
}

function TaskCard({ obj, selected, onSelect, onApproveTask }: ObjectCardProps) {
  const p = obj.payload;
  const state = String(p.state ?? 'queued');
  const stateLabel = TASK_STATE_LABELS[state] ?? state;
  const artifacts = Array.isArray(p.artifacts) ? (p.artifacts as TaskArtifactItem[]) : [];

  return (
    <article
      className={`rounded-lg border bg-surface p-4 sm:p-5 transition-colors cursor-pointer space-y-2.5 ${
        selected ? 'border-accent' : 'border-line hover:border-line-strong'
      }`}
      onClick={() => onSelect(obj)}
    >
      <CardMetaHeader
        obj={obj}
        extra={[
          stateLabel,
          ...(typeof p.permission_scope === 'string' ? [`权限 ${p.permission_scope}`] : []),
        ]}
      />
      <h3 className="text-[15px] font-semibold leading-snug text-ink">{getObjectTitle(obj)}</h3>
      {typeof p.goal === 'string' && p.goal && (
        <p className="text-sm text-ink-secondary leading-relaxed line-clamp-2">{p.goal}</p>
      )}
      {typeof p.summary === 'string' && p.summary && (
        <p className="text-xs text-ink-muted leading-relaxed">{p.summary}</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2 text-xs text-ink-muted font-mono">
          {artifacts.map((a, idx) => (
            <span key={idx}>{a.name}</span>
          ))}
        </div>
        {state === 'awaiting_approval' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onApproveTask(obj);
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

function ClipCard({ obj, selected, onSelect }: ObjectCardProps) {
  const p = obj.payload;
  const highlights = Array.isArray(p.highlights) ? (p.highlights as string[]) : [];
  const sourceUrl = typeof p.source_url === 'string' ? p.source_url : '';

  return (
    <article
      className={`rounded-lg border bg-surface p-4 sm:p-5 transition-colors cursor-pointer space-y-2 ${
        selected ? 'border-accent' : 'border-line hover:border-line-strong'
      }`}
      onClick={() => onSelect(obj)}
    >
      <CardMetaHeader
        obj={obj}
        extra={[...(typeof p.site_name === 'string' && p.site_name ? [p.site_name] : [])]}
      />
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-[15px] font-semibold leading-snug text-ink">{getObjectTitle(obj)}</h3>
        {sourceUrl && (
          <a
            href={sourceUrl}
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
      {typeof p.snapshot_md === 'string' && p.snapshot_md && (
        <p className="text-sm text-ink-secondary line-clamp-2 leading-relaxed">{p.snapshot_md}</p>
      )}
      {highlights[0] && (
        <p className="text-xs text-ink-muted line-clamp-1">摘录：{highlights[0]}</p>
      )}
      <TagLine tags={obj.tags} />
    </article>
  );
}

/**
 * Fallback read-only renderer for unknown third-party or higher-version specs.
 * Preserves unknown fields verbatim per Shiguang Protobuf-inspired evolution rules.
 */
function UnknownSpecFallbackCard({ obj, selected, onSelect }: ObjectCardProps) {
  return (
    <article
      className={`rounded-lg border border-dashed bg-surface p-4 sm:p-5 transition-colors cursor-pointer space-y-2 ${
        selected ? 'border-accent' : 'border-line-strong hover:border-accent'
      }`}
      onClick={() => onSelect(obj)}
    >
      <CardMetaHeader obj={obj} extra={['只读降级渲染', `v${obj.schema_version}`]} />
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-[15px] font-semibold leading-snug text-ink">{getObjectTitle(obj)}</h3>
        <ArrowUpRight className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
      </div>
      <p className="font-mono text-xs text-ink-muted truncate">{obj.spec_urn}</p>
      <pre className="font-mono text-xs text-ink-secondary bg-surface-muted rounded p-2.5 overflow-x-auto max-h-24">
        {JSON.stringify(obj.payload, null, 2)}
      </pre>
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
};

export function ObjectCard(props: ObjectCardProps) {
  const Renderer = RENDERER_REGISTRY[props.obj.spec_urn] ?? UnknownSpecFallbackCard;
  return <Renderer {...props} />;
}
