import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import type { ReactNode } from 'react';
import { UI_TOOLTIP } from '../../design/uiKit';

export const TooltipProvider = TooltipPrimitive.Provider;

export interface TooltipProps {
  /** 提示文案（同时作为 aria 描述注入触发器）。 */
  content: ReactNode;
  children: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  delayMs?: number;
}

/**
 * 统一轻提示 —— 基座 `@radix-ui/react-tooltip`（MIT，~9KB gzip）：
 * hover + 键盘聚焦都可触发、带 aria-describedby、Esc 关闭、自动避让视口。
 * 取代散落的原生 `title`（原生 tooltip 键盘不可达、样式不可控）。
 * 使用处需被 `TooltipProvider`（ui/index 导出，或 App 根部统一提供）包裹。
 */
export function Tooltip({ content, children, side = 'top', align = 'center', delayMs = 260 }: TooltipProps) {
  return (
    <TooltipPrimitive.Root delayDuration={delayMs}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          align={align}
          sideOffset={6}
          collisionPadding={8}
          className={UI_TOOLTIP.content}
        >
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
