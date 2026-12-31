/**
 * Item 104 月历日期格 · 对象类型图标聚合 + 悬浮预览（Item 118 收紧信息量）。
 *
 * - 日期格底部只渲染对象类型图标（不渲染任何对象说明文字 / 计数文案，数量只在
 *   `title` / 悬浮预览里）；
 * - 悬浮 / 键盘 focus 任一类型图标 → 共享 `Popover`（portal + fixed）列出当天该类型
 *   全部条目（标题 + 时间/状态最小信息），不遮挡主格、不改变日历布局；
 * - 点击类型图标 → 右侧当日面板（当天 + 该类型全部条目）；点击预览条目 → 面板二级详情；
 * - 超出 `MAX_CELL_TYPE_GROUPS` 个类型时折叠为 `+` 图标，悬浮预览当天全部条目，点击查看当日全部。
 */
import { useEffect, useRef, useState, type FocusEvent } from 'react';
import { Plus } from 'lucide-react';
import { Popover } from '../../components/shared/Popover';
import { CONTROL_TOKENS } from '../../design/designTokens';
import {
  CELL_TYPE_ICON_GAP,
  CELL_TYPE_ICON_W,
  sliceCompactTypeGroups,
  sliceSpecGroups,
  sliceSpecGroupsByWidth,
  type SpecEntryGroup,
} from '../../components/calendar/calendarAdapter';
import {
  MAX_CELL_TYPE_GROUPS,
  isClosedObjectStatus,
  type CalendarEntry,
  type SpecCalendarVisual,
} from './calendarEntry';
import { getObjectTitle, getSpecLabel } from '../../utils/format';

export interface CalendarCellGroupsProps {
  dayKey: string;
  /** 当天全部条目按对象类型聚合后的组（已排序）。 */
  groups: ReadonlyArray<SpecEntryGroup<CalendarEntry>>;
  visualFor: (specUrn: string) => SpecCalendarVisual;
  onOpenType: (dayKey: string, specUrn: string) => void;
  onOpenEntry: (dayKey: string, specUrn: string, entry: CalendarEntry) => void;
  onOpenDay: (dayKey: string) => void;
  /** Item 125（方案 A 让位收缩）：日期格可用内容宽度（px）+ 图标尺寸档；缺省回落 `MAX_CELL_TYPE_GROUPS`。 */
  availablePx?: number;
  iconPx?: number;
  gapPx?: number;
}

/** 悬浮 / focus 打开、移入面板保持、移出延迟关闭（避免按钮↔portal 面板之间断链）。 */
function useHoverPopover() {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const clearTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };
  useEffect(() => clearTimer, []);
  const openNow = () => {
    clearTimer();
    setOpen(true);
  };
  const scheduleClose = () => {
    clearTimer();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setOpen(false);
    }, 140);
  };
  const onWrapperBlur = (e: FocusEvent<HTMLSpanElement>) => {
    const next = e.relatedTarget as Node | null;
    if (next && (e.currentTarget.contains(next) || panelRef.current?.contains(next))) return;
    setOpen(false);
  };
  return {
    open,
    setOpen,
    buttonRef,
    panelRef,
    openNow,
    scheduleClose,
    onWrapperBlur,
  };
}

function PreviewEntryRow({
  entry,
  visualFor,
  onSelect,
}: {
  entry: CalendarEntry;
  visualFor: (specUrn: string) => SpecCalendarVisual;
  onSelect: () => void;
}) {
  const visual = visualFor(entry.obj.spec_urn);
  const Icon = visual.icon;
  const closed = isClosedObjectStatus(entry.obj) && entry.kind !== 'contact';
  const title = getObjectTitle(entry.obj);
  const meta = entry.timeText || entry.label;
  return (
    <button
      type="button"
      data-calendar-cell-entry={entry.obj.object_id}
      data-calendar-entry-kind={entry.kind}
      title={`${title}${meta ? ` · ${meta}` : ''}`}
      onClick={onSelect}
      onContextMenu={(e) => {
        e.preventDefault();
        e.currentTarget.focus();
        onSelect();
      }}
      className="flex w-full min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      <Icon className={`h-3 w-3 shrink-0 ${visual.accent}`} aria-hidden="true" />
      <span
        className={`min-w-0 flex-1 truncate text-label ${closed ? 'text-ink-muted line-through' : 'text-ink'}`}
      >
        {title}
      </span>
      {meta ? (
        <span className="shrink-0 text-meta tabular-nums text-ink-muted">{meta}</span>
      ) : null}
    </button>
  );
}

