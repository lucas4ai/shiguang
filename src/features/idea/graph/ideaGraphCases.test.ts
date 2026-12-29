import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIdeaGraph } from './ideaGraph';
import {
  IDEA_GRAPH_CASE_OBJECTS,
  IDEA_GRAPH_CASE_PREFIX,
  IDEA_GRAPH_CASE_RELATIONS,
  IDEA_GRAPH_CASE_SEED,
  IDEA_GRAPH_CASE_TAG,
} from './ideaGraphCases';

test('case seed uses reserved prefix, unique ids and deterministic payloads', () => {
  assert.equal(IDEA_GRAPH_CASE_SEED.objects.length, 8);
  assert.equal(IDEA_GRAPH_CASE_SEED.relations.length, 8);
  const ids = IDEA_GRAPH_CASE_OBJECTS.map((obj) => obj.object_id);
  assert.equal(new Set(ids).size, ids.length);
  for (const obj of IDEA_GRAPH_CASE_OBJECTS) {
    assert.ok(obj.object_id.startsWith(IDEA_GRAPH_CASE_PREFIX));
    assert.equal(obj.spec_urn, 'urn:shiguang:object:idea:1');
    assert.ok(obj.tags.includes(IDEA_GRAPH_CASE_TAG));
    assert.equal(typeof obj.payload.title, 'string');
    assert.ok(String(obj.payload.title).length > 0);
    assert.equal(typeof obj.payload.content, 'string');
    assert.ok(String(obj.payload.content).length > 0);
  }
  // 固定版本与时间戳 → 重复执行 seed 收敛到同一状态（幂等）。
  assert.equal(IDEA_GRAPH_CASE_SEED.objects, IDEA_GRAPH_CASE_OBJECTS);
  assert.equal(IDEA_GRAPH_CASE_SEED.relations, IDEA_GRAPH_CASE_RELATIONS);
  for (const obj of IDEA_GRAPH_CASE_OBJECTS) {
    assert.match(obj.version_hlc, /^\d{13}-\d{5}-ideaCase$/);
    assert.equal(obj.created_at, '2026-12-28T08:00:00.000Z');
    assert.equal(obj.updated_at, '2026-12-28T09:00:00.000Z');
  }
});

test('case seed covers all four idea statuses, themes and relation kinds', () => {
  const statuses = new Set(IDEA_GRAPH_CASE_OBJECTS.map((obj) => obj.payload.status));
  assert.deepEqual([...statuses].sort(), ['archived', 'growing', 'ready', 'spark']);
  const themes = new Set(IDEA_GRAPH_CASE_OBJECTS.map((obj) => obj.payload.theme));
  assert.equal(themes.size, 4);
  const kinds = new Set(IDEA_GRAPH_CASE_RELATIONS.map((rel) => rel.kind));
  assert.deepEqual([...kinds].sort(), ['derived_from', 'merged_into', 'references', 'related_to']);
  const ids = new Set(IDEA_GRAPH_CASE_OBJECTS.map((obj) => obj.object_id));
  for (const rel of IDEA_GRAPH_CASE_RELATIONS) {
    assert.ok(ids.has(rel.src_id), `missing src ${rel.src_id}`);
    assert.ok(ids.has(rel.dst_id), `missing dst ${rel.dst_id}`);
    assert.notEqual(rel.src_id, rel.dst_id);
  }
});

test('case seed builds a connected graph with evolution chains and clusters', () => {
  const graph = buildIdeaGraph(IDEA_GRAPH_CASE_SEED.objects, IDEA_GRAPH_CASE_SEED.relations);
  assert.equal(graph.nodes.length, 8);
  assert.equal(graph.edges.length, 8);
  assert.deepEqual(
    Object.fromEntries(graph.clusters.map((cluster) => [cluster.key, cluster.nodeIds.length])),
    { 工具: 1, 灵感中枢: 3, 本地优先: 2, 输入体验: 2 }
  );
  const edges = graph.edges.map((edge) => [edge.source, edge.target, edge.kind]);
  // 火花 01 → 孵化中 02 → 可立项 03（derived_from 渲染为父→子）。
  assert.ok(edges.some(([s, t, k]) => s === 'idea_case_01' && t === 'idea_case_02' && k === 'derived_from'));
  assert.ok(edges.some(([s, t, k]) => s === 'idea_case_02' && t === 'idea_case_03' && k === 'derived_from'));
  // 可立项 06 → 孵化中 07。
  assert.ok(edges.some(([s, t, k]) => s === 'idea_case_06' && t === 'idea_case_07' && k === 'derived_from'));
  // 归档 08 合并进 03：被合并 → 目标。
  assert.ok(edges.some(([s, t, k]) => s === 'idea_case_08' && t === 'idea_case_03' && k === 'merged_into'));
  // references / related_to 关系。
  assert.ok(edges.some(([s, t, k]) => s === 'idea_case_05' && t === 'idea_case_04' && k === 'references'));
  assert.ok(edges.some(([s, t, k]) => s === 'idea_case_03' && t === 'idea_case_06' && k === 'references'));
  assert.ok(edges.some(([s, t, k]) => s === 'idea_case_04' && t === 'idea_case_01' && k === 'related_to'));
  assert.ok(edges.some(([s, t, k]) => s === 'idea_case_07' && t === 'idea_case_02' && k === 'related_to'));

  const pinned = graph.nodes.find((node) => node.id === 'idea_case_03');
  assert.ok(pinned);
  assert.equal(pinned.pinned, true);
  assert.equal(pinned.status, 'ready');
  const archived = graph.nodes.find((node) => node.id === 'idea_case_08');
  assert.ok(archived);
  assert.equal(archived.status, 'archived');
});

test('case seed without archived nodes keeps three connected theme clusters', () => {
  const live = IDEA_GRAPH_CASE_SEED.objects.filter((obj) => obj.payload.status !== 'archived');
  const graph = buildIdeaGraph(live, IDEA_GRAPH_CASE_SEED.relations);
  assert.equal(graph.nodes.length, 7);
  assert.equal(graph.edges.length, 7);
  assert.equal(graph.clusters.filter((cluster) => cluster.theme !== null).length, 3);
});