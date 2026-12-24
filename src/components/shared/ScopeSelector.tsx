import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Layers } from 'lucide-react';
import { getSpecLabel } from '../../utils/format';
import { DESIGN_TYPE_SCALE, BORDER } from '../../design/designTokens';
import { getScopeSpecUrns } from './scopeActions';

export interface ScopeSelectorProps {
  /** Selected spec URNs; empty array means 全部 (all object types). */
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * Home-page multi-select scope picker. Empty selection = 全部; selecting one
 * or more object types constrains the bottom composer to those types.
 */
export function ScopeSelector({
  value,
  onChange,
  disabled = false,
  className = '',
}: ScopeSelectorProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const scopeSpecUrns = getScopeSpecUrns();
  const isAll = value.length === 0;
  const summary = isAll
    ? '全部'
    : value.length <= 2
      ? value.map(getSpecLabel).join('、')
      : `已选 ${value.length} 类`;

  const toggle = (specUrn: string) => {
    const next = value.includes(specUrn)
      ? value.filter((item) => item !== specUrn)
      : [...value, specUrn];
    onChange(next);
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        aria-label={`输入范围：${isAll ? '全部对象' : value.map(getSpecLabel).join('、')}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex items-center gap-1 rounded-lg border px-2 sm:px-2.5 py-2 ${DESIGN_TYPE_SCALE.composerButton} font-medium transition-colors disabled:opacity-45 ${BORDER.focusRing} ${
          isAll
            ? 'border-line text-ink-secondary hover:bg-surface-muted hover:text-ink'
            : 'border-accent/40 bg-accent-soft text-accent'
        }`}
      >
        <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="max-w-[84px] sm:max-w-[140px] truncate">{summary}</span>
        <ChevronDown
          className={`w-3 h-3 shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="选择输入作用的对象范围"
          className="sg-dropdown-enter absolute left-0 bottom-full mb-2 z-40 w-52 rounded-xl border border-line bg-surface p-2 shadow-lg"
        >
          <div className="flex items-center justify-between gap-2 px-1.5 pb-1.5 border-b border-line">
            <span className="text-[11px] font-medium text-ink-muted">输入范围（可多选）</span>
            <button
              type="button"
              aria-pressed={isAll}
              onClick={() => {
                onChange([]);
                setOpen(false);
              }}
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors ${BORDER.focusRing} ${
                isAll ? 'bg-accent-soft text-accent' : 'text-ink-secondary hover:bg-surface-muted'
              }`}
            >
              {isAll && <Check className="w-3 h-3" aria-hidden="true" />}
              全部
            </button>
          </div>
          <div className="pt-1 space-y-0.5" role="group" aria-label="对象类型多选">
            {scopeSpecUrns.map((specUrn) => {
              const checked = value.includes(specUrn);
              return (
                <label
                  key={specUrn}
                  className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors ${
                    checked ? 'bg-accent-soft/60 text-ink' : 'text-ink-secondary hover:bg-surface-muted'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(specUrn)}
                    className="h-3.5 w-3.5 accent-[var(--sg-accent)] rounded"
                  />
                  <span>{getSpecLabel(specUrn)}</span>
                </label>
              );
            })}
          </div>
          <p className="px-2 pt-1.5 text-[10px] leading-4 text-ink-muted">
            不选即代表全部对象；输入将针对所选范围处理。
          </p>
        </div>
      )}
    </div>
  );
}
