import { forwardRef, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { UI_INPUT } from '../../design/uiKit';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  size?: keyof typeof UI_INPUT.size;
  invalid?: boolean;
}

/** 统一输入框（与 CONTROL_TOKENS.field 同一档尺寸 / 描边 / focus ring）。 */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { size = 'sm', invalid = false, className = '', ...rest },
  ref
) {
  return (
    <input
      ref={ref}
      aria-invalid={invalid || undefined}
      className={`${UI_INPUT.base} ${UI_INPUT.size[size]} ${invalid ? UI_INPUT.invalid : ''} ${className}`.trim()}
      {...rest}
    />
  );
});

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { invalid = false, className = '', ...rest },
  ref
) {
  return (
    <textarea
      ref={ref}
      aria-invalid={invalid || undefined}
      className={`${UI_INPUT.base} min-h-[88px] py-2 text-body leading-6 ${invalid ? UI_INPUT.invalid : ''} ${className}`.trim()}
      {...rest}
    />
  );
});
