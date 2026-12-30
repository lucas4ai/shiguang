/**
 * A1 最小 Agent 工具注册表（单一定义来源）。
 *
 * `@shiguang/core` 是服务端 prompt 构建与客户端 Orchestrator 共享的纯模块：
 * - 服务端用它生成 `AGENT_SYSTEM_INSTRUCTION` 里的工具清单（JSON schema）与
 *   输出契约（`steps[].tool` 白名单）；
 * - 客户端用它校验模型输出的 steps，并按白名单调用执行器。
 *
 * 硬约束（C5 红线不变）：注册表里**没有** merge / delete / convert / purge /
 * exec / network 工具。对象生命周期动作仍由「规范句式 + 确定性命令」处理。
 */

/** Side-effect classification (ADR-006 §2.1.3 风格的权限分级). */
export type AgentToolSideEffect = 'none' | 'write' | 'destructive' | 'external' | 'network_read';

/**
 * Permission scope mirroring `SpecAction.permission`.
 *
 * `network_read` 是 ADR-013 新增的**受控只读联网**档位：只放行「按用户原文里
 * 出现的 URL 抓取一个网页」这一件事（`fetch_page`），不含任何通用网络请求；
 * `network` / `exec` 仍然为空（D4 不开放）。
 */
export type AgentToolPermission = 'local_read' | 'local_write' | 'network_read' | 'network' | 'exec';

/** Relation kinds the agent may write (ADR-006 §2.3). `derived_from` is client-owned. */
export const AGENT_RELATION_KINDS = ['attendee', 'references', 'related_to'] as const;
export type AgentRelationKind = (typeof AGENT_RELATION_KINDS)[number];

/** Hard cap of steps accepted from one model answer. */
export const AGENT_MAX_STEPS = 5;

/** Hard cap of Plan→Act→Observe rounds per goal (initial plan + up to 2 replans). */
export const AGENT_MAX_ROUNDS = 3;

/** Per tool-call (one executed step) timeout and whole-goal (loop) timeout (ADR-007 D5). */
export const AGENT_STEP_TIMEOUT_MS = 20_000;
export const AGENT_TOTAL_TIMEOUT_MS = 90_000;

/** Clipped observation summary limit sent back to the model (ADR-007 §6). */
export const AGENT_MAX_OBSERVATION_CHARS = 600;

/** Observation of one executed agent step, fed back for the next planning round. */
export interface AgentObservation {
  step_index: number;
  tool: string;
  ok: boolean;
  result_summary: string;
}

/**
 * Tool names that must never exist (C5): listed here so tests can assert the
 * registry stays compliant, and so sanitizers can record an explicit reason.
 */
export const AGENT_FORBIDDEN_TOOLS = [
  'merge_objects',
  'delete_object',
  'convert_object',
  'purge_object',
  'exec',
  'network',
  'http_request',
  'run_command',
  'fetch_url',
] as const;

export interface AgentToolSpec {
  name: string;
  description: string;
  /** JSON schema of the tool arguments (object). */
  input_schema: Record<string, unknown>;
  side_effect: AgentToolSideEffect;
  permission: AgentToolPermission;
  /** Whether the step can be rolled back by the 30s UndoBatch. */
  undoable: boolean;
}

const OBJECT_REF_DESCRIPTION =
  '对象引用：已有对象用 object_id（必须逐字照抄【候选对象】块的方括号 id）；本次 create_object/create_task 新建的对象用 temp_id；也可用 title(+spec_urn) 兜底（客户端要求同 spec 唯一命中）。';

