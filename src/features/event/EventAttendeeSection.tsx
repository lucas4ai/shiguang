/**
 * 日程详情「参与者」区块：列出当前关联的联系人（relations where
 * src_id=event, dst_id=contact, kind='attendee'），支持从联系人对象中搜索 /
 * 多选添加与移除（写/删 attendee relation，actor_kind='human'）。
 */
import { useEffect, useMemo, useState } from 'react';
import { Search, UserPlus, Users, X } from 'lucide-react';
import {
  SPEC_URNS,
  isSelfContact,
  listEventAttendeeIds,
  type BlobRecord,
  type ObjectRelation,
  type ShiguangObject,
} from '@shiguang/core';
import { ContactAvatar } from '../../components/shared/ContactAvatar';
import { contactDisplayName } from './eventUtils';

export interface EventAttendeeSectionProps {
  eventId: string;
  relations: readonly ObjectRelation[];
  /** All available contact objects (non-deleted are pickable). */
  contacts: readonly ShiguangObject[];
  /** 头像 blob 查询表（payload.avatar_ref）。 */
  blobsById?: Record<string, BlobRecord>;
  /** Replace the event's attendee set; App/writer plans add/remove relations. */
  onSetAttendees?: (eventId: string, contactIds: string[]) => void | Promise<void>;
  onOpenObjectById?: (objectId: string) => void;
}

function sameIdSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((id) => setB.has(id));
}

function contactMeta(contact: ShiguangObject): string {
  const parts: string[] = [];
  for (const key of ['category', 'organization']) {
    const value = contact.payload?.[key];
    if (typeof value === 'string' && value.trim()) parts.push(value.trim());
  }
  return parts.join(' · ');
}

