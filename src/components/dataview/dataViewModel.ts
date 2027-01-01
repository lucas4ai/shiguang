/**
 * DataView 纯函数模型（design.md §24 · architecture-v3 §2–§4 · Item 134）。
 *
 * 不依赖 React / DOM（可被 node:test 直接单测）：
 * - 字段取值（schema 字段 → 对象值）与 fieldDisplay 展示；
 * - 视图字段顺序解析（view.fields.order > shiguang_field_order_v1 > 旧 columns 键 > schema）；
 * - 筛选（复用 useObjectFilters 的 matchesFilterState 纯谓词）/ 排序（≤3 级 / manualOrder）；
 * - 分组（看板列 / 表格分组行）；
 * - 内置六视图默认配置 + 旧偏好种子 + 视图清洗（派生字段剔除）；
 * - 拖拽落位纯函数（列重排 / 行重排 / 看板插入 / manualOrder 合并）。
 */
import type { ShiguangObject } from '@shiguang/core';
import {
  fieldDisplay,
  safeLabel,
  type FieldDef,
  type FieldDisplay,
  type FieldDisplayContext,
} from '../../utils/fieldDisplay';
import { mergeFieldOrder, resolveFieldOrderWithSource, type FieldOrderSource } from '../../utils/fieldOrder';
import {
  DATA_VIEW_TYPES,
  VIEW_CONFIG_LIMITS,
  createViewConfig,
  normalizeViewConfig,
  type DataViewType,
  type ViewConfig,
  type ViewFilterGroup,
  type ViewSortRule,
} from '../../utils/viewConfig';
import {
  isConditionActive,
  matchesFilterState,
  type ObjectFilterCondition,
  type ObjectFilterField,
  type ObjectFilterFieldType,
} from '../shared/useObjectFilters';
import type { StatusTone } from '../../design/designTokens';
import { TITLE_FIELD_KEY, type ObjectViewSchema, type ViewFieldDef } from './types';

// ── 视图类型常量 ────────────────────────────────────────────────────────────

export const BUILTIN_VIEW_TYPES: readonly DataViewType[] = [
  'table',
  'board',
  'gallery',
  'list',
  'feed',
  'timeline',
];

export const BUILTIN_VIEW_IDS: readonly string[] = BUILTIN_VIEW_TYPES;

/** 删除视图守卫文案（design.md §24.3.1 / §24.4：至少保留 1 个视图）。 */
export const VIEW_DELETE_GUARD_MESSAGE = '至少保留 1 个视图';

/** 看板无可用分组字段时的可见原因（UI 置灰 / 提示用）。 */
export const BOARD_NO_GROUP_FIELD_REASON = '该对象没有可作看板分组的字段';

/** 默认支持 groupBy 的视图类型（feed / timeline 不支持，见 design.md §24.8.1 B）。 */
export const DEFAULT_GROUP_BY_VIEW_TYPES: readonly DataViewType[] = [
  'table',
  'list',
  'gallery',
  'board',
];

/** 通用旧键别名（design.md §24.5.1 别名表「通用」行；对象专属由 schema.legacyKeyAliases 声明）。 */
export const LEGACY_KEY_ALIASES: Record<string, string> = {
  updated: 'updated_at',
  created: 'created_at',
};

export const VIEW_TYPE_LABELS: Record<DataViewType, string> = {
  table: '表格',
  board: '看板',
  gallery: '画廊',
  list: '列表',
  feed: '动态',
  timeline: '时间线',
};

export const VIEW_TYPE_DESCRIPTIONS: Record<DataViewType, string> = {
  table: '紧凑表格，可拖拽列 / 列宽 / 行序',
  board: '按状态或分类分列，卡片可跨列拖拽',
  gallery: '封面卡片网格，适合图文内容',
  list: '单行列表，适合快速浏览',
  feed: '按时间倒序的动态流',
  timeline: '按日期轴横向排布',
};

// ── 字段取值与展示 ──────────────────────────────────────────────────────────

export function titleKeyOf<T>(schema: ObjectViewSchema<T>): string {
  return schema.titleField ?? TITLE_FIELD_KEY;
}

function payloadOf(obj: unknown): Record<string, unknown> | undefined {
  const payload = (obj as { payload?: unknown } | null | undefined)?.payload;
  return payload && typeof payload === 'object' && !Array.isArray(payload)
    ? (payload as Record<string, unknown>)
    : undefined;
}

/** 字段原始值：`def.display` 优先 → payload[key] → 信封顶层（tags / created_at / updated_at）。 */
export function fieldValueOf<T extends ShiguangObject>(
  schema: ObjectViewSchema<T>,
  def: ViewFieldDef<T>,
  obj: T
): unknown {
  if (def.display) return def.display(obj);
  const key = def.key;
  if (key === titleKeyOf(schema)) {
    const fromPayload = payloadOf(obj)?.[key];
    if (fromPayload !== undefined && fromPayload !== null && fromPayload !== '') return fromPayload;
    return schema.getTitle(obj);
  }
  const payload = payloadOf(obj);
  if (payload && key in payload) return payload[key];
  const envelope = obj as unknown as Record<string, unknown>;
  if (key in envelope) return envelope[key];
  return undefined;
}

/** 字段展示（唯一合法出口：fieldDisplay）。 */
export function displayOf<T extends ShiguangObject>(
  schema: ObjectViewSchema<T>,
  def: ViewFieldDef<T>,
  obj: T,
  ctx?: FieldDisplayContext
): FieldDisplay {
  return fieldDisplay(def as FieldDef<unknown>, fieldValueOf(schema, def, obj), ctx);
}

/** 归一化键值（用于分组 / 枚举排序 / 写回）：display 存在时取 display 输出（如状态归一化）。 */
export function normalizedFieldKeyValue<T extends ShiguangObject>(
  schema: ObjectViewSchema<T>,
  def: ViewFieldDef<T>,
  obj: T
): string {
  const raw = def.display ? def.display(obj) : fieldValueOf(schema, def, obj);
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'boolean') return raw ? 'true' : 'false';
  if (typeof raw === 'number') return Number.isFinite(raw) ? String(raw) : '';
  if (Array.isArray(raw)) return raw.map((v) => safeLabel(v, '')).filter(Boolean).join(',');
  return safeLabel(raw, '');
}

export function dataFieldsOf<T>(schema: ObjectViewSchema<T>): ViewFieldDef<T>[] {
  return schema.fields.filter((f) => !f.derived && f.kind !== 'derived');
}

export function findFieldDef<T>(
  schema: ObjectViewSchema<T>,
  key: string | null | undefined
): ViewFieldDef<T> | null {
  if (!key) return null;
  const dataDef = schema.fields.find((f) => f.key === key);
  if (dataDef) return dataDef;
  return schema.filterOnlyFields?.find((f) => f.key === key) ?? null;
}

// ── 字段顺序（视图级 > spec 级 > 旧 columns > schema） ──────────────────────

export interface ResolvedViewFields<T> {
  order: string[];
  fields: ViewFieldDef<T>[];
  visible: ViewFieldDef<T>[];
  hidden: Set<string>;
  source: FieldOrderSource;
}

function titleFirst(keys: readonly string[], titleKey: string): string[] {
  if (!keys.includes(titleKey)) return [...keys];
  return [titleKey, ...keys.filter((k) => k !== titleKey)];
}

