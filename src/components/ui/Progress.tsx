import { UI_PROGRESS } from '../../design/uiKit';

export interface ProgressProps {
  /** 0–100。 */
  value: number;
  /** 无障碍名称（如「子任务完成进度」）。 */
  label: string;
  /** 进度条尺寸 class（默认 `h-1 w-8`）。 */
  sizeClass?: string;
  className?: string;
}

/**
 * 统一进度条（零依赖语义实现，进首屏不增体积）。
 *
 * 说明：曾评估 `@radix-ui/react-progress`，其核心只是补齐 role=progressbar +
 * aria-valuenow/valuemin/valuemax；自研实现已带同一组语义与统一 token，故不引
 * 依赖（Radix 仅用于 Dialog / Tooltip / Tabs 这类真正需要行为基座的控件）。
 */
export function Progress({ value, label, sizeClass = 'h-1 w-8', className = '' }: ProgressProps) {
  const clamped = Math.min(100, Math.max(0, value));
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={`${UI_PROGRESS.root} ${sizeClass} ${className}`.trim()}
    >
      <span className={UI_PROGRESS.indicator} style={{ width: `${clamped}%` }} />
    </span>
  );
}
