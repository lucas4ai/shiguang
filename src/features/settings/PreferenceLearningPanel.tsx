import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  ASSISTED_PREFERENCE_KIND_LABELS,
  ASSISTED_PREFERENCE_LIMITS,
  adoptPreferences,
  describePreferenceEvidence,
  removePreference,
  setPreferenceEnabled,
  summarizePreferences,
  updatePreferenceText,
  type AssistedPreference,
  type PreferenceCandidate,
} from '@shiguang/core';
import { formatFullTime } from '../../utils/format';
import { UNDO_WINDOW_MS } from '../../utils/undoBatch';
import type { AiDebugLog } from '@shiguang/core';

export interface PreferenceLearningPanelProps {
  preferences: AssistedPreference[];
  /** 最近一次落库失败 / 成功的提示（由 App 统一 toast，这里只读不写）。 */
  onSavePreferences: (next: AssistedPreference[]) => Promise<void>;
  aiDebugLogs: AiDebugLog[];
  /** 真实模型提炼（失败抛错，UI 提示并可切离线聚类）。 */
  onDistill: () => Promise<{
    candidates: PreferenceCandidate[];
    considered: number;
    rejected: number;
    provider?: string;
    model?: string;
    source: 'model' | 'offline';
  }>;
  /** 离线兜底聚类（不调模型）。 */
  onClusterOffline: () => {
    candidates: PreferenceCandidate[];
    considered: number;
    rejected: number;
    source: 'model' | 'offline';
  };
  onOpenDebugLog?: (logId: string) => void;
}

interface CandidateRow {
  candidate: PreferenceCandidate;
  adopt: boolean;
}

const KIND_ORDER = Object.keys(ASSISTED_PREFERENCE_KIND_LABELS) as Array<
  keyof typeof ASSISTED_PREFERENCE_KIND_LABELS
>;

function confidenceLabel(confidence: 1 | 2 | 3): string {
  if (confidence === 3) return '高（反复确认）';
  if (confidence === 2) return '中（多条一致）';
  return '低（单条反馈）';
}

/**
 * 设置页「偏好学习（从反馈提炼）」面板（ADR-014）。
 *
 * 设计口径（owner）：「偏好注入有点像根据用户行为进行自我学习，现阶段就像增加的
 * 调试功能一样，我给出操作与结果反馈，你从中学习提升」。所以：
 * - 入口紧邻「AI 调试日志」：数据源就是那里的用户反馈；
 * - 「从反馈提炼」出来的是**候选卡片，默认全部不勾选**，用户逐条「采纳」才写入 meta；
 * - 已采纳的条目可改文本 / 关掉开关 / 删除 / 查看「依据哪几条反馈」；
 * - 明确告知：偏好只影响提示词，不自动改对象。
 */
