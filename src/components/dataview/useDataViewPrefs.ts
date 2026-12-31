/**
 * DataView 视图偏好持久化（design.md §24.4 · architecture-v3 §2.2 / §4 · Item 134）。
 *
 * 读写契约：
 * - 视图集合 → 服务端 meta `data_views_v2`（`{ version: 2, views: Record<specUrn, ViewConfig[]> }`）；
 *   首次读缺失 → `readViewsV2` 自动把 `appflowy_views_v1` 迁移并写回 v2（v1 键保留不删）；
 * - 当前视图 → localStorage `shiguang_view_<specUrn>`（沿用；`af_` 前缀保留）；
 * - 旧 `shiguang_columns_<urn>` / `shiguang_board_<urn>` / `shiguang_todo_sort` 作为内置视图种子并入；
 * - 复用 `repository.getMeta/setMeta` 通用通道，服务端零改动；模块级缓存 + 订阅避免多实例重复请求。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ShiguangObject } from '@shiguang/core';
import { repository } from '../../adapters/repository';
import { getObjectViewStorageKey } from '../../design/useObjectView';
import {
  VIEWS_V2_META_KEY,
  VIEWS_V2_VERSION,
  normalizeViewConfig,
  type DataViewsV2State,
  type DataViewType,
  type ViewConfig,
  type ViewFieldsConfig,
} from '../../utils/viewConfig';
import { readViewsV2 } from '../../utils/viewConfigMigration';
import {
  createViewForSchema,
  ensureBuiltinViews,
  isBuiltinViewId,
  legacyStorageKeySuffixes,
  readLegacyViewSeed,
  sanitizeViewForSchema,
  sameViews,
  type LegacyViewSeed,
} from './dataViewModel';
import type { ObjectViewSchema } from './types';

export type ViewConfigPatch = Partial<
  Omit<ViewConfig, 'id' | 'schemaUrn' | 'fields'>
> & {
  fields?: Partial<ViewFieldsConfig>;
};

type Listener = () => void;

let cache: DataViewsV2State | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<Listener>();
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let writeQueue: Promise<void> = Promise.resolve();

function emit(): void {
  for (const listener of listeners) listener();
}

function legacyColumnsOrder(urn: string): string[] | null {
  if (typeof window === 'undefined') return null;
  for (const suffix of legacyStorageKeySuffixes(urn)) {
    try {
      const raw = window.localStorage.getItem(`shiguang_columns_${suffix}`);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as unknown;
      const order = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object'
          ? (parsed as Record<string, unknown>).order
          : null;
      if (!Array.isArray(order)) continue;
      const keys = order.filter((item): item is string => typeof item === 'string' && item.trim() !== '');
      if (keys.length > 0) return keys;
    } catch {
      /* 下个候选 */
    }
  }
  return null;
}

function ensureLoaded(): Promise<void> {
  if (cache) return Promise.resolve();
  if (!loading) {
    loading = readViewsV2(repository, { legacyColumns: legacyColumnsOrder })
      .then((res) => {
        cache = res.state;
      })
      .catch(() => {
        cache = { version: VIEWS_V2_VERSION, views: {} };
      })
      .finally(() => {
        loading = null;
        emit();
      });
  }
  return loading;
}

function persistNow(): void {
  const snapshot = cache;
  if (!snapshot) return;
  writeQueue = writeQueue
    .then(() => repository.setMeta(VIEWS_V2_META_KEY, snapshot))
    .catch(() => undefined);
}

/** 合并短时间内的多次写（拖拽 / 输入），避免每次指针移动都发 meta 写请求。 */
function schedulePersist(): void {
  if (typeof setTimeout !== 'function') {
    persistNow();
    return;
  }
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    persistNow();
  }, 60);
}

function setSpecViews(specUrn: string, views: ViewConfig[]): void {
  if (!cache) return;
  cache = { version: VIEWS_V2_VERSION, views: { ...cache.views, [specUrn]: views } };
  schedulePersist();
  emit();
}

