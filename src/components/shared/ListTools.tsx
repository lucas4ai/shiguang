import { useEffect, useId, useRef, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { CONTROL_TOKENS, OBJECT_SPACING } from '../../design/designTokens';

export interface ListToolsProps {
  /** 页内搜索控件（默认折叠，展开后可用）。 */
  search?: React.ReactNode;
  /** 排序控件。 */
  sort?: React.ReactNode;
  /** 额外筛选项（权限 / 粒度 / 导出等）。 */
  extra?: React.ReactNode;
  /** 当前生效的字段筛选数量（在触发按钮上显示紧凑徽标）。 */
  activeCount?: number;
  /** 数据锚点。 */
  name?: string;
}

/**
 * 列表页「筛选」工具入口（信息密度 v2）：搜索 / 排序 / 附加筛选默认收进一个
 * 44px（桌面 36px）的触发按钮弹层，首屏不再四行工具条全铺。
 * 面板保持挂载（`hidden`）以保留 SearchInput 的 `/` 快捷键与输入状态。
 */
export function ListTools({ search, sort, extra, activeCount = 0, name }: ListToolsProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!search && !sort && !extra) return null;

  return (
    <div ref={rootRef} className="relative shrink-0" data-list-tools={name ?? ''}>
      <button
        type="button"
        aria-label="筛选与排序"
        title="筛选与排序"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        data-list-tools-trigger
        className={`${CONTROL_TOKENS.trigger} ${
          open ? 'border-accent/60 bg-accent-soft text-accent' : ''
        }`}
      >
        <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">筛选</span>
        {activeCount > 0 && (
          <span className="rounded-full bg-accent px-1 text-meta leading-4 text-white dark:text-slate-950 tabular-nums">
            {activeCount}
          </span>
        )}
      </button>
      <div
        id={panelId}
        role="dialog"
        aria-label="筛选与排序"
        data-list-tools-panel={name ?? ''}
        hidden={!open}
        className={`absolute right-0 top-full z-40 mt-1.5 flex w-[min(18rem,calc(100vw-2rem))] flex-col ${OBJECT_SPACING.popoverGap} ${CONTROL_TOKENS.popover}`}
      >
        {search}
        {sort}
        {extra}
      </div>
    </div>
  );
}
