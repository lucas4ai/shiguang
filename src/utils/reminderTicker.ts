/**
 * 可见时到点提醒 ticker（`docs/frontend/implementation-plan.md` P0-6）。
 *
 * ADR-015 的提醒 pass（`runDueReminderPass`）原本只在「启动」与
 * `visibilitychange` 变可见时各跑一次，于是页面常开时到点不响。这里补一个
 * **仅在文档可见时存在**的 60s 定时器，回调复用同一个 pass（30s 冷却与幂等 ack
 * 全部沿用），因此：
 *
 * - 可见：每 60s 检查一次 → 90s 内必有一次检查命中「到点」；
 * - 隐藏：立刻清掉定时器（浏览器本就会节流隐藏标签页的定时器，主动清掉更省）；
 * - 卸载：`stop()` 清定时器，不留常驻后台任务。
 *
 * **有意不做**：系统通知（Notification API）与常驻后台定时器（Service Worker /
 * 主线程长驻）—— 产品取舍见 ADR-015 §1.6，本模块只在页面可见时工作。
 *
 * 定时器实现可注入，便于单测在没有 DOM 的环境里手动推进时钟。
 */

/** 可见时的提醒检查间隔（60s；与 30s 冷却配合，每次 tick 都会真正跑一遍）。 */
export const DUE_REMINDER_VISIBLE_TICK_MS = 60_000;

export interface ReminderTickerOptions {
  /** 到点回调（App 里复用 `handleCheckDueReminders`）。 */
  onTick: () => void;
  /** 覆盖默认间隔（默认 `DUE_REMINDER_VISIBLE_TICK_MS`）。 */
  intervalMs?: number;
  /** 可注入的定时器（默认 `globalThis.setInterval`，测试用手动时钟）。 */
  setIntervalFn?: (handler: () => void, ms: number) => unknown;
  /** 可注入的清理函数（默认 `globalThis.clearInterval`）。 */
  clearIntervalFn?: (handle: unknown) => void;
}

export interface ReminderTicker {
  /** 按可见性开/停定时器（幂等：重复调用不会叠加定时器）。 */
  setVisible(visible: boolean): void;
  /** 清掉定时器（组件卸载时调用）。 */
  stop(): void;
  /** 当前是否有活跃定时器（诊断 / 单测用）。 */
  isTicking(): boolean;
}

export function createReminderTicker(options: ReminderTickerOptions): ReminderTicker {
  const intervalMs = options.intervalMs ?? DUE_REMINDER_VISIBLE_TICK_MS;
  const setIntervalFn =
    options.setIntervalFn ??
    ((handler: () => void, ms: number) => globalThis.setInterval(handler, ms));
  const clearIntervalFn =
    options.clearIntervalFn ?? ((handle: unknown) => globalThis.clearInterval(handle as never));
  let handle: unknown = null;

  const stop = () => {
    if (handle === null) return;
    clearIntervalFn(handle);
    handle = null;
  };

  return {
    setVisible(visible: boolean) {
      if (!visible) {
        stop();
        return;
      }
      if (handle !== null) return;
      handle = setIntervalFn(() => options.onTick(), intervalMs);
    },
    stop,
    isTicking() {
      return handle !== null;
    },
  };
}
