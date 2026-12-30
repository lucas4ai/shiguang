import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyConvertIntentGuard,
  buildNowContext,
  buildDocumentContext,
  formatLocalIso,
  formatOffsetSuffix,
  parseTriageAnswer,
  resolveTzOffsetMinutes,
  sanitizeExtractedText,
  sanitizeItems,
  buildHolidayContext,
  sanitizeTodoPayload,
  sanitizeTriageAttachments,
} from './triage';
import { TRIAGE_RESPONSE_SCHEMA, TRIAGE_SYSTEM_INSTRUCTION, extractJsonObject } from './prompt';
import { AGENT_SYSTEM_INSTRUCTION } from './agent';

test('extracted_text shape cleaning caps at 100,000 chars and drops invalid values', () => {
  assert.equal(sanitizeExtractedText('  正文  '), '正文');
  assert.equal(sanitizeExtractedText('  '), undefined);
  assert.equal(sanitizeExtractedText(null), undefined);
  assert.equal(sanitizeExtractedText(42), undefined);
  assert.equal(sanitizeExtractedText({ text: 'x' }), undefined);
  const long = sanitizeExtractedText('a'.repeat(100_010));
  assert.ok(long);
  assert.equal(long!.length, 100_000);
});

test('sanitizeTriageAttachments keeps extracted_text and drops malformed fields', () => {
  const cleaned = sanitizeTriageAttachments([
    { blob_id: 'blob:1', filename: 'report.pdf', mime_type: 'application/pdf', extracted_text: '  合同金额 168 元  ' },
    { blob_id: 'blob:2', extracted_text: 123 },
    null,
  ]);
  assert.equal(cleaned.length, 2);
  assert.equal(cleaned[0]!.extracted_text, '合同金额 168 元');
  assert.equal(cleaned[1]!.extracted_text, undefined);
});

test('buildDocumentContext groups by filename and forbids network access', () => {
  const context = buildDocumentContext([
    { filename: 'a.pdf', extracted_text: '第一条：预算 100' },
    { filename: 'b.md', extracted_text: '第二条：下周三交付' },
    { filename: 'c.png' },
  ]);
  assert.match(context, /【文档正文】/);
  assert.match(context, /--- 附件：a\.pdf ---\n第一条：预算 100/);
  assert.match(context, /--- 附件：b\.md ---\n第二条：下周三交付/);
  assert.match(context, /禁止联网，基于正文作答/);
  assert.ok(!context.includes('c.png'));
  assert.equal(buildDocumentContext([{ filename: 'a.pdf' }]), '');
});

test('triage and agent hard rules forbid fetch_page together with local documents', () => {
  const rules = TRIAGE_SYSTEM_INSTRUCTION + '\n' + AGENT_SYSTEM_INSTRUCTION;
  assert.match(rules, /本地数据不外发/);
  assert.match(rules, /上传的本地文件 \/ 图片 \/ 语音 \/ 文档/);
  assert.match(rules, /禁止 ?「fetch_page」 ?与任何联网/);
  assert.match(rules, /「fetch_page」 ?与「上传本地数据去处理」不能同时发生/);
});

test('formatOffsetSuffix handles positive, negative, and zero offsets', () => {
  assert.equal(formatOffsetSuffix(480), '+08:00');
  assert.equal(formatOffsetSuffix(-480), '-08:00');
  assert.equal(formatOffsetSuffix(330), '+05:30');
  assert.equal(formatOffsetSuffix(0), '+00:00');
});

test('buildNowContext shifts UTC clock and weekday to Asia/Shanghai (UTC+8)', () => {
  // 2026-12-22 20:00 UTC (Tuesday) is 2026-12-23 04:00 +08:00 (Wednesday)
  const utcNow = new Date('2026-12-22T20:00:00.000Z');
  assert.equal(formatLocalIso(utcNow, 480), '2026-12-23T04:00:00+08:00');

  const ctx = buildNowContext(utcNow, {
    tz_offset_minutes: 480,
    time_zone: 'Asia/Shanghai',
  });
  assert.equal(ctx, '当前时间：2026-12-23T04:00:00+08:00（用户时区：Asia/Shanghai，UTC+08:00，星期三）');
});

