import { useState } from 'react';
import { Check } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import {
  countNestedSubtasks,
  readNestedSubtasks,
  type NestedSubtask,
} from '../../features/todo/todoUtils';
import { formatShortTime } from '../../utils/format';

/** 缩进最大层级（超出后同一缩进并给出说明，避免深层嵌套吃光列宽）。 */
export const MAX_SUBTASK_DEPTH = 4;

export interface SubtaskListProps {
  subtasks: readonly NestedSubtask[];
  /** 勾选 / 取消某个子任务（id 可为嵌套层级内任意节点）。 */
  onToggle: (id: string) => void;
  /** 就地重命名子任务；缺省时点击文本仅切换完成态。 */
  onRename?: (id: string, text: string) => void | Promise<void>;
  size?: 'compact' | 'comfortable';
}

function SubtaskNodeRow({
  node,
  depth,
  onToggle,
  onRename,
  size,
}: {
  node: NestedSubtask;
  depth: number;
  onToggle: (id: string) => void;
  onRename?: (id: string, text: string) => void | Promise<void>;
  size: 'compact' | 'comfortable';
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(node.text);
  const indent = Math.min(depth, MAX_SUBTASK_DEPTH) - 1;
  const children = node.subtasks ?? node.children ?? [];
  const dueText =
    typeof node.due_at === 'string' && node.due_at.trim()
      ? formatShortTime(node.due_at)
      : null;

  const commit = () => {
    const next = draft.trim();
    setEditing(false);
    if (next && next !== node.text && onRename) void onRename(node.id, next);
    else setDraft(node.text);
  };

  return (
    <>
      <div
        data-subtask-row={node.id}
        data-subtask-depth={depth}
        className={`group flex items-center gap-1.5 rounded-md pr-1 transition-colors hover:bg-surface-muted/60 ${
          size === 'compact' ? 'py-0.5' : 'py-1'
        }`}
        style={{ paddingLeft: `${indent * 16 + 4}px` }}
      >
        {indent > 0 && (
          <span aria-hidden="true" className="-ml-2 mr-0.5 h-3.5 w-2 border-l border-b border-line-strong/60" />
        )}
        <button
          type="button"
          role="checkbox"
          aria-checked={node.done}
          aria-label={`${node.done ? '取消完成' : '完成'}子任务「${node.text}」`}
          onClick={(e) => {
            e.stopPropagation();
            onToggle(node.id);
          }}
          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
            node.done
              ? 'border-accent bg-accent text-white dark:text-slate-950'
              : 'border-line-strong bg-surface hover:border-accent'
          }`}
        >
          {node.done && <Check className="h-2.5 w-2.5 stroke-[3]" aria-hidden="true" />}
        </button>
        {editing ? (
          <input
            autoFocus
            value={draft}
            aria-label={`编辑子任务「${node.text}」`}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) commit();
              if (e.key === 'Escape') {
                setDraft(node.text);
                setEditing(false);
              }
            }}
            className="min-w-0 flex-1 rounded border border-accent/60 bg-surface px-1.5 py-0.5 text-[13px] leading-5 text-ink focus:outline-none"
          />
        ) : (
          <button
            type="button"
            aria-label={`子任务「${node.text}」${node.done ? '（已完成）' : ''}`}
            title={onRename ? '点击编辑子任务' : node.text}
            onClick={(e) => {
              e.stopPropagation();
              if (onRename) {
                setDraft(node.text);
                setEditing(true);
              } else {
                onToggle(node.id);
              }
            }}
            className={`min-w-0 flex-1 truncate rounded text-left text-[13px] leading-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
              node.done ? 'text-ink-muted line-through' : 'text-ink-secondary'
            }`}
          >
            {node.text}
          </button>
        )}
        {dueText && (
          <span className="shrink-0 text-[12px] leading-4 tabular-nums text-ink-muted">{dueText}</span>
        )}
        <span
          className={`shrink-0 text-[12px] leading-4 tabular-nums ${
            node.done ? 'text-status-success' : 'text-ink-muted'
          }`}
        >
          {node.done ? '已完成' : '未完成'}
        </span>
      </div>
      {children.length > 0 && (
        <>
          {children.map((child) => (
            <SubtaskNodeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              onToggle={onToggle}
              onRename={onRename}
              size={size}
            />
          ))}
        </>
      )}
    </>
  );
}

/**
 * 待办子任务树（对象 UI 反馈：层级就地展开）：
 * - 支持多层嵌套（`subtasks` / `children`），缩进最多 4 层并提示；
 * - 每行自带 checkbox / 状态 / 可选截止；点击文本就地编辑（onRename 存在时）；
 * - 所有交互 stopPropagation，不会把父行点进详情。
 */
export function SubtaskList({ subtasks, onToggle, onRename, size = 'compact' }: SubtaskListProps) {
  if (subtasks.length === 0) return null;
  const { maxDepth } = countNestedSubtasks(subtasks);
  return (
    <div className="space-y-0.5" data-subtask-tree aria-label="子任务列表">
      {maxDepth > MAX_SUBTASK_DEPTH && (
        <p className="px-1 text-[12px] leading-4 text-ink-muted">
          子任务层级较深，缩进最多展示 {MAX_SUBTASK_DEPTH} 层（更深层级仍可勾选与编辑）。
        </p>
      )}
      {subtasks.map((node) => (
        <SubtaskNodeRow
          key={node.id}
          node={node}
          depth={1}
          onToggle={onToggle}
          onRename={onRename}
          size={size}
        />
      ))}
    </div>
  );
}

/** 从对象读取子任务树（TodoView / ObjectCard 共用）。 */
export function subtasksOfObject(obj: ShiguangObject): NestedSubtask[] {
  return readNestedSubtasks(obj.payload?.subtasks);
}