export const AGENT_TOOL_SPECS: readonly AgentToolSpec[] = [
  {
    name: 'search_objects',
    description:
      '按关键词/标题在本机已有对象里检索候选对象（返回 object_id、类型、标题与少量关键字段）。检索到的 id 才可以在后续步骤里引用。适用对象：全部 9 类内置对象与自定义对象（命中结果可能来自不同类型，后续引用请用 spec_urn 或标题确认类型）。',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '检索关键词（人物姓名 / 标题 / 主题）' },
        spec_urn: {
          type: 'string',
          description: '可选：只在某一对象类型里检索，如 urn:shiguang:object:contact:1',
        },
        limit: { type: 'integer', description: '最多返回条数（1-8，默认 5）' },
      },
      required: ['query'],
    },
    side_effect: 'none',
    permission: 'local_read',
    undoable: false,
  },
  {
    name: 'get_object',
    description:
      '按 object_id 读取一个已有对象的标题、类型与 payload 全字段。适用对象：全部类型与自定义对象（note 看 content/summary/status，clip 看 source_url/content，bill 看 amount/due_at/status，event 看 start_at/end_at，contact 看 phone/birthday）。',
    input_schema: {
      type: 'object',
      properties: {
        object_id: { type: 'string', description: '已有对象的 object_id（来自候选或检索结果）' },
      },
      required: ['object_id'],
    },
    side_effect: 'none',
    permission: 'local_read',
    undoable: false,
  },
  {
    name: 'create_object',
    description:
      '按 spec_urn 新建一个结构化对象（payload 必须按该 spec 的 schema 全字段输出，ADR-004 §2.2）。可选 temp_id 供本轮后续步骤引用。适用对象：全部 9 类内置对象 + 已注册自定义对象（自定义对象 URN 形如 urn:shiguang:object:custom:<slug>:1）；必填字段：todo(title,status)、note(title,content)、media(title,media_kind)、idea(title,content)、task(title,content,status)、clip(title,source_url)、bill(title,amount)、event(title,start_at)、contact(title)。',
    input_schema: {
      type: 'object',
      properties: {
        spec_urn: { type: 'string', description: '目标对象类型，如 urn:shiguang:object:event:1' },
        payload: { type: 'object', description: '符合目标 spec schema 的全字段 payload' },
        tags: { type: 'array', items: { type: 'string' }, description: '标签（≤12 个）' },
        temp_id: { type: 'string', description: '本轮临时标识（≤64 字），供后续步骤引用' },
        confidence_note: { type: 'string', description: '可选：一句说明' },
      },
      required: ['spec_urn', 'payload'],
    },
    side_effect: 'write',
    permission: 'local_write',
    undoable: true,
  },
  {
    name: 'patch_object',
    description:
      '对已有对象做部分更新：只给要修改/追加的 payload 字段（不重写未变更字段），尊重人工字段锁（field_locks）。适用对象：全部类型与自定义对象——note 追加正文改写 content（客户端自动派生 word_count / reading_minutes / last_edited_at 并收集 [[双链]] 关系），clip 的 source_url、以及任何 field_locks.locked_by=human 的字段不可改写（被跳过）。',
    input_schema: {
      type: 'object',
      properties: {
        object_id: { type: 'string', description: '要更新的已有对象 object_id（必须来自候选或检索）' },
        payload: { type: 'object', description: '只含要修改的 payload 字段' },
        tags: { type: 'array', items: { type: 'string' }, description: '可选：追加标签' },
        confidence_note: { type: 'string' },
      },
      required: ['object_id', 'payload'],
    },
    side_effect: 'write',
    permission: 'local_write',
    undoable: true,
  },
  {
    name: 'set_relation',
    description:
      '在两个对象之间写一条关系：kind ∈ attendee / references / related_to。适用对象矩阵：attendee 仅 日程(event) → 联系人(contact)；references 任意类型 → 任意类型（note 的 [[双链]]、@引用都落到它，含自定义对象）；related_to 任意类型 → 任意类型。derived_from / merged_into 由客户端维护，不得写入。',
    input_schema: {
      type: 'object',
      properties: {
        src: { type: 'object', description: OBJECT_REF_DESCRIPTION },
        dst: { type: 'object', description: OBJECT_REF_DESCRIPTION },
        kind: { type: 'string', enum: [...AGENT_RELATION_KINDS] },
      },
      required: ['src', 'dst', 'kind'],
    },
    side_effect: 'write',
    permission: 'local_write',
    undoable: true,
  },
  {
    name: 'set_reminder',
    description:
      '为已有对象设置或取消提醒时刻：reminder_at 为 ISO 8601（带时区偏移），或 null 表示取消提醒。适用对象：有 reminder_at 字段的 todo / note / idea / task / bill / event / contact（media 与 clip 无此字段，不可调用）；bill 的提醒默认到期当天 09:00，contact 由 birthday/anniversaries 派生。',
    input_schema: {
      type: 'object',
      properties: {
        object_id: { type: 'string', description: '要设置提醒的对象 object_id' },
        reminder_at: { type: ['string', 'null'], description: 'ISO 8601 带时区偏移，或 null 取消提醒' },
      },
      required: ['object_id', 'reminder_at'],
    },
    side_effect: 'write',
    permission: 'local_write',
    undoable: true,
  },
  {
    name: 'create_task',
    description:
      '新建一条长任务（task 对象，status=queued，content=执行目标），用于需要后续异步执行的目标。适用对象：只产出 task（其它对象类型走 create_object）；permission_scope 默认 local_read，只有用户明确授权时才传 local_write。',
    input_schema: {
      type: 'object',
      properties: {
        content: { type: 'string', description: '执行目标（必填）' },
        title: { type: 'string', description: '任务名称（缺省用 content 提炼）' },
        tags: { type: 'array', items: { type: 'string' } },
        temp_id: { type: 'string', description: '本轮临时标识（≤64 字），供后续步骤引用' },
        permission_scope: {
          type: 'string',
          enum: ['local_read', 'local_write'],
          description: '默认 local_read（Agent v1 不授予 network/exec）',
        },
      },
      required: ['content'],
    },
    side_effect: 'write',
    permission: 'local_write',
    undoable: true,
  },
  {
    name: 'fetch_page',
    description:
      '抓取一个网页正文（唯一联网工具，ADR-013）：url 必须逐字出现在用户原文里，服务端会在本地校验后才出站；只按 URL 抓取公开网页，绝不外发任何本地对象内容、文件名或用户信息。返回标题、站点名与 Markdown 正文（摘要 ≤600 字供后续步骤参考，可用于 create_object(note) 的 content）。',
    input_schema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '用户原文里原样出现的 http(s) URL（逐字照抄）' },
        purpose: { type: 'string', description: '可选：这一步要拿网页做什么（仅本地日志，不外发）' },
      },
      required: ['url'],
    },
    side_effect: 'network_read',
    permission: 'network_read',
    undoable: false,
  },
  {
    name: 'holiday_calendar',
    description:
      '查中国大陆法定节假日 / 调休补班 / 工作日日历（内置离线数据 2004–2027 年，纯函数）：传 date 返回某天的日历类型（法定节假日 / 调休补班日 / 普通周末 / 普通工作日 + 假期名与假期段），传 year（缺省 = 今年）返回该年全部法定节假日段与调休补班日。用于回答「下一个假期是什么」「某天算工作日吗」「节假日怎么放」；未收录年份明确报错（不猜）。适用对象：任意类型（只读日历事实，不改任何对象）。',
    input_schema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: '某一天 YYYY-MM-DD（给了 date 就忽略 year）' },
        year: { type: 'integer', description: '某一年（4 位，2004–2027）；缺省 = 当前年份' },
      },
    },
    side_effect: 'none',
    permission: 'local_read',
    undoable: false,
  },
  {
    name: 'lunar_convert',
    description:
      '公历 ⇄ 农历互转（农历数据 1900–2100 年，纯函数）：传 date（公历 YYYY-MM-DD）返回农历年月日 + 是否闰月 + 农历节日（春节/元宵/端午/七夕/中秋/重阳/腊八/除夕）；传 lunar_year + lunar_month + lunar_day(+is_leap) 返回对应公历日期。超出数据范围、该年没有该闰月或该月没有该日会明确报错。适用对象：任意类型（只读日历事实，不改任何对象）。',
    input_schema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: '公历日 YYYY-MM-DD → 农历' },
        lunar_year: { type: 'integer', description: '农历年 1900–2100（农历 → 公历时必填）' },
        lunar_month: { type: 'integer', description: '农历月 1–12' },
        lunar_day: { type: 'integer', description: '农历日 1–30' },
        is_leap: { type: 'boolean', description: '是否闰月（默认 false）' },
      },
    },
    side_effect: 'none',
    permission: 'local_read',
    undoable: false,
  },
  {
    name: 'lunar_info',
    description:
      '今天（或指定公历日）的农历信息：农历几月几日、是否闰月、是否农历节日，并附该农历年的闰月与十二个月大小。用于回答「今天农历几号」「今年闰几月」「农历八月十五是哪天（配合 lunar_convert）」。缺省用当前时间。适用对象：任意类型（只读日历事实，不改任何对象）。',
    input_schema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: '可选：公历日 YYYY-MM-DD；缺省 = 今天' },
        year: { type: 'integer', description: '可选：要看的农历年（1900–2100）' },
      },
    },
    side_effect: 'none',
    permission: 'local_read',
    undoable: false,
  },
  {
    name: 'recurrence_next',
    description:
      '按结构化循环规则 recurrence_rule（首选）或自然语言规则文本，算未来 n 次触发时刻（含每次说明，如「春节前2天」）：支持法定假期前/后/当天 ± N 天（自然日或工作日步进）、workday/每周/每月/每年、农历（生日/初一十五/闰月策略）、dayFilter（跳过普通周末 / 落点在法定节假日保留 / 只要工作日）。创建长期循环提醒（生日/纪念日/节假日循环）前先用它核对下一次触发；日期由纯函数算，不许自己推。适用对象：任意类型（只读日历事实，不改任何对象）。',
    input_schema: {
      type: 'object',
      properties: {
        rule: {
          type: 'object',
          description:
            '结构化 recurrence_rule：freq(daily/workday/weekly/monthly/yearly/holiday/lunar)、holidayAnchor(before/after/on)、anchorPoint、holidayNames、offsetDays、offsetUnit(day/workday)、dayFilter{skipWeekend,keepIfLegalHoliday,skipMakeupWorkday,workdayOnly}、lunarMonth、lunarDay、lunarLeap(skip/keep)、byWeekday、byMonthDay、byMonth、interval、time{hour,minute}、endsAt',
        },
        text: {
          type: 'string',
          description: '自然语言规则（兜底，如「法定假期前2天 14:30，周末不算」）；只在 rule 缺失时使用',
        },
        count: { type: 'integer', description: '未来几次（1–10，默认 3）' },
        now: { type: 'string', description: '可选：以该时刻为「现在」（ISO 8601）；缺省 = 当前时间' },
      },
    },
    side_effect: 'none',
    permission: 'local_read',
    undoable: false,
  },
  {
    name: 'answer',
    description: '纯文本回答用户（不做任何写入时使用，例如提问 / 解释 / 请用户补充信息）。适用对象：任意类型（引用对象字段时只能引用候选 / 检索 / 当前对象里真实存在的值）。',
    input_schema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '给用户的回答' },
      },
      required: ['text'],
    },
    side_effect: 'none',
    permission: 'local_read',
    undoable: false,
  },
];

