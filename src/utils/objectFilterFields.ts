/**
 * 对象列表筛选字段派生（R13 / Owner 反馈 2）：
 * 筛选可选字段**自动从数据级字段配置派生**（与数据字段 / 表格列完全对齐），
 * 再并入各对象类型的派生 / 计算字段（如待办「已逾期」、任务「状态/权限」、
 * 剪藏「回看」、视觉「类型/回看」、账单「支付状态」、灵感「成熟度」）。
 *
 * 不出现数据里没有的字段，也不漏字段：显示名 / 可见性 / 顺序全部来自
 * `ObjectFieldConfig`；取值统一走 `objectFilterValue`（纯函数，可单测）。
 */
import {
  SPEC_URNS,
  normalizeIdeaMaturity,
  normalizeTodoPriority,
  normalizeTodoStatus,
  type ShiguangObject,
} from '@shiguang/core';
import type { ObjectFilterField, ObjectFilterFieldType } from '../components/shared/useObjectFilters';
import type { ObjectFieldConfig } from './objectFieldConfig';
import { orderedFieldConfigItems } from './objectFieldConfig';
import { buildSchemaFormModel } from './schemaForm';
import {
  BILL_STATUS_LABELS,
  CONTACT_STATUS_LABELS,
  EVENT_STATUS_LABELS,
  MATURITY_LABELS,
  MEDIA_KIND_LABELS,
  NOTE_STATUS_LABELS,
  PERMISSION_LABELS,
  TASK_STATE_LABELS,
  TODO_STATUS_LABELS,
} from './format';

const DATE_FIELD_KEYS = new Set([
  'due_at',
  'start_at',
  'end_at',
  'reminder_at',
  'completed_at',
  'cancelled_at',
  'captured_at',
  'reviewed_at',
  'last_edited_at',
  'pinned_at',
  'birthday',
  'created_at',
  'updated_at',
]);

/** 各对象类型的派生 / 计算字段（表格列或数据派生，必须有真实取值）。 */
const DERIVED_FIELDS: Record<string, ObjectFilterField[]> = {
  [SPEC_URNS.TODO]: [
    {
      key: 'overdue',
      label: '已逾期',
      type: 'enum',
      options: [
        { value: 'overdue', label: '已逾期' },
        { value: 'upcoming', label: '未逾期' },
        { value: 'none', label: '无截止' },
      ],
    },
  ],
  [SPEC_URNS.CLIP]: [
    {
      key: 'review',
      label: '回看',
      type: 'enum',
      options: [
        { value: 'unreviewed', label: '未回看' },
        { value: 'reviewed', label: '已回看' },
      ],
    },
  ],
  [SPEC_URNS.MEDIA]: [
    {
      key: 'kind',
      label: '媒体类型',
      type: 'enum',
      options: Object.entries(MEDIA_KIND_LABELS).map(([value, label]) => ({ value, label })),
    },
    {
      key: 'reviewed',
      label: '回看',
      type: 'enum',
      options: [
        { value: 'unreviewed', label: '未回看' },
        { value: 'reviewed', label: '已回看' },
      ],
    },
  ],
  [SPEC_URNS.TASK]: [
    {
      key: 'permission',
      label: '权限范围',
      type: 'enum',
      options: Object.entries(PERMISSION_LABELS).map(([value, label]) => ({ value, label })),
    },
  ],
};

const STATUS_LABELS_BY_SPEC: Record<string, Record<string, string>> = {
  [SPEC_URNS.TODO]: TODO_STATUS_LABELS,
  [SPEC_URNS.NOTE]: NOTE_STATUS_LABELS,
  [SPEC_URNS.IDEA]: MATURITY_LABELS,
  [SPEC_URNS.TASK]: TASK_STATE_LABELS,
  [SPEC_URNS.BILL]: BILL_STATUS_LABELS,
  [SPEC_URNS.EVENT]: EVENT_STATUS_LABELS,
  [SPEC_URNS.CONTACT]: CONTACT_STATUS_LABELS,
};

const ENUM_DYNAMIC_KEYS = new Set(['category', 'organization', 'location', 'account', 'billing_cycle', 'site_name']);

function asText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(String).join(',');
  return JSON.stringify(value);
}

