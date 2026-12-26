import assert from 'node:assert/strict';
import test from 'node:test';
import { TRASH_RETENTION_DAYS, computeDaysLeft } from './TrashView';

const NOW = new Date('2026-12-26T00:00:00+08:00');

test('computeDaysLeft counts remaining restorable days inside the 30-day window', () => {
  // 刚删除：还有满 30 天。
  assert.equal(computeDaysLeft('2026-12-26T00:00:00+08:00', NOW), TRASH_RETENTION_DAYS);
  // 已过 29 天：还剩 1 天。
  assert.equal(computeDaysLeft('2026-11-27T00:00:00+08:00', NOW), 1);
});

test('computeDaysLeft returns 0 once the retention window expires', () => {
  assert.equal(computeDaysLeft('2026-11-26T00:00:00+08:00', NOW), 0);
  assert.equal(computeDaysLeft('2020-01-01T00:00:00+08:00', NOW), 0);
  // 非法时间戳按「已过期」处理，UI 不会给出可恢复承诺。
  assert.equal(computeDaysLeft('not-a-date', NOW), 0);
});