const TOOL_BY_NAME = new Map<string, AgentToolSpec>(AGENT_TOOL_SPECS.map((spec) => [spec.name, spec]));

/** Whitelist of tool names the agent may emit. */
export const AGENT_TOOL_NAMES: readonly string[] = AGENT_TOOL_SPECS.map((spec) => spec.name);

/**
 * Tool whitelist per task `permission_scope` (ADR-007 §3.3 / ADR-013):
 * - `local_read`: read-only local tools (`side_effect: none`);
 * - `local_write`: read + write local tools (`side_effect: none | write`);
 * - `network_read`: 只读工具 + `fetch_page`（受控联网抓取，ADR-013）；
 * - `network` / `exec`: not opened in Agent v1 (D4) → empty whitelist.
 *
 * `local_read` / `local_write` **不含** `fetch_page`：处理本地数据时禁止任何联网。
 */
export const TOOLS_BY_PERMISSION: Readonly<Record<AgentToolPermission, readonly string[]>> = {
  local_read: AGENT_TOOL_SPECS.filter((spec) => spec.side_effect === 'none').map((spec) => spec.name),
  local_write: AGENT_TOOL_SPECS.filter(
    (spec) => spec.side_effect === 'none' || spec.side_effect === 'write'
  ).map((spec) => spec.name),
  network_read: AGENT_TOOL_SPECS.filter(
    (spec) => spec.side_effect === 'none' || spec.side_effect === 'network_read'
  ).map((spec) => spec.name),
  network: [],
  exec: [],
};

