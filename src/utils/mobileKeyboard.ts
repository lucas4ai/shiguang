import { useEffect } from 'react';

/**
 * 移动端键盘适配（ADR-020，语义对齐 Orca mobile-web）。
 *
 * 1. 键盘高度只做「量」：`kb = max(0, innerHeight − (vv.height + vv.offsetTop))`，
 *    缩放（scale > 1.05）时视为 0；写 `--keyboard-inset` 让 app shell 用
 *    `padding-bottom` 过渡，不改 root 高度、不 translate、不 scrollTo。
 * 2. 平台校正：iOS 键盘高度含 home indicator 安全区 → 减 safe-area-bottom；
 *    Android 直接用 kb；桌面恒 0。
 * 3. reveal：焦点元素被键盘/可见带遮挡时，只滚动它所在的 `overflow-y: auto|scroll`
 *    容器（最小 delta，逐级），绝不动 window/document。
 */

export type MobilePlatform = 'ios' | 'android' | 'desktop';

export interface VisualViewportMetrics {
  height: number;
  offsetTop: number;
  scale?: number;
}

export interface RectLike {
  top: number;
  bottom: number;
  height?: number;
}

/** 缩放容忍阈值（超过视为用户双指缩放，忽略键盘高度）。 */
export const KEYBOARD_ZOOM_THRESHOLD = 1.05;

/**
 * 键盘态收起的「等待键盘出现」宽限期（ms）：可输入焦点落下后先用宽限期收起 chrome，
 * 真正的键盘高度（inset > 0）通常在 100–400ms 内到达 visualViewport；宽限期结束仍
 * 没有键盘（硬件键盘 / 程序化聚焦 / 焦点残留）就把 chrome 放回来。
 */
export const KEYBOARD_CHROME_GRACE_MS = 600;

/**
 * 键盘 inset 上限占视口高度的比例：防止旋转 / 视口瞬时错报导致 inset 大于 shell
 * 高度、把 100dvh 外壳的 padding-bottom 撑到内容区高度为 0（整屏只剩 canvas 底色）。
 */
export const KEYBOARD_MAX_VIEWPORT_RATIO = 0.6;

