/**
 * Item 118 / 124 日历右侧「当日详情」面板（桌面端，点击日期才滑出，主视图始终留在日历）：
 *
 * - 默认不展开（Item 124）：只有点击日期 / 类型图标 / 条目入口才弹出；宽度走 `.sg-calendar__panel`
 *   （320px，范围 300–360），由 `GlobalCalendarView` 的面板槽位平滑让位；
 * - 关闭方式：头部关闭按钮（`data-calendar-detail-close`）/ 点主视图空白 / Esc；
 * - 一级（当日对象列表）：日期标题（16/600/1.4，含日期 + 星期）、公历/农历摘要、休/班标识；
 *   列表按对象类型分组（`groupEntriesBySpec` + `CELL_SPEC_ORDER`），承接原日期格内的文字与摘要
 *   （对象主标题 13/500/1.5 最多 2 行截断；时间/金额/字段标签 12/400/1.5 tabular-nums）；
 *   当日无对象 → 空状态（13/400）；
 * - 二级（对象详情）：点击条目 → 面板内进入该对象详情（复用 App 注入的 `renderDetail`，内部走共享
 *   `DetailPresentationProvider value="drawer"` + `DetailScaffold`），顶部「← 返回<对象名>」回到当日列表；
 * - 类型筛选：点击日期格内某对象类型图标 → 面板只列该类型当日条目，「当日全部」清除筛选。
 */
import type { ReactNode } from 'react';
import { ChevronRight, X } from 'lucide-react';
import type { CalendarDayInfo, ShiguangObject } from '@shiguang/core';
import { DetailPresentationProvider } from '../../components/shared/DetailScaffold';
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
      title={`${getSpecLabel(obj.spec_urn)} · ${getObjectTitle(obj)}${metaParts.length ? ` · ${metaParts.join(' · ')}` : ''}`}
      className="flex min-h-10 w-full min-w-0 items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      <Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${visual.accent}`} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span
          className={`sg-calendar__entry-title line-clamp-2 ${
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
      <ChevronRight className="mt-1 h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
    </button>
  );
}

function SpecGroup({
  group,
  visualFor,
  onOpenDetail,
  hideHeader = false,
}: {
  group: SpecEntryGroup<CalendarEntry>;
  visualFor: (specUrn: string) => SpecCalendarVisual;
  onOpenDetail: (objectId: string) => void;
  /** 类型筛选态：顶上已有筛选条（类型名 + 条数 + 当日全部），不再重复分组头。 */
  hideHeader?: boolean;
}) {
  const visual = visualFor(group.specUrn);
  const Icon = visual.icon;
  return (
    <section className="pb-1" data-calendar-detail-group={group.specUrn}>
      {!hideHeader && (
        <h4 className="sg-calendar__group-title flex items-center gap-1.5 px-2 pb-1 pt-2 text-ink-muted">
          <Icon className={`h-3.5 w-3.5 shrink-0 ${visual.accent}`} aria-hidden="true" />
          <span>{getSpecLabel(group.specUrn)}</span>
          <span className="tabular-nums">{group.entries.length}</span>
        </h4>
      )}
      <div className={`flex flex-col ${hideHeader ? 'pt-1' : ''}`}>
        {group.entries.map((entry) => (
          <PanelEntryRow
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

export function CalendarDayPanel({
  dayKey,
  dayInfo,
  entries,
  specUrn,
  detailObj,
  visualFor,
  renderDetail,
  onClose,
  onBackToList,
  onOpenDetail,
  onOpenObjectById,
  onClearSpec,
}: CalendarDayPanelProps) {
  const detailMode = Boolean(detailObj);
  const filtered = specUrn ? entries.filter((entry) => entry.obj.spec_urn === specUrn) : entries;
  const groups = groupEntriesBySpec(filtered, CELL_SPEC_ORDER);
  const summaryParts = daySummaryParts(dayInfo);
  const filterVisual = specUrn ? visualFor(specUrn) : null;
  const FilterIcon = filterVisual?.icon ?? null;
  const title = `${monthDayLabel(dayKey)} · ${dayInfo.weekdayLabel}`.replace(/ · $/, '');

  return (
    <aside
      data-calendar-detail-panel
      data-calendar-detail-level={detailMode ? 'detail' : 'list'}
      data-calendar-detail-day={dayKey}
      data-calendar-detail-object={detailObj?.object_id}
      data-calendar-sidebar-level={detailMode ? 'detail' : 'list'}
      data-calendar-sidebar-object={detailObj?.object_id}
      aria-label="当日详情"
      className="sg-calendar__panel relative flex min-h-0 flex-col overflow-hidden rounded-lg border border-line bg-surface shadow-[var(--sg-shadow-card)]"
    >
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
            data-calendar-detail-header
            className="flex shrink-0 flex-col gap-1 border-b border-line px-4 py-3"
          >
            <div className="flex items-start justify-between gap-2">
              <h3
                className="sg-calendar__panel-title min-w-0 flex-1 truncate text-ink"
                title={dayInfo.fullLabel}
              >
                {title}
              </h3>
              <DayOffBadge dayInfo={dayInfo} />
              <button
                type="button"
                data-calendar-detail-close
                aria-label="关闭当日详情"
                title="关闭（Esc）"
                onClick={onClose}
                className="-mr-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            <p className="sg-calendar__panel-meta truncate text-ink-muted">
              {summaryParts.length > 0 ? summaryParts.join(' · ') : dayInfo.fullLabel}
            </p>
          </header>
          <div data-calendar-detail-list className="min-h-0 flex-1 overflow-y-auto p-2">
            {specUrn && filterVisual && FilterIcon && (
              <div
                data-calendar-day-type-panel={specUrn}
                className="mb-1 flex items-center justify-between gap-2 rounded-md bg-surface-muted/60 px-2 py-1"
              >
                <span className="sg-calendar__group-title flex min-w-0 items-center gap-1.5 text-ink">
                  <FilterIcon className={`h-3.5 w-3.5 shrink-0 ${filterVisual.accent}`} aria-hidden="true" />
                  <span>{getSpecLabel(specUrn)}</span>
                  <span className="tabular-nums text-ink-muted">{filtered.length}</span>
                </span>
                <button
                  type="button"
                  data-calendar-day-type-clear
                  onClick={onClearSpec}
                  className="inline-flex min-h-7 shrink-0 items-center rounded-md px-2 text-label font-medium text-accent transition-colors hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                >
                  当日全部
                </button>
              </div>
            )}
            {filtered.length === 0 ? (
              <p
                data-calendar-detail-empty
                className="sg-calendar__empty px-2 py-8 text-center text-ink-muted"
              >
                {specUrn ? '这一天没有该类型条目' : '这一天没有条目'}
              </p>
            ) : (
              groups.map((group) => (
                <SpecGroup
                  key={group.specUrn}
                  group={group}
                  visualFor={visualFor}
                  onOpenDetail={onOpenDetail}
                  hideHeader={Boolean(specUrn)}
                />
              ))
            )}
          </div>
        </>
      )}
    </aside>
  );
}
