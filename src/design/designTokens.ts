/**
 * Shared design tokens for the six-object UI refactor.
 *
 * Everything here is layered on top of the existing `--sg-*` CSS variables in
 * `src/index.css`, `TYPE_SCALE` in `src/utils/typography.ts` and the
 * 340ms expo-out motion language. No new runtime dependencies.
 */
import { TYPE_SCALE } from '../utils/typography';

/**
 * 信息密度 v2 字阶（全站唯一来源，详见 docs/design/typography.md）：
 * 标题 20 · 区块 14 · 行标题 14 · 正文 13-14 · 辅助 12。
 * 阶梯：12 / 13 / 14 / 16 / 20 / 24；禁止 12px 以下的正文/说明文字。
 */
export const DESIGN_TYPE_SCALE = {
  ...TYPE_SCALE,
  /** Detail headline: 20px semibold（原 24px 偏大，统一收一档）. */
  detailTitle: 'text-display leading-7 font-semibold tracking-tight',
  /** Page title: mobile 18px / desktop 20px. */
  pageTitle: 'text-display leading-5 sm:text-display sm:leading-7 font-semibold tracking-normal',
  /** Section / group label inside a page: 14px medium. */
  sectionTitle: 'text-title leading-5 font-medium text-ink',
  /** Default reading copy: 13px. */
  body: 'text-body leading-5 text-ink-secondary',
  /** Quiet inline metadata: 11px mobile / 12px desktop. */
  meta: 'text-meta leading-4 sm:text-meta text-ink-muted',
  /** Inline chip / tag text: 11px. */
  chip: 'text-meta leading-4',
  /** Status dot label: 11px medium. */
  status: 'text-meta leading-4 font-medium',
  /** Bottom scope composer input: 13.5px. */
  composerInput: 'text-title leading-5',
  /** Bottom scope composer submit button: 12px. */
  composerButton: 'text-meta',
  /** Empty state headline: 14px medium. */
  emptyTitle: 'text-title leading-5 font-medium text-ink',
  /** Empty state supporting copy: 12px muted（单行 ≤24 字）. */
  emptyDesc: 'text-meta leading-5 text-ink-muted',
} as const;

/**
 * R5 间距 token 表（4px 基准，页面内只允许这 6 档；详见 docs/object-ui-contract.md §11）：
 *   space-1=4px  gap-1  · 紧凑 chip / 图标与文字
 *   space-2=8px  gap-2  · 工具条控件间距 / 行内按钮群 / 弹层内间距
 *   space-3=12px gap-3  · 页头与内容 / 表格与工具条 / 卡片网格间距
 *   space-4=16px gap-4  · 卡片内边距 / 大区块间距
 *   space-6=24px gap-6  · 页面外边距（桌面）
 */
export const SPACING_SCALE = {
  1: '4px',
  2: '8px',
  3: '12px',
  4: '16px',
  5: '20px',
  6: '24px',
} as const;

/** 对象页布局/控件间距权威 token（ObjectPageShell / ListTools / ObjectTable / 工具栏共用）。 */
export const OBJECT_SPACING = {
  /** 顶栏与内容、内容区块之间：8 / 12px。 */
  sectionGap: 'space-y-2 sm:space-y-3',
  /** 页面容器左右/上下留白（App 对象窗外壳 + ObjectPageShell 约定）。 */
  pagePaddingX: 'px-4 sm:px-6 lg:px-8',
  pagePaddingY: 'py-4 sm:py-6',
  /** 页头两端与 actions 内部间距：6 / 8px。 */
  headerGap: 'gap-2 sm:gap-3',
  actionGap: 'gap-1.5 sm:gap-2',
  /** 工具条/页签条内部 gap：2 / 4px。 */
  toolbarItemGap: 'gap-0.5',
  /** 行内 chip / 图标文字间距：4px。 */
  chipGap: 'gap-1',
  /** 卡片网格间距：12px。 */
  cardGridGap: 'gap-3',
  /** 卡片内边距：12 / 16px。 */
  cardPadding: 'p-3 sm:p-4',
  /** 弹层（ListTools / FilterSelect popover）：10px padding / 8px gap。 */
  popoverPadding: 'p-2.5',
  popoverGap: 'gap-2',
  /** 表格单元格：水平 12px / 垂直 8px。 */
  tableCellX: 'px-3',
  tableCellY: 'py-2',
  tableHeadY: 'py-2',
  tableRadius: 'rounded-lg',
} as const;

