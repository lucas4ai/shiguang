import React from 'react';

interface ShiguangLogoProps {
  /** Rendered width/height in px. */
  size?: number;
  className?: string;
  /** When provided, the mark is exposed as an image with this accessible name. */
  title?: string;
}

/**
 * 拾光 logo（选定候选 B「沙漏拾光」）：
 * 沙漏容器框住时间，交叉点是一粒被拾起的光。
 * 单色 currentColor，浅/深主题无需切换资源。
 */
export function ShiguangLogo({ size = 20, className, title }: ShiguangLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {title ? <title>{title}</title> : null}
      <path
        d="M6 4.5H18M6 19.5H18M8 4.5L16 19.5M16 4.5L8 19.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="2.4" fill="currentColor" />
    </svg>
  );
}
