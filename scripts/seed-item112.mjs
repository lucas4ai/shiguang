/**
 * Item 112 侧边栏一致性验收种子（只写入隔离的 SHIGUANG_DATA_DIR 数据副本）。
 *
 * 用法：先启动隔离服务（例：PORT=3297 NODE_ENV=production SHIGUANG_DATA_DIR=<temp> node server.js），
 * 然后 `node scripts/seed-item112.mjs --base-url http://127.0.0.1:3297`。
 *
 * 覆盖：8 类对象侧边栏（待办/日程/账单/联系人/自定义书单/任务/灵感/媒体）、
 * 待办超长标题（≥40 字）+ 长描述、待办带 raw_entry_ids（AI 整理可点）与无 raw（禁用）、
 * 事件字段序（提醒 → 描述/议程 → 采集/回看）、联系人头像 xs 字号、元数据/历史 lww 映射。
 */
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] ?? fallback : fallback;
};
const baseUrl = arg('--base-url', 'http://127.0.0.1:3297').replace(/\/$/, '');
const headers = { 'Content-Type': 'application/json', Origin: baseUrl };

const URN = (k) => `urn:shiguang:object:${k}:1`;
const CUSTOM_URN = 'urn:shiguang:object:custom:booklist:1';

const LONG_TITLE =
  '超长标题测试：把侧边栏字段顺序、参与者选择器一行展示、描述定高滚动与三图标一致性逐项复核并记录证据';

function baseObject(id, specUrn, payload, extra = {}) {
  return {
    object_id: id,
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: `20000000${String(id.length).padStart(5, '0')}-00001-item112`,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    ...extra,
  };
}

const customSpec = {
  spec_urn: CUSTOM_URN,
  schema_version: '1.0.0',
  title: '书单',
  description: '用户自定义对象：书单',
  payload_schema: {
    type: 'object',
    required: ['title'],
    properties: {
      title: { type: 'string', title: '标题' },
      author: { type: 'string', title: '作者' },
      rating: { type: 'number', format: 'money', minimum: 0, title: '评分' },
    },
    additionalProperties: true,
  },
  actions: [{ name: 'edit', label: '编辑字段', mode: 'sync', permission: 'local_write' }],
  search_index: { title_field: 'title', body_fields: ['author'], facet_fields: ['rating'] },
  merge_rules: { title: 'lww', author: 'lww', rating: 'lww' },
};

const seedObjects = [
  // 待办：超长标题 + 长描述（无 raw → AI 整理禁用置灰）
  baseObject('i112_todo_long', URN('todo'), {
    title: LONG_TITLE,
    status: 'open',
    priority: 'high',
    due_at: '2026-12-30T18:00:00+08:00',
    reminder_at: '2026-12-30T09:00:00+08:00',
    notes:
      '第一行：复核侧边栏三图标在八类对象上的形态一致性。\n第二行：长标题在 480px 抽屉与 390px 手机 Sheet 中可读，不硬裁。\n第三行：手机描述文本域保持 16/24 行高与 88px 定高内部滚动。\n第四行：事件字段顺序中描述/议程排在提醒之后、采集/回看之前。',
    subtasks: [],
  }),
  // 待办：带 raw_entry_ids → AI 整理可点
  baseObject(
    'i112_todo_raw',
    URN('todo'),
    {
      title: '待办带原始输入（AI 整理可点验证）',
      status: 'open',
      priority: 'medium',
      due_at: '2026-12-31T18:00:00+08:00',
      notes: '该条带 raw_entry_ids，AI 整理按钮应为可点态。',
      subtasks: [],
    },
    { raw_entry_ids: ['i112_raw_missing'] }
  ),
  // 日程：字段序验证（描述/议程在提醒之后、采集/回看之前）
  baseObject('i112_event', URN('event'), {
    title: '和贝塔季度复盘',
    content: '议程：1) 季度目标复盘；2) 下季度重点对齐；3) 风险与依赖梳理。',
    status: 'scheduled',
    priority: 'medium',
    start_at: '2026-12-28T14:00:00+08:00',
    end_at: '2026-12-28T16:00:00+08:00',
    all_day: false,
    location: '会议室 A',
    reminder_at: '2026-12-28T13:30:00+08:00',
    recurrence: null,
    captured_at: '2026-12-20T08:00:00+08:00',
    reviewed_at: null,
    key_points: ['对齐季度重点'],
    media_refs: [],
  }),
  // 账单
  baseObject('i112_bill', URN('bill'), {
    title: '十二月房租',
    amount: 4200,
    currency: 'CNY',
    billing_cycle: 'monthly',
    status: 'unpaid',
    due_at: '2026-12-31',
    category: '居住',
    account: '招商银行',
    auto_renew: false,
    reminder_at: '2026-12-30T09:00:00+08:00',
    notes: '每月 30 日提醒。',
  }),
  // 联系人
  baseObject('i112_contact', URN('contact'), {
    title: '欧阳娜娜',
    summary: '合作伙伴',
    content: '华东区域协同创新中心数字业务部',
    status: 'active',
    category: '合作伙伴',
    organization: '华东区域协同创新中心数字业务部',
    phone: '13800001111',
    email: 'nana@example.com',
    birthday: '12-28',
    anniversaries: [],
    reminder_at: null,
    media_refs: [],
    key_points: [],
  }),
  // 自定义对象（书单）
  baseObject('i112_custom', CUSTOM_URN, {
    title: '设计心理学',
    author: '唐·诺曼',
    rating: 9.2,
  }),
  // 任务
  baseObject('i112_task', URN('task'), {
    title: '复核侧边栏三图标在任务详情上的形态',
    content: '验证任务详情不再使用 ⋯ 单菜单，而是固定元数据 / AI 整理 / 删除三图标。',
    status: 'queued',
    permission_scope: 'local_read',
    summary: '任务侧栏一致性复核',
    artifacts: [],
    logs: [],
  }),
  // 灵感
  baseObject('i112_idea', URN('idea'), {
    title: '把侧边栏三图标抽成共享原语',
    content: '所有对象详情复用 DetailPanelActions，缺 raw 时禁用置灰并解释原因。',
    trigger_context: 'R29 gap audit P0-1',
    status: 'spark',
    next_question: '媒体详情是否也需要一致的删除确认？',
  }),
  // 媒体
  baseObject('i112_media', URN('media'), {
    title: '架构评审玻璃白板拓扑',
    media_kind: 'image',
    media_refs: [],
    reminder_at: '2026-12-28T15:30:00+08:00',
  }),
];

