import React, { useEffect, useState } from 'react';
import {
  X,
  Lock,
  Unlock,
  Download,
  Trash2,
  ShieldOff,
  GitBranch,
  RefreshCw,
  ArrowRight,
  ExternalLink,
} from 'lucide-react';
import {
  getSpec,
  SPEC_URNS,
  type BlobRecord,
  type ObjectRelation,
  type ProcessingRun,
  type RawEntry,
  type ShiguangObject,
  type SyncOp,
} from '@shiguang/core';
import {
  MODALITY_LABELS,
  RUN_STATUS_LABELS,
  formatFullTime,
  getObjectTitle,
  getSpecLabel,
  objectToMarkdown,
  triggerFileDownload,
} from '../utils/format';

export interface ObjectInspectorProps {
  obj: ShiguangObject;
  blobsById: Record<string, BlobRecord>;
  rawEntries: RawEntry[];
  processingRuns: ProcessingRun[];
  relations: ObjectRelation[];
  ops: SyncOp[];
  onClose: () => void;
  onUpdateField: (obj: ShiguangObject, fieldPath: string, value: unknown) => Promise<void>;
  onSimulateAIMerge: (obj: ShiguangObject) => Promise<string>;
  onReparseRaw: (raw: RawEntry) => Promise<void>;
  onPromoteIdeaToNote: (obj: ShiguangObject) => Promise<void>;
  onApproveTask: (obj: ShiguangObject) => Promise<void>;
  onSoftDelete: (obj: ShiguangObject) => Promise<void>;
  onPurge: (obj: ShiguangObject) => Promise<void>;
  onSelectObjectById: (id: string) => void;
  onToggleFieldLock: (obj: ShiguangObject, fieldPath: string) => Promise<void>;
}

