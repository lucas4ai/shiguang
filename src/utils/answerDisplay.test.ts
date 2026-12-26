import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAnswerCardState,
  collectAnswerAllowedIds,
  resolveClientAnswer,
} from './answerDisplay';

const SPEC_URNS = 'urn:shiguang:object:bill:1';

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

test('resolveClientAnswer 兜底引用：object 作用域模型未给 citations 时补一条真实 id（fields 为空）', () => {
  const resolved = resolveClientAnswer('这张账单还没付。', ['obj_1'], {
    objectId: 'obj_1',
    specUrn: SPEC_URNS,
    title: '水费账单',
  });
  assert.equal(resolved.text, '这张账单还没付。');
  assert.equal(resolved.citations.length, 1);
  assert.deepEqual(resolved.citations[0], {
    object_id: 'obj_1',
    spec_urn: SPEC_URNS,
    title: '水费账单',
    fields: [],
  });
  assert.equal(resolved.dropped, 0);
  assert.equal(resolved.debugSummary, '回答引用 1 条（水费账单）');
});

test('resolveClientAnswer 兜底引用：只为白名单内的真实 id 补引用（否则不编造）', () => {
  const resolved = resolveClientAnswer('回答', ['obj_other'], {
    objectId: 'obj_1',
    specUrn: SPEC_URNS,
    title: '水费账单',
  });
  assert.equal(resolved.citations.length, 0);
  assert.equal(resolved.debugSummary, undefined);
});

test('resolveClientAnswer 兜底引用：模型已给合法引用时不覆盖', () => {
  const resolved = resolveClientAnswer(
    {
      text: '回答',
      citations: [{ object_id: 'obj_1', spec_urn: SPEC_URNS, title: '模型给的标题', fields: ['amount'] }],
    },
    ['obj_1'],
    { objectId: 'obj_1', specUrn: SPEC_URNS, title: '兜底标题' }
  );
  assert.equal(resolved.citations.length, 1);
  assert.equal(resolved.citations[0]!.title, '模型给的标题');
  assert.deepEqual(resolved.citations[0]!.fields, ['amount']);
});

test('resolveClientAnswer 兜底引用：越界引用被丢弃时仍补真实 id，且 dropped 保留', () => {
  const resolved = resolveClientAnswer(
    { text: '回答', citations: [{ object_id: 'obj_gone', spec_urn: SPEC_URNS }] },
    ['obj_1'],
    { objectId: 'obj_1', specUrn: SPEC_URNS, title: '水费账单' }
  );
  assert.equal(resolved.citations.length, 1);
  assert.equal(resolved.citations[0]!.object_id, 'obj_1');
  assert.equal(resolved.dropped, 1);
  assert.equal(resolved.corrections.length, 1);
  assert.match(resolved.debugSummary ?? '', /回答引用 1 条（水费账单）；丢弃 1 条越界引用/);
});

test('buildAnswerCardState：正文为空 → null；四个作用域共用同一张卡', () => {
  assert.equal(
    buildAnswerCardState({
      scope: 'home',
      title: '首页',
      resolved: resolveClientAnswer('', ['obj_1']),
    }),
    null
  );

  const resolved = resolveClientAnswer(
    { text: '今天有 3 个待办。', citations: [{ object_id: 'obj_1', spec_urn: SPEC_URNS }] },
    ['obj_1']
  );
  const card = buildAnswerCardState({
    scope: 'home',
    title: '首页',
    resolved,
    objectId: null,
    changedSummary: '新增待办「买水」',
  });
  assert.ok(card);
  assert.equal(card!.scope, 'home');
  assert.equal(card!.title, '首页');
  assert.equal(card!.answer, '今天有 3 个待办。');
  assert.equal(card!.citations.length, 1);
  assert.equal(card!.dropped, 0);
  assert.equal(card!.objectId, null);
  assert.equal(card!.changedSummary, '新增待办「买水」');
});
