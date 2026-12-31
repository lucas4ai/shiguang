/**
 * Shared design tokens for the six-object UI refactor.
 *
 * Everything here is layered on top of the existing `--sg-*` CSS variables in
 * `src/index.css`, `TYPE_SCALE` in `src/utils/typography.ts` and the
 * 340ms expo-out motion language. No new runtime dependencies.
 *
 * 规范权威：`docs/design/design.md`（Owner v1.1 · Item 117 落库）。
 */
import {
  TYPE_SCALE,
  DESIGN_FONT_STACK,
  DESIGN_FONT_MONO_STACK,
  DESIGN_FONT_SIZES,
  DESIGN_FONT_WEIGHTS,
  DESIGN_LINE_HEIGHTS,
  DESIGN_LINE_HEIGHT_EXCEPTIONS,
  DESIGN_SPACING,
  DESIGN_SPACING_LAYOUT,
  DESIGN_RADII,
  DESIGN_RADII_EXT,
  DESIGN_SURFACE_LADDER,
  DESIGN_HAIRLINES,
  DESIGN_LINEAR_PALETTE,
  DESIGN_FOCUS_RING,
  DESIGN_CONTROL_HEIGHTS,
  DESIGN_TABLE_METRICS,
} from '../utils/typography';

/**
 * design.md v2.0 primitive token 同源镜像（与 `src/utils/typography.ts` / `src/index.css :root` 三向一致）。
 */
export const DESIGN_PRIMITIVES = {
  fontStack: DESIGN_FONT_STACK,
  fontMonoStack: DESIGN_FONT_MONO_STACK,
  fontSizes: DESIGN_FONT_SIZES,
  fontWeights: DESIGN_FONT_WEIGHTS,
  /** design.md v3.0 §21.1.1 行高唯一映射（字号 → 默认行高 px）+ 例外登记表。 */
  lineHeights: DESIGN_LINE_HEIGHTS,
  lineHeightExceptions: DESIGN_LINE_HEIGHT_EXCEPTIONS,
  spacing: DESIGN_SPACING,
  spacingLayout: DESIGN_SPACING_LAYOUT,
  radii: DESIGN_RADII,
  radiiExt: DESIGN_RADII_EXT,
  controlHeights: DESIGN_CONTROL_HEIGHTS,
  table: DESIGN_TABLE_METRICS,
  palette: DESIGN_LINEAR_PALETTE,
} as const;

/**
 * design.md v2.1 §9 四层表面阶梯 + hairline 三级（Item 123：Linear 调色板）。
 * canvas → surface-1（卡片）→ surface-2（抬升 / 悬停卡）→ surface-3（悬停填充 / sub-nav / 深色菜单）→ surface-4（嵌套下沉面）。
 * 深色 = Linear 原值（#010102 → #0f1011..#191a1b）；浅色 = Linear inverse 体系派生（白画布 + 灰面抬升）。
 */
export const SURFACE_LADDER = {
  canvas: 'var(--sg-canvas)',
  surface1: 'var(--sg-surface-1)',
  surface2: 'var(--sg-surface-2)',
  surface3: 'var(--sg-surface-3)',
  surface4: 'var(--sg-surface-4)',
  menu: 'var(--sg-surface-menu)',
  levels: DESIGN_SURFACE_LADDER,
} as const;

/** design.md v2.0 §9.2 hairline 三级：hairline（常规）/ hairline-strong（强调 / 输入聚焦边）/ hairline-tertiary（嵌套表面）。 */
export const HAIRLINE = {
  hairline: 'var(--sg-hairline)',
  strong: 'var(--sg-hairline-strong)',
  tertiary: 'var(--sg-hairline-tertiary)',
  levels: DESIGN_HAIRLINES,
} as const;

