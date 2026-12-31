import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';

export interface SearchInputProps {
  /** 受控查询串。 */
  value: string;
  onChange: (value: string) => void;
  /** 读屏标签：`在{类型}中搜索`（如「在待办中搜索」）；缺省按范围生成占位文案。 */
  ariaLabel: string;
  /** 占位提示（默认按 `ariaLabel` 派生「搜索{类型}」，HIG：placeholder 说明搜索范围）。 */
  placeholder?: string;
  /** 结果数变化时由 `aria-live` 播报的句子，例如 `找到 3 条`。 */
  resultAnnouncement?: string;
  /**
   * `Esc` 清空时同时通知宿主（用于同时退出筛选态）。
   * 未提供时只清空输入。
   */
  onClear?: () => void;
  /** 数据锚点。 */
  name?: string;
}

/**
 * 是否应该把 `/` 当作「聚焦页内搜索」（P2-3 / mainstream C2）。
 *
 * 纯判定（可单测）：`?`（Shift+/）不接管（归快捷键总帮助），`⌘/Ctrl+/` 也不接管；
 * 输入法合成期不抢（中文输入法下 `/` 可能出现在候选词上）。
 * 焦点在输入框时的屏蔽由调用方负责（组件内 handler 先检查 `event.target`）。
 */
export function shouldFocusSearchOnSlash(event: {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
}): boolean {
  if (event.key !== '/' && event.key !== '?') return false;
  if (event.key === '?') return false; // `?` 归快捷键总帮助
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  // Shift+/ 产出 `?` 的布局不接管（上面已拦）；其它 Shift 布局也不接管。
  if (event.shiftKey === true) return false;
  return !(event.isComposing === true || event.keyCode === 229);
}

/** 是否应该把 `Esc` 当作「清空页内搜索」。 */
export function shouldClearSearchOnEscape(
  event: { key: string; isComposing?: boolean; keyCode?: number },
  value: string
): boolean {
  if (event.key !== 'Escape') return false;
  if (event.isComposing === true || event.keyCode === 229) return false;
  return value.length > 0;
}

/** 页内搜索的纯函数过滤：空查询原样返回（不复制数组）。 */
export function filterByQuery<T>(
  items: readonly T[],
  query: string,
  textOf: (item: T) => string
): readonly T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return items;
  return items.filter((item) => textOf(item).toLowerCase().includes(needle));
}

/**
 * 页内搜索输入（P2-3 / object-view-matrix S3 rightSlot，#9）。
 *
 * - `/` 聚焦本页搜索框（**不误触全局快捷键**：输入框聚焦时单字母键被屏蔽）；
 * - `Esc` 清空查询（并在提供 `onClear` 时同时通知宿主退出筛选）；
 * - 结果数变化通过 `aria-live="polite"` 播报一次；
 * - 输入法合成期（`isComposing` / `keyCode 229`）不触发单字母键；
 * - 与全局检索（`search` 页）完全解耦：只过滤当前对象页的列表。
 */
export function SearchInput({
  value,
  onChange,
  ariaLabel,
  placeholder,
  resultAnnouncement,
  onClear,
  name,
}: SearchInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  // HIG Search fields：占位文案强化当前搜索范围（如「搜索待办」）。
  const scopedPlaceholder = placeholder ?? ariaLabel.replace(/^在(.+)中搜索$/, '搜索$1');

  useEffect(() => {
    if (!resultAnnouncement) return;
    setAnnouncement(resultAnnouncement);
  }, [resultAnnouncement]);

  useEffect(() => {
    if (!announcement) return;
    const timer = window.setTimeout(() => setAnnouncement(''), 1500);
    return () => window.clearTimeout(timer);
  }, [announcement]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement) {
        const tag = event.target.tagName;
        const editable =
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          event.target.isContentEditable === true;
        if (editable) return;
      }
      if (!shouldFocusSearchOnSlash(event)) return;
      const input = inputRef.current;
      if (!input) return;
      const pane = input.closest('[hidden]');
      if (pane) return;
      event.preventDefault();
      input.focus();
      if (typeof input.select === 'function') input.select();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  const hasValue = value.length > 0;

  const clear = () => {
    onChange('');
    onClear?.();
  };

  return (
    <div className="flex min-w-0 items-center gap-1.5 w-full" data-search-input={name ?? ''}>
      <div className="sg-search-field relative min-w-0 flex-1">
        <label className="sr-only" htmlFor={`${name ?? 'object'}-search-input`}>
          {ariaLabel}
        </label>
        <Search
          className="pointer-events-none absolute left-3 h-3.5 w-3.5 shrink-0 text-ink-muted"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          id={`${name ?? 'object'}-search-input`}
          type="search"
          value={value}
          placeholder={scopedPlaceholder}
          aria-label={ariaLabel}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (!shouldClearSearchOnEscape(e, value)) return;
            e.preventDefault();
            clear();
          }}
          className="h-full w-full min-w-0 bg-transparent pl-8 pr-9 text-label text-ink placeholder:text-ink-muted focus:outline-none [&::-webkit-search-cancel-button]:hidden"
        />
        {hasValue && (
          <button
            type="button"
            onClick={() => {
              clear();
              inputRef.current?.focus();
            }}
            aria-label="清空搜索"
            className="absolute right-0 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 sm:right-0.5 sm:h-[var(--control-height-md)] sm:w-[var(--control-height-md)]"
          >
            <span className="sg-search-clear" aria-hidden="true">
              <X className="h-2.5 w-2.5" />
            </span>
          </button>
        )}
      </div>
      {/* HIG iOS：聚焦搜索时提供 Cancel，退出搜索并收起键盘；桌面以 Esc 提示替代。 */}
      {(focused || hasValue) && (
        <button
          type="button"
          onClick={() => {
            clear();
            inputRef.current?.blur();
          }}
          className="inline-flex h-11 shrink-0 items-center justify-center rounded-md px-2 text-label font-medium text-accent hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 sm:hidden"
        >
          取消
        </button>
      )}
      {focused && !hasValue && (
        <kbd
          aria-hidden="true"
          className="hidden sm:inline-flex h-6 shrink-0 items-center rounded border border-line bg-surface-muted/60 px-1.5 text-meta tabular-nums text-ink-muted"
        >
          Esc
        </kbd>
      )}
      <span role="status" aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </div>
  );
}
