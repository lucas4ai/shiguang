import test from 'node:test';
import assert from 'node:assert/strict';
import type { MentionCandidate } from '../components/shared/ObjectMentionPopover';
import {
  extractMentionChips,
  removeMentionChip,
  splitMentionSegments,
} from './mentionSegments';

const candidate = (over: Partial<MentionCandidate> = {}): MentionCandidate => ({
  object_id: 'obj_todo_01',
  title: 'OpenAI会员续费',
  spec_urn: 'urn:shiguang:object:todo:1',
  updated_at: '2026-12-24T00:00:00.000Z',
  ...over,
});

test('splitMentionSegments keeps plain text intact when there is no mention', () => {
  const segs = splitMentionSegments('今天记得买牛奶', [candidate()]);
  assert.equal(segs.length, 1);
  assert.equal(segs[0].kind, 'text');
  assert.equal(segs[0].text, '今天记得买牛奶');
});

test('splitMentionSegments marks a formatted mention as one entity block', () => {
  const obj = candidate();
  const text = `提醒我 @${obj.title} todo_01 别忘续费`;
  const segs = splitMentionSegments(text, [obj]);
  const mentions = segs.filter((s) => s.kind === 'mention');
  assert.equal(mentions.length, 1);
  assert.equal(mentions[0].objectId, obj.object_id);
  assert.equal(mentions[0].text, '@OpenAI会员续费 todo_01');
  // 普通文本片段仍完整保留在两侧
  assert.equal(segs[0].kind, 'text');
  assert.ok(segs[segs.length - 1].kind === 'text');
});

test('splitMentionSegments prefers the longest title when mentions overlap', () => {
  const short = candidate({ object_id: 'obj_note_ab', title: 'Ab' });
  const long = candidate({ object_id: 'obj_note_cd', title: 'Ab Testing' });
  // formatMention 会带 objectIdPrefix：obj_note_ab → note_ab，obj_note_cd → note_cd。
  const text = `@Ab Testing note_cd 和 @Ab note_ab`;
  const segs = splitMentionSegments(text, [short, long]);
  const mentions = segs.filter((s) => s.kind === 'mention');
  assert.equal(mentions.length, 2);
  assert.equal(mentions[0].objectId, long.object_id);
  assert.equal(mentions[1].objectId, short.object_id);
  assert.equal(mentions[0].text, '@Ab Testing note_cd');
});

test('splitMentionSegments falls back to a bare @token block', () => {
  const obj = candidate();
  const segs = splitMentionSegments('看看 @OpenAI会员续费 的情况', [obj]);
  const mentions = segs.filter((s) => s.kind === 'mention');
  assert.equal(mentions.length, 1);
  assert.equal(mentions[0].text, '@OpenAI会员续费');
  assert.equal(mentions[0].objectId, obj.object_id);
});

test('extractMentionChips dedupes repeated mentions of the same object', () => {
  const obj = candidate();
  const text = '提醒 @OpenAI会员续费 todo_01 和 @OpenAI会员续费 todo_01';
  const chips = extractMentionChips(text, [obj]);
  assert.equal(chips.length, 1);
  assert.equal(chips[0].object_id, obj.object_id);
  assert.equal(chips[0].title, obj.title);
});

test('removeMentionChip drops exactly that block and tidies the spaces', () => {
  const obj = candidate();
  const text = `提醒我 @${obj.title} todo_01 别忘续费`;
  const chip = extractMentionChips(text, [obj])[0];
  assert.equal(removeMentionChip(text, chip), '提醒我 别忘续费');
});

test('removeMentionChip is a no-op when the chip is not present', () => {
  const chip = { object_id: 'x', title: 'x', raw: '@x' };
  assert.equal(removeMentionChip('没有引用', chip), '没有引用');
});