export function PreferenceLearningPanel({
  preferences,
  onSavePreferences,
  aiDebugLogs,
  onDistill,
  onClusterOffline,
  onOpenDebugLog,
}: PreferenceLearningPanelProps) {
  const [busy, setBusy] = useState<'idle' | 'distilling' | 'saving'>('idle');
  const [candidates, setCandidates] = useState<CandidateRow[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState<'model' | 'offline' | null>(null);
  const [expandedEvidenceId, setExpandedEvidenceId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  /** 单条删除的撤销窗口（P2-7 ⑤）：删除立即生效，30s 内可一键恢复。 */
  const [undo, setUndo] = useState<{ pref: AssistedPreference; timer: number } | null>(null);
  const [draftText, setDraftText] = useState('');
  const [adding, setAdding] = useState(false);
  const [newKind, setNewKind] = useState<keyof typeof ASSISTED_PREFERENCE_KIND_LABELS>('naming');
  const [newText, setNewText] = useState('');

  // 撤销窗口到期 / 组件卸载时清掉定时器。
  useEffect(() => {
    if (!undo) return;
    return () => window.clearTimeout(undo.timer);
  }, [undo]);

  const stats = useMemo(() => summarizePreferences(preferences), [preferences]);
  const distillable = useMemo(
    () =>
      aiDebugLogs.filter(
        (log) =>
          (log.feedback?.verdict === 'wrong' || log.feedback?.verdict === 'unsure') &&
          Boolean(log.feedback?.note?.trim())
      ).length,
    [aiDebugLogs]
  );

  const persist = async (next: AssistedPreference[], message?: string) => {
    setBusy('saving');
    try {
      await onSavePreferences(next);
      if (message) setNotice(message);
    } finally {
      setBusy('idle');
    }
  };

  const runDistill = async () => {
    setBusy('distilling');
    setError(null);
    setNotice(null);
    setCandidates(null);
    try {
      const outcome = await onDistill();
      setSource(outcome.source);
      setCandidates(outcome.candidates.map((candidate) => ({ candidate, adopt: false })));
      if (outcome.candidates.length === 0) {
        setNotice(
          outcome.considered === 0
            ? '还没有带说明的 👎 / 🤔 反馈，先去「AI 调试日志」写几条反馈再来提炼。'
            : `模型给出了 ${outcome.considered} 条反馈的归纳，但没有可采纳的条目（${outcome.rejected} 条被清洗丢弃）。`
        );
      } else {
        setNotice(
          `提炼出 ${outcome.candidates.length} 条候选（${outcome.considered} 条反馈参与${
            outcome.rejected > 0 ? `，${outcome.rejected} 条因形状/证据不合格被丢弃` : ''
          }）。默认全部不启用，勾选后再点「采纳选中」。`
        );
      }
    } catch (err) {
      setError(
        err instanceof Error && /^提炼失败/.test(err.message)
          ? err.message
          : '提炼失败，请稍后重试（也可以先试「离线聚类」，不调用模型）。'
      );
    } finally {
      setBusy('idle');
    }
  };

  const runOffline = () => {
    setError(null);
    setNotice(null);
    const outcome = onClusterOffline();
    setSource(outcome.source);
    setCandidates(outcome.candidates.map((candidate) => ({ candidate, adopt: false })));
    if (outcome.candidates.length === 0) {
      setNotice('没有可聚类的反馈：需要 👎 / 🤔 且写了说明的日志。');
    } else {
      setNotice(
        `离线聚类得到 ${outcome.candidates.length} 条候选（不调用模型，直接沿用你的原话）。默认不启用。`
      );
    }
  };

  const adoptSelected = async () => {
    const chosen = (candidates ?? []).filter((row) => row.adopt).map((row) => row.candidate);
    if (chosen.length === 0) {
      setNotice('先勾选要采纳的候选条目。');
      return;
    }
    const result = adoptPreferences(preferences, chosen);
    await persist(
      result.preferences,
      `已采纳 ${chosen.length} 条偏好（新增 ${result.addedIds.length} 条、强化 ${result.updatedIds.length} 条），已注入提示词。`
    );
    setCandidates(null);
    setSource(null);
  };

  const addManual = async () => {
    const text = newText.trim();
    if (!text) return;
    const now = new Date().toISOString();
    // 手写偏好没有反馈依据：直接进列表并启用，证据留空（UI 上「依据」按钮对空证据禁用）。
    const existing = preferences.find(
      (pref) => pref.text.replace(/\s+/g, ' ').toLowerCase() === text.replace(/\s+/g, ' ').toLowerCase()
    );
    const next = existing
      ? setPreferenceEnabled(preferences, existing.id, true, now)
      : [
          ...preferences,
          {
            id: `pref_manual_${Date.now().toString(36)}`,
            kind: newKind,
            text,
            evidence_log_ids: [],
            confidence: 1 as const,
            enabled: true,
            created_at: now,
            updated_at: now,
          },
        ];
    await persist(
      next.slice(0, ASSISTED_PREFERENCE_LIMITS.list),
      existing ? '该偏好已存在，已重新启用。' : '已手动新增一条偏好。'
    );
    setAdding(false);
    setNewText('');
  };

  const toggle = async (pref: AssistedPreference, enabled: boolean) => {
    await persist(setPreferenceEnabled(preferences, pref.id, enabled));
  };

  const saveText = async (pref: AssistedPreference) => {
    const next = updatePreferenceText(preferences, pref.id, draftText);
    setEditingId(null);
    await persist(next, '偏好文本已更新。');
  };

  const remove = async (pref: AssistedPreference) => {
    await persist(removePreference(preferences, pref.id), '已删除该偏好。');
    if (undo) window.clearTimeout(undo.timer);
    const timer = window.setTimeout(() => setUndo(null), UNDO_WINDOW_MS);
    setUndo({ pref, timer });
  };

  const undoRemove = async () => {
    if (!undo) return;
    window.clearTimeout(undo.timer);
    const restored = undo.pref;
    setUndo(null);
    await persist([...preferences, restored], '已恢复该偏好。');
  };

  return (
    <section
      data-preference-learning-panel
      className="rounded-lg border border-line bg-surface p-5 space-y-4"
    >
      <div className="space-y-1">
        <h3 className="text-base font-semibold text-ink">偏好学习（从反馈提炼）</h3>
        <p className="text-xs text-ink-muted leading-relaxed max-w-2xl">
          从「AI 调试日志」里你写过的 👎 / 🤔 反馈归纳可复用偏好，<strong className="text-ink">必须你逐条采纳</strong>
          才会注入提示词。偏好只影响提示词（更懂你的习惯），
          <strong className="text-ink">不会自动改任何对象</strong>，每条都可随时关掉或删除。
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          data-preference-distill
          onClick={() => void runDistill()}
          disabled={busy !== 'idle' || distillable === 0}
          className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-muted transition-colors disabled:opacity-50"
        >
          {busy === 'distilling' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Sparkles className="w-3.5 h-3.5" />
          )}
          从反馈提炼（{distillable} 条反馈）
        </button>
        <button
          type="button"
          data-preference-cluster-offline
          onClick={runOffline}
          disabled={busy !== 'idle' || distillable === 0}
          className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors disabled:opacity-50"
          title="不调用模型，按关键词场景聚类，直接沿用你的原话作为候选"
        >
          离线聚类
        </button>
        <button
          type="button"
          data-preference-add-manual
          onClick={() => {
            setAdding((prev) => !prev);
            setEditingId(null);
          }}
          className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          手写一条
        </button>
        <span className="ml-auto text-[11px] text-ink-muted tabular-nums">
          共 {stats.total} 条 · 已启用 {stats.enabled} · 未启用 {stats.disabled} · 依据{' '}
          {stats.evidenceLogs} 条反馈
        </span>
      </div>

      {notice && (
        <p
          data-preference-notice
          role="status"
          aria-live="polite"
          className="rounded-md bg-accent-soft px-3.5 py-2 text-xs text-accent"
        >
          {notice}
        </p>
      )}
      {error && (
        <p
          data-preference-error
          role="alert"
          className="rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300"
        >
          {error}
        </p>
      )}

      {/* 单条删除的撤销窗口（P2-7 ⑤）。 */}
      {undo && (
        <p
          role="status"
          data-preference-undo
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line-strong bg-surface-muted px-3.5 py-2 text-xs text-ink-secondary"
        >
          <span className="min-w-0 truncate">已删除偏好「{undo.pref.text}」</span>
          <span className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              data-preference-undo-confirm
              onClick={() => void undoRemove()}
              disabled={busy !== 'idle'}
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

      {adding && (
        <div className="space-y-2 rounded-md border border-line bg-canvas p-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={newKind}
              onChange={(e) => setNewKind(e.target.value as keyof typeof ASSISTED_PREFERENCE_KIND_LABELS)}
              className="rounded-md border border-line-strong bg-surface px-2 py-1 text-xs text-ink"
            >
              {KIND_ORDER.map((kind) => (
                <option key={kind} value={kind}>
                  {ASSISTED_PREFERENCE_KIND_LABELS[kind]}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={newText}
              maxLength={ASSISTED_PREFERENCE_LIMITS.text}
              onChange={(e) => setNewText(e.target.value)}
              placeholder="一句话偏好，例如「笔记标题不要自动加日期前缀」"
              className="min-w-0 flex-1 rounded-md border border-line-strong bg-surface px-2 py-1 text-xs text-ink"
            />
            <button
              type="button"
              data-preference-add-confirm
              onClick={() => void addManual()}
              disabled={busy !== 'idle' || !newText.trim()}
              className="rounded bg-accent px-2.5 py-1 text-xs font-medium text-white disabled:opacity-50 dark:text-slate-950"
            >
              添加并启用
            </button>
            <button
              type="button"
              onClick={() => setAdding(false)}
              className="text-xs text-ink-muted hover:text-ink"
            >
              取消
            </button>
          </div>
          <p className="text-[10px] text-ink-muted">
            手写偏好没有反馈依据，置信度记为低；你随时可以关掉或删除。
          </p>
        </div>
      )}

      {candidates && (
        <div
          data-preference-candidates
          className="space-y-2 rounded-md border border-line bg-canvas p-3"
        >
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-medium text-ink">
              候选偏好（{candidates.length}）· {source === 'model' ? '模型提炼' : '离线聚类'}
            </p>
            <span className="rounded border border-line-strong px-1.5 py-0.5 text-[10px] text-ink-muted">
              默认全部不启用
            </span>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setCandidates((prev) => (prev ?? []).map((row) => ({ ...row, adopt: true })))
                }
                className="text-[11px] text-ink-muted hover:text-ink"
              >
                全选
              </button>
              <button
                type="button"
                onClick={() =>
                  setCandidates((prev) => (prev ?? []).map((row) => ({ ...row, adopt: false })))
                }
                className="text-[11px] text-ink-muted hover:text-ink"
              >
                全不选
              </button>
              <button
                type="button"
                data-preference-adopt
                onClick={() => void adoptSelected()}
                disabled={busy !== 'idle'}
                className="rounded bg-accent px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-50 dark:text-slate-950"
              >
                采纳选中
              </button>
              <button
                type="button"
                onClick={() => {
                  setCandidates(null);
                  setNotice(null);
                }}
                className="text-[11px] text-ink-muted hover:text-ink"
              >
                放弃
              </button>
            </div>
          </div>
          {candidates.length === 0 ? (
            <p className="text-[11px] text-ink-muted">没有候选条目。</p>
          ) : (
            <ul className="divide-y divide-line rounded-md border border-line bg-surface">
              {candidates.map((row, index) => (
                <li key={`${row.candidate.text}-${index}`} className="flex items-start gap-2 px-3 py-2">
                  <input
                    type="checkbox"
                    checked={row.adopt}
                    onChange={(e) =>
                      setCandidates((prev) =>
                        (prev ?? []).map((item, i) =>
                          i === index ? { ...item, adopt: e.target.checked } : item
                        )
                      )
                    }
                    className="mt-0.5 h-3.5 w-3.5 accent-[var(--sg-accent,theme(colors.blue.600))]"
                    aria-label={`采纳候选：${row.candidate.text}`}
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="break-words text-xs text-ink">{row.candidate.text}</p>
                    <p className="text-[10px] text-ink-muted tabular-nums">
                      {ASSISTED_PREFERENCE_KIND_LABELS[row.candidate.kind]} · 依据{' '}
                      {row.candidate.evidence_log_ids.length} 条反馈
                      {row.candidate.evidence_log_ids.length <= 2
                        ? `（${row.candidate.evidence_log_ids.join(', ')}）`
                        : ''}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {preferences.length === 0 ? (
        <p className="text-xs text-ink-muted">
          还没有偏好。先去「AI 调试日志」给几条不对的结果写 👎 / 🤔 说明，再回来提炼。
        </p>
      ) : (
        <ul className="divide-y divide-line rounded-md border border-line" data-preference-list>
          {preferences.map((pref) => {
            const evidenceOpen = expandedEvidenceId === pref.id;
            const editing = editingId === pref.id;
            const evidence = evidenceOpen ? describePreferenceEvidence(pref, aiDebugLogs) : [];
            return (
              <li key={pref.id} data-preference-row={pref.id} className="px-3 py-2.5">
                <div className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    data-preference-toggle={pref.id}
                    checked={pref.enabled}
                    onChange={(e) => void toggle(pref, e.target.checked)}
                    disabled={busy !== 'idle'}
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[var(--sg-accent,theme(colors.blue.600))]"
                    aria-label={pref.enabled ? '停用这条偏好' : '启用这条偏好'}
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    {editing ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={draftText}
                          maxLength={ASSISTED_PREFERENCE_LIMITS.text}
                          onChange={(e) => setDraftText(e.target.value)}
                          className="min-w-0 flex-1 rounded-md border border-line-strong bg-surface px-2 py-1 text-xs text-ink"
                        />
                        <button
                          type="button"
                          data-preference-save-text={pref.id}
                          onClick={() => void saveText(pref)}
                          disabled={busy !== 'idle'}
                          className="rounded bg-accent px-2 py-1 text-[11px] font-medium text-white disabled:opacity-50 dark:text-slate-950"
                        >
                          保存
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="text-[11px] text-ink-muted hover:text-ink"
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(pref.id);
                          setDraftText(pref.text);
                          setAdding(false);
                        }}
                        className="block w-full text-left"
                        title="点击编辑偏好文本"
                      >
                        <p
                          className={`break-words text-xs ${
                            pref.enabled ? 'text-ink' : 'text-ink-muted line-through'
                          }`}
                        >
                          {pref.text}
                        </p>
                      </button>
                    )}
                    <p className="text-[10px] text-ink-muted tabular-nums">
                      {ASSISTED_PREFERENCE_KIND_LABELS[pref.kind]} · 置信度{' '}
                      {confidenceLabel(pref.confidence)} · 依据 {pref.evidence_log_ids.length} 条反馈 ·{' '}
                      {pref.enabled ? '已注入提示词' : '未启用'} · 更新 {formatFullTime(pref.updated_at)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      data-preference-evidence={pref.id}
                      onClick={() => setExpandedEvidenceId(evidenceOpen ? null : pref.id)}
                      disabled={pref.evidence_log_ids.length === 0}
                      className="inline-flex items-center gap-1 rounded border border-line-strong px-1.5 py-0.5 text-[10px] text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors disabled:opacity-40"
                    >
                      {evidenceOpen ? (
                        <ChevronDown className="w-3 h-3" />
                      ) : (
                        <ChevronRight className="w-3 h-3" />
                      )}
                      依据
                    </button>
                    <button
                      type="button"
                      data-preference-delete={pref.id}
                      aria-label="删除这条偏好"
                      onClick={() => void remove(pref)}
                      disabled={busy !== 'idle'}
                      className="rounded p-1 text-ink-muted hover:text-red-600 dark:hover:text-red-400 transition-colors disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {evidenceOpen && (
                  <div className="mt-2 space-y-1 rounded-md border border-line bg-canvas p-2">
                    <p className="text-[10px] font-medium text-ink-muted">依据哪几条反馈</p>
                    {evidence.length === 0 ? (
                      <p className="text-[11px] text-ink-muted">这条偏好在日志里没有对应记录。</p>
                    ) : (
                      <ul className="space-y-1">
                        {evidence.map((item) => (
                          <li key={item.logId} className="text-[11px] text-ink-secondary">
                            <button
                              type="button"
                              onClick={() => onOpenDebugLog?.(item.logId)}
                              className="text-left hover:text-ink"
                              title={item.logId}
                            >
                              <span className="break-words">{item.note ?? item.summary}</span>
                              <span className="ml-1 text-[10px] text-ink-muted tabular-nums">
                                {item.createdAt ? formatFullTime(item.createdAt) : ''}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <p className="text-[10px] text-ink-muted leading-relaxed">
        偏好块上限 {ASSISTED_PREFERENCE_LIMITS.promptBlock} 字：启用条目过多时按置信度降序截断，
        只有实际进入提示词的条目会写进调试日志的 <code className="font-mono">context.preference_ids</code>。
        偏好只注入每轮上下文，不写进服务端全局提示词（避免跨会话污染）。
      </p>
    </section>
  );
}
