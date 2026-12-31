/**
 * Item 118 / 124 / 128 日历右侧「当日详情」面板（桌面端，点击日期才滑出，主视图始终留在日历）：
 *
 * - 默认不展开（Item 124）：只有点击日期 / 类型图标 / 条目入口才弹出；
 * - **Item 128：外壳与排版并入对象详情侧栏同一语言（design.md §10.8 / §10.11 B）**：
 *   - 宽度与对象侧栏共享 `--sg-detail-drawer-w`（`--sg-calendar-day-panel-w: min(var(--sg-detail-drawer-w), 40vw)`，
 *     默认 400px、`shiguang_detail_panel_width`、左缘 8px `DetailPanelResizeHandle` 拖拽 / 键盘 ←→ / 双击复原）；
 *   - 外壳 = `rounded-xl` + `hairline` + `bg-surface` + `--sg-shadow-popover`（与对象抽屉同源浮层投影）；
 *   - 顶栏复用 `DetailScaffold`（44px、`padding: 0 16`、hairline 底边、左置「✕ 关闭」；二级详情为「← 返回X」）；
 *   - 正文复用 `DetailPanelBody`（padding 16 / 分组间距 24）+ `DetailPanelSection`（12/17/600 大写分组标题 +
 *     14px 图标 + 计数）；日期标题 16/24/600 + 农历摘要 12/17 `ink-muted`；条目行 14/500 + meta 12/400 tabular、
 *     hairline 60% 行分隔、整行 hover `surface-muted 62%`；空态 14/400；
 * - 关闭方式：顶栏关闭按钮（`data-calendar-detail-close`）/ 点主视图空白 / Esc；
 * - 一级（当日对象列表）：按对象类型分组（`groupEntriesBySpec` + `CELL_SPEC_ORDER`）；
 * - 二级（对象详情）：点击条目 → 面板内进入该对象详情（复用 App 注入的 `renderDetail`，内部走共享
 *   `DetailPresentationProvider value="drawer"` + `DetailScaffold`），顶部「← 返回<对象名>」回到当日列表；
 * - 类型筛选：点击日期格内某对象类型图标 → 面板只列该类型当日条目，「当日全部」清除筛选。
 */
import { useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import type { CalendarDayInfo, ShiguangObject } from '@shiguang/core';
import {
  DetailPresentationProvider,
  DetailScaffold,
} from '../../components/shared/DetailScaffold';
import {
  DetailPanelBody,
  DetailPanelSection,
} from '../../components/shared/DetailPanel';
import { DetailPanelResizeHandle } from '../../components/shared/DetailPanelResizer';
import { StatusCell } from '../../components/shared/ObjectTable';
import { groupEntriesBySpec } from '../../components/calendar/calendarAdapter';
import {
  CELL_SPEC_ORDER,
  daySummaryParts,
  isClosedObjectStatus,
  type CalendarEntry,
  type SpecCalendarVisual,
} from './calendarEntry';
import { getObjectTitle, getSpecLabel } from '../../utils/format';

export interface CalendarDetailRenderOptions {
  onBack: () => void;
  onOpenObjectById: (objectId: string) => void;
}

export interface CalendarDayPanelProps {
  /** `YYYY-MM-DD` 选中日期（桌面端常驻，默认今天）。 */
  dayKey: string;
  dayInfo: CalendarDayInfo;
  /** 当日全部条目（未过滤；过滤在面板内按 `specUrn` 做）。 */
  entries: readonly CalendarEntry[];
  /** 类型筛选（点击日期格内类型图标时传入）；null = 当日全部。 */
  specUrn: string | null;
  /** 二级详情对象（找不到 / 已删除时为 null → 回落一级列表）。 */
  detailObj: ShiguangObject | null;
  visualFor: (specUrn: string) => SpecCalendarVisual;
  renderDetail?: (obj: ShiguangObject, options: CalendarDetailRenderOptions) => ReactNode;
  /** Item 128：与对象侧栏共享的宽度模型（`useDetailPanelWidth`，默认 400 / 320–640）。 */
  panelWidth: number;
  panelNarrow: boolean;
  onPanelWidthChange: (width: number) => void;
  onPanelWidthReset: () => void;
  /** Item 124：关闭面板（清除选中日，主视图回满宽）。 */
  onClose: () => void;
  onBackToList: () => void;
  onOpenDetail: (objectId: string) => void;
  onOpenObjectById: (objectId: string) => void;
  onClearSpec: () => void;
}

function monthDayLabel(dayKey: string): string {
  const [, m, d] = dayKey.split('-');
  return `${Number(m)} 月 ${Number(d)} 日`;
}

function DayOffBadge({ dayInfo }: { dayInfo: CalendarDayInfo }) {
  if (!dayInfo.dayOffBadge) return null;
  const isRest = dayInfo.dayOffBadge === '休';
  return (
    <span
      data-calendar-dayoff={dayInfo.dayOffBadge}
      aria-label={isRest ? '法定节假日' : '调休补班'}
      title={dayInfo.fullLabel}
      className={`sg-calendar__dayoff inline-flex shrink-0 items-center rounded px-1 py-0.5 ${
        isRest ? 'bg-accent-soft text-accent' : 'bg-surface-muted text-ink-muted'
      }`}
    >
      {dayInfo.dayOffBadge}
    </span>
  );
}

/** Item 128：条目行对齐对象侧栏字段行（hover 整行浅底 + 圆角 4 + hairline 行分隔由父级 divide 给出）。 */
function PanelEntryRow({
  entry,
  visualFor,
  onOpen,
}: {
  entry: CalendarEntry;
  visualFor: (specUrn: string) => SpecCalendarVisual;
  onOpen: () => void;
}) {
  const { obj, kind, label, timeText } = entry;
  const visual = visualFor(obj.spec_urn);
  const Icon = visual.icon;
  const closed = isClosedObjectStatus(obj) && kind !== 'contact';
  const status = typeof obj.payload?.status === 'string' ? obj.payload.status : '';
  const metaParts = [label, timeText && timeText !== label ? timeText : ''].filter(Boolean);
  return (
    <button
      type="button"
      data-calendar-detail-entry={obj.object_id}
      data-calendar-entry-kind={kind}
      data-calendar-sidebar-entry={obj.object_id}
      data-calendar-sidebar-spec={obj.spec_urn}
      onClick={onOpen}
      onContextMenu={(e) => {
        // Item 141（§25.3）：右键面板条目 = 点击（进入该对象二级详情），阻止浏览器原生菜单。
        e.preventDefault();
        e.currentTarget.focus();
        onOpen();
      }}
      title={`${getSpecLabel(obj.spec_urn)} · ${getObjectTitle(obj)}${metaParts.length ? ` · ${metaParts.join(' · ')}` : ''}`}
      className="sg-calendar__entry-row -mx-2 flex min-h-8 w-[calc(100%+16px)] min-w-0 items-center gap-2 rounded-[4px] px-2 py-1 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      <Icon className={`h-4 w-4 shrink-0 ${visual.accent}`} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span
          className={`sg-calendar__entry-title line-clamp-2 block ${
            closed ? 'text-ink-muted line-through' : 'text-ink'
          }`}
        >
          {getObjectTitle(obj)}
        </span>
        {metaParts.length > 0 && (
          <span className="sg-calendar__entry-meta mt-0.5 block truncate text-ink-muted">
            {metaParts.join(' · ')}
          </span>
        )}
      </span>
      {status && kind !== 'contact' && <StatusCell specUrn={obj.spec_urn} status={status} />}
      <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
    </button>
  );
}

/** 组内条目列表：hairline 60% 行分隔（与对象侧栏字段行同源）。 */
function EntryList({
  entries,
  visualFor,
  onOpenDetail,
}: {
  entries: readonly CalendarEntry[];
  visualFor: (specUrn: string) => SpecCalendarVisual;
  onOpenDetail: (objectId: string) => void;
}) {
  return (
    <div className="flex flex-col divide-y divide-line/60">
      {entries.map((entry) => (
        <PanelEntryRow
          key={entry.id}
          entry={entry}
          visualFor={visualFor}
          onOpen={() => onOpenDetail(entry.obj.object_id)}
        />
      ))}
    </div>
  );
}

function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p data-calendar-detail-empty className="sg-calendar__empty py-8 text-center text-ink-muted">
      {children}
    </p>
  );}

const PANEL_FOCUSABLE_SELECTOR =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function visibleFocusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(PANEL_FOCUSABLE_SELECTOR)).filter((el) => {
    if (el.closest('[hidden]')) return false;
    if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) return false;
    return true;
  });
}