/** 账单派生支付状态（unpaid / paid / overdue / cancelled）。 */
function billStatusOf(obj: ShiguangObject, now: Date = new Date()): string {
  const status = typeof obj.payload?.status === 'string' ? obj.payload.status : 'unpaid';
  if (status === 'paid' || status === 'cancelled') return status;
  const due = typeof obj.payload?.due_at === 'string' ? obj.payload.due_at.trim() : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(due)) {
    const [y, m, d] = due.split('-').map(Number);
    const dueDate = new Date(y!, (m ?? 1) - 1, d ?? 1);
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (dueDate.getTime() < today.getTime()) return 'overdue';
  }
  return status;
}

/** 待办派生「已逾期」：overdue / upcoming / none。 */
export function todoOverdueState(obj: ShiguangObject, now: Date = new Date()): string {
  const due = typeof obj.payload?.due_at === 'string' ? obj.payload.due_at.trim() : '';
  if (!due) return 'none';
  const ms = Date.parse(due);
  if (!Number.isFinite(ms)) return 'none';
  const status = normalizeTodoStatus(obj.payload?.status);
  if (status !== 'open' && status !== 'in_progress') return 'upcoming';
  return ms < now.getTime() ? 'overdue' : 'upcoming';
}

function mediaKindOf(obj: ShiguangObject): string {
  const kind = typeof obj.payload?.media_kind === 'string' ? obj.payload.media_kind.trim() : '';
  return kind || 'photo';
}

function taskStateOfObject(obj: ShiguangObject): string {
  const status = typeof obj.payload?.status === 'string' ? obj.payload.status : 'queued';
  const normalized = normalizeTaskStateLocal(status);
  return normalized;
}

function normalizeTaskStateLocal(status: string): string {
  if (status === 'done') return 'completed';
  if (status === 'failed' || status === 'cancelled' || status === 'completed') return status;
  if (status === 'running' || status === 'awaiting_approval' || status === 'queued') return status;
  return 'queued';
}

/** 统一筛选取值（表格列 / 数据字段 / 派生字段一致）。 */
export function objectFilterValue(
  specUrn: string,
  obj: ShiguangObject,
  key: string,
  now: Date = new Date()
): string {
  if (key === 'tags') return (obj.tags ?? []).join(',');
  if (key === 'priority') return normalizeTodoPriority(obj.payload?.priority);
  if (key === 'spec_urn') return obj.spec_urn;
  if (specUrn === SPEC_URNS.TODO) {
    if (key === 'overdue') return todoOverdueState(obj, now);
    if (key === 'status') return normalizeTodoStatus(obj.payload?.status);
  }
  if (specUrn === SPEC_URNS.BILL && key === 'status') return billStatusOf(obj, now);
  if (specUrn === SPEC_URNS.CLIP) {
    if (key === 'review') {
      return typeof obj.payload?.reviewed_at === 'string' && obj.payload.reviewed_at
        ? 'reviewed'
        : 'unreviewed';
    }
  }
  if (specUrn === SPEC_URNS.MEDIA) {
    if (key === 'kind') return mediaKindOf(obj);
    if (key === 'reviewed') {
      return typeof obj.payload?.reviewed_at === 'string' && obj.payload.reviewed_at
        ? 'reviewed'
        : 'unreviewed';
    }
  }
  if (specUrn === SPEC_URNS.TASK) {
    if (key === 'state' || key === 'status') return taskStateOfObject(obj);
    if (key === 'permission') {
      const scope = obj.payload?.permission_scope;
      return typeof scope === 'string' ? scope : '';
    }
  }
  if (specUrn === SPEC_URNS.IDEA && key === 'status') {
    return normalizeIdeaMaturity(obj.payload?.status);
  }
  return asText(obj.payload?.[key]);
}

function enumOptionsFromSchema(specUrn: string, key: string): Array<{ value: string; label: string }> | null {
  const model = buildSchemaFormModel(specUrn);
  const field = model.fields.find((entry) => entry.key === key);
  if (field?.enumOptions && field.enumOptions.length > 0) return field.enumOptions;
  const labels = key === 'status' ? STATUS_LABELS_BY_SPEC[specUrn] : undefined;
  if (labels) return Object.entries(labels).map(([value, label]) => ({ value, label }));
  return null;
}

