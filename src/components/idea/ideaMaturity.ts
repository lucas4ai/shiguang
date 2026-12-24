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
  return normalizeIdeaMaturity(obj.payload.maturity);
}

export function ideaMaturityTone(maturity: IdeaMaturity): StatusTone {
  if (maturity === 'growing') return 'info';
  if (maturity === 'ready') return 'success';
  if (maturity === 'archived') return 'muted';
  return 'neutral';
}

/** Tailwind class for the quiet maturity dot used in compact list rows. */
export function ideaMaturityDotClass(maturity: IdeaMaturity): string {
  return STATUS_TONE_CLASS[ideaMaturityTone(maturity)];
}

/** Card/list display title: title first, falling back to the body's first line. */
export function ideaDisplayTitle(obj: ShiguangObject): string {
  const title = obj.payload.title;
  if (typeof title === 'string' && title.trim()) return title.trim();
  const body = obj.payload.body;
  if (typeof body === 'string') {
    const firstLine = body.split('\n').map((line) => line.trim()).find(Boolean);
    if (firstLine) return firstLine.slice(0, 80);
  }
  return '（无标题灵感）';
}
