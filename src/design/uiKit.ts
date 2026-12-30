/**
 * UI Kit 统一 token（docs/design/ui-kit.md）。
 *
 * 所有控件（Button / Input / Badge / Progress / Tooltip / Dialog / Tabs）只从
 * 这里取类名，保证同类型控件在全站尺寸 / 圆角 / 边框 / 字号 / hover / focus /
 * disabled / loading 一致；类名组合既有 designTokens（DENSITY / CONTROL_TOKENS /
 * RADIUS / BORDER / COLOR_SEMANTICS）与 Apple HIG 风格，不引入外来风格。
 */

export const UI_FOCUS =
  'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40';

export const UI_BUTTON = {
  base: `inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${UI_FOCUS}`,
  variant: {
    /** 主按钮：品牌强调色实心（新建 / 提交）。 */
    primary: 'bg-accent text-white dark:text-slate-950 hover:bg-accent-hover',
    /** 次按钮：描边白底。 */
    secondary:
      'border border-line bg-surface text-ink-secondary hover:border-line-strong hover:bg-surface-muted hover:text-ink',
    /** 幽灵按钮：无边框，hover 浮出底色（卡片内快捷流转）。 */
    ghost: 'text-ink-muted hover:bg-surface-muted hover:text-ink',
    /** 危险操作：文字走 danger 语义色。 */
    danger: 'text-status-danger hover:bg-status-danger/10',
  },
  size: {
    /** 小按钮（design.md §7）：12/17 · 桌面最小高 28px · 左右 8px；手机 44 触控。 */
    xs: 'h-11 sm:h-[var(--control-height-sm)] px-2 text-label',
    /** 常规按钮（design.md §7）：13/22 · 500 · 桌面最小高 32px · 左右 10px。 */
    sm: 'h-11 sm:h-[var(--control-height-md)] px-2.5 text-body',
    /** 主操作按钮（design.md §7）：13/22 · 500 · 桌面最小高 34px · 左右 12px。 */
    md: 'h-11 sm:h-[var(--control-height-lg)] px-3 text-body',
  },
  iconSize: {
    /** 小图标按钮：桌面 28×28。 */
    xs: 'h-8 w-8 sm:h-7 sm:w-7 text-label',
    /** 常规图标按钮：桌面 32×32（可交互热区 ≥32×32）。 */
    sm: 'h-11 w-11 sm:h-[var(--control-height-md)] sm:w-[var(--control-height-md)] text-body',
    /** 主操作图标按钮：桌面 34×34。 */
    md: 'h-11 w-11 sm:h-[var(--control-height-lg)] sm:w-[var(--control-height-lg)] text-body',
  },
} as const;

export const UI_INPUT = {
  base: `w-full min-w-0 rounded-md border border-line bg-surface px-2.5 text-body text-ink placeholder:text-ink-muted transition-colors focus:border-accent focus:outline-none focus-visible:ring-1 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-50`,
  size: {
    /** 单行 Input（design.md §7）：13px · 最小高 34px · 左右 10px。 */
    sm: 'h-11 sm:h-[var(--control-height-lg)]',
    md: 'h-11 sm:h-[var(--control-height-lg)] text-body',
  },
  invalid: 'border-status-danger focus:border-status-danger focus-visible:ring-status-danger/40',
} as const;

export const UI_BADGE = {
  base: 'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-meta font-semibold',
  tone: {
    neutral: 'border-line bg-surface-muted text-ink-secondary',
    accent: 'border-accent/40 bg-accent-soft text-accent',
    muted: 'border-line bg-surface-muted/60 text-ink-muted',
    success: 'border-status-success/40 bg-status-success/10 text-status-success',
    warning: 'border-status-warning/40 bg-status-warning/10 text-status-warning',
    danger: 'border-status-danger/40 bg-status-danger/10 text-status-danger',
    info: 'border-status-info/40 bg-status-info/10 text-status-info',
  },
} as const;

export const UI_TOOLTIP = {
  content:
    'sg-popover z-[70] max-w-[260px] rounded-md border border-line bg-surface px-2 py-1 text-meta text-ink-secondary shadow-[var(--sg-shadow-popover)]',
  arrow: 'fill-[var(--sg-surface)]',
} as const;

export const UI_DIALOG = {
  overlay: 'fixed inset-0 z-50 bg-black/40',
  content:
    'fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-xl border border-line bg-surface shadow-[var(--sg-shadow-popover)] focus:outline-none',
  header: 'flex shrink-0 items-center justify-between border-b border-line px-4 py-3',
  title: 'text-section font-semibold text-ink',
  body: 'max-h-[70vh] overflow-y-auto px-4 py-3',
} as const;

export const UI_TABS = {
  list: 'inline-flex shrink-0 items-center gap-0.5 rounded-md border border-line bg-surface p-0.5',
  /** Tab（design.md §7 常规按钮 / Tab）：13/500 · 桌面最小高 32px · 左右 10px；手机 44 触控。 */
  trigger: `inline-flex h-11 items-center rounded-sm px-2.5 text-body font-medium transition-colors sm:h-[var(--control-height-md)] ${UI_FOCUS}`,
  triggerActive: 'bg-accent-soft font-medium text-accent',
  triggerIdle: 'text-ink-muted hover:bg-surface-muted hover:text-ink',
} as const;

export const UI_PROGRESS = {
  root: 'block overflow-hidden rounded-full bg-surface-muted',
  indicator: 'block h-full rounded-full bg-accent transition-[width] duration-200',
} as const;

export const UI_TYPOGRAPHY = {
  /** 行标题 / 卡片标题：14/21（design.md title 档）medium。 */
  title: 'text-title font-medium text-ink',
  /** 小节标题：16/24（design.md section 档）medium。 */
  section: 'text-section font-medium text-ink',
  /** 长文阅读：13/22（与正文同 13，行高 1.7），行高由 text-reading 档自带。 */
  reading: 'text-reading text-ink-secondary',
  /** 密度正文（表格 / 看板 / 字段值）：13/22（design.md 正文基准 13/1.7）。 */
  dense: 'text-body text-ink-secondary',
  /** 辅助元信息（Metadata / Count / Helper）：11/16。 */
  meta: 'text-meta text-ink-muted',
  /** 表头 / 次级说明 / 筛选标签 / 错误警告：12/17。 */
  label: 'text-label text-ink-muted',
} as const;