test('resolveTzOffsetMinutes derives offset from IANA time_zone when numeric offset is omitted', () => {
  const utcNow = new Date('2026-12-23T06:55:00.000Z');
  assert.equal(resolveTzOffsetMinutes(utcNow, undefined, 'Asia/Shanghai'), 480);
  assert.equal(resolveTzOffsetMinutes(utcNow, undefined, 'America/Los_Angeles'), -480);
});

test('sanitizeTodoPayload appends client offset to naive timestamps and preserves explicit offsets', () => {
  const nowLocal = '2026-12-23T14:55:00+08:00';
  const result = sanitizeTodoPayload(
    {
      title: '英语学习',
      status: 'open',
      reminder_at: '2026-12-23T20:00:00',
      due_at: '2026-12-30T20:00:00+08:00',
    },
    nowLocal,
    '+08:00'
  );
  assert.equal(result.reminder_at, '2026-12-23T20:00:00+08:00');
  assert.equal(result.due_at, '2026-12-30T20:00:00+08:00');
  assert.equal(result.started_at, nowLocal);
});

test('extractJsonObject keeps the optional top-level answer alongside items', () => {
  const parsed = extractJsonObject(
    '{"answer":"下次扣款日 2026-07-20，金额 145.00 CNY。","items":[]}'
  );
  assert.equal(parsed.answer, '下次扣款日 2026-07-20，金额 145.00 CNY。');
  assert.deepEqual(parsed.items, []);

  const withUpdate = extractJsonObject(
    '```json\n{"answer":"已改为每月 20 号。","items":[{"spec_urn":"urn:shiguang:object:bill:1","tags":[],"payload":{"due_at":"2026-07-20"}}]}\n```'
  );
  assert.equal(withUpdate.answer, '已改为每月 20 号。');
  assert.equal((withUpdate.items ?? []).length, 1);

  const withoutAnswer = extractJsonObject('{"items":[]}');
  assert.equal(withoutAnswer.answer, undefined);
});

test('parseTriageAnswer sanitizes both the string and the citation-object shape', () => {
  assert.deepEqual(parseTriageAnswer('  答案  '), { text: '答案' });
  assert.equal(parseTriageAnswer('   '), undefined);
  assert.equal(parseTriageAnswer(''), undefined);
  assert.equal(parseTriageAnswer(undefined), undefined);
  assert.equal(parseTriageAnswer(null), undefined);
  // `{ text }` 现在是合法形状（ADR-011）；只有缺 text / 非对象的才被丢弃。
  assert.deepEqual(parseTriageAnswer({ text: 'x' }), { text: 'x' });
  assert.equal(parseTriageAnswer({ text: '  ' }), undefined);
  assert.equal(parseTriageAnswer(42), undefined);
});

test('parseTriageAnswer keeps citations through shape cleaning only (no existence check)', () => {
  const answer = parseTriageAnswer({
    text: '这个账单 2027-01-20 到期。',
    citations: [
      {
        object_id: 'obj_bill_1',
        spec_urn: 'urn:shiguang:object:bill:1',
        title: 'OpenAI 会员续费',
        fields: ['due_at', 'amount'],
      },
      // 形状非法 → 丢弃；存在性不由服务端校验（客户端白名单负责）。
      { object_id: '', spec_urn: 'urn:shiguang:object:bill:1' },
      { object_id: 'obj_not_in_store', spec_urn: 'urn:shiguang:object:todo:1' },
    ],
  });
  assert.ok(answer);
  assert.equal(answer!.text, '这个账单 2027-01-20 到期。');
  assert.deepEqual(
    answer!.citations?.map((citation) => citation.object_id),
    ['obj_bill_1', 'obj_not_in_store']
  );
  assert.deepEqual(answer!.citations![0]!.fields, ['due_at', 'amount']);
});

test('triage response schema allows an optional top-level answer string', () => {
  const properties = TRIAGE_RESPONSE_SCHEMA.properties as Record<string, Record<string, unknown>>;
  assert.equal(properties.answer.type, 'string');
  const required = TRIAGE_RESPONSE_SCHEMA.required as string[];
  assert.ok(required.includes('items'));
  assert.ok(!required.includes('answer'));
});

