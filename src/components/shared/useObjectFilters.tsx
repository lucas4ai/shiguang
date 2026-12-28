import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { ShiguangObject } from '@shiguang/core';
import { FilterSelect } from './FilterSelect';

export interface ObjectFilterField {
  key: string;
  label: string;
  options: ReadonlyArray<{ value: string; label: string }>;
}

export type ObjectFilterValues = Record<string, string>;

const STORAGE_PREFIX = 'shiguang_filters_';

/** Extract a comparable string value for a filter field from an object. */
export function objectFieldValue(obj: ShiguangObject, key: string): string {
  if (key === 'tags') return (obj.tags ?? []).join(',');
  if (key === 'spec_urn') return obj.spec_urn;
  const value = obj.payload?.[key];
  return typeof value === 'string' ? value : value == null ? '' : String(value);
}

/** Pure predicate shared by all object pages and unit tests. */
export function matchesObjectFilters(
  obj: ShiguangObject,
  values: ObjectFilterValues,
  getFieldValue: (obj: ShiguangObject, key: string) => string = objectFieldValue
): boolean {
  for (const [key, selected] of Object.entries(values)) {
    if (!selected || selected === 'all') continue;
    if (key === 'tags') {
      const tags = obj.tags ?? [];
      if (!tags.includes(selected)) return false;
      continue;
    }
    if (getFieldValue(obj, key) !== selected) return false;
  }
  return true;
}

/** R9 修复重复 key：把字段选项里自带的 `all` 哨兵剔除后，再补统一的「全部X」项。 */
export function withAllOption(field: ObjectFilterField): Array<{ value: string; label: string }> {
  return [
    { value: 'all', label: `全部${field.label}` },
    ...field.options.filter((option) => option.value !== 'all'),
  ];
}

/**
 * Real, persisted field filters for object tables (R7):
 * keys are field names (status/category/priority/tags/...), values are option values or 'all'.
 * Persisted to `shiguang_filters_<specUrn>` so switching views never loses filters.
 */
export function useObjectFilters(specUrn: string, fields: readonly ObjectFilterField[]) {
  const storageKey = `${STORAGE_PREFIX}${specUrn}`;
  const [values, setValues] = useState<ObjectFilterValues>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as ObjectFilterValues;
      const validKeys = new Set(fields.map((f) => f.key));
      return Object.fromEntries(
        Object.entries(parsed).filter(([k, v]) => validKeys.has(k) && typeof v === 'string' && v !== 'all' && v !== '')
      );
    } catch {
      return {};
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !storageKey) return;
    window.localStorage.setItem(storageKey, JSON.stringify(values));
  }, [storageKey, values]);

  const setFilter = useCallback((key: string, value: string) => {
    setValues((prev) => {
      const next = { ...prev };
      if (!value || value === 'all') delete next[key];
      else next[key] = value;
      return next;
    });
  }, []);
  const clearFilters = useCallback(() => setValues({}), []);

  const fieldSignature = fields
    .map((f) => `${f.key}:${f.options.map((o) => `${o.value}=${o.label}`).join(',')}`)
    .join('|');
  const activeCount = fields.filter((f) => Boolean(values[f.key] && values[f.key] !== 'all')).length;

  const matches = useCallback(
    (obj: ShiguangObject, getFieldValue?: (obj: ShiguangObject, key: string) => string) =>
      matchesObjectFilters(obj, values, getFieldValue),
    [values]
  );

  const filterNodes: ReactNode = useMemo(
    () => (
      <>
        {fields.map((field) => (
          <div key={field.key} data-object-filter={field.key}>
            <FilterSelect
              label={field.label}
              value={values[field.key] ?? 'all'}
              options={withAllOption(field)}
              onChange={(next) => setFilter(field.key, next)}
              ariaLabel={`按${field.label}筛选`}
              name={field.key}
            />
          </div>
        ))}
        {activeCount > 0 && (
          <button
            type="button"
            onClick={clearFilters}
            className="self-start text-meta leading-4 text-accent hover:underline"
          >
            清除筛选（{activeCount}）
          </button>
        )}
      </>
    ),
    // fieldSignature captures option/label identities; fields may be inline arrays.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fieldSignature, values, activeCount, setFilter, clearFilters]
  );

  return {
    values,
    setFilter,
    clearFilters,
    activeCount,
    matches,
    filterNodes,
  };
}
