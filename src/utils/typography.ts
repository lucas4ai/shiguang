/**
 * Shared typography scale for list pages (待办 / 全部对象 / 各对象类型页).
 *
 * Single source of truth so page headers, group headers, rows and meta text
 * never drift apart into ad-hoc text-hero/text-meta magic numbers again.
 */
export const TYPE_SCALE = {
  /** Page-level h2: mobile 18 / desktop 20px semibold. */
  pageTitle: 'text-display leading-7 sm:text-display sm:leading-[30px] font-semibold tracking-normal',
  /** Page-level icon next to the h2: 18-20px. */
  pageIcon: 'w-5 h-5',
  /** Page description line: 13px secondary ink（页面级说明归零，仅保留工具提示）. */
  pageDesc: 'text-body leading-5 text-ink-secondary',
  /** Quick-add input line: 13px, comfortable reading. */
  quickAddInput: 'text-title leading-5 tracking-normal',
  /** Quick-add submit button: 12px. */
  quickAddButton: 'text-meta',
  /** Group / board-column header: 14px medium（区块标题统一 14px）. */
  groupHeader: 'text-section leading-6 font-medium tracking-normal text-ink',
  /** Card / row title: 15px medium（行标题 15 档，R12 笔记类基准）. */
  cardTitle: 'text-title leading-[22px] font-medium tracking-normal',
  /** Row meta (dates / priority / subtask counters / tags): 11-12px. */
  rowMeta: 'text-meta sm:text-meta leading-4',
  /** Compact row/card padding so density matches across list and board. */
  rowPadding: 'px-3 py-2.5 sm:px-4 sm:py-3',
} as const;
