/**
 * Shared month-calendar shell (calendar-design.md C1/C2): the 42-cell grid
 * math, weekday header, `+N` overflow, day panel and keyboard navigation live
 * here once. Each data source (todo / event / bill marks) supplies a
 * `CalendarSource` adapter describing what a day contains and how a chip
 * renders, so Todo and Event reuse the same shell with different data.
 *
 * Layout contract (object-ui-contract §4.4): this shell is a content-area
 * member — it renders its own internal scrolling grid and never introduces
 * page-level scrolling or squeezes the bottom composer.
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import { WEEKDAY_LABELS, buildMonthGrid, dayKeyOf, dayKeyToDate } from '../../features/todo/todoDates';
import { sliceVisibleItems } from './calendarAdapter';
import { useMobileViewport } from '../../design/useMobileViewport';
import { MobileSheet } from '../shared/MobileSheet';

/** Controlled cursor; `day` anchors the shown week (defaults to day 1). */
export interface CalendarCursor {
  year: number;
  month: number;
  /** Optional day-of-month anchoring week views (week view stores the week's mid-day). */
  day?: number;
}

export interface CalendarDayContext {
  /** `YYYY-MM-DD` local day key. */
  dayKey: string;
  /** The cell's date (local midnight). */
  date: Date;
  /** True when the cell belongs to the cursor month. */
  inMonth: boolean;
  /** True when the cell is today. */
  isToday: boolean;
}

/**
 * Source adapter: a data provider for the shared shell. `itemsOn` receives
 * each of the 42 day keys once; per-day work must stay O(1) against the map
 * built once per month (calendar-design §9 forbids per-cell filtering).
 */
export interface CalendarSource {
  /** Items landing on a day key (already bucketed by the source). */
  itemsOn: (dayKey: string) => ShiguangObject[];
  /** Max inline chips per cell; extra items collapse into `+N`. */
  maxPerDay?: number;
  /** Reads the display title for the SR announcement / day panel header. */
  titleOf?: (obj: ShiguangObject) => string;
  /** Renders one inline chip (a real, focusable button). */
  renderChip: (obj: ShiguangObject, day: CalendarDayContext) => ReactNode;
  /** Type counts for the screen-reader announcement, e.g. `2 个事件、1 个待办`. */
  summarizeDay?: (items: ShiguangObject[], dayKey?: string) => string;
  /** Item 104：桌面日期格标题右侧内容（农历 / 节气 / 节假日标签），移动端不渲染。 */
  renderDateLabel?: (dayKey: string, date: Date) => ReactNode;
  /** Item 104：桌面日期格主体内容（对象类型图标聚合）；缺省走原有 chip / +N 渲染。 */
  renderCellContent?: (dayKey: string, date: Date, items: ShiguangObject[]) => ReactNode;
  /** Renders the day panel body for a selected day (already expanded list). */
  renderDayPanel?: (dayKey: string, items: ShiguangObject[]) => ReactNode;
  /** Renders entries pinned to the top of a cell (e.g. all-day bars). */
  renderDayTop?: (dayKey: string, date: Date) => ReactNode;
  /** Entries counted but not rendered as chips (e.g. all-day bars); adds to the month header count. */
  extraCountOn?: (dayKey: string) => number;
  /** Header line above the grid (cursor label + counts). */
  renderHeader?: (cursor: CalendarCursor) => ReactNode;
  /** Marks (badge/dot) rendered inside a cell below the chips. */
  renderCellMarks?: (dayKey: string, date: Date) => ReactNode;
  /** Marks rendered at the bottom of a cell (e.g. bill badge). */
  renderCellBottom?: (dayKey: string, date: Date) => ReactNode;
  /** 手机紧凑月历格内的对象色点（缺省用 accent 点）。 */
  renderDot?: (obj: ShiguangObject) => ReactNode;
}

export interface CalendarProps {
  source: CalendarSource;
  cursor: CalendarCursor;
  onCursorChange: (cursor: CalendarCursor) => void;
  /** Grid announces itself with this label (e.g. `待办月历`). */
  ariaLabel: string;
  /** Called with the focused item when `Enter` is pressed on a chip row (open object). */
  onOpenFocused?: (obj: ShiguangObject) => void;
  /** Controlled selected day key（缺省内部 state）：日历页用它在日期格旁弹出当日清单。 */
  selectedKey?: string | null;
  onSelectedKeyChange?: (key: string | null) => void;
  /** Item 104：隐藏桌面端月历下方的就地当日清单（日历页改由右侧侧边栏承接）。 */
  hideDesktopDayPanel?: boolean;
}

