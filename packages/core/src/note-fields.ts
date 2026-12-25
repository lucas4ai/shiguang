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
  const content = typeof base.content === 'string' ? base.content : '';
  const word_count = countNoteWords(content);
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
    content,
    status: isNoteStatus(base.status) ? base.status : 'draft',
    aliases,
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
  'content',
  'key_points',
  'category',
  'status',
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
      typeof next.content === 'string'
        ? next.content
        : typeof current.content === 'string'
          ? current.content
          : '';
    Object.assign(next, buildNoteDerivedFields(body, now));
  }
  return next;
}

function isValidIso(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && !Number.isNaN(new Date(value).getTime());
}

/**
 * Pinned-at timestamp (ISO 8601) for a note payload, or `null` when unpinned.
 * `pinned_at` (lww) is the single source of truth: a valid ISO string pins the
 * note, explicit `null` / a missing or invalid value unpins it.
 */
export function notePinnedAtOf(
  payload: Record<string, unknown> | null | undefined
): string | null {
  const raw = payload?.pinned_at;
  return isValidIso(raw) ? raw : null;
}
