import type { ReactNode } from 'react';
import { UI_BADGE } from '../../design/uiKit';

export type BadgeTone = keyof typeof UI_BADGE.tone;

/** 统一徽章 / 标签 chip（圆角胶囊 + 语义色调，深浅色自动适配）。 */
export function Badge({
  tone = 'neutral',
  children,
  className = '',
  title,
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span title={title} className={`${UI_BADGE.base} ${UI_BADGE.tone[tone]} ${className}`.trim()}>
      {children}
    </span>
  );
}
