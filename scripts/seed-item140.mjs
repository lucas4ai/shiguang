/**
 * Item 140 右侧栏统一实测种子（只写入隔离的 SHIGUANG_DATA_DIR 数据副本）。
 *
 * 在 `scripts/seed-item112.mjs`（待办/日程/账单/联系人/自定义书单/任务/灵感/媒体）之后运行，
 * 补齐第 9 类「笔记」抽屉路径（笔记整页路由，抽屉形态由「日历右栏二级详情」进入）：
 * 笔记带 reminder_at = 今天 12:00（本地时区），因此在日历今天格子内出现条目，
 * 点击该条目 → 右栏二级详情 → ObjectWorkspace 抽屉态（DetailPanelFieldSection）。
 *
 * 用法：`node scripts/seed-item140.mjs --base-url http://127.0.0.1:<port>`
 */
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] ?? fallback : fallback;
};
const baseUrl = arg('--base-url', 'http://127.0.0.1:3297').replace(/\/$/, '');
const headers = { 'Content-Type': 'application/json', Origin: baseUrl };

const URN = (k) => `urn:shiguang:object:${k}:1`;

export function todayNoonIso(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
  return d.toISOString();
}

export function todayKey(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const NOTE_TITLE = '阶段 4 右侧栏巡检笔记';
const reminderIso = todayNoonIso();

function seedObjects() {
  return [
    {
      object_id: 'i140_note_drawer',
      spec_urn: URN('note'),
      schema_version: '1.0.0',
      raw_entry_ids: [],
      tags: ['巡检', '阶段4'],
      privacy: { local_only: false, allow_vector: true },
      payload: {
        title: NOTE_TITLE,
        status: 'draft',
        category: '设计',
        summary: '右侧栏统一：字段行 label 76 / 行 32 / 两列 520 / 字段拖拽持久化。',
        content:
          '# 阶段 4 右侧栏巡检\n\n- 字段行：label 左置 76、行 min-h 32、hover 62%\n- 两列：面板 ≥520 才并排，长字段整行跨越\n- 拖拽：手柄 14 · 落位线 2px · 键 shiguang_field_order_v1\n',
        aliases: ['右侧栏巡检'],
        key_points: ['label 76 / 行 32', '两列 520', '字段拖拽持久化'],
        reminder_at: reminderIso,
        media_refs: [],
        pinned_at: null,
        cover_ref: null,
        render_mode: 'markdown',
        reviewed_at: null,
      },
      field_locks: {},
      version_hlc: '2000000090000-00001-item140',
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
    },
  ];
}

async function post(path, body) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path} ${res.status} ${await res.text()}`);
}

async function main() {
  const existing = await (await fetch(`${baseUrl}/api/repo/objects`)).json();
  const existingIds = new Set(existing.map((o) => o.object_id));
  let created = 0;
  let skipped = 0;
  for (const obj of seedObjects()) {
    if (existingIds.has(obj.object_id)) {
      skipped += 1;
      continue;
    }
    await post('/api/repo/objects', obj);
    created += 1;
  }
  console.log(
    `[item140-seed] objects created=${created} skipped=${skipped}; noteTitle=${NOTE_TITLE}; todayKey=${todayKey()}; reminderAt=${reminderIso}`
  );
}

const isDirectRun = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('seed-item140.mjs');
if (isDirectRun) {
  await main();
}
