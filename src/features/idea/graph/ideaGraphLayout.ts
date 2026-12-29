/**
 * 灵感图谱布局（Cytoscape `cose` 力导向 + 主题簇初始扇区）。
 *
 * 纯函数部分（可单测，`ideaGraphLayout.test.ts`）：
 * - `seedClusterPositions`：按主题簇把节点初始摆到围绕中心的扇区上，保证
 *   同主题节点从相邻角度出发 → 力导向后形成清晰的主题聚类环（5 主题簇）；
 * - `fitPositions`：把力导向结果等比缩放 + 居中进当前画布（保留 cluster 相对
 *   位置与标签留白），拖拽固定点也走同一变换。
 *
 * 力导向本体由开源图库 Cytoscape.js 的内置 `cose` 布局在 Web Worker 中执行
 * （`ideaGraphLayout.worker.ts`），坐标先 seed 后 relax（`randomize: false`），
 * 既保留主题聚类语义、又把布局耗时移出主线程。
 */
import type { IdeaGraph } from './ideaGraph';

export interface GraphPoint {
  x: number;
  y: number;
}

export type GraphPositions = Record<string, GraphPoint>;

/** 画布四周留白（给节点标签 + 光晕留空间）。 */
export const GRAPH_PAD_X = 92;
export const GRAPH_PAD_Y = 46;

/**
 * 主题簇扇区播种：同簇节点从相邻角度出发，半径按成员序号错开三层。
 * 输出坐标以 (width/2, height/2) 为中心。
 */
export function seedClusterPositions(
  graph: Pick<IdeaGraph, 'nodes' | 'clusters'>,
  width: number,
  height: number
): GraphPositions {
  const clusterOf = new Map<string, number>();
  graph.clusters.forEach((cluster, clusterIndex) => {
    for (const id of cluster.nodeIds) if (!clusterOf.has(id)) clusterOf.set(id, clusterIndex);
  });
  const clusterCount = Math.max(graph.clusters.length, 1);
  const clusterSeen = new Map<number, number>();
  const baseRing = Math.min(width - GRAPH_PAD_X * 2, height - GRAPH_PAD_Y * 2) * 0.32;
  const positions: GraphPositions = {};
  for (const node of graph.nodes) {
    const clusterIndex = clusterOf.get(node.id) ?? 0;
    const memberIndex = clusterSeen.get(clusterIndex) ?? 0;
    clusterSeen.set(clusterIndex, memberIndex + 1);
    const memberCount = Math.max(graph.clusters[clusterIndex]?.nodeIds.length ?? 1, 1);
    const sector = ((clusterIndex + 0.15) / clusterCount) * Math.PI * 2;
    const spread = (Math.PI * 2) / clusterCount;
    const angle = sector + ((memberIndex + 0.5) / memberCount) * spread * 0.72;
    const ring = baseRing + (memberIndex % 3) * 14;
    positions[node.id] = {
      x: width / 2 + Math.cos(angle) * ring,
      y: height / 2 + Math.sin(angle) * ring,
    };
  }
  return positions;
}

/**
 * 把任意布局结果等比缩放并居中到画布内（四周留白 padX/padY）。
 * 输入坐标全相同 / 空输入时安全回退为画布中心。
 */
export function fitPositions(
  positions: GraphPositions,
  width: number,
  height: number,
  padX: number = GRAPH_PAD_X,
  padY: number = GRAPH_PAD_Y
): GraphPositions {
  const entries = Object.entries(positions);
  if (entries.length === 0) return {};
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, point] of entries) {
    if (point.x < minX) minX = point.x;
    if (point.x > maxX) maxX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.y > maxY) maxY = point.y;
  }
  const spanX = Math.max(maxX - minX, 1);
  const spanY = Math.max(maxY - minY, 1);
  const usableW = Math.max(width - padX * 2, 1);
  const usableH = Math.max(height - padY * 2, 1);
  const scale = Math.min(usableW / spanX, usableH / spanY, 2.2);
  const offsetX = (width - spanX * scale) / 2 - minX * scale;
  const offsetY = (height - spanY * scale) / 2 - minY * scale;
  const fitted: GraphPositions = {};
  for (const [id, point] of entries) {
    fitted[id] = {
      x: Math.round((point.x * scale + offsetX) * 100) / 100,
      y: Math.round((point.y * scale + offsetY) * 100) / 100,
    };
  }
  return fitted;
}

/** 节点数自适应迭代次数：小图多迭代求形，大图控耗时（worker 内执行）。 */
export function layoutIterationsFor(nodeCount: number): number {
  if (nodeCount <= 60) return 420;
  if (nodeCount <= 150) return 300;
  if (nodeCount <= 300) return 180;
  return 140;
}

export interface LayoutRequestNode {
  id: string;
  x: number;
  y: number;
}

export interface LayoutRequestEdge {
  source: string;
  target: string;
}

export interface LayoutRequest {
  requestId: number;
  nodes: LayoutRequestNode[];
  edges: LayoutRequestEdge[];
  width: number;
  height: number;
}

export interface LayoutResponse {
  requestId: number;
  positions: GraphPositions;
  /** 布局耗时（ms，worker 内实测）；失败时为 0。 */
  durationMs: number;
  /** 失败原因（worker 异常时回退主线程布局）。 */
  error?: string;
}

/**
 * 力导向参数：强斥力 + 中等弹簧 + 弱向心引力。
 * 弱引力是关键：从主题簇扇区播种出发（randomize:false），弱引力让 5 个主题簇
 * 保持环形分区、簇内稍微收拢，而不是被吸成一团压字。
 */
export const COSE_OPTIONS = {
  randomize: false,
  animate: false,
  nodeRepulsion: 46000,
  idealEdgeLength: 150,
  edgeElasticity: 90,
  gravity: 0.05,
  gravityRange: 2.0,
  initialTemp: 320,
  coolingFactor: 0.95,
  minTemp: 1.0,
  fit: false,
  padding: 0,
} as const;
