import { useEffect, useId, useRef, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';

export interface ListToolsProps {
  /** 页内搜索控件（默认折叠，展开后可用）。 */
  search?: React.ReactNode;
  /** 排序控件。 */
  sort?: React.ReactNode;
  /** 额外筛选项（权限 / 粒度 / 导出等）。 */
  extra?: React.ReactNode;
  /** 数据锚点。 */
  name?: string;
}

/**
 * 列表页「筛选」工具入口（信息密度 v2）：搜索 / 排序 / 附加筛选默认收进一个
 * 44px（桌面 36px）的触发按钮弹层，首屏不再四行工具条全铺。
 * 面板保持挂载（`hidden`）以保留 SearchInput 的 `/` 快捷键与输入状态。
 */
export function ListTools({ search, sort, extra, name }: ListToolsProps) {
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
        className="inline-flex h-11 sm:h-9 items-center justify-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-meta font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">筛选</span>
      </button>
      <div
        id={panelId}
        role="dialog"
        aria-label="筛选与排序"
        data-list-tools-panel={name ?? ''}
        hidden={!open}
        className="absolute right-0 top-full z-40 mt-1.5 flex w-[min(19rem,calc(100vw-2rem))] flex-col gap-2.5 rounded-lg border border-line bg-surface p-3"
      >
        {search}
        {sort}
        {extra}
      </div>
    </div>
  );
}
