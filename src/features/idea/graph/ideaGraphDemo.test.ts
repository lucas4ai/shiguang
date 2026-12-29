import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIdeaGraph } from './ideaGraph';
import {
  IDEA_GRAPH_DEMO_OBJECTS,
  IDEA_GRAPH_DEMO_PREFIX,
  IDEA_GRAPH_DEMO_RELATIONS,
  IDEA_GRAPH_DEMO_SEED,
  isIdeaGraphDemoId,
} from './ideaGraphDemo';

/** 演示数据自检：不依赖具体文案，只约束结构、内容质感与图谱可读性。 */
test('demo v2 uses reserved prefix, unique ids and deterministic payloads', () => {
  assert.equal(IDEA_GRAPH_DEMO_OBJECTS.length, 28);
  assert.equal(IDEA_GRAPH_DEMO_RELATIONS.length, 41);
  assert.equal(IDEA_GRAPH_DEMO_SEED.objects, IDEA_GRAPH_DEMO_OBJECTS);
  assert.equal(IDEA_GRAPH_DEMO_SEED.relations, IDEA_GRAPH_DEMO_RELATIONS);
  const ids = IDEA_GRAPH_DEMO_OBJECTS.map((obj) => obj.object_id);
  assert.equal(new Set(ids).size, ids.length);
  for (const obj of IDEA_GRAPH_DEMO_OBJECTS) {
    assert.ok(obj.object_id.startsWith(IDEA_GRAPH_DEMO_PREFIX));
    assert.ok(isIdeaGraphDemoId(obj.object_id));
    assert.equal(obj.spec_urn, 'urn:shiguang:object:idea:1');
    assert.match(obj.version_hlc, /^\d{13}-\d{5}-ideaDemo$/);
    assert.equal(obj.created_at, '2026-12-29T02:00:00.000Z');
    assert.equal(obj.updated_at, '2026-12-29T02:30:00.000Z');
  }
  // v1 遗留前缀仍纳入清理范围，但新数据不再使用它。
  assert.ok(isIdeaGraphDemoId('idea_case_01'));
  assert.ok(!isIdeaGraphDemoId('obj_idea_01'));
  assert.ok(!isIdeaGraphDemoId('obj_my80lrjs_804139e7'));
});

test('demo v2 content reads like real ideas, not meta narration', () => {
  const forbidden = ['图谱', '测试', '视图', '用例', '演示数据', '演示', 'demo'];
  for (const obj of IDEA_GRAPH_DEMO_OBJECTS) {
    const title = String(obj.payload.title ?? '');
    const content = String(obj.payload.content ?? '');
    const trigger = String(obj.payload.trigger_context ?? '');
    const question = String(obj.payload.next_question ?? '');
    assert.ok(title.length >= 6, `title too short: ${obj.object_id}`);
    assert.ok(content.length >= 45, `content too short: ${obj.object_id}`);
    assert.ok(trigger.length >= 8, `trigger too short: ${obj.object_id}`);
    assert.ok(obj.tags.length >= 2, `tags too few: ${obj.object_id}`);
    for (const word of forbidden) {
      for (const field of [title, content, trigger, question]) {
        assert.ok(!field.includes(word), `${obj.object_id} mentions "${word}"`);
      }
    }
  }
});

test('demo v2 spreads statuses and themes like a real backlog', () => {
  const counts: Record<string, number> = {};
  const themes: Record<string, number> = {};
  for (const obj of IDEA_GRAPH_DEMO_OBJECTS) {
    const status = String(obj.payload.status);
    counts[status] = (counts[status] ?? 0) + 1;
    const theme = String(obj.payload.theme);
    themes[theme] = (themes[theme] ?? 0) + 1;
    const score = obj.payload.maturity_score;
    assert.equal(typeof score, 'number');
    assert.ok(Number(score) >= 0 && Number(score) <= 100);
    if (status === 'ready') assert.ok(Number(score) >= 70);
    if (status === 'spark') assert.ok(Number(score) <= 45);
  }
  assert.equal(counts.spark, 14);
  assert.equal(counts.growing, 9);
  assert.equal(counts.ready, 3);
  assert.equal(counts.archived, 2);
  assert.ok((counts.spark ?? 0) > (counts.growing ?? 0));
  assert.ok((counts.growing ?? 0) > (counts.ready ?? 0));
  assert.equal(Object.keys(themes).length, 5);
  for (const [theme, count] of Object.entries(themes)) {
    assert.ok(count >= 5 && count <= 7, `${theme} cluster size ${count}`);
  }
  const pinned = IDEA_GRAPH_DEMO_OBJECTS.filter((obj) => Boolean(obj.payload.pinned_at));
  assert.ok(pinned.length >= 1);
  const withQuestion = IDEA_GRAPH_DEMO_OBJECTS.filter(
    (obj) => typeof obj.payload.next_question === 'string' && obj.payload.next_question.length > 0
  );
  assert.ok(withQuestion.length >= 10 && withQuestion.length < IDEA_GRAPH_DEMO_OBJECTS.length);
});

