import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CALENDAR_TOOL_NAMES,
  isCalendarToolName,
  lunarFestivalsOn,
  parseRecurrenceText,
  runCalendarTool,
  runHolidayCalendarTool,
  runLunarConvertTool,
  runLunarInfoTool,
  runRecurrenceNextTool,
} from './calendar-tools';

const CTX = { now: new Date('2026-12-30T01:00:00Z'), tzOffsetMinutes: 480 }; // 本地 2026-12-30 09:00

// ---------------------------------------------------------------- holiday_calendar

test('holiday_calendar(date)：法定节假日 / 调休补班日 / 普通周末 / 普通工作日', () => {
  const holiday = runHolidayCalendarTool({ date: '2026-02-17' }, CTX);
  assert.equal(holiday.ok, true);
  assert.equal(holiday.data?.day_kind, 'legal_holiday');
  assert.equal(holiday.data?.holiday_name, '春节');
  assert.equal(holiday.data?.is_workday, false);
  assert.match(holiday.summary, /2026-02-17.*法定节假日.*春节.*2026-02-15~2026-02-23/);

  const makeup = runHolidayCalendarTool({ date: '2026-02-14' }, CTX);
  assert.equal(makeup.data?.day_kind, 'makeup_workday');
  assert.equal(makeup.data?.is_workday, true, '调休补班日算工作日');

  const weekend = runHolidayCalendarTool({ date: '2026-03-07' }, CTX);
  assert.equal(weekend.data?.day_kind, 'weekend');
  assert.equal(weekend.data?.is_rest_day, true);

  const workday = runHolidayCalendarTool({ date: '2026-03-06' }, CTX);
  assert.equal(workday.data?.day_kind, 'workday');
  assert.equal(workday.data?.holiday_name, null);
});

test('holiday_calendar(year)：2026 年 7 段共 33 天 + 6 个调休补班日；缺省用当前年份', () => {
  const res = runHolidayCalendarTool({ year: 2026 }, CTX);
  assert.equal(res.ok, true);
  assert.equal(res.data?.total_holiday_days, 33);
  const segments = res.data?.segments as Array<{ name: string; start: string; end: string }>;
  assert.equal(segments.length, 7);
  assert.deepEqual(segments[1], { name: '春节', start: '2026-02-15', end: '2026-02-23', days: 9 });
  assert.deepEqual(res.data?.makeup_workdays, [
    '2026-01-04',
    '2026-02-14',
    '2026-02-28',
    '2026-05-09',
    '2026-09-20',
    '2026-10-10',
  ]);
  // 缺省 year = 当前时间所在年（CTX.now = 2026-12-30 本地）
  const implicit = runHolidayCalendarTool({}, CTX);
  assert.equal(implicit.data?.year, 2026);
});

test('holiday_calendar：未覆盖年份明确报错（不静默猜）；非法入参报错', () => {
  const uncovered = runHolidayCalendarTool({ date: '2028-01-01' }, CTX);
  assert.equal(uncovered.ok, false);
  assert.match(uncovered.error ?? '', /2004–2027/);
  assert.match(uncovered.summary, /未收录/);
  assert.equal(uncovered.data?.covered, false);

  const uncoveredYear = runHolidayCalendarTool({ year: 2028 }, CTX);
  assert.equal(uncoveredYear.ok, false);
  assert.match(uncoveredYear.error ?? '', /2028 年未收录/);

  const badDate = runHolidayCalendarTool({ date: '2026/02/17' }, CTX);
  assert.equal(badDate.ok, false);
});

// ---------------------------------------------------------------- lunar_convert / lunar_info

test('lunar_convert：公历 → 农历（含节日），农历 → 公历（含闰月）', () => {
  const toLunar = runLunarConvertTool({ date: '2026-09-25' }, CTX);
  assert.equal(toLunar.ok, true);
  assert.equal((toLunar.data?.lunar as { label: string }).label, '农历八月十五');
  assert.deepEqual(toLunar.data?.festivals, ['中秋节']);
  assert.match(toLunar.summary, /2026-09-25.*农历八月十五（中秋节）/);

  const toSolar = runLunarConvertTool({ lunar_year: 2026, lunar_month: 8, lunar_day: 15 }, CTX);
  assert.equal(toSolar.ok, true);
  assert.equal((toSolar.data?.solar as { date: string }).date, '2026-09-25');

  const leap = runLunarConvertTool({ lunar_year: 2025, lunar_month: 6, lunar_day: 1, is_leap: true }, CTX);
  assert.equal(leap.ok, true);
  assert.equal((leap.data?.solar as { date: string }).date, '2025-07-25');
  assert.match(leap.summary, /农历闰六月初一/);
});