function weekdayLabel(date: Date): string {
  return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][date.getDay()];
}

export function Calendar({
  source,
  cursor,
  onCursorChange,
  ariaLabel,
  onOpenFocused,
  selectedKey: selectedKeyProp,
  onSelectedKeyChange,
  hideDesktopDayPanel = false,
}: CalendarProps) {
  const isMobile = useMobileViewport();
  const today = useMemo(() => new Date(), []);
  const todayKey = dayKeyOf(today);
  const [innerSelectedKey, setInnerSelectedKey] = useState<string | null>(null);
  const controlled = selectedKeyProp !== undefined;
  const selectedKey = controlled ? selectedKeyProp : innerSelectedKey;
  const setSelectedKey = useCallback(
    (next: string | null) => {
      if (!controlled) setInnerSelectedKey(next);
      onSelectedKeyChange?.(next);
    },
    [controlled, onSelectedKeyChange]
  );

  const cells = useMemo(
    () => buildMonthGrid(cursor.year, cursor.month),
    [cursor.year, cursor.month]
  );

  const maxPerDay = source.maxPerDay ?? 3;

  // One pass over the visible range; sources expose O(1) lookups per cell.
  const monthItems = useMemo(() => {
    const byKey = new Map<string, ShiguangObject[]>();
    for (const cell of cells) {
      const key = dayKeyOf(cell);
      const items = source.itemsOn(key);
      if (items.length > 0) byKey.set(key, items);
    }
    return byKey;
    // cells + itemsOn identity change together (cursor or source data).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cells, source.itemsOn]);

  const monthCount = useMemo(() => {
    let count = 0;
    for (const cell of cells) {
      const key = dayKeyOf(cell);
      count += source.itemsOn(key).length + (source.extraCountOn?.(key) ?? 0);
    }
    return count;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cells, source.itemsOn, source.extraCountOn]);

  const shiftMonth = (delta: number) => {
    const next = new Date(cursor.year, cursor.month + delta, 1);
    onCursorChange({ year: next.getFullYear(), month: next.getMonth() });
  };

  // 当日清单展开在 42 格网格下方；在桌面一屏内往往落在视口之外，
  // 选中日期后把面板滚进可见区（block:nearest 不扰头部的月导航）。
  const dayPanelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!selectedKey || isMobile) return;
    const panel = dayPanelRef.current;
    if (!panel) return;
    panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedKey, isMobile]);

  const goToday = () => {
    onCursorChange({ year: today.getFullYear(), month: today.getMonth() });
    setSelectedKey(todayKey);
  };

  const handleGridKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      shiftMonth(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      shiftMonth(1);
    } else if (event.key === 't' || event.key === 'T') {
      event.preventDefault();
      goToday();
    } else if (event.key === 'Escape' && selectedKey) {
      event.preventDefault();
      setSelectedKey(null);
    }
  };

  const selectedItems = selectedKey ? monthItems.get(selectedKey) ?? source.itemsOn(selectedKey) : [];
  const selectedDate = selectedKey ? dayKeyToDate(selectedKey) : null;

  // Screen-reader announcement announced once per month toggle (C8):
  // `2026 年 3 月，共 18 项条目` — not per-cell.
  const monthAnnouncement = `${cursor.year} 年 ${cursor.month + 1} 月，本月共 ${monthCount} 项条目`;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 sg-calendar sm:gap-4 md:gap-1.5" onKeyDown={handleGridKeyDown}>
      {/* SR: announces the month summary once on cursor change (polite). */}
      <div role="status" aria-live="polite" className="sr-only">
        {monthAnnouncement}
      </div>
      {/* Month navigation */}
      <div className="flex shrink-0 items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="上一月"
            onClick={() => shiftMonth(-1)}
            className="rounded-md p-0.5 text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="min-w-[88px] text-center text-title font-semibold tabular-nums text-ink">
            {cursor.year} 年 {cursor.month + 1} 月
          </span>
          <button
            type="button"
            aria-label="下一月"
            onClick={() => shiftMonth(1)}
            className="rounded-md p-0.5 text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex items-center gap-2">
          <span className={`hidden text-meta leading-4 text-ink-muted tabular-nums sm:inline`}>
            本月 {monthCount} 项
          </span>
          <button
            type="button"
            onClick={goToday}
            className={`rounded-md border border-line px-2 py-0.5 text-meta leading-4 font-medium text-ink-secondary transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40`}
          >
            今天
          </button>
        </div>
      </div>
      {source.renderHeader?.(cursor)}

      {/* Weekday header (Monday-first, shared with buildMonthGrid)：
          星期表头与单元格日期数字同一水平中心（均居中），网格对齐稳定不漂移。 */}
      <div
        role="row"
        className="grid shrink-0 grid-cols-7 gap-0.5 border-b border-line pb-0.5 text-center sm:gap-1 sm:pb-1.5"
        aria-label="星期"
      >
        {WEEKDAY_LABELS.map((label) => (
          <span
            key={label}
            className="inline-flex h-4 items-center justify-center text-meta leading-4 font-medium tabular-nums text-ink-muted sm:h-6"
          >
            {label}
          </span>
        ))}
      </div>

      {/* Month grid：桌面等行高（auto-rows-fr）+ 格内对象 chip；手机（<md）紧凑：
          日期数字居中 + 对象色点，点日期从底部 Sheet 看当日清单。 */}
      {isMobile ? (
        <div
          role="grid"
          aria-label={ariaLabel}
          className="grid auto-rows-fr grid-cols-7 gap-0"
          data-calendar-compact
        >
          {cells.map((cell) => {
            const key = dayKeyOf(cell);
            const inMonth = cell.getMonth() === cursor.month;
            const isToday = key === todayKey;
            const items = monthItems.get(key) ?? [];
            const extra = source.extraCountOn?.(key) ?? 0;
            const totalDots = Math.min(4, items.length + extra);
            const isSelected = key === selectedKey;
            const srSummary = source.summarizeDay
              ? source.summarizeDay(items)
              : `${items.length + extra} 项`;
            return (
              <div
                key={key}
                role="gridcell"
                aria-label={`${cell.getMonth() + 1}月${cell.getDate()}日，${srSummary}`}
                data-calendar-cell={key}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-0 rounded-lg ${
                  isSelected
                    ? 'bg-accent-soft/70'
                    : isToday
                      ? 'bg-accent-soft/30'
                      : inMonth
                        ? ''
                        : 'opacity-40'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedKey(isSelected ? null : key)}
                  aria-pressed={isSelected}
                  aria-label={`查看 ${cell.getMonth() + 1}月${cell.getDate()}日的清单`}
                  data-calendar-date={key}
                  data-calendar-today={isToday ? 'true' : undefined}
                  className={`inline-flex h-[30px] min-w-[30px] items-center justify-center rounded-full px-1 text-body leading-5 font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                    isToday
                      ? 'bg-accent-solid font-semibold text-white dark:text-slate-950'
                      : isSelected
                        ? 'font-semibold text-accent'
                        : 'text-ink hover:bg-surface-muted'
                  }`}
                >
                  {cell.getDate()}
                </button>
                <span className="flex h-1 items-center justify-center gap-0.5" aria-hidden="true">
                  {items.slice(0, totalDots).map((obj) => (
                    <Fragment key={obj.object_id}>
                      {source.renderDot ? (
                        source.renderDot(obj)
                      ) : (
                        <span className="h-[3px] w-[3px] rounded-full bg-accent-solid" />
                      )}
                    </Fragment>
                  ))}
                  {Array.from({ length: Math.max(0, totalDots - items.length) }).map((_, i) => (
                    <span key={`extra-${i}`} className="h-[3px] w-[3px] rounded-full bg-ink-muted/60" />
                  ))}
                </span>
              </div>
            );
          })}
        </div>
      ) : (
      <div
        role="grid"
        aria-label={ariaLabel}
        data-calendar-month-grid
        className="grid min-h-0 flex-1 auto-rows-fr grid-cols-7 grid-rows-6 gap-1"
      >
        {cells.map((cell) => {
          const key = dayKeyOf(cell);
          const inMonth = cell.getMonth() === cursor.month;
          const isToday = key === todayKey;
          const items = monthItems.get(key) ?? [];
          const { visible, hidden } = sliceVisibleItems(items, maxPerDay);
          const isSelected = key === selectedKey;
          const srSummary = source.summarizeDay
            ? source.summarizeDay(items, key)
            : `${items.length} 项`;
          return (
            <div
              key={key}
              role="gridcell"
              aria-label={`${cell.getMonth() + 1}月${cell.getDate()}日，${srSummary}`}
              data-calendar-cell={key}
              data-calendar-cell-row={Math.floor(cells.indexOf(cell) / 7)}
              className={`flex min-h-0 min-w-0 flex-col gap-0.5 overflow-hidden rounded-md border px-1.5 py-1 transition-colors ${
                isSelected
                  ? 'border-accent/60 bg-accent-soft/40'
                  : isToday
                    ? 'border-accent/40 bg-accent-soft/20'
                    : 'border-transparent hover:border-line hover:bg-surface-muted/50'
              } ${inMonth ? '' : 'opacity-45'}`}
            >
              <div
                className={`relative flex h-6 shrink-0 items-center ${
                  source.renderDateLabel ? 'gap-1' : 'justify-center'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedKey(isSelected ? null : key)}
                  aria-pressed={isSelected}
                  aria-label={`查看 ${cell.getMonth() + 1}月${cell.getDate()}日的清单`}
                  data-calendar-date={key}
                  data-calendar-today={isToday ? 'true' : undefined}
                  className={`inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-1.5 text-meta leading-4 font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                    isToday
                      ? 'bg-accent-solid font-semibold text-white dark:text-slate-950'
                      : isSelected
                        ? 'bg-accent-soft text-accent'
                        : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                  }`}
                >
                  {cell.getDate()}
                </button>
                {source.renderDateLabel?.(key, cell)}
                {source.renderCellMarks && (
                  <div className="absolute right-0.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
                    {source.renderCellMarks(key, cell)}
                  </div>
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5 overflow-hidden">
                {source.renderCellContent ? (
                  source.renderCellContent(key, cell, items)
                ) : (
                  <>
                    {source.renderDayTop?.(key, cell)}
                    {visible.map((obj) => (
                      <div
                        key={obj.object_id}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && onOpenFocused) {
                            e.stopPropagation();
                            onOpenFocused(obj);
                          }
                        }}
                      >
                        {source.renderChip(obj, { dayKey: key, date: cell, inMonth, isToday })}
                      </div>
                    ))}
                    {hidden > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedKey(key)}
                        aria-label={`还有 ${hidden} 项，展开 ${cell.getMonth() + 1}月${cell.getDate()}日清单`}
                        className="rounded px-1 text-left text-meta font-medium text-ink-muted tabular-nums transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                      >
                        +{hidden}
                      </button>
                    )}
                  </>
                )}
                {source.renderCellBottom?.(key, cell)}
              </div>
            </div>
          );
        })}
      </div>
      )}

      {/* Day panel：桌面就地展开在网格下方；手机（<md）从底部 Sheet 展示（不挤在屏外）。 */}
      {selectedKey && selectedDate && (
        <>
          {!isMobile && !hideDesktopDayPanel && (
            <div ref={dayPanelRef} data-calendar-day-panel className="sg-todo-enter rounded-lg border border-line bg-surface p-3 shadow-sm" role="region" aria-label="当日清单">
              <div className="mb-2 flex items-center justify-between gap-3">
                <h3 className="text-title font-semibold tabular-nums text-ink">
                  {selectedDate.getMonth() + 1}月
                  {selectedDate.getDate()}日
                  {' · '}
                  {weekdayLabel(selectedDate)}
                  <span className="ml-2 text-meta leading-4 font-normal text-ink-muted tabular-nums">
                    {selectedItems.length} 项
                  </span>
                  {selectedKey === todayKey && (
                    <span className="ml-1.5 rounded bg-accent-soft px-1.5 py-0.5 text-meta font-medium text-accent">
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
                <p className={`px-1 py-3 text-center text-meta leading-4 text-ink-muted`}>
                  这一天没有条目，点击日期上的数字关闭此清单。
                </p>
              ) : (
                source.renderDayPanel?.(selectedKey, selectedItems) ?? null
              )}
            </div>
          )}
          <MobileSheet
            open={isMobile}
            onClose={() => setSelectedKey(null)}
            ariaLabel="当日清单"
            title={
              <span className="tabular-nums">
                {selectedDate.getMonth() + 1}月{selectedDate.getDate()}日 · {weekdayLabel(selectedDate)}
                <span className="ml-2 text-meta font-normal text-ink-muted tabular-nums">
                  {selectedItems.length} 项
                </span>
                {selectedKey === todayKey && (
                  <span className="ml-1.5 rounded-full bg-accent-soft px-1.5 py-0.5 text-meta font-medium text-accent">
                    今天
                  </span>
                )}
              </span>
            }
            dataAttributes={{ 'data-calendar-day-panel': '', 'data-calendar-day-sheet': '' }}
            headerRight={
              <button
                type="button"
                onClick={() => setSelectedKey(null)}
                className="inline-flex min-h-11 items-center rounded-lg px-2 text-title font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
              >
                关闭
              </button>
            }
          >
            {selectedItems.length === 0 ? (
              <p className="px-1 py-8 text-center text-body text-ink-muted">
                这一天没有条目。
              </p>
            ) : (
              source.renderDayPanel?.(selectedKey, selectedItems) ?? null
            )}
          </MobileSheet>
        </>
      )}
    </div>
  );
}
