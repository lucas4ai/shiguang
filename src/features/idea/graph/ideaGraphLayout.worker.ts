/// <reference lib="webworker" />
/**
 * 灵感图谱布局 worker：在后台线程跑 Cytoscape.js 的 `cose` 力导向布局，
 * 主线程只负责把节点画出来。布局重（100–300 节点约 60–250ms）时不阻塞
 * 主线程渲染 / 悬停 / 拖拽。
 */
import cytoscape from 'cytoscape';
import {
  COSE_OPTIONS,
  fitPositions,
  layoutIterationsFor,
  type LayoutRequest,
  type LayoutResponse,
  type GraphPositions,
} from './ideaGraphLayout';

interface WorkerScope {
  onmessage: ((event: MessageEvent<LayoutRequest>) => void) | null;
  postMessage: (message: LayoutResponse) => void;
}

const scope = self as unknown as WorkerScope;

scope.onmessage = (event) => {
  const { requestId, nodes, edges, width, height } = event.data;
  const started = performance.now();
  try {
    const elements = [
      ...nodes.map((node) => ({
        data: { id: node.id },
        position: { x: node.x, y: node.y },
      })),
      ...edges.map((edge, index) => ({
        data: { id: `e${index}`, source: edge.source, target: edge.target },
      })),
    ];
    const cy = cytoscape({ headless: true, elements });
    const layout = cy.layout({
      name: 'cose',
      ...COSE_OPTIONS,
      numIter: layoutIterationsFor(nodes.length),
    } as unknown as Parameters<typeof cy.layout>[0]);
    layout.run();
    const raw: GraphPositions = {};
    cy.nodes().forEach((node) => {
      raw[node.id()] = { x: node.position('x'), y: node.position('y') };
    });
    cy.destroy();
    scope.postMessage({
      requestId,
      positions: fitPositions(raw, width, height),
      durationMs: Math.round((performance.now() - started) * 10) / 10,
    });
  } catch (error) {
    scope.postMessage({
      requestId,
      positions: {},
      durationMs: 0,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
