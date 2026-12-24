import type { ShiguangObject } from './types';

/**
 * Object reference collection (A.1/A.3): `@标题(idprefix)` mentions from the
 * composer and `[[双链]]` wiki links in note bodies. Pure functions only —
 * relation persistence is handled by the repository/App layer.
 */

export interface ReferenceCandidate {
  object_id: string;
  title: string;
  spec_urn?: string;
  updated_at?: string;
  aliases?: string[];
}

export interface ParsedReference {
  object_id: string;
  label: string;
  raw: string;
}

/** Meaningful unique suffix of an object id (e.g. `obj_todo_01` -> `todo_01`, `obj_a3f2c9` -> `a3f2c9`). */
export function objectIdPrefix(objectId: string): string {
  const stripped = objectId.replace(/^(?:obj|raw|run|op|snap|blob)[_-]/i, '');
  return stripped.slice(0, 8) || objectId.slice(-8);
}

/** Format inserted into the composer when the user picks an @ mention. */
export function formatMention(obj: ReferenceCandidate): string {
  const prefix = objectIdPrefix(obj.object_id);
  const title = (obj.title || obj.object_id).trim();
  return `@${title} ${prefix}`;
}

function matchesTitle(obj: ReferenceCandidate, label: string): boolean {
  const needle = label.trim().toLowerCase();
  if (!needle) return false;
  const title = (obj.title || '').toLowerCase();
  const aliases = obj.aliases ?? [];
  return (
    title === needle ||
    title.includes(needle) ||
    needle.includes(title) ||
    aliases.some((a) => a.toLowerCase() === needle || needle.includes(a.toLowerCase()))
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Matches `@标题(idprefix)` or `@标题 idprefix` (as inserted by
 * `formatMention`) against the given object list. Falls back to fuzzy title
 * matching when no id prefix is present, preserving deduped target ids.
 */
export function parseObjectReferences(
  text: string,
  candidates: readonly ReferenceCandidate[]
): ParsedReference[] {
  if (!text || candidates.length === 0) return [];
  const result = new Map<string, ParsedReference>();

  // 1. Title-anchored pass handles titles with spaces/id prefixes robustly.
  for (const obj of candidates) {
    const title = (obj.title || '').trim();
    if (!title) continue;
    const prefix = escapeRegExp(objectIdPrefix(obj.object_id).slice(0, 4));
    const pattern = new RegExp(`@${escapeRegExp(title)}(?:\\s*\\(${prefix}[a-z0-9_-]*\\)|\\s+${prefix}[a-z0-9_-]*)?`, 'gi');
    const match = pattern.exec(text);
    if (match && !result.has(obj.object_id)) {
      result.set(obj.object_id, {
        object_id: obj.object_id,
        label: title,
        raw: match[0].trim(),
      });
    }
  }

  // 2. Fallback pass for @token aliases / fuzzy titles.
  for (const segment of text.matchAll(/@([^\s@()]+)/g)) {
    const token = segment[1] ?? '';
    const found = candidates.find((obj) => matchesTitle(obj, token));
    if (found && !result.has(found.object_id)) {
      result.set(found.object_id, {
        object_id: found.object_id,
        label: found.title || found.object_id,
        raw: segment[0].trim(),
      });
    }
  }
  return Array.from(result.values());
}

/** Extracts unique `[[中文/英文别名]]` targets from note body text. */
export function parseWikiLinks(text: string): string[] {
  if (!text) return [];
  const targets = new Set<string>();
  for (const match of text.matchAll(/\[\[([^[\]]{1,120})\]\]/g)) {
    const clean = match[1].trim();
    if (clean) targets.add(clean);
  }
  return Array.from(targets);
}

/**
 * Matches `[[目标]]` against existing note objects via title or aliases
 * (case-insensitive substring; exact match wins). Missing targets are ignored
 * — no object creation, no error.
 */
export function matchWikiLinkToNotes(
  target: string,
  notes: readonly ShiguangObject[]
): string[] {
  const needle = target.trim().toLowerCase();
  if (!needle) return [];
  const matched = new Set<string>();
  const titleOf = (obj: ShiguangObject) => {
    const title = obj.payload?.title;
    return typeof title === 'string' ? title : '';
  };
  const aliasesOf = (obj: ShiguangObject) => {
    const aliases = obj.payload?.aliases;
    return Array.isArray(aliases) ? aliases.filter((a): a is string => typeof a === 'string') : [];
  };
  for (const obj of notes) {
    const title = titleOf(obj);
    const aliases = aliasesOf(obj);
    if (title.toLowerCase() === needle || aliases.some((a) => a.toLowerCase() === needle)) {
      matched.add(obj.object_id);
      return Array.from(matched); // exact match short-circuits
    }
  }
  for (const obj of notes) {
    const title = titleOf(obj).toLowerCase();
    const fuzzy =
      title.includes(needle) ||
      needle.includes(title) ||
      aliasesOf(obj).some((a) => a.toLowerCase().includes(needle) || needle.includes(a.toLowerCase()));
    if (fuzzy) matched.add(obj.object_id);
  }
  return Array.from(matched);
}
