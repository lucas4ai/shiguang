import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ObjectRelation, type ShiguangObject } from '@shiguang/core';
import {
  buildIdeaGraph,
  buildThemeClusters,
  edgeDash,
  filterIdeaGraph,
} from './ideaGraph';

function makeIdea(id: string, payload: Record<string, unknown> = {}): ShiguangObject {
  const created = '2026-01-01T00:00:00.000Z';
  return {
    object_id: id,
    spec_urn: SPEC_URNS.IDEA,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: created,
    updated_at: created,
  };
}

function makeDeletedIdea(id: string, payload: Record<string, unknown> = {}): ShiguangObject {
  return {
    ...makeIdea(id, payload),
    deleted_at: '2026-01-02T00:00:00.000Z',
  };
}

function makeNote(id: string): ShiguangObject {
  return { ...makeIdea(id), object_id: id, spec_urn: SPEC_URNS.NOTE };
}

function relation(src: string, dst: string, kind: ObjectRelation['kind']): ObjectRelation {
  return {
    src_id: src,
    dst_id: dst,
    kind,
    actor_kind: 'human',
    created_at: '2026-01-02T00:00:00.000Z',
  };
}

const A = 'idea_a';
const B = 'idea_b';
const C = 'idea_c';

const ideas: ShiguangObject[] = [
  makeIdea(A, { status: 'spark', theme: '城市' }),
  makeIdea(B, { status: 'growing', theme: '城市' }),
  makeIdea(C, { status: 'ready' }),
];

test('buildIdeaGraph filters edges to both endpoints inside the node set', () => {
  const graph = buildIdeaGraph(ideas, [
    relation(B, A, 'derived_from'),
    relation(A, 'idea_missing', 'references'),
    relation('idea_missing', C, 'related_to'),
    relation(A, 'obj_note_1', 'references'),
  ]);
  assert.deepEqual(
    graph.edges.map((edge) => [edge.source, edge.target, edge.kind]),
    [[A, B, 'derived_from']]
  );
  assert.equal(graph.nodes.length, 3);
});

test('buildIdeaGraph normalizes direction and keeps non-directional edges as-is', () => {
  const graph = buildIdeaGraph(ideas, [
    relation(B, A, 'derived_from'),
    relation(B, C, 'merged_into'),
    relation(B, C, 'references'),
    relation(B, C, 'related_to'),
  ]);
  const derived = graph.edges.find((edge) => edge.kind === 'derived_from');
  const merged = graph.edges.find((edge) => edge.kind === 'merged_into');
  const reference = graph.edges.find((edge) => edge.kind === 'references');
  const related = graph.edges.find((edge) => edge.kind === 'related_to');
  assert.ok(derived && merged && reference && related);
  // derived_from 存储 src=子 / dst=父 → 渲染为 父→子。
  assert.deepEqual([derived.source, derived.target], [A, B]);
  // merged_into 存储已是 被合并→目标（buildMergedIntoRelation），保持原向。
  assert.deepEqual([merged.source, merged.target], [B, C]);
  assert.deepEqual([reference.source, reference.target], [B, C]);
  assert.deepEqual([related.source, related.target], [B, C]);
  assert.equal(derived.directional, true);
  assert.equal(merged.directional, true);
  assert.equal(reference.directional, false);
  assert.equal(related.directional, false);
  assert.equal(edgeDash('derived_from'), 'none');
  assert.equal(edgeDash('merged_into'), 'none');
  assert.equal(edgeDash('references'), 'short');
  assert.equal(edgeDash('related_to'), 'long');
});

test('buildIdeaGraph keeps multiple relation kinds between the same pair', () => {
  const graph = buildIdeaGraph(ideas, [
    relation(B, A, 'derived_from'),
    relation(A, B, 'related_to'),
    relation(A, B, 'references'),
  ]);
  assert.deepEqual(
    graph.edges.map((edge) => [edge.source, edge.target, edge.kind, edge.dash, edge.colorKey]),
    [
      [A, B, 'derived_from', 'none', 'derived_from'],
      [A, B, 'related_to', 'long', 'related_to'],
      [A, B, 'references', 'short', 'references'],
    ]
  );
  assert.equal(new Set(graph.edges.map((edge) => edge.id)).size, 3);
});

test('buildIdeaGraph keeps opposite-direction edges for bidirectional relations', () => {
  const graph = buildIdeaGraph(ideas, [
    relation(A, B, 'related_to'),
    relation(B, A, 'related_to'),
  ]);
  assert.deepEqual(
    graph.edges.map((edge) => [edge.source, edge.target, edge.kind]),
    [
      [A, B, 'related_to'],
      [B, A, 'related_to'],
    ]
  );
});

