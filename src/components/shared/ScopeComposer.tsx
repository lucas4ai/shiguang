import { useRef, useState } from 'react';
import type { RefObject } from 'react';
import { Lock, Search } from 'lucide-react';
import { CaptureComposer, type ComposerDraftHandle } from '../../features/CaptureComposer';
import { getSpecLabel } from '../../utils/format';
import type { MentionCandidate } from './ObjectMentionPopover';
import { ScopeSelector } from './ScopeSelector';
import {
  type ScopeComposerExtras,
  type ScopeComposerScope,
} from './scopeActions';

export type { ScopeComposerExtras, ScopeComposerScope } from './scopeActions';

export interface ScopeComposerProps {
  /** Scope lock for the integration points: home / type / object / search. */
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
  /** Overrides the locked scope label on type/object pages (e.g. concrete object title). */
  scopeLabel?: string;
  placeholder?: string;
  /** Controlled draft text for the search scope (shared with the hero input). */
  draftValue?: string;
  onDraftChange?: (value: string) => void;
  mentionCandidates?: MentionCandidate[];
  /** Shared ref updated on submit so the toast「拒绝」restores the right composer. */
  draftHandleRef?: RefObject<ComposerDraftHandle | null>;
  className?: string;
}

/**
 * One bottom-scoped composer reused across all three surfaces:
 * - `home`: full CaptureComposer surface + multi-select scope picker (default 全部)
 * - `type`: sticky lightweight bar locked to one object type (all objects of that type)
 * - `object`: sticky lightweight bar locked to one concrete object
 *
 * Type/object bars share the full AI capability (text + image/audio/document
 * attachments), loading feedback and explicit error copy.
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
  draftHandleRef,
  className = '',
}: ScopeComposerProps) {
  const [selectedSpecUrns, setSelectedSpecUrns] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const composerRef = useRef<ComposerDraftHandle | null>(null);

  if (scope.kind === 'home') {
    return (
      <div className={className} data-scope-kind="home">
        <CaptureComposer
          variant="full"
          placeholder={placeholder}
          mentionCandidates={mentionCandidates}
          active={active}
          submitting={submitting}
          autoTriage={autoTriage}
          controllerRef={composerRef}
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

  // Type/object/search scopes use the compact sticky bottom bar.
  const bottomScope = scope as ScopeComposerScope;
  const isSearch = bottomScope.kind === 'search';
  const specLabel = getSpecLabel(bottomScope.specUrn ?? '');
  const lockedLabel =
    scopeLabel ??
    (bottomScope.kind === 'type'
      ? `全部${specLabel}`
      : bottomScope.kind === 'object'
        ? `${specLabel} · 仅此对象`
        : '检索 / 新建');
  const searchPlaceholder = '搜索，或输入新内容由 AI 帮你创建…';
  const isFixed = isSearch;
  const fixedStyle = isFixed
    ? { left: 'calc(50% + 32px)', transform: 'translateX(-50%)', width: 'min(56rem, calc(100vw - 96px))' }
    : undefined;
  return (
      <div
        style={fixedStyle}
        className={`${isFixed ? 'fixed bottom-3 z-10 max-w-4xl' : ''} z-10 ${className}`}
        data-scope-kind={bottomScope.kind}
        data-scope-urn={bottomScope.specUrn ?? ''}
        data-scope-object={bottomScope.objectId ?? ''}
      >
        <CaptureComposer
          variant="bottom"
          placeholder={placeholder ?? (isSearch ? searchPlaceholder : undefined)}
          textValue={isSearch ? draftValue : undefined}
          onTextChange={isSearch ? onDraftChange : undefined}
          clearOnSubmit={!isSearch}
          mentionCandidates={mentionCandidates}
          active={active}
          submitting={submitting || busy}
          autoTriage={autoTriage}
          controllerRef={composerRef}
          scopeControl={
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium ${
                isSearch ? 'bg-canvas text-ink-secondary border border-line' : 'bg-accent-soft text-accent'
              }`}
              title={
                isSearch
                  ? '先检索已有内容；无命中时由 AI 分流创建新对象'
                  : bottomScope.kind === 'object'
                    ? '作用域已锁定为该具体对象，不可修改'
                    : '作用域已锁定为该对象类型，不可修改'
              }
            >
              {isSearch ? (
                <Search className="w-3 h-3 shrink-0" aria-hidden="true" />
              ) : (
                <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate max-w-[120px] sm:max-w-[200px]">{lockedLabel}</span>
            </span>
          }
          onSubmit={async (payload) => {
            if (draftHandleRef) draftHandleRef.current = composerRef.current;
            setBusy(true);
            try {
              await onSubmit(payload.text, bottomScope, {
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

