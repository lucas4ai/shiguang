/**
 * v3.0 视图配置迁移：`appflowy_views_v1` → `data_views_v2`（design.md §24.4 · architecture-v3 §4.1–4.2 · Item 133）。
 *
 * 迁移算法（纯函数可测、幂等）：
 *   1. 解析 v1（实际形态：`{ version: 1, views: Record<specUrn, AppFlowyView[]> }`；
 *      亦兼容数组形态 `{ views: [{ id, name, type, schemaUrn, settings }] }`）；
 *   2. 逐视图：
 *      - `type: 'grid'` → `'table'`（保留原 id，`af_` / 内置 id 原样保留）；
 *      - `fields.order = settings.fieldOrder ?? 历史 shiguang_columns_<urn>.order 种子`；
 *      - `fields.hidden = settings.hiddenFields ?? []`；
 *      - `fields.widths = {}`（v1 无宽度 → 默认权重）；
 *      - `sort = settings.sort / sorts`（≤3 级）；`filter = settings.filter / filters + search`；
 *      - `groupBy / dateField / cardSize` 原样（v1 compact|comfortable → v2 s|m）；
 *      - `density = 'default'`；`manualOrder` 不写；
 *   3. 派生字段剔除：fields.order / fields.hidden 中的 derived key（默认 `overdue`）移除；
 *   4. 已知字段表给出时，未知 key 丢弃（未给出时保留非派生 key，交由读取侧合并）；
 *   5. 空 views → `{ version: 2, views: {} }`（由页面补内置默认视图）。
 *
 * 读路径：`data_views_v2` 有效 → 直接用；缺失/无效 → 读 `appflowy_views_v1` → 迁移 → 写回 v2；
 * **v1 键保留不删**（回滚用）；写只写 v2。
 */
import {
  DATA_VIEW_TYPES,
  LEGACY_VIEW_TYPE_ALIASES,
  VIEWS_V2_META_KEY,
  VIEWS_V2_VERSION,
  emptyDataViewsV2State,
  normalizeViewConfig,
  normalizeViewsV2State,
  type DataViewType,
  type DataViewsV2State,
  type ViewConfig,
  type ViewFilterGroup,
  type ViewSortRule,
} from './viewConfig';
import type { ObjectFilterCondition } from '../components/shared/useObjectFilters';

export const VIEWS_V1_META_KEY = 'appflowy_views_v1';
export const FIELD_ORDER_STORAGE_KEY_V3 = 'shiguang_field_order_v1';
export const LEGACY_COLUMNS_PREFIX = 'shiguang_columns_';

/** v1 常见派生筛选项（不得进入 fields.order / 数据列，design.md §24.4 / R31 P0-1）。 */
export const DEFAULT_DERIVED_FIELD_KEYS: readonly string[] = ['overdue'];

const VIEW_TYPE_LABELS: Record<DataViewType, string> = {
  table: '表格',
  board: '看板',
  gallery: '画廊',
  list: '列表',
  feed: '动态',
  timeline: '时间线',
};

export interface ViewMigrationOptions {
  /** 每 specUrn 的已知数据字段 keys（给出时未知 key 丢弃）。 */
  knownFields?: Record<string, readonly string[]>;
  /** 每 specUrn 的派生字段 keys（默认含 `overdue`）。 */
  derivedFields?: Record<string, readonly string[]>;
  /** 历史列顺序种子：按 specUrn 的 order，或同步读取函数。 */
  legacyColumns?: Record<string, readonly string[] | null | undefined> | ((specUrn: string) => readonly string[] | null | undefined);
  /** 默认派生字段（未在 derivedFields 给出时使用）。 */
  defaultDerivedFields?: readonly string[];
  /**
   * Item 146：旧列 / 筛选 / 排序键别名（按 specUrn；通用别名 `LEGACY_KEY_ALIASES` 由调用方合并）。
   * 仅在读取 / 迁移时映射，写回恒用新键。
   */
  keyAliases?:
    | Record<string, Record<string, string> | undefined>
    | ((specUrn: string) => Record<string, string> | undefined);
  /**
   * Item 146：已存在 v2 数据的幂等收敛迁移（design.md §24.3.2）。
   * 例：`dataViewModel.migrateViewsV2` 按各对象 schema 逐 urn 收敛；返回新状态且与旧不同时写回 `data_views_v2`。
   */
  converge?: (state: DataViewsV2State) => DataViewsV2State;
}

function keyAliasesFor(urn: string, options: ViewMigrationOptions): Record<string, string> {
  const source = options.keyAliases;
  if (!source) return {};
  const raw = typeof source === 'function' ? source(urn) : source[urn];
  return raw ?? {};
}

function aliasKey(key: string, aliases: Record<string, string>): string {
  return aliases[key] ?? key;
}

