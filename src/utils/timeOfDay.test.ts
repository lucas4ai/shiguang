import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TIME_OF_DAY_TABLE,
  deriveReminderFromStart,
  formatLocalIso,
  formatOffsetSuffix,
  parseIsoWithOffset,
  resolveDefaultStart,
  shiftIsoMinutes,
} from './timeOfDay';

/** Local offset suffix of this machine — keeps the assertions TZ-independent. */
function localOffset(): string {
  return formatOffsetSuffix(-new Date().getTimezoneOffset());
}

const NOW = new Date(2026, 11, 25, 11, 20, 0, 0); // 2026-12-25 11:20 local

test('TIME_OF_DAY_TABLE carries the ADR-006 hard-rule-12 defaults', () => {
  const byPeriod = new Map(TIME_OF_DAY_TABLE.map((entry) => [entry.period, entry]));
  assert.equal(byPeriod.get('morning')?.hour, 8);
  assert.equal(byPeriod.get('forenoon')?.hour, 9);
  assert.equal(byPeriod.get('noon')?.hour, 12);
  assert.equal(byPeriod.get('afternoon')?.hour, 14);
  assert.equal(byPeriod.get('dusk')?.hour, 18);
  assert.equal(byPeriod.get('evening')?.hour, 19);
  assert.equal(byPeriod.get('late_night')?.hour, 22);
});

test('resolveDefaultStart: 「晚上」 maps to 19:00 local today', () => {
  const iso = resolveDefaultStart('晚上我要跟郭飞聚餐，请提醒我', NOW);
  assert.equal(iso, `2026-12-25T19:00:00${localOffset()}`);
});

test('resolveDefaultStart: explicit clock beats the time-of-day table (晚上8点 → 20:00)', () => {
  assert.equal(
    resolveDefaultStart('晚上8点我要跟郭飞聚餐', NOW),
    `2026-12-25T20:00:00${localOffset()}`
  );
  assert.equal(
    resolveDefaultStart('今晚8点半开会', NOW),
    `2026-12-25T20:30:00${localOffset()}`
  );
  // 明确钟点 + 时段词冲突时，钟点永远优先
  assert.equal(
    resolveDefaultStart('傍晚7点出发', NOW),
    `2026-12-25T19:00:00${localOffset()}`
  );
});

test('resolveDefaultStart: 明天下午3点 → next day 15:00 local', () => {
  assert.equal(
    resolveDefaultStart('明天下午3点开会', NOW),
    `2026-12-26T15:00:00${localOffset()}`
  );
  assert.equal(
    resolveDefaultStart('后天上午10点体检', NOW),
    `2026-12-27T10:00:00${localOffset()}`
  );
  assert.equal(
    resolveDefaultStart('明晚吃饭', NOW),
    `2026-12-26T19:00:00${localOffset()}`
  );
});

test('resolveDefaultStart: 今天 / 今晚 / 明晚 anchors shift the local day', () => {
  assert.equal(resolveDefaultStart('今晚聚餐', NOW), `2026-12-25T19:00:00${localOffset()}`);
  assert.equal(resolveDefaultStart('今天下午开会', NOW), `2026-12-25T14:00:00${localOffset()}`);
  assert.equal(resolveDefaultStart('中午吃饭', NOW), `2026-12-25T12:00:00${localOffset()}`);
});

test('resolveDefaultStart: no time words → null (all-day / timeless input)', () => {
  assert.equal(resolveDefaultStart('买牛奶', NOW), null);
  assert.equal(resolveDefaultStart('记一下郭飞说的方案', NOW), null);
  assert.equal(resolveDefaultStart('', NOW), null);
  // 明确的过去日期不猜成今天
  assert.equal(resolveDefaultStart('昨天晚上聚餐', NOW), null);
});

test('resolveDefaultStart crosses month / year boundaries correctly', () => {
  const dec31 = new Date(2026, 11, 31, 23, 10, 0, 0);
  assert.equal(
    resolveDefaultStart('明天早上8点跑步', dec31),
    `2027-01-01T08:00:00${localOffset()}`
  );
  const jan31 = new Date(2026, 0, 31, 9, 0, 0, 0);
  assert.equal(
    resolveDefaultStart('明天下午3点开会', jan31),
    `2026-02-01T15:00:00${localOffset()}`
  );
});

test('deriveReminderFromStart subtracts exactly one hour and keeps the offset', () => {
  assert.equal(
    deriveReminderFromStart('2026-12-25T19:00:00+08:00'),
    '2026-12-25T18:00:00+08:00'
  );
  assert.equal(
    deriveReminderFromStart('2026-12-26T15:00:00+08:00'),
    '2026-12-26T14:00:00+08:00'
  );
});

test('deriveReminderFromStart is correct across day / month / year boundaries', () => {
  assert.equal(
    deriveReminderFromStart('2026-01-01T00:30:00+08:00'),
    '2025-12-31T23:30:00+08:00'
  );
  assert.equal(
    deriveReminderFromStart('2026-03-01T00:00:00+08:00'),
    '2026-02-28T23:00:00+08:00'
  );
  // Negative offsets keep their own suffix (-05:00) instead of shifting to UTC.
  assert.equal(
    deriveReminderFromStart('2026-06-15T09:00:00-05:00'),
    '2026-06-15T08:00:00-05:00'
  );
  assert.equal(deriveReminderFromStart('不是时间'), null);
});

test('shiftIsoMinutes / parseIsoWithOffset round-trip offsets', () => {
  const parsed = parseIsoWithOffset('2026-12-25T19:00:00+08:00');
  assert.ok(parsed);
  assert.equal(parsed.offsetMinutes, 480);
  assert.equal(shiftIsoMinutes('2026-12-25T23:30:00+08:00', 60), '2026-12-26T00:30:00+08:00');
  assert.equal(parseIsoWithOffset('2026-12-25T19:00:00Z')?.offsetMinutes, 0);
  assert.equal(parseIsoWithOffset('2026-12-25'), null);
});

test('formatLocalIso renders the local wall clock with its offset suffix', () => {
  const iso = formatLocalIso(NOW);
  assert.ok(iso.startsWith('2026-12-25T11:20:00'));
  assert.ok(iso.endsWith(localOffset()));
});
