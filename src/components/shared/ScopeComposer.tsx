import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { Search } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import { CaptureComposer, type ComposerDraftHandle } from '../../features/CaptureComposer';
import { getObjectTitle, getSpecLabel } from '../../utils/format';
import { getComposerSuggestions } from '../../utils/composerSuggestions';
import type { MentionCandidate } from './ObjectMentionPopover';
import { ScopeSelector } from './ScopeSelector';
import { ScopeTargetSelector } from './ScopeTargetSelector';
import {
  buildScopePlaceholder,
  type ScopeComposerExtras,
  type ScopeComposerScope,
} from './scopeActions';

export type { ScopeComposerExtras, ScopeComposerScope } from './scopeActions';

/** 手机断点（< 768）监听：占位文案在手机上使用短句。 */
function useMobileViewport(): boolean {
  const [mobile, setMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(max-width: 767px)').matches;
  });
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return mobile;
}

export interface ScopeComposerProps {
  /** Default scope for the integration points: home / type / object / search. */
  scope: ScopeComposerScope;
  /** Unified submit signature; extras carries home multi-select and capture attachments. */
  onSubmit: (
    text: string,
    scope: ScopeComposerScope,
    extras?: ScopeComposerExtras
  ) => void | Promise<void>;
  submitting?: boolean;
  autoTriage?: boolean;
  /** Pauses home composer idle animations when its pane is hidden. */
  active?: boolean;
  /** Overrides the default object label on object pages (e.g. concrete object title). */
  scopeLabel?: string;
  placeholder?: string;
  /** Controlled draft text for the search scope (shared with the hero input). */
  draftValue?: string;
  onDraftChange?: (value: string) => void;
  mentionCandidates?: MentionCandidate[];
  /**
   * All live objects of the workspace: feeds the input-target selector (同 spec
   * 可切换对象) and the context-aware suggestion chips.
   */
  objects?: ShiguangObject[];
  /** Shared ref updated on submit so the toast「拒绝」restores the right composer. */
  draftHandleRef?: RefObject<ComposerDraftHandle | null>;
  /** ADR-019：AI 引擎能否读图（`false` → 图片 tile 预标「图片不可读」）。 */
  visionAvailable?: boolean;
  className?: string;
}

/**
 * One bottom-scoped composer reused across all three surfaces:
 * - `home`: full CaptureComposer surface + multi-select scope picker (default 全部)
 * - `type`: lightweight bar whose default scope is one object type — the target
 *   picker lets the user switch to another type / 全部对象 without leaving the page
 * - `object`: lightweight bar whose default target is the current object — the
 *   target picker lets the user switch to a sibling object / another type / 全部对象
 *
 * Type/object bars share the full AI capability (text + image/audio/document
 * attachments), loading feedback and explicit error copy. Both variants show
 * context-aware quick-suggestion chips in front of the input (never auto-submit).
 */
