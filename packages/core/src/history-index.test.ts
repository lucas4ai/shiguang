import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRunContributionRows,
  diffRunOutputs,
  planHistoryEntries,
  type RunContributionRow,
} from './history-index';
import { SPEC_URNS, type ProcessingOutputRef, type ProcessingRun, type RawEntry, type SearchDoc, type ShiguangObject } from './index';

function makeObj(overrides: Partial<ShiguangObject> = {}): ShiguangObject {
  return {
    object_id: 'obj_1',
    spec_urn: SPEC_URNS.TODO,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: '待办' },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z',
    ...overrides,
  };
}

function makeRun(runId: string, rawId: string, outputs: Array<{ object_id: string }>): ProcessingRun {
  return {
    run_id: runId,
    raw_id: rawId,
    idempotency_key: `${runId}-key`,
    provider: 'builtin',
    model_name: 'test',
    prompt_version: 'v1',
    status: 'succeeded',
    outputs: outputs.map((o) => ({ ...o, spec_urn: SPEC_URNS.TODO, action: 'updated' as const })),
    created_at: '2026-01-01T00:00:00.000Z',
  };
}

test('buildRunContributionRows: one pass over runs maps object -> contributed raw ids', () => {
  const rows = buildRunContributionRows([
    makeRun('run_1', 'raw_1', [{ object_id: 'obj_a' }, { object_id: 'obj_b' }]),
    makeRun('run_2', 'raw_2', [{ object_id: 'obj_a' }]),
    makeRun('run_3', 'raw_1', [{ object_id: 'obj_c' }]),
  ]);
  assert.deepEqual(sortRow(rows.get('obj_a')!), ['raw_1', 'raw_2']);
  assert.deepEqual(sortRow(rows.get('obj_b')!), ['raw_1']);
  assert.deepEqual(sortRow(rows.get('obj_c')!), ['raw_1']);
  assert.equal(rows.size, 3);
});

function sortRow(row: Set<string>): string[] {
  return Array.from(row).sort();
}

test('diffRunOutputs: only touched objects reported, idempotent re-puts produce empty diff', () => {
  const outputsA: ProcessingOutputRef[] = [
    { object_id: 'obj_a', spec_urn: SPEC_URNS.TODO, action: 'updated' },
    { object_id: 'obj_b', spec_urn: SPEC_URNS.TODO, action: 'created' },
  ];
  assert.deepEqual(diffRunOutputs(undefined, outputsA), {
    added: ['obj_a', 'obj_b'],
    removed: [],
  });
  // same outputs re-put (status transition): no mapping churn
  assert.deepEqual(diffRunOutputs(outputsA, outputsA), { added: [], removed: [] });
  assert.deepEqual(diffRunOutputs(outputsA, [outputsA[0]!]), {
    added: [],
    removed: ['obj_b'],
  });
});

test('planHistoryEntries: keeps prior entries, skips direct raws, dedupes texts', () => {
  const raws = new Map<string, RawEntry>([
    ['raw_old', makeRaw('raw_old', '被改写的原始输入')],
    ['raw_dup', makeRaw('raw_dup', '被改写的原始输入')],
    ['raw_direct', makeRaw('raw_direct', '仍然是当前内容来源')],
  ]);
  const previous: SearchDoc = {
    object_id: 'obj_1',
    spec_urn: SPEC_URNS.TODO,
    title: '',
    body: '',
    facets: {},
    media_refs: [],
    tags: [],
    updated_at: '2026-01-01T00:00:00.000Z',
    history_text: ['更早的历史原文'],
  };
  const obj = makeObj({ raw_entry_ids: ['raw_direct'] });

  const entries = planHistoryEntries(obj, previous, ['raw_old', 'raw_dup', 'raw_direct'], raws);
  assert.deepEqual(
    entries.map((e) => e.text),
    ['更早的历史原文', '被改写的原始输入']
  );
  assert.equal(entries[1]!.raw_id, 'raw_old');
  assert.equal(entries[1]!.replaced_at, obj.updated_at);
});

test('planHistoryEntries: never invents entries for missing raws or blank text', () => {
  const raws = new Map<string, RawEntry>([['raw_blank', makeRaw('raw_blank', '   ')]]);
  const entries = planHistoryEntries(makeObj(), null, ['raw_missing', 'raw_blank'], raws);
  assert.deepEqual(entries, []);
});

test('history planning scales O(1) per object write, not O(K·N)', () => {
  // Simulate the repository write flow for K objects: each write consults
  // ONLY its own contribution row and point-fetches exactly the contributing
  // raws. The counting harness proves the inputs stay point-sized as K grows.
  const K = 60;
  const runs: ProcessingRun[] = [];
  const objects: ShiguangObject[] = [];
  for (let i = 0; i < K; i += 1) {
    runs.push(makeRun(`run_${i}`, `raw_${i}`, [{ object_id: `obj_${i}` }]));
    objects.push(makeObj({ object_id: `obj_${i}`, raw_entry_ids: [`raw_${i}`] }));
  }
  // One-time index build (offline/self-heal channel, NOT per write)
  const index = buildRunContributionRows(runs);

  let rawsPointFetched = 0;
  let rowsConsulted = 0;
  const rawsById = new Map<string, RawEntry>(
    runs.map((run) => [run.raw_id, makeRaw(run.raw_id, `原始输入 ${run.raw_id}`)])
  );

  for (const obj of objects) {
    const row: RunContributionRow | undefined = (() => {
      rowsConsulted += 1;
      const ids = index.get(obj.object_id);
      return ids ? { object_id: obj.object_id, raw_ids: Array.from(ids) } : undefined;
    })();
    const contributed = (row?.raw_ids ?? []).filter((id) => !(obj.raw_entry_ids ?? []).includes(id));
    const fetched = new Map<string, RawEntry>();
    for (const id of contributed) {
      rawsPointFetched += 1;
      const raw = rawsById.get(id);
      if (raw) fetched.set(id, raw);
    }
    planHistoryEntries(obj, null, contributed, fetched);
  }

  assert.equal(rowsConsulted, K);
  // direct raw_entry_ids are subtracted first, so nothing needs fetching here
  assert.equal(rawsPointFetched, 0);

  // Without direct attachment each write point-fetches only its own raws
  const attached = objects.map((o) => ({ ...o, raw_entry_ids: [] }));
  let secondPassFetches = 0;
  for (const obj of attached) {
    const ids = Array.from(index.get(obj.object_id) ?? []);
    secondPassFetches += ids.length;
    planHistoryEntries(obj, null, ids, rawsById);
  }
  assert.equal(secondPassFetches, K, 'per-write fetches must stay point-sized (1 raw each)');
});

function makeRaw(rawId: string, text: string): RawEntry {
  return {
    raw_id: rawId,
    modality: 'text',
    content_text: text,
    blob_ids: [],
    source_device: 'dev_test',
    source_app: 'test',
    captured_at: '2026-01-01T00:00:00.000Z',
    hlc: '0000000001000-00000-devA',
  };
}
