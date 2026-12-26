import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Database,
  Download,
  FileBox,
  FileText,
  Image as ImageIcon,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  Target,
  User,
  XCircle,
} from 'lucide-react';
import {
  TASK_PERMISSION_LABELS,
  TASK_STATE_LABELS,
  buildTaskLogLine,
  normalizeTaskState,
  splitTaskLogTimestamp,
  taskArtifactsOf,
  taskLogsOf,
  taskPermissionScopeOf,
  type BlobRecord,
  type ShiguangObject,
  type TaskArtifactItem,
  type TaskState,
} from '@shiguang/core';
import { MetaChip, SectionGroup, StatusBadge, TagRow } from '../shared';
import { formatFullTime, getObjectTitle } from '../../utils/format';
import { DESIGN_TYPE_SCALE } from '../../design';

export interface TaskDetailViewProps {
  obj: ShiguangObject;
  blobsById: Record<string, BlobRecord>;
  onBack: () => void;
  /** 授权并继续执行（等价 App 的 handleApproveTask）。 */
  onApproveTask?: (obj: ShiguangObject) => void | Promise<void>;
  /** 取消待授权任务（写 status:'failed' + error_message:'用户取消'）。 */
  onCancelTask?: (obj: ShiguangObject) => void | Promise<void>;
  /** 显式设置任务状态（App 侧建议接 applyHumanFieldPatch 并派生 completed_at）。 */
  onSetState?: (obj: ShiguangObject, next: TaskState) => void | Promise<void>;
  /** 详情字段保存（同 ObjectWorkspace 的 onSaveField）；缺省时只读。 */
  onSaveField?: (obj: ShiguangObject, path: string, value: unknown) => Promise<void>;
  onSaveTags?: (obj: ShiguangObject, tags: string[]) => Promise<void>;
  onOpenMetadata?: () => void;
}

type EditableKey = 'title' | 'content' | 'summary';

function valuesEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function payloadString(payload: Record<string, unknown>, key: EditableKey): string {
  const value = payload[key];
  return typeof value === 'string' ? value : '';
}

function FieldStatus({
  pending,
  saved,
  dirty,
}: {
  pending: boolean;
  saved: boolean;
  dirty: boolean;
}) {
  if (pending) return <span className="text-[10px] text-ink-muted">保存中…</span>;
  if (saved) return <span className="text-[10px] text-accent">已保存</span>;
  if (dirty) return <span className="text-[10px] text-ink-muted">未保存</span>;
  return null;
}

function ArtifactIcon({ kind }: { kind: string }) {
  const lower = kind.toLowerCase();
  if (lower.includes('image') || lower.includes('png') || lower.includes('jpg') || lower.includes('photo')) {
    return <ImageIcon className="w-3.5 h-3.5 shrink-0 text-ink-muted" aria-hidden="true" />;
  }
  return <FileText className="w-3.5 h-3.5 shrink-0 text-ink-muted" aria-hidden="true" />;
}

