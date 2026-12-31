import React, { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import { DESIGN_TYPE_SCALE, DETAIL_LAYOUT } from '../../design/designTokens';
import { focusObjectRow, shouldBackOnEscape } from '../../utils/detailFocus';

/**
 * Item 84：详情呈现上下文 —— `page` 为整页路由（笔记 / 剪藏），`drawer` 为右侧侧边栏
 * （PC 右侧 drawover / 移动端底部 Sheet）。抽屉模式下复用同一套 DetailScaffold 骨架，
 * 返回栏改为「关闭」按钮，滚动容器与宽度不变。
 */
export type DetailPresentation = 'page' | 'drawer';
const DetailPresentationContext = createContext<DetailPresentation>('page');
/**
 * Item 104：抽屉/侧边栏模式下的返回栏覆写（日历主视图不离开日历 —— 侧边栏二级详情
 * 顶部需要「← 返回<对象名>」回到一级对象列表，而不是「关闭」）。缺省 null = 原行为。
 */
const DetailDrawerBackLabelContext = createContext<string | null>(null);
export function DetailPresentationProvider({
  value,
  drawerBackLabel = null,
  children,
}: {
  value: DetailPresentation;
  drawerBackLabel?: string | null;
  children: React.ReactNode;
}) {
  return (
    <DetailPresentationContext.Provider value={value}>
      <DetailDrawerBackLabelContext.Provider value={drawerBackLabel}>
        {children}
      </DetailDrawerBackLabelContext.Provider>
    </DetailPresentationContext.Provider>
  );
}
export function useDetailPresentation(): DetailPresentation {
  return useContext(DetailPresentationContext);
}
export function useDetailDrawerBackLabel(): string | null {
  return useContext(DetailDrawerBackLabelContext);
}

export interface DetailScaffoldProps {
  /** 「返回X」文案；10 个对象统一 `返回{类型}`（如「返回待办」）。 */
  backLabel: string;
  /** 返回列表（Esc 与按钮共用同一个回调）。 */
  onBack: () => void;
  /**
   * 右上操作条（状态流转 / 设提醒 / 元数据 / 删除…）。
   * 按钮顺序由各对象决定，**位置**统一固定在这一行右端。
   */
  actions?: React.ReactNode;
  /**
   * 当前详情对象 id：返回列表后把焦点归还给 `data-object-row="<objectId>"` 那一行（P2-1）。
   * 缺省则不抢焦点（例如从结果条直接打开、列表尚未渲染的场景）。
   */
  objectId?: string;
  /** 内容区最大宽度：正文型（笔记 / 灵感）窄、字段表单型宽。 */
  contentClassName?: string;
  /** 关掉居中限宽（网格 / 媒体等需要整宽的详情）。 */
  fullWidth?: boolean;
  /**
   * Item 128：日历右栏复用本骨架时的可选 `data-*` 透传（仅附加属性，不改默认行为）。
   * 三个对象分别是顶栏 / 关闭按钮 / 唯一滚动容器。
   */
  headerAttributes?: Record<string, string | undefined>;
  closeAttributes?: Record<string, string | undefined>;
  scrollAttributes?: Record<string, string | undefined>;
  children: React.ReactNode;
}

/**
 * 详情页统一骨架（P2-1 / object-view-matrix §1.2）。
 *
 * ```
 * ┌ 固定区（不随内容滚走）─────────────────────────────┐
 * │ ← 返回{类型}                        [操作条 …]      │
 * └────────────────────────────────────────────────────┘
 * ┌ 唯一滚动容器（flex-1 min-h-0 overflow-y-auto）─────┐
 * │ 标题 / 状态 / MetaChip / 正文 / 字段表单           │
 * └────────────────────────────────────────────────────┘
 * ```
 *
 * - 骨架自身**不滚动**：滚动容器只有一个（内容区），底部 composer 由宿主 pane 作为
 *   `shrink-0` 兄弟渲染（`docs/object-ui-contract.md` §4.4 布局铁律）。
 * - `Esc` = 退回列表。弹层（`role="dialog"`）自己先处理 Esc，这里不抢；
 *   输入法合成期的 Esc 同样不接管。
 */
export function DetailScaffold({
  backLabel,
  onBack,
  actions,
  objectId,
  contentClassName = '',
  fullWidth = false,
  headerAttributes,
  closeAttributes,
  scrollAttributes,
  children,
}: DetailScaffoldProps) {
  const presentation = useDetailPresentation();
  const drawerBackLabel = useDetailDrawerBackLabel();
  const inDrawer = presentation === 'drawer';
  // 抽屉默认「关闭」；Item 104 日历侧边栏通过 provider 覆写为「← 返回<对象名>」。
  const drawerDefaultLabel = inDrawer ? '关闭' : backLabel;
  const backText = inDrawer && drawerBackLabel ? drawerBackLabel : drawerDefaultLabel;
  const showCloseIcon = inDrawer && !drawerBackLabel;
  // 返回列表：先回列表，再等重新渲染后聚焦打开它的那一行（Esc 与按钮同一路径）。
  const handleBack = useCallback(() => {
    onBack();
    if (objectId) focusObjectRow(objectId);
  }, [objectId, onBack]);

  const onBackRef = useRef(handleBack);
  onBackRef.current = handleBack;

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (!shouldBackOnEscape(event)) return;
      // 任一可见弹层打开 → 弹层自己处理 Esc（与 objectShortcuts 的 hasOpenDialog 同源判定）。
      if (typeof document !== 'undefined') {
        const dialogs = document.querySelectorAll('[role="dialog"]');
        for (const dialog of dialogs) {
          if (dialog.closest('[hidden]')) continue;
          const he = dialog as HTMLElement;
          if (typeof he.getClientRects === 'function' && he.getClientRects().length === 0) continue;
          return;
        }
      }
      event.preventDefault();
      onBackRef.current();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col" data-object-frame={objectId}>
      {/* 固定区：返回栏 + 操作条（只有内容区滚动）。≤md 紧凑：返回按钮 44px，
          操作条单行横向滚动（不挤成两三行把内容区顶掉）。 */}
      <div
        {...headerAttributes}
        data-detail-scaffold-header
        className="flex shrink-0 items-center justify-between gap-2 border-b border-line pb-1 sm:gap-3 sm:pb-2.5 max-md:flex-nowrap"
      >
        <button
          type="button"
          {...closeAttributes}
          onClick={handleBack}
          title={showCloseIcon ? '关闭（Esc）' : `${backText}（Esc）`}
          aria-keyshortcuts="Escape"
          data-detail-close={inDrawer ? 'true' : undefined}
          data-detail-back={inDrawer && drawerBackLabel ? 'true' : undefined}
          className={`${inDrawer ? '' : '-ml-2 '}inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-label font-medium text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 sm:min-h-0`}
        >
          {showCloseIcon ? (
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {backText}
        </button>
        {actions ? (
          <div
            data-detail-actions
            className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2 max-md:flex-nowrap max-md:overflow-x-auto max-md:no-scrollbar max-md:[scroll-snap-type:x_proximity] [&>*]:shrink-0"
          >
            {actions}
          </div>
        ) : null}
      </div>

      {/* 唯一滚动容器。 */}
      {/* 唯一滚动容器。笔记详情返回栏间距收紧（对象 UI 反馈 R6）。 */}
      <div {...scrollAttributes} data-detail-scroll className="min-h-0 flex-1 overflow-y-auto py-2.5 max-md:pb-4 max-md:pt-1">
        <div
          className={
            fullWidth
              ? contentClassName
              : `mx-auto w-full ${DETAIL_LAYOUT.maxWidth} text-left ${contentClassName}`.trim()
          }
        >
          {children}
        </div>
      </div>
    </div>
  );
}

/** 详情页固定区（关键信息区）通用外壳：与滚动容器分离。 */
export function DetailHeaderSlot({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={`shrink-0 ${className}`.trim()}>{children}</div>;
}

/** 详情页内的安静元信息行（标题旁 / 元数据下方）。 */
export const DETAIL_META_CLASS = `${DESIGN_TYPE_SCALE.meta} tabular-nums`;
