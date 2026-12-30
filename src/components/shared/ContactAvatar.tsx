/**
 * 联系人头像组件（R13 / 需求 12）：
 * - 已上传头像：渲染 blob（圆形裁切、object-cover）；
 * - 未上传：自动生成**文字头像**——取姓名首字/首字母，按姓名稳定散列取色，
 *   圆形 + 白色文字 + 足够对比度（深色底），字号随尺寸档位；
 * - 统一用于联系人列表 / 卡片 / 表格 / 日程参与者 / 搜索等所有出现联系人的位置。
 */
import type { BlobRecord } from '@shiguang/core';

export type ContactAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASS: Record<ContactAvatarSize, string> = {
  xs: 'h-5 w-5 sg-text-2xs',
  sm: 'h-6 w-6 text-meta',
  md: 'h-8 w-8 text-body',
  lg: 'h-10 w-10 text-title',
  xl: 'h-16 w-16 text-hero',
};

export function contactInitial(name: string): string {
  const trimmed = (name ?? '').trim();
  if (!trimmed) return '?';
  const first = Array.from(trimmed)[0] ?? '?';
  // 拉丁字母转大写；中文 / 数字原样保留。
  return /^[a-z]$/.test(first) ? first.toUpperCase() : first;
}

/** 按姓名稳定散列取色相（同一姓名永远是同一个头像色）。 */
export function contactAvatarHue(name: string): number {
  const text = (name ?? '').trim() || '?';
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % 360;
}

export interface ContactAvatarProps {
  name: string;
  /** 头像附件（由 payload.avatar_ref 指向的 blob）；缺省 / 无 data_url 时退回文字头像。 */
  blob?: BlobRecord | null;
  size?: ContactAvatarSize;
  /** 是否「我」本人（额外 aria 提示；视觉徽标由调用方渲染）。 */
  isSelf?: boolean;
  className?: string;
}

export function ContactAvatar({
  name,
  blob,
  size = 'md',
  isSelf = false,
  className = '',
}: ContactAvatarProps) {
  const base = `${SIZE_CLASS[size]} shrink-0 rounded-full ${className}`.trim();
  const label = `${name || '未命名联系人'}${isSelf ? '（我）' : ''}的头像`;
  if (blob?.data_url && blob.mime_type?.startsWith('image/')) {
    return (
      <img
        src={blob.data_url}
        alt={label}
        title={name}
        referrerPolicy="no-referrer"
        loading="lazy"
        data-contact-avatar="image"
        data-contact-avatar-size={size}
        className={`${base} object-cover bg-surface-muted`}
      />
    );
  }
  const hue = contactAvatarHue(name);
  return (
    <span
      role="img"
      aria-label={label}
      title={name}
      data-contact-avatar="text"
      data-contact-avatar-size={size}
      style={{
        backgroundColor: `hsl(${hue} 48% 38%)`,
        color: 'hsl(0 0% 100%)',
      }}
      className={`${base} inline-flex select-none items-center justify-center font-semibold leading-none ring-1 ring-inset ring-black/10 dark:ring-white/15`}
    >
      {contactInitial(name)}
    </span>
  );
}