export function resolveViewFields<T extends ShiguangObject>(
  schema: ObjectViewSchema<T>,
  view: ViewConfig,
  storage?: Pick<Storage, 'getItem'> | null
): ResolvedViewFields<T> {
  const dataFields = dataFieldsOf(schema);
  const byKey = new Map(dataFields.map((f) => [f.key, f]));
  const keys = dataFields.map((f) => f.key);
  const titleKey = titleKeyOf(schema);
  const resolved = resolveFieldOrderWithSource({
    schemaKeys: keys,
    viewOrder: view.fields.order,
    specUrn: schema.specUrn,
    storage,
  });
  const order = titleFirst(resolved.order, titleKey);
  const hidden = new Set(
    view.fields.hidden.filter((k) => k !== titleKey && byKey.has(k))
  );
  const fields = order.map((k) => byKey.get(k)!).filter(Boolean);
  return {
    order,
    fields,
    visible: fields.filter((f) => !hidden.has(f.key)),
    hidden,
    source: resolved.source,
  };
}

// ── 筛选 ────────────────────────────────────────────────────────────────────

export interface FilterLookup<T> {
  def: ViewFieldDef<T>;
  kind: 'data' | 'derived';
}

export function filterDefsOf<T>(schema: ObjectViewSchema<T>): FilterLookup<T>[] {
  return [
    ...dataFieldsOf(schema).map((def) => ({ def, kind: 'data' as const })),
    ...(schema.filterOnlyFields ?? []).map((def) => ({ def, kind: 'derived' as const })),
  ];
}

function filterFieldTypeOf<T>(def: ViewFieldDef<T>): ObjectFilterFieldType {
  if (def.kind === 'tags') return 'tags';
  if (def.kind === 'date' || def.kind === 'datetime') return 'date';
  if (
    def.kind === 'enum' ||
    def.kind === 'priority' ||
    def.kind === 'status' ||
    def.kind === 'bool' ||
    def.kind === 'derived' ||
    (def.options && def.options.length > 0)
  ) {
    return 'enum';
  }
  return 'text';
}

function collectTagOptions<T extends ShiguangObject>(rows: readonly T[]): Array<{ value: string; label: string }> {
  const seen = new Set<string>();
  const out: Array<{ value: string; label: string }> = [];
  for (const row of rows) {
    for (const tag of row.tags ?? []) {
      const key = String(tag).trim();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push({ value: key, label: `# ${key}` });
      if (out.length >= 60) return out;
    }
  }
  return out;
}

/** schema → 筛选面板字段模型（派生项只作为筛选字段出现）。 */
export function buildFilterFields<T extends ShiguangObject>(
  schema: ObjectViewSchema<T>,
  rows: readonly T[]
): ObjectFilterField[] {
  const out: ObjectFilterField[] = [];
  for (const { def, kind } of filterDefsOf(schema)) {
    const type = filterFieldTypeOf(def);
    let options: Array<{ value: string; label: string }>;
    if (kind === 'derived') {
      options = (def.options ?? []).length
        ? (def.options ?? []).map((o) => ({ value: o.value, label: o.label }))
        : [
            { value: 'true', label: '是' },
            { value: 'false', label: '否' },
          ];
    } else if (def.kind === 'tags') {
      options = collectTagOptions(rows);
    } else if (def.options && def.options.length > 0) {
      options = def.options.map((o) => ({ value: o.value, label: o.label }));
    } else if (def.kind === 'bool') {
      options = [
        { value: 'true', label: '是' },
        { value: 'false', label: '否' },
      ];
    } else {
      options = [];
    }
    out.push({ key: def.key, label: def.label, options, type });
  }
  return out;
}

/** 筛选取值（与筛选面板字段/操作符配套）：派生字段（如 overdue）走 def.display。 */
export function filterValueOf<T extends ShiguangObject>(
  schema: ObjectViewSchema<T>,
  obj: T,
  key: string
): string {
  if (key === 'tags') return (obj.tags ?? []).join(',');
  if (key === 'spec_urn') return obj.spec_urn;
  const lookup = filterDefsOf(schema).find((entry) => entry.def.key === key);
  if (lookup) {
    if (lookup.def.display) {
      const v = lookup.def.display(obj);
      if (typeof v === 'boolean') return v ? 'true' : 'false';
      if (v === null || v === undefined) return '';
      if (Array.isArray(v)) return v.join(',');
      if (typeof v === 'string' || typeof v === 'number') return String(v);
    }
    if (key === titleKeyOf(schema)) return schema.getTitle(obj);
    const raw = fieldValueOf(schema, lookup.def, obj);
    if (raw === null || raw === undefined) return '';
    if (typeof raw === 'string' || typeof raw === 'number') return String(raw);
    if (typeof raw === 'boolean') return raw ? 'true' : 'false';
    return safeLabel(raw, '');
  }
  const raw = payloadOf(obj)?.[key];
  return raw === null || raw === undefined ? '' : String(raw);
}

/**
 * 搜索唯一出口（design.md §24.5.1）：标题 + 标签 + **全部数据字段**的 `fieldDisplay` 显示文本
 * （text/longtext/tags/url/refs + enum/status/priority 中文 label + date/datetime/time +
 * number/money/percent/progress/subtasks + bool）+ enum/status/priority 的 raw value
 * （`local_write` 类权限原值可搜）+ `schema.searchText?.(obj)`；派生字段不参与。
 */