interface RawV1View {
  id?: unknown;
  name?: unknown;
  type?: unknown;
  schemaUrn?: unknown;
  schema_urn?: unknown;
  sorts?: unknown;
  sort?: unknown;
  filters?: unknown;
  filter?: unknown;
  combinator?: unknown;
  search?: unknown;
  settings?: Record<string, unknown>;
  fields?: Record<string, unknown>;
  manualOrder?: unknown;
  collapsedColumns?: unknown;
  groupBy?: unknown;
  dateField?: unknown;
  cardSize?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizedUrn(raw: unknown): string | null {
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

function pickLegacyColumns(urn: string, options: ViewMigrationOptions): string[] {
  const source = options.legacyColumns;
  if (!source) return [];
  const raw = typeof source === 'function' ? source(urn) : source[urn];
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const key = item.trim();
    if (key && !out.includes(key)) out.push(key);
  }
  return out;
}

function filterFieldKeys(
  keys: readonly string[],
  urn: string,
  options: ViewMigrationOptions,
  kind: 'order' | 'hidden'
): string[] {
  const known = options.knownFields?.[urn];
  const knownSet = known ? new Set(known) : null;
  const aliases = keyAliasesFor(urn, options);
  const derived = new Set<string>([
    ...(options.defaultDerivedFields ?? DEFAULT_DERIVED_FIELD_KEYS),
    ...(options.derivedFields?.[urn] ?? []),
  ]);
  const out: string[] = [];
  for (const item of keys) {
    const rawKey = typeof item === 'string' ? item.trim() : '';
    if (!rawKey) continue;
    const key = aliasKey(rawKey, aliases);
    if (out.includes(key)) continue;
    if (derived.has(key)) continue;
    if (knownSet && !knownSet.has(key)) continue;
    out.push(key);
  }
  // 标题主列恒保留在可见字段（hidden 中剔除 title）。
  if (kind === 'hidden') return out.filter((key) => key !== 'title');
  return out;
}

function normalizeSorts(raw: unknown, urn: string, options: ViewMigrationOptions): ViewSortRule[] {
  if (!Array.isArray(raw)) return [];
  const known = options.knownFields?.[urn];
  const knownSet = known ? new Set(known) : null;
  const aliases = keyAliasesFor(urn, options);
  const out: ViewSortRule[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const rawField = typeof item.field === 'string' ? item.field.trim() : '';
    const field = rawField ? aliasKey(rawField, aliases) : '';
    if (!field || out.some((r) => r.field === field)) continue;
    if (knownSet && !knownSet.has(field)) continue;
    out.push({ field, direction: item.direction === 'desc' ? 'desc' : 'asc' });
    if (out.length >= 3) break;
  }
  return out;
}

function normalizeConditions(
  raw: unknown,
  aliases: Record<string, string> = {}
): ObjectFilterCondition[] {
  if (!Array.isArray(raw)) return [];
  const out: ObjectFilterCondition[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const rawField = typeof item.field === 'string' ? item.field.trim() : '';
    const field = rawField ? aliasKey(rawField, aliases) : '';
    const op = typeof item.op === 'string' ? item.op.trim() : '';
    if (!field || !op) continue;
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `fc_${field}_${op}`;
    out.push({
      id,
      field,
      op: op as ObjectFilterCondition['op'],
      value: typeof item.value === 'string' ? item.value : item.value == null ? '' : String(item.value),
    });
  }
  return out;
}

function normalizeFilterFromV1(
  raw: unknown,
  rawCombinator: unknown,
  rawSearch: unknown,
  aliases: Record<string, string> = {}
): ViewFilterGroup | null {
  let conditions: ObjectFilterCondition[] = [];
  let combinator: 'and' | 'or' = rawCombinator === 'or' ? 'or' : 'and';
  let query = typeof rawSearch === 'string' ? rawSearch.trim() : '';
  if (Array.isArray(raw)) {
    conditions = normalizeConditions(raw, aliases);
  } else if (isRecord(raw)) {
    const rec = raw as Record<string, unknown>;
    conditions = normalizeConditions(rec.conditions, aliases);
    if (rec.combinator === 'or' || rec.combinator === 'and') combinator = rec.combinator;
    if (typeof rec.query === 'string' && rec.query.trim()) query = rec.query.trim();
  }
  if (conditions.length === 0 && !query) return null;
  return query ? { combinator, conditions, query } : { combinator, conditions };
}

function normalizeCardSize(raw: unknown): 's' | 'm' | 'l' {
  if (raw === 's' || raw === 'l' || raw === 'm') return raw;
  // v1：'compact' | 'comfortable'
  if (raw === 'compact') return 's';
  if (raw === 'comfortable') return 'm';
  return 'm';
}

function parseV1Entries(input: unknown): { urn: string; raw: RawV1View; index: number }[] {
  if (!isRecord(input)) return [];
  const viewsField = input.views;
  const entries: { urn: string; raw: RawV1View; index: number }[] = [];
  if (Array.isArray(viewsField)) {
    viewsField.forEach((item, index) => {
      if (!isRecord(item)) return;
      const urn = normalizedUrn(item.schemaUrn) ?? normalizedUrn(item.schema_urn) ?? '';
      entries.push({ urn, raw: item as RawV1View, index });
    });
    return entries;
  }
  if (isRecord(viewsField)) {
    let index = 0;
    for (const [urn, list] of Object.entries(viewsField)) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (!isRecord(item)) continue;
        entries.push({ urn: urn.trim() || normalizedUrn(item.schemaUrn) || '', raw: item as RawV1View, index });
        index += 1;
      }
    }
  }
  return entries;
}