test('demo v2 relations are dense, typed and bridged across clusters', () => {
  const themeById = new Map(
    IDEA_GRAPH_DEMO_OBJECTS.map((obj) => [obj.object_id, String(obj.payload.theme)])
  );
  const ids = new Set(IDEA_GRAPH_DEMO_OBJECTS.map((obj) => obj.object_id));
  const degrees = new Map<string, number>();
  const kinds = new Set<string>();
  const keys = new Set<string>();
  let crossCluster = 0;
  for (const rel of IDEA_GRAPH_DEMO_RELATIONS) {
    assert.ok(ids.has(rel.src_id), `missing src ${rel.src_id}`);
    assert.ok(ids.has(rel.dst_id), `missing dst ${rel.dst_id}`);
    assert.notEqual(rel.src_id, rel.dst_id);
    const key = `${rel.src_id}::${rel.dst_id}::${rel.kind}`;
    assert.ok(!keys.has(key), `duplicate relation ${key}`);
    keys.add(key);
    kinds.add(rel.kind);
    degrees.set(rel.src_id, (degrees.get(rel.src_id) ?? 0) + 1);
    degrees.set(rel.dst_id, (degrees.get(rel.dst_id) ?? 0) + 1);
    if (themeById.get(rel.src_id) !== themeById.get(rel.dst_id)) crossCluster += 1;
  }
  assert.deepEqual([...kinds].sort(), ['derived_from', 'merged_into', 'references', 'related_to']);
  for (const id of ids) {
    const degree = degrees.get(id) ?? 0;
    assert.ok(degree >= 1, `${id} is isolated`);
    assert.ok(degree <= 6, `${id} degree ${degree} too high`);
  }
  const hubs = [...degrees.values()].filter((degree) => degree >= 4);
  assert.ok(hubs.length >= 3, 'expected several hub nodes');
  assert.ok(crossCluster >= 3, 'expected cross-cluster bridges');
});

test('demo v2 builds a readable multi-cluster graph', () => {
  const graph = buildIdeaGraph(IDEA_GRAPH_DEMO_SEED.objects, IDEA_GRAPH_DEMO_SEED.relations);
  assert.equal(graph.nodes.length, 28);
  assert.equal(graph.edges.length, 41);
  assert.equal(graph.clusters.length, 5);
  assert.ok(graph.clusters.every((cluster) => cluster.theme !== null));
  // 每条演示节点都至少有一条渲染边（节点均为 idea，端点均存在）。
  const connected = new Set<string>();
  for (const edge of graph.edges) {
    connected.add(edge.source);
    connected.add(edge.target);
  }
  assert.equal(connected.size, 28);
  // 四种边型都在图模型中落地。
  assert.deepEqual([...new Set(graph.edges.map((edge) => edge.kind))].sort(), [
    'derived_from',
    'merged_into',
    'references',
    'related_to',
  ]);
  // 演进链方向：父 → 子（derived_from 渲染翻转）。
  assert.ok(
    graph.edges.some(
      (edge) =>
        edge.source === 'idea_demo_01' &&
        edge.target === 'idea_demo_02' &&
        edge.kind === 'derived_from'
    )
  );
  // 合并方向：被合并 → 目标。
  assert.ok(
    graph.edges.some(
      (edge) =>
        edge.source === 'idea_demo_06' &&
        edge.target === 'idea_demo_01' &&
        edge.kind === 'merged_into'
    )
  );
  const pinned = graph.nodes.find((node) => node.id === 'idea_demo_01');
  assert.ok(pinned);
  assert.equal(pinned.pinned, true);
  assert.equal(pinned.status, 'ready');

  // 默认折叠归档时仍是 5 簇且边足够密。
  const live = IDEA_GRAPH_DEMO_SEED.objects.filter((obj) => obj.payload.status !== 'archived');
  const liveGraph = buildIdeaGraph(live, IDEA_GRAPH_DEMO_SEED.relations);
  assert.equal(liveGraph.nodes.length, 26);
  assert.equal(liveGraph.edges.length, 39);
  assert.equal(liveGraph.clusters.length, 5);
});