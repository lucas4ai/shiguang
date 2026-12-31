/**
 * 联系人（contact）页（Item 136 · 阶段 3B 对象接入）。
 *
 * 瘦身为：数据加载 + 生日/纪念日横幅 + 回调装配 + `contactSchema` + `<ObjectPage/>`：
 * - 六视图（表格/看板/画廊/列表/动态/时间线）由 `DataView` 提供，全部走 `fieldDisplay`；
 * - 看板只读：按分类（`payload.category`）只读分列展示，不可跨列拖拽、无拖拽手柄；
 *   工具栏分组提示「该对象无可用状态字段」；
 * - 姓名 / 状态 / 分类 / 电话 / 邮箱 / 组织 / 所在地 / 生日 / 标签 / 简介保留为 schema 字段，
 *   派生「近期生日 / 纪念日」只进筛选面板；7 天内生日 / 纪念日横幅保留为 `headerStrip`；
 * - 内联「新建联系人」输入（旧内联 QuickAdd）不再渲染——创建统一走底部 AI composer；
 *   顶栏「新建联系人」打开既有 ObjectFormModal（`onCreate`）；
 * - 旧 AppFlowy 六视图 / 旧表格列定义不再引用（旧文件保留可回退）；
 * - Item 155（阶段 2G hook 注入）：`createContactSchema({ blobsById })` → 恢复头像列
 *   （`ContactAvatar`）、「我」/「已归档」徽标、生日提示 affix（🎂 + 今天/还有 N 天 + 7 天内 accent）。
 */
import { useMemo } from 'react';
import { BellRing, Cake, LayoutGrid, MapPin, Phone, Table2, Users } from 'lucide-react';
import {
  SPEC_URNS,
  isSelfContact,
  listUpcomingContactCelebrations,
  type BlobRecord,
  type ContactCelebration,
  type ShiguangObject,
} from '@shiguang/core';
import { ObjectPage } from '../ObjectPage';
import { HeaderStrip } from '../../components/shared/HeaderStrip';
import { ContactAvatar } from '../../components/shared/ContactAvatar';
import { MetaChip, TagRow } from '../../components/shared/MetaChip';
import { StatusBadge } from '../../components/shared/StatusBadge';
import { objectCountText } from '../../components/shared/ObjectPageShell';
import { readSortValue } from '../../components/shared/SortSelect';
import { TYPE_SCALE } from '../../utils/typography';
import type { ObjectViewOption } from '../../design';
// Side-effect import: registers the contact scope handlers at module load.
import './scopeHandler';
import { createContactSchema, contactTitleOf } from './contactSchema';

export type ContactSortKey = 'updated_desc' | 'title_asc' | 'category_asc';

export type ContactViewId = 'list' | 'card';

/** S2 视图条（旧实现兼容导出；v3 视图集合由 DataView `data_views_v2` 管理）。 */
export const CONTACT_VIEWS: readonly ObjectViewOption<ContactViewId>[] = [
  { id: 'list', label: '表格', icon: Table2 },
  { id: 'card', label: '卡片', icon: LayoutGrid },
];

export const CONTACT_SORT_OPTIONS: ReadonlyArray<{ value: ContactSortKey; label: string }> = [
  { value: 'updated_desc', label: '最近更新' },
  { value: 'title_asc', label: '姓名 A→Z' },
  { value: 'category_asc', label: '按分类' },
];

const contactTitle = contactTitleOf;

function textOf(obj: ShiguangObject, key: string): string {
  const value = obj.payload?.[key];
  return typeof value === 'string' ? value.trim() : '';
}

