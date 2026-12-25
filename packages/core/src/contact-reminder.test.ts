import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveContactReminderAt,
  listUpcomingContactCelebrations,
  SPEC_URNS,
  getSpec,
} from './index';

test('event / contact specs are registered as built-ins with typed urns', () => {
  const event = getSpec(SPEC_URNS.EVENT);
  const contact = getSpec(SPEC_URNS.CONTACT);
  assert.ok(event);
  assert.ok(contact);
  assert.deepEqual(event?.payload_schema.required, ['title', 'start_at']);
  assert.deepEqual(contact?.payload_schema.required, ['title']);
  assert.equal(event?.title, '日程');
  assert.equal(contact?.title, '联系人');
});

test('deriveContactReminderAt returns null without birthday or anniversaries', () => {
  const now = new Date('2026-12-25T10:00:00+08:00');
  assert.equal(deriveContactReminderAt({ title: '张三' }, now, 480), null);
  assert.equal(deriveContactReminderAt({ title: '张三', birthday: null, anniversaries: [] }, now, 480), null);
});

test('deriveContactReminderAt rolls over to next year for a passed month-day', () => {
  const now = new Date('2026-12-25T10:00:00+08:00');
  assert.equal(
    deriveContactReminderAt({ birthday: '1990-03-05' }, now, 480),
    '2027-03-05T09:00:00+08:00'
  );
});

test('deriveContactReminderAt handles same-day before and after 09:00', () => {
  assert.equal(
    deriveContactReminderAt(
      { birthday: '1990-03-05' },
      new Date('2026-03-05T08:00:00+08:00'),
      480
    ),
    '2026-03-05T09:00:00+08:00'
  );
  assert.equal(
    deriveContactReminderAt(
      { birthday: '1990-03-05' },
      new Date('2026-03-05T09:00:00+08:00'),
      480
    ),
    '2027-03-05T09:00:00+08:00'
  );
});

test('deriveContactReminderAt clamps Feb 29 to Feb 28 in non-leap years and keeps it in leap years', () => {
  assert.equal(
    deriveContactReminderAt(
      { birthday: '2000-02-29' },
      new Date('2027-01-01T10:00:00+08:00'),
      480
    ),
    '2027-02-28T09:00:00+08:00'
  );
  assert.equal(
    deriveContactReminderAt(
      { birthday: '2000-02-29' },
      new Date('2028-01-01T10:00:00+08:00'),
      480
    ),
    '2028-02-29T09:00:00+08:00'
  );
});

test('deriveContactReminderAt picks the nearest among birthday and multiple anniversaries', () => {
  const now = new Date('2026-12-25T10:00:00+08:00');
  const payload = {
    birthday: '1990-12-31',
    anniversaries: [
      { label: '结婚纪念日', date: '2015-01-02' },
      { label: '相识纪念日', date: '2018-12-28' },
    ],
  };
  assert.equal(deriveContactReminderAt(payload, now, 480), '2026-12-28T09:00:00+08:00');
  // 去掉更近的纪念日后取生日（12-31）而不是下一个（01-02）
  payload.anniversaries = [{ label: '结婚纪念日', date: '2015-01-02' }];
  assert.equal(deriveContactReminderAt(payload, now, 480), '2026-12-31T09:00:00+08:00');
});

test('deriveContactReminderAt honors the supplied timezone offset', () => {
  // 2026-03-05 08:30 local at UTC-05:00 = 13:30 UTC -> today 09:00 local = 14:00 UTC (future)
  const now = new Date('2026-03-05T13:30:00Z');
  assert.equal(
    deriveContactReminderAt({ birthday: '1990-03-05' }, now, -300),
    '2026-03-05T09:00:00-05:00'
  );
  // At UTC+05:30 the local time is 19:00, past today's 09:00 -> next year
  assert.equal(
    deriveContactReminderAt({ birthday: '1990-03-05' }, now, 330),
    '2027-03-05T09:00:00+05:30'
  );
});

test('listUpcomingContactCelebrations returns only occurrences within the window sorted by soonest', () => {
  const now = new Date('2026-12-25T10:00:00+08:00');
  const payload = {
    birthday: '1990-12-30',
    anniversaries: [
      { label: '相识纪念日', date: '2018-12-27' },
      { label: '结婚纪念日', date: '2015-03-01' },
    ],
  };
  const upcoming = listUpcomingContactCelebrations(payload, now, 480, 7);
  assert.deepEqual(
    upcoming.map((item) => [item.label, item.date, item.daysUntil]),
    [
      ['相识纪念日', '2026-12-27', 2],
      ['生日', '2026-12-30', 5],
    ]
  );
  assert.equal(upcoming[0].reminderAt, '2026-12-27T09:00:00+08:00');
});
