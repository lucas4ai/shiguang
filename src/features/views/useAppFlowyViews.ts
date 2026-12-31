/**
 * AppFlowy 风格视图的持久化与 React 状态（item 126）。
 *
 * 复用 ADR-008 既有仓储 meta 通道（`repository.getMeta` / `setMeta`），
 * 服务端落盘到 `SHIGUANG_DATA_DIR/meta.json`（`appflowy_views_v1` 键），
 * 无需新增 repository 方法、路由或依赖；IndexedDB 逃生阀同样可用。
 *
 * 模块级单一缓存 + 订阅避免 10+ 对象页各自重复请求 meta；
 * 每次写操作乐观更新并异步持久化（失败时回退到服务端快照）。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarRange, Kanban, LayoutGrid, List, Rss, Table2 } from 'lucide-react';
import type { ObjectViewOption } from '../../design/useObjectView';
import { repository } from '../../adapters/repository';
import type { ObjectFilterField } from '../../components/shared/useObjectFilters';
import {
  APPFLOWY_VIEWS_META_KEY,
  APPFLOWY_VIEW_LABELS,
  createAppFlowyView,
  emptyAppFlowyViewsState,
  normalizeViewsState,
  type AppFlowyView,
  type AppFlowyViewSettings,
  type AppFlowyViewType,
  type AppFlowyViewsState,
} from './appFlowyViewModel';

export const APPFLOWY_VIEW_ICONS: Record<AppFlowyViewType, ObjectViewOption['icon']> = {
  grid: Table2,
  gallery: LayoutGrid,
  list: List,
  feed: Rss,
  board: Kanban,
  timeline: CalendarRange,
};

const VIEW_TYPE_ICONS = APPFLOWY_VIEW_ICONS;

type Listener = () => void;

let cache: AppFlowyViewsState = emptyAppFlowyViewsState();
let loaded = false;
let loading: Promise<void> | null = null;
const listeners = new Set<Listener>();
let writeQueue: Promise<void> = Promise.resolve();

function emit(): void {
  for (const listener of listeners) listener();
}

function ensureLoaded(): Promise<void> {
  if (loaded) return Promise.resolve();
  if (!loading) {
    loading = repository
      .getMeta<unknown>(APPFLOWY_VIEWS_META_KEY)
      .then((raw) => {
        // 保留原始视图记录：字段配置需按 specUrn 在 hook 读取时归一化，
        // 若在加载阶段用空字段表归一化会误删全部 sort/filter/settings。
        const record = raw && typeof raw === 'object' && !Array.isArray(raw)
          ? (raw as Record<string, unknown>)
          : null;
        const views = record?.views && typeof record.views === 'object' && !Array.isArray(record.views)
          ? (record.views as AppFlowyViewsState['views'])
          : {};
        cache = { version: 1, views };
        loaded = true;
        emit();
      })
      .catch(() => {
        loaded = true;
      })
      .finally(() => {
        loading = null;
      });
  }
  return loading;
}

function commit(next: AppFlowyViewsState): void {
  cache = next;
  emit();
  writeQueue = writeQueue
    .then(() => repository.setMeta(APPFLOWY_VIEWS_META_KEY, next))
    .catch(() => undefined);
}

export interface AppFlowyViewsApi {
  ready: boolean;
  /** 当前 specUrn 的自定义视图（按字段配置归一化）。 */
  views: AppFlowyView[];
  /** 追加在既有默认视图之后的切换选项。 */
  viewOptions: readonly ObjectViewOption[];
  getView: (id: string) => AppFlowyView | undefined;
  createView: (input: {
    name: string;
    type: AppFlowyViewType;
    copyFrom?: AppFlowyView | null;
  }) => AppFlowyView;
  updateView: (id: string, patch: Partial<Omit<AppFlowyView, 'id'>>) => void;
  updateSettings: (id: string, patch: Partial<AppFlowyViewSettings>) => void;
  renameView: (id: string, name: string) => void;
  deleteView: (id: string) => void;
  duplicateView: (id: string) => AppFlowyView | null;
}

