import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeKeyboardInset,
  computeRevealDelta,
  detectMobilePlatform,
  isEditableFocusTarget,
  rawKeyboardHeight,
} from './mobileKeyboard';

test('detectMobilePlatform: iPhone / iPad / Android / desktop', () => {
  assert.equal(
    detectMobilePlatform({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
    }),
    'ios'
  );
  assert.equal(
    detectMobilePlatform({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      platform: 'MacIntel',
      maxTouchPoints: 5,
    }),
    'ios'
  );
  assert.equal(
    detectMobilePlatform({
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120',
    }),
    'android'
  );
  assert.equal(
    detectMobilePlatform({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120',
      platform: 'Win32',
      maxTouchPoints: 0,
    }),
    'desktop'
  );
});

test('rawKeyboardHeight follows Orca pOe: innerHeight - (vv.height + offsetTop)', () => {
  assert.equal(rawKeyboardHeight(844, { height: 544, offsetTop: 0 }), 300);
  assert.equal(rawKeyboardHeight(844, { height: 464, offsetTop: 80 }), 300);
  assert.equal(rawKeyboardHeight(844, { height: 844, offsetTop: 0 }), 0);
  // 页面被顶过头时不为负
  assert.equal(rawKeyboardHeight(844, { height: 900, offsetTop: 0 }), 0);
});

test('rawKeyboardHeight ignores pinched / zoomed visualViewport (scale > 1.05)', () => {
  assert.equal(rawKeyboardHeight(844, { height: 500, offsetTop: 0, scale: 1.5 }), 0);
  assert.equal(rawKeyboardHeight(844, { height: 544, offsetTop: 0, scale: 1.05 }), 300);
  assert.equal(rawKeyboardHeight(844, { height: 544, offsetTop: 0, scale: 1 }), 300);
});

test('computeKeyboardInset: iOS subtracts safe-area-bottom, Android raw, desktop 0', () => {
  assert.equal(computeKeyboardInset({ rawKeyboardHeight: 300, platform: 'ios', safeAreaBottom: 34 }), 266);
  assert.equal(computeKeyboardInset({ rawKeyboardHeight: 300, platform: 'ios', safeAreaBottom: 0 }), 300);
  assert.equal(computeKeyboardInset({ rawKeyboardHeight: 300, platform: 'ios', safeAreaBottom: 400 }), 0);
  assert.equal(computeKeyboardInset({ rawKeyboardHeight: 300, platform: 'android', safeAreaBottom: 34 }), 300);
  assert.equal(computeKeyboardInset({ rawKeyboardHeight: 300, platform: 'desktop' }), 0);
  assert.equal(computeKeyboardInset({ rawKeyboardHeight: 0, platform: 'ios', safeAreaBottom: 34 }), 0);
});

test('computeRevealDelta: already visible / below / above / taller than band', () => {
  const container = { top: 100, bottom: 500 };
  // 已完整落在交集带内 → 0
  assert.equal(computeRevealDelta(container, { top: 200, bottom: 260 }, 80, 544), 0);
  // 底边超出可视带（被键盘遮挡）→ 只补差值
  assert.equal(computeRevealDelta(container, { top: 460, bottom: 520 }, 80, 500), 20);
  // 键盘带比容器更矮：交集底边 544→ container 500；带 480 时按 480 裁
  assert.equal(computeRevealDelta({ top: 100, bottom: 600 }, { top: 460, bottom: 520 }, 0, 480), 40);
  // 顶边在可视带上方 → 负 delta
  assert.equal(computeRevealDelta(container, { top: 60, bottom: 140 }, 120, 544), -60);
  // 元素比可视带还高 → 不滚（避免整块顶走）
  assert.equal(computeRevealDelta({ top: 100, bottom: 300 }, { top: 80, bottom: 500 }, 100, 300), 0);
  // 无交集可视带 → 0
  assert.equal(computeRevealDelta(container, { top: 200, bottom: 300 }, 600, 544), 0);
});

test('isEditableFocusTarget: input/textarea/select/contenteditable only', () => {
  const fake = (tagName: string, attrs: Record<string, string> = {}, contentEditable = false) =>
    ({
      tagName,
      getAttribute: (name: string) => attrs[name] ?? null,
      isContentEditable: contentEditable,
    }) as unknown as Element;
  // node 环境没有 HTMLElement，isEditableFocusTarget 会安全返回 false。
  assert.equal(isEditableFocusTarget(fake('TEXTAREA')), false);
  if (typeof HTMLElement !== 'undefined') {
    assert.equal(isEditableFocusTarget(document.createElement('textarea')), true);
    assert.equal(isEditableFocusTarget(document.createElement('button')), false);
  }
});