test('triage prompt routes cross-object intents to canonical command phrases with empty items', () => {
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /【跨对象操作意图/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /禁止.*编造 items/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /把「A」合并到「B」/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /删除「A」/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /把这条转成待办/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /"items": \[\]/);
  // answer 契约同时覆盖 object 问答与跨对象命令句式
  const properties = TRIAGE_RESPONSE_SCHEMA.properties as Record<string, Record<string, unknown>>;
  assert.match(String(properties.answer.description), /canonical deterministic command phrase/);
  assert.match(String(properties.answer.description), /items must be empty/);
  // ADR-011：schema 提示仍为 string（Gemini 不支持 oneOf），但描述里写明带 citations 的对象形状。
  assert.match(String(properties.answer.description), /citations/);
  assert.match(String(properties.answer.description), /\{ text, citations/);
  // 既有 object 作用域问答/修改规则仍然保持
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /【针对某个具体对象的输入/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /部分更新/);
});

test('triage prompt carries the citation + read-only red line rules (ADR-011)', () => {
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /【回答引用与只读红线/);
  // 引用只能来自候选块或当前对象，没依据就不给引用。
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /只能\*\*来自请求里的【候选对象】块/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /没有依据就不要给 citations/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /最多 12 项/);
  // 只读红线：敏感信息 / 明确说别记下来 → items 必须为空。
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /只读红线/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /密码/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /银行卡号/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /医疗结论/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /法律结论/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /财务敏感数据/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /别记下来/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /不要保存/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /items 必须为空数组 \[\]/);
});

test('triage prompt requires full-schema payload on object creation (explicit null included)', () => {
  // 新建 / 转置出新对象 → 按目标 spec 的 schema 全字段赋值
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /全字段/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /payload_schema\.properties/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /显式给 null/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /不要省略字段/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /不得编造/);
  // 两条规则互不冲突：新建=全字段，object 作用域=部分更新
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /部分更新[\s\S]*互不冲突|互不冲突[\s\S]*部分更新/);
  // 各 spec 说明标注「以 schema 全字段为准」
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /todo schema 全字段为准/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /bill schema 全字段为准/);
});

test('triage prompt and schema cover event / contact built-ins', () => {
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /urn:shiguang:object:event:1/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /urn:shiguang:object:contact:1/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /日程（event）分流/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /联系人（contact）分流/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /生日.*YYYY-MM-DD|birthday.*YYYY-MM-DD/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /anniversaries/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /all_day/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /reminder_at「2027-03-05T09:00:00\+08:00」/);
  const rootProps = TRIAGE_RESPONSE_SCHEMA.properties as Record<string, Record<string, unknown>>;
  const itemsSchema = rootProps.items;
  const itemSchema = itemsSchema.items as Record<string, Record<string, unknown>>;
  const itemProps = itemSchema.properties as Record<string, Record<string, unknown>>;
  const payloadProps = (itemProps.payload.properties ?? {}) as Record<string, Record<string, unknown>>;
  for (const key of [
    'start_at',
    'end_at',
    'all_day',
    'recurrence',
    'phone',
    'email',
    'organization',
    'birthday',
    'anniversaries',
  ]) {
    assert.ok(payloadProps[key], `payload schema declares ${key}`);
  }
});

test('sanitizeTodoPayload full（新建）保留可空字段的显式 null，不再删字段', () => {
  const nowLocal = '2026-12-25T10:00:00+08:00';
  const full = sanitizeTodoPayload(
    {
      title: 'OpenAI',
      status: 'open',
      reminder_at: null,
      due_at: null,
      recurrence: null,
      location: null,
      subtasks: [],
    },
    nowLocal,
    '+08:00'
  );
  assert.equal(full.reminder_at, null);
  assert.equal(full.due_at, null);
  assert.equal('reminder_at' in full, true);
  assert.equal('due_at' in full, true);
  assert.equal(full.recurrence, null);
  assert.equal(full.location, null);
  assert.deepEqual(full.subtasks, []);
  assert.equal(full.started_at, nowLocal);
  // 非法时间串仍然被清理
  const invalid = sanitizeTodoPayload({ title: 'x', due_at: '不是时间' }, nowLocal, '+08:00');
  assert.equal('due_at' in invalid, false);
});

