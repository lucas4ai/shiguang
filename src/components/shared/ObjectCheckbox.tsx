import { useEffect, useRef, useState } from 'react';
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
 * 全站对象勾选框（R7 / Item 89 v4）：可见方框 16px（与 12–13px 正文同量级、不再外圈发虚），
 * 外层 20px 占位（PC 16px），手机用绝对定位 ::after 扩 40px 热区（不挤压内容）。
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
  // 勾选时的“小勾扩散”微动效（~200ms，不排队堆叠）：只在 false → true 瞬间触发。
  const [burst, setBurst] = useState(false);
  const burstTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (burstTimer.current !== null) window.clearTimeout(burstTimer.current);
    },
    []
  );
  const triggerBurst = () => {
    setBurst(true);
    if (burstTimer.current !== null) window.clearTimeout(burstTimer.current);
    burstTimer.current = window.setTimeout(() => setBurst(false), 260);
  };
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={mixed ? 'mixed' : checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (disabled) return;
        const next = !checked;
        if (next) triggerBurst();
        onChange(next);
      }}
      className={`sg-checkbox inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[3px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:opacity-40 sm:h-4 sm:w-4 ${className}`}
    >
      <span
        aria-hidden="true"
        className={`inline-flex h-4 w-4 items-center justify-center rounded-[3px] border transition-colors ${
          checked || mixed
            ? 'border-accent bg-accent-solid text-white dark:text-slate-950'
            : 'border-line-strong bg-surface hover:border-accent'
        } ${burst ? 'sg-checkbox-ring' : ''}`}
      >
        {checked && <Check className={`h-3 w-3 stroke-[3] ${burst ? 'sg-check-pop' : ''}`} />}
        {mixed && <Minus className="h-3 w-3 stroke-[3]" />}
      </span>
    </button>
  );
}