function migrateOneView(entry: { urn: string; raw: RawV1View; index: number }, options: ViewMigrationOptions): { urn: string; view: ViewConfig } | null {
  const { raw } = entry;
  const urn = entry.urn || normalizedUrn(raw.schemaUrn) || normalizedUrn(raw.schema_urn) || '';
  if (!urn) return null;
  const settings = isRecord(raw.settings) ? (raw.settings as Record<string, unknown>) : {};
  const rawType = typeof raw.type === 'string' ? raw.type.trim().toLowerCase() : '';
  const mappedType: DataViewType =
    LEGACY_VIEW_TYPE_ALIASES[rawType] ?? ((DATA_VIEW_TYPES as readonly string[]).includes(rawType) ? (rawType as DataViewType) : 'table');
  const rawId = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `af_migrated_${entry.index}`;
  const rawName = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : VIEW_TYPE_LABELS[mappedType];

  const rawFieldOrder =
    (Array.isArray(settings.fieldOrder) ? settings.fieldOrder : null) ??
    (Array.isArray(settings.field_order) ? settings.field_order : null) ??
    (isRecord(raw.fields) && Array.isArray(raw.fields.order) ? (raw.fields.order as unknown[]) : null) ??
    pickLegacyColumns(urn, options);
  const order = filterFieldKeys(
    (rawFieldOrder as unknown[]).filter((k): k is string => typeof k === 'string'),
    urn,
    options,
    'order'
  );

  const rawHidden =
    (Array.isArray(settings.hiddenFields) ? settings.hiddenFields : null) ??
    (Array.isArray(settings.hidden_fields) ? settings.hidden_fields : null) ??
    (isRecord(raw.fields) && Array.isArray(raw.fields.hidden) ? (raw.fields.hidden as unknown[]) : null) ??
    [];
  const hidden = filterFieldKeys(
    (rawHidden as unknown[]).filter((k): k is string => typeof k === 'string'),
    urn,
    options,
    'hidden'
  );

  const sortsSource = raw.sorts ?? raw.sort ?? settings.sort ?? settings.sorts;
  const sorts = normalizeSorts(sortsSource, urn, options);

  const aliases = keyAliasesFor(urn, options);
  const filtersSource = raw.filters ?? raw.filter ?? settings.filter ?? settings.filters;
  const filter = normalizeFilterFromV1(
    filtersSource,
    raw.combinator ?? settings.combinator,
    raw.search ?? settings.search ?? settings.query,
    aliases
  );

  const rawGroupBy =
    normalizedUrn(settings.groupBy) ?? normalizedUrn(settings.group_by) ?? normalizedUrn(raw.groupBy);
  const groupBy = rawGroupBy ? aliasKey(rawGroupBy, aliases) : null;
  const rawDateField =
    normalizedUrn(settings.dateField) ?? normalizedUrn(settings.date_field) ?? normalizedUrn(raw.dateField);
  const dateField = rawDateField ? aliasKey(rawDateField, aliases) : null;
  const cardSize = normalizeCardSize(settings.cardSize ?? raw.cardSize ?? raw.fields?.cardSize);

  const rawWidths = isRecord(raw.fields) && isRecord(raw.fields.widths) ? raw.fields.widths : {};
  const collapsedSource = raw.collapsedColumns ?? settings.collapsedColumns;
  const collapsedColumns = Array.isArray(collapsedSource)
    ? collapsedSource.filter((k): k is string => typeof k === 'string')
    : [];

  const view = normalizeViewConfig(
    {
      id: rawId,
      name: rawName,
      type: mappedType,
      schemaUrn: urn,
      sort: sorts,
      filter,
      groupBy,
      fields: { order, hidden, widths: rawWidths },
      density: 'default',
      cardSize,
      dateField,
      pageSize: raw.fields?.pageSize,
      ...(Array.isArray(raw.manualOrder) ? { manualOrder: raw.manualOrder } : {}),
      ...(collapsedColumns.length > 0 ? { collapsedColumns } : {}),
    },
    urn
  );
  if (!view) return null;
  return { urn, view };
}

