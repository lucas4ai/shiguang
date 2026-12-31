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
import {
  CELL_TYPE_ICON_GAP,
  CELL_TYPE_ICON_GAP_COMPACT,
  CELL_TYPE_ICON_W,
  CELL_TYPE_ICON_W_COMPACT,
  isCalendarDayMoveKey,
  moveCalendarDayKey,
  visibleMonthCellCount,
  sliceVisibleItems,
} from './calendarAdapter';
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
/** 手机紧凑月历：点击类型图标后的类型清单 Sheet 上下文。 */
export interface CalendarDayPanelContext {
  /** 类型筛选（手机紧凑月历点击类型图标）；null = 当日全部。 */
  specUrn: string | null;
  /** 清除类型筛选，回到当日全部条目。 */
  clearSpec: () => void;
}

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
  /** Item 104：桌面日期格标题右侧内容（农历 / 节气 / 节假日标签）。 */
  renderDateLabel?: (dayKey: string, date: Date) => ReactNode;
  /** Item 118：桌面日期格右上角绝对定位角标（法定假「休」/ 调休「班」），不挤压日期数字。 */
  renderDateBadge?: (dayKey: string, date: Date) => ReactNode;
  /**
   * Item 113：手机紧凑月历日期数字右侧的简短文案（农历日 / 节气 / 节日 / 法定假名，
   * ≤2 字缩写；与 `renderDateLabel` 同源 `calendarDayInfo`）。
   */
  renderCompactDateLabel?: (dayKey: string, date: Date) => ReactNode;
  /** Item 113：手机紧凑月历「休 / 班」角标（紧贴在简短文案之后，不增格高）。 */
  renderCompactBadge?: (dayKey: string, date: Date) => ReactNode;
  /**
   * Item 113：手机紧凑月历日期格内容（对象类型聚合图标行）。
   * `openType` 打开该类型当日清单 Sheet，`openDay` 打开当日全部条目 Sheet；
   * 缺省回落 `renderDot`（旧色点）。
   */
  renderCompactCellContent?: (
    dayKey: string,
    date: Date,
    items: ShiguangObject[],
    ctx: { openType: (specUrn: string) => void; openDay: () => void }
  ) => ReactNode;
  /** 手机类型清单 Sheet 标题用的对象类型名（如 待办 / 日程）。 */
  specLabelOf?: (specUrn: string) => string;
  /** Item 104：桌面日期格主体内容（对象类型图标聚合）；缺省走原有 chip / +N 渲染。
   *  Item 125（方案 A 让位收缩）：`ctx` 提供当前日期格的可用内容宽度（px）与图标尺寸档，
   *  数据源据此按宽度收纳图标（不换行 / 不裁切）。 */
  renderCellContent?: (
    dayKey: string,
    date: Date,
    items: ShiguangObject[],
    ctx?: { availablePx?: number; iconPx?: number; gapPx?: number }
  ) => ReactNode;
  /** Renders the day panel body for a selected day (already expanded list). `ctx` 仅手机类型筛选时传入。 */
  renderDayPanel?: (dayKey: string, items: ShiguangObject[], ctx?: CalendarDayPanelContext) => ReactNode;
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
  /** Item 118：隐藏月历自带导航行（年月标题 / 上下一月 / 今天已提升到日历页顶部工具栏）。 */
  hideNav?: boolean;
}

function weekdayLabel(date: Date): string {
  return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][date.getDay()];
}

