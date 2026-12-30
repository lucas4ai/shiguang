import { getSpec, SPEC_URNS, type SpecDefinition } from '@shiguang/core';
import {
  BILL_STATUS_LABELS,
  CONTACT_STATUS_LABELS,
  EVENT_STATUS_LABELS,
  MATURITY_LABELS,
  MEDIA_KIND_LABELS,
  NOTE_STATUS_LABELS,
  PERMISSION_LABELS,
  PRIORITY_LABELS,
  TASK_STATE_LABELS,
  TODO_STATUS_LABELS,
} from './format';

export type FieldKind =
  | 'text'
  | 'textarea'
  | 'markdown'
  | 'number'
  | 'money'
  | 'enum'
  | 'date'
  | 'datetime'
  | 'blob_ref'
  | 'stringList'
  | 'subtasks'
  | 'timestamps'
  | 'artifacts'
  | 'json';

export interface SchemaField {
  key: string;
  path: string;
  label: string;
  description?: string;
  kind: FieldKind;
  required: boolean;
  enumOptions?: Array<{ value: string; label: string }>;
  rows?: number;
}

export interface SchemaFormModel {
  spec: SpecDefinition | null;
  fields: SchemaField[];
  requiredFields: string[];
  mergeHints: Record<string, string>;
}

const SHARED_ENUM_LABELS: Record<string, Record<string, string>> = {
  priority: PRIORITY_LABELS,
  permission_scope: PERMISSION_LABELS,
  media_kind: MEDIA_KIND_LABELS,
  render_mode: { markdown: 'Markdown 排版', plain: '纯文本' },
};

/** `status` 的含义按 spec 区分（统一字段名，不同枚举词表）。 */
const STATUS_ENUM_LABELS_BY_SPEC: Record<string, Record<string, string>> = {
  [SPEC_URNS.TODO]: TODO_STATUS_LABELS,
  [SPEC_URNS.NOTE]: NOTE_STATUS_LABELS,
  [SPEC_URNS.IDEA]: MATURITY_LABELS,
  [SPEC_URNS.TASK]: TASK_STATE_LABELS,
  [SPEC_URNS.BILL]: BILL_STATUS_LABELS,
  [SPEC_URNS.EVENT]: EVENT_STATUS_LABELS,
  [SPEC_URNS.CONTACT]: CONTACT_STATUS_LABELS,
};

function enumLabelsFor(specUrn: string, key: string): Record<string, string> | undefined {
  if (key === 'status') return STATUS_ENUM_LABELS_BY_SPEC[specUrn];
  return SHARED_ENUM_LABELS[key];
}

const FIELD_LABELS: Record<string, string> = {
  title: '标题',
  avatar_ref: '头像',
  status: '状态',
  priority: '优先级',
  due_at: '截止时间',
  started_at: '开始时间',
  completed_at: '完成时间',
  cancelled_at: '取消时间',
  reminder_at: '提醒时间',
  reviewed_at: '回看时间',
  captured_at: '采集时间',
  last_edited_at: '最近编辑时间',
  pinned_at: '置顶时间',
  notes: '补充备注',
  subtasks: '子任务',
  content: '正文 / 内容',
  summary: '核心摘要',
  key_points: '要点',
  category: '分类',
  aliases: '别名',
  media_refs: '媒体引用（blob_id）',
  cover_ref: '封面附件（blob_id）',
  render_mode: '正文渲染模式',
  word_count: '正文字数',
  reading_minutes: '预计阅读时长（分钟）',
  trigger_context: '触发场景',
  next_question: '待验证问题',
  media_kind: '媒体类型',
  caption: '画面描述',
  ocr_text: 'OCR / 转写文本',
  timestamps: '时间片段',
  extracted_meta: '提取元数据（JSON）',
  permission_scope: '权限范围',
  artifacts: '产物列表',
  logs: '执行日志',
  source_url: '来源链接',
  site_name: '站点名称',
  amount: '金额',
  currency: '币种',
  billing_cycle: '计费周期',
  account: '付费账号',
  auto_renew: '自动续费',
  progress: '进度（0-1）',
  start_at: '开始时间',
  end_at: '结束时间',
  all_day: '全天',
  location: '地点',
  recurrence: '重复规则',
  recurrence_rule: '结构化循环规则',
  duration_s: '时长（秒）',
  requested_by: '发起人',
  estimate_minutes: '预估时长（分钟）',
  runtime: '运行环境',
  approval_reasons: '待批准原因',
  error_message: '错误信息',
  is_self: '本人',
  nicknames: '昵称',
  phone: '电话',
  email: '邮箱',
  organization: '公司 / 机构',
  birthday: '生日',
  anniversaries: '纪念日',
};

