import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ATTENDEE_RESOLUTION_CONFIG,
  buildAttendeeExtractionPrompt,
  extractAttendeeMentionsDeterministic,
  extractAttendeeNamesWithLLM,
  extractUserUtterance,
  linkAttendeeMention,
  parseLLMAttendeeNames,
  resolveAttendees,
  resolveAttendeesWithLLM,
  sanitizeAttendeeContacts,
  type AttendeeContactCandidate,
} from './attendee-resolution';

const CONTACTS: AttendeeContactCandidate[] = [
  { object_id: 'obj_self_contact', title: '我', is_self: true },
  { object_id: 'obj_zhangsan', title: '张三', nicknames: ['三哥'] },
  { object_id: 'obj_lisi', title: '李四' },
  { object_id: 'obj_guofei', title: '郭飞' },
  { object_id: 'obj_zhangxiaoming', title: '张小鸣' },
  { object_id: 'obj_wangwu', title: '王五' },
];

test('sanitizeAttendeeContacts keeps whitelisted fields, dedupes and caps sizes', () => {
  const cleaned = sanitizeAttendeeContacts([
    { object_id: ' obj_1 ', title: ' 张三 ', nicknames: [' 三哥 ', 42, ''], is_self: true, category: '朋友', extra: 'x' },
    { object_id: 'obj_1', title: '重复' },
    { object_id: '', title: '缺 id' },
    { object_id: 'obj_2', title: '' },
    null,
    'nope',
  ]);
  assert.equal(cleaned.length, 1);
  assert.deepEqual(cleaned[0], {
    object_id: 'obj_1',
    title: '张三',
    nicknames: ['三哥'],
    category: '朋友',
    is_self: true,
  });
});

test('extractUserUtterance strips injected 【…】 context blocks', () => {
  const raw = '和小明吃饭\n\n【候选对象】…\n- [obj_1] 联系人：小明';
  assert.equal(extractUserUtterance(raw), '和小明吃饭');
  assert.equal(extractUserUtterance('  跟张三、李四开会  '), '跟张三、李四开会');
});

test('deterministic extraction: 「和/跟/与…」 patterns, lists and @mentions', () => {
  assert.deepEqual(extractAttendeeMentionsDeterministic('和小明吃饭'), ['小明']);
  assert.deepEqual(extractAttendeeMentionsDeterministic('跟张三、李四开会'), ['张三', '李四']);
  assert.deepEqual(extractAttendeeMentionsDeterministic('晚上要和郭飞、王五一起聚餐'), ['郭飞', '王五']);
  assert.deepEqual(extractAttendeeMentionsDeterministic('明天下午跟张三、李四商量方案'), ['张三', '李四']);
  assert.deepEqual(extractAttendeeMentionsDeterministic('@王五 明晚讨论一下'), ['王五']);
  assert.deepEqual(extractAttendeeMentionsDeterministic('约了郭飞看电影'), ['郭飞']);
  // 非人名 / 自称 / 时间词不进入 mentions（「我」由 include_self 处理）。
  assert.deepEqual(extractAttendeeMentionsDeterministic('和朋友吃饭'), []);
  assert.deepEqual(extractAttendeeMentionsDeterministic('和我一起吃饭'), []);
  assert.deepEqual(extractAttendeeMentionsDeterministic('明天下午三点改到四点'), []);
  // 去重保序。
  assert.deepEqual(extractAttendeeMentionsDeterministic('跟张三、张三开会'), ['张三']);
  // 注入的上下文块里出现的联系人名不会被当作原话。
  assert.deepEqual(extractAttendeeMentionsDeterministic('和小明吃饭\n\n【候选对象】跟郭飞开会'), ['小明']);
});

