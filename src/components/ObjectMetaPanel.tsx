import { useEffect, useState, type ReactNode } from 'react';
import {
  X,
  Download,
  Trash2,
  ShieldOff,
  GitBranch,
  RefreshCw,
  ArrowRight,
  Copy,
  Check,
  Unlock,
  Database,
  RotateCcw,
} from 'lucide-react';
import {
  SPEC_URNS,
  getSpec,
  type BlobRecord,
  type ObjectRelation,
  type ProcessingRun,
  type RawEntry,
  type ShiguangObject,
  type SyncOp,
} from '@shiguang/core';
import { NotePropertiesEditor } from './NotePropertiesEditor';
import {
  MODALITY_LABELS,
  RUN_STATUS_LABELS,
  formatFullTime,
  objectToMarkdown,
  triggerFileDownload,
} from '../utils/format';

export interface ObjectMetaPanelProps {
  obj: ShiguangObject;
  blobsById: Record<string, BlobRecord>;
  rawEntries: RawEntry[];
  processingRuns: ProcessingRun[];
  relations: ObjectRelation[];
  ops: SyncOp[];
  objectsById?: Record<string, ShiguangObject>;
  onClose: () => void;
  onSaveField?: (obj: ShiguangObject, path: string, value: unknown) => Promise<void>;
  onSaveTags?: (obj: ShiguangObject, tags: string[]) => Promise<void>;
  onToggleFieldLock: (obj: ShiguangObject, fieldPath: string) => Promise<void>;
  onReparseRaw: (raw: RawEntry) => Promise<void>;
  onSimulateAIMerge: (obj: ShiguangObject) => Promise<string>;
  onSoftDelete: (obj: ShiguangObject) => Promise<void>;
  onRestore: (obj: ShiguangObject) => Promise<void>;
  onPurge: (obj: ShiguangObject) => Promise<void>;
  onSelectObjectById: (id: string) => void;
}

type MetaTab = 'envelope' | 'lineage' | 'ops';

const TAB_ITEMS: Array<{ id: MetaTab; label: string }> = [
  { id: 'envelope', label: '信封' },
  { id: 'lineage', label: '血缘' },
  { id: 'ops', label: '操作日志' },
];

function MetaRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[84px_1fr] items-baseline gap-2 py-1">
      <dt className="text-[11px] text-ink-muted">{label}</dt>
      <dd className="min-w-0 font-mono text-[11px] leading-relaxed text-ink-secondary break-all">
        {children}
      </dd>
    </div>
  );
}

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
          {title}
        </h4>
        {hint && <span className="text-[10px] text-ink-muted tabular-nums">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

/**
 * Read-only metadata archive for one object: identity envelope, immutable raw
 * inputs, relations, and the SyncOp log. All content editing lives in the
 * ObjectWorkspace — this panel only inspects and administers the record.
 */
export function ObjectMetaPanel({
  obj,
  blobsById,
  rawEntries,
  processingRuns,
  relations,
  ops,
  objectsById,
  onClose,
  onSaveField,
  onSaveTags,
  onToggleFieldLock,
  onReparseRaw,
  onSimulateAIMerge,
  onSoftDelete,
  onRestore,
  onPurge,
  onSelectObjectById,
}: ObjectMetaPanelProps) {
  const [tab, setTab] = useState<MetaTab>('envelope');
  const [copied, setCopied] = useState(false);
  const [mergeFeedback, setMergeFeedback] = useState<string | null>(null);
  const [confirmPurge, setConfirmPurge] = useState(false);

  useEffect(() => {
    setMergeFeedback(null);
    setConfirmPurge(false);
    setCopied(false);
  }, [obj.object_id]);

  const spec = getSpec(obj.spec_urn);
  const isNote = obj.spec_urn === SPEC_URNS.NOTE;
  const canEditNoteProps = isNote && Boolean(onSaveField && onSaveTags);
  const linkedRaws = rawEntries.filter((r) => obj.raw_entry_ids.includes(r.raw_id));
  const linkedRuns = processingRuns.filter((run) => obj.raw_entry_ids.includes(run.raw_id));
  const linkedOps = ops.filter((op) => op.object_id === obj.object_id);
  const linkedRelations = relations.filter(
    (rel) => rel.src_id === obj.object_id || rel.dst_id === obj.object_id
  );
  const outgoingRefs = linkedRelations.filter(
    (rel) => rel.kind === 'references' && rel.src_id === obj.object_id && rel.dst_id.startsWith('obj_')
  );
  const incomingRefs = linkedRelations.filter(
    (rel) => rel.kind === 'references' && rel.dst_id === obj.object_id && rel.src_id.startsWith('obj_')
  );
  const refTitle = (id: string) => {
    const target = objectsById?.[id];
    const title = target?.payload?.title;
    return typeof title === 'string' && title.trim() ? title.trim() : id;
  };
  const lockEntries = Object.entries(obj.field_locks ?? {}).filter(
    ([, lock]) => lock?.locked_by === 'human'
  );
  const unknownKeys = spec
    ? Object.keys(obj.payload).filter((key) => !(key in (spec.payload_schema.properties ?? {})))
    : [];

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(obj.object_id);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  const handleSimulate = async () => {
    const message = await onSimulateAIMerge(obj);
    setMergeFeedback(message);
  };

  return (
    <aside
      aria-label="对象元数据档案"
      className="flex h-full flex-col bg-surface border-l border-line"
    >
      <div className="flex items-start justify-between gap-2 border-b border-line px-4 py-3 shrink-0">
        <div className="min-w-0 space-y-1">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
            <Database className="w-3 h-3" />
            元数据档案
            <span className="font-normal normal-case tracking-normal">
              {canEditNoteProps ? '笔记属性可编辑' : '只读'}
            </span>
          </p>
          <div className="flex items-center gap-1.5">
            <p className="truncate font-mono text-[11px] text-ink-secondary">{obj.object_id}</p>
            <button
              type="button"
              onClick={handleCopyId}
              aria-label="复制对象 ID"
              title="复制对象 ID"
              className="shrink-0 rounded p-0.5 text-ink-muted hover:text-ink"
            >
              {copied ? (
                <Check className="w-3 h-3 text-accent" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
            </button>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() =>
              triggerFileDownload(
                `${obj.object_id}.md`,
                objectToMarkdown(obj),
                'text/markdown;charset=utf-8'
              )
            }
            aria-label="导出为 Markdown"
            title="导出为 Markdown"
            className="rounded-md p-1.5 text-ink-muted hover:bg-surface-muted hover:text-ink transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭元数据档案"
            title="关闭"
            className="rounded-md p-1.5 text-ink-muted hover:bg-surface-muted hover:text-ink transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex items-center gap-4 border-b border-line px-4 text-xs shrink-0">
        {TAB_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            aria-current={tab === item.id ? 'true' : undefined}
            className={`border-b-2 py-2 transition-colors ${
              tab === item.id
                ? 'border-accent font-medium text-ink'
                : 'border-transparent text-ink-muted hover:text-ink'
            }`}
          >
            {item.label}
            {item.id === 'ops' && (
              <span className="ml-1 tabular-nums text-ink-muted">{linkedOps.length}</span>
            )}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-6">
        {tab === 'envelope' && (
          <>
            {canEditNoteProps && onSaveField && onSaveTags && (
              <Section title="笔记属性" hint="失焦保存">
                <NotePropertiesEditor
                  obj={obj}
                  blobsById={blobsById}
                  onSaveField={onSaveField}
                  onSaveTags={onSaveTags}
                />
              </Section>
            )}

            {!spec && (
              <p className="rounded-md border border-dashed border-line-strong bg-surface-muted p-2.5 text-[11px] leading-relaxed text-ink-secondary">
                未注册的扩展协议，字段按 Protobuf 规则原样保留。
              </p>
            )}

            <Section title="身份">
              <dl className="divide-y divide-line/70 rounded-md border border-line bg-canvas px-2.5 py-1">
                <MetaRow label="spec_urn">{obj.spec_urn}</MetaRow>
                <MetaRow label="schema">v{obj.schema_version}</MetaRow>
                <MetaRow label="HLC">{obj.version_hlc}</MetaRow>
                <MetaRow label="版本">{obj.revision ?? 0}</MetaRow>
                <MetaRow label="创建">{formatFullTime(obj.created_at)}</MetaRow>
                <MetaRow label="更新">{formatFullTime(obj.updated_at)}</MetaRow>
                {obj.deleted_at && <MetaRow label="软删除">{formatFullTime(obj.deleted_at)}</MetaRow>}
                {obj.deleted_by && <MetaRow label="删除者">{obj.deleted_by}</MetaRow>}
                {obj.delete_reason && <MetaRow label="删除原因">{obj.delete_reason}</MetaRow>}
                {obj.restored_at && <MetaRow label="已恢复">{formatFullTime(obj.restored_at)}</MetaRow>}
                {obj.purged_at && <MetaRow label="抹除">{formatFullTime(obj.purged_at)}</MetaRow>}
                <MetaRow label="隐私">
                  {obj.privacy?.local_only ? '仅本地' : '可同步'} ·{' '}
                  {obj.privacy?.allow_vector ? '可向量化' : '不向量化'}
                </MetaRow>
                <MetaRow label="标签">{(obj.tags ?? []).join(' / ') || '—'}</MetaRow>
                <MetaRow label="原始输入">{obj.raw_entry_ids.length} 条</MetaRow>
                <MetaRow label="附件">
                  {(() => {
                    const refs = Array.isArray(obj.payload?.media_refs)
                      ? (obj.payload.media_refs as string[])
                      : [];
                    if (refs.length === 0) return '—';
                    return refs
                      .map((id) => (blobsById[id]?.mime_type.split('/')[1] ?? 'missing'))
                      .join(' / ');
                  })()}
                </MetaRow>
              </dl>
            </Section>

            <Section title="字段锁" hint={`${lockEntries.length} 个`}>
              {lockEntries.length === 0 ? (
                <p className="text-[11px] text-ink-muted">
                  暂无人工锁。人工编辑某个字段后会自动加锁，AI 重解析不再覆盖它。
                </p>
              ) : (
                <ul className="divide-y divide-line rounded-md border border-line">
                  {lockEntries.map(([path, lock]) => (
                    <li key={path} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-[11px] text-ink">{path}</p>
                        <p className="truncate font-mono text-[10px] text-ink-muted">{lock.hlc}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleFieldLock(obj, path)}
                        className="inline-flex shrink-0 items-center gap-1 text-[10px] text-ink-muted hover:text-accent transition-colors"
                      >
                        <Unlock className="w-3 h-3" />
                        解锁
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section
              title="payload 原文"
              hint={unknownKeys.length > 0 ? `${unknownKeys.length} 个未知字段` : undefined}
            >
              <pre className="max-h-[420px] overflow-auto rounded-md border border-line bg-canvas p-3 font-mono text-[11px] leading-relaxed text-ink-secondary">
                {JSON.stringify(obj.payload, null, 2)}
              </pre>
            </Section>

            {unknownKeys.length > 0 && (
              <Section title="未知字段透传">
                <div className="flex flex-wrap gap-1">
                  {unknownKeys.map((key) => (
                    <span
                      key={key}
                      className="rounded border border-line px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary"
                    >
                      {key}
                    </span>
                  ))}
                </div>
              </Section>
            )}
          </>
        )}

        {tab === 'lineage' && (
          <>
            <Section title="不可变原始输入" hint={`${linkedRaws.length} 条`}>
              {linkedRaws.length === 0 ? (
                <p className="text-[11px] text-ink-muted">暂无关联原始输入（手工创建的对象）。</p>
              ) : (
                <div className="space-y-2">
                  {linkedRaws.map((raw) => (
                    <div key={raw.raw_id} className="rounded-md border border-line bg-canvas p-2.5 space-y-1">
                      <p className="font-mono text-[10px] text-ink-muted tabular-nums">
                        {raw.raw_id} · {MODALITY_LABELS[raw.modality] ?? raw.modality} ·{' '}
                        {formatFullTime(raw.captured_at)}
                      </p>
                      <p className="text-xs leading-relaxed text-ink whitespace-pre-wrap break-words">
                        {raw.content_text || '（纯多媒体附件输入）'}
                      </p>
                      {raw.blob_ids.length > 0 && (
                        <p className="font-mono text-[10px] text-ink-muted truncate">
                          {raw.blob_ids.join(', ')}
                        </p>
                      )}
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => onReparseRaw(linkedRaws[0])}
                    className="inline-flex items-center gap-1.5 rounded-md border border-line-strong px-2.5 py-1.5 text-[11px] font-medium text-ink hover:bg-surface-muted transition-colors"
                  >
                    <RefreshCw className="w-3 h-3" />
                    重新解析原始输入
                  </button>
                </div>
              )}
            </Section>

            <Section title="AI 处理流水线" hint={`${linkedRuns.length} 条`}>
              {linkedRuns.length === 0 ? (
                <p className="text-[11px] text-ink-muted">尚无处理记录。</p>
              ) : (
                <ul className="divide-y divide-line rounded-md border border-line">
                  {linkedRuns.map((run) => (
                    <li key={run.run_id} className="space-y-1 px-2.5 py-1.5 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-ink">
                          {run.provider} · {run.model_name}
                        </span>
                        <span className="text-ink-muted">
                          {RUN_STATUS_LABELS[run.status] ?? run.status}
                        </span>
                      </div>
                      <p className="truncate font-mono text-[10px] text-ink-muted">
                        幂等键：{run.idempotency_key}
                      </p>
                      {run.error_message && (
                        <p className="text-red-600 dark:text-red-400">{run.error_message}</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section title="引用关系" hint={`引用了 ${outgoingRefs.length} · 被引用 ${incomingRefs.length}`}>
              {outgoingRefs.length === 0 && incomingRefs.length === 0 ? (
                <p className="text-[11px] text-ink-muted">暂无 @ 或 [[双链]] 引用。</p>
              ) : (
                <ul className="space-y-1.5">
                  {outgoingRefs.map((rel, idx) => (
                    <li key={`out-${idx}`} className="flex items-center gap-1.5 text-[11px] text-ink-secondary">
                      <span className="shrink-0 text-ink-muted">引用了</span>
                      <button
                        type="button"
                        onClick={() => onSelectObjectById(rel.dst_id)}
                        className="truncate text-accent hover:underline"
                      >
                        {refTitle(rel.dst_id)}
                      </button>
                    </li>
                  ))}
                  {incomingRefs.map((rel, idx) => (
                    <li key={`in-${idx}`} className="flex items-center gap-1.5 text-[11px] text-ink-secondary">
                      <span className="shrink-0 text-ink-muted">被引用</span>
                      <button
                        type="button"
                        onClick={() => onSelectObjectById(rel.src_id)}
                        className="truncate text-accent hover:underline"
                      >
                        {refTitle(rel.src_id)}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section title="关系图" hint={`${linkedRelations.length} 条`}>
              {linkedRelations.length === 0 ? (
                <p className="text-[11px] text-ink-muted">暂无关系。</p>
              ) : (
                <ul className="space-y-1">
                  {linkedRelations.map((rel, idx) => {
                    const targetId = rel.src_id === obj.object_id ? rel.dst_id : rel.src_id;
                    const isObject = targetId.startsWith('obj_');
                    return (
                      <li
                        key={`${rel.kind}-${idx}`}
                        className="flex items-center gap-1.5 text-[11px] text-ink-secondary"
                      >
                        <span className="font-mono text-ink-muted">{rel.kind}</span>
                        <ArrowRight className="w-3 h-3 text-ink-muted" aria-hidden="true" />
                        {isObject ? (
                          <button
                            type="button"
                            onClick={() => onSelectObjectById(targetId)}
                            className="truncate font-mono text-accent hover:underline"
                          >
                            {targetId}
                          </button>
                        ) : (
                          <span className="truncate font-mono">{targetId}</span>
                        )}
                        <span className="ml-auto shrink-0 text-ink-muted">{rel.actor_kind}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Section>
          </>
        )}

        {tab === 'ops' && (
          <>
            <Section title="合并护栏验证">
              <button
                type="button"
                onClick={handleSimulate}
                className="inline-flex items-center gap-1.5 rounded-md border border-line-strong px-2.5 py-1.5 text-[11px] font-medium text-ink hover:bg-surface-muted transition-colors"
              >
                <GitBranch className="w-3 h-3" />
                测试 AI 补丁合并
              </button>
              {mergeFeedback && (
                <p className="rounded-md bg-surface-muted px-2.5 py-2 text-[11px] leading-relaxed text-ink-secondary">
                  {mergeFeedback}
                </p>
              )}
            </Section>

            <Section title="同步操作日志" hint={`${linkedOps.length} 条`}>
              {linkedOps.length === 0 ? (
                <p className="text-[11px] text-ink-muted">暂无字段变更日志。</p>
              ) : (
                <ul className="divide-y divide-line rounded-md border border-line">
                  {linkedOps.map((op) => (
                    <li key={op.op_id} className="space-y-1 px-2.5 py-1.5">
                      <div className="flex items-baseline justify-between gap-2 text-[11px]">
                        <span className="min-w-0 truncate font-medium text-ink">
                          {op.actor_kind === 'human' ? '人工' : op.actor_kind === 'ai' ? 'AI' : '系统'}{' '}
                          · {op.op_type} ·{' '}
                          <span className="font-mono font-normal">{op.path}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-ink-muted">
                          {op.merge_hint || 'lww'}
                        </span>
                      </div>
                      <p className="truncate font-mono text-[10px] text-ink-muted">{op.hlc}</p>
                      {op.value_json && (
                        <p className="truncate font-mono text-[10px] text-ink-secondary">
                          {op.value_json}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </>
        )}
      </div>

      <div className="shrink-0 border-t border-line px-4 py-2.5">
        {obj.deleted_at && !obj.purged_at ? (
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-ink-muted">已软删除，不在列表与检索中显示</span>
            <button
              type="button"
              onClick={() => onRestore(obj)}
              className="inline-flex items-center gap-1 rounded-md border border-line-strong px-2 py-1 font-medium text-ink hover:bg-surface-muted transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              恢复对象
            </button>
          </div>
        ) : !obj.purged_at ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => onSoftDelete(obj)}
              className="inline-flex items-center gap-1 text-ink-muted hover:text-ink transition-colors"
            >
              <Trash2 className="w-3 h-3" />
              软删除
            </button>
            {!confirmPurge ? (
              <button
                type="button"
                onClick={() => setConfirmPurge(true)}
                className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 hover:underline"
              >
                <ShieldOff className="w-3 h-3" />
                彻底抹除
              </button>
            ) : (
              <span className="flex items-center gap-1.5">
                <span className="text-red-600 dark:text-red-400">确认清空？</span>
                <button
                  type="button"
                  onClick={() => onPurge(obj)}
                  className="rounded bg-red-600 px-2 py-0.5 font-medium text-white hover:bg-red-700"
                >
                  抹除
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmPurge(false)}
                  className="text-ink-muted hover:text-ink"
                >
                  取消
                </button>
              </span>
            )}
          </div>
        ) : (
          <p className="text-[11px] text-ink-muted">内容已彻底抹除，不可恢复。</p>
        )}
      </div>
    </aside>
  );
}
