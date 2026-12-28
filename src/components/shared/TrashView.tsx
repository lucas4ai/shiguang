import { useEffect, useMemo, useState } from 'react';
import { RotateCcw, Trash2, Info, X } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import { formatFullTime, getObjectTitle, getSpecLabel } from '../../utils/format';

/** 回收站保留窗口（P2-9）：软删除墓碑 30 天内可恢复。 */
export const TRASH_RETENTION_DAYS = 30;
const TRASH_RETENTION_MS = TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export interface TrashViewProps {
  /** 软删除墓碑（`deleted_at` 且未 `purged_at`），App 已过滤。 */
  deletedObjects: ShiguangObject[];
  onRestore: (obj: ShiguangObject) => Promise<void> | void;
  /** 彻底删除（二次确认后调用）：清空 payload + 附件，写 `purged_at`。 */
  onPurge: (obj: ShiguangObject) => Promise<void> | void;
  onOpenObject?: (objectId: string) => void;
  /** 当前时间（可注入，便于单测 / 稳定快照）。 */
  now?: Date;
}

interface TrashRow {
  obj: ShiguangObject;
  deletedAt: string;
  daysLeft: number;
  expired: boolean;
  mergedInto: string | null;
}

/** `deleted_at` → 剩余可恢复天数（向上取整，过期返回 0）。 */
export function computeDaysLeft(deletedAt: string, now: Date): number {
  const ts = Date.parse(deletedAt);
  if (Number.isNaN(ts)) return 0;
  const left = ts + TRASH_RETENTION_MS - now.getTime();
  return left <= 0 ? 0 : Math.ceil(left / (24 * 60 * 60 * 1000));
}

/** 合并来源墓碑不可恢复（`merged_into:<target>`），UI 要说清去向。 */
function mergedIntoTargetId(reason: string | null | undefined): string | null {
  if (typeof reason !== 'string' || !reason.startsWith('merged_into:')) return null;
  const id = reason.slice('merged_into:'.length).trim();
  return id || null;
}

/**
 * 回收站（P2-9）——不再是设置页里的一张长列表，而是侧栏「工具」下的独立页面。
 *
 * 口径：
 * - 删除是**立即执行**的软删除（写 `deleted_at` 墓碑），列表里消失、检索里消失；
 * - 30 天内可在此恢复，超期视为不可恢复（提示「已超过保留期」，仍需显式彻底删除）；
 * - 「彻底删除」是唯一真正不可逆的动作，必须二次确认；
 * - 合并来源（`merged_into:<target>`）不可恢复，只能彻底删除——文案写明合并到哪个对象。
 */
