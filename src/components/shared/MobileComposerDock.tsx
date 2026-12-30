import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Plus, X } from 'lucide-react';
import { useMobileViewport } from '../../design/useMobileViewport';
import { MobileSheet } from './MobileSheet';

export interface MobileComposerDockProps {
  /** 当前 KeepAlive 页签是否激活；切页时自动收起展开的输入面板。 */
  active?: boolean;
  /** 桌面端是否保留原有的底部常驻 composer（默认保留；日历/对象总览传 false）。 */
  desktop?: boolean;
  children: ReactNode;
  /** 悬浮入口的无障碍文案（同时是展开面板标题）。 */
  label?: string;
  /** 桌面端外层容器 class 覆盖（默认 `shrink-0 pb-3 sg-safe-bottom`）。 */
  desktopClassName?: string;
}

/**
 * 移动端 AI 输入入口（Item 80）：
 * - 仅 <768px 生效：非「记录」页签不再常驻底部 AI 输入框，腾出内容高度；
 * - 入口按钮放在底部导航栏居中位置，向上凸出导航栏上边缘（常见 App 居中凸起主按钮）；
 * - 桌面端保持原有底部 composer 布局与行为不变；
 * - 展开的输入面板复用 MobileSheet（停在底部 Tab 之上、下滑可关闭、Esc/遮罩关闭），
 *   打开后自动聚焦 textarea 以便直接输入。
 */
export function MobileComposerDock({
  active = true,
  desktop = true,
  children,
  label = 'AI 输入',
  desktopClassName,
}: MobileComposerDockProps) {
  const isMobile = useMobileViewport();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!active) setOpen(false);
  }, [active]);

  useEffect(() => {
    if (!open || !isMobile) return;
    const timer = window.setTimeout(() => {
      const textarea = document.querySelector<HTMLTextAreaElement>(
        '[data-mobile-composer-sheet] textarea'
      );
      textarea?.focus({ preventScroll: true });
    }, 40);
    return () => window.clearTimeout(timer);
  }, [open, isMobile]);

  if (!isMobile) {
    if (desktopClassName) {
      return desktop ? <div className={desktopClassName}>{children}</div> : null;
    }
    return desktop ? <div className="shrink-0 pb-3 sg-safe-bottom">{children}</div> : null;
  }

  return (
    <>
      {!open && (
        <button
          type="button"
          data-mobile-composer-fab
          aria-label={label}
          title={label}
          onClick={() => setOpen(true)}
          className="sg-mobile-composer-fab inline-flex items-center justify-center rounded-full bg-accent-solid text-white shadow-[var(--sg-shadow-popover)] transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 dark:text-slate-950"
        >
          <Plus className="h-5 w-5" aria-hidden="true" />
        </button>
      )}
      <MobileSheet
        open={open}
        onClose={() => setOpen(false)}
        title={label}
        ariaLabel={label}
        dataAttributes={{ 'data-mobile-composer-sheet': '' }}
        headerRight={
          <button
            type="button"
            aria-label="关闭 AI 输入"
            onClick={() => setOpen(false)}
            className="inline-flex min-h-11 items-center rounded-lg px-2 text-title font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        }
      >
        {children}
      </MobileSheet>
    </>
  );
}
