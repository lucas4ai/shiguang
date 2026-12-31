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

export function searchTextOf<T extends ShiguangObject>(schema: ObjectViewSchema<T>, obj: T): string {
  const parts: string[] = [schema.getTitle(obj), ...(obj.tags ?? [])];
  for (const def of dataFieldsOf(schema)) {
    if (def.kind === 'text' || def.kind === 'longtext' || def.kind === 'url' || def.kind === 'refs') {
      const value = fieldValueOf(schema, def, obj);
      if (typeof value === 'string' && value) parts.push(value);
      else if (value && typeof value === 'object') parts.push(safeLabel(value, ''));
    }
  }
  return parts.join(' ');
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

export type GroupBucket<T> = ValueBucket & { items: T[] };

export function optionBucketsOf<T>(def: ViewFieldDef<T>): ValueBucket[] {
  return (def.options ?? []).map((o) => ({ value: o.value, label: o.label, tone: o.tone }));
}

/** 按字段取值分组（枚举按 options 顺序，未知值追加「显示标签」桶；不输出 raw 值）。 */
export function groupRowsByField<T extends ShiguangObject>(
  schema: ObjectViewSchema<T>,
  rows: readonly T[],
  fieldKey: string | null | undefined,
  options: { keepEmpty?: boolean } = {}
): GroupBucket<T>[] {
  const def = findFieldDef(schema, fieldKey);
  if (!def) return [];
  const buckets: GroupBucket<T>[] = optionBucketsOf(def).map((b) => ({ ...b, items: [] as T[] }));
  const byValue = new Map(buckets.map((b) => [b.value, b] as const));
  for (const row of rows) {
    const key = normalizedFieldKeyValue(schema, def, row);
    let bucket = byValue.get(key);
    if (!bucket) {
      const disp = displayOf(schema, def, row);
      bucket = {
        value: key,
        label: disp.isPlaceholder ? '未设置' : disp.text,
        tone: disp.tone,
        items: [],
      };
      byValue.set(key, bucket);
      buckets.push(bucket);
    }
    bucket.items.push(row);
  }
  return options.keepEmpty === false ? buckets.filter((b) => b.items.length > 0) : buckets;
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

// ── 内置视图 + 旧偏好种子 + 清洗 ──────────────────────────────────────────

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

/** 读取旧偏好（`shiguang_columns_<urn|short>` / `shiguang_board_<urn|short>` / `shiguang_todo_sort`）。 */
export function readLegacyViewSeed(
  specUrn: string,
  storage?: ReadStorageLike | null
): LegacyViewSeed {
  const store = storage ?? defaultStorage();
  if (!store) return {};
  const seed: LegacyViewSeed = {};
  const suffixes = legacyStorageKeySuffixes(specUrn);
  let cols: unknown = null;
  for (const suffix of suffixes) {
    cols = readJson(store, `shiguang_columns_${suffix}`);
    if (cols !== null) break;
  }
  if (Array.isArray(cols)) {
    seed.columnsOrder = parseStringArray(cols);
  } else if (cols && typeof cols === 'object') {
    const rec = cols as Record<string, unknown>;
    const order = parseStringArray(rec.order);
    if (order && order.length > 0) seed.columnsOrder = order;
    const hidden = parseStringArray(rec.hidden);
    if (hidden) seed.columnsHidden = hidden;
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
    const field = legacySort === 'priority' ? 'priority' : legacySort === 'due' ? 'due_at' : 'updated_at';
    seed.tableSort = [{ field, direction: 'asc' }];
  }
  return seed;
}

/** 每对象 6 个内置默认视图（id = 视图类型，不可删除）。 */
export function defaultBuiltinViews<T>(
  schema: ObjectViewSchema<T>,
  seed: LegacyViewSeed = {}
): ViewConfig[] {
  const dataFields = dataFieldsOf(schema);
  const keys = dataFields.map((f) => f.key);
  const titleKey = titleKeyOf(schema);
  const seededOrder =
    seed.columnsOrder && seed.columnsOrder.length > 0
      ? titleFirst(mergeFieldOrder(seed.columnsOrder, keys), titleKey)
      : [];
  const hidden = seed.columnsHidden
    ? seed.columnsHidden.filter((k) => k !== titleKey && keys.includes(k))
    : dataFields
        .filter((f) => f.key !== titleKey && f.defaultHidden)
        .map((f) => f.key);
  const base = { schemaUrn: schema.specUrn };
  const table = createViewConfig({
    ...base,
    id: 'table',
    name: VIEW_TYPE_LABELS.table,
    type: 'table',
    sort: seed.tableSort ?? [],
    fields: { order: seededOrder, hidden, widths: {} },
  });
  const board = createViewConfig({
    ...base,
    id: 'board',
    name: VIEW_TYPE_LABELS.board,
    type: 'board',
    groupBy: schema.boardField ?? null,
    cardSize: 'm',
    ...(seed.boardCollapsed && seed.boardCollapsed.length > 0
      ? { collapsedColumns: seed.boardCollapsed }
      : {}),
  });
  const gallery = createViewConfig({
    ...base,
    id: 'gallery',
    name: VIEW_TYPE_LABELS.gallery,
    type: 'gallery',
    cardSize: schema.defaultCardSize ?? 'm',
  });
  const list = createViewConfig({
    ...base,
    id: 'list',
    name: VIEW_TYPE_LABELS.list,
    type: 'list',
  });
  const feed = createViewConfig({
    ...base,
    id: 'feed',
    name: VIEW_TYPE_LABELS.feed,
    type: 'feed',
    dateField: schema.feedField ?? null,
  });
  const timeline = createViewConfig({
    ...base,
    id: 'timeline',
    name: VIEW_TYPE_LABELS.timeline,
    type: 'timeline',
    dateField: schema.timelineField ?? null,
  });
  return [table, board, gallery, list, feed, timeline];
}

/** 清洗视图：丢弃未知 key / 派生字段（不得进入 order/hidden/widths/sort/filter）。 */
export function sanitizeViewForSchema<T>(
  schema: ObjectViewSchema<T>,
  view: ViewConfig
): ViewConfig {
  const dataKeys = dataFieldsOf(schema).map((f) => f.key);
  const filterKeys = new Set([
    ...dataKeys,
    ...(schema.filterOnlyFields ?? []).map((f) => f.key),
  ]);
  const titleKey = titleKeyOf(schema);
  const order = view.fields.order.filter((k) => dataKeys.includes(k));
  const hidden = view.fields.hidden.filter((k) => dataKeys.includes(k) && k !== titleKey);
  const widths: Record<string, number> = {};
  for (const [key, value] of Object.entries(view.fields.widths)) {
    if (dataKeys.includes(key)) widths[key] = value;
  }
  // 排序只允许数据字段（派生字段只用于筛选）
  const sort = view.sort.filter((r) => dataKeys.includes(r.field));
  let filter = view.filter;
  if (filter) {
    const conditions = filter.conditions.filter((c) => filterKeys.has(c.field));
    const query = filter.query?.trim() ? filter.query : undefined;
    if (conditions.length === 0 && !query) filter = null;
    else if (query) {
      filter = { combinator: filter.combinator, conditions, query };
    } else {
      filter = { combinator: filter.combinator, conditions };
    }
  }
  const candidate: ViewConfig = {
    ...view,
    sort,
    filter,
    fields: { order, hidden, widths },
  };
  const normalized = normalizeViewConfig(candidate, schema.specUrn) ?? view;
  return sameView(view, normalized) ? view : normalized;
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

/** 保证 6 个内置视图存在（保留已有配置），清洗自定义视图并追加在后。 */
export function ensureBuiltinViews<T>(
  schema: ObjectViewSchema<T>,
  existing: readonly ViewConfig[],
  seed: LegacyViewSeed = {}
): ViewConfig[] {
  const builtins = defaultBuiltinViews(schema, seed);
  const byId = new Map(existing.map((v) => [v.id, v] as const));
  const out: ViewConfig[] = [];
  for (const builtin of builtins) {
    const current = byId.get(builtin.id);
    if (current) {
      byId.delete(builtin.id);
      out.push(sanitizeViewForSchema(schema, current));
    } else {
      out.push(builtin);
    }
  }
  for (const view of existing) {
    if (!byId.has(view.id)) continue;
    byId.delete(view.id);
    out.push(sanitizeViewForSchema(schema, view));
  }
  return out;
}

export function isBuiltinViewId(id: string): boolean {
  return BUILTIN_VIEW_IDS.includes(id);
}

/** 创建 / 复制视图（id 由调用方生成；clone 时复制 sort/filter/fields 等配置）。 */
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
    groupBy: base ? base.groupBy : input.type === 'board' ? schema.boardField ?? null : null,
    fields: base
      ? {
          order: [...base.fields.order],
          hidden: [...base.fields.hidden],
          widths: { ...base.fields.widths },
        }
      : { order: [], hidden: [], widths: {} },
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
    ...(base?.manualOrder ? { manualOrder: base.manualOrder } : {}),
    ...(base?.collapsedColumns ? { collapsedColumns: base.collapsedColumns } : {}),
  });
  return sanitizeViewForSchema(schema, view);
}

/**
 * 供 DataView 工具栏「分组」下拉使用：可用于分组（且可写回）的字段（enum/status/priority）。
 * `writable: false` 的只读字段不计入 → 只读对象（账单/日程/联系人）的分组下拉禁用并提示
 * 「该对象无可用状态字段」；其只读看板仍按 `schema.boardField` 分组展示（不可拖）。
 */
export function groupableFieldsOf<T>(schema: ObjectViewSchema<T>): ViewFieldDef<T>[] {
  return dataFieldsOf(schema).filter(
    (f) =>
      f.writable !== false &&
      (f.kind === 'enum' || f.kind === 'status' || f.kind === 'priority') &&
      (f.options?.length ?? 0) > 0
  );
}

/** 视图类型可用性（创建面板：不可用类型置灰 + 原因）。 */
export function viewTypeAvailability<T>(
  schema: ObjectViewSchema<T>,
  type: DataViewType
): { available: boolean; reason?: string } {
  if (type === 'board') {
    const def = findFieldDef(schema, schema.boardField);
    const groupable = groupableFieldsOf(schema);
    if (!def && groupable.length === 0) {
      return { available: false, reason: '先配置状态/分类字段' };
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