export function searchTextOf<T extends ShiguangObject>(
  schema: ObjectViewSchema<T>,
  obj: T,
  ctx?: FieldDisplayContext
): string {
  const parts: string[] = [schema.getTitle(obj), ...(obj.tags ?? [])];
  for (const def of dataFieldsOf(schema)) {
    const disp = displayOf(schema, def, obj, ctx);
    if (!disp.isPlaceholder && disp.text && disp.text !== '—') parts.push(disp.text);
    if (disp.chips) {
      for (const chip of disp.chips) if (chip.label) parts.push(chip.label);
    }
    if (def.kind === 'enum' || def.kind === 'status' || def.kind === 'priority') {
      const rawKey = normalizedFieldKeyValue(schema, def, obj);
      if (rawKey) parts.push(rawKey);
    }
  }
  const extra = schema.searchText?.(obj);
  if (extra) parts.push(extra);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export interface ApplyFilterOptions {
  now?: Date;
  /** 覆盖视图内 query（缺省取 view.filter?.query）。 */
  query?: string;
}

export function applyViewFilter<T extends ShiguangObject>(
  rows: readonly T[],
  schema: ObjectViewSchema<T>,
  view: ViewConfig,
  options: ApplyFilterOptions = {}
): T[] {
  const filter = view.filter;
  let out = [...rows];
  const active = (filter?.conditions ?? []).filter(isConditionActive);
  if (filter && active.length > 0) {
    const getValue = (obj: ShiguangObject, key: string) =>
      filterValueOf(schema, obj as T, key);
    out = out.filter((obj) =>
      matchesFilterState(
        obj as ShiguangObject,
        { combinator: filter.combinator, conditions: filter.conditions },
        getValue,
        options.now ?? new Date()
      )
    );
  }
  const query = (options.query ?? filter?.query ?? '').trim().toLowerCase();
  if (query) {
    out = out.filter((obj) => searchTextOf(schema, obj).toLowerCase().includes(query));
  }
  return out;
}

// ── 排序（≤3 级 / manualOrder） ────────────────────────────────────────────

interface SortKey {
  empty: boolean;
  value: number | string;
}

function parseSortNumber(text: string): number | null {
  const cleaned = text.replace(/[^\d.-]/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function sortKeyOf<T extends ShiguangObject>(
  schema: ObjectViewSchema<T>,
  def: ViewFieldDef<T>,
  obj: T
): SortKey {
  const raw = fieldValueOf(schema, def, obj);
  if (raw === null || raw === undefined || raw === '') return { empty: true, value: '' };
  if (Array.isArray(raw) && raw.length === 0) return { empty: true, value: '' };
  switch (def.kind) {
    case 'enum':
    case 'priority':
    case 'status': {
      const key = normalizedFieldKeyValue(schema, def, obj);
      if (!key) return { empty: true, value: '' };
      const options = def.options ?? [];
      const rank = options.findIndex((o) => o.value === key);
      return { empty: false, value: rank >= 0 ? rank : options.length + 1 };
    }
    case 'bool': {
      const key = normalizedFieldKeyValue(schema, def, obj).toLowerCase();
      return { empty: false, value: ['true', '1', '是'].includes(key) ? 1 : 0 };
    }
    case 'date':
    case 'datetime':
    case 'time': {
      const ts = new Date(String(raw)).getTime();
      return Number.isNaN(ts) ? { empty: true, value: '' } : { empty: false, value: ts };
    }
    case 'number':
    case 'money':
    case 'percent':
    case 'progress':
    case 'subtasks': {
      const text = displayOf(schema, def, obj).text;
      const n = parseSortNumber(text);
      return n === null ? { empty: true, value: '' } : { empty: false, value: n };
    }
    default: {
      const disp = displayOf(schema, def, obj);
      if (disp.isPlaceholder) return { empty: true, value: '' };
      return { empty: false, value: disp.text };
    }
  }
}

function compareSortValues(a: number | string, b: number | string): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'zh-Hans-CN');
}

export function applyViewSort<T extends ShiguangObject>(
  rows: readonly T[],
  schema: ObjectViewSchema<T>,
  view: ViewConfig
): T[] {
  const rules = (view.sort ?? []).filter((r) => findFieldDef(schema, r.field));
  if (rules.length > 0) {
    const defs = rules.map((rule) => ({ rule, def: findFieldDef(schema, rule.field)! }));
    const decorated = rows.map((row, index) => ({
      row,
      index,
      keys: defs.map(({ def }) => sortKeyOf(schema, def, row)),
    }));
    decorated.sort((a, b) => {
      for (let i = 0; i < defs.length; i += 1) {
        const rule = defs[i]!.rule;
        const ka = a.keys[i]!;
        const kb = b.keys[i]!;
        if (ka.empty && kb.empty) continue;
        if (ka.empty) return 1;
        if (kb.empty) return -1;
        const cmp = compareSortValues(ka.value, kb.value);
        if (cmp !== 0) return rule.direction === 'desc' ? -cmp : cmp;
      }
      return a.index - b.index;
    });
    return decorated.map((d) => d.row);
  }
  const manual = view.manualOrder;
  if (manual && manual.length > 0) {
    const pos = new Map(manual.map((id, i) => [id, i] as const));
    const decorated = rows.map((row, index) => ({
      row,
      index,
      pos: pos.get(schema.getId(row)) ?? Number.MAX_SAFE_INTEGER,
    }));
    decorated.sort((a, b) => a.pos - b.pos || a.index - b.index);
    return decorated.map((d) => d.row);
  }
  return [...rows];
}

// ── 分组（看板列 / 表格分组行） ────────────────────────────────────────────

export interface ValueBucket {
  value: string;
  label: string;
  tone?: StatusTone;
}

export type GroupBucket<T> = ValueBucket & {
  /** 组值 key（与 value 同值；Item 146 分组结构命名）。 */
  key: string;
  /** 组计数（= rows.length）。 */
  count: number;
  /** 组内行（保持输入顺序；与 items 同数组引用，保留旧字段兼容）。 */
  rows: T[];
  /** 仅当调用方传入 collapsedGroups 时填充：该组是否折叠（供 UI 消费）。 */
  collapsed?: boolean;
  /** 旧字段兼容（DataViewTable / DataViewBoard 既有消费）。 */
  items: T[];
};

export function optionBucketsOf<T>(def: ViewFieldDef<T>): ValueBucket[] {
  return (def.options ?? []).map((o) => ({ value: o.value, label: o.label, tone: o.tone }));
}

/** 按字段取值分组（枚举按 options 顺序，未知值追加「显示标签」桶；不输出 raw 值）。 */
export function groupRowsByField<T extends ShiguangObject>(
  schema: ObjectViewSchema<T>,
  rows: readonly T[],
  fieldKey: string | null | undefined,
  options: { keepEmpty?: boolean; collapsedGroups?: readonly string[] } = {}
): GroupBucket<T>[] {
  const def = findFieldDef(schema, fieldKey);
  if (!def) return [];
  const makeBucket = (base: ValueBucket): GroupBucket<T> => {
    const items: T[] = [];
    return { ...base, key: base.value, count: 0, rows: items, items };
  };
  const buckets: GroupBucket<T>[] = optionBucketsOf(def).map(makeBucket);
  const byValue = new Map(buckets.map((b) => [b.value, b] as const));
  for (const row of rows) {
    const key = normalizedFieldKeyValue(schema, def, row);
    let bucket = byValue.get(key);
    if (!bucket) {
      const disp = displayOf(schema, def, row);
      bucket = makeBucket({
        value: key,
        label: key === '' || disp.isPlaceholder ? '未设置' : disp.text,
        tone: disp.tone,
      });
      byValue.set(key, bucket);
      buckets.push(bucket);
    }
    bucket.items.push(row);
  }
  for (const bucket of buckets) bucket.count = bucket.items.length;
  const collapsed = options.collapsedGroups ? new Set(options.collapsedGroups) : null;
  const decorated = collapsed
    ? buckets.map((bucket) => ({ ...bucket, collapsed: collapsed.has(bucket.value) }))
    : buckets;
  const kept = options.keepEmpty === false ? decorated.filter((b) => b.count > 0) : decorated;
  return kept;
}

// ── 列宽 ────────────────────────────────────────────────────────────────────

export function clampColumnWidth(px: number): number {
  const raw = Number.isFinite(px) ? Math.round(px) : VIEW_CONFIG_LIMITS.columnMinWidth;
  return Math.max(
    VIEW_CONFIG_LIMITS.columnMinWidth,
    Math.min(VIEW_CONFIG_LIMITS.columnMaxWidth, raw)
  );
}

export interface ColumnWidthHint {
  key: string;
  kind: FieldDef<unknown>['kind'];
  width?: number;
}

export function defaultColumnWidthOf(def: ColumnWidthHint): number {
  if (typeof def.width === 'number' && Number.isFinite(def.width)) return clampColumnWidth(def.width);
  switch (def.kind) {
    case 'text':
      return def.key === TITLE_FIELD_KEY ? 260 : 160;
    case 'longtext':
      return 200;
    case 'status':
    case 'enum':
      return 112;
    case 'priority':
      return 96;
    case 'tags':
      return 150;
    case 'date':
    case 'datetime':
      return 128;
    case 'refs':
      return 140;
    case 'url':
      return 150;
    default:
      return 100;
  }
}

/** 双击列宽手柄 = 自适应（内容宽估算 clamp 56–480）。 */
export function autoFitColumnWidth<T extends ShiguangObject>(
  schema: ObjectViewSchema<T>,
  def: ViewFieldDef<T>,
  rows: readonly T[],
  ctx?: FieldDisplayContext
): number {
  let maxChars = def.label.length;
  for (const row of rows.slice(0, 200)) {
    const disp = displayOf(schema, def, row, ctx);
    const text = disp.chips ? disp.chips.map((c) => c.label).join(' ') : disp.text;
    maxChars = Math.max(maxChars, [...text].length);
  }
  // +80 = 单元格左右 padding 24 + 表头拖拽手柄 24 + 排序/列宽手柄与色点间隙 ~32
  return clampColumnWidth(Math.max(88, maxChars * 8 + 80));
}

// ── 拖拽落位纯函数 ──────────────────────────────────────────────────────────

/** 指针坐标 → 插入下标（centers 升序；point 大于 mid 才后移）。 */
export function resolveInsertIndex(point: number, centers: readonly number[]): number {
  let index = 0;
  for (const center of centers) {
    if (point > center) index += 1;
    else break;
  }
  return index;
}

/** 把 dragKey 插到 targetKey 的前 / 后：返回语义上的 `insertBeforeIndex`（未扣减 from）。 */
export function insertBeforeIndexForTarget(
  keys: readonly string[],
  dragKey: string,
  targetKey: string,
  side: 'before' | 'after'
): number | null {
  const from = keys.indexOf(dragKey);
  const target = keys.indexOf(targetKey);
  if (from < 0 || target < 0 || from === target) return null;
  return side === 'after' ? target + 1 : target;
}

/** 列表内移动：insertBeforeIndex 为「在原始列表（含被拖项）中插入到第 N 项之前」的位置。 */
export function moveIdToPosition(
  ids: readonly string[],
  id: string,
  insertBeforeIndex: number
): string[] {
  const from = ids.indexOf(id);
  if (from < 0) return [...ids];
  const next = ids.filter((item) => item !== id);
  const rawAt = Number.isFinite(insertBeforeIndex) ? Math.round(insertBeforeIndex) : next.length;
  const at = Math.max(0, Math.min(next.length, rawAt - (from < rawAt ? 1 : 0)));
  next.splice(at, 0, id);
  return next;
}

/** 合并出新的 manualOrder：可见顺序重排后，其余 id 按原顺序追加（≤200）。 */
export function updateManualOrderForMove(
  currentManualOrder: readonly string[] | undefined,
  orderedIds: readonly string[],
  dragId: string,
  insertBeforeIndex: number
): string[] {
  const nextVisible = moveIdToPosition(orderedIds, dragId, insertBeforeIndex);
  const visibleSet = new Set(orderedIds);
  const rest = (currentManualOrder ?? []).filter(
    (id) => !visibleSet.has(id) && id !== dragId
  );
  return [...nextVisible, ...rest].slice(0, VIEW_CONFIG_LIMITS.maxManualOrder);
}

/** 合并 manualOrder：给定最终可见顺序，其余 id 保持原相对顺序追加。 */
export function mergeManualOrder(
  currentManualOrder: readonly string[] | undefined,
  orderedIds: readonly string[]
): string[] {
  const visibleSet = new Set(orderedIds);
  const rest = (currentManualOrder ?? []).filter((id) => !visibleSet.has(id));
  return [...orderedIds, ...rest].slice(0, VIEW_CONFIG_LIMITS.maxManualOrder);
}

/** 列重排：把 key 插到 `boundaryIndex`（原始列表的下标「之前」），锁定列（title）不可动/不可越过。 */
export function reorderKeysByBoundary(
  keys: readonly string[],
  key: string,
  boundaryIndex: number,
  lockedKeys: readonly string[] = [TITLE_FIELD_KEY]
): string[] {
  const from = keys.indexOf(key);
  if (from < 0 || lockedKeys.includes(key)) return [...keys];
  const remaining = keys.filter((item) => item !== key);
  const rawInsert = boundaryIndex - (from < boundaryIndex ? 1 : 0);
  let insertAt = Math.max(0, Math.min(remaining.length, rawInsert));
  let leading = 0;
  while (leading < remaining.length && lockedKeys.includes(remaining[leading]!)) leading += 1;
  insertAt = Math.max(leading, insertAt);
  remaining.splice(insertAt, 0, key);
  return remaining;
}

/** 列表内键盘上下/左右步进（返回新顺序；越界原样返回）。 */
export function stepIdOrder(ids: readonly string[], id: string, step: number): string[] {
  const from = ids.indexOf(id);
  if (from < 0) return [...ids];
  const target = from + (step < 0 ? -1 : 1);
  if (target < 0 || target >= ids.length) return [...ids];
  return moveIdToPosition(ids, id, step > 0 ? target + 1 : target);
}

// ── 旧键别名（design.md §24.5.1） ──────────────────────────────────────────

export function legacyKeyAliasesOf<T>(
  schema: Pick<ObjectViewSchema<T>, 'legacyKeyAliases'> | null | undefined
): Record<string, string> {
  return { ...LEGACY_KEY_ALIASES, ...(schema?.legacyKeyAliases ?? {}) };
}

export function mapLegacyKey(key: string, aliases: Record<string, string>): string {
  return aliases[key] ?? key;
}

/**
 * 旧筛选值兼容（design.md §24.5.1 第 5 条）：`overdue` 派生项旧布尔值 `true`/`false` → 三态
 * `overdue`/`upcoming`（仅当 schema 声明三态 options 时）；旧三态值原样保留。
 */
function normalizeLegacyFilterValue<T>(
  schema: ObjectViewSchema<T>,
  field: string,
  value: string
): string {
  if (field !== 'overdue' || (value !== 'true' && value !== 'false')) return value;
  const def =
    schema.filterOnlyFields?.find((f) => f.key === 'overdue') ??
    schema.fields.find((f) => f.key === 'overdue');
  const values = (def?.options ?? []).map((o) => o.value);
  if (values.includes('overdue') && values.includes('upcoming')) {
    return value === 'true' ? 'overdue' : 'upcoming';
  }
  return value;
}

function mapLegacyKeyList(keys: readonly string[], aliases: Record<string, string>): string[] {
  const out: string[] = [];
  for (const key of keys) {
    const mapped = mapLegacyKey(key, aliases);
    if (!out.includes(mapped)) out.push(mapped);
  }
  return out;
}

/** 读取时应用旧键别名（写回恒用新键）：fields.order/hidden/widths、sort、filter、groupBy、dateField。 */
export function applyLegacyKeyAliasesToView<T>(schema: ObjectViewSchema<T>, view: ViewConfig): ViewConfig {
  const aliases = legacyKeyAliasesOf(schema);
  const widths: Record<string, number> = {};
  for (const [key, value] of Object.entries(view.fields.widths)) {
    const mapped = mapLegacyKey(key, aliases);
    if (!(mapped in widths)) widths[mapped] = value;
  }
  const groupBy = view.groupBy ? mapLegacyKey(view.groupBy, aliases) : null;
  const dateField = view.dateField ? mapLegacyKey(view.dateField, aliases) : null;
  const mappedFilter = view.filter
    ? {
        ...view.filter,
        conditions: view.filter.conditions.map((c) => {
          const field = mapLegacyKey(c.field, aliases);
          return { ...c, field, value: normalizeLegacyFilterValue(schema, field, c.value) };
        }),
      }
    : null;
  return {
    ...view,
    groupBy,
    dateField,
    sort: view.sort.map((rule) => ({ ...rule, field: mapLegacyKey(rule.field, aliases) })),
    filter: mappedFilter,
    fields: {
      order: mapLegacyKeyList(view.fields.order, aliases),
      hidden: mapLegacyKeyList(view.fields.hidden, aliases),
      widths,
    },
  };
}

// ── 默认视图集 + 旧偏好种子 + 清洗/收敛迁移（design.md §24.3.1–§24.3.2） ──

export interface LegacyViewSeed {
  columnsOrder?: string[] | null;
  columnsHidden?: string[] | null;
  boardCollapsed?: string[] | null;
  tableSort?: ViewSortRule[];
}

interface ReadStorageLike {
  getItem(key: string): string | null;
}

function defaultStorage(): ReadStorageLike | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    /* 隐私模式 / 沙箱 */
  }
  return null;
}

