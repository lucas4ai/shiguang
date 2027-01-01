/**
 * v3.0 `ViewConfig` / `data_views_v2` 模型（design.md §24.4 · architecture-v3 §2.2 / §4 · Item 133）。
 *
 * 类型 + 默认值 + 校验归一化（纯函数，无 React / DOM 依赖）。
 * 持久化键：服务端 meta `data_views_v2 = { version: 2, views: Record<specUrn, ViewConfig[]> }`
 * （与 `appflowy_views_v1` 同形——按 specUrn 分组；`grid` 归一为 `table`）。
 * 迁移算法见 `src/utils/viewConfigMigration.ts`。
 */
import type { ObjectFilterCondition } from '../components/shared/useObjectFilters';
import type { FieldDef } from './fieldDisplay';
import { defaultAlignOf } from './fieldDisplay';

export type { FieldDef, FieldKind, FieldOption } from './fieldDisplay';

export const DATA_VIEW_TYPES = ['table', 'board', 'gallery', 'list', 'feed', 'timeline'] as const;
export type DataViewType = (typeof DATA_VIEW_TYPES)[number];

/** 兼容别名：v1 的 `grid` = v2 的 `table`（同一渲染，design.md §32-9）。 */
export const LEGACY_VIEW_TYPE_ALIASES: Record<string, DataViewType> = {
  grid: 'table',
  table: 'table',
  board: 'board',
  gallery: 'gallery',
  list: 'list',
  feed: 'feed',
  timeline: 'timeline',
};

export const VIEW_DENSITIES = ['compact', 'default'] as const;
export type ViewDensity = (typeof VIEW_DENSITIES)[number];

export const VIEW_CARD_SIZES = ['s', 'm', 'l'] as const;
export type ViewCardSize = (typeof VIEW_CARD_SIZES)[number];

export const VIEW_CONFIG_LIMITS = {
  maxSortRules: 3,
  maxManualOrder: 200,
  columnMinWidth: 56,
  columnMaxWidth: 480,
  maxNameLength: 16,
  defaultPageSize: 60,
  pageSizeMin: 1,
  pageSizeMax: 500,
} as const;

export interface ViewSortRule {
  field: string;
  direction: 'asc' | 'desc';
}

export interface ViewFilterGroup {
  combinator: 'and' | 'or';
  conditions: ObjectFilterCondition[];
  /** 视图内即时搜索关键词（可选）。 */
  query?: string;
}

export interface ViewFieldsConfig {
  /** 字段顺序（仅数据字段；derived 不得进入）。 */
  order: string[];
  /** 隐藏字段 key（仅视图级；侧栏不跟随隐藏）。 */
  hidden: string[];
  /** 表格列宽 px（min 56 / max 480）。 */
  widths: Record<string, number>;
}

export interface ViewConfig {
  /** `af_<uuid>` 或内置视图 id（内置 id 沿用原 ViewSwitcher id，不可重编号）。 */
  id: string;
  name: string;
  type: DataViewType;
  schemaUrn: string;
  sort: ViewSortRule[];
  filter: ViewFilterGroup | null;
  groupBy: string | null;
  fields: ViewFieldsConfig;
  density: ViewDensity;
  cardSize: ViewCardSize;
  dateField: string | null;
  /** 手动排序（object_id，≤200；仅 sort 为空时生效）。 */
  manualOrder?: string[];
  /** 每列批次大小（默认 60）。 */
  pageSize: number;
  /** 看板列折叠（兼容旧 `shiguang_board_<urn>`）。 */
  collapsedColumns?: string[];
  /**
   * 行选择列开关（Item 164 · design.md §24.6.1 #1 / §24.15）：**缺省关闭**（省略 = false），
   * 用户显式开启后写入 `data_views_v2`（按视图持久化，表格与移动卡片同一开关）。
   */
  selection?: boolean;
  /**
   * 分组折叠（Item 146 · design.md §24.4 / §24.8.1）：按**组值**存，不按组序号；
   * 与 `groupBy` 字段解耦（换分组字段时旧值保留但不命中）；table/list/gallery 持久化。
   */
  collapsedGroups?: string[];
}

