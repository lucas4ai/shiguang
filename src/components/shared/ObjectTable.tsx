import React, { useEffect, useId, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Columns3, RotateCcw } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import { STATUS_SEMANTICS, resolveStatus } from '../../design/statusSemantics';
import {
  STATUS_TONE_CLASS,
  DESIGN_TYPE_SCALE,
  RADIUS,
  OBJECT_SPACING,
  CONTROL_TOKENS,
} from '../../design/designTokens';
import { ObjectCheckbox } from './ObjectCheckbox';
import { Popover } from './Popover';

/**
 * 光格系彩色 chip（对象 UI 反馈 R6/R7/R10）：不同字段类型各有自己的视觉语言，
 * 不再千篇一律的灰色 MetaChip。
 *
 * - tag chip：按标签名稳定散列到 6 个色相（tag 名一样色一样，跨列表稳定）；
 * - category chip：语义色 soft 底徽章（Bill 分类 / Contact 分类 / Note 分类）；
 * - priority dot：色点 + 文字（urgent=红 / high=橙 / normal=无 / low=弱化）；
 * - status：复用 STATUS_SEMANTICS 的语义色点（`StatusBadge` 的表格窄版）。
 */

/** 6 个 tag 色相（浅色 soft 底 + 深色自动变体的 Tailwind 任意值类）。 */
const TAG_CHIP_PALETTE = [
  'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/25',
  'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25',
  'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/25',
  'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25',
  'bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 border-cyan-500/25',
] as const;

/** 稳定字符串散列（FNV-1a），同一个 tag 永远落同一个色相。 */
function tagHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function tagChipClass(tag: string): string {
  return TAG_CHIP_PALETTE[tagHash(tag) % TAG_CHIP_PALETTE.length];
}

/** 表格内 tag chip：`#tag` 彩色胶囊（语义与 TagRow 一致，色彩区分不同标签）。 */
export function TagChips({
  tags,
  max = 3,
  ariaLabel = '标签',
}: {
  tags: readonly string[];
  max?: number;
  ariaLabel?: string;
}) {
  if (tags.length === 0) return <span className="text-ink-muted/50">—</span>;
  const visible = tags.slice(0, max);
  const overflow = tags.slice(max);
  return (
    <span
      className={`inline-flex min-w-0 max-w-full items-center overflow-hidden ${OBJECT_SPACING.chipGap}`}
      role="list"
      aria-label={ariaLabel}
    >
      {visible.map((tag) => (
        <span
          key={tag}
          role="listitem"
          title={`#${tag}`}
          className={`inline-flex max-w-[120px] shrink-0 items-center rounded-full border px-1.5 py-px text-meta leading-4 whitespace-nowrap ${tagChipClass(tag)}`}
        >
          <span className="truncate"># {tag}</span>
        </span>
      ))}
      {overflow.length > 0 && (
        <span
          role="listitem"
          className="text-meta tabular-nums text-ink-muted"
          title={overflow.map((t) => `#${t}`).join('、')}
        >
          +{overflow.length}
        </span>
      )}
    </span>
  );
}

/** 分类 / 周期 / 位置等"归属性"字段：soft 底徽章（无色相语义 → 中性蓝灰）。 */
export function CategoryChip({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className="inline-flex max-w-[140px] items-center rounded-full border border-line-strong/70 bg-surface-muted px-1.5 py-px text-meta leading-4 text-ink-secondary whitespace-nowrap"
    >
      <span className="truncate">{children}</span>
    </span>
  );
}

const PRIORITY_DOT: Record<string, { dot: string; text: string } | null> = {
  urgent: { dot: 'bg-status-danger', text: 'text-status-danger font-medium' },
  high: { dot: 'bg-status-warning', text: 'text-status-warning font-medium' },
  normal: null,
  low: { dot: 'bg-status-muted', text: 'text-ink-muted' },
};

