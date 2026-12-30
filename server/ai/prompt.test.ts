import test from 'node:test';
import assert from 'node:assert/strict';
import { TRIAGE_SYSTEM_INSTRUCTION } from './prompt';

/**
 * 九对象分流与操作规则（特别是 note / idea / media / task / clip 五条新增规则）
 * 的契约断言。既有 event / contact / bill 规则的断言留在 `triage.test.ts`，这里
 * 只覆盖新增规则与会话级结构（编号连续性、与其它类型的分流边界、schema 对齐）。
 */

const RULES_BLOCK = (() => {
  const start = TRIAGE_SYSTEM_INSTRUCTION.indexOf('【主动规划硬规则（最高优先级）】');
  const end = TRIAGE_SYSTEM_INSTRUCTION.indexOf('\n【针对某个具体对象的输入（object 作用域，次高优先级）】');
  assert.ok(start >= 0 && end > start, 'prompt 必须同时含硬规则标题与 object 作用域标题');
  return TRIAGE_SYSTEM_INSTRUCTION.slice(start, end);
})();

function ruleLine(ruleNumber: number): string {
  const match = new RegExp(`^${ruleNumber}\\. (.*)$`, 'm').exec(RULES_BLOCK);
  assert.ok(match, `硬规则 ${ruleNumber} 必须存在`);
  return match[1];
}

test('硬规则编号 1–18 连续且互不重复', () => {
  const numbers = Array.from(RULES_BLOCK.matchAll(/^(\d+)\. /gm)).map((m) => Number(m[1]));
  assert.deepEqual(numbers, Array.from({ length: 18 }, (_, i) => i + 1));
});

test('规则 13: note 承载纪要 / 文章 / 总结 / 清单草稿，Markdown 正文 + draft 默认', () => {
  const rule = ruleLine(13);
  assert.match(rule, /笔记（note）分流/);
  assert.match(rule, /会议纪要/);
  assert.match(rule, /文章/);
  assert.match(rule, /总结/);
  assert.match(rule, /清单草稿/);
  assert.match(rule, /整理成笔记/);
  assert.match(rule, /content 用 Markdown 正文/);
  assert.match(rule, /render_mode="markdown"/);
  assert.match(rule, /status 默认 "draft"/);
  assert.match(rule, /\[\[双链\]\]/);
  // 与 idea / event 的分流边界（不抢它们的输入）
  assert.match(rule, /用 idea/);
  assert.match(rule, /用 event/);
  assert.match(rule, /不得编造/);
});

test('规则 14: idea 收灵感 / 想法 / 点子，并区分「待验证想法」与 todo', () => {
  const rule = ruleLine(14);
  assert.match(rule, /灵感（idea）分流/);
  assert.match(rule, /灵感/);
  assert.match(rule, /想法/);
  assert.match(rule, /点子/);
  assert.match(rule, /待验证/);
  assert.match(rule, /todo/);
  assert.match(rule, /task/);
  assert.match(rule, /trigger_context/);
  assert.match(rule, /status 默认 "spark"/);
  assert.match(rule, /next_question/);
  // 明确执行动作才归 todo —— 不能把纯念头派给 todo
  assert.match(rule, /明确执行动作/);
});

test('规则 15: media 收图片 / 截图 / 语音 / 视频 / 附件，ocr_text 禁杜撰', () => {
  const rule = ruleLine(15);
  assert.match(rule, /视觉（media）分流/);
  assert.match(rule, /图片/);
  assert.match(rule, /截图/);
  assert.match(rule, /语音/);
  assert.match(rule, /视频/);
  assert.match(rule, /附件原件/);
  assert.match(rule, /media_kind/);
  assert.match(rule, /ocr_text 只写「真实识别到」的文字/);
  assert.match(rule, /严禁杜撰/);
  // media schema 没有 content 字段：转写原文落 ocr_text，不能凭空写 content
  assert.match(rule, /media 没有 content 字段/);
  assert.match(rule, /音频转写原文逐字写入 ocr_text/);
  assert.match(rule, /另建 note/);
});

test('规则 16: task 收异步多步长任务，queued + 默认 local_read', () => {
  const rule = ruleLine(16);
  assert.match(rule, /任务（task）分流/);
  assert.match(rule, /异步执行/);
  assert.match(rule, /多步骤/);
  assert.match(rule, /可验证/);
  assert.match(rule, /status 默认 "queued"/);
  assert.match(rule, /permission_scope 默认 "local_read"/);
  assert.match(rule, /local_write/);
  assert.match(rule, /明确授权/);
  assert.match(rule, /network \/ exec 一律不填/);
  // 与 todo 的分流边界
  assert.match(rule, /那是 todo/);
});

