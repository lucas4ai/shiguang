/**
 * design.md v3.0 §22.14 DropIndicator（Item 133 · 阶段 1 共享层）。
 *
 * 实时落位指示：横 / 竖插入线 2px `--sg-drop-indicator-color`（accent-solid），
 * 两端 4px 圆点；`targetBorder` 时渲染目标容器高亮（surface-3 底 + accent 50% 边）。
 * 位置随指针每帧更新（调用方传入相对定位父容器的 px 坐标 / 跨距长度）。
 */
import type { CSSProperties } from 'react';

export interface DropIndicatorProps {
  /** 插入线方向：`y` = 横线（行间），`x` = 竖线（列间）。 */
  axis: 'x' | 'y';
  /** 相对定位父容器的坐标 px（y 轴传 top / x 轴传 left）。 */
  position: number;
  /** 跨距长度（px）：y 轴为线宽，x 轴为线高；缺省 100%。 */
  span?: number | string;
  /** 跨列目标容器高亮（覆盖目标容器 rect，不再渲染插入线）。 */
  targetBorder?: boolean;
  className?: string;
  dataAttributes?: Record<string, string | undefined>;
}

export function DropIndicator({
  axis,
  position,
  span,
  targetBorder = false,
  className = '',
  dataAttributes,
}: DropIndicatorProps) {
  if (targetBorder) {
    return (
      <div
        {...dataAttributes}
        data-drop-target="true"
        aria-hidden="true"
        className={`sg-drop-indicator sg-drop-indicator--target ${className}`.trim()}
      />
    );
  }
  const style: CSSProperties =
    axis === 'y'
      ? { top: `${position}px`, width: span === undefined ? '100%' : typeof span === 'number' ? `${span}px` : span }
      : { left: `${position}px`, height: span === undefined ? '100%' : typeof span === 'number' ? `${span}px` : span };
  return (
    <div
      {...dataAttributes}
      data-drop-indicator={axis}
      data-drop-axis={axis}
      aria-hidden="true"
      className={`sg-drop-indicator sg-drop-indicator--${axis} ${className}`.trim()}
      style={style}
    />
  );
}
