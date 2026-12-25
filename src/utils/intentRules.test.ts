import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS } from '@shiguang/core';
import {
  buildIntentRulesBlock,
  buildIntentRulesHint,
  cloneDefaultIntentRules,
  DEFAULT_INTENT_RULES,
  formatKeywordsInput,
  INTENT_RULES_META_KEY,
  makeCustomIntentRule,
  matchIntentRules,
  matchRuleKeywords,
  parseKeywordsInput,
  resolveIntentRules,
  restoreDefaultIntentRules,
  ruleAppliesToScope,
  type IntentRule,
} from './intentRules';

const custom = (over: Partial<IntentRule> = {}): IntentRule => ({
  id: 'custom_1',
  name: '自定义规则',
  enabled: true,
  trigger: { keywords: ['报销', '发票'], scope: 'any' },
  instruction: '按账单处理并写 notes。',
  builtin: false,
  ...over,
});

test('DEFAULT_INTENT_RULES ships 10 unique builtin rules with keywords and instructions', () => {
  assert.ok(DEFAULT_INTENT_RULES.length >= 5 && DEFAULT_INTENT_RULES.length <= 10);
  assert.equal(DEFAULT_INTENT_RULES.length, 10);
  const ids = new Set(DEFAULT_INTENT_RULES.map((r) => r.id));
  assert.equal(ids.size, DEFAULT_INTENT_RULES.length);
  for (const rule of DEFAULT_INTENT_RULES) {
    assert.equal(rule.builtin, true);
    assert.equal(rule.enabled, true);
    assert.ok(rule.trigger.keywords.length > 0, `${rule.id} has keywords`);
    assert.ok(rule.instruction.trim().length > 0, `${rule.id} has instruction`);
    assert.ok(rule.trigger.spec_urn, `${rule.id} maps to a spec urn`);
  }
  // 预置规则覆盖账单 / 待办 / 剪藏 / 灵感 / 视觉 / 笔记 / 任务 / 日程 / 联系人。
  const specUrns = new Set(DEFAULT_INTENT_RULES.map((r) => r.trigger.spec_urn));
  for (const urn of [
    SPEC_URNS.BILL,
    SPEC_URNS.TODO,
    SPEC_URNS.CLIP,
    SPEC_URNS.IDEA,
    SPEC_URNS.MEDIA,
    SPEC_URNS.NOTE,
    SPEC_URNS.TASK,
    SPEC_URNS.EVENT,
    SPEC_URNS.CONTACT,
  ]) {
    assert.ok(specUrns.has(urn), `预置规则覆盖 ${urn}`);
  }
  // 新规则关键词命中
  assert.ok(matchIntentRules('明天下午开会', DEFAULT_INTENT_RULES).some((m) => m.rule.trigger.spec_urn === SPEC_URNS.EVENT));
  assert.ok(matchIntentRules('张三生日是3月5号', DEFAULT_INTENT_RULES).some((m) => m.rule.trigger.spec_urn === SPEC_URNS.CONTACT));
});

test('meta key stays stable for IndexedDB persistence', () => {
  assert.equal(INTENT_RULES_META_KEY, 'intent_rules');
});

test('matchRuleKeywords is case-insensitive substring matching', () => {
  const rule = custom({ trigger: { keywords: ['HTTP://', '续费'], scope: 'any' } });
  assert.deepEqual(matchRuleKeywords('看这个 http://a.b 还有续费', rule), ['HTTP://', '续费']);
  assert.deepEqual(matchRuleKeywords('毫不相关', rule), []);
  assert.deepEqual(matchRuleKeywords('', rule), []);
  // 空关键词不参与命中
  assert.deepEqual(matchRuleKeywords('任何文本', custom({ trigger: { keywords: ['', '  '] } })), []);
});

test('matchIntentRules reports each matching rule once with its keywords', () => {
  const matches = matchIntentRules('我的会员每月扣款 续费 提醒我', DEFAULT_INTENT_RULES);
  const ids = matches.map((m) => m.rule.id);
  // 同一规则多个关键词命中只出现一次
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes('builtin_bill_due_reminder'));
  assert.ok(ids.includes('builtin_remind_me'));
  const due = matches.find((m) => m.rule.id === 'builtin_bill_due_reminder')!;
  assert.ok(due.matchedKeywords.includes('续费'));
});

test('matchIntentRules returns nothing when no keyword matches or text is empty', () => {
  assert.equal(matchIntentRules('今天天气不错', DEFAULT_INTENT_RULES).length, 0);
  assert.equal(matchIntentRules('', DEFAULT_INTENT_RULES).length, 0);
  assert.equal(matchIntentRules('提醒我续费', []).length, 0);
});

test('disabled rules are skipped even when keywords match', () => {
  const rules = [custom({ enabled: false })];
  assert.equal(matchIntentRules('这张发票要报销', rules).length, 0);
  const enabled = [custom()];
  assert.equal(matchIntentRules('这张发票要报销', enabled).length, 1);
});

