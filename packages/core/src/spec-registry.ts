import todoSpec from '../../spec/schemas/todo.v1.json';
import noteSpec from '../../spec/schemas/note.v1.json';
import mediaSpec from '../../spec/schemas/media.v1.json';
import ideaSpec from '../../spec/schemas/idea.v1.json';
import taskSpec from '../../spec/schemas/task.v1.json';
import clipSpec from '../../spec/schemas/clip.v1.json';
import billSpec from '../../spec/schemas/bill.v1.json';
import eventSpec from '../../spec/schemas/event.v1.json';
import contactSpec from '../../spec/schemas/contact.v1.json';
import type { SearchDoc, SearchHistoryEntry, ShiguangObject, SpecDefinition } from './types';

const registry = new Map<string, SpecDefinition>();

export function registerSpec(spec: SpecDefinition): void {
  registry.set(spec.spec_urn, spec);
}

/** Removes a runtime-registered spec (used when a user deletes a custom object definition). */
export function unregisterSpec(specUrn: string): void {
  registry.delete(specUrn);
}

// Register built-in Shiguang v1 specs
registerSpec(todoSpec as SpecDefinition);
registerSpec(noteSpec as SpecDefinition);
registerSpec(mediaSpec as SpecDefinition);
registerSpec(ideaSpec as SpecDefinition);
registerSpec(taskSpec as SpecDefinition);
registerSpec(clipSpec as SpecDefinition);
registerSpec(billSpec as SpecDefinition);
registerSpec(eventSpec as SpecDefinition);
registerSpec(contactSpec as SpecDefinition);

export function getSpec(specUrn: string): SpecDefinition | undefined {
  return registry.get(specUrn);
}

export function listSpecs(): SpecDefinition[] {
  return Array.from(registry.values());
}

export interface ValidationResult {
  valid: boolean;
  missingFields: string[];
  unknownSpec: boolean;
}

/**
 * Validates required fields declared by the spec while strictly preserving
 * unknown/future fields (Google Protobuf forward-compatibility rule).
 */
export function validateObjectPayload(specUrn: string, payload: Record<string, unknown>): ValidationResult {
  const spec = registry.get(specUrn);
  if (!spec) {
    // Unknown third-party or higher-version spec: accepted cleanly for read-only fallback
    return { valid: true, missingFields: [], unknownSpec: true };
  }
  const required = spec.payload_schema.required ?? [];
  const missingFields = required.filter((field) => {
    const val = payload[field];
    return val === undefined || val === null || val === '';
  });
  return {
    valid: missingFields.length === 0,
    missingFields,
    unknownSpec: false,
  };
}

/**
 * Result of cropping one AI-produced payload to its registered spec.
 */
export interface SpecPayloadCrop {
  /** Whitelisted payload (same value for whitelisted keys, unknown keys dropped). */
  payload: Record<string, unknown>;
  /** Payload keys that are not declared by the spec's `payload_schema.properties`. */
  dropped: string[];
  /**
   * D-4：true when the spec is NOT registered at crop time and the fallback
   * strategy fired (title kept, everything else dropped). The caller MUST
   * surface this as a correction / notice — the write is best-effort, never
   * silently presented as schema-conformant.
   */
  unregisteredFallback?: boolean;
}

/**
 * Crops an AI-produced payload against the registered spec's property whitelist.
 *
 * Why: models happily complete a payload with the *default* fields of another
 * object type (the QA run showed a custom 「书单」 object landing with
 * `status/priority/started_at/due_at/reminder_at/notes` injected from the todo
 * defaults). The client used to store whatever the model returned, because
 * `validateObjectPayload` only checks required fields and never removes extras.
 *
 * Rules:
 * - registered spec → keep only keys declared in `payload_schema.properties`;
 *   `additionalProperties` is **not** interpreted (declared properties stay the
 *   single source of truth, so the crop never invents a policy of its own);
 * - unknown spec (read-only fallback for third-party / higher-version URNs) →
 *   payload passes through untouched, exactly like `validateObjectPayload`;
 * - never mutates the input; returns a fresh object.
 */
