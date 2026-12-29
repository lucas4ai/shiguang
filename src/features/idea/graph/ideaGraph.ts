/**
 * 灵感知识图谱纯函数建模（docs/design/idea-graph-view.md 实现方案）。
 *
 * buildIdeaGraph(objects, relations)：节点 = idea（含 theme / status / pinned），
 * 边 = 两端都在当前节点集合内的 relations，按 kind 归一方向（父->子 /
 * 被合并->目标，其余保持 src->dst）。支持 status 过滤与 theme 聚类分组。
 * 零 React / 零新依赖，供容器与单测共用。
 */
import type { IdeaMaturity, ObjectRelation, RelationKind, ShiguangObject } from '@shiguang/core';
import { normalizeIdeaMaturity } from '@shiguang/core';
import { nodeEmphasis } from './ideaGraphColor';

export type IdeaGraphEdgeKind = Exclude<RelationKind, 'attendee' | 'subtask_of'>;

export interface IdeaGraphNode {
  id: string;
  obj: ShiguangObject;
  status: IdeaMaturity;
  theme: string | null;
  pinned: boolean;
  radius: number;
}

export interface IdeaGraphEdge {
  id: string;
  source: string;
  target: string;
  kind: IdeaGraphEdgeKind;
  /** D3 语义：派生（父->子）与合并（被合并->目标）方向性。 */
  directional: boolean;
  /** 边线型键：方向性边实线带箭头，references 短虚线，related_to 长虚线。 */
  dash: 'none' | 'short' | 'long';
  colorKey: IdeaGraphEdgeKind;
}

export interface IdeaGraphCluster {
  key: string;
  /** null = 未标注主题；着色层回退状态色。 */
  theme: string | null;
  nodeIds: string[];
}

export interface IdeaGraph {
  nodes: IdeaGraphNode[];
  edges: IdeaGraphEdge[];
  clusters: IdeaGraphCluster[];
}

const DIRECTIONAL_KINDS: ReadonlySet<IdeaGraphEdgeKind> = new Set(['derived_from', 'merged_into']);

/** kind -> 线型键（D3：不同 kind 不同线型/颜色，方向性边实线 + 箭头）。 */
export function edgeDash(kind: IdeaGraphEdgeKind): 'none' | 'short' | 'long' {
  if (kind === 'related_to') return 'long';
  if (kind === 'references') return 'short';
  return 'none';
}

function buildGraph(
  objects: readonly ShiguangObject[],
  relations: readonly ObjectRelation[]
): IdeaGraph {
  const liveIdeas = objects.filter(
    (obj) => obj.spec_urn === 'urn:shiguang:object:idea:1' && !obj.deleted_at
  );
  const nodes: IdeaGraphNode[] = liveIdeas.map((obj) => {
    const status = normalizeIdeaMaturity(obj.payload.status);
    const themeRaw = obj.payload.theme;
    const theme = typeof themeRaw === 'string' && themeRaw.trim() ? themeRaw.trim() : null;
    return {
      id: obj.object_id,
      obj,
      status,
      theme,
      pinned: Boolean(obj.payload.pinned_at),
      radius: nodeEmphasis(obj, status).radius,
    };
  });

  const ids = new Set(nodes.map((node) => node.id));
  const seen = new Set<string>();
  const edges: IdeaGraphEdge[] = [];
  for (const relation of relations) {
    const kind = relation.kind;
    if (kind === 'attendee' || kind === 'subtask_of') continue;
    if (!ids.has(relation.src_id) || !ids.has(relation.dst_id)) continue;
    if (relation.src_id === relation.dst_id) continue;
    // D3 方向归一：derived_from 存储为「子对象 src → 父对象 dst」→ 渲染翻转为父→子；
    // merged_into 存储已是「被合并 src → 目标 dst」（buildMergedIntoRelation），保持原向。
    // 其余 kind（references / related_to）同样保持 src → dst。
    const directional = DIRECTIONAL_KINDS.has(kind);
    const flip = kind === 'derived_from';
    const source = flip ? relation.dst_id : relation.src_id;
    const target = flip ? relation.src_id : relation.dst_id;
    const edgeKey = `${source}\u0000${target}\u0000${kind}`;
    if (seen.has(edgeKey)) continue;
    seen.add(edgeKey);
    edges.push({
      id: edgeKey,
      source,
      target,
      kind,
      directional,
      dash: edgeDash(kind),
      colorKey: kind,
    });
  }

  const clusters = buildThemeClusters(nodes);
  return { nodes, edges, clusters };
}

/** theme 聚类分组（D5）：未标注主题归入 key='__ungrouped__'。 */
export function buildThemeClusters(nodes: readonly IdeaGraphNode[]): IdeaGraphCluster[] {
  const map = new Map<string, IdeaGraphCluster>();
  for (const node of nodes) {
    const key = node.theme ?? '__ungrouped__';
    let cluster = map.get(key);
    if (!cluster) {
      cluster = { key, theme: node.theme, nodeIds: [] };
      map.set(key, cluster);
    }
    cluster.nodeIds.push(node.id);
  }
  return [...map.values()].sort((a, b) => {
    if (a.theme && b.theme) return a.theme.localeCompare(b.theme);
    if (a.theme) return -1;
    if (b.theme) return 1;
    return a.key.localeCompare(b.key);
  });
}

/**
 * 按状态过滤后重建图：节点只留命中状态，边只保留两端都在过滤后节点集合内。
 * status=null 表示不过滤（全部状态）。归档折叠由容器层控制。
 */
export function filterIdeaGraph(graph: IdeaGraph, status: IdeaMaturity | null): IdeaGraph {
  if (!status) return graph;
  const allowed = new Set(
    graph.nodes.filter((node) => node.status === status).map((node) => node.id)
  );
  const nodes = graph.nodes.filter((node) => allowed.has(node.id));
  const edges = graph.edges.filter(
    (edge) => allowed.has(edge.source) && allowed.has(edge.target)
  );
  const clusters = buildThemeClusters(nodes);
  return { nodes, edges, clusters };
}

/** 主入口：构建 + 可选状态过滤。空输入返回空结构。 */
export function buildIdeaGraph(
  objects: readonly ShiguangObject[],
  relations: readonly ObjectRelation[],
  options?: { status?: IdeaMaturity | null }
): IdeaGraph {
  const graph = buildGraph(objects, relations);
  return filterIdeaGraph(graph, options?.status ?? null);
}


