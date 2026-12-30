import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarDayInfo, gregorianFestivalOn } from './calendar-day-info';

test('calendar day info: lunar day + 初一 shows month name', () => {
  // 2026-12-28 农历冬月二十（与仓库既有 fixture 一致）
  const normal = calendarDayInfo('2026-12-28');
  assert.equal(normal.lunar?.lunarMonth, 11);
  assert.equal(normal.lunar?.lunarDay, 20);
  assert.equal(normal.lunar?.shortLabel, '二十');
  assert.equal(normal.primaryTone, 'lunar');
  // 2026-12-09 = 农历冬月初一（月名）
  const firstDay = calendarDayInfo('2026-12-09');
  assert.equal(firstDay.lunar?.lunarDay, 1);
  assert.equal(firstDay.lunar?.shortLabel, '冬月');
});

test('calendar day info: solar term + gregorian festival fall into the right priority', () => {
  // 2026-12-22 冬至（无节假日覆盖为工作日 → 主标签为节气）
  const term = calendarDayInfo('2026-12-22');
  assert.equal(term.solarTerm, '冬至');
  assert.equal(term.primaryLabel, '冬至');
  assert.equal(term.primaryTone, 'solar-term');
  // 2026-12-25 圣诞节（非节气 → 公历节日）
  const xmas = calendarDayInfo('2026-12-25');
  assert.equal(xmas.gregorianFestival, '圣诞节');
  assert.equal(xmas.primaryLabel, '圣诞节');
  assert.equal(xmas.primaryTone, 'festival');
  // 法定节假日优先于公历节日：2026-01-01 元旦（假期段）
  const newYear = calendarDayInfo('2026-01-01');
  assert.equal(newYear.dayKind, 'legal_holiday');
  assert.equal(newYear.holidayName, '元旦');
  assert.equal(newYear.primaryLabel, '元旦');
  assert.equal(newYear.primaryTone, 'holiday');
  assert.equal(newYear.dayOffBadge, '休');
});

test('calendar day info: lunar festival wins over lunar day, leap month does not hit festivals', () => {
  // 2026-02-17 春节（农历正月初一）
  const spring = calendarDayInfo('2026-02-17');
  assert.equal(spring.lunar?.festival, '春节');
  assert.equal(spring.primaryLabel, '春节');
  assert.equal(spring.dayOffBadge, '休');
  // 2026-06-19 端午（2026 年农历五月初五，同时是法定节假日段 → 节假日名优先）
  const duanwu = calendarDayInfo('2026-06-19');
  assert.equal(duanwu.lunar?.festival, '端午节');
  assert.equal(duanwu.holidayName, '端午');
  assert.equal(duanwu.primaryLabel, '端午');
  assert.equal(duanwu.primaryTone, 'holiday');
  // 2026-08-19 七夕（非法定节假日 → 农历节日主标签）
  const qixi = calendarDayInfo('2026-08-19');
  assert.equal(qixi.lunar?.festival, '七夕节');
  assert.equal(qixi.primaryLabel, '七夕节');
  assert.equal(qixi.primaryTone, 'festival');
});

test('calendar day info: makeup workday gets 班 badge and no holiday name', () => {
  // 2026-01-04（周日）调休补班
  const makeup = calendarDayInfo('2026-01-04');
  assert.equal(makeup.dayKind, 'makeup_workday');
  assert.equal(makeup.dayOffBadge, '班');
  assert.equal(makeup.holidayName, null);
  assert.equal(makeup.primaryTone, 'lunar');
});

test('calendar day info: uncovered year / invalid date degrade safely', () => {
  const far = calendarDayInfo('2030-06-15');
  assert.equal(far.dayKind, null);
  assert.equal(far.dayOffBadge, null);
  assert.ok(far.lunar, 'lunar is still available outside holiday coverage');
  const bad = calendarDayInfo('2026-02-30');
  assert.equal(bad.primaryLabel, '');
  assert.equal(bad.lunar, null);
  assert.equal(gregorianFestivalOn(13, 1), null);
});