test('lunar_convert：无此闰月 / 该月无此日 / 超出范围 → 明确报错', () => {
  const badLeap = runLunarConvertTool({ lunar_year: 2025, lunar_month: 7, lunar_day: 1, is_leap: true }, CTX);
  assert.equal(badLeap.ok, false);
  assert.match(badLeap.error ?? '', /闰月是 6/);

  const badDay = runLunarConvertTool({ lunar_year: 2026, lunar_month: 2, lunar_day: 30 }, CTX);
  assert.equal(badDay.ok, false);
  assert.match(badDay.summary, /只有 29 天/);

  const outOfRange = runLunarConvertTool({ lunar_year: 1800, lunar_month: 1, lunar_day: 1 }, CTX);
  assert.equal(outOfRange.ok, false);
  assert.match(outOfRange.error ?? '', /1900–2100/);

  const missing = runLunarConvertTool({ lunar_year: 2026 }, CTX);
  assert.equal(missing.ok, false);
});

test('lunar_info：今天（按 ctx.now + 时区）与指定日的农历 + 当年闰月 + 除夕', () => {
  const today = runLunarInfoTool({}, CTX);
  assert.equal(today.ok, true);
  assert.equal(today.data?.date, '2026-12-30');
  assert.match((today.data?.lunar as { label: string }).label, /^农历/);
  assert.match(today.summary, /今天（2026-12-30）/);

  // 2026-02-16 = 农历腊月廿九 = 除夕（2026 春节 = 02-17 正月初一）
  const eve = runLunarInfoTool({ date: '2026-02-16' }, CTX);
  assert.deepEqual(eve.data?.festivals, ['除夕']);
  assert.equal(eve.data?.leap_month_of_lunar_year, 6, '农历 2025 年闰六月');
});

test('lunarFestivalsOn：固定农历节日表（春节 / 端午 / 中秋 / 重阳 / 腊八 / 除夕）', () => {
  assert.deepEqual(lunarFestivalsOn(1, 1), ['春节']);
  assert.deepEqual(lunarFestivalsOn(5, 5), ['端午节']);
  assert.deepEqual(lunarFestivalsOn(8, 15), ['中秋节']);
  assert.deepEqual(lunarFestivalsOn(9, 9), ['重阳节']);
  assert.deepEqual(lunarFestivalsOn(12, 8), ['腊八节']);
  // 腊月只有 29 天时，腊月廿九就是除夕
  assert.deepEqual(lunarFestivalsOn(12, 29, 2025), ['除夕']);
  assert.deepEqual(lunarFestivalsOn(12, 29, 2026), ['除夕']);
  assert.deepEqual(lunarFestivalsOn(12, 30, 2027), []);
  assert.deepEqual(lunarFestivalsOn(3, 3), []);
});

// ---------------------------------------------------------------- recurrence_next

const OWNER_RULE = {
  freq: 'holiday',
  holidayAnchor: 'before',
  offsetDays: 2,
  dayFilter: { skipWeekend: true, keepIfLegalHoliday: true },
  time: { hour: 14, minute: 30 },
};

test('recurrence_next(rule)：Owner 原句规则 → 未来 3 次（元旦前2天 / 春节前2天 / 清明前2天）', () => {
  const res = runRecurrenceNextTool({ rule: OWNER_RULE, count: 3 }, CTX);
  assert.equal(res.ok, true);
  const occ = res.data?.occurrences as Array<{ at: string; label: string }>;
  assert.deepEqual(
    occ.map((o) => o.at),
    [
      '2026-12-30T14:30:00+08:00',
      '2027-02-03T14:30:00+08:00',
      '2027-04-01T14:30:00+08:00',
    ]
  );
  assert.equal(occ[1]!.label, '春节前2天');
  assert.equal(res.data?.parsed_from, 'rule');
  assert.equal(res.data?.warning, null);
  assert.match(res.summary, /法定假期前2天 14:30/);
  assert.match(res.summary, /2027-02-03 14:30 春节前2天/);
});

test('recurrence_next：农历生日 / 每月初一 / 未覆盖年份 warning / 非法规则', () => {
  const lunar = runRecurrenceNextTool(
    { rule: { freq: 'lunar', lunarMonth: 8, lunarDay: 15, time: { hour: 9, minute: 0 } }, count: 2 },
    CTX
  );
  assert.deepEqual(
    (lunar.data?.occurrences as Array<{ date: string }>).map((o) => o.date),
    ['2027-09-15', '2028-10-03']
  );

  const monthlyLunar = runRecurrenceNextTool({ rule: { freq: 'lunar', lunarDay: 1 }, count: 1 }, CTX);
  assert.equal((monthlyLunar.data?.occurrences as Array<{ date: string }>)[0]!.date, '2027-01-08');

  const late = runRecurrenceNextTool(
    { rule: { ...OWNER_RULE, holidayNames: ['元旦'] }, count: 2, now: '2027-12-31T01:00:00Z' },
    CTX
  );
  assert.equal(late.ok, true);
  assert.equal((late.data?.occurrences as unknown[]).length, 0);
  assert.match(late.data?.warning as string, /2027/);

  const bad = runRecurrenceNextTool({ rule: { freq: 'nope' } }, CTX);
  assert.equal(bad.ok, false);
  assert.match(bad.error ?? '', /需要合法结构化 rule/);
  assert.match(bad.summary, /recurrence_next 失败/);
});