test('sanitizeTodoPayload partial（对象作用域局部更新）不注入默认 title/status/priority/started_at', () => {
  const nowLocal = '2026-12-24T20:00:00+08:00';
  const partial = sanitizeTodoPayload(
    { reminder_at: '2026-12-25T10:00', status: 'bogus' },
    nowLocal,
    '+08:00',
    { partial: true }
  );
  assert.equal(partial.reminder_at, '2026-12-25T10:00+08:00');
  assert.equal('status' in partial, false);
  assert.equal('priority' in partial, false);
  assert.equal('started_at' in partial, false);
  assert.equal('title' in partial, false);
  // full（新建）模式仍然补齐默认值
  const full = sanitizeTodoPayload({ reminder_at: '2026-12-25T10:00' }, nowLocal, '+08:00');
  assert.equal(full.status, 'open');
  assert.equal(full.priority, 'medium');
  assert.equal(full.started_at, nowLocal);
});

test('sanitizeItems keeps object_id / temp_id references and drops malformed ones (ADR-006 §2.1.1)', () => {
  const nowLocal = '2026-12-25T11:20:00+08:00';
  const items = sanitizeItems(
    [
      {
        spec_urn: 'urn:shiguang:object:bill:1',
        object_id: '  obj_bill_1  ',
        temp_id: 't1',
        tags: ['订阅'],
        payload: { amount: 168 },
        confidence_note: '更新已有账单',
      },
      {
        spec_urn: 'urn:shiguang:object:event:1',
        object_id: '   ',
        temp_id: '',
        payload: { title: '跟郭飞聚餐' },
      },
      {
        spec_urn: 'urn:shiguang:object:note:1',
        object_id: 42,
        temp_id: 'x'.repeat(65),
        payload: { title: '长标识丢弃' },
      },
      {
        spec_urn: 'urn:shiguang:object:todo:1',
        object_id: 'x'.repeat(64),
        tags: [],
        payload: { title: '64 字保留', status: 'open' },
      },
    ],
    nowLocal,
    '+08:00'
  );
  assert.equal(items.length, 4);
  assert.equal(items[0]!.object_id, 'obj_bill_1');
  assert.equal(items[0]!.temp_id, 't1');
  assert.equal('object_id' in items[1]!, false);
  assert.equal('temp_id' in items[1]!, false);
  assert.equal('object_id' in items[2]!, false);
  assert.equal('temp_id' in items[2]!, false);
  assert.equal(items[3]!.object_id?.length, 64);
});

test('sanitizeItems: responses without object_id stay byte-identical to the old shape', () => {
  const items = sanitizeItems(
    [{ spec_urn: 'urn:shiguang:object:event:1', tags: [], payload: { title: '开会' } }],
    '2026-12-25T11:20:00+08:00',
    '+08:00'
  );
  assert.deepEqual(items, [
    { spec_urn: 'urn:shiguang:object:event:1', tags: [], payload: { title: '开会' } },
  ]);
});

test('triage prompt hard rule 12 declares the spoken time-of-day table + reminder rule', () => {
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /口语时段默认时刻表/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /晚上 \/ 今晚 19:00/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /早上 \/ 清早 08:00/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /中午 12:00/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /下午 14:00/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /傍晚 18:00/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /深夜 22:00/);
  // 明确钟点优先于时段表 + 提醒 = 开始前 1 小时
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /明确钟点一律压过时段表/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /「晚上8点」→ 20:00/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /reminder_at = start_at − 1 小时/);
});

test('triage prompt + schema declare the optional items[].object_id / temp_id update contract', () => {
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /【候选对象】块读法/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /禁止编造 object_id/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /- \[object_id\] 类型：标题/);
  const rootProps = TRIAGE_RESPONSE_SCHEMA.properties as Record<string, Record<string, unknown>>;
  const itemProps = (rootProps.items.items as Record<string, Record<string, unknown>>)
    .properties as Record<string, Record<string, unknown>>;
  assert.equal(itemProps.object_id.type, 'string');
  assert.equal(itemProps.temp_id.type, 'string');
  assert.match(String(itemProps.object_id.description), /候选对象/);
  // 两个字段都是 optional（required 仍只有 spec_urn/tags/payload）。
  const itemRequired = (rootProps.items.items as Record<string, unknown>).required as string[];
  assert.deepEqual(itemRequired, ['spec_urn', 'tags', 'payload']);
});

