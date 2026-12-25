/**
 * Idea (灵感) v1 payload helpers.
 *
 * The idea object tracks a fleeting thought (`content`), where it came from
 * (`trigger_context`) and how far it has matured
 * (`status`: spark → growing → ready, with archived as an exit state).
 * Unknown payload fields keep passing through untouched (unknown-field passthrough).
 */

export type IdeaMaturity = 'spark' | 'growing' | 'ready' | 'archived';

export const IDEA_MATURITIES: readonly IdeaMaturity[] = ['spark', 'growing', 'ready', 'archived'];

/** Chinese labels, kept in sync with `STATUS_SEMANTICS` in the web design layer. */
export const IDEA_MATURITY_LABELS: Record<IdeaMaturity, string> = {
  spark: '火花',
  growing: '孵化中',
  ready: '可立项',
  archived: '已归档',
};

export function isIdeaMaturity(value: unknown): value is IdeaMaturity {
  return typeof value === 'string' && (IDEA_MATURITIES as readonly string[]).includes(value);
}

/**
 * Normalizes an arbitrary payload value into a valid status status. Ideas
 * without `status` read as `spark`; unknown values fall back to the provided
 * fallback instead of corrupting the object.
 */
export function normalizeIdeaMaturity(value: unknown, fallback: IdeaMaturity = 'spark'): IdeaMaturity {
  return isIdeaMaturity(value) ? value : fallback;
}

/**
 * Next step of the 火花 → 孵化中 → 可立项 ladder.
 * Returns `null` when the idea cannot advance any further (`ready`, `archived`).
 */
export function advanceIdeaMaturity(current: IdeaMaturity): IdeaMaturity | null {
  if (current === 'spark') return 'growing';
  if (current === 'growing') return 'ready';
  return null;
}

/**
 * Typed helper for the idea v1 payload. All non-required fields are optional;
 * related objects live in the shared relations store (not in payload).
 */
export interface IdeaPayload extends Record<string, unknown> {
  title: string;
  /** 核心想法（merge 规则 crdt）。 */
  content: string;
  trigger_context?: string;
  /** 成熟度状态（merge 规则 lww）。 */
  status?: IdeaMaturity;
  next_question?: string;
  reminder_at?: string | null;
  /** 置顶时间（ISO 8601）；null / 缺省表示未置顶（lww 合并）。 */
  pinned_at?: string | null;
}

/** Appends a fragment to the idea content with a blank-line separator. */
export function appendIdeaBody(current: unknown, addition: string): string {
  const base = typeof current === 'string' ? current.trimEnd() : '';
  const text = addition.trim();
  if (!text) return base;
  return base ? `${base}\n\n${text}` : text;
}

/**
 * Pinned-at timestamp of an idea payload (ISO 8601) or `null` when the idea
 * is not pinned / carries an invalid value.
 */
export function ideaPinnedAtOf(payload: Record<string, unknown> | null | undefined): string | null {
  const raw = payload?.pinned_at;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const time = new Date(raw).getTime();
  return Number.isNaN(time) ? null : raw;
}
