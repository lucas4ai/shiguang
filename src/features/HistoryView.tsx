import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { RefreshCw, Camera, MessageSquarePlus } from 'lucide-react';
import {
  buildTimelineEntries,
  type ActivityLog,
  type ObjectSnapshot,
  type ProcessingRun,
  type RawEntry,
  type ShiguangObject,
  type SyncOp,
} from '@shiguang/core';
import { UnderlineTabBar } from '../components/UnderlineTabBar';
import { ActivityTimelineView } from './ActivityTimelineView';
import {
  MODALITY_LABELS,
  RUN_STATUS_LABELS,
  formatFullTime,
  getSpecLabel,
} from '../utils/format';

interface HistoryViewProps {
  rawEntries: RawEntry[];
  processingRuns: ProcessingRun[];
  syncOps: SyncOp[];
  activityLogs: ActivityLog[];
  snapshots: ObjectSnapshot[];
  objectsById: Record<string, ShiguangObject>;
  reparseBusyId: string | null;
  onReparseRaw: (raw: RawEntry) => Promise<void>;
  onSelectObject: (obj: ShiguangObject) => void;
  onCreateSnapshot: () => Promise<number>;
  /** 跳转设置页 AI 调试日志区块（ADR-008 §4，最小入口）。 */
  onOpenAiDebugLogs: () => void;
}

/** 长列表分页步长（P2-7 ④）：原始输入 / OpLog 每次只渲染 50 条。 */
const HISTORY_PAGE_SIZE = 50;

/** 表格封面：读屏进来先说这张表是什么（P2-7 ⑩）。 */
function TableCaption({ children }: { children: ReactNode }) {
  return <caption className="px-4 py-2 text-left text-[12px] leading-4 text-ink-muted">{children}</caption>;
}

