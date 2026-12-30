import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isLongTermRecurringRule,
  LONG_TERM_RECURRENCE_FREQS,
  reclassifyLongTermRecurringItem,
  todoToEventPayload,
} from './long-term-recurrence';
import { normalizeRecurrenceRule } from './recurrence';
import { SPEC_URNS } from './types';

const NOW = new Date('2026-12-30T01:00:00Z'); // 本地 2026-12-30 09:00
const TZ = 480;

const rule = (raw: Record<string, unknown>) => {
  const r = normalizeRecurrenceRule(raw);
  assert.ok(r, `规则应可清洗：${JSON.stringify(raw)}`);
  return r!;
};

test('isLongTermRecurringRule：holiday / lunar / yearly 一律长期；其余看有无结束条件', () => {
  assert.deepEqual(LONG_TERM_RECURRENCE_FREQS, ['holiday', 'lunar', 'yearly']);
  assert.equal(isLongTermRecurringRule(rule({ freq: 'holiday', holidayAnchor: 'before', offsetDays: 2 })), true);
  assert.equal(isLongTermRecurringRule(rule({ freq: 'lunar', lunarMonth: 8, lunarDay: 15 })), true);
  assert.equal(isLongTermRecurringRule(rule({ freq: 'yearly', byMonth: 3, byMonthDay: [8] })), true);

  // 无结束条件的定期循环 → 长期
  assert.equal(isLongTermRecurringRule(rule({ freq: 'workday' }), {}), true);
  assert.equal(isLongTermRecurringRule(rule({ freq: 'weekly', byWeekday: [1] }), {}), true);
  assert.equal(isLongTermRecurringRule(rule({ freq: 'daily' }), { due_at: null }), true);

  // 有 endsAt / due_at 的短期循环 → 不是长期（留在 todo）
  assert.equal(isLongTermRecurringRule(rule({ freq: 'daily', endsAt: '2027-01-05' }), {}), false);
  assert.equal(
    isLongTermRecurringRule(rule({ freq: 'daily', time: { hour: 20, minute: 0 } }), { due_at: '2027-01-06' }),
    false
  );
  assert.equal(isLongTermRecurringRule(null), false);
  assert.equal(isLongTermRecurringRule(undefined), false);
});

test('todoToEventPayload：全字段 event payload，start_at/reminder_at = 下一次触发', () => {
  const todoPayload = {
    title: '国债逆回购',
    status: 'open',
    priority: 'high',
    started_at: '2026-12-30T09:00:00+08:00',
    due_at: null,
    completed_at: null,
    cancelled_at: null,
    reminder_at: null,
    recurrence_rule: {
      freq: 'holiday',
      holidayAnchor: 'before',
      offsetDays: 2,
      dayFilter: { skipWeekend: true, keepIfLegalHoliday: true },
      time: { hour: 14, minute: 30 },
    },
    recurrence: null,
    notes: '日常周末不算，但落在法定节假日内的周末算',
    subtasks: [],
    location: '交易软件',
  };
  const event = todoToEventPayload(todoPayload, NOW, TZ);
  assert.deepEqual(Object.keys(event).sort(), [
    'all_day',
    'captured_at',
    'content',
    'end_at',
    'key_points',
    'location',
    'media_refs',
    'priority',
    'recurrence',
    'recurrence_rule',
    'reminder_at',
    'reviewed_at',
    'start_at',
    'status',
    'title',
  ]);
  assert.equal(event.title, '国债逆回购');
  assert.equal(event.status, 'scheduled');
  assert.equal(event.priority, 'high');
  // NOW = 本地 2026-12-30 09:00 → 下一次触发是当天 14:30（元旦 2027-01-01 前 2 天）
  assert.equal(event.start_at, '2026-12-30T14:30:00+08:00');
  assert.equal(event.reminder_at, '2026-12-30T14:30:00+08:00');
  assert.equal(
    event.recurrence,
    '法定假期前2天 14:30（跳过普通周末，落在法定节假日内的周末保留）'
  );
  assert.equal(event.content, '日常周末不算，但落在法定节假日内的周末算');
  assert.equal(event.location, '交易软件');
  assert.equal(event.end_at, null);
  assert.equal(event.all_day, false);
  assert.deepEqual(event.key_points, []);
  assert.deepEqual(event.media_refs, []);
  assert.equal((event.recurrence_rule as { freq: string }).freq, 'holiday');
});