export function cropPayloadToSpec(
  specUrn: string,
  payload: Record<string, unknown> | null | undefined
): SpecPayloadCrop {
  const source = payload ?? {};
  const spec = registry.get(specUrn);
  const properties = spec?.payload_schema?.properties;
  if (!spec || !properties) {
    // Unknown spec: forward-compatibility, no cropping.
    return { payload: { ...source }, dropped: [] };
  }
  const allowed = new Set(Object.keys(properties));
  const kept: Record<string, unknown> = {};
  const dropped: string[] = [];
  for (const [key, value] of Object.entries(source)) {
    if (allowed.has(key)) kept[key] = value;
    else dropped.push(key);
  }
  return { payload: kept, dropped };
}

/**
 * D-4 写入兑底裁剪（缺陷清单 §3 D-4，发布条件）——与 `cropPayloadToSpec` 的
 * 区别：**未注册 spec 不再原样放行**。
 *
 * 背景：`cropPayloadToSpec` 只在「已注册 spec」生效；AI 给自定义对象注入
 * todo 字段的输入可能发生在 `custom_specs` 注册完成之前（启动时序），字段
 * 就这样原样落库（A-custom-2 复发）。写入路径必须有一个统一调用点：
 *
 * - 已注册 spec → 同 `cropPayloadToSpec`（白名单裁剪）；
 * - 未注册 spec → 兑底策略：保留 `title`（存在且为字符串时）+ 其余字段
 *   全部丢弃 + 返回 `unregisteredFallback: true`，调用方必须记 correction
 *   （不静默）。
 *
 * 返回新对象，不修改入参。
 */
export function cropPayloadForWrite(
  specUrn: string,
  payload: Record<string, unknown> | null | undefined
): SpecPayloadCrop {
  const source = payload ?? {};
  const spec = registry.get(specUrn);
  if (spec?.payload_schema?.properties) {
    const cropped = cropPayloadToSpec(specUrn, source);
    return cropped;
  }
  // 未注册 spec（启动时序 / 已删配方 / 第三方 URN）：保 title、丢其余、记 correction。
  const kept: Record<string, unknown> = {};
  const dropped: string[] = [];
  const title = source.title;
  if (typeof title === 'string' && title.trim()) kept.title = title;
  for (const key of Object.keys(source)) {
    // 无效 title（缺失 / 非字符串 / 空白）同样算被丢弃，而不是悄悄消失。
    if (key === 'title' && typeof title === 'string' && title.trim()) continue;
    dropped.push(key);
  }
  return { payload: kept, dropped, unregisteredFallback: true };
}

function flattenText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(flattenText).filter(Boolean).join(' ');
  if (typeof value === 'object') {
    return Object.values(value as Record<string, unknown>)
      .map(flattenText)
      .filter(Boolean)
      .join(' ');
  }
  return '';
}

function extractFieldStrings(payload: Record<string, unknown>, path: string): string[] {
  // Support array projection syntax like "subtasks[].text" or "artifacts[].name"
  const arrayMatch = /^([^[]+)\[\]\.(.+)$/.exec(path);
  if (arrayMatch) {
    const [, arrKey, nestedKey] = arrayMatch;
    const arr = payload[arrKey];
    if (!Array.isArray(arr)) return [];
    return arr
      .map((item) => {
        if (item && typeof item === 'object') {
          return flattenText((item as Record<string, unknown>)[nestedKey]);
        }
        return '';
      })
      .filter(Boolean);
  }

  const value = payload[path];
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) {
    return value.map(flattenText).filter(Boolean);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return [String(value)];
  }
  if (value && typeof value === 'object') {
    // e.g. media.extracted_meta — flattened to searchable plain text
    const flat = flattenText(value);
    return flat ? [flat] : [];
  }
  return [];
}

/**
 * Projects any ShiguangObject into a unified SearchDoc driven solely by the
 * spec's `search_index` declaration. Unknown specs fall back to generic text extraction.
 *
 * `options.history` carries verbatim past user inputs (never AI-derived fields).
 * They are stored on the doc but ignored by a default search pass; see
 * `searchDocMatches` for how they are matched on demand.
 */
