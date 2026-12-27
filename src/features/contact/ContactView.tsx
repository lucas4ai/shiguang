/**
 * 联系人（contact）专属视图：按 category 分组的卡片流 + 顶部「近期生日 / 纪念日」
 * 提示条（7 天内，沿用 bill 待扣横幅风格）+ 每张卡的下一次生日/纪念日倒计时。
 * 详情走通用 ObjectWorkspace。
 */
import { useMemo, useState } from 'react';
import {
  BellRing,
  Cake,
  LayoutGrid,
  MapPin,
  Phone,
  Plus,
  Rows3,
  User,
  Users,
} from 'lucide-react';
import {
  SPEC_URNS,
  listUpcomingContactCelebrations,
  type ContactCelebration,
  type ShiguangObject,
} from '@shiguang/core';
import {
  ContactListRow,
  CountLine,
  EmptyState,
  SearchInput,
  SortSelect,
  HeaderStrip,
  MetaChip,
  ObjectPageHeader,
  SectionGroup,
  StatusBadge,
  TagRow,
  ViewSwitcher,
} from '../../components/shared';
import { MOTION, useObjectView, type ObjectViewOption } from '../../design';
import { TYPE_SCALE } from '../../utils/typography';

export type ContactSortKey = 'updated_desc' | 'title_asc' | 'category_asc';

export type ContactViewId = 'cards' | 'list';

/** S2 视图条：卡片（分组卡流）/ 列表（一行四列关键信息）双视图，持久化 `shiguang_view_<specUrn>`。 */
export const CONTACT_VIEWS: readonly ObjectViewOption<ContactViewId>[] = [
  { id: 'cards', label: '卡片', icon: LayoutGrid },
  { id: 'list', label: '列表', icon: Rows3 },
];