/** Sorts contacts by the chosen key（「我」永远第一位）。 */
export function sortContactsBy(contacts: readonly ShiguangObject[], sortBy: ContactSortKey): ShiguangObject[] {
  const base = [...contacts].sort(
    (a, b) => Number(isSelfContact(b)) - Number(isSelfContact(a))
  );
  if (sortBy === 'title_asc') {
    return base.sort((a, b) => contactTitle(a).localeCompare(contactTitle(b), 'zh-CN'));
  }
  if (sortBy === 'category_asc') {
    return base.sort(
      (a, b) =>
        textOf(a, 'category').localeCompare(textOf(b, 'category'), 'zh-CN') ||
        contactTitle(a).localeCompare(contactTitle(b), 'zh-CN')
    );
  }
  return base.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export interface ContactViewProps {
  objects: ShiguangObject[];
  /** 头像 blob 查询表（payload.avatar_ref）；缺省退回文字头像。 */
  blobsById?: Record<string, BlobRecord>;
  onSelect: (obj: ShiguangObject) => void;
  onCreate?: () => void;
  /** 旧一行式快速新建回调（阶段 3B 起不再渲染内联输入；保留以兼容 App 既有 props）。 */
  onQuickCreate?: (payload: Record<string, unknown>, tags: string[]) => void | Promise<void>;
  onGoCapture?: () => void;
}

interface CelebrationEntry extends ContactCelebration {
  obj: ShiguangObject;
}

function avatarBlobOf(
  obj: ShiguangObject,
  blobsById?: Record<string, BlobRecord>
): BlobRecord | null {
  const ref = typeof obj.payload?.avatar_ref === 'string' ? obj.payload.avatar_ref : '';
  return ref ? blobsById?.[ref] ?? null : null;
}

/** 联系人卡片正文（兼容导出；详情页 / 旧卡片视图保留可回退）。 */
export function ContactCardBody({
  obj,
  nextCelebration,
  blob,
}: {
  obj: ShiguangObject;
  nextCelebration: ContactCelebration | null;
  blob?: BlobRecord | null;
}) {
  const status = typeof obj.payload?.status === 'string' ? obj.payload.status : 'active';
  const category = textOf(obj, 'category');
  const organization = textOf(obj, 'organization');
  const phone = textOf(obj, 'phone');
  const location = textOf(obj, 'location');
  const summary = textOf(obj, 'summary');
  const archived = status === 'archived';

  return (
    <div className={`flex h-full min-w-0 flex-col gap-2 ${archived ? 'opacity-75' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
          <ContactAvatar name={contactTitle(obj)} blob={blob} size="md" isSelf={isSelfContact(obj)} />
          <span className="min-w-0">
            <span className={`flex items-center gap-1.5 ${TYPE_SCALE.cardTitle} text-ink`}>
              <span className="truncate">{contactTitle(obj)}</span>
              {isSelfContact(obj) && (
                <span className="shrink-0 rounded-full bg-accent-solid px-1.5 py-px text-meta font-medium text-white">
                  我
                </span>
              )}
            </span>
            {(category || organization) && (
              <span className="block truncate text-meta text-ink-muted">
                {[category, organization].filter(Boolean).join(' · ')}
              </span>
            )}
          </span>
        </span>
        <StatusBadge specUrn={SPEC_URNS.CONTACT} status={status} />
      </div>

      {summary && <p className="line-clamp-2 text-meta text-ink-secondary">{summary}</p>}

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {category && <MetaChip tone="muted">{category}</MetaChip>}
        {phone && (
          <MetaChip icon={Phone} tone="default">
            {phone}
          </MetaChip>
        )}
        {location && (
          <MetaChip icon={MapPin} tone="muted">
            {location}
          </MetaChip>
        )}
        {nextCelebration && (
          <MetaChip icon={Cake} tone={nextCelebration.daysUntil <= 7 ? 'accent' : 'muted'}>
            {nextCelebration.label}
            {nextCelebration.daysUntil === 0
              ? ' 今天'
              : nextCelebration.daysUntil <= 30
                ? ` 还有 ${nextCelebration.daysUntil} 天`
                : ` ${nextCelebration.date.slice(5)}`}
          </MetaChip>
        )}
      </div>

      <TagRow tags={obj.tags ?? []} max={3} className="mt-auto" />
    </div>
  );
}

/** 聚焦底部 AI composer（§26.1 空态「跳到输入框」）；找不到时退回 onGoCapture。 */
function focusBottomComposer(fallback: () => void): void {
  if (typeof document !== 'undefined') {
    const candidates = [...document.querySelectorAll<HTMLTextAreaElement>('[data-scope-kind] textarea')];
    const visible = candidates.find((el) => el.offsetParent !== null);
    if (visible) {
      visible.focus();
      return;
    }
  }
  fallback();
}

export default function ContactView({
  objects,
  blobsById,
  onSelect,
  onCreate,
  onGoCapture,
}: ContactViewProps) {
  const contacts = useMemo(
    () =>
      sortContactsBy(
        objects.filter((obj) => obj.spec_urn === SPEC_URNS.CONTACT && !obj.deleted_at),
        readSortValue(CONTACT_SORT_OPTIONS, SPEC_URNS.CONTACT)
      ),
    [objects]
  );
  const schema = useMemo(() => createContactSchema({ blobsById }), [blobsById]);

  const now = new Date();
  const upcoming = useMemo<CelebrationEntry[]>(() => {
    const tzOffset = -now.getTimezoneOffset();
    const entries: CelebrationEntry[] = [];
    for (const obj of contacts) {
      if (obj.payload?.status === 'archived') continue;
      for (const item of listUpcomingContactCelebrations(obj.payload, now, tzOffset, 7)) {
        entries.push({ ...item, obj });
      }
    }
    entries.sort((a, b) =>
      a.reminderAt === b.reminderAt
        ? contactTitle(a.obj).localeCompare(contactTitle(b.obj), 'zh-CN')
        : a.reminderAt.localeCompare(b.reminderAt)
    );
    return entries;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contacts]);

  const headerStrip =
    upcoming.length > 0 ? (
      <HeaderStrip
        name="contact-celebration"
        bannerIcon={BellRing}
        banner={
          <>
            <span className="font-medium text-accent">近期生日 / 纪念日</span>
            {' · '}
            {upcoming
              .slice(0, 4)
              .map((entry) => {
                const who = contactTitle(entry.obj);
                const when =
                  entry.daysUntil === 0
                    ? '今天'
                    : entry.daysUntil === 1
                      ? '明天'
                      : `${entry.daysUntil} 天后`;
                return `${who} · ${entry.label}（${when}）`;
              })
              .join('；')}
            {upcoming.length > 4 ? ` 等 ${upcoming.length} 项` : ''}
          </>
        }
      />
    ) : null;

  return (
    <ObjectPage
      schema={schema}
      rows={contacts}
      icon={Users}
      countText={objectCountText(contacts.length, contacts.length)}
      onOpen={onSelect}
      onCreate={onCreate}
      createLabel="新建联系人"
      onGoCapture={onGoCapture ? () => focusBottomComposer(onGoCapture) : undefined}
      headerStrip={headerStrip}
    />
  );
}

// 保留 `avatarBlobOf` 给潜在旧卡片调用方（兼容导出，不参与 DataView 渲染）。
export { avatarBlobOf };