function CalendarCellTypeGroup({
  dayKey,
  group,
  visualFor,
  onOpenType,
  onOpenEntry,
}: {
  dayKey: string;
  group: SpecEntryGroup<CalendarEntry>;
  visualFor: (specUrn: string) => SpecCalendarVisual;
  onOpenType: (dayKey: string, specUrn: string) => void;
  onOpenEntry: (dayKey: string, specUrn: string, entry: CalendarEntry) => void;
}) {
  const { open, setOpen, buttonRef, panelRef, openNow, scheduleClose, onWrapperBlur } =
    useHoverPopover();
  const { specUrn, entries } = group;
  const visual = visualFor(specUrn);
  const Icon = visual.icon;
  const specLabel = getSpecLabel(specUrn);
  const panelId = `calendar-cell-popover-${dayKey}-${specUrn.replace(/[^a-z0-9]+/gi, '-')}`;
  return (
    <span
      className="relative inline-flex min-w-0"
      onMouseEnter={openNow}
      onMouseLeave={scheduleClose}
      onBlur={onWrapperBlur}
    >
      <button
        ref={buttonRef}
        type="button"
        data-calendar-type-group={`${dayKey}::${specUrn}`}
        data-calendar-spec={specUrn}
        data-calendar-group-count={entries.length}
        aria-label={`${specLabel} ${entries.length} 条，点击查看当天全部；悬浮预览`}
        title={`${specLabel} · ${entries.length} 条`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        onFocus={openNow}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setOpen(false);
            return;
          }
          if ((e.key === 'Tab' && !e.shiftKey) || e.key === 'ArrowDown') {
            if (!open) return;
            const first = panelRef.current?.querySelector<HTMLElement>('button');
            if (first) {
              e.preventDefault();
              first.focus({ preventScroll: true });
            }
          }
        }}
        onClick={() => {
          setOpen(false);
          onOpenType(dayKey, specUrn);
        }}
        onContextMenu={(e) => {
          // Item 141（§25.3）：右键类型图标 = 点击（展开面板并按该类型筛选），阻止浏览器原生菜单。
          e.preventDefault();
          e.currentTarget.focus();
          setOpen(false);
          onOpenType(dayKey, specUrn);
        }}
        className={`inline-flex h-6 w-6 min-w-0 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 max-lg:h-4 max-lg:w-4 ${
          open ? 'bg-surface-muted' : 'hover:bg-surface-muted'
        }`}
      >
        <Icon className={`h-4 w-4 shrink-0 max-lg:h-3 max-lg:w-3 ${visual.accent}`} aria-hidden="true" />
      </button>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={buttonRef}
        panelRef={panelRef}
        id={panelId}
        role="dialog"
        ariaLabel={`${specLabel} 当天 ${entries.length} 条`}
        dataAttributes={{ 'data-calendar-cell-popover': `${dayKey}::${specUrn}` }}
        align="start"
        side="bottom"
        offset={4}
        maxHeight={260}
        autoFocus="none"
        onMouseEnter={openNow}
        onMouseLeave={scheduleClose}
        className={`block w-60 max-w-[min(15rem,calc(100vw-2rem))] ${CONTROL_TOKENS.popover} p-1.5`}
      >
        <span className="flex min-w-0 flex-col" onMouseEnter={openNow} onMouseLeave={scheduleClose}>
          <span className="flex items-center gap-1.5 px-1.5 pb-1 text-label font-medium text-ink">
            <Icon className={`h-3.5 w-3.5 shrink-0 ${visual.accent}`} aria-hidden="true" />
            <span>{specLabel}</span>
            <span className="ml-auto tabular-nums text-ink-muted">{entries.length} 条</span>
          </span>
          <span className="block min-h-0 overflow-y-auto">
            {entries.map((entry) => (
              <span key={entry.id} className="block">
                <PreviewEntryRow
                  entry={entry}
                  visualFor={visualFor}
                  onSelect={() => {
                    setOpen(false);
                    onOpenEntry(dayKey, specUrn, entry);
                  }}
                />
              </span>
            ))}
          </span>
        </span>
      </Popover>
    </span>
  );
}