/** 同名字段在不同 spec 下的含义不同（统一字段名，按对象类型给标签）。 */
const FIELD_LABEL_OVERRIDES: Record<string, Record<string, string>> = {
  [SPEC_URNS.TODO]: { status: '执行状态', due_at: '截止时间' },
  [SPEC_URNS.NOTE]: { status: '整理状态', content: '正文 Markdown', key_points: '关键要点' },
  [SPEC_URNS.IDEA]: { status: '成熟度', content: '核心想法', trigger_context: '触发场景' },
  [SPEC_URNS.TASK]: { status: '任务状态', content: '执行目标' },
  [SPEC_URNS.MEDIA]: { captured_at: '拍摄时间' },
  [SPEC_URNS.CLIP]: {
    content: '离线快照 Markdown',
    key_points: '高亮摘录',
    captured_at: '收藏时间',
    progress: '阅读进度',
  },
  [SPEC_URNS.BILL]: { status: '支付状态', due_at: '下次扣款日', reminder_at: '到期/续费提醒' },
  [SPEC_URNS.EVENT]: {
    status: '日程状态',
    content: '描述 / 议程',
    start_at: '开始时间',
    end_at: '结束时间',
    key_points: '要点 / 议程',
  },
  [SPEC_URNS.CONTACT]: {
    status: '联系人状态',
    content: '备注 / 简介',
    summary: '关系摘要',
    category: '关系分类',
    anniversaries: '纪念日（JSON 数组）',
  },
};

/** 公开的字段中文标签解析（默认值来自 magic label 表；自定义字段配置以此为基础改名）。 */
export function fieldLabelFor(specUrn: string, key: string): string {
  if (key === 'title') return '标题';
  const prop = getSpec(specUrn)?.payload_schema.properties?.[key] as Record<string, unknown> | undefined;
  if (prop && typeof prop.title === 'string' && prop.title.trim()) return prop.title.trim();
  return FIELD_LABEL_OVERRIDES[specUrn]?.[key] ?? FIELD_LABELS[key] ?? key;
}

export const CUSTOM_FIELD_LABELS: Record<string, string> = {
  text: '文本',
  textarea: '多行文本',
  markdown: 'Markdown 正文',
  number: '数值',
  money: '金额',
  enum: '枚举',
  boolean: '布尔',
  date: '日期',
  stringList: '字符串列表',
  blob_ref: '附件引用',
};

const LONG_TEXT_FIELDS = new Set(['content', 'notes', 'ocr_text', 'caption', 'summary']);
const STRING_LIST_FIELDS = new Set(['key_points', 'media_refs', 'logs', 'aliases']);

const ISO_TIME_FIELDS = new Set([
  'reminder_at',
  'due_at',
  'started_at',
  'completed_at',
  'cancelled_at',
  'reviewed_at',
  'captured_at',
  'last_edited_at',
  'pinned_at',
  'start_at',
  'end_at',
]);

