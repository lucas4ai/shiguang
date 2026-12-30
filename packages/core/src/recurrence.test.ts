import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  allHolidaySegments,
  dayKind,
  diffDays,
  holidaySegments,
  HOLIDAY_DATA_MAX_YEAR,
  HOLIDAY_DATA_MIN_YEAR,
  HOLIDAY_DATA_YEARS,
  isHolidayDataCovered,
  isWorkday,
  segmentAt,
  weekdayOf,
} from './holiday-calendar';
import {
  lunarDayLabel,
  lunarLeapMonth,
  lunarMonthLabel,
  lunarToSolar,
  solarToLunar,
} from './lunar-calendar';
import {
  applyRecurrenceRuleToPayload,
  describeRecurrenceRule,
  deriveRecurrenceReminderAt,
  normalizeRecurrenceRule,
  nextOccurrence,
  nextOccurrences,
  recurrenceDataWarning,
  RECURRENCE_REMINDER_GRACE_MS,
  type RecurrenceRule,
} from './recurrence';

const TZ = 480; // +08:00
const at = (iso: string) => new Date(iso);

function rule(partial: Record<string, unknown>): RecurrenceRule {
  const normalized = normalizeRecurrenceRule(partial);
  assert.ok(normalized, `规则应可清洗：${JSON.stringify(partial)}`);
  return normalized;
}

// ---------------------------------------------------------------- 节假日日历

test('节假日数据覆盖 2004–2027，未覆盖年份显式返回 null（不猜）', () => {
  assert.equal(HOLIDAY_DATA_MIN_YEAR, 2004);
  assert.equal(HOLIDAY_DATA_MAX_YEAR, 2027);
  assert.ok(HOLIDAY_DATA_YEARS.includes(2026));
  assert.equal(isHolidayDataCovered(2028), false);
  assert.equal(dayKind('2028-01-01'), null);
  assert.equal(isWorkday('2028-01-01'), false);
});

test('2026 春节段 = 02-15…02-23，前夜补班 02-14（周六算工作日）', () => {
  const seg = holidaySegments(2026, 2026).find((s) => s.name === '春节');
  assert.ok(seg);
  assert.equal(seg!.start, '2026-02-15');
  assert.equal(seg!.end, '2026-02-23');
  assert.equal(dayKind('2026-02-14'), 'makeup_workday'); // 周六补班
  assert.equal(isWorkday('2026-02-14'), true);
  assert.equal(dayKind('2026-02-21'), 'legal_holiday'); // 段内周六仍是法定假期
  assert.equal(dayKind('2026-03-07'), 'weekend'); // 普通周六
  assert.equal(dayKind('2026-03-06'), 'workday');
  assert.equal(segmentAt('2026-02-21')?.name, '春节');
});

test('2026 全年 7 段法定假期（元旦/春节/清明/劳动节/端午/中秋/国庆节）', () => {
  const names = holidaySegments(2026, 2026).map((s) => s.name);
  assert.deepEqual(names, ['元旦', '春节', '清明', '劳动节', '端午', '中秋', '国庆节']);
});

test('日期工具：addDays / diffDays / weekdayOf', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(diffDays('2026-12-30', '2027-02-03'), 35);
  assert.equal(weekdayOf('2026-12-30'), 3); // 周三
  assert.equal(addDays('2026-13-01', 1), null);
});

// ---------------------------------------------------------------- 农历

test('农历换算与官方节假日数据互相印证（春节 / 中秋 / 端午）', () => {
  assert.deepEqual(lunarToSolar(2026, 1, 1), { year: 2026, month: 2, day: 17 });
  assert.deepEqual(lunarToSolar(2027, 1, 1), { year: 2027, month: 2, day: 6 });
  assert.deepEqual(lunarToSolar(2026, 8, 15), { year: 2026, month: 9, day: 25 });
  assert.deepEqual(lunarToSolar(2026, 5, 5), { year: 2026, month: 6, day: 19 });
  const back = solarToLunar(2026, 9, 25);
  assert.deepEqual(back, { lunarYear: 2026, lunarMonth: 8, lunarDay: 15, isLeap: false });
  assert.equal(lunarLeapMonth(2025), 6);
  assert.deepEqual(lunarToSolar(2025, 6, 1, false), { year: 2025, month: 6, day: 25 });
  assert.deepEqual(lunarToSolar(2025, 6, 1, true), { year: 2025, month: 7, day: 25 });
  assert.equal(lunarToSolar(2025, 7, 1, true), null); // 2025 只闰六月
  assert.equal(lunarMonthLabel(8, false), '八月');
  assert.equal(lunarMonthLabel(6, true), '闰六月');
  assert.equal(lunarDayLabel(1), '初一');
  assert.equal(lunarDayLabel(15), '十五');
  assert.equal(lunarDayLabel(30), '三十');
});