function CalendarCellOverflow({
  dayKey,
  allGroups,
  hiddenCount,
  visualFor,
  onOpenEntry,
  onOpenDay,
}: {
  dayKey: string;
  allGroups: ReadonlyArray<SpecEntryGroup<CalendarEntry>>;
  hiddenCount: number;
  visualFor: (specUrn: string) => SpecCalendarVisual;
  onOpenEntry: (dayKey: string, specUrn: string, entry: CalendarEntry) => void;
  onOpenDay: (dayKey: string) => void;
}) {
  const { open, setOpen, buttonRef, panelRef, openNow, scheduleClose, onWrapperBlur } =
    useHoverPopover();
  const panelId = `calendar-cell-overflow-${dayKey}`;
  const total = allGroups.reduce((sum, g) => sum + g.entries.length, 0);
  return (
    <span
      className="relative inline-flex min-w-0"
      onMouseEnter={openNow}
      onMouseLeave={scheduleClose}
      onBlur={onWrapperBlur}
    >
      <button
        ref={buttonRef}
        type="button"
        data-calendar-overflow={dayKey}
        aria-label={`还有 ${hiddenCount} 类共 ${total} 条，悬浮预览全部；点击查看当日全部`}
        title={`还有 ${hiddenCount} 类共 ${total} 条`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        onFocus={openNow}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setOpen(false);
            return;
          }
          if ((e.key === 'Tab' && !e.shiftKey) || e.key === 'ArrowDown') {
            if (!open) return;
            const first = panelRef.current?.querySelector<HTMLElement>('button');
            if (first) {
              e.preventDefault();
              first.focus({ preventScroll: true });
            }
          }
        }}
        onClick={() => {
          setOpen(false);
          onOpenDay(dayKey);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.currentTarget.focus();
          setOpen(false);
          onOpenDay(dayKey);
        }}
        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-muted hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 max-lg:h-4 max-lg:w-4"
      >
        <Plus className="h-3.5 w-3.5 shrink-0 max-lg:h-3 max-lg:w-3" aria-hidden="true" />
      </button>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={buttonRef}
        panelRef={panelRef}
        id={panelId}
        role="dialog"
        ariaLabel={`当日全部 ${total} 条`}
        dataAttributes={{ 'data-calendar-cell-popover': `${dayKey}::all` }}
        align="start"
        side="bottom"
        offset={4}
        maxHeight={280}
        autoFocus="none"
        onMouseEnter={openNow}
        onMouseLeave={scheduleClose}
        className={`block w-64 max-w-[min(16rem,calc(100vw-2rem))] ${CONTROL_TOKENS.popover} p-1.5`}
      >
        <span className="flex min-w-0 flex-col" onMouseEnter={openNow} onMouseLeave={scheduleClose}>
          <span className="flex items-center px-1.5 pb-1 text-label font-medium text-ink">
            <span>当日全部</span>
            <span className="ml-auto tabular-nums text-ink-muted">{total} 条</span>
          </span>
          <span className="block min-h-0 overflow-y-auto">
            {allGroups.map((group) => {
              const visual = visualFor(group.specUrn);
              const Icon = visual.icon;
              return (
                <span key={group.specUrn} className="block pb-1">
                  <span className="flex items-center gap-1.5 px-1.5 py-0.5 text-label font-medium text-ink-muted">
                    <Icon className={`h-3 w-3 shrink-0 ${visual.accent}`} aria-hidden="true" />
                    <span>{getSpecLabel(group.specUrn)}</span>
                    <span className="tabular-nums">{group.entries.length}</span>
                  </span>
                  {group.entries.map((entry) => (
                    <PreviewEntryRow
                      key={entry.id}
                      entry={entry}
                      visualFor={visualFor}
                      onSelect={() => {
                        setOpen(false);
                        onOpenEntry(dayKey, group.specUrn, entry);
                      }}
                    />
                  ))}
                </span>
              );
            })}
          </span>
        </span>
      </Popover>
    </span>
  );
}

