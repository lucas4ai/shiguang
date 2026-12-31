/**
 * AppFlowy 风格视图配置模型（item 126，概念参考 AppFlowy DatabaseView）。
 *
 * AppFlowy 的核心抽象是「同一份数据 + 多个视图」，每个视图独立持有
 * layout / sorts / filters / group / field visibility；本模块用项目现有
 * 类型（`ObjectFilterField` / `ObjectFilterCondition` / `matchesFilterState`）
 * 落成本地纯函数模型，不引入 Flutter / Rust 代码或新依赖。
 *
 * 状态通过仓库 `meta` 集合的 `appflowy_views_v1` 键持久化（见 `useAppFlowyViews`），
 * 既有默认视图与 `shiguang_view_<specUrn>` 的选择语义完全不变：自定义视图 id
 * 统一 `af_` 前缀，追加在现有视图列表之后。
 */
import type { ShiguangObject } from '@shiguang/core';
import {
  matchesFilterState,
  operatorsForField,
  type ObjectFilterCondition,
  type ObjectFilterField,
  type ObjectFilterOperator,
} from '../../components/shared/useObjectFilters';
import { objectFilterValue } from '../../utils/objectFilterFields';
import { getObjectTitle } from '../../utils/format';

export const APPFLOWY_VIEW_TYPES = [
  'grid',
  'gallery',
  'list',
  'feed',
  'board',
  'timeline',
] as const;

export type AppFlowyViewType = (typeof APPFLOWY_VIEW_TYPES)[number];

export const APPFLOWY_VIEW_LABELS: Record<AppFlowyViewType, string> = {
  grid: '网格',
  gallery: '画廊',
  list: '列表',
  feed: '动态',
  board: '看板',
  timeline: '时间线',
};

export interface AppFlowySortRule {
  id: string;
  field: string;
  direction: 'asc' | 'desc';
}

export interface AppFlowyViewSettings {
  /** 隐藏字段 key（标题主列恒显示）。 */
  hiddenFields: string[];
  /** 字段顺序（缺省按字段配置顺序）。 */
  fieldOrder: string[];
  /** 看板 / 时间线泳道的分组字段。 */
  groupBy: string;
  /** 动态 / 时间线的时间轴字段。 */
  dateField: string;
  /** 画廊 / 列表 / 看板卡片尺寸。 */
  cardSize: 'compact' | 'comfortable';
}

export interface AppFlowyView {
  id: string;
  name: string;
  type: AppFlowyViewType;
  sorts: AppFlowySortRule[];
  filters: ObjectFilterCondition[];
  combinator: 'and' | 'or';
  /** 当前视图内即时搜索（不持久化到搜索历史，随视图保存）。 */
  search: string;
  settings: AppFlowyViewSettings;
  createdAt: string;
}

export interface AppFlowyViewsState {
  version: 1;
  /** key = specUrn，value = 该对象类型的自定义视图列表。 */
  views: Record<string, AppFlowyView[]>;
}

export const APPFLOWY_VIEWS_META_KEY = 'appflowy_views_v1';

export type FieldValueGetter = (obj: ShiguangObject, key: string) => string;

export function defaultFieldValueGetter(specUrn: string): FieldValueGetter {
  return (obj, key) => {
    const value = objectFilterValue(specUrn, obj, key);
    if (value) return value;
    if (key === 'title') return getObjectTitle(obj);
    // 信封级字段（created_at / updated_at 等）不在 payload 里，需回退到对象顶层。
    const envelope = obj as unknown as Record<string, unknown>;
    if (key in envelope) {
      const raw = envelope[key];
      return raw === null || raw === undefined ? '' : String(raw);
    }
    return '';
  };
}

export function emptyAppFlowyViewsState(): AppFlowyViewsState {
  return { version: 1, views: {} };
}

function isViewType(value: unknown): value is AppFlowyViewType {
  return typeof value === 'string' && (APPFLOWY_VIEW_TYPES as readonly string[]).includes(value);
}

