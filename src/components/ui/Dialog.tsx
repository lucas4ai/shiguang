import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { UI_DIALOG, UI_BUTTON } from '../../design/uiKit';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  /** 副标题 / 说明（aria-describedby）。 */
  description?: ReactNode;
  /** 关闭按钮无障碍名（默认「关闭」）。 */
  closeLabel?: string;
  /** 挂到 Content 的 data-* 钩子（保留既有 QA 锚点）。 */
  dataAttributes?: Record<string, string | undefined>;
  /** 内容区额外 class（如去掉内边距 / 自定义宽度）。 */
  contentClassName?: string;
  bodyClassName?: string;
}

/**
 * 统一模态对话框 —— 基座 `@radix-ui/react-dialog`（MIT，~16KB gzip）：
 * portal + 遮罩 + 真焦点陷阱（Tab 循环）+ Esc / 遮罩关闭 + 打开前元素焦点归还 +
 * aria-modal / aria-labelledby / aria-describedby 自动接线。
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
  description,
  closeLabel = '关闭',
  dataAttributes,
  contentClassName = '',
  bodyClassName = '',
}: DialogProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={UI_DIALOG.overlay} />
        <DialogPrimitive.Content
          {...dataAttributes}
          className={`${UI_DIALOG.content} ${contentClassName}`.trim()}
        >
          <div className={UI_DIALOG.header}>
            <DialogPrimitive.Title className={UI_DIALOG.title}>{title}</DialogPrimitive.Title>
            {description ? (
              <DialogPrimitive.Description className="sr-only">{description}</DialogPrimitive.Description>
            ) : (
              <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
            )}
            <DialogPrimitive.Close asChild>
              <button type="button" aria-label={closeLabel} className={`${UI_BUTTON.base} ${UI_BUTTON.variant.ghost} ${UI_BUTTON.iconSize.sm}`}>
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </DialogPrimitive.Close>
          </div>
          <div className={`${UI_DIALOG.body} ${bodyClassName}`.trim()}>{children}</div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
