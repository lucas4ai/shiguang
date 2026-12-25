import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Info, X } from 'lucide-react';

export type ToastKind = 'info' | 'error';

export interface ToastItem {
  id: string;
  kind: ToastKind;
  text: string;
  /** Auto-dismiss after this many ms (30s for undoable AI results). */
  durationMs: number;
  /** When set, shows a「查看对象」action (user-initiated navigation only). */
  objectId?: string;
  /** When true, shows「拒绝」+ countdown; expiry / close means accept. */
  rejectable?: boolean;
}

export interface ToastHostProps {
  toasts: ToastItem[];
  onExpire: (id: string) => void;
  onDismiss: (id: string) => void;
  onViewObject: (toastId: string, objectId: string) => void;
  onReject: (toastId: string) => void;
}

interface ToastCardProps {
  toast: ToastItem;
  onExpire: (id: string) => void;
  onDismiss: (id: string) => void;
  onViewObject: (toastId: string, objectId: string) => void;
  onReject: (toastId: string) => void;
}

function ToastCard({ toast, onExpire, onDismiss, onViewObject, onReject }: ToastCardProps) {
  const duration = Math.max(0, toast.durationMs);
  const [remaining, setRemaining] = useState(duration);
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(duration);

  // Reset countdown when this card is reused for a different toast payload.
  useEffect(() => {
    remainingRef.current = duration;
    setRemaining(duration);
  }, [toast.id, duration]);

  // Countdown + auto-dismiss. Pauses while hovered/focused so an undo action
  // is never lost to a hover near the 30s deadline.
  useEffect(() => {
    if (paused) return;
    const startRemaining = remainingRef.current;
    if (startRemaining <= 0) return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      const next = Math.max(0, startRemaining - (Date.now() - started));
      remainingRef.current = next;
      setRemaining(next);
      if (next <= 0) {
        window.clearInterval(timer);
        onExpire(toast.id);
      }
    }, 150);
    return () => window.clearInterval(timer);
  }, [paused, toast.id, duration, onExpire]);

  const isError = toast.kind === 'error';
  return (
    <div
      role={isError ? 'alert' : 'status'}
      data-toast={toast.id}
      data-toast-kind={toast.kind}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        // Blur fires when a child button is pressed too; only resume when
        // focus really left this toast.
        const next = e.relatedTarget as Node | null;
        if (!next || !e.currentTarget.contains(next)) setPaused(false);
      }}
      className={`sg-toast-enter pointer-events-auto w-full rounded-xl border px-3.5 py-3 shadow-lg backdrop-blur-sm ${
        isError
          ? 'border-red-200 bg-red-50/95 text-red-700 dark:border-red-900/60 dark:bg-red-950/90 dark:text-red-300'
          : 'border-line bg-surface/95 text-ink'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <span
          className={`mt-0.5 shrink-0 ${isError ? 'text-red-500 dark:text-red-400' : 'text-accent'}`}
          aria-hidden="true"
        >
          {isError ? <AlertTriangle className="w-4 h-4" /> : <Info className="w-4 h-4" />}
        </span>
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-xs leading-relaxed whitespace-pre-wrap break-words">{toast.text}</p>
          {(toast.objectId || toast.rejectable) && (
            <div className="flex flex-wrap items-center gap-2">
              {toast.objectId && (
                <button
                  type="button"
                  data-toast-view
                  onClick={() => onViewObject(toast.id, toast.objectId!)}
                  className="inline-flex items-center gap-1 rounded-md bg-accent px-2.5 py-1 text-[11px] font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors"
                >
                  <Check className="w-3 h-3" aria-hidden="true" />
                  查看对象
                </button>
              )}
              {toast.rejectable && (
                <button
                  type="button"
                  data-toast-reject
                  onClick={() => onReject(toast.id)}
                  className="inline-flex items-center rounded-md border border-line-strong px-2.5 py-1 text-[11px] font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors"
                >
                  拒绝
                </button>
              )}
              {toast.rejectable && (
                <span
                  data-toast-countdown
                  className="ml-auto text-[10px] text-ink-muted tabular-nums select-none"
                >
                  {Math.ceil(remaining / 1000)}s 后接受
                </span>
              )}
            </div>
          )}
        </div>
        <button
          type="button"
          aria-label="关闭提示"
          data-toast-dismiss
          onClick={() => onDismiss(toast.id)}
          className="shrink-0 rounded p-0.5 text-current opacity-60 hover:opacity-100 transition-opacity"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export function ToastHost({
  toasts,
  onExpire,
  onDismiss,
  onViewObject,
  onReject,
}: ToastHostProps) {
  if (toasts.length === 0) return null;
  return (
    <div
      data-toast-host
      aria-live="polite"
      className="pointer-events-none fixed right-6 bottom-6 z-[70] flex w-[360px] max-w-[calc(100vw-2rem)] flex-col items-stretch gap-2"
    >
      {toasts.map((toast) => (
        <ToastCard
          key={toast.id}
          toast={toast}
          onExpire={onExpire}
          onDismiss={onDismiss}
          onViewObject={onViewObject}
          onReject={onReject}
        />
      ))}
    </div>
  );
}