test('reclassifyLongTermRecurringItem：todo + 长期循环 → event（生日/农历/节假日）', () => {
  const lunarTodo = {
    title: '妈妈农历生日',
    status: 'open',
    priority: 'medium',
    due_at: null,
    reminder_at: null,
    recurrence_rule: { freq: 'lunar', lunarMonth: 8, lunarDay: 15, time: { hour: 9, minute: 0 } },
    notes: '',
  };
  const res = reclassifyLongTermRecurringItem(SPEC_URNS.TODO, lunarTodo, NOW, TZ);
  assert.equal(res.converted, true);
  assert.equal(res.specUrn, SPEC_URNS.EVENT);
  assert.equal(res.payload.start_at, '2027-09-15T09:00:00+08:00');
  assert.equal(res.payload.reminder_at, '2027-09-15T09:00:00+08:00');
  assert.equal(res.payload.recurrence, '农历八月十五 09:00');
  assert.match(res.reason ?? '', /长期循环（lunar）应落日程 event/);
});

test('reclassifyLongTermRecurringItem：短期循环 / 一次性 todo / 其它 spec 一律不改判', () => {
  // 带 due_at 的短期循环（「接下来一周每天20点提醒我学习」）仍是 todo
  const shortTerm = reclassifyLongTermRecurringItem(
    SPEC_URNS.TODO,
    {
      title: '英语学习',
      status: 'open',
      due_at: '2027-01-06',
      recurrence_rule: { freq: 'daily', time: { hour: 20, minute: 0 } },
    },
    NOW,
    TZ
  );
  assert.equal(shortTerm.converted, false);
  assert.equal(shortTerm.specUrn, SPEC_URNS.TODO);

  // 没有循环规则的一次性待办 → 不动
  const plain = reclassifyLongTermRecurringItem(SPEC_URNS.TODO, { title: '交周报', status: 'open' }, NOW, TZ);
  assert.equal(plain.converted, false);

  // 已经是 event / 其它 spec → 不动
  const eventTodo = reclassifyLongTermRecurringItem(
    SPEC_URNS.EVENT,
    { title: 'x', recurrence_rule: { freq: 'lunar', lunarMonth: 8, lunarDay: 15 } },
    NOW,
    TZ
  );
  assert.equal(eventTodo.converted, false);
  const note = reclassifyLongTermRecurringItem(SPEC_URNS.NOTE, { title: 'x', content: 'y' }, NOW, TZ);
  assert.equal(note.converted, false);

  // 非法规则 → 不动
  const badRule = reclassifyLongTermRecurringItem(
    SPEC_URNS.TODO,
    { title: 'x', recurrence_rule: { freq: 'never' } },
    NOW,
    TZ
  );
  assert.equal(badRule.converted, false);
});

test('reclassifyLongTermRecurringItem：作用域硬锁到 todo 时不改判（尊重用户所在页面）', () => {
  const res = reclassifyLongTermRecurringItem(
    SPEC_URNS.TODO,
    { title: '妈妈农历生日', status: 'open', recurrence_rule: { freq: 'lunar', lunarMonth: 8, lunarDay: 15 } },
    NOW,
    TZ,
    { allowedSpecUrns: [SPEC_URNS.TODO] }
  );
  assert.equal(res.converted, false);
  // 允许 event（或空作用域）则改判
  const allowed = reclassifyLongTermRecurringItem(
    SPEC_URNS.TODO,
    { title: '妈妈农历生日', status: 'open', recurrence_rule: { freq: 'lunar', lunarMonth: 8, lunarDay: 15 } },
    NOW,
    TZ,
    { allowedSpecUrns: [SPEC_URNS.TODO, SPEC_URNS.EVENT] }
  );
  assert.equal(allowed.converted, true);
});