test('parseRecurrenceText：常见自然语言规则解析（确定性）', () => {
  assert.deepEqual(parseRecurrenceText('每逢法定假期前2天 14:30 提醒，周末不算，落在节假日内的周末算'), {
    version: 1,
    freq: 'holiday',
    interval: 1,
    holidayAnchor: 'before',
    anchorPoint: 'segmentStart',
    holidayNames: null,
    offsetDays: 2,
    offsetUnit: 'day',
    dayFilter: { skipWeekend: true, keepIfLegalHoliday: true },
    time: { hour: 14, minute: 30 },
    endsAt: null,
    text: null,
  });

  const workdayStep = parseRecurrenceText('国庆假后3个工作日 9点');
  assert.equal(workdayStep?.freq, 'holiday');
  assert.equal(workdayStep?.holidayAnchor, 'after');
  assert.equal(workdayStep?.offsetUnit, 'workday');
  assert.equal(workdayStep?.offsetDays, 3);
  assert.deepEqual(workdayStep?.holidayNames, ['国庆节']);
  assert.deepEqual(workdayStep?.time, { hour: 9, minute: 0 });

  const lunar = parseRecurrenceText('每年农历八月十五 9点提醒我');
  assert.equal(lunar?.freq, 'lunar');
  assert.equal(lunar?.lunarMonth, 8);
  assert.equal(lunar?.lunarDay, 15);
  assert.equal(lunar?.lunarLeap, 'skip');

  const lunarMonthly = parseRecurrenceText('农历每月初一 8:00');
  assert.equal(lunarMonthly?.freq, 'lunar');
  assert.equal(lunarMonthly?.lunarMonth, null);
  assert.equal(lunarMonthly?.lunarDay, 1);

  assert.equal(parseRecurrenceText('每个工作日 9:30')?.freq, 'workday');
  assert.deepEqual(parseRecurrenceText('每周一、周三 8点')?.byWeekday, [1, 3]);
  assert.equal(parseRecurrenceText('每周日 9点')?.byWeekday?.[0], 0);
  assert.deepEqual(parseRecurrenceText('每月15号 10:00')?.byMonthDay, [15]);
  const yearly = parseRecurrenceText('每年3月8日 9点');
  assert.equal(yearly?.freq, 'yearly');
  assert.equal(yearly?.byMonth, 3);
  assert.equal(parseRecurrenceText('每天 20点')?.freq, 'daily');
  assert.equal(parseRecurrenceText('每3天 7:30')?.interval, 3);
  assert.equal(parseRecurrenceText('随便什么'), null);
  assert.equal(parseRecurrenceText(''), null);
});

test('recurrence_next(text)：自然语言兜底路径可用（parsed_from=text）', () => {
  const res = runRecurrenceNextTool({ text: '法定假期前2天 14:30 提醒，周末不算', count: 1 }, CTX);
  assert.equal(res.ok, true);
  assert.equal(res.data?.parsed_from, 'text');
  assert.equal(
    (res.data?.occurrences as Array<{ at: string }>)[0]!.at,
    '2026-12-30T14:30:00+08:00'
  );
});

// ---------------------------------------------------------------- 分发

test('runCalendarTool：分发到 4 个日历工具；未知工具返回 null', () => {
  assert.deepEqual([...CALENDAR_TOOL_NAMES].sort(), [
    'holiday_calendar',
    'lunar_convert',
    'lunar_info',
    'recurrence_next',
  ]);
  assert.equal(isCalendarToolName('holiday_calendar'), true);
  assert.equal(isCalendarToolName('create_object'), false);
  assert.equal(runCalendarTool('create_object', {}, CTX), null);
  assert.equal(runCalendarTool('holiday_calendar', { date: '2026-02-17' }, CTX)?.ok, true);
  assert.equal(runCalendarTool('lunar_info', {}, CTX)?.ok, true);
  assert.equal(runCalendarTool('lunar_convert', { date: '2026-09-25' }, CTX)?.ok, true);
  assert.equal(runCalendarTool('recurrence_next', { rule: OWNER_RULE }, CTX)?.ok, true);
  // 每个工具的 observation 摘要都必须 ≤ 600 字（AGENT_MAX_OBSERVATION_CHARS）
  for (const [name, args] of [
    ['holiday_calendar', { year: 2026 }],
    ['lunar_info', {}],
    ['lunar_convert', { date: '2026-09-25' }],
    ['recurrence_next', { rule: OWNER_RULE, count: 5 }],
  ] as const) {
    const res = runCalendarTool(name, args as Record<string, unknown>, CTX);
    assert.ok(res && res.summary.length <= 600, `${name} 摘要过长：${res?.summary.length}`);
  }
});