test('linkAttendeeMention: exact / nickname / homophone / containment / fuzzy', () => {
  const exact = linkAttendeeMention('张三', CONTACTS);
  assert.equal(exact.status, 'matched');
  assert.equal(exact.candidates[0]?.contact_id, 'obj_zhangsan');
  assert.equal(exact.candidates[0]?.match, 'exact');
  assert.equal(exact.candidates[0]?.score, 1);

  const nick = linkAttendeeMention('三哥', CONTACTS);
  assert.equal(nick.status, 'matched');
  assert.equal(nick.candidates[0]?.match, 'nickname');
  assert.equal(nick.candidates[0]?.contact_id, 'obj_zhangsan');

  // 同音：张晓明 → 张小鸣（晓/小、明/鸣 同音字组）
  const homo = linkAttendeeMention('张晓明', CONTACTS);
  assert.equal(homo.status, 'matched');
  assert.equal(homo.candidates[0]?.contact_id, 'obj_zhangxiaoming');
  assert.equal(homo.candidates[0]?.match, 'homophone');

  // 包含：小明 → 张小鸣（同音+包含：鸣/明 同音，「小明」是「张小明」的子串）
  const contain = linkAttendeeMention('小明', CONTACTS);
  assert.equal(contain.status, 'matched');
  assert.equal(contain.candidates[0]?.match, 'homophone');
  assert.equal(contain.candidates[0]?.contact_id, 'obj_zhangxiaoming');

  // 纯包含（非同音）：给联系人加昵称「明明」，mention「明明」→ nickname 精确优先。
  const pureContain = linkAttendeeMention('张', CONTACTS);
  assert.equal(pureContain.status, 'unmatched'); // 单字不参与包含匹配

  // 模糊：郭非（1 字不同，3 字中 2 字相同，sim=0.667 → 0.633 < accept → unmatched）
  assert.equal(linkAttendeeMention('郭非', CONTACTS).status, 'unmatched');
  // 4 字名 1 字不同：sim=0.75 → 0.675 < accept → 仍不静默猜
  assert.equal(linkAttendeeMention('张小名', CONTACTS).status, 'unmatched');
});

test('linkAttendeeMention: same-title contacts are ambiguous (never silently guess)', () => {
  const dup = [
    { object_id: 'obj_a', title: '张三', nicknames: [] },
    { object_id: 'obj_b', title: '张三', nicknames: [] },
  ];
  const result = linkAttendeeMention('张三', dup);
  assert.equal(result.status, 'ambiguous');
  assert.deepEqual(result.candidates.map((c) => c.contact_id).sort(), ['obj_a', 'obj_b']);
});

test('resolveAttendees: resolved + ambiguous + unmatched + default 「我」 + actions', () => {
  const dupContacts: AttendeeContactCandidate[] = [
    ...CONTACTS,
    { object_id: 'obj_lisi_2', title: '李四' },
  ];
  const resolution = resolveAttendees({
    text: '跟张三、李四和小明开会',
    contacts: dupContacts,
  });
  assert.deepEqual(resolution.mentions, ['张三', '李四', '小明']);
  assert.equal(resolution.resolved.some((r) => r.contact_id === 'obj_zhangsan'), true);
  assert.equal(resolution.resolved.some((r) => r.contact_id === 'obj_zhangxiaoming'), true);
  assert.equal(resolution.ambiguous.length, 1);
  assert.equal(resolution.ambiguous[0]!.mention, '李四');
  assert.equal(resolution.ambiguous[0]!.candidates.length, 2);
  assert.equal(resolution.unmatched.length, 0);
  assert.equal(resolution.include_self, true);
  assert.equal(resolution.self_contact_id, 'obj_self_contact');

  // 默认加入「我」：actions 里有 self 的 join_resolved。
  const selfAction = resolution.actions.find((a) => a.type === 'join_resolved' && a.self === true);
  assert.equal(selfAction?.contact_id, 'obj_self_contact');
  // 多候选 → choose_candidate 动作（不静默猜）。
  const chooseAction = resolution.actions.find((a) => a.type === 'choose_candidate');
  assert.equal(chooseAction?.mention, '李四');
  assert.equal(chooseAction?.candidates?.length, 2);
  // 唯一命中 → join_resolved。
  assert.ok(
    resolution.actions.some(
      (a) => a.type === 'join_resolved' && a.contact_id === 'obj_zhangsan' && !a.self
    )
  );
});

test('resolveAttendees: unmatched mention offers one-click 新建联系人并加入 payload', () => {
  const resolution = resolveAttendees({ text: '和赵六吃饭', contacts: CONTACTS });
  assert.equal(resolution.resolved.length, 0);
  assert.equal(resolution.unmatched.length, 1);
  const item = resolution.unmatched[0]!;
  assert.equal(item.mention, '赵六');
  assert.equal(item.suggested_contact.title, '赵六');
  assert.equal(item.suggested_contact.is_self, false);
  assert.equal(item.suggested_contact.status, 'active');
  const action = resolution.actions.find((a) => a.type === 'create_contact_and_join');
  assert.equal(action?.mention, '赵六');
  assert.equal((action?.suggested_contact as { title?: string })?.title, '赵六');
});