/** Item 141（§25.3 / §29.5）：日期格 aria-label = `<日期> <周X> · N 项`。 */
function dateCellAriaLabel(dayKey: string, date: Date, count: number): string {
  return `${dayKey} ${weekdayLabel(date)} · ${count} 项`;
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
  hideNav = false,
}: CalendarProps) {
  const isMobile = useMobileViewport();
  const today = useMemo(() => new Date(), []);
  const todayKey = dayKeyOf(today);
  const [innerSelectedKey, setInnerSelectedKey] = useState<string | null>(null);
  // Item 141：键盘导航跨月翻页后，等新网格渲染完成再把焦点落回目标日期格。
  const shellRef = useRef<HTMLDivElement | null>(null);
  const pendingFocusRef = useRef<string | null>(null);
  // Item 113：手机紧凑月历点击类型图标后的类型筛选（与 selectedKey 联动；null = 当日全部）。
  const [mobileSpec, setMobileSpec] = useState<string | null>(null);
  const controlled = selectedKeyProp !== undefined;
  const selectedKey = controlled ? selectedKeyProp : innerSelectedKey;
  const setSelectedKey = useCallback(
    (next: string | null) => {
      if (!controlled) setInnerSelectedKey(next);
      onSelectedKeyChange?.(next);
    },
    [controlled, onSelectedKeyChange]
  );
  /** 统一选择入口：每次选择都重置类型筛选（除非显式传入 specUrn）。 */
  const selectDay = useCallback(
    (next: string | null, spec: string | null = null) => {
      setMobileSpec(next ? spec : null);
      setSelectedKey(next);
    },
    [setSelectedKey]
  );

  const cells = useMemo(
    () => buildMonthGrid(cursor.year, cursor.month),
    [cursor.year, cursor.month]
  );
  // Item 118：月视图 7 列 × 5–6 行（5 行月与 6 行月都占满内容区高度）。
  const visibleCellCount = useMemo(
    () => visibleMonthCellCount(cells, cursor.month),
    [cells, cursor.month]
  );
  const visibleCells = useMemo(
    () => cells.slice(0, visibleCellCount),
    [cells, visibleCellCount]
  );
  const visibleKeySet = useMemo(
    () => new Set(visibleCells.map((cell) => dayKeyOf(cell))),
    [visibleCells]
  );
  const rows = Math.max(1, Math.floor(visibleCellCount / 7));

  // Item 125（方案 A 让位收缩）：监听桌面月网格尺寸 → 取单元格**可用内容宽度**（去格内 padding），
  // 供图标行按宽度收纳（不换行 / 不裁切）；面板展开让位后网格变窄会自动重算。
  // 窄格阈值（< 72px）：给网格挂 data-calendar-cell-narrow（角标改布局成员 + 隐藏农历 + 去栈横向 padding）。
  const NARROW_CELL_CONTENT_PX = 72;
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [cellMetrics, setCellMetrics] = useState({
    availablePx: 0,
    iconPx: CELL_TYPE_ICON_W,
    gapPx: CELL_TYPE_ICON_GAP,
  });
  useEffect(() => {
    if (isMobile) return;
    const grid = gridRef.current;
    if (!grid) return;
    const measure = () => {
      const cell = grid.querySelector<HTMLElement>('[data-calendar-cell]');
      if (!cell) return;
      const cs = getComputedStyle(cell);
      const pad = parseFloat(cs.paddingLeft || '0') + parseFloat(cs.paddingRight || '0');
      const availablePx = Math.max(0, Math.round(cell.clientWidth - pad));
      const wideIcons =
        typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          ? window.matchMedia('(min-width: 1024px)').matches
          : true;
      const iconPx = wideIcons ? CELL_TYPE_ICON_W : CELL_TYPE_ICON_W_COMPACT;
      const gapPx = wideIcons ? CELL_TYPE_ICON_GAP : CELL_TYPE_ICON_GAP_COMPACT;
      setCellMetrics((prev) =>
        prev.availablePx === availablePx && prev.iconPx === iconPx && prev.gapPx === gapPx
          ? prev
          : { availablePx, iconPx, gapPx }
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(grid);
    return () => ro.disconnect();
  }, [isMobile, visibleCells.length]);

  const maxPerDay = source.maxPerDay ?? 3;

  // One pass over the visible range; sources expose O(1) lookups per cell.
  const monthItems = useMemo(() => {
    const byKey = new Map<string, ShiguangObject[]>();
    for (const cell of visibleCells) {
      const key = dayKeyOf(cell);
      const items = source.itemsOn(key);
      if (items.length > 0) byKey.set(key, items);
    }
    return byKey;
    // cells + itemsOn identity change together (cursor or source data).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleCells, source.itemsOn]);

  const monthCount = useMemo(() => {
    let count = 0;
    for (const cell of visibleCells) {
      const key = dayKeyOf(cell);
      count += source.itemsOn(key).length + (source.extraCountOn?.(key) ?? 0);
    }
    return count;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleCells, source.itemsOn, source.extraCountOn]);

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
    selectDay(todayKey, null);
  };

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    const btn = shellRef.current?.querySelector<HTMLElement>(`[data-calendar-date="${pending}"]`);
    if (!btn) return;
    pendingFocusRef.current = null;
    btn.focus({ preventScroll: true });
  }, [visibleCells]);

  /**
   * Item 141（design.md §25.3）：日期格键盘导航（桌面）——
   * `←/→` ±1 日、`↑/↓` ±7 日、`Home/End` 行首/行尾、`PageUp/PageDown` 上下月（跨月自动翻页并保持焦点）、
   * `T` 今天；面板展开时焦点移动同步选中日（焦点与选中日一致）。
   * `Enter`/`Space` 由原生 button 触发 click；`Esc` 由页面层级统一处理（弹层 > 二级详情 > 面板 > 日历）。
   */
  const handleGridKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 't' || event.key === 'T') {
      event.preventDefault();
      goToday();
      return;
    }
    if (isMobile) return;
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target as HTMLElement | null;
    const dateBtn = target?.closest<HTMLElement>('[data-calendar-date]') ?? null;
    if (!dateBtn || !shellRef.current?.contains(dateBtn)) return;
    if (!isCalendarDayMoveKey(event.key)) return;
    const fromKey = dateBtn.getAttribute('data-calendar-date');
    if (!fromKey) return;
    event.preventDefault();
    const nextKey = moveCalendarDayKey(fromKey, event.key);
    if (nextKey === fromKey) return;
    if (selectedKey && selectedKey !== nextKey) selectDay(nextKey, null);
    if (visibleKeySet.has(nextKey)) {
      shellRef.current
        ?.querySelector<HTMLElement>(`[data-calendar-date="${nextKey}"]`)
        ?.focus({ preventScroll: true });
      return;
    }
    const [y, m] = nextKey.split('-').map(Number);
    pendingFocusRef.current = nextKey;
    onCursorChange({ year: y, month: (m ?? 1) - 1 });
  };

  const selectedItems = selectedKey ? monthItems.get(selectedKey) ?? source.itemsOn(selectedKey) : [];
  const selectedDate = selectedKey ? dayKeyToDate(selectedKey) : null;
  const mobileSpecLabel = mobileSpec ? source.specLabelOf?.(mobileSpec) ?? '' : '';

  // Screen-reader announcement announced once per month toggle (C8):
  // `2026 年 3 月，共 18 项条目` — not per-cell.
  const monthAnnouncement = `${cursor.year} 年 ${cursor.month + 1} 月，本月共 ${monthCount} 项条目`;

  return (
    <div ref={shellRef} className="flex min-h-0 flex-1 flex-col gap-2 sg-calendar sm:gap-4 md:gap-1.5" onKeyDown={handleGridKeyDown}>
      {/* SR: announces the month summary once on cursor change (polite). */}
      <div role="status" aria-live="polite" className="sr-only">
        {monthAnnouncement}
      </div>
      {/* Month navigation（Item 118：日历页隐藏，年月标题 / 上月下月 / 今天由顶部工具栏承接） */}
      {!hideNav && (
      <div className="flex shrink-0 items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="上一月"
            onClick={() => shiftMonth(-1)}
            className="rounded-md p-0.5 text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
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
            className="rounded-md p-0.5 text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex items-center gap-2">
          <span className={`hidden text-meta text-ink-muted tabular-nums sm:inline`}>
            本月 {monthCount} 项
          </span>
          <button
            type="button"
            onClick={goToday}
            className={`rounded-md border border-line px-2 py-0.5 text-label font-medium text-ink-secondary transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50`}
          >
            今天
          </button>
        </div>
      </div>
      )}
      {source.renderHeader?.(cursor)}

      {/* Item 125：月历边界卡片 —— 星期表头 + 月网格收进带 hairline 边框的 surface 卡（桌面），
          卡片内边距 12px（md:p-3）+ 格子间距 4px + 格内 padding（.sg-calendar__cell）→ 内容不贴边；
          手机（<md）保持无卡片紧凑布局（不占额外横向空间）。 */}
      <div
        data-calendar-surface
        className="flex min-h-0 flex-1 flex-col gap-2 md:gap-1.5 md:overflow-hidden md:rounded-xl md:border md:border-line md:bg-surface md:p-3"
      >
      {/* Weekday header (Monday-first, shared with buildMonthGrid)：
          星期表头固定高 32–38px、与网格同列对齐、单行不换行（12px/600/1.4 居中、字距 0）。 */}
      <div
        role="row"
        data-calendar-weekdays
        className="grid h-8 shrink-0 grid-cols-7 gap-0 border-b border-line text-center md:h-9 md:gap-1"
        aria-label="星期"
      >
        {WEEKDAY_LABELS.map((label) => (
          <span
            key={label}
            className="sg-calendar__weekday inline-flex h-full items-center justify-center whitespace-nowrap text-ink-muted"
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
            // Item 113：当日休/班角标（同源 calendarDayInfo）——压缩为裸字时改用主题色数字（不挤入实心圆）。
            const badgeNode = source.renderCompactBadge?.(key, cell) ?? null;
            // Item 124：选中 / 今天都用**圆形**标识（选中 = 实心 accent 圆 20px；今天未选中 = accent-soft 柔圆）。
            // Item 123：实心圆前景 = on-primary 白字（Linear 深色不再用暗字覆盖）。
            const dateNumClass = `inline-flex items-center justify-center text-label font-semibold tabular-nums rounded-full transition-colors ${
              isSelected
                ? 'h-5 w-5 bg-accent-solid text-white'
                : isToday && !badgeNode
                  ? 'h-5 w-5 bg-accent-soft text-accent'
                  : isToday
                    ? 'text-accent'
                    : 'text-ink'
            }`;
            return (
              <div
                key={key}
                role="gridcell"
                aria-label={`${cell.getMonth() + 1}月${cell.getDate()}日，${srSummary}`}
                data-calendar-cell={key}
                data-calendar-selected={isSelected ? 'true' : undefined}
                data-calendar-daynum-state={isSelected ? 'selected' : isToday ? 'today' : 'idle'}
                className={`relative flex min-h-[44px] flex-col items-center justify-center rounded-lg transition-colors ${
                  inMonth ? '' : 'opacity-40'
                }`}
              >
                {/* 整格日期热区（≥44px）：视觉层 pointer-events-none，类型图标行抬到 z-2 单独响应。 */}
                <button
                  type="button"
                  onClick={() => selectDay(isSelected && mobileSpec === null ? null : key, null)}
                  aria-pressed={isSelected}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.currentTarget.focus();
                    selectDay(key, null);
                  }}
                  aria-label={dateCellAriaLabel(key, cell, items.length + extra)}
                  data-calendar-date={key}
                  data-calendar-today={isToday ? 'true' : undefined}
                  className="absolute inset-0 z-0 rounded-lg transition-colors active:bg-surface-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50"
                />
                {/* 行 1（h-5）：日期数字 + 农历/节气/节日简短文案（≤2 字）+ 休/班角标。 */}
                <span className="pointer-events-none relative z-[1] flex h-5 max-w-full items-center justify-center gap-px">
                  <span
                    data-calendar-daynum
                    data-calendar-daynum-state={isSelected ? 'selected' : isToday ? 'today' : 'idle'}
                    className={dateNumClass}
                  >
                    {cell.getDate()}
                  </span>
                  {source.renderCompactDateLabel && (
                    <span className="flex min-w-0 items-center">
                      {source.renderCompactDateLabel(key, cell)}
                      {badgeNode}
                    </span>
                  )}
                </span>
                {/* 行 2（h-5）：对象类型聚合图标行（无条目时仍占位，保证全行日数字对齐）。 */}
                <span className="relative z-[2] flex h-5 min-w-0 max-w-full items-center justify-center">
                  {source.renderCompactCellContent ? (
                    source.renderCompactCellContent(key, cell, items, {
                      openType: (specUrn) => selectDay(key, specUrn),
                      openDay: () => selectDay(key, null),
                    })
                  ) : (
                    <span
                      className="pointer-events-none flex h-1 items-center justify-center gap-0.5"
                      aria-hidden="true"
                    >
                      {items.slice(0, totalDots).map((obj) => (
                        <Fragment key={obj.object_id}>
                          {source.renderDot ? source.renderDot(obj) : <span className="h-[3px] w-[3px] rounded-full bg-accent-solid" />}
                        </Fragment>
                      ))}
                      {Array.from({ length: Math.max(0, totalDots - items.length) }).map((_, i) => (
                        <span key={`extra-${i}`} className="h-[3px] w-[3px] rounded-full bg-ink-muted/60" />
                      ))}
                    </span>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      ) : (
      <div
        ref={gridRef}
        role="grid"
        aria-label={ariaLabel}
        data-calendar-month-grid
        data-calendar-rows={rows}
        data-calendar-cell-narrow={
          cellMetrics.availablePx > 0 && cellMetrics.availablePx < NARROW_CELL_CONTENT_PX ? 'true' : undefined
        }
        className="grid min-h-0 flex-1 grid-cols-7 gap-1"
        style={{ gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}
      >
        {visibleCells.map((cell, index) => {
          const key = dayKeyOf(cell);
          const inMonth = cell.getMonth() === cursor.month;
          const isToday = key === todayKey;
          const items = monthItems.get(key) ?? [];
          const { visible, hidden } = sliceVisibleItems(items, maxPerDay);
          const isSelected = key === selectedKey;
          const srSummary = source.summarizeDay
            ? source.summarizeDay(items, key)
            : `${items.length} 项`;
          // Item 124 / 125：选中态为**日期数字的圆形标识**（不做整格描边方框）；
          // 格子 = 圆角内边距格（.sg-calendar__cell p 6px，矮/窄视口 4px）+ 三段纵向布局：
          //   中部 flex-1 min-h-0 居中栈（日期数字 + 农历）、底部 shrink-0 图标行；
          //   两段都是布局成员（不再绝对定位）→ 任何视口高度下文字与图标均不可能重叠。
          const cellClass = `sg-calendar__cell group relative flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-transparent transition-colors ${
            inMonth ? '' : 'opacity-45'
          }`;
          return (
            <div
              key={key}
              role="gridcell"
              aria-label={`${cell.getMonth() + 1}月${cell.getDate()}日，${srSummary}`}
              data-calendar-cell={key}
              data-calendar-cell-row={Math.floor(index / 7)}
              data-calendar-selected={isSelected ? 'true' : undefined}
              className={cellClass}
            >
              {source.renderDateLabel ? (
                <>
                  {/* Item 118 / 124：整格点击热区（进入选中态 + 右侧当日面板弹出/切换）；
                      焦点环由日期数字圆形承接（见 index.css `[data-calendar-date]:focus-visible ~ … .sg-calendar__daynum`）。 */}
                  <button
                    type="button"
                    onClick={() => selectDay(isMobile && isSelected ? null : key, null)}
                    aria-pressed={isSelected}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.currentTarget.focus();
                      selectDay(key, null);
                    }}
                    aria-label={dateCellAriaLabel(key, cell, items.length + (source.extraCountOn?.(key) ?? 0))}
                    data-calendar-date={key}
                    data-calendar-today={isToday ? 'true' : undefined}
                    className="absolute inset-0 z-0 rounded-lg transition-colors focus-visible:outline-none"
                  />
                  {/* 右上角绝对定位角标槽位（休 / 班），不挤压日期数字 */}
                  <span
                    data-calendar-dayoff-slot
                    className="sg-calendar__dayoff-slot z-[1] flex items-center justify-end gap-1"
                  >
                    {source.renderDateBadge?.(key, cell)}
                    {source.renderCellMarks?.(key, cell)}
                  </span>
                  {/* 中部：公历日期数字（18/600，Item 124 圆形选中标识 28px）→ 紧随其下：农历 / 节假日名（12/400）；
                      中部为 flex-1 min-h-0 可压缩区（矮视口先压缩/隐藏农历，绝不压到图标行上）。 */}
                  <span
                    data-calendar-cell-stack
                    className="sg-calendar__cell-stack pointer-events-none relative z-[1] flex min-h-0 min-w-0 max-w-full flex-1 flex-col items-center justify-center gap-0.5 overflow-hidden px-1"
                  >
                    <span
                      data-calendar-daynum
                      data-calendar-daynum-state={isSelected ? 'selected' : isToday ? 'today' : 'idle'}
                      className={`sg-calendar__daynum inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors ${
                        isSelected
                          ? 'bg-accent-solid text-white'
                          : isToday
                            ? 'bg-accent-soft text-accent'
                            : 'text-ink group-hover:bg-surface-muted'
                      }`}
                    >
                      {cell.getDate()}
                    </span>
                    {source.renderDateLabel(key, cell)}
                  </span>
                  {/* 底部图标行：布局成员（shrink-0，固定 20px 高），无对象时仍占位 → 全行日期数字对齐，
                      与上部文字天然不重叠（不使用绝对定位）。 */}
                  <span
                    data-calendar-cell-icons
                    className="sg-calendar__cell-icons relative z-[2] flex w-full min-w-0 shrink-0 items-center justify-center overflow-hidden px-0.5"
                  >
                    {source.renderCellContent?.(key, cell, items, {
                      availablePx: cellMetrics.availablePx,
                      iconPx: cellMetrics.iconPx,
                      gapPx: cellMetrics.gapPx,
                    })}
                  </span>
                </>
              ) : (
                <>
                  <div className="relative flex h-6 shrink-0 items-center justify-center">
                    <button
                      type="button"
                      onClick={() => selectDay(isSelected ? null : key, null)}
                      aria-pressed={isSelected}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.currentTarget.focus();
                        selectDay(key, null);
                      }}
                      aria-label={dateCellAriaLabel(key, cell, items.length + (source.extraCountOn?.(key) ?? 0))}
                      data-calendar-date={key}
                      data-calendar-today={isToday ? 'true' : undefined}
                      className={`inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-1.5 text-label font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                        isToday
                          ? 'bg-accent-solid font-semibold text-white'
                          : isSelected
                            ? 'bg-accent-soft text-accent'
                            : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                      }`}
                    >
                      {cell.getDate()}
                    </button>
                    {source.renderCellMarks && (
                      <div className="absolute right-0.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
                        {source.renderCellMarks(key, cell)}
                      </div>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5 overflow-hidden">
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
                        onClick={() => selectDay(key, null)}
                        aria-label={`还有 ${hidden} 项，展开 ${cell.getMonth() + 1}月${cell.getDate()}日清单`}
                        className="rounded px-1 text-left text-label font-medium text-ink-muted tabular-nums transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                      >
                        +{hidden}
                      </button>
                    )}
                    {source.renderCellBottom?.(key, cell)}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
      )}
      </div>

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
                  <span className="ml-2 text-meta font-normal text-ink-muted tabular-nums">
                    {selectedItems.length} 项
                  </span>
                  {selectedKey === todayKey && (
                    <span className="ml-1.5 rounded bg-accent-soft px-1.5 py-0.5 text-label font-medium text-accent">
                      今天
                    </span>
                  )}
                </h3>
                <button
                  type="button"
                  aria-label="关闭当日清单"
                  onClick={() => selectDay(null, null)}
                  className="rounded p-1 text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
              {selectedItems.length === 0 ? (
                <p className={`px-1 py-3 text-center text-meta text-ink-muted`}>
                  这一天没有条目，点击日期上的数字关闭此清单。
                </p>
              ) : (
                source.renderDayPanel?.(selectedKey, selectedItems) ?? null
              )}
            </div>
          )}
          <MobileSheet
            open={isMobile}
            onClose={() => selectDay(null, null)}
            ariaLabel={mobileSpec ? `${mobileSpecLabel} 清单` : '当日清单'}
            title={
              <span className="tabular-nums">
                {mobileSpec ? (
                  <>
                    {mobileSpecLabel} · {selectedDate.getMonth() + 1}月{selectedDate.getDate()}日
                    <span className="ml-2 text-meta font-normal text-ink-muted">
                      {weekdayLabel(selectedDate)}
                    </span>
                  </>
                ) : (
                  <>
                    {selectedDate.getMonth() + 1}月{selectedDate.getDate()}日 · {weekdayLabel(selectedDate)}
                    <span className="ml-2 text-meta font-normal text-ink-muted tabular-nums">
                      {selectedItems.length} 项
                    </span>
                    {selectedKey === todayKey && (
                      <span className="ml-1.5 rounded-full bg-accent-soft px-1.5 py-0.5 text-label font-medium text-accent">
                        今天
                      </span>
                    )}
                  </>
                )}
              </span>
            }
            dataAttributes={{ 'data-calendar-day-panel': '', 'data-calendar-day-sheet': '' }}
            headerRight={
              <button
                type="button"
                onClick={() => selectDay(null, null)}
                className="inline-flex min-h-11 items-center rounded-lg px-2 text-title font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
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
              source.renderDayPanel?.(selectedKey, selectedItems, {
                specUrn: mobileSpec,
                clearSpec: () => setMobileSpec(null),
              }) ?? null
            )}
          </MobileSheet>
        </>
      )}
    </div>
  );
}
