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
 * 密度 token（PC / 手机两档，紧凑但不拥挤）：
 * - chrome 行高：手机 44 / 桌面 36；
 * - 卡片/列表行 padding：手机 px-3 py-2.5 / 桌面 px-4 py-3；
 * - 区块间距：手机 8px / 桌面 12px；
 * - 按钮三档：主按钮 / 次按钮 / 图标按钮（手机视觉 44 或热区 44，桌面 ≥32/36）。
 */
export const DENSITY = {
  /** chrome 行高：手机 44px / 桌面 36px（ViewSwitcher / UnderlineTabBar / 工具条统一）。 */
  controlHeight: 'h-11 sm:h-9',
  /** 紧凑 chrome（页头内视图切换）：手机 44 / 桌面 32。 */
  inlineControlHeight: 'h-11 sm:h-8',
  /** 区块 / 列表根间距：手机 8px / 桌面 12px。 */
  sectionGap: 'space-y-2 sm:space-y-3',
  /** 列表行 / 卡片 padding（统一两档）。 */
  rowPadding: 'px-3 py-2.5 sm:px-4 sm:py-3',
  cardPadding: 'p-3 sm:p-4',
  /** EmptyState 垂直 padding：手机 py-6 / 桌面 py-10；图标圈统一 32px。 */
  empty: 'px-4 py-6 sm:px-6 sm:py-10',
  button: {
    /** 页头主按钮（手机 CSS 收敛为 44×44 图标 CTA）。 */
    primary:
      'sg-page-cta inline-flex h-11 sm:h-9 shrink-0 items-center justify-center gap-1.5 rounded-md bg-accent px-3.5 text-meta font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
    /** 次按钮（描边）：手机 44 / 桌面 36。 */
    secondary:
      'inline-flex h-11 sm:h-9 items-center justify-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 text-meta font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
    /** 图标按钮：手机 44×44 / 桌面 36×36（桌面下限 32）。 */
    icon:
      'inline-flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-md text-ink-muted hover:bg-surface-muted hover:text-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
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
