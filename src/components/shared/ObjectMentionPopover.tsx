import React, { useId } from 'react';
import { Bookmark, CheckSquare, Cpu, FileText, Image as ImageIcon, Layers, Sparkles } from 'lucide-react';
import { SPEC_URNS } from '@shiguang/core';
import { getSpecLabel } from '../../utils/format';
import { Popover } from './Popover';

export interface MentionCandidate {
  object_id: string;
  title: string;
  spec_urn: string;
  updated_at: string;
}

function getMentionIcon(specUrn: string) {
  if (specUrn === SPEC_URNS.TODO) return CheckSquare;
  if (specUrn === SPEC_URNS.NOTE) return FileText;
  if (specUrn === SPEC_URNS.MEDIA) return ImageIcon;
  if (specUrn === SPEC_URNS.IDEA) return Sparkles;
  if (specUrn === SPEC_URNS.TASK) return Cpu;
  if (specUrn === SPEC_URNS.CLIP) return Bookmark;
  return Layers;
}

interface ObjectMentionPopoverProps {
  query: string;
  candidates: readonly MentionCandidate[];
  activeIndex: number;
  onPick: (obj: MentionCandidate) => void;
  /** 键盘提示行的 id：composer 的 textarea 用它 `aria-describedby` 关联（P2-7 ⑨）。 */
  hintId?: string;
  /** 锚点：composer 输入壳（弹层宽度跟随、贴在壳上方）。 */
  anchorRef: React.RefObject<HTMLElement | null>;
}

/**
 * `@` 对象引用选择器（A.1）：fuzzy title filter + recent-first sort。
 * R10：弹层 portal 到 body + fixed 定位（宽度跟随 composer 壳，上方空间不足自动下翻），
 * 焦点始终留在 textarea（不抢输入），点击选项时 `onMouseDown preventDefault` 保焦点。
 */
export function ObjectMentionPopover({
  query,
  candidates,
  activeIndex,
  onPick,
  hintId,
  anchorRef,
}: ObjectMentionPopoverProps) {
  const generatedHintId = useId();
  const resolvedHintId = hintId ?? generatedHintId;
  const needle = query.trim().toLowerCase();
  const filtered = candidates
    .filter((c) => !needle || (c.title || '').toLowerCase().includes(needle))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .slice(0, 6);

  return (
    <Popover
      open={filtered.length > 0}
      anchorRef={anchorRef}
      role="listbox"
      ariaLabel="引用对象"
      ariaDescribedBy={resolvedHintId}
      align="start"
      side="top"
      offset={8}
      matchWidth
      maxHeight={288}
      autoFocus="none"
      closeOnOutsidePointer={false}
      closeOnEscape={false}
      className="sg-overlay-scroll sg-popover p-1.5"
      onMouseDown={(e) => e.preventDefault()}
    >
      <p id={resolvedHintId} className="px-2 py-1 text-meta text-ink-muted">
        引用对象 · ↑↓ 选择 · Enter 插入 · Esc 关闭
      </p>
      {filtered.map((obj, idx) => {
        const Icon = getMentionIcon(obj.spec_urn);
        return (
          <button
            key={obj.object_id}
            type="button"
            role="option"
            aria-selected={idx === activeIndex}
            onClick={() => onPick(obj)}
            className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors ${
              idx === activeIndex ? 'bg-accent-soft text-accent' : 'hover:bg-surface-muted text-ink'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-label font-medium">{obj.title || obj.object_id}</span>
            <span className="shrink-0 text-meta text-ink-muted">{getSpecLabel(obj.spec_urn)}</span>
          </button>
        );
      })}
    </Popover>
  );
}
