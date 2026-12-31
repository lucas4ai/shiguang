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
  Table2,
  Users,
} from 'lucide-react';
import {
  SPEC_URNS,
  isSelfContact,
  listUpcomingContactCelebrations,
  type BlobRecord,
  type ContactCelebration,
  type ShiguangObject,
} from '@shiguang/core';
import {
  CardView,
  EmptyState,
  ListTools,
  SearchInput,
  SortSelect,
  HeaderStrip,
  MetaChip,
  ObjectPageShell,
  objectCountText,
  ObjectTable,
  CategoryChip,
  StatusCell,
  TagChips,
  StatusBadge,
  TagRow,
  ViewSwitcher,
  ContactAvatar,
  type ObjectTableColumn,
  ObjectQuickAdd,
} from '../../components/shared';
import { DENSITY, MOTION, type ObjectViewOption } from '../../design';
import { TYPE_SCALE } from '../../utils/typography';
import { useObjectFieldConfig } from '../../design/fieldConfig';
import { buildObjectFilterFields, objectFilterValue } from '../../utils/objectFilterFields';

export type ContactSortKey = 'updated_desc' | 'title_asc' | 'category_asc';

export type ContactViewId = 'list' | 'card';

/** S2 视图条：表格 / 卡片（联系人卡片网格）双视图，持久化 `shiguang_view_<specUrn>`。 */
export const CONTACT_VIEWS: readonly ObjectViewOption<ContactViewId>[] = [
  { id: 'list', label: '表格', icon: Table2 },
  { id: 'card', label: '卡片', icon: LayoutGrid },
];
void Rows3;

/** Sorts contacts by the chosen key. */
export function sortContactsBy(contacts: readonly ShiguangObject[], sortBy: ContactSortKey): ShiguangObject[] {
  // 「我」永远是第一位（自我联系人置顶）。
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

export const CONTACT_SORT_OPTIONS: ReadonlyArray<{ value: ContactSortKey; label: string }> = [
  { value: 'updated_desc', label: '最近更新' },
  { value: 'title_asc', label: '姓名 A→Z' },
  { value: 'category_asc', label: '按分类' },
];
import { useObjectFilters } from '../../components/shared/useObjectFilters';
import { filterByQuery } from '../../components/shared/SearchInput';
import { readSortValue } from '../../components/shared/SortSelect';
import './scopeHandler';
import {
  AppFlowyViewActions,
  AppFlowyViewContent,
  AppFlowyViewToolbar,
  useAppFlowyViewIntegration,
} from '../views';

export interface ContactViewProps {
  objects: ShiguangObject[];
  /** 头像 blob 查询表（payload.avatar_ref）；缺省退回文字头像。 */
  blobsById?: Record<string, BlobRecord>;
  onSelect: (obj: ShiguangObject) => void;
  onCreate?: () => void;
  /** Item 115（P1-3）：一行式复合新建（与表格/看板一致；不跳弹窗）。 */
  onQuickCreate?: (payload: Record<string, unknown>, tags: string[]) => void | Promise<void>;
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
                <span className="shrink-0 rounded-full bg-accent-solid px-1.5 py-px text-label font-medium text-white dark:text-slate-950">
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

/**
 * 联系人表格列（对象 UI 反馈 R10）：姓名 / 分类 / 电话 / 邮箱 / 组织 / 所在地 /
 * 生日·纪念日 / 标签 多列展开；分类用 CategoryChip、标签用彩色 TagChips，
 * 生日临近 7 天内用 accent 色。
 */
function buildContactColumns(
  onSelect: (obj: ShiguangObject) => void,
  nextByObject: Map<string, ContactCelebration>,
  blobsById?: Record<string, BlobRecord>
): ReadonlyArray<ObjectTableColumn> {
  void onSelect;
  return [
    {
      key: 'title',
      label: '姓名',
      cellTitle: (obj) => contactTitle(obj),
      render: (obj) => (
        <span className="flex min-w-0 items-center gap-1.5">
          <ContactAvatar
            name={contactTitle(obj)}
            blob={avatarBlobOf(obj, blobsById)}
            size="xs"
            isSelf={isSelfContact(obj)}
          />
          <span className="min-w-0 truncate font-medium text-ink">{contactTitle(obj)}</span>
          {isSelfContact(obj) && (
            <span className="shrink-0 rounded-full bg-accent-solid px-1.5 py-px text-label font-medium text-white dark:text-slate-950">
              我
            </span>
          )}
          {obj.payload?.status === 'archived' && (
            <StatusCell specUrn={SPEC_URNS.CONTACT} status="archived" />
          )}
        </span>
      ),
    },
    {
      key: 'category',
      label: '分类',
      sortValue: (obj) => textOf(obj, 'category'),
      render: (obj) => {
        const category = textOf(obj, 'category');
        return category ? <CategoryChip>{category}</CategoryChip> : <span className="text-ink-muted/50">—</span>;
      },
    },
    {
      key: 'phone',
      label: '电话',
      sortValue: (obj) => textOf(obj, 'phone'),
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
      key: 'email',
      label: '邮箱',
      secondary: true,
      sortValue: (obj) => textOf(obj, 'email'),
      render: (obj) => {
        const email = textOf(obj, 'email');
        return email ? <span className="truncate" title={email}>{email}</span> : <span className="text-ink-muted/50">—</span>;
      },
    },
    {
      key: 'organization',
      label: '组织',
      secondary: true,
      sortValue: (obj) => textOf(obj, 'organization'),
      render: (obj) => {
        const org = textOf(obj, 'organization');
        return org ? <span className="truncate" title={org}>{org}</span> : <span className="text-ink-muted/50">—</span>;
      },
    },
    {
      key: 'location',
      label: '所在地',
      secondary: true,
      sortValue: (obj) => textOf(obj, 'location'),
      render: (obj) => {
        const location = textOf(obj, 'location');
        return location ? <span className="truncate" title={location}>{location}</span> : <span className="text-ink-muted/50">—</span>;
      },
    },
    {
      key: 'birthday',
      label: '生日 / 纪念日',
      sortValue: (obj) => textOf(obj, 'birthday'),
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
            className={`inline-flex items-center gap-1 whitespace-nowrap tabular-nums text-label ${
              next && next.daysUntil <= 7 ? 'font-medium text-accent' : 'text-ink-muted'
            }`}
            title={text}
          >
            <Cake className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {text}
          </span>
        );
      },
    },
    {
      key: 'tags',
      label: '标签',
      secondary: true,
      sortValue: (obj) => (obj.tags ?? []).join(' '),
      render: (obj) => <TagChips tags={obj.tags ?? []} max={2} />,
    },
  ];
}