function ArtifactRow({
  artifact,
  blob,
}: {
  artifact: TaskArtifactItem;
  blob?: BlobRecord;
}) {
  const name = artifact.name || blob?.filename || '未命名产物';
  const isImage = Boolean(blob?.data_url && blob.mime_type.startsWith('image/'));
  return (
    <li className="flex items-center gap-2.5 rounded-md border border-line bg-surface px-3 py-2">
      {isImage && blob?.data_url ? (
        <img
          src={blob.data_url}
          alt={name}
          referrerPolicy="no-referrer"
          className="h-10 w-10 shrink-0 rounded border border-line object-cover bg-surface-muted"
        />
      ) : (
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-surface-muted">
          <ArtifactIcon kind={artifact.kind} />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className={`truncate ${DESIGN_TYPE_SCALE.chip} font-medium text-ink`} title={name}>
          {name}
        </p>
        <p className="text-[10px] text-ink-muted truncate">
          {artifact.kind || blob?.mime_type || '产物'}
          {blob?.size_bytes ? ` · ${blob.size_bytes} B` : ''}
          {artifact.blob_id && !blob ? ' · 附件缺失' : ''}
        </p>
      </div>
      {blob?.data_url && (
        <a
          href={blob.data_url}
          download={blob.filename || name}
          aria-label={`下载产物 ${name}`}
          title="下载产物"
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] text-ink-secondary transition-colors hover:border-accent/50 hover:text-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40"
        >
          <Download className="w-3 h-3" aria-hidden="true" />
          下载
        </a>
      )}
    </li>
  );
}

function logDotTone(line: string): string {
  if (/(失败|出错|报错|failed|error)/i.test(line)) return 'bg-status-danger';
  if (/(授权|待授权|approval)/i.test(line)) return 'bg-status-warning';
  if (/(完成|成功|completed|done)/i.test(line)) return 'bg-status-success';
  if (/(执行|运行|running)/i.test(line)) return 'bg-status-info';
  return 'bg-status-neutral';
}

/**
 * Task detail page (Linear activity + GitHub Issues traceability):
 * - `content` is presented as the task's hero "执行目标" block.
 * - `artifacts` render as a named list with kind + optional blob thumbnail/download.
 * - `logs` render as an execution timeline with monospace timestamps inside a
 *   collapsible `SectionGroup`.
 * - Approve (equivalent to `handleApproveTask`), 标记完成 / 标记失败 actions.
 */
export function TaskDetailView({
  obj,
  blobsById,
  onBack,
  onApproveTask,
  onCancelTask,
  onSetState,
  onSaveField,
  onSaveTags,
  onOpenMetadata,
}: TaskDetailViewProps) {
  const editable = Boolean(onSaveField);
  const status = normalizeTaskState(obj.payload.status);
  const permission = taskPermissionScopeOf(obj);
  const artifacts = taskArtifactsOf(obj);
  const logs = taskLogsOf(obj);
  const completedAt = typeof obj.payload.completed_at === 'string' ? obj.payload.completed_at : null;
  const requestedBy =
    typeof obj.payload.requested_by === 'string' && obj.payload.requested_by.trim()
      ? obj.payload.requested_by.trim()
      : null;
  const estimateRaw = obj.payload.estimate_minutes;
  const estimateMinutes =
    typeof estimateRaw === 'number' && Number.isFinite(estimateRaw)
      ? estimateRaw
      : typeof estimateRaw === 'string' && estimateRaw.trim() && Number.isFinite(Number(estimateRaw))
        ? Number(estimateRaw)
        : null;

  const payloadRef = useRef(obj.payload);
  const [drafts, setDrafts] = useState<Record<EditableKey, string>>(() => ({
    title: payloadString(obj.payload, 'title'),
    content: payloadString(obj.payload, 'content'),
    summary: payloadString(obj.payload, 'summary'),
  }));
  const [pendingKeys, setPendingKeys] = useState<EditableKey[]>([]);
  const [savedKey, setSavedKey] = useState<EditableKey | null>(null);
  const savedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const previous = payloadRef.current;
    payloadRef.current = obj.payload;
    setDrafts((current) => {
      let changed = false;
      const next = { ...current };
      for (const key of ['title', 'content', 'summary'] as const) {
        if (!valuesEqual(current[key], payloadString(previous, key))) continue;
        const stored = payloadString(obj.payload, key);
        if (!valuesEqual(current[key], stored)) {
          next[key] = stored;
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [obj.payload]);

  const commitField = async (key: EditableKey) => {
    if (!onSaveField) return;
    const value = drafts[key];
    if (value === payloadString(obj.payload, key)) return;
    if ((key === 'title' || key === 'content') && !value.trim()) return;
    setPendingKeys((keys) => (keys.includes(key) ? keys : [...keys, key]));
    try {
      await onSaveField(obj, `payload.${key}`, value);
      setSavedKey(key);
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = window.setTimeout(() => setSavedKey(null), 2200);
    } finally {
      setPendingKeys((keys) => keys.filter((k) => k !== key));
    }
  };

  const setDraft = (key: EditableKey, value: string) =>
    setDrafts((prev) => ({ ...prev, [key]: value }));

  /** Fallback when App wires only onSaveField: status + completed_at + log entry. */
  const applyState = async (next: TaskState) => {
    if (onSetState) {
      await onSetState(obj, next);
      return;
    }
    if (!onSaveField) return;
    await onSaveField(obj, 'payload.status', next);
    if (next === 'completed') {
      await onSaveField(obj, 'payload.completed_at', new Date().toISOString());
    } else if (status === 'completed') {
      await onSaveField(obj, 'payload.completed_at', null);
    }
    await onSaveField(
      obj,
      'payload.logs',
      [...logs, buildTaskLogLine(`人工将任务状态设为「${TASK_STATE_LABELS[next]}」`)]
    );
  };

  const handleCancel = async () => {
    if (onCancelTask) {
      await onCancelTask(obj);
      return;
    }
  };

  const handleApprove = async () => {
    if (onApproveTask) {
      await onApproveTask(obj);
      return;
    }
    if (!onSaveField) return;
    const scope = permission ?? 'exec';
    await onSaveField(obj, 'payload.status', 'running');
    await onSaveField(
      obj,
      'payload.logs',
      [
        ...logs,
        buildTaskLogLine(
          `人工已授权执行权限（${scope} · ${TASK_PERMISSION_LABELS[scope]}），任务进入运行队列`
        ),
      ]
    );
  };

  const handleTags = async (next: string[]) => {
    if (!onSaveTags) return;
    await onSaveTags(obj, next);
  };

  const canApprove = status === 'awaiting_approval' || status === 'queued';
  /** P0-1：待授权原因（批量更新 / 超权限 / 计划批量更新），逐行展示给用户。 */
  const approvalReasons = Array.isArray(obj.payload.approval_reasons)
    ? (obj.payload.approval_reasons as unknown[])
        .map((line) => (typeof line === 'string' ? line.trim() : ''))
        .filter(Boolean)
    : [];
  const title = getObjectTitle(obj);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="-ml-2 inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          返回任务
        </button>
        {onOpenMetadata && (
          <button
            type="button"
            onClick={onOpenMetadata}
            className="inline-flex items-center gap-1.5 rounded-md border border-line px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <Database className="w-3.5 h-3.5" aria-hidden="true" />
            元数据
          </button>
        )}
      </div>

      <article className="mx-auto w-full max-w-[900px] space-y-5">
        {/* Header: status + permission + timestamps + tags */}
        <header className="space-y-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <StatusBadge specUrn={obj.spec_urn} status={status} />
            {permission && (
              <MetaChip
                icon={ShieldCheck}
                tone={status === 'awaiting_approval' ? 'accent' : 'muted'}
                title={`权限边界：${permission}`}
              >
                {TASK_PERMISSION_LABELS[permission]}
              </MetaChip>
            )}
            {requestedBy && (
              <MetaChip icon={User} tone="muted" title={`发起人：${requestedBy}`}>
                发起人 {requestedBy}
              </MetaChip>
            )}
            {estimateMinutes !== null && (
              <MetaChip icon={Clock} tone="muted" title={`预估时长：${estimateMinutes} 分钟`}>
                预估 {estimateMinutes} 分钟
              </MetaChip>
            )}
            <span className="text-[11px] leading-4 tabular-nums text-ink-muted">
              更新于 {formatFullTime(obj.updated_at)}
            </span>
          </div>

          {editable ? (
            <div
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) void commitField('title');
              }}
            >
              <label htmlFor="task-detail-title" className="sr-only">
                任务标题
              </label>
              <input
                id="task-detail-title"
                value={drafts.title}
                placeholder="未命名任务"
                onChange={(e) => setDraft('title', e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
                }}
                className="w-full border-b border-transparent bg-transparent pb-1 font-display text-2xl font-bold leading-tight tracking-tight text-ink placeholder:text-ink-muted transition-colors hover:border-line focus:border-accent focus:outline-none sm:text-[2rem]"
              />
              <div className="h-4">
                <FieldStatus
                  pending={pendingKeys.includes('title')}
                  saved={savedKey === 'title'}
                  dirty={drafts.title !== payloadString(obj.payload, 'title')}
                />
              </div>
            </div>
          ) : (
            <h1 className="font-display text-2xl font-bold leading-tight tracking-tight text-ink sm:text-[2rem]">
              {title}
            </h1>
          )}

          <TagRow
            tags={obj.tags ?? []}
            max={8}
            ariaLabel="任务标签"
            onSelect={onSaveTags ? (tag) => void handleTags((obj.tags ?? []).filter((t) => t !== tag)) : undefined}
          />
        </header>

        {/* Action bar: Linear-style status transitions + explicit permission approval */}
        <section
          aria-label="任务执行操作"
          className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface px-3.5 py-3"
        >
          {canApprove && (
            <button
              type="button"
              disabled={!onApproveTask && !onSaveField}
              onClick={() => void handleApprove()}
              className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 dark:text-slate-950 ${
                status === 'awaiting_approval' ? 'bg-status-warning' : 'bg-accent'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
              {status === 'awaiting_approval' ? '批准并继续执行' : '授权并继续执行'}
            </button>
          )}
          {status === 'awaiting_approval' && (onCancelTask || onSaveField) && (
            <button
              type="button"
              onClick={() => void handleCancel()}
              className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-status-danger/50 hover:text-status-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
              取消
            </button>
          )}
          {status !== 'completed' && (
            <button
              type="button"
              disabled={!onSetState && !onSaveField}
              onClick={() => void applyState('completed')}
              className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-surface-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-status-success" aria-hidden="true" />
              标记完成
            </button>
          )}
          {status !== 'failed' && (
            <button
              type="button"
              disabled={!onSetState && !onSaveField}
              onClick={() => void applyState('failed')}
              className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <XCircle className="w-3.5 h-3.5 text-status-danger" aria-hidden="true" />
              标记失败
            </button>
          )}
          {status === 'awaiting_approval' && (
            <span className="text-[11px] text-status-warning">
              该任务正在等待人工授权，授权后方可进入执行队列。
            </span>
          )}
          {status === 'awaiting_approval' && approvalReasons.length > 0 && (
            <ul
              aria-label="授权原因"
              className="space-y-1 rounded-md border border-status-warning/40 bg-status-warning/10 px-2.5 py-2 text-[11px] text-ink-secondary"
            >
              {approvalReasons.map((reason) => (
                <li key={reason} className="flex items-start gap-1.5">
                  <span aria-hidden="true" className="mt-[3px] shrink-0 text-status-warning">
                    ●
                  </span>
                  <span>{reason}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 执行目标：task-specific hero */}
        <section
          aria-label="执行目标"
          className="space-y-2 rounded-lg border border-accent/25 bg-accent-soft/60 px-4 py-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-accent">
              <Target className="w-3.5 h-3.5" aria-hidden="true" />
              执行目标 · content
            </span>
            <FieldStatus
              pending={pendingKeys.includes('content')}
              saved={savedKey === 'content'}
              dirty={drafts.content !== payloadString(obj.payload, 'content')}
            />
          </div>
          {editable ? (
            <textarea
              value={drafts.content}
              rows={Math.min(8, Math.max(2, drafts.content.split('\n').length + 1))}
              placeholder="这个任务要达成什么结果？"
              aria-label="执行目标"
              onChange={(e) => setDraft('content', e.target.value)}
              onBlur={() => void commitField('content')}
              className="w-full resize-y rounded-md border border-transparent bg-transparent text-[14.5px] leading-7 text-ink placeholder:text-ink-muted transition-colors hover:border-accent/40 focus:border-accent focus:bg-surface focus:px-2 focus:outline-none"
            />
          ) : (
            <p className="whitespace-pre-line text-[14.5px] leading-7 text-ink">
              {payloadString(obj.payload, 'content') || '（未填写执行目标）'}
            </p>
          )}
        </section>

        {/* 执行摘要 */}
        {(editable || payloadString(obj.payload, 'summary')) && (
          <section aria-label="执行摘要" className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-muted">
                <FileText className="w-3 h-3" aria-hidden="true" />
                执行摘要
              </span>
              <FieldStatus
                pending={pendingKeys.includes('summary')}
                saved={savedKey === 'summary'}
                dirty={drafts.summary !== payloadString(obj.payload, 'summary')}
              />
            </div>
            {editable ? (
              <textarea
                value={drafts.summary}
                rows={3}
                placeholder="进展、结论或人工补充说明…"
                aria-label="执行摘要"
                onChange={(e) => setDraft('summary', e.target.value)}
                onBlur={() => void commitField('summary')}
                className="w-full resize-y rounded-md border border-line bg-surface px-3 py-2 text-[13px] leading-6 text-ink-secondary placeholder:text-ink-muted focus:border-accent focus:outline-none"
              />
            ) : (
              <p className="whitespace-pre-line text-[13px] leading-6 text-ink-secondary">
                {payloadString(obj.payload, 'summary')}
              </p>
            )}
          </section>
        )}

        {/* 产物列表 */}
        <SectionGroup
          title="执行产物"
          count={artifacts.length}
          icon={FileBox}
          defaultOpen
          bodyClassName="pb-1"
        >
          {artifacts.length === 0 ? (
            <p className="rounded-md border border-dashed border-line py-6 text-center text-[12px] text-ink-muted">
              暂无产物；执行完成后可在这里追溯生成的文件与链接。
            </p>
          ) : (
            <ul className="space-y-2">
              {artifacts.map((artifact, idx) => (
                <ArtifactRow
                  key={`${artifact.name}-${artifact.blob_id ?? idx}`}
                  artifact={artifact}
                  blob={artifact.blob_id ? blobsById[artifact.blob_id] : undefined}
                />
              ))}
            </ul>
          )}
        </SectionGroup>

        {/* 执行日志时间线 */}
        <SectionGroup
          title="执行日志"
          count={logs.length}
          icon={ScrollText}
          defaultOpen
          bodyClassName="pb-1"
        >
          {logs.length === 0 ? (
            <p className="rounded-md border border-dashed border-line py-6 text-center text-[12px] text-ink-muted">
              暂无执行日志；在底部输入框说「追加日志 …」可记录一条。
            </p>
          ) : (
            <ol className="relative ml-1.5 space-y-3 border-l border-line pl-4">
              {logs.map((line, idx) => {
                const { timestamp, message } = splitTaskLogTimestamp(line);
                return (
                  <li key={`${idx}-${line}`} className="relative">
                    <span
                      aria-hidden="true"
                      className={`absolute -left-[21px] top-1.5 h-2 w-2 rounded-full ring-2 ring-canvas ${logDotTone(line)}`}
                    />
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      {timestamp && (
                        <time className="font-mono text-[11px] leading-4 tabular-nums text-ink-muted">
                          {timestamp}
                        </time>
                      )}
                      <span className="text-[12.5px] leading-5 text-ink-secondary whitespace-pre-wrap">
                        {message}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </SectionGroup>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-[11px] text-ink-muted tabular-nums">
          <span>
            创建于 {formatFullTime(obj.created_at)} · 更新于 {formatFullTime(obj.updated_at)}
            {completedAt ? ` · 完成于 ${formatFullTime(completedAt)}` : ''}
          </span>
          <span>{TASK_STATE_LABELS[status]} · {artifacts.length} 产物 · {logs.length} 日志</span>
        </footer>
      </article>
    </div>
  );
}
