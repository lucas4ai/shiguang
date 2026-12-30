/**
 * Item 104 日历右侧侧边栏（桌面端，主视图始终停留在日历）：
 *
 * 一级（对象列表）：列出「当天 + 该对象类型」的全部条目（点击日期数字时为当天全部类型），
 *   标题带类型名与日期、副标题带星期 / 条数 / 农历节日信息；右上关闭按钮。
 * 二级（条目详情）：复用现有对象详情组件（App 传入 `renderDetail`，内部走共享
 *   `DetailPresentationProvider value="drawer"` + `DetailScaffold`），顶部「← 返回<对象名>」
 *   回到一级对象列表（不改路由、不离开日历）。
 *
 * 侧边栏是主内容区的 flex 同级成员（非 fixed 遮罩）：出现时日历内容列收缩让位，
 * 宽度沿用详情面板 token `--sg-detail-drawer-w`（Item 109：默认 400px、左缘 8px 手柄可
 * 拖拽 / 键盘 ←→ 调宽 320–640px、双击恢复默认），并带 `data-object-detail-drawer` 复用
 * 抽屉内同一套紧凑排版 CSS。
 */
import type { ReactNode } from 'react';
import { ChevronRight, X } from 'lucide-react';
import type { CalendarDayInfo, ShiguangObject } from '@shiguang/core';
import { DetailPresentationProvider } from '../../components/shared/DetailScaffold';
import {
  DetailPanelResizeHandle,
  useDetailPanelWidth,
} from '../../components/shared/DetailPanelResizer';
import {
  DetailPanelBody,
  DetailPanelSection,
} from '../../components/shared/DetailPanel';
import { StatusCell } from '../../components/shared/ObjectTable';
import {
  groupEntriesBySpec,
  type SpecEntryGroup,
} from '../../components/calendar/calendarAdapter';
import {
  CELL_SPEC_ORDER,
  isClosedObjectStatus,
  type CalendarEntry,
  type SpecCalendarVisual,
} from './calendarEntry';
import { getObjectTitle, getSpecLabel } from '../../utils/format';

export interface CalendarSidebarState {
  kind: 'day-type' | 'day';
  /** `YYYY-MM-DD` */
  dayKey: string;
  /** `kind === 'day-type'` 时必填：当天展开的对象类型。 */
  specUrn?: string;
  /** 二级详情对象 id；null = 一级列表。 */
  detailId: string | null;
}

export interface CalendarDetailRenderOptions {
  onBack: () => void;
  onOpenObjectById: (objectId: string) => void;
}

export interface CalendarSidebarProps {
  state: CalendarSidebarState;
  /** 一级列表条目（day-type：已按该类型过滤；day：当天全部）。 */
  entries: readonly CalendarEntry[];
  /** 二级详情对象（找不到 / 已删除时为 null → 回落到一级列表）。 */
  detailObj: ShiguangObject | null;
  dayInfo: CalendarDayInfo;
  visualFor: (specUrn: string) => SpecCalendarVisual;
  renderDetail?: (obj: ShiguangObject, options: CalendarDetailRenderOptions) => ReactNode;
  onClose: () => void;
  onBackToList: () => void;
  onOpenDetail: (objectId: string) => void;
  onOpenObjectById: (objectId: string) => void;
}

function monthDayLabel(dayKey: string): string {
  const [, m, d] = dayKey.split('-');
  return `${Number(m)} 月 ${Number(d)} 日`;
}

function SidebarEntryRow({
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
      data-calendar-sidebar-entry={obj.object_id}
      data-calendar-entry-kind={kind}
      data-calendar-sidebar-spec={obj.spec_urn}
      onClick={onOpen}
      title={`${getSpecLabel(obj.spec_urn)} · ${getObjectTitle(obj)}${metaParts.length ? ` · ${metaParts.join(' · ')}` : ''}`}
      className="flex min-h-10 w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
    >
      <Icon className={`h-3.5 w-3.5 shrink-0 ${visual.accent}`} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span
          className={`block truncate text-body leading-5 font-medium ${closed ? 'text-ink-muted line-through' : 'text-ink'}`}
        >
          {getObjectTitle(obj)}
        </span>
        {metaParts.length > 0 && (
          <span className="block truncate text-meta leading-4 text-ink-muted">
            {metaParts.join(' · ')}
          </span>
        )}
      </span>
      {status && kind !== 'contact' && <StatusCell specUrn={obj.spec_urn} status={status} />}
      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
    </button>
  );
}