export function ScopeComposer({
  scope,
  onSubmit,
  submitting = false,
  autoTriage = true,
  active = true,
  scopeLabel,
  placeholder,
  draftValue,
  onDraftChange,
  mentionCandidates,
  objects,
  draftHandleRef,
  visionAvailable,
  className = '',
}: ScopeComposerProps) {
  const [selectedSpecUrns, setSelectedSpecUrns] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const isMobileViewport = useMobileViewport();
  const [scopeOverride, setScopeOverride] = useState<{
    key: string;
    scope: ScopeComposerScope;
  } | null>(null);
  const composerRef = useRef<ComposerDraftHandle | null>(null);

  // The default scope stays exactly what the page passed in; the override only
  // applies while the page scope is unchanged (navigating to another object /
  // type resets it to the new default without an extra render).
  const baseKey = `${scope.kind}|${scope.specUrn ?? ''}|${scope.objectId ?? ''}`;
  const effectiveScope: ScopeComposerScope =
    scopeOverride && scopeOverride.key === baseKey ? scopeOverride.scope : scope;

  // Navigating away (e.g. back to the list, then into the same object again) must
  // drop any old override: the picker always starts from the page's default again.
  useEffect(() => {
    setScopeOverride(null);
  }, [baseKey]);

  if (scope.kind === 'home') {
    return (
      <div className={className} data-scope-kind="home">
        <CaptureComposer
          variant="full"
          placeholder={placeholder}
          mentionCandidates={mentionCandidates}
          suggestions={getComposerSuggestions(scope)}
          active={active}
          submitting={submitting}
          autoTriage={autoTriage}
          controllerRef={composerRef}
          visionAvailable={visionAvailable}
          scopeControl={
            <ScopeSelector value={selectedSpecUrns} onChange={setSelectedSpecUrns} disabled={submitting} />
          }
          onSubmit={async (payload) => {
            if (draftHandleRef) draftHandleRef.current = composerRef.current;
            await onSubmit(payload.text, scope, {
              blobs: payload.blobs,
              modality: payload.modality,
              localOnly: payload.localOnly,
              runTriage: payload.runTriage,
              selectedSpecUrns,
            });
          }}
        />
      </div>
    );
  }

  // Type/object/search scopes use the compact bottom bar.
  const bottomScope = scope as ScopeComposerScope;
  const isSearch = bottomScope.kind === 'search';

  const objectList = objects ?? [];
  const findObject = (id: string | undefined): ShiguangObject | null =>
    id ? objectList.find((o) => o.object_id === id) ?? null : null;

  const effectiveTarget =
    effectiveScope.kind === 'object' ? findObject(effectiveScope.objectId) : null;
  const effectiveSpecUrn =
    effectiveScope.kind === 'search'
      ? ''
      : effectiveScope.specUrn ??
        effectiveTarget?.spec_urn ??
        (effectiveScope.kind === 'object' ? bottomScope.specUrn : '') ??
        '';
  const specLabel = getSpecLabel(effectiveSpecUrn);

  const suggestions = isSearch
    ? []
    : getComposerSuggestions(effectiveScope, effectiveSpecUrn, effectiveTarget);

  const autoPlaceholder =
    effectiveScope.kind === 'object'
      ? buildScopePlaceholder({
          kind: 'object',
          specLabel,
          lockedLabel:
            (effectiveScope.objectId && effectiveScope.objectId === bottomScope.objectId
              ? scopeLabel?.trim()
              : '') ||
            (effectiveTarget ? getObjectTitle(effectiveTarget) : '') ||
            specLabel,
          mobile: isMobileViewport,
        })
      : effectiveScope.kind === 'type'
        ? buildScopePlaceholder({
            kind: 'type',
            specLabel,
            lockedLabel: specLabel,
            mobile: isMobileViewport,
          })
        : undefined;

  const searchPlaceholder = isMobileViewport
    ? '搜一搜，或直接说'
    : '搜索，或输入新内容由 AI 帮你创建…';
  // 移动端检索页的底部输入已收敛进右下「+」悬浮面板，不再常驻 fixed 定位。
  const isFixed = isSearch && !isMobileViewport;
  const fixedStyle = isFixed
    ? // D-6.3 移动端：≤sm 全宽（左右 12px），桌面保持居中 + 侧栏补偿。
      { left: 'calc(50% + 32px)', transform: 'translateX(-50%)', width: 'min(56rem, calc(100vw - 96px))' }
    : undefined;

  return (
      <div
        style={fixedStyle}
        className={`${isFixed ? 'sg-fixed-bottom fixed bottom-3 z-10 max-w-4xl max-sm:left-3 max-sm:right-3 max-sm:translate-x-0 max-sm:w-auto' : ''} z-10 ${className}`}
        data-scope-kind={effectiveScope.kind}
        data-scope-urn={effectiveScope.specUrn ?? ''}
        data-scope-object={effectiveScope.objectId ?? ''}
        data-scope-default-kind={bottomScope.kind}
        data-scope-default-object={bottomScope.objectId ?? ''}
      >
        <CaptureComposer
          variant="bottom"
          placeholder={
            placeholder ?? (isSearch ? searchPlaceholder : autoPlaceholder)
          }
          textValue={isSearch ? draftValue : undefined}
          onTextChange={isSearch ? onDraftChange : undefined}
          clearOnSubmit={!isSearch}
          mentionCandidates={mentionCandidates}
          suggestions={suggestions}
          active={active}
          submitting={submitting || busy}
          autoTriage={autoTriage}
          controllerRef={composerRef}
          visionAvailable={visionAvailable}
          scopeControl={
            isSearch ? (
              <span
                className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-label font-medium bg-canvas text-ink-secondary border border-line"
                title="先检索已有内容；无命中时由 AI 分流创建新对象"
              >
                <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate max-w-[120px] sm:max-w-[200px]">检索 / 新建</span>
              </span>
            ) : (
              <ScopeTargetSelector
                baseScope={bottomScope}
                value={effectiveScope}
                objects={objectList}
                baseObjectTitle={scopeLabel}
                disabled={submitting || busy}
                onChange={(next) => {
                  const same =
                    next.kind === bottomScope.kind &&
                    (next.specUrn ?? '') === (bottomScope.specUrn ?? '') &&
                    (next.objectId ?? '') === (bottomScope.objectId ?? '');
                  setScopeOverride(same ? null : { key: baseKey, scope: next });
                }}
              />
            )
          }
          onSubmit={async (payload) => {
            if (draftHandleRef) draftHandleRef.current = composerRef.current;
            setBusy(true);
            try {
              await onSubmit(payload.text, effectiveScope, {
                blobs: payload.blobs,
                modality: payload.modality,
                localOnly: payload.localOnly,
                runTriage: payload.runTriage,
              });
            } finally {
              setBusy(false);
            }
          }}
        />
      </div>
    );
}