function normalizeSortRule(raw: unknown, fields: readonly ObjectFilterField[]): AppFlowySortRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const field = typeof rec.field === 'string' ? rec.field : '';
  if (!field || !fields.some((f) => f.key === field)) return null;
  return {
    id: typeof rec.id === 'string' && rec.id ? rec.id : `sort_${field}`,
    field,
    direction: rec.direction === 'desc' ? 'desc' : 'asc',
  };
}

function normalizeCondition(raw: unknown, fields: readonly ObjectFilterField[]): ObjectFilterCondition | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const field = fields.find((f) => f.key === rec.field);
  if (!field) return null;
  const allowed = operatorsForField(field);
  const op: ObjectFilterOperator =
    typeof rec.op === 'string' && (allowed as string[]).includes(rec.op)
      ? (rec.op as ObjectFilterOperator)
      : allowed[0]!;
  return {
    id: typeof rec.id === 'string' && rec.id ? rec.id : `fc_${field.key}_${op}`,
    field: field.key,
    op,
    value: typeof rec.value === 'string' ? rec.value : '',
  };
}

function normalizeSettings(raw: unknown, fields: readonly ObjectFilterField[]): AppFlowyViewSettings {
  const defaults = defaultViewSettings(fields);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaults;
  const rec = raw as Record<string, unknown>;
  const keys = new Set(fields.map((f) => f.key));
  const hiddenFields = Array.isArray(rec.hiddenFields)
    ? rec.hiddenFields.filter((k): k is string => typeof k === 'string' && keys.has(k))
    : defaults.hiddenFields;
  const fieldOrder = Array.isArray(rec.fieldOrder)
    ? rec.fieldOrder.filter((k): k is string => typeof k === 'string' && keys.has(k))
    : defaults.fieldOrder;
  return {
    hiddenFields,
    fieldOrder: [...new Set([...fieldOrder, ...fields.map((f) => f.key)])],
    groupBy: typeof rec.groupBy === 'string' && keys.has(rec.groupBy) ? rec.groupBy : defaults.groupBy,
    dateField: typeof rec.dateField === 'string' && keys.has(rec.dateField) ? rec.dateField : defaults.dateField,
    cardSize: rec.cardSize === 'compact' ? 'compact' : 'comfortable',
  };
}

function normalizeView(raw: unknown, fields: readonly ObjectFilterField[]): AppFlowyView | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.id !== 'string' || !rec.id.startsWith('af_')) return null;
  if (!isViewType(rec.type)) return null;
  const sorts = Array.isArray(rec.sorts)
    ? rec.sorts.map((s) => normalizeSortRule(s, fields)).filter((s): s is AppFlowySortRule => Boolean(s))
    : [];
  const filters = Array.isArray(rec.filters)
    ? rec.filters.map((c) => normalizeCondition(c, fields)).filter((c): c is ObjectFilterCondition => Boolean(c))
    : [];
  return {
    id: rec.id,
    name: typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : APPFLOWY_VIEW_LABELS[rec.type],
    type: rec.type,
    sorts,
    filters,
    combinator: rec.combinator === 'or' ? 'or' : 'and',
    search: typeof rec.search === 'string' ? rec.search : '',
    settings: normalizeSettings(rec.settings, fields),
    createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : '',
  };
}

