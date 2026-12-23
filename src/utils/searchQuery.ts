/**
 * Search input helpers (ADR-003 §3.3): input debounce + stale-result guard.
 */

/** ADR-003 §3.3 requires 180–250ms; 200ms sits in the middle of the window. */
export const SEARCH_DEBOUNCE_MS = 200;

export interface DebouncedFn<F extends (...args: never[]) => void> {
  (...args: Parameters<F>): void;
  cancel(): void;
  /** Run the pending call immediately (if any) without waiting for the timer. */
  flush(): void;
}

/**
 * Classic trailing-edge debounce. Independent timers per wrapped instance.
 */
export function debounce<F extends (...args: never[]) => void>(fn: F, waitMs: number): DebouncedFn<F> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastArgs: Parameters<F> | null = null;

  const wrapped = (...args: Parameters<F>): void => {
    lastArgs = args;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (!lastArgs) return;
      const argsToRun = lastArgs;
      lastArgs = null;
      fn(...argsToRun);
    }, waitMs);
  };

  wrapped.cancel = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    lastArgs = null;
  };

  wrapped.flush = (): void => {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
    if (!lastArgs) return;
    const argsToRun = lastArgs;
    lastArgs = null;
    fn(...argsToRun);
  };

  return wrapped as DebouncedFn<F>;
}

export type LatestOnlyRunner = <T>(task: () => Promise<T>) => Promise<T | null>;

/**
 * Creates a race-guard runner for async searches: when a newer call starts,
 * older in-flight calls resolve to `null` instead of their (late) results —
 * and their rejections are swallowed — so stale responses can never overwrite
 * fresh ones (ADR-003 §3.3). The newest call resolves with its real result;
 * its own rejection propagates to the caller.
 */
export function createLatestOnly(): LatestOnlyRunner {
  let seq = 0;
  return async function run<T>(task: () => Promise<T>): Promise<T | null> {
    const mine = ++seq;
    try {
      const result = await task();
      return mine === seq ? result : null;
    } catch (err) {
      if (mine !== seq) return null;
      throw err;
    }
  };
}
