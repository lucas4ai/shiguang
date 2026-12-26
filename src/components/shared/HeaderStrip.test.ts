import test from 'node:test';
import assert from 'node:assert/strict';
import { isNonZeroStat, type HeaderStripStat } from './HeaderStrip';

function stat(value: HeaderStripStat['value']): HeaderStripStat {
  return { label: '测试', value };
}

test('isNonZeroStat: 计数 0 视为空事实', () => {
  assert.equal(isNonZeroStat(stat(0)), false);
  assert.equal(isNonZeroStat(stat('0')), false);
  assert.equal(isNonZeroStat(stat(1)), true);
  assert.equal(isNonZeroStat(stat(12)), true);
});

test('isNonZeroStat: 金额占位符与纯分隔符视为空事实（formatMoneyByCurrency 的空值是「—」）', () => {
  assert.equal(isNonZeroStat(stat('—')), false);
  assert.equal(isNonZeroStat(stat(' ')), false);
  assert.equal(isNonZeroStat(stat('— · —')), false);
  assert.equal(isNonZeroStat(stat('¥0.00')), false);
  assert.equal(isNonZeroStat(stat('¥100.00')), true);
  assert.equal(isNonZeroStat(stat('¥100.00 · $20.00')), true);
});

test('isNonZeroStat: null / undefined / false 与空字符串视为空事实', () => {
  assert.equal(isNonZeroStat(stat(null)), false);
  assert.equal(isNonZeroStat(stat(undefined)), false);
  assert.equal(isNonZeroStat(stat(false)), false);
  assert.equal(isNonZeroStat(stat('')), false);
  assert.equal(isNonZeroStat(stat('有内容')), true);
});