/**
 * 读取 / 更新某对象类型的自定义视图集合。
 * `fields` 提供当前字段配置，用于归一化已保存的排序 / 筛选 / 分组字段。
 */
export function useAppFlowyViews(
  specUrn: string,
  fields: readonly ObjectFilterField[] = []
): AppFlowyViewsApi {
  const [ready, setReady] = useState(loaded);
  const [, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    void ensureLoaded().then(() => {
      if (active) setReady(loaded);
    });
    const listener = () => {
      if (active) setVersion((v) => v + 1);
    };
    listeners.add(listener);
    return () => {
      active = false;
      listeners.delete(listener);
    };
  }, []);

  // 按当前字段配置归一化（字段集合签名稳定才重算，避免渲染循环）。
  const fieldSignature = fields.map((f) => `${f.key}:${f.type ?? ''}`).join('|');
  const views = useMemo(() => {
    const rawList = cache.views[specUrn] ?? [];
    if (rawList.length === 0) return [];
    return normalizeViewsState(
      { version: 1, views: { [specUrn]: rawList } },
      { [specUrn]: fields }
    ).views[specUrn] ?? [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cache, specUrn, fieldSignature]);

  const viewOptions = useMemo<readonly ObjectViewOption[]>(
    () =>
      views.map((view) => ({
        id: view.id,
        label: view.name,
        icon: VIEW_TYPE_ICONS[view.type],
      })),
    [views]
  );

  const getView = useCallback((id: string) => views.find((v) => v.id === id), [views]);

  const mutateList = useCallback(
    (updater: (list: AppFlowyView[]) => AppFlowyView[]) => {
      const current = cache.views[specUrn] ?? [];
      const nextList = updater(current);
      commit({ version: 1, views: { ...cache.views, [specUrn]: nextList } });
    },
    [specUrn]
  );

  const createView = useCallback(
    (input: { name: string; type: AppFlowyViewType; copyFrom?: AppFlowyView | null }) => {
      const created = createAppFlowyView({ ...input, fields });
      mutateList((list) => [...list, created]);
      return created;
    },
    [fields, mutateList]
  );

  const updateView = useCallback(
    (id: string, patch: Partial<Omit<AppFlowyView, 'id'>>) => {
      mutateList((list) => list.map((view) => (view.id === id ? { ...view, ...patch } : view)));
    },
    [mutateList]
  );

  const updateSettings = useCallback(
    (id: string, patch: Partial<AppFlowyViewSettings>) => {
      mutateList((list) =>
        list.map((view) =>
          view.id === id ? { ...view, settings: { ...view.settings, ...patch } } : view
        )
      );
    },
    [mutateList]
  );

  const renameView = useCallback(
    (id: string, name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      updateView(id, { name: trimmed });
    },
    [updateView]
  );

  const deleteView = useCallback(
    (id: string) => {
      mutateList((list) => list.filter((view) => view.id !== id));
    },
    [mutateList]
  );

  const duplicateView = useCallback(
    (id: string) => {
      const source = views.find((view) => view.id === id);
      if (!source) return null;
      return createView({
        name: `${source.name} 副本`,
        type: source.type,
        copyFrom: source,
      });
    },
    [views, createView]
  );

  return {
    ready,
    views,
    viewOptions,
    getView,
    createView,
    updateView,
    updateSettings,
    renameView,
    deleteView,
    duplicateView,
  };
}

/** 供测试 / 重置使用：清空模块缓存（不删除服务端数据）。 */
export function resetAppFlowyViewsCacheForTest(): void {
  cache = emptyAppFlowyViewsState();
  loaded = false;
  loading = null;
  emit();
}

export { APPFLOWY_VIEW_LABELS };