export function CalendarDayPanel({
  dayKey,
  dayInfo,
  entries,
  specUrn,
  detailObj,
  visualFor,
  renderDetail,
  panelWidth,
  panelNarrow,
  onPanelWidthChange,
  onPanelWidthReset,
  onClose,
  onBackToList,
  onOpenDetail,
  onOpenObjectById,
  onClearSpec,
}: CalendarDayPanelProps) {
  const panelRef = useRef<HTMLElement | null>(null);
  /**
   * Item 141（§29.3 / §29.5）：面板内 Tab 循环（焦点陷阱）——
   * 焦点进入面板后，Tab 在面板内首尾循环；Shift+Tab 反向循环；Esc 层级由页面统一处理。
   */
  const handlePanelKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Tab' || event.defaultPrevented) return;
    const root = panelRef.current;
    if (!root) return;
    const focusables = visibleFocusables(root);
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey) {
      if (active === first || !active || !root.contains(active)) {
        event.preventDefault();
        last.focus();
      }
      return;
    }
    if (active === last) {
      event.preventDefault();
      first.focus();
    }
  };
  const detailMode = Boolean(detailObj);
  const filtered = specUrn ? entries.filter((entry) => entry.obj.spec_urn === specUrn) : entries;
  const groups = groupEntriesBySpec(filtered, CELL_SPEC_ORDER);
  const summaryParts = daySummaryParts(dayInfo);
  const filterVisual = specUrn ? visualFor(specUrn) : null;
  const FilterIcon = filterVisual?.icon ?? null;
  const title = `${monthDayLabel(dayKey)} · ${dayInfo.weekdayLabel}`.replace(/ · $/, '');

  return (
    <aside
      ref={panelRef}
      onKeyDown={handlePanelKeyDown}
      data-calendar-detail-panel
      data-calendar-detail-level={detailMode ? 'detail' : 'list'}
      data-calendar-detail-day={dayKey}
      data-calendar-detail-object={detailObj?.object_id}
      data-calendar-sidebar-level={detailMode ? 'detail' : 'list'}
      data-calendar-sidebar-object={detailObj?.object_id}
      data-detail-panel-narrow={panelNarrow ? 'true' : undefined}
      data-detail-panel-two-col={panelNarrow ? undefined : 'true'}
      aria-label="当日详情"
      className="sg-calendar__panel relative flex min-h-0 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-[var(--sg-shadow-popover)]"
    >
      {/* Item 128：与对象侧栏共享宽度模型（左缘 8px 手柄：拖拽 / 键盘 ←→ / 双击复原 400px）。 */}
      <DetailPanelResizeHandle
        width={panelWidth}
        onWidthChange={onPanelWidthChange}
        onReset={onPanelWidthReset}
      />
      {detailObj ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <DetailPresentationProvider value="drawer" drawerBackLabel={`返回${getSpecLabel(detailObj.spec_urn)}`}>
            {renderDetail ? (
              renderDetail(detailObj, {
                onBack: onBackToList,
                onOpenObjectById,
              })
            ) : (
              <DetailPanelBody>
                <DetailPanelSection title={getSpecLabel(detailObj.spec_urn)}>
                  <button
                    type="button"
                    onClick={onBackToList}
                    className="sg-detail-btn sg-detail-btn--ghost"
                  >
                    返回{getSpecLabel(detailObj.spec_urn)}
                  </button>
                  <p className="sg-detail-panel__title">{getObjectTitle(detailObj)}</p>
                </DetailPanelSection>
              </DetailPanelBody>
            )}
          </DetailPresentationProvider>
        </div>
      ) : (
        <DetailPresentationProvider value="drawer">
          <DetailScaffold
            backLabel="关闭"
            onBack={onClose}
            fullWidth
            headerAttributes={{ 'data-calendar-detail-header': '' }}
            closeAttributes={{
              'data-calendar-detail-close': '',
              'aria-label': '关闭当日详情',
            }}
            scrollAttributes={{ 'data-calendar-detail-list': '' }}
          >
            <DetailPanelBody>
              {/* 标题 + 休/班 badge + 农历摘要（与对象侧栏 标题 16/24/600 + meta 12/17 同语言） */}
              <div className="flex flex-col gap-1">
                <div className="flex items-start justify-between gap-2">
                  <h3
                    className="sg-detail-panel__title sg-calendar__panel-title min-w-0 flex-1"
                    title={dayInfo.fullLabel}
                  >
                    {title}
                  </h3>
                  <DayOffBadge dayInfo={dayInfo} />
                </div>
                <p className="sg-detail-panel__meta sg-calendar__panel-meta truncate">
                  {summaryParts.length > 0 ? summaryParts.join(' · ') : dayInfo.fullLabel}
                </p>
              </div>

              {specUrn && filterVisual && FilterIcon ? (
                <DetailPanelSection
                  dataAttributes={{ 'data-calendar-day-type-panel': specUrn }}
                  title={getSpecLabel(specUrn)}
                  icon={<FilterIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                  count={filtered.length}
                  actions={
                    <button
                      type="button"
                      data-calendar-day-type-clear
                      onClick={onClearSpec}
                      className="sg-detail-btn sg-detail-btn--ghost shrink-0"
                    >
                      当日全部
                    </button>
                  }
                >
                  {filtered.length === 0 ? (
                    <EmptyState>这一天没有该类型条目</EmptyState>
                  ) : (
                    <div data-calendar-detail-group={specUrn}>
                      <EntryList entries={filtered} visualFor={visualFor} onOpenDetail={onOpenDetail} />
                    </div>
                  )}
                </DetailPanelSection>
              ) : filtered.length === 0 ? (
                <EmptyState>这一天没有条目</EmptyState>
              ) : (
                groups.map((group, index) => {
                  const visual = visualFor(group.specUrn);
                  const Icon = visual.icon;
                  return (
                    <DetailPanelSection
                      key={group.specUrn}
                      divided={index > 0}
                      dataAttributes={{ 'data-calendar-detail-group': group.specUrn }}
                      title={getSpecLabel(group.specUrn)}
                      icon={<Icon className="h-4 w-4" aria-hidden="true" />}
                      count={group.entries.length}
                    >
                      <EntryList
                        entries={group.entries}
                        visualFor={visualFor}
                        onOpenDetail={onOpenDetail}
                      />
                    </DetailPanelSection>
                  );
                })
              )}
            </DetailPanelBody>
          </DetailScaffold>
        </DetailPresentationProvider>
      )}
    </aside>
  );
}
