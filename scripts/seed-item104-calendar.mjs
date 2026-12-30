/**
 * Item 104 日历验收演示数据（仅写入隔离的 `SHIGUANG_DATA_DIR` 数据副本，绝不触碰主数据）。
 *
 * 用法：先启动隔离服务（例：PORT=3241 SHIGUANG_DATA_DIR=/tmp/shiguang-item104-data node server.js），
 * 然后 `node scripts/seed-item104-calendar.mjs --base-url http://127.0.0.1:3241`。
 *
 * 种子内容（2026-12）：
 * - 12-28：9 个对象类型同时落格（待办 3 条 + 日程/任务/笔记/灵感/剪贴/账单/联系人/视觉），
 *   用于验证类型图标聚合、数量、`+n` 溢出、悬浮预览与右侧侧边栏一/二级；
 * - 12-22 冬至日程、12-25 圣诞节提醒、01-01 元旦（跨月尾格）。
 */
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] ?? fallback : fallback;
};
const baseUrl = arg('--base-url', 'http://127.0.0.1:3241').replace(/\/$/, '');
const headers = { 'Content-Type': 'application/json', Origin: baseUrl };

const URN = (k) => `urn:shiguang:object:${k}:1`;

function baseObject(id, specUrn, payload, versionSuffix = '1') {
  return {
    object_id: id,
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: `10000000${String(versionSuffix).padStart(5, '0')}-00001-item104`,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
  };
}

const seedObjects = [
  // 12-28 待办 3 条（同类型聚合显示数量 3）
  baseObject('item104_todo_1', URN('todo'), {
    title: '核对十二月同步协议快照',
    status: 'in_progress',
    priority: 'high',
    due_at: '2026-12-28T09:00:00+08:00',
    notes: '',
  }),
  baseObject('item104_todo_2', URN('todo'), {
    title: '续保车险并上传保单',
    status: 'open',
    priority: 'medium',
    due_at: '2026-12-28T10:30:00+08:00',
    notes: '',
  }),
  baseObject('item104_todo_3', URN('todo'), {
    title: '整理报销凭证与发票',
    status: 'open',
    priority: 'low',
    due_at: '2026-12-28T23:59:00+08:00',
    notes: '',
  }),
  // 12-28 日程（定时 + 全天）
  baseObject('item104_event_1', URN('event'), {
    title: '周四架构评审',
    start_at: '2026-12-28T14:00:00+08:00',
    end_at: '2026-12-28T15:00:00+08:00',
    all_day: false,
    status: 'scheduled',
    location: '会议室 A',
  }),
  // 12-28 任务（提醒落格）
  baseObject('item104_task_1', URN('task'), {
    title: '调研浏览器 OPFS SQLite FTS5 中文分词方案',
    status: 'awaiting_approval',
    permission_scope: 'local_read',
    reminder_at: '2026-12-28T10:00:00+08:00',
    content: '',
    summary: '',
  }),
  // 12-28 笔记（提醒落格）
  baseObject('item104_note_1', URN('note'), {
    title: '本地优先应用的 IndexedDB 数据建模实践',
    status: 'draft',
    reminder_at: '2026-12-28T11:00:00+08:00',
    content: '',
  }),
  // 12-28 灵感（提醒落格）
  baseObject('item104_idea_1', URN('idea'), {
    title: '多张白板照片按时间窗口自动聚合会议草稿',
    status: 'growing',
    reminder_at: '2026-12-28T12:00:00+08:00',
    content: '',
  }),
  // 12-28 剪藏（提醒落格）
  baseObject('item104_clip_1', URN('clip'), {
    title: 'SQLite FTS5 Extension 官方参考',
    reminder_at: '2026-12-28T13:00:00+08:00',
    content: '',
    source_url: 'https://www.sqlite.org/fts5.html',
  }),
  // 12-28 账单到期
  baseObject('item104_bill_1', URN('bill'), {
    title: '平安车险续费',
    amount: 1280,
    currency: 'CNY',
    billing_cycle: 'yearly',
    status: 'unpaid',
    due_at: '2026-12-28',
  }),
  // 12-28 联系人生日（每年重复）
  baseObject('item104_contact_1', URN('contact'), {
    title: '郭飞',
    status: 'active',
    birthday: '12-28',
  }),
  // 12-28 视觉（提醒落格）
  baseObject('item104_media_1', URN('media'), {
    title: '架构评审玻璃白板拓扑',
    media_kind: 'image',
    media_refs: [],
    reminder_at: '2026-12-28T15:30:00+08:00',
  }),
  // 其他日期：12-22 冬至、12-25 圣诞节、01-01 元旦（跨月尾格）
  baseObject('item104_event_2', URN('event'), {
    title: '冬至家庭聚餐',
    start_at: '2026-12-22T18:00:00+08:00',
    end_at: '2026-12-22T20:00:00+08:00',
    all_day: false,
    status: 'scheduled',
  }),
  baseObject('item104_todo_4', URN('todo'), {
    title: '圣诞礼物清单',
    status: 'open',
    due_at: '2026-12-25T18:00:00+08:00',
  }),
  baseObject('item104_todo_5', URN('todo'), {
    title: '元旦假期行程确认',
    status: 'open',
    due_at: '2027-01-01T09:00:00+08:00',
  }),
  // 今天（2026-12-30）：手机端「当日议程」默认列出当天条目
  baseObject('item104_todo_6', URN('todo'), {
    title: '日历视图验收清单复核',
    status: 'in_progress',
    priority: 'high',
    due_at: '2026-12-30T10:00:00+08:00',
  }),
  baseObject('item104_event_3', URN('event'), {
    title: '日历重做验收走查',
    start_at: '2026-12-30T15:00:00+08:00',
    end_at: '2026-12-30T16:00:00+08:00',
    all_day: false,
    status: 'scheduled',
  }),
  baseObject('item104_media_2', URN('media'), {
    title: '日历悬浮预览截图素材',
    media_kind: 'image',
    media_refs: [],
    reminder_at: '2026-12-30T09:30:00+08:00',
  }),
];

async function main() {
  const existing = await (await fetch(`${baseUrl}/api/repo/objects`)).json();
  const existingIds = new Set(existing.map((o) => o.object_id));
  let created = 0;
  let skipped = 0;
  for (const obj of seedObjects) {
    if (existingIds.has(obj.object_id)) {
      skipped += 1;
      continue;
    }
    const res = await fetch(`${baseUrl}/api/repo/objects`, {
      method: 'POST',
      headers,
      body: JSON.stringify(obj),
    });
    if (!res.ok) {
      console.error(`seed failed ${obj.object_id}: ${res.status} ${await res.text()}`);
      process.exitCode = 1;
      return;
    }
    created += 1;
  }
  console.log(`[item104-seed] created=${created} skipped=${skipped} total=${seedObjects.length}`);
}

await main();