function readSavedViewId<T extends ShiguangObject>(schema: ObjectViewSchema<T>): string {
  const fallback = schema.defaultViewId ?? 'table';
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(getObjectViewStorageKey(schema.specUrn)) || fallback;
    // 旧视图 id 别名（如笔记旧 `card` → 内置 `gallery`）；仅读取兼容，不覆盖内置同名 id。
    const aliased = schema.legacyViewAliases?.[raw];
    return aliased && !isBuiltinViewId(raw) ? aliased : raw;
  } catch {
    return fallback;
  }
}

function writeSavedViewId(specUrn: string, id: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getObjectViewStorageKey(specUrn), id);
  } catch {
    /* 隐私模式：忽略 */
  }
}

let idCounter = 0;
function nextViewId(): string {
  idCounter += 1;
  const rand = Math.random().toString(36).slice(2, 7);
  return `af_${Date.now().toString(36)}_${idCounter.toString(36)}${rand}`;
}

export interface CreateViewInput {
  name: string;
  type: DataViewType;
  copyFrom?: ViewConfig | null;
}

export interface DataViewPrefsApi {
  ready: boolean;
  views: ViewConfig[];
  activeView: ViewConfig;
  activeViewId: string;
  setActiveViewId: (id: string) => void;
  updateView: (id: string, patch: ViewConfigPatch) => void;
  createView: (input: CreateViewInput) => ViewConfig;
  renameView: (id: string, name: string) => void;
  duplicateView: (id: string) => ViewConfig | null;
  deleteView: (id: string) => void;
}

const EMPTY_EXTRA_VIEW_IDS: readonly string[] = [];

