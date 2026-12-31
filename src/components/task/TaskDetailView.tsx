import { useEffect, useRef, useState } from 'react';
import {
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
  SlidersHorizontal,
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
import { MetaChip, StatusBadge, TagRow } from '../shared';
import { DetailScaffold, useDetailPresentation } from '../shared/DetailScaffold';
import {
  DetailPanelActions,
  DetailPanelBody,
  DetailPanelFieldSection,
  DetailPanelProp,
  DetailPanelSection,
  DetailPanelStickyFooter,
  DetailTitleField,
} from '../shared/DetailPanel';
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
  /** 元数据面板是否已打开（三图标组的 aria-pressed / 文案）。 */
  metaPanelOpen?: boolean;
  /** 删除任务（二次确认 popover 后触发，由 App 的 handleSoftDelete 接管）。 */
  onDelete?: (obj: ShiguangObject) => void | Promise<void>;
  /** 用 AI 重新整理任务（无 raw_entry_ids 时按钮保持可见但禁用）。 */
  onReparseObject?: (obj: ShiguangObject) => void | Promise<void>;
  reparseBusy?: boolean;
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
  if (pending) return <span className="text-meta text-ink-muted">保存中…</span>;
  if (saved) return <span className="text-label text-accent">已保存</span>;
  if (dirty) return <span className="text-meta text-ink-muted">未保存</span>;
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
        <p className="text-meta text-ink-muted truncate">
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
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line px-2 py-1 text-label text-ink-secondary transition-colors hover:border-accent/50 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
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
  metaPanelOpen = false,
  onDelete,
  onReparseObject,
  reparseBusy = false,
}: TaskDetailViewProps) {
  const inDrawer = useDetailPresentation() === 'drawer';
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
  // Item 89 v3：每屏唯一实心主 CTA —— 批准/继续（可授权时）或 标记完成；
  // 取消/标记失败降为 ghost，抽屉内收进底部 sticky 主操作栏。
  const renderTaskPrimary = () => {
    if (canApprove) {
      return (
        <button
          type="button"
          disabled={!onApproveTask && !onSaveField}
          onClick={() => void handleApprove()}
          className="sg-detail-btn sg-detail-btn--primary disabled:opacity-50"
        >
          <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
          {status === 'awaiting_approval' ? '批准并继续执行' : '授权并继续执行'}
        </button>
      );
    }
    if (status !== 'completed') {
      return (
        <button
          type="button"
          disabled={!onSetState && !onSaveField}
          onClick={() => void applyState('completed')}
          className="sg-detail-btn sg-detail-btn--primary disabled:opacity-50"
        >
          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
          标记完成
        </button>
      );
    }
    return (
      <button
        type="button"
        disabled={!onSetState && !onSaveField}
        onClick={() => void applyState('queued')}
        className="sg-detail-btn sg-detail-btn--primary disabled:opacity-50"
      >
        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
        重新打开
      </button>
    );
  };
  const renderTaskSecondary = () => (
    <>
      {status === 'awaiting_approval' && (onCancelTask || onSaveField) && (
        <button
          type="button"
          onClick={() => void handleCancel()}
          className="sg-detail-btn sg-detail-btn--ghost hover:text-status-danger"
        >
          <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
          取消
        </button>
      )}
      {status !== 'failed' && status !== 'completed' && !canApprove && (
        <button
          type="button"
          disabled={!onSetState && !onSaveField}
          onClick={() => void applyState('failed')}
          className="sg-detail-btn sg-detail-btn--ghost disabled:opacity-50"
        >
          <XCircle className="w-3.5 h-3.5 text-status-danger" aria-hidden="true" />
          标记失败
        </button>
      )}
    </>
  );
  /** P0-1：待授权原因（批量更新 / 超权限 / 计划批量更新），逐行展示给用户。 */
  const approvalReasons = Array.isArray(obj.payload.approval_reasons)
    ? (obj.payload.approval_reasons as unknown[])
        .map((line) => (typeof line === 'string' ? line.trim() : ''))
        .filter(Boolean)
    : [];
  const title = getObjectTitle(obj);

  return (
    <DetailScaffold
      backLabel="返回任务"
      onBack={onBack}
      objectId={obj.object_id}
      contentClassName="space-y-5"
      actions={
        inDrawer ? (
          <DetailPanelActions
            specLabel="任务"
            metaPanelOpen={metaPanelOpen}
            onOpenMetadata={onOpenMetadata}
            onReparse={onReparseObject ? () => void onReparseObject(obj) : undefined}
            reparseBusy={reparseBusy}
            hasRawEntry={(obj.raw_entry_ids?.length ?? 0) > 0}
            onDelete={onDelete ? () => onDelete(obj) : undefined}
            deleted={Boolean(obj.deleted_at)}
          />
        ) : onOpenMetadata ? (
          <button type="button" onClick={onOpenMetadata} className="sg-detail-btn">
            <Database className="w-3.5 h-3.5" aria-hidden="true" />
            元数据
          </button>
        ) : null
      }
    >
      <DetailPanelBody>
      <article className="w-full text-left">
        {/* Header: title + tags（属性字段下移统一进「属性」字段分区，Item 140 §23.4/§23.5）。 */}
        <header className="space-y-3">
          {!inDrawer && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="text-meta tabular-nums text-ink-muted">
                更新于 {formatFullTime(obj.updated_at)}
              </span>
            </div>
          )}

          {editable ? (
            <div>
              <label htmlFor="task-detail-title" className="sr-only">
                任务标题
              </label>
              {inDrawer ? (
                <DetailTitleField
                  id="task-detail-title"
                  ariaLabel="任务标题"
                  value={drafts.title}
                  placeholder="未命名任务"
                  onChange={(next) => setDraft('title', next)}
                  onCommit={() => void commitField('title')}
                />
              ) : (
                <input
                  id="task-detail-title"
                  value={drafts.title}
                  placeholder="未命名任务"
                  onChange={(e) => setDraft('title', e.target.value)}
                  onBlur={() => void commitField('title')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
                  }}
                  className="w-full border-b border-transparent bg-transparent pb-1 font-display text-display font-semibold text-ink placeholder:text-ink-muted transition-colors hover:border-line focus:border-accent focus:outline-none"
                />
              )}
              <div className="h-4">
                <FieldStatus
                  pending={pendingKeys.includes('title')}
                  saved={savedKey === 'title'}
                  dirty={drafts.title !== payloadString(obj.payload, 'title')}
                />
              </div>
            </div>
          ) : (
            <h1 className={inDrawer ? 'sg-detail-panel__title' : 'font-display text-display font-semibold text-ink'}>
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

        {/* 属性字段行（Item 140 §23.1/§23.5）：状态 / 权限边界 / 发起人 / 预估时长，
            走 DetailPanelFieldSection（label 左置 76 · 行 min-h 32 · 拖拽手柄 · 持久化 shiguang_field_order_v1）。 */}
        <DetailPanelFieldSection
          title="属性"
          ariaLabel="任务属性"
          divided
          icon={<SlidersHorizontal aria-hidden="true" />}
          specUrn={obj.spec_urn}
          fields={[
            {
              key: 'status',
              label: '状态',
              content: (
                <DetailPanelProp label="状态">
                  <StatusBadge specUrn={obj.spec_urn} status={status} />
                </DetailPanelProp>
              ),
            },
            {
              key: 'permission_scope',
              label: '权限边界',
              content: (
                <DetailPanelProp label="权限边界">
                  {permission ? (
                    <MetaChip
                      icon={ShieldCheck}
                      tone={status === 'awaiting_approval' ? 'accent' : 'muted'}
                      title={`权限边界：${permission}`}
                    >
                      {TASK_PERMISSION_LABELS[permission]}
                    </MetaChip>
                  ) : (
                    <span className="sg-detail-empty">—</span>
                  )}
                </DetailPanelProp>
              ),
            },
            {
              key: 'requested_by',
              label: '发起人',
              content: (
                <DetailPanelProp label="发起人">
                  {requestedBy ? (
                    <span className="inline-flex items-center gap-1.5">
                      <User className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
                      {requestedBy}
                    </span>
                  ) : (
                    <span className="sg-detail-empty">—</span>
                  )}
                </DetailPanelProp>
              ),
            },
            {
              key: 'estimate_minutes',
              label: '预估时长',
              content: (
                <DetailPanelProp label="预估时长">
                  {estimateMinutes !== null ? (
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <Clock className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
                      {estimateMinutes} 分钟
                    </span>
                  ) : (
                    <span className="sg-detail-empty">—</span>
                  )}
                </DetailPanelProp>
              ),
            },
          ]}
        />

        {/* 任务状态操作：non-drawer 原位；drawer 收进底部 sticky 主操作栏（唯一实心 CTA）。 */}
        {!inDrawer && (
          <section aria-label="任务执行操作" className="flex flex-wrap items-center gap-1.5 sg-detail-section--divided pt-3">
            {renderTaskPrimary()}
            {renderTaskSecondary()}
            {status === 'awaiting_approval' && (
              <span className="text-label font-medium text-status-warning">
                该任务正在等待人工授权，授权后方可进入执行队列。
              </span>
            )}
          </section>
        )}
        {status === 'awaiting_approval' && (
          <div className="sg-detail-section">
            <p className="text-label font-medium text-status-warning">
              该任务正在等待人工授权，授权后方可进入执行队列。
            </p>
            {approvalReasons.length > 0 && (
              <ul
                aria-label="授权原因"
                className="space-y-1 rounded-md border border-status-warning/40 bg-status-warning/10 px-2.5 py-2 text-meta text-ink-secondary"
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
          </div>
        )}

        {/* 执行目标：task-specific hero */}
        <DetailPanelSection
          ariaLabel="执行目标"
          icon={<Target aria-hidden="true" />}
          title="执行目标"
          actions={
            <FieldStatus
              pending={pendingKeys.includes('content')}
              saved={savedKey === 'content'}
              dirty={drafts.content !== payloadString(obj.payload, 'content')}
            />
          }
          divided
        >
          {editable ? (
            <textarea
              value={drafts.content}
              rows={Math.min(8, Math.max(2, drafts.content.split('\n').length + 1))}
              placeholder="这个任务要达成什么结果？"
              aria-label="执行目标"
              onChange={(e) => setDraft('content', e.target.value)}
              onBlur={() => void commitField('content')}
              className="sg-detail-prose-field"
            />
          ) : (
            <p className="sg-detail-prose whitespace-pre-line">
              {payloadString(obj.payload, 'content') || <span className="sg-detail-empty">未填写执行目标</span>}
            </p>
          )}
        </DetailPanelSection>

        {/* 执行摘要 */}
        {(editable || payloadString(obj.payload, 'summary')) && (
          <DetailPanelSection
            ariaLabel="执行摘要"
            icon={<FileText aria-hidden="true" />}
            title="执行摘要"
            actions={
              <FieldStatus
                pending={pendingKeys.includes('summary')}
                saved={savedKey === 'summary'}
                dirty={drafts.summary !== payloadString(obj.payload, 'summary')}
              />
            }
          >
            {editable ? (
              <textarea
                value={drafts.summary}
                rows={3}
                placeholder="进展、结论或人工补充说明…"
                aria-label="执行摘要"
                onChange={(e) => setDraft('summary', e.target.value)}
                onBlur={() => void commitField('summary')}
                className="sg-detail-prose-field"
              />
            ) : (
              <p className="sg-detail-prose whitespace-pre-line">
                {payloadString(obj.payload, 'summary') || <span className="sg-detail-empty">—</span>}
              </p>
            )}
          </DetailPanelSection>
        )}

        {/* 产物列表 */}
        <DetailPanelSection
          icon={<FileBox aria-hidden="true" />}
          title="执行产物"
          count={artifacts.length}
          divided
        >
          {artifacts.length === 0 ? (
            <p className="rounded-md border border-dashed border-line py-4 text-center text-meta text-ink-muted">
              暂无产物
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
        </DetailPanelSection>

        {/* 执行日志时间线 */}
        <DetailPanelSection
          icon={<ScrollText aria-hidden="true" />}
          title="执行日志"
          count={logs.length}
          divided
        >
          {logs.length === 0 ? (
            <p className="rounded-md border border-dashed border-line py-4 text-center text-meta text-ink-muted">
              暂无日志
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
                        <time className="sg-time text-meta tabular-nums text-ink-muted">
                          {timestamp}
                        </time>
                      )}
                      <span className="text-body text-ink-secondary whitespace-pre-wrap">
                        {message}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </DetailPanelSection>

        {!inDrawer && (
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-meta text-ink-muted tabular-nums">
          <span>
            创建于 {formatFullTime(obj.created_at)} · 更新于 {formatFullTime(obj.updated_at)}
            {completedAt ? ` · 完成于 ${formatFullTime(completedAt)}` : ''}
          </span>
          <span>{TASK_STATE_LABELS[status]} · {artifacts.length} 产物 · {logs.length} 日志</span>
        </footer>
        )}
      </article>
      {inDrawer && (
        <DetailPanelStickyFooter>
          {renderTaskSecondary()}
          {renderTaskPrimary()}
        </DetailPanelStickyFooter>
      )}
    </DetailPanelBody>
    </DetailScaffold>
  );
}
