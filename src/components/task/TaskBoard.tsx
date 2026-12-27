import { Plus } from 'lucide-react';
import { SPEC_URNS, type ShiguangObject, type TaskState } from '@shiguang/core';
import { StatusBadge } from '../shared';
import { TaskBoardCard } from './TaskBoardCard';
import { TASK_BOARD_COLUMNS, taskStateOfObject } from '../../features/task/taskUtils';

export interface TaskBoardProps {
  objects: ShiguangObject[];
  onSelect: (obj: ShiguangObject) => void;
  /** 列头「+」：按该列状态预填新建表单（Plane 式）。缺省时隐藏。 */
  onCreateInStatus?: (status: TaskState) => void;
}

/** Linear-style 5-column status board with horizontal scroll and column counts. */
export function TaskBoard({ objects, onSelect, onCreateInStatus }: TaskBoardProps) {
  const byState = new Map<string, ShiguangObject[]>(
    TASK_BOARD_COLUMNS.map((col) => [col.status, []])
  );
  for (const obj of objects) {
    byState.get(taskStateOfObject(obj))?.push(obj);
  }

  return (
    <div
      data-board-scroll
      className="flex gap-3 overflow-x-auto pb-2 -mx-1 px-1 no-scrollbar"
      aria-label="按任务状态分列的看板"
    >
      {TASK_BOARD_COLUMNS.map((col) => {
        const items = byState.get(col.status) ?? [];
        return (
          <section
            key={col.status}
            aria-label={`${col.label}列，${items.length} 项`}
            className="flex w-[260px] shrink-0 flex-col rounded-lg border border-line bg-surface-muted/40 sm:w-[276px]"
          >
            <header className="flex items-center justify-between gap-2 border-b border-line px-3 py-2.5">
              <span className="inline-flex min-w-0 items-center gap-2">
                <StatusBadge specUrn={SPEC_URNS.TASK} status={col.status} />
                <span className="text-[11px] leading-4 tabular-nums text-ink-muted">
                  {items.length}
                </span>
              </span>
              {onCreateInStatus && (
                <button
                  type="button"
                  onClick={() => onCreateInStatus(col.status)}
                  aria-label={`新建${col.label}任务`}
                  title={`按「${col.label}」状态新建任务`}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-accent-soft hover:text-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </header>
            <div className="space-y-2 p-2">
              {items.length === 0 ? (
                <p className="rounded-md border border-dashed border-line/80 px-2 py-5 text-center text-[11px] text-ink-muted">
                  暂无任务
                </p>
              ) : (
                items.map((obj) => (
                  <TaskBoardCard key={obj.object_id} obj={obj} onSelect={onSelect} />
                ))
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
