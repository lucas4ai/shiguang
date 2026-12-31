/**
 * Generic multi-view state hook shared by all six object pages.
 *
 * Persistence key: `shiguang_view_<specUrn>` (e.g.
 * `shiguang_view_urn:shiguang:object:todo:1`). Switching a view returns a
 * stable `animationKey` that object pages attach to
 * `DESIGN_TOKENS.motion.viewEnterClass` for a 340ms expo-out transition.
 */
import { useCallback, useEffect, useState, type ComponentType } from 'react';

export interface ObjectViewOption<Id extends string = string> {
  id: Id;
  label: string;
  icon?: ComponentType<{ className?: string }>;
  count?: number;
  disabled?: boolean;
}

export function getObjectViewStorageKey(specUrn: string): string {
  return `shiguang_view_${specUrn}`;
}

export function readObjectView<Id extends string>(
  specUrn: string,
  views: readonly ObjectViewOption<Id>[]
): Id {
  const fallback = views.find((v) => !v.disabled)?.id ?? views[0]?.id;
  if (fallback === undefined) {
    throw new Error('useObjectView requires at least one view option');
  }
  if (typeof window === 'undefined') return fallback;
  const saved = window.localStorage.getItem(getObjectViewStorageKey(specUrn));
  // 自定义视图（`af_` 前缀）由服务端 meta 异步加载：加载完成前保留已选 id，
  // 避免首帧误判为失效并回写默认视图。
  if (saved && saved.startsWith('af_')) return saved as Id;
  const match = views.find((v) => v.id === saved && !v.disabled);
  return match ? match.id : fallback;
}

export function useObjectView<Id extends string>(
  specUrn: string,
  views: readonly ObjectViewOption<Id>[]
): {
  viewId: Id;
  setViewId: (id: Id) => void;
  animationKey: string;
} {
  const [viewId, setViewIdState] = useState<Id>(() => readObjectView(specUrn, views));

  // Re-validate when an object worker swaps its view list (e.g. feature flags).
  useEffect(() => {
    setViewIdState((current) => {
      const valid = views.find((v) => v.id === current && !v.disabled);
      if (valid) return valid.id;
      if (typeof window !== 'undefined') {
        const saved = window.localStorage.getItem(getObjectViewStorageKey(specUrn));
        if (saved && saved.startsWith('af_')) return saved as Id;
      }
      return readObjectView(specUrn, views);
    });
  }, [specUrn, views]);

  const setViewId = useCallback(
    (id: Id) => {
      // `af_` 前缀为动态新增的自定义视图：创建瞬间尚未进入上一次渲染的 views 列表，
      // 允许先选中并在下一次 views 刷新时完成校验；默认视图仍严格按列表校验。
      const isNewCustom = typeof id === 'string' && id.startsWith('af_');
      if (views.some((v) => v.id === id && !v.disabled) || isNewCustom) {
        setViewIdState(id);
      }
    },
    [views]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(getObjectViewStorageKey(specUrn), viewId);
  }, [specUrn, viewId]);

  return { viewId, setViewId, animationKey: `${specUrn}::${viewId}` };
}
