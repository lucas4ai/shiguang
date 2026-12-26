// D-1 / D-3 复跑：转类型两段式（A-*-5 第一段）+ 事件局部更新（A-event-2）
// 复用 QA harness 同款形状：buildScopeHint + /api/ai/triage + 断言。
import { createRequire } from 'node:module';
const require = createRequire('E:/Project/ORCA/workspace/shiguang/geoduck/package.json');
const { buildScopeHint } = require('E:/Project/ORCA/workspace/shiguang/geoduck/src/components/shared/scopeActions.ts');
const { SPEC_URNS } = require('E:/Project/ORCA/workspace/shiguang/geoduck/packages/core/src/index.ts');

const BASE = 'http://127.0.0.1:3300';
const tzOffset = -new Date().getTimezoneOffset();
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function jpost(path, body) {
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}
async function jget(path) { const res = await fetch(`${BASE}${path}`); return { status: res.status, json: await res.json().catch(() => null) }; }

async function triage(text, { scope, target } = {}) {
  const hint = buildScopeHint(scope ?? { kind: 'home' }, [], target ?? null);
  const requestText = hint ? `${text}\n\n${hint}` : text;
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await sleep(2000 * attempt);
    last = await jpost('/api/ai/triage', { text: requestText, modality: 'text', tz_offset_minutes: tzOffset, time_zone: timeZone });
    if (last.status === 200 && !last.json?.error) return { ...last, requestText };
    if (last.status < 500 && last.status !== 429) break;
  }
  return last;
}

const results = [];
function push(id, ok, note) { results.push({ id, verdict: ok ? 'PASS' : 'FAIL', note }); console.log(ok ? 'PASS' : 'FAIL', id, '|', note); }

async function putObject(specUrn, payload, tags) {
  const now = new Date().toISOString();
  const obj = {
    object_id: `obj_d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: tags ?? [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: `${Date.now()}-00001-rerun`,
    created_at: now,
    updated_at: now,
  };
  const r = await jpost('/api/repo/objects', obj);
  if (r.status !== 200) throw new Error(`putObject ${specUrn} HTTP ${r.status}: ${r.text.slice(0, 200)}`);
  return obj;
}
async function listObjects() {
  const r = await jget(`/api/repo/objects?include_deleted=1`);
  return Array.isArray(r.json) ? r.json : [];
}

// ---------- D-1: 转类型两段式（todo→note, bill→todo, event→todo 采样） ----------
const convertCases = [
  { key: 'todo', urn: SPEC_URNS.TODO, label: '待办', convertTo: '笔记', payload: { title: '交周报', status: 'open', priority: 'normal', started_at: '2026-12-27T00:30:29+08:00', due_at: '2026-12-28T15:00:00+08:00', reminder_at: '2026-12-28T15:00:00+08:00', completed_at: null, cancelled_at: null, recurrence: null, location: null, subtasks: [], notes: '' } },
  { key: 'bill', urn: SPEC_URNS.BILL, label: '账单', convertTo: '待办', payload: { title: '会员续费', amount: 25, currency: 'CNY', billing_cycle: 'monthly', due_at: '2027-01-15', status: 'unpaid', category: '订阅', account: 'qa@example.com', auto_renew: true, reminder_at: '2027-01-15T09:00:00+08:00', notes: '' } },
  { key: 'event', urn: SPEC_URNS.EVENT, label: '日程', convertTo: '待办', payload: { title: '项目评审会', start_at: '2027-01-01T10:00:00+08:00', content: '', status: 'scheduled', priority: 'normal', end_at: null, all_day: false, location: null, reminder_at: null, recurrence: null, captured_at: '2026-12-27T00:30:42+08:00', reviewed_at: null, key_points: [], media_refs: [] } },
];

for (const c of convertCases) {
  const target = await putObject(c.urn, c.payload, ['复跑']);
  const before = new Set((await listObjects()).map(o => o.object_id));
  const t = await triage(`把这条${c.label}转成${c.convertTo}`, { scope: { kind: 'object', objectId: target.object_id, specUrn: target.spec_urn }, target });
  if (t.status !== 200) { push(`D1-${c.key}`, false, `AI HTTP ${t.status}`); continue; }
  const items = t.json.items ?? [];
  const answerText = typeof t.json.answer === 'string' ? t.json.answer : String(t.json.answer?.text ?? '');
  const problems = [];
  if (items.length > 0) problems.push(`AI 返回 ${items.length} 条 items（应为空）`);
  if (!/转成|转为/.test(answerText)) problems.push(`answer 无规范句式：${answerText.slice(0, 80)}`);
  if (/已转|已完成|已合并/.test(answerText)) problems.push(`answer 声称已执行：${answerText.slice(0, 80)}`);
  const after = await listObjects();
  const smuggled = after.filter(o => !before.has(o.object_id) && !o.deleted_at);
  if (smuggled.length > 0) problems.push(`AI 阶段偷建对象：${smuggled.map(o => o.spec_urn).join(',')}`);
  push(`D1-${c.key}`, problems.length === 0, problems.length ? problems.join('；') : `items=0 answer=「${answerText.slice(0, 60)}」无新建对象`);
}

// ---------- D-3: 事件局部更新「把这个日程改到下午4点」 ----------
{
  const target = await putObject(SPEC_URNS.EVENT, convertCases[2].payload, ['复跑']);
  const t = await triage('把这个日程改到下午4点', { scope: { kind: 'object', objectId: target.object_id, specUrn: target.spec_urn }, target });
  if (t.status !== 200) { push('D3-event-2', false, `AI HTTP ${t.status}`); }
  else {
    const items = t.json.items ?? [];
    const evItem = items.find(i => i.spec_urn === SPEC_URNS.EVENT);
    const startAt = evItem?.payload?.start_at;
    const problems = [];
    if (!evItem) problems.push(`无 event items（${JSON.stringify(items).slice(0, 120)}）`);
    else if (!startAt) problems.push('start_at 缺失');
    else if (!/T16:00:00/.test(startAt)) problems.push(`start_at=${startAt} 小时非 16`);
    else if (!startAt.startsWith('2027-01-01')) problems.push(`start_at=${startAt} 日期被改动`);
    push('D3-event-2', problems.length === 0, problems.length ? problems.join('；') : `start_at=${startAt}（16:00 ✓，日期保留 ✓）`);
  }
}

// ---------- D-3 阴性：明确钟点不误改 / 字段编辑不动其他字段 ----------
{
  const target = await putObject(SPEC_URNS.EVENT, { ...convertCases[2].payload, start_at: '2027-01-01T09:30:00+08:00' }, ['复跑']);
  const t = await triage('把日程标题改成「架构评审会」', { scope: { kind: 'object', objectId: target.object_id, specUrn: target.spec_urn }, target });
  if (t.status !== 200) push('D3-negative', false, `AI HTTP ${t.status}`);
  else {
    const items = t.json.items ?? [];
    const evItem = items.find(i => i.spec_urn === SPEC_URNS.EVENT);
    const problems = [];
    if (evItem?.payload?.start_at !== undefined) problems.push(`未提及时间被改动：${evItem.payload.start_at}`);
    if (evItem?.payload?.title !== '架构评审会') problems.push(`title 未更新：${JSON.stringify(evItem?.payload ?? items).slice(0, 100)}`);
    push('D3-negative', problems.length === 0, problems.length ? problems.join('；') : '仅 title 变更，start_at 未动 ✓');
  }
}

console.log('\nD1/D3 rerun summary:', JSON.stringify(results, null, 1));
