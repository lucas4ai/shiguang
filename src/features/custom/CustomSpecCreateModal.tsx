import { X } from 'lucide-react';
import type { SpecDefinition } from '@shiguang/core';
import { CustomSpecForm } from './CustomSpecForm';

export interface CustomSpecCreateModalProps {
  existingSpecUrns: string[];
  onCreateCustomSpec: (spec: SpecDefinition) => Promise<void>;
  onClose: () => void;
}

/**
 * 侧边栏「+ 新建对象」向导（ADR-005 定稿 §5）：复用设置页的配方创建表单，
 * 创建成功后自动关闭。
 */
export default function CustomSpecCreateModal({
  existingSpecUrns,
  onCreateCustomSpec,
  onClose,
}: CustomSpecCreateModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/45" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="新建自定义对象"
        className="relative z-10 flex h-[min(90vh,760px)] w-full max-w-2xl flex-col rounded-xl border border-line bg-surface shadow-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5 shrink-0">
          <div>
            <h2 className="text-base font-semibold text-ink">新建对象</h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              用声明式配方创建自定义对象：显示名 + 字段（文本 / 数值 / 金额 / 日期 / 枚举 / 布尔）
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="rounded-md p-2 text-ink-muted hover:bg-surface-muted hover:text-ink"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5">
          <CustomSpecForm
            existingSpecUrns={existingSpecUrns}
            onCreateCustomSpec={onCreateCustomSpec}
            submitLabel="创建对象"
            onCreated={onClose}
          />
        </div>
      </div>
    </div>
  );
}