function SidebarSpecGroup({
  group,
  visualFor,
  onOpenDetail,
}: {
  group: SpecEntryGroup<CalendarEntry>;
  visualFor: (specUrn: string) => SpecCalendarVisual;
  onOpenDetail: (objectId: string) => void;
}) {
  const visual = visualFor(group.specUrn);
  const Icon = visual.icon;
  return (
    <section className="pb-1" data-calendar-sidebar-group={group.specUrn}>
      <h4 className="flex items-center gap-1.5 px-2 pb-1 pt-2 text-meta leading-4 font-semibold text-ink-muted">
        <Icon className={`h-3.5 w-3.5 shrink-0 ${visual.accent}`} aria-hidden="true" />
        <span>{getSpecLabel(group.specUrn)}</span>
        <span className="tabular-nums">{group.entries.length}</span>
      </h4>
      <div className="flex flex-col">
        {group.entries.map((entry) => (
          <SidebarEntryRow
            key={entry.id}
            entry={entry}
            visualFor={visualFor}
            onOpen={() => onOpenDetail(entry.obj.object_id)}
          />
        ))}
      </div>
    </section>
  );
}

export function CalendarSidebar({
  state,
  entries,
  detailObj,
  dayInfo,
  visualFor,
  renderDetail,
  onClose,
  onBackToList,
  onOpenDetail,
  onOpenObjectById,
}: CalendarSidebarProps) {
  const detailMode = Boolean(detailObj);
  // Item 109：与对象详情抽屉共用同一宽度模型（localStorage + :root 变量），日历侧栏自动跟随。
  const { width: panelWidth, narrow: panelNarrow, setWidth: setPanelWidth, resetWidth } =
    useDetailPanelWidth();
  const specLabel = state.kind === 'day-type' && state.specUrn ? getSpecLabel(state.specUrn) : null;
  const title = specLabel
    ? `${specLabel} · ${monthDayLabel(state.dayKey)}`
    : `${monthDayLabel(state.dayKey)} · 全部条目`;
  const subtitleParts = [
    dayInfo.weekdayLabel,
    `${entries.length} 条`,
    dayInfo.primaryLabel,
  ].filter(Boolean);
  const groups =
    state.kind === 'day-type' ? [] : groupEntriesBySpec(entries, CELL_SPEC_ORDER);

  return (
    <aside
      data-calendar-sidebar
      data-object-detail-drawer
      data-calendar-sidebar-level={detailMode ? 'detail' : 'list'}
      data-calendar-sidebar-side={detailMode ? 'detail' : state.kind}
      data-calendar-sidebar-object={detailObj?.object_id}
      data-detail-panel-narrow={panelNarrow ? 'true' : undefined}
      aria-label="日历侧边栏"
      className="relative flex h-full min-h-0 w-full max-w-[var(--sg-detail-drawer-w)] shrink-0 flex-col overflow-hidden rounded-lg border border-line bg-surface shadow-[var(--sg-shadow-card)]"
    >
      <DetailPanelResizeHandle
        width={panelWidth}
        onWidthChange={setPanelWidth}
        onReset={resetWidth}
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
        <>
          <header
            data-calendar-sidebar-header
            className="flex min-h-11 shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-1.5"
          >
            <div className="min-w-0">
              <h3 className="sg-detail-panel__title truncate" title={dayInfo.fullLabel}>
                {title}
              </h3>
              <p className="sg-detail-panel__meta truncate">
                {subtitleParts.length > 0 ? subtitleParts.join(' · ') : dayInfo.fullLabel}
              </p>
            </div>
            <button
              type="button"
              data-calendar-sidebar-close
              aria-label="关闭侧边栏"
              onClick={onClose}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </header>
          <div
            data-calendar-sidebar-list
            className="min-h-0 flex-1 overflow-y-auto p-2"
          >
            {entries.length === 0 ? (
              <p className="px-2 py-6 text-center text-meta leading-5 text-ink-muted">
                这一天没有{specLabel ? ` ${specLabel} ` : ''}条目
              </p>
            ) : state.kind === 'day-type' ? (
              <div className="flex flex-col">
                {entries.map((entry) => (
                  <SidebarEntryRow
                    key={entry.id}
                    entry={entry}
                    visualFor={visualFor}
                    onOpen={() => onOpenDetail(entry.obj.object_id)}
                  />
                ))}
              </div>
            ) : (
              groups.map((group) => (
                <SidebarSpecGroup
                  key={group.specUrn}
                  group={group}
                  visualFor={visualFor}
                  onOpenDetail={onOpenDetail}
                />
              ))
            )}
          </div>
        </>
      )}
    </aside>
  );
}