/** True when `toolName` is inside the whitelist granted by `permissionScope`. */
export function isToolAllowedForPermission(
  toolName: string,
  permissionScope: AgentToolPermission
): boolean {
  return TOOLS_BY_PERMISSION[permissionScope]?.includes(toolName) ?? false;
}

/**
 * Union whitelist of several granted scopes (ADR-013): the controlled-fetch
 * conversation path grants `local_write` + `network_read` together so a single
 * plan can 抓取网页 → 写笔记 without ever turning on generic `network`.
 */
export function toolWhitelistForScopes(
  scopes: readonly AgentToolPermission[]
): readonly string[] {
  const union = new Set<string>();
  for (const scope of scopes) {
    for (const name of TOOLS_BY_PERMISSION[scope] ?? []) union.add(name);
  }
  return [...union];
}

/** True when the tool is inside the union of the granted scopes. */
export function isToolAllowedForScopes(
  toolName: string,
  scopes: readonly AgentToolPermission[]
): boolean {
  if (scopes.length === 0) return false;
  return scopes.some((scope) => isToolAllowedForPermission(toolName, scope));
}

/** Tool specs visible under a permission scope (prompt / validation single source). */
export function visibleAgentToolSpecs(permissionScope: AgentToolPermission): AgentToolSpec[] {
  const allowed = new Set(TOOLS_BY_PERMISSION[permissionScope] ?? []);
  return AGENT_TOOL_SPECS.filter((spec) => allowed.has(spec.name));
}

