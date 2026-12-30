import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatOccurrenceLine,
  recurrenceDisplayInfo,
  recurrenceNextSentence,
} from './recurrenceDisplay';
import { freqLabel } from './recurrenceDisplay';

const TZ_NOW = new Date('2026-12-30T01:00:00Z'); // 本地 2026-12-30 09:00 (+08)
const OWNER_RULE = {
  freq: 'holiday',
  holidayAnchor: 'before',
  offsetDays: 2,
  dayFilter: { skipWeekend: true, keepIfLegalHoliday: true },
  time: { hour: 14, minute: 30 },
};

test('recurrenceDisplayInfo: Owner 规则 → 文案 + 下次 3 次触发', () => {
  const info = recurrenceDisplayInfo({ recurrence_rule: OWNER_RULE }, TZ_NOW, 480);
  assert.ok(info);
  assert.equal(info!.text, '法定假期前2天 14:30（跳过普通周末，落在法定节假日内的周末保留）');
  assert.equal(info!.nextDate, '2026-12-30');
  assert.equal(info!.nextClock, '14:30');
  assert.equal(info!.nextShort, '12-30 14:30');
  assert.deepEqual(
    info!.occurrences.map((o) => o.date),
    ['2026-12-30', '2027-02-03', '2027-04-01']
  );
  assert.equal(formatOccurrenceLine(info!.occurrences[1]!), '2027-02-03 14:30 · 春节前2天');
  assert.equal(recurrenceNextSentence(info), '下次触发：2026-12-30 14:30');
  assert.equal(info!.warning, null);
});

test('recurrenceDisplayInfo: 老数据只有自然语言 recurrence → 标记 legacyTextOnly、不算日期', () => {
  const info = recurrenceDisplayInfo({ recurrence: '每天' }, TZ_NOW, 480);
  assert.ok(info);
  assert.equal(info!.legacyTextOnly, true);
  assert.equal(info!.rule, null);
  assert.equal(info!.occurrences.length, 0);
  assert.match(recurrenceNextSentence(info), /暂不自动触发/);
});

test('recurrenceDisplayInfo: 没有规则 → null；未覆盖年份 → warning 可见', () => {
  assert.equal(recurrenceDisplayInfo({ title: 'x' }, TZ_NOW, 480), null);
  const late = recurrenceDisplayInfo(
    { recurrence_rule: { ...OWNER_RULE, holidayNames: ['元旦'] } },
    new Date('2027-12-31T01:00:00Z'),
    480
  );
  assert.ok(late);
  assert.ok(late!.warning && late!.warning.includes('2027'));
});

test('recurrenceDisplayInfo: 农历生日规则文案与下次触发', () => {
  const info = recurrenceDisplayInfo(
    { recurrence_rule: { freq: 'lunar', lunarMonth: 8, lunarDay: 15, time: { hour: 9, minute: 0 } } },
    TZ_NOW,
    480
  );
  assert.equal(info!.text, '农历八月十五 09:00');
  assert.equal(info!.nextDate, '2027-09-15');
  assert.equal(freqLabel('lunar'), '农历');
  assert.equal(freqLabel('workday'), '每个工作日');
});