function parseStringArray(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const key = item.trim();
    if (key && !out.includes(key)) out.push(key);
  }
  return out.length > 0 ? out : [];
}

function readJson(storage: ReadStorageLike | null, key: string): unknown {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

/**
 * 旧偏好键后缀候选：v2 键统一按 specUrn；旧实现有按短名落键（如 `shiguang_columns_todo` /
 * `shiguang_board_todo`）与按 urn 落键两种，读取时两者都兼容。
 */
export function legacyStorageKeySuffixes(specUrn: string): string[] {
  const short = /object:([^:]+)/.exec(specUrn)?.[1];
  const out: string[] = [specUrn];
  if (short && !out.includes(short)) out.push(short);
  return out;
}

/**
 * 读取旧偏好（`shiguang_columns_<urn|short>` / `shiguang_board_<urn|short>` / `shiguang_todo_sort`）。
 * 键别名（通用 `LEGACY_KEY_ALIASES` + `schema.legacyKeyAliases`）在读取时应用；
 * 映射后仍未知的键**原样保留**（不静默丢弃，交由后续 sanitize 报告/丢弃）。
 */
export function readLegacyViewSeed(
  specUrn: string,
  storage?: ReadStorageLike | null,
  schema?: Pick<ObjectViewSchema<ShiguangObject>, 'legacyKeyAliases'> | null
): LegacyViewSeed {
  const store = storage ?? defaultStorage();
  if (!store) return {};
  const aliases = legacyKeyAliasesOf(schema);
  const seed: LegacyViewSeed = {};
  const suffixes = legacyStorageKeySuffixes(specUrn);
  let cols: unknown = null;
  for (const suffix of suffixes) {
    cols = readJson(store, `shiguang_columns_${suffix}`);
    if (cols !== null) break;
  }
  if (Array.isArray(cols)) {
    const order = parseStringArray(cols);
    if (order) seed.columnsOrder = mapLegacyKeyList(order, aliases);
  } else if (cols && typeof cols === 'object') {
    const rec = cols as Record<string, unknown>;
    const order = parseStringArray(rec.order);
    if (order && order.length > 0) seed.columnsOrder = mapLegacyKeyList(order, aliases);
    const hidden = parseStringArray(rec.hidden);
    if (hidden) seed.columnsHidden = mapLegacyKeyList(hidden, aliases);
  }
  let board: unknown = null;
  for (const suffix of suffixes) {
    board = readJson(store, `shiguang_board_${suffix}`);
    if (board !== null) break;
  }
  if (board && typeof board === 'object' && !Array.isArray(board)) {
    const rec = board as Record<string, unknown>;
    const collapsed = parseStringArray(rec.collapsedColumns);
    if (collapsed && collapsed.length > 0) seed.boardCollapsed = collapsed;
  }
  const legacySort = store.getItem('shiguang_todo_sort');
  if (legacySort === 'priority' || legacySort === 'due' || legacySort === 'updated') {
    const field = legacySort === 'priority' ? 'priority' : legacySort === 'due' ? 'due_at' : mapLegacyKey('updated', aliases);
    seed.tableSort = [{ field, direction: 'asc' }];
  }
  return seed;
}

function shortUrnOf(specUrn: string): string {
  return /object:([^:]+)/.exec(specUrn)?.[1] ?? '';
}

/**
 * 默认视图集（design.md §24.3.1）：`schema.defaultViews` 优先；缺省按对象 urn 约定
 * （note = `['list','gallery']`、media = `['gallery']`、其余 = `['table']`）；`graph` 不入默认集。
 */
export function defaultViewsForSchema<T>(schema: ObjectViewSchema<T>): DataViewType[] {
  const declared = (schema.defaultViews ?? []).filter((t): t is DataViewType =>
    (DATA_VIEW_TYPES as readonly string[]).includes(t)
  );
  const deduped: DataViewType[] = [];
  for (const t of declared) if (!deduped.includes(t)) deduped.push(t);
  if (deduped.length > 0) return deduped;
  const short = shortUrnOf(schema.specUrn);
  if (short === 'note') return ['list', 'gallery'];
  if (short === 'media') return ['gallery'];
  return ['table'];
}

/** 默认激活视图 id：`defaultViewId` → `defaultViews[0]` → `'table'`。 */
export function defaultViewIdForSchema<T>(schema: ObjectViewSchema<T>): string {
  if (schema.defaultViewId) return schema.defaultViewId;
  return defaultViewsForSchema(schema)[0] ?? 'table';
}

/**
 * 默认隐藏字段（`schema.defaultHidden` ∪ `fields[].defaultHidden`），统一作用于该对象所有默认视图
 * 与新建视图（design.md §24.4）；title 不可隐藏。
 */
export function defaultHiddenKeysOf<T>(schema: ObjectViewSchema<T>): string[] {
  const titleKey = titleKeyOf(schema);
  const dataFields = dataFieldsOf(schema);
  const keys = new Set<string>();
  for (const key of schema.defaultHidden ?? []) keys.add(key);
  for (const f of dataFields) if (f.defaultHidden) keys.add(f.key);
  keys.delete(titleKey);
  return dataFields.filter((f) => keys.has(f.key)).map((f) => f.key);
}

/**
 * 单个默认视图配置（id = 视图类型，稳定命中旧 `shiguang_view_<urn>`）。
 * `legacyTemplate: true` 复现 Item 134 旧 6 内置模板（仅迁移比较「用户是否改过」用）。
 */
export function buildDefaultViewFor<T>(
  schema: ObjectViewSchema<T>,
  type: DataViewType,
  seed: LegacyViewSeed = {},
  options: { legacyTemplate?: boolean } = {}
): ViewConfig {
  const dataFields = dataFieldsOf(schema);
  const keys = dataFields.map((f) => f.key);
  const titleKey = titleKeyOf(schema);
  const base = { schemaUrn: schema.specUrn };

  if (type === 'table') {
    const seededOrder =
      seed.columnsOrder && seed.columnsOrder.length > 0
        ? titleFirst(mergeFieldOrder(seed.columnsOrder, keys), titleKey)
        : [];
    // legacyTemplate 必须与 Item 134 旧落库模板同形（table hidden: []），
    // 不得吃 schema 派生默认（fields[].defaultHidden），否则 pristine 旧视图会被误判「用户改过」。
    const hidden = seed.columnsHidden
      ? seed.columnsHidden.filter((k) => k !== titleKey && keys.includes(k))
      : options.legacyTemplate
        ? []
        : defaultHiddenKeysOf(schema);
    return createViewConfig({
      ...base,
      id: 'table',
      type: 'table',
      name: VIEW_TYPE_LABELS.table,
      sort: seed.tableSort ?? [],
      fields: { order: seededOrder, hidden, widths: {} },
    });
  }

  const hidden = options.legacyTemplate ? [] : defaultHiddenKeysOf(schema);

  if (type === 'board') {
    return createViewConfig({
      ...base,
      id: 'board',
      type: 'board',
      name: VIEW_TYPE_LABELS.board,
      groupBy: schema.boardField ?? null,
      cardSize: 'm',
      fields: { order: [], hidden, widths: {} },
      ...(seed.boardCollapsed && seed.boardCollapsed.length > 0
        ? { collapsedColumns: seed.boardCollapsed }
        : {}),
    });
  }
  if (type === 'gallery') {
    return createViewConfig({
      ...base,
      id: 'gallery',
      type: 'gallery',
      name: VIEW_TYPE_LABELS.gallery,
      // legacyTemplate 固定 'm'（不消费 schema.defaultCardSize，否则 pristine 视觉画廊被误判改过）
      cardSize: options.legacyTemplate ? 'm' : schema.defaultCardSize ?? 'm',
      fields: { order: [], hidden, widths: {} },
    });
  }
  if (type === 'list') {
    return createViewConfig({
      ...base,
      id: 'list',
      type: 'list',
      name: VIEW_TYPE_LABELS.list,
      fields: { order: [], hidden, widths: {} },
    });
  }
  if (type === 'feed') {
    return createViewConfig({
      ...base,
      id: 'feed',
      type: 'feed',
      name: VIEW_TYPE_LABELS.feed,
      dateField: schema.feedField ?? null,
      fields: { order: [], hidden, widths: {} },
    });
  }
  return createViewConfig({
    ...base,
    id: 'timeline',
    type: 'timeline',
    name: VIEW_TYPE_LABELS.timeline,
    dateField: schema.timelineField ?? null,
    fields: { order: [], hidden, widths: {} },
  });
}

/** 该对象的默认视图实例（仅默认集；其余视图类型只由「+ 新增视图」创建）。 */
export function defaultViewsFor<T>(schema: ObjectViewSchema<T>, seed: LegacyViewSeed = {}): ViewConfig[] {
  return defaultViewsForSchema(schema).map((type) => buildDefaultViewFor(schema, type, seed));
}

/**
 * @deprecated Item 146：语义已收敛为「默认视图集」（`defaultViewsFor`）；旧名保留以兼容既有调用。
 */
export function defaultBuiltinViews<T>(schema: ObjectViewSchema<T>, seed: LegacyViewSeed = {}): ViewConfig[] {
  return defaultViewsFor(schema, seed);
}

export interface SanitizeViewReport {
  view: ViewConfig;
  /** 别名映射后仍未知、被丢弃的键（不静默：调用方 / 单测可审计）。 */
  droppedKeys: string[];
}

/** 清洗视图 + 报告被丢弃的未知键（别名映射 → 未知键丢弃并记录）。 */
export function sanitizeViewForSchemaWithReport<T>(
  schema: ObjectViewSchema<T>,
  view: ViewConfig
): SanitizeViewReport {
  const aliased = applyLegacyKeyAliasesToView(schema, view);
  const dataKeys = dataFieldsOf(schema).map((f) => f.key);
  const dataKeySet = new Set(dataKeys);
  const filterKeys = new Set([
    ...dataKeys,
    ...(schema.filterOnlyFields ?? []).map((f) => f.key),
  ]);
  const titleKey = titleKeyOf(schema);
  const dropped: string[] = [];
  const recordDrop = (key: string) => {
    if (!dropped.includes(key)) dropped.push(key);
  };

  const order: string[] = [];
  for (const k of aliased.fields.order) {
    if (!dataKeySet.has(k)) recordDrop(k);
    else if (!order.includes(k)) order.push(k);
  }
  const hidden: string[] = [];
  for (const k of aliased.fields.hidden) {
    if (!dataKeySet.has(k)) recordDrop(k);
    else if (k !== titleKey && !hidden.includes(k)) hidden.push(k);
  }
  const widths: Record<string, number> = {};
  for (const [key, value] of Object.entries(aliased.fields.widths)) {
    if (dataKeySet.has(key)) widths[key] = value;
    else recordDrop(key);
  }
  // 排序只允许数据字段（派生字段只用于筛选）
  const sort: ViewSortRule[] = [];
  for (const rule of aliased.sort) {
    if (!dataKeySet.has(rule.field)) recordDrop(rule.field);
    else if (!sort.some((r) => r.field === rule.field)) sort.push(rule);
  }
  let filter = aliased.filter;
  if (filter) {
    const conditions: ObjectFilterCondition[] = [];
    for (const c of filter.conditions) {
      if (!filterKeys.has(c.field)) recordDrop(c.field);
      else conditions.push(c);
    }
    const query = filter.query?.trim() ? filter.query : undefined;
    if (conditions.length === 0 && !query) filter = null;
    else if (query) filter = { combinator: filter.combinator, conditions, query };
    else filter = { combinator: filter.combinator, conditions };
  }
  // groupBy：指向已删字段时清除并回退 boardField（§24.8.1 C）；字段仍存在则保留（options 会并入当前 groupBy）
  let groupBy: string | null = aliased.groupBy ?? null;
  if (groupBy && !findFieldDef(schema, groupBy)) {
    recordDrop(groupBy);
    const fallback = schema.boardField && findFieldDef(schema, schema.boardField)
      ? schema.boardField
      : groupableFieldsOf(schema)[0]?.key ?? null;
    groupBy = aliased.type === 'board' ? fallback : null;
  }
  const candidate: ViewConfig = {
    ...aliased,
    sort,
    filter,
    groupBy,
    fields: { order, hidden, widths },
  };
  const normalized = normalizeViewConfig(candidate, schema.specUrn) ?? candidate;
  return { view: sameView(view, normalized) ? view : normalized, droppedKeys: dropped };
}

/** 清洗视图：别名映射 → 丢弃未知 key / 派生字段（不得进入 order/hidden/widths/sort；派生仅可作筛选）。 */
export function sanitizeViewForSchema<T>(schema: ObjectViewSchema<T>, view: ViewConfig): ViewConfig {
  return sanitizeViewForSchemaWithReport(schema, view).view;
}

export function sameView(a: ViewConfig, b: ViewConfig): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function sameViews(a: readonly ViewConfig[], b: readonly ViewConfig[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!sameView(a[i]!, b[i]!)) return false;
  }
  return true;
}

