import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ENCOURAGEMENT_LINES,
  ENCOURAGEMENT_MAX_GAP,
  ENCOURAGEMENT_MIN_GAP,
  MILESTONE_COPY,
  advanceEncouragement,
  computeCompletionStreak,
  computeTodayTodoProgress,
  decideMilestone,
  initialEncouragementState,
  localDayKey,
} from './completion-feedback';
import { SPEC_URNS, type ShiguangObject } from './types';

const TZ = 480; // +08:00

function makeTodo(
  id: string,
  payload: Record<string, unknown>,
  extra: Partial<ShiguangObject> = {}
): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.TODO,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: id, status: 'open', priority: 'normal', ...payload },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-12-01T00:00:00+08:00',
    updated_at: '2026-12-01T00:00:00+08:00',
    ...extra,
  } as ShiguangObject;
}

const NOW = new Date('2026-12-29T10:00:00+08:00');

test('localDayKey respects tz offset for UTC instants', () => {
  assert.equal(localDayKey(new Date('2026-12-29T10:00:00+08:00'), TZ), '2026-12-29');
  // UTC 16:30 = 次日 00:30 (+08:00)
  assert.equal(localDayKey('2026-12-28T16:30:00Z', TZ), '2026-12-29');
  assert.equal(localDayKey('2026-12-28T15:30:00Z', TZ), '2026-12-28');
  assert.equal(localDayKey('not-a-date', TZ), '');
});

test('today progress: completed today + still-open due today/overdue; undated todos excluded', () => {
  const objects = [
    makeTodo('done-today', { status: 'done', completed_at: '2026-12-29T09:00:00+08:00', due_at: '2026-12-28' }),
    makeTodo('done-earlier', { status: 'done', completed_at: '2026-12-27T09:00:00+08:00', due_at: '2026-12-27' }),
    makeTodo('open-today', { status: 'open', due_at: '2026-12-29' }),
    makeTodo('overdue', { status: 'in_progress', due_at: '2026-12-25T09:00:00+08:00' }),
    makeTodo('future', { status: 'open', due_at: '2026-12-30' }),
    makeTodo('no-due', { status: 'open', due_at: null }),
    makeTodo('cancelled', { status: 'cancelled', due_at: '2026-12-29' }),
    makeTodo('archived', { status: 'archived', due_at: '2026-12-29' }),
  ];
  const progress = computeTodayTodoProgress(objects, NOW, TZ);
  assert.equal(progress.doneToday, 1);
  assert.equal(progress.openToday, 2);
  assert.equal(progress.total, 3);
  assert.ok(Math.abs(progress.ratio - 1 / 3) < 1e-9);
});

test('today progress is empty-safe when nothing is due or done', () => {
  const progress = computeTodayTodoProgress([makeTodo('future', { due_at: '2027-01-10' })], NOW, TZ);
  assert.deepEqual(progress, { doneToday: 0, openToday: 0, total: 0, ratio: 0 });
});

test('completion streak counts consecutive local days ending today or yesterday', () => {
  const objects = [
    makeTodo('d0', { status: 'done', completed_at: '2026-12-29T08:00:00+08:00' }),
    makeTodo('d1', { status: 'done', completed_at: '2026-12-28T08:00:00+08:00' }),
    makeTodo('d2', { status: 'done', completed_at: '2026-12-27T23:30:00+08:00' }),
    makeTodo('gap', { status: 'done', completed_at: '2026-12-25T08:00:00+08:00' }),
  ];
  assert.equal(computeCompletionStreak(objects, NOW, TZ), 3);
  // 今天还没完成：从昨天起算，保留 2 天连续
  const withoutToday = objects.filter((o) => o.object_id !== 'd0');
  assert.equal(computeCompletionStreak(withoutToday, NOW, TZ), 2);
  // 今天和昨天都没完成：断档
  const onlyOld = objects.filter((o) => o.object_id === 'gap');
  assert.equal(computeCompletionStreak(onlyOld, NOW, TZ), 0);
});

test('encouragement fires only after a random 5–8 completion gap and never repeats in a session', () => {
  const fixedRng = () => 0; // picks the shortest gap (5) and first available line
  let state = initialEncouragementState(fixedRng);
  assert.ok(state.nextAt >= ENCOURAGEMENT_MIN_GAP && state.nextAt <= ENCOURAGEMENT_MAX_GAP);
  assert.equal(state.nextAt, ENCOURAGEMENT_MIN_GAP);

  const lines: string[] = [];
  for (let i = 0; i < 5; i += 1) {
    const step = advanceEncouragement(state, fixedRng);
    state = step.state;
    if (step.line) lines.push(step.line);
  }
  assert.equal(lines.length, 1);
  assert.equal(lines[0], ENCOURAGEMENT_LINES[0]);

  // 下一次必须再等 5–8 次
  for (let i = 0; i < 4; i += 1) {
    const step = advanceEncouragement(state, fixedRng);
    state = step.state;
    assert.equal(step.line, null);
  }
  const fifth = advanceEncouragement(state, fixedRng);
  assert.ok(fifth.line);
  assert.notEqual(fifth.line, lines[0], 'same session must not repeat a line');
});

test('encouragement resets the used pool instead of repeating once all lines are exhausted', () => {
  const fixedRng = () => 0.999999;
  let state = { completions: 0, nextAt: 0, used: [...ENCOURAGEMENT_LINES] };
  const step = advanceEncouragement(state, fixedRng);
  assert.ok(step.line, 'pool exhaustion still yields a line');
  assert.equal(step.state.used.length, 1, 'used pool resets before adding the new line');
});

test('milestone: all cleared fires once per day, then stays silent', () => {
  const progress = { doneToday: 2, openToday: 0, total: 2, ratio: 1 };
  assert.equal(
    decideMilestone({ dayKey: '2026-12-29', lastCelebratedDayKey: null, progress, consecutiveDays: 1 }),
    'all_cleared'
  );
  assert.equal(
    decideMilestone({ dayKey: '2026-12-29', lastCelebratedDayKey: '2026-12-29', progress, consecutiveDays: 1 }),
    null
  );
  // 次日可再次触发
  assert.equal(
    decideMilestone({ dayKey: '2026-12-30', lastCelebratedDayKey: '2026-12-29', progress, consecutiveDays: 2 }),
    'all_cleared'
  );
});

test('milestone: streak fires at 3 consecutive days, not before', () => {
  const progress = { doneToday: 1, openToday: 3, total: 4, ratio: 0.25 };
  assert.equal(
    decideMilestone({ dayKey: '2026-12-29', lastCelebratedDayKey: null, progress, consecutiveDays: 2 }),
    null
  );
  assert.equal(
    decideMilestone({ dayKey: '2026-12-29', lastCelebratedDayKey: null, progress, consecutiveDays: 3 }),
    'streak'
  );
  // 当天没完成任何东西不庆祝
  assert.equal(
    decideMilestone({
      dayKey: '2026-12-29',
      lastCelebratedDayKey: null,
      progress: { doneToday: 0, openToday: 0, total: 0, ratio: 0 },
      consecutiveDays: 5,
    }),
    null
  );
});

test('milestone copy is plain text (no emoji / audio markers)', () => {
  for (const copy of Object.values(MILESTONE_COPY)) {
    assert.ok(copy.length > 0);
    assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(copy));
  }
});
