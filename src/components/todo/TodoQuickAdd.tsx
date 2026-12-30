import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Plus } from 'lucide-react';
import type { TodoPriority } from '@shiguang/core';
import { PriorityFlagPicker } from '../shared/PriorityFlag';
import { buildTodoCreatePayload } from '../../features/todo/todoUtils';

export interface TodoQuickAddProps {
  /** 创建待办（一行式创建；由宿主写入仓储，不跳转）。 */
  onCreate: (payload: Record<string, unknown>, tags: string[]) => void | Promise<void>;
  /** 递增信号：变化时展开并聚焦输入框（工具条「新建待办」按钮触发）。 */
  focusSignal?: number;
}

function dueLocalToIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

/**
 * 待办一行式新建（Item 105）：完整复合输入框组件（与 composer / 表单同一套原语），
 * 常驻表格底部一行；聚焦后展开优先级 / 截止 / 标签补充项，Enter 即创建。
 * 复用 `buildTodoCreatePayload`，与 AI / scopeHandler 创建的 payload 形状一致。
 */
export function TodoQuickAdd({ onCreate, focusSignal = 0 }: TodoQuickAddProps) {
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<TodoPriority>('medium');
  const [dueLocal, setDueLocal] = useState('');
  const [tagsRaw, setTagsRaw] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (focusSignal <= 0) return;
    setExpanded(true);
    inputRef.current?.focus({ preventScroll: false });
  }, [focusSignal]);

  const reset = () => {
    setTitle('');
    setPriority('medium');
    setDueLocal('');
    setTagsRaw('');
    setError(null);
  };

  const submit = async () => {
    const text = title.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(null);
    const tags = tagsRaw
      .split(/[,，]/)
      .map((tag) => tag.trim())
      .filter(Boolean);
    const payload = buildTodoCreatePayload(text, dueLocalToIso(dueLocal), { priority });
    try {
      await onCreate(payload, tags);
      reset();
      inputRef.current?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建失败');
    } finally {
      setBusy(false);
    }
  };

  const onBlurContainer = (event: React.FocusEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    if (!title.trim() && !dueLocal && !tagsRaw.trim()) setExpanded(false);
  };

  return (
    <div
      ref={rootRef}
      data-todo-quick-add
      data-todo-quick-add-expanded={expanded ? 'true' : undefined}
      onBlur={onBlurContainer}
      className="sticky bottom-0 z-[5] min-w-0 overflow-hidden rounded-xl border border-line bg-surface shadow-[var(--sg-shadow-card)]"
    >
      <div className="flex min-h-11 items-center gap-2 px-2.5 sm:px-3">
        <Plus className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          value={title}
          data-todo-quick-add-input
          aria-label="快速新建待办"
          placeholder="添加待办，回车创建…"
          onChange={(event) => setTitle(event.target.value)}
          onFocus={() => setExpanded(true)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              void submit();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              if (title.trim()) reset();
              else setExpanded(false);
              inputRef.current?.blur();
            }
          }}
          className="min-w-0 flex-1 bg-transparent py-2 text-body leading-5 text-ink placeholder:text-ink-muted focus:outline-none"
        />
        <button
          type="button"
          data-todo-quick-add-submit
          aria-label="创建待办"
          title="创建待办（Enter）"
          disabled={!title.trim() || busy}
          onClick={() => void submit()}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-accent-solid text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 dark:text-slate-950 sm:h-7 sm:w-7 sm:rounded-md"
        >
          <ArrowUp className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
        </button>
      </div>

      {expanded && (
        <div
          data-todo-quick-add-options
          className="flex flex-wrap items-center gap-2 border-t border-line/70 bg-surface-muted/35 px-2.5 py-2 sm:px-3"
        >
          <PriorityFlagPicker
            value={priority}
            onChange={(next) => setPriority(next)}
            ariaLabel="新建待办优先级"
            className="bg-surface"
          />
          <input
            type="datetime-local"
            value={dueLocal}
            data-todo-quick-add-due
            aria-label="新建待办截止时间"
            title="截止时间（可选）"
            onChange={(event) => setDueLocal(event.target.value)}
            className="h-11 min-w-0 rounded-md border border-line bg-surface px-2 text-meta leading-4 text-ink tabular-nums focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 sm:h-7"
          />
          <input
            type="text"
            value={tagsRaw}
            data-todo-quick-add-tags
            aria-label="新建待办标签（逗号分隔）"
            placeholder="标签，逗号分隔"
            onChange={(event) => setTagsRaw(event.target.value)}
            className="h-11 min-w-0 flex-1 basis-32 rounded-md border border-line bg-surface px-2 text-meta leading-4 text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 sm:h-7"
          />
          {error && (
            <span role="alert" className="text-meta leading-4 text-red-600 dark:text-red-400">
              {error}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