/** design.md v2.0 §9.3 焦点环：2px accent 50%（输入 / 按钮 / 可聚焦卡片统一）。 */
export const FOCUS_RING = {
  color: 'var(--sg-focus-ring)',
  width: 'var(--sg-focus-ring-width)',
  offset: 'var(--sg-focus-ring-offset)',
  shadow: 'var(--sg-shadow-focus)',
  spec: DESIGN_FOCUS_RING,
  /** 需要 box-shadow 形态（贴合圆角）时使用；outline 形态见 .sg-focus-ring。 */
  boxClass: 'sg-focus-ring-box',
} as const;

/**
 * 全站字阶别名（docs/design/design.md v3.0 §21 · Item 133 校准；数值唯一来源：`src/index.css @theme --text-*`）。
 * 严格 6 档：11 / 12 / 14 / 16 / 18 / 20；正文基准 14/24（1.7）；
 * meta 12/17 · label 12/17 · body/ui/reading 14/24 · title/brand/strong/section 16/24 ·
 * display 18/24 · hero 20/28；tag 胶囊 / 数字徽标 / 头像首字并入 11（原 10 / 9 装饰档已删除）。
 * Item 150（§21.1.1 行高唯一映射）：行高取值只允许 `DESIGN_LINE_HEIGHTS` 默认值 + 例外登记表
 * `DESIGN_LINE_HEIGHT_EXCEPTIONS`（日历家族 / Markdown 家族 / `.sg-tag__mark`）；tag = 11/14；
 * kbd 走 12/17（已无 `.sg-kbd` 死样式）；表头 12/17（不再写 1.4 近似值）；
 * 全站含手机同一套阶梯（唯一例外：手机输入控件 16/24 防 iOS 缩放；禁止断点覆盖字号/行高）。
 */
export const DESIGN_TYPE_SCALE = {
  ...TYPE_SCALE,
  /** Detail headline: 18/24 semibold（原 display 档，现为内容页 / 详情主标题档）。 */
  detailTitle: 'text-display font-semibold tracking-normal',
  /** Page title: 20/28（hero 档，列表 / 后台大页主标题）。 */
  pageTitle: 'text-hero font-semibold tracking-normal',
  /** Section / group label inside a page: 16/24 semibold（§21.3.1 区块 / 弹层 / 侧栏标题 16/600）。 */
  sectionTitle: 'text-section font-semibold text-ink',
  /** Dense default copy (table cells / rows): 14/24 · 1.7（design.md v3.0 §21）。 */
  body: 'text-body text-ink-secondary',
  /** Long-form reading copy (note / clip / idea body): 14/24（与 body 同档）。 */
  reading: 'text-reading text-ink-secondary',
  /** Metadata / time / count / helper: 12/17。 */
  meta: 'text-meta text-ink-muted',
  /** Table header / description / error·warning / breadcrumb / filter label / code: 12/17。 */
  label: 'text-label text-ink-muted',
  /** Inline chip / tag text: 12/17（chip 走 meta 档；标签胶囊 `.sg-tag` 走 --text-tag 11/14/500）。 */
  chip: 'text-meta',
  /** Status dot label: 12/17 medium。 */
  status: 'text-meta font-medium',
  /** AI / 多模态输入区正文（design.md v3.0 §21.3）：14/24（手机输入平台例外 16/24 由 CSS 断点白名单兜底）。 */
  composerInput: 'text-body',
  /** Bottom scope composer submit button: 12/17。 */
  composerButton: 'text-label',
  /** Empty state headline: 14/24 medium（design.md §5 Empty State，标题保留半档字重）。 */
  emptyTitle: 'text-body font-medium text-ink',
  /** Empty state supporting copy: 14/24 muted（§5 Empty State）。 */
  emptyDesc: 'text-body text-ink-muted',
} as const;

