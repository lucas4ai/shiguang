/**
 * Shared typography scale for list pages (待办 / 全部对象 / 各对象类型页).
 *
 * Single source of truth so page headers, group headers, rows and meta text
 * never drift apart into ad-hoc line heights / magic numbers again.
 * 字号与行高唯一数值来源为 `src/index.css @theme --text-*`；此处只组合语义档位，
 * 不覆盖行高（text-display/title/meta 等自带 token 行高，PC 与手机自动同步）。
 * 规范见 `docs/design/typography.md`（Item 89 定稿）。
 */
export const TYPE_SCALE = {
  /** Page-level h2: 22/30 PC · 24/30 手机，semibold. */
  pageTitle: 'text-display font-semibold tracking-normal',
  /** Page-level icon next to the h2: 18-20px. */
  pageIcon: 'w-5 h-5',
  /** Page description line: 13/20 PC · 14/20 手机 secondary ink. */
  pageDesc: 'text-body leading-5 text-ink-secondary',
  /** Quick-add input line: 15/22 PC · 15/21 手机. */
  quickAddInput: 'text-title tracking-normal',
  /** Quick-add submit button: 12/16. */
  quickAddButton: 'text-meta',
  /** Group / board-column header: 17/24 PC · 18/24 手机 medium. */
  groupHeader: 'text-section font-medium tracking-normal text-ink',
  /** Card / row title: 15/22 PC · 15/21 手机 medium. */
  cardTitle: 'text-title font-medium tracking-normal',
  /** Row meta (dates / priority / subtask counters): 12/16. */
  rowMeta: 'text-meta leading-4',
  /** Compact row/card padding so density matches across list and board. */
  rowPadding: 'px-3 py-2.5 sm:px-4 sm:py-3',
} as const;