export function getAgentToolSpec(name: string): AgentToolSpec | undefined {
  return TOOL_BY_NAME.get(name);
}

export function isAgentToolName(name: unknown): name is string {
  return typeof name === 'string' && TOOL_BY_NAME.has(name);
}

/** True when the tool writes to the local store (and therefore needs the UndoBatch). */
export function isAgentWriteTool(name: string): boolean {
  const spec = TOOL_BY_NAME.get(name);
  return Boolean(spec && spec.side_effect === 'write');
}

/**
 * Renders the tool catalogue (name / side effect / permission / undoable /
 * description / input schema) for prompt injection — the single source of
 * truth for what the model is allowed to call.
 */
export function renderAgentToolCatalog(specs: readonly AgentToolSpec[] = AGENT_TOOL_SPECS): string {
  const lines: string[] = [];
  specs.forEach((spec, index) => {
    lines.push(
      `${index + 1}. ${spec.name}（side_effect=${spec.side_effect}, permission=${spec.permission}, undoable=${
        spec.undoable ? 'true' : 'false'
      }）`
    );
    lines.push(`   说明：${spec.description}`);
    lines.push(`   参数 schema：${JSON.stringify(spec.input_schema)}`);
  });
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Step sanitizer (shared by server output cleaning and the client orchestrator)
// ---------------------------------------------------------------------------

/** One planned tool call: `tool` ∈ whitelist, `args` shape-checked per tool. */
export interface AgentStep {
  tool: string;
  args: Record<string, unknown>;
}

const MAX_ARG_STRING = 2000;
const MAX_REF_LENGTH = 64;

function cleanRefField(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_REF_LENGTH) return undefined;
  return trimmed;
}

function cleanRefString(raw: unknown): string | null {
  const ref = cleanRefField(raw);
  return ref ?? null;
}

function cleanTags(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw
    .filter((tag): tag is string => typeof tag === 'string')
    .map((tag) => tag.trim())
    .filter(Boolean)
    .slice(0, 12);
}

