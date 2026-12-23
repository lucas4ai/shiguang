/**
 * Zero-dependency month calendar for todos.
 *
 * Items land on their `due_at` day (fallback `reminder_at`). Each date cell
 * shows up to three compact chips (+N overflow), highlights today and marks
 * overdue days with a red dot. Selecting a day expands an inline day panel
 * listing that day's todos as compact TodoRows.
 */
import React, { useMemo, useState } from 'react';import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { ShiguangObject, TodoStatus } from '@shiguang/core';
import { TYPE_SCALE } from '../../utils/typography';
import {
  WEEKDAY_LABELS,
  buildMonthGrid,
  dayKeyOf,
} from '../../features/todo/todoDates';
import { PRIORITY_WEIGHT, calendarTimestampOf, todoPriorityOf, todoStatusOf } from '../../features/todo/todoUtils';
import { TodoRow } from './TodoRow';

export interface TodoCalendarProps {
  todos: ShiguangObject[];
  onSelect: (obj: ShiguangObject) => void;
  onSetTodoStatus: (obj: ShiguangObject, next: TodoStatus) => void | Promise<void>;
  /** Controlled month cursor so the reading position survives view switches
   * (the shared animationKey remounts the calendar content on every switch). */
  cursor: { year: number; month: number };
  onCursorChange: (cursor: { year: number; month: number }) => void;
}

const WEEKDAY_MS = 7 * 24 * 3600 * 1000;

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  );
}

function weekdayLabel(date: Date): string {
  return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][date.getDay()];
}