function inferFieldKind(key: string, prop: Record<string, unknown>): FieldKind {
  const format = typeof prop.format === 'string' ? prop.format : '';
  if (key === 'subtasks') return 'subtasks';
  if (key === 'timestamps') return 'timestamps';
  if (key === 'artifacts') return 'artifacts';
  if (key === 'extracted_meta' || prop.type === 'object') return 'json';
  if (prop.type === 'array') {
    const items = prop.items as Record<string, unknown> | undefined;
    return items?.type === 'object' ? 'json' : 'stringList';
  }
  if (format === 'blob_ref') return 'blob_ref';
  // bill.due_at 是唯一 date-only 字段（无时区 YYYY-MM-DD），先于 datetime 判定。
  if (format === 'date') return 'date';
  // 其余 *_at 时刻存带时区的 ISO 8601（YYYY-MM-DDTHH:mm:ss+08:00），用 datetime-local 编辑，
  // 不能用 date（会把值截成 YYYY-MM-DD 而丢掉时刻）。
  if (ISO_TIME_FIELDS.has(key)) return 'datetime';
  if (format === 'money') return 'money';
  if (format === 'markdown') return 'markdown';
  if (format === 'textarea') return 'textarea';
  if (prop.type === 'number' || prop.type === 'integer') return 'number';
  if (Array.isArray(prop.enum)) return 'enum';
  if (prop.type === 'boolean') return 'enum';
  if (key === 'due_at') return 'text';
  if (LONG_TEXT_FIELDS.has(key)) return 'textarea';
  return 'text';
}

/**
 * Item 115（P1-3）：表单字段提示去技术术语。
 * schema description 面向协议（ISO 8601 / RFC3339 / YYYY-MM-DD / 内部字段名…），
 * 新建/编辑弹窗改写成自然语言 + 示例（不改字段语义，仅展示层改写）。
 */
const DESCRIPTION_REPLACEMENTS: ReadonlyArray<readonly [string, string]> = [
  ['date 为无时区 YYYY-MM-DD，每年按 MM-DD 重复', '日期例如 2027-01-20（只记日期），每年按同一月日重复'],
  ['（ISO 8601 带时区，如 2027-01-20T09:00:00+08:00）', '（例如 2027-01-20 09:00）'],
  ['（ISO 8601 带时区）', '（例如 2027-01-20 09:00）'],
  ['ISO 8601 带时区', '本地时间'],
  [
    '（下一个未来 MM-DD 对应当天当地 09:00:00）',
    '（下一个未来的生日/纪念日当天 09:00）',
  ],
  ['每年按 MM-DD 重复', '每年按同一月日重复'],
  ['RFC3339 间隔如 P1W，或自然语言描述如 每天 / 每周一', '例如：每天、每周一，或每隔两周'],
  ['复用 todo 语义：RFC3339 间隔如 P1W，或自然语言如 每天 / 每周一', '例如：每天、每周一，或每隔两周'],
  [
    '（无时区 YYYY-MM-DD，schema format: date；全库唯一 date-only 字段例外；todo.due_at 为带时区 datetime）',
    '（例如 2027-01-20，只记日期）',
  ],
  [
    '（无时区 YYYY-MM-DD，date-only；每年提醒只取 MM-DD，年份未知时 UI 可用占位年份并在展示层标注仅记月日）',
    '（例如 2027-01-20，只记日期；每年只取月日）',
  ],
  ['；all_day=true 时取开始日当地 00:00:00', '；全天时取开始日当地 00:00:00'],
  [
    '区间为 [start_at, end_at)；all_day=true 时取结束日次日当地 00:00:00，null 表示同日结束',
    '区间为 [开始时间, 结束时间)；全天时取结束日次日当地 00:00:00，留空表示同日结束',
  ],
  ['缺省回退信封 created_at', '缺省回退到创建时间'],
  [
    '区别于信封 created_at，表示内容实际产生的时间。缺失时回退到信封 created_at。',
    '区别于创建时间，表示内容实际产生的时间。缺失时回退到创建时间。',
  ],
  ['created_at', '创建时间'],
  ['null 表示未置顶', '留空表示未置顶'],
  ['置顶判据为 pinned_at != null', '置顶判据为已设置置顶时间'],
  ['due_at 为无时区日期', '扣款日只记日期'],
  ['overdue 由 due_at 派生，不落库', '逾期由扣款日派生'],
];

/** 残留技术词安全兜底（ISO/RFC 序列、日期格式占位、date-only 等）。 */
const DESCRIPTION_TECH_TOKEN_PATTERN =
  /\s*(?:ISO\s*8601|RFC\s*3339|date-only|datetime|YYYY-MM-DD|MM-DD|P\d+[WYMD])\s*/gi;