/** Sorts contacts by the chosen key. */
export function sortContactsBy(contacts: readonly ShiguangObject[], sortBy: ContactSortKey): ShiguangObject[] {
  const base = [...contacts];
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

export const CONTACT_SORT_OPTIONS: ReadonlyArray<{ value: ContactSortKey; label: string }> = [
  { value: 'updated_desc', label: '最近更新' },
  { value: 'title_asc', label: '姓名 A→Z' },
  { value: 'category_asc', label: '按分类' },
];
import { filterByQuery } from '../../components/shared/SearchInput';
import { readSortValue } from '../../components/shared/SortSelect';
import './scopeHandler';

export interface ContactViewProps {
  objects: ShiguangObject[];
  onSelect: (obj: ShiguangObject) => void;
  onCreate?: () => void;
  onGoCapture?: () => void;
}

interface CelebrationEntry extends ContactCelebration {
  obj: ShiguangObject;
}

function contactTitle(obj: ShiguangObject): string {
  const title = obj.payload?.title;
  return typeof title === 'string' && title.trim() ? title.trim() : '未命名联系人';
}

function textOf(obj: ShiguangObject, key: string): string {
  const value = obj.payload?.[key];
  return typeof value === 'string' ? value.trim() : '';
}

function ContactCard({
  obj,
  nextCelebration,
  onSelect,
}: {
  obj: ShiguangObject;
  nextCelebration: ContactCelebration | null;
  onSelect: (obj: ShiguangObject) => void;
}) {
  const status = typeof obj.payload?.status === 'string' ? obj.payload.status : 'active';
  const category = textOf(obj, 'category');
  const organization = textOf(obj, 'organization');
  const phone = textOf(obj, 'phone');
  const location = textOf(obj, 'location');
  const summary = textOf(obj, 'summary');
  const archived = status === 'archived';

  return (
    <button
      type="button"
      data-object-row={obj.object_id}
      onClick={() => onSelect(obj)}
      className={`flex h-full flex-col gap-2 rounded-lg border border-line bg-surface p-3.5 text-left transition-colors hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
        archived ? 'opacity-75' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-muted text-ink-secondary">
            <User className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className={`block truncate ${TYPE_SCALE.cardTitle} text-ink`}>
              {contactTitle(obj)}
            </span>
            {(category || organization) && (
              <span className="block truncate text-[11px] text-ink-muted">
                {[category, organization].filter(Boolean).join(' · ')}
              </span>
            )}
          </span>
        </span>
        <StatusBadge specUrn={SPEC_URNS.CONTACT} status={status} />
      </div>

      {summary && <p className="line-clamp-2 text-xs leading-5 text-ink-secondary">{summary}</p>}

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
    </button>
  );
}

export default function ContactView({
  objects,
  onSelect,
  onCreate,
  onGoCapture,
}: ContactViewProps) {
  const now = new Date();
  const tzOffset = -now.getTimezoneOffset();
  const { viewId, setViewId, animationKey } = useObjectView<ContactViewId>(
    SPEC_URNS.CONTACT,
    CONTACT_VIEWS
  );
  const [sortBy, setSortBy] = useState<ContactSortKey>(() =>
    readSortValue(CONTACT_SORT_OPTIONS, SPEC_URNS.CONTACT)
  );
  const [searchQuery, setSearchQuery] = useState('');

  const allContacts = useMemo(
    () => objects.filter((obj) => obj.spec_urn === SPEC_URNS.CONTACT && !obj.deleted_at),
    [objects]
  );

  /** 页内搜索（P2-3）：姓名 / 组织 / 电话 / 分类 / 标签。 */
  const contacts = useMemo(
    () =>
      [
        ...filterByQuery(sortContactsBy(allContacts, sortBy), searchQuery, (obj) =>
          [
            contactTitle(obj),
            textOf(obj, 'organization'),
            textOf(obj, 'phone'),
            textOf(obj, 'category'),
            ...(Array.isArray(obj.tags) ? obj.tags : []),
          ].join(' ')
        ),
      ],
    [allContacts, searchQuery, sortBy]
  );

  const grouped = useMemo(() => {
    const map = new Map<string, ShiguangObject[]>();
    for (const obj of contacts) {
      const category = textOf(obj, 'category') || '未分类';
      const list = map.get(category) ?? [];
      list.push(obj);
      map.set(category, list);
    }
    const groups = Array.from(map.entries()).map(([category, items]) => ({
      category,
      items: [...items].sort((a, b) => {
        if (a.spec_urn !== b.spec_urn) return 0;
        return contactTitle(a).localeCompare(contactTitle(b), 'zh-CN');
      }),
    }));
    groups.sort((a, b) => {
      if (a.category === '未分类') return 1;
      if (b.category === '未分类') return -1;
      return a.category.localeCompare(b.category, 'zh-CN');
    });
    return groups;
  }, [contacts]);

  const upcoming = useMemo<CelebrationEntry[]>(() => {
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

  const nextByObject = useMemo(() => {
    const map = new Map<string, ContactCelebration>();
    for (const obj of contacts) {
      const next = listUpcomingContactCelebrations(obj.payload, now, tzOffset, 400)[0];
      if (next) map.set(obj.object_id, next);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contacts]);

  const renderBanner = () => {
    if (upcoming.length === 0) return null;
    const parts = upcoming.slice(0, 4).map((entry) => {
      const who = contactTitle(entry.obj);
      const when =
        entry.daysUntil === 0 ? '今天' : entry.daysUntil === 1 ? '明天' : `${entry.daysUntil} 天后`;
      return `${who} · ${entry.label}（${when}）`;
    });
    return (
      <HeaderStrip
        name="contact-celebration"
        bannerIcon={BellRing}
        banner={
          <>
            <span className="font-medium text-accent">近期生日 / 纪念日</span>
            {' · '}
            {parts.join('；')}
            {upcoming.length > 4 ? ` 等 ${upcoming.length} 项` : ''}
          </>
        }
      />
    );
  };

  return (
    <div className="space-y-3 sm:space-y-5">
      <ObjectPageHeader
        icon={Users}
        title="联系人"
        description="人物档案 · 生日提醒"
        descriptionTitle="人物 / 机构档案：联系方式、关系分类、生日与纪念日；生日/纪念日按 MM-DD 每年重复并派生提醒。"
        meta={`${allContacts.length} 位联系人`}
        actions={
          onCreate ? (
            <button
              type="button"
              onClick={onCreate}
              aria-label="新建联系人"
              title="新建联系人"
              className="sg-page-cta inline-flex shrink-0 items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-accent-hover dark:text-slate-950"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span className="sg-page-cta-label">新建联系人</span>
            </button>
          ) : undefined
        }
      />

      {renderBanner()}

      {allContacts.length === 0 ? (
        <EmptyState
          icon={Users}
          title="还没有联系人"
          description="点击「新建联系人」填写姓名、电话、关系分类与生日，或在「记录」里直接说「张三是我大学同学，电话138xxxx，生日3月5号」。"
          action={
            <>
              {onCreate && (
                <button
                  type="button"
                  onClick={onCreate}
                  className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-accent-hover dark:text-slate-950"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  新建联系人
                </button>
              )}
              {onGoCapture && (
                <button
                  type="button"
                  onClick={onGoCapture}
                  className="text-xs text-ink-muted underline-offset-2 hover:text-ink hover:underline"
                >
                  去记录
                </button>
              )}
            </>
          }
        />
      ) : (
        <div className="space-y-3 sm:space-y-5">
          {/* S2 视图条：卡片 / 列表（UnderlineTabBar，持久化 shiguang_view_<specUrn>）；排序挂 rightSlot。 */}
          <ViewSwitcher
            views={CONTACT_VIEWS}
            activeId={viewId}
            onChange={setViewId}
            ariaLabel="联系人视图切换"
            rightSlot={
              <div className="flex items-center gap-2">
                <SearchInput
                  value={searchQuery}
                  onChange={setSearchQuery}
                  ariaLabel="在联系人中搜索"
                  name="contact"
                  resultAnnouncement={`联系人：${contacts.length} 位`}
                  onClear={() => setSearchQuery('')}
                />
                <SortSelect
                  options={CONTACT_SORT_OPTIONS}
                  value={sortBy}
                  onChange={setSortBy}
                  ariaLabel="联系人排序方式"
                  specUrn={SPEC_URNS.CONTACT}
                />
              </div>
            }
          />
          <CountLine
            total={allContacts.length}
            shown={contacts.length}
            unit="位联系人"
            extra={<span>{grouped.length} 个分类</span>}
            name="contact"
          />
          <div
            key={`${animationKey}::${viewId}`}
            className={`min-w-0 ${MOTION.viewEnterClass}`}
          >
            {viewId === 'list' ? (
              /* S5 列表视图：姓名 / 电话 / 组织 / 生日一行四列（放不下截断，次
                 要信息折叠 tooltip），光格行式 1px 分隔。 */
              <div data-contact-list>
                <div className="grid grid-cols-[minmax(96px,1.2fr)_minmax(110px,1fr)_minmax(90px,1fr)_minmax(90px,0.9fr)_auto] gap-x-3 border-b border-line px-4 pb-1.5 text-[11px] font-medium text-ink-muted max-md:hidden">
                  <span>姓名</span>
                  <span>电话</span>
                  <span>组织</span>
                  <span>生日 / 纪念日</span>
                  <span />
                </div>
                {contacts.map((obj) => (
                  <ContactListRow
                    key={obj.object_id}
                    obj={obj}
                    nextCelebration={nextByObject.get(obj.object_id) ?? null}
                    onSelect={onSelect}
                  />
                ))}
                {contacts.length === 0 && (
                  <p className="px-4 py-6 text-center text-xs text-ink-muted">没有匹配的联系人</p>
                )}
              </div>
            ) : (
              grouped.map((group) => (
                <SectionGroup key={group.category} title={group.category} count={group.items.length}>
                  <div className="grid gap-3 pt-1 sm:grid-cols-2 xl:grid-cols-3">
                    {group.items.map((obj) => (
                      <ContactCard
                        key={obj.object_id}
                        obj={obj}
                        nextCelebration={nextByObject.get(obj.object_id) ?? null}
                        onSelect={onSelect}
                      />
                    ))}
                  </div>
                </SectionGroup>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