function cleanPayload(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  try {
    const json = JSON.stringify(raw);
    if (json.length > 20_000) return null;
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Allowed object reference shapes: `{object_id}`, `{temp_id}`, or `{title, spec_urn?}`. */
function cleanObjectRef(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const objectId = cleanRefField(record.object_id);
  if (objectId) return { object_id: objectId };
  const tempId = cleanRefField(record.temp_id);
  if (tempId) return { temp_id: tempId };
  const title = typeof record.title === 'string' ? record.title.trim() : '';
  if (title) {
    const specUrn = typeof record.spec_urn === 'string' ? record.spec_urn.trim() : '';
    return { title: title.slice(0, 120), ...(specUrn ? { spec_urn: specUrn } : {}) };
  }
  return null;
}

type StepArgResult = { args: Record<string, unknown> } | { reason: string };

function cleanStepArgs(tool: string, args: Record<string, unknown>): StepArgResult {
  switch (tool) {
    case 'search_objects': {
      const query = typeof args.query === 'string' ? args.query.trim().slice(0, MAX_ARG_STRING) : '';
      if (!query) return { reason: '缺少 query' };
      const next: Record<string, unknown> = { query };
      const specUrn = typeof args.spec_urn === 'string' ? args.spec_urn.trim() : '';
      if (specUrn) next.spec_urn = specUrn;
      const limit = Number(args.limit);
      if (Number.isFinite(limit) && limit > 0) next.limit = Math.min(8, Math.max(1, Math.round(limit)));
      return { args: next };
    }
    case 'get_object': {
      const objectId = cleanRefString(args.object_id);
      if (!objectId) return { reason: '缺少合法 object_id' };
      return { args: { object_id: objectId } };
    }
    case 'create_object': {
      const specUrn = typeof args.spec_urn === 'string' ? args.spec_urn.trim() : '';
      if (!specUrn) return { reason: '缺少 spec_urn' };
      const payload = cleanPayload(args.payload);
      if (!payload) return { reason: '缺少合法 payload' };
      const next: Record<string, unknown> = { spec_urn: specUrn, payload };
      const tags = cleanTags(args.tags);
      if (tags) next.tags = tags;
      const tempId = cleanRefField(args.temp_id);
      if (tempId) next.temp_id = tempId;
      if (typeof args.confidence_note === 'string') {
        next.confidence_note = args.confidence_note.trim().slice(0, 200);
      }
      return { args: next };
    }
    case 'patch_object': {
      const objectId = cleanRefString(args.object_id);
      if (!objectId) return { reason: '缺少 object_id' };
      const payload = cleanPayload(args.payload);
      if (!payload) return { reason: '缺少合法 payload' };
      const next: Record<string, unknown> = { object_id: objectId, payload };
      const tags = cleanTags(args.tags);
      if (tags) next.tags = tags;
      if (typeof args.confidence_note === 'string') {
        next.confidence_note = args.confidence_note.trim().slice(0, 200);
      }
      return { args: next };
    }
    case 'set_relation': {
      const kind = typeof args.kind === 'string' ? args.kind.trim() : '';
      if (!(AGENT_RELATION_KINDS as readonly string[]).includes(kind)) {
        return { reason: `kind=${kind || '(空)'} 不在白名单` };
      }
      const src = cleanObjectRef(args.src);
      if (!src) return { reason: 'src 引用形状非法' };
      const dst = cleanObjectRef(args.dst);
      if (!dst) return { reason: 'dst 引用形状非法' };
      return { args: { src, dst, kind } };
    }
    case 'set_reminder': {
      const objectId = cleanRefString(args.object_id);
      if (!objectId) return { reason: '缺少 object_id' };
      const rawAt = args.reminder_at;
      if (rawAt === null) return { args: { object_id: objectId, reminder_at: null } };
      if (typeof rawAt !== 'string') {
        return { reason: 'reminder_at 必须是 ISO 8601 字符串或 null' };
      }
      const trimmed = rawAt.trim();
      if (!trimmed || Number.isNaN(Date.parse(trimmed))) {
        return { reason: 'reminder_at 不是合法时间' };
      }
      return { args: { object_id: objectId, reminder_at: trimmed } };
    }
    case 'create_task': {
      const content = typeof args.content === 'string' ? args.content.trim().slice(0, MAX_ARG_STRING) : '';
      if (!content) return { reason: '缺少 content' };
      const next: Record<string, unknown> = { content };
      const title = typeof args.title === 'string' ? args.title.trim() : '';
      if (title) next.title = title.slice(0, 60);
      const tags = cleanTags(args.tags);
      if (tags) next.tags = tags;
      const tempId = cleanRefField(args.temp_id);
      if (tempId) next.temp_id = tempId;
      if (args.permission_scope === 'local_read' || args.permission_scope === 'local_write') {
        next.permission_scope = args.permission_scope;
      } else if (args.permission_scope !== undefined) {
        return { reason: 'permission_scope 越界（Agent v1 不授予 network/exec）' };
      }
      return { args: next };
    }
    case 'fetch_page': {
      const url = typeof args.url === 'string' ? args.url.trim() : '';
      if (!url) return { reason: '缺少 url' };
      if (url.length > MAX_ARG_STRING) return { reason: 'url 过长' };
      const next: Record<string, unknown> = { url };
      if (typeof args.purpose === 'string') {
        const purpose = args.purpose.trim().slice(0, 200);
        if (purpose) next.purpose = purpose;
      }
      return { args: next };
    }
    case 'holiday_calendar': {
      const next: Record<string, unknown> = {};
      const date = typeof args.date === 'string' ? args.date.trim() : '';
      if (date) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { reason: 'date 需为 YYYY-MM-DD' };
        next.date = date;
      }
      if (args.year !== undefined && args.year !== null) {
        const year = Number(args.year);
        if (!Number.isInteger(year) || year < 1900 || year > 2999) {
          return { reason: 'year 需为 4 位年份' };
        }
        next.year = year;
      }
      return { args: next };
    }
    case 'lunar_convert': {
      const next: Record<string, unknown> = {};
      const date = typeof args.date === 'string' ? args.date.trim() : '';
      if (date) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { reason: 'date 需为 YYYY-MM-DD' };
        next.date = date;
      }
      for (const key of ['lunar_year', 'lunar_month', 'lunar_day'] as const) {
        if (args[key] === undefined || args[key] === null) continue;
        const value = Number(args[key]);
        if (!Number.isFinite(value)) return { reason: `${key} 需为数字` };
        next[key] = Math.round(value);
      }
      if (args.is_leap === true) next.is_leap = true;
      if (!next.date && (next.lunar_year === undefined || next.lunar_month === undefined || next.lunar_day === undefined)) {
        return { reason: '需要 date，或 lunar_year + lunar_month + lunar_day' };
      }
      return { args: next };
    }
    case 'lunar_info': {
      const next: Record<string, unknown> = {};
      const date = typeof args.date === 'string' ? args.date.trim() : '';
      if (date) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { reason: 'date 需为 YYYY-MM-DD' };
        next.date = date;
      }
      if (args.year !== undefined && args.year !== null) {
        const year = Number(args.year);
        if (!Number.isInteger(year) || year < 1900 || year > 2100) {
          return { reason: 'year 需为农历年份（1900–2100）' };
        }
        next.year = year;
      }
      return { args: next };
    }
    case 'recurrence_next': {
      const next: Record<string, unknown> = {};
      if (args.rule !== undefined && args.rule !== null) {
        const rule = cleanPayload(args.rule);
        if (!rule) return { reason: 'rule 需为对象' };
        next.rule = rule;
      }
      if (typeof args.text === 'string' && args.text.trim()) {
        next.text = args.text.trim().slice(0, 200);
      }
      if (next.rule === undefined && next.text === undefined) {
        return { reason: '需要 rule（结构化）或 text（自然语言）' };
      }
      const count = Number(args.count);
      if (Number.isFinite(count) && count > 0) {
        next.count = Math.min(10, Math.max(1, Math.round(count)));
      }
      const now = typeof args.now === 'string' ? args.now.trim() : '';
      if (now && !Number.isNaN(Date.parse(now))) next.now = now;
      return { args: next };
    }
    case 'answer': {
      const text = typeof args.text === 'string' ? args.text.trim().slice(0, MAX_ARG_STRING) : '';
      if (!text) return { reason: '缺少 text' };
      return { args: { text } };
    }
    default:
      return { reason: '不在工具白名单（C5：无 merge/delete/convert/purge/exec/network）' };
  }
}

