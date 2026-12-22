import todoSpec from '../../spec/schemas/todo.v1.json';
import noteSpec from '../../spec/schemas/note.v1.json';
import mediaSpec from '../../spec/schemas/media.v1.json';
import ideaSpec from '../../spec/schemas/idea.v1.json';
import taskSpec from '../../spec/schemas/task.v1.json';
import clipSpec from '../../spec/schemas/clip.v1.json';
import type { SearchDoc, ShiguangObject, SpecDefinition } from './types';

const registry = new Map<string, SpecDefinition>();

export function registerSpec(spec: SpecDefinition): void {
  registry.set(spec.spec_urn, spec);
}

// Register built-in Shiguang v1 specs
registerSpec(todoSpec as SpecDefinition);
registerSpec(noteSpec as SpecDefinition);
registerSpec(mediaSpec as SpecDefinition);
registerSpec(ideaSpec as SpecDefinition);
registerSpec(taskSpec as SpecDefinition);
registerSpec(clipSpec as SpecDefinition);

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
          const v = (item as Record<string, unknown>)[nestedKey];
          return typeof v === 'string' ? v : '';
        }
        return '';
      })
      .filter(Boolean);
  }

  const value = payload[path];
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) {
    return value.filter((x): x is string => typeof x === 'string');
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return [String(value)];
  }
  return [];
}

/**
 * Projects any ShiguangObject into a unified SearchDoc driven solely by the
 * spec's `search_index` declaration. Unknown specs fall back to generic text extraction.
 */
export function buildSearchDoc(obj: ShiguangObject): SearchDoc {
  const spec = registry.get(obj.spec_urn);
  const payload = obj.payload ?? {};

  if (!spec) {
    const fallbackTitle =
      (typeof payload.title === 'string' && payload.title) ||
      (typeof payload.name === 'string' && payload.name) ||
      obj.spec_urn;
    const fallbackBody = JSON.stringify(payload);
    return {
      object_id: obj.object_id,
      spec_urn: obj.spec_urn,
      title: fallbackTitle,
      body: `${fallbackBody} ${(obj.tags ?? []).join(' ')}`.trim(),
      facets: { spec: obj.spec_urn },
      media_refs: Array.isArray(payload.media_refs)
        ? payload.media_refs.filter((r): r is string => typeof r === 'string')
        : [],
      tags: obj.tags ?? [],
      updated_at: obj.updated_at,
    };
  }

  const title = extractFieldStrings(payload, spec.search_index.title_field)[0] ?? '';
  const bodyParts: string[] = [];
  for (const field of spec.search_index.body_fields) {
    bodyParts.push(...extractFieldStrings(payload, field));
  }
  if (obj.tags?.length) {
    bodyParts.push(...obj.tags);
  }

  const facets: Record<string, string> = {};
  for (const f of spec.search_index.facet_fields) {
    const vals = extractFieldStrings(payload, f);
    if (vals[0]) facets[f] = vals[0];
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
  };
}