test('规则 17: clip 收 URL，source_url 必填且禁止编造网页正文', () => {
  const rule = ruleLine(17);
  assert.match(rule, /剪藏（clip）分流/);
  assert.match(rule, /URL/);
  assert.match(rule, /网页链接/);
  assert.match(rule, /source_url 必填/);
  assert.match(rule, /逐字沿用/);
  assert.match(rule, /服务端抓取回填/);
  assert.match(rule, /严禁凭链接编造网页正文/);
  assert.match(rule, /content 给空串/);
  assert.match(rule, /不要用 note 代替 clip/);
});

test('新增规则与各 spec 的必填字段 / 默认值声明一致（schema 对齐）', () => {
  // 允许清单仍完整声明 9 个内置 spec（新增规则没有删改前置声明）。
  for (const urn of [
    'todo:1',
    'note:1',
    'media:1',
    'idea:1',
    'task:1',
    'clip:1',
    'bill:1',
    'event:1',
    'contact:1',
  ]) {
    assert.ok(
      TRIAGE_SYSTEM_INSTRUCTION.includes(`urn:shiguang:object:${urn}`),
      `允许清单必须仍含 ${urn}`
    );
  }
  // note：必填 title + content，默认 draft / markdown（规则 13 与清单 2 一致）。
  const noteSection = /2\. urn:shiguang:object:note:1[^\n]*\n([\s\S]*?)\n3\. urn:shiguang:object:media:1/.exec(
    TRIAGE_SYSTEM_INSTRUCTION
  );
  assert.ok(noteSection, 'note 允许清单段必须存在');
  assert.match(noteSection[1], /payload 必须包含: title \(string\), content/);
  assert.match(noteSection[1], /status \("draft"\|"writing"\|"done"\|"archived"，默认 "draft"\)/);
  // idea / task / clip 的必填字段在清单里保持原样（规则 14/16/17 不改必填集）。
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /4\. urn:shiguang:object:idea:1[\s\S]*?payload 必须包含: title \(string\), content \(string\)/);
  assert.match(
    TRIAGE_SYSTEM_INSTRUCTION,
    /5\. urn:shiguang:object:task:1[\s\S]*?payload 必须包含: title \(string\), content \(string，执行目标\), status/
  );
  assert.match(
    TRIAGE_SYSTEM_INSTRUCTION,
    /6\. urn:shiguang:object:clip:1[\s\S]*?payload 必须包含: title \(string\), source_url \(string\)/
  );
  // media 必填只有 title + media_kind：规则 15 不得把 ocr_text / caption 说成必填。
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /3\. urn:shiguang:object:media:1[\s\S]*?payload 必须包含: title \(string\), media_kind/);
  assert.doesNotMatch(ruleLine(15), /ocr_text 必填|必须包含 ocr_text/);
});

test('D-1: 转类型硬规则强化 — items 必须为空 + answer 规范句式 + 服务端丢弃声明', () => {
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /转类型是最高优先级的硬规则/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /items 必须为空数组 \[\]，绝不允许返回任何 items/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /服务端会在命中转类型意图时丢弃 items/);
  assert.match(TRIAGE_SYSTEM_INSTRUCTION, /请重新发送该指令以执行转换/);
});

test('规则 10 / 18（Owner 澄清）：长期循环提醒（生日/纪念日/节假日循环）落日程 event，待办只短期', () => {
  const rule10 = ruleLine(10);
  assert.match(rule10, /长期循环/);
  assert.match(rule10, /生日/);
  assert.match(rule10, /节假日/);
  assert.match(rule10, /一律 spec_urn 用 event/);
  assert.match(rule10, /todo 只用于短期任务/);
  // 规则 18 是多行块（表头 + 子条目），取整块检查
  const start = RULES_BLOCK.indexOf('\n18. ') + 1;
  const end = RULES_BLOCK.indexOf('\n【', start);
  const rule18Block = RULES_BLOCK.slice(start, end > start ? end : undefined);
  assert.match(rule18Block, /落到 \*\*event（长期循环/);
  assert.match(rule18Block, /长期循环 → event，短期 → todo/);
  assert.match(rule18Block, /holiday.*lunar.*yearly/);
  assert.match(rule18Block, /带结束条件的短期循环/);
});

test('规则 14（idea）：执行动作 + 短期时间才落 todo，长期循环归 event', () => {
  const rule14 = ruleLine(14);
  assert.match(rule14, /长期循环提醒落 event/);
});