export function TrashView({
  deletedObjects,
  onRestore,
  onPurge,
  onOpenObject,
  now,
}: TrashViewProps) {
  const [confirmPurgeId, setConfirmPurgeId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // 二次确认弹层（≤md 底部抽屉 / ≥sm 居中）：Esc 关闭。
  useEffect(() => {
    if (!confirmPurgeId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) setConfirmPurgeId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmPurgeId]);

  const today = now ?? new Date();
  const rows = useMemo<TrashRow[]>(
    () =>
      deletedObjects
        .map((obj) => {
          const deletedAt = obj.deleted_at ?? obj.updated_at;
          const daysLeft = computeDaysLeft(deletedAt, today);
          return {
            obj,
            deletedAt,
            daysLeft,
            expired: daysLeft === 0,
            mergedInto: mergedIntoTargetId(obj.delete_reason),
          };
        })
        // 最近删除的排在最前：撤销 / 找回的第一反应是「刚才那条」。
        .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt)),
    [deletedObjects, today]
  );

  const run = async (id: string, action: () => Promise<void> | void) => {
    setBusyId(id);
    try {
      await action();
    } finally {
      setBusyId(null);
    }
  };

  const confirmRow = confirmPurgeId
    ? rows.find((row) => row.obj.object_id === confirmPurgeId) ?? null
    : null;

  return (
    <div className="mx-auto max-w-4xl space-y-4 sm:space-y-6" data-trash-view>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h2 className="text-display font-semibold tracking-tight text-ink sm:text-display">回收站</h2>
          <p className="text-title text-ink-secondary">
            删除的对象在这里留 {TRASH_RETENTION_DAYS} 天，期间随时可以恢复；彻底删除不可撤销。
          </p>
        </div>
        <p className="text-meta text-ink-muted tabular-nums" role="status" aria-live="polite">
          共 {rows.length} 条 · 可恢复 {rows.filter((row) => !row.expired && !row.mergedInto).length} 条
        </p>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-lg border border-line bg-surface px-6 py-14 text-center space-y-2">
          <p className="text-title font-medium text-ink">回收站是空的</p>
          <p className="text-meta text-ink-muted">
            列表里点删除会立刻把对象移到这里；误删了在 {TRASH_RETENTION_DAYS} 天内回来点「恢复」即可，
            也可以用 <kbd className="rounded border border-line px-1 font-mono text-meta">⌘Z</kbd>
            直接撤回刚才那一次删除。
          </p>
        </div>
      ) : (
        <ul
          className="divide-y divide-line rounded-lg border border-line bg-surface"
          data-trash-list
        >
          {rows.map((row) => {
            const busy = busyId === row.obj.object_id;
            const restorable = !row.mergedInto && !row.expired;
            return (
              <li
                key={row.obj.object_id}
                data-trash-row={row.obj.object_id}
                className="flex flex-wrap items-start justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => onOpenObject?.(row.obj.object_id)}
                    disabled={!onOpenObject || row.mergedInto !== null}
                    className="max-w-full truncate text-left text-title font-medium text-ink hover:text-accent disabled:opacity-60 disabled:hover:text-ink"
                  >
                    {getObjectTitle(row.obj)}
                  </button>
                  <p className="font-mono text-meta text-ink-muted tabular-nums">
                    {getSpecLabel(row.obj.spec_urn)} · 删除于 {formatFullTime(row.deletedAt)}
                  </p>
                  <p className="text-meta text-ink-muted">
                    {row.mergedInto ? (
                      <span className="inline-flex items-center gap-1">
                        <Info className="h-3 w-3" aria-hidden="true" />
                        已合并进另一对象，不能单独恢复（只能彻底删除）
                      </span>
                    ) : row.expired ? (
                      `已超过 ${TRASH_RETENTION_DAYS} 天保留期，只能彻底删除`
                    ) : (
                      `还剩 ${row.daysLeft} 天可恢复`
                    )}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    data-trash-restore={row.obj.object_id}
                    disabled={!restorable || busy}
                    onClick={() => void run(row.obj.object_id, () => onRestore(row.obj))}
                    className="inline-flex items-center gap-1 rounded-md border border-line-strong bg-surface px-2.5 py-1 text-meta font-medium text-ink hover:bg-surface-muted transition-colors disabled:opacity-40 disabled:hover:bg-surface"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    恢复
                  </button>
                  <button
                    type="button"
                    data-trash-purge={row.obj.object_id}
                    disabled={busy}
                    onClick={() => setConfirmPurgeId(row.obj.object_id)}
                    className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1 text-meta text-ink-muted hover:border-red-300 hover:text-red-600 dark:hover:text-red-400 transition-colors disabled:opacity-50"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    彻底删除
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {confirmRow && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="确认彻底删除"
          data-trash-confirm-sheet
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setConfirmPurgeId(null);
          }}
        >
          <div className="w-full max-w-md space-y-3 rounded-t-xl border border-line bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] sm:rounded-xl sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <h3 className="text-strong font-semibold text-ink">彻底删除这个对象？</h3>
                <p className="text-meta leading-relaxed text-ink-secondary">
                  「{getObjectTitle(confirmRow.obj)}」将被清空正文与附件并标记为已抹除，此操作不可撤销。
                </p>
              </div>
              <button
                type="button"
                aria-label="关闭确认"
                onClick={() => setConfirmPurgeId(null)}
                className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md text-ink-muted hover:bg-surface-muted hover:text-ink"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setConfirmPurgeId(null)}
                className="inline-flex min-h-11 items-center justify-center rounded-md border border-line-strong bg-surface px-4 py-2 text-meta font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors"
              >
                取消
              </button>
              <button
                type="button"
                data-trash-purge-confirm={confirmRow.obj.object_id}
                disabled={busyId === confirmRow.obj.object_id}
                onClick={() =>
                  void run(confirmRow.obj.object_id, async () => {
                    await onPurge(confirmRow.obj);
                    setConfirmPurgeId(null);
                  })
                }
                className="inline-flex min-h-11 items-center justify-center rounded-md bg-red-600 px-4 py-2 text-meta font-medium text-white hover:bg-red-700 transition-colors disabled:opacity-50"
              >
                确认彻底删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
