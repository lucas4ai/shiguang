import { useEffect, useRef, type ReactNode } from 'react';
import { useMobileViewport } from '../../design/useMobileViewport';
import { DetailPresentationProvider } from './DetailScaffold';
import { DetailPanelResizeHandle, isDetailPanelResizeGestureRecent, useDetailPanelWidth } from './DetailPanelResizer';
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
 * - 桌面：右侧 drawover（`data-object-detail-drawer`，宽度走 `--sg-detail-drawer-w`（Item 109 默认
 *   400px，左缘 8px 手柄可拖拽 / 键盘 ←→ 调宽 320–640px，双击恢复默认），内部滚动，
 *   遮罩点击 / Esc 关闭；打开聚焦面板、关闭归还焦点，不使用全局 inert 以兼容元数据抽屉 / 嵌套弹层）；
 * - 移动端：共享底部 `MobileSheet`（`data-object-detail-sheet`，遵循 Item 82 裁剪，
 *   停在底部导航栏之上，内部由 DetailScaffold 单一滚动容器滚动）；
 * - 内部通过 `DetailPresentationProvider value="drawer"` 让各详情组件复用同一套
 *   `DetailScaffold` 骨架（返回栏自动切换为「关闭」）。
 */
export function ObjectDetailDrawer({ open, onClose, title, children }: ObjectDetailDrawerProps) {
  const isMobile = useMobileViewport();
  const panelRef = useRef<HTMLDivElement>(null);
  // Item 109：宽度可调（持久化 localStorage，窄面板短字段回落单列）；手机 Sheet 不套用。
  const { width: panelWidth, narrow: panelNarrow, setWidth: setPanelWidth, resetWidth } =
    useDetailPanelWidth();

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

  // Item 107：桌面抽屉为「让位式」非模态面板 —— 点击主视图空白区域 / 左侧导航关闭
  // （主视图里的按钮、输入、对象行保留自身行为，不抢关闭）；点击主视图前失焦已触发字段提交，
  // 草稿写入不丢。移动端继续用 MobileSheet（点遮罩关闭）。
  useEffect(() => {
    if (!open || isMobile) return;
    const onDocClick = (event: MouseEvent) => {
      // Item 109：手柄拖拽 / 双击复原后的合成 click（宽度突变后松手点已在面板外）不算「点主视图空白」。
      if (isDetailPanelResizeGestureRecent()) return;
      const target = event.target as Element | null;
      if (!target || typeof target.closest !== 'function') return;
      if (target.closest('[data-object-detail-drawer]')) return;
      if (target.closest('[data-sg-popover]')) return;
      if (document.querySelector('[data-object-meta-drawer]')) return;
      if (
        target.closest('main') &&
        target.closest(
          'button, a, input, select, textarea, label, [role="button"], [role="checkbox"], [data-object-row]'
        )
      ) {
        return;
      }
      onClose();
    };
    // 捕获阶段监听：React 重新渲染可能把点击目标从 DOM 摘掉（如选择参与者后
    // 选择器自动收起），冒泡阶段再判定会把「抽屉内点击」误判成「点外面」而关抽屉。
    document.addEventListener('click', onDocClick, true);
    return () => document.removeEventListener('click', onDocClick, true);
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
      className="pointer-events-none fixed inset-0 z-[45] flex justify-end focus:outline-none"
      role="dialog"
      aria-label={`${title} 详情`}
      data-object-detail-drawer
    >
      {/* Item 140（design.md §23.2 · 修 R31 P1-5）：≤1279 抽屉为浮层覆盖（不压缩主区），
          显示 14% 遮罩（点遮罩关闭）；≥1280 主内容区让位 --sg-detail-drawer-w，遮罩隐藏。 */}
      <div
        className="sg-detail-drawer-backdrop pointer-events-auto absolute inset-0 bg-black/[0.14] dark:bg-black/50 xl:hidden"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        data-detail-panel-narrow={panelNarrow ? 'true' : undefined}
        data-detail-panel-two-col={panelNarrow ? undefined : 'true'}
        className="sg-drawer-enter sg-detail-drawer-panel pointer-events-auto relative z-10 flex h-full w-full max-w-[var(--sg-detail-drawer-w)] flex-col border-l border-line bg-surface shadow-[var(--sg-shadow-popover)] focus:outline-none"
      >
        {/* Item 109：左缘 8px 拖拽手柄（拖拽 / 键盘 ←→ 调宽，双击恢复默认 400px）。 */}
        <DetailPanelResizeHandle
          width={panelWidth}
          onWidthChange={setPanelWidth}
          onReset={resetWidth}
        />
        {content}
      </div>
    </div>
  );
}
