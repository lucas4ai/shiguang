import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

test('item 92 / ADR-023：schema 有结构化循环规则 recurrence_rule（todo + event，LWW）', () => {
  for (const file of ['packages/spec/schemas/todo.v1.json', 'packages/spec/schemas/event.v1.json']) {
    const raw = read(file);
    const spec = JSON.parse(raw) as {
      payload_schema: { properties: Record<string, unknown>; required: string[] };
      merge_rules: Record<string, string>;
    };
    assert.ok(spec.payload_schema.properties.recurrence_rule, `${file} 缺 recurrence_rule`);
    assert.equal(spec.merge_rules.recurrence_rule, 'lww');
    // 可空字段不能进 required（否则老对象校验不过）
    assert.ok(!spec.payload_schema.required.includes('recurrence_rule'));
  }
});

test('item 92：待办页（桌面表格列 + 移动端卡行）都显示循环规则与下次触发', () => {
  // Item 134：待办页统一走 DataView + todoSchema；recurrence 作为数据字段经 fieldDisplay 渲染
  const schema = read('src/features/todo/todoSchema.ts');
  assert.match(schema, /key: 'recurrence'/);
  assert.match(schema, /recurrenceDisplayInfo/);
  const dvTable = read('src/components/dataview/DataViewTable.tsx');
  // 桌面表格 + 手机卡片（<md 分支）均按同一 schema 字段渲染（含 recurrence，不 hidden 隐藏）
  assert.match(dvTable, /data-dataview-table-grid/);
  assert.match(dvTable, /data-dataview-table-cards/);
  assert.match(dvTable, /<FieldCell/);
  const cardsBlock = dvTable.slice(dvTable.indexOf('data-dataview-table-cards'), dvTable.indexOf('桌面 ≥md'));
  assert.ok(!/hidden[^"]*metaFields/.test(cardsBlock), '移动端卡片字段不被 hidden 隐藏');
  assert.match(read('src/features/todo/TodoView.tsx'), /<ObjectPage/);
});

test('item 92：待办行的循环 chip 在移动端也显示（不再 hidden md:inline-flex）', () => {
  const row = read('src/components/todo/TodoRow.tsx');
  assert.match(row, /recurrenceDisplayInfo/);
  assert.match(row, /下次 \$\{recurrenceInfo\.nextShort\}/);
  const chipBlock = row.slice(row.indexOf('icon={Repeat}'), row.indexOf('locationRaw &&'));
  assert.ok(!chipBlock.includes('hidden md:inline-flex'), '循环 chip 不应在移动端隐藏');
});

test('item 92：详情页渲染 RecurrenceSummary（规则 + 下次 3 次 + 未覆盖警告 + 编辑）', () => {
  const workspace = read('src/features/ObjectWorkspace.tsx');
  assert.match(workspace, /<RecurrenceSummary/);
  assert.match(workspace, /payload\.recurrence_rule/);
  const summary = read('src/components/shared/RecurrenceSummary.tsx');
  assert.match(summary, /data-recurrence-summary/);
  assert.match(summary, /data-recurrence-next/);
  assert.match(summary, /data-recurrence-occurrences/);
  assert.match(summary, /data-recurrence-warning/);
  assert.match(summary, /data-recurrence-editor/);
  // 移动端不整块隐藏
  assert.ok(!/hidden md:block[\s\S]*data-recurrence-next/.test(summary));
});

test('item 92：服务端确定性重写 reminder_at + 人改规则时用 system op 派生', () => {
  const triage = read('server/ai/triage.ts');
  assert.match(triage, /applyRecurrenceRuleToPayload/);
  assert.match(triage, /buildHolidayContext/);
  const app = read('src/App.tsx');
  assert.match(app, /path === 'payload\.recurrence_rule'/);
  assert.match(app, /deriveRecurrenceReminderAt/);
  // 派生的 reminder_at 必须是 system op（不能给 reminder_at 加 human lock）
  const block = app.slice(app.indexOf("path === 'payload.recurrence_rule'"), app.indexOf('[[双链]] collection'));
  assert.match(block, /actor_kind: 'system'/);
});

test('item 92：每日结算滚动派生循环提醒（field lock + 幂等），过期策略认结构化规则', () => {
  const sweep = read('packages/core/src/daily-sweep.ts');
  assert.match(sweep, /recurrence_reminder_derived/);
  assert.match(sweep, /hasRecurrenceRule/);
  const expiry = read('packages/core/src/expiry-policy.ts');
  assert.match(expiry, /hasRecurrenceRule\(obj\.payload\)/);
});

test('item 92：内置节假日数据带出处/许可说明 + 覆盖年份提示', () => {
  const readme = read('packages/core/src/data/README.md');
  assert.match(readme, /chinese-days/);
  assert.match(readme, /MIT/);
  const cal = read('packages/core/src/holiday-calendar.ts');
  assert.match(cal, /isHolidayDataCovered/);
  const prompt = read('server/ai/prompt.ts');
  assert.match(prompt, /^18\. 循环与长期提醒/m);
});