/** 优先级色点 + 文字；normal 折叠为「常规」弱化文本（不给色点，降噪）。 */
export function PriorityCell({
  priority,
  labels,
}: {
  priority: string;
  labels: Record<string, string>;
}) {
  const conf = PRIORITY_DOT[priority] ?? null;
  if (!conf) return <span className="text-ink-muted/70">{labels[priority] ?? priority}</span>;
  return (
    <span className={`inline-flex items-center gap-1 text-meta leading-4 ${conf.text}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${conf.dot}`} aria-hidden="true" />
      {labels[priority] ?? priority}
    </span>
  );
}

/** 语义状态窄版（StatusBadge 的表格格）：语义色点 + 标签，无边框。 */
export function StatusCell({ specUrn, status }: { specUrn: string; status: string }) {
  const semantic = resolveStatus(specUrn, status);
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-meta leading-4 text-ink-secondary">
      <span
        className={`h-1.5 w-1.5 rounded-full ${STATUS_TONE_CLASS[semantic.tone] ?? STATUS_TONE_CLASS.neutral}`}
        aria-hidden="true"
      />
      {semantic.label}
    </span>
  );
}

/** hasStatus 派生（表格行复用：media/clip 用 reviewed_at 派生已/未回看）。 */
export function hasStatusSemantics(specUrn: string): boolean {
  return Boolean(STATUS_SEMANTICS[specUrn]);
}

export interface ObjectTableColumn<T extends ShiguangObject = ShiguangObject> {
  /** Stable field key (defaults to label); used by column configuration persistence. */
  key?: string;
  /** Column header text. */
  label: string;
  /** Secondary fields are hidden by default; users can enable them in 字段配置. */
  secondary?: boolean;
  /** Marks the primary column (标题/名称/姓名 detected automatically; custom tables can opt in). */
  primary?: boolean;
  /** Relative CSS width hint (e.g. '28%'); rest columns share remaining width evenly. */
  width?: string;
  /** Numeric columns align right with tabular-nums. */
  align?: 'left' | 'right';
  /** Cell renderer. */
  render: (obj: T) => React.ReactNode;
  /** Plain-text full value for hover tooltip (truncated cells show full text). */
  cellTitle?: (obj: T) => string | undefined;
  /** Export semantics (not rendered). */
  ariaLabel?: string;
}

export interface ObjectTableProps<T extends ShiguangObject = ShiguangObject> {
  columns: ReadonlyArray<ObjectTableColumn<T>>;
  rows: readonly T[];
  rowKey: (obj: T) => string;
  onRowOpen: (obj: T) => void;
  /** `data-*` anchor prefix (e.g. `todo-table`). */
  name: string;
  /** Empty state text when filter yields nothing. */
  emptyText?: string;
  /** Expanded row predicate (hierarchical subtasks). */
  isExpanded?: (obj: T) => boolean;
  /** Expanded row content inserted below parent row. */
  renderExpanded?: (obj: T) => React.ReactNode;
  /** Enable user column configuration (字段配置 popover). Defaults to true. */
  configurable?: boolean;
  /** localStorage key; defaults to `shiguang_columns_<name>`. */
  configStorageKey?: string;
}

const PRIMARY_COLUMN_LABELS = new Set(['标题', '名称', '姓名']);
const COLUMN_CONFIG_PREFIX = 'shiguang_columns_';

export interface ColumnPrefs {
  order: string[];
  hidden: string[];
}

function columnKey<T extends ShiguangObject>(col: ObjectTableColumn<T>): string {
  return col.key ?? col.label;
}

function isPrimary<T extends ShiguangObject>(col: ObjectTableColumn<T>): boolean {
  return col.primary === true || PRIMARY_COLUMN_LABELS.has(col.label);
}

export function normalizeColumnOrder<T extends ShiguangObject>(
  columns: ReadonlyArray<ObjectTableColumn<T>>,
  order: ReadonlyArray<string>
): string[] {
  const primary = columns.find(isPrimary);
  if (!primary) return [...order];
  const primaryKey = columnKey(primary);
  return [primaryKey, ...order.filter((key) => key !== primaryKey)];
}

