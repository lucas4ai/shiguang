import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Database, MoreHorizontal, RefreshCw, Trash2 } from 'lucide-react';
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
  dataAttributes,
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
  /** Item 128：可选 `data-*` 透传（日历右栏分组复用本原语，不改默认行为）。 */
  dataAttributes?: Record<string, string | undefined>;
}) {
  return (
    <section
      {...dataAttributes}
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
 * Item 112（P0-1）：所有对象侧边栏统一的右上角三图标操作组
 * `元数据 / AI 整理 / 删除`（删除为 danger 红 + 二次确认 popover）。
 *
 * - 三个图标形态固定（不因对象类型或数据缺失而隐藏/降级成 `⋯` 菜单）；
 * - `hasRawEntry=false`（无 raw_entry_ids）时 AI 整理保持可见但禁用置灰，
 *   `title` 说明原因；
 * - 回调缺失时对应按钮同样禁用并带 `title`，保证所有侧边栏形态一致。
 */
export interface DetailPanelActionsProps {
  metaPanelOpen?: boolean;
  onOpenMetadata?: () => void;
  /** AI 重新整理（仅 raw_entry_ids 非空时可点）。 */
  onReparse?: () => void;
  reparseBusy?: boolean;
  hasRawEntry?: boolean;
  /** 删除（点击先弹二次确认 popover）。 */
  onDelete?: () => void | Promise<void>;
  /** 对象类型中文名（用于「删除待办」等语义文案）。 */
  specLabel?: string;
  deleted?: boolean;
}

export function DetailPanelActions({
  metaPanelOpen = false,
  onOpenMetadata,
  onReparse,
  reparseBusy = false,
  hasRawEntry = false,
  onDelete,
  specLabel = '对象',
  deleted = false,
}: DetailPanelActionsProps) {
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const deleteBtnRef = useRef<HTMLButtonElement>(null);

  const metaLabel = metaPanelOpen ? '收起元数据' : '元数据';
  const metaTitle = onOpenMetadata ? metaLabel : '当前视图不支持查看元数据';
  const reparseDisabled = reparseBusy || !hasRawEntry || !onReparse;
  const reparseTitle = reparseBusy
    ? '重新整理中…'
    : !hasRawEntry
      ? '该对象没有原始输入，无法用 AI 重新整理'
      : !onReparse
        ? '当前视图不支持 AI 重新整理'
        : '用 AI 重新整理';
  const reparseAriaLabel = reparseBusy ? '重新整理中' : '用 AI 重新整理';
  const deleteDisabled = deleted || !onDelete;
  const deleteTitle = deleted
    ? `${specLabel}已删除`
    : onDelete
      ? `删除${specLabel}`
      : '当前视图不支持删除';

  return (
    <>
      <button
        type="button"
        data-detail-action="metadata"
        aria-label={metaLabel}
        title={metaTitle}
        aria-pressed={metaPanelOpen}
        disabled={!onOpenMetadata}
        onClick={() => onOpenMetadata?.()}
        className="sg-detail-icon-btn disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Database className="h-4 w-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        data-detail-action="reparse"
        aria-label={reparseAriaLabel}
        title={reparseTitle}
        aria-disabled={reparseDisabled}
        disabled={reparseDisabled}
        onClick={() => onReparse?.()}
        className="sg-detail-icon-btn disabled:cursor-not-allowed disabled:opacity-50"
      >
        <RefreshCw
          className={`h-4 w-4 ${reparseBusy ? 'animate-spin' : ''}`}
          aria-hidden="true"
        />
      </button>
      <button
        ref={deleteBtnRef}
        type="button"
        data-detail-action="delete"
        aria-label={deleteTitle}
        title={deleteTitle}
        aria-haspopup="menu"
        aria-expanded={deleteConfirmOpen}
        disabled={deleteDisabled}
        onClick={() => setDeleteConfirmOpen(true)}
        className="sg-detail-icon-btn sg-detail-icon-btn--danger disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>
      <Popover
        open={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
        anchorRef={deleteBtnRef}
        side="bottom"
        align="end"
        className="sg-popover sg-detail-menu"
        ariaLabel="确认删除"
        dataAttributes={{ 'data-detail-delete-confirm': '' }}
      >
        <div className="space-y-2 p-1">
          <p className="text-meta text-ink">
            删除{specLabel}？30 秒内可撤销，也可在回收站恢复。
          </p>
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              className="sg-detail-btn sg-detail-btn--ghost"
              onClick={() => setDeleteConfirmOpen(false)}
            >
              取消
            </button>
            <button
              type="button"
              className="sg-detail-btn sg-detail-btn--danger"
              onClick={() => {
                setDeleteConfirmOpen(false);
                void onDelete?.();
              }}
            >
              删除
            </button>
          </div>
        </div>
      </Popover>
    </>
  );
}

/**
 * Item 112（P0-2）：详情侧边栏标题 —— 非聚焦态可读展示（最多 2 行、`title` 全量提示），
 * 点击进入编辑态（单行输入可完整编辑，blur 提交语义保持）。
 * PC 抽屉与手机 Sheet 共用同一组件。
 */
export interface DetailTitleFieldProps {
  id: string;
  value: string;
  placeholder: string;
  ariaLabel: string;
  onChange: (next: string) => void;
  onCommit: () => void;
  className?: string;
}

export function DetailTitleField({
  id,
  value,
  placeholder,
  ariaLabel,
  onChange,
  onCommit,
  className = '',
}: DetailTitleFieldProps) {
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) return;
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);

  const commitAndExit = () => {
    onCommit();
    setEditing(false);
  };

  if (!editing) {
    const hasValue = value.trim().length > 0;
    const display = hasValue ? value : placeholder;
    return (
      <button
        type="button"
        data-detail-title-display
        title={display}
        aria-label={`${ariaLabel}：${display}（点击编辑）`}
        onClick={() => setEditing(true)}
        className={`sg-detail-panel__title sg-detail-panel__title--read ${
          hasValue ? '' : 'text-ink-muted'
        } ${className}`.trim()}
      >
        {display}
      </button>
    );
  }

  return (
    <input
      ref={inputRef}
      id={id}
      aria-label={ariaLabel}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onBlur={commitAndExit}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur();
        if (e.key === 'Escape') {
          // 取消编辑同时避免 DetailScaffold 的 Esc 关闭侧边栏。
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.blur();
        }
      }}
      className={`sg-detail-panel__title w-full border-b border-transparent bg-transparent pb-0.5 placeholder:text-ink-muted transition-colors hover:border-line focus:border-accent focus:outline-none ${className}`.trim()}
    />
  );
}

/**
 * 顶栏 `⋯` 溢出菜单：把元数据 / AI 重新整理 / 删除等次要与破坏性操作收进菜单，
 * 常驻视线只留「关闭 + ⋯」，每屏主操作放底部 sticky footer。
 * Item 112 起对象侧边栏统一改用 `DetailPanelActions` 三图标，本原语保留备用。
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
