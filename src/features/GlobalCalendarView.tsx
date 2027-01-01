/**
 * 全 app 日历视图（对象 UI 反馈 R5 / owner 澄清版）：
 *
 * 平台级日历是**唯一**的日历入口（各对象内部不再有日历视图）。它整合全部对象的
 * 时间数据并以所属对象的专属 icon + 对象色区分：
 * - 日程 event：start/end 按持续时长在周时间轴铺开（WeekGrid），月视图有定时 chip
 *   与全天跨日条；
 * - 待办 todo：截止 due_at 落格；
 * - 账单 bill：到期 due_at 落格（带金额）；
 * - 联系人 contact：生日 / 纪念日（MM-DD 每年重复）落格；
 * - 提醒 reminder_at：所有带 reminder_at 的对象在提醒当天落格（当天已有主时间字段
 *   的对象不重复占位）；
 * - 每条/每段带所属对象 icon 与对象色；点条目进入对象详情；点日期看当天全部清单；
 * - 顶部图例（icon ↔ 对象名）+ 空态说明。
 *
 * Item 118 重构（Owner 日历设计规范）：
 * - 页面左主右辅双栏：顶部工具栏（年月标题 + 上月/下月/今天 + 月/周切换 + 右侧图例/统计计数）；
 *   左 = 月历 / 周时间轴（自适应 1fr）；右 = 当日详情面板（320px）；
 * - 日期格只放：右上角休/班角标 + 居中公历日期数字（16/600）+ 农历/节假日名（11/400）
 *   + 底部对象类型图标（只图标，不带文字/计数）；悬浮类型图标仍可预览该类型当日全部条目；
 * - 点击任意日期 → 面板立即切换为该日全部对象；点条目 → 面板内二级详情（可返回）。
 *
 * Item 124（Owner 反馈）：
 * - 右侧面板**默认不展开**（`selectedKey` 初始为 null，无「默认选中今天」）：无选中日时月历独占 1fr；
 *   点击日期 / 类型图标 / 周视图条目 → 面板从右侧滑出；
 * - 关闭方式：面板头部关闭按钮 / 点主视图空白区域（编辑失焦先提交）/ Esc；
 * - 选中日期用**圆形标识**（日期数字 28px 实心 accent 圆；今天未选中 = accent-soft 柔圆）；
 * - 切月后选中日不在当前月 → 面板关闭并清除选中态；「今天」按钮仍可回跳并选中；
 * - 移动端保持既有当日底部 Sheet（点日期弹出），不新增常驻面板；
 * - 键盘：日期按钮原生 button（Enter/Space 选中、aria-pressed）、Esc 关闭面板。
 *
 * Item 125（Owner 日历打磨，design.md §10.10）：
 * - 移除工具栏右上角**对象图例排**（类型筛选由面板内分组 / 格子类型图标承接），右侧只留统计计数；
 * - 留白与边界：月历收进 hairline surface 卡（内边距 12px）+ 格内 padding + 格子间距 4px；
 * - 面板展开**让位收缩**（Owner 验收方案 A，design.md §10.10-C）：右侧槽位 0 → 320px（+12px 间距）
 *   由 flex 让位，月历网格同步收缩，**7 列全部可见、零遮挡**、无横向/纵向滚动、不换行；
 *   关闭面板后网格恢复原宽；选中日期始终在网格内可见（无需平移 / 不叠加遮罩）；
 * - 数字加大（v2.1 字阶）：日期数字 18/600、农历 12/400、休/班 12/600、计数 12/400、面板对象标题 14/500、
 *   空态 14/400（详见 index.css `.sg-calendar__*`）。
 *
 * Item 128（Owner 反馈：主界面日历大小不协调 + 右栏与其他右栏不一样，design.md §10.11）：
 * - 舞台比例：页面容器 `md:max-w-[1120px] md:mx-auto`（工具栏与边界卡左右对齐、整体居中）；
 *   根内联 `--sg-calendar-rows`（5/6）→ 网格 / 卡片 / 面板 `max-height` 封顶（高度由内容决定；
 *   5 / 6 行月单元格同高 120px）；矮视口按 flex 收缩（仍一页不滚动）；
 * - 右栏外壳与对象侧栏统一（§10.8）：宽度共享 `--sg-detail-drawer-w`（`useDetailPanelWidth`，
 *   默认 400px / 拖拽手柄 / 双击复原）；外壳圆角 xl + hairline + surface + `--sg-shadow-popover`；
 *   面板内顶部 44px 顶栏 + `DetailPanelBody/Section` 排版（见 CalendarDayPanel）。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  Bookmark,
  CalendarDays,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FileText,
  Image as ImageIcon,
  Lightbulb,
  Sparkles,
  Users,
  Wallet,
} from 'lucide-react';
import {
  SPEC_URNS,
  calendarDayInfo,
  type CalendarDayInfo,
  type ObjectRelation,
  type ShiguangObject,
} from '@shiguang/core';
import { Calendar, type CalendarCursor, type CalendarSource } from '../components/calendar/Calendar';
import { WeekGrid } from '../components/calendar/WeekGrid';
import { WEEK_HOUR_PX, weekInitialScrollMinute } from '../features/event/weekLayout';
import {
  dayKeysBetween,
  groupEntriesBySpec,
  visibleMonthCellCount,
} from '../components/calendar/calendarAdapter';
import { CalendarCellGroups, CalendarCellGroupsCompact } from './calendar/CalendarCellGroups';
import { CalendarDayPanel, type CalendarDetailRenderOptions } from './calendar/CalendarDayPanel';
import {
  CELL_SPEC_ORDER,
  compactCalendarLabel,
  isClosedObjectStatus,
  type CalendarEntry,
  type EntryKind,
  type SpecCalendarVisual,
} from './calendar/calendarEntry';
import { StatusCell } from '../components/shared/statusCell';
import { buildMonthGrid, dayKeyOf } from '../features/todo/todoDates';
import {
  buildAllDayDayMap,
  eventStartDate,
  formatEventTimeRange,
  isEventAllDay,
} from '../features/event/eventUtils';
import { billAmountOf, formatMoney } from '../features/bill/billUtils';
import { formatShortTime, getSpecLabel, getObjectTitle } from '../utils/format';
import { useObjectFieldConfigResolver } from '../design/fieldConfig';
import { fieldConfigLabel, isFieldVisible, type ObjectFieldConfig } from '../utils/objectFieldConfig';
import { useMobileViewport } from '../design/useMobileViewport';
import { useDetailPanelWidth } from '../components/shared/DetailPanelResizer';

/** 对象类型 → 专属 icon + 对象色（图例、chip、清单行共用同一映射）。 */
const SPEC_CALENDAR_VISUAL: Record<string, SpecCalendarVisual> = {
  [SPEC_URNS.TODO]: {
    icon: CheckSquare,
    chip: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    accent: 'text-emerald-600 dark:text-emerald-400',
  },
  [SPEC_URNS.EVENT]: {
    icon: CalendarDays,
    chip: 'border-accent/30 bg-accent-soft text-accent',
    accent: 'text-accent',
  },
  [SPEC_URNS.BILL]: {
    icon: Wallet,
    chip: 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300',
    accent: 'text-rose-600 dark:text-rose-400',
  },
  [SPEC_URNS.CONTACT]: {
    icon: Users,
    chip: 'border-teal-500/30 bg-teal-500/10 text-teal-700 dark:text-teal-300',
    accent: 'text-teal-600 dark:text-teal-400',
  },
  [SPEC_URNS.NOTE]: {
    icon: FileText,
    chip: 'border-violet-500/30 bg-violet-500/10 text-violet-700 dark:text-violet-300',
    accent: 'text-violet-600 dark:text-violet-400',
  },
  [SPEC_URNS.TASK]: {
    icon: Cpu,
    chip: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300',
    accent: 'text-cyan-600 dark:text-cyan-400',
  },
  [SPEC_URNS.IDEA]: {
    icon: Lightbulb,
    chip: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
    accent: 'text-amber-600 dark:text-amber-400',
  },
  [SPEC_URNS.CLIP]: {
    icon: Bookmark,
    chip: 'border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-300',
    accent: 'text-orange-600 dark:text-orange-400',
  },
  [SPEC_URNS.MEDIA]: {
    icon: ImageIcon,
    chip: 'border-pink-500/30 bg-pink-500/10 text-pink-700 dark:text-pink-300',
    accent: 'text-pink-600 dark:text-pink-400',
  },
};