test('resolveAttendees: includeSelf false / missing self contact falls back to provided id', () => {
  const noSelf = resolveAttendees({
    text: '和张三开会',
    contacts: CONTACTS.filter((c) => !c.is_self),
    includeSelf: false,
  });
  assert.equal(noSelf.include_self, false);
  assert.equal(noSelf.self_contact_id, null);
  assert.equal(noSelf.actions.some((a) => a.self === true), false);

  const fallback = resolveAttendees({
    text: '和张三开会',
    contacts: CONTACTS.filter((c) => !c.is_self),
    selfContactId: 'obj_self_contact',
  });
  assert.equal(fallback.include_self, true);
  assert.equal(fallback.self_contact_id, 'obj_self_contact');
  assert.ok(fallback.actions.some((a) => a.type === 'join_resolved' && a.self === true));
});

test('LLM extraction: injectable invoke merges names; failure falls back to deterministic', async () => {
  const prompt = buildAttendeeExtractionPrompt('和小明吃饭');
  assert.match(prompt, /只抽取「除我以外」的参与者/);
  assert.match(prompt, /\{"names"/);

  assert.deepEqual(parseLLMAttendeeNames('{"names":["小明"," 李四 ",42]}'), ['小明', '李四']);
  assert.deepEqual(parseLLMAttendeeNames('not json'), []);
  assert.deepEqual(parseLLMAttendeeNames('```json\n{"names":["王五"]}\n```'), ['王五']);

  let receivedPrompt = '';
  const ok = await extractAttendeeNamesWithLLM(
    '和同事去团建，顺便约了张三',
    async (p, systemInstruction) => {
      receivedPrompt = p;
      assert.match(systemInstruction, /参与者抽取器/);
      return '{"names":["张三","李四"]}';
    }
  );
  assert.match(receivedPrompt, /去团建/);
  assert.equal(ok.llm_used, true);
  assert.deepEqual(ok.llm_names, ['张三', '李四']);
  // 确定性没抽到「李四」，LLM 补上了；合并去重。
  assert.ok(ok.names.includes('张三'));
  assert.ok(ok.names.includes('李四'));

  const failed = await extractAttendeeNamesWithLLM('和小明吃饭', async () => {
    throw new Error('upstream 503');
  });
  assert.equal(failed.llm_used, false);
  assert.equal(failed.llm_error, 'upstream 503');
  assert.deepEqual(failed.names, ['小明']);

  const noInvoke = await extractAttendeeNamesWithLLM('和小明吃饭', null);
  assert.equal(noInvoke.llm_used, false);
  assert.deepEqual(noInvoke.names, ['小明']);
});

test('resolveAttendeesWithLLM marks llm_used and links merged names', async () => {
  const resolution = await resolveAttendeesWithLLM({
    text: '和合作伙伴碰一下',
    contacts: CONTACTS,
    invoke: async () => '{"names":["王五"]}',
  });
  assert.equal(resolution.llm_used, true);
  assert.equal(resolution.resolved.some((r) => r.contact_id === 'obj_wangwu'), true);
  assert.ok(resolution.actions.some((a) => a.type === 'join_resolved' && a.self === true));
});

test('thresholds and prompt are centralized in ATTENDEE_RESOLUTION_CONFIG', () => {
  assert.equal(typeof ATTENDEE_RESOLUTION_CONFIG.accept_score, 'number');
  assert.equal(typeof ATTENDEE_RESOLUTION_CONFIG.ambiguous_margin, 'number');
  assert.equal(typeof ATTENDEE_RESOLUTION_CONFIG.fuzzy_min_score, 'number');
  assert.ok(ATTENDEE_RESOLUTION_CONFIG.homophone_groups.length > 0);
  assert.ok(ATTENDEE_RESOLUTION_CONFIG.trigger_words.includes('跟'));
  assert.match(ATTENDEE_RESOLUTION_CONFIG.prompt_version, /attendee-v/);
});
