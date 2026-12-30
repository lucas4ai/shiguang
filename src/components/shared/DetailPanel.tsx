import { useRef, useState, type ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { Popover } from './Popover';

/**
 * Item 89 v3 共享详情面板原语（docs/design/detail-panel.md）。
 *
 * 专家团评审定稿：统一分区（icon + 12/16 600 大写标题 + 计数）、属性行（76px 标签列 /
 * 32px 行高 / hover 整行浅底）、底部 sticky 主操作、顶栏 `⋯` 溢出菜单（元数据 / AI 整理 /
 * 删除等次要操作收进菜单，每屏仅一个实心主 CTA）。所有数值引用 `--sg-detail-*` / `--sg-*` token。
 */
export function DetailPanelBody({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div data-detail-content-card className={`sg-detail-panel ${className}`.trim()}>
      {children}
    </div>
  );
}

export function DetailPanelSection({
  title,
  icon,
  count,
  actions,
  divided = false,
  children,
  className = '',
  ariaLabel,
}: {
  title?: ReactNode;
  /** 分组语义图标（14px）；全站分组标题统一 icon + title + count。 */
  icon?: ReactNode;
  count?: number | string;
  actions?: ReactNode;
  /** 与前一个分区之间的 hairline 分隔。 */
  divided?: boolean;
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <section
      aria-label={ariaLabel ?? (typeof title === 'string' ? title : undefined)}
      className={`sg-detail-section ${divided ? 'sg-detail-section--divided' : ''} ${className}`.trim()}
    >
      {(title || actions) && (
        <div className={`sg-detail-section__head ${icon ? 'sg-detail-section__head--icon' : ''}`.trim()}>
          {title ? (
            <h4 className="sg-detail-section__title">
              {icon}
              {title}
              {count !== undefined && <span className="sg-detail-section__count">{count}</span>}
            </h4>
          ) : (
            <span />
          )}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function DetailPanelProps({ children }: { children: ReactNode }) {
  return <div className="sg-detail-props">{children}</div>;
}

export function DetailPanelProp({
  label,
  htmlFor,
  layout = 'row',
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  /** Item 107：`stack` 为两列并排短字段（label 上置），默认 `row` 保持左 label 右值。 */
  layout?: 'row' | 'stack';
  children: ReactNode;
}) {
  const labelClass = 'sg-detail-prop__label';
  return (
    <div className={`sg-detail-prop${layout === 'stack' ? ' sg-detail-prop--stack' : ''}`}>
      {htmlFor ? (
        <label htmlFor={htmlFor} className={labelClass}>
          {label}
        </label>
      ) : (
        <span className={labelClass}>{label}</span>
      )}
      <div className="sg-detail-prop__value">{children}</div>
    </div>
  );
}

/** 底部 sticky 主操作栏（PC / 移动同一套；每屏仅一个实心主 CTA）。 */
export function DetailPanelStickyFooter({ children }: { children: ReactNode }) {
  return (
    <div className="sg-detail-sticky-footer" data-detail-sticky-footer>
      {children}
    </div>
  );
}

export interface DetailMenuItem {
  key: string;
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

/**
 * 顶栏 `⋯` 溢出菜单：把元数据 / AI 重新整理 / 删除等次要与破坏性操作收进菜单，
 * 常驻视线只留「关闭 + ⋯」，每屏主操作放底部 sticky footer。
 */
export function DetailOverflowMenu({
  items,
  label = '更多操作',
}: {
  items: DetailMenuItem[];
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  if (items.length === 0) return null;
  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        className="sg-detail-menu-btn"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        data-detail-overflow-menu
        onClick={() => setOpen((v) => !v)}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
      </button>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={anchorRef}
        side="bottom"
        align="end"
        className="sg-popover sg-detail-menu"
        ariaLabel={label}
        role="menu"
        dataAttributes={{ 'data-detail-menu': '' }}
      >
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            className={`sg-detail-menu__item ${item.danger ? 'sg-detail-menu__item--danger' : ''}`.trim()}
            onClick={() => {
              setOpen(false);
              item.onClick();
            }}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </Popover>
    </>
  );
}

export function DetailPanelDangerZone({
  label = '危险操作',
  children,
}: {
  label?: string;
  children: ReactNode;
}) {
  return (
    <div className="sg-detail-danger-zone" data-detail-danger-zone>
      <span className="sg-detail-danger-zone__label">{label}</span>
      <div className="flex items-center gap-1.5">{children}</div>
    </div>
  );
}
