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
  CountLine,
  EmptyState,
  ListTools,
  SearchInput,
  SortSelect,
  HeaderStrip,
  MetaChip,
  ObjectPageHeader,
  ObjectTable,
  CategoryChip,
  StatusCell,
  TagChips,
  SectionGroup,
  StatusBadge,
  TagRow,
  ViewSwitcher,
  type ObjectTableColumn,
} from '../../components/shared';
import { DENSITY, MOTION, useObjectView, type ObjectViewOption } from '../../design';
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
              <span className="block truncate text-[12px] text-ink-muted">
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

/**
 * 联系人表格列（对象 UI 反馈 R10）：姓名 / 分类 / 电话 / 邮箱 / 组织 / 所在地 /
 * 生日·纪念日 / 标签 多列展开；分类用 CategoryChip、标签用彩色 TagChips，
 * 生日临近 7 天内用 accent 色。
 */
function buildContactColumns(
  onSelect: (obj: ShiguangObject) => void,
  nextByObject: Map<string, ContactCelebration>
): ReadonlyArray<ObjectTableColumn> {
  void onSelect;
  return [
    {
      label: '姓名',
      render: (obj) => (
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="min-w-0 truncate font-medium text-ink">{contactTitle(obj)}</span>
          {obj.payload?.status === 'archived' && (
            <StatusCell specUrn={SPEC_URNS.CONTACT} status="archived" />
          )}
        </span>
      ),
    },
    {
      label: '分类',
      render: (obj) => {
        const category = textOf(obj, 'category');
        return category ? <CategoryChip>{category}</CategoryChip> : <span className="text-ink-muted/50">—</span>;
      },
    },
    {
      label: '电话',
      render: (obj) => {
        const phone = textOf(obj, 'phone');
        return phone ? (
          <span className="whitespace-nowrap tabular-nums">{phone}</span>
        ) : (
          <span className="text-ink-muted/50">—</span>
        );
      },
    },
    {
      label: '邮箱',
      render: (obj) => {
        const email = textOf(obj, 'email');
        return email ? <span className="truncate" title={email}>{email}</span> : <span className="text-ink-muted/50">—</span>;
      },
    },
    {
      label: '组织',
      render: (obj) => {
        const org = textOf(obj, 'organization');
        return org ? <span className="truncate" title={org}>{org}</span> : <span className="text-ink-muted/50">—</span>;
      },
    },
    {
      label: '所在地',
      render: (obj) => {
        const location = textOf(obj, 'location');
        return location ? <span className="truncate" title={location}>{location}</span> : <span className="text-ink-muted/50">—</span>;
      },
    },
    {
      label: '生日 / 纪念日',
      render: (obj) => {
        const next = nextByObject.get(obj.object_id) ?? null;
        const birthday = textOf(obj, 'birthday');
        const text = next
          ? next.daysUntil === 0
            ? `${next.label} · 今天`
            : next.daysUntil <= 30
              ? `${next.label} · ${next.daysUntil} 天`
              : `${next.label} · ${next.date.slice(5)}`
          : birthday || '—';
        return (
          <span
            className={`inline-flex items-center gap-1 whitespace-nowrap tabular-nums text-[12px] ${
              next && next.daysUntil <= 7 ? 'font-medium text-accent' : 'text-ink-muted'
            }`}
            title={text}
          >
            <Cake className="h-3 w-3 shrink-0" aria-hidden="true" />
            {text}
          </span>
        );
      },
    },
    {
      label: '标签',
      render: (obj) => <TagChips tags={obj.tags ?? []} max={2} />,
    },
  ];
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

  const contactColumns = useMemo(
    () => buildContactColumns(onSelect, nextByObject),
    [onSelect, nextByObject]
  );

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
    <div className={DENSITY.sectionGap}>
      <ObjectPageHeader
        icon={Users}
        title="联系人"
        descriptionTitle="人物 / 机构档案：联系方式、关系分类、生日与纪念日；生日/纪念日按 MM-DD 每年重复并派生提醒。"
        views={
          allContacts.length > 0 ? (
            <ViewSwitcher
              views={CONTACT_VIEWS}
              activeId={viewId}
              onChange={setViewId}
              ariaLabel="联系人视图切换"
              inline
            />
          ) : undefined
        }
        actions={
          onCreate ? (
            <button
              type="button"
              onClick={onCreate}
              aria-label="新建联系人"
              title="新建联系人"
              className={DENSITY.button.primary}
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
          description="点「新建联系人」或说一句话。"
          action={
            <>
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
        <div className={DENSITY.sectionGap}>
          <div className="flex items-center justify-between gap-2">
            <CountLine
              total={allContacts.length}
              shown={contacts.length}
              unit="位联系人"
              extra={<span>{grouped.length} 个分类</span>}
              name="contact"
            />
            <ListTools
              name="contact"
              search={
                <SearchInput
                  value={searchQuery}
                  onChange={setSearchQuery}
                  ariaLabel="在联系人中搜索"
                  name="contact"
                  resultAnnouncement={`联系人：${contacts.length} 位`}
                  onClear={() => setSearchQuery('')}
                />
              }
              sort={
                <SortSelect
                  options={CONTACT_SORT_OPTIONS}
                  value={sortBy}
                  onChange={setSortBy}
                  ariaLabel="联系人排序方式"
                  specUrn={SPEC_URNS.CONTACT}
                />
              }
            />
          </div>
          <div
            key={`${animationKey}::${viewId}`}
            className={`min-w-0 ${MOTION.viewEnterClass}`}
          >
            {viewId === 'list' ? (
              /* 对象 UI 反馈 R10：联系人列表改多列表格 —— 姓名 / 分类 / 电话 /
                 邮箱 / 组织 / 所在地 / 生日·纪念日 / 标签；手机降级紧凑卡片行。 */
              <div data-contact-list>
                <div className="space-y-2 md:hidden" data-contact-table-cards>
                  {contacts.map((obj) => {
                    const phone = textOf(obj, 'phone');
                    const organization = textOf(obj, 'organization');
                    const category = textOf(obj, 'category');
                    const next = nextByObject.get(obj.object_id) ?? null;
                    return (
                      <button
                        key={obj.object_id}
                        type="button"
                        data-object-row={obj.object_id}
                        onClick={() => onSelect(obj)}
                        className="w-full rounded-lg border border-line bg-surface px-3.5 py-2.5 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:bg-surface-muted/60"
                      >
                        <span className="flex items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">
                            {contactTitle(obj)}
                          </span>
                          {next && (
                            <span className="inline-flex shrink-0 items-center gap-1 text-[12px] tabular-nums text-accent">
                              <Cake className="h-3 w-3" aria-hidden="true" />
                              {next.daysUntil === 0 ? '今天' : `${next.daysUntil} 天`}
                            </span>
                          )}
                        </span>
                        <span className="mt-1 flex flex-wrap items-center gap-1.5">
                          {category && <CategoryChip>{category}</CategoryChip>}
                          {phone && (
                            <span className="text-[12px] tabular-nums text-ink-secondary">{phone}</span>
                          )}
                          {organization && <span className="text-[12px] text-ink-muted">{organization}</span>}
                        </span>
                      </button>
                    );
                  })}
                  {contacts.length === 0 && (
                    <p className="px-4 py-6 text-center text-xs text-ink-muted">没有匹配的联系人</p>
                  )}
                </div>
                <ObjectTable
                  name="contact"
                  columns={contactColumns}
                  rows={contacts}
                  rowKey={(obj) => obj.object_id}
                  onRowOpen={onSelect}
                  emptyText="没有匹配的联系人"
                />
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
