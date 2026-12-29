import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KEYBOARD_CHROME_GRACE_MS,
  clampKeyboardInset,
  computeKeyboardInset,
  computeRevealDelta,
  detectMobilePlatform,
  isEditableDescriptor,
  isEditableFocusTarget,
  isTextEntryInputType,
  rawKeyboardHeight,
  shouldKeyboardChromeCollapse,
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

test('clampKeyboardInset caps stale/orientation-transient insets to 60% of viewport', () => {
  // 正常键盘高度（iOS 844 视口 + 安全区）不受影响
  assert.equal(clampKeyboardInset(300, 844), 300);
  assert.equal(clampKeyboardInset(266, 844), 266);
  // 旋转 / 视口瞬时错报：inset ≥ 视口高度会把 shell 内容区压成 0（整屏只剩 canvas）
  assert.equal(clampKeyboardInset(810, 844), Math.round(844 * 0.6));
  assert.equal(clampKeyboardInset(454, 390), Math.round(390 * 0.6));
  assert.equal(clampKeyboardInset(-20, 844), 0);
  assert.equal(clampKeyboardInset(Number.NaN, 844), 0);
  assert.equal(clampKeyboardInset(300, 0), 300);
});

test('isTextEntryInputType / isEditableDescriptor: 只有会弹软键盘的控件算可输入焦点', () => {
  for (const type of [null, '', 'text', 'search', 'email', 'url', 'tel', 'password', 'number', 'TEXT']) {
    assert.equal(isTextEntryInputType(type), true, `type=${String(type)} 应拉起键盘`);
  }
  // iOS Safari 点按后仍保持焦点但不弹键盘的控件 → 不算（否则 chrome 永久收起）
  for (const type of ['checkbox', 'radio', 'button', 'submit', 'file', 'range', 'color', 'date', 'time', 'hidden']) {
    assert.equal(isTextEntryInputType(type), false, `type=${type} 不弹键盘`);
  }
  assert.equal(isEditableDescriptor({ tagName: 'TEXTAREA' }), true);
  assert.equal(isEditableDescriptor({ tagName: 'INPUT', inputType: 'text' }), true);
  assert.equal(isEditableDescriptor({ tagName: 'INPUT', inputType: null }), true);
  assert.equal(isEditableDescriptor({ tagName: 'INPUT', inputType: 'checkbox' }), false);
  assert.equal(isEditableDescriptor({ tagName: 'SELECT' }), false);
  assert.equal(isEditableDescriptor({ tagName: 'DIV', contenteditableAttr: 'true' }), true);
  assert.equal(isEditableDescriptor({ tagName: 'DIV', contenteditableAttr: '' }), true);
  assert.equal(isEditableDescriptor({ tagName: 'DIV' }), false);
});

/**
 * 回归：线上 r18「整屏 / 大块黑屏」根因 ——
 * iOS Safari 下滑/滚动收起键盘后焦点仍留在 textarea（或点按 select/checkbox 保持焦点），
 * visualViewport 已回到满高（inset = 0），但旧判定 `editableFocused || inset > 0` 仍为 true，
 * `html[data-keyboard-open='true']` 挂死在 <html> 上：底部 Tab Bar / 首页卡片 / 标题被
 * `display:none !important` 隐藏，首页只剩 composer；暗色主题 canvas = #000 即整屏纯黑。
 */
test('shouldKeyboardChromeCollapse: 键盘出现过又收起后不再收起 chrome（黑屏回归）', () => {
  // 正常：手机 + 键盘在屏 → 收起
  assert.equal(
    shouldKeyboardChromeCollapse({ viewportWidth: 390, editableFocused: true, keyboardInset: 300 }),
    true
  );
  // 正常：桌面永不收起
  assert.equal(
    shouldKeyboardChromeCollapse({ viewportWidth: 1440, editableFocused: true, keyboardInset: 300 }),
    false
  );
  // 正常：无焦点无键盘 → 不收起
  assert.equal(
    shouldKeyboardChromeCollapse({ viewportWidth: 390, editableFocused: false, keyboardInset: 0 }),
    false
  );
  // 正常：刚聚焦、键盘还没上报（宽限期内）→ 先收起，等键盘接管
  assert.equal(
    shouldKeyboardChromeCollapse({
      viewportWidth: 390,
      editableFocused: true,
      keyboardInset: 0,
      keyboardSeen: false,
      focusedForMs: 50,
    }),
    true
  );
  // 回归：键盘已出现过又收起（焦点仍挂在 textarea，inset 回到 0）→ 必须放回 chrome
  assert.equal(
    shouldKeyboardChromeCollapse({
      viewportWidth: 390,
      editableFocused: true,
      keyboardInset: 0,
      keyboardSeen: true,
      focusedForMs: 10,
    }),
    false
  );
  // 回归：键盘始终没来（硬件键盘 / 程序化聚焦）→ 宽限期结束放回 chrome
  assert.equal(
    shouldKeyboardChromeCollapse({
      viewportWidth: 390,
      editableFocused: true,
      keyboardInset: 0,
      keyboardSeen: false,
      focusedForMs: KEYBOARD_CHROME_GRACE_MS,
    }),
    false
  );
  // 键盘已在屏（inset > 0）时即便 keyboardSeen 未置位也收起
  assert.equal(
    shouldKeyboardChromeCollapse({
      viewportWidth: 390,
      editableFocused: false,
      keyboardInset: 266,
      keyboardSeen: false,
    }),
    true
  );
});

test('isEditableFocusTarget: 无 DOM 环境安全返回 false', () => {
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
