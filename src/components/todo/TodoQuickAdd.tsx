import { useState } from 'react';
import type { TodoPriority } from '@shiguang/core';
import { PriorityFlagPicker } from '../shared/PriorityFlag';
import { QuickAddShell } from '../shared/QuickAddShell';
import { buildTodoCreatePayload } from '../../features/todo/todoUtils';

export interface TodoQuickAddProps {
  /** 创建待办（一行式创建；由宿主写入仓储，不跳转）。 */
  onCreate: (payload: Record<string, unknown>, tags: string[]) => void | Promise<void>;
  /** 递增信号：变化时展开并聚焦输入框（工具条「新建待办」按钮触发）。 */
  focusSignal?: number;
  /** 二级入口：完整「新建待办」弹窗（高级字段）。 */
  onOpenAdvanced?: () => void;
}

function dueLocalToIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

/**
 * 待办一行式新建（Item 105 / 115）：完整复合输入框组件（与 composer / 表单同一套原语，
 * 复用共享 `QuickAddShell`），常驻待办表格 / 看板底部；聚焦后展开优先级 / 截止 / 标签，
 * Enter 即创建；展开区尾部保留「更多字段」二级入口（完整新建弹窗）。
 * 复用 `buildTodoCreatePayload`，与 AI / scopeHandler 创建的 payload 形状一致。
 */
export function TodoQuickAdd({ onCreate, focusSignal = 0, onOpenAdvanced }: TodoQuickAddProps) {
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<TodoPriority>('medium');
  const [dueLocal, setDueLocal] = useState('');
  const [tagsRaw, setTagsRaw] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <QuickAddShell
      value={title}
      onChange={setTitle}
      onSubmit={submit}
      placeholder="添加待办，回车创建…"
      ariaLabel="快速新建待办"
      submitAriaLabel="创建待办"
      submitTitle="创建待办（Enter）"
      focusSignal={focusSignal}
      expanded={expanded}
      onExpandedChange={setExpanded}
      hasDraft={Boolean(title.trim() || dueLocal || tagsRaw.trim())}
      onClear={reset}
      busy={busy}
      error={error}
      onOpenAdvanced={onOpenAdvanced}
      advancedLabel="更多字段"
      dataAttrs={{
        root: { 'data-todo-quick-add': '' },
        input: { 'data-todo-quick-add-input': '' },
        submit: { 'data-todo-quick-add-submit': '' },
        options: { 'data-todo-quick-add-options': '' },
      }}
      options={
        <>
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
            className="h-11 min-w-0 rounded-md border border-line bg-surface px-2.5 text-body text-ink tabular-nums focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 sm:h-[var(--control-height-lg)]"
          />
          <input
            type="text"
            value={tagsRaw}
            data-todo-quick-add-tags
            aria-label="新建待办标签（逗号分隔）"
            placeholder="标签，逗号分隔"
            onChange={(event) => setTagsRaw(event.target.value)}
            className="h-11 min-w-0 flex-1 basis-32 rounded-md border border-line bg-surface px-2.5 text-body text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 sm:h-[var(--control-height-lg)]"
          />
        </>
      }
    />
  );
}
