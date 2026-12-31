/**
 * Shared typography scale for list pages (待办 / 全部对象 / 各对象类型页).
 *
 * Single source of truth so page headers, group headers, rows and meta text
 * never drift apart into ad-hoc line heights / magic numbers again.
 *
 * 规范权威：`docs/design/design.md`（Owner v1.1 · Item 117）。
 * 字号与行高唯一数值来源为 `src/index.css @theme --text-*`（全站含手机同一套阶梯，
 * 唯一例外：手机输入控件 ≥16px 防 iOS 缩放）；此处只组合语义档位，不覆盖行高
 * （text-display/title/meta 等自带 token 行高）。
 * 下方 `DESIGN_*` 常量是 design.md primitive token 的同源镜像（与 `src/index.css :root`
 * 及 `src/design/designTokens.ts` 三向一致，由 `src/utils/uiItem117.test.ts` 断言）。
 */

/** design.md v1.1 §2.1 字体栈（Owner 落库校准：顺序固定，不再追加 Hiragino / Noto）。 */
export const DESIGN_FONT_STACK =
  'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';

/** design.md v2.0 §2.1 等宽栈（代码 / ID / 路径 / JSON / 快捷键）：并入 Linear 的 ui-monospace / Menlo。 */
export const DESIGN_FONT_MONO_STACK =
  '"SFMono-Regular", ui-monospace, Consolas, "Liberation Mono", Menlo, monospace';

/** design.md v2.1 §3 primitive 字号阶梯（Item 123 · Owner 2026-12-31：正文基准 14px，
 * 内容档收敛为 12 / 14 / 16 / 18 / 20；11 仅 tag 胶囊 / 装饰例外，10 为装饰档；已删除 13 / 15）。 */
export const DESIGN_FONT_SIZES = {
  11: 11,
  12: 12,
  14: 14,
  16: 16,
  18: 18,
  20: 20,
} as const;

/** design.md v1.1 §2.2 字重：400 正文 / 500 强调与控件 / 600 标题与表头（700 仅品牌字标保留）。 */
export const DESIGN_FONT_WEIGHTS = { regular: 400, medium: 500, semibold: 600 } as const;

/** design.md v1.1 §7 间距步进（4px 基准）：4 / 8 / 12 / 16 / 20 / 24 / 32。 */
export const DESIGN_SPACING = [4, 8, 12, 16, 20, 24, 32] as const;

/** design.md v2.0 §7 圆角体系：sm 6 / md 8 / lg 12 / xl 16 / pill 999。 */
export const DESIGN_RADII = { sm: 6, md: 8, lg: 12, xl: 16, pill: 999 } as const;

/** design.md v2.0 §7 圆角扩展档（Linear 并入）：xs 4（控件内小格）· xxl 24（oversized banner，仅落地页）· full 9999。 */
export const DESIGN_RADII_EXT = { xs: 4, xxl: 24, full: 9999 } as const;

/** design.md v2.0 §7 大区块间距（Linear 并入）：48 / 96 仅落地页 / 大区块可选，应用内仍 4..32。 */
export const DESIGN_SPACING_LAYOUT = { xxl: 48, section: 96 } as const;

/** design.md v2.1 §9.1 四层表面阶梯（canvas → surface-1..4）：Item 123 改用 Linear 调色板
 * （深色 Linear 原值；浅色由 Linear inverse 体系派生）。 */
export const DESIGN_SURFACE_LADDER = {
  dark: { canvas: '#010102', surface1: '#0F1011', surface2: '#141516', surface3: '#18191A', surface4: '#191A1B' },
  light: { canvas: '#FFFFFF', surface1: '#F5F6F6', surface2: '#F6F7F7', surface3: '#F0F1F1', surface4: '#E9EAEB' },
} as const;

export const DESIGN_HAIRLINES = {
  dark: { hairline: '#23252A', strong: '#34343A', tertiary: '#3E3E44' },
  light: { hairline: '#E6E6E8', strong: '#D5D6D9', tertiary: '#C4C6CC' },
} as const;

