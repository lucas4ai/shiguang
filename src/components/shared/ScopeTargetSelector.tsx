import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Crosshair, Layers } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import { getObjectTitle, getSpecLabel } from '../../utils/format';
import { DESIGN_TYPE_SCALE, BORDER } from '../../design/designTokens';
import { getScopeSpecUrns, type ScopeComposerScope } from './scopeActions';

export interface ScopeTargetSelectorProps {
  /** 页面默认作用域（type / object）：不操作时的默认值。 */
  baseScope: ScopeComposerScope;
  /** 当前生效作用域（可被用户切换为其他对象 / 类型 / 全部对象）。 */
  value: ScopeComposerScope;
  /** 全部 live 对象：用于列出同 spec 的可切换目标。 */
  objects?: readonly ShiguangObject[];
  /** 页面传入的默认对象标题（对象不在 objects 里时的展示兜底）。 */
  baseObjectTitle?: string;
  onChange: (next: ScopeComposerScope) => void;
  disabled?: boolean;
  className?: string;
}

function sameScope(a: ScopeComposerScope, b: ScopeComposerScope): boolean {
  return (
    a.kind === b.kind &&
    (a.specUrn ?? '') === (b.specUrn ?? '') &&
    (a.objectId ?? '') === (b.objectId ?? '')
  );
}

/**
 * 底部输入框的「输入目标」选择器（替代旧的 Lock 硬锁定徽标）。
 *
 * 默认仍是当前页面对象 / 类型（不操作时行为与旧版一致）；点开后可：
 * - 切到同 spec 的其他 live 对象（{ kind:'object' }）
 * - 切到其他对象类型（{ kind:'type' }）
 * - 切到「全部对象 / 自由输入」（{ kind:'home' }，AI 可自由分流 / 新建）
 */