export function humanizeFieldDescription(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  let text = raw.trim();
  if (!text) return undefined;
  for (const [from, to] of DESCRIPTION_REPLACEMENTS) {
    if (text.includes(from)) text = text.split(from).join(to);
  }
  // 安全兜底：任何漏网技术词直接剔除，并清理多余标点。
  text = text
    .replace(DESCRIPTION_TECH_TOKEN_PATTERN, '')
    .replace(/（\s*）|\(\s*\)/g, '')
    .replace(/；\s*；/g, '；')
    .replace(/[，、；]\s*[）)]/g, '）')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return text || undefined;
}

export function buildSchemaFormModel(specUrn: string): SchemaFormModel {
  const spec = getSpec(specUrn) ?? null;
  if (!spec) {
    return { spec: null, fields: [], requiredFields: [], mergeHints: {} };
  }

  const schema = spec.payload_schema;
  const required = schema.required ?? [];
  const properties = schema.properties ?? {};
  const fields: SchemaField[] = Object.entries(properties).map(([key, rawProp]) => {
    const prop = (rawProp ?? {}) as Record<string, unknown>;
    const enumValues = Array.isArray(prop.enum) ? prop.enum.map(String) : undefined;
    const labels = enumLabelsFor(specUrn, key);
    return {
      key,
      path: `payload.${key}`,
      label:
        typeof prop.title === 'string' && prop.title.trim()
          ? prop.title.trim()
          : (FIELD_LABEL_OVERRIDES[specUrn]?.[key] ?? FIELD_LABELS[key] ?? key),
      description: humanizeFieldDescription(prop.description),
      kind: inferFieldKind(key, prop),
      required: required.includes(key),
      enumOptions: enumValues
        ? enumValues.map((value) => ({ value, label: labels?.[value] ?? value }))
        : undefined,
      rows: key === 'content' || key === 'ocr_text' ? 7 : 4,
    };
  });

  const primaryFields: Record<string, string[]> = {
    [SPEC_URNS.TODO]: ['title', 'status', 'priority', 'due_at', 'notes', 'subtasks', 'started_at', 'completed_at', 'cancelled_at', 'reminder_at'],
    [SPEC_URNS.NOTE]: [
      'title', 'summary', 'content', 'key_points', 'category', 'status', 'aliases',
      'media_refs', 'cover_ref', 'pinned_at', 'render_mode', 'reviewed_at', 'reminder_at',
      'word_count', 'reading_minutes', 'last_edited_at',
    ],
    [SPEC_URNS.MEDIA]: ['title', 'media_kind', 'caption', 'ocr_text', 'media_refs', 'timestamps', 'extracted_meta'],
    [SPEC_URNS.IDEA]: ['title', 'status', 'content', 'trigger_context', 'next_question'],
    [SPEC_URNS.TASK]: ['title', 'status', 'permission_scope', 'content', 'summary', 'artifacts', 'logs'],
    [SPEC_URNS.CLIP]: ['title', 'source_url', 'site_name', 'content', 'key_points', 'captured_at', 'progress'],
    [SPEC_URNS.BILL]: [
      'title', 'amount', 'currency', 'billing_cycle', 'status', 'due_at',
      'category', 'account', 'auto_renew', 'reminder_at', 'notes',
    ],
    [SPEC_URNS.EVENT]: [
      'title', 'start_at', 'end_at', 'all_day', 'status', 'priority', 'location',
      'reminder_at', 'recurrence', 'content', 'key_points', 'media_refs',
      'captured_at', 'reviewed_at',
    ],
    [SPEC_URNS.CONTACT]: [
      'title', 'status', 'category', 'phone', 'email', 'organization', 'location',
      'birthday', 'anniversaries', 'reminder_at', 'summary', 'content',
      'key_points', 'media_refs',
    ],
  };
  const preferred = primaryFields[specUrn];
  if (preferred) {
    fields.sort((a, b) => {
      const ai = preferred.indexOf(a.key);
      const bi = preferred.indexOf(b.key);
      return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi);
    });
  }

  return {
    spec,
    fields,
    requiredFields: required,
    mergeHints: spec.merge_rules ?? {},
  };
}

