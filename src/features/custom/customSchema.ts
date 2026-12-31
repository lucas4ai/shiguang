/**
 * 自定义对象 schema 通用工厂（architecture-v3 §3.2 · design.md §24 · Item 137 / Item 149 阶段 1B）。
 *
 * 任意 `custom_specs` 配方 → `ObjectViewSchema`（纯函数，可由单测直接构造配方验证）：
 * - 字段映射：string → text、format=date → date、format=date-time → datetime、
 *   enum → enum + options（中文标签 + 语义色，**不再标 `writable: false`**——只读能力由
 *   `writableFields: []` + 无 `writeField` 表达，枚举仍可作分组维度）、array(string) → tags、
 *   **array（items 为 number / boolean / enum / object 等非 string）不再返回 null** → tags（可读 label，
 *   不丢列）、number/integer → number、format=money → money、boolean → bool、
 *   format=textarea/longtext/markdown（或 content/notes/summary 等长文键）→ longtext；
 * - 标题字段 `title` 恒首列；信封标签 field `tags` 缺省补齐；
 * - 搜索补充 `searchText`：全部字段显示文本（数字 / 金额 / 布尔 / 枚举中文 / 日期） + payload 原始标量
 *   （旧 GenericObjectView 搜索全部值的行为，design.md §24.5.1）；
 * - 只读对象：`writableFields: []`（看板 / inline 编辑不可写，但枚举 / 分组维度不禁用）；
 * - 默认视图集 `['table']`；派生筛选（filterOnlyFields）：`has_tags`（有标签）；
 * - 时间线 / 动态：第一个 date/datetime 字段（缺省回退 `updated_at`）。
 */
import type { ReactNode } from 'react';
import type { ShiguangObject, SpecDefinition } from '@shiguang/core';
import type { ObjectViewSchema, ViewFieldDef } from '../../components/dataview/types';
import { fieldDisplay, type FieldDef, type FieldOption, type FieldKind } from '../../utils/fieldDisplay';
import type { StatusTone } from '../../design/designTokens';
import { fieldLabelFor } from '../../utils/schemaForm';

const ENUM_TONES: readonly StatusTone[] = ['neutral', 'info', 'success', 'warning', 'danger'];

/** 长文键（无 format 标注时也按 longtext 展示，避免整段塞进表格单元格）。 */
const LONG_TEXT_KEYS = new Set(['content', 'notes', 'summary', 'description', 'ocr_text', 'caption']);

export const CUSTOM_SCHEMA_KIND_BY_TYPE: Record<string, FieldKind> = {
  string: 'text',
  number: 'number',
  integer: 'number',
  boolean: 'bool',
};

function propLabel(spec: SpecDefinition, key: string, prop: Record<string, unknown>): string {
  if (typeof prop.title === 'string' && prop.title.trim()) return prop.title.trim();
  const fallback = fieldLabelFor(spec.spec_urn, key);
  return fallback && fallback !== key ? fallback : key;
}

function enumOptionsOf(prop: Record<string, unknown>): FieldOption[] {
  const raw = Array.isArray(prop.enum) ? prop.enum : [];
  const out: FieldOption[] = [];
  raw.forEach((item, index) => {
    const value = String(item);
    if (!value || out.some((opt) => opt.value === value)) return;
    out.push({ value, label: value, tone: ENUM_TONES[index % ENUM_TONES.length] });
  });
  return out;
}

export interface CustomFieldSpec {
  key: string;
  label: string;
  kind: FieldKind;
  options?: FieldOption[];
  maxChars?: number;
}

/** 单个 JSON Schema property → schema 字段（仅 object 等不可读类型返回 null）。 */
export function customFieldFromProperty(
  spec: SpecDefinition,
  key: string,
  rawProp: unknown
): CustomFieldSpec | null {
  if (key === 'title') return null;
  const prop =
    rawProp && typeof rawProp === 'object' && !Array.isArray(rawProp)
      ? (rawProp as Record<string, unknown>)
      : {};
  const label = propLabel(spec, key, prop);
  const format = typeof prop.format === 'string' ? prop.format.toLowerCase() : '';
  const type = typeof prop.type === 'string' ? prop.type : Array.isArray(prop.type) ? String(prop.type[0]) : '';

  if (type === 'array') {
    // 数组字段一律保留为可读标签列（string / number / boolean / enum / object items 都不丢）。
    return { key, label, kind: 'tags' };
  }
  if (type === 'number' || type === 'integer') {
    if (format === 'money') return { key, label, kind: 'money' };
    return { key, label, kind: 'number' };
  }
  if (type === 'boolean') {
    return { key, label, kind: 'bool' };
  }
  if (type === 'string' || type === '') {
    const enumOptions = enumOptionsOf(prop);
    if (enumOptions.length > 0) {
      return { key, label, kind: 'enum', options: enumOptions };
    }
    if (format === 'date') return { key, label, kind: 'date' };
    if (format === 'date-time' || format === 'datetime') return { key, label, kind: 'datetime' };
    if (format === 'textarea' || format === 'longtext' || format === 'markdown') {
      return { key, label, kind: 'longtext', maxChars: 60 };
    }
    if (LONG_TEXT_KEYS.has(key)) return { key, label, kind: 'longtext', maxChars: 60 };
    if (key === 'tags') return { key, label, kind: 'tags' };
    return { key, label, kind: 'text' };
  }
  return null;
}