function avatarBlobOf(
  obj: ShiguangObject,
  blobsById?: Record<string, BlobRecord>
): BlobRecord | null {
  const ref = typeof obj.payload?.avatar_ref === 'string' ? obj.payload.avatar_ref : '';
  return ref ? blobsById?.[ref] ?? null : null;
}

export default function ContactView({
  objects,
  blobsById,
  onSelect,
  onCreate,
  onQuickCreate,
  onGoCapture,
}: ContactViewProps) {
  const [quickAddSignal, setQuickAddSignal] = useState(0);
  const quickAdd = onQuickCreate ? (
    <ObjectQuickAdd
      specUrn={SPEC_URNS.CONTACT}
      onCreate={onQuickCreate}
      onOpenAdvanced={onCreate ? () => onCreate() : undefined}
      focusSignal={quickAddSignal}
    />
  ) : null;
  const handleCreateClick = () => {
    if (onQuickCreate) {
      setQuickAddSignal((value) => value + 1);
      return;
    }
    onCreate?.();
  };
  const now = new Date();
  const tzOffset = -now.getTimezoneOffset();
    const [sortBy, setSortBy] = useState<ContactSortKey>(() =>
    readSortValue(CONTACT_SORT_OPTIONS, SPEC_URNS.CONTACT)
  );
  const [searchQuery, setSearchQuery] = useState('');

  const allContacts = useMemo(
    () => objects.filter((obj) => obj.spec_urn === SPEC_URNS.CONTACT && !obj.deleted_at),
    [objects]
  );

  /** 页内搜索（P2-3）：姓名 / 组织 / 电话 / 分类 / 标签。 */
  const { config: filterFieldConfig } = useObjectFieldConfig(SPEC_URNS.CONTACT);
  const filterFields = useMemo(
    () => buildObjectFilterFields(SPEC_URNS.CONTACT, filterFieldConfig, allContacts),
    [filterFieldConfig, allContacts]
  );
  const af = useAppFlowyViewIntegration(SPEC_URNS.CONTACT, CONTACT_VIEWS, filterFields);
  const { viewId, setViewId, animationKey } = af;
  const filter = useObjectFilters(SPEC_URNS.CONTACT, filterFields);

  const contacts = useMemo(
    () =>
      filterByQuery(
        sortContactsBy(
          allContacts.filter((obj) => filter.matches(obj, (o, key) => objectFilterValue(SPEC_URNS.CONTACT, o, key))),
          sortBy
        ),
        searchQuery,
        (obj) =>
        [
          contactTitle(obj),
          textOf(obj, 'organization'),
          textOf(obj, 'phone'),
          textOf(obj, 'category'),
          ...(Array.isArray(obj.tags) ? obj.tags : []),
        ].join(' ')
      ),
    [allContacts, searchQuery, sortBy, filter.matches]
  );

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
    () => buildContactColumns(onSelect, nextByObject, blobsById),
    [onSelect, nextByObject, blobsById]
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

  const renderCards = () => (
    <CardView
      ariaLabel="联系人卡片"
      items={contacts}
      getId={(obj) => obj.object_id}
      getLabel={(obj) => `打开联系人「${contactTitle(obj)}」`}
      onOpen={onSelect}
      renderCard={(obj) => (
        <ContactCardBody
          obj={obj}
          nextCelebration={nextByObject.get(obj.object_id) ?? null}
          blob={avatarBlobOf(obj, blobsById)}
        />
      )}
      dataAttributes={{ 'data-contact-card-grid': '' }}
    />
  );

  return (
    <ObjectPageShell
      activeFilters={filter.filterChips}
      icon={Users}
      label="联系人"
      count={objectCountText(contacts.length, allContacts.length)}
      views={
        <ViewSwitcher
          views={af.allViews}
          activeId={viewId}
          onChange={setViewId}
          ariaLabel="联系人视图切换"
          inline

          rightSlot={
            <AppFlowyViewActions
              specUrn={SPEC_URNS.CONTACT}
              fields={filterFields}
              activeViewId={viewId}
              label="联系人"
              onSwitchView={setViewId}
            />
          }
        />
      }
      tools={
        af.customView ? (
          <AppFlowyViewToolbar
            specUrn={SPEC_URNS.CONTACT}
            view={af.customView}
            fields={filterFields}
            label="联系人"
          />
        ) : (
        <>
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
          activeCount={filter.activeCount}
            onReset={filter.clearFilters}
          extra={filter.filterNodes}
        />
        </>
        )
      }
      create={
        onCreate ? (
          <button
            type="button"
            onClick={handleCreateClick}
            aria-label="新建联系人"
            title="新建联系人（⌘/Ctrl+N）"
            className={DENSITY.button.primary}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span className="sg-page-cta-label">新建联系人</span>
          </button>
        ) : undefined
      }
    >
      {af.customView ? (
        <AppFlowyViewContent
          specUrn={SPEC_URNS.CONTACT}
          label="联系人"
          view={af.customView}
          objects={allContacts}
          fields={filterFields}
          onSelect={onSelect}
          animationKey={af.animationKey}
        />
      ) : (
        <>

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
                  className="text-label text-ink-muted underline-offset-2 hover:text-ink hover:underline"
                >
                  去记录
                </button>
              )}
            </>
          }
        />
      ) : (
        <div className={DENSITY.sectionGap}>
          <div
            key={`${animationKey}::${contacts.length}`}
            className={`min-w-0 ${MOTION.viewEnterClass}`}
          >
            {viewId === 'card' ? (
              renderCards()
            ) : (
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
                        className="w-full rounded-lg border border-line bg-surface px-2 py-2 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:bg-surface-muted/60"
                      >
                        <span className="flex items-center gap-2">
                          <ContactAvatar
                            name={contactTitle(obj)}
                            blob={avatarBlobOf(obj, blobsById)}
                            size="sm"
                            isSelf={isSelfContact(obj)}
                          />
                          <span className="min-w-0 flex-1 truncate text-body font-medium text-ink">
                            {contactTitle(obj)}
                          </span>
                          {isSelfContact(obj) && (
                            <span className="shrink-0 rounded-full bg-accent-solid px-1.5 py-px text-label font-medium text-white dark:text-slate-950">
                              我
                            </span>
                          )}
                          {next && (
                            <span className="inline-flex shrink-0 items-center gap-1 text-label tabular-nums text-accent">
                              <Cake className="h-3 w-3" aria-hidden="true" />
                              {next.daysUntil === 0 ? '今天' : `${next.daysUntil} 天`}
                            </span>
                          )}
                        </span>
                        <span className="mt-1 flex flex-wrap items-center gap-1.5">
                          {category && <CategoryChip>{category}</CategoryChip>}
                          {phone && (
                            <span className="text-meta tabular-nums text-ink-secondary">{phone}</span>
                          )}
                          {organization && <span className="text-meta text-ink-muted">{organization}</span>}
                        </span>
                      </button>
                    );
                  })}
                  {contacts.length === 0 && (
                    <p className="px-4 py-6 text-center text-meta text-ink-muted">没有匹配的联系人</p>
                  )}
                </div>
                <ObjectTable
        specUrn={SPEC_URNS.CONTACT}
                  name="contact"
                  columns={contactColumns}
                  rows={contacts}
                  rowKey={(obj) => obj.object_id}
                  onRowOpen={onSelect}
                  emptyText="没有匹配的联系人"
                />
              </div>
            )}
          </div>
        </div>
      )}
        </>
      )}
      {quickAdd}
    </ObjectPageShell>
  );
}
