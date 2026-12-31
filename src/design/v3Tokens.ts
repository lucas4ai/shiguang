/**
 * design.md v3.0 §30 新增 token 的 TS 镜像（Item 133 · 阶段 1 共享层落库）。
 *
 * 单一数值来源：`src/index.css`（`:root`）⇄ 本文件；同源断言见 `src/utils/uiV3Tokens.test.ts`。
 * 只登记 §30 新增 / 复核后的 token 值；既有 token 仍由 `designTokens.ts` / `dataView.ts` / `uiKit.ts`
 * / `src/utils/typography.ts` 镜像。本文件为纯常量，无 React / DOM 依赖。
 */

/** §30.1 / §21.1：严格 6 档字阶（11 / 12 / 14 / 16 / 18 / 20）。 */
export const V3_FONT_SIZES = {
  tag: 11,
  meta: 12,
  body: 14,
  title: 16,
  display: 18,
  hero: 20,
} as const;

/** §30.2：间距步进 4/8/12/16/20/24/32 + 半档 6（仅登记处）。 */
export const V3_SPACING = {
  /** `--sg-space-1..8`：v3.0 纠正 5/6/8 = 20/24/32（原 24/24/24）。 */
  scale: { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32 },
  /** `--sg-space-1-5`：6px 半档（日历格内边距 / 字段行 gap / 卡片内小间隙）。 */
  half: 6,
  layout: { xxl: 48, section: 96 },
} as const;

/** §30.2：推荐字 chip（`--chip-height` 24，热区 40）。 */
export const V3_CHIP = {
  height: 24,
  hotzone: 40,
  gap: 6,
  fontSize: 12,
  fontWeight: 500,
  maxDesktop: 3,
} as const;

/** §30.4：右侧栏（DetailPanel）token。 */
export const V3_DETAIL_PANEL = {
  defaultWidth: 400,
  minWidth: 320,
  maxWidth: 640,
  panelPad: { desktop: 16, mobile: 12 },
  panelGap: { desktop: 24, mobile: 12 },
  labelWidth: { desktop: 76, mobile: 68 },
  rowMinHeight: { desktop: 32, mobile: 40 },
  textareaHeight: 108,
  twoColMinWidth: 520,
  drawerOverlayMax: 1279,
  topbarHeight: 44,
  fieldOrderKey: 'shiguang_field_order_v1',
  widthStorageKey: 'shiguang_detail_panel_width',
} as const;

/** §30.5：拖拽（DragHandle / DropIndicator / useDataViewDrag 四类拖拽共用）。 */
export const V3_DRAG = {
  handleSize: 14,
  handleHit: 24,
  handleHitTouch: 40,
  indicatorWidth: 2,
  indicatorDots: 4,
  sourceOpacity: 0.38,
  threshold: 6,
  longPressMs: 220,
  touchTolerance: 8,
  clickGuardMs: 60,
  autoscrollZone: 40,
  autoscrollMaxStep: 12,
  /** 统一手柄图标（全站唯一）。 */
  icon: 'GripVertical',
  ariaRoleDescription: '拖拽手柄',
} as const;

/** §30.6：视图（DataView 工具行 / 标签条 / 列表 / 表格终值；阶段 2 消费）。 */
export const V3_VIEW = {
  toolbarHeight: 40,
  toolbarControlHeight: 28,
  searchHeight: 32,
  tabHeight: 36,
  tabHotzone: 40,
  tabMaxWidth: 160,
  panelWidth: 300,
  table: { headerHeight: 34, rowHeight: 36, compactRowHeight: 32, cellX: 12, cellY: 6 },
  groupRowHeight: 32,
  board: { columnMinWidth: 280, columnMaxWidth: 320, gap: 12, headerHeight: 32, cardPadding: 12, pageSize: 60 },
  galleryPadding: 12,
  listRowHeight: 40,
  listRowMetaHeight: 56,
  listRowCompactHeight: 32,
  listRowCompactMetaHeight: 48,
  timelineItemHeight: 44,
  columnWidthMin: 56,
  columnWidthMax: 480,
} as const;

/** §30.7：左侧栏 / 日历 / 移动端。 */
export const V3_SIDEBAR = {
  railWidth: 64,
  width: 216,
  minWidth: 180,
  maxWidth: 340,
  itemHeight: 44,
  subItemHeight: 32,
  sectionRowHeight: 28,
  headerHeight: 56,
  flyoutWidth: 180,
  itemGap: 4,
  coverBackground: 'var(--sg-surface-1)',
} as const;

export const V3_CALENDAR = {
  stageMaxWidth: 1120,
  rowHeight: 124,
  cellPad: 6,
  cellPadCompact: 4,
  selectedCircle: 28,
  selectedCircleMobile: 20,
  panelSlotGap: 12,
  panelTransitionMs: 180,
} as const;

export const V3_MOBILE = {
  tabbarHeightRem: 2.5625,
  fabSize: 56,
  fabInset: 16,
  switch: { trackWidth: 44, trackHeight: 26, knob: 22, rowHeight: 44 },
  settingsBtnMinHeight: { desktop: 28, mobile: 40 },
  inputFontSize: { desktop: 14, mobile: 16 },
  touchMin: 40,
} as const;

/** §29.2 / §30.8：焦点环唯一形态。 */
export const V3_FOCUS = {
  width: 2,
  offset: 1,
  accentOpacity: 0.5,
  color: 'var(--sg-focus-ring)',
  shadow: 'var(--sg-shadow-focus)',
} as const;

/** §30.3 表格终值（表头 34 / 行 36 / 左右 12 / 上下 6）复核。 */
export const V3_TABLE = V3_VIEW.table;

export const V3_TOKENS = {
  fontSizes: V3_FONT_SIZES,
  spacing: V3_SPACING,
  chip: V3_CHIP,
  detailPanel: V3_DETAIL_PANEL,
  drag: V3_DRAG,
  view: V3_VIEW,
  sidebar: V3_SIDEBAR,
  calendar: V3_CALENDAR,
  mobile: V3_MOBILE,
  focus: V3_FOCUS,
  table: V3_TABLE,
} as const;

export type V3DragTokens = typeof V3_DRAG;
export type V3DetailPanelTokens = typeof V3_DETAIL_PANEL;