export function buildSearchDoc(
  obj: ShiguangObject,
  options?: { history?: SearchHistoryEntry[] }
): SearchDoc {
  const spec = registry.get(obj.spec_urn);
  const payload = obj.payload ?? {};
  const history = (options?.history ?? [])
    .map((entry) => entry.text?.trim())
    .filter((text): text is string => Boolean(text));
  const historyField = history.length > 0 ? { history_text: history } : {};
  const envelopeFields: Record<string, string> = {
    tags: (obj.tags ?? []).join(' '),
    spec: obj.spec_urn,
    ...(history.length > 0 ? { history: history.join(' ') } : {}),
  };

  if (!spec) {
    const fallbackTitle =
      (typeof payload.title === 'string' && payload.title) ||
      (typeof payload.name === 'string' && payload.name) ||
      obj.spec_urn;
    const fallbackBody = JSON.stringify(payload);
    const fallbackBodyText = `${fallbackBody} ${(obj.tags ?? []).join(' ')}`.trim();
    return {
      object_id: obj.object_id,
      spec_urn: obj.spec_urn,
      title: fallbackTitle,
      body: fallbackBodyText,
      facets: { spec: obj.spec_urn },
      media_refs: Array.isArray(payload.media_refs)
        ? payload.media_refs.filter((r): r is string => typeof r === 'string')
        : [],
      tags: obj.tags ?? [],
      updated_at: obj.updated_at,
      fields: { title: fallbackTitle, body: fallbackBodyText, ...envelopeFields },
      ...historyField,
    };
  }

  const title = extractFieldStrings(payload, spec.search_index.title_field)[0] ?? '';
  const bodyParts: string[] = [];
  // Per-field text map drives per-object field weighting in the inverted index;
  // schema search_index stays the single source of truth for which fields exist.
  const fields: Record<string, string> = {
    [spec.search_index.title_field]: title,
  };
  for (const field of spec.search_index.body_fields) {
    const text = extractFieldStrings(payload, field).join(' ');
    if (text) {
      bodyParts.push(text);
      fields[field] = text;
    }
  }
  if (obj.tags?.length) {
    bodyParts.push(...obj.tags);
  }

  const facets: Record<string, string> = {};
  for (const f of spec.search_index.facet_fields) {
    const vals = extractFieldStrings(payload, f);
    if (vals[0]) {
      facets[f] = vals[0];
      if (!fields[f]) fields[f] = vals.join(' ');
    }
  }

  const mediaRefs = spec.search_index.media_refs_field
    ? extractFieldStrings(payload, spec.search_index.media_refs_field)
    : [];

  return {
    object_id: obj.object_id,
    spec_urn: obj.spec_urn,
    title,
    body: bodyParts.join(' \n'),
    facets,
    media_refs: mediaRefs,
    tags: obj.tags ?? [],
    updated_at: obj.updated_at,
    fields: { ...fields, ...envelopeFields },
    ...historyField,
  };
}

export interface SearchMatchOptions {
  /** Default false: history texts never contribute to a normal search hit. */
  includeHistory?: boolean;
}

/**
 * Matches one SearchDoc against a term. Default excludes `history_text` so a
 * search always reflects the latest content; pass `includeHistory` to also
 * look inside verbatim past raw inputs (never AI-derived structured fields).
 */
export function searchDocMatches(
  doc: SearchDoc,
  term: string,
  options?: SearchMatchOptions
): boolean {
  const normalized = term.trim().toLowerCase();
  if (!normalized) return true;
  const terms = normalized.split(/\s+/).filter(Boolean);
  const haystack = [
    doc.title,
    doc.body,
    doc.spec_urn,
    doc.tags.join(' '),
    Object.values(doc.facets).join(' '),
    options?.includeHistory ? (doc.history_text ?? []).join(' ') : '',
  ]
    .join(' ')
    .toLowerCase();
  return terms.every((t) => haystack.includes(t));
}
