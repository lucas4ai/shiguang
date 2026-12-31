/**
 * v3.0 字段顺序模型（design.md §23.6 / §24.4 · architecture-v3 §4.3 · Item 133）。
 *
 * 三级优先级合并：
 *   DataView 视图级 `view.fields.order`（写 data_views_v2）
 *     ↓ 缺失则继承
 *   DetailPanel 侧栏 spec 级 `shiguang_field_order_v1[specUrn]`（写 localStorage，字段行拖拽）
 *     ↓ 缺失则继承
 *   历史种子 `shiguang_columns_<specUrn>.order`（只读，不被 v3 写入）
 *     ↓ 缺失则
 *   schema 默认顺序
 *
 * 规则：未知 key 丢弃；schema 新增字段按默认顺序追加到末尾；空/损坏 → 回退；
 * 标题恒首位不可拖（`LOCKED_FIELD_KEYS`）。
 * 纯函数 + 可注入 Storage，不依赖 React / DOM。
 */

export const FIELD_ORDER_STORAGE_KEY = 'shiguang_field_order_v1';
export const LEGACY_COLUMNS_KEY_PREFIX = 'shiguang_columns_';

/** 恒锁定（不可拖拽、恒首位）的字段 key（design.md §23.6 约束①）。 */
export const LOCKED_FIELD_KEYS: readonly string[] = ['title'];

export type FieldOrderMap = Record<string, string[]>;

type ReadStorage = Pick<Storage, 'getItem'>;
type WriteStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function resolveStorage<T extends ReadStorage | WriteStorage>(storage?: T | null): T | null {
  if (storage) return storage;
  try {
    if (typeof localStorage !== 'undefined') return localStorage as unknown as T;
  } catch {
    /* 隐私模式 / 沙箱：忽略持久化 */
  }
  return null;
}

function normalizeKeyList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const key = item.trim();
    if (!key || out.includes(key)) continue;
    out.push(key);
  }
  return out;
}

/** 解析 `shiguang_field_order_v1` 原始字符串；损坏 / 非对象 → `{}`。 */
export function parseFieldOrderMap(raw: string | null | undefined): FieldOrderMap {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: FieldOrderMap = {};
    for (const [urn, value] of Object.entries(parsed as Record<string, unknown>)) {
      const keys = normalizeKeyList(value);
      if (keys.length > 0) out[urn] = keys;
    }
    return out;
  } catch {
    return {};
  }
}

export function readFieldOrderMap(storage?: ReadStorage | null): FieldOrderMap {
  const store = resolveStorage(storage);
  if (!store) return {};
  try {
    return parseFieldOrderMap(store.getItem(FIELD_ORDER_STORAGE_KEY));
  } catch {
    return {};
  }
}

/** 读取某 spec 的持久化字段顺序；缺失 / 空 → `null`。 */
export function readFieldOrder(specUrn: string, storage?: ReadStorage | null): string[] | null {
  const map = readFieldOrderMap(storage);
  const keys = map[specUrn];
  return keys && keys.length > 0 ? keys : null;
}

