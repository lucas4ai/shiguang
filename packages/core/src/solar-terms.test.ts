import test from 'node:test';
import assert from 'node:assert/strict';
import { SOLAR_TERM_NAMES, solarTermOn, solarTermsOfYear } from './solar-terms';

test('solar terms: every year has exactly 24 terms, ordered, distinct', () => {
  for (const year of [2024, 2025, 2026, 2027]) {
    const terms = solarTermsOfYear(year);
    assert.equal(terms.length, 24, `${year} has 24 solar terms`);
    const names = new Set(terms.map((t) => t.name));
    assert.equal(names.size, 24, `${year} names distinct`);
    for (let i = 1; i < terms.length; i += 1) {
      assert.ok(terms[i].date > terms[i - 1].date, `${year} terms ordered`);
    }
    // 公历年内 小寒(1 月) → 冬至(12 月) 固定顺序（按北京时间）
    assert.equal(terms[0].name, '小寒');
    assert.equal(terms[terms.length - 1].name, '冬至');
  }
});

test('solar terms: known dates land on the right day (Beijing calendar day)', () => {
  const cases: Array<[string, string]> = [
    ['2024-02-04', '立春'],
    ['2024-03-20', '春分'],
    ['2024-06-21', '夏至'],
    ['2024-12-21', '冬至'],
    ['2025-02-03', '立春'],
    ['2025-04-04', '清明'],
    ['2025-12-21', '冬至'],
    ['2026-02-04', '立春'],
    ['2026-03-20', '春分'],
    ['2026-04-05', '清明'],
    ['2026-06-21', '夏至'],
    ['2026-12-22', '冬至'],
  ];
  for (const [date, name] of cases) {
    assert.equal(solarTermOn(date), name, `${date} → ${name}`);
  }
});

test('solar terms: non-term days return null and invalid input is safe', () => {
  assert.equal(solarTermOn('2026-01-01'), null);
  assert.equal(solarTermOn('2026-02-05'), null);
  assert.equal(solarTermOn('bad'), null);
  assert.equal(solarTermOn('2026-02-30'), null);
  assert.deepEqual(solarTermsOfYear(1800), []);
});

test('solar terms: 24 names cover every 15° longitude step', () => {
  const keys = Object.keys(SOLAR_TERM_NAMES).map(Number).sort((a, b) => a - b);
  assert.equal(keys.length, 24);
  for (let k = 0; k < 24; k += 1) {
    assert.equal(keys[k], k * 15);
  }
});