/** 宽容解析持久化 meta；字段配置变更后失效的 sort/filter/group 自动归一化。 */
export function normalizeViewsState(
  raw: unknown,
  fieldsBySpec: Record<string, readonly ObjectFilterField[]> = {}
): AppFlowyViewsState {
  const empty = emptyAppFlowyViewsState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return empty;
  const rec = raw as Record<string, unknown>;
  if (!rec.views || typeof rec.views !== 'object' || Array.isArray(rec.views)) return empty;
  const views: Record<string, AppFlowyView[]> = {};
  for (const [specUrn, list] of Object.entries(rec.views as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const fields = fieldsBySpec[specUrn] ?? [];
    const normalized = list
      .map((item) => normalizeView(item, fields))
      .filter((item): item is AppFlowyView => Boolean(item));
    if (normalized.length > 0) views[specUrn] = normalized;
  }
  return { version: 1, views };
}

/** 按字段类型给出合理的分组 / 日期轴默认字段。 */
export function defaultViewSettings(fields: readonly ObjectFilterField[]): AppFlowyViewSettings {
  const keys = fields.map((f) => f.key);
  const groupBy =
    keys.find((key) => key === 'status') ??
    fields.find((f) => f.type === 'enum')?.key ??
    keys.find((key) => key === 'category' || key === 'priority') ??
    keys[0] ??
    'status';
  const dateField =
    keys.find((key) => key === 'due_at') ??
    keys.find((key) => key === 'updated_at') ??
    keys.find((key) => key === 'created_at') ??
    fields.find((f) => f.type === 'date')?.key ??
    'updated_at';
  return {
    hiddenFields: [],
    fieldOrder: [...keys],
    groupBy,
    dateField,
    cardSize: 'comfortable',
  };
}

function nextId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/** 手动新增视图；`copyFrom` 存在时复制排序 / 筛选 / 字段显隐与顺序 / 分组配置。 */
export function createAppFlowyView(input: {
  name: string;
  type: AppFlowyViewType;
  fields: readonly ObjectFilterField[];
  copyFrom?: AppFlowyView | null;
}): AppFlowyView {
  const name = input.name.trim() || APPFLOWY_VIEW_LABELS[input.type];
  const defaults = defaultViewSettings(input.fields);
  const source = input.copyFrom;
  return {
    id: nextId('af'),
    name,
    type: input.type,
    sorts: source ? source.sorts.map((s) => ({ ...s, id: nextId('sort') })) : [],
    filters: source ? source.filters.map((c) => ({ ...c, id: nextId('fc') })) : [],
    combinator: source?.combinator ?? 'and',
    search: source?.search ?? '',
    settings: source
      ? {
          ...source.settings,
          hiddenFields: [...source.settings.hiddenFields],
          fieldOrder: [...source.settings.fieldOrder],
          groupBy: source.settings.groupBy || defaults.groupBy,
          dateField: source.settings.dateField || defaults.dateField,
        }
      : defaults,
    createdAt: new Date().toISOString(),
  };
}

/** 按视图 settings 排列并过滤字段（主列恒保留）。 */
export function orderedVisibleFields(
  fields: readonly ObjectFilterField[],
  settings: AppFlowyViewSettings
): ObjectFilterField[] {
  const order = settings.fieldOrder;
  const sorted = [...fields].sort((a, b) => {
    const ia = order.indexOf(a.key);
    const ib = order.indexOf(b.key);
    return (ia < 0 ? Number.MAX_SAFE_INTEGER : ia) - (ib < 0 ? Number.MAX_SAFE_INTEGER : ib);
  });
  const hidden = new Set(settings.hiddenFields);
  return sorted.filter((field, index) => index === 0 || !hidden.has(field.key));
}

function compareFieldValues(a: string, b: string): number {
  const left = a.trim();
  const right = b.trim();
  if (!left || !right) return left ? -1 : right ? 1 : 0;
  const na = Number(left);
  const nb = Number(right);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  return left.localeCompare(right, 'zh-CN', { numeric: true, sensitivity: 'base' });
}

/** 过滤 + 即时搜索 + 多字段排序（稳定排序；空值恒置末尾）。 */
export function applyAppFlowyView(
  objects: readonly ShiguangObject[],
  view: AppFlowyView,
  fields: readonly ObjectFilterField[],
  getFieldValue: FieldValueGetter = () => ''
): ShiguangObject[] {
  const fieldKeys = fields.map((f) => f.key);
  const filtered = objects.filter((obj) => {
    if (!matchesFilterState(
      obj,
      { combinator: view.combinator, conditions: view.filters },
      getFieldValue
    )) return false;
    const needle = view.search.trim().toLowerCase();
    if (!needle) return true;
    const haystack = [
      getObjectTitle(obj),
      (obj.tags ?? []).join(' '),
      ...fieldKeys.map((key) => getFieldValue(obj, key)),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(needle);
  });
  if (view.sorts.length === 0) return filtered;
  const indexed = filtered.map((obj, index) => ({ obj, index }));
  indexed.sort((a, b) => {
    for (const rule of view.sorts) {
      const av = getFieldValue(a.obj, rule.field);
      const bv = getFieldValue(b.obj, rule.field);
      const cmp = compareFieldValues(av, bv);
      if (cmp !== 0) return rule.direction === 'desc' ? -cmp : cmp;
    }
    return a.index - b.index;
  });
  return indexed.map((entry) => entry.obj);
}

export interface AppFlowyGroup<T> {
  key: string;
  label: string;
  items: T[];
}

/**
 * 按字段值分组（看板列 / 时间线泳道 / 动态日期段）。
 * 枚举字段按 `fields` 中 options 顺序排布，其余按首次出现顺序；空值归入「未分类」。
 */
export function groupAppFlowyObjects<T extends ShiguangObject>(
  objects: readonly T[],
  fieldKey: string,
  fields: readonly ObjectFilterField[],
  getFieldValue: FieldValueGetter = () => ''
): AppFlowyGroup<T>[] {
  const field = fields.find((f) => f.key === fieldKey);
  const optionOrder = (field?.options ?? []).map((opt) => opt.value);
  const buckets = new Map<string, T[]>();
  for (const obj of objects) {
    const raw = getFieldValue(obj, fieldKey).trim();
    const key = raw || '__empty__';
    const list = buckets.get(key);
    if (list) list.push(obj);
    else buckets.set(key, [obj]);
  }
  const labels = new Map<string, string>((field?.options ?? []).map((opt) => [opt.value, opt.label]));
  const keys = [...buckets.keys()].sort((a, b) => {
    if (a === '__empty__') return 1;
    if (b === '__empty__') return -1;
    const ia = optionOrder.indexOf(a);
    const ib = optionOrder.indexOf(b);
    if (ia >= 0 || ib >= 0) {
      return (ia < 0 ? Number.MAX_SAFE_INTEGER : ia) - (ib < 0 ? Number.MAX_SAFE_INTEGER : ib);
    }
    return a.localeCompare(b, 'zh-CN');
  });
  return keys.map((key) => ({
    key,
    label: key === '__empty__' ? '未分类' : (labels.get(key) ?? key),
    items: buckets.get(key) ?? [],
  }));
}

/** 从对象取日期字段的可读日键（YYYY-MM-DD / YYYY-MM，供动态与时间线轴使用）。 */
export function dateBucketOf(
  obj: ShiguangObject,
  dateField: string,
  byMonth: boolean,
  getFieldValue: FieldValueGetter = () => ''
): string {
  const raw = getFieldValue(obj, dateField).trim();
  const parsed = raw ? new Date(raw) : new Date(NaN);
  if (Number.isNaN(parsed.getTime())) return '未设置日期';
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  return byMonth ? `${year}-${month}` : `${year}-${month}-${day}`;
}

/** 动态 / 时间线按日期分桶（日期倒序，未设置日期置末）。 */
export function groupAppFlowyByDate<T extends ShiguangObject>(
  objects: readonly T[],
  dateField: string,
  byMonth: boolean,
  getFieldValue: FieldValueGetter = () => ''
): AppFlowyGroup<T>[] {
  const buckets = new Map<string, T[]>();
  for (const obj of objects) {
    const key = dateBucketOf(obj, dateField, byMonth, getFieldValue);
    const list = buckets.get(key);
    if (list) list.push(obj);
    else buckets.set(key, [obj]);
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => {
      if (a === '未设置日期') return 1;
      if (b === '未设置日期') return -1;
      return b.localeCompare(a);
    })
    .map(([key, items]) => ({ key, label: key, items }));
}
