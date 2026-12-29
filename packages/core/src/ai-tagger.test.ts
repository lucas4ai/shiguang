import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_TAG_CONFIG,
  aiTagsOf,
  mergeAITags,
  normalizeAITagCandidates,
  selectAITags,
  tagsAreSimilar,
} from './ai-tagger';

test('selectAITags accepts known tags and baseline vocabulary only', () => {
  const result = selectAITags(
    [{ tag: '学习', confidence: 0.9 }, { tag: '我家猫的怪癖', confidence: 0.99 }],
    { knownTags: ['学习'] }
  );
  assert.deepEqual(result.tags, ['学习']);
  assert.deepEqual(result.rejected, [{ tag: '我家猫的怪癖', reason: 'unknown_tag' }]);
});

test('selectAITags rejects invented tags even with high confidence (宁缺毋滥)', () => {
  const result = selectAITags([{ tag: '量子纠缠', confidence: 1 }]);
  assert.deepEqual(result.tags, []);
  assert.equal(result.rejected[0]?.reason, 'unknown_tag');
});

test('confidence thresholds: known tags > 0.5, vocabulary > 0.7', () => {
  const lowKnown = selectAITags([{ tag: '学习', confidence: 0.4 }], { knownTags: ['学习'] });
  assert.deepEqual(lowKnown.tags, []);
  assert.equal(lowKnown.rejected[0]?.reason, 'low_confidence');

  const lowVocab = selectAITags([{ tag: '健康', confidence: 0.69 }]);
  assert.deepEqual(lowVocab.tags, []);
  const highVocab = selectAITags([{ tag: '健康', confidence: 0.7 }]);
  assert.deepEqual(highVocab.tags, ['健康']);
});

test('max tags capped at AI_TAG_CONFIG.maxTags (3)', () => {
  const result = selectAITags(
    [
      { tag: '工作', confidence: 0.95 },
      { tag: '学习', confidence: 0.9 },
      { tag: '健康', confidence: 0.85 },
      { tag: '旅行', confidence: 0.8 },
    ],
    { maxTags: 10 }
  );
  assert.equal(result.tags.length, AI_TAG_CONFIG.maxTags);
  assert.deepEqual(result.tags, ['工作', '学习', '健康']);
  assert.ok(result.rejected.some((item) => item.tag === '旅行' && item.reason === 'max_tags_exceeded'));
});

test('near synonyms collapse (待办/待处理 not both kept)', () => {
  const result = selectAITags([
    { tag: '待办', confidence: 0.9 },
    { tag: '待处理', confidence: 0.9 },
  ]);
  assert.deepEqual(result.tags, ['待办']);
  assert.ok(result.rejected.some((item) => item.tag === '待处理'));

  const bill = selectAITags([
    { tag: '账单', confidence: 0.9 },
    { tag: '费用', confidence: 0.9 },
  ]);
  assert.deepEqual(bill.tags, ['账单']);
  assert.ok(bill.rejected.some((item) => item.reason === 'similar'));
});

test('tagsAreSimilar handles case, substring and synonym groups', () => {
  assert.equal(tagsAreSimilar('Todo', 'todo'), true);
  assert.equal(tagsAreSimilar('工作', '工作任务'), true);
  assert.equal(tagsAreSimilar('账单', '开销'), true);
  assert.equal(tagsAreSimilar('工作', '购物'), false);
});

test('legacy string tag shape defaults to 0.8 confidence', () => {
  const accepted = selectAITags(['学习'], { knownTags: ['学习'] });
  assert.deepEqual(accepted.tags, ['学习']);
  const lowVocab = selectAITags(['购物'], { vocabularyMinConfidence: 0.85 });
  assert.deepEqual(lowVocab.tags, []);
});

test('normalizeAITagCandidates handles mixed shapes and clamps confidence', () => {
  const list = normalizeAITagCandidates([' 学习 ', { tag: '工作', confidence: 1.4 }, { name: '' }, null]);
  assert.deepEqual(list, [{ tag: '学习' }, { tag: '工作', confidence: 1 }]);
});

test('mergeAITags appends only accepted non-similar AI tags and reports aiTags', () => {
  const merged = mergeAITags(['工作'], [{ tag: '工作', confidence: 0.9 }, { tag: '会议', confidence: 0.9 }]);
  assert.deepEqual(merged.tags, ['工作', '会议']);
  assert.deepEqual(merged.aiTags, ['会议']);
});

test('aiTagsOf reads tag_sources map', () => {
  assert.deepEqual(aiTagsOf({ 工作: 'user', 会议: 'ai' }, ['工作', '会议']), ['会议']);
  assert.deepEqual(aiTagsOf(null, ['工作']), []);
});
