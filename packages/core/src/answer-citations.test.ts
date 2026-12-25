import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ANSWER_CITATION_LIMITS,
  answerTextOf,
  describeAnswerCitations,
  filterAnswerCitations,
  sanitizeAnswer,
  sanitizeAnswerCitation,
} from './answer-citations';

const BILL_CITATION = {
  object_id: 'obj_bill_openai_001',
  spec_urn: 'urn:shiguang:object:bill:1',
  title: 'OpenAI 会员续费',
  fields: ['due_at', 'amount', 'status'],
};

test('sanitizeAnswer keeps the legacy plain-string shape', () => {
  assert.deepEqual(sanitizeAnswer('  下次扣款日 2027-01-20，金额 145.00 CNY。  '), {
    text: '下次扣款日 2027-01-20，金额 145.00 CNY。',
  });
  assert.equal(answerTextOf(sanitizeAnswer('答案')), '答案');
});

test('sanitizeAnswer accepts the citation object shape and cleans each citation', () => {
  const answer = sanitizeAnswer({
    text: '这个账单 2027-01-20 到期。',
    citations: [BILL_CITATION],
  });
  assert.ok(answer);
  assert.equal(answer!.text, '这个账单 2027-01-20 到期。');
  assert.equal(answer!.citations?.length, 1);
  assert.deepEqual(answer!.citations![0], {
    object_id: 'obj_bill_openai_001',
    spec_urn: 'urn:shiguang:object:bill:1',
    title: 'OpenAI 会员续费',
    fields: ['due_at', 'amount', 'status'],
  });
});

test('sanitizeAnswer drops illegal citations but keeps the text', () => {
  const answer = sanitizeAnswer({
    text: '没有依据就不给引用。',
    citations: [
      null,
      'obj_x',
      [],
      { spec_urn: 'urn:shiguang:object:bill:1' },
      { object_id: 'obj_x' },
      { object_id: 'x'.repeat(ANSWER_CITATION_LIMITS.ref + 1), spec_urn: 'urn:shiguang:object:todo:1' },
      BILL_CITATION,
    ],
  });
  assert.ok(answer);
  assert.equal(answer!.text, '没有依据就不给引用。');
  assert.equal(answer!.citations?.length, 1);
  assert.equal(answer!.citations![0]!.object_id, BILL_CITATION.object_id);
});

test('sanitizeAnswer omits the citations block entirely when every citation is illegal', () => {
  const answer = sanitizeAnswer({ text: '只有正文。', citations: [{ object_id: 'obj_x' }, 'nope'] });
  assert.deepEqual(answer, { text: '只有正文。' });
  assert.equal('citations' in (answer as object), false);
});

test('sanitizeAnswer rejects non-answer shapes (numbers, arrays, empty text)', () => {
  assert.equal(sanitizeAnswer(undefined), undefined);
  assert.equal(sanitizeAnswer(null), undefined);
  assert.equal(sanitizeAnswer(42), undefined);
  assert.equal(sanitizeAnswer(['答案']), undefined);
  assert.equal(sanitizeAnswer('   '), undefined);
  assert.equal(sanitizeAnswer({}), undefined);
  assert.equal(sanitizeAnswer({ text: '   ' }), undefined);
  assert.equal(sanitizeAnswer({ citations: [BILL_CITATION] }), undefined);
  assert.equal(sanitizeAnswer({ text: 42 }), undefined);
});

test('sanitizeAnswerCitation enforces the field caps', () => {
  const citation = sanitizeAnswerCitation({
    object_id: '  obj_1  ',
    spec_urn: '  urn:shiguang:object:note:1 ',
    title: 'x'.repeat(ANSWER_CITATION_LIMITS.title + 20),
    // 24 项里只有前 12 项保留；重复项去重；超长字段名丢弃。
    fields: [
      ...Array.from({ length: 24 }, (_, index) => `f${index}`),
      'f0',
      'y'.repeat(ANSWER_CITATION_LIMITS.field + 1),
    ],
  });
  assert.ok(citation);
  assert.equal(citation!.object_id, 'obj_1');
  assert.equal(citation!.spec_urn, 'urn:shiguang:object:note:1');
  assert.equal(Array.from(citation!.title ?? '').length, ANSWER_CITATION_LIMITS.title);
  assert.equal(citation!.fields?.length, ANSWER_CITATION_LIMITS.fields);
  assert.equal(citation!.fields?.[0], 'f0');
});

test('filterAnswerCitations keeps only whitelisted ids and audits the rest', () => {
  const result = filterAnswerCitations(
    [
      BILL_CITATION,
      { object_id: 'obj_fabricated', spec_urn: 'urn:shiguang:object:bill:1', title: '编造的账单' },
      { object_id: 'obj_zhangsan_001', spec_urn: 'urn:shiguang:object:contact:1', title: '张三' },
      // 重复的 object_id 只保留第一条
      { ...BILL_CITATION, fields: ['notes'] },
    ],
    ['obj_bill_openai_001']
  );
  assert.deepEqual(
    result.citations.map((citation) => citation.object_id),
    ['obj_bill_openai_001']
  );
  assert.equal(result.dropped, 2);
  assert.equal(result.corrections.length, 2);
  assert.match(result.corrections[0]!, /obj_fabricated/);
  assert.match(result.corrections[0]!, /已丢弃/);
  assert.match(result.corrections[1]!, /obj_zhangsan_001/);
  for (const correction of result.corrections) {
    assert.ok(correction.length <= 120);
  }
});

test('filterAnswerCitations with an empty whitelist drops everything (no citations = 无引用处理)', () => {
  const result = filterAnswerCitations([BILL_CITATION], []);
  assert.deepEqual(result.citations, []);
  assert.equal(result.dropped, 1);
  assert.equal(result.corrections.length, 1);
});

test('filterAnswerCitations tolerates garbage input', () => {
  assert.deepEqual(filterAnswerCitations(undefined, ['obj_1']), {
    citations: [],
    corrections: [],
    dropped: 0,
  });
  const messy = filterAnswerCitations([null, 'x', 42], ['obj_1']);
  assert.deepEqual(messy.citations, []);
  assert.equal(messy.dropped, 3);
  // 形状非法不算「越界」，因此只有 kept 的变化，不写 corrections。
  assert.deepEqual(messy.corrections, []);
});

test('describeAnswerCitations summarizes kept + dropped for the debug log', () => {
  assert.equal(describeAnswerCitations(undefined, 0), undefined);
  assert.equal(describeAnswerCitations([], 0), undefined);
  const kept = describeAnswerCitations(
    [{ object_id: 'obj_1', spec_urn: 'urn:shiguang:object:bill:1', title: 'OpenAI 会员续费' }],
    2
  );
  assert.equal(kept, '回答引用 1 条（OpenAI 会员续费）；丢弃 2 条越界引用');
  const droppedOnly = describeAnswerCitations([], 3);
  assert.equal(droppedOnly, '丢弃 3 条越界引用');
});