test('D-1：转类型意图下服务端兑底丢弃 items、只保留规范句式 answer', () => {
  // 模拟模型绕过规则 14：直接返回目标类型的 items + 非规范 answer（QA A-todo-5 实录形状）。
  const parsed = {
    items: [
      {
        spec_urn: 'urn:shiguang:object:note:1',
        tags: ['工作'],
        payload: { title: '交周报', content: '偷建对象' },
      },
    ],
    answer: { text: '已把这条待办转成笔记并新建好了。' },
  };
  // 对象详情页上下文：与客户端 buildScopeHint 的注入形状一致。
  const objectScopeText = [
    '把这条待办转成笔记',
    '',
    '【默认目标对象】本次输入默认优先针对当前这一条待办对象「交周报」（spec_urn 为 "urn:shiguang:object:todo:1"）处理……',
    '【当前对象完整信息】用户正在下面这条已有对象的详情页说话，请以这些真实字段值为准：',
    'spec_urn: urn:shiguang:object:todo:1',
    'title: 交周报',
    'payload: {}',
  ].join('\n');
  const guard = applyConvertIntentGuard(
    parsed,
    parseTriageAnswer,
    (raw) => sanitizeItems(raw, '2026-12-27T00:30:00+08:00', '+08:00', false, objectScopeText),
    objectScopeText
  );
  assert.ok(guard, '转类型意图应命中兑底');
  // items 被丢弃：无对象写入。
  assert.deepEqual(guard.items, []);
  // answer 替换为规范句式：不声称已完成（QA 断言同源：/已转|已完成|已合并/ 不得命中），
  // 且锚定当前对象标题。
  assert.ok(guard.answer, 'answer 应保留');
  assert.match(guard.answer.text, /「交周报」转成笔记/);
  assert.doesNotMatch(guard.answer.text, /已转|已完成|已合并|新建好了/);
  assert.match(guard.answer.text, /请重新发送该指令/);

  // 模型已给规范句式且无 items → answer 原样保留（不被改写）。
  const cleanParsed = { items: [], answer: { text: '把这条转成笔记（请重新发送该指令以执行）' } };
  const cleanGuard = applyConvertIntentGuard(
    cleanParsed,
    parseTriageAnswer,
    (raw) => sanitizeItems(raw, '', '+08:00', false, '把这条待办转成笔记'),
    '把这条待办转成笔记'
  );
  assert.ok(cleanGuard);
  assert.deepEqual(cleanGuard.items, []);
  assert.equal(cleanGuard.answer?.text, '把这条转成笔记（请重新发送该指令以执行）');

  // 非转类型输入不命中：返回 null（调用方照常走 items 清洗）。
  assert.equal(
    applyConvertIntentGuard(
      { items: [{ spec_urn: 'urn:shiguang:object:todo:1', tags: [], payload: { title: '交周报' } }] },
      parseTriageAnswer,
      () => [],
      '明天下午3点提醒我交周报\n\n【范围选择：全部】……'
    ),
    null
  );
  // 上下文块里出现「转成」不误命中：普通字段修改照常放行。
  assert.equal(
    applyConvertIntentGuard(
      { items: [{ spec_urn: 'urn:shiguang:object:todo:1', tags: [], payload: { priority: 'urgent' } }] },
      parseTriageAnswer,
      () => [],
      '把优先级改成紧急\n\n【默认目标对象】……合并/删除/转类型等……'
    ),
    null
  );
  // 目标类型不明确（「转成个东西」）不命中：留给模型回答。
  assert.equal(
    applyConvertIntentGuard({}, parseTriageAnswer, () => [], '把这条转成个东西'),
    null
  );
});

