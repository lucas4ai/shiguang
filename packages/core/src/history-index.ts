import type {
  ProcessingOutputRef,
  ProcessingRun,
  RawEntry,
  SearchDoc,
  SearchHistoryEntry,
  ShiguangObject,
} from './types';

/**
 * Incremental history maintenance (ADR-003 §3.4).
 *
 * The old `collectHistoryEntries` scanned ALL processing runs + ALL raw
 * entries on every `putObject` — O(K·N) for K writes. Instead the repository
 * keeps a `run_contributions` store mapping object_id -> raw_ids that ever
 * contributed to it via `processing_runs.outputs`, maintained incrementally
 * on each `putProcessingRun`, and point-reads raw entries by id. These pure
 * helpers hold the mapping/planning logic so the O(1)-per-write property is
 * unit-testable without a browser.
 */

/** Row shape of the `run_contributions` store (keyPath `object_id`). */
export interface RunContributionRow {
  object_id: string;
  raw_ids: string[];
}

/** One-pass rebuild of the object -> contributed raw_ids map (offline/self-heal only). */
export function buildRunContributionRows(runs: ProcessingRun[]): Map<string, Set<string>> {
  const rows = new Map<string, Set<string>>();
  for (const run of runs) {
    for (const output of run.outputs ?? []) {
      let set = rows.get(output.object_id);
      if (!set) {
        set = new Set<string>();
        rows.set(output.object_id, set);
      }
      set.add(run.raw_id);
    }
  }
  return rows;
}

/**
 * Incremental diff for one `putProcessingRun`: which object ids gain or lose
 * this run's raw_id contribution, compared with the previously stored run
 * (same run_id) if any. Only the touched objects are written back.
 */
export function diffRunOutputs(
  previousOutputs: ProcessingOutputRef[] | undefined,
  nextOutputs: ProcessingOutputRef[] | undefined
): { added: string[]; removed: string[] } {
  const previous = new Set((previousOutputs ?? []).map((o) => o.object_id));
  const next = new Set((nextOutputs ?? []).map((o) => o.object_id));
  return {
    added: Array.from(next).filter((id) => !previous.has(id)),
    removed: Array.from(previous).filter((id) => !next.has(id)),
  };
}

/**
 * Pure planner for ONE object's history entries. Inputs are strictly
 * point-sized — this object's contributed raw ids plus exactly those raw
 * rows — so a caller physically cannot regress into full-table scans
 * (ADR-003 §3.4).
 *
 * Semantics preserved from the original repository implementation:
 * - entries already recorded on the previous doc are kept verbatim;
 * - raws still attached via `obj.raw_entry_ids` are NOT history;
 * - duplicate texts are deduped;
 * - only verbatim user input text is kept, never AI-derived fields.
 */
export function planHistoryEntries(
  obj: ShiguangObject,
  previous: SearchDoc | null,
  contributedRawIds: Iterable<string>,
  rawsById: Map<string, RawEntry>
): SearchHistoryEntry[] {
  const existing: SearchHistoryEntry[] = (previous?.history_text ?? []).map((text) => ({
    raw_id: '',
    text,
    captured_at: '',
    replaced_at: '',
  }));

  const directIds = new Set(obj.raw_entry_ids ?? []);
  const seen = new Set(existing.map((entry) => entry.text));
  const added: SearchHistoryEntry[] = [];
  for (const rawId of contributedRawIds) {
    if (directIds.has(rawId)) continue;
    const raw = rawsById.get(rawId);
    const text = raw?.content_text?.trim();
    if (!raw || !text || seen.has(text)) continue;
    seen.add(text);
    added.push({
      raw_id: raw.raw_id,
      text,
      captured_at: raw.captured_at,
      replaced_at: obj.updated_at,
    });
  }

  return [...existing, ...added];
}
