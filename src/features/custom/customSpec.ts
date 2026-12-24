/**
 * Declarative custom object recipe generator (ADR-005 定稿 §4).
 *
 * Turns the settings wizard input (display name + field rows) into a valid
 * `SpecDefinition` with `urn:shiguang:object:custom:<slug>:1`, covering all
 * payload properties in merge_rules and search_index. Pure function →
 * unit-testable. Field types are capped at the arbitrated six
 * (text / number / money / date / enum / boolean):
 * - 文本 / 枚举 → body_fields（进正文检索）
 * - 数值 / 金额 / 日期 / 布尔 → 仅 facet_fields（不进正文索引）
 */
import type { SpecDefinition } from '@shiguang/core';
import { CUSTOM_SPEC_MAX_FIELDS, CUSTOM_SPEC_MAX_TITLE } from '@shiguang/core';
import { buildCustomSpecUrn } from '../../utils/objectMenu';

export const CUSTOM_FIELD_TYPES = [
  'text',
  'number',
  'money',
  'date',
  'enum',
  'boolean',
] as const;

export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

export const CUSTOM_FIELD_TYPE_LABELS: Record<CustomFieldType, string> = {
  text: '文本',
  number: '数值',
  money: '金额',
  date: '日期',
  enum: '枚举',
  boolean: '布尔',
};

/** 文本/枚举进 body_fields；其余仅 facet_fields（ADR-005 定稿 §4.5）。 */
const BODY_FIELD_TYPES = new Set<CustomFieldType>(['text', 'enum']);
const FACET_FIELD_TYPES = new Set<CustomFieldType>(['number', 'money', 'date', 'boolean']);

export interface CustomFieldDraft {
  /** Payload property key (ASCII identifier). */
  name: string;
  /** Display label shown in forms / tables. */
  label: string;
  type: CustomFieldType;
  /** Only for `enum`: allowed values. */
  options?: string[];
}

export interface CustomSpecInput {
  name: string;
  /** Optional explicit slug; otherwise derived from the display name. */
  slug?: string;
  description?: string;
  fields: CustomFieldDraft[];
}

const FIELD_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

function simpleHash(text: string): string {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  }
  return hash.toString(36);
}

export function slugifyCustomSpecName(name: string, override?: string): string {
  const source = (override ?? '').trim() || name.trim();
  let slug = source
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slug) slug = `obj-${simpleHash(name.trim() || 'custom')}`;
  return slug;
}

function fieldProperty(field: CustomFieldDraft): Record<string, unknown> {
  const label = field.label.trim() || field.name;
  switch (field.type) {
    case 'number':
      return { type: 'number', title: label, description: label };
    case 'money':
      return {
        type: 'number',
        format: 'money',
        minimum: 0,
        multipleOf: 0.01,
        title: label,
        description: label,
      };
    case 'enum':
      return {
        type: 'string',
        enum: (field.options ?? []).map((option) => option.trim()).filter(Boolean),
        title: label,
        description: label,
      };
    case 'boolean':
      return { type: 'boolean', title: label, description: label };
    case 'date':
      return { type: 'string', format: 'date', title: label, description: label };
    case 'text':
    default:
      return { type: 'string', title: label, description: label };
  }
}

/**
 * Generates a custom `SpecDefinition`. Pass existing spec URNs so slug
 * collisions get a deterministic numeric suffix instead of replacing a spec.
 */
export function generateCustomSpec(
  input: CustomSpecInput,
  existingUrns: readonly string[] = []
): SpecDefinition {
  const name = input.name.trim();
  if (!name) throw new Error('请输入对象显示名');
  if (name.length > CUSTOM_SPEC_MAX_TITLE) {
    throw new Error(`对象显示名不能超过 ${CUSTOM_SPEC_MAX_TITLE} 字`);
  }
  if (!Array.isArray(input.fields) || input.fields.length === 0) {
    throw new Error('请至少添加一个字段');
  }
  if (input.fields.length + 1 > CUSTOM_SPEC_MAX_FIELDS) {
    throw new Error(`字段数不能超过 ${CUSTOM_SPEC_MAX_FIELDS - 1} 个（不含 title）`);
  }

  const seenNames = new Set<string>(['title']);
  const cleanFields: CustomFieldDraft[] = [];
  for (const raw of input.fields) {
    const fieldName = raw.name.trim();
    if (!FIELD_NAME_RE.test(fieldName)) {
      throw new Error(`字段名「${fieldName || '未填写'}」无效：请使用字母开头的英文字母/数字/下划线`);
    }
    if (fieldName === 'title') throw new Error('字段名 title 已保留为标题，请换一个名称');
    if (seenNames.has(fieldName)) throw new Error(`字段名「${fieldName}」重复`);
    if (!(CUSTOM_FIELD_TYPES as readonly string[]).includes(raw.type)) {
      throw new Error(`字段「${fieldName}」的类型无效（仅支持 ${CUSTOM_FIELD_TYPES.join('/')}）`);
    }
    const options = (raw.options ?? []).map((option) => option.trim()).filter(Boolean);
    if (raw.type === 'enum' && options.length === 0) {
      throw new Error(`枚举字段「${fieldName}」至少需要一个选项`);
    }
    seenNames.add(fieldName);
    cleanFields.push({
      name: fieldName,
      label: raw.label.trim() || fieldName,
      type: raw.type,
      options: raw.type === 'enum' ? Array.from(new Set(options)) : undefined,
    });
  }

  const baseSlug = slugifyCustomSpecName(name, input.slug);
  const taken = new Set(existingUrns);
  let slug = baseSlug;
  let suffix = 2;
  while (taken.has(buildCustomSpecUrn(slug))) {
    slug = `${baseSlug}-${suffix}`;
    suffix += 1;
  }

  const properties: Record<string, unknown> = {
    title: { type: 'string', title: '标题', description: `${name}标题` },
  };
  const mergeRules: Record<string, string> = { title: 'lww' };
  const bodyFields: string[] = [];
  const facetFields: string[] = [];
  for (const field of cleanFields) {
    properties[field.name] = fieldProperty(field);
    mergeRules[field.name] = 'lww';
    if (BODY_FIELD_TYPES.has(field.type)) bodyFields.push(field.name);
    if (FACET_FIELD_TYPES.has(field.type)) facetFields.push(field.name);
  }

  return {
    spec_urn: buildCustomSpecUrn(slug),
    schema_version: '1.0.0',
    title: name,
    description: input.description?.trim() || `用户自定义对象：${name}`,
    payload_schema: {
      type: 'object',
      required: ['title'],
      properties,
      additionalProperties: true,
    },
    actions: [
      { name: 'edit', label: '编辑字段', mode: 'sync', permission: 'local_write' },
    ],
    search_index: {
      title_field: 'title',
      body_fields: bodyFields,
      facet_fields: facetFields,
    },
    merge_rules: mergeRules as SpecDefinition['merge_rules'],
  };
}