function dedupeStrings(keys: readonly string[]): string[] {
  const out: string[] = [];
  for (const key of keys) if (!out.includes(key)) out.push(key);
  return out;
}

/** 迁移层：移除派生字段（order/hidden/widths/sort），但**不丢弃**未知键（原样保留到下次读取）。 */
function stripDerivedKeysFromView(
  view: ViewConfig,
  derivedKeys: ReadonlySet<string>
): ViewConfig {
  const widths = { ...view.fields.widths };
  for (const key of derivedKeys) delete widths[key];
  return {
    ...view,
    sort: view.sort.filter((r) => !derivedKeys.has(r.field)),
    fields: {
      order: dedupeStrings(view.fields.order.filter((k) => !derivedKeys.has(k))),
      hidden: dedupeStrings(view.fields.hidden.filter((k) => !derivedKeys.has(k))),
      widths,
    },
  };
}

export interface MigrateViewsOptions {
  /** 当前激活视图 id：非默认集且未改过的旧内置视图若仍激活则保留一次（§24.3.2）。 */
  activeViewId?: string | null;
}

function isLegacyTodoListActiveFallback<T>(schema: ObjectViewSchema<T>, view: ViewConfig): boolean {
  return shortUrnOf(schema.specUrn) === 'todo' && view.id === 'list';
}