function dayStart(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function TodoCalendar({ todos, onSelect, onSetTodoStatus, cursor, onCursorChange }: TodoCalendarProps) {
  const today = useMemo(() => new Date(), []);
  const todayKey = dayKeyOf(today);
  const setCursor = onCursorChange;
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const dayMap = useMemo(() => {
    const map = new Map<string, ShiguangObject[]>();
    for (const obj of todos) {
      const ts = calendarTimestampOf(obj);
      if (ts === null) continue;
      const key = dayKeyOf(new Date(ts));
      const bucket = map.get(key) ?? [];
      bucket.push(obj);
      map.set(key, bucket);
    }
    for (const bucket of map.values()) {
      bucket.sort((a, b) => {
        const closedA = todoStatusOf(a) === 'done' || todoStatusOf(a) === 'cancelled' ? 1 : 0;
        const closedB = todoStatusOf(b) === 'done' || todoStatusOf(b) === 'cancelled' ? 1 : 0;
        if (closedA !== closedB) return closedA - closedB;
        const pa = PRIORITY_WEIGHT[todoPriorityOf(a)] ?? 9;
        const pb = PRIORITY_WEIGHT[todoPriorityOf(b)] ?? 9;
        if (pa !== pb) return pa - pb;
        return (calendarTimestampOf(a) ?? 0) - (calendarTimestampOf(b) ?? 0);
      });
    }
    return map;
  }, [todos]);

  const cells = useMemo(
    () => buildMonthGrid(cursor.year, cursor.month),
    [cursor.year, cursor.month]
  );

  const monthTodoCount = useMemo(() => {
    let count = 0;
    for (const cell of cells) {
      count += dayMap.get(dayKeyOf(cell))?.length ?? 0;
    }
    return count;
  }, [cells, dayMap]);

  const shiftMonth = (delta: number) => {
    const next = new Date(cursor.year, cursor.month + delta, 1);
    setCursor({ year: next.getFullYear(), month: next.getMonth() });
  };

  const goToday = () => {
    setCursor({ year: today.getFullYear(), month: today.getMonth() });
    setSelectedKey(todayKey);
  };

  const selectedDateObj = selectedKey ? new Date(selectedKey.replace(/-/g, '/')) : null;
  const selectedItems = selectedKey ? dayMap.get(selectedKey) ?? [] : [];

  return (
    <div className="space-y-4">
      {/* Month navigation */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="上一月"
            onClick={() => shiftMonth(-1)}
            className="rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className={`min-w-[96px] text-center ${TYPE_SCALE.cardTitle} text-ink tabular-nums`}>
            {cursor.year} 年 {cursor.month + 1} 月
          </span>
          <button
            type="button"
            aria-label="下一月"
            onClick={() => shiftMonth(1)}
            className="rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex items-center gap-2">
          <span className={`${TYPE_SCALE.rowMeta} text-ink-muted tabular-nums`}>
            本月 {monthTodoCount} 项
          </span>
          <button
            type="button"
            onClick={goToday}
            className={`rounded-md border border-line px-2.5 py-1 ${TYPE_SCALE.rowMeta} font-medium text-ink-secondary transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40`}
          >
            今天
          </button>
        </div>
      </div>

      {/* Weekday header */}
      <div
        role="row"
        className="grid grid-cols-7 gap-1 border-b border-line pb-1.5 text-center"
        aria-label="星期"
      >
        {WEEKDAY_LABELS.map((label) => (
          <span key={label} className={`${TYPE_SCALE.rowMeta} font-semibold text-ink-muted`}>
            {label}
          </span>
        ))}
      </div>

      {/* Month grid */}
      <div className="grid grid-cols-7 gap-1">
        {cells.map((cell) => {
          const key = dayKeyOf(cell);
          const inMonth = cell.getMonth() === cursor.month;
          const isToday = key === todayKey;
          const items = dayMap.get(key) ?? [];
          const visible = items.slice(0, 3);
          const overflow = items.length - visible.length;
          const hasOverdue =
            dayStart(cell) < dayStart(today) &&
            items.some((o) => {
              const s = todoStatusOf(o);
              return s === 'open' || s === 'in_progress';
            });
          const isSelected = key === selectedKey;
          return (
            <div
              key={key}
              role="gridcell"
              aria-label={`${cell.getMonth() + 1}月${cell.getDate()}日，${items.length} 项待办`}
              className={`flex min-h-[76px] flex-col gap-1 rounded-md border px-1.5 py-1 transition-colors sm:min-h-[92px] ${
                isSelected
                  ? 'border-accent/60 bg-accent-soft/40'
                  : isToday
                    ? 'border-accent/40 bg-accent-soft/20'
                    : 'border-transparent hover:border-line hover:bg-surface-muted/50'
              } ${inMonth ? '' : 'opacity-45'}`}
            >
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setSelectedKey(isSelected ? null : key)}
                  aria-pressed={isSelected}
                  aria-label={`查看 ${cell.getMonth() + 1}月${cell.getDate()}日的待办清单`}
                  className={`inline-flex min-h-[20px] min-w-[22px] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                    isToday
                      ? 'bg-accent text-white dark:text-slate-950'
                      : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                  }`}
                >
                  {cell.getDate()}
                </button>
                {hasOverdue && (
                  <span
                    aria-hidden="true"
                    title="这一天有逾期未完成的待办"
                    className="h-1.5 w-1.5 rounded-full bg-status-danger"
                  />
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                {visible.map((obj) => {
                  const closed = todoStatusOf(obj) === 'done' || todoStatusOf(obj) === 'cancelled';
                  const ts = calendarTimestampOf(obj);
                  const objOverdue = !closed && ts !== null && ts < today.getTime();
                  const title =
                    typeof obj.payload.title === 'string' && obj.payload.title.trim()
                      ? obj.payload.title.trim()
                      : '未命名待办';
                  return (
                    <button
                      key={obj.object_id}
                      type="button"
                      onClick={() => onSelect(obj)}
                      aria-label={`打开待办「${title}」`}
                      className={`flex min-w-0 items-center gap-1 rounded px-1 py-0.5 text-left text-[11px] leading-4 transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                        closed ? 'text-ink-muted line-through decoration-ink-muted/60' : 'text-ink'
                      } ${objOverdue ? 'text-status-danger' : ''}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          todoPriorityOf(obj) === 'urgent'
                            ? 'bg-status-danger'
                            : todoPriorityOf(obj) === 'high'
                              ? 'bg-status-warning'
                              : closed
                                ? 'bg-status-muted'
                                : 'bg-accent/70'
                        }`}
                      />
                      <span className="truncate">{title}</span>
                    </button>
                  );
                })}
                {overflow > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedKey(key)}
                    aria-label={`还有 ${overflow} 项，展开 ${cell.getMonth() + 1}月${cell.getDate()}日清单`}
                    className="rounded px-1 text-left text-[10px] font-medium text-ink-muted tabular-nums transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                  >
                    +{overflow}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Day panel (expands below the grid) */}
      {selectedKey && selectedDateObj && (
        <div className="sg-todo-enter rounded-lg border border-line bg-surface p-3" role="region" aria-label="当日待办清单">
          <div className="mb-2 flex items-center justify-between gap-3">
            <h3 className="text-[13px] font-semibold text-ink">
              {selectedDateObj.getMonth() + 1}月
              {selectedDateObj.getDate()}日
              {' · '}
              {weekdayLabel(selectedDateObj)}
              <span className="ml-2 text-[11px] font-normal text-ink-muted tabular-nums">
                {selectedItems.length} 项
              </span>
              {selectedKey === todayKey && (
                <span className="ml-1.5 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">
                  今天
                </span>
              )}
            </h3>
            <button
              type="button"
              aria-label="关闭当日清单"
              onClick={() => setSelectedKey(null)}
              className="rounded p-1 text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          {selectedItems.length === 0 ? (
            <p className={`px-1 py-3 text-center ${TYPE_SCALE.rowMeta} text-ink-muted`}>
              这一天没有待办，点击日期上的数字关闭此清单。
            </p>
          ) : (
            <div className="divide-y divide-line/70">
              {selectedItems.map((obj, index) => (
                <TodoRow
                  key={obj.object_id}
                  obj={obj}
                  onSelect={onSelect}
                  onSetTodoStatus={onSetTodoStatus}
                  compact
                  staggerIndex={index < 6 ? index : undefined}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