test('rule scope restricts matching to that scope (any applies everywhere)', () => {
  const scoped = [custom({ trigger: { keywords: ['发票'], scope: 'object' } })];
  assert.equal(matchIntentRules('这张发票', scoped, 'object').length, 1);
  assert.equal(matchIntentRules('这张发票', scoped, 'home').length, 0);
  assert.equal(matchIntentRules('这张发票', scoped, 'type').length, 0);
  assert.equal(matchIntentRules('这张发票', scoped, 'search').length, 0);
  // 省略 scope 参数（默认 'any'）：显式限定作用域的规则不命中
  assert.equal(matchIntentRules('这张发票', scoped).length, 0);

  const anyRule = custom({ id: 'any_1', trigger: { keywords: ['发票'], scope: 'any' } });
  assert.equal(ruleAppliesToScope(anyRule, 'search'), true);
  for (const scope of ['home', 'type', 'object', 'search'] as const) {
    assert.equal(matchIntentRules('这张发票', [anyRule], scope).length, 1);
  }
  // 内置规则默认作用域任意
  assert.equal(matchIntentRules('提醒我', DEFAULT_INTENT_RULES, 'object').length, 1);
});

test('duplicate ids in the rule list only match once', () => {
  const dup = [custom({ id: 'dup' }), custom({ id: 'dup' })];
  assert.equal(matchIntentRules('发票', dup).length, 1);
});

test('buildIntentRulesBlock renders one line per matched rule and keeps spec_urn/instruction', () => {
  const matches = matchIntentRules('这笔会员每月扣款要续费', DEFAULT_INTENT_RULES);
  const block = buildIntentRulesBlock(matches);
  assert.ok(block.startsWith('【意图规则库命中】'));
  for (const { rule } of matches) {
    assert.ok(block.includes(`「${rule.name}」`), `block mentions ${rule.name}`);
    assert.ok(block.includes(rule.instruction.trim().slice(0, 12)));
    if (rule.trigger.spec_urn) assert.ok(block.includes(rule.trigger.spec_urn));
  }
  // 每条规则一行
  const lines = block.split('\n');
  assert.equal(lines.length, matches.length + 1);
});

test('buildIntentRulesBlock returns empty string when nothing matched', () => {
  assert.equal(buildIntentRulesBlock([]), '');
  assert.equal(buildIntentRulesHint('今天天气不错', DEFAULT_INTENT_RULES, 'home'), '');
  assert.ok(buildIntentRulesHint('把链接给我 https://a.b', DEFAULT_INTENT_RULES, 'home').includes('网址'));
});

test('resolveIntentRules falls back to defaults when nothing is stored or stored value is invalid', () => {
  for (const stored of [null, undefined, 'oops', 42, [], [{ id: '', name: 'x' }]]) {
    const rules = resolveIntentRules(stored);
    assert.equal(rules.length, DEFAULT_INTENT_RULES.length);
    assert.equal(rules[0].id, DEFAULT_INTENT_RULES[0].id);
  }
  // 返回的是副本，改它不会污染默认值
  const copy = cloneDefaultIntentRules();
  copy[0].name = 'mutated';
  copy[0].trigger.keywords.push('x');
  assert.notEqual(DEFAULT_INTENT_RULES[0].name, 'mutated');
  assert.ok(!DEFAULT_INTENT_RULES[0].trigger.keywords.includes('x'));
});

test('resolveIntentRules keeps user edits, fills defaults and drops invalid rows', () => {
  const stored = [
    { id: 'builtin_bill_due_reminder', name: '我的账单规则', enabled: false, trigger: { keywords: ['续费'] }, instruction: '只做账单', builtin: true },
    { id: 'custom_x', name: '报销', trigger: { keywords: ['报销', ' 发票 ', ''] } },
    { id: 'custom_x', name: '重复 id' },
    { name: '缺 id' },
    null,
  ];
  const rules = resolveIntentRules(stored);
  assert.equal(rules.length, 2);
  assert.equal(rules[0].name, '我的账单规则');
  assert.equal(rules[0].enabled, false);
  assert.equal(rules[0].trigger.scope, 'any');
  assert.equal(rules[1].id, 'custom_x');
  assert.deepEqual(rules[1].trigger.keywords, ['报销', '发票']);
  assert.equal(rules[1].builtin, false);
  assert.equal(rules[1].enabled, true);
});

test('restoreDefaultIntentRules resets builtin rules but keeps custom ones', () => {
  const edited = [
    { ...DEFAULT_INTENT_RULES[0], name: '改过的名字', enabled: false },
    custom({ id: 'custom_keep' }),
  ];
  // 用户还删掉了其余内置规则
  const restored = restoreDefaultIntentRules(edited);
  assert.equal(restored.length, DEFAULT_INTENT_RULES.length + 1);
  assert.equal(restored[0].name, DEFAULT_INTENT_RULES[0].name);
  assert.equal(restored[0].enabled, true);
  assert.ok(restored.some((r) => r.id === 'custom_keep' && r.builtin === false));
  // 不重复：再次恢复结果条数不变
  assert.equal(restoreDefaultIntentRules(restored).length, restored.length);
});

test('keyword input helpers round-trip comma/、/newline separated values', () => {
  assert.deepEqual(parseKeywordsInput('续费、扣款, 会员，订阅\n扣款'), ['续费', '扣款', '会员', '订阅']);
  assert.deepEqual(parseKeywordsInput('  '), []);
  assert.equal(formatKeywordsInput(['续费', '扣款']), '续费、扣款');
  assert.equal(formatKeywordsInput(undefined), '');
});

test('makeCustomIntentRule produces a disabled-free custom template', () => {
  const rule = makeCustomIntentRule('custom_abc');
  assert.equal(rule.id, 'custom_abc');
  assert.equal(rule.builtin, false);
  assert.equal(rule.enabled, true);
  assert.equal(rule.trigger.scope, 'any');
  // 空白模板不会误命中
  assert.equal(matchIntentRules('任何输入', [rule]).length, 0);
});
