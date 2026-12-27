/**
 * Todo adapter for the shared month `Calendar` shell (P1-6 / C3).
 *
 * Behaviour is locked by `todoCalendar.test.ts` + `calendarAdapter.test.ts`
 * (risk R-6): items land on `due_at` (fallback `reminder_at`), cells show up
 * to three chips with a `+N` overflow, past days with unclosed todos carry
 * the red dot, and selecting a day expands the day panel of compact TodoRows.
 */
import { useMemo, useState } from 'react';
import type { ShiguangObject, TodoStatus } from '@shiguang/core';
import {
  dayKeyOf,
} from '../../features/todo/todoDates';
import { useMobileViewport } from '../../design/useMobileViewport';
import {
  PRIORITY_WEIGHT,
  calendarTimestampOf,
  todoPriorityOf,
  todoStatusOf,
} from '../../features/todo/todoUtils';
import { Calendar, type CalendarSource } from '../calendar/Calendar';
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

const WEEKDAY_SHORT = ['日', '一', '二', '三', '四', '五', '六'] as const;

function defaultTier(): 'week' | 'month' {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches
    ? 'week'
    : 'month';
}

export function TodoCalendar({
  todos,
  onSelect,
  onSetTodoStatus,
  cursor,
  onCursorChange,
}: TodoCalendarProps) {
  const [tier, setTier] = useState<'week' | 'month'>(defaultTier);
  // 手机端：<568px 时周视图日期行只保留「今天」标签，其余天仅编号（宽度受限）。
  const narrowWeek = useMobileViewport() && typeof window !== 'undefined' && window.innerWidth < 568;
  // One pass over all todos → Map<dayKey, items[]>; each cell lookup is O(1).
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

  const source = useMemo<CalendarSource>(
    () => ({
      itemsOn: (key) => dayMap.get(key) ?? [],
      maxPerDay: 3,
      titleOf: (obj) => {
        const t = obj.payload.title;
        return typeof t === 'string' && t.trim() ? t.trim() : '未命名待办';
      },
      summarizeDay: (items) => `${items.length} 项待办`,
      renderChip: (obj, day) => {
        const closed = todoStatusOf(obj) === 'done' || todoStatusOf(obj) === 'cancelled';
        const ts = calendarTimestampOf(obj);
        const objOverdue = !closed && ts !== null && ts < Date.now();
        const title =
          typeof obj.payload.title === 'string' && obj.payload.title.trim()
            ? obj.payload.title.trim()
            : '未命名待办';
        void day;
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
      },
      renderDayPanel: (_key, items) => (
        <div className="divide-y divide-line/70">
          {items.map((obj, index) => (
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
      ),
      renderCellMarks: (_key, date) => {
        const items = dayMap.get(dayKeyOf(date)) ?? [];
        const hasOverdue =
          dayStartMs(date) < dayStartMs(new Date()) &&
          items.some((o) => {
            const s = todoStatusOf(o);
            return s === 'open' || s === 'in_progress';
          });
        if (!hasOverdue) return null;
        return (
          <span
            aria-hidden="true"
            title="这一天有逾期未完成的待办"
            className="h-1.5 w-1.5 rounded-full bg-status-danger"
          />
        );
      },
    }),
    // onSelect/onSetTodoStatus stay stable from the parent list view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dayMap]
  );

  const weekDays = useMemo(() => {
    const now = new Date();
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(base);
      date.setDate(base.getDate() + index);
      const key = dayKeyOf(date);
      return { date, key, items: dayMap.get(key) ?? [] };
    });
  }, [dayMap]);

  const todayKey = dayKeyOf(new Date());

  return (
    <div className="space-y-2 sm:space-y-3">
      {/* 手机端：周/月档位并入日历卡首行（左「周视图」语义 + 右档位），不独占一行；
          桌面端档位照旧独立成行。 */}
      <div
        role="tablist"
        aria-label="待办日历档位"
        data-chrome
        data-calendar-tier
        className="flex items-center justify-end sm:justify-start"
      >
        <div className="sm:hidden mr-auto text-[11px] leading-4 font-medium text-ink-muted">
          周视图
        </div>
        <div className="inline-flex items-center gap-0.5 rounded-md border border-line p-0.5">
        {(
          [
            { id: 'week', label: '周' },
            { id: 'month', label: '月' },
          ] as const
        ).map((option) => (
          <button
            key={option.id}
            type="button"
            role="tab"
            aria-selected={tier === option.id}
            onClick={() => setTier(option.id)}
            className={`h-11 sm:h-7 rounded px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
              tier === option.id
                ? 'bg-accent-soft text-accent'
                : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
            }`}
          >
            {option.label}
          </button>
        ))}
        </div>
      </div>
      {tier === 'month' ? (
        <Calendar
          source={source}
          cursor={cursor}
          onCursorChange={onCursorChange}
          ariaLabel="待办月历"
          onOpenFocused={onSelect}
        />
      ) : (
        <div data-todo-week-view className="space-y-1">
          {weekDays.map(({ date, key, items }, index) => {
            const label =
              key === todayKey
                ? '今天'
                : index === 1
                  ? '明天'
                  : `周${WEEKDAY_SHORT[date.getDay()]}`;
            const showItems = items.slice(0, 3);
            const extra = items.length - showItems.length;
            // 手机空天折叠：只渲染一行 20px 日头（编号 + 「无事项」），不再渲染
            // 「无待办」占位行 —— 一屏从 3-4 天提升到 ≥6 天。
            if (items.length === 0) {
              return (
                <section
                  key={key}
                  aria-label={`${label} ${date.getMonth() + 1}月${date.getDate()}日`}
                  data-day-empty
                  className="flex items-center gap-1.5 border-b border-line/50 px-1 leading-5"
                >
                  <h3
                    className={`${
                      key === todayKey ? 'text-accent' : 'text-ink-muted'
                    } text-[12px] font-medium whitespace-nowrap`}
                  >
                    {label}
                  </h3>
                  <span className="text-[11px] tabular-nums text-ink-muted">
                    {date.getMonth() + 1}/{date.getDate()}
                  </span>
                  <span className="text-[11px] text-ink-muted/70">无事项</span>
                </section>
              );
            }
            return (
              <section key={key} aria-label={`${label} ${date.getMonth() + 1}月${date.getDate()}日`}>
                <div
                  className="flex items-center gap-1.5 px-1"
                  style={{ height: 20 }}
                >
                  <h3
                    className={`${
                      key === todayKey ? 'text-accent' : 'text-ink'
                    } text-[12px] leading-5 font-medium whitespace-nowrap`}
                  >
                    {label}
                  </h3>
                  <span className="text-[11px] leading-5 tabular-nums text-ink-muted">
                    {narrowWeek ? '' : `${date.getMonth() + 1}/`}
                    {date.getDate()} · {items.length} 项
                  </span>
                </div>
                <div className="rounded-md border border-line bg-surface px-1 py-0.5">
                  {showItems.map((obj, i) => (
                    <TodoRow
                      key={obj.object_id}
                      obj={obj}
                      onSelect={onSelect}
                      onSetTodoStatus={onSetTodoStatus}
                      compact
                      staggerIndex={i < 6 ? i : undefined}
                    />
                  ))}
                  {extra > 0 && (
                    <button
                      type="button"
                      onClick={() => setTier('month')}
                      className="w-full rounded px-2 py-1 text-left text-[11px] font-medium text-accent hover:bg-surface-muted"
                    >
                      还有 {extra} 项，切到月历查看
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function dayStartMs(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}
