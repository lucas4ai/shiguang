import { useId, useRef, useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import { CONTROL_TOKENS, OBJECT_SPACING } from '../../design/designTokens';
import { useMobileViewport } from '../../design/useMobileViewport';
import { Popover } from './Popover';
import { MobileSheet } from './MobileSheet';

export interface ListToolsProps {
  /** 页内搜索控件（默认折叠，展开后可用）。 */
  search?: React.ReactNode;
  /** 排序控件。 */
  sort?: React.ReactNode;
  /** 额外筛选项（权限 / 粒度 / 导出等）。 */
  extra?: React.ReactNode;
  /** 当前生效的字段筛选数量（在触发按钮上显示紧凑徽标）。 */
  activeCount?: number;
  /** 手机底部 Sheet「重置」：清空全部筛选条件（不传则隐藏重置按钮）。 */
  onReset?: () => void;
  /** 数据锚点。 */
  name?: string;
}

/**
 * 列表页「筛选」工具入口（信息密度 v2）：搜索 / 排序 / 附加筛选默认收进一个
 * 44px（桌面 36px）的触发按钮弹层，首屏不再四行工具条全铺。
 * 面板保持挂载（`hidden`）以保留 SearchInput 的 `/` 快捷键与输入状态。
 */
export function ListTools({ search, sort, extra, activeCount = 0, onReset, name }: ListToolsProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const isMobile = useMobileViewport();

  if (!search && !sort && !extra) return null;

  const panelBody = (
    <>
      {search}
      {sort}
      {extra}
    </>
  );

  return (
    <div className="relative shrink-0" data-list-tools={name ?? ''}>
      <button
        ref={triggerRef}
        type="button"
        aria-label="筛选与排序"
        title="筛选与排序"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        data-list-tools-trigger
        className={`${CONTROL_TOKENS.trigger} ${open ? 'border-accent/60 bg-accent-soft text-accent' : ''}`}
      >
        <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">筛选</span>
        {activeCount > 0 && (
          <span className="rounded-full bg-accent-solid px-1.5 text-meta leading-4 text-white dark:text-slate-950 tabular-nums">
            {activeCount}
          </span>
        )}
      </button>
      {/* 移动端（<md）：筛选 / 排序 / 条件收进底部 Sheet（Drag 指示条 + 重置 / 应用）。 */}
      {isMobile ? (
        <MobileSheet
          open={open}
          onClose={() => setOpen(false)}
          title="筛选与排序"
          ariaLabel="筛选与排序"
          dataAttributes={{ 'data-list-tools-panel': name ?? '', 'data-list-tools-sheet': '' }}
          footer={
            <>
              <button
                type="button"
                data-list-tools-reset
                disabled={!onReset || activeCount === 0}
                onClick={() => onReset?.()}
                className="inline-flex min-h-11 items-center rounded-lg px-2 text-title font-medium text-accent transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
              >
                重置
              </button>
              <button
                type="button"
                data-list-tools-apply
                onClick={() => setOpen(false)}
                className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg bg-accent-solid px-4 text-title font-semibold text-white transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 dark:text-slate-950"
              >
                应用
              </button>
            </>
          }
        >
          <div className={`flex flex-col pb-1 ${OBJECT_SPACING.popoverGap}`}>{panelBody}</div>
        </MobileSheet>
      ) : null}
      {/* Item 86：筛选不再占用右侧侧边栏 —— 与表格设置同一形态：工具条内触发，
          Popover 锚定触发按钮下方（portal 到 body，不被 main overflow-hidden 裁剪），保持挂载保留搜索输入态。 */}
      {!isMobile && (
        <Popover
          open={open}
          onClose={() => setOpen(false)}
          anchorRef={triggerRef}
          id={panelId}
          role="dialog"
          ariaLabel="筛选与排序"
          side="bottom"
          align="end"
          minWidth={280}
          maxHeight={460}
          keepMounted
          dataAttributes={{ 'data-list-tools-panel': name ?? '', 'data-list-tools-popover': '' }}
          className="sg-popover flex w-72 flex-col"
        >
          <div className="flex shrink-0 items-center justify-between gap-1 border-b border-line/70 px-2 py-1.5">
            <span className="text-meta leading-4 font-semibold text-ink">筛选与排序</span>
            <button
              type="button"
              data-list-tools-collapse
              aria-label="收起筛选与排序"
              title="收起"
              onClick={() => setOpen(false)}
              className="sg-side-collapse inline-flex shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div
            className={`min-h-0 flex-1 overflow-y-auto ${OBJECT_SPACING.popoverPadding}`}
            data-list-tools-popover-body
          >
            <div className={`flex flex-col ${OBJECT_SPACING.popoverGap}`}>{panelBody}</div>
          </div>
        </Popover>
      )}
    </div>
  );
}
