/**
 * 联系人详情「参与日程」区块：从 attendee relations 反查 event 对象
 * （src_id=event, dst_id=contact, kind='attendee'），按 start_at 升序展示，
 * 点击跳转到日程详情。
 */
import { useMemo } from 'react';
import { CalendarDays, ChevronRight, Clock, MapPin } from 'lucide-react';
import { SPEC_URNS, type ObjectRelation, type ShiguangObject } from '@shiguang/core';
import { MetaChip, StatusBadge } from '../../components/shared';
import {
  eventStartDate,
  eventsForContact,
  formatEventDayLabel,
  formatEventTimeRange,
} from '../event/eventUtils';

export interface ContactEventsSectionProps {
  contactId: string;
  relations: readonly ObjectRelation[];
  events: readonly ShiguangObject[];
  onOpenObjectById?: (objectId: string) => void;
}

export function ContactEventsSection({
  contactId,
  relations,
  events,
  onOpenObjectById,
}: ContactEventsSectionProps) {
  const attendedEvents = useMemo(
    () => eventsForContact(contactId, relations, events),
    [contactId, relations, events]
  );
  const nowYear = new Date().getFullYear();

  return (
    <section aria-label="参与日程" className="space-y-3 border-t border-line pt-4">
      <h4 className="inline-flex items-center gap-1.5 text-meta font-semibold text-ink-secondary">
        <CalendarDays className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
        参与日程
        <span className="font-normal tabular-nums text-ink-muted">
          {attendedEvents.length}
        </span>
      </h4>

      {attendedEvents.length === 0 ? (
        <p className="text-meta text-ink-muted">
          暂未参与任何日程。可在日程详情「参与者」中将该联系人添加为参与人。
        </p>
      ) : (
        <ul className="divide-y divide-line/60 overflow-hidden rounded-lg border border-line bg-surface">
          {attendedEvents.map((event) => {
            const status =
              typeof event.payload?.status === 'string'
                ? event.payload.status
                : 'scheduled';
            const title =
              typeof event.payload?.title === 'string' && event.payload.title.trim()
                ? event.payload.title.trim()
                : '未命名日程';
            const location =
              typeof event.payload?.location === 'string'
                ? event.payload.location.trim()
                : '';
            const start = eventStartDate(event);
            const dayLabel = start
              ? `${start.getFullYear() !== nowYear ? `${start.getFullYear()}年` : ''}${formatEventDayLabel(start)}`
              : '时间待定';
            const row = (
              <>
                <StatusBadge specUrn={SPEC_URNS.EVENT} status={status} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-meta font-medium text-ink">
                    {title}
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1">
                    <MetaChip icon={CalendarDays} tone="muted">
                      {dayLabel}
                    </MetaChip>
                    <MetaChip icon={Clock} tone="muted">
                      {formatEventTimeRange(event)}
                    </MetaChip>
                    {location && (
                      <MetaChip icon={MapPin} tone="muted">
                        {location}
                      </MetaChip>
                    )}
                  </span>
                </span>
                {onOpenObjectById && (
                  <ChevronRight
                    className="h-3.5 w-3.5 shrink-0 text-ink-muted"
                    aria-hidden="true"
                  />
                )}
              </>
            );
            return (
              <li key={event.object_id}>
                {onOpenObjectById ? (
                  <button
                    type="button"
                    onClick={() => onOpenObjectById(event.object_id)}
                    aria-label={`查看日程 ${title}`}
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
                  >
                    {row}
                  </button>
                ) : (
                  <div className="flex items-center gap-3 px-3 py-2.5">{row}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