/**
 * 间距 token 表（design.md §7 4px 基准步进 4 / 8 / 12 / 16 / 20 / 24 / 32；详见 docs/object-ui-contract.md §11）：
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
  8: '32px',
} as const;

/** 对象页布局/控件间距权威 token（ObjectPageShell / ListTools / ObjectTable / 工具栏共用）。 */
export const OBJECT_SPACING = {
  /** 顶栏与内容、内容区块之间：8 / 12px（token --sg-section-gap）。 */
  sectionGap: 'sg-section-stack',
  /** R18 紧凑工具条/筛选条间距：4 / 6px（对齐 --sg-space-1 / --sg-space-1-5）。 */
  compactGap: 'gap-1 sm:gap-1.5',
  /** 页面容器左右/上下留白（App 对象窗外壳 + ObjectPageShell 约定；PC 收紧 24→16）。 */
  pagePaddingX: 'px-3 sm:px-6 lg:px-8',
  pagePaddingY: 'py-3 sm:py-4',
  /** 页头两端与 actions 内部间距：4 / 6px（R18 再紧凑一档，对齐统一间距 token）。 */
  headerGap: 'gap-1 sm:gap-1.5',
  actionGap: 'gap-1 sm:gap-1.5',
  /** 工具条/页签条内部 gap：2 / 4px。 */
  toolbarItemGap: 'gap-0.5',
  /** 行内 chip / 图标文字间距：4px。 */
  chipGap: 'gap-1',
  /** 卡片网格间距：8 / 12px。 */
  cardGridGap: 'gap-2 sm:gap-3',
  /** 卡片内边距：--sg-card-pad（PC 12px / 手机 10px）。 */
  cardPadding: 'sg-card-pad',
  /** 弹层 / 右侧折叠面板（ListTools / FilterSelect）：6px padding / 6px gap。 */
  popoverPadding: 'p-1.5',
  popoverGap: 'gap-1.5',
  /** 表格单元格（Item 123 终版）：左右 12 / 垂直 6（design.md §4：表头高 34 / 左右 12 / 行高 36）。 */
  tableCellX: 'px-[var(--table-header-px)]',
  tableCellY: 'py-[6px]',
  tableHeadY: 'h-[var(--table-header-height)]',
  tableRowY: 'h-[var(--table-row-height)]',
  tableRadius: 'rounded-lg',
} as const;

/**
 * design.md §4 表格排版语义（Item 119 / Item 123 / v3.0 §4 终值 · Item 150 行高校准）：
 * 表头 12/600/**17**（§21.1.1 唯一行高）左右 12 高 34 · 行高 36 · 主信息 14/500 · 普通字段 14/400 ·
 * 日期/计数/数值/重复规则 14/400 tabular-nums · 徽标 12/500 · 标签 11/14/500 胶囊 · 行内操作 12/500。
 * 表格单元格字号/字重/行高只由本表 + `columnCellToneOf` 决定，
 * 列 render 不再自写 `text-title` / `text-strong` / `leading-*` 覆盖。
 */
export const TABLE_TEXT = {
  header: 'text-label font-semibold tracking-normal text-ink-muted',
  primary: 'text-body font-medium text-ink',
  body: 'text-body text-ink-secondary',
  /* Item 123：表格内数字（日期/计数/进度/重复规则）统一 14/400 tabular-nums（原 12） */
  meta: 'text-body tabular-nums text-ink-secondary',
  tag: 'text-meta font-medium',
  action: 'text-label font-medium',
  empty: 'text-body text-ink-muted',
} as const;

/**
 * design.md §7 控件高度档（唯一来源 = `src/index.css :root --control-height-sm/md/lg`）：
 * 小按钮 28 / 常规按钮·Tab 32 / 主操作按钮·单行 Input 34；手机保留 44 触控热区。
 */
export const CONTROL_HEIGHTS = {
  sm: 'h-11 sm:h-[var(--control-height-sm)]',
  md: 'h-11 sm:h-[var(--control-height-md)]',
  lg: 'h-11 sm:h-[var(--control-height-lg)]',
} as const;

/**
 * 统一控件 token（R5 / Item 119 / design.md §7）：视图切换 / 筛选触发 / 下拉 / 搜索 / 新建按钮
 * 同一套尺寸与描边。
 * 桌面常规档 32px（`--control-height-md`）；手机 44px 触控热区不缩小。
 * 字号 14/500（常规按钮 / Tab 档，v3.0 §21）。
 */