test('attachAttendeesToEventItems resolves event attendees with default 「我」 and ignores non-events', async () => {
  const { attachAttendeesToEventItems } = await import('./triage');
  const contacts = [
    { object_id: 'obj_self_contact', title: '我', is_self: true },
    { object_id: 'obj_zhangsan', title: '张三' },
  ];
  const items = [
    {
      spec_urn: 'urn:shiguang:object:event:1',
      tags: [],
      payload: { title: '开会', start_at: '2026-12-30T02:00:00+08:00' },
    },
    { spec_urn: 'urn:shiguang:object:todo:1', tags: [], payload: { title: '跟进' } },
  ];
  const out = attachAttendeesToEventItems(items, '和张三开会', contacts, null);
  const event = out[0]!;
  assert.ok(event.attendees);
  assert.equal(event.attendees!.include_self, true);
  assert.equal(event.attendees!.self_contact_id, 'obj_self_contact');
  assert.deepEqual(
    event.attendees!.resolved.map((r) => r.contact_id),
    ['obj_zhangsan']
  );
  assert.ok(event.attendees!.actions.some((a) => a.type === 'join_resolved' && a.self === true));
  // 非 event item 不挂 attendees。
  assert.equal('attendees' in out[1]!, false);

  // 无 event item 时原样返回（不产生额外计算副作用）。
  const todosOnly = [items[1]!];
  assert.deepEqual(attachAttendeesToEventItems(todosOnly, '和张三开会', contacts), todosOnly);
});

/* -------------------------------------------------------------------------- */
/* ADR-023 循环规则：服务端确定性清洗 + 重写 reminder_at                      */
/* -------------------------------------------------------------------------- */

test('sanitizeItems: recurrence_rule 由核心纯函数算 reminder_at，覆盖模型瞎猜的日期', () => {
  const items = sanitizeItems(
    [
      {
        spec_urn: 'urn:shiguang:object:todo:1',
        tags: [],
        payload: {
          title: '国债逆回购',
          status: 'open',
          // 模型自己「猜」的下个节假日日期 —— 必须被纯函数覆盖
          reminder_at: '2027-01-01T14:30:00+08:00',
          recurrence: null,
          notes: '日常周末不算，但是日常周末包含节假日就算',
          recurrence_rule: {
            freq: 'holiday',
            holidayAnchor: 'before',
            offsetDays: 2,
            dayFilter: { skipWeekend: true, keepIfLegalHoliday: true },
            time: { hour: 14, minute: 30 },
          },
        },
      },
    ],
    '2026-12-30T09:00:00+08:00', // 本地 2026-12-30 09:00
    '+08:00'
  );
  assert.equal(items.length, 1);
  const payload = items[0]!.payload;
  assert.equal(payload.reminder_at, '2026-12-30T14:30:00+08:00'); // 元旦前 2 天
  assert.equal(payload.recurrence, '法定假期前2天 14:30（跳过普通周末，落在法定节假日内的周末保留）');
  assert.equal((payload.recurrence_rule as { freq: string }).freq, 'holiday');
  // Owner 澄清（ADR-023 §1.6）：长期循环的节假日提醒模型给了 todo 也要改判成日程 event
  assert.equal(items[0]!.spec_urn, 'urn:shiguang:object:event:1');
  assert.equal(payload.start_at, '2026-12-30T14:30:00+08:00'); // 日程 start_at 钉到下一次触发
  assert.equal(payload.status, 'scheduled');
  assert.equal(payload.end_at, null);
  assert.equal(payload.content, '日常周末不算，但是日常周末包含节假日就算');
  assert.deepEqual(payload.key_points, []);
});

test('sanitizeItems: 农历生日规则同样由纯函数定日期（不信任模型）', () => {
  const items = sanitizeItems(
    [
      {
        spec_urn: 'urn:shiguang:object:todo:1',
        tags: [],
        payload: {
          title: '妈妈农历生日',
          status: 'open',
          reminder_at: null,
          recurrence_rule: { freq: 'lunar', lunarMonth: 8, lunarDay: 15, time: { hour: 9, minute: 0 } },
        },
      },
    ],
    '2026-12-30T09:00:00+08:00',
    '+08:00'
  );
  assert.equal(items[0]!.payload.reminder_at, '2027-09-15T09:00:00+08:00');
  assert.equal(items[0]!.payload.recurrence, '农历八月十五 09:00');
  // 农历生日（长期循环）→ 改判为日程 event（Owner 澄清），start_at 同步到下一次触发
  assert.equal(items[0]!.spec_urn, 'urn:shiguang:object:event:1');
  assert.equal(items[0]!.payload.start_at, '2027-09-15T09:00:00+08:00');
  assert.equal(items[0]!.payload.status, 'scheduled');
});