/**
 * Shape-only sanitizer for model-emitted `steps[]` (ADR-007 §3.1.3):
 * - `tool` must be in the registry whitelist (C5 tools do not exist);
 * - `args` must be an object and pass the per-tool arg whitelist;
 * - at most `AGENT_MAX_STEPS` steps are kept; extra / illegal steps are
 *   dropped and reported in `corrections` (never silently forwarded).
 */
export function sanitizeAgentSteps(
  raw: unknown,
  maxSteps: number = AGENT_MAX_STEPS
): {
  steps: AgentStep[];
  corrections: string[];
} {
  const corrections: string[] = [];
  if (!Array.isArray(raw)) {
    return { steps: [], corrections: ['steps 不是数组，已忽略'] };
  }
  const budget = Math.max(0, Math.min(AGENT_MAX_STEPS, Math.floor(maxSteps)));
  const steps: AgentStep[] = [];
  let index = 0;
  for (const entry of raw) {
    index += 1;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      corrections.push(`step#${index} 不是对象，已丢弃`);
      continue;
    }
    const record = entry as Record<string, unknown>;
    const tool = typeof record.tool === 'string' ? record.tool.trim() : '';
    if (!tool) {
      corrections.push(`step#${index} 缺少 tool，已丢弃`);
      continue;
    }
    if (!isAgentToolName(tool)) {
      corrections.push(`step#${index} ${tool} 不在工具白名单（C5），已丢弃`);
      continue;
    }
    if (steps.length >= budget) {
      corrections.push(`step#${index} ${tool} 超出步数上限 ${budget}，已丢弃`);
      continue;
    }
    const argsRaw = record.args;
    if (argsRaw !== undefined && (typeof argsRaw !== 'object' || argsRaw === null || Array.isArray(argsRaw))) {
      corrections.push(`step#${index} ${tool} 的 args 不是对象，已丢弃`);
      continue;
    }
    const cleaned = cleanStepArgs(tool, { ...((argsRaw as Record<string, unknown>) ?? {}) });
    if ('reason' in cleaned) {
      corrections.push(`step#${index} ${tool} ${cleaned.reason}，已丢弃`);
      continue;
    }
    steps.push({ tool, args: cleaned.args });
  }
  return { steps, corrections };
}

