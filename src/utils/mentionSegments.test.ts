import test from 'node:test';
import assert from 'node:assert/strict';
import type { MentionCandidate } from '../components/shared/ObjectMentionPopover';
import {
  removeMentionRange,
  removeMentionSegment,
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

test('splitMentionSegments reports offsets so a repeated mention is two distinct blocks', () => {
  const obj = candidate();
  const text = '提醒 @OpenAI会员续费 todo_01 和 @OpenAI会员续费 todo_01';
  const segs = splitMentionSegments(text, [obj]);
  const mentions = segs.filter((s) => s.kind === 'mention');
  // 每次出现都是一个独立的块（不再按对象去重成一条 chip 条）。
  assert.equal(mentions.length, 2);
  assert.equal(text.slice(mentions[0].start, mentions[0].end), mentions[0].text);
  assert.equal(text.slice(mentions[1].start, mentions[1].end), mentions[1].text);
  assert.notEqual(mentions[0].start, mentions[1].start);
  // text 段不携带偏移。
  for (const seg of segs.filter((s) => s.kind === 'text')) {
    assert.equal(seg.start, -1);
    assert.equal(seg.end, -1);
  }
});

test('removeMentionSegment drops exactly that block and tidies the spaces', () => {
  const obj = candidate();
  const text = `提醒我 @${obj.title} todo_01 别忘续费`;
  const mention = splitMentionSegments(text, [obj]).find((s) => s.kind === 'mention')!;
  assert.equal(removeMentionSegment(text, mention), '提醒我 别忘续费');
});

test('removeMentionRange removes only the clicked occurrence of a repeated mention', () => {
  const obj = candidate();
  const text = '@OpenAI会员续费 todo_01 和 @OpenAI会员续费 todo_01';
  const mentions = splitMentionSegments(text, [obj]).filter((s) => s.kind === 'mention');
  assert.equal(removeMentionRange(text, mentions[1].start, mentions[1].end), '@OpenAI会员续费 todo_01 和');
  assert.equal(removeMentionRange(text, mentions[0].start, mentions[0].end), '和 @OpenAI会员续费 todo_01');
});

test('removeMentionRange leaves the rest of the text intact for out-of-range input', () => {
  assert.equal(removeMentionRange('没有引用', 99, 120), '没有引用');
  assert.equal(removeMentionRange('没有引用', 3, 3), '没有引用');
  assert.equal(removeMentionRange('', 0, 1), '');
  // 整段只有这一个引用时收敛为空串。
  const whole = '@OpenAI会员续费 todo_01';
  assert.equal(removeMentionRange(whole, 0, whole.length), '');
});

test('removeMentionSegment ignores plain text segments', () => {
  const obj = candidate();
  const text = `提醒我 @${obj.title} todo_01`;
  const plain = splitMentionSegments(text, [obj]).find((s) => s.kind === 'text')!;
  assert.equal(removeMentionSegment(text, plain), text);
});