export const CONTROL_TOKENS = {
  height: CONTROL_HEIGHTS.md,
  square: 'h-11 w-11 sm:h-[var(--control-height-md)] sm:w-[var(--control-height-md)]',
  text: 'text-body font-medium',
  radius: 'rounded-md',
  border: 'border border-line',
  paddingX: 'px-2.5',
  gap: 'gap-1.5',
  iconGap: 'gap-1.5',
  trigger:
    'inline-flex h-11 sm:h-[var(--control-height-md)] shrink-0 items-center justify-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-body font-medium text-ink-secondary transition-colors hover:border-line-strong hover:bg-surface-muted hover:text-ink active:border-line-strong active:bg-surface-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-40',
  field:
    'h-11 sm:h-[var(--control-height-lg)] w-full min-w-0 rounded-md border border-line bg-surface-1 px-2.5 text-body text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-50',
  popover:
    'sg-popover p-1.5',
  option:
    'flex h-11 sm:h-[var(--control-height-md)] w-full items-center justify-between gap-1.5 rounded-md px-2.5 text-left text-body transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50',
} as const;

/**
 * 密度 token（PC / 手机两档，紧凑但不拥挤）：
 * - chrome 行高：手机 44 / 桌面 28（与视图切换/筛选/新建统一）；
 * - 卡片/列表行 padding：手机 px-3 py-2.5 / 桌面 px-4 py-3；
 * - 区块间距：手机 8px / 桌面 12px；
 * - 按钮三档：主按钮 / 次按钮 / 图标按钮（手机视觉 44 或热区 44，桌面 28）。
 */
export const DENSITY = {
  /** chrome 行高：手机 44px / 桌面 32px（ViewSwitcher / 工具条 / 筛选统一）。 */
  controlHeight: CONTROL_TOKENS.height,
  /** 紧凑 chrome（页头内视图切换）：手机 44 / 桌面 32。 */
  inlineControlHeight: CONTROL_TOKENS.height,
  /** 区块 / 列表根间距：手机 8px / 桌面 12px。 */
  sectionGap: OBJECT_SPACING.sectionGap,
  /** 列表行 / 卡片 padding（统一两档：12/8px，PC 收紧 3→2.5）。 */
  rowPadding: 'px-3 py-2',
  cardPadding: OBJECT_SPACING.cardPadding,
  /** EmptyState padding：统一 px-4 py-6（PC 收紧 40→24）。 */
  empty: 'px-4 py-6',
  button: {
    /** 页头主按钮（主操作按钮 14/500 · 桌面 34px `--control-height-lg`；手机 CSS 收敛为 44×44 图标 CTA）。 */
    primary:
      'sg-page-cta inline-flex h-11 sm:h-[var(--control-height-lg)] shrink-0 items-center justify-center gap-1.5 rounded-md bg-accent-solid px-3 text-body font-medium text-white hover:bg-accent-hover active:bg-accent-pressed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50',
    /** 次按钮（描边 · 常规按钮 14/500 · 桌面 32px）：手机 44 / 桌面 32。 */
    secondary:
      'inline-flex h-11 sm:h-[var(--control-height-md)] items-center justify-center gap-1.5 rounded-md border border-line bg-surface px-3 text-body font-medium text-ink-secondary hover:border-line-strong hover:bg-surface-muted hover:text-ink active:border-line-strong active:bg-surface-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50',
    /** 图标按钮（可交互热区 ≥32×32）：手机 44×44 / 桌面 32×32。 */
    icon:
      'inline-flex h-11 w-11 sm:h-[var(--control-height-md)] sm:w-[var(--control-height-md)] items-center justify-center rounded-md text-ink-muted hover:bg-surface-muted hover:text-ink active:bg-surface-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50',
  },
} as const;

