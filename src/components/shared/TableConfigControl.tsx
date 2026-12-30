import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ArrowDown, ArrowLeftRight, ArrowUp, Columns3, RotateCcw, X } from 'lucide-react';
import type { SortingState } from '@tanstack/react-table';
import { CONTROL_TOKENS } from '../../design/designTokens';
import { useMobileViewport } from '../../design/useMobileViewport';
import { ObjectCheckbox } from './ObjectCheckbox';
import { MobileSheet } from './MobileSheet';
import { Popover } from './Popover';
import type { ColumnPrefs, ObjectTableColumn } from './objectTableModel';
import {
  columnKey,
  defaultPrefs,
  isPrimary,
  moveColumn,
  normalizeColumnOrder,
} from './objectTableModel';

/**
 * 表格配置描述符（Item 79）：
 * `ObjectTable` 挂载时把列/排序/字段配置入口注册到 `ObjectPageShell` 的工具条，
 * 由 `TableConfigControl` 与「筛选」控件并列呈现；表格右侧不再渲染任何配置控件。
 */
export interface TableConfigDescriptor {
  columns: ReadonlyArray<ObjectTableColumn>;
  prefs: ColumnPrefs;
  onPrefsChange: (next: ColumnPrefs) => void;
  defaultHidden: ReadonlyArray<string>;
  fieldMode?: boolean;
  onOpenFieldConfig?: () => void;
  sorting: SortingState;
  onClearSorting: () => void;
  configurable: boolean;
}

interface TableConfigContextValue {
  descriptor: TableConfigDescriptor | null;
  register: (descriptor: TableConfigDescriptor | null) => void;
}

const TableConfigContext = createContext<TableConfigContextValue | null>(null);

/** 对象页根级注册上下文（包裹工具条与内容区）。 */
export function TableConfigProvider({ children }: { children: ReactNode }) {
  const [descriptor, setDescriptor] = useState<TableConfigDescriptor | null>(null);
  const register = useCallback((next: TableConfigDescriptor | null) => {
    setDescriptor((prev) => (prev === next ? prev : next));
  }, []);
  const value = useMemo(() => ({ descriptor, register }), [descriptor, register]);
  return <TableConfigContext.Provider value={value}>{children}</TableConfigContext.Provider>;
}

/** ObjectTable 向工具条注册当前表格的配置入口；卸载时注销（如切到看板视图）。 */
export function useTableConfigRegistration(descriptor: TableConfigDescriptor) {
  const ctx = useContext(TableConfigContext);
  const register = ctx?.register;
  useEffect(() => {
    register?.(descriptor);
  }, [register, descriptor]);
  useEffect(() => () => register?.(null), [register]);
}