// ---------------------------------------------------------------- 规则清洗

test('normalizeRecurrenceRule：脏输入 → null；clamp 与去重', () => {
  assert.equal(normalizeRecurrenceRule(null), null);
  assert.equal(normalizeRecurrenceRule({ freq: 'wat' }), null);
  assert.equal(normalizeRecurrenceRule('每天'), null);
  const r = normalizeRecurrenceRule({
    freq: 'weekly',
    byWeekday: [5, 1, 5, 9, 'x'],
    interval: 0,
    time: { hour: 99, minute: -3 },
  });
  assert.ok(r);
  assert.deepEqual(r!.byWeekday, [1, 5]);
  assert.equal(r!.interval, 1);
  assert.deepEqual(r!.time, { hour: 9, minute: 0 });
  const m = normalizeRecurrenceRule({ freq: 'monthly', byMonthDay: [15, 1, 15] });
  assert.deepEqual(m!.byMonthDay, [1, 15]);
});

// ---------------------------------------------------------------- 工作日 / 常规频率

test('workday：跳过法定节假日与普通周末，调休补班日算工作日', () => {
  // 本地 2026-12-31 08:00 → 当天 09:00 仍未来；之后 2027-01-01…03 元旦 → 01-04 周一
  const r = rule({ freq: 'workday', time: { hour: 9, minute: 0 } });
  const occ = nextOccurrences(r, { now: at('2026-12-31T00:00:00Z'), tzOffsetMinutes: TZ, limit: 3 });
  assert.deepEqual(
    occ.map((o) => o.date),
    ['2026-12-31', '2027-01-04', '2027-01-05']
  );
  // 2026-02-13（周五）→ 02-14 是春节调休补班周六 → 算工作日
  const occ2 = nextOccurrences(r, { now: at('2026-02-13T00:00:00Z'), tzOffsetMinutes: TZ, limit: 2 });
  assert.deepEqual(occ2.map((o) => o.date), ['2026-02-13', '2026-02-14']);
});

test('weekly / monthly（月末夹取）/ yearly / daily interval', () => {
  const weekly = rule({ freq: 'weekly', byWeekday: [1], time: { hour: 8, minute: 0 } });
  assert.equal(
    nextOccurrence(weekly, { now: at('2026-12-30T01:00:00Z'), tzOffsetMinutes: TZ })?.date,
    '2027-01-04'
  );
  const monthly = rule({ freq: 'monthly', byMonthDay: [31], time: { hour: 10, minute: 0 } });
  const occ = nextOccurrences(monthly, { now: at('2026-01-31T00:00:00Z'), tzOffsetMinutes: TZ, limit: 3 });
  assert.deepEqual(occ.map((o) => o.date), ['2026-01-31', '2026-02-28', '2026-03-31']);
  const yearly = rule({ freq: 'yearly', byMonth: 3, byMonthDay: [8], time: { hour: 9, minute: 0 } });
  assert.equal(
    nextOccurrence(yearly, { now: at('2026-12-30T01:00:00Z'), tzOffsetMinutes: TZ })?.at,
    '2027-03-08T09:00:00+08:00'
  );
  const daily = rule({ freq: 'daily', interval: 3, time: { hour: 7, minute: 30 } });
  // 本地 2026-12-30 09:00，当天 07:30 已过 → 第一次是 01-02（间隔 3 天的等差序列）
  const d = nextOccurrences(daily, { now: at('2026-12-30T01:00:00Z'), tzOffsetMinutes: TZ, limit: 2 });
  assert.deepEqual(d.map((o) => o.date), ['2027-01-02', '2027-01-05']);
  assert.equal(d[0]!.at, '2027-01-02T07:30:00+08:00');
});

test('endsAt 截断：超过失效日不再产生触发', () => {
  const r = rule({ freq: 'daily', endsAt: '2026-12-31', time: { hour: 9, minute: 0 } });
  const occ = nextOccurrences(r, { now: at('2026-12-30T01:00:00Z'), tzOffsetMinutes: TZ, limit: 5 });
  assert.deepEqual(occ.map((o) => o.date), ['2026-12-30', '2026-12-31']);
});

