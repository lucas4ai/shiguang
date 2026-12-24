import { NOTE_STATUSES, type NotePayload, type NoteStatus } from './types';

const CJK_CHAR = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff]/;
const LATIN_WORD = /[A-Za-z0-9\u00c0-\u024f_]+/y;

/**
 * Counts CJK characters individually and Latin/digit runs as single words,
 * ignoring Markdown syntax markers and link/image targets. Used for both the
 * stored `word_count` field and the live reading view.
 */
export function countNoteWords(markdown: string): number {
  if (!markdown) return 0;
  const cleaned = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, ' ')
    .replace(/^\s{0,3}>\s?/gm, ' ')
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, ' ')
    .replace(/^\s*[-*+]\s+/gm, ' ')
    .replace(/^\s*\d+[.)]\s+/gm, ' ')
    .replace(/[`*_~|]/g, ' ');

  let count = 0;
  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (CJK_CHAR.test(ch)) {
      count += 1;
      continue;
    }
    LATIN_WORD.lastIndex = i;
    const word = LATIN_WORD.exec(cleaned);
    if (word) {
      count += 1;
      i += word[0].length - 1;
    }
  }
  return count;
}

/** ~300 words/min for CJK+English mixed notes; zero words yields zero minutes. */
export function estimateReadingMinutes(words: number): number {
  if (!Number.isFinite(words) || words <= 0) return 0;
  return Math.max(1, Math.ceil(words / 300));
}

/** Derived fields persisted alongside note content edits. */
export function buildNoteDerivedFields(bodyMd: string, now: string): {
  word_count: number;
  reading_minutes: number;
  last_edited_at: string;
} {
  const word_count = countNoteWords(bodyMd);
  return {
    word_count,
    reading_minutes: estimateReadingMinutes(word_count),
    last_edited_at: now,
  };
}

export function isNoteStatus(value: unknown): value is NoteStatus {
  return typeof value === 'string' && (NOTE_STATUSES as readonly string[]).includes(value);
}

/**
 * Normalizes a note payload at creation time, initializing rendering flags,
 * note metadata (status / aliases) and derived stats while preserving
 * unknown/future fields verbatim.
 */
export function buildNotePayload(base: Record<string, unknown>): NotePayload {
  const body_md = typeof base.body_md === 'string' ? base.body_md : '';
  const word_count = countNoteWords(body_md);
  const aliases = Array.isArray(base.aliases)
    ? Array.from(
        new Set(
          base.aliases
            .map((item) => (typeof item === 'string' ? item.trim() : ''))
            .filter(Boolean)
        )
      )
    : [];
  return {
    ...base,
    title: typeof base.title === 'string' ? base.title : '',
    body_md,
    note_status: isNoteStatus(base.note_status) ? base.note_status : 'draft',
    aliases,
    pinned: typeof base.pinned === 'boolean' ? base.pinned : false,
    cover_ref: typeof base.cover_ref === 'string' && base.cover_ref ? base.cover_ref : null,
    render_mode: base.render_mode === 'plain' ? 'plain' : 'markdown',
    word_count,
    reading_minutes: estimateReadingMinutes(word_count),
    last_edited_at: typeof base.last_edited_at === 'string' ? base.last_edited_at : null,
    reviewed_at: typeof base.reviewed_at === 'string' ? base.reviewed_at : null,
    reminder_at: typeof base.reminder_at === 'string' ? base.reminder_at : null,
  } as NotePayload;
}

const CONTENT_KEYS = [
  'title',
  'summary',
  'body_md',
  'key_points',
  'category',
  'note_status',
  'aliases',
] as const;

/**
 * Returns the payload patch a human edit should write: when content changes,
 * recompute `word_count`, `reading_minutes` and `last_edited_at` in the same
 * batch so derived fields never drift from the Markdown body.
 */
export function buildNoteEditPatch(
  current: NotePayload,
  patch: Partial<NotePayload>,
  now: string
): Partial<NotePayload> {
  const next: Partial<NotePayload> = { ...patch };
  const contentChanged = CONTENT_KEYS.some(
    (key) => key in patch && JSON.stringify(patch[key]) !== JSON.stringify(current[key])
  );
  if (contentChanged) {
    const body =
      typeof next.body_md === 'string'
        ? next.body_md
        : typeof current.body_md === 'string'
          ? current.body_md
          : '';
    Object.assign(next, buildNoteDerivedFields(body, now));
  }
  return next;
}

/**
 * Sentinel returned for legacy `pinned: true` notes when no fallback timestamp
 * is supplied. Keeps the return value non-null so callers can use
 * `notePinnedAtOf(...) !== null` as the pin predicate without special cases.
 */
const LEGACY_PINNED_AT = '1970-01-01T00:00:00.000Z';

function isValidIso(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && !Number.isNaN(new Date(value).getTime());
}

/**
 * Unified pinned-at timestamp (ISO 8601) for a note payload, or `null` when unpinned.
 *
 * - `pinned_at` (note v1.3, lww) is authoritative whenever present: a valid ISO
 *   string pins the note, explicit `null` (or an invalid value) unpins it.
 * - Legacy `pinned: true` payloads without `pinned_at` resolve to `fallbackAt`
 *   (typically the envelope `updated_at`), or to `LEGACY_PINNED_AT` if omitted.
 * - Unknown/future payload fields are never mutated.
 */
export function notePinnedAtOf(
  payload: Record<string, unknown> | null | undefined,
  fallbackAt?: string | null
): string | null {
  if (payload && 'pinned_at' in payload) {
    return isValidIso(payload.pinned_at) ? payload.pinned_at : null;
  }
  if (payload?.pinned === true) {
    return isValidIso(fallbackAt) ? fallbackAt : LEGACY_PINNED_AT;
  }
  return null;
}
