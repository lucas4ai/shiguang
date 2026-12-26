import test from 'node:test';
import assert from 'node:assert/strict';
const NOW = new Date(2026, 11, 25, 11, 20, 0, 0);

import {
  hasExplicitClock,
  inferTimeOfDayAnnotation,
} from './timeOfDayAnnotation';

const NIGHT_ISO = (day = 25) => {
  const d = new Date(2026, 11, day, 19, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const abs = Math.abs(off);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
};

test('「晚上聚餐」→ start_at 19:00 → 标注「按口语时段推断（晚上 → 19:00）」', () => {
  const note = inferTimeOfDayAnnotation('晚上我要跟郭飞聚餐，请提醒我', NIGHT_ISO(), NOW);
  assert.ok(note);
  assert.equal(note.word, '晚上');
  assert.equal(note.clock, '19:00');
  assert.equal(note.label, '按口语时段推断（晚上 → 19:00）');
});

test('明确钟点（晚上8点）不标注 —— 时间是用户给的', () => {
  const d = new Date(2026, 11, 25, 20, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const iso = `2026-12-25T20:00:00${off >= 0 ? '+' : '-'}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
  assert.equal(hasExplicitClock('晚上8点聚餐'), true);
  assert.equal(inferTimeOfDayAnnotation('晚上8点聚餐', iso, NOW), null);
  assert.equal(hasExplicitClock('19:30 开会'), true);
  assert.equal(hasExplicitClock('八点半出发'), true);
});

test('无时间词（买牛奶）→ null', () => {
  assert.equal(inferTimeOfDayAnnotation('买牛奶', NIGHT_ISO(), NOW), null);
});

test('空 iso / 非法 iso / 空 text → null', () => {
  assert.equal(inferTimeOfDayAnnotation('晚上聚餐', '', NOW), null);
  assert.equal(inferTimeOfDayAnnotation('晚上聚餐', null, NOW), null);
  assert.equal(inferTimeOfDayAnnotation('晚上聚餐', '不是时间', NOW), null);
  assert.equal(inferTimeOfDayAnnotation('', NIGHT_ISO(), NOW), null);
});

test('过去日锚点（昨天晚上）→ null（服务端同样不猜）', () => {
  assert.equal(inferTimeOfDayAnnotation('昨天晚上聚餐', NIGHT_ISO(), NOW), null);
});

test('时间不一致（模型给的时间 ≠ 口语表解析）→ null', () => {
  // 21:00 ≠ 晚上 19:00
  const d = new Date(2026, 11, 25, 21, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const iso = `2026-12-25T21:00:00${off >= 0 ? '+' : '-'}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
  assert.equal(inferTimeOfDayAnnotation('晚上聚餐', iso, NOW), null);
});

test('带服务端 scope 块的文本 → 只读用户自己的话', () => {
  const raw = '晚上聚餐\n\n【范围选择：全部】';
  const note = inferTimeOfDayAnnotation(raw, NIGHT_ISO(), NOW);
  assert.ok(note);
  assert.equal(note.word, '晚上');
});

test('「明天下午3点」→ 标注（下午 → 14:00）当 payload 为 14:00；15:00 带钟点 → null', () => {
  const mk = (h: number) => {
    const d = new Date(2026, 11, 26, h, 0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    const off = -d.getTimezoneOffset();
    return `2026-12-26T${pad(h)}:00:00${off >= 0 ? '+' : '-'}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
  };
  // 「下午3点」带明确钟点（3点）→ 不标注
  assert.equal(inferTimeOfDayAnnotation('明天下午3点开会', mk(15), NOW), null);
  // 「明天下午开会」（无钟点）→ 下午 → 14:00
  const note = inferTimeOfDayAnnotation('明天下午开会', mk(14), NOW);
  assert.ok(note);
  assert.equal(note.word, '下午');
  assert.equal(note.clock, '14:00');
});
