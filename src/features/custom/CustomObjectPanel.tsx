import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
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

  return (
    <section className="rounded-lg border border-accent/40 bg-surface p-5 space-y-4">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent">
          <Plus className="w-4 h-4" aria-hidden="true" />
        </span>
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-ink">新建对象 · 自定义对象配方</h3>
          <p className="text-xs text-ink-muted leading-relaxed">
            用声明式配方创建自己的对象类型：填写显示名并逐行添加字段（文本 / 数值 / 金额 /
            日期 / 枚举 / 布尔六类），自动生成{' '}
            <code className="font-mono text-[11px]">urn:shiguang:object:custom:&lt;slug&gt;:1</code>{' '}
            并接入侧边栏「对象」二级菜单、作用域输入、检索与操作留痕。新建对象只在设置页此处创建。
          </p>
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
          <p className="text-xs font-medium text-ink-secondary tabular-nums">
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
                    <p className="truncate text-xs font-medium text-ink">{spec.title}</p>
                    <p className="truncate font-mono text-[10px] text-ink-muted">
                      {spec.spec_urn} ·{' '}
                      {Object.keys(spec.payload_schema.properties ?? {}).length} 个字段
                      {count > 0 ? ` · ${count} 条存量对象` : ''}
                    </p>
                  </div>
                  {!confirming ? (
                    <button
                      type="button"
                      onClick={() => setConfirmingUrn(spec.spec_urn)}
                      aria-label={`删除自定义对象 ${spec.title}`}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] font-medium text-ink-secondary hover:border-red-400 hover:text-red-600 transition-colors"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                      删除定义
                    </button>
                  ) : (
                    <span className="flex shrink-0 items-center gap-2 text-[11px]">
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
                </li>
              );
            })}
          </ul>
          <p className="text-[11px] text-ink-muted">
            删除只移除对象定义：已有对象保留并自动降级为只读 JSON 展示，检索索引立即重建，对应视图强制关闭。
          </p>
        </div>
      )}
    </section>
  );
}
