/**
 * design.md v3.0 §22.14 DragHandle（Item 133 · 阶段 1 共享层）。
 *
 * 全站唯一拖拽手柄实现：`GripVertical` 14px 图标、`ink-muted` → hover `ink`，
 * 命中区 24×24（桌面）/ 40×40（触控，CSS `@media (hover: none)`）。
 * DataView（§24.7）与 DetailPanelFieldList（§23.6）必须共用本组件，禁止自造手柄图标 / 热区。
 */
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { GripVertical } from 'lucide-react';

export interface DragHandleProps {
  /** 被拖项名称（用于 aria-label「拖拽移动 <名称>」与措辞播报）。 */
  label: string;
  /** 视觉恒 14；`sm` / `md` 仅语义尺寸（命中区均由 token 决定 24 / 触控 40）。 */
  size?: 'sm' | 'md';
  onPointerDown?: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onKeyDown?: (event: ReactKeyboardEvent<HTMLButtonElement>) => void;
  /** 始终可见（默认跟随行 hover / 键盘聚焦 / 触控设备显隐）。 */
  alwaysVisible?: boolean;
  /** 拖拽中（光标 grabbing + 高亮）。 */
  dragging?: boolean;
  disabled?: boolean;
  className?: string;
  /** 覆盖 aria-label（默认 `拖拽移动 ${label}`）。 */
  ariaLabel?: string;
  dataAttributes?: Record<string, string | undefined>;
}

export function DragHandle({
  label,
  size = 'sm',
  onPointerDown,
  onKeyDown,
  alwaysVisible = false,
  dragging = false,
  disabled = false,
  className = '',
  ariaLabel,
  dataAttributes,
}: DragHandleProps) {
  const aria = ariaLabel ?? `拖拽移动 ${label}`;
  return (
    <button
      type="button"
      {...dataAttributes}
      data-drag-handle="true"
      data-drag-handle-size={size}
      data-always-visible={alwaysVisible ? 'true' : undefined}
      data-dragging={dragging ? 'true' : undefined}
      aria-label={aria}
      aria-roledescription="拖拽手柄"
      title={`${aria}（按 Space 拿起，方向键移动，Enter 放下，Esc 取消）`}
      disabled={disabled}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      className={`sg-drag-handle ${className}`.trim()}
    >
      <GripVertical
        className="pointer-events-none h-[var(--sg-drag-handle-size)] w-[var(--sg-drag-handle-size)] shrink-0"
        strokeWidth={2}
        aria-hidden="true"
      />
    </button>
  );
}
