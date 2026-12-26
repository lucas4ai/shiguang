/**
 * Pure helpers shared by the calendar shell (`Calendar.tsx`) and its sources.
 * No React / DOM imports — everything here is unit-testable.
 */
import type { ShiguangObject } from '@shiguang/core';

export interface VisibleSlice {
  /** Items rendered as inline chips (≤ maxPerDay). */
  visible: ShiguangObject[];
  /** Count collapsed into the `+N` overflow row. */
  hidden: number;
}

/** Splits a day's items into inline chips and the `+N` overflow count. */
export function sliceVisibleItems(
  items: readonly ShiguangObject[],
  maxPerDay: number
): VisibleSlice {
  const limit = Math.max(0, maxPerDay);
  return {
    visible: items.slice(0, limit),
    hidden: Math.max(0, items.length - limit),
  };
}
