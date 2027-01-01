/**
 * 联系人（contact）对象视图 schema（architecture-v3 §3.2 · design.md §24 · Item 136 / Item 149 阶段 1B）。
 *
 * 纯数据描述 + 声明的展示 hook（只读对象：`writableFields: []`）：
 * - 看板 `boardField: 'category'`（分组，自由文本）→ 只读看板（`writable: false` + 无写入口）；
 * - 展示 hook：
 *   - `renderTitleLeading`：`ContactAvatar`（`createContactSchema({ blobsById })` 注入头像 blob，缺省
 *     退回首字 / 文字头像）；
 *   - `renderTitleBadges`：「我」（`is_self`）徽标 + 已归档徽标；
 *   - `renderFieldAffix('birthday')`：🎂 + 今天 / 还有 N 天（7 天内 accent，含纪念日 `anniversaries`）；
 * - 字段完整性：spec 全字段（含 is_self / nicknames / content / anniversaries；avatar_ref / media_refs /
 *   key_points 进 filterOnlyFields）均有出口；
 * - 搜索补充 `searchText`：组织 / 电话 / 分类 / 昵称 / 简介 / 正文 / 纪念日 / 要点 / 标签；
 * - 旧键别名：`updated → updated_at`；派生 `upcoming_celebration` 只进筛选（不进数据列）。
 */
import { createElement, type ReactNode } from 'react';
import { Cake } from 'lucide-react';
import {
  SPEC_URNS,
  listUpcomingContactCelebrations,
  type BlobRecord,
  type ShiguangObject,
} from '@shiguang/core';
import type { ObjectViewSchema, ViewFieldDef } from '../../components/dataview/types';
import type { FieldDisplayContext } from '../../utils/fieldDisplay';
import { ContactAvatar } from '../../components/shared/ContactAvatar';

const CONTACT_STATUS_OPTIONS: Array<{ value: string; label: string; tone: 'success' | 'muted' }> = [
  { value: 'active', label: '活跃', tone: 'success' },
  { value: 'archived', label: '已归档', tone: 'muted' },
];

export function contactTitleOf(obj: ShiguangObject): string {
  const title = obj.payload?.title;
  return typeof title === 'string' && title.trim() ? title.trim() : '未命名联系人';
}

export function contactStatusOf(obj: ShiguangObject): string {
  return obj.payload?.status === 'archived' ? 'archived' : 'active';
}

/** 是否「我」本人联系人（payload.is_self）。 */
export function isSelfContact(obj: ShiguangObject): boolean {
  return obj.payload?.is_self === true;
}

const textOf = (obj: ShiguangObject, key: string): string | null => {
  const raw = obj.payload?.[key];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
};

function stringsOf(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
    : [];
}

/** 纪念日列表可读文本：`结婚纪念日 06-01`。 */
export function contactAnniversariesTextOf(obj: ShiguangObject): string | null {
  const raw = obj.payload?.anniversaries;
  if (!Array.isArray(raw)) return null;
  const parts: string[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const label = typeof rec.label === 'string' ? rec.label.trim() : '';
    const date = typeof rec.date === 'string' ? rec.date.trim() : '';
    const text = [label, date].filter(Boolean).join(' ');
    if (text) parts.push(text);
  }
  return parts.length > 0 ? parts.join('；') : null;
}

/** 7 天内是否有生日 / 纪念日（派生筛选口径，与联系人生日横幅一致）。 */
export function contactHasUpcomingCelebration(obj: ShiguangObject, now: Date = new Date()): boolean {
  if (obj.payload?.status === 'archived') return false;
  const tzOffset = -now.getTimezoneOffset();
  return listUpcomingContactCelebrations(obj.payload, now, tzOffset, 7).length > 0;
}

/** 头像 blob：payload.avatar_ref 指向的 image/* blob（缺省返回 null → 文字头像）。 */
export function contactAvatarBlobOf(
  obj: ShiguangObject,
  blobsById?: Record<string, BlobRecord>
): BlobRecord | null {
  if (!blobsById) return null;
  const ref = obj.payload?.avatar_ref;
  if (typeof ref !== 'string' || !ref) return null;
  const blob = blobsById[ref];
  if (blob?.data_url && blob.mime_type?.startsWith('image/')) return blob;
  return null;
}