export function EventAttendeeSection({
  eventId,
  relations,
  contacts,
  blobsById,
  onSetAttendees,
  onOpenObjectById,
}: EventAttendeeSectionProps) {
  const propIds = useMemo(
    () => listEventAttendeeIds(relations, eventId),
    [relations, eventId]
  );
  // Optimistic selection while the queued relation write is in flight, so
  // rapid multi-select clicks accumulate instead of racing the props refresh.
  const [pendingIds, setPendingIds] = useState<string[] | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    setPendingIds(null);
    setPickerOpen(false);
    setQuery('');
  }, [eventId]);

  useEffect(() => {
    if (pendingIds && sameIdSet(pendingIds, propIds)) setPendingIds(null);
  }, [pendingIds, propIds]);

  const selectedIds = pendingIds ?? propIds;

  const contactsSorted = useMemo(
    () =>
      contacts
        .filter((contact) => contact.spec_urn === SPEC_URNS.CONTACT && !contact.deleted_at)
        .sort(
          (a, b) =>
            Number(isSelfContact(b)) - Number(isSelfContact(a)) ||
            contactDisplayName(a, a.object_id).localeCompare(
              contactDisplayName(b, b.object_id),
              'zh-CN'
            )
        ),
    [contacts]
  );

  const contactById = useMemo(
    () => new Map(contactsSorted.map((contact) => [contact.object_id, contact])),
    [contactsSorted]
  );

  const selectedContacts = useMemo(
    () =>
      selectedIds
        .map((id) => contactById.get(id))
        .filter((contact): contact is ShiguangObject => Boolean(contact)),
    [selectedIds, contactById]
  );

  const filteredContacts = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return contactsSorted;
    return contactsSorted.filter((contact) => {
      const haystack = [
        contactDisplayName(contact, contact.object_id),
        contactMeta(contact),
        typeof contact.payload?.phone === 'string' ? contact.payload.phone : '',
        typeof contact.payload?.email === 'string' ? contact.payload.email : '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(needle);
    });
  }, [contactsSorted, query]);

  const commitIds = (nextIds: string[]) => {
    if (!onSetAttendees) return;
    const deduped = nextIds.filter(
      (id, index, arr) => Boolean(id) && arr.indexOf(id) === index
    );
    setPendingIds(deduped);
    try {
      const result = onSetAttendees(eventId, deduped);
      if (result && typeof (result as Promise<void>).catch === 'function') {
        (result as Promise<void>).catch(() => setPendingIds(null));
      }
    } catch {
      setPendingIds(null);
    }
  };

  const removeContact = (contactId: string) => {
    commitIds(selectedIds.filter((id) => id !== contactId));
  };

  const toggleContact = (contactId: string, checked: boolean) => {
    commitIds(
      checked
        ? [...selectedIds, contactId]
        : selectedIds.filter((id) => id !== contactId)
    );
  };

  return (
    <section
      aria-label="参与者"
      className="space-y-3 border-t border-line pt-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="inline-flex items-center gap-1.5 text-meta font-semibold text-ink-secondary">
          <Users className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
          参与者
          <span className="font-normal tabular-nums text-ink-muted">
            {selectedContacts.length}
          </span>
        </h4>
        {onSetAttendees && (
          <button
            type="button"
            aria-expanded={pickerOpen}
            onClick={() => setPickerOpen((open) => !open)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-line-strong bg-surface px-2.5 py-1.5 text-meta font-medium text-ink-secondary transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            {pickerOpen ? '收起选择器' : '添加参与者'}
          </button>
        )}
      </div>

      {selectedContacts.length === 0 ? (
        <p className="text-meta text-ink-muted">
          暂未添加参与者。点击「添加参与者」从联系人中选择，关系写入 attendee（event → contact）。
        </p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {selectedContacts.map((contact) => {
            const name = contactDisplayName(contact, contact.object_id);
            const self = isSelfContact(contact);
            const avatarRef = typeof contact.payload?.avatar_ref === 'string' ? contact.payload.avatar_ref : '';
            return (
              <span
                key={contact.object_id}
                data-attendee-chip={contact.object_id}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-muted py-0.5 pl-0.5 pr-2 text-meta text-ink-secondary"
              >
                <ContactAvatar
                  name={name}
                  blob={avatarRef ? blobsById?.[avatarRef] ?? null : null}
                  size="xs"
                  isSelf={self}
                />
                {self && (
                  <span className="rounded-full bg-accent px-1.5 py-px text-meta leading-4 font-medium text-white dark:text-slate-950">
                    我
                  </span>
                )}
                {onOpenObjectById ? (
                  <button
                    type="button"
                    onClick={() => onOpenObjectById(contact.object_id)}
                    title={`查看联系人 ${name}`}
                    className="max-w-[10rem] truncate hover:text-accent hover:underline focus-visible:outline-none focus-visible:underline"
                  >
                    {name}
                  </button>
                ) : (
                  <span className="max-w-[10rem] truncate">{name}</span>
                )}
                {onSetAttendees && (
                  <button
                    type="button"
                    aria-label={`移除参与者 ${name}`}
                    title="移除参与者"
                    onClick={() => removeContact(contact.object_id)}
                    className="rounded-full p-0.5 text-ink-muted transition-colors hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-rose-400 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </span>
            );
          })}
        </div>
      )}

      {pickerOpen && onSetAttendees && (
        <div
          role="group"
          aria-label="选择参与者"
          className="overflow-hidden rounded-lg border border-line bg-surface"
        >
          <div className="border-b border-line p-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索联系人姓名 / 分类 / 机构 / 电话"
                aria-label="搜索联系人"
                className="w-full rounded-md border border-line-strong bg-surface py-1.5 pl-8 pr-2.5 text-meta text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
              />
            </div>
          </div>
          {contactsSorted.length === 0 ? (
            <p className="px-3 py-3 text-meta text-ink-muted">
              还没有联系人对象，请先在「联系人」中新建。
            </p>
          ) : filteredContacts.length === 0 ? (
            <p className="px-3 py-3 text-meta text-ink-muted">没有匹配的联系人。</p>
          ) : (
            <ul className="max-h-60 divide-y divide-line/60 overflow-y-auto">
              {filteredContacts.map((contact) => {
                const name = contactDisplayName(contact, contact.object_id);
                const checked = selectedIds.includes(contact.object_id);
                const meta = contactMeta(contact);
                return (
                  <li key={contact.object_id}>
                    <label className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-meta text-ink transition-colors hover:bg-surface-muted/60">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(event) =>
                          toggleContact(contact.object_id, event.target.checked)
                        }
                        className="h-3.5 w-3.5 shrink-0 accent-[var(--sg-accent)]"
                      />
                      <ContactAvatar
                        name={name}
                        blob={
                          typeof contact.payload?.avatar_ref === 'string'
                            ? blobsById?.[contact.payload.avatar_ref] ?? null
                            : null
                        }
                        size="sm"
                        isSelf={isSelfContact(contact)}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 font-medium">
                          <span className="truncate">{name}</span>
                          {isSelfContact(contact) && (
                            <span className="shrink-0 rounded-full bg-accent px-1.5 py-px text-meta leading-4 text-white dark:text-slate-950">
                              我
                            </span>
                          )}
                        </span>
                        {meta && (
                          <span className="block truncate text-meta text-ink-muted">
                            {meta}
                          </span>
                        )}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
