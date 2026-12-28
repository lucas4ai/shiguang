import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  Eraser,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  buildAiDebugLogExport,
  filterAiDebugLogs,
  summarizeAiDebugLog,
  summarizeDebugLogStats,
  type DebugLogFilter,
} from '@shiguang/core';
import { DebugFeedbackPanel } from '../../components/shared/DebugFeedbackPanel';
import {
  REJECT_AUTO_NOTE,
  DEBUG_VERDICT_CHOICES,
  describeFeedbackBadge,
  summarizeDebugInput,
} from '../../utils/aiDebugLog';
import {
  formatFullTime,
  getObjectTitle,
  getSpecLabel,
  triggerFileDownload,
} from '../../utils/format';
import { UNDO_WINDOW_MS } from '../../utils/undoBatch';
import type {
  AiDebugLog,
  DebugLogVerdict,
  ShiguangObject,
} from '@shiguang/core';

export interface AiDebugLogPanelProps {
  /** Master switch (default on); off = no new rows, existing rows stay. */
  enabled: boolean;
  onToggleEnabled: (next: boolean) => void | Promise<void>;
  logs: AiDebugLog[];
  objectsById: Record<string, ShiguangObject>;
  onReload: () => Promise<void>;
  onDeleteLog: (logId: string) => Promise<void>;
  /** 删除后的撤销窗口（P2-7 ⑤）：把原行写回，30s 内可一键恢复。 */
  onRestoreLog: (log: AiDebugLog) => Promise<void>;
  onClearLogs: () => Promise<void>;
  onSaveFeedback: (
    logId: string,
    patch: { verdict?: DebugLogVerdict; note?: string }
  ) => Promise<void>;
  onSelectObject: (objectId: string) => void;
  /**
   * 外部（偏好学习的「依据」展开）请求定位并展开某条日志（ADR-014）：
   * 会重置筛选并把该行滚进视野，便于回答「这条偏好到底依据哪几条反馈」。
   */
  focusLogId?: string | null;
  onFocusHandled?: () => void;
}

const MODE_LABELS: Record<AiDebugLog['mode'], string> = {
  triage: '单轮分流',
  agent: '多步 Agent',
  'scope-command': '作用域命令',
  'local-command': '本地命令',
};

const SCOPE_KIND_LABELS: Record<AiDebugLog['scope_kind'], string> = {
  home: '首页',
  type: '类型页',
  object: '对象详情',
  search: '检索',
  none: '无作用域',
};

type FeedbackFilter = 'all' | 'with-feedback' | 'wrong' | 'unsure' | 'ok';
type TimeFilter = 'all' | 'today' | 'week';

const FEEDBACK_FILTERS: Array<{ id: FeedbackFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'with-feedback', label: '有反馈' },
  { id: 'wrong', label: '👎 不对' },
  { id: 'unsure', label: '🤔 不确定' },
];

const TIME_FILTERS: Array<{ id: TimeFilter; label: string }> = [
  { id: 'all', label: '全部时间' },
  { id: 'today', label: '今天' },
  { id: 'week', label: '近 7 天' },
];

function sinceFor(time: TimeFilter): string | null {
  if (time === 'all') return null;
  const now = new Date();
  if (time === 'today') {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  }
  return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
}

function toneClass(tone: 'ok' | 'wrong' | 'unsure' | 'note'): string {
  if (tone === 'ok') return 'border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300';
  if (tone === 'wrong') return 'border-red-300 text-red-700 dark:border-red-800 dark:text-red-300';
  if (tone === 'unsure') return 'border-amber-300 text-amber-700 dark:border-amber-800 dark:text-amber-300';
  return 'border-line-strong text-ink-secondary';
}

/**
 * 设置页「AI 调试日志（开发/反馈）」面板（ADR-008 §3/§6）。
 *
 * 三块：开关 + 说明 + 清空/导出；筛选条；列表 + 详情（输入 → 处理 → 写入
 * 对象 → 反馈编辑）。整个功能可以随时关掉：关掉只是不再写新行，已有行仍可
 * 阅读、反馈、导出、清空，上线后要下线也只改默认值，不动代码。
 */