function dynamicOptions(objects: readonly ShiguangObject[], key: string): Array<{ value: string; label: string }> {
  const values = new Set<string>();
  for (const obj of objects) {
    if (key === 'tags') continue;
    const text = asText(obj.payload?.[key]).trim();
    if (text) values.add(text);
  }
  return Array.from(values)
    .sort((a, b) => a.localeCompare(b, 'zh-CN'))
    .map((value) => ({ value, label: value }));
}

function fieldTypeFor(
  _specUrn: string,
  key: string,
  enumOptions: Array<{ value: string; label: string }> | null
): ObjectFilterFieldType {
  if (key === 'tags') return 'tags';
  if (key === 'all_day' || key === 'auto_renew' || key === 'is_self') return 'enum';
  if (DATE_FIELD_KEYS.has(key)) return 'date';
  if (enumOptions || ENUM_DYNAMIC_KEYS.has(key)) return 'enum';
  return 'text';
}

/**
 * 由数据级字段配置 + 派生字段生成某对象类型的筛选字段清单：
 * - 只取配置里 `visible !== false` 的字段（与列表/表格列对齐），显示名与顺序同配置；
 * - 派生字段追加在后（同名则以派生定义覆盖，如账单 status / 媒体 kind）。
 */
export function buildObjectFilterFields(
  specUrn: string,
  config: ObjectFieldConfig,
  objects: readonly ShiguangObject[] = []
): ObjectFilterField[] {
  const fields: ObjectFilterField[] = [];
  const seen = new Set<string>();
  const items = orderedFieldConfigItems(config).filter(
    (item) => item.key === 'title' || item.visible !== false
  );
  for (const item of items) {
    const schemaKey = item.key;
    // 任务表的派生状态列 key 为 state（与表格列 / 看板一致）。
    const key = specUrn === SPEC_URNS.TASK && schemaKey === 'status' ? 'state' : schemaKey;
    if (seen.has(key)) continue;
    seen.add(key);
    if (key === 'avatar_ref' || key === 'media_refs' || key === 'cover_ref') continue;
    if (key === 'all_day' || key === 'auto_renew' || key === 'is_self') {
      fields.push({
        key,
        label: item.label,
        type: 'enum',
        options: [
          { value: 'true', label: '是' },
          { value: 'false', label: '否' },
        ],
      });
      continue;
    }
    let options: Array<{ value: string; label: string }> = [];
    if (key === 'tags') {
      options = dynamicOptions(objects, 'tags');
    } else if (schemaKey === 'status' || schemaKey === 'priority' || schemaKey === 'billing_cycle') {
      options = enumOptionsFromSchema(specUrn, schemaKey) ?? [];
    } else if (ENUM_DYNAMIC_KEYS.has(key)) {
      options = dynamicOptions(objects, key);
    } else {
      // 自定义对象：schema 声明了 enum 的字段自动成为枚举下拉。
      options = enumOptionsFromSchema(specUrn, schemaKey) ?? [];
    }
    const type = fieldTypeFor(specUrn, key, options.length > 0 ? options : null);
    fields.push({ key, label: item.label, type, options });
  }
  // 信封级「标签」字段：不在 payload schema 里，但所有列表/表格都有标签列 → 必进筛选。
  if (!seen.has('tags')) {
    fields.push({
      key: 'tags',
      label: '标签',
      type: 'tags',
      options: dynamicOptions(objects, 'tags'),
    });
    seen.add('tags');
  }
  for (const derived of DERIVED_FIELDS[specUrn] ?? []) {
    // 同名基字段被派生定义覆盖（保留显示名）。
    const idx = fields.findIndex((field) => field.key === derived.key);
    if (idx >= 0) {
      fields[idx] = { ...derived, label: fields[idx]!.label };
    } else if (!seen.has(derived.key)) {
      fields.push(derived);
      seen.add(derived.key);
    }
  }
  // 待办状态额外补「未完成（active）」聚合项（保留表头/看板口径一致）。
  if (specUrn === SPEC_URNS.TODO) {
    const status = fields.find((field) => field.key === 'status');
    if (status && !status.options.some((opt) => opt.value === 'active')) {
      status.options = [
        { value: 'active', label: '未完成' },
        ...status.options.filter((opt) => opt.value !== 'open' && opt.value !== 'in_progress'),
        ...status.options.filter((opt) => opt.value === 'open' || opt.value === 'in_progress'),
      ];
    }
  }
  return fields;
}
