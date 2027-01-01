/**
 * Item 147 验收基线种子（隔离实例专用）。
 *
 * 只通过 HTTP API 写入传入的 `baseUrl`（必须是脚本自己起的隔离实例；绝不触碰 3000 或
 * `~/.shiguang/data`）。覆盖 9 类内置对象 + 自定义对象（书单，含 text/number/money/bool/enum/
 * date/tags/非 string array/longtext 字段），并写入验收断言需要的可搜索值：
 *  - 任务：产物名「设计稿输出-终版」/ 日志「读取字段契约」/ permission_scope 'local_write'
 *  - 剪藏：key_points 10 条（第 2–10 条需可搜）
 *  - 视觉：payload.text 数组（需可搜）+ 跨两个月 captured_at
 *  - 账单：billing_cycle='monthly'（中文「每月」需可搜）
 *  - 自定义：数字/布尔/枚举/日期/非 string array
 */
import { SPEC_URNS, CUSTOM_SPEC_URN } from './contract.mjs';

function isoAt(daysFromToday, hour = 10, minute = 0) {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysFromToday, hour, minute, 0, 0);
  return d.toISOString();
}

function ymd(daysFromToday) {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysFromToday);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function obj(id, urn, payload, extra = {}) {
  return {
    object_id: id,
    spec_urn: urn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: extra.tags ?? [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: `40000000${String(id.length).padStart(5, '0')}-00001-acc147`,
    created_at: extra.created_at ?? '2026-12-01T02:00:00.000Z',
    updated_at: extra.updated_at ?? '2026-12-30T02:00:00.000Z',
    ...(extra.deleted_at ? { deleted_at: extra.deleted_at } : {}),
  };
}

export const PLAIN_CUSTOM_SPEC_URN = 'urn:shiguang:object:custom:plainlist:1';

const PLAIN_CUSTOM_SPEC = {
  spec_urn: PLAIN_CUSTOM_SPEC_URN,
  schema_version: '1.0.0',
  title: '纯文本清单',
  description: 'Item 147 验收：无状态/枚举字段的自定义对象（看板类型置灰）',
  payload_schema: {
    type: 'object',
    required: ['title'],
    properties: {
      title: { type: 'string', title: '标题' },
      note: { type: 'string', title: '说明' },
    },
    additionalProperties: true,
  },
  actions: [{ name: 'edit', label: '编辑字段', mode: 'sync', permission: 'local_write' }],
  search_index: { title_field: 'title', body_fields: ['note'], facet_fields: [] },
  merge_rules: { title: 'lww', note: 'lww' },
};

const CUSTOM_SPEC = {
  spec_urn: CUSTOM_SPEC_URN,
  schema_version: '1.0.0',
  title: '书单',
  description: 'Item 147 验收：自定义对象全字段类型',
  payload_schema: {
    type: 'object',
    required: ['title'],
    properties: {
      title: { type: 'string', title: '标题' },
      author: { type: 'string', title: '作者' },
      rating: { type: 'number', title: '评分' },
      price: { type: 'number', format: 'money', title: '价格' },
      read: { type: 'boolean', title: '已读' },
      genre: { type: 'string', title: '类型', enum: ['小说', '技术', '历史'] },
      published_at: { type: 'string', format: 'date', title: '出版日期' },
      tags: { type: 'array', items: { type: 'string' }, title: '标签' },
      numbers: { type: 'array', items: { type: 'number' }, title: '编号列表' },
      notes: { type: 'string', format: 'textarea', title: '读后感' },
    },
    additionalProperties: true,
  },
  actions: [{ name: 'edit', label: '编辑字段', mode: 'sync', permission: 'local_write' }],
  search_index: { title_field: 'title', body_fields: ['author', 'notes'], facet_fields: ['genre'] },
  merge_rules: {
    title: 'lww',
    author: 'lww',
    rating: 'lww',
    price: 'lww',
    read: 'lww',
    genre: 'lww',
    published_at: 'lww',
    tags: 'set_union',
    numbers: 'lww',
    notes: 'lww',
  },
};

const NOTE_MARKDOWN = [
  '# 验收排版样本',
  '',
  '正文段落 14/24：AI 与本地优先笔记的排版统一验证，包含行内 `code` 与公式 $E = mc^2$。',
  '',
  '## 二级标题',
  '',
  '- 列表项一：code 12/18',
  '- 列表项二：公式块 $$\\int_0^1 x^2 dx = \\frac{1}{3}$$',
  '',
  '```js',
  'const sum = (a, b) => a + b;',
  'console.log(sum(1, 2));',
  '```',
  '',
  '> 引用段落用于检查 Markdown 行高登记。',
  '',
  '| 列 | 值 |',
  '| --- | --- |',
  '| A | 1 |',
  '',
  '![示意图](https://example.invalid/demo.png)',
  '',
  '图注：图片说明 12/18。',
].join('\n');

const KEY_POINTS = [
  '第一条要点：剪藏摘录主句',
  '第二条要点：alpha-keypoint-02 可搜',
  '第三条要点：beta-keypoint-03 可搜',
  '第四条要点：gamma-keypoint-04 可搜',
  '第五条要点：delta-keypoint-05 可搜',
  '第六条要点：epsilon-keypoint-06 可搜',
  '第七条要点：zeta-keypoint-07 可搜',
  '第八条要点：eta-keypoint-08 可搜',
  '第九条要点：theta-keypoint-09 可搜',
  '第十条要点：iota-keypoint-10 可搜',
];

function seedObjects() {
  const list = [];
  // ── 待办（4 状态 / 逾期 / 临近 / 标签 / 子任务 / 循环 / notes） ────────────
  list.push(
    obj(
      'acc_todo_open',
      SPEC_URNS.todo,
      {
        title: '验收基线：整理默认视图集合',
        status: 'open',
        priority: 'high',
        due_at: isoAt(-2, 18, 0),
        tags: ['验收', 'viewset'],
        subtasks: [
          { id: 's1', text: '核对标签列', done: true },
          { id: 's2', text: '核对勾选', done: false },
        ],
        recurrence_rule: { freq: 'weekly', interval: 1, start_at: isoAt(-10, 9, 0) },
        notes: '待办备注：逾期红 + 标签默认可见。',
      },
      { tags: ['验收', 'viewset'] }
    ),
    obj(
      'acc_todo_progress',
      SPEC_URNS.todo,
      {
        title: '验收基线：分组与折叠',
        status: 'in_progress',
        priority: 'medium',
        due_at: isoAt(1, 18, 0),
        tags: ['验收', 'group'],
        subtasks: [{ id: 's1', text: '分组头', done: false }],
        notes: '进行中待办。',
      },
      { tags: ['验收', 'group'] }
    ),
    obj(
      'acc_todo_done',
      SPEC_URNS.todo,
      {
        title: '验收基线：已完成待办（删除线）',
        status: 'done',
        priority: 'low',
        due_at: isoAt(-5, 10, 0),
        tags: ['验收', 'done'],
        subtasks: [],
      },
      { tags: ['验收', 'done'] }
    ),
    obj(
      'acc_todo_open2',
      SPEC_URNS.todo,
      {
        title: '验收基线：第二个未开始待办',
        status: 'open',
        priority: 'low',
        due_at: isoAt(6, 9, 0),
        tags: ['验收', 'open'],
        subtasks: [],
      },
      { tags: ['验收', 'open'] }
    ),
    obj(
      'acc_todo_cancelled',
      SPEC_URNS.todo,
      {
        title: '验收基线：已取消待办',
        status: 'cancelled',
        priority: 'medium',
        due_at: isoAt(-7, 9, 0),
        tags: ['验收', 'cancelled'],
        subtasks: [],
      },
      { tags: ['验收', 'cancelled'] }
    )
  );

  // ── 任务（产物名 / 日志 / 权限 可搜；done 弱化） ──────────────────────────
  list.push(
    obj(
      'acc_task_done',
      SPEC_URNS.task,
      {
        title: '产物与日志检索测试',
        status: 'completed',
        permission_scope: 'local_write',
        artifacts: [{ name: '设计稿输出-终版', kind: 'file' }],
        logs: ['读取字段契约', '校验产物列表'],
        content: '产物名和日志行都要能被页内搜索命中。',
        summary: '任务摘要',
      },
      { tags: ['验收'] }
    ),
    obj(
      'acc_task_open',
      SPEC_URNS.task,
      {
        title: '等待授权的本地任务',
        status: 'awaiting_approval',
        permission_scope: 'net_read',
        artifacts: [],
        logs: ['排队中'],
        content: '权限 net_read 需要可搜。',
        summary: '待授权',
      },
      { tags: ['验收'] }
    ),
    obj(
      'acc_task_running',
      SPEC_URNS.task,
      {
        title: '失败的任务（恢复态）',
        status: 'failed',
        permission_scope: 'local_read',
        artifacts: [{ name: '中间产物', kind: 'data' }],
        logs: ['开始执行'],
        content: '运行中。',
      },
      { tags: ['验收'] }
    )
  );

  // ── 灵感（Pin / 触发场景） ───────────────────────────────────────────────
  list.push(
    obj(
      'acc_idea_pinned',
      SPEC_URNS.idea,
      {
        title: '置顶灵感：数据视图的默认收敛',
        status: 'growing',
        content: '默认视图只给最少集合，其余靠 + 新增视图。',
        trigger_context: '来自 owner 五次反馈',
        next_question: '图谱是否占默认标签？',
        pinned_at: '2026-12-29T08:00:00.000Z',
      },
      { tags: ['验收', '灵感'] }
    ),
    obj(
      'acc_idea_seed',
      SPEC_URNS.idea,
      {
        title: '种子灵感：搜索扩展出口',
        status: 'spark',
        content: 'searchText 统一覆盖全部字段展示文本。',
        trigger_context: '审计 §2.2',
      },
      { tags: ['验收'] }
    ),
    obj(
      'acc_idea_ready',
      SPEC_URNS.idea,
      {
        title: '可立项灵感：只读分组',
        status: 'ready',
        content: '分组能力不等于可写能力。',
        trigger_context: '审计 §3',
      },
      { tags: ['验收'] }
    )
  );

  // ── 笔记（list+gallery 默认 / 封面 / Pin / 字数 / Markdown 排版） ──────────
  list.push(
    obj(
      'acc_note_pinned',
      SPEC_URNS.note,
      {
        title: '验收排版样本笔记',
        status: 'published',
        category: '设计',
        summary: 'Markdown 标题 / 代码 / katex / 表格排版样本。',
        content: NOTE_MARKDOWN,
        word_count: 1680,
        pinned_at: '2026-12-29T08:00:00.000Z',
        aliases: ['排版样本', 'typography-sample'],
        key_points: ['code 12/18', 'katex 绝对档'],
        media_refs: [],
        cover_ref: null,
        render_mode: 'markdown',
        reviewed_at: null,
        reminder_at: null,
        reading_minutes: 4,
        last_edited_at: '2026-12-30T02:00:00.000Z',
      },
      { tags: ['验收', '排版'], updated_at: '2026-12-30T02:00:00.000Z' }
    ),
    obj(
      'acc_note_draft',
      SPEC_URNS.note,
      {
        title: '验收草稿笔记',
        status: 'draft',
        category: '技术',
        summary: '默认视图 list + gallery 的列表项。',
        content: '# 草稿\n\n列表视图行高 40/56。',
        word_count: 320,
        aliases: [],
      },
      { tags: ['验收'] }
    ),
    obj(
      'acc_note_published',
      SPEC_URNS.note,
      {
        title: '验收已发布笔记',
        status: 'published',
        category: '设计',
        summary: '画廊卡片标题 14/500。',
        content: '# 已发布\n\n画廊卡片摘要两行截断。',
        word_count: 940,
      },
      { tags: ['验收'] }
    )
  );

  // ── 视觉（两月 captured_at / payload.text / 回看 / 类型） ─────────────────
  list.push(
    obj(
      'acc_media_nov',
      SPEC_URNS.media,
      {
        title: '十一月白板照片',
        media_kind: 'whiteboard',
        caption: '白板上的分组草图',
        ocr_text: 'OCR：只读对象也能分组',
        captured_at: '2026-11-18T09:30:00.000Z',
        location: '会议室 A',
        duration_s: 12,
        text: ['payload-text-needle', '白板文字'],
        reviewed_at: null,
      },
      { tags: ['验收', '视觉'] }
    ),
    obj(
      'acc_media_dec_photo',
      SPEC_URNS.media,
      {
        title: '十二月票据照片',
        media_kind: 'receipt',
        caption: '差旅票据',
        ocr_text: 'OCR：金额 4200',
        captured_at: '2026-12-20T09:30:00.000Z',
        text: ['发票编号 20261220'],
        reviewed_at: '2026-12-21T08:00:00.000Z',
      },
      { tags: ['验收', '视觉'] }
    ),
    obj(
      'acc_media_dec_video',
      SPEC_URNS.media,
      {
        title: '十二月录屏视频',
        media_kind: 'video',
        caption: '视图切换录屏',
        captured_at: '2026-12-28T14:00:00.000Z',
        duration_s: 95,
      },
      { tags: ['验收'] }
    )
  );

  // ── 账单（4 状态 / 周期 / 扣款日 / 删除线 / 强调） ─────────────────────────
  list.push(
    obj(
      'acc_bill_unpaid',
      SPEC_URNS.bill,
      {
        title: '云服务器月费',
        status: 'unpaid',
        amount: 1280,
        currency: 'CNY',
        billing_cycle: 'monthly',
        category: '订阅',
        account: '招商银行',
        due_at: ymd(2),
        auto_renew: true,
        reminder_at: isoAt(1, 9, 0),
        notes: '每月自动扣款',
      },
      { tags: ['验收', '账单'] }
    ),
    obj(
      'acc_bill_overdue',
      SPEC_URNS.bill,
      {
        title: '域名年费',
        status: 'unpaid',
        amount: 89,
        currency: 'CNY',
        billing_cycle: 'yearly',
        category: '订阅',
        account: '支付宝',
        due_at: ymd(-3),
        auto_renew: false,
      },
      { tags: ['验收', '账单'] }
    ),
    obj(
      'acc_bill_paid',
      SPEC_URNS.bill,
      {
        title: '设计工具订阅',
        status: 'paid',
        amount: 320,
        currency: 'CNY',
        billing_cycle: 'monthly',
        category: '工具',
        account: '招商银行',
        due_at: ymd(-10),
        paid_at: isoAt(-10, 9, 0),
      },
      { tags: ['验收', '账单'] }
    ),
    obj(
      'acc_bill_cancelled',
      SPEC_URNS.bill,
      {
        title: '已取消的会员',
        status: 'cancelled',
        amount: 198,
        currency: 'CNY',
        billing_cycle: 'quarterly',
        category: '订阅',
        account: '支付宝',
        due_at: ymd(-20),
      },
      { tags: ['验收', '账单'] }
    )
  );

  // ── 日程（今天 / 即将 / 已过 时间桶 / 优先级 / 全天 / 提醒） ───────────────
  list.push(
    obj(
      'acc_event_today',
      SPEC_URNS.event,
      {
        title: '今天的设计评审',
        status: 'scheduled',
        start_at: isoAt(0, 12, 0),
        end_at: isoAt(0, 13, 30),
        all_day: false,
        priority: 'high',
        location: '会议室 A',
        attendees: ['acc_contact_active'],
        recurrence: 'weekly',
        notes: '日程备注：时间桶分组今天。',
        content: '评审 DataView 对齐。',
        reminder_at: isoAt(0, 11, 30),
      },
      { tags: ['验收', '日程'] }
    ),
    obj(
      'acc_event_upcoming',
      SPEC_URNS.event,
      {
        title: '下周的发布窗口',
        status: 'scheduled',
        start_at: isoAt(5, 9, 0),
        end_at: isoAt(5, 11, 0),
        all_day: false,
        priority: 'medium',
        location: '线上',
        recurrence: 'monthly',
      },
      { tags: ['验收', '日程'] }
    ),
    obj(
      'acc_event_past',
      SPEC_URNS.event,
      {
        title: '上周的全天工作坊',
        status: 'done',
        start_at: isoAt(-7, 0, 0),
        end_at: isoAt(-6, 0, 0),
        all_day: true,
        priority: 'low',
        location: '工作坊空间',
      },
      { tags: ['验收'] }
    )
  );

  // ── 联系人（头像/「我」/归档徽标/生日提示/分类分组字段） ──────────────────
  list.push(
    obj(
      'acc_contact_active',
      SPEC_URNS.contact,
      {
        title: '张三',
        status: 'active',
        category: '同事',
        phone: '13800000001',
        email: 'zhangsan@example.com',
        organization: '拾光实验室',
        location: '上海',
        birthday: ymd(2),
        avatar_ref: 'acc_contact_active',
        is_self: false,
        nicknames: ['三哥'],
        summary: '产品设计负责人',
        content: '长期合作的设计伙伴。',
      },
      { tags: ['验收', '同事'] }
    ),
    obj(
      'acc_contact_self',
      SPEC_URNS.contact,
      {
        title: '李四',
        status: 'active',
        category: '朋友',
        birthday: ymd(20),
        is_self: true,
        phone: '13800000002',
        organization: '个人',
      },
      { tags: ['验收', '我'] }
    ),
    obj(
      'acc_contact_archived',
      SPEC_URNS.contact,
      {
        title: '王五（已归档）',
        status: 'archived',
        category: '朋友',
        phone: '13800000003',
        organization: '旧团队',
      },
      { tags: ['验收', '归档'] }
    )
  );

  // ── 剪藏（key_points 10 条 / 回看 / 站点 / 收藏于 / 进度） ─────────────────
  list.push(
    obj(
      'acc_clip_unreviewed',
      SPEC_URNS.clip,
      {
        title: '剪藏：Notion 数据库表设计解析',
        reviewed_at: null,
        site_name: '少数派',
        excerpt: '正文摘录内容用于展示。',
        content: '离线快照正文。',
        key_points: KEY_POINTS,
        archive: 'archived',
        source_url: 'https://sspai.com/post/1234567890',
        captured_at: '2026-12-29T18:00:00.000Z',
        progress: 0.35,
      },
      { tags: ['验收', '剪藏'] }
    ),
    obj(
      'acc_clip_reviewed',
      SPEC_URNS.clip,
      {
        title: '剪藏：Linear 调色板与对齐矩阵',
        reviewed_at: '2026-12-30T01:00:00.000Z',
        site_name: 'Linear Blog',
        excerpt: '对齐矩阵说明：数值右对齐 tabular-nums。',
        content: '正文。',
        key_points: ['要点一', '要点二'],
        archive: 'link_only',
        source_url: 'https://linear.app/blog/alignment',
        captured_at: '2026-12-30T01:00:00.000Z',
        progress: 1,
      },
      { tags: ['验收'] }
    ),
    obj(
      'acc_clip_short',
      SPEC_URNS.clip,
      {
        title: '剪藏：快捷键速查',
        reviewed_at: null,
        site_name: 'MDN',
        excerpt: '',
        content: '',
        key_points: [],
        source_url: 'https://developer.mozilla.org/shortcuts',
        captured_at: '2026-12-20T08:00:00.000Z',
      },
      { tags: ['验收'] }
    )
  );

  // ── 自定义（书单） ───────────────────────────────────────────────────────
  list.push(
    obj(
      'acc_custom_1',
      CUSTOM_SPEC_URN,
      {
        title: '设计中的设计',
        author: '原研哉',
        rating: 4.5,
        price: 68.8,
        read: true,
        genre: '技术',
        published_at: '2026-03-15',
        tags: ['认知', '设计'],
        numbers: [11, 22, 33],
        notes: '这本书记录了设计方法论的底层思路。',
      },
      { tags: ['认知', '设计'] }
    ),
    obj(
      'acc_custom_2',
      CUSTOM_SPEC_URN,
      {
        title: '百年孤独',
        author: '马尔克斯',
        rating: 5,
        price: 45,
        read: false,
        genre: '小说',
        published_at: '2026-01-20',
        tags: ['文学'],
        numbers: [7, 8],
        notes: '魔幻现实主义。',
      },
      { tags: ['文学'] }
    ),
    obj('acc_plain_1', PLAIN_CUSTOM_SPEC_URN, {
      title: '纯文本清单第一项',
      note: '没有状态/枚举字段，看板类型应置灰并给出原因。',
    })
  );

  return list;
}

export async function seedAcceptance(baseUrl) {
  const headers = { 'Content-Type': 'application/json', Origin: baseUrl };
  const post = async (pathname, body) => {
    const res = await fetch(`${baseUrl}${pathname}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`POST ${pathname} ${res.status} ${await res.text()}`);
    return res.json().catch(() => null);
  };
  const put = async (pathname, body) => {
    const res = await fetch(`${baseUrl}${pathname}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`PUT ${pathname} ${res.status} ${await res.text()}`);
    return res.json().catch(() => null);
  };

  const specsRes = await fetch(`${baseUrl}/api/repo/custom-specs`);
  const specs = specsRes.ok ? await specsRes.json() : [];
  if (!Array.isArray(specs) || !specs.some((s) => s.spec_urn === CUSTOM_SPEC_URN)) {
    await post('/api/repo/custom-specs', CUSTOM_SPEC);
  }
  const specs2 = await fetch(`${baseUrl}/api/repo/custom-specs`).then((r) => (r.ok ? r.json() : []));
  if (!Array.isArray(specs2) || !specs2.some((s) => s.spec_urn === PLAIN_CUSTOM_SPEC_URN)) {
    await post('/api/repo/custom-specs', PLAIN_CUSTOM_SPEC);
  }

  // 干净起点：清空视图元数据（脚本自己隔离的数据目录）
  await put('/api/repo/meta/data_views_v2', { value: null }).catch(() => null);
  await put('/api/repo/meta/appflowy_views_v1', { value: null }).catch(() => null);

  // Item 164：固定种子数据确定性 —— 预置 daily_sweep_last_at，避免应用启动自动结算（ADR-012）
  // 在「当前时刻已过日程结束 + 6h 宽限」时把 acc_event_today 归档为 done（时间相关 flake）。
  await put('/api/repo/meta/daily_sweep_last_at', { value: new Date().toISOString() }).catch(() => null);

  const existingRes = await fetch(`${baseUrl}/api/repo/objects`);
  const existing = existingRes.ok ? await existingRes.json() : [];
  const existingIds = new Set((Array.isArray(existing) ? existing : []).map((o) => o.object_id));
  let created = 0;
  for (const object of seedObjects()) {
    if (existingIds.has(object.object_id)) continue;
    await post('/api/repo/objects', object);
    created += 1;
  }
  return { created, customSpec: CUSTOM_SPEC_URN, noteMarkdown: NOTE_MARKDOWN, keyPoints: KEY_POINTS };
}