/**
 * 全站统一尺寸规范（docs/design/design.md v1.1 · Item 117；唯一来源，与 `src/index.css` :root token
 * 一一对应；全站含手机同一套字号阶梯 —— 手机只保留**输入控件 16/24** 平台例外与既有触控热区降档；
 * Item 150：行高唯一映射见 `DESIGN_LINE_HEIGHTS` / `DESIGN_LINE_HEIGHT_EXCEPTIONS`（§21.1.1），
 * 禁止 `@media` / `@container` 覆盖字号或行高（唯一例外 = 手机输入控件 16/24）。
 */
export const UNIFIED_SIZE_TOKENS = {
  fontStack: DESIGN_FONT_STACK,
  fontMonoStack: DESIGN_FONT_MONO_STACK,
  fontWeights: { ...DESIGN_FONT_WEIGHTS, bold: 700 },
  /** design.md §7 间距步进：4 / 8 / 12 / 16 / 20 / 24 / 32 */
  spacingScale: [...DESIGN_SPACING],
  /** R17-C 语义间距 + v3.0 半档 / 大档（4 / 6 / 8 / 12 / 16 / 20 / 24 / 32）*/
  spacing: [4, 6, 8, 12, 16, 20, 24, 32],
  /** design.md §7 圆角：sm 6 / md 8 / lg 12 / xl 16 / pill 999 */
  radii: { ...DESIGN_RADII, control: 8, card: 12, popover: 16 },
  /** design.md v2.0 §7 圆角扩展（xs 4 / xxl 24 / full 9999） */
  radiiExt: { ...DESIGN_RADII_EXT },
  /** design.md §7 控件高度 28 / 32 / 34 + 触控最小 40 */
  controlHeights: { ...DESIGN_CONTROL_HEIGHTS, touchMin: 40 },
  /** design.md §4 表格（Item 123 终版）：表头 34 / 左右 12 / 行高 36 / 单元格垂直 6 */
  table: { ...DESIGN_TABLE_METRICS },
  /* Item 133（design.md v3.0 §21）：严格 6 档 11 / 12 / 14 / 16 / 18 / 20；
     正文 14 基准，tag 胶囊 / 数字徽标 / 头像首字并入 11（原 10 / 9 装饰档已删除）。 */
  typography: {
    tag: { desktop: [11, 14], mobile: [11, 14] },
    meta: { desktop: [12, 17], mobile: [12, 17] },
    label: { desktop: [12, 17], mobile: [12, 17] },
    body: { desktop: [14, 24], mobile: [14, 24] },
    ui: { desktop: [14, 24], mobile: [14, 24] },
    reading: { desktop: [14, 24], mobile: [14, 24] },
    title: { desktop: [16, 24], mobile: [16, 24] },
    brand: { desktop: [16, 24], mobile: [16, 24] },
    strong: { desktop: [16, 24], mobile: [16, 24] },
    section: { desktop: [16, 24], mobile: [16, 24] },
    display: { desktop: [18, 24], mobile: [18, 24] },
    hero: { desktop: [20, 28], mobile: [20, 28] },
  },
  /** §21.1.1 行高唯一映射（字号 → 默认行高 px）+ 例外登记表。 */
  lineHeights: DESIGN_LINE_HEIGHTS,
  lineHeightExceptions: DESIGN_LINE_HEIGHT_EXCEPTIONS,
  control: {
    desktop: { regular: 32, compact: 28, touchMin: 40 },
    mobile: { regular: 36, compact: 32, touchMin: 40 },
  },
  icons: {
    desktop: { xs: 12, sm: 14, md: 16, lg: 20 },
    mobile: { xs: 12, sm: 12, md: 14, lg: 18 },
  },
  cardPadding: { desktop: 12, mobile: 10 },
  sectionGap: { desktop: 12, mobile: 8 },
  listRowHeight: { desktop: 44, mobile: 44 },
} as const;

