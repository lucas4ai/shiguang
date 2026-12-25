/**
 * 右下角 Toast 的纯状态机（便于单测）：
 * - 追加时按 id 去重（同一 id 替换为新内容）；
 * - 超过上限时丢弃最旧的一条（返回值里带出 dropped，调用方据此清理撤销批次）；
 * - 移除只按 id 过滤，不改动其它同时到达的 toast。
 */
export const MAX_VISIBLE_TOASTS = 4;

export interface ToastIdentity {
  id: string;
}

export function appendToast<T extends ToastIdentity>(
  list: readonly T[],
  toast: T,
  max: number = MAX_VISIBLE_TOASTS
): { list: T[]; dropped: T[] } {
  const next = [...list.filter((item) => item.id !== toast.id), toast];
  if (next.length <= max) return { list: next, dropped: [] };
  const overflow = next.length - max;
  return { list: next.slice(overflow), dropped: next.slice(0, overflow) };
}

export function removeToast<T extends ToastIdentity>(
  list: readonly T[],
  id: string
): T[] {
  return list.filter((item) => item.id !== id);
}