export function moveColumn<T extends ShiguangObject>(
  columns: ReadonlyArray<ObjectTableColumn<T>>,
  order: ReadonlyArray<string>,
  key: string,
  delta: -1 | 1
): string[] | null {
  const normalized = normalizeColumnOrder(columns, order);
  const col = columns.find((c) => columnKey(c) === key);
  if (!col || isPrimary(col)) return null;
  const idx = normalized.indexOf(key);
  if (idx < 0) return null;
  const minIndex = columns.some(isPrimary) ? 1 : 0;
  const target = idx + delta;
  if (target < minIndex || target >= normalized.length) return null;
  const next = [...normalized];
  const [item] = next.splice(idx, 1);
  if (item === undefined) return null;
  next.splice(target, 0, item);
  return next;
}

export function defaultPrefs<T extends ShiguangObject>(
  columns: ReadonlyArray<ObjectTableColumn<T>>
): ColumnPrefs {
  return {
    order: normalizeColumnOrder(columns, columns.map(columnKey)),
    hidden: columns.filter((c) => c.secondary && !isPrimary(c)).map(columnKey),
  };
}

/** Primary field column (标题/名称/姓名) always first and left-aligned. */
export function orderObjectTableColumns<T extends ShiguangObject>(
  columns: ReadonlyArray<ObjectTableColumn<T>>
): ReadonlyArray<ObjectTableColumn<T>> {
  const idx = columns.findIndex(isPrimary);
  if (idx <= 0) return columns;
  const next = [...columns];
  const [primary] = next.splice(idx, 1);
  if (primary) next.unshift(primary);
  return next;
}

export function loadColumnPrefs<T extends ShiguangObject>(
  storageKey: string,
  columns: ReadonlyArray<ObjectTableColumn<T>>
): ColumnPrefs {
  const keys = columns.map(columnKey);
  const fallback = defaultPrefs(columns);
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ColumnPrefs>;
    const storedOrder = Array.isArray(parsed.order)
      ? parsed.order.filter((k): k is string => typeof k === 'string' && keys.includes(k))
      : [];
    const order = normalizeColumnOrder(columns, [
      ...storedOrder,
      ...keys.filter((k) => !storedOrder.includes(k)),
    ]);
    const hidden = Array.isArray(parsed.hidden)
      ? parsed.hidden
          .filter((k): k is string => typeof k === 'string' && keys.includes(k))
          .filter((k) => !isPrimary(columns.find((c) => columnKey(c) === k)!))
      : fallback.hidden;
    return { order, hidden };
  } catch {
    return fallback;
  }
}

