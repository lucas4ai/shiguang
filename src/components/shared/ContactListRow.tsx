import { Cake, Phone } from 'lucide-react';
import type { BlobRecord, ShiguangObject } from '@shiguang/core';
import { isSelfContact } from '@shiguang/core';
import { StatusBadge } from '../shared';
import { ContactAvatar } from './ContactAvatar';
import { TYPE_SCALE } from '../../utils/typography';

export interface ContactListRowProps {
  obj: ShiguangObject;
  /** 下一次生日 / 纪念日（无则省略列）。 */
  nextCelebration: { label: string; date: string; daysUntil: number } | null;
  /** 头像 blob（payload.avatar_ref 指向）；缺省走文字头像。 */
  blob?: BlobRecord | null;
  onSelect: (obj: ShiguangObject) => void;
}

function textOf(obj: ShiguangObject, key: string): string {
  const value = obj.payload?.[key];
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * 联系人列表视图行（D-6.2，光格行式：1px 分隔、无阴影）：一行内呈现
 * 姓名 / 电话 / 组织 / 生日四列关键信息，放不下截断（两行封顶：次要信息
 * 走 title tooltip）。对齐 object-view-matrix S5 内容区骨架。
 */
export function ContactListRow({ obj, nextCelebration, blob, onSelect }: ContactListRowProps) {
  const title = textOf(obj, 'title') || '未命名联系人';
  const phone = textOf(obj, 'phone');
  const organization = textOf(obj, 'organization');
  const category = textOf(obj, 'category');
  const birthday = textOf(obj, 'birthday');
  const status = typeof obj.payload?.status === 'string' ? obj.payload.status : 'active';
  const self = isSelfContact(obj);

  const celebrationText = nextCelebration
    ? nextCelebration.daysUntil === 0
      ? `${nextCelebration.label} · 今天`
      : nextCelebration.daysUntil <= 30
        ? `${nextCelebration.label} · ${nextCelebration.daysUntil} 天`
        : `${nextCelebration.label} · ${nextCelebration.date.slice(5)}`
    : birthday || '—';

  return (
    <div
      data-object-row={obj.object_id}
      role="button"
      tabIndex={0}
      aria-label={`打开联系人「${title}」`}
      onClick={() => onSelect(obj)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.currentTarget === e.target) {
          onSelect(obj);
        }
      }}
      className="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 border-b border-line px-3 py-2.5 sm:px-4 sm:py-3 transition-colors hover:bg-surface-muted/70 focus-visible:bg-surface-muted/70 focus-visible:outline-none md:grid-cols-[minmax(96px,1.2fr)_minmax(110px,1fr)_minmax(90px,1fr)_minmax(90px,0.9fr)_auto] md:gap-y-0"
    >
      {/* 姓名（+分类次要信息折叠进 tooltip） */}
      <span className="flex min-w-0 items-center gap-2 max-md:col-start-1 max-md:row-start-1">
        <ContactAvatar name={title} blob={blob} size="sm" isSelf={self} />
        <span className={`truncate ${TYPE_SCALE.cardTitle} text-ink`}>{title}</span>
        {self && (
          <span className="shrink-0 rounded-full bg-accent-solid px-1.5 py-px text-meta leading-4 font-medium text-white dark:text-slate-950">
            我
          </span>
        )}
        {status === 'archived' && <StatusBadge specUrn={obj.spec_urn} status={status} />}
      </span>
      {/* 电话 */}
      <span
        className="truncate text-meta tabular-nums text-ink-secondary max-md:col-start-1 max-md:row-start-2 max-md:text-meta"
        title={phone || undefined}
      >
        {phone || '—'}
      </span>
      {/* 组织（分类并入 tooltip） */}
      <span
        className="truncate text-meta text-ink-secondary max-md:col-start-2 max-md:row-start-2 max-md:max-w-[46vw] max-md:justify-self-end max-md:text-right max-md:text-meta"
        title={[organization, category].filter(Boolean).join(' · ') || undefined}
      >
        {organization || category || '—'}
      </span>
      {/* 生日 / 下一次纪念日 */}
      <span
        className={`flex items-center gap-1 truncate text-meta tabular-nums max-md:col-start-2 max-md:row-start-1 max-md:justify-self-end max-md:text-meta ${
          nextCelebration && nextCelebration.daysUntil <= 7 ? 'text-accent' : 'text-ink-muted'
        }`}
        title={celebrationText}
      >
        <Cake className="h-3 w-3 shrink-0" aria-hidden="true" />
        {celebrationText}
      </span>
      <span className="text-meta text-ink-muted max-md:hidden">
        {phone ? <Phone className="h-3 w-3" aria-hidden="true" /> : null}
      </span>
    </div>
  );
}
