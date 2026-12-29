import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import {
  classifyStatusTransition,
  emitCompletionEvent,
  noteTodoCompletion,
  readFeedbackPrefs,
  subscribeCompletionEvents,
  writeFeedbackPrefs,
  resetCompletionFeedbackSessionForTests,
} from './completionFeedback';

const TZ = 480;
const NOW = new Date('2026-12-29T10:00:00+08:00');

function makeTodo(id: string, payload: Record<string, unknown>): ShiguangObject {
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
  } as ShiguangObject;
}

test('status transition classification: todo done = completion, archive = stowed, others = transition', () => {
  assert.equal(classifyStatusTransition(SPEC_URNS.TODO, 'open', 'done'), 'completion');
  assert.equal(classifyStatusTransition(SPEC_URNS.TODO, 'done', 'open'), null);
  assert.equal(classifyStatusTransition(SPEC_URNS.NOTE, 'draft', 'archived'), 'stowed');
  assert.equal(classifyStatusTransition(SPEC_URNS.IDEA, 'spark', 'archived'), 'stowed');
  assert.equal(classifyStatusTransition(SPEC_URNS.CLIP, 'unread', 'archived'), 'stowed');
  assert.equal(classifyStatusTransition(SPEC_URNS.TASK, 'running', 'completed'), 'transition');
  assert.equal(classifyStatusTransition(SPEC_URNS.EVENT, 'scheduled', 'done'), 'transition');
  assert.equal(classifyStatusTransition(SPEC_URNS.BILL, 'unpaid', 'paid'), 'transition');
  assert.equal(classifyStatusTransition(SPEC_URNS.BILL, 'unpaid', 'archived'), null);
  assert.equal(classifyStatusTransition(SPEC_URNS.TODO, 'open', 'open'), null);
});

test('event bus: subscribers receive one event per emit; unsubscribe stops delivery', () => {
  const seen: string[] = [];
  const off = subscribeCompletionEvents((event) => seen.push(event.kind));
  emitCompletionEvent({ kind: 'todo-completed', objectId: 't1', specUrn: SPEC_URNS.TODO });
  emitCompletionEvent({ kind: 'object-stowed', objectId: 'n1', specUrn: SPEC_URNS.NOTE });
  off();
  emitCompletionEvent({ kind: 'todo-completed', objectId: 't2', specUrn: SPEC_URNS.TODO });
  assert.deepEqual(seen, ['todo-completed', 'object-stowed']);
});

test('prefs default motion on / sound off and can be toggled independently', () => {
  resetCompletionFeedbackSessionForTests();
  assert.deepEqual(readFeedbackPrefs(), { motion: true, sound: false });
  const next = writeFeedbackPrefs({ sound: true });
  assert.equal(next.sound, true);
  assert.equal(next.motion, true);
  writeFeedbackPrefs({ motion: false });
  assert.equal(readFeedbackPrefs().motion, false);
  // 恢复默认，避免影响同进程其它用例
  writeFeedbackPrefs({ motion: true, sound: false });
});

test('todo completion moment: today progress + milestone all-cleared when last open todo is done', () => {
  resetCompletionFeedbackSessionForTests();
  const objectsAfter = [
    makeTodo('t1', { status: 'done', completed_at: NOW.toISOString(), due_at: '2026-12-29' }),
    makeTodo('t2', { status: 'done', completed_at: NOW.toISOString(), due_at: '2026-12-29' }),
  ];
  const moment = noteTodoCompletion({
    objectsAfter,
    now: NOW,
    tzOffsetMinutes: TZ,
    rng: () => 0,
  });
  assert.equal(moment.progress.doneToday, 2);
  assert.equal(moment.progress.openToday, 0);
  assert.equal(moment.milestone, 'all_cleared');
  assert.equal(moment.encouragement, null, 'first completions stay quiet (gap 5–8)');
});

test('todo completion moment: milestone stays silent while other due todos remain open', () => {
  resetCompletionFeedbackSessionForTests();
  const objectsAfter = [
    makeTodo('t1', { status: 'done', completed_at: NOW.toISOString(), due_at: '2026-12-29' }),
    makeTodo('t2', { status: 'open', due_at: '2026-12-28' }),
  ];
  const moment = noteTodoCompletion({
    objectsAfter,
    now: NOW,
    tzOffsetMinutes: TZ,
    rng: () => 0.5,
  });
  assert.equal(moment.progress.doneToday, 1);
  assert.equal(moment.progress.openToday, 1);
  assert.equal(moment.milestone, null);
});
