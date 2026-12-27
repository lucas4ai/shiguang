/**
 * Shared typography scale for list pages (待办 / 全部对象 / 各对象类型页).
 *
 * Single source of truth so page headers, group headers, rows and meta text
 * never drift apart into ad-hoc text-2xl/text-xs magic numbers again.
 */
export const TYPE_SCALE = {
  /** Page-level h2: mobile 18 / desktop 20px semibold. */
  pageTitle: 'text-[18px] leading-5 sm:text-[20px] sm:leading-7 font-semibold tracking-normal',
  /** Page-level icon next to the h2: 18-20px. */
  pageIcon: 'w-[18px] h-[18px] sm:w-5 sm:h-5',
  /** Page description line: 13px secondary ink（页面级说明归零，仅保留工具提示）. */
  pageDesc: 'text-[13px] leading-5 text-ink-secondary',
  /** Quick-add input line: 13px, comfortable reading. */
  quickAddInput: 'text-[13px] leading-5 tracking-normal',
  /** Quick-add submit button: 12px. */
  quickAddButton: 'text-[12px]',
  /** Group / board-column header: 14px medium（区块标题统一 14px）. */
  groupHeader: 'text-[14px] leading-5 font-medium tracking-normal text-ink',
  /** Card / row title: 13-14px medium（行标题 13-14 档）. */
  cardTitle: 'text-[13px] leading-5 sm:text-[14px] font-medium tracking-normal',
  /** Row meta (dates / priority / subtask counters / tags): 11-12px. */
  rowMeta: 'text-[11px] sm:text-[12px] leading-4',
  /** Compact row/card padding so density matches across list and board. */
  rowPadding: 'px-3 py-2.5 sm:px-4 sm:py-3',
} as const;