test('buildIdeaGraph keeps isolated idea nodes and drops self loops', () => {
  const graph = buildIdeaGraph([...ideas, makeIdea('idea_isolated', { status: 'growing', theme: '独行' })], [
    relation(A, A, 'related_to'),
  ]);
  assert.equal(graph.nodes.length, 4);
  assert.equal(graph.edges.length, 0);
  const isolated = graph.nodes.find((node) => node.id === 'idea_isolated');
  assert.ok(isolated);
  assert.equal(isolated.theme, '独行');
  assert.equal(isolated.status, 'growing');
  assert.deepEqual(
    graph.clusters.find((cluster) => cluster.key === '独行')?.nodeIds,
    ['idea_isolated']
  );
});

test('buildIdeaGraph excludes deleted ideas and edges touching them', () => {
  const deleted = makeDeletedIdea('idea_deleted', { status: 'ready', theme: '城市' });
  const graph = buildIdeaGraph(
    [...ideas, deleted],
    [
      relation(A, 'idea_deleted', 'references'),
      relation('idea_deleted', B, 'derived_from'),
      relation(A, B, 'related_to'),
    ]
  );
  assert.deepEqual(graph.nodes.map((node) => node.id), [A, B, C]);
  assert.deepEqual(
    graph.edges.map((edge) => [edge.source, edge.target, edge.kind]),
    [[A, B, 'related_to']]
  );
});

test('buildIdeaGraph ignores non-idea objects as edge endpoints', () => {
  const note = makeNote('note_1');
  const graph = buildIdeaGraph(
    [...ideas, note],
    [
      relation(note.object_id, C, 'references'),
      relation(B, note.object_id, 'related_to'),
      relation(A, B, 'related_to'),
    ]
  );
  assert.equal(graph.nodes.length, 3);
  assert.deepEqual(
    graph.edges.map((edge) => [edge.source, edge.target]),
    [[A, B]]
  );
});

test('buildIdeaGraph clusters by theme and keeps ungrouped last', () => {
  const graph = buildIdeaGraph(ideas, []);
  assert.deepEqual(graph.clusters, [
    { key: '城市', theme: '城市', nodeIds: [A, B] },
    { key: '__ungrouped__', theme: null, nodeIds: [C] },
  ]);
  const clusters = buildThemeClusters(graph.nodes);
  assert.deepEqual(clusters[0].nodeIds, [A, B]);
});

test('buildIdeaGraph clusters across statuses inside the same theme', () => {
  const mixed: ShiguangObject[] = [
    makeIdea('m1', { status: 'spark', theme: '产品' }),
    makeIdea('m2', { status: 'growing', theme: '产品' }),
    makeIdea('m3', { status: 'ready', theme: '产品' }),
    makeIdea('m4', { status: 'archived', theme: '产品' }),
    makeIdea('n1', { status: 'growing', theme: '城市' }),
    makeIdea('n2', { status: 'spark', theme: '城市' }),
  ];
  const graph = buildIdeaGraph(mixed, [relation('m2', 'm1', 'derived_from')]);
  assert.deepEqual(
    graph.nodes.map((node) => node.status),
    ['spark', 'growing', 'ready', 'archived', 'growing', 'spark']
  );
  assert.deepEqual(
    Object.fromEntries(graph.clusters.map((cluster) => [cluster.key, cluster.nodeIds])),
    {
      产品: ['m1', 'm2', 'm3', 'm4'],
      城市: ['n1', 'n2'],
    }
  );
});

test('filterIdeaGraph keeps only matching nodes and their internal edges', () => {
  const full = buildIdeaGraph(ideas, [
    relation(A, B, 'derived_from'),
    relation(B, C, 'references'),
  ]);
  const growing = filterIdeaGraph(full, 'growing');
  assert.deepEqual(growing.nodes.map((node) => node.id), [B]);
  assert.deepEqual(growing.edges, []);
  const growingCluster = growing.clusters[0];
  assert.ok(growingCluster);
  assert.deepEqual(growingCluster.nodeIds, [B]);
  const ready = filterIdeaGraph(full, 'ready');
  assert.deepEqual(ready.nodes.map((node) => node.id), [C]);
  assert.deepEqual(ready.edges, []);
});

test('buildIdeaGraph returns empty structures for empty inputs', () => {
  const graph = buildIdeaGraph([], []);
  assert.deepEqual(graph, { nodes: [], edges: [], clusters: [] });
  const filtered = buildIdeaGraph([], [], { status: 'spark' });
  assert.deepEqual(filtered, { nodes: [], edges: [], clusters: [] });
});

test('buildIdeaGraph drops non-idea relations and deduplicates identical triples', () => {
  const graph = buildIdeaGraph(ideas, [
    relation(A, B, 'attendee'),
    relation(A, B, 'subtask_of'),
    relation(A, B, 'related_to'),
    relation(A, B, 'related_to'),
  ]);
  assert.equal(graph.edges.length, 1);
  assert.equal(graph.edges[0]?.kind, 'related_to');
});