// ------------------------------------------- Owner 原句：法定假期前 2 天 14:30

const OWNER_RULE = rule({
  freq: 'holiday',
  holidayAnchor: 'before',
  offsetDays: 2,
  offsetUnit: 'day',
  dayFilter: { skipWeekend: true, keepIfLegalHoliday: true },
  time: { hour: 14, minute: 30 },
});

test('Owner 规则：2026-12-30 09:00 起 → 元旦前2天(12-30) / 春节前2天(02-03) / 清明前2天(04-01)', () => {
  const occ = nextOccurrences(OWNER_RULE, {
    now: at('2026-12-30T01:00:00Z'), // 本地 09:00
    tzOffsetMinutes: TZ,
    limit: 3,
  });
  assert.deepEqual(
    occ.map((o) => o.at),
    [
      '2026-12-30T14:30:00+08:00', // 元旦 2027-01-01 前 2 天
      '2027-02-03T14:30:00+08:00', // 春节 2027-02-05 前 2 天
      '2027-04-01T14:30:00+08:00', // 清明 2027-04-03 前 2 天
    ]
  );
  assert.equal(occ[1]!.label, '春节前2天');
  assert.deepEqual(occ[1]!.segment, { name: '春节', start: '2027-02-05', end: '2027-02-13' });
});

test('Owner 规则文案：法定假期前2天 14:30（跳过普通周末，落在法定节假日内的周末保留）', () => {
  assert.equal(
    describeRecurrenceRule(OWNER_RULE),
    '法定假期前2天 14:30（跳过普通周末，落在法定节假日内的周末保留）'
  );
});

test('落点是周末但属法定假期 → 保留；落点是普通周末 → 跳过本次（不顺延）', () => {
  // 2027 春节段 02-05…02-13，末日 02-13 是周六且属法定假期段
  const inHoliday = rule({
    freq: 'holiday',
    holidayAnchor: 'on',
    anchorPoint: 'segmentEnd',
    holidayNames: ['春节'],
    dayFilter: { skipWeekend: true, keepIfLegalHoliday: true },
    time: { hour: 14, minute: 30 },
  });
  assert.equal(weekdayOf('2027-02-13'), 6);
  assert.equal(
    nextOccurrence(inHoliday, { now: at('2027-01-01T00:00:00Z'), tzOffsetMinutes: TZ })?.date,
    '2027-02-13'
  );
  // 同一落点，不开 keepIfLegalHoliday → 只剩「假期段内非法定假日的周末」才会被跳过；
  // 这里改测普通周末：2027 端午 06-09 之后第 4 天 = 06-13（周日，普通周末）
  const plainWeekend = rule({
    freq: 'holiday',
    holidayAnchor: 'after',
    offsetDays: 4,
    holidayNames: ['端午'],
    dayFilter: { skipWeekend: true },
    time: { hour: 9, minute: 0 },
  });
  assert.equal(weekdayOf('2027-06-13'), 0);
  assert.equal(
    nextOccurrence(plainWeekend, { now: at('2027-05-01T00:00:00Z'), tzOffsetMinutes: TZ }),
    null
  );
  // 去掉过滤 → 06-13 正常触发
  const unfiltered = rule({
    freq: 'holiday',
    holidayAnchor: 'after',
    offsetDays: 4,
    holidayNames: ['端午'],
    time: { hour: 9, minute: 0 },
  });
  assert.equal(
    nextOccurrence(unfiltered, { now: at('2027-05-01T00:00:00Z'), tzOffsetMinutes: TZ })?.date,
    '2027-06-13'
  );
});