const seedOps = [
  {
    op_id: 'i112_op_lww',
    object_id: 'i112_todo_long',
    spec_urn: URN('todo'),
    hlc: '2000000010000-00001-item112',
    device_id: 'item112-dev',
    app_id: 'web',
    actor_kind: 'human',
    op_type: 'set_field',
    path: 'payload.title',
    merge_hint: 'lww',
    value_json: JSON.stringify(LONG_TITLE),
    created_at: '2026-12-29T10:00:00.000Z',
  },
  {
    op_id: 'i112_op_crdt',
    object_id: 'i112_todo_long',
    spec_urn: URN('todo'),
    hlc: '2000000010001-00001-item112',
    device_id: 'item112-dev',
    app_id: 'web',
    actor_kind: 'human',
    op_type: 'set_field',
    path: 'payload.notes',
    merge_hint: 'crdt',
    value_json: JSON.stringify('合并备注示例'),
    created_at: '2026-12-29T10:05:00.000Z',
  },
  {
    op_id: 'i112_op_append',
    object_id: 'i112_event',
    spec_urn: URN('event'),
    hlc: '2000000010002-00001-item112',
    device_id: 'item112-dev',
    app_id: 'web',
    actor_kind: 'ai',
    op_type: 'set_field',
    path: 'payload.key_points',
    merge_hint: 'append',
    value_json: JSON.stringify(['对齐季度重点']),
    created_at: '2026-12-29T10:10:00.000Z',
  },
];

async function post(path, body) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path} ${res.status} ${await res.text()}`);
}

async function main() {
  const specs = await (await fetch(`${baseUrl}/api/repo/custom-specs`)).json();
  if (!specs.some((s) => s.spec_urn === CUSTOM_URN)) {
    await post('/api/repo/custom-specs', customSpec);
  }

  const existing = await (await fetch(`${baseUrl}/api/repo/objects`)).json();
  const existingIds = new Set(existing.map((o) => o.object_id));
  let created = 0;
  let skipped = 0;
  for (const obj of seedObjects) {
    if (existingIds.has(obj.object_id)) {
      skipped += 1;
      continue;
    }
    await post('/api/repo/objects', obj);
    created += 1;
  }

  const existingOps = await (await fetch(`${baseUrl}/api/repo/ops`)).json();
  const existingOpIds = new Set(existingOps.map((o) => o.op_id));
  let opsCreated = 0;
  for (const op of seedOps) {
    if (existingOpIds.has(op.op_id)) continue;
    await post('/api/repo/ops', op);
    opsCreated += 1;
  }

  console.log(
    `[item112-seed] objects created=${created} skipped=${skipped} total=${seedObjects.length}; ops created=${opsCreated}`
  );
  console.log(`[item112-seed] longTitle=${LONG_TITLE.length} chars: ${LONG_TITLE}`);
}

await main();