/**
 * 统一控件 token（R5）：视图切换 / 筛选触发 / 下拉 / 搜索 / 新建按钮同一套尺寸与描边。
 * 桌面 28px（h-7）紧凑贴合页面 20px 标题；手机 44px 触控热区不缩小。
 */
export const CONTROL_TOKENS = {
  height: 'h-11 sm:h-7',
  square: 'h-11 w-11 sm:h-7 sm:w-7',
  text: 'text-meta leading-4',
  radius: 'rounded-md',
  border: 'border border-line',
  paddingX: 'px-2.5',
  gap: 'gap-1.5 sm:gap-2',
  iconGap: 'gap-1.5',
  trigger:
    'inline-flex h-11 sm:h-7 shrink-0 items-center justify-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-meta font-medium leading-4 text-ink-secondary transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-40',
  field:
    'h-11 sm:h-7 w-full min-w-0 rounded-md border border-line bg-surface px-2.5 text-meta leading-4 text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-50',
  popover:
    'rounded-lg border border-line bg-surface p-2.5',
  option:
    'flex h-8 w-full items-center justify-between gap-2 rounded-md px-2 text-left text-meta leading-4 transition-colors',
} as const;

/**
 * 密度 token（PC / 手机两档，紧凑但不拥挤）：
 * - chrome 行高：手机 44 / 桌面 28（与视图切换/筛选/新建统一）；
 * - 卡片/列表行 padding：手机 px-3 py-2.5 / 桌面 px-4 py-3；
 * - 区块间距：手机 8px / 桌面 12px；
 * - 按钮三档：主按钮 / 次按钮 / 图标按钮（手机视觉 44 或热区 44，桌面 28）。
 */
export const DENSITY = {
  /** chrome 行高：手机 44px / 桌面 28px（ViewSwitcher / 工具条 / 筛选 / 新建统一）。 */
  controlHeight: CONTROL_TOKENS.height,
  /** 紧凑 chrome（页头内视图切换）：手机 44 / 桌面 28。 */
  inlineControlHeight: CONTROL_TOKENS.height,
  /** 区块 / 列表根间距：手机 8px / 桌面 12px。 */
  sectionGap: OBJECT_SPACING.sectionGap,
  /** 列表行 / 卡片 padding（统一两档）。 */
  rowPadding: 'px-3 py-2.5 sm:px-4 sm:py-3',
  cardPadding: OBJECT_SPACING.cardPadding,
  /** EmptyState 垂直 padding：手机 py-6 / 桌面 py-10；图标圈统一 32px。 */
  empty: 'px-4 py-6 sm:px-6 sm:py-10',
  button: {
    /** 页头主按钮（桌面 28px 高，与筛选/视图切换同高；手机 CSS 收敛为 44×44 图标 CTA）。 */
    primary:
      'sg-page-cta inline-flex h-11 sm:h-7 shrink-0 items-center justify-center gap-1.5 rounded-md bg-accent px-2.5 text-meta font-medium leading-4 text-white dark:text-slate-950 hover:bg-accent-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
    /** 次按钮（描边）：手机 44 / 桌面 28。 */
    secondary:
      'inline-flex h-11 sm:h-7 items-center justify-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-meta font-medium leading-4 text-ink-secondary hover:border-line-strong hover:text-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
    /** 图标按钮：手机 44×44 / 桌面 28×28。 */
    icon:
      'inline-flex h-11 w-11 sm:h-7 sm:w-7 items-center justify-center rounded-md text-ink-muted hover:bg-surface-muted hover:text-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
  },
} as const;

export const SPACING = {
  xs: 'gap-1',
  sm: 'gap-2',
  md: 'gap-3',
  lg: 'gap-4',
  xl: 'gap-5',
  pageX: 'px-4 sm:px-6 lg:px-8',
  pageY: 'py-6',
  /** Bottom padding used by list/detail panes so the sticky ScopeComposer never covers the last row. */
  paneBottom: 'pb-28',
  /** Sticky bottom offset for the scope composer. */
  composerBottom: 'bottom-3',
} as const;

