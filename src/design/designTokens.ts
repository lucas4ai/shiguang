/**
 * Shared design tokens for the six-object UI refactor.
 *
 * Everything here is layered on top of the existing `--sg-*` CSS variables in
 * `src/index.css`, `TYPE_SCALE` in `src/utils/typography.ts` and the
 * 340ms expo-out motion language. No new runtime dependencies.
 */
import { TYPE_SCALE } from '../utils/typography';

/** Extended type scale: existing TYPE_SCALE keys plus shared component steps. */
export const DESIGN_TYPE_SCALE = {
  ...TYPE_SCALE,
  /** Hero / detail headline: 24px semibold. */
  detailTitle: 'text-[24px] leading-8 font-semibold tracking-tight',
  /** Section / group label inside a page: 13px medium. */
  sectionTitle: 'text-[13px] leading-5 font-medium text-ink',
  /** Default reading copy: 13px. */
  body: 'text-[13px] leading-6 text-ink-secondary',
  /** Quiet inline metadata: 11px muted. */
  meta: 'text-[11px] leading-4 text-ink-muted',
  /** Inline chip / tag text: 11px. */
  chip: 'text-[11px] leading-4',
  /** Status dot label: 11px medium. */
  status: 'text-[11px] leading-4 font-medium',
  /** Bottom scope composer input: 13.5px. */
  composerInput: 'text-[13.5px] leading-5',
  /** Bottom scope composer submit button: 12px. */
  composerButton: 'text-[12px]',
  /** Empty state headline: 14px medium. */
  emptyTitle: 'text-[14px] leading-5 font-medium text-ink',
  /** Empty state supporting copy: 12px muted. */
  emptyDesc: 'text-[12px] leading-5 text-ink-muted',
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
