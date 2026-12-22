export interface ProgressiveOverflowInput {
  itemWidths: number[];
  availableWidth: number;
  moreButtonWidth: number;
  gap?: number;
  minVisible?: number;
}

export interface ProgressiveOverflowResult {
  visibleCount: number;
  hasOverflow: boolean;
}

/**
 * Pure Priority+ layout calculation for a progressive responsive navigation bar:
 * - Shows all tabs when total width fits comfortably.
 * - Reserves `moreButtonWidth` and folds only trailing tabs into the overflow menu
 *   when horizontal space tightens, preventing line-wrapping or horizontal overflow.
 */
export function computeProgressiveNavLayout({
  itemWidths,
  availableWidth,
  moreButtonWidth,
  gap = 4,
  minVisible = 1,
}: ProgressiveOverflowInput): ProgressiveOverflowResult {
  const total = itemWidths.length;
  if (total === 0) {
    return { visibleCount: 0, hasOverflow: false };
  }

  const clampedAvailable = Math.max(0, availableWidth);
  const fullWidth =
    itemWidths.reduce((sum, w) => sum + Math.max(0, w), 0) + gap * Math.max(0, total - 1);

  if (fullWidth <= clampedAvailable + 0.5) {
    return { visibleCount: total, hasOverflow: false };
  }

  const budgetForItems = Math.max(0, clampedAvailable - moreButtonWidth - gap);
  let used = 0;
  let visibleCount = 0;

  for (let i = 0; i < total; i += 1) {
    const w = Math.max(0, itemWidths[i]);
    const nextUsed = i === 0 ? w : used + gap + w;
    if (nextUsed <= budgetForItems + 0.5) {
      used = nextUsed;
      visibleCount += 1;
    } else {
      break;
    }
  }

  const floorCount = Math.min(total, Math.max(0, minVisible));
  if (visibleCount < floorCount) {
    visibleCount = floorCount;
  }

  // Avoid showing a "More (1)" button when that single remaining tab is narrower than the More button itself
  if (visibleCount === total - 1 && itemWidths[total - 1] <= moreButtonWidth + 2 && fullWidth <= clampedAvailable + 2) {
    return { visibleCount: total, hasOverflow: false };
  }

  return {
    visibleCount,
    hasOverflow: visibleCount < total,
  };
}

/**
 * Resolves the next tab index for roving keyboard navigation (ArrowLeft / ArrowRight / Home / End).
 */
export function getNextTabIndex(
  currentIndex: number,
  key: string,
  total: number
): number | null {
  if (total <= 0) return null;
  if (key === 'ArrowRight') return (currentIndex + 1 + total) % total;
  if (key === 'ArrowLeft') return (currentIndex - 1 + total) % total;
  if (key === 'Home') return 0;
  if (key === 'End') return total - 1;
  return null;
}