/**
 * Item 113 / Item 118：手机紧凑月历的类型聚合图标行（无悬浮预览）。
 *
 * 复用 `groupEntriesBySpec` + `sliceCompactTypeGroups` 的聚合/溢出逻辑，
 * 只保留图标（12px，不带任何计数文案），溢出折叠为 `+` 图标；
 * 点击类型图标 → 该类型当日全部条目 Sheet；点击 `+` → 当日全部条目 Sheet。
 */
export function CalendarCellGroupsCompact({
  dayKey,
  groups,
  visualFor,
  onOpenType,
  onOpenDay,
}: {
  dayKey: string;
  groups: ReadonlyArray<SpecEntryGroup<CalendarEntry>>;
  visualFor: (specUrn: string) => SpecCalendarVisual;
  onOpenType: (dayKey: string, specUrn: string) => void;
  onOpenDay: (dayKey: string) => void;
}) {
  if (groups.length === 0) return null;
  const { visible, hiddenCount } = sliceCompactTypeGroups(groups);
  const total = groups.reduce((sum, group) => sum + group.entries.length, 0);
  return (
    <span
      className="pointer-events-none flex h-5 min-w-0 max-w-full items-center justify-center gap-0.5"
      data-calendar-compact-groups={dayKey}
    >
      {visible.map((group) => {
        const visual = visualFor(group.specUrn);
        const Icon = visual.icon;
        const count = group.entries.length;
        const specLabel = getSpecLabel(group.specUrn);
        return (
          <button
            key={group.specUrn}
            type="button"
            data-calendar-type-group={`${dayKey}::${group.specUrn}`}
            data-calendar-spec={group.specUrn}
            data-calendar-group-count={count}
            aria-label={`${specLabel} ${count} 条，点击查看当天该类型全部`}
            title={`${specLabel} · ${count} 条`}
            onClick={() => onOpenType(dayKey, group.specUrn)}
            onContextMenu={(e) => {
              e.preventDefault();
              e.currentTarget.focus();
              onOpenType(dayKey, group.specUrn);
            }}
            className={`pointer-events-auto inline-flex h-5 shrink-0 items-center justify-center rounded transition-colors active:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${visual.accent}`}
          >
            <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
          </button>
        );
      })}
      {hiddenCount > 0 && (
        <button
          type="button"
          data-calendar-overflow={dayKey}
          aria-label={`还有 ${hiddenCount} 类共 ${total} 条，点击查看当日全部`}
          title={`还有 ${hiddenCount} 类共 ${total} 条`}
          onClick={() => onOpenDay(dayKey)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.currentTarget.focus();
            onOpenDay(dayKey);
          }}
          className="pointer-events-auto inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-ink-muted transition-colors active:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          <Plus className="h-3 w-3 shrink-0" aria-hidden="true" />
        </button>
      )}
    </span>
  );
}

export function CalendarCellGroups({
  dayKey,
  groups,
  visualFor,
  onOpenType,
  onOpenEntry,
  onOpenDay,
  availablePx,
  iconPx = CELL_TYPE_ICON_W,
  gapPx = CELL_TYPE_ICON_GAP,
}: CalendarCellGroupsProps) {
  if (groups.length === 0) return null;
  // Item 125（方案 A）：面板展开让位后格子变窄 → 按实测可用宽度收纳图标（不换行 / 不裁切）；
  // 无测量值时回落固定 4 类 + `+`。
  const { visible, hiddenCount } =
    typeof availablePx === 'number' && availablePx > 0
      ? sliceSpecGroupsByWidth(groups, availablePx, iconPx, gapPx)
      : sliceSpecGroups(groups, MAX_CELL_TYPE_GROUPS);
  if (visible.length === 0 && hiddenCount === 0) return null;
  return (
    <div
      className="flex min-w-0 flex-nowrap items-center justify-center gap-0.5 max-lg:gap-0"
      data-calendar-cell-groups={dayKey}
    >
      {visible.map((group) => (
        <CalendarCellTypeGroup
          key={group.specUrn}
          dayKey={dayKey}
          group={group}
          visualFor={visualFor}
          onOpenType={onOpenType}
          onOpenEntry={onOpenEntry}
        />
      ))}
      {hiddenCount > 0 && (
        <CalendarCellOverflow
          dayKey={dayKey}
          allGroups={groups}
          hiddenCount={hiddenCount}
          visualFor={visualFor}
          onOpenEntry={onOpenEntry}
          onOpenDay={onOpenDay}
        />
      )}
    </div>
  );
}
