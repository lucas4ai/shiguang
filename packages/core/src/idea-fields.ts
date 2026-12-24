/**
 * Idea (灵感) v1 payload helpers.
 *
 * The idea object tracks a fleeting thought (`body`), where it came from
 * (`trigger_context` / `source_trigger`) and how far it has matured
 * (`maturity`: spark → growing → ready, with archived as an exit state).
 * Everything here is additive and backwards compatible: unknown payload
 * fields keep passing through untouched (Protobuf evolution rule).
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
 * Normalizes an arbitrary payload value into a valid maturity. Legacy ideas
 * without `maturity` read as `spark`; unknown values fall back to the
 * provided fallback instead of corrupting the object.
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
 * Typed helper for the idea v1 payload. All non-required fields are optional
 * so legacy 1.0.0 objects stay readable; `source_trigger` and
 * `linked_object_ids` are additive v1 fields (append-merged).
 */
export interface IdeaPayload extends Record<string, unknown> {
  title: string;
  body: string;
  trigger_context?: string;
  maturity?: IdeaMaturity;
  next_question?: string;
  reminder_at?: string | null;
  /** 触发来源：这件事由谁 / 何事 / 何物触发（可选，向后兼容新增）。 */
  source_trigger?: string | null;
  /** 关联的拾光对象 id 列表（append 合并去重）。 */
  linked_object_ids?: string[];
  /** 置顶时间（ISO 8601）；null / 缺省表示未置顶（lww 合并）。 */
  pinned_at?: string | null;
}

/** Appends a fragment to the idea body with a blank-line separator. */
export function appendIdeaBody(current: unknown, addition: string): string {
  const base = typeof current === 'string' ? current.trimEnd() : '';
  const text = addition.trim();
  if (!text) return base;
  return base ? `${base}\n\n${text}` : text;
}

/** Union-merges linked object ids, preserving order and dropping duplicates. */
export function mergeIdeaLinkedObjectIds(
  existing: unknown,
  additions: readonly string[] = []
): string[] {
  const union: string[] = [];
  const seen = new Set<string>();
  const push = (id: unknown) => {
    if (typeof id !== 'string') return;
    const value = id.trim();
    if (!value || seen.has(value)) return;
    seen.add(value);
    union.push(value);
  };
  if (Array.isArray(existing)) existing.forEach(push);
  additions.forEach(push);
  return union;
}

/**
 * Pinned-at timestamp of an idea payload (ISO 8601) or `null` when the idea
 * is not pinned / carries an invalid value. Backwards compatible with legacy
 * payloads that never set `pinned_at`.
 */
export function ideaPinnedAtOf(payload: Record<string, unknown> | null | undefined): string | null {
  const raw = payload?.pinned_at;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const time = new Date(raw).getTime();
  return Number.isNaN(time) ? null : raw;
}
