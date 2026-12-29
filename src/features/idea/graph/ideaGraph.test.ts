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
  assert.deepEqual([derived.source, derived.target], [A, B]);
  assert.deepEqual([merged.source, merged.target], [C, B]);
  assert.deepEqual([reference.source, reference.target], [B, C]);
  assert.deepEqual([related.source, related.target], [B, C]);
  assert.equal(edgeDash('derived_from'), 'none');
  assert.equal(edgeDash('merged_into'), 'none');
  assert.equal(edgeDash('references'), 'short');
  assert.equal(edgeDash('related_to'), 'long');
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

