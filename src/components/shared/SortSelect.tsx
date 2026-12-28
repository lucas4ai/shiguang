import { useEffect, useState } from 'react';
import { FilterSelect } from './FilterSelect';

export interface SortOption<T extends string = string> {
  value: T;
  label: string;
}

export interface SortSelectProps<T extends string = string> {
  /** 选项（首项为默认值）。 */
  options: ReadonlyArray<SortOption<T>>;
  /** 受控当前值。 */
  value: T;
  onChange: (value: T) => void;
  /** 读屏标签：`{类型}排序方式`（如「待办排序方式」）。 */
  ariaLabel: string;
  /**
   * 持久化键的 spec URN（P2-3）：写 `shiguang_sort_<specUrn>`。
   * 缺省时组件纯受控、不读写 localStorage（自定义对象也由配方 URN 驱动）。
   */
  specUrn?: string;
  /** 前端的可见标签文案（默认「排序」）。 */
  label?: string;
}

/** 排序偏好持久化键：`shiguang_sort_<specUrn>`（统一 10 个对象）。 */
export function getSortStorageKey(specUrn: string): string {
  return `shiguang_sort_${specUrn}`;
}

/** 读取持久化排序值；不在 options 里 / 没有存储 → 首项（默认值）。 */
export function readSortValue<T extends string>(
  options: ReadonlyArray<SortOption<T>>,
  specUrn?: string
): T {
  const fallback = options[0]?.value;
  if (fallback === undefined) {
    throw new Error('SortSelect requires at least one option');
  }
  if (!specUrn || typeof window === 'undefined') return fallback;
  const saved = window.localStorage.getItem(getSortStorageKey(specUrn));
  const hit = options.find((option) => option.value === saved);
  return hit ? hit.value : fallback;
}

/** 持久化排序值（键统一 `shiguang_sort_<specUrn>`）。 */
export function saveSortValue(value: string, specUrn?: string): void {
  if (!specUrn || typeof window === 'undefined') return;
  window.localStorage.setItem(getSortStorageKey(specUrn), value);
}

/**
 * 统一排序下拉（P2-3 / R5 统一控件）：与筛选/视图切换共用 28px 控件 token；
 * 复用 FilterSelect popover（统一内边距/行高/hover/选中态），持久化键
 * `shiguang_sort_<specUrn>`，选择后读屏播报当前值。
 */
export function SortSelect<T extends string = string>({
  options,
  value,
  onChange,
  ariaLabel,
  specUrn,
  label = '排序',
}: SortSelectProps<T>) {
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    if (!announcement) return;
    const timer = window.setTimeout(() => setAnnouncement(''), 1500);
    return () => window.clearTimeout(timer);
  }, [announcement]);

  const activeLabel = options.find((option) => option.value === value)?.label ?? '';

  return (
    <div data-sort-select={specUrn ?? ''} className="w-full">
      <FilterSelect
        label={label}
        name="sort"
        value={value}
        options={options}
        ariaLabel={ariaLabel}
        onChange={(next) => {
          const typed = next as T;
          saveSortValue(typed, specUrn);
          onChange(typed);
          const nextLabel = options.find((option) => option.value === typed)?.label ?? '';
          setAnnouncement(`已按${nextLabel}排序`);
        }}
      />
      <span role="status" aria-live="polite" className="sr-only">
        {announcement}
      </span>
      <span className="sr-only">当前排序：{activeLabel}</span>
    </div>
  );
}
