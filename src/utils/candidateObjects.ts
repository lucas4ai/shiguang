/**
 * Candidate objects injection for AI triage (ADR-006 §2.0 / P0).
 *
 * Home / type scopes used to hand the model only the rules, never the objects
 * the user already has — so the model could neither recognise existing objects
 * (to update them by `object_id`) nor the contact behind 「跟郭飞聚餐」. This
 * module turns the local store into a tiny, token-budgeted candidate block:
 *
 *   【候选对象】…（header, explains the block reading rules）
 *   - [obj_xxx] 联系人：郭飞 ｜ category=朋友, organization=某某科技
 *
 * Everything here is a pure function over `ShiguangObject[]` — the repository
 * (IndexedDB) is never touched, so the block stays deterministic and testable.
 */
import {
  buildDocTokenFields,
  buildSearchDoc,
  compareSearchResults,
  extractCjkPhrases,
  tokenizeSearch,
  SPEC_URNS,
  type ShiguangObject,
} from '@shiguang/core';
import type { ScopeComposerScope } from '../components/shared/scopeActions';
import { getObjectTitle, getSpecLabel } from './format';

/** Per-spec key fields shown in the candidate summary (ADR-006 §2.0 whitelist). */
export const CANDIDATE_FIELD_WHITELIST: Record<string, readonly string[]> = {
  [SPEC_URNS.EVENT]: ['start_at', 'location', 'status'],
  [SPEC_URNS.CONTACT]: ['birthday', 'phone', 'organization', 'category'],
  [SPEC_URNS.BILL]: ['amount', 'currency', 'status', 'due_at'],
  [SPEC_URNS.TODO]: ['status', 'due_at', 'priority'],
  [SPEC_URNS.NOTE]: ['category', 'status'],
  [SPEC_URNS.CLIP]: ['source_url'],
  [SPEC_URNS.IDEA]: ['status'],
  [SPEC_URNS.TASK]: ['status'],
  [SPEC_URNS.MEDIA]: ['caption', 'summary'],
};

const DEFAULT_FIELD_WHITELIST: readonly string[] = ['content', 'summary'];

export const CANDIDATE_LIMITS = {
  /** Lexical hits kept (top-N by score). */
  matched: 8,
  /** Recent-per-spec fill items appended when lexical hits are sparse. */
  fill: 4,
  /** Hard cap of candidates in one block. */
  total: 10,
  /** Hard cap of one candidate line (chars). */
  line: 140,
  /** Hard cap of the whole block, header included (chars). */
  block: 1800,
  /** Title truncation (chars). */
  title: 20,
  /** Per-field string truncation (chars). */
  field: 40,
  /** Max array items rendered for an array field. */
  arrayItems: 2,
} as const;

export interface CandidateMatch {
  object: ShiguangObject;
  /** Lexical score (0 for fill items). */
  score: number;
  /** `match` = lexical hit, `fill` = recent-per-spec padding. */
  source: 'match' | 'fill';
}

export interface PickCandidatesOptions {
  maxMatched?: number;
  maxFill?: number;
  maxTotal?: number;
}

function isLive(object: ShiguangObject): boolean {
  return !object.deleted_at && !object.purged_at;
}