export const SPACING = {
  xs: 'gap-1',
  sm: 'gap-2',
  md: 'gap-3',
  lg: 'gap-4',
  xl: 'gap-5',
  pageX: 'px-3 sm:px-6 lg:px-8',
  pageY: 'py-6',
  /** Bottom padding used by list/detail panes so the sticky ScopeComposer never covers the last row. */
  paneBottom: 'pb-28',
  /** Sticky bottom offset for the scope composer. */
  composerBottom: 'bottom-3',
} as const;

export const RADIUS = {
  /** design.md v2.0 §7 圆角：小格 xs 4 / sm 6 / md 8 / lg 12 / xl 16 / xxl 24 / pill 999 / full 9999。 */
  cell: 'rounded-xs',
  control: 'rounded-md',
  card: 'rounded-lg',
  panel: 'rounded-xl',
  composer: 'rounded-2xl',
  /** 胶囊（状态点 / 搜索框 / 分段控件选中态）。 */
  pill: 'rounded-full',
} as const;

/** 圆角数值源（xs 4 / 6 / 8 / 12 / 16 / xxl 24 / 999 / full 9999）。 */
export const DESIGN_RADIUS = { cell: 4, sm: 6, control: 8, card: 12, popover: 16, input: 16, sheet: 16, xxl: 24, full: 9999 } as const;

export const BORDER = {
  hairline: 'border border-line',
  strong: 'border border-line-strong',
  tertiary: 'border border-hairline-tertiary',
  /** design.md v2.0 §9.3 焦点环：2px accent 50%。（Item 122：40% → 50%） */
  focusRing: 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50',
  divider: 'divide-y divide-line',
} as const;

/**
 * Semantic color roles. Surface/ink/accent roles resolve to the existing
 * `--sg-*` variables; status roles resolve to `--sg-status-*` (added in
 * `src/index.css`) so light/dark themes stay synchronized automatically.
 * 调色板数值源自 design.md v1.1 §8（AA 安全校准见 `src/index.css :root` 注释）。
 */
export const COLOR_SEMANTICS = {
  canvas: 'var(--sg-canvas)',
  surface: 'var(--sg-surface)',
  surfaceRaised: 'var(--sg-surface-raised)',
  surfaceMuted: 'var(--sg-surface-muted)',
  /** design.md v2.0 §9 四层表面阶梯 */
  surface1: 'var(--sg-surface-1)',
  surface2: 'var(--sg-surface-2)',
  surface3: 'var(--sg-surface-3)',
  surface4: 'var(--sg-surface-4)',
  surfaceMenu: 'var(--sg-surface-menu)',
  line: 'var(--sg-line)',
  lineStrong: 'var(--sg-line-strong)',
  lineTertiary: 'var(--sg-line-tertiary)',
  /** hairline 三级 */
  hairline: 'var(--sg-hairline)',
  hairlineStrong: 'var(--sg-hairline-strong)',
  hairlineTertiary: 'var(--sg-hairline-tertiary)',
  ink: 'var(--sg-ink)',
  inkSecondary: 'var(--sg-ink-secondary)',
  inkMuted: 'var(--sg-ink-muted)',
  inkSubtle: 'var(--sg-ink-subtle)',
  accent: 'var(--sg-accent)',
  accentHover: 'var(--sg-accent-hover)',
  accentPressed: 'var(--sg-accent-pressed)',
  accentSoft: 'var(--sg-accent-soft)',
  focusRing: 'var(--sg-focus-ring)',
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

/** Motion（R9 Apple HIG）：高频视图切换零动效；仅保留用户触发的折叠反馈。 */
export const MOTION = {
  easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
  durationMs: 220,
  /** 对象视图切换不做入场动画（零闪烁，HIG Motion）。 */
  viewEnterClass: '',
  /** Class applied to collapsible SectionGroup bodies. */
  collapseClass: 'sg-section-collapse',
} as const;

export const DESIGN_TOKENS = {
  type: DESIGN_TYPE_SCALE,
  spacing: SPACING,
  radius: RADIUS,
  border: BORDER,
  color: COLOR_SEMANTICS,
  surface: SURFACE_LADDER,
  hairline: HAIRLINE,
  focusRing: FOCUS_RING,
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