test('工作日步进：跨周末/调休补班日按工作日数', () => {
  // 2026 春节首日 02-15（周日）往前 1 个工作日 = 02-14（周六补班日 → 算工作日）
  const back1 = rule({
    freq: 'holiday',
    holidayAnchor: 'before',
    offsetDays: 1,
    offsetUnit: 'workday',
    holidayNames: ['春节'],
    time: { hour: 14, minute: 30 },
  });
  assert.equal(
    nextOccurrence(back1, { now: at('2026-01-01T00:00:00Z'), tzOffsetMinutes: TZ })?.date,
    '2026-02-14'
  );
  // 2027 清明首日 04-03（周六）往前 2 个工作日 = 04-01（周四）
  const back2 = rule({
    freq: 'holiday',
    holidayAnchor: 'before',
    offsetDays: 2,
    offsetUnit: 'workday',
    holidayNames: ['清明'],
    time: { hour: 14, minute: 30 },
  });
  const occ = nextOccurrences(back2, { now: at('2027-01-01T00:00:00Z'), tzOffsetMinutes: TZ, limit: 2 });
  // 2028 年放假安排未覆盖 → 只有 2027 这一次（不静默猜）
  assert.deepEqual(occ.map((o) => o.date), ['2027-04-01']);
  // 2027 劳动节末日 05-05 往后 2 个工作日 = 05-06、05-07
  const after2 = rule({
    freq: 'holiday',
    holidayAnchor: 'after',
    offsetDays: 2,
    offsetUnit: 'workday',
    holidayNames: ['劳动节'],
    time: { hour: 9, minute: 0 },
  });
  assert.equal(
    nextOccurrence(after2, { now: at('2027-01-01T00:00:00Z'), tzOffsetMinutes: TZ })?.date,
    '2027-05-07'
  );
});

test('workdayOnly 过滤：只要工作日（含调休补班日），排除周末与法定假期', () => {
  const r = rule({
    freq: 'holiday',
    holidayAnchor: 'after',
    offsetDays: 1,
    holidayNames: ['端午'],
    dayFilter: { workdayOnly: true },
    time: { hour: 9, minute: 0 },
  });
  // 2026 端午 06-19…06-21，06-22 是周一工作日 → 保留
  assert.equal(
    nextOccurrence(r, { now: at('2026-05-01T00:00:00Z'), tzOffsetMinutes: TZ })?.date,
    '2026-06-22'
  );
});

test('未覆盖年份（2028）不静默：数据警告 + 只返回已覆盖年份能算出的触发', () => {
  const r = rule({
    freq: 'holiday',
    holidayAnchor: 'before',
    offsetDays: 2,
    holidayNames: ['元旦'],
    time: { hour: 14, minute: 30 },
  });
  const occ = nextOccurrences(r, { now: at('2027-12-01T00:00:00Z'), tzOffsetMinutes: TZ, limit: 3 });
  assert.deepEqual(occ.map((o) => o.date), []); // 2028 元旦无数据 → 算不出（不猜）
  const warning = recurrenceDataWarning(r, at('2027-12-01T00:00:00Z'), TZ);
  assert.ok(warning && warning.includes('2027'));
  assert.equal(recurrenceDataWarning(r, at('2026-01-01T00:00:00Z'), TZ), null);
});

// ---------------------------------------------------------------- 农历规则

test('农历生日（八月十五）：逐年滚动，跨年正确', () => {
  const r = rule({ freq: 'lunar', lunarMonth: 8, lunarDay: 15, time: { hour: 9, minute: 0 } });
  const occ = nextOccurrences(r, { now: at('2026-12-30T01:00:00Z'), tzOffsetMinutes: TZ, limit: 2 });
  assert.deepEqual(occ.map((o) => o.date), ['2027-09-15', '2028-10-03']);
  assert.equal(occ[0]!.label, '农历八月十五');
});

test('农历闰月策略：skip 跳过闰月；keep 闰月同月日也算一次', () => {
  const skip = rule({ freq: 'lunar', lunarMonth: 6, lunarDay: 1, lunarLeap: 'skip', time: { hour: 9, minute: 0 } });
  const keep = rule({ freq: 'lunar', lunarMonth: 6, lunarDay: 1, lunarLeap: 'keep', time: { hour: 9, minute: 0 } });
  const from = at('2025-06-01T00:00:00Z');
  const skipOcc = nextOccurrences(skip, { now: from, tzOffsetMinutes: TZ, limit: 3 });
  const keepOcc = nextOccurrences(keep, { now: from, tzOffsetMinutes: TZ, limit: 4 });
  assert.deepEqual(skipOcc.map((o) => o.date), ['2025-06-25', '2026-07-14', '2027-07-04']);
  assert.ok(!skipOcc.some((o) => o.date === '2025-07-25'));
  assert.deepEqual(keepOcc.slice(0, 2).map((o) => o.date), ['2025-06-25', '2025-07-25']);
  assert.equal(keepOcc[1]!.label, '农历闰六月初一');
});

