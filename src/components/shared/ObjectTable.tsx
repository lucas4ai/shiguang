import React from 'react';
import type { ShiguangObject } from '@shiguang/core';
import { STATUS_SEMANTICS, resolveStatus } from '../../design/statusSemantics';
import { STATUS_TONE_CLASS, DESIGN_TYPE_SCALE, RADIUS, OBJECT_SPACING } from '../../design/designTokens';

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
    <span className={`inline-flex flex-wrap items-center ${OBJECT_SPACING.chipGap}`} role="list" aria-label={ariaLabel}>
      {visible.map((tag) => (
        <span
          key={tag}
          role="listitem"
          title={`#${tag}`}
          className={`inline-flex max-w-[120px] items-center rounded-full border px-1.5 py-px text-meta leading-4 whitespace-nowrap ${tagChipClass(tag)}`}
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
  /** 列头文案。 */
  label: string;
  /** 列宽（CSS grid template / table col class 的宽度语义）。 */
  width?: string;
  /** 单元格渲染。 */
  render: (obj: T) => React.ReactNode;
  /** 导出语义（不渲染）。 */
  ariaLabel?: string;
}

export interface ObjectTableProps<T extends ShiguangObject = ShiguangObject> {
  columns: ReadonlyArray<ObjectTableColumn<T>>;
  rows: readonly T[];
  rowKey: (obj: T) => string;
  onRowOpen: (obj: T) => void;
  /** `data-*` 锚点前缀（如 `todo-table`）。 */
  name: string;
  /** 空态文案（筛选无结果时）。 */
  emptyText?: string;
  /** 行展开态（层级视图）：为 true 时在父行下方插入展开内容行。 */
  isExpanded?: (obj: T) => boolean;
  /** 展开行内容（如子任务树）；渲染为跨所有列的 `<tr>` 紧随父行。 */
  renderExpanded?: (obj: T) => React.ReactNode;
}

/**
 * 全对象多列表格骨架（对象 UI 反馈 R4/R6/R7/R10）：
 * - 桌面（≥md）：真 `<table>`，列头 11px muted + 行 13px，1px 分隔，hover 高亮；
 *   行点击 / Enter 打开详情，焦点环沿用光格 accent；
 * - 手机（<md）：调用方渲染卡片降级（本组件不重复手机卡片，保持单列职责）。
 *
 * 列语义由调用方注入（各对象字段不同），色彩语言统一走本文件 chip 族。
 */
const PRIMARY_COLUMN_LABELS = new Set(['标题', '名称', '姓名']);

/** 统一规则（docs/object-ui-contract.md §10）：主字段列（标题/名称/姓名）恒排首列并左对齐。 */
export function orderObjectTableColumns<T extends ShiguangObject>(
  columns: ReadonlyArray<ObjectTableColumn<T>>
): ReadonlyArray<ObjectTableColumn<T>> {
  const idx = columns.findIndex((col) => PRIMARY_COLUMN_LABELS.has(col.label));
  if (idx <= 0) return columns;
  const next = [...columns];
  const [primary] = next.splice(idx, 1);
  if (primary) next.unshift(primary);
  return next;
}

export function ObjectTable<T extends ShiguangObject>({
  columns,
  rows,
  rowKey,
  onRowOpen,
  name,
  emptyText = '没有匹配的记录',
  isExpanded,
  renderExpanded,
}: ObjectTableProps<T>) {
  const orderedColumns = orderObjectTableColumns(columns);
  return (
    <div className={`hidden overflow-x-auto ${OBJECT_SPACING.tableRadius} border border-line bg-surface md:block`} data-object-table={name}>
      <table className="w-full min-w-max text-left">
        <thead>
          <tr className="border-b border-line bg-surface-muted/60">
            {orderedColumns.map((col) => (
              <th
                key={col.label}
                scope="col"
                title={col.ariaLabel}
                className={`whitespace-nowrap ${OBJECT_SPACING.tableCellX} ${OBJECT_SPACING.tableHeadY} text-left text-meta font-semibold text-ink-muted`}
              >
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line/60">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={orderedColumns.length} className="px-3 py-6 text-center text-meta text-ink-muted">
                {emptyText}
              </td>
            </tr>
          ) : (
            rows.map((obj) => {
              const expanded = isExpanded?.(obj) === true && typeof renderExpanded === 'function';
              return (
                <React.Fragment key={rowKey(obj)}>
                  <tr
                    data-object-row={rowKey(obj)}
                    tabIndex={0}
                    onClick={() => onRowOpen(obj)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.currentTarget === e.target) {
                        onRowOpen(obj);
                      }
                    }}
                    className={`cursor-pointer align-top transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:bg-surface-muted/60 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent/40`}
                  >
                    {orderedColumns.map((col) => (
                      <td
                        key={col.label}
                        className={`max-w-[280px] ${OBJECT_SPACING.tableCellX} ${OBJECT_SPACING.tableCellY} text-left align-top text-body leading-5 text-ink-secondary`}
                      >
                        {col.render(obj)}
                      </td>
                    ))}
                  </tr>
                  {expanded && (
                    <tr data-subtask-expanded-row={rowKey(obj)} className="bg-surface-muted/25">
                      <td colSpan={orderedColumns.length} className="px-3 pb-2 pt-1">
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
  );
}

/** 表格列头统一高度节奏（手机卡片降级区的分组标题复用）。 */
export const TABLE_CELL_META = `${DESIGN_TYPE_SCALE.meta} tabular-nums`;

/** 光格卡半径（手机卡片降级区复用）。 */
export const TABLE_CARD_RADIUS = RADIUS.card;