export function getDefaultPayload(specUrn: string): Record<string, unknown> {
  switch (specUrn) {
    case SPEC_URNS.TODO:
      return { title: '', status: 'open', priority: 'medium', due_at: null, notes: '', subtasks: [] };
    case SPEC_URNS.NOTE:
      return {
        title: '', summary: '', content: '', key_points: [], category: '',
        status: 'draft', aliases: [], media_refs: [],
        cover_ref: null, pinned_at: null, render_mode: 'markdown',
        reviewed_at: null, reminder_at: null,
        word_count: 0, reading_minutes: 0, last_edited_at: null,
      };
    case SPEC_URNS.MEDIA:
      return { title: '', media_kind: 'photo', caption: '', ocr_text: '', media_refs: [], timestamps: [] };
    case SPEC_URNS.IDEA:
      return { title: '', content: '', trigger_context: '', status: 'spark', next_question: '' };
    case SPEC_URNS.TASK:
      return { title: '', content: '', status: 'queued', permission_scope: 'local_read', summary: '', artifacts: [], logs: [] };
    case SPEC_URNS.CLIP:
      return { title: '', source_url: '', content: '', key_points: [], site_name: '', captured_at: null, progress: null };
    case SPEC_URNS.BILL:
      return {
        title: '',
        amount: 0,
        currency: 'CNY',
        billing_cycle: 'one_time',
        due_at: null,
        status: 'unpaid',
        category: '',
        account: '',
        auto_renew: false,
        reminder_at: null,
        notes: '',
      };
    case SPEC_URNS.EVENT:
      return {
        title: '',
        content: '',
        status: 'scheduled',
        priority: 'medium',
        start_at: '',
        end_at: null,
        all_day: false,
        location: null,
        reminder_at: null,
        recurrence: null,
        captured_at: null,
        reviewed_at: null,
        key_points: [],
        media_refs: [],
      };
    case SPEC_URNS.CONTACT:
      return {
        title: '',
        summary: '',
        content: '',
        status: 'active',
        category: '',
        phone: null,
        email: null,
        organization: null,
        location: null,
        birthday: null,
        anniversaries: [],
        reminder_at: null,
        media_refs: [],
        key_points: [],
      };
    default: {
      // Custom / runtime specs: derive safe defaults from their schema properties.
      const spec = getSpec(specUrn);
      const defaults: Record<string, unknown> = { title: '' };
      const props = (spec?.payload_schema?.properties ?? {}) as Record<string, Record<string, unknown>>;
      for (const [key, prop] of Object.entries(props)) {
        if (key === 'title') continue;
        if (prop.type === 'boolean') defaults[key] = false;
        else if (prop.type === 'array') defaults[key] = [];
        else if (Array.isArray(prop.enum) && prop.enum.length > 0) defaults[key] = prop.enum[0];
      }
      return defaults;
    }
  }
}

export function isStringListField(key: string): boolean {
  return STRING_LIST_FIELDS.has(key);
}

export function normalizePayloadForSpec(
  specUrn: string,
  payload: Record<string, unknown>
): Record<string, unknown> {
  const defaults = getDefaultPayload(specUrn);
  const normalized: Record<string, unknown> = { ...payload };
  for (const [key, defaultValue] of Object.entries(defaults)) {
    if (normalized[key] === undefined || normalized[key] === null) {
      normalized[key] = defaultValue;
    }
  }
  return normalized;
}

export function formatFieldValue(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value, null, 2);
}

export function parseFieldValue(raw: string, kind: FieldKind): { ok: true; value: unknown } | { ok: false; error: string } {
  if (kind === 'json') {
    try {
      return { ok: true, value: JSON.parse(raw) };
    } catch {
      return { ok: false, error: 'JSON 格式无效' };
    }
  }
  return { ok: true, value: raw };
}

export function buildFieldValueMap(
  fields: SchemaField[],
  payload: Record<string, unknown>
): Record<string, unknown> {
  return Object.fromEntries(fields.map((field) => [field.key, payload[field.key]]));
}
