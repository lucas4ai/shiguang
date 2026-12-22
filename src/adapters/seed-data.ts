import {
  SPEC_URNS,
  buildSearchDoc,
  formatHLC,
  type BlobRecord,
  type ObjectRelation,
  type ProcessingRun,
  type RawEntry,
  type SearchDoc,
  type ShiguangObject,
  type SyncOp,
} from '@shiguang/core';

export interface SeedDataset {
  blobs: BlobRecord[];
  rawEntries: RawEntry[];
  processingRuns: ProcessingRun[];
  objects: ShiguangObject[];
  relations: ObjectRelation[];
  syncOps: SyncOp[];
  searchDocs: SearchDoc[];
}

const WHITEBOARD_IMG = '/src/assets/images/media_whiteboard_arch_1797847340563.jpg';
const RECEIPT_IMG = '/src/assets/images/media_receipt_coffee_1797847338763.jpg';
const NOTEBOOK_IMG = '/src/assets/images/media_notebook_desk_1797847340511.jpg';

const DEV_PC = 'dev_web_desktop';
const DEV_PHONE = 'dev_mobile_browser';

const t = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3600 * 1000).toISOString();
const hlc = (hoursAgo: number, seq: number, node = DEV_PC) =>
  formatHLC({ physical: Date.now() - hoursAgo * 3600 * 1000, logical: seq, nodeId: node });

