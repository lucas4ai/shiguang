/**
 * Item 109：右侧详情侧边栏宽度模型（纯函数 + localStorage 持久化，无 React / DOM 依赖）。
 *
 * - 默认宽度从 480px 收窄到 400px（PC 窄一档，主视图让位更少、字段依然可读）；
 * - 左缘拖拽 / 键盘 ←→ 调整宽度，范围 320–640px（拖拽起点是左缘：指针左移 = 变宽）；
 * - 宽度写 localStorage `shiguang_detail_panel_width`，双击手柄恢复默认；
 * - design.md v3.0 §23.5：两列阈值 520px（原 460）；默认 400 恒单列 label 左置（不再切 stack），
 *   拖宽到 ≥520px 出现两列（仍 label 左置，见 `isDetailPanelTwoColumn`）；
 *   `isDetailPanelNarrow` 仅表示「非两列态」（状态标记，不驱动行布局）。
 *
 * 数值唯一来源：CSS `--sg-detail-drawer-w` 默认值与 `DETAIL_PANEL_WIDTH.default` 必须一致
 * （`src/utils/uiItem109.test.ts` 双向断言）；交互语汇对齐 item 95 表格列宽手柄。
 */
export const DETAIL_PANEL_WIDTH_STORAGE_KEY = 'shiguang_detail_panel_width';

export const DETAIL_PANEL_WIDTH = {
  /** 默认宽度（px）：PC 抽屉 / 日历侧边栏 / 主内容区让位同源。 */
  default: 400,
  min: 320,
  max: 640,
  /** 键盘 ←/→ 单步（px）；Shift 加速 4 倍。 */
  keyStep: 8,
  keyStepLarge: 32,
  /** 双击判定窗口（ms）：与 ObjectTable 列宽手柄同一口径。 */
  doublePressMs: 400,
  /** 手柄手势后的合成 click 保护窗口（ms）：避免让位式抽屉误把松开的 click 当成「点主视图空白」而关闭。 */
  gestureGuardMs: 300,
  /** 两列并排短字段的最小面板宽度（px，design.md v3.0 §23.5：460 → 520）；低于该值单列。 */
  twoColumnMinWidth: 520,
} as const;

/** 把任意输入夹到合法宽度区间（非数值回落默认）。 */
export function clampDetailPanelWidth(width: unknown): number {
  if (width == null || width === '' || typeof width === 'boolean') return DETAIL_PANEL_WIDTH.default;
  const n = typeof width === 'number' ? width : Number(width);
  if (!Number.isFinite(n)) return DETAIL_PANEL_WIDTH.default;
  return Math.min(DETAIL_PANEL_WIDTH.max, Math.max(DETAIL_PANEL_WIDTH.min, Math.round(n)));
}

/** 解析 localStorage 原始字符串（容忍 `'420'` / `'420px'` / 空值 / 垃圾值）。 */
export function parseDetailPanelWidth(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;
  const n = Number(trimmed.replace(/px$/i, '').trim());
  if (!Number.isFinite(n)) return null;
  return clampDetailPanelWidth(n);
}

type StorageLike = Pick<Storage, 'getItem'> & Partial<Pick<Storage, 'setItem'>>;

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage) return storage;
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    /* 沙箱 / 隐私模式访问 localStorage 会抛错，回落默认宽度 */
  }
  return null;
}

/** 读取持久化宽度；缺省 / 非法值回落默认 400px。 */
export function readDetailPanelWidth(storage?: StorageLike | null): number {
  const store = resolveStorage(storage);
  if (!store) return DETAIL_PANEL_WIDTH.default;
  try {
    return parseDetailPanelWidth(store.getItem(DETAIL_PANEL_WIDTH_STORAGE_KEY)) ?? DETAIL_PANEL_WIDTH.default;
  } catch {
    return DETAIL_PANEL_WIDTH.default;
  }
}

/** 写入持久化宽度（先夹到合法区间）。 */
export function persistDetailPanelWidth(width: number, storage?: StorageLike | null): number {
  const next = clampDetailPanelWidth(width);
  const store = resolveStorage(storage);
  try {
    store?.setItem?.(DETAIL_PANEL_WIDTH_STORAGE_KEY, String(next));
  } catch {
    /* 配额 / 隐私模式：忽略写失败，当前会话仍按内存值生效 */
  }
  return next;
}

/**
 * 左缘拖拽后的新宽度：指针向左（deltaX < 0）= 变宽，向右 = 变窄。
 * `deltaX = 当前 clientX - 按下时 clientX`。
 */
export function resizeDetailPanelWidth(startWidth: number, deltaX: number): number {
  const start = clampDetailPanelWidth(startWidth);
  const delta = Number.isFinite(deltaX) ? deltaX : 0;
  return clampDetailPanelWidth(start - delta);
}

/**
 * 键盘步进：左缘手柄按 ← 把边往左推（变宽）、→ 收窄；Shift 加速。
 */
export function stepDetailPanelWidth(
  width: number,
  key: 'ArrowLeft' | 'ArrowRight' | string,
  large = false
): number {
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return clampDetailPanelWidth(width);
  const step = (large ? DETAIL_PANEL_WIDTH.keyStepLarge : DETAIL_PANEL_WIDTH.keyStep) *
    (key === 'ArrowLeft' ? 1 : -1);
  return clampDetailPanelWidth(clampDetailPanelWidth(width) + step);
}

/** 两列判定（唯一来源，design.md §23.5）：`clamp(width) >= 520`。 */
export function isDetailPanelTwoColumn(width: number): boolean {
  return clampDetailPanelWidth(width) >= DETAIL_PANEL_WIDTH.twoColumnMinWidth;
}

/** 非两列态（< 520px，含默认 400px）：仅作 `data-detail-panel-narrow` 状态标记（不再切 stack）。 */
export function isDetailPanelNarrow(width: number): boolean {
  return !isDetailPanelTwoColumn(width);
}