/** 平台判定（与 Orca `xI()` 同源：iPadOS 桌面 UA 用 MacIntel + touch 兜底）。 */
export function detectMobilePlatform(input: {
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
}): MobilePlatform {
  const ua = input.userAgent ?? '';
  if (
    /iP(ad|hone|od)/.test(ua) ||
    (input.platform === 'MacIntel' && (input.maxTouchPoints ?? 0) > 1)
  ) {
    return 'ios';
  }
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

/** Orca `pOe(e)` 语义：键盘高度 = innerHeight − (vv.height + vv.offsetTop)。 */
export function rawKeyboardHeight(
  innerHeight: number,
  vv: VisualViewportMetrics | null | undefined
): number {
  if (!vv) return 0;
  const scale = vv.scale ?? 1;
  if (scale > KEYBOARD_ZOOM_THRESHOLD) return 0;
  return Math.max(0, Math.round(innerHeight - (vv.height + vv.offsetTop)));
}

/** Orca `vx()` 语义：平台校正后的底部 inset。 */
export function computeKeyboardInset(input: {
  rawKeyboardHeight: number;
  platform: MobilePlatform;
  safeAreaBottom?: number;
}): number {
  const kb = Math.max(0, input.rawKeyboardHeight);
  if (input.platform === 'desktop') return 0;
  if (input.platform === 'ios') {
    const safe = Math.max(0, input.safeAreaBottom ?? 0);
    return Math.max(0, Math.round(kb - safe));
  }
  return Math.round(kb);
}

/** 把键盘 inset 夹到视口高度的合理上限（非有限 / 非正视口高度时原样返回）。 */
export function clampKeyboardInset(inset: number, innerHeight: number): number {
  const safe = Math.max(0, Math.round(Number.isFinite(inset) ? inset : 0));
  if (!Number.isFinite(innerHeight) || innerHeight <= 0) return safe;
  return Math.min(safe, Math.round(innerHeight * KEYBOARD_MAX_VIEWPORT_RATIO));
}

/**
 * Orca `Dk(t,e,n)` 语义：把目标元素带入容器可视带的最小滚动 delta。
 * - 元素已完整落在交集带内 → 0；
 * - 元素比可视带还高 → 不滚（避免把整块顶走）；
 * - 否则只补超出底边 / 顶边的差值。
 */
export function computeRevealDelta(
  containerRect: RectLike,
  targetRect: RectLike,
  bandTop: number,
  bandBottom: number
): number {
  const top = Math.max(containerRect.top, bandTop);
  const bottom = Math.min(containerRect.bottom, bandBottom);
  if (bottom <= top) return 0;
  const targetHeight = targetRect.bottom - targetRect.top;
  if (targetHeight <= 0) return 0;
  if (targetHeight > bottom - top) return 0;
  if (targetRect.top >= top && targetRect.bottom <= bottom) return 0;
  return targetRect.bottom > bottom ? targetRect.bottom - bottom : targetRect.top - top;
}

/**
 * R17（Owner 追加 B）：键盘 / 输入聚焦时的移动端 chrome 收起判定。
 * - 仅手机视口（<768px）生效，桌面永不为 true；
 * - 键盘 inset > 0（键盘真的在屏幕上）→ 收起；
 * - 可输入焦点刚落下、visualViewport 还没上报键盘高度 → 在一个宽限期内收起
 *   （`focusedForMs <= KEYBOARD_CHROME_GRACE_MS`），键盘一到就由 inset 接管；
 * - 键盘出现过又收起（iOS 下滑收起键盘 / 滚动收起键盘但焦点仍留在 textarea）→
 *   `keyboardSeen` 为 true，不再收起：否则焦点挂着就会把首页整屏收成只剩 composer，
 *   暗色主题下就是整屏纯黑（r18 线上反馈的「整屏/大块黑屏」根因）。
 * - 用途：隐藏底部 Tab Bar、收起 composer 推荐 chips / 首页上方卡片，让 composer 紧贴键盘上沿。
 */
export function shouldKeyboardChromeCollapse(input: {
  viewportWidth: number;
  editableFocused: boolean;
  keyboardInset: number;
  /** 本次焦点会话里键盘是否真的出现过（inset > 0）。 */
  keyboardSeen?: boolean;
  /** 距本次可输入焦点落下的毫秒数；缺省视为仍在宽限期内。 */
  focusedForMs?: number;
}): boolean {
  if (input.viewportWidth >= 768) return false;
  if (input.keyboardInset > 0) return true;
  if (!input.editableFocused) return false;
  // 键盘已经出现过又收回（焦点残留）：立即放回 chrome，绝不永久收起。
  if (input.keyboardSeen) return false;
  // 焦点刚落下但键盘迟迟不来（硬件键盘 / 非文本控件 / 程序化聚焦）：宽限期后放回。
  if (typeof input.focusedForMs === 'number' && input.focusedForMs >= KEYBOARD_CHROME_GRACE_MS) {
    return false;
  }
  return true;
}

/**
 * 会拉起软键盘的 `<input type>` 白名单（缺省 / 空 type 视作 text）。
 * checkbox / radio / button / file / range / color / date 等控件在 iOS Safari 上
 * 被点按后同样会保持焦点但不弹键盘 —— 不能算作「可输入焦点」。
 */
const TEXT_ENTRY_INPUT_TYPES = new Set([
  '',
  'text',
  'search',
  'email',
  'url',
  'tel',
  'password',
  'number',
]);

export function isTextEntryInputType(type: string | null | undefined): boolean {
  const normalized = (type ?? '').trim().toLowerCase();
  return TEXT_ENTRY_INPUT_TYPES.has(normalized);
}

/** 纯函数版「可输入焦点」判定（便于单测；DOM 包装见 isEditableFocusTarget）。 */
export function isEditableDescriptor(input: {
  tagName: string;
  inputType?: string | null;
  isContentEditable?: boolean;
  contenteditableAttr?: string | null;
}): boolean {
  const tag = input.tagName.toUpperCase();
  if (tag === 'INPUT') return isTextEntryInputType(input.inputType);
  if (tag === 'TEXTAREA') return true;
  if (tag === 'SELECT') return false;
  if (input.isContentEditable) return true;
  const attr = input.contenteditableAttr;
  return attr === '' || attr === 'true';
}

/** 是否是可输入焦点（会拉起软键盘的 input 类型 / textarea / contenteditable）。 */
export function isEditableFocusTarget(target: Element | null): boolean {
  if (!target || typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
    return false;
  }
  return isEditableDescriptor({
    tagName: target.tagName,
    inputType: target.tagName === 'INPUT' ? target.getAttribute('type') : null,
    isContentEditable: target.isContentEditable,
    contenteditableAttr: target.getAttribute('contenteditable'),
  });
}

function isScrollableY(el: HTMLElement): boolean {
  const style = window.getComputedStyle(el);
  return /(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1;
}

function clipsY(style: CSSStyleDeclaration): boolean {
  return /(auto|scroll|hidden|clip)/.test(style.overflowY || style.overflow || '');
}

/**
 * Orca `uf` / `Bk` / `Dk` 的落地：焦点元素被键盘遮挡时只滚它所在的滚动容器。
 * 可视带 = visualViewport 可见带 ∩ 外层所有 overflowY(auto|scroll|hidden|clip) 祖先。
 * 从内到外逐级应用最小 delta；每次修改后重新测量目标 rect。
 */
export function revealElementInScrollContainers(
  target: HTMLElement | null,
  metrics?: VisualViewportMetrics | null
): void {
  if (typeof window === 'undefined' || !target || !target.isConnected) return;
  const doc = target.ownerDocument;
  if (!doc) return;
  const vp = metrics ?? window.visualViewport;
  const vvTop = vp?.offsetTop ?? 0;
  const vvBottom = vp ? vp.offsetTop + vp.height : window.innerHeight;

  const ancestors: HTMLElement[] = [];
  for (
    let node = target.parentElement;
    node && node !== doc.body && node !== doc.documentElement;
    node = node.parentElement
  ) {
    ancestors.push(node);
  }

  // 内 → 外：内层容器先按「外层裁剪 ∩ 可视带」调整，外层通常无需再动。
  for (let i = 0; i < ancestors.length; i += 1) {
    const container = ancestors[i];
    if (!isScrollableY(container)) continue;

    let bandTop = vvTop;
    let bandBottom = vvBottom;
    for (let j = i + 1; j < ancestors.length; j += 1) {
      const outer = ancestors[j];
      const outerStyle = window.getComputedStyle(outer);
      if (!clipsY(outerStyle)) continue;
      const rect = outer.getBoundingClientRect();
      if (rect.height <= 0) continue;
      bandTop = Math.max(bandTop, rect.top);
      bandBottom = Math.min(bandBottom, rect.bottom);
    }
    if (bandBottom <= bandTop) continue;

    const containerRect = container.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const delta = computeRevealDelta(containerRect, targetRect, bandTop, bandBottom);
    if (delta === 0) continue;

    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    const next = Math.max(0, Math.min(maxScroll, container.scrollTop + delta));
    if (Math.abs(next - container.scrollTop) >= 0.5) {
      container.scrollTop = next;
    }
  }
}

function readSafeAreaBottom(probe: HTMLElement | null): number {
  if (!probe) return 0;
  const value = Number.parseFloat(window.getComputedStyle(probe).paddingBottom || '0');
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

/**
 * App 级 hook：订阅 visualViewport / resize / focusin / input / ResizeObserver，
 * 维护 `--keyboard-inset` 并在焦点元素被遮挡时做滚动容器 reveal。
 * 不调用 window.scrollTo / scrollIntoView，不修改 root 高度或 transform。
 */
export function useMobileKeyboard(): void {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const rootEl = document.documentElement;
    const vv = window.visualViewport;

    const platform = detectMobilePlatform({
      userAgent: window.navigator.userAgent,
      platform: window.navigator.platform,
      maxTouchPoints: window.navigator.maxTouchPoints,
    });

    // iOS：读 env(safe-area-inset-bottom) 做键盘高度校正。探针不可见、不参与布局。
    let safeAreaProbe: HTMLDivElement | null = null;
    if (platform === 'ios') {
      safeAreaProbe = document.createElement('div');
      safeAreaProbe.setAttribute('aria-hidden', 'true');
      safeAreaProbe.style.cssText =
        'position:fixed;left:-9999px;top:-9999px;visibility:hidden;pointer-events:none;padding-bottom:env(safe-area-inset-bottom, 0px);';
      document.body.appendChild(safeAreaProbe);
    }

    let rafId: number | null = null;
    let pendingFocusOrInput = false;
    let activeTarget: HTMLElement | null = null;
    let editableFocused = false;
    let observer: ResizeObserver | null = null;
    let lastInset = -1;
    /** 本次可输入焦点会话中键盘是否真的出现过（inset > 0）。 */
    let keyboardSeen = false;
    /** 本次可输入焦点落下的时间戳（0 = 无）。 */
    let focusedAt = 0;
    /** 宽限期结束后的补算定时器（键盘一直不来时把 chrome 放回来）。 */
    let graceTimer: number | null = null;

    const clearGraceTimer = () => {
      if (graceTimer !== null) {
        window.clearTimeout(graceTimer);
        graceTimer = null;
      }
    };

    const syncChrome = (inset: number) => {
      if (inset > 0) keyboardSeen = true;
      const collapsed = shouldKeyboardChromeCollapse({
        viewportWidth: window.innerWidth,
        editableFocused,
        keyboardInset: inset,
        keyboardSeen,
        focusedForMs: focusedAt ? Date.now() - focusedAt : undefined,
      });
      if (collapsed) rootEl.setAttribute('data-keyboard-open', 'true');
      else rootEl.removeAttribute('data-keyboard-open');
      // 还在「等键盘出现」的宽限期里：到点重算一次，避免键盘始终不出现时永久收起。
      if (collapsed && inset <= 0 && editableFocused && !keyboardSeen) {
        clearGraceTimer();
        const elapsed = focusedAt ? Date.now() - focusedAt : 0;
        const wait = Math.max(0, KEYBOARD_CHROME_GRACE_MS - elapsed) + 30;
        graceTimer = window.setTimeout(() => {
          graceTimer = null;
          applyInset();
        }, wait);
      } else {
        clearGraceTimer();
      }
    };

    const getMetrics = (): VisualViewportMetrics | null =>
      vv ? { height: vv.height, offsetTop: vv.offsetTop, scale: vv.scale } : null;

    const applyInset = (): number => {
      const rawKb = rawKeyboardHeight(window.innerHeight, getMetrics());
      const inset = clampKeyboardInset(
        computeKeyboardInset({
          rawKeyboardHeight: rawKb,
          platform,
          safeAreaBottom: platform === 'ios' ? readSafeAreaBottom(safeAreaProbe) : 0,
        }),
        window.innerHeight
      );
      if (inset !== lastInset) {
        lastInset = inset;
        rootEl.style.setProperty('--keyboard-inset', `${inset}px`);
      }
      syncChrome(inset);
      return rawKb;
    };

    const disconnectObserver = () => {
      observer?.disconnect();
      observer = null;
    };

    const observeRevealChain = (target: HTMLElement) => {
      disconnectObserver();
      if (typeof ResizeObserver !== 'function') return;
      observer = new ResizeObserver(() => schedule(false));
      for (
        let node: HTMLElement | null = target;
        node && node !== document.body && node !== document.documentElement;
        node = node.parentElement
      ) {
        observer.observe(node);
      }
    };

    const runSync = () => {
      rafId = null;
      const allowWithoutKb = pendingFocusOrInput;
      pendingFocusOrInput = false;
      const rawKb = applyInset();
      if (!activeTarget || !activeTarget.isConnected) return;
      if (!allowWithoutKb && rawKb <= 0) return;
      revealElementInScrollContainers(activeTarget, getMetrics());
    };

    function schedule(focusOrInput = false) {
      if (focusOrInput) pendingFocusOrInput = true;
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(runSync);
    }

    const onFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (target === document.body || target === document.documentElement) return;
      activeTarget = target;
      if (isEditableFocusTarget(target)) {
        editableFocused = true;
        keyboardSeen = lastInset > 0;
        focusedAt = Date.now();
      }
      syncChrome(lastInset);
      observeRevealChain(target);
      schedule(true);
    };

    const onFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget;
      if (!(next instanceof HTMLElement) || !isEditableFocusTarget(next)) {
        editableFocused = false;
        keyboardSeen = false;
        focusedAt = 0;
        clearGraceTimer();
        syncChrome(lastInset);
      }
      activeTarget = null;
      disconnectObserver();
    };

    const onViewportChange = () => schedule(false);
    const onWindowResize = () => {
      syncChrome(lastInset);
      schedule(false);
    };
    const onInput = () => schedule(true);

    // 先同步写一次初始值（0px / 当前键盘高度），避免首帧无变量。
    applyInset();

    vv?.addEventListener('resize', onViewportChange);
    vv?.addEventListener('scroll', onViewportChange);
    window.addEventListener('resize', onWindowResize);
    window.addEventListener('orientationchange', onWindowResize);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    document.addEventListener('input', onInput, true);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      clearGraceTimer();
      disconnectObserver();
      vv?.removeEventListener('resize', onViewportChange);
      vv?.removeEventListener('scroll', onViewportChange);
      window.removeEventListener('resize', onWindowResize);
      window.removeEventListener('orientationchange', onWindowResize);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('input', onInput, true);
      rootEl.style.removeProperty('--keyboard-inset');
      rootEl.removeAttribute('data-keyboard-open');
      safeAreaProbe?.remove();
    };
  }, []);
}