export function createSeedDataset(): SeedDataset {
  const blobs: BlobRecord[] = [
    {
      blob_id: 'blob:sha256:9c8a14f7d2e110a53b7f881e62a01d4f0192b8e4c7a913d6f5b024e8a1c7d301',
      mime_type: 'image/jpeg',
      size_bytes: 284120,
      filename: 'whiteboard-sync-architecture.jpg',
      data_url: WHITEBOARD_IMG,
      local_state: 'present',
      created_at: t(6),
    },
    {
      blob_id: 'blob:sha256:4f2e81b6c9d034e77a1c552d90b34f8e1204a6c9e5d728b1f4a369c0d8e2b512',
      mime_type: 'image/jpeg',
      size_bytes: 196480,
      filename: 'cafe-receipt-049.jpg',
      data_url: RECEIPT_IMG,
      local_state: 'present',
      created_at: t(18),
    },
    {
      blob_id: 'blob:sha256:7d1b63e9a0f258c41b9d223f84a67e0c3518b4d2a9f607e1c3b582d4a7f9e623',
      mime_type: 'image/jpeg',
      size_bytes: 241900,
      filename: 'notebook-architecture-sketches.jpg',
      data_url: NOTEBOOK_IMG,
      local_state: 'present',
      created_at: t(34),
    },
  ];

  const rawEntries: RawEntry[] = [
    {
      raw_id: 'raw_01',
      modality: 'mixed',
      content_text:
        '周四架构评审的白板拍下来了。接下来两天需要把 OpLog 压缩快照逻辑补齐，另外要确认 WebDAV 增量包加密格式；下周二之前给团队发一版可读的同步协议说明。',
      blob_ids: [blobs[0].blob_id],
      source_device: DEV_PC,
      source_app: 'shiguang-web',
      captured_at: t(6),
      hlc: hlc(6, 1),
    },
    {
      raw_id: 'raw_02',
      modality: 'image',
      content_text: '早上和设计同学对方案时的咖啡票据，回头整理进本月报销单。',
      blob_ids: [blobs[1].blob_id],
      source_device: DEV_PHONE,
      source_app: 'shiguang-mobile-web',
      captured_at: t(18),
      hlc: hlc(18, 1, DEV_PHONE),
    },
    {
      raw_id: 'raw_03',
      modality: 'text',
      content_text:
        '突然想到一个产品点子：当用户连续拍了多张会议白板照片时，能不能按时间窗口自动聚合成一份“会议纪要草稿”？先保留原始 media 对象不合并，只建立 related_to 关系链。',
      blob_ids: [],
      source_device: DEV_PHONE,
      source_app: 'shiguang-mobile-web',
      captured_at: t(10),
      hlc: hlc(10, 2, DEV_PHONE),
    },
    {
      raw_id: 'raw_04',
      modality: 'text',
      content_text:
        '帮我调研一下 SQLite FTS5 在浏览器 OPFS WASM 环境下的中文分词方案（unicode61 vs trigram vs 自定义 tokenizer），整理一份对比说明和落地建议。',
      blob_ids: [],
      source_device: DEV_PC,
      source_app: 'shiguang-web',
      captured_at: t(4),
      hlc: hlc(4, 1),
    },
    {
      raw_id: 'raw_05',
      modality: 'url',
      content_text:
        'https://www.sqlite.org/fts5.html\n重点关注 trigram 对中文子串检索的支持，以及 contentless FTS5 虚表如何配合外部 search_docs 表进行全量重建。',
      blob_ids: [],
      source_device: DEV_PC,
      source_app: 'shiguang-web',
      captured_at: t(26),
      hlc: hlc(26, 1),
    },
    {
      raw_id: 'raw_06',
      modality: 'mixed',
      content_text:
        '午后在本子上画了拾光 PC 工作台的空间栅格与卡片留白草图：克制的单层边框、去掉彩色胶囊标签，把元数据退成安静的灰阶行内文字。',
      blob_ids: [blobs[2].blob_id],
      source_device: DEV_PC,
      source_app: 'shiguang-web',
      captured_at: t(34),
      hlc: hlc(34, 1),
    },
  ];

  const processingRuns: ProcessingRun[] = [
    {
      run_id: 'run_01',
      raw_id: 'raw_01',
      idempotency_key: 'raw_01::v1.0::multi::gemini-helium',
      provider: '内置云端 AI',
      model_name: 'gemini-helium',
      prompt_version: 'v1.0',
      status: 'succeeded',
      outputs: [
        { object_id: 'obj_media_01', spec_urn: SPEC_URNS.MEDIA, action: 'created', summary: '识别白板服务拓扑图' },
        { object_id: 'obj_todo_01', spec_urn: SPEC_URNS.TODO, action: 'created', summary: '拆解同步协议与快照待办' },
      ],
      created_at: t(6),
      finished_at: t(5.98),
    },
    {
      run_id: 'run_02',
      raw_id: 'raw_02',
      idempotency_key: 'raw_02::v1.0::media::gemini-helium',
      provider: '内置云端 AI',
      model_name: 'gemini-helium',
      prompt_version: 'v1.0',
      status: 'succeeded',
      outputs: [
        { object_id: 'obj_media_02', spec_urn: SPEC_URNS.MEDIA, action: 'created', summary: '提取咖啡票据 OCR 与金额' },
      ],
      created_at: t(18),
      finished_at: t(17.99),
    },
    {
      run_id: 'run_03',
      raw_id: 'raw_03',
      idempotency_key: 'raw_03::v1.0::idea::gemini-helium',
      provider: '内置云端 AI',
      model_name: 'gemini-helium',
      prompt_version: 'v1.0',
      status: 'succeeded',
      outputs: [
        { object_id: 'obj_idea_01', spec_urn: SPEC_URNS.IDEA, action: 'created', summary: '沉淀多图时间窗口聚合灵感' },
      ],
      created_at: t(10),
      finished_at: t(9.99),
    },
    {
      run_id: 'run_04',
      raw_id: 'raw_04',
      idempotency_key: 'raw_04::v1.0::task::gemini-helium',
      provider: '内置云端 AI',
      model_name: 'gemini-helium',
      prompt_version: 'v1.0',
      status: 'succeeded',
      outputs: [
        { object_id: 'obj_task_01', spec_urn: SPEC_URNS.TASK, action: 'created', summary: '创建 FTS5 中文分词调研任务（待授权联网）' },
      ],
      created_at: t(4),
      finished_at: t(3.99),
    },
    {
      run_id: 'run_05',
      raw_id: 'raw_05',
      idempotency_key: 'raw_05::v1.0::clip::gemini-helium',
      provider: '内置云端 AI',
      model_name: 'gemini-helium',
      prompt_version: 'v1.0',
      status: 'succeeded',
      outputs: [
        { object_id: 'obj_clip_01', spec_urn: SPEC_URNS.CLIP, action: 'created', summary: '保存 SQLite FTS5 文档剪藏' },
      ],
      created_at: t(26),
      finished_at: t(25.98),
    },
    {
      run_id: 'run_06',
      raw_id: 'raw_06',
      idempotency_key: 'raw_06::v1.0::note::gemini-helium',
      provider: '内置云端 AI',
      model_name: 'gemini-helium',
      prompt_version: 'v1.0',
      status: 'succeeded',
      outputs: [
        { object_id: 'obj_note_01', spec_urn: SPEC_URNS.NOTE, action: 'created', summary: '整理 PC 工作台排版与视觉规范笔记' },
      ],
      created_at: t(34),
      finished_at: t(33.97),
    },
  ];

  const objects: ShiguangObject[] = [
    {
      object_id: 'obj_todo_01',
      spec_urn: SPEC_URNS.TODO,
      schema_version: '1.0.0',
      raw_entry_ids: ['raw_01'],
      tags: ['同步内核', '协议文档'],
      privacy: { local_only: false, allow_vector: true },
      payload: {
        title: '补齐 OpLog 快照压缩与同步协议说明',
        status: 'in_progress',
        priority: 'high',
        due_at: new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString(),
        notes: '结合周四架构评审白板图，先完成本地 object_snapshots 检查点策略，再整理 WebDAV 加密增量包结构。',
        subtasks: [
          { id: 'sub_1', text: '定义 object_snapshots 检查点触发阈值（每 100 条 sync_ops）', done: true },
          { id: 'sub_2', text: '验证 WebDAV 增量包 HMAC 校验与断网续传', done: false },
          { id: 'sub_3', text: '输出面向团队的 v1 同步协议文档', done: false },
        ],
      },
      field_locks: {
        'payload.title': {
          locked_by: 'human',
          hlc: hlc(5.5, 1),
          updated_at: t(5.5),
        },
      },
      version_hlc: hlc(5.5, 1),
      created_at: t(6),
      updated_at: t(5.5),
    },
    {
      object_id: 'obj_media_01',
      spec_urn: SPEC_URNS.MEDIA,
      schema_version: '1.0.0',
      raw_entry_ids: ['raw_01'],
      tags: ['白板', '系统架构'],
      privacy: { local_only: false, allow_vector: true },
      payload: {
        title: '周四架构评审玻璃白板拓扑',
        media_kind: 'whiteboard',
        caption: '玻璃白板上绘制的多服务拓扑与数据同步路径，涵盖 API Gateway、Auth Service、Message Queue、Redis Cache 与 PostgreSQL。',
        ocr_text:
          'Deployment Pipeline -> Load Balancer -> API Gateway (REST API / gRPC) -> Auth Service (Data Sync) -> Message Queue (RabbitMQ) -> Redis Cache -> Database (PostgreSQL) -> Analytics / Billing / Search Engine / Monitoring (Prometheus)',
        media_refs: [blobs[0].blob_id],
        timestamps: [],
        extracted_meta: { node_count: 10, review_date: '周四评审' },
      },
      field_locks: {},
      version_hlc: hlc(6, 3),
      created_at: t(6),
      updated_at: t(6),
    },
    {
      object_id: 'obj_note_01',
      spec_urn: SPEC_URNS.NOTE,
      schema_version: '1.0.0',
      raw_entry_ids: ['raw_06'],
      tags: ['设计原则', 'Web工作台'],
      privacy: { local_only: false, allow_vector: true },
      payload: {
        title: '拾光 PC 工作台界面秩序与留白笔记',
        summary: '以单层 hairline 边框和安静的灰阶行内元数据取代喧闹的卡片嵌套与彩色胶囊标签。',
        body_md:
          '### 核心判断\n\n个人知识中枢每天被高频打开，视觉噪音会直接消耗注意力。工作台应该像一张整理干净的橡木书桌：\n\n1. **对象为主角**：卡片第一行直接呈现标题与核心内容，来源时间、协议类型与标签退为安静的行内文字。\n2. **单层深度**：不把带阴影的小卡片套在大卡片里面，使用留白与 1px 细线区分层次。\n3. **人机边界清晰**：人工编辑过的字段立即上锁（field_locks），让用户敢于随时让 AI 重新解析原始输入。',
        key_points: [
          '采用中性的纸面灰白画布与深矿青单一主色',
          '所有时间戳、计数、HLC 序列严格使用等宽数字',
          '保留未知第三方 spec_urn 的通用只读降级卡片',
        ],
        category: '产品设计',
        media_refs: [blobs[2].blob_id],
      },
      field_locks: {},
      version_hlc: hlc(34, 2),
      created_at: t(34),
      updated_at: t(34),
    },
    {
      object_id: 'obj_media_02',
      spec_urn: SPEC_URNS.MEDIA,
      schema_version: '1.0.0',
      raw_entry_ids: ['raw_02'],
      tags: ['票据', '报销'],
      privacy: { local_only: true, allow_vector: false },
      payload: {
        title: 'The Daily Bean 咖啡消费小票 #049',
        media_kind: 'receipt',
        caption: '浅灰亚麻桌面上的咖啡馆纸质票据，旁有一杯手冲咖啡与金属签字笔。已标记为仅本地保存、不进入向量索引。',
        ocr_text:
          'THE DAILY BEAN CO.\nORDER: #049\nDATE: 24 MAY 2024\nTIME: 09:14\n1x Ethiopia Yirgacheffe (Pour-over) $5.50\n1x Almond Croissant $4.75\nSUBTOTAL: $10.25\nTAX: $0.95\nTOTAL: $11.20\nPAID (VISA)',
        media_refs: [blobs[1].blob_id],
        extracted_meta: { merchant: 'The Daily Bean Co.', total: '$11.20', order_no: '#049' },
      },
      field_locks: {},
      version_hlc: hlc(18, 2, DEV_PHONE),
      created_at: t(18),
      updated_at: t(18),
    },
    {
      object_id: 'obj_idea_01',
      spec_urn: SPEC_URNS.IDEA,
      schema_version: '1.0.0',
      raw_entry_ids: ['raw_03'],
      tags: ['多模态', '会议纪要'],
      privacy: { local_only: false, allow_vector: true },
      payload: {
        title: '多张白板照片按时间窗口自动聚合会议草稿',
        body: '当用户在 30 分钟内连续拍摄多张白板或笔记照片时，不销毁、不合并原始 media 对象，而是在 object_relations 中创建 related_to 关系，自动衍生一份可编辑的 note 草稿。',
        trigger_context: '连续整理周四评审白板照片时想到',
        maturity: 'growing',
        next_question: '时间窗口阈值应该固定为 30 分钟，还是结合地理位置/日程事件动态判定？',
      },
      field_locks: {},
      version_hlc: hlc(10, 3, DEV_PHONE),
      created_at: t(10),
      updated_at: t(10),
    },
    {
      object_id: 'obj_task_01',
      spec_urn: SPEC_URNS.TASK,
      schema_version: '1.0.0',
      raw_entry_ids: ['raw_04'],
      tags: ['SQLite', '全文检索'],
      privacy: { local_only: false, allow_vector: true },
      payload: {
        title: '调研浏览器 OPFS SQLite FTS5 中文分词方案',
        goal: '对比 unicode61、trigram 与轻量自定义分词器在 10 万条中文文档下的索引体积、查询延迟与重建耗时。',
        state: 'awaiting_approval',
        permission_scope: 'network',
        summary: '已生成本地调研提纲，等待用户授权联网抓取 SQLite FTS5 与 jieba-wasm 基准测试资料。',
        artifacts: [
          { name: 'fts5-benchmark-plan.md', kind: 'markdown' },
        ],
        logs: [
          '01:12 解析任务目标并关联已有剪藏 obj_clip_01',
          '01:13 请求权限：network（用于检索公开技术文档）',
        ],
      },
      field_locks: {},
      version_hlc: hlc(4, 2),
      created_at: t(4),
      updated_at: t(4),
    },
    {
      object_id: 'obj_clip_01',
      spec_urn: SPEC_URNS.CLIP,
      schema_version: '1.0.0',
      raw_entry_ids: ['raw_05'],
      tags: ['SQLite', '文档剪藏'],
      privacy: { local_only: false, allow_vector: true },
      payload: {
        title: 'SQLite FTS5 Extension 官方参考',
        source_url: 'https://www.sqlite.org/fts5.html',
        site_name: 'sqlite.org',
        snapshot_md:
          'FTS5 是 SQLite 的第五代全文检索虚表模块。通过将业务对象投影到派生表 `search_docs` 并建立 `unicode61` 或 `trigram` 虚表，可以在完全不侵入业务主表结构的前提下实现全类型统一检索，且支持随时一键重建。',
        highlights: [
          'trigram tokenizer 原生支持长度 >= 3 的中文子串匹配',
          '外部内容表模式可避免正文双重存储并支持全量重建',
        ],
      },
      field_locks: {},
      version_hlc: hlc(26, 2),
      created_at: t(26),
      updated_at: t(26),
    },
    {
      // Demonstrates graceful read-only fallback for unknown third-party specs!
      object_id: 'obj_ext_01',
      spec_urn: 'urn:community:object:book_excerpt:2',
      schema_version: '2.0.0',
      raw_entry_ids: ['raw_06'],
      tags: ['第三方插件演示', '未知Schema'],
      privacy: { local_only: false, allow_vector: true },
      payload: {
        title: 'Designing Data-Intensive Applications 摘录',
        author: 'Martin Kleppmann',
        chapter: 'Chapter 4 · Encoding and Evolution',
        excerpt: '向前兼容与向后兼容要求旧代码在遇到新字段时保持静默保留（原样透传），绝不随意丢弃未知字段。',
        page_number: 112,
      },
      field_locks: {},
      version_hlc: hlc(30, 1),
      created_at: t(30),
      updated_at: t(30),
      // Extra unknown envelope field preserved verbatim
      plugin_source: 'community-reader-v2',
    },
  ];

  const relations: ObjectRelation[] = [
    { src_id: 'obj_todo_01', dst_id: 'raw_01', kind: 'derived_from', actor_kind: 'ai', created_at: t(6) },
    { src_id: 'obj_media_01', dst_id: 'raw_01', kind: 'derived_from', actor_kind: 'ai', created_at: t(6) },
    { src_id: 'obj_todo_01', dst_id: 'obj_media_01', kind: 'references', actor_kind: 'ai', created_at: t(6) },
    { src_id: 'obj_media_02', dst_id: 'raw_02', kind: 'derived_from', actor_kind: 'ai', created_at: t(18) },
    { src_id: 'obj_idea_01', dst_id: 'raw_03', kind: 'derived_from', actor_kind: 'ai', created_at: t(10) },
    { src_id: 'obj_idea_01', dst_id: 'obj_media_01', kind: 'related_to', actor_kind: 'human', created_at: t(9.5) },
    { src_id: 'obj_task_01', dst_id: 'raw_04', kind: 'derived_from', actor_kind: 'ai', created_at: t(4) },
    { src_id: 'obj_task_01', dst_id: 'obj_clip_01', kind: 'references', actor_kind: 'ai', created_at: t(4) },
    { src_id: 'obj_clip_01', dst_id: 'raw_05', kind: 'derived_from', actor_kind: 'ai', created_at: t(26) },
    { src_id: 'obj_note_01', dst_id: 'raw_06', kind: 'derived_from', actor_kind: 'ai', created_at: t(34) },
  ];

  const syncOps: SyncOp[] = [
    {
      op_id: 'op_seed_01',
      object_id: 'obj_todo_01',
      spec_urn: SPEC_URNS.TODO,
      hlc: hlc(6, 2),
      device_id: DEV_PC,
      app_id: 'shiguang-web',
      actor_kind: 'ai',
      op_type: 'set',
      path: 'payload.title',
      merge_hint: 'lww',
      value_json: JSON.stringify('整理白板同步方案与文档'),
      created_at: t(6),
    },
    {
      op_id: 'op_seed_02',
      object_id: 'obj_todo_01',
      spec_urn: SPEC_URNS.TODO,
      hlc: hlc(5.5, 1),
      device_id: DEV_PC,
      app_id: 'shiguang-web',
      actor_kind: 'human',
      op_type: 'set',
      path: 'payload.title',
      merge_hint: 'lww',
      value_json: JSON.stringify('补齐 OpLog 快照压缩与同步协议说明'),
      base_op_id: 'op_seed_01',
      created_at: t(5.5),
    },
    {
      op_id: 'op_seed_03',
      object_id: 'obj_media_02',
      spec_urn: SPEC_URNS.MEDIA,
      hlc: hlc(18, 2, DEV_PHONE),
      device_id: DEV_PHONE,
      app_id: 'shiguang-mobile-web',
      actor_kind: 'ai',
      op_type: 'set',
      path: 'payload.ocr_text',
      merge_hint: 'lww',
      value_json: JSON.stringify(objects[3].payload.ocr_text),
      created_at: t(18),
    },
    {
      op_id: 'op_seed_04',
      object_id: 'obj_idea_01',
      spec_urn: SPEC_URNS.IDEA,
      hlc: hlc(10, 3, DEV_PHONE),
      device_id: DEV_PHONE,
      app_id: 'shiguang-mobile-web',
      actor_kind: 'ai',
      op_type: 'set',
      path: 'payload.maturity',
      merge_hint: 'lww',
      value_json: JSON.stringify('growing'),
      created_at: t(10),
    },
    {
      op_id: 'op_seed_05',
      object_id: 'obj_task_01',
      spec_urn: SPEC_URNS.TASK,
      hlc: hlc(4, 2),
      device_id: DEV_PC,
      app_id: 'shiguang-web',
      actor_kind: 'ai',
      op_type: 'add',
      path: 'payload.logs',
      merge_hint: 'append',
      value_json: JSON.stringify(['01:13 请求权限：network（用于检索公开技术文档）']),
      created_at: t(4),
    },
  ];

  const searchDocs = objects.map((obj) => buildSearchDoc(obj));

  return {
    blobs,
    rawEntries,
    processingRuns,
    objects,
    relations,
    syncOps,
    searchDocs,
  };
}
