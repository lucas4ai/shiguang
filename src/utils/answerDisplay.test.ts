import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectAnswerAllowedIds,
  resolveClientAnswer,
} from './answerDisplay';

const BILL_CITATION = {
  object_id: 'obj_bill_openai_001',
  spec_urn: 'urn:shiguang:object:bill:1',
  title: 'OpenAI 会员续费',
  fields: ['due_at', 'amount'],
};

test('collectAnswerAllowedIds unions candidates ∨ target object ∨ outputs', () => {
  const allowed = collectAnswerAllowedIds({
    candidateIds: ['obj_a', '  obj_b  ', '', 'obj_a'],
    targetObjectId: 'obj_target',
    outputIds: ['obj_new_1', 'obj_target', 'obj_a'],
  });
  assert.deepEqual(Array.from(allowed).sort(), [
    'obj_a',
    'obj_b',
    'obj_new_1',
    'obj_target',
  ]);
  assert.equal(collectAnswerAllowedIds({}).size, 0);
});

test('resolveClientAnswer accepts the legacy string shape with no citations', () => {
  const resolved = resolveClientAnswer('  下次扣款日 2027-01-20。  ', ['obj_bill_openai_001']);
  assert.equal(resolved.text, '下次扣款日 2027-01-20。');
  assert.deepEqual(resolved.answer, { text: '下次扣款日 2027-01-20。' });
  assert.deepEqual(resolved.citations, []);
  assert.equal(resolved.dropped, 0);
  assert.deepEqual(resolved.corrections, []);
  assert.equal(resolved.debugSummary, undefined);
});

test('resolveClientAnswer keeps whitelisted citations and audits dropped ones', () => {
  const allowed = collectAnswerAllowedIds({
    candidateIds: [BILL_CITATION.object_id],
    targetObjectId: 'obj_current',
  });
  const resolved = resolveClientAnswer(
    {
      text: '这个账单 2027-01-20 到期。',
      citations: [
        BILL_CITATION,
        {
          object_id: 'obj_fabricated',
          spec_urn: 'urn:shiguang:object:bill:1',
          title: '编造的账单',
        },
      ],
    },
    allowed
  );
  assert.equal(resolved.text, '这个账单 2027-01-20 到期。');
  assert.deepEqual(
    resolved.citations.map((citation) => citation.object_id),
    [BILL_CITATION.object_id]
  );
  assert.deepEqual(resolved.answer, {
    text: '这个账单 2027-01-20 到期。',
    citations: [BILL_CITATION],
  });
  assert.equal(resolved.dropped, 1);
  assert.equal(resolved.corrections.length, 1);
  assert.match(resolved.corrections[0]!, /obj_fabricated/);
  assert.match(resolved.corrections[0]!, /已丢弃/);
  assert.equal(
    resolved.debugSummary,
    '回答引用 1 条（OpenAI 会员续费）；丢弃 1 条越界引用'
  );
});

test('resolveClientAnswer drops every citation when the whitelist is empty', () => {
  const resolved = resolveClientAnswer(
    { text: '只有正文。', citations: [BILL_CITATION] },
    []
  );
  assert.deepEqual(resolved.answer, { text: '只有正文。' });
  assert.deepEqual(resolved.citations, []);
  assert.equal(resolved.dropped, 1);
  assert.equal(resolved.debugSummary, '丢弃 1 条越界引用');
});

test('resolveClientAnswer tolerates malformed / missing answers', () => {
  for (const raw of [undefined, null, 42, ['答案'], '   ', {}, { citations: [BILL_CITATION] }]) {
    const resolved = resolveClientAnswer(raw, ['obj_bill_openai_001']);
    assert.equal(resolved.text, '');
    assert.equal(resolved.answer, undefined);
    assert.deepEqual(resolved.citations, []);
    assert.equal(resolved.dropped, 0);
    assert.equal(resolved.debugSummary, undefined);
  }
});

test('resolveClientAnswer dedupes repeated object citations and ignores illegal citation shapes', () => {
  const resolved = resolveClientAnswer(
    {
      text: '重复引用只保留一条。',
      citations: [
        BILL_CITATION,
        null,
        'obj_x',
        { object_id: 'obj_x', spec_urn: 'urn:shiguang:object:bill:1' },
        { ...BILL_CITATION, fields: ['status'] },
      ],
    },
    collectAnswerAllowedIds({ candidateIds: [BILL_CITATION.object_id, 'obj_x'] })
  );
  assert.deepEqual(
    resolved.citations.map((citation) => citation.object_id),
    [BILL_CITATION.object_id, 'obj_x']
  );
  assert.deepEqual(resolved.citations[0], BILL_CITATION);
  assert.equal(resolved.dropped, 0);
  assert.equal(resolved.debugSummary, '回答引用 2 条（OpenAI 会员续费、obj_x）');
});