function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(0, max - 1))}…`;
}

function fieldWeight(field: string): number {
  if (field === 'title' || field === 'name') return 3;
  if (field === 'tags') return 2;
  return 1;
}

/** Pool of objects the active scope is allowed to surface as candidates. */
function candidatePool(
  objects: readonly ShiguangObject[],
  scope: ScopeComposerScope
): ShiguangObject[] {
  const live = objects.filter(isLive);
  if (scope.kind === 'search') return [];
  if (scope.kind === 'object') {
    // 默认目标对象已在【当前对象完整信息】注入，但 object 作用域允许跨对象：
    // 其他对象（联系人/笔记/日程…）仍作为候选注入，供 AI 引用 object_id 更新。
    return live;
  }
  if (scope.kind === 'type') {
    const urn = scope.specUrn ?? '';
    return urn ? live.filter((o) => o.spec_urn === urn) : live;
  }
  return live;
}

/**
 * Pure lexical candidate picker (ADR-006 §2.0): reuses the shared search
 * tokenizer / doc projection to rank live objects against the raw user text,
 * then pads with the most recently updated object of each spec.
 */
export function pickCandidates(
  text: string,
  objects: readonly ShiguangObject[],
  scope: ScopeComposerScope,
  opts?: PickCandidatesOptions
): CandidateMatch[] {
  const maxMatched = opts?.maxMatched ?? CANDIDATE_LIMITS.matched;
  const maxFill = opts?.maxFill ?? CANDIDATE_LIMITS.fill;
  const maxTotal = opts?.maxTotal ?? CANDIDATE_LIMITS.total;

  const pool = candidatePool(objects, scope);
  if (pool.length === 0) return [];

  const clean = (text ?? '').trim();
  const tokens = clean ? tokenizeSearch(clean) : [];
  const phrases = clean ? extractCjkPhrases(clean) : [];

  const scored: Array<{ object: ShiguangObject; score: number }> = [];
  for (const object of pool) {
    let doc;
    try {
      doc = buildSearchDoc(object);
    } catch {
      continue;
    }
    const tokenFields = buildDocTokenFields(doc);
    let score = 0;
    for (const token of tokens) {
      const fields = tokenFields.get(token);
      if (!fields) continue;
      for (const field of fields) score += fieldWeight(field);
    }
    if (phrases.length > 0) {
      const title = doc.title ?? '';
      const body = doc.body ?? '';
      for (const phrase of phrases) {
        if (title.includes(phrase)) score += 3;
        else if (body.includes(phrase)) score += 1;
      }
    }
    if (score > 0) scored.push({ object, score });
  }

  scored.sort((a, b) =>
    compareSearchResults(
      { score: a.score, updated_at: a.object.updated_at },
      { score: b.score, updated_at: b.object.updated_at }
    )
  );

  const matches: CandidateMatch[] = scored
    .slice(0, maxMatched)
    .map((entry) => ({ object: entry.object, score: entry.score, source: 'match' as const }));

  if (maxFill > 0 && maxTotal > matches.length) {
    const chosen = new Set(matches.map((m) => m.object.object_id));
    // One most-recent object per spec, specs ordered by their latest update.
    const latestBySpec = new Map<string, ShiguangObject>();
    for (const object of pool) {
      if (chosen.has(object.object_id)) continue;
      const prev = latestBySpec.get(object.spec_urn);
      if (!prev || object.updated_at.localeCompare(prev.updated_at) > 0) {
        latestBySpec.set(object.spec_urn, object);
      }
    }
    const fill = Array.from(latestBySpec.values()).sort((a, b) =>
      b.updated_at.localeCompare(a.updated_at)
    );
    for (const object of fill) {
      if (matches.length >= maxTotal) break;
      if (maxFill <= matches.filter((m) => m.source === 'fill').length) break;
      matches.push({ object, score: 0, source: 'fill' });
    }
  }

  return matches.slice(0, maxTotal);
}

function fieldText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(fieldText).filter(Boolean).join('/');
  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
}

/** `key=value, key2=value2` summary over the spec field whitelist (truncated). */
export function summarizeCandidateFields(object: ShiguangObject): string {
  const keys =
    CANDIDATE_FIELD_WHITELIST[object.spec_urn] ?? DEFAULT_FIELD_WHITELIST;
  const parts: string[] = [];
  for (const key of keys) {
    const value = object.payload?.[key];
    if (value === null || value === undefined) continue;
    if (Array.isArray(value)) {
      const items = value
        .slice(0, CANDIDATE_LIMITS.arrayItems)
        .map((item) => truncate(fieldText(item), CANDIDATE_LIMITS.field))
        .filter(Boolean);
      if (items.length === 0) continue;
      parts.push(`${key}=${items.join('/')}`);
      continue;
    }
    const text = fieldText(value);
    if (!text) continue;
    parts.push(`${key}=${truncate(text, CANDIDATE_LIMITS.field)}`);
  }
  return parts.join(', ');
}

/**
 * One candidate line: `- [object_id] 类型：标题 ｜ 关键字段摘要` (≤140 chars).
 * In object scope the default target carries a「（默认目标）」marker.
 */
export function formatCandidateLine(object: ShiguangObject, scope?: ScopeComposerScope): string {
  const id = object.object_id;
  const label = getSpecLabel(object.spec_urn);
  const title = truncate(getObjectTitle(object) || '（无标题）', CANDIDATE_LIMITS.title);
  const defaultMark =
    scope?.kind === 'object' && scope.objectId === object.object_id ? '（默认目标）' : '';
  const summary = summarizeCandidateFields(object);
  const head = `- [${id}] ${label}：${title}${defaultMark}`;
  const line = summary ? `${head} ｜ ${summary}` : head;
  return truncate(line, CANDIDATE_LIMITS.line);
}

export const CANDIDATE_BLOCK_HEADER =
  '【候选对象】以下是你可引用的已有对象（来自本地检索，按相关度排序；方括号里的 id 是它们的真实 object_id，必须逐字照抄，不得编造；块里没有的对象一律当作不存在）：';

export interface CandidateBlock {
  /** Ready-to-inject block text, or '' when there is nothing to inject. */
  block: string;
  /** Whitelist of object_ids the model may reference for updates. */
  ids: string[];
}

/**
 * Builds the 【候选对象】 block appended after the scope hint.
 * Returns `{ block: '', ids: [] }` when there are no candidates.
 */
export function buildCandidateBlock(
  text: string,
  objects: readonly ShiguangObject[],
  scope: ScopeComposerScope,
  opts?: PickCandidatesOptions
): CandidateBlock {
  const candidates = pickCandidates(text, objects, scope, opts);
  if (candidates.length === 0) return { block: '', ids: [] };

  const lines: string[] = [];
  const ids: string[] = [];
  let length = CANDIDATE_BLOCK_HEADER.length;
  for (const candidate of candidates) {
    const line = formatCandidateLine(candidate.object, scope);
    const nextLength = length + 1 + line.length;
    if (nextLength > CANDIDATE_LIMITS.block) break;
    lines.push(line);
    ids.push(candidate.object.object_id);
    length = nextLength;
  }
  if (lines.length === 0) return { block: '', ids: [] };
  return { block: [CANDIDATE_BLOCK_HEADER, ...lines].join('\n'), ids };
}

/**
 * Client-side attendee fallback (ADR-006 §6 P0): matches existing contacts
 * whose title appears verbatim in the user's raw text.
 *
 * Only a UNIQUE title match counts — two live contacts sharing the same title
 * (two 「张三」) are skipped instead of attaching the wrong person. Titles
 * shorter than 2 chars never match (a single character matches everything).
 */
export function matchAttendeeContacts(
  text: string,
  contacts: readonly ShiguangObject[]
): ShiguangObject[] {
  const haystack = (text ?? '').toLowerCase();
  if (!haystack.trim()) return [];

  const byTitle = new Map<string, ShiguangObject[]>();
  for (const contact of contacts) {
    if (contact.spec_urn !== SPEC_URNS.CONTACT) continue;
    if (!isLive(contact)) continue;
    const title = getObjectTitle(contact).trim();
    if (title.length < 2) continue;
    const key = title.toLowerCase();
    const list = byTitle.get(key);
    if (list) list.push(contact);
    else byTitle.set(key, [contact]);
  }

  const hits: Array<{ object: ShiguangObject; length: number }> = [];
  for (const [title, list] of byTitle) {
    if (list.length !== 1) continue; // 同名不唯一 → 不猜
    if (!haystack.includes(title)) continue;
    hits.push({ object: list[0]!, length: title.length });
  }
  // Longest title first so 「郭飞龙」 wins over 「郭飞」 when both exist.
  hits.sort((a, b) => b.length - a.length);
  // A shorter title that is contained in a longer hit is shadowed by it.
  const survivors = hits.filter(
    (hit, index) =>
      !hits.some(
        (other, otherIndex) =>
          otherIndex !== index &&
          other.length > hit.length &&
          other.object.object_id !== hit.object.object_id &&
          otherTitleContains(other.object, hit.object)
      )
  );
  const seen = new Set<string>();
  const result: ShiguangObject[] = [];
  for (const hit of survivors) {
    if (seen.has(hit.object.object_id)) continue;
    seen.add(hit.object.object_id);
    result.push(hit.object);
  }
  return result;
}

function otherTitleContains(longer: ShiguangObject, shorter: ShiguangObject): boolean {
  const long = getObjectTitle(longer).trim().toLowerCase();
  const short = getObjectTitle(shorter).trim().toLowerCase();
  return Boolean(short) && long.includes(short);
}