export function HistoryView({
  rawEntries,
  processingRuns,
  syncOps,
  activityLogs,
  snapshots,
  objectsById,
  reparseBusyId,
  onReparseRaw,
  onSelectObject,
  onCreateSnapshot,
  onOpenAiDebugLogs,
}: HistoryViewProps) {
  const [tab, setTab] = useState<'timeline' | 'raw' | 'runs' | 'oplog'>('timeline');
  const [actorFilter, setActorFilter] = useState<'all' | 'human' | 'ai'>('all');
  const [snapNote, setSnapNote] = useState<string | null>(null);
  const [rawVisible, setRawVisible] = useState(HISTORY_PAGE_SIZE);
  const [opVisible, setOpVisible] = useState(HISTORY_PAGE_SIZE);

  // 切换页签时把分页回到第一页（否则从「第 3 页」回到「第 1 页」会看不到内容）。
  useEffect(() => {
    setRawVisible(HISTORY_PAGE_SIZE);
    setOpVisible(HISTORY_PAGE_SIZE);
  }, [tab]);

  const timelineEntries = useMemo(
    () => buildTimelineEntries({ rawEntries, processingRuns, syncOps, activityLogs, objectsById }),
    [rawEntries, processingRuns, syncOps, activityLogs, objectsById]
  );

  const historyTabs = useMemo(
    () => [
      { id: 'timeline', label: '操作时间线', count: timelineEntries.length },
      { id: 'raw', label: '原始输入', count: rawEntries.length },
      { id: 'runs', label: 'AI 流水线', count: processingRuns.length },
      // OpLog 与快照页签的计数保留「N / M」口径（快照数来自 props.snapshots）。
      { id: 'oplog', label: 'OpLog 与快照', count: syncOps.length + snapshots.length },
    ],
    [timelineEntries.length, rawEntries.length, processingRuns.length, syncOps.length, snapshots.length]
  );

  const visibleOps = syncOps.filter((op) =>
    actorFilter === 'all' ? true : op.actor_kind === actorFilter
  );

  /** raw_id → 衍生 runs 映射：一次 O(n) 归并，替代列表里 O(n×m) 的 filter。 */
  const runsByRawId = useMemo(() => {
    const map: Record<string, ProcessingRun[]> = Object.create(null);
    for (const run of processingRuns) (map[run.raw_id] ??= []).push(run);
    return map;
  }, [processingRuns]);

  const handleSnapshot = async () => {
    const count = await onCreateSnapshot();
    setSnapNote(`已为 ${count} 个活跃对象写入 object_snapshots 检查点快照。`);
  };

  return (
    <div className="min-w-0 space-y-2 sm:space-y-3">
      {/* 信息密度 v2：说明收进 title tooltip，动作按钮与标题同行；无可见描述行。 */}
      <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3" data-chrome>
        <h2
          className="text-[20px] leading-7 font-semibold tracking-normal text-ink"
          title="所有输入、AI 分流、字段补丁与检索动作统一留痕；原始输入只增不改，留痕不进倒排索引但可基于记录查找。"
        >
          输入血缘与操作留痕
        </h2>
        {tab === 'oplog' && (
          <button
            type="button"
            onClick={handleSnapshot}
            className="inline-flex h-11 sm:h-9 items-center gap-1.5 self-start sm:self-auto rounded-md border border-line-strong bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-muted transition-colors whitespace-nowrap shrink-0"
          >
            <Camera className="w-3.5 h-3.5" />
            写入压缩快照
          </button>
        )}
        {tab === 'runs' && (
          <button
            type="button"
            data-history-ai-debug-link
            onClick={onOpenAiDebugLogs}
            className="inline-flex h-11 sm:h-9 items-center gap-1.5 self-start sm:self-auto rounded-md border border-line-strong bg-surface px-3 text-xs font-medium text-ink hover:bg-surface-muted transition-colors whitespace-nowrap shrink-0"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            AI 调试日志（含反馈）
          </button>
        )}
      </div>

      {snapNote && (
        <p
          role="status"
          aria-live="polite"
          data-history-snap-note
          className="text-xs text-accent bg-accent-soft rounded-md px-3.5 py-2"
        >
          {snapNote}
        </p>
      )}

      {/* Sub-navigation：统一 `UnderlineTabBar`（roving tabindex + ←/→/Home/End，P0-11） */}
      <UnderlineTabBar
        items={historyTabs}
        activeId={tab}
        onChange={(id) => setTab(id as 'timeline' | 'raw' | 'runs' | 'oplog')}
        ariaLabel="切换历史视图"
      />

      {tab === 'timeline' && (
        <ActivityTimelineView
          entries={timelineEntries}
          objectsById={objectsById}
          onSelectObject={onSelectObject}
        />
      )}

      {tab === 'raw' && (
        <div className="divide-y divide-line rounded-lg border border-line bg-surface">
          {rawEntries.length === 0 ? (
            <p className="py-10 text-center text-[13px] leading-5 text-ink-muted">尚无原始多模态输入。</p>
          ) : (
            rawEntries.slice(0, rawVisible).map((raw) => {
              const runs = runsByRawId[raw.raw_id] ?? [];
              const busy = reparseBusyId === raw.raw_id;
              return (
                <div key={raw.raw_id} className="px-3 py-3 sm:px-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[12px] leading-4 text-ink-muted tabular-nums flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-ink-secondary">{raw.raw_id}</span>
                      <span aria-hidden="true">·</span>
                      <span>{MODALITY_LABELS[raw.modality] ?? raw.modality}</span>
                      <span aria-hidden="true">·</span>
                      <span>{raw.source_device}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatFullTime(raw.captured_at)}</span>
                      {raw.blob_ids.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{raw.blob_ids.length} 个附件</span>
                        </>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onReparseRaw(raw)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-surface-muted disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className={`w-3 h-3 ${busy ? 'animate-spin' : ''}`} />
                      {busy ? '重解析中…' : '无损重解析'}
                    </button>
                  </div>

                  <p className="break-words text-[13px] leading-5 text-ink whitespace-pre-wrap">
                    {raw.content_text || '（纯多媒体附件输入）'}
                  </p>

                  {runs.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] leading-4 text-ink-muted pt-0.5">
                      <span>衍生对象：</span>
                      {runs
                        .flatMap((r) => r.outputs)
                        .map((out, idx) => {
                          const target = objectsById[out.object_id];
                          return target ? (
                            <button
                              key={`${out.object_id}-${idx}`}
                              type="button"
                              onClick={() => onSelectObject(target)}
                              className="inline-flex min-h-6 items-center rounded text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                            >
                              {getSpecLabel(out.spec_urn)} · {out.object_id}
                            </button>
                          ) : (
                            <span key={`${out.object_id}-${idx}`} className="font-mono">
                              {out.object_id}
                            </span>
                          );
                        })}
                    </div>
                  )}
                </div>
              );
            })
          )}
          {rawEntries.length > rawVisible && (
            <div className="p-4 text-center">
              <button
                type="button"
                data-history-load-more="raw"
                onClick={() => setRawVisible((n) => n + HISTORY_PAGE_SIZE)}
                className="rounded-md border border-line px-4 py-2 text-xs text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors"
              >
                加载更多（已显示 {rawVisible} / {rawEntries.length}）
              </button>
            </div>
          )}
        </div>
      )}

      {tab === 'runs' && (
        <>
        {/* 手机端卡片行（≤md）；≥md 仍是表格。 */}
        <div
          className="divide-y divide-line rounded-lg border border-line bg-surface md:hidden"
          data-history-runs-cards
        >
          {processingRuns.length === 0 ? (
            <p className="px-4 py-10 text-center text-[13px] leading-5 text-ink-muted">尚无 AI 流水线记录。</p>
          ) : (
            processingRuns.map((run) => (
              <div key={run.run_id} className="space-y-1 px-3 py-2.5 text-[12px] leading-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate font-mono text-[12px] leading-4 tabular-nums text-ink">{run.run_id}</span>
                  <span
                    className={`shrink-0 font-medium ${
                      run.status === 'failed'
                        ? 'text-red-600 dark:text-red-400'
                        : run.status === 'succeeded'
                          ? 'text-accent'
                          : 'text-ink-muted'
                    }`}
                  >
                    {RUN_STATUS_LABELS[run.status] ?? run.status}
                  </span>
                </div>
                <p className="break-all font-mono text-[12px] leading-4 text-ink-muted">原始输入 {run.raw_id}</p>
                <p className="text-[13px] leading-5 text-ink">
                  {run.provider}
                  <span className="font-mono text-[12px] leading-4 text-ink-muted"> · {run.model_name}</span>
                </p>
                <p className="break-all font-mono text-[12px] leading-4 text-ink-secondary" title={run.idempotency_key}>
                  幂等键 {run.idempotency_key}
                </p>
                {run.error_message && (
                  <p className="text-[12px] leading-4 text-red-600 dark:text-red-400">{run.error_message}</p>
                )}
                <p className="font-mono text-[12px] leading-4 tabular-nums text-ink-muted">
                  {formatFullTime(run.created_at)}
                </p>
              </div>
            ))
          )}
        </div>
        <div className="hidden overflow-x-auto rounded-lg border border-line bg-surface md:block">
          <table className="w-full text-left text-[13px] leading-5">
            <TableCaption>AI 流水线：每条原始输入的引擎、幂等键、状态与时间</TableCaption>
            <thead>
              <tr className="border-b border-line bg-surface-muted/40 text-[12px] leading-4 text-ink-muted">
                <th scope="col" className="py-2 px-4 font-medium">Run / 原始输入</th>
                <th scope="col" className="py-2 px-4 font-medium">引擎与模型</th>
                <th scope="col" className="py-2 px-4 font-medium">幂等键</th>
                <th scope="col" className="py-2 px-4 font-medium">状态</th>
                <th scope="col" className="py-2 px-4 font-medium text-right">时间</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {processingRuns.map((run) => (
                <tr key={run.run_id} className="transition-colors hover:bg-surface-muted/50">
                  <td className="py-2.5 px-4 align-top">
                    <p className="font-mono text-[12px] leading-4 tabular-nums text-ink">{run.run_id}</p>
                    <p className="font-mono text-[12px] leading-4 tabular-nums text-ink-muted">{run.raw_id}</p>
                  </td>
                  <td className="py-2.5 px-4 align-top">
                    <p className="text-[13px] leading-5 text-ink font-medium">{run.provider}</p>
                    <p className="font-mono text-[12px] leading-4 text-ink-muted">{run.model_name}</p>
                  </td>
                  <td className="py-2.5 px-4 align-top max-w-[260px]">
                    <p className="font-mono text-[12px] leading-4 text-ink-secondary truncate" title={run.idempotency_key}>
                      {run.idempotency_key}
                    </p>
                    {run.error_message && (
                      <p className="text-[12px] leading-4 text-red-600 dark:text-red-400 mt-1">{run.error_message}</p>
                    )}
                  </td>
                  <td className="py-2.5 px-4 align-top text-[12px] leading-4">
                    <span
                      className={
                        run.status === 'failed'
                          ? 'text-red-600 dark:text-red-400 font-medium'
                          : run.status === 'succeeded'
                            ? 'text-accent font-medium'
                            : 'text-ink-muted'
                      }
                    >
                      {RUN_STATUS_LABELS[run.status] ?? run.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 align-top text-right font-mono text-[12px] leading-4 text-ink-muted tabular-nums whitespace-nowrap">
                    {formatFullTime(run.created_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}

      {tab === 'oplog' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2" data-history-oplog-filters>
            <span className="text-[12px] leading-4 text-ink-muted">操作来源</span>
            <div
              role="group"
              aria-label="按操作来源筛选 OpLog"
              className="inline-flex items-center gap-0.5 rounded-md border border-line bg-surface p-0.5"
            >
              {[
                { id: 'all', label: '全部' },
                { id: 'human', label: '人工编辑' },
                { id: 'ai', label: 'AI 写入' },
              ].map((item) => {
                const active = actorFilter === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setActorFilter(item.id as 'all' | 'human' | 'ai')}
                    className={`inline-flex h-11 sm:h-7 shrink-0 items-center rounded px-2.5 text-[12px] leading-4 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                      active
                        ? 'bg-accent-soft text-accent'
                        : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 手机端卡片行（≤md）；≥md 仍是表格。 */}
          <div className="space-y-3 md:hidden" data-history-oplog-cards>
            <div className="divide-y divide-line rounded-lg border border-line bg-surface">
              {visibleOps.slice(0, opVisible).map((op) => {
                const target = objectsById[op.object_id];
                return (
                  <div key={op.op_id} data-history-oplog-card={op.op_id} className="space-y-1 px-3 py-2.5 text-[12px] leading-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[12px] tabular-nums text-ink-muted">{op.hlc}</span>
                      <span className="shrink-0 text-ink">
                        {op.actor_kind === 'human' ? '人工' : op.actor_kind === 'ai' ? 'AI' : '系统'}
                      </span>
                    </div>
                    <div className="min-w-0">
                      {target ? (
                        <button
                          type="button"
                          onClick={() => onSelectObject(target)}
                          className="inline-flex min-h-6 items-center break-all rounded text-left font-mono text-[12px] text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                        >
                          {op.object_id}
                        </button>
                      ) : (
                        <span className="break-all font-mono text-[12px] text-ink-muted">{op.object_id}</span>
                      )}
                      <p className="break-all font-mono text-[13px] leading-5 text-ink-secondary">{op.path}</p>
                    </div>
                    <p className="font-mono text-[12px] text-ink-secondary">
                      {op.op_type} · {op.merge_hint || 'lww'}
                    </p>
                    <p className="break-all font-mono text-[12px] text-ink-muted">
                      {op.value_json ?? '—'}
                    </p>
                  </div>
                );
              })}
            </div>
            {visibleOps.length > opVisible && (
              <div className="border-t border-line p-3 text-center">
                <button
                  type="button"
                  data-history-load-more="oplog"
                  onClick={() => setOpVisible((n) => n + HISTORY_PAGE_SIZE)}
                  className="rounded-md border border-line px-4 py-2 text-xs text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors"
                >
                  加载更多（已显示 {opVisible} / {visibleOps.length}）
                </button>
              </div>
            )}
          </div>
          <div className="hidden overflow-x-auto rounded-lg border border-line bg-surface md:block">
            <table className="w-full text-left text-[13px] leading-5">
              <TableCaption>字段级操作日志：HLC、对象路径、动作与补丁值</TableCaption>
              <thead>
                <tr className="border-b border-line bg-surface-muted/40 text-[12px] leading-4 text-ink-muted">
                  <th scope="col" className="py-2 px-4 font-medium">HLC 逻辑时钟</th>
                  <th scope="col" className="py-2 px-4 font-medium">对象 / 路径</th>
                  <th scope="col" className="py-2 px-4 font-medium">动作 / 策略</th>
                  <th scope="col" className="py-2 px-4 font-medium">操作者</th>
                  <th scope="col" className="py-2 px-4 font-medium">补丁值</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {visibleOps.slice(0, opVisible).map((op) => {
                  const target = objectsById[op.object_id];
                  return (
                    <tr key={op.op_id} className="transition-colors hover:bg-surface-muted/50">
                      <td className="py-2.5 px-4 font-mono text-[12px] leading-4 text-ink-muted tabular-nums whitespace-nowrap">
                        {op.hlc}
                      </td>
                      <td className="py-3 px-4">
                        {target ? (
                          <button
                            type="button"
                            onClick={() => onSelectObject(target)}
                            className="inline-flex min-h-6 items-center rounded font-mono text-xs text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                          >
                            {op.object_id}
                          </button>
                        ) : (
                          <span className="font-mono text-xs text-ink-muted">{op.object_id}</span>
                        )}
                        <p className="font-mono text-[12px] text-ink-secondary">{op.path}</p>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-ink-secondary whitespace-nowrap">
                        {op.op_type} · {op.merge_hint || 'lww'}
                      </td>
                      <td className="py-3 px-4 text-xs text-ink whitespace-nowrap">
                        {op.actor_kind === 'human' ? '人工' : op.actor_kind === 'ai' ? 'AI' : '系统'}
                      </td>
                      <td className="py-3 px-4 font-mono text-[12px] text-ink-muted max-w-[240px] truncate">
                        {op.value_json ?? '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {visibleOps.length > opVisible && (
              <div className="border-t border-line p-4 text-center">
                <button
                  type="button"
                  data-history-load-more="oplog"
                  onClick={() => setOpVisible((n) => n + HISTORY_PAGE_SIZE)}
                  className="rounded-md border border-line px-4 py-2 text-xs text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors"
                >
                  加载更多（已显示 {opVisible} / {visibleOps.length}）
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