export const CONTACT_FIELDS: ViewFieldDef<ShiguangObject>[] = [
  { key: 'title', label: '姓名', kind: 'text', width: 180, display: (obj) => contactTitleOf(obj as ShiguangObject) },
  {
    key: 'status',
    label: '状态',
    kind: 'status',
    writable: false,
    width: 88,
    options: CONTACT_STATUS_OPTIONS,
    display: (obj) => contactStatusOf(obj as ShiguangObject),
  },
  { key: 'category', label: '分类', kind: 'text', width: 100, display: (obj) => textOf(obj as ShiguangObject, 'category') ?? undefined },
  { key: 'phone', label: '电话', kind: 'text', width: 130, display: (obj) => textOf(obj as ShiguangObject, 'phone') ?? undefined },
  { key: 'email', label: '邮箱', kind: 'text', width: 170, display: (obj) => textOf(obj as ShiguangObject, 'email') ?? undefined },
  { key: 'organization', label: '组织', kind: 'text', width: 130, display: (obj) => textOf(obj as ShiguangObject, 'organization') ?? undefined },
  { key: 'location', label: '所在地', kind: 'text', width: 110, display: (obj) => textOf(obj as ShiguangObject, 'location') ?? undefined },
  { key: 'birthday', label: '生日', kind: 'date', width: 120 },
  { key: 'tags', label: '标签', kind: 'tags', width: 140 },
  { key: 'summary', label: '简介', kind: 'longtext', maxChars: 60, defaultHidden: true, width: 200 },
  { key: 'reminder_at', label: '提醒时间', kind: 'datetime', defaultHidden: true, width: 132 },
  { key: 'updated_at', label: '更新时间', kind: 'datetime', defaultHidden: true, width: 132 },
  {
    key: 'is_self',
    label: '本人',
    kind: 'bool',
    defaultHidden: true,
    width: 72,
    display: (obj) => isSelfContact(obj as ShiguangObject),
  },
  {
    key: 'nicknames',
    label: '昵称',
    kind: 'tags',
    defaultHidden: true,
    width: 150,
    display: (obj) => stringsOf((obj as ShiguangObject).payload?.nicknames),
  },
  {
    key: 'content',
    label: '正文',
    kind: 'longtext',
    maxChars: 60,
    defaultHidden: true,
    width: 200,
    display: (obj) => textOf(obj as ShiguangObject, 'content') ?? undefined,
  },
  {
    key: 'anniversaries',
    label: '纪念日',
    kind: 'text',
    maxChars: 48,
    defaultHidden: true,
    width: 160,
    display: (obj) => contactAnniversariesTextOf(obj as ShiguangObject) ?? undefined,
  },
];

/** 派生 / 二进制引用字段（只进筛选，不进数据列）。 */
export const CONTACT_FILTER_ONLY_FIELDS: ViewFieldDef<ShiguangObject>[] = [
  {
    key: 'upcoming_celebration',
    label: '近期生日 / 纪念日',
    kind: 'derived',
    writable: false,
    display: (obj) => contactHasUpcomingCelebration(obj as ShiguangObject),
  },
  {
    key: 'avatar_ref',
    label: '头像引用',
    kind: 'text',
    writable: false,
    display: (obj) => textOf(obj as ShiguangObject, 'avatar_ref') ?? undefined,
  },
  {
    key: 'media_refs',
    label: '媒体引用',
    kind: 'refs',
    writable: false,
    display: (obj) => stringsOf((obj as ShiguangObject).payload?.media_refs),
  },
  {
    key: 'key_points',
    label: '要点',
    kind: 'tags',
    writable: false,
    display: (obj) => stringsOf((obj as ShiguangObject).payload?.key_points),
  },
];

export interface ContactSchemaDeps {
  /** 头像 blob 查询表（payload.avatar_ref）；缺省回退文字头像。 */
  blobsById?: Record<string, BlobRecord>;
}

/** 搜索补充：组织 / 电话 / 邮箱 / 分类 / 昵称 / 简介 / 正文 / 纪念日 / 要点 / 标签。 */
export function contactSearchTextOf(obj: ShiguangObject): string {
  const parts: string[] = [];
  for (const key of ['organization', 'phone', 'email', 'category', 'summary', 'content', 'location'] as const) {
    const v = textOf(obj, key);
    if (v) parts.push(v);
  }
  for (const nickname of stringsOf(obj.payload?.nicknames)) parts.push(nickname);
  const anniversaries = contactAnniversariesTextOf(obj);
  if (anniversaries) parts.push(anniversaries);
  for (const point of stringsOf(obj.payload?.key_points)) parts.push(point);
  for (const tag of obj.tags ?? []) {
    if (typeof tag === 'string' && tag.trim()) parts.push(tag.trim());
  }
  return parts.join(' ');
}

