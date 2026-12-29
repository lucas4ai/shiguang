// 首页（capture 视图）真实内容播种：给验证实例造出「今天要处理的」+「刚刚替你处理好的」
// 两块事实，用于 R12 首页宽松度对比（拥挤度 / 首屏高度 / 宽度）测量。
//
// 用法：node docs/qa/scripts/seed-home-verify.mjs [baseUrl]
// 仅接受回环地址；幂等（同一 object_id 覆盖写）。
const BASE = process.argv[2] || process.env.QA_BASE_URL || 'http://127.0.0.1:3112';
const url = new URL(BASE);
if (!['127.0.0.1', 'localhost', '::1'].includes(url.hostname)) {
  throw new Error('仅允许对回环地址运行');
}

const now = new Date();
const iso = (d) => d.toISOString();
const plusHours = (h) => iso(new Date(now.getTime() + h * 3600_000));
const localDate = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayOffset = (n) => localDate(new Date(now.getTime() + n * 86400_000));

const U = 'urn:shiguang:object:';
const fx = (id, spec, tags, payload) => ({
  object_id: id,
  spec_urn: U + spec,
  schema_version: '1.0.0',
  raw_entry_ids: [`raw_${id}`],
  tags,
  privacy: { local_only: false, allow_vector: true },
  payload,
  field_locks: {},
  version_hlc: '0000000000001-00001-qa',
  created_at: iso(now),
  updated_at: iso(now),
});

const OBJECTS = [
  // 到点提醒（24h 内）—— 首页「今天要处理的」第 1 行
  fx('obj_home_todo_weekly', 'todo:1', ['工作', '周报'], {
    title: '提交本周产品周报与下周排期',
    status: 'open',
    priority: 'high',
    started_at: plusHours(-6),
    due_at: plusHours(5),
    reminder_at: plusHours(-0.5),
    notes: '补上体验走查结论与下周评审时间',
  }),
  // 逾期待办（补足第 2 行）
  fx('obj_home_todo_dentist', 'todo:1', ['生活'], {
    title: '预约牙医复查',
    status: 'open',
    priority: 'normal',
    started_at: plusHours(-48),
    due_at: dayOffset(-2) + 'T10:00:00+08:00',
    reminder_at: null,
    notes: '周一上午诊所',
  }),
  // 7 天内到期账单（补足第 3 行）
  fx('obj_home_bill_rent', 'bill:1', ['生活', '固定支出'], {
    title: '房租',
    amount: 3200,
    currency: 'CNY',
    billing_cycle: 'monthly',
    due_at: dayOffset(3),
    status: 'unpaid',
    category: '房租',
    account: '微信',
    auto_renew: false,
    reminder_at: null,
    notes: '',
  }),
  // 列表页/对象数用的常规内容（不影响首页 digest，只让数据体量真实）
  fx('obj_home_note_wal', 'note:1', ['技术'], {
    title: 'SQLite WAL 笔记',
    content: '# WAL\n\n- 读写可并发\n- checkpoint 自动触发',
    status: 'writing',
  }),
  fx('obj_home_idea_board', 'idea:1', ['产品'], {
    title: '多 Agent 协作看板',
    content: '把每个 agent 当作可预约的同事',
    status: 'spark',
  }),
];

const ACTIVITY = [
  {
    log_id: 'log_home_qa_sweep_1',
    kind: 'system',
    actor_kind: 'system',
    scope: 'daily_sweep',
    text: '今日已推进 2 项：1 条待办到期提醒、1 条账单到期提示。',
    object_ids: ['obj_home_todo_dentist'],
    created_at: plusHours(-1),
  },
  {
    log_id: 'log_home_qa_due_1',
    kind: 'system',
    actor_kind: 'system',
    scope: 'due_reminder',
    text: '提醒：提交本周产品周报与下周排期 今天 13:00 到期',
    object_ids: ['obj_home_todo_weekly'],
    created_at: plusHours(-0.5),
  },
];

const post = async (path, body) => {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path} → ${res.status} ${await res.text()}`);
  return res.json();
};

for (const obj of OBJECTS) await post('/api/repo/objects', obj);
for (const log of ACTIVITY) await post('/api/repo/activity-logs', log);
// 重建派生索引（search_docs/inverted_index），保证检索与对象页一致。
await post('/api/repo/search-docs/rebuild', {});
const health = await (await fetch(BASE + '/api/repo/health')).json();
console.log(`seeded ${OBJECTS.length} objects / ${ACTIVITY.length} logs →`, JSON.stringify(health.collections?.objects));