/**
 * 迁移「用户改过」判定（design.md §24.3.2 / item154 §2.2）：只比较用户可写配置，
 * 忽略 feed/timeline 的 `dateField` schema 派生默认差异（旧 pristine 视觉 feed 存 captured_at，
 * 现 schema.feedField 为 updated_at；不可因此误判改过）。
 */
function sameLegacyBuiltinConfig(a: ViewConfig, b: ViewConfig): boolean {
  return sameView({ ...a, dateField: null }, { ...b, dateField: null });
}

/**
 * 读取时幂等收敛迁移（design.md §24.3.2）：不新增 `data_views_v3`，不丢用户配置。
 *
 * 令 D = defaultViewsForSchema(schema)：
 * - id ∈ D：保留原 id + 已保存配置（别名映射后的视图）；
 * - id ∉ D 且用户改过（与 Item 134 旧模板不等）：保留为可删的迁移视图（id 稳定）；
 * - id ∉ D 且未改过且非激活：收敛移除；
 * - id ∉ D 且未改过但当前激活：保留一次（待办旧 `list` 例外 → 直接回退默认 `table`）；
 * - `af_*` / 未知 id：保留（可删），仅别名映射 + 派生剔除，未知键原样保留。
 * 幂等：同一输入二次运行结果相同。
 */
