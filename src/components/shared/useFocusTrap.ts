/**
 * 弹层焦点管理（P0-11，审计「高 9」剩余）。
 *
 * `role="dialog" aria-modal="true"` 只有配上真正的焦点陷阱才成立：
 * - 打开时聚焦层内首元素（记住触发元素）；
 * - Tab / Shift+Tab 在层内循环，绝不跑到背景页面；
 * - `Esc` 关闭；
 * - 关闭后焦点归还触发元素；
 * - 背景 `inert`：把弹层各级祖先的**兄弟节点**标记 inert（等价于「页面其余部分
 *   不可交互且对读屏隐藏」），卸载时逐个还原 —— 不依赖弹层是否挂在 portal 上。
 *
 * 零依赖，纯 DOM；SSR / 无 `inert` 支持的浏览器自动降级为「只做焦点循环」。
 */
import { useEffect, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  'iframe',
].join(',');

function focusableInside(root: HTMLElement): HTMLElement[] {
  const nodes = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return nodes.filter((el) => {
    if (el.hasAttribute('disabled')) return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;
    // jsdom 里 offsetParent 恒为 null，所以只在浏览器（有布局）时才用它过滤隐藏节点。
    if (el.tagName === 'IFRAME') return true;
    if (typeof el.offsetParent !== 'undefined' && el.offsetParent !== null) return true;
    return el.offsetParent === null && !el.closest('[hidden]');
  });
}

/** 把 `container` 各级祖先的兄弟节点标成 inert，返回还原函数。 */
function inertBackground(container: HTMLElement): () => void {
  const restored: Array<{ el: Element; hadAttr: boolean }> = [];
  let node: Element | null = container;
  while (node && node.parentElement && node !== document.body) {
    const parent: HTMLElement = node.parentElement;
    for (const sibling of Array.from(parent.children)) {
      if (sibling === node) continue;
      if (sibling.tagName === 'SCRIPT' || sibling.tagName === 'STYLE') continue;
      restored.push({ el: sibling, hadAttr: sibling.hasAttribute('inert') });
      sibling.setAttribute('inert', '');
    }
    node = parent;
  }
  return () => {
    for (const { el, hadAttr } of restored) {
      if (!hadAttr) el.removeAttribute('inert');
    }
  };
}

export interface UseFocusTrapOptions {
  /** `false` = 弹层未打开（hook 不做任何事）。 */
  active: boolean;
  onEscape?: () => void;
  /** 打开时不自动聚焦（例如层内首元素是 iframe 且不希望抢焦点）。 */
  skipInitialFocus?: boolean;
}

export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  { active, onEscape, skipInitialFocus = false }: UseFocusTrapOptions
): void {
  useEffect(() => {
    if (!active) return;
    const container = containerRef.current;
    if (!container) return;
    if (typeof document === 'undefined') return;

    const opener = document.activeElement as HTMLElement | null;
    const releaseInert = inertBackground(container);

    const raf = window.requestAnimationFrame(() => {
      if (skipInitialFocus) return;
      const first = focusableInside(container)[0] ?? container;
      first.focus();
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (!onEscape) return;
        event.preventDefault();
        onEscape();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusableInside(container);
      if (items.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const activeEl = document.activeElement as HTMLElement | null;
      const inside = Boolean(activeEl && container.contains(activeEl));
      if (!inside) {
        event.preventDefault();
        first.focus();
        return;
      }
      if (!event.shiftKey && activeEl === last) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && activeEl === first) {
        event.preventDefault();
        last.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown);
      releaseInert();
      if (opener && typeof opener.focus === 'function' && document.contains(opener)) {
        opener.focus();
      }
    };
  }, [active, containerRef, onEscape, skipInitialFocus]);
}
