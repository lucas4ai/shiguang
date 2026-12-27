/**
 * Shared typography scale for list pages (待办 / 全部对象 / 各对象类型页).
 *
 * Single source of truth so page headers, group headers, rows and meta text
 * never drift apart into ad-hoc text-2xl/text-xs magic numbers again.
 */
export const TYPE_SCALE = {
  /** Page-level h2: 19px semibold, clean balanced spacing. */
  pageTitle: 'text-[18px] leading-5 sm:text-[19px] sm:leading-6 font-semibold tracking-normal',
  /** Page-level icon next to the h2: 18px. */
  pageIcon: 'w-4 h-4 sm:w-[18px] sm:h-[18px]',
  /** Page description line: 13px secondary ink. */
  pageDesc: 'text-[13px] leading-5 text-ink-secondary',
  /** Quick-add input line: 14px, comfortable reading. */
  quickAddInput: 'text-[14px] leading-5 tracking-normal',
  /** Quick-add submit button: 12px. */
  quickAddButton: 'text-[12px]',
  /** Group / board-column header: 12px font-semibold, muted. */
  groupHeader: 'text-[12px] leading-4 font-semibold tracking-normal text-ink-muted',
  /** Card / row title: 14.5px medium for natural readability. */
  cardTitle: 'text-[14.5px] leading-5 font-medium tracking-normal',
  /** Row meta (dates / priority / subtask counters / tags): 11.5px. */
  rowMeta: 'text-[11.5px] leading-4',
  /** Compact row/card padding so density matches across list and board. */
  rowPadding: 'px-3 py-2.5',
} as const;
