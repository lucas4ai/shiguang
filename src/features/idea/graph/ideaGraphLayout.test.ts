import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fitPositions,
  layoutIterationsFor,
  seedClusterPositions,
  type GraphPositions,
} from './ideaGraphLayout';
import type { IdeaGraph, IdeaGraphNode } from './ideaGraph';

function fakeNode(id: string): IdeaGraphNode {
  return {
    id,
    obj: { object_id: id } as unknown as IdeaGraphNode['obj'],
    status: 'spark',
    theme: null,
    pinned: false,
    radius: 10,
  };
}

function fakeGraph(nodeIds: string[], clusters: Array<{ key: string; nodeIds: string[] }>): Pick<IdeaGraph, 'nodes' | 'clusters'> {
  return {
    nodes: nodeIds.map(fakeNode),
    clusters: clusters.map((cluster) => ({
      key: cluster.key,
      theme: cluster.key === '__ungrouped__' ? null : cluster.key,
      nodeIds: cluster.nodeIds,
    })),
  };
}

test('seedClusterPositions places every node inside the canvas and clusters in separate sectors', () => {
  const graph = fakeGraph(
    ['a', 'b', 'c', 'd', 'e', 'f'],
    [
      { key: 't1', nodeIds: ['a', 'b'] },
      { key: 't2', nodeIds: ['c', 'd'] },
      { key: 't3', nodeIds: ['e', 'f'] },
    ]
  );
  const positions = seedClusterPositions(graph, 960, 520);
  assert.equal(Object.keys(positions).length, 6);
  for (const point of Object.values(positions)) {
    assert.ok(point.x > 0 && point.x < 960, `x within canvas: ${point.x}`);
    assert.ok(point.y > 0 && point.y < 520, `y within canvas: ${point.y}`);
  }
  // 同簇两点的距离应小于跨簇两点距离（扇区聚类语义）
  const dist = (p: GraphPositions[string] | undefined, q: GraphPositions[string] | undefined) =>
    Math.hypot((p?.x ?? 0) - (q?.x ?? 0), (p?.y ?? 0) - (q?.y ?? 0));
  assert.ok(dist(positions.a, positions.b) < dist(positions.a, positions.c));
});

test('seedClusterPositions is deterministic across calls', () => {
  const graph = fakeGraph(['a', 'b'], [{ key: 't1', nodeIds: ['a', 'b'] }]);
  assert.deepEqual(seedClusterPositions(graph, 800, 400), seedClusterPositions(graph, 800, 400));
});

test('fitPositions scales and centers positions inside the padded viewport', () => {
  const raw: GraphPositions = {
    a: { x: 0, y: 0 },
    b: { x: 1000, y: -500 },
    c: { x: 500, y: 250 },
  };
  const fitted = fitPositions(raw, 800, 400, 80, 40);
  for (const point of Object.values(fitted)) {
    assert.ok(point.x >= 79.9 && point.x <= 720.1, `x=${point.x}`);
    assert.ok(point.y >= 39.9 && point.y <= 360.1, `y=${point.y}`);
  }
  // 相对布局保持：a/b 仍是 x 方向两端，c 居中
  assert.ok(fitted.a!.x < fitted.c!.x && fitted.c!.x < fitted.b!.x);
});

test('fitPositions handles degenerate input safely', () => {
  assert.deepEqual(fitPositions({}, 800, 400), {});
  const single = fitPositions({ a: { x: 5, y: 5 } }, 800, 400);
  assert.equal(Object.keys(single).length, 1);
  assert.ok(Number.isFinite(single.a!.x) && Number.isFinite(single.a!.y));
});

test('layoutIterationsFor shrinks iterations as the graph grows', () => {
  assert.ok(layoutIterationsFor(30) > layoutIterationsFor(120));
  assert.ok(layoutIterationsFor(120) > layoutIterationsFor(250));
  assert.ok(layoutIterationsFor(250) >= layoutIterationsFor(1000));
  assert.ok(layoutIterationsFor(1000) > 0);
});