const FALLBACK_VISUAL: SpecCalendarVisual = {
  icon: Sparkles,
  chip: 'border-line bg-surface-muted text-ink-secondary',
  accent: 'text-ink-muted',
};

export function specCalendarVisual(specUrn: string): SpecCalendarVisual {
  return SPEC_CALENDAR_VISUAL[specUrn] ?? FALLBACK_VISUAL;
}

export interface GlobalCalendarViewProps {
  objects: ShiguangObject[];
  relations?: ObjectRelation[];
  /** 周视图 / 图例 / 移动端当日清单条目 → 既有对象详情路由（PC 月历/面板内改走常驻面板二级详情）。 */
  onSelect: (obj: ShiguangObject) => void;
  /**
   * Item 104 / Item 118：PC 右侧常驻当日面板二级详情渲染（App 注入既有详情组件：Idea/Task/Media/
   * ObjectWorkspace，复用同一套 detail 抽屉语义）；缺省时面板回落到轻量占位。
   */
  renderObjectDetail?: (obj: ShiguangObject, options: CalendarDetailRenderOptions) => ReactNode;
  /** 面板二级详情对象变化（供 App 将元数据抽屉挂到当前对象；null = 无详情）。 */
  onDetailObjectChange?: (obj: ShiguangObject | null) => void;
}

/** 日历当前范围（月：42 格网格；周：7 天）。 */
export interface CalendarRange {
  kind: 'month' | 'week';
  startKey: string;
  endKey: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function dateKeyOf(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/**
 * R13：日历消费数据级字段配置的最小覆盖（只关心驱动落格的日期字段）：
 * - 字段被隐藏（visible=false）则对应的日历条目不再出现；
 * - 字段标签（截止 / 到期 / 生日 / 提醒）跟随用户改过的显示名。
 * 日历自身仍只看标题 / 时间 / 参与者，不把全部字段搬进格子。
 */
type FieldConfigFor = (specUrn: string) => ObjectFieldConfig | undefined;

function calendarFieldVisible(configFor: FieldConfigFor | undefined, specUrn: string, key: string): boolean {
  const config = configFor?.(specUrn);
  return config ? isFieldVisible(config, key) : true;
}

function calendarFieldLabel(
  configFor: FieldConfigFor | undefined,
  specUrn: string,
  key: string,
  fallback: string
): string {
  const config = configFor?.(specUrn);
  if (!config || !config[key]) return fallback;
  return fieldConfigLabel(config, key) || fallback;
}

/** 当前月（周一开始的 6×7 网格）范围 key。 */
export function monthRangeKeys(cursor: { year: number; month: number }): CalendarRange {
  const first = new Date(cursor.year, cursor.month, 1);
  const lead = (first.getDay() + 6) % 7;
  const start = new Date(cursor.year, cursor.month, 1 - lead);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 41);
  return { kind: 'month', startKey: dateKeyOf(start), endKey: dateKeyOf(end) };
}

/** 当前周（周一开始，锚定 cursor.day）范围 key。 */
export function weekRangeKeys(cursor: CalendarCursor, dayCount: 7 | 3 = 7): CalendarRange {
  const anchor = new Date(cursor.year, cursor.month, cursor.day ?? 1);
  const lead = (anchor.getDay() + 6) % 7;
  const start = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - lead);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + dayCount - 1);
  return { kind: 'week', startKey: dateKeyOf(start), endKey: dateKeyOf(end) };
}

/** Item 118：顶部工具栏周视图标题（`2026 年 1 月 5–11 日` / `2026 年 12 月 28 日 – 1 月 3 日`）。 */
export function weekTitleOf(cursor: CalendarCursor): string {
  const range = weekRangeKeys(cursor, 7);
  const [sy, sm, sd] = range.startKey.split('-').map(Number);
  const [ey, em, ed] = range.endKey.split('-').map(Number);
  if (sy === ey && sm === em) return `${sy} 年 ${sm} 月 ${sd}–${ed} 日`;
  if (sy === ey) return `${sy} 年 ${sm} 月 ${sd} 日 – ${em} 月 ${ed} 日`;
  return `${sy} 年 ${sm} 月 ${sd} 日 – ${ey} 年 ${em} 月 ${ed} 日`;
}

function isoDayKey(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const dateOnly = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(raw.trim());
  const date = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  return dateKeyOf(date);
}

type CalendarTier = 'month' | 'week';

function defaultTier(): CalendarTier {
  // R14 移动端适配：手机默认月历紧凑档（日期数字 + 对象色点，点日期底部 Sheet 看清单）；
  // 周时间轴降为次级档位（用户可手动切换）。桌面保持月历默认。
  return 'month';
}

