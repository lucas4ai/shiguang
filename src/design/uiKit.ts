/**
 * UI Kit 统一 token（docs/design/ui-kit.md）。
 *
 * 所有控件（Button / Input / Badge / Progress / Tooltip / Dialog / Tabs）只从
 * 这里取类名，保证同类型控件在全站尺寸 / 圆角 / 边框 / 字号 / hover / focus /
 * disabled / loading 一致；类名组合既有 designTokens（DENSITY / CONTROL_TOKENS /
 * RADIUS / BORDER / COLOR_SEMANTICS）。
 *
 * 规范权威：`docs/design/design.md` v2.0 §9（表面阶梯 / hairline / 焦点环）+ §10（组件 token）。
 * Item 122 变更：
 * - 焦点环统一 `2px accent 50%`（原 1px / 40%）；
 * - 按钮补 pressed 态（`active:`）：主按钮暗一档 `--sg-accent-pressed`，次 / 幽灵下沉 surface-4；
 * - Tab / pill-toggle 选中态改为 surface-2 抬升 + ink 文字（强调色留给主 CTA / 焦点 / 链接）；
 * - status-badge 几何 pill + `2px 8px` + 12/600（§5 Badge 档；Item 123 由 11 并入 12）。
 *
 * Item 123：正文基准 14px / 内容档收敛 6 档 —— 按钮·Tab·输入 14/500（原 13），徽标 12/600。
 */

/** design.md v2.0 §9.3：焦点环 2px accent 50%。 */
export const UI_FOCUS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50';

export const UI_BUTTON = {
  base: `inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${UI_FOCUS}`,
  variant: {
    /** 主按钮：品牌强调色实心（新建 / 提交）。hover 亮一档 / pressed 暗一档（§10.1）。 */
    primary:
      'bg-accent-solid text-white hover:bg-accent-hover active:bg-accent-pressed',
    /** 次按钮：描边 + surface-1；hover surface-3 + hairline-strong；pressed 下沉 surface-4。 */
    secondary:
      'border border-line bg-surface-1 text-ink-secondary hover:border-line-strong hover:bg-surface-3 hover:text-ink active:border-line-strong active:bg-surface-4',
    /** 幽灵按钮：无边框，hover 浮出底色（卡片内快捷流转）；pressed 下沉 surface-4。 */
    ghost: 'text-ink-muted hover:bg-surface-3 hover:text-ink active:bg-surface-4',
    /** 危险操作：文字走 danger 语义色。 */
    danger: 'text-status-danger hover:bg-status-danger/10 active:bg-status-danger/15',
  },
  size: {
    /** 小按钮（design.md §7）：12/17 · 桌面最小高 28px · 左右 8px；手机 44 触控。 */
    xs: 'h-11 sm:h-[var(--control-height-sm)] px-2 text-label',
    /** 常规按钮（design.md §7）：14/24 · 500 · 桌面最小高 32px · 左右 10px。 */
    sm: 'h-11 sm:h-[var(--control-height-md)] px-2.5 text-body',
    /** 主操作按钮（design.md §7）：14/24 · 500 · 桌面最小高 34px · 左右 12px。 */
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
  /** design.md v2.0 §10.2：背景 surface-1 · 边框 hairline · 左右 12（px-3）· focused 保持表面 + 2px accent 50% 环。 */
  base: `w-full min-w-0 rounded-md border border-line bg-surface-1 px-3 text-body text-ink placeholder:text-ink-muted transition-colors focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-50`,
  size: {
    /** 单行 Input（design.md §7）：14px · 最小高 34px · 左右 12px。 */
    sm: 'h-11 sm:h-[var(--control-height-lg)]',
    md: 'h-11 sm:h-[var(--control-height-lg)] text-body',
  },
  invalid:
    'border-status-danger focus:border-status-danger focus-visible:ring-status-danger/50',
} as const;

export const UI_BADGE = {
  /** design.md §10.4：pill · padding 2px 8px（px-2 py-0.5）· 12/600（§5 Badge 档；Item 123 由 11 并入 12）。 */
  base: 'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-meta font-semibold',
  tone: {
    neutral: 'border-line bg-surface-3 text-ink-secondary',
    accent: 'border-accent/50 bg-accent-soft text-accent',
    muted: 'border-line bg-surface-3/60 text-ink-muted',
    success: 'border-status-success/40 bg-status-success/10 text-status-success',
    warning: 'border-status-warning/40 bg-status-warning/10 text-status-warning',
    danger: 'border-status-danger/40 bg-status-danger/10 text-status-danger',
    info: 'border-status-info/40 bg-status-info/10 text-status-info',
  },
} as const;

/** 卡片 / 面板 / 菜单 / 弹窗的 surface 层级（design.md v2.0 §10.5）。 */
export const UI_SURFACE = {
  /** 应用内默认卡：surface-1 + hairline + lg 12。 */
  card: 'sg-card',
  /** 抬升 / 选中 / 悬停卡：surface-2 + hairline-strong + 顶部高光（深色）。 */
  featured: 'sg-surface-2 rounded-lg',
  /** 菜单 / popover：surface-menu（深 surface-3 / 浅白）+ hairline-strong + 投影。 */
  menu: 'sg-popover',
  /** 弹窗内容面：surface-1 + hairline + xl 16。 */
  dialog: 'border border-line bg-surface-1',
  /** 手机底部 Sheet：surface-1 + 顶部 hairline。 */
  sheet: 'bg-surface-1 border-t border-line',
  /** 嵌套 / 下沉面板：surface-4 + hairline-tertiary。 */
  nested: 'bg-surface-4 border border-hairline-tertiary',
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
  list: 'inline-flex shrink-0 items-center gap-0.5 rounded-md border border-line bg-surface-1 p-0.5',
  /** Tab（design.md §7 常规按钮 / Tab）：13/500 · 桌面最小高 32px · 左右 10px；手机 44 触控。 */
  trigger: `inline-flex h-11 items-center rounded-sm px-2.5 text-body font-medium transition-colors sm:h-[var(--control-height-md)] ${UI_FOCUS}`,
  /** 选中态 = surface-2 表面抬升 + ink 文字（v2.0 §10.3，强调色留给 CTA / 焦点 / 链接）。 */
  triggerActive: 'border border-hairline-strong bg-surface-2 font-medium text-ink',
  triggerIdle: 'text-ink-muted hover:bg-surface-3 hover:text-ink active:bg-surface-4',
} as const;

export const UI_PROGRESS = {
  root: 'block overflow-hidden rounded-full bg-surface-muted',
  indicator: 'block h-full rounded-full bg-accent transition-[width] duration-200',
} as const;

export const UI_TYPOGRAPHY = {
  /** 卡片 / 区块标题：design.md v3.0 §21（text-title 16/24）medium。 */
  title: 'text-title font-medium text-ink',
  /** 小节标题：16/24（design.md v3.0 §21 section 档）medium。 */
  section: 'text-section font-medium text-ink',
  /** 长文阅读：14/24（design.md v3.0 §21，行高由 text-reading 档自带）。 */
  reading: 'text-reading text-ink-secondary',
  /** 密度正文（表格 / 看板 / 字段值）：14/24（design.md v3.0 §21 正文基准 14）。 */
  dense: 'text-body text-ink-secondary',
  /** 辅助元信息（Metadata / Count / Helper）：12/17。 */
  meta: 'text-meta text-ink-muted',
  /** 表头 / 次级说明 / 筛选标签 / 错误警告：12/17。 */
  label: 'text-label text-ink-muted',
} as const;