/** Shared table column configuration popover (R7): checkboxes + reorder + reset. */
function ColumnConfigButton<T extends ShiguangObject>({
  columns,
  prefs,
  onPrefsChange,
}: {
  columns: ReadonlyArray<ObjectTableColumn<T>>;
  prefs: ColumnPrefs;
  onPrefsChange: (next: ColumnPrefs) => void;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  const ordered = normalizeColumnOrder(columns, prefs.order)
    .map((k) => columns.find((c) => columnKey(c) === k))
    .filter((c): c is ObjectTableColumn<T> => Boolean(c));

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

  return (
    <div className="relative shrink-0" data-table-column-config>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label="配置表格字段"
        title="配置表格字段"
        onClick={() => setOpen((v) => !v)}
        className={`${CONTROL_TOKENS.trigger} ${open ? 'border-accent/60 bg-accent-soft text-accent' : ''}`}
      >
        <Columns3 className="h-3.5 w-3.5" aria-hidden="true" />
        <span>字段</span>
      </button>
      {/* R10：弹层 portal 到 body + fixed 定位，不再被表格容器 overflow-hidden 裁剪。 */}
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={triggerRef}
        id={panelId}
        role="dialog"
        ariaLabel="配置表格字段"
        align="end"
        side="bottom"
        offset={4}
        maxHeight={320}
        className="w-56 sg-popover p-1"
      >
        <div className="min-h-0">
          {ordered.map((col) => {
            const key = columnKey(col);
            const visible = !prefs.hidden.includes(key);
            const locked = isPrimary(col);
            const canMoveUp = !locked && moveColumn(columns, prefs.order, key, -1) !== null;
            const canMoveDown = !locked && moveColumn(columns, prefs.order, key, 1) !== null;
            return (
              <div
                key={key}
                className="flex items-center gap-1 rounded-md px-1 py-0.5 hover:bg-surface-muted/60"
              >
                <ObjectCheckbox
                  checked={visible}
                  disabled={locked}
                  ariaLabel={`显示${col.label}列`}
                  onChange={() => toggle(key)}
                />
                <span
                  className={`min-w-0 flex-1 truncate text-meta leading-4 ${
                    visible ? 'text-ink' : 'text-ink-muted'
                  }`}
                >
                  {col.label}
                </span>
                <button
                  type="button"
                  aria-label={`上移${col.label}`}
                  title="上移"
                  disabled={!canMoveUp}
                  onClick={() => move(key, -1)}
                  className="rounded p-0.5 text-ink-muted hover:text-ink disabled:opacity-30"
                >
                  <ArrowUp className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  aria-label={`下移${col.label}`}
                  title="下移"
                  disabled={!canMoveDown}
                  onClick={() => move(key, 1)}
                  className="rounded p-0.5 text-ink-muted hover:text-ink disabled:opacity-30"
                >
                  <ArrowDown className="h-3 w-3" />
                </button>
              </div>
            );
          })}
        </div>
        <div className="mt-1 border-t border-line pt-1">
          <button
            type="button"
            onClick={() => onPrefsChange(defaultPrefs(columns))}
            className="flex h-8 w-full items-center gap-1.5 rounded-md px-2 text-meta text-ink-secondary hover:bg-surface-muted"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            恢复默认
          </button>
        </div>
      </Popover>
    </div>
  );
}

/**
 * 全对象多列表格骨架（R4/R6/R7）：
 * - 桌面（≥md）：`table-fixed` + 百分比列宽 + 单元格 truncate，默认不出现横向滚动条；
 * - hover 单元格看全文（`cellTitle`）；次要列默认隐藏，可在字段配置里勾选显示；
 * - 字段配置 popover：勾选显示/隐藏、上下重排、恢复默认，按对象持久化 localStorage；
 * - 手机（<md）：表格隐藏，由调用方渲染卡片降级。
 */
export function ObjectTable<T extends ShiguangObject>({
  columns,
  rows,
  rowKey,
  onRowOpen,
  name,
  emptyText = '没有匹配的记录',
  isExpanded,
  renderExpanded,
  configurable = true,
  configStorageKey,
}: ObjectTableProps<T>) {
  const storageKey = configStorageKey ?? `${COLUMN_CONFIG_PREFIX}${name}`;
  const columnsSig = columns.map(columnKey).join('|');
  const [prefs, setPrefs] = useState<ColumnPrefs>(() => loadColumnPrefs(storageKey, columns));

  useEffect(() => {
    setPrefs(loadColumnPrefs(storageKey, columns));
    // columnsSig tracks column key/order changes; avoids identity-only reruns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey, columnsSig]);

  const updatePrefs = (next: ColumnPrefs) => {
    setPrefs(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    }
  };

  const primary = orderObjectTableColumns(columns).find(isPrimary);
  const orderedRest = prefs.order
    .map((k) => columns.find((c) => columnKey(c) === k))
    .filter((c): c is ObjectTableColumn<T> => Boolean(c) && !isPrimary(c!));
  const visibleRest = orderedRest.filter((c) => !prefs.hidden.includes(columnKey(c)));
  const activeColumns = [
    ...(primary ? [primary] : []),
    ...visibleRest,
  ];
  const safeColumns = activeColumns.length > 0 ? activeColumns : columns.slice(0, 1);
  const primaryWidth =
    safeColumns.length <= 1 ? '100%' : (safeColumns[0]?.width ?? '30%');
  const restWidth =
    safeColumns.length > 1 ? `${(70 / (safeColumns.length - 1)).toFixed(2)}%` : undefined;

  return (
    <div
      className="relative hidden min-w-0 overflow-hidden rounded-xl border border-line bg-surface shadow-[var(--sg-shadow-card)] md:block"
      data-object-table={name}
    >
      {configurable && (
        <div className="absolute right-2 top-1 z-10">
          <ColumnConfigButton
            columns={columns}
            prefs={prefs}
            onPrefsChange={updatePrefs}
          />
        </div>
      )}
      <div className="min-w-0 overflow-hidden">
        <table className="w-full table-fixed text-left">
          <colgroup>
            {safeColumns.map((col, idx) => (
              <col
                key={columnKey(col)}
                style={{ width: idx === 0 ? primaryWidth : (col.width ?? restWidth) }}
              />
            ))}
          </colgroup>
          <thead>
            <tr className="border-b border-line bg-surface-muted/50">
              {safeColumns.map((col, idx) => (
                <th
                  key={columnKey(col)}
                  scope="col"
                  title={col.ariaLabel ?? col.label}
                  className={`whitespace-nowrap ${OBJECT_SPACING.tableCellX} ${OBJECT_SPACING.tableHeadY} text-left text-meta font-semibold text-ink-muted ${
                    col.align === 'right' ? 'text-right' : ''
                  } ${
                    configurable && idx === safeColumns.length - 1 ? 'pr-[4.75rem]' : ''
                  }`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line/70">
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={safeColumns.length}
                  className="px-3 py-6 text-center text-meta text-ink-muted"
                >
                  {emptyText}
                </td>
              </tr>
            ) : (
              rows.map((obj) => {
                const expanded =
                  isExpanded?.(obj) === true && typeof renderExpanded === 'function';
                return (
                  <React.Fragment key={rowKey(obj)}>
                    <tr
                      data-object-row={rowKey(obj)}
                      tabIndex={0}
                      onClick={() => onRowOpen(obj)}
                      onKeyDown={(e) => {
                        if (
                          e.key === 'Enter' &&
                          !e.nativeEvent.isComposing &&
                          e.currentTarget === e.target
                        ) {
                          onRowOpen(obj);
                        }
                      }}
                      className="cursor-pointer align-middle transition-colors hover:bg-surface-muted/45 focus-visible:outline-none focus-visible:bg-surface-muted/45 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/30"
                    >
                      {safeColumns.map((col) => {
                        const title = col.cellTitle?.(obj);
                        return (
                          <td
                            key={columnKey(col)}
                            className={`max-w-0 overflow-hidden ${OBJECT_SPACING.tableCellX} ${OBJECT_SPACING.tableCellY} text-left align-middle text-body leading-5 text-ink-secondary ${
                              col.align === 'right' ? 'text-right tabular-nums' : ''
                            }`}
                          >
                            <div
                              className={`min-w-0 ${
                                col.align === 'right' ? '' : 'truncate'
                              }`}
                              title={title}
                            >
                              {col.render(obj)}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                    {expanded && (
                      <tr data-subtask-expanded-row={rowKey(obj)} className="bg-surface-muted/25">
                        <td colSpan={safeColumns.length} className="px-3 pb-2 pt-1">
                          {renderExpanded(obj)}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** 表格列头统一高度节奏（手机卡片降级区的分组标题复用）。 */
export const TABLE_CELL_META = `${DESIGN_TYPE_SCALE.meta} tabular-nums`;

/** 光格卡半径（手机卡片降级区复用）。 */
export const TABLE_CARD_RADIUS = RADIUS.card;