/**
 * `appflowy_views_v1` → `data_views_v2`。幂等：输入已是 v2 结构时原样归一化返回。
 */
export function migrateViewsV1ToV2(input: unknown, options: ViewMigrationOptions = {}): DataViewsV2State {
  if (!isRecord(input)) return emptyDataViewsV2State();
  if (Number(input.version) === VIEWS_V2_VERSION) {
    return normalizeViewsV2State(input) ?? emptyDataViewsV2State();
  }
  const state = emptyDataViewsV2State();
  for (const entry of parseV1Entries(input)) {
    const migrated = migrateOneView(entry, options);
    if (!migrated) continue;
    (state.views[migrated.urn] ??= []).push(migrated.view);
  }
  return state;
}

/** 幂等合并：把 v1 迁移结果并入已有 v2（同 id 不覆盖）。 */
export function mergeMigratedViews(existing: DataViewsV2State, migrated: DataViewsV2State): DataViewsV2State {
  const out: DataViewsV2State = {
    version: VIEWS_V2_VERSION,
    views: Object.fromEntries(Object.entries(existing.views).map(([urn, list]) => [urn, [...list]])),
  };
  for (const [urn, list] of Object.entries(migrated.views)) {
    const bucket = (out.views[urn] ??= []);
    for (const view of list) {
      if (!bucket.some((v) => v.id === view.id)) bucket.push(view);
    }
  }
  return out;
}

export interface MetaRepositoryLike {
  getMeta<T = unknown>(key: string): Promise<T | null | undefined>;
  setMeta(key: string, value: unknown): Promise<void>;
}

export interface ReadViewsResult {
  state: DataViewsV2State;
  source: 'v2' | 'v1' | 'empty';
  /** 是否由 v1 迁移得到（调用方已写回 v2）。 */
  migrated: boolean;
  /** 写回 v2 是否成功（失败不回滚内存结果）。 */
  persisted: boolean;
  /** Item 146：已存在 v2 数据经 `converge` 收敛后发生变化并写回。 */
  converged?: boolean;
}

async function persistV2(repo: MetaRepositoryLike, state: DataViewsV2State): Promise<boolean> {
  try {
    await repo.setMeta(VIEWS_V2_META_KEY, state);
    return true;
  } catch {
    return false;
  }
}

/**
 * 读路径（architecture-v3 §4.2 + design.md §24.3.2）：先读 `data_views_v2`；缺失/无效 → 读
 * `appflowy_views_v1` → 迁移 → `setMeta(data_views_v2, migrated)`；v1 键保留不删。空 v1 → empty（不写 v2）。
 * 若给出 `converge`（Item 146 幂等收敛迁移），v2/v1 结果均先收敛，发生变化才写回 `data_views_v2`（不新增 v3 键）。
 */
export async function readViewsV2(
  repo: MetaRepositoryLike,
  options: ViewMigrationOptions = {}
): Promise<ReadViewsResult> {
  let rawV2: unknown = null;
  try {
    rawV2 = await repo.getMeta<unknown>(VIEWS_V2_META_KEY);
  } catch {
    rawV2 = null;
  }
  const normalizedV2 = normalizeViewsV2State(rawV2);
  if (normalizedV2 && (Number((rawV2 as Record<string, unknown>)?.version) === VIEWS_V2_VERSION || Object.keys(normalizedV2.views).length > 0)) {
    if (!options.converge) {
      return { state: normalizedV2, source: 'v2', migrated: false, persisted: false, converged: false };
    }
    const convergedState = options.converge(normalizedV2);
    const changed = JSON.stringify(convergedState) !== JSON.stringify(normalizedV2);
    const persisted = changed ? await persistV2(repo, convergedState) : false;
    return {
      state: convergedState,
      source: 'v2',
      migrated: false,
      persisted,
      converged: changed,
    };
  }

  let rawV1: unknown = null;
  try {
    rawV1 = await repo.getMeta<unknown>(VIEWS_V1_META_KEY);
  } catch {
    rawV1 = null;
  }
  const migratedRaw = migrateViewsV1ToV2(rawV1, options);
  if (Object.keys(migratedRaw.views).length === 0) {
    return { state: emptyDataViewsV2State(), source: 'empty', migrated: false, persisted: false, converged: false };
  }
  const migrated = options.converge ? options.converge(migratedRaw) : migratedRaw;
  const persisted = await persistV2(repo, migrated);
  return { state: migrated, source: 'v1', migrated: true, persisted, converged: false };
}
