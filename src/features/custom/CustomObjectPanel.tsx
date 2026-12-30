import { useState } from 'react';
import { Copy, Plus, Trash2 } from 'lucide-react';
import type { SpecDefinition } from '@shiguang/core';
import { CustomSpecForm } from './CustomSpecForm';

export interface CustomObjectPanelProps {
  customSpecs: SpecDefinition[];
  existingSpecUrns: string[];
  /** Live-object count per custom spec urn; drives the delete confirmation. */
  objectCounts: Record<string, number>;
  onCreateCustomSpec: (spec: SpecDefinition) => Promise<void>;
  onDeleteCustomSpec: (specUrn: string) => Promise<void>;
}

/**
 * 设置页「新建对象 · 自定义对象配方」面板（ADR-005 定稿 §4/§5）：
 * 侧边栏不再有「+ 新建对象」入口，自定义对象的创建只在设置页此处；
 * 面板同时管理已有定义。删除定义时若存在存量对象需二次确认（§4.3），
 * 确认后由 App 强制离开视图。
 */
export function CustomObjectPanel({
  customSpecs,
  existingSpecUrns,
  objectCounts,
  onCreateCustomSpec,
  onDeleteCustomSpec,
}: CustomObjectPanelProps) {
  const [confirmingUrn, setConfirmingUrn] = useState<string | null>(null);
  const [deletingUrn, setDeletingUrn] = useState<string | null>(null);
  const [copiedUrn, setCopiedUrn] = useState<string | null>(null);

  const copySpecUrn = async (urn: string) => {
    try {
      await navigator.clipboard?.writeText(urn);
      setCopiedUrn(urn);
      window.setTimeout(() => setCopiedUrn((cur) => (cur === urn ? null : cur)), 1600);
    } catch {
      /* 剪贴板不可用时静默降级（不暂露内部标识）。 */
    }
  };

  return (
    <section className="rounded-lg border border-accent/40 bg-surface p-5 space-y-4">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent">
          <Plus className="w-4 h-4" aria-hidden="true" />
        </span>
        <div className="space-y-1">
          <h3 className="text-strong font-semibold text-ink">新建对象 · 自定义对象配方</h3>
        </div>
      </div>

      <div className="rounded-md border border-line bg-canvas/60 p-4">
        <CustomSpecForm
          existingSpecUrns={existingSpecUrns}
          onCreateCustomSpec={onCreateCustomSpec}
        />
      </div>

      {customSpecs.length > 0 && (
        <div className="space-y-2 border-t border-line pt-4">
          <p className="text-label font-medium text-ink-secondary tabular-nums">
            已创建的自定义对象（{customSpecs.length}）
          </p>
          <ul className="divide-y divide-line rounded-md border border-line bg-canvas px-3">
            {customSpecs.map((spec) => {
              const count = objectCounts[spec.spec_urn] ?? 0;
              const confirming = confirmingUrn === spec.spec_urn;
              const deleting = deletingUrn === spec.spec_urn;
              return (
                <li key={spec.spec_urn} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-body font-medium text-ink">{spec.title}</p>
                    <p className="truncate text-meta text-ink-muted tabular-nums">
                      {Object.keys(spec.payload_schema.properties ?? {}).length} 个字段
                      {count > 0 ? ` · ${count} 条存量对象` : ''}
                    </p>
                  </div>
                  <span className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      data-custom-spec-copy={spec.spec_urn}
                      onClick={() => void copySpecUrn(spec.spec_urn)}
                      title="复制对象标识"
                      aria-label={`复制 ${spec.title} 的对象标识`}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line px-2 py-1 text-label font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors"
                    >
                      <Copy className="h-3 w-3" aria-hidden="true" />
                      {copiedUrn === spec.spec_urn ? '已复制' : '复制标识'}
                    </button>
                    {!confirming ? (
                      <button
                        type="button"
                        onClick={() => setConfirmingUrn(spec.spec_urn)}
                        aria-label={`删除自定义对象 ${spec.title}`}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line px-2 py-1 text-label font-medium text-ink-secondary hover:border-red-400 hover:text-red-600 transition-colors"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                        删除定义
                      </button>
                    ) : (
                      <span className="flex shrink-0 items-center gap-2 text-meta">
                        {count > 0 && (
                          <span className="text-red-600 dark:text-red-400">
                            将有 {count} 条对象降级为只读
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={async () => {
                            setDeletingUrn(spec.spec_urn);
                            try {
                              await onDeleteCustomSpec(spec.spec_urn);
                            } finally {
                              setDeletingUrn(null);
                              setConfirmingUrn(null);
                            }
                          }}
                          className="rounded bg-red-600 px-2.5 py-1 font-medium text-white hover:bg-red-700 disabled:opacity-50"
                        >
                          {deleting ? '删除中…' : '确认删除'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmingUrn(null)}
                          className="rounded-md border border-line px-2 py-1 font-medium text-ink-secondary hover:text-ink"
                        >
                          取消
                        </button>
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