export function ObjectInspector({
  obj,
  blobsById,
  rawEntries,
  processingRuns,
  relations,
  ops,
  onClose,
  onUpdateField,
  onSimulateAIMerge,
  onReparseRaw,
  onPromoteIdeaToNote,
  onApproveTask,
  onSoftDelete,
  onPurge,
  onSelectObjectById,
  onToggleFieldLock,
}: ObjectInspectorProps) {
  const [tab, setTab] = useState<'detail' | 'lineage' | 'schema'>('detail');
  const [titleDraft, setTitleDraft] = useState(getObjectTitle(obj));
  const [bodyDraft, setBodyDraft] = useState('');
  const [mergeFeedback, setMergeFeedback] = useState<string | null>(null);
  const [confirmPurge, setConfirmPurge] = useState(false);

  const spec = getSpec(obj.spec_urn);
  const isUnknownSpec = !spec;

  const primaryBodyKey =
    obj.spec_urn === SPEC_URNS.NOTE
      ? 'body_md'
      : obj.spec_urn === SPEC_URNS.TODO
        ? 'notes'
        : obj.spec_urn === SPEC_URNS.IDEA
          ? 'body'
          : obj.spec_urn === SPEC_URNS.MEDIA
            ? 'ocr_text'
            : obj.spec_urn === SPEC_URNS.TASK
              ? 'goal'
              : obj.spec_urn === SPEC_URNS.CLIP
                ? 'snapshot_md'
                : 'body';

  useEffect(() => {
    setTitleDraft(getObjectTitle(obj));
    const rawVal = obj.payload[primaryBodyKey];
    setBodyDraft(typeof rawVal === 'string' ? rawVal : '');
    setMergeFeedback(null);
    setConfirmPurge(false);
  }, [obj.object_id, obj.updated_at, primaryBodyKey]);

  const linkedRaws = rawEntries.filter((r) => obj.raw_entry_ids.includes(r.raw_id));
  const linkedRuns = processingRuns.filter((run) => obj.raw_entry_ids.includes(run.raw_id));
  const linkedOps = ops.filter((op) => op.object_id === obj.object_id);
  const linkedRelations = relations.filter(
    (rel) => rel.src_id === obj.object_id || rel.dst_id === obj.object_id
  );
  const mediaRefs = Array.isArray(obj.payload.media_refs)
    ? (obj.payload.media_refs as string[])
    : [];

  const titleLocked = obj.field_locks['payload.title']?.locked_by === 'human';
  const bodyLocked = obj.field_locks[`payload.${primaryBodyKey}`]?.locked_by === 'human';

  const handleSaveTitle = async () => {
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === getObjectTitle(obj)) return;
    await onUpdateField(obj, 'payload.title', trimmed);
  };

  const handleSaveBody = async () => {
    const current = typeof obj.payload[primaryBodyKey] === 'string' ? obj.payload[primaryBodyKey] : '';
    if (bodyDraft === current) return;
    await onUpdateField(obj, `payload.${primaryBodyKey}`, bodyDraft);
  };

  const handleSimulate = async () => {
    const msg = await onSimulateAIMerge(obj);
    setMergeFeedback(msg);
  };

  return (
    <aside
      aria-label="对象详情检查器"
      className="flex h-full flex-col bg-surface border-l border-line"
    >
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5 shrink-0">
        <div className="min-w-0">
          <p className="text-xs text-ink-muted truncate tabular-nums">
            {getSpecLabel(obj.spec_urn)} · v{obj.schema_version} · {obj.object_id}
          </p>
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
            className="rounded-md p-2 text-ink-muted hover:bg-surface-muted hover:text-ink transition-colors"
          >
            <Download className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭详情面板"
            className="rounded-md p-2 text-ink-muted hover:bg-surface-muted hover:text-ink transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-5 border-b border-line px-5 text-sm shrink-0">
        {[
          { id: 'detail', label: '内容与编辑' },
          { id: 'lineage', label: `血缘与日志 (${linkedOps.length})` },
          { id: 'schema', label: '协议快照' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id as 'detail' | 'lineage' | 'schema')}
            className={`py-2.5 border-b-2 transition-colors whitespace-nowrap shrink-0 tabular-nums ${
              tab === item.id
                ? 'border-accent text-ink font-medium'
                : 'border-transparent text-ink-muted hover:text-ink'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
        {tab === 'detail' && (
          <>
            {isUnknownSpec && (
              <div className="rounded-md border border-dashed border-line-strong bg-surface-muted p-3 text-xs text-ink-secondary leading-relaxed">
                未注册的扩展协议（{obj.spec_urn}），已按只读降级模式渲染并原样保留所有未知字段。
              </div>
            )}

            {/* Title edit + human lock */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="inspector-title" className="text-xs font-medium text-ink-muted">
                  标题（payload.title）
                </label>
                {!isUnknownSpec && (
                  <button
                    type="button"
                    onClick={() => onToggleFieldLock(obj, 'payload.title')}
                    className="inline-flex items-center gap-1 text-xs text-ink-muted hover:text-accent transition-colors"
                  >
                    {titleLocked ? (
                      <>
                        <Lock className="w-3 h-3 text-accent" />
                        <span className="text-accent">已人工锁定</span>
                      </>
                    ) : (
                      <>
                        <Unlock className="w-3 h-3" />
                        <span>未锁定</span>
                      </>
                    )}
                  </button>
                )}
              </div>
              <input
                id="inspector-title"
                type="text"
                readOnly={isUnknownSpec}
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={handleSaveTitle}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.currentTarget.blur();
                  }
                }}
                className="w-full rounded-md border border-line bg-canvas px-3 py-2 text-base font-semibold text-ink focus:border-accent focus:outline-none read-only:opacity-80"
              />
            </div>

            {/* Media preview if present */}
            {mediaRefs.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-ink-muted">关联媒体（media_refs）</p>
                <div className="space-y-2">
                  {mediaRefs.map((refId) => {
                    const blob = blobsById[refId];
                    return (
                      <div key={refId} className="overflow-hidden rounded-md border border-line">
                        {blob?.data_url && blob.mime_type.startsWith('image/') && (
                          <img
                            src={blob.data_url}
                            alt={blob.filename || refId}
                            referrerPolicy="no-referrer"
                            className="w-full max-h-60 object-cover"
                          />
                        )}
                        {blob?.data_url && blob.mime_type.startsWith('audio/') && (
                          <div className="p-3 bg-surface-muted">
                            <audio controls src={blob.data_url} className="w-full h-9" />
                          </div>
                        )}
                        <div className="px-3 py-2 text-xs text-ink-muted font-mono truncate bg-surface-muted">
                          {refId}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Primary body field */}
            {!isUnknownSpec && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="inspector-body" className="text-xs font-medium text-ink-muted">
                    {obj.spec_urn === SPEC_URNS.MEDIA
                      ? '识别文本 / 转写（ocr_text）'
                      : obj.spec_urn === SPEC_URNS.NOTE
                        ? '正文 Markdown（body_md）'
                        : obj.spec_urn === SPEC_URNS.CLIP
                          ? '离线快照 Markdown（snapshot_md）'
                          : obj.spec_urn === SPEC_URNS.TASK
                            ? '执行目标（goal）'
                            : obj.spec_urn === SPEC_URNS.TODO
                              ? '备注（notes）'
                              : '核心内容（body）'}
                  </label>
                  <button
                    type="button"
                    onClick={() => onToggleFieldLock(obj, `payload.${primaryBodyKey}`)}
                    className="inline-flex items-center gap-1 text-xs text-ink-muted hover:text-accent transition-colors"
                  >
                    {bodyLocked ? (
                      <>
                        <Lock className="w-3 h-3 text-accent" />
                        <span className="text-accent">已人工锁定</span>
                      </>
                    ) : (
                      <>
                        <Unlock className="w-3 h-3" />
                        <span>未锁定</span>
                      </>
                    )}
                  </button>
                </div>
                <textarea
                  id="inspector-body"
                  rows={6}
                  value={bodyDraft}
                  onChange={(e) => setBodyDraft(e.target.value)}
                  onBlur={handleSaveBody}
                  className="w-full rounded-md border border-line bg-canvas px-3 py-2.5 text-sm leading-relaxed text-ink focus:border-accent focus:outline-none resize-y"
                />
                <p className="text-xs text-ink-muted">失焦自动保存，并写入 sync_ops 操作日志同时锁定该字段。</p>
              </div>
            )}

            {/* Clip source link */}
            {obj.spec_urn === SPEC_URNS.CLIP && typeof obj.payload.source_url === 'string' && (
              <div className="space-y-1">
                <p className="text-xs font-medium text-ink-muted">来源链接（immutable）</p>
                <a
                  href={obj.payload.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm text-accent hover:underline break-all"
                >
                  {obj.payload.source_url}
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
              </div>
            )}

            {/* Spec Actions */}
            <div className="space-y-2.5 border-t border-line pt-4">
              <p className="text-xs font-medium text-ink-muted">对象动作与护栏验证</p>
              <div className="flex flex-wrap gap-2">
                {obj.spec_urn === SPEC_URNS.IDEA && (
                  <button
                    type="button"
                    onClick={() => onPromoteIdeaToNote(obj)}
                    className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors"
                  >
                    孵化为笔记对象
                  </button>
                )}
                {obj.spec_urn === SPEC_URNS.TASK && obj.payload.state === 'awaiting_approval' && (
                  <button
                    type="button"
                    onClick={() => onApproveTask(obj)}
                    className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors"
                  >
                    授权并继续执行
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSimulate}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-muted transition-colors"
                >
                  <GitBranch className="w-3.5 h-3.5" />
                  测试 AI 补丁合并
                </button>
                {linkedRaws[0] && (
                  <button
                    type="button"
                    onClick={() => onReparseRaw(linkedRaws[0])}
                    className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-muted transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    重解析原始输入
                  </button>
                )}
              </div>
              {mergeFeedback && (
                <p className="text-xs text-ink-secondary bg-surface-muted rounded-md px-3 py-2 leading-relaxed">
                  {mergeFeedback}
                </p>
              )}
            </div>

            {/* Delete vs Purge */}
            <div className="space-y-2 border-t border-line pt-4">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onSoftDelete(obj)}
                  className="inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-ink transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  软删除（写入墓碑）
                </button>
                {!confirmPurge ? (
                  <button
                    type="button"
                    onClick={() => setConfirmPurge(true)}
                    className="inline-flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400 hover:underline"
                  >
                    <ShieldOff className="w-3.5 h-3.5" />
                    隐私彻底抹除
                  </button>
                ) : (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-red-600 dark:text-red-400">确定清空内容与附件？</span>
                    <button
                      type="button"
                      onClick={() => onPurge(obj)}
                      className="rounded bg-red-600 px-2 py-1 text-white font-medium hover:bg-red-700"
                    >
                      确认抹除
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmPurge(false)}
                      className="text-ink-muted hover:text-ink"
                    >
                      取消
                    </button>
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {tab === 'lineage' && (
          <div className="space-y-6">
            <section className="space-y-2.5">
              <h4 className="text-xs font-medium text-ink-muted">不可变原始输入（raw_entries）</h4>
              {linkedRaws.length === 0 ? (
                <p className="text-xs text-ink-muted">暂无关联的原始输入。</p>
              ) : (
                linkedRaws.map((raw) => (
                  <div key={raw.raw_id} className="rounded-md border border-line bg-canvas p-3 space-y-1.5">
                    <div className="text-xs text-ink-muted tabular-nums">
                      {raw.raw_id} · {MODALITY_LABELS[raw.modality] ?? raw.modality} · {formatFullTime(raw.captured_at)}
                    </div>
                    <p className="text-sm text-ink leading-relaxed whitespace-pre-wrap">
                      {raw.content_text || '（纯多媒体附件输入）'}
                    </p>
                  </div>
                ))
              )}
            </section>

            <section className="space-y-2.5">
              <h4 className="text-xs font-medium text-ink-muted">AI 处理流水线（processing_runs）</h4>
              {linkedRuns.length === 0 ? (
                <p className="text-xs text-ink-muted">尚无处理记录。</p>
              ) : (
                <ul className="divide-y divide-line border-t border-b border-line">
                  {linkedRuns.map((run) => (
                    <li key={run.run_id} className="py-2.5 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2 text-ink">
                        <span className="font-medium">
                          {run.provider} · {run.model_name}
                        </span>
                        <span className="text-ink-muted">
                          {RUN_STATUS_LABELS[run.status] ?? run.status}
                        </span>
                      </div>
                      <p className="font-mono text-[11px] text-ink-muted truncate">
                        幂等键：{run.idempotency_key}
                      </p>
                      {run.error_message && (
                        <p className="text-red-600 dark:text-red-400">{run.error_message}</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {linkedRelations.length > 0 && (
              <section className="space-y-2">
                <h4 className="text-xs font-medium text-ink-muted">轻量关系图谱（object_relations）</h4>
                <ul className="space-y-1.5 text-xs">
                  {linkedRelations.map((rel, idx) => {
                    const targetId = rel.src_id === obj.object_id ? rel.dst_id : rel.src_id;
                    const isObj = targetId.startsWith('obj_');
                    return (
                      <li key={idx} className="flex items-center gap-2 text-ink-secondary">
                        <span className="font-mono text-ink-muted">{rel.kind}</span>
                        <ArrowRight className="w-3 h-3 text-ink-muted" aria-hidden="true" />
                        {isObj ? (
                          <button
                            type="button"
                            onClick={() => onSelectObjectById(targetId)}
                            className="font-mono text-accent hover:underline"
                          >
                            {targetId}
                          </button>
                        ) : (
                          <span className="font-mono">{targetId}</span>
                        )}
                        <span className="text-ink-muted">· {rel.actor_kind}</span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            <section className="space-y-2.5">
              <h4 className="text-xs font-medium text-ink-muted">同步操作日志（sync_ops）</h4>
              {linkedOps.length === 0 ? (
                <p className="text-xs text-ink-muted">暂无字段变更日志。</p>
              ) : (
                <ul className="divide-y divide-line border-t border-b border-line">
                  {linkedOps.map((op) => (
                    <li key={op.op_id} className="py-2.5 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-ink">
                          {op.actor_kind === 'human' ? '人工' : op.actor_kind === 'ai' ? 'AI' : '系统'} · {op.op_type} ·{' '}
                          <span className="font-mono font-normal">{op.path}</span>
                        </span>
                        <span className="text-ink-muted tabular-nums">{op.merge_hint || 'lww'}</span>
                      </div>
                      <p className="font-mono text-[11px] text-ink-muted truncate">{op.hlc}</p>
                      {op.value_json && (
                        <p className="font-mono text-[11px] text-ink-secondary truncate">
                          {op.value_json}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}

        {tab === 'schema' && (
          <div className="space-y-4">
            <div className="space-y-1 text-xs text-ink-muted">
              <p className="font-mono text-ink">{obj.spec_urn}</p>
              <p className="tabular-nums">HLC：{obj.version_hlc}</p>
            </div>
            <pre className="font-mono text-xs text-ink-secondary bg-surface-muted rounded-md p-3.5 overflow-x-auto leading-relaxed">
              {JSON.stringify(obj, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </aside>
  );
}