/** 服务端 meta `data_views_v2` 结构（与 v1 同形：按 specUrn 分组）。 */
export interface DataViewsV2State {
  version: 2;
  views: Record<string, ViewConfig[]>;
}

export const VIEWS_V2_META_KEY = 'data_views_v2';
export const VIEWS_V2_VERSION = 2;

export function emptyDataViewsV2State(): DataViewsV2State {
  return { version: VIEWS_V2_VERSION, views: {} };
}

export function normalizeDataViewType(raw: unknown): DataViewType {
  if (typeof raw === 'string') {
    const mapped = LEGACY_VIEW_TYPE_ALIASES[raw.trim().toLowerCase()];
    if (mapped) return mapped;
  }
  return 'table';
}

export function isDataViewType(raw: unknown): raw is DataViewType {
  return typeof raw === 'string' && (DATA_VIEW_TYPES as readonly string[]).includes(raw);
}

function toStringArray(raw: unknown, limit = Infinity): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const key = item.trim();
    if (!key || out.includes(key)) continue;
    out.push(key);
    if (out.length >= limit) break;
  }
  return out;
}

function normalizeSort(raw: unknown): ViewSortRule[] {
  if (!Array.isArray(raw)) return [];
  const out: ViewSortRule[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const field = typeof rec.field === 'string' ? rec.field.trim() : '';
    if (!field || out.some((r) => r.field === field)) continue;
    const direction = rec.direction === 'desc' ? 'desc' : 'asc';
    out.push({ field, direction });
    if (out.length >= VIEW_CONFIG_LIMITS.maxSortRules) break;
  }
  return out;
}

function normalizeCondition(raw: unknown): ObjectFilterCondition | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const field = typeof rec.field === 'string' ? rec.field.trim() : '';
  const op = typeof rec.op === 'string' ? rec.op.trim() : '';
  if (!field || !op) return null;
  return {
    id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `fc_${field}_${op}`,
    field,
    op: op as ObjectFilterCondition['op'],
    value: typeof rec.value === 'string' ? rec.value : rec.value == null ? '' : String(rec.value),
  };
}

function normalizeFilter(raw: unknown): ViewFilterGroup | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const conditions = Array.isArray(rec.conditions)
    ? rec.conditions.map(normalizeCondition).filter((c): c is ObjectFilterCondition => c !== null)
    : [];
  const query = typeof rec.query === 'string' ? rec.query.trim() : '';
  if (conditions.length === 0 && !query) return null;
  const combinator = rec.combinator === 'or' ? 'or' : 'and';
  return query ? { combinator, conditions, query } : { combinator, conditions };
}

function normalizeFields(raw: unknown): ViewFieldsConfig {
  const rec = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const order = toStringArray(rec.order);
  const hidden = toStringArray(rec.hidden);
  const widths: Record<string, number> = {};
  if (rec.widths && typeof rec.widths === 'object' && !Array.isArray(rec.widths)) {
    for (const [key, value] of Object.entries(rec.widths as Record<string, unknown>)) {
      if (!key || typeof value !== 'number' || !Number.isFinite(value)) continue;
      const clamped = Math.max(
        VIEW_CONFIG_LIMITS.columnMinWidth,
        Math.min(VIEW_CONFIG_LIMITS.columnMaxWidth, Math.round(value))
      );
      widths[key] = clamped;
    }
  }
  return { order, hidden, widths };
}