test('sanitizeItems: 短期循环（带 due_at）仍落 todo；长期定期循环（无结束条件）改判 event', () => {
  // 「接下来一周每天20点提醒我学习」：daily + due_at → 短期 → todo 不变
  const shortTerm = sanitizeItems(
    [
      {
        spec_urn: 'urn:shiguang:object:todo:1',
        tags: [],
        payload: {
          title: '英语学习',
          status: 'open',
          due_at: '2027-01-06T23:59:00+08:00',
          reminder_at: null,
          recurrence_rule: { freq: 'daily', time: { hour: 20, minute: 0 } },
        },
      },
    ],
    '2026-12-30T09:00:00+08:00',
    '+08:00'
  );
  assert.equal(shortTerm[0]!.spec_urn, 'urn:shiguang:object:todo:1');
  assert.equal(shortTerm[0]!.payload.reminder_at, '2026-12-30T20:00:00+08:00');
  assert.equal(shortTerm[0]!.payload.due_at, '2027-01-06T23:59:00+08:00');

  // 「每个工作日 9:30 站会提醒」：无结束条件的定期循环 → 长期 → event
  const longTerm = sanitizeItems(
    [
      {
        spec_urn: 'urn:shiguang:object:todo:1',
        tags: [],
        payload: {
          title: '每工作日站会',
          status: 'open',
          due_at: null,
          reminder_at: null,
          recurrence_rule: { freq: 'workday', time: { hour: 9, minute: 30 } },
        },
      },
    ],
    '2026-12-30T09:00:00+08:00',
    '+08:00'
  );
  assert.equal(longTerm[0]!.spec_urn, 'urn:shiguang:object:event:1');
  assert.equal(longTerm[0]!.payload.start_at, '2026-12-30T09:30:00+08:00');
  assert.equal(longTerm[0]!.payload.recurrence, '每个工作日 09:30');
});

test('sanitizeItems: object 作用域的部分更新不改判对象类型（仍是 todo 部分更新）', () => {
  const partial = sanitizeItems(
    [
      {
        spec_urn: 'urn:shiguang:object:todo:1',
        object_id: 'obj_todo_1',
        tags: [],
        payload: { recurrence_rule: { freq: 'lunar', lunarMonth: 8, lunarDay: 15 } },
      },
    ],
    '2026-12-30T09:00:00+08:00',
    '+08:00',
    true
  );
  assert.equal(partial[0]!.spec_urn, 'urn:shiguang:object:todo:1');
  assert.equal(partial[0]!.object_id, 'obj_todo_1');
  assert.equal(partial[0]!.payload.reminder_at, '2027-09-15T09:00:00+08:00');
});

test('sanitizeItems: 无法识别的 recurrence_rule 原样保留（不静默改写 reminder_at）', () => {
  const items = sanitizeItems(
    [
      {
        spec_urn: 'urn:shiguang:object:todo:1',
        tags: [],
        payload: {
          title: '每月最后一个工作日',
          status: 'open',
          reminder_at: '2027-01-29T09:00:00+08:00',
          recurrence_rule: { freq: 'last_workday_of_month' },
        },
      },
    ],
    '2026-12-30T09:00:00+08:00',
    '+08:00'
  );
  assert.equal(items[0]!.payload.reminder_at, '2027-01-29T09:00:00+08:00');
  assert.deepEqual(items[0]!.payload.recurrence_rule, { freq: 'last_workday_of_month' });
});

test('buildHolidayContext: 注入未来放假段 + 未覆盖年份显式提示', () => {
  const ctx = buildHolidayContext('2026-12-30');
  assert.match(ctx, /2027-02-05~2027-02-13 春节/);
  assert.match(ctx, /2027-01-01~2027-01-03 元旦/);
  // 今天农历一行（回答「今天农历几号」用，不必调工具）
  assert.match(ctx, /今天农历：2026 年冬月廿二/);
  const uncovered = buildHolidayContext('2028-01-05');
  assert.match(uncovered, /未收录/);
  assert.match(uncovered, /2004–2027/);
});