export function createContactSchema(deps: ContactSchemaDeps = {}): ObjectViewSchema<ShiguangObject> {
  const blobsById = deps.blobsById;
  const renderTitleLeading = (obj: ShiguangObject, _ctx: FieldDisplayContext): ReactNode => {
    return createElement(
      'span',
      {
        // 冻结 DOM 契约锚点（contract.mjs titleBadge('avatar')）：头像前导包一层带 kind 的锚点，
        // 不改变现有渲染（仍产出 ContactAvatar，形态 / 尺寸 / 注入路径不变）。
        'data-title-badge': 'avatar',
        className: 'inline-flex shrink-0 items-center',
      },
      createElement(ContactAvatar, {
        name: contactTitleOf(obj),
        blob: contactAvatarBlobOf(obj, blobsById),
        size: 'xs',
        isSelf: isSelfContact(obj),
      })
    );
  };
  const renderTitleBadges = (obj: ShiguangObject, _ctx: FieldDisplayContext): ReactNode => {
    const children: ReactNode[] = [];
    if (isSelfContact(obj)) {
      children.push(
        createElement(
          'span',
          {
            key: 'self',
            'data-title-badge': 'self',
            className: 'shrink-0 rounded-full bg-accent-solid px-1.5 py-px text-meta font-medium text-white',
          },
          '我'
        )
      );
    }
    if (contactStatusOf(obj) === 'archived') {
      children.push(
        createElement(
          'span',
          {
            key: 'archived',
            'data-title-badge': 'archived',
            className: 'shrink-0 rounded-full bg-surface-muted px-1.5 py-px text-meta font-medium text-ink-muted',
          },
          '已归档'
        )
      );
    }
    if (children.length === 0) return null;
    return createElement('span', { className: 'inline-flex shrink-0 items-center gap-1' }, ...children);
  };
  const renderFieldAffix = (
    fieldKey: string,
    obj: ShiguangObject,
    ctx: FieldDisplayContext
  ): ReactNode | null => {
    if (fieldKey !== 'birthday') return null;
    if (contactStatusOf(obj) === 'archived') return null;
    const now = new Date(ctx?.now ?? Date.now());
    const tzOffset = -now.getTimezoneOffset();
    const upcoming = listUpcomingContactCelebrations(obj.payload, now, tzOffset, 30);
    const next = upcoming[0];
    if (!next) return null;
    const text =
      next.daysUntil === 0 ? `${next.label} · 今天` : `${next.label} · 还有 ${next.daysUntil} 天`;
    const soon = next.daysUntil <= 7;
    return createElement(
      'span',
      {
        'data-celebration-days': next.daysUntil,
        'data-field-affix': 'celebration',
        className: `inline-flex items-center gap-1 whitespace-nowrap tabular-nums text-body ${
          soon ? 'font-medium text-accent' : 'text-ink-muted'
        }`,
        title: text,
      },
      createElement(Cake, { className: 'h-3.5 w-3.5 shrink-0', 'aria-hidden': 'true' }),
      text
    );
  };
  return {
    specUrn: SPEC_URNS.CONTACT,
    label: '联系人',
    getId: (obj) => obj.object_id,
    getTitle: (obj) => contactTitleOf(obj),
    getUpdatedAt: (obj) => String(obj.updated_at ?? ''),
    boardField: 'category',
    timelineField: 'updated_at',
    feedField: 'updated_at',
    fields: CONTACT_FIELDS,
    filterOnlyFields: CONTACT_FILTER_ONLY_FIELDS,
    defaultViews: ['table'],
    legacyKeyAliases: { updated: 'updated_at' },
    groupableFields: ['category', 'status', 'organization'],
    writableFields: [],
    searchText: contactSearchTextOf,
    renderTitleLeading,
    renderTitleBadges,
    renderFieldAffix,
  };
}

/** 默认联系人 schema：供测试 / 快照复用；页面注入头像 blob 时使用 `createContactSchema({ blobsById })`。 */
export const contactSchema: ObjectViewSchema<ShiguangObject> = createContactSchema();
