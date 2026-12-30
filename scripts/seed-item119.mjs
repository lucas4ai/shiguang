/**
 * Item 119 验收种子（只写入隔离的 SHIGUANG_DATA_DIR 数据副本）。
 *
 * 用法：先启动隔离服务（例：PORT=3279 NODE_ENV=production SHIGUANG_DATA_DIR=<temp> node server.js），
 * 然后 `node scripts/seed-item119.mjs --base-url http://127.0.0.1:3279`。
 *
 * 覆盖：带截止 / 子任务计数 / 循环规则 / 标签的待办（表格 §4.2 各列口径），
 * 供实测表头高 38 / 左右 13 / 行高 46 / 日期计数循环 12px / tag 11px 胶囊。
 */
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] ?? fallback : fallback;
};
const baseUrl = arg('--base-url', 'http://127.0.0.1:3279').replace(/\/$/, '');
const headers = { 'Content-Type': 'application/json', Origin: baseUrl };

const todoObject = {
  object_id: 'i119_todo_table_spec',
  spec_urn: 'urn:shiguang:object:todo:1',
  schema_version: '1.2.1',
  raw_entry_ids: [],
  tags: ['规范样张', '表格口径'],
  privacy: { local_only: false, allow_vector: true },
  payload: {
    title: '表格规范样张（表头 38 / 左右 13 / 行高 46）',
    status: 'open',
    priority: 'high',
    due_at: '2026-12-31T18:00:00.000Z',
    notes: '用于实测设计规范 §4 表格尺寸与字号档。',
    subtasks: [
      { id: 'sub_1', text: '表头 12/600/1.4 高 38 左右 13', done: true },
      { id: 'sub_2', text: '行高 42–48', done: false },
      { id: 'sub_3', text: '日期 / 计数 / 重复规则 12px', done: false },
    ],
    recurrence: '每周一',
  },
  field_locks: {},
  version_hlc: '2000000020000-00001-item119',
  created_at: '2026-12-31T00:00:00.000Z',
  updated_at: '2026-12-31T00:00:00.000Z',
};

async function post(path, body) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path} ${res.status} ${await res.text()}`);
}

const existing = await (await fetch(`${baseUrl}/api/repo/objects`)).json();
if (existing.some((o) => o.object_id === todoObject.object_id)) {
  console.log('[item119-seed] todo already exists, skipping');
} else {
  await post('/api/repo/objects', todoObject);
  console.log('[item119-seed] created todo table-spec sample i119_todo_table_spec');
}