export function ScopeTargetSelector({
  baseScope,
  value,
  objects,
  baseObjectTitle,
  onChange,
  disabled = false,
  className = '',
}: ScopeTargetSelectorProps) {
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

  const specUrns = getScopeSpecUrns();
  const baseSpecUrn = baseScope.specUrn ?? '';
  const baseIsObject = baseScope.kind === 'object';

  /** Live objects of the default spec（同 spec 可切换目标）。 */
  const liveObjects = useMemo(() => {
    if (!baseIsObject || !baseSpecUrn) return [];
    return [...(objects ?? [])]
      .filter((o) => !o.deleted_at && o.spec_urn === baseSpecUrn)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }, [objects, baseIsObject, baseSpecUrn]);

  const baseTarget = useMemo(() => {
    if (!baseIsObject || !baseScope.objectId) return null;
    return liveObjects.find((o) => o.object_id === baseScope.objectId) ?? null;
  }, [baseIsObject, baseScope.objectId, liveObjects]);

  const baseTitle =
    baseObjectTitle?.trim() ||
    (baseTarget ? getObjectTitle(baseTarget) : '') ||
    getSpecLabel(baseSpecUrn);

  const effectiveSpecUrn = value.specUrn ?? (value.kind === 'object' ? baseSpecUrn : '');

  let label: string;
  if (value.kind === 'object') {
    if (value.objectId && value.objectId === baseScope.objectId) {
      label = baseTitle;
    } else {
      const hit = liveObjects.find((o) => o.object_id === value.objectId);
      label = hit ? getObjectTitle(hit) : getSpecLabel(effectiveSpecUrn);
    }
  } else if (value.kind === 'type') {
    label = `全部${getSpecLabel(effectiveSpecUrn)}`;
  } else {
    label = '全部对象';
  }

  const tooltip =
    value.kind === 'object'
      ? `默认目标对象：${getSpecLabel(effectiveSpecUrn)} · ${label}（可切换其他对象 / 类型 / 全部）`
      : value.kind === 'type'
        ? `默认范围：${getSpecLabel(effectiveSpecUrn)}（可切换其他类型 / 全部对象）`
        : '自由输入：AI 按内容自主分流，可新建任意类型对象（可点开切回默认）';

  const optionValue = (scopeLike: ScopeComposerScope): string =>
    scopeLike.kind === 'object'
      ? `object:${scopeLike.objectId ?? ''}`
      : scopeLike.kind === 'type'
        ? `type:${scopeLike.specUrn ?? ''}`
        : 'home';

  const pick = (next: ScopeComposerScope) => {
    onChange(next);
    setOpen(false);
  };

  const optionRow = (selected: boolean): string =>
    `flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${BORDER.focusRing} ${
      selected
        ? 'bg-accent-soft/70 text-ink font-medium'
        : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
    }`;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        aria-label={`输入目标：${label}（点击可切换）`}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? panelId : undefined}
        data-scope-selector="true"
        data-scope-value={optionValue(value)}
        title={tooltip}
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex items-center gap-1 rounded-lg border px-2 sm:px-2.5 py-2 ${DESIGN_TYPE_SCALE.composerButton} font-medium transition-colors disabled:opacity-45 ${BORDER.focusRing} ${
          value.kind === 'home'
            ? 'border-line text-ink-secondary hover:bg-surface-muted hover:text-ink'
            : 'border-accent/40 bg-accent-soft text-accent'
        }`}
      >
        {value.kind === 'type' ? (
          <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Crosshair className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        )}
        <span className="max-w-[84px] sm:max-w-[140px] truncate">{label}</span>
        <ChevronDown
          className={`w-3 h-3 shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="切换输入目标"
          data-scope-target-panel="true"
          className="sg-dropdown-enter absolute left-0 bottom-full mb-2 z-40 w-64 rounded-xl border border-line bg-surface p-2 shadow-lg"
        >
          <div className="flex items-center justify-between gap-2 px-1.5 pb-1.5 border-b border-line">
            <span className="text-[11px] font-medium text-ink-muted">
              输入目标（默认当前{baseIsObject ? '对象' : '类型'}，可切换）
            </span>
            {!sameScope(value, baseScope) && (
              <button
                type="button"
                data-scope-option="reset"
                onClick={() => pick(baseScope)}
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-ink-secondary hover:bg-surface-muted transition-colors ${BORDER.focusRing}`}
              >
                回到默认
              </button>
            )}
          </div>

          <div className="max-h-[min(20rem,55vh)] overflow-y-auto pt-1 space-y-1">
            {baseIsObject && (
              <section aria-label="同类对象">
                <p className="px-1.5 pt-1 pb-1 text-[10px] font-medium text-ink-muted">
                  同类对象（{liveObjects.length}）
                </p>
                {liveObjects.length === 0 ? (
                  <p className="px-2 py-1 text-[11px] text-ink-muted">暂无可切换的同类对象</p>
                ) : (
                  <div className="space-y-0.5" role="group" aria-label="同类对象列表">
                    {liveObjects.slice(0, 20).map((obj) => {
                      const candidate: ScopeComposerScope = {
                        kind: 'object',
                        specUrn: obj.spec_urn,
                        objectId: obj.object_id,
                      };
                      const selected = sameScope(candidate, value);
                      const isDefault = obj.object_id === baseScope.objectId;
                      return (
                        <button
                          key={obj.object_id}
                          type="button"
                          data-scope-option={`object:${obj.object_id}`}
                          aria-pressed={selected}
                          onClick={() => pick(candidate)}
                          className={optionRow(selected)}
                        >
                          <span className="min-w-0 flex-1 truncate">{getObjectTitle(obj)}</span>
                          {isDefault && (
                            <span className="shrink-0 rounded bg-surface-muted px-1 py-0.5 text-[10px] text-ink-muted">
                              默认
                            </span>
                          )}
                          {selected && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            <section aria-label="对象类型">
              <p className="px-1.5 pt-1 pb-1 text-[10px] font-medium text-ink-muted">
                {baseIsObject ? '切换为其他类型（全部对象）' : '对象类型'}
              </p>
              <div className="space-y-0.5" role="group" aria-label="对象类型列表">
                {specUrns.map((urn) => {
                  const candidate: ScopeComposerScope = { kind: 'type', specUrn: urn };
                  const selected = sameScope(candidate, value);
                  const isDefault = !baseIsObject && urn === baseSpecUrn;
                  return (
                    <button
                      key={urn}
                      type="button"
                      data-scope-option={`type:${urn}`}
                      aria-pressed={selected}
                      onClick={() => pick(candidate)}
                      className={optionRow(selected)}
                    >
                      <span className="min-w-0 flex-1 truncate">{getSpecLabel(urn)}</span>
                      {isDefault && (
                        <span className="shrink-0 rounded bg-surface-muted px-1 py-0.5 text-[10px] text-ink-muted">
                          默认
                        </span>
                      )}
                      {selected && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </section>

            <section aria-label="自由输入">
              <button
                type="button"
                data-scope-option="home"
                aria-pressed={value.kind === 'home'}
                onClick={() => pick({ kind: 'home' })}
                className={optionRow(value.kind === 'home')}
              >
                <span className="min-w-0 flex-1 truncate">
                  <span className="block">全部对象（自由输入）</span>
                  <span className="block text-[10px] font-normal text-ink-muted">
                    AI 自主分流，可新建任意类型对象
                  </span>
                </span>
                {value.kind === 'home' && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
              </button>
            </section>
          </div>

          <p className="px-2 pt-1.5 text-[10px] leading-4 text-ink-muted">
            默认不切换时只操作当前{baseIsObject ? '对象' : '类型'}；切换后本次输入按所选目标处理。
          </p>
        </div>
      )}
    </div>
  );
}