/**
 * Shape-only sanitizer for client-reported execution observations
 * (`observations?: Array<{step_index, tool, ok, result_summary}>`).
 * Never trusts the wire: unknown keys are dropped, summaries clipped ≤600 chars.
 */
export function sanitizeAgentObservations(raw: unknown): {
  observations: AgentObservation[];
  corrections: string[];
} {
  const corrections: string[] = [];
  if (raw === undefined || raw === null) return { observations: [], corrections };
  if (!Array.isArray(raw)) {
    return { observations: [], corrections: ['observations 不是数组，已忽略'] };
  }
  const observations: AgentObservation[] = [];
  const seen = new Set<number>();
  let index = 0;
  for (const entry of raw) {
    index += 1;
    if (observations.length >= 32) {
      corrections.push(`observation#${index} 超出观察条数上限 32，已丢弃`);
      continue;
    }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      corrections.push(`observation#${index} 不是对象，已忽略`);
      continue;
    }
    const record = entry as Record<string, unknown>;
    const stepIndex = Number(record.step_index);
    if (!Number.isInteger(stepIndex) || stepIndex < 1 || stepIndex > 100) {
      corrections.push(`observation#${index} step_index 非法，已忽略`);
      continue;
    }
    if (seen.has(stepIndex)) {
      corrections.push(`observation#${index} step_index=${stepIndex} 重复，已忽略`);
      continue;
    }
    const tool = typeof record.tool === 'string' ? record.tool.trim().slice(0, 64) : '';
    if (!tool) {
      corrections.push(`observation#${index} 缺少 tool，已忽略`);
      continue;
    }
    if (typeof record.ok !== 'boolean') {
      corrections.push(`observation#${index} ok 不是布尔值，已忽略`);
      continue;
    }
    const summaryRaw = typeof record.result_summary === 'string' ? record.result_summary.trim() : '';
    const result_summary = summaryRaw.slice(0, AGENT_MAX_OBSERVATION_CHARS);
    seen.add(stepIndex);
    observations.push({ step_index: stepIndex, tool, ok: record.ok, result_summary });
  }
  return { observations, corrections };
}