export function useDataViewPrefs<T extends ShiguangObject>(
  schema: ObjectViewSchema<T>,
  /** 对象专属视图例外 id（如灵感 `graph`）：计入当前视图校验，避免被回退为内置视图。 */
  extraViewIds: readonly string[] = EMPTY_EXTRA_VIEW_IDS
): DataViewPrefsApi {
  const [ready, setReady] = useState(cache !== null);
  const [, bump] = useState(0);
  const schemaRef = useRef(schema);
  schemaRef.current = schema;

  useEffect(() => {
    let active = true;
    void ensureLoaded().then(() => {
      if (active) setReady(true);
    });
    const listener = () => {
      if (active) bump((v) => v + 1);
    };
    listeners.add(listener);
    return () => {
      active = false;
      listeners.delete(listener);
    };
  }, []);

  const schemaKey = useMemo(
    () =>
      schema.fields.map((f) => `${f.key}:${f.kind}`).join('|') +
      `#${schema.boardField ?? ''}#${schema.timelineField ?? ''}#${schema.feedField ?? ''}`,
    [schema.fields, schema.boardField, schema.timelineField, schema.feedField]
  );

  const seed = useMemo<LegacyViewSeed>(
    () => readLegacyViewSeed(schema.specUrn),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schema.specUrn, ready]
  );

  const fallbackViews = useMemo(
    () => ensureBuiltinViews(schema, [], seed),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schema.specUrn, schemaKey, seed]
  );

  // 缓存就绪后确保 6 个内置视图存在并清洗自定义视图（派生字段剔除等）。
  useEffect(() => {
    if (!ready || !cache) return;
    const current = cache.views[schema.specUrn] ?? [];
    const next = ensureBuiltinViews(schemaRef.current, current, seed);
    if (!sameViews(current, next)) {
      setSpecViews(schema.specUrn, next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, schema.specUrn, schemaKey, seed]);

  const views = cache?.views[schema.specUrn] ?? fallbackViews;
  const defaultViewId = schema.defaultViewId ?? 'table';

  const [activeId, setActiveIdState] = useState<string>(() => readSavedViewId(schema));

  const setActiveViewId = useCallback(
    (id: string) => {
      setActiveIdState(id);
      writeSavedViewId(schema.specUrn, id);
    },
    [schema.specUrn]
  );

  // 已保存的视图 id 不在当前集合中（旧视图被删 / af_ 迁移丢失）→ 回退默认视图 / 首个内置视图。
  useEffect(() => {
    if (!ready || views.length === 0) return;
    if (extraViewIds.includes(activeId)) return;
    if (!views.some((v) => v.id === activeId)) {
      const fallback =
        views.find((v) => v.id === defaultViewId) ?? views.find((v) => isBuiltinViewId(v.id)) ?? views[0]!;
      setActiveViewId(fallback.id);
    }
  }, [ready, views, activeId, setActiveViewId, extraViewIds, defaultViewId]);

  const activeView =
    views.find((v) => v.id === activeId) ?? views.find((v) => isBuiltinViewId(v.id)) ?? views[0]!;

  const mutateViews = useCallback(
    (updater: (list: ViewConfig[]) => ViewConfig[]) => {
      if (!cache) return;
      const current = cache.views[schema.specUrn] ?? ensureBuiltinViews(schemaRef.current, [], seed);
      const next = updater(current);
      if (sameViews(current, next)) return;
      setSpecViews(schema.specUrn, next);
    },
    [schema.specUrn, seed]
  );

  const updateView = useCallback(
    (id: string, patch: ViewConfigPatch) => {
      mutateViews((list) =>
        list.map((view) => {
          if (view.id !== id) return view;
          const merged = normalizeViewConfig(
            {
              ...view,
              ...patch,
              fields: patch.fields ? { ...view.fields, ...patch.fields } : view.fields,
            },
            schema.specUrn
          );
          if (!merged) return view;
          // 一旦设置排序规则 → 清空 manualOrder（design.md §24.7 禁止同时生效）。
          if (patch.sort && patch.sort.length > 0) delete merged.manualOrder;
          return sanitizeViewForSchema(schemaRef.current, merged);
        })
      );
    },
    [mutateViews, schema.specUrn, seed]
  );

  const createView = useCallback(
    (input: CreateViewInput): ViewConfig => {
      const schemaNow = schemaRef.current;
      const created = createViewForSchema(schemaNow, {
        id: nextViewId(),
        name: input.name,
        type: input.type,
        copyFrom: input.copyFrom ?? null,
      });
      mutateViews((list) => [...list, created]);
      return created;
    },
    [mutateViews]
  );

  const renameView = useCallback(
    (id: string, name: string) => {
      const trimmed = name.trim().slice(0, 16);
      if (!trimmed) return;
      updateView(id, { name: trimmed });
    },
    [updateView]
  );

  const duplicateView = useCallback(
    (id: string): ViewConfig | null => {
      if (!cache) return null;
      const list = cache.views[schema.specUrn] ?? [];
      const source = list.find((v) => v.id === id);
      if (!source) return null;
      const created = createViewForSchema(schemaRef.current, {
        id: nextViewId(),
        name: `${source.name} 副本`.slice(0, 16),
        type: source.type,
        copyFrom: source,
      });
      mutateViews((current) => [...current, created]);
      return created;
    },
    [mutateViews, schema.specUrn]
  );

  const deleteView = useCallback(
    (id: string) => {
      if (isBuiltinViewId(id)) return;
      mutateViews((list) => list.filter((v) => v.id !== id));
      if (activeId === id) {
        const next =
          (cache?.views[schema.specUrn] ?? []).find((v) => v.id === defaultViewId) ??
          (cache?.views[schema.specUrn] ?? []).find((v) => isBuiltinViewId(v.id));
        if (next) setActiveViewId(next.id);
        else setActiveViewId(defaultViewId);
      }
    },
    [activeId, mutateViews, schema.specUrn, setActiveViewId, defaultViewId]
  );

  return {
    ready,
    views,
    activeView,
    activeViewId: activeId,
    setActiveViewId,
    updateView,
    createView,
    renameView,
    duplicateView,
    deleteView,
  };
}

/** 供测试 / 重置使用：清空模块缓存（不删除服务端数据）。 */
export function resetDataViewPrefsCacheForTest(): void {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = null;
  cache = null;
  loading = null;
  emit();
}

/** 供测试读取当前内存快照（不含副作用）。 */
export function peekDataViewPrefsCacheForTest(): DataViewsV2State | null {
  return cache;
}