/** 表格配置面板内容（排序 / 列显隐与重排 / 编辑对象字段 / 恢复默认）。 */
function TableConfigPanel({
  columns,
  prefs,
  onPrefsChange,
  defaultHidden = [],
  fieldMode = false,
  onOpenFieldConfig,
  sorting,
  onClearSorting,
  onClose,
}: TableConfigDescriptor & { onClose: () => void }) {
  const hasCustomWidths = Object.keys(prefs.widths ?? {}).length > 0;
  const ordered = normalizeColumnOrder(columns, prefs.order)
    .map((k) => columns.find((c) => columnKey(c) === k))
    .filter((c): c is ObjectTableColumn => Boolean(c));

  const toggle = (key: string) => {
    const col = columns.find((c) => columnKey(c) === key);
    if (!col || isPrimary(col)) return;
    const hidden = prefs.hidden.includes(key)
      ? prefs.hidden.filter((k) => k !== key)
      : [...prefs.hidden, key];
    onPrefsChange({ ...prefs, hidden });
  };

  const move = (key: string, delta: -1 | 1) => {
    const order = moveColumn(columns, prefs.order, key, delta);
    if (!order) return;
    onPrefsChange({ ...prefs, order });
  };

  const sortedLabel = (id: string) => columns.find((c) => columnKey(c) === id)?.label ?? id;

  return (
    <div data-table-config className="space-y-2">
      <section data-table-config-section="sort" className="space-y-1">
        <div className="flex h-6 items-center justify-between gap-1 px-1">
          <span className="text-meta leading-4 font-semibold text-ink-muted">排序</span>
          {sorting.length > 0 && (
            <button
              type="button"
              onClick={onClearSorting}
              data-clear-sorting
              title={`当前排序：${sorting
                .map(
                  (rule, idx) =>
                    `${idx + 1}. ${sortedLabel(rule.id)} ${rule.desc ? '降序' : '升序'}`
                )
                .join('；')}（点击清除排序）`}
              aria-label="清除排序"
              className="rounded px-1.5 py-0.5 text-meta leading-4 font-medium text-accent transition-colors hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              清除
            </button>
          )}
        </div>
        {sorting.length > 0 && (
          <ul className="space-y-1">
            {sorting.map((rule, idx) => (
              <li
                key={rule.id}
                data-table-config-sort-row={rule.id}
                className="flex min-h-7 items-center gap-1 rounded-md border border-line/60 bg-surface-muted/30 px-1.5 text-meta leading-4 text-ink-secondary"
              >
                <span className="w-3 shrink-0 tabular-nums text-ink-muted">{idx + 1}</span>
                <span className="min-w-0 flex-1 truncate">{sortedLabel(rule.id)}</span>
                <span className="shrink-0 rounded bg-accent-soft px-1 text-meta text-accent">
                  {rule.desc ? '降序' : '升序'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section data-table-config-section="columns" className="space-y-1 border-t border-line/60 pt-1.5">
        <span className="block h-6 px-1 text-meta leading-4 font-semibold text-ink-muted">列</span>
        <div className="space-y-0.5">
          {ordered.map((col) => {
            const key = columnKey(col);
            const visible = !prefs.hidden.includes(key) && !defaultHidden.includes(key);
            const locked = isPrimary(col);
            const canMoveUp = !locked && moveColumn(columns, prefs.order, key, -1) !== null;
            const canMoveDown = !locked && moveColumn(columns, prefs.order, key, 1) !== null;
            return (
              <div
                key={key}
                data-table-config-column={key}
                className="group flex min-h-7 items-center gap-1 rounded-md px-1 transition-colors hover:bg-surface-muted/60"
              >
                <ObjectCheckbox
                  checked={visible}
                  disabled={locked}
                  ariaLabel={`显示${col.label}${fieldMode ? '字段' : '列'}`}
                  onChange={() => toggle(key)}
                />
                <span
                  className={`min-w-0 flex-1 truncate text-meta leading-4 ${
                    visible ? 'text-ink' : 'text-ink-muted'
                  }`}
                >
                  {col.label}
                </span>
                <span className="flex shrink-0 items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                  <button
                    type="button"
                    aria-label={`上移${col.label}`}
                    title="上移"
                    disabled={!canMoveUp}
                    onClick={() => move(key, -1)}
                    className="sg-mini-btn inline-flex shrink-0 items-center justify-center rounded text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink disabled:opacity-30"
                  >
                    <ArrowUp className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`下移${col.label}`}
                    title="下移"
                    disabled={!canMoveDown}
                    onClick={() => move(key, 1)}
                    className="sg-mini-btn inline-flex shrink-0 items-center justify-center rounded text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink disabled:opacity-30"
                  >
                    <ArrowDown className="h-3 w-3" aria-hidden="true" />
                  </button>
                </span>
              </div>
            );
          })}
        </div>
        <div className="space-y-1 border-t border-line/60 pt-1.5">
          {onOpenFieldConfig && (
            <button
              type="button"
              data-open-field-config
              onClick={() => {
                onClose();
                onOpenFieldConfig();
              }}
              className="flex h-7 w-full items-center gap-1.5 rounded-md border border-line bg-surface px-2 text-meta leading-4 text-ink-secondary transition-colors hover:border-line-strong hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
            >
              <Columns3 className="h-3.5 w-3.5" aria-hidden="true" />
              编辑对象字段
            </button>
          )}
          <button
            type="button"
            data-table-reset-widths
            disabled={!hasCustomWidths}
            title="把列宽恢复为默认比例（列顺序 / 显隐 / 排序不变）"
            onClick={() => {
              if (!hasCustomWidths) return;
              const { widths: _drop, ...rest } = prefs;
              onPrefsChange(rest);
            }}
            className="flex h-7 w-full items-center gap-1.5 rounded-md border border-line bg-surface px-2 text-meta leading-4 text-ink-secondary transition-colors hover:border-line-strong hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
            恢复默认列宽
          </button>
          <button
            type="button"
            data-table-columns-reset
            onClick={() => onPrefsChange(defaultPrefs(columns))}
            className="flex h-7 w-full items-center gap-1.5 rounded-md border border-line bg-surface px-2 text-meta leading-4 text-ink-secondary transition-colors hover:border-line-strong hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            恢复默认
          </button>
          <p data-table-resize-hint className="px-0.5 pb-0.5 text-meta leading-4 text-ink-muted">
            拖动表头右缘调宽，双击手柄恢复该列
          </p>
        </div>
      </section>
    </div>
  );
}

/**
 * 与「筛选」同层级的表格配置入口（Item 79）：
 * - 桌面：Popover 弹层（portal 到 body，不被表格裁剪）；
 * - 手机：MobileSheet（与 ListTools 筛选同一形态）；
 * - 无表格注册（如 MediaView / 看板视图）时不渲染。
 */
export function TableConfigControl() {
  const ctx = useContext(TableConfigContext);
  const descriptor = ctx?.descriptor;
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const isMobile = useMobileViewport();

  useEffect(() => {
    if (!descriptor?.configurable) setOpen(false);
  }, [descriptor?.configurable]);

  if (!descriptor || !descriptor.configurable) return null;

  const defaultHiddenKeys = defaultPrefs(descriptor.columns).hidden;
  const hiddenCustom = descriptor.prefs.hidden.filter(
    (key) => !defaultHiddenKeys.includes(key) && !descriptor.defaultHidden.includes(key)
  ).length;
  const active = descriptor.sorting.length > 0 || hiddenCustom > 0;
  const close = () => setOpen(false);
  const panel = <TableConfigPanel {...descriptor} onClose={close} />;

  return (
    <div className="relative shrink-0" data-table-config-control>
      <button
        ref={triggerRef}
        type="button"
        data-table-config-trigger
        aria-label="表格设置"
        title="表格设置（列配置 / 排序）"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className={`${CONTROL_TOKENS.trigger} ${open ? 'border-accent/60 bg-accent-soft text-accent' : ''}`}
      >
        <Columns3 className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">表格设置</span>
        {active && <span className="h-1.5 w-1.5 rounded-full bg-accent-solid" aria-hidden="true" />}
      </button>
      {isMobile ? (
        <MobileSheet
          open={open}
          onClose={close}
          title="表格设置"
          ariaLabel="表格设置"
          dataAttributes={{ 'data-table-config-panel': '', 'data-table-column-config': '' }}
        >
          {panel}
        </MobileSheet>
      ) : (
        <Popover
          open={open}
          onClose={close}
          anchorRef={triggerRef}
          id={panelId}
          role="dialog"
          ariaLabel="表格设置"
          side="bottom"
          align="end"
          minWidth={220}
          maxHeight={460}
          dataAttributes={{ 'data-table-config-panel': '', 'data-table-column-config': '' }}
          className="sg-popover flex w-56 flex-col"
        >
          <div className="flex shrink-0 items-center justify-between gap-1 border-b border-line/70 px-2 py-1.5">
            <span className="text-meta leading-4 font-semibold text-ink">表格设置</span>
            <button
              type="button"
              data-table-config-collapse
              aria-label="收起表格设置"
              title="收起"
              onClick={close}
              className="sg-side-collapse inline-flex shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-1.5">{panel}</div>
        </Popover>
      )}
    </div>
  );
}