/** 种子是否含有可并入默认视图的内容（列序 / 隐藏列 / 排序 / 看板折叠列）。 */
function legacySeedHasContent(seed: LegacyViewSeed): boolean {
  return Boolean(
    (seed.columnsOrder && seed.columnsOrder.length > 0) ||
      (seed.columnsHidden && seed.columnsHidden.length > 0) ||
      (seed.tableSort && seed.tableSort.length > 0) ||
      (seed.boardCollapsed && seed.boardCollapsed.length > 0)
  );
}

/** 视图是否为「空种子默认视图」（用户未改动、也不是从种子构建出来的）。 */
function isPristineDefaultView<T>(
  schema: ObjectViewSchema<T>,
  view: ViewConfig
): boolean {
  const pristine = buildDefaultViewFor(schema, view.type, {});
  return (
    view.id === pristine.id &&
    view.type === pristine.type &&
    view.name === pristine.name &&
    view.schemaUrn === pristine.schemaUrn &&
    view.sort.length === 0 &&
    view.filter === null &&
    (view.groupBy ?? null) === (pristine.groupBy ?? null) &&
    (view.manualOrder ?? []).length === 0 &&
    view.density === pristine.density &&
    view.cardSize === pristine.cardSize &&
    (view.dateField ?? null) === (pristine.dateField ?? null) &&
    (view.pageSize ?? 60) === (pristine.pageSize ?? 60) &&
    (view.collapsedColumns ?? []).length === 0 &&
    (view.collapsedGroups ?? []).length === 0 &&
    view.selection !== true &&
    view.fields.order.length === 0 &&
    JSON.stringify(view.fields.hidden) === JSON.stringify(pristine.fields.hidden) &&
    Object.keys(view.fields.widths ?? {}).length === 0
  );
}

/**
 * Item 159（A 线）：旧偏好键种子（`shiguang_columns_*` / `shiguang_board_*` / `shiguang_todo_sort`）
 * 在默认视图首次落库之后才可读到时，仍并入**未改动的默认视图**（幂等）。
 * 场景：boot 恢复 `shiguang_last_view` 自动打开对象页 → 以空种子落库默认 table（order=[]）→
 * 旧列偏好随后写入 / 才被读到；若不并回，用户升级后的列顺序会丢失。
 */
function applyLegacySeedToPristineDefault<T>(
  schema: ObjectViewSchema<T>,
  view: ViewConfig,
  seed: LegacyViewSeed
): ViewConfig {
  if (!legacySeedHasContent(seed)) return view;
  if (!isPristineDefaultView(schema, view)) return view;
  const seeded = buildDefaultViewFor(schema, view.type, seed);
  return sameView(view, seeded) ? view : seeded;
}

export function migrateViewsV2<T>(
  schema: ObjectViewSchema<T>,
  existing: readonly ViewConfig[],
  seed: LegacyViewSeed = {},
  options: MigrateViewsOptions = {}
): ViewConfig[] {
  const existingList = existing.filter(
    (v): v is ViewConfig => Boolean(v) && typeof v.id === 'string' && v.id.length > 0
  );
  if (existingList.length === 0) return defaultViewsFor(schema, seed);
  const defaults = defaultViewsForSchema(schema);
  const derivedKeys = new Set<string>([
    ...(schema.filterOnlyFields ?? []).map((f) => f.key),
    'overdue',
  ]);
  const out: ViewConfig[] = [];
  for (const raw of existingList) {
    const aliased = stripDerivedKeysFromView(
      applyLegacyKeyAliasesToView(schema, raw),
      derivedKeys
    );
    if (defaults.includes(aliased.id as DataViewType)) {
      out.push(applyLegacySeedToPristineDefault(schema, aliased, seed));
      continue;
    }
    if (aliased.id.startsWith('af_') || !isBuiltinViewId(aliased.id)) {
      out.push(aliased);
      continue;
    }
    const template = buildDefaultViewFor(schema, aliased.type, {}, { legacyTemplate: true });
    const modified = !sameLegacyBuiltinConfig(aliased, template);
    if (modified) {
      out.push(aliased);
      continue;
    }
    if (options.activeViewId === aliased.id && !isLegacyTodoListActiveFallback(schema, aliased)) {
      out.push(aliased);
    }
  }
  return out.length > 0 ? out : defaultViewsFor(schema, seed);
}

/**
 * 确保视图集合满足默认视图集契约（读取 / 写入前调用）：
 * - 空集合 → 只 seed 默认集（不再预创建 board/gallery/list/feed/timeline）；
 * - 非空 → 走幂等收敛迁移 `migrateViewsV2`（不复活用户已删除的默认视图）。
 */
export function ensureDefaultViews<T>(
  schema: ObjectViewSchema<T>,
  existing: readonly ViewConfig[],
  seed: LegacyViewSeed = {},
  options: MigrateViewsOptions = {}
): ViewConfig[] {
  if (existing.length === 0) return defaultViewsFor(schema, seed);
  const migrated = migrateViewsV2(schema, existing, seed, options);
  return migrated.length > 0 ? migrated : defaultViewsFor(schema, seed);
}

/**
 * @deprecated Item 146：语义改为 `ensureDefaultViews`（默认视图集 + 幂等收敛迁移）；旧名保留兼容。
 */
export function ensureBuiltinViews<T>(
  schema: ObjectViewSchema<T>,
  existing: readonly ViewConfig[],
  seed: LegacyViewSeed = {}
): ViewConfig[] {
  return ensureDefaultViews(schema, existing, seed);
}

export function isBuiltinViewId(id: string): boolean {
  return BUILTIN_VIEW_IDS.includes(id);
}

export interface ViewDeleteGuardResult {
  allowed: boolean;
  /** 拒绝原因（可见提示文案，供 UI 展示）；允许时为 null。 */
  message: string | null;
}

/**
 * 删除守卫（design.md §24.3.1 / §24.4）：所有视图（含默认）均可删，仅看数量不看 id 前缀；
 * 最后一个视图拒绝删除并返回可见提示文案「至少保留 1 个视图」。
 */