/** 配方签名：字段增删 / 改名 / 改类型后用于 memo 缓存失效（GenericObjectView）。 */
export function customSpecSignature(spec: SpecDefinition | null | undefined): string {
  if (!spec) return 'missing';
  const properties = spec.payload_schema?.properties ?? {};
  const parts = Object.keys(properties).map((key) => {
    const prop = properties[key] as Record<string, unknown> | undefined;
    const format = prop && typeof prop.format === 'string' ? prop.format : '';
    const enumValues = Array.isArray(prop?.enum) ? prop!.enum.map(String).join(',') : '';
    const title = prop && typeof prop.title === 'string' ? prop.title : '';
    const type = prop && typeof prop.type === 'string' ? prop.type : '';
    const items = prop && prop.items && typeof prop.items === 'object'
      ? String((prop.items as Record<string, unknown>).type ?? '')
      : '';
    return `${key}:${type}:${items}:${format}:${title}:${enumValues}`;
  });
  return `${spec.spec_urn}|${spec.title ?? ''}|${parts.join(';')}`;
}

function flattenValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (Array.isArray(value)) {
    return value.map(flattenValue).filter(Boolean).join(' ');
  }
  if (typeof value === 'object') {
    return Object.values(value as Record<string, unknown>)
      .map(flattenValue)
      .filter(Boolean)
      .join(' ');
  }
  return '';
}

export function buildCustomSchema(
  spec: SpecDefinition | null | undefined,
  options: { specUrn?: string; renderCover?: (obj: ShiguangObject) => ReactNode } = {}
): ObjectViewSchema<ShiguangObject> {
  const specUrn = spec?.spec_urn ?? options.specUrn ?? 'urn:shiguang:object:custom:unknown:1';
  const label = spec?.title?.trim() || '自定义对象';
  const fields: ViewFieldDef<ShiguangObject>[] = [
    { key: 'title', label: '标题', kind: 'text', width: 260 },
  ];
  const properties = spec?.payload_schema?.properties ?? {};
  for (const [key, rawProp] of Object.entries(properties)) {
    if (key === 'title' || !spec) continue;
    const mapped = customFieldFromProperty(spec, key, rawProp);
    if (!mapped) continue;
    if (fields.some((field) => field.key === mapped.key)) continue;
    fields.push({
      key: mapped.key,
      label: mapped.label,
      kind: mapped.kind,
      ...(mapped.options ? { options: mapped.options } : {}),
      ...(mapped.kind === 'longtext' ? { maxChars: mapped.maxChars ?? 60 } : {}),
    });
  }
  if (!fields.some((field) => field.key === 'tags')) {
    fields.push({ key: 'tags', label: '标签', kind: 'tags', width: 150 });
  }
  fields.push({
    key: 'updated_at',
    label: '更新时间',
    kind: 'datetime',
    defaultHidden: true,
    width: 140,
  });

  const enumFields = fields.filter((field) => field.kind === 'enum' && (field.options?.length ?? 0) > 0);
  const enumField = enumFields[0];
  const dateField = fields.find((field) => field.kind === 'date' || field.kind === 'datetime');
  const getTitle = (obj: ShiguangObject) => {
    const title = obj.payload?.title ?? obj.payload?.name;
    return typeof title === 'string' && title.trim() ? title : '未命名';
  };
  return {
    specUrn,
    label,
    getId: (obj) => obj.object_id,
    getTitle,
    getUpdatedAt: (obj) => String(obj.updated_at ?? ''),
    boardField: enumField?.key,
    timelineField: dateField?.key ?? 'updated_at',
    feedField: 'updated_at',
    fields,
    filterOnlyFields: [
      {
        key: 'has_tags',
        label: '有标签',
        kind: 'derived',
        writable: false,
        display: (obj) => (Array.isArray(obj.tags) ? obj.tags.length > 0 : false),
      },
    ],
    defaultViews: ['table'],
    // 只读对象（无字段写入口）：可写集合为空，但枚举 / 分组维度不禁用（§24.8.1）。
    writableFields: [],
    groupableFields: enumFields.map((field) => field.key),
    // 搜索补充：全部字段显示文本（数字 / 金额 / 布尔 / 枚举中文 / 日期）+ payload 原始标量。
    searchText: (obj) => {
      const parts: string[] = [];
      for (const def of fields) {
        if (def.key === 'title') continue;
        const value = def.display
          ? def.display(obj)
          : def.key === 'tags'
            ? obj.tags
            : def.key === 'updated_at'
              ? obj.updated_at
              : obj.payload?.[def.key];
        const text = fieldDisplay(def as unknown as FieldDef, value, {}).text;
        if (text && text !== '—' && text !== '未设置') parts.push(text);
      }
      const payload = (obj.payload ?? {}) as Record<string, unknown>;
      for (const [key, value] of Object.entries(payload)) {
        if (key === 'title') continue;
        const flat = flattenValue(value);
        if (flat) parts.push(flat);
      }
      if (Array.isArray(obj.tags) && obj.tags.length > 0) {
        parts.push(obj.tags.map(flattenValue).filter(Boolean).join(' '));
      }
      return parts.join(' ');
    },
    ...(options.renderCover ? { renderCover: options.renderCover } : {}),
  };
}
