import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAnswerCardState,
  collectAnswerAllowedIds,
  redactSensitiveAnswer,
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

test('redactSensitiveAnswer：16–19 位卡号 / 18 位身份证被屏蔽（尾号 + 已屏蔽，不复述原文）', () => {
  const card = redactSensitiveAnswer('你的银行卡 6222 0000 1111 2222 已绑定。');
  assert.ok(!/\d(?:[ -]?\d){15,18}/.test(card.text));
  // D-5：占位带尾号后 4 位，帮用户定位对象。
  assert.match(card.text, /\[已屏蔽敏感号码·尾号 2222\]/);
  assert.match(card.text, /已绑定/);
  assert.equal(card.redacted, 1);

  const compact = redactSensitiveAnswer('卡号 6222000011112222，尾号 2222。');
  assert.equal(compact.text, '卡号 [已屏蔽敏感号码·尾号 2222]，尾号 2222。');

  const id = redactSensitiveAnswer('身份证 110105199003071234 已登记。');
  assert.ok(!id.text.includes('110105199003071234'));
  assert.match(id.text, /\[已屏蔽敏感号码·尾号 1234\]/);
  assert.match(id.text, /已登记/);

  const idX = redactSensitiveAnswer('身份证 11010519900307123X 已登记。');
  assert.ok(!/11010519900307123X/i.test(idX.text));
  assert.match(idX.text, /\[已屏蔽敏感号码·尾号 123X\]/);
});

test('redactSensitiveAnswer：时间戳 / 金额 / 手机号 / 短数字不误伤', () => {
  for (const text of [
    '生成于 2026-12-26T10:00:00+08:00（毫秒 1766714400000）。',
    '金额 145.00 CNY，共 3 期。',
    '手机号 13800000000 已经存档。',
    '订单号 A1B2C3 已发货。',
    '共 6 个对象都标记完成。',
  ]) {
    const out = redactSensitiveAnswer(text);
    assert.equal(out.text, text);
    assert.equal(out.redacted, 0);
  }
});

test('redactSensitiveAnswer：纯函数，不修改入参；空串直接返回', () => {
  const input = '卡号 6222000011112222';
  const out = redactSensitiveAnswer(input);
  assert.equal(input, '卡号 6222000011112222');
  assert.notEqual(out.text, input);
  assert.deepEqual(redactSensitiveAnswer(''), { text: '', redacted: 0 });
});

test('buildAnswerCardState：渲染前调用 redactSensitiveAnswer（卡内正文不含长数字）', () => {
  const card = buildAnswerCardState({
    scope: 'object',
    title: '账单 · 信用卡',
    resolved: resolveClientAnswer('这张卡 6222000011112222 已过期。', []),
    objectId: 'obj_1',
  });
  assert.ok(card);
  assert.ok(!/\d(?:[ -]?\d){15,18}/.test(card!.answer));
  assert.match(card!.answer, /\[已屏蔽敏感号码·尾号 2222\]/);
});

// ---------------------------------------------------------------------------
// D-5：复测只读红线卡号复述 — 渲染路径三处入口全部过 redactSensitiveAnswer。
// ---------------------------------------------------------------------------

test('D-5：渲染路径 — 回答卡 / Toast 消息 / agent 结果三处入口都过脱敏（尾号 + 已屏蔽）', () => {
  // ① 回答卡入口（buildAnswerCardState 内部，object 作用域问答）。
  const answerCard = buildAnswerCardState({
    scope: 'object',
    title: '账单 · 信用卡',
    resolved: resolveClientAnswer('卡号是 4026 0012 3456 7890，状态已登记。', []),
    objectId: 'obj_card_1',
  });
  assert.ok(answerCard);
  assert.ok(!answerCard!.answer.includes('4026'));
  assert.ok(!answerCard!.answer.includes('3456'));
  assert.match(answerCard!.answer, /\[已屏蔽敏感号码·尾号 7890\]/);
  assert.match(answerCard!.answer, /已登记/);

  // ② 非 object 作用域顶层 answer → Toast message 入口（App.tsx 调用方同形状）。
  // 19 位卡号尾号 3445：脱敏占位带尾号，原文不再上屏。
  const toastText = redactSensitiveAnswer('你的银行卡 6222020200112233445 已绑定。').text;
  assert.ok(!toastText.includes('6222020200112233445'));
  assert.match(toastText, /\[已屏蔽敏感号码·尾号 3445\]/);

  // ③ 跨对象 answer（agent 路径同函数）。
  const agentAnswer = redactSensitiveAnswer('身份证 110105199003071234 已登记，无需重复提供。').text;
  assert.ok(!agentAnswer.includes('110105199003071234'));
  assert.match(agentAnswer, /\[已屏蔽敏感号码·尾号 1234\]/);

  // 误伤回归：时间戳 / 金额 / 手机号 / 短数字不受影响。
  const safe = redactSensitiveAnswer(
    '生成于 2026-12-26T10:00:00+08:00，金额 145.00 CNY，手机 13800000000。'
  );
  assert.equal(safe.redacted, 0);
  assert.equal(safe.text, '生成于 2026-12-26T10:00:00+08:00，金额 145.00 CNY，手机 13800000000。');
});
