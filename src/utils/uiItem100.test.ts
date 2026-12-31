import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

test('item 100：4 个日历工具注册进 agent 工具表（只读）并在编排器执行', () => {
  const core = read('packages/core/src/agent-tools.ts');
  for (const name of ['holiday_calendar', 'lunar_convert', 'lunar_info', 'recurrence_next']) {
    assert.match(core, new RegExp(`name: '${name}'`), `agent-tools 缺 ${name}`);
  }
  for (const name of ['holiday_calendar', 'lunar_convert', 'lunar_info', 'recurrence_next']) {
    const start = core.indexOf(`name: '${name}'`);
    assert.ok(start >= 0, `agent-tools 缺 ${name}`);
    const block = core.slice(start, start + 2600);
    assert.match(block, /side_effect: 'none'[\s\S]*permission: 'local_read'[\s\S]*undoable: false/);
  }
  const orchestrator = read('src/utils/agentOrchestrator.ts');
  assert.match(orchestrator, /runCalendarTool\(/);
  assert.match(orchestrator, /case 'holiday_calendar':/);
  assert.match(orchestrator, /case 'recurrence_next':/);
  const agentPrompt = read('server/ai/agent.ts');
  assert.match(agentPrompt, /日历 \/ 农历 \/ 循环规则事实\*\*必须走工具查/);
  assert.match(agentPrompt, /holiday_calendar/);
  assert.match(agentPrompt, /recurrence_next/);
});

test('item 100：工具纯函数层（calendar-tools）零依赖、复用既有日历/农历/循环纯函数', () => {
  const src = read('packages/core/src/calendar-tools.ts');
  assert.match(src, /from '\.\/holiday-calendar'/);
  assert.match(src, /from '\.\/lunar-calendar'/);
  assert.match(src, /from '\.\/recurrence'/);
  assert.match(src, /CALENDAR_TOOL_NAMES/);
  // 明确把数据范围与未覆盖年份处理写进工具输出
  assert.match(src, /2004–2027|HOLIDAY_DATA_MIN_YEAR/);
  assert.match(src, /1900–2100|LUNAR_YEAR_MIN/);
  const index = read('packages/core/src/index.ts');
  assert.match(index, /export \* from '\.\/calendar-tools'/);
  assert.match(index, /export \* from '\.\/long-term-recurrence'/);
});

test('Owner 澄清：长期循环（todo + 长期规则）确定性改判 event —— 服务端 triage 与客户端编排器都接', () => {
  const triage = read('server/ai/triage.ts');
  assert.match(triage, /reclassifyLongTermRecurringItem/);
  // 只在新建时改判（object 作用域部分更新不改对象类型）
  assert.match(triage, /isTodoUrn && !objectId/);
  const orchestrator = read('src/utils/agentOrchestrator.ts');
  assert.match(orchestrator, /reclassifyLongTermRecurringItem\(/);
  const classify = read('packages/core/src/long-term-recurrence.ts');
  assert.match(classify, /LONG_TERM_RECURRENCE_FREQS/);
  assert.match(classify, /export function isLongTermRecurringRule/);
  assert.match(classify, /export function todoToEventPayload/);
});

test('Owner 澄清：event 侧补齐循环能力（start_at 派生 / 不归档 / 列表循环列 + 移动端 chip / 详情编辑）', () => {
  const sweep = read('packages/core/src/daily-sweep.ts');
  // 长期循环日程不被 event_ended 归档
  assert.match(sweep, /ADR-023：长期循环日程（生日\/纪念日\/节假日循环）永远有「下一次」，不归档/);
  assert.match(sweep, /path: 'payload\.start_at'/);
  const recurrence = read('packages/core/src/recurrence.ts');
  assert.match(recurrence, /setStartAt\?: boolean/);
  assert.match(recurrence, /next\.start_at = occurrence\.at/);
  const triage = read('server/ai/triage.ts');
  assert.match(triage, /setStartAt: isEventUrn/);
  const app = read('src/App.tsx');
  assert.match(app, /latest\.spec_urn === SPEC_URNS\.EVENT/);
  assert.match(app, /path: 'payload\.start_at'/);
  // 日程列表：桌面「循环」列 + 移动端 chip（Item 136：迁移 DataView，循环字段落 eventSchema）
  const eventView = read('src/features/event/EventView.tsx');
  const eventSchema = read('src/features/event/eventSchema.ts');
  assert.match(eventSchema, /key: 'recurrence'/);
  assert.match(eventSchema, /recurrenceDisplayInfo/);
  assert.match(eventView, /createEventSchema/);
  assert.match(eventView, /<ObjectPage/);
  // 列表/手机卡片同走 FieldCell（data-field-key="recurrence"，fieldDisplay 唯一出口）
  assert.match(read('src/components/dataview/DataViewFieldCells.tsx'), /data-field-key=\{def\.key\}/);
  // 日程详情：ObjectWorkspace 对 EVENT 渲染 RecurrenceSummary（规则 + 下次 + 未来 3 次 + 编辑）
  const workspace = read('src/features/ObjectWorkspace.tsx');
  assert.match(workspace, /obj\.spec_urn === SPEC_URNS\.TODO \|\| obj\.spec_urn === SPEC_URNS\.EVENT\)[\s\S]{0,200}<RecurrenceSummary/);
  // prompt 硬规则：长期循环 → event
  const prompt = read('server/ai/prompt.ts');
  assert.match(prompt, /长期循环/);
  assert.match(prompt, /一律 spec_urn 用 event/);
});