test('农历每月初一 / 十五（lunarMonth 为空）', () => {
  const r = rule({ freq: 'lunar', lunarDay: 1, time: { hour: 8, minute: 0 } });
  const occ = nextOccurrences(r, { now: at('2026-12-30T01:00:00Z'), tzOffsetMinutes: TZ, limit: 3 });
  // 2026-12-30 = 农历十一月廿二 → 下一个初一 = 农历腊月初一（2027-01-08）
  assert.equal(occ[0]!.date, '2027-01-08');
  assert.match(occ[0]!.label, /^农历/);
  assert.ok(occ[0]!.date < occ[1]!.date);
});

// ---------------------------------------------------------------- 派生 reminder_at

test('deriveRecurrenceReminderAt：24h 宽限内仍返回这一次，超出则推下一次', () => {
  const payload = { recurrence_rule: OWNER_RULE };
  // occurrence = 2026-12-30 14:30 +08；此刻为当天 15:30（已过 1h）→ 仍算这一次
  assert.equal(
    deriveRecurrenceReminderAt(payload, at('2026-12-30T07:30:00Z'), TZ),
    '2026-12-30T14:30:00+08:00'
  );
  // 过了 24h 宽限（12-31 16:00）→ 推到下一次（2027-02-03）
  assert.equal(
    deriveRecurrenceReminderAt(payload, at('2026-12-31T08:00:00Z'), TZ),
    '2027-02-03T14:30:00+08:00'
  );
  assert.equal(RECURRENCE_REMINDER_GRACE_MS, 86_400_000);
  assert.equal(deriveRecurrenceReminderAt({}, at('2026-12-30T07:30:00Z'), TZ), null);
});

test('applyRecurrenceRuleToPayload：清洗规则 + 写文案 + 确定性重写 reminder_at', () => {
  const now = at('2026-12-30T01:00:00Z'); // 本地 09:00
  const out = applyRecurrenceRuleToPayload(
    {
      title: '国债逆回购',
      reminder_at: '2026-12-30T09:00:00+08:00', // 模型瞎猜的
      recurrence_rule: {
        freq: 'holiday',
        holidayAnchor: 'before',
        offsetDays: 2,
        dayFilter: { skipWeekend: true, keepIfLegalHoliday: true },
        time: { hour: 14, minute: 30 },
      },
      recurrence: null,
    },
    now,
    TZ
  );
  assert.deepEqual(out.recurrence, '法定假期前2天 14:30（跳过普通周末，落在法定节假日内的周末保留）');
  assert.equal(out.reminder_at, '2026-12-30T14:30:00+08:00');
  assert.equal((out.recurrence_rule as RecurrenceRule).freq, 'holiday');
  // 无法识别的规则 → 原样返回（不静默改字段）
  const bad = applyRecurrenceRuleToPayload({ recurrence_rule: { freq: 'nope' }, reminder_at: null }, now, TZ);
  assert.deepEqual(bad, { recurrence_rule: { freq: 'nope' }, reminder_at: null });
  // 没有规则字段 → 原样返回
  assert.deepEqual(applyRecurrenceRuleToPayload({ title: 'x' }, now, TZ), { title: 'x' });
});

test('同日去重：多个候选算出同一天只触发一次', () => {
  const occ = nextOccurrences(OWNER_RULE, { now: at('2026-01-01T00:00:00Z'), tzOffsetMinutes: TZ, limit: 20 });
  const dates = occ.map((o) => o.date);
  assert.equal(new Set(dates).size, dates.length);
  assert.ok(dates.length >= 10);
  // 全部都在数据覆盖年份内（2028 之后算不出 → 不出现）
  assert.ok(dates.every((d) => Number(d.slice(0, 4)) <= HOLIDAY_DATA_MAX_YEAR));
});

test('全量假日段自检：每年至少 11 天法定假日、1/1 与 10/1 必在假日', () => {
  for (const seg of allHolidaySegments()) {
    assert.ok(seg.start <= seg.end, `${seg.name} 段序错误`);
  }
  for (const year of HOLIDAY_DATA_YEARS) {
    const yearSegs = holidaySegments(year, year);
    const days = yearSegs.reduce((sum, s) => sum + (diffDays(s.start, s.end) ?? 0) + 1, 0);
    assert.ok(days >= 11, `${year} 法定假日天数异常：${days}`);
    assert.ok(yearSegs.some((s) => s.start === `${year}-01-01`), `${year} 缺元旦`);
    assert.ok(yearSegs.some((s) => s.start <= `${year}-10-01` && s.end >= `${year}-10-01`), `${year} 缺国庆`);
  }
});
