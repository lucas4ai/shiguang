import { useState } from 'react';
import { GitMerge, Plus, X, Check } from 'lucide-react';
import type { CaptureRoute } from '@shiguang/core';
import { getSpecLabel, formatShortTime, TODO_STATUS_LABELS } from '../utils/format';

export interface CaptureRoutePromptProps {
  route: CaptureRoute;
  text: string;
  busy: boolean;
  plannedPayload?: Record<string, unknown>;
  onMerge: (objectId: string) => void;
  onCreate: () => void;
  onDismiss: () => void;
}

/**
 * Shown when a new user input looks related to existing objects but the
 * router is not certain. The user picks either the object to append into or
 * a fresh object, so nothing gets merged behind their back.
 */
export function CaptureRoutePrompt({
  route,
  text,
  busy,
  plannedPayload,
  onMerge,
  onCreate,
  onDismiss,
}: CaptureRoutePromptProps) {
  const [selectedId, setSelectedId] = useState(route.candidates[0]?.object_id ?? '');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/45" onClick={onDismiss} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="这条输入属于哪个已有对象"
        className="relative z-10 w-full max-w-lg rounded-xl border border-line bg-surface shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-ink">这条输入要合并到已有对象吗？</h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              看起来和相关对象有关，但不够确定。选一个合并，或者直接新建。
            </p>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="关闭"
            className="shrink-0 rounded-md p-1.5 text-ink-muted hover:bg-surface-muted hover:text-ink"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3 px-5 py-4">
          <p className="rounded-md bg-surface-muted px-3 py-2 text-xs leading-relaxed text-ink-secondary">
            {text || '（无纯文本输入）'}
          </p>

          {plannedPayload && typeof plannedPayload.title === 'string' && plannedPayload.title && (
            <div className="rounded-md border border-line bg-canvas px-3 py-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                <span className="font-medium text-ink-secondary">AI 规划结果</span>
                <span>
                  状态：{TODO_STATUS_LABELS[String(plannedPayload.status ?? 'open')] ?? '未开始'}
                  {' · '}优先级：{String(plannedPayload.priority ?? 'normal')}
                </span>
              </div>
              <p className="text-sm font-medium text-ink">{plannedPayload.title}</p>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink-muted tabular-nums">
                {typeof plannedPayload.started_at === 'string' && plannedPayload.started_at && (
                  <span>开始 {formatShortTime(plannedPayload.started_at)}</span>
                )}
                {typeof plannedPayload.due_at === 'string' && plannedPayload.due_at && (
                  <span>截止 {formatShortTime(plannedPayload.due_at)}</span>
                )}
                {typeof plannedPayload.reminder_at === 'string' && plannedPayload.reminder_at && (
                  <span>提醒 {formatShortTime(plannedPayload.reminder_at)}</span>
                )}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            {route.candidates.map((candidate) => {
              const active = selectedId === candidate.object_id;
              return (
                <button
                  key={candidate.object_id}
                  type="button"
                  onClick={() => setSelectedId(candidate.object_id)}
                  className={`flex w-full items-center gap-2.5 rounded-md border px-3 py-2 text-left transition-colors ${
                    active
                      ? 'border-accent bg-accent-soft'
                      : 'border-line hover:border-line-strong'
                  }`}
                >
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                      active ? 'border-accent bg-accent text-white dark:text-slate-950' : 'border-line-strong'
                    }`}
                  >
                    {active && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">
                      {candidate.title || candidate.object_id}
                    </span>
                    <span className="block text-[11px] text-ink-muted">
                      {getSpecLabel(candidate.spec_urn)} · {candidate.object_id}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3">
          <button
            type="button"
            onClick={onCreate}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-md border border-line px-3 py-1.5 text-xs font-medium text-ink-secondary hover:bg-surface-muted disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            不合并，新建对象
          </button>
          <button
            type="button"
            onClick={() => selectedId && onMerge(selectedId)}
            disabled={busy || !selectedId}
            className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-1.5 text-xs font-medium text-white dark:text-slate-950 hover:bg-accent-hover disabled:opacity-50"
          >
            <GitMerge className="w-3.5 h-3.5" />
            {busy ? '合并中…' : '合并到所选对象'}
          </button>
        </div>
      </div>
    </div>
  );
}
