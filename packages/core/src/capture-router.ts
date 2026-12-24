import { SEARCH_LATIN_WORD_RE } from './search-index';
import type { ShiguangObject } from './types';

/**
 * How a new user input should land relative to an existing object.
 *
 * - `new`      — nothing similar enough, create a fresh object
 * - `append`   — clearly the same thing, merge straight into the target
 * - `confirm`  — looks related but not certain; ask the user to choose
 */
export type RouteDecision = 'new' | 'append' | 'confirm';

export interface RouteCandidate {
  object_id: string;
  spec_urn: string;
  title: string;
  score: number;
}

export interface CaptureRoute {
  decision: RouteDecision;
  /** Ranked existing objects the input may belong to (best first). */
  candidates: RouteCandidate[];
}

export interface RouteInput {
  text: string;
  /** Spec urns the triage step produced for this input (if any). */
  specUrns?: string[];
  /** Optional embedding of the new input, used when an object carries one. */
  embedding?: number[];
  incomingTitle?: string;
}

export interface RouteTarget extends ShiguangObject {
  /** Optional stored embedding of the object's routing text. */
  embedding?: number[];
}

const APPEND_THRESHOLD = 0.36;
const CONFIRM_THRESHOLD = 0.2;
const MAX_CANDIDATES = 3;

/** Cheap tokenizer: latin words + CJK bigrams, lowercased. Shares its
 * latin-word / CJK-run rules with the unified search tokenizer
 * (`tokenizeSearch`) so routing and retrieval segment text the same way.
 * Kept NFKC-free and bigram-only (no isolated CJK singles) to preserve the
 * routing score behavior this module was tuned against. */
export function tokenizeForRoute(text: string): Set<string> {
  const tokens = new Set<string>();
  const normalized = (text ?? '').toLowerCase();
  for (const word of normalized.match(SEARCH_LATIN_WORD_RE) ?? []) {
    tokens.add(word);
  }
  const cjk = normalized.replace(/[^\u4e00-\u9fff]/g, '');
  for (let i = 0; i + 1 < cjk.length; i += 1) {
    tokens.add(cjk.slice(i, i + 2));
  }
  return tokens;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const token of a) {
    if (b.has(token)) shared += 1;
  }
  return shared / (a.size + b.size - shared);
}

/**
 * Containment of the input inside the candidate. Answers "is this input
 * *about* that object?" — better than Jaccard when the object is long and
 * the new input is a short amendment.
 */
function containment(input: Set<string>, candidate: Set<string>): number {
  if (input.size === 0 || candidate.size === 0) return 0;
  let shared = 0;
  for (const token of input) {
    if (candidate.has(token)) shared += 1;
  }
  return shared / input.size;
}

/** Text a candidate object is "about" — title, tags and a few content fields. */
export function objectRoutingText(obj: ShiguangObject): string {
  const payload = obj.payload ?? {};
  const parts: string[] = [];
  for (const key of ['title', 'summary', 'caption', 'notes', 'body', 'body_md', 'goal']) {
    const value = payload[key];
    if (typeof value === 'string' && value.trim()) parts.push(value);
  }
  if (obj.tags?.length) parts.push(obj.tags.join(' '));
  return parts.join(' ');
}

/**
 * Scores existing objects against one new user input and decides whether the
 * input should create a new object, merge into an existing one, or ask the
 * user first. Deterministic and dependency-free so it can be unit-tested and
 * also mirrored server-side.
 */
function cosine(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / Math.sqrt(na * nb);
}

export function routeCapture(
  input: RouteInput,
  objects: Array<ShiguangObject>,
  options?: { targets?: RouteTarget[] }
): CaptureRoute {
  const inputTokens = tokenizeForRoute(input.text);
  const specUrns = new Set(input.specUrns ?? []);
  const targets = options?.targets;
  const incomingTitleNorm = (input.incomingTitle ?? '').trim().toLowerCase();

  if (inputTokens.size === 0 && !input.embedding && !incomingTitleNorm) {
    return { decision: 'new', candidates: [] };
  }

  const candidates: RouteCandidate[] = [];
  for (const obj of objects) {
    if (obj.deleted_at || obj.purged_at) continue;
    const existingTitle = typeof obj.payload?.title === 'string' ? obj.payload.title.trim().toLowerCase() : '';
    const isSameSpec = specUrns.size === 0 || specUrns.has(obj.spec_urn);

    let score = 0;
    if (incomingTitleNorm && existingTitle && isSameSpec && (incomingTitleNorm === existingTitle || existingTitle.includes(incomingTitleNorm) || incomingTitleNorm.includes(existingTitle))) {
      score = 0.95;
    } else {
      const candidateTokens = tokenizeForRoute(objectRoutingText(obj));
      const inside = containment(inputTokens, candidateTokens);
      const overlap = jaccard(inputTokens, candidateTokens);
      const target = targets?.find((t) => t.object_id === obj.object_id);
      const semantic =
        input.embedding && target?.embedding ? cosine(input.embedding, target.embedding) : 0;
      if (inside === 0 && overlap === 0 && semantic <= 0) continue;
      const lexical = inside * 0.75 + overlap * 0.25;
      score = Math.max(lexical, semantic > 0 ? semantic * 0.95 : 0);
      const specBoost = specUrns.size === 0 || specUrns.has(obj.spec_urn) ? 0.12 : 0;
      score = score + (score > 0 ? specBoost : 0);
    }
    candidates.push({
      object_id: obj.object_id,
      spec_urn: obj.spec_urn,
      title: typeof obj.payload?.title === 'string' ? obj.payload.title : '',
      score: Number(score.toFixed(4)),
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  const top = candidates.slice(0, MAX_CANDIDATES);
  const best = top[0]?.score ?? 0;

  if (best >= APPEND_THRESHOLD) {
    return { decision: 'append', candidates: top };
  }
  if (best >= CONFIRM_THRESHOLD) {
    return { decision: 'confirm', candidates: top };
  }
  return { decision: 'new', candidates: top };
}
