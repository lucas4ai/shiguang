import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { UI_BUTTON } from '../../design/uiKit';

export type ButtonVariant = keyof typeof UI_BUTTON.variant;
export type ButtonSize = keyof typeof UI_BUTTON.size;

/** 统一按钮类名（供不能换成 `<Button>` 的既有 `<button className=...>` 复用）。 */
export function buttonClassName(options: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: boolean;
  className?: string;
}): string {
  const { variant = 'secondary', size = 'sm', icon = false, className = '' } = options;
  const sizing = icon ? UI_BUTTON.iconSize[size] : UI_BUTTON.size[size];
  return `${UI_BUTTON.base} ${UI_BUTTON.variant[variant]} ${sizing} ${className}`.trim();
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** 仅图标按钮（方形热区，需配 aria-label）。 */
  icon?: boolean;
  loading?: boolean;
  children?: ReactNode;
}

/**
 * 统一按钮（docs/design/ui-kit.md · `src/components/ui`）。
 * 同一份尺寸 / 圆角 / 描边 / hover / focus ring / disabled / loading 实现，
 * 取代各处手写的 h-6 / px-2 / rounded-md 组合。
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'sm', icon = false, loading = false, className = '', disabled, children, ...rest },
  ref
) {
  return (
    <button
      ref={ref}
      type="button"
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClassName({ variant, size, icon, className })}
      {...rest}
    >
      {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
      {children}
    </button>
  );
});
