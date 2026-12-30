import { useEffect, useRef, type ReactNode } from 'react';
import { useMobileViewport } from '../../design/useMobileViewport';
import { DetailPresentationProvider } from './DetailScaffold';
import { MobileSheet } from './MobileSheet';

export interface ObjectDetailDrawerProps {
  open: boolean;
  onClose: () => void;
  /** 读屏 / 面板标题（对象标题）。 */
  title: string;
  children: ReactNode;
}

/**
 * Item 84：共享对象详情侧边栏（笔记 / 剪藏走整页路由，其余对象统一在这里展开）。
 *
 * - 桌面：右侧 drawover（`data-object-detail-drawer`，宽度 480px 上限（Item 89 v3），内部滚动，
 *   遮罩点击 / Esc 关闭；打开聚焦面板、关闭归还焦点，不使用全局 inert 以兼容元数据抽屉 / 嵌套弹层）；
 * - 移动端：共享底部 `MobileSheet`（`data-object-detail-sheet`，遵循 Item 82 裁剪，
 *   停在底部导航栏之上，内部由 DetailScaffold 单一滚动容器滚动）；
 * - 内部通过 `DetailPresentationProvider value="drawer"` 让各详情组件复用同一套
 *   `DetailScaffold` 骨架（返回栏自动切换为「关闭」）。
 */
export function ObjectDetailDrawer({ open, onClose, title, children }: ObjectDetailDrawerProps) {
  const isMobile = useMobileViewport();
  const panelRef = useRef<HTMLDivElement>(null);

  // 桌面抽屉：打开聚焦面板、Esc 关闭（嵌套弹层 / 元数据抽屉打开时让它们先处理），
  // 关闭后把焦点还给触发元素。不使用 useFocusTrap 的全局 inert，避免把同级的
  // 元数据抽屉 / 嵌套弹层一并设为不可交互。
  useEffect(() => {
    if (!open || isMobile) return;
    const opener = document.activeElement as HTMLElement | null;
    panelRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('[data-object-meta-drawer]')) return;
      const layers = document.querySelectorAll<HTMLElement>('[data-sg-popover]');
      for (const layer of layers) {
        if (layer.getClientRects().length > 0) return;
      }
      event.preventDefault();
      onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open, isMobile, onClose]);

  if (!open) return null;

  const content = (
    <DetailPresentationProvider value="drawer">{children}</DetailPresentationProvider>
  );

  if (isMobile) {
    return (
      <MobileSheet
        open={open}
        onClose={onClose}
        ariaLabel={`${title} 详情`}
        dataAttributes={{ 'data-object-detail-sheet': '' }}
        className="sg-detail-sheet"
      >
        {content}
      </MobileSheet>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[45] flex justify-end focus:outline-none"
      role="dialog"
      aria-modal="true"
      aria-label={`${title} 详情`}
      data-object-detail-drawer
    >
      <div
        className="absolute inset-0 bg-black/[0.14] dark:bg-black/50"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        className="sg-drawer-enter sg-detail-drawer-panel relative z-10 flex h-full w-full max-w-[480px] flex-col border-l border-line bg-surface shadow-[var(--sg-shadow-popover)] focus:outline-none"
      >
        {content}
      </div>
    </div>
  );
}
