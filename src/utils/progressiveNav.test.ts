import test from 'node:test';
import assert from 'node:assert/strict';
import { computeProgressiveNavLayout, getNextTabIndex } from './progressiveNav';

test('computeProgressiveNavLayout displays all items when horizontal width is sufficient', () => {
  const res = computeProgressiveNavLayout({
    itemWidths: [64, 64, 64, 64, 64],
    availableWidth: 420,
    moreButtonWidth: 72,
    gap: 8,
  });
  assert.deepEqual(res, { visibleCount: 5, hasOverflow: false });
});

test('computeProgressiveNavLayout progressively folds trailing items as viewport shrinks', () => {
  const resTablet = computeProgressiveNavLayout({
    itemWidths: [64, 64, 64, 64, 64],
    availableWidth: 320,
    moreButtonWidth: 72,
    gap: 8,
  });
  // Budget for items = 320 - 72 - 8 = 240; 3 items = 64*3 + 16 = 208 <= 240; 4 items = 280 > 240
  assert.deepEqual(resTablet, { visibleCount: 3, hasOverflow: true });

  const resMobile = computeProgressiveNavLayout({
    itemWidths: [60, 60, 60, 60, 60],
    availableWidth: 210,
    moreButtonWidth: 68,
    gap: 4,
  });
  // Budget = 210 - 68 - 4 = 138; 2 items = 124 <= 138
  assert.deepEqual(resMobile, { visibleCount: 2, hasOverflow: true });
});

test('computeProgressiveNavLayout honors minVisible on ultra-narrow widths', () => {
  const res = computeProgressiveNavLayout({
    itemWidths: [64, 64, 64],
    availableWidth: 80,
    moreButtonWidth: 64,
    gap: 4,
    minVisible: 1,
  });
  assert.deepEqual(res, { visibleCount: 1, hasOverflow: true });
});

test('getNextTabIndex wraps ArrowLeft/ArrowRight and handles Home/End', () => {
  assert.equal(getNextTabIndex(0, 'ArrowLeft', 5), 4);
  assert.equal(getNextTabIndex(4, 'ArrowRight', 5), 0);
  assert.equal(getNextTabIndex(2, 'Home', 5), 0);
  assert.equal(getNextTabIndex(1, 'End', 5), 4);
  assert.equal(getNextTabIndex(1, 'Enter', 5), null);
});