function normalizeNullableKey(raw: unknown): string | null {
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

/** 校验并归一化一个视图（无效 id / schemaUrn → `null`，由调用方丢弃）。 */
export function normalizeViewConfig(raw: unknown, fallbackSchemaUrn = ''): ViewConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const id = typeof rec.id === 'string' ? rec.id.trim() : '';
  if (!id) return null;
  const schemaUrn =
    typeof rec.schemaUrn === 'string' && rec.schemaUrn.trim()
      ? rec.schemaUrn.trim()
      : typeof rec.schema_urn === 'string' && rec.schema_urn.trim()
        ? rec.schema_urn.trim()
        : fallbackSchemaUrn;
  if (!schemaUrn) return null;
  const rawName = typeof rec.name === 'string' ? rec.name.trim() : '';
  const name = (rawName || '未命名视图').slice(0, VIEW_CONFIG_LIMITS.maxNameLength);
  const density: ViewDensity = rec.density === 'compact' ? 'compact' : 'default';
  const cardSize: ViewCardSize = rec.cardSize === 's' || rec.cardSize === 'l' ? rec.cardSize : 'm';
  const rawPage = typeof rec.pageSize === 'number' && Number.isFinite(rec.pageSize) ? Math.round(rec.pageSize) : VIEW_CONFIG_LIMITS.defaultPageSize;
  const pageSize = Math.max(VIEW_CONFIG_LIMITS.pageSizeMin, Math.min(VIEW_CONFIG_LIMITS.pageSizeMax, rawPage));
  const manualOrder = toStringArray(rec.manualOrder, VIEW_CONFIG_LIMITS.maxManualOrder);
  const collapsedColumns = toStringArray(rec.collapsedColumns);
  const collapsedGroups = toStringArray(rec.collapsedGroups);
  const view: ViewConfig = {
    id,
    name,
    type: normalizeDataViewType(rec.type),
    schemaUrn,
    sort: normalizeSort(rec.sort),
    filter: normalizeFilter(rec.filter),
    groupBy: normalizeNullableKey(rec.groupBy),
    fields: normalizeFields(rec.fields),
    density,
    cardSize,
    dateField: normalizeNullableKey(rec.dateField),
    pageSize,
  };
  const selection = rec.selection === true;
  if (manualOrder.length > 0) view.manualOrder = manualOrder;
  if (collapsedColumns.length > 0) view.collapsedColumns = collapsedColumns;
  if (collapsedGroups.length > 0) view.collapsedGroups = collapsedGroups;
  if (selection) view.selection = true;
  return view;
}

/** 新建视图（补默认值 + 校验）：id / name / schemaUrn 必填，其余取默认。 */
export function createViewConfig(
  input: Partial<ViewConfig> & { id: string; name?: string; schemaUrn: string }
): ViewConfig {
  const normalized = normalizeViewConfig(
    {
      ...input,
      name: input.name ?? '未命名视图',
    },
    input.schemaUrn
  );
  if (!normalized) throw new Error('createViewConfig requires id and schemaUrn');
  return normalized;
}

/** 归一化 `data_views_v2` 状态；结构不可识别 → `null`（调用方回退 v1 / 默认）。 */
export function normalizeViewsV2State(raw: unknown): DataViewsV2State | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (rec.version !== undefined && Number(rec.version) !== VIEWS_V2_VERSION) return null;
  if (!rec.views || typeof rec.views !== 'object') return null;
  const views: Record<string, ViewConfig[]> = {};
  if (Array.isArray(rec.views)) {
    // 容忍数组形态（architecture-v3 §4.2 伪代码）：按 view.schemaUrn 分组。
    for (const item of rec.views) {
      const view = normalizeViewConfig(item);
      if (!view) continue;
      (views[view.schemaUrn] ??= []).push(view);
    }
    return { version: VIEWS_V2_VERSION, views };
  }
  for (const [urn, list] of Object.entries(rec.views as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const normalized: ViewConfig[] = [];
    for (const item of list) {
      const view = normalizeViewConfig(item, urn);
      if (view) normalized.push(view);
    }
    if (normalized.length > 0) views[urn] = normalized;
  }
  return { version: VIEWS_V2_VERSION, views };
}

/** 查找某 spec 下的视图（缺省返回 null）。 */
export function findViewConfig(state: DataViewsV2State | null | undefined, specUrn: string, viewId: string): ViewConfig | null {
  if (!state) return null;
  const list = state.views[specUrn] ?? [];
  return list.find((v) => v.id === viewId) ?? null;
}

/** 字段默认对齐（转发 fieldDisplay，供后续 DataView 使用）。 */
export function fieldAlignOf(def: Pick<FieldDef, 'kind' | 'align'>): 'left' | 'right' | 'center' {
  return def.align ?? defaultAlignOf(def.kind);
}