/** design.md v2.1 §8.1 Linear 调色板（Item 123）：深浅双主题主色 / 文字 / 语义色的唯一 TS 镜像。 */
export const DESIGN_LINEAR_PALETTE = {
  dark: {
    canvas: '#010102',
    surface1: '#0F1011',
    surface2: '#141516',
    surface3: '#18191A',
    surface4: '#191A1B',
    hairline: '#23252A',
    hairlineStrong: '#34343A',
    hairlineTertiary: '#3E3E44',
    ink: '#F7F8F8',
    inkSecondary: '#D0D6E0',
    inkMuted: '#8A8F98',
    inkSubtle: '#7A7F88',
    inkTertiary: '#62666D',
    accent: '#6B77E0',
    accentSolid: '#5E6AD2',
    accentHover: '#828FFF',
    accentPressed: '#5E69D1',
    onPrimary: '#FFFFFF',
    success: '#27A644',
    warning: '#F5B944',
    danger: '#F2555A',
    info: '#4EA7FC',
  },
  light: {
    canvas: '#FFFFFF',
    surface1: '#F5F6F6',
    surface2: '#F6F7F7',
    surface3: '#F0F1F1',
    surface4: '#E9EAEB',
    hairline: '#E6E6E8',
    hairlineStrong: '#D5D6D9',
    hairlineTertiary: '#C4C6CC',
    ink: '#0E0E10',
    inkSecondary: '#4B4E57',
    inkMuted: '#63666F',
    inkSubtle: '#6B6F7A',
    inkTertiary: '#9A9DA6',
    accent: '#3F4AB8',
    accentSolid: '#5E6AD2',
    accentHover: '#4C57C4',
    accentPressed: '#3A44A0',
    onPrimary: '#FFFFFF',
    success: '#147D3A',
    warning: '#8F6000',
    danger: '#CF222E',
    info: '#1A6AC0',
  },
} as const;

/** design.md v2.0 §9.3 焦点环：2px accent 50% 不透明度（输入 / 按钮 / 可聚焦卡片统一）。 */
export const DESIGN_FOCUS_RING = { width: 2, offset: 1, accentOpacity: 0.5 } as const;

/** design.md v1.1 §7 控件高度：小按钮 28 / 常规按钮·Tab 32 / 主操作·单行 Input 34。 */
export const DESIGN_CONTROL_HEIGHTS = { sm: 28, md: 32, lg: 34 } as const;

/** design.md §4 表格尺寸（Item 123 终版）：表头高 34 / 左右内边距 12 / 行高 36 / 单元格垂直 6。 */
export const DESIGN_TABLE_METRICS = { headerHeight: 34, headerPx: 12, rowHeight: 36, cellPy: 6 } as const;

/** design.md v2.1 §6 Markdown 渲染阶梯（Item 123 · 6 档收敛）：doc-title 18 → h1 16 → h2 16 → h3 14 → h4 14，正文 14/1.7。 */
export const DESIGN_MARKDOWN_SCALE = {
  docTitle: { size: 18, leading: 1.35, weight: 600, marginBottom: 16 },
  h1: { size: 16, leading: 1.4, weight: 600, margin: '24px 0 10px' },
  h2: { size: 16, leading: 1.45, weight: 600, margin: '20px 0 8px' },
  h3: { size: 14, leading: 1.5, weight: 600, margin: '16px 0 6px' },
  h4: { size: 14, leading: 1.55, weight: 600, margin: '14px 0 4px' },
  body: { size: 14, leading: 1.7, weight: 400, marginBottom: 10 },
  inlineCode: { size: 12, leading: 1.5, weight: 400 },
  preCode: { size: 12, leading: 1.6, weight: 400 },
  caption: { size: 12, leading: 1.5, weight: 400 },
} as const;

export const TYPE_SCALE = {
  /** Page-level h2: 20/28（design.md 列表大页主标题 hero 档），semibold. */
  pageTitle: 'text-hero font-semibold tracking-normal',
  /** Page-level icon next to the h2: 18-20px. */
  pageIcon: 'w-5 h-5',
  /** Page description line: 14/24（body 正文档）secondary ink. */
  pageDesc: 'text-body text-ink-secondary',
  /** Quick-add input line: 14/24（body 正文档 · 输入控件档）. */
  quickAddInput: 'text-body tracking-normal',
  /** Quick-add submit button: 12/17（label 档 · 小按钮 12px）. */
  quickAddButton: 'text-label',
  /** Group / board-column header: 16/24（section 档）medium. */
  groupHeader: 'text-section font-medium tracking-normal text-ink',
  /** Card / row title: 16/24（title 档）medium. */
  cardTitle: 'text-title font-medium tracking-normal',
  /** Row meta (dates / priority / subtask counters): 12/17（meta 档 · tabular-nums）. */
  rowMeta: 'text-meta',
  /** Note / content page main title (doc title): 18/24（display 档）semibold. */
  docTitle: 'text-display font-semibold tracking-normal',
  /** Brand wordmark: 16/24（brand 档 = 16 档别名），唯一保留 700 字重处. */
  brand: 'text-brand font-bold tracking-normal',
  /** Compact row/card padding so density matches across list and board. */
  rowPadding: 'px-3 py-2.5 sm:px-4 sm:py-3',
} as const;
