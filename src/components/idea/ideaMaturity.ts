/**
 * Idea-specific presentation helpers shared by the card / list / detail views.
 *
 * Tone mapping follows the idea UI contract (火花=中性灰点 / 孵化中=info 蓝 /
 * 可立项=success 绿 / 已归档=muted). The shared `STATUS_SEMANTICS` map keeps
 * `spark: warning`; idea views therefore pass an explicit tone override to
 * `StatusBadge` instead of touching the shared layer.
 */
import { normalizeIdeaMaturity, type IdeaMaturity, type ShiguangObject } from '@shiguang/core';
import { STATUS_TONE_CLASS, type StatusTone } from '../../design/designTokens';

export function ideaMaturityOf(obj: ShiguangObject): IdeaMaturity {
  return normalizeIdeaMaturity(obj.payload.status);
}

export function ideaMaturityTone(status: IdeaMaturity): StatusTone {
  if (status === 'growing') return 'info';
  if (status === 'ready') return 'success';
  if (status === 'archived') return 'muted';
  return 'neutral';
}

/** Tailwind class for the quiet status dot used in compact list rows. */
export function ideaMaturityDotClass(status: IdeaMaturity): string {
  return STATUS_TONE_CLASS[ideaMaturityTone(status)];
}

/** Card/list display title: title first, falling back to content's first line. */
export function ideaDisplayTitle(obj: ShiguangObject): string {
  const title = obj.payload.title;
  if (typeof title === 'string' && title.trim()) return title.trim();
  const content = obj.payload.content;
  if (typeof content === 'string') {
    const firstLine = content.split('\n').map((line) => line.trim()).find(Boolean);
    if (firstLine) return firstLine.slice(0, 80);
  }
  return '（无标题灵感）';
}
