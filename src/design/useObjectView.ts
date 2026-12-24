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
      return valid ? valid.id : readObjectView(specUrn, views);
    });
  }, [specUrn, views]);

  const setViewId = useCallback(
    (id: Id) => {
      if (views.some((v) => v.id === id && !v.disabled)) {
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