export function AiDebugLogPanel({
  enabled,
  onToggleEnabled,
  logs,
  objectsById,
  onReload,
  onDeleteLog,
  onRestoreLog,
  onClearLogs,
  onSaveFeedback,
  onSelectObject,
  focusLogId,
  onFocusHandled,
}: AiDebugLogPanelProps) {
  const [feedbackFilter, setFeedbackFilter] = useState<FeedbackFilter>('all');
  const [timeFilter, setTimeFilter] = useState<TimeFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** 单条删除的撤销窗口（P2-7 ⑤）：删除立即生效 + toast「撤销」保持一致性。 */
  const [undo, setUndo] = useState<{ log: AiDebugLog; timer: number } | null>(null);

  // 打开面板时拉一次最新行（提交路径写完就刷新，这里兜住跨页签的情况）。
  useEffect(() => {
    void onReload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 偏好学习的「依据 → 某条日志」跳转（ADR-014）：重置筛选并展开定位。
  // 该行可能落在当前筛选之外，所以先回到「全部 / 全部时间」再展开。
  useEffect(() => {
    if (!focusLogId) return;
    setFeedbackFilter('all');
    setTimeFilter('all');
    setExpandedId(focusLogId);
    onFocusHandled?.();
    // 等列表渲染出来再滚动；元素用 data 属性定位（不引入额外 ref 表）。
    const handle = setTimeout(() => {
      const node = document.querySelector<HTMLElement>(
        `[data-ai-debug-log-row="${focusLogId}"]`
      );
      // P2-7 ⑦：`scrollIntoView` 尊重 `prefers-reduced-motion`（不强制平滑滚动）。
      const reduceMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      node?.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
    }, 0);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusLogId]);

  const filter = useMemo<DebugLogFilter>(
    () => ({
      feedback: feedbackFilter,
      since: sinceFor(timeFilter),
    }),
    [feedbackFilter, timeFilter]
  );

  const visible = useMemo(() => filterAiDebugLogs(logs, filter), [logs, filter]);
  const stats = useMemo(() => summarizeDebugLogStats(logs), [logs]);

  const handleExport = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    const pack = buildAiDebugLogExport(logs, { exportedAt: new Date().toISOString() });
    triggerFileDownload(
      `shiguang-ai-debug-log-${stamp}.json`,
      JSON.stringify(pack, null, 2),
      'application/json;charset=utf-8'
    );
    setNotice(`已导出 ${logs.length} 条 AI 调试日志（含反馈与字段说明）。`);
  };

  const handleClear = async () => {
    setBusy(true);
    try {
      await onClearLogs();
      setExpandedId(null);
      setConfirmClear(false);
      setNotice('已清空全部 AI 调试日志。');
    } finally {
      setBusy(false);
    }
  };

  // 撤销窗口到期（或组件卸载）后清掉可恢复的快照。
  useEffect(() => {
    if (!undo) return;
    return () => window.clearTimeout(undo.timer);
  }, [undo]);

  const handleDelete = async (logId: string) => {
    const target = logs.find((log) => log.log_id === logId);
    setBusy(true);
    try {
      await onDeleteLog(logId);
      if (expandedId === logId) setExpandedId(null);
      // P2-7 ⑤：删除不再「无确认也无撤销」；只有还拿得到原行时才开撤销窗口。
      if (target) {
        if (undo) window.clearTimeout(undo.timer);
        const timer = window.setTimeout(() => setUndo(null), UNDO_WINDOW_MS);
        setUndo({ log: target, timer });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleUndoDelete = async () => {
    if (!undo) return;
    window.clearTimeout(undo.timer);
    setBusy(true);
    try {
      await onRestoreLog(undo.log);
      setNotice('已恢复该条 AI 调试日志。');
    } finally {
      setUndo(null);
      setBusy(false);
    }
  };

  return (
    <section
      data-ai-debug-log-panel
      className="rounded-lg border border-line bg-surface p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-ink">AI 调试日志（开发/反馈）</h3>
          <p className="text-xs text-ink-muted leading-relaxed max-w-2xl">
            记录你每次输入 → AI 处理 → 你的反馈，用于排查问题。数据落在当前数据目录
            （服务端）`SHIGUANG_DATA_DIR`，可随时关闭或清空；导出 JSON 可以发给开发定位问题。上线后
            这个功能可以整块下线（把默认值改成关闭即可，不需要改代码）。
          </p>
        </div>
        <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 text-xs font-medium text-ink">
          <input
            type="checkbox"
            data-ai-debug-log-toggle
            checked={enabled}
            onChange={(e) => void onToggleEnabled(e.target.checked)}
            className="h-4 w-4 accent-[var(--sg-accent,theme(colors.blue.600))]"
          />
          {enabled ? '已开启' : '已关闭'}
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          data-ai-debug-log-export
          onClick={handleExport}
          disabled={logs.length === 0}
          className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-muted transition-colors disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" />
          导出 JSON（{logs.length}）
        </button>
        <button
          type="button"
          onClick={() => void onReload()}
          className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-muted transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          刷新
        </button>
        {!confirmClear ? (
          <button
            type="button"
            data-ai-debug-log-clear
            onClick={() => setConfirmClear(true)}
            disabled={logs.length === 0 || busy}
            className="ml-auto inline-flex min-h-6 items-center gap-1.5 rounded text-xs text-ink-muted hover:text-red-600 dark:hover:text-red-400 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <Eraser className="w-3.5 h-3.5" />
            清空全部
          </button>
        ) : (
          <div className="ml-auto flex items-center gap-2 text-xs">
            <span className="text-red-600 dark:text-red-400">将删除 {logs.length} 条日志</span>
            <button
              type="button"
              data-ai-debug-log-clear-confirm
              onClick={() => void handleClear()}
              disabled={busy}
              className="inline-flex min-h-6 items-center rounded bg-red-600 px-2.5 py-1 font-medium text-white hover:bg-red-700 disabled:opacity-60"
            >
              确认清空
            </button>
            <button
              type="button"
              onClick={() => setConfirmClear(false)}
              className="inline-flex min-h-6 items-center rounded text-ink-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              取消
            </button>
          </div>
        )}
      </div>

      {notice && (
        <p role="status" className="rounded-md bg-accent-soft px-3.5 py-2 text-xs text-accent">
          {notice}
        </p>
      )}

      {/* 单条删除的撤销窗口（P2-7 ⑤）：删除立即生效，30s 内可一键恢复原行。 */}
      {undo && (
        <p
          role="status"
          data-ai-debug-log-undo
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line-strong bg-surface-muted px-3.5 py-2 text-xs text-ink-secondary"
        >
          <span className="min-w-0 truncate">已删除「{summarizeDebugInput(undo.log)}」</span>
          <span className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              data-ai-debug-log-undo-confirm
              onClick={() => void handleUndoDelete()}
              disabled={busy}
              className="rounded-md border border-line-strong bg-surface px-2.5 py-1 font-medium text-ink hover:bg-surface-muted transition-colors disabled:opacity-50"
            >
              撤销
            </button>
            <button
              type="button"
              onClick={() => {
                window.clearTimeout(undo.timer);
                setUndo(null);
              }}
              className="text-ink-muted hover:text-ink transition-colors"
            >
              好
            </button>
          </span>
        </p>
      )}

      {!enabled && (
        <p
          data-ai-debug-log-disabled-hint
          className="rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300"
        >
          开关已关闭：不会再产生新日志，已有 {logs.length} 条仍可查看、写反馈、导出或清空。
        </p>
      )}

      {logs.length === 0 ? (
        <p className="text-xs text-ink-muted">
          还没有日志。{enabled ? '在任意输入框提交一次，这里就会出现记录。' : '开启开关后再提交即可记录。'}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <span className="text-[12px] font-medium text-ink-secondary">筛选</span>
            {FEEDBACK_FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                data-ai-debug-log-filter={item.id}
                aria-pressed={feedbackFilter === item.id}
                onClick={() => setFeedbackFilter(item.id)}
                className={`rounded-md border px-2 py-1 text-[12px] transition-colors ${
                  feedbackFilter === item.id
                    ? 'border-accent bg-accent text-white dark:text-slate-950'
                    : 'border-line-strong text-ink-secondary hover:bg-surface-muted hover:text-ink'
                }`}
              >
                {item.label}
              </button>
            ))}
            <span className="mx-1 h-4 w-px bg-line" aria-hidden="true" />
            {TIME_FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                data-ai-debug-log-time={item.id}
                aria-pressed={timeFilter === item.id}
                onClick={() => setTimeFilter(item.id)}
                className={`rounded-md border px-2 py-1 text-[12px] transition-colors ${
                  timeFilter === item.id
                    ? 'border-accent bg-accent text-white dark:text-slate-950'
                    : 'border-line-strong text-ink-secondary hover:bg-surface-muted hover:text-ink'
                }`}
              >
                {item.label}
              </button>
            ))}
            <span className="ml-auto text-[12px] text-ink-muted tabular-nums">
              {visible.length} / {stats.total} 条 · 有反馈 {stats.withFeedback} · 不对 {stats.wrong}
            </span>
          </div>

          <ul className="divide-y divide-line rounded-md border border-line" data-ai-debug-log-list>
            {visible.length === 0 && (
              <li className="px-3 py-4 text-xs text-ink-muted">当前筛选条件下没有日志。</li>
            )}
            {visible.map((log) => {
              const badge = describeFeedbackBadge(log.feedback);
              const expanded = expandedId === log.log_id;
              return (
                <li key={log.log_id} data-ai-debug-log-row={log.log_id}>
                  <div className="flex items-start gap-2 px-3 py-2.5">
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => setExpandedId(expanded ? null : log.log_id)}
                      className="mt-0.5 inline-flex min-h-6 min-w-6 shrink-0 items-center justify-center rounded text-ink-muted hover:text-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                      aria-label={expanded ? '收起日志详情' : '展开日志详情'}
                    >
                      {expanded ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1 space-y-1">
                      <button
                        type="button"
                        onClick={() => setExpandedId(expanded ? null : log.log_id)}
                        className="block w-full text-left"
                      >
                        <p className="truncate text-xs font-medium text-ink">
                          {summarizeDebugInput(log)}
                        </p>
                        <p className="text-[12px] text-ink-muted tabular-nums">
                          {formatFullTime(log.created_at)} · {MODE_LABELS[log.mode] ?? log.mode} ·{' '}
                          {log.scope_label ?? SCOPE_KIND_LABELS[log.scope_kind]}
                        </p>
                        <p className="truncate text-[12px] text-ink-secondary">
                          {summarizeAiDebugLog(log)}
                        </p>
                      </button>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {badge && (
                        <span
                          data-ai-debug-log-badge
                          className={`rounded border px-1.5 py-0.5 text-[12px] ${toneClass(badge.tone)}`}
                        >
                          {badge.text}
                        </span>
                      )}
                      <button
                        type="button"
                        aria-label="删除这条日志"
                        onClick={() => void handleDelete(log.log_id)}
                        disabled={busy}
                        className="inline-flex min-h-6 min-w-6 items-center justify-center rounded p-1 text-ink-muted hover:text-red-600 dark:hover:text-red-400 transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  {expanded && (
                    <LogDetail
                      log={log}
                      objectsById={objectsById}
                      onSelectObject={onSelectObject}
                      onSaveFeedback={onSaveFeedback}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

interface LogDetailProps {
  log: AiDebugLog;
  objectsById: Record<string, ShiguangObject>;
  onSelectObject: (objectId: string) => void;
  onSaveFeedback: AiDebugLogPanelProps['onSaveFeedback'];
}

/** 详情：输入 → 处理链路 → 写入对象 → 反馈编辑（可审计的最小闭环）。 */
function LogDetail({ log, objectsById, onSelectObject, onSaveFeedback }: LogDetailProps) {
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const response = log.response;
  const result = log.result;

  const renderObjectChip = (objectId: string) => {
    const obj = objectsById[objectId];
    const title = obj ? getObjectTitle(obj) : '';
    const label = title || objectId;
    const specLabel = obj ? getSpecLabel(obj.spec_urn) : '';
    return (
      <button
        key={objectId}
        type="button"
        data-ai-debug-log-object={objectId}
        onClick={() => onSelectObject(objectId)}
        className="inline-flex max-w-full items-center gap-1 rounded-md border border-line-strong bg-surface px-2 py-1 text-[12px] text-ink hover:bg-surface-muted transition-colors"
        title={`${objectId}${specLabel ? ` · ${specLabel}` : ''}`}
      >
        <span className="truncate">{label}</span>
        {specLabel && <span className="shrink-0 text-[12px] text-ink-muted">{specLabel}</span>}
        {!obj && <span className="shrink-0 text-[12px] text-ink-muted">（已删除/缺失）</span>}
      </button>
    );
  };

  return (
    <div className="space-y-3 border-t border-line bg-canvas px-3 py-3 sm:px-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <p className="text-[12px] font-medium uppercase tracking-wide text-ink-muted">
            ① 我的输入
          </p>
          <p className="whitespace-pre-wrap break-words rounded-md border border-line bg-surface p-2 text-[12px] leading-relaxed text-ink">
            {log.input_text || '（空输入）'}
          </p>
          <p className="text-[12px] text-ink-muted tabular-nums">
            {SCOPE_KIND_LABELS[log.scope_kind]}
            {log.scope_label ? ` · ${log.scope_label}` : ''}
            {typeof log.attachments === 'number' ? ` · ${log.attachments} 个附件` : ''}
            {log.request?.path ? ` · ${log.request.path}` : ''}
            {typeof log.request?.payload_chars === 'number'
              ? ` · 请求 ${log.request.payload_chars} 字符`
              : ''}
          </p>
          {log.context?.candidates && log.context.candidates.length > 0 && (
            <p className="text-[12px] text-ink-muted tabular-nums">
              候选对象 {log.context.candidates.length} 个（
              {log.context.candidates.slice(0, 3).join(', ')}
              {log.context.candidates.length > 3 ? ' …' : ''}）
            </p>
          )}
          {log.context?.preference_ids && log.context.preference_ids.length > 0 && (
            <p
              data-ai-debug-log-preferences
              className="text-[12px] text-ink-muted tabular-nums"
            >
              本轮注入偏好 {log.context.preference_ids.length} 条（
              {log.context.preference_ids.join(', ')}）——可在设置「偏好学习」里按这些 id 追溯/停用
            </p>
          )}
          {log.user_note_at_creation && (
            <p className="text-[12px] text-ink-secondary">
              提交时的说明：{log.user_note_at_creation}
            </p>
          )}
        </div>

        <div className="space-y-1">
          <p className="text-[12px] font-medium uppercase tracking-wide text-ink-muted">
            ② 系统处理
          </p>
          <p className="text-[12px] text-ink-muted tabular-nums">
            {MODE_LABELS[log.mode] ?? log.mode}
            {response?.provider ? ` · ${response.provider}` : ''}
            {response?.model ? ` · ${response.model}` : ''}
            {typeof response?.latency_ms === 'number' ? ` · ${response.latency_ms}ms` : ''}
          </p>
          {response?.error && (
            <p className="rounded-md border border-red-200 bg-red-50 p-2 text-[12px] text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              错误：{response.error}
            </p>
          )}
          {response?.answer && (
            <div className="rounded-md border border-line bg-surface p-2">
              <p className="text-[12px] font-medium text-ink-muted">answer</p>
              <p className="whitespace-pre-wrap break-words text-[12px] leading-relaxed text-ink">
                {response.answer}
              </p>
            </div>
          )}
          {response?.steps && response.steps.length > 0 && (
            <ol className="list-decimal space-y-0.5 rounded-md border border-line bg-surface p-2 pl-6 text-[12px] text-ink-secondary">
              {response.steps.map((step, index) => (
                <li key={`${log.log_id}-step-${index}`} className="break-words">
                  {step}
                </li>
              ))}
            </ol>
          )}
          {response?.corrections && response.corrections.length > 0 && (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-2 dark:border-amber-900/60 dark:bg-amber-950/40">
              <p className="text-[12px] font-medium text-amber-700 dark:text-amber-300">
                corrections（客户端拒绝执行的 AI 声明）
              </p>
              <ul className="list-disc pl-4 text-[12px] text-amber-700 dark:text-amber-300">
                {response.corrections.map((item, index) => (
                  <li key={`${log.log_id}-corr-${index}`} className="break-words">
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!response && (
            <p className="text-[12px] text-ink-muted">未记录处理响应（请求失败或被跳过）。</p>
          )}
        </div>
      </div>

      <div className="space-y-1">
        <p className="text-[12px] font-medium uppercase tracking-wide text-ink-muted">
          ③ 写入对象
        </p>
        {result?.summary && (
          <p className="text-[12px] text-ink-secondary">{result.summary}</p>
        )}
        {(result?.created_ids?.length ?? 0) + (result?.updated_ids?.length ?? 0) === 0 ? (
          <p className="text-[12px] text-ink-muted">本条没有写入对象。</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {(result?.created_ids ?? []).map((id) => renderObjectChip(id))}
            {(result?.updated_ids ?? []).map((id) => renderObjectChip(id))}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[12px] font-medium uppercase tracking-wide text-ink-muted">
            ④ 我的反馈
          </p>
          {describeFeedbackBadge(log.feedback) && (
            <span
              className={`rounded border px-1.5 py-0.5 text-[12px] ${toneClass(
                describeFeedbackBadge(log.feedback)!.tone
              )}`}
            >
              {describeFeedbackBadge(log.feedback)!.text}
            </span>
          )}
          <button
            type="button"
            data-ai-debug-log-feedback-open
            onClick={() => setFeedbackOpen((prev) => !prev)}
            className="ml-auto rounded-md border border-line-strong px-2 py-1 text-[12px] text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors"
          >
            {feedbackOpen ? '收起反馈编辑' : log.feedback ? '修改反馈' : '写反馈'}
          </button>
        </div>
        {!feedbackOpen && log.feedback?.note && (
          <p className="whitespace-pre-wrap break-words rounded-md border border-line bg-surface p-2 text-[12px] text-ink">
            {log.feedback.note}
          </p>
        )}
        {!feedbackOpen && !log.feedback?.note && !log.feedback?.verdict && (
          <p className="text-[12px] text-ink-muted">
            还没有反馈。点上方「写反馈」，选 👍 / 👎 / 🤔 并说明「我发现的问题」。
          </p>
        )}
        {feedbackOpen && (
          <DebugFeedbackPanel
            feedback={log.feedback}
            summary={summarizeAiDebugLog(log)}
            onSave={(patch) => onSaveFeedback(log.log_id, patch)}
            onCancel={() => setFeedbackOpen(false)}
          />
        )}
        {log.feedback?.note === REJECT_AUTO_NOTE && (
          <p className="text-[12px] text-ink-muted">
            这条是你在 30s 撤销窗口内点「拒绝」时自动标注的。
          </p>
        )}
      </div>
    </div>
  );
}

/** 三态图例（面板底部，帮助用户理解 ok/wrong/unsure 的含义）。 */
export function DebugVerdictLegend() {
  return (
    <p className="text-[12px] text-ink-muted">
      {DEBUG_VERDICT_CHOICES.map((choice) => `${choice.emoji} ${choice.label}`).join(' / ')}
      ：标记只存在本机，导出时随日志一起带给开发。
    </p>
  );
}