/** 写入某 spec 的字段顺序（空数组等价于恢复默认：删键）。返回落库后的 keys。 */
export function writeFieldOrder(specUrn: string, keys: readonly string[], storage?: WriteStorage | null): string[] {
  const normalized = normalizeKeyList(keys);
  const store = resolveStorage(storage);
  if (normalized.length === 0) {
    clearFieldOrder(specUrn, store);
    return [];
  }
  if (!store) return normalized;
  try {
    const map = parseFieldOrderMap(store.getItem(FIELD_ORDER_STORAGE_KEY));
    map[specUrn] = normalized;
    store.setItem(FIELD_ORDER_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* 配额 / 隐私模式：忽略写失败，调用方仍按内存顺序生效 */
  }
  return normalized;
}

/** 恢复默认顺序：删除 `shiguang_field_order_v1[specUrn]` 条目（空 map 一并移除键）。 */
export function clearFieldOrder(specUrn: string, storage?: WriteStorage | null): FieldOrderMap {
  const store = resolveStorage(storage);
  if (!store) return {};
  try {
    const map = parseFieldOrderMap(store.getItem(FIELD_ORDER_STORAGE_KEY));
    delete map[specUrn];
    if (Object.keys(map).length === 0) store.removeItem(FIELD_ORDER_STORAGE_KEY);
    else store.setItem(FIELD_ORDER_STORAGE_KEY, JSON.stringify(map));
    return map;
  } catch {
    return {};
  }
}

export function hasFieldOrder(specUrn: string, storage?: ReadStorage | null): boolean {
  return readFieldOrder(specUrn, storage) != null;
}

/** 解析历史列偏好 `shiguang_columns_<urn>`（`{order, hidden}` 或裸数组）的 order。 */
export function parseLegacyColumnOrder(raw: string | null | undefined): string[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      const keys = normalizeKeyList(parsed);
      return keys.length > 0 ? keys : null;
    }
    if (parsed && typeof parsed === 'object') {
      const keys = normalizeKeyList((parsed as Record<string, unknown>).order);
      return keys.length > 0 ? keys : null;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function readLegacyColumnOrder(specUrn: string, storage?: ReadStorage | null): string[] | null {
  const store = resolveStorage(storage);
  if (!store) return null;
  try {
    return parseLegacyColumnOrder(store.getItem(`${LEGACY_COLUMNS_KEY_PREFIX}${specUrn}`));
  } catch {
    return null;
  }
}

/**
 * 将候选顺序与可用字段合并：未知 key 丢弃、重复 key 去重、
 * 可用字段中未出现的按 `availableKeys` 顺序追加到末尾。
 */
export function mergeFieldOrder(preferred: readonly string[] | null | undefined, availableKeys: readonly string[]): string[] {
  const available = normalizeKeyList(availableKeys);
  if (available.length === 0) return [];
  const known = new Set(available);
  const out: string[] = [];
  for (const key of normalizeKeyList(preferred)) {
    if (known.has(key) && !out.includes(key)) out.push(key);
  }
  for (const key of available) {
    if (!out.includes(key)) out.push(key);
  }
  return out;
}

export interface ResolveFieldOrderOptions {
  /** schema 声明的可用字段 keys（默认顺序）。 */
  schemaKeys: readonly string[];
  /** 视图级 `view.fields.order`（最高优先级）。 */
  viewOrder?: readonly string[] | null;
  /** specUrd（用于读取 `shiguang_field_order_v1` 与历史 columns 键）。 */
  specUrn?: string;
  /** 可注入 Storage（测试用）。 */
  storage?: ReadStorage | null;
  /** 跳过历史 columns 种子（默认读取）。 */
  ignoreLegacy?: boolean;
}

export type FieldOrderSource = 'view' | 'spec' | 'legacy' | 'schema';

export interface ResolvedFieldOrder {
  order: string[];
  source: FieldOrderSource;
}

/** 解析字段顺序（含优先级来源，便于回归断言与调试）。 */
export function resolveFieldOrderWithSource(opts: ResolveFieldOrderOptions): ResolvedFieldOrder {
  const schemaKeys = normalizeKeyList(opts.schemaKeys);
  const viewOrder = normalizeKeyList(opts.viewOrder ?? null).filter((k) => schemaKeys.includes(k));
  if (viewOrder.length > 0) {
    return { order: mergeFieldOrder(viewOrder, schemaKeys), source: 'view' };
  }
  if (opts.specUrn) {
    const specOrder = (readFieldOrder(opts.specUrn, opts.storage) ?? []).filter((k) => schemaKeys.includes(k));
    if (specOrder.length > 0) {
      return { order: mergeFieldOrder(specOrder, schemaKeys), source: 'spec' };
    }
    if (!opts.ignoreLegacy) {
      const legacy = (readLegacyColumnOrder(opts.specUrn, opts.storage) ?? []).filter((k) => schemaKeys.includes(k));
      if (legacy.length > 0) {
        return { order: mergeFieldOrder(legacy, schemaKeys), source: 'legacy' };
      }
    }
  }
  return { order: mergeFieldOrder(null, schemaKeys), source: 'schema' };
}

/** 三级优先级合并后的最终字段顺序。 */
export function resolveFieldOrder(opts: ResolveFieldOrderOptions): string[] {
  return resolveFieldOrderWithSource(opts).order;
}

export function isFieldKeyDraggable(key: string, lockedKeys: readonly string[] = LOCKED_FIELD_KEYS): boolean {
  return !lockedKeys.includes(key);
}

/**
 * 把 `key` 移到 `targetIndex`（移动后的最终下标），返回新数组。
 * - 锁定字段（默认 title）不可移动，也不能被其他字段越过（吸附到最近允许位置）；
 * - 未知 key / 越界 index 原样返回副本。
 */
export function moveFieldKey(
  order: readonly string[],
  key: string,
  targetIndex: number,
  lockedKeys: readonly string[] = LOCKED_FIELD_KEYS
): string[] {
  const list = [...order];
  const from = list.indexOf(key);
  if (from < 0 || lockedKeys.includes(key)) return list;
  if (!Number.isFinite(targetIndex)) return list;
  // 前导锁定区（恒首位）不可被非锁定字段插入其前。
  let leadingLocked = 0;
  while (leadingLocked < list.length && lockedKeys.includes(list[leadingLocked])) leadingLocked += 1;
  const clamped = Math.max(leadingLocked, Math.min(list.length - 1, Math.round(targetIndex)));
  if (clamped === from) return list;
  list.splice(from, 1);
  // 删除后若 target 在原位之后，最终插入位置保持 clamped（移动后下标语义）。
  list.splice(clamped, 0, key);
  return list;
}

/** 键盘上下移动：按当前顺序找相邻可落位下标。 */
export function stepFieldKey(
  order: readonly string[],
  key: string,
  step: number,
  lockedKeys: readonly string[] = LOCKED_FIELD_KEYS
): string[] {
  const from = order.indexOf(key);
  if (from < 0) return [...order];
  return moveFieldKey(order, key, from + (step < 0 ? -1 : 1), lockedKeys);
}
