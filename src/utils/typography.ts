/**
 * Shared typography scale for list pages (待办 / 全部对象 / 各对象类型页).
 *
 * Single source of truth so page headers, group headers, rows and meta text
 * never drift apart into ad-hoc text-2xl/text-xs magic numbers again.
 */
export const TYPE_SCALE = {
  /** Page-level h2: 20px semibold, one step above card titles. */
  pageTitle: 'text-[20px] leading-7 font-semibold tracking-tight',
  /** Page-level icon next to the h2: 18px. */
  pageIcon: 'w-[18px] h-[18px]',
  /** Page description line: 12.5px secondary ink. */
  pageDesc: 'text-[12.5px] leading-5 text-ink-secondary',
  /** Quick-add input line: 13px, compact height. */
  quickAddInput: 'text-[13px] leading-5',
  /** Quick-add submit button: 12px. */
  quickAddButton: 'text-[12px]',
  /** Group / board-column header: 11px uppercase, wide tracking, muted. */
  groupHeader: 'text-[11px] leading-4 font-semibold uppercase tracking-[0.08em] text-ink-muted',
  /** Card / row title: 14px medium. */
  cardTitle: 'text-[14px] leading-5 font-medium',
  /** Row meta (dates / priority / subtask counters / tags): 11px. */
  rowMeta: 'text-[11px] leading-4',
  /** Compact row/card padding so density matches across list and board. */
  rowPadding: 'px-3 py-2.5',
} as const;
