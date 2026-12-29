import { Check, Minus } from 'lucide-react';

export interface ObjectCheckboxProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
  className?: string;
  disabled?: boolean;
  /** 半选态（R12 表格全选）：仅视觉/aria 变化，方框尺寸与热区不变。 */
  indeterminate?: boolean;
}

/**
 * 全站对象勾选框（R7）：可见方框 12px 与 13px 正文同量级（不再 16px 撑高行），
 * 外层保留 20/16px 命中热区；表格 / 看板 / 子任务行 / 列配置共用同一实现。
 */
export function ObjectCheckbox({
  checked,
  onChange,
  ariaLabel,
  className = '',
  disabled = false,
  indeterminate = false,
}: ObjectCheckboxProps) {
  const mixed = indeterminate && !checked;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={mixed ? 'mixed' : checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onChange(!checked);
      }}
      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[3px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-40 sm:h-4 sm:w-4 ${className}`}
    >
      <span
        aria-hidden="true"
        className={`inline-flex h-3 w-3 items-center justify-center rounded-[3px] border transition-colors ${
          checked || mixed
            ? 'border-accent bg-accent text-white dark:text-slate-950'
            : 'border-line-strong bg-surface hover:border-accent'
        }`}
      >
        {checked && <Check className="h-2 w-2 stroke-[3]" />}
        {mixed && <Minus className="h-2 w-2 stroke-[3]" />}
      </span>
    </button>
  );
}