export const RADIUS = {
  /** 格（chip / 徽标 / 状态点所在小格）：2px，纸格语义。 */
  cell: 'rounded-[2px]',
  /** 控件（按钮 / 输入条 / 下拉）：6px。 */
  control: 'rounded-md',
  /** 卡片：12px（光格只保留 2/6/12 三档 + 状态点 full）。 */
  card: 'rounded-lg',
  /** 输入框 / 弹层：12px。 */
  panel: 'rounded-lg',
  composer: 'rounded-lg',
  /** 胶囊（唯一保留的 full 圆角，仅用于状态点 / 刻度徽标）。 */
  pill: 'rounded-full',
} as const;

/**
 * 光格圆角三档数值源（P1-4）：格 2px / 控件 6px / 输入框 12px。
 * Tailwind 侧已在 `src/index.css` @theme 把 `--radius-sm..3xl` 全部钉死到这三档，
 * 所以现有 `rounded-*` 类名渲染结果不会超出 2/6/12。 */
export const DESIGN_RADIUS = { cell: 2, control: 6, input: 12 } as const;

export const BORDER = {
  hairline: 'border border-line',
  strong: 'border border-line-strong',
  focusRing: 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
  divider: 'divide-y divide-line',
} as const;

/**
 * Semantic color roles. Surface/ink/accent roles resolve to the existing
 * `--sg-*` variables; status roles resolve to `--sg-status-*` (added in
 * `src/index.css`) so light/dark themes stay synchronized automatically.
 */
export const COLOR_SEMANTICS = {
  canvas: 'var(--sg-canvas)',
  surface: 'var(--sg-surface)',
  surfaceMuted: 'var(--sg-surface-muted)',
  line: 'var(--sg-line)',
  lineStrong: 'var(--sg-line-strong)',
  ink: 'var(--sg-ink)',
  inkSecondary: 'var(--sg-ink-secondary)',
  inkMuted: 'var(--sg-ink-muted)',
  accent: 'var(--sg-accent)',
  accentHover: 'var(--sg-accent-hover)',
  accentSoft: 'var(--sg-accent-soft)',
  status: {
    neutral: 'var(--sg-status-neutral)',
    info: 'var(--sg-status-info)',
    success: 'var(--sg-status-success)',
    warning: 'var(--sg-status-warning)',
    danger: 'var(--sg-status-danger)',
    muted: 'var(--sg-status-muted)',
  },
} as const;

export type StatusTone = keyof typeof COLOR_SEMANTICS.status;

/** Tailwind utility classes for status dots (theme-adaptive via @theme in index.css). */
export const STATUS_TONE_CLASS: Record<StatusTone, string> = {
  neutral: 'bg-status-neutral',
  info: 'bg-status-info',
  success: 'bg-status-success',
  warning: 'bg-status-warning',
  danger: 'bg-status-danger',
  muted: 'bg-status-muted',
};

/** Motion base: 340ms expo-out, matching the keep-alive pane & TodoView transitions. */
export const MOTION = {
  easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
  durationMs: 340,
  /** Class applied to object view content on every view switch. */
  viewEnterClass: 'sg-object-view-enter',
  /** Class applied to collapsible SectionGroup bodies. */
  collapseClass: 'sg-section-collapse',
} as const;

export const DESIGN_TOKENS = {
  type: DESIGN_TYPE_SCALE,
  spacing: SPACING,
  radius: RADIUS,
  border: BORDER,
  color: COLOR_SEMANTICS,
  motion: MOTION,
} as const;

/** 详情页统一布局 token（R5）：字段型详情与长文阅读共用一档最大宽度；
 * 长文正文列居中但内部左对齐，元数据区/返回栏位置由 DetailScaffold 统一。 */
export const DETAIL_LAYOUT = {
  /** 字段型详情 / 长文外壳最大宽度。 */
  maxWidth: 'max-w-[900px]',
  /** 长文可读宽度（笔记 / 灵感正文列，居中摆放、内部左对齐）。 */
  readingWidth: 'max-w-[72ch]',
} as const;
