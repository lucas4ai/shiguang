import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export interface MobileSheetProps {
  open: boolean;
  onClose: () => void;
  /** 居中标题（可选）。 */
  title?: ReactNode;
  /** 顶部右侧操作（如「重置」「完成」）。 */
  headerRight?: ReactNode;
  /** 底部固定操作区（如「重置 / 应用」），不参与内容滚动。 */
  footer?: ReactNode;
  children: ReactNode;
  ariaLabel?: string;
  /** 业务 data-* 钩子（写在面板根节点上，便于浏览器验收/单测锚点）。 */
  dataAttributes?: Record<string, string | undefined>;
  className?: string;
}

/**
 * Apple HIG 底部 Sheet（<768px 的筛选 / 日期清单 / 类型选择容器）：
 * - portal 到 body + fixed 底部贴边，不受对象页 overflow-hidden 裁剪；
 * - 顶部 Drag 指示条 + 可选标题；中间内容区唯一滚动；底部操作区固定；
 * - 安全区 padding-bottom；Esc / 点背景关闭；打开时聚焦面板；
 * - 动画遵守 prefers-reduced-motion（见 index.css `.sg-mobile-sheet`）。
 */
export function MobileSheet({
  open,
  onClose,
  title,
  headerRight,
  footer,
  children,
  ariaLabel,
  dataAttributes,
  className = '',
}: MobileSheetProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      onCloseRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const attrs: Record<string, string | undefined> = {
    ...(dataAttributes ?? {}),
  };

  return createPortal(
    <div className="fixed inset-0 z-[70] flex flex-col justify-end md:hidden" data-mobile-sheet-root>
      <div
        className="absolute inset-0 bg-black/35 dark:bg-black/60"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel ?? (typeof title === 'string' ? title : '底部面板')}
        tabIndex={-1}
        className={`sg-mobile-sheet relative focus:outline-none ${className}`.trim()}
        {...attrs}
      >
        <div className="sg-mobile-sheet__handle" aria-hidden="true" />
        {(title || headerRight) && (
          <div className="flex shrink-0 items-center justify-between gap-2 px-2.5 pb-1 pt-0">
            <h2 className="min-w-0 flex-1 truncate text-title font-semibold text-ink">
              {title ?? ''}
            </h2>
            {headerRight ? (
              <div className="flex shrink-0 items-center gap-2">{headerRight}</div>
            ) : null}
          </div>
        )}
        <div className="sg-overlay-scroll min-h-0 flex-1 overflow-y-auto px-2.5 pb-1">{children}</div>
        {footer ? (
          <div className="flex shrink-0 items-center justify-between gap-1.5 border-t border-line px-2.5 pt-1.5">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body
  );
}
