import type { ReactNode } from 'react';

/**
 * Item 89 v2 共享详情面板原语（docs/design/detail-panel.md）。
 *
 * 商业生产力工具标准：统一右侧详情侧栏 / 移动端详情 Sheet 的分区、属性行、
 * 分组标题与危险操作样式。所有字号 / 间距 / 圆角引用 `src/index.css` 的
 * `--sg-detail-*` / `--sg-space-*` / `--sg-text-*` token，不写散落字面量。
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
  count,
  actions,
  divided = false,
  children,
  className = '',
  ariaLabel,
}: {
  title?: ReactNode;
  count?: number | string;
  actions?: ReactNode;
  /** 与前一个分区之间的 hairline 分隔（默认 true 由调用方按语义选择）。 */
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
        <div className="sg-detail-section__head">
          {title ? (
            <h4 className="sg-detail-section__title">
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
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  children: ReactNode;
}) {
  const labelClass = 'sg-detail-prop__label';
  return (
    <div className="sg-detail-prop">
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