export function viewDeleteGuard(
  views: readonly ViewConfig[],
  id: string
): ViewDeleteGuardResult {
  if (!views.some((v) => v.id === id)) return { allowed: false, message: null };
  if (views.length <= 1) return { allowed: false, message: VIEW_DELETE_GUARD_MESSAGE };
  return { allowed: true, message: null };
}

/** 创建 / 复制视图（id 由调用方生成；新增视图继承 defaultHidden；clone 复制全部配置）。 */
export function createViewForSchema<T>(
  schema: ObjectViewSchema<T>,
  input: { id: string; name: string; type: DataViewType; copyFrom?: ViewConfig | null }
): ViewConfig {
  const base = input.copyFrom ?? null;
  const view = createViewConfig({
    id: input.id,
    name: input.name,
    type: input.type,
    schemaUrn: schema.specUrn,
    sort: base ? base.sort : [],
    filter: base ? base.filter : null,
    groupBy: base
      ? base.groupBy
      : input.type === 'board'
        ? boardColumnField(schema)
        : null,
    fields: base
      ? {
          order: [...base.fields.order],
          hidden: [...base.fields.hidden],
          widths: { ...base.fields.widths },
        }
      : { order: [], hidden: defaultHiddenKeysOf(schema), widths: {} },
    density: base ? base.density : 'default',
    cardSize: base ? base.cardSize : 'm',
    dateField: base
      ? base.dateField
      : input.type === 'timeline'
        ? schema.timelineField ?? null
        : input.type === 'feed'
          ? schema.feedField ?? null
          : null,
    pageSize: base?.pageSize,
    ...(base?.manualOrder ? { manualOrder: [...base.manualOrder] } : {}),
    ...(base?.collapsedColumns ? { collapsedColumns: [...base.collapsedColumns] } : {}),
    ...(base?.collapsedGroups ? { collapsedGroups: [...base.collapsedGroups] } : {}),
    ...(base?.selection ? { selection: true } : {}),
  });
  return sanitizeViewForSchema(schema, view);
}

/**
 * 分组能力 ≠ 写回能力（design.md §24.8.1 A）：
 * `[...dataFields, ...filterOnlyFields]` 中 kind ∈ {enum,status,priority} 且 options 非空的字段
 * （**不看 writable**）+ `schema.boardField`（即使自由文本如联系人 `category`）+ `schema.groupableFields`。
 * 只读对象（账单/日程/联系人/自定义）同样可分组；不依赖写入口。
 */
export function groupableFieldsOf<T>(schema: ObjectViewSchema<T>): ViewFieldDef<T>[] {
  const out: ViewFieldDef<T>[] = [];
  const seen = new Set<string>();
  const push = (def: ViewFieldDef<T> | null | undefined) => {
    if (!def || seen.has(def.key)) return;
    seen.add(def.key);
    out.push(def);
  };
  const candidates = [...dataFieldsOf(schema), ...(schema.filterOnlyFields ?? [])];
  for (const f of candidates) {
    if (
      (f.kind === 'enum' || f.kind === 'status' || f.kind === 'priority') &&
      (f.options?.length ?? 0) > 0
    ) {
      push(f);
    }
  }
  if (schema.boardField) push(findFieldDef(schema, schema.boardField));
  for (const key of schema.groupableFields ?? []) push(findFieldDef(schema, key));
  return out;
}

/** 该视图类型是否支持 groupBy（design.md §24.8.1 B）：缺省 table/list/gallery/board；feed/timeline 不支持。 */
export function supportsGroupBy<T>(schema: ObjectViewSchema<T>, viewType: DataViewType): boolean {
  const allowed = schema.supportsGroupBy ?? DEFAULT_GROUP_BY_VIEW_TYPES;
  return allowed.includes(viewType);
}

/** 不支持分组时的可见说明文案（UI 禁用 + 展示；支持时返回 null）。 */
export function groupByUnsupportedMessage<T>(
  schema: ObjectViewSchema<T>,
  viewType: DataViewType
): string | null {
  if (supportsGroupBy(schema, viewType)) return null;
  if (viewType === 'feed') return '动态不支持分组';
  if (viewType === 'timeline') return '时间线暂不支持分组';
  return '当前视图不支持分组';
}

/** 看板实际分组字段：`view.groupBy ?? schema.boardField ?? groupable[0]`（无效 groupBy 忽略）。 */
export function boardColumnField<T>(
  schema: ObjectViewSchema<T>,
  view?: Pick<ViewConfig, 'groupBy'> | null
): string | null {
  const explicit = view?.groupBy ?? null;
  if (explicit && findFieldDef(schema, explicit)) return explicit;
  if (schema.boardField && findFieldDef(schema, schema.boardField)) return schema.boardField;
  return groupableFieldsOf(schema)[0]?.key ?? null;
}

export interface BoardGroupHint {
  field: string | null;
  available: boolean;
  reason: string | null;
}

/** 看板分组字段可用性 + 置灰原因（无可用分组字段时 available=false + 清晰原因字符串）。 */
export function boardGroupHint<T>(
  schema: ObjectViewSchema<T>,
  view?: Pick<ViewConfig, 'groupBy'> | null
): BoardGroupHint {
  const field = boardColumnField(schema, view);
  return field
    ? { field, available: true, reason: null }
    : { field: null, available: false, reason: BOARD_NO_GROUP_FIELD_REASON };
}

/** 看板跨列写回 / inline 编辑是否可用（design.md §24.8.1 A）：writable !== false && canMutate && writableFields 包含。 */
export function boardDragWritable<T>(
  schema: ObjectViewSchema<T>,
  fieldKey: string | null | undefined,
  canMutate = true
): boolean {
  if (!canMutate || !fieldKey) return false;
  const def = findFieldDef(schema, fieldKey);
  if (!def || def.writable === false) return false;
  if (schema.writableFields) return schema.writableFields.includes(fieldKey);
  return typeof schema.writeField === 'function';
}

/** 看板当前分组字段是否可拖拽写回（与 boardColumnField 协调）。 */
export function boardWritable<T>(
  schema: ObjectViewSchema<T>,
  view?: Pick<ViewConfig, 'groupBy'> | null,
  canMutate = true
): boolean {
  const field = boardColumnField(schema, view);
  if (!field) return false;
  return boardDragWritable(schema, field, canMutate);
}

/** 视图类型可用性（创建面板：不可用类型置灰 + 原因）。 */
export function viewTypeAvailability<T>(
  schema: ObjectViewSchema<T>,
  type: DataViewType
): { available: boolean; reason?: string } {
  if (type === 'board') {
    const hint = boardGroupHint(schema);
    if (!hint.available) {
      return { available: false, reason: hint.reason ?? BOARD_NO_GROUP_FIELD_REASON };
    }
  }
  if (type === 'timeline' || type === 'feed') {
    const dataFields = dataFieldsOf(schema);
    const hasDate = dataFields.some(
      (f) => f.kind === 'date' || f.kind === 'datetime' || f.key === 'updated_at'
    );
    if (!hasDate) return { available: false, reason: '该对象没有日期字段' };
  }
  return { available: true };
}

/** 纯函数：构造合并后的过滤组（保留 combinator + query；空则 null）。 */
export function buildFilterGroup(
  combinator: 'and' | 'or',
  conditions: readonly ObjectFilterCondition[],
  query?: string
): ViewFilterGroup | null {
  const trimmed = query?.trim() ?? '';
  if (conditions.length === 0 && !trimmed) return null;
  return trimmed
    ? { combinator, conditions: [...conditions], query: trimmed }
    : { combinator, conditions: [...conditions] };
}