/** `YYYY-MM-DD` / `MM-DD` → `MM-DD`（联系人每年的重复月日）。 */
function monthDayOf(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const match = /^(?:\d{4}-)?(\d{1,2})-(\d{1,2})$/.exec(raw.trim());
  if (!match) return null;
  const month = Number(match[1]);
  const day = Number(match[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${pad2(month)}-${pad2(day)}`;
}

const isClosedStatus = isClosedObjectStatus;

function clockOf(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** Item 118：桌面日期格 · 农历 / 节气 / 节假日名（11/400/1.35 居中单行省略；节假日优先）。 */
function CalendarCellDateLabel({ info }: { info: CalendarDayInfo }) {
  const toneClass =
    info.primaryTone === 'holiday' || info.primaryTone === 'festival'
      ? 'text-accent'
      : info.primaryTone === 'solar-term'
        ? 'text-emerald-700 dark:text-emerald-300'
        : 'text-ink-muted';
  return (
    <span
      title={info.fullLabel}
      data-calendar-lunar-label={info.date}
      data-calendar-primary-tone={info.primaryTone}
      className={`sg-calendar__lunar max-w-full truncate text-center ${toneClass}`}
    >
      {info.primaryLabel}
    </span>
  );
}

/** Item 118：桌面日期格右上角角标槽位 · 法定假「休」/ 调休「班」（10–11/600/1.1–1.2 单字不换行）。 */
function CalendarCellDayOffBadge({ info }: { info: CalendarDayInfo }) {
  if (!info.dayOffBadge) return null;
  return (
    <span
      data-calendar-dayoff={info.dayOffBadge}
      title={info.fullLabel}
      className={`sg-calendar__dayoff inline-flex items-center rounded px-1 ${
        info.dayOffBadge === '休' ? 'bg-accent-soft text-accent' : 'bg-surface-muted text-ink-muted'
      }`}
    >
      {info.dayOffBadge}
    </span>
  );
}

/** Item 113：手机紧凑月历日期数字旁的简短文案（农历/节气/节日/法定假名，≤2 字）。 */
function CalendarCellDateLabelCompact({ info }: { info: CalendarDayInfo }) {
  const toneClass =
    info.primaryTone === 'holiday' || info.primaryTone === 'festival'
      ? 'text-accent font-medium'
      : info.primaryTone === 'solar-term'
        ? 'text-emerald-700 dark:text-emerald-300 font-medium'
        : 'text-ink-muted';
  return (
    <span
      title={info.fullLabel}
      data-calendar-lunar-label={info.date}
      data-calendar-primary-tone={info.primaryTone}
      className={`min-w-0 truncate text-meta ${toneClass}`}
    >
      {compactCalendarLabel(info.primaryLabel)}
    </span>
  );
}

/** Item 113：手机紧凑月历「休 / 班」角标（紧贴简短文案，不增格高）。 */
function CalendarCellDayOffBadgeCompact({ info }: { info: CalendarDayInfo }) {
  if (!info.dayOffBadge) return null;
  return (
    <span
      data-calendar-dayoff={info.dayOffBadge}
      title={info.fullLabel}
      className={`sg-calendar__dayoff shrink-0 rounded-sm ${
        info.dayOffBadge === '休' ? 'bg-accent-soft text-accent' : 'bg-surface-muted text-ink-muted'
      }`}
    >
      {info.dayOffBadge}
    </span>
  );
}

/** 今天（或选定日）清单行：对象色 icon + 标题 + 状态 + 时间（不显示对象类型标签/胶囊）。 */
function DayItemRow({
  entry,
  onSelect,
  statusVisible = true,
}: {
  entry: CalendarEntry;
  onSelect: (obj: ShiguangObject) => void;
  statusVisible?: boolean;
}) {
  const { obj, kind, label, timeText } = entry;
  const visual = specCalendarVisual(obj.spec_urn);
  const Icon = visual.icon;
  const closed = isClosedStatus(obj) && kind !== 'contact';
  return (
    <button
      type="button"
      data-calendar-day-item={obj.object_id}
      data-calendar-entry-kind={kind}
      onClick={() => onSelect(obj)}
      onContextMenu={(e) => {
        // Item 141（§25.3）：右键条目 = 点击（打开该对象），阻止浏览器原生菜单。
        e.preventDefault();
        e.currentTarget.focus();
        onSelect(obj);
      }}
      title={`${getSpecLabel(obj.spec_urn)} · ${label} · ${getObjectTitle(obj)}`}
      className="flex min-h-11 w-full items-center gap-2 px-2.5 py-2 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50 md:min-h-0 md:gap-1.5 md:rounded-md md:px-1.5 md:py-1"
    >
      <Icon className={`h-3.5 w-3.5 shrink-0 ${visual.accent}`} aria-hidden="true" />
      <span
        className={`min-w-0 flex-1 truncate text-body font-medium md:text-meta ${closed ? 'text-ink-muted line-through' : 'text-ink'}`}
      >
        {getObjectTitle(obj)}
      </span>
      {statusVisible && typeof obj.payload?.status === 'string' && obj.payload.status && kind !== 'contact' && (
        <StatusCell specUrn={obj.spec_urn} status={String(obj.payload.status)} />
      )}
      <span className="shrink-0 text-meta tabular-nums text-ink-muted">{timeText}</span>
    </button>
  );
}

/**
 * 全 app 日历视图：月历（共享 Calendar + 全对象 entries）+ 周时间轴（WeekGrid）。
 * 顶部月/周档位、图例与「今天」快捷回跳；选中某天展开当日全部条目清单。
 */
export default function GlobalCalendarView({
  objects,
  relations,
  onSelect,
  renderObjectDetail,
  onDetailObjectChange,
}: GlobalCalendarViewProps) {
  void relations;
  const isMobile = useMobileViewport();
  // Item 128：日历右栏与对象侧栏共享同一宽度偏好（`--sg-detail-drawer-w` / `shiguang_detail_panel_width`）。
  const {
    width: panelWidth,
    narrow: panelNarrow,
    setWidth: setPanelWidth,
    resetWidth: resetPanelWidth,
  } = useDetailPanelWidth();
  const [tier, setTier] = useState<CalendarTier>(defaultTier);
  const dayCount = 7;
  const now = useMemo(() => new Date(), []);
  const todayKey = useMemo(() => dayKeyOf(now), [now]);
  // 移动端底部 Sheet 的开关（null = 关闭）；桌面端由「点击才展开」的右侧面板承接（Item 124）。
  const [dayPanel, setDayPanel] = useState<string | null>(null);
  // Item 118 / 124：选中日期（桌面端 = 面板是否展开；初始 null → 默认不展开、无默认选中今天）+
  // 面板两级（列表 → 详情）+ 类型筛选。
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  // Item 141（§25.3 / §29.3）：面板关闭后焦点归还触发元素（日期格 / 类型图标 / 周视图事件块 / 工具条按钮）。
  const triggerRef = useRef<HTMLElement | null>(null);
  const skipTriggerRestoreRef = useRef(false);
  // Item 141（§25.6）：周视图 scrollTop 跨月/周切换保留；首次进入自动滚动到工作时段。
  const weekScrollRef = useRef<HTMLDivElement | null>(null);
  const weekScrollTopRef = useRef<number | null>(null);
  const [panelSpec, setPanelSpec] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [monthCursor, setMonthCursor] = useState({
    year: now.getFullYear(),
    month: now.getMonth(),
  });
  const [weekCursor, setWeekCursor] = useState<CalendarCursor>({
    year: now.getFullYear(),
    month: now.getMonth(),
    day: now.getDate(),
  });
  // R13 数据级字段配置：日历只消费驱动落格的日期字段的可见性与显示名。
  const configFor = useObjectFieldConfigResolver();
  const showField = (specUrn: string, key: string) => calendarFieldVisible(configFor, specUrn, key);
  const labelFor = (specUrn: string, key: string, fallback: string) =>
    calendarFieldLabel(configFor, specUrn, key, fallback);

  const model = useMemo(() => {
    const live = objects.filter((obj) => !obj.deleted_at && !obj.purged_at);
    const events = live.filter(
      (obj) => obj.spec_urn === SPEC_URNS.EVENT && showField(SPEC_URNS.EVENT, 'start_at')
    );
    const entriesById = new Map<string, CalendarEntry>();
    const entriesByDay = new Map<string, CalendarEntry[]>();
    const primaryByDay = new Map<string, Set<string>>();
    /** 联系人每年重复的生日 / 纪念日：`MM-DD` → entries。 */
    const contactRepeatByMonthDay = new Map<string, CalendarEntry[]>();

    const makeEntry = (
      obj: ShiguangObject,
      kind: EntryKind,
      label: string,
      timeText: string,
      clockText: string,
      sortMs: number,
      dayKey: string,
      repeatMonthDay?: string
    ): CalendarEntry => {
      const id = `${obj.object_id}::${kind}::${label}`;
      let entry = entriesById.get(id);
      if (!entry) {
        entry = {
          id,
          obj,
          synthetic: { ...obj, object_id: id },
          kind,
          label,
          timeText,
          clockText,
          sortMs,
        };
        entriesById.set(id, entry);
      }
      if (repeatMonthDay) {
        const bucket = contactRepeatByMonthDay.get(repeatMonthDay) ?? [];
        if (!bucket.includes(entry)) bucket.push(entry);
        contactRepeatByMonthDay.set(repeatMonthDay, bucket);
      } else {
        const bucket = entriesByDay.get(dayKey) ?? [];
        if (!bucket.includes(entry)) bucket.push(entry);
        entriesByDay.set(dayKey, bucket);
      }
      return entry;
    };

    const markPrimary = (dayKey: string, objectId: string) => {
      const set = primaryByDay.get(dayKey) ?? new Set<string>();
      set.add(objectId);
      primaryByDay.set(dayKey, set);
    };

    // 1) 日程：定时事件按开始日落对象类型图标（全天日程由 allDayByDay 归入当日条目）；不再渲染 chip。
    const timedEvents: ShiguangObject[] = [];
    for (const event of events) {
      const start = eventStartDate(event);
      if (!start) continue;
      if (isEventAllDay(event)) continue;
      timedEvents.push(event);
      const dayKey = dayKeyOf(start);
      makeEntry(
        event,
        'event',
        '日程',
        formatEventTimeRange(event),
        clockOf(start.toISOString()),
        start.getTime(),
        dayKey
      );
      markPrimary(dayKey, event.object_id);
    }

    // 2) 待办截止 due_at。
    for (const todo of live) {
      if (todo.spec_urn !== SPEC_URNS.TODO) continue;
      if (!showField(SPEC_URNS.TODO, 'due_at')) continue;
      const dueRaw = typeof todo.payload?.due_at === 'string' ? todo.payload.due_at : '';
      if (!dueRaw) continue;
      const due = new Date(dueRaw);
      if (Number.isNaN(due.getTime())) continue;
      const dayKey = dayKeyOf(due);
      makeEntry(
        todo,
        'todo_due',
        labelFor(SPEC_URNS.TODO, 'due_at', '截止'),
        formatShortTime(dueRaw),
        clockOf(dueRaw),
        due.getTime(),
        dayKey
      );
      markPrimary(dayKey, todo.object_id);
    }

    // 3) 账单到期 due_at（含金额；已付 / 取消的保留但置灰）。
    for (const bill of live) {
      if (bill.spec_urn !== SPEC_URNS.BILL) continue;
      if (!showField(SPEC_URNS.BILL, 'due_at')) continue;
      const dueRaw = typeof bill.payload?.due_at === 'string' ? bill.payload.due_at : '';
      if (!dueRaw) continue;
      const dateOnly = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(dueRaw.trim());
      const due = dateOnly
        ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
        : new Date(dueRaw);
      if (Number.isNaN(due.getTime())) continue;
      const dayKey = dayKeyOf(due);
      const currency =
        typeof bill.payload?.currency === 'string' && bill.payload.currency
          ? bill.payload.currency
          : 'CNY';
      makeEntry(
        bill,
        'bill_due',
        labelFor(SPEC_URNS.BILL, 'due_at', '到期'),
        formatMoney(billAmountOf(bill), currency),
        '',
        due.getTime(),
        dayKey
      );
      markPrimary(dayKey, bill.object_id);
    }

    // 4) 联系人生日 / 纪念日（date-only 每年按 MM-DD 重复）。
    for (const contact of live) {
      if (contact.spec_urn !== SPEC_URNS.CONTACT) continue;
      const birthdayMd = showField(SPEC_URNS.CONTACT, 'birthday')
        ? monthDayOf(contact.payload?.birthday)
        : null;
      if (birthdayMd) {
        const birthdayLabel = labelFor(SPEC_URNS.CONTACT, 'birthday', '生日');
        makeEntry(contact, 'contact', birthdayLabel, birthdayLabel, '', 0, '', birthdayMd);
      }
      if (!showField(SPEC_URNS.CONTACT, 'anniversaries')) continue;
      const anniversaries = Array.isArray(contact.payload?.anniversaries)
        ? (contact.payload.anniversaries as unknown[])
        : [];
      for (const item of anniversaries) {
        if (!item || typeof item !== 'object') continue;
        const record = item as { label?: unknown; date?: unknown };
        const md = monthDayOf(record.date);
        if (!md) continue;
        const label =
          typeof record.label === 'string' && record.label.trim()
            ? record.label.trim()
            : '纪念日';
        makeEntry(contact, 'contact', label, label, '', 0, '', md);
      }
    }

    // 5) 提醒 reminder_at（所有对象）：当天已有主日期条目则不重复占位。
    for (const obj of live) {
      if (!showField(obj.spec_urn, 'reminder_at')) continue;
      const raw = typeof obj.payload?.reminder_at === 'string' ? obj.payload.reminder_at : '';
      if (!raw) continue;
      const at = new Date(raw);
      if (Number.isNaN(at.getTime())) continue;
      const dayKey = dayKeyOf(at);
      if (primaryByDay.get(dayKey)?.has(obj.object_id)) continue;
      const mmdd = dayKey.slice(5);
      const contactToday = (contactRepeatByMonthDay.get(mmdd) ?? []).some(
        (entry) => entry.obj.object_id === obj.object_id
      );
      if (contactToday) continue;
      makeEntry(
        obj,
        'reminder',
        labelFor(obj.spec_urn, 'reminder_at', '提醒'),
        formatShortTime(raw),
        clockOf(raw),
        at.getTime(),
        dayKey
      );
    }

    // 排序：按触发时刻升序（联系人重复日同一天按标签稳定排序）。
    for (const bucket of entriesByDay.values()) {
      bucket.sort((a, b) => a.sortMs - b.sortMs || a.id.localeCompare(b.id));
    }
    for (const bucket of contactRepeatByMonthDay.values()) {
      bucket.sort((a, b) => a.label.localeCompare(b.label, 'zh-CN'));
    }

    const allDayByDay = buildAllDayDayMap(events);

    const hasAny =
      entriesByDay.size > 0 || contactRepeatByMonthDay.size > 0 || allDayByDay.size > 0;

    const itemsOn = (key: string): ShiguangObject[] => {
      const staticEntries = entriesByDay.get(key) ?? [];
      const repeatEntries = contactRepeatByMonthDay.get(key.slice(5)) ?? [];
      return [...staticEntries, ...repeatEntries].map((entry) => entry.synthetic);
    };

    const entryOf = (obj: ShiguangObject): CalendarEntry => {
      const byId = entriesById.get(obj.object_id);
      if (byId) return byId;
      // all-day events are real objects (day panel entries).
      return {
        id: `${obj.object_id}::all_day`,
        obj,
        synthetic: obj,
        kind: 'event',
        label: '全天',
        timeText: '全天',
        clockText: '',
        sortMs: 0,
      };
    };

    /** Item 104：某天全部条目（含全天日程），去重并按触发时刻稳定排序。 */
    const entriesForDay = (key: string): CalendarEntry[] => {
      const map = new Map<string, CalendarEntry>();
      for (const entry of entriesByDay.get(key) ?? []) map.set(entry.id, entry);
      for (const entry of contactRepeatByMonthDay.get(key.slice(5)) ?? []) map.set(entry.id, entry);
      for (const obj of allDayByDay.get(key) ?? []) {
        const entry = entryOf(obj);
        map.set(`${entry.id}::${key}`, entry);
      }
      return Array.from(map.values()).sort(
        (a, b) => a.sortMs - b.sortMs || a.id.localeCompare(b.id)
      );
    };

    return {
      live,
      events,
      timedEvents,
      entriesById,
      entriesByDay,
      contactRepeatByMonthDay,
      allDayByDay,
      hasAny,
      itemsOn,
      entryOf,
      entriesForDay,
    };
  }, [configFor, objects]);

  const range = useMemo<CalendarRange>(
    () => (tier === 'month' ? monthRangeKeys(monthCursor) : weekRangeKeys(weekCursor, dayCount)),
    [tier, monthCursor, weekCursor, dayCount]
  );
  // Item 118：桌面端右侧「当日详情」面板常驻，默认选中「今天」；移动端仍用底部 Sheet（dayPanel）。
  const monthCells = useMemo(
    () => buildMonthGrid(monthCursor.year, monthCursor.month),
    [monthCursor.year, monthCursor.month]
  );
  const visibleMonthCells = useMemo(
    () => monthCells.slice(0, visibleMonthCellCount(monthCells, monthCursor.month)),
    [monthCells, monthCursor.month]
  );
  // Item 128：月历行数（5 / 6）→ 根内联 `--sg-calendar-rows`，
  // 供 CSS 封顶卡片 / 网格 / 面板高度（5 行与 6 行单元格同高 120px，高度由内容决定）。
  const monthRows = Math.max(1, Math.floor(visibleMonthCells.length / 7));
  const visibleKeys = useMemo(
    () => visibleMonthCells.map((cell) => dayKeyOf(cell)),
    [visibleMonthCells]
  );

  // 切换月份后：选中日仍属于当前月则保留（面板不跳）；否则面板关闭 + 清除选中态（Item 124）。
  useEffect(() => {
    if (tier !== 'month' || !selectedKey) return;
    const inCurrentMonth = selectedKey.slice(0, 7) === `${monthCursor.year}-${pad2(monthCursor.month + 1)}`;
    if (inCurrentMonth) return;
    setSelectedKey(null);
    setPanelSpec(null);
    setDetailId(null);
  }, [tier, monthCursor.year, monthCursor.month, selectedKey]);

  // 移动端当日清单仍是底部 MobileSheet（自身处理点外/Esc）；桌面端当日清单由常驻面板承接。
  useEffect(() => {
    if (dayPanel === null || !isMobile) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (target && target.closest('[data-calendar-day-panel]')) return;
      setDayPanel(null);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [dayPanel, isMobile]);

  // Item 141：面板关闭（选中日清空）后焦点归还触发元素（Esc / 关闭按钮路径；点空白关闭不回收）。
  const prevSelectedRef = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevSelectedRef.current;
    prevSelectedRef.current = selectedKey;
    if (isMobile) return;
    if (prev && !selectedKey) {
      const trigger = triggerRef.current;
      triggerRef.current = null;
      if (!skipTriggerRestoreRef.current && trigger && trigger.isConnected && trigger.getClientRects().length > 0) {
        requestAnimationFrame(() => {
          if (trigger.isConnected) trigger.focus({ preventScroll: true });
        });
      }
    }
    skipTriggerRestoreRef.current = false;
  }, [selectedKey, isMobile]);

  // Item 141（§25.6）：周视图首屏滚动到工作时段（今天在周内 → 当前时刻 −1h 但 ≥08:00；否则 08:00）；
  // 再次进入周视图（月↔周切换）保留上次 scrollTop。
  useEffect(() => {
    if (tier !== 'week' || isMobile) return;
    const el = weekScrollRef.current;
    if (!el) return;
    const saved = weekScrollTopRef.current;
    if (saved !== null) {
      el.scrollTop = saved;
      return;
    }
    const raf = requestAnimationFrame(() => {
      const axis = el.querySelector<HTMLElement>('[data-week-time-axis]');
      if (!axis) return;
      const axisTop =
        axis.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
      const current = new Date();
      const nowMinutes = current.getHours() * 60 + current.getMinutes();
      const todayInWeek = todayKey >= range.startKey && todayKey <= range.endKey;
      const minutes = weekInitialScrollMinute(nowMinutes, todayInWeek);
      el.scrollTop = axisTop + (minutes / 60) * WEEK_HOUR_PX;
      weekScrollTopRef.current = el.scrollTop;
    });
    return () => cancelAnimationFrame(raf);
  }, [tier, isMobile, todayKey, range.startKey, range.endKey]);

  // Item 118 / 124：选中日期（桌面 → 面板弹出/切换；详情与类型筛选重置）。
  const selectDay = useCallback((dayKey: string, specUrn: string | null = null) => {
    // 记录触发元素（面板内切换不覆盖；弹层内条目以弹层关闭为准）。
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    if (active instanceof HTMLElement && active !== document.body) {
      if (!active.closest('[data-calendar-detail-panel]') && !active.closest('[role="dialog"]')) {
        triggerRef.current = active;
      }
    }
    setSelectedKey(dayKey);
    setPanelSpec(specUrn);
    setDetailId(null);
  }, []);
  /** Item 124：关闭面板（清除选中态 + 类型筛选 + 二级详情）。 */
  const closePanel = useCallback(() => {
    setSelectedKey(null);
    setPanelSpec(null);
    setDetailId(null);
  }, []);
  const openTypePanel = useCallback(
    (dayKey: string, specUrn: string) => {
      selectDay(dayKey, specUrn);
    },
    [selectDay]
  );
  const openEntryPanel = useCallback(
    (dayKey: string, specUrn: string, entry: CalendarEntry) => {
      selectDay(dayKey, specUrn);
      setDetailId(entry.obj.object_id);
    },
    [selectDay]
  );
  const openDayPanel = useCallback(
    (dayKey: string) => {
      selectDay(dayKey, null);
    },
    [selectDay]
  );
  const openPanelDetail = useCallback((objectId: string) => {
    setDetailId(objectId);
  }, []);
  const backToPanelList = useCallback(() => {
    setDetailId(null);
  }, []);

  const handleSelectedKeyChange = useCallback(
    (key: string | null) => {
      if (isMobile) {
        if (!key) {
          setDayPanel(null);
          return;
        }
        setSelectedKey(key);
        setPanelSpec(null);
        setDetailId(null);
        setDayPanel(key);
        return;
      }
      // 桌面（Item 124）：Esc / 清空 → 关闭面板并清除选中态（不再回落到今天）。
      if (!key) {
        closePanel();
        return;
      }
      selectDay(key, null);
    },
    [isMobile, selectDay, closePanel]
  );

  const shiftMonth = useCallback((delta: number) => {
    setMonthCursor((cur) => {
      const next = new Date(cur.year, cur.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  }, []);
  const shiftWeek = useCallback((delta: number) => {
    setWeekCursor((cur) => {
      const d = new Date(cur.year, cur.month, cur.day ?? 1);
      d.setDate(d.getDate() + delta * 7);
      return { year: d.getFullYear(), month: d.getMonth(), day: d.getDate() };
    });
  }, []);
  const goToday = useCallback(() => {
    const t = new Date();
    setMonthCursor({ year: t.getFullYear(), month: t.getMonth() });
    setWeekCursor({ year: t.getFullYear(), month: t.getMonth(), day: t.getDate() });
    selectDay(todayKey, null);
    if (isMobile) setDayPanel(todayKey);
  }, [isMobile, selectDay, todayKey]);
  const switchTier = useCallback(
    (next: CalendarTier) => {
      setTier(next);
      // 无选中日时保持当前光标（Item 124：默认无面板）。
      if (!selectedKey) return;
      const [y, m, d] = selectedKey.split('-').map(Number);
      if (next === 'week') setWeekCursor({ year: y, month: (m ?? 1) - 1, day: d ?? 1 });
      else setMonthCursor({ year: y, month: (m ?? 1) - 1 });
    },
    [selectedKey]
  );

  /** 对象锚定日期（周日视图条目 / 图例条目 → 面板二级详情时定位到哪一天）。 */
  const anchorDayOf = useCallback(
    (obj: ShiguangObject): string => {
      if (obj.spec_urn === SPEC_URNS.EVENT) {
        const start = eventStartDate(obj);
        if (start) return dayKeyOf(start);
      }
      const dueKey = isoDayKey(obj.payload?.due_at);
      if (dueKey) return dueKey;
      const reminderKey = isoDayKey(obj.payload?.reminder_at);
      if (reminderKey) return reminderKey;
      return selectedKey ?? todayKey;
    },
    [selectedKey, todayKey]
  );

  // 主视图始终留在日历：周视图事件块 / 图例条目 → 面板弹出并直接进入二级详情（手机走既有详情路由）。
  const openWeekObject = useCallback(
    (obj: ShiguangObject) => {
      if (isMobile) {
        onSelect(obj);
        return;
      }
      const entry = model.entryOf(obj);
      selectDay(anchorDayOf(obj), null);
      setDetailId(entry.obj.object_id);
    },
    [isMobile, model, onSelect, selectDay, anchorDayOf]
  );
  const selectedDayInfo = useMemo(
    () => (selectedKey ? calendarDayInfo(selectedKey) : null),
    [selectedKey]
  );
  const selectedEntries = useMemo<CalendarEntry[]>(
    () => (selectedKey ? model.entriesForDay(selectedKey) : []),
    [model, selectedKey]
  );
  const panelDetailObj = useMemo<ShiguangObject | null>(() => {
    if (!detailId) return null;
    return model.live.find((obj) => obj.object_id === detailId) ?? null;
  }, [model.live, detailId]);
  // 顶部工具栏右侧统计计数（tabular-nums）：本月 = 可见网格 5–6 行内的条目；本周 = 7 天。
  const rangeEntriesCount = useMemo(() => {
    const keys = tier === 'month' ? visibleKeys : dayKeysBetween(range.startKey, range.endKey);
    let total = 0;
    for (const key of keys) total += model.entriesForDay(key).length;
    return total;
  }, [tier, visibleKeys, range.startKey, range.endKey, model]);

  // App 元数据抽屉挂到当前面板二级详情对象（对象变化 / 关闭面板详情时通知）。
  const notifyDetailRef = useRef(onDetailObjectChange);
  notifyDetailRef.current = onDetailObjectChange;
  useEffect(() => {
    notifyDetailRef.current?.(panelDetailObj);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelDetailObj?.object_id]);
  useEffect(
    () => () => {
      notifyDetailRef.current?.(null);
    },
    []
  );

  const source = useMemo<CalendarSource>(
    () => ({
      itemsOn: model.itemsOn,
      maxPerDay: 3,
      extraCountOn: (key) => model.allDayByDay.get(key)?.length ?? 0,
      summarizeDay: (items, dayKey) => {
        const entries = dayKey
          ? model.entriesForDay(dayKey)
          : items.map((item) => model.entryOf(item));
        const bySpec = new Map<string, number>();
        for (const entry of entries) {
          const urn = entry.obj.spec_urn;
          bySpec.set(urn, (bySpec.get(urn) ?? 0) + 1);
        }
        return (
          Array.from(bySpec.entries())
            .map(([urn, n]) => `${n} 个${getSpecLabel(urn)}`)
            .join('、') || '0 项'
        );
      },
      renderDateLabel: (dayKey) => <CalendarCellDateLabel info={calendarDayInfo(dayKey)} />,
      renderDateBadge: (dayKey) => <CalendarCellDayOffBadge info={calendarDayInfo(dayKey)} />,
      renderCompactDateLabel: (dayKey) => (
        <CalendarCellDateLabelCompact info={calendarDayInfo(dayKey)} />
      ),
      renderCompactBadge: (dayKey) => {
        const info = calendarDayInfo(dayKey);
        return info.dayOffBadge ? <CalendarCellDayOffBadgeCompact info={info} /> : null;
      },
      renderCompactCellContent: (dayKey, _date, _items, ctx) => (
        <CalendarCellGroupsCompact
          dayKey={dayKey}
          groups={groupEntriesBySpec(model.entriesForDay(dayKey), CELL_SPEC_ORDER)}
          visualFor={specCalendarVisual}
          onOpenType={(_day, specUrn) => ctx.openType(specUrn)}
          onOpenDay={() => ctx.openDay()}
        />
      ),
      specLabelOf: (specUrn) => getSpecLabel(specUrn),
      renderCellContent: (dayKey, _date, _items, ctx) => (
        <CalendarCellGroups
          dayKey={dayKey}
          groups={groupEntriesBySpec(model.entriesForDay(dayKey), CELL_SPEC_ORDER)}
          visualFor={specCalendarVisual}
          onOpenType={openTypePanel}
          onOpenEntry={openEntryPanel}
          onOpenDay={openDayPanel}
          availablePx={ctx?.availablePx}
          iconPx={ctx?.iconPx}
          gapPx={ctx?.gapPx}
        />
      ),
      renderDot: (obj) => {
        const entry = model.entryOf(obj);
        const visual = specCalendarVisual(entry.obj.spec_urn);
        return <span className={`h-[3px] w-[3px] rounded-full bg-current ${visual.accent}`} />;
      },
      renderChip: (obj) => {
        const entry = model.entryOf(obj);
        const original = entry.obj;
        const visual = specCalendarVisual(original.spec_urn);
        const Icon = visual.icon;
        const closed = isClosedStatus(original) && entry.kind !== 'contact';
        const title = getObjectTitle(original);
        const displayTitle =
          entry.kind === 'contact' ? `${entry.label} · ${title}` : title;
        const typeLabel = getSpecLabel(original.spec_urn);
        return (
          <button
            key={entry.id}
            type="button"
            onClick={() => onSelect(original)}
            title={`${typeLabel} · ${entry.label} · ${title}${entry.timeText ? ` · ${entry.timeText}` : ''}`}
            className={`flex min-w-0 w-full items-center gap-1 rounded border px-1.5 py-0.5 text-left text-label transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${visual.chip} ${
              closed ? 'opacity-60 line-through' : ''
            }`}
          >
            <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
            {entry.clockText && (
              <span className="shrink-0 text-meta tabular-nums opacity-80">{entry.clockText}</span>
            )}
            <span className="min-w-0 flex-1 truncate">{displayTitle}</span>
          </button>
        );
      },
      /** 当日全部（或指定类型）条目清单：按触发时刻平铺，只显示标题 + 状态/时间（两端一致）。 */
      renderDayPanel: (key, _items, ctx) => {
        const specUrn = ctx?.specUrn ?? null;
        const all = model
          .entriesForDay(key)
          .filter((entry) => !specUrn || entry.obj.spec_urn === specUrn);
        if (all.length === 0) return null;
        const rows = (
          <div className="divide-y divide-line/60">
            {all.map((entry) => (
              <DayItemRow
                key={entry.id}
                entry={entry}
                onSelect={onSelect}
                statusVisible={showField(entry.obj.spec_urn, 'status')}
              />
            ))}
          </div>
        );
        if (!specUrn) return <div data-calendar-day-panel>{rows}</div>;
        const specVisual = specCalendarVisual(specUrn);
        const SpecIcon = specVisual.icon;
        return (
          <div data-calendar-day-panel data-calendar-day-type-panel={specUrn}>
            <div className="mb-1 flex items-center justify-between gap-2 px-1 py-1">
              <span
                data-calendar-day-type-header={specUrn}
                className="flex min-w-0 items-center gap-1.5 text-label font-medium text-ink"
              >
                <SpecIcon className={`h-3.5 w-3.5 shrink-0 ${specVisual.accent}`} aria-hidden="true" />
                <span>{getSpecLabel(specUrn)}</span>
                <span className="tabular-nums text-ink-muted">{all.length} 条</span>
              </span>
              <button
                type="button"
                data-calendar-day-type-clear
                onClick={() => ctx?.clearSpec()}
                className="inline-flex min-h-8 shrink-0 items-center rounded-lg px-2 text-label font-medium text-accent transition-colors hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
              >
                当日全部
              </button>
            </div>
            {rows}
          </div>
        );
      },
    }),
    // showField / labelFor 由 configFor 派生，随 configFor 变化；面板回调由 useCallback 固定。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [model, onSelect, configFor, openTypePanel, openEntryPanel, openDayPanel]
  );

  // Item 89 v3：手机端日历下半屏「当日议程」列表（选定日或今天）。
  const agendaKey = dayPanel ?? selectedKey ?? todayKey;
  const agendaEntries = useMemo(() => model.entriesForDay(agendaKey), [model, agendaKey]);
  const agendaLabel = useMemo(() => {
    const [, m, d] = agendaKey.split('-');
    return `${Number(m)} 月 ${Number(d)} 日`;
  }, [agendaKey]);

  const pageTitle =
    tier === 'month'
      ? `${monthCursor.year} 年 ${monthCursor.month + 1} 月`
      : weekTitleOf(weekCursor);
  const countLabel = tier === 'month' ? `本月 ${rangeEntriesCount} 项` : `本周 ${rangeEntriesCount} 项`;

  // Item 124：桌面面板展开态（无选中日 → 不展开、月历独占 1fr）。
  const desktopPanelOpen = !isMobile && selectedKey !== null;

  /** Item 124：点主视图空白区域关闭面板（日期格 / 按钮 / 周日视图事件块都是交互区，不触发关闭；
      编辑失焦先提交由表单自身的 blur 提交链路兑现，不丢数据）。 */
  const handleMainClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (isMobile || !selectedKey) return;
      const target = e.target as Element | null;
      if (!target) return;
      if (target.closest('[data-calendar-cell], button, a, [role="button"], [data-calendar-day-panel]')) return;
      // 点空白关闭：不把焦点拉回触发元素（用户已用鼠标移开）。
      skipTriggerRestoreRef.current = true;
      closePanel();
    },
    [isMobile, selectedKey, closePanel]
  );

  /** Item 124：Esc 关闭面板（document 级，焦点在面板 / 工具栏 / 空白处均生效）。
      - 二级详情内的 Esc 交给 DetailScaffold → 返回当日列表；
      - 任一可见弹层（格子悬浮预览 / Sheet）自行处理 Esc（与 DetailScaffold 同源判定）。 */
  useEffect(() => {
    if (isMobile) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (!selectedKey || detailId) return;
      const dialogs = document.querySelectorAll('[role="dialog"]');
      for (const dialog of dialogs) {
        if (dialog.closest('[hidden]')) continue;
        const el = dialog as HTMLElement;
        if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) continue;
        return;
      }
      event.preventDefault();
      closePanel();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isMobile, selectedKey, detailId, closePanel]);

  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-2 sg-calendar md:mx-auto md:w-full md:max-w-[1120px] md:gap-3"
      data-global-calendar
      data-calendar-panel-open={desktopPanelOpen ? 'true' : 'false'}
      data-calendar-tier={tier}
      style={{ '--sg-calendar-rows': monthRows } as CSSProperties}
    >
      {/* Item 125 顶部工具栏：左 = 年月标题（16/600/1.35 左对齐单行）+ 上月/下月/今天 + 月/周切换；
          右 = 仅统计计数（12/400 tabular-nums）；右上角对象图例排已移除（Item 125）。 */}
      <header
        data-calendar-toolbar
        className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5"
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
          <h2
            data-calendar-title
            className="sg-calendar__page-title min-w-0 shrink truncate"
            title={pageTitle}
          >
            {pageTitle}
          </h2>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              data-calendar-nav-prev
              aria-label={tier === 'month' ? '上一月' : '上一周'}
              onClick={() => (tier === 'month' ? shiftMonth(-1) : shiftWeek(-1))}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              data-calendar-nav-next
              aria-label={tier === 'month' ? '下一月' : '下一周'}
              onClick={() => (tier === 'month' ? shiftMonth(1) : shiftWeek(1))}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <button
            type="button"
            data-calendar-today-btn
            onClick={goToday}
            className="shrink-0 rounded-md border border-line px-2 py-0.5 text-label font-medium text-ink-secondary transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            今天
          </button>
          <div
            role="tablist"
            aria-label="日历档位"
            data-chrome
            data-calendar-tier
            className="inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-surface-muted/80 p-0.5"
          >
            {(
              [
                { id: 'month', label: '月' },
                { id: 'week', label: '周' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tier === t.id}
                onClick={() => switchTier(t.id)}
                className={`h-8 rounded-md px-2.5 text-label font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 sm:px-3 ${
                  tier === t.id
                    ? 'bg-surface text-ink shadow-[0_1px_3px_rgba(0,0,0,0.10),0_1px_1px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.45)]'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {/* Item 125：右上角对象图例排已移除（常驻占用无必要）；类型筛选仍在面板内分组 /
              点格子内对象类型图标筛选。工具栏右侧只留简洁统计计数（12/400 tabular）。 */}
          <span
            data-calendar-count
            className="hidden shrink-0 text-label tabular-nums text-ink-muted md:inline"
          >
            {countLabel}
          </span>
        </div>
      </header>

      {/* Item 125（Owner 方案 A）：左主右辅双栏让位舞台 ——
          - 默认无面板：槽位 0 宽 → 月历/周视图独占 1fr（满宽）；
          - 点日期展开：槽位平滑让位至 320px（+12px 间距，margin-left var(--sg-space-3)），
            月历/周视图 flex-1 同步收缩 → **7 列全部可见、零遮挡**、无滚动、不换行；
          - 关闭面板：槽位回 0 → 网格恢复原宽；手机不渲染面板槽位。 */}
      <div
        data-calendar-stage
        className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 md:flex-row md:gap-0"
      >
        <div
          data-calendar-main
          className="flex min-h-0 min-w-0 flex-1 flex-col"
          onClick={handleMainClick}
        >
          {tier === 'month' ? (
            <>
              <div className="relative flex min-w-0 flex-col md:min-h-0 md:flex-1">
                <Calendar
                  source={source}
                  cursor={monthCursor}
                  onCursorChange={setMonthCursor}
                  ariaLabel="全部对象月历"
                  selectedKey={isMobile ? dayPanel : selectedKey}
                  onSelectedKeyChange={handleSelectedKeyChange}
                  hideDesktopDayPanel
                  hideNav
                  onOpenFocused={(obj) => openWeekObject(model.entryOf(obj).obj)}
                />
              </div>
              <section data-calendar-mobile-agenda aria-label="当日议程" className="md:hidden">
                <header className="mb-1.5 flex items-center justify-between gap-2">
                  <h3 className="sg-detail-section__title">
                    <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                    当日议程
                    <span className="sg-detail-section__count">{agendaEntries.length}</span>
                  </h3>
                  <span className="text-meta tabular-nums text-ink-muted">{agendaLabel}</span>
                </header>
                {agendaEntries.length === 0 ? (
                  <p className="rounded-xl border border-line bg-surface px-3 py-4 text-center text-meta text-ink-muted">
                    当日暂无议程
                  </p>
                ) : (
                  <div className="divide-y divide-line/60 overflow-hidden rounded-xl border border-line bg-surface">
                    {agendaEntries.map((entry) => (
                      <DayItemRow
                        key={entry.id}
                        entry={entry}
                        onSelect={onSelect}
                        statusVisible={showField(entry.obj.spec_urn, 'status')}
                      />
                    ))}
                  </div>
                )}
              </section>
            </>
          ) : (
            <div
              ref={weekScrollRef}
              className="min-h-0 flex-1 overflow-y-auto"
              data-calendar-week-scroll
              onScroll={(e) => {
                weekScrollTopRef.current = e.currentTarget.scrollTop;
              }}
            >
              <WeekGrid
                events={model.events}
                allObjects={model.live}
                cursor={weekCursor}
                onCursorChange={setWeekCursor}
                dayCount={dayCount}
                onSelect={openWeekObject}
                hideHeader
              />
            </div>
          )}
        </div>
        {/* Item 124 / 125：右侧面板槽位（本轮让位收缩：闭合 0 宽不占位，展开 320px + 12px 间距，
            由 flex 让位把月历/周视图压窄 → 7 列全可见、零遮挡；关闭后网格恢复原宽）。 */}
        {!isMobile && (
          <div
            data-calendar-panel-slot
            data-open={desktopPanelOpen ? 'true' : 'false'}
            aria-hidden={desktopPanelOpen ? undefined : true}
            className="sg-calendar__panel-slot"
          >
            {selectedKey && selectedDayInfo && (
              <CalendarDayPanel
                dayKey={selectedKey}
                dayInfo={selectedDayInfo}
                entries={selectedEntries}
                specUrn={panelSpec}
                detailObj={panelDetailObj}
                visualFor={specCalendarVisual}
                renderDetail={renderObjectDetail}
                panelWidth={panelWidth}
                panelNarrow={panelNarrow}
                onPanelWidthChange={setPanelWidth}
                onPanelWidthReset={resetPanelWidth}
                onClose={closePanel}
                onBackToList={backToPanelList}
                onOpenDetail={openPanelDetail}
                onOpenObjectById={openPanelDetail}
                onClearSpec={() => setPanelSpec(null)}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
