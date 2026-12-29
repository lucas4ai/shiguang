import { useMemo, useRef, useState } from 'react';
import type { ShiguangObject } from '@shiguang/core';
import { ideaDisplayTitle } from '../../../components/idea/ideaMaturity';
import { nodeColor, nodeEmphasis } from './ideaGraphColor';
import type { IdeaGraph } from './ideaGraph';

/** 边语义色（D3）：全部走 R9 语义 token，深浅色自动适配。 */
const EDGE_COLOR: Record<string, string> = {
  derived_from: 'var(--sg-accent)',
  references: 'var(--sg-status-info)',
  merged_into: 'var(--sg-status-danger)',
  related_to: 'var(--sg-ink-muted)',
};

const PAD_X = 92;
const PAD_Y = 42;

interface Point {
  x: number;
  y: number;
}

interface CanvasNode extends Point {
  id: string;
  vx: number;
  vy: number;
  fixed?: boolean;
}

interface PointerDrag {
  nodeId: string;
  offsetX: number;
  offsetY: number;
  moved: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * 轻量力导向布局（零新依赖）：斥力 + 边引力 + 主题簇内聚 + 中心束缚。
 * 纯函数计算，不进 effect/setState，避免布局与 state 互相触发的重渲染循环；
 * 用户拖拽过的节点作为固定锚点参与受力，但坐标保持不变（视图本地状态）。
 */
function simulateLayout(
  graph: IdeaGraph,
  width: number,
  height: number,
  dragged: Readonly<Record<string, Point>>
): Record<string, Point> {
  // 按主题簇分扇区布置初始位置：同簇从相邻角度出发，力导向后自然形成
  // 围绕中心的聚类环，跨簇桥接边横穿环心，避免所有节点挤在同一圈互相压字。
  const clusterOf = new Map<string, number>();
  graph.clusters.forEach((cluster, clusterIndex) => {
    for (const id of cluster.nodeIds) if (!clusterOf.has(id)) clusterOf.set(id, clusterIndex);
  });
  const clusterCount = Math.max(graph.clusters.length, 1);
  const clusterSeen = new Map<number, number>();
  const nodes: CanvasNode[] = graph.nodes.map((node) => {
    const fixed = dragged[node.id];
    if (fixed) return { id: node.id, x: fixed.x, y: fixed.y, vx: 0, vy: 0, fixed: true };
    const clusterIndex = clusterOf.get(node.id) ?? 0;
    const memberIndex = clusterSeen.get(clusterIndex) ?? 0;
    clusterSeen.set(clusterIndex, memberIndex + 1);
    const memberCount = Math.max(graph.clusters[clusterIndex]?.nodeIds.length ?? 1, 1);
    const sector = ((clusterIndex + 0.15) / clusterCount) * Math.PI * 2;
    const spread = (Math.PI * 2) / clusterCount;
    const angle = sector + ((memberIndex + 0.5) / memberCount) * spread * 0.72;
    const ring =
      Math.min(width - PAD_X * 2, height - PAD_Y * 2) * 0.3 + (memberIndex % 3) * 12;
    return {
      id: node.id,
      x: width / 2 + Math.cos(angle) * ring,
      y: height / 2 + Math.sin(angle) * ring,
      vx: 0,
      vy: 0,
    };
  });
  const idMap = new Map(nodes.map((node) => [node.id, node]));
  const clusters = graph.clusters
    .map((cluster) => cluster.nodeIds.map((id) => idMap.get(id)).filter((n): n is CanvasNode => Boolean(n)))
    .filter((members) => members.length > 1);
  const iterations = Math.min(240, 60 + graph.edges.length * 6);

  for (let step = 0; step < iterations; step += 1) {
    for (let i = 0; i < nodes.length; i += 1) {
      const a = nodes[i];
      if (!a) continue;
      for (let j = i + 1; j < nodes.length; j += 1) {
        const b = nodes[j];
        if (!b) continue;
        let dx = a.x - b.x;
        let dy = a.y - b.y;
        let distSq = dx * dx + dy * dy;
        if (distSq < 1) {
          dx = (i - j) * 0.7;
          dy = (j - i) * 0.7;
          distSq = 1;
        }
        const dist = Math.sqrt(distSq);
        const force = 2800 / distSq;
        a.vx += (dx / dist) * force;
        a.vy += (dy / dist) * force;
        b.vx -= (dx / dist) * force;
        b.vy -= (dy / dist) * force;
      }
    }

    for (const edge of graph.edges) {
      const a = idMap.get(edge.source);
      const b = idMap.get(edge.target);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.max(Math.sqrt(dx * dx + dy * dy), 1);
      const force = (dist - 120) * 0.008;
      a.vx += (dx / dist) * force;
      a.vy += (dy / dist) * force;
      b.vx -= (dx / dist) * force;
      b.vy -= (dy / dist) * force;
    }

    // D5 聚类：同主题节点向簇质心轻微内聚，避免整张图交叉成麻。
    for (const members of clusters) {
      let cx = 0;
      let cy = 0;
      for (const member of members) {
        cx += member.x;
        cy += member.y;
      }
      cx /= members.length;
      cy /= members.length;
      for (const member of members) {
        member.vx += (cx - member.x) * 0.002;
        member.vy += (cy - member.y) * 0.002;
      }
    }

    for (const node of nodes) {
      if (node.fixed) {
        const fixed = dragged[node.id];
        if (fixed) {
          node.x = fixed.x;
          node.y = fixed.y;
        }
        node.vx = 0;
        node.vy = 0;
        continue;
      }
      node.vx += (width / 2 - node.x) * 0.002;
      node.vy += (height / 2 - node.y) * 0.002;
      node.x = clamp(node.x + clamp(node.vx, -8, 8), PAD_X, width - PAD_X);
      node.y = clamp(node.y + clamp(node.vy, -8, 8), PAD_Y, height - PAD_Y);
      node.vx *= 0.82;
      node.vy *= 0.82;
    }
  }

  // 宽屏画布上做水平缓拉伸：簇间距更松、标签更少重叠；拖拽锚点保持原位。
  const stretchX = width > height ? 1.3 : 1;
  for (const node of nodes) {
    if (node.fixed) continue;
    node.x = clamp(width / 2 + (node.x - width / 2) * stretchX, PAD_X, width - PAD_X);
  }

  return Object.fromEntries(nodes.map((node) => [node.id, { x: node.x, y: node.y }]));
}

export interface IdeaGraphCanvasProps {
  graph: IdeaGraph;
  width: number;
  height: number;
  colorMode: 'theme' | 'status';
  selectedObjectId: string | null;
  onSelect: (obj: ShiguangObject) => void;
  onHover?: (obj: ShiguangObject | null) => void;
}

/**
 * 纯渲染层：SVG 绘制节点与边。悬停/选中高亮相邻、其余降透明度；
 * 点击 onSelect（拖拽不触发）；拖拽改本地坐标（不持久化）。
 */
export function IdeaGraphCanvas({
  graph,
  width,
  height,
  colorMode,
  selectedObjectId,
  onSelect,
  onHover,
}: IdeaGraphCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<PointerDrag | null>(null);
  const suppressClickRef = useRef(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [dragged, setDragged] = useState<Record<string, Point>>({});

  const positions = useMemo(
    () => simulateLayout(graph, width, height, dragged),
    [graph, width, height, dragged]
  );

  const adjacency = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const node of graph.nodes) map.set(node.id, new Set());
    for (const edge of graph.edges) {
      map.get(edge.source)?.add(edge.target);
      map.get(edge.target)?.add(edge.source);
    }
    return map;
  }, [graph.nodes, graph.edges]);

  const activeId = hoveredId ?? selectedObjectId ?? null;
  const neighbors = activeId ? adjacency.get(activeId) ?? new Set<string>() : new Set<string>();

  const svgPoint = (event: React.PointerEvent) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: ((event.clientX - rect.left) / rect.width) * width,
      y: ((event.clientY - rect.top) / rect.height) * height,
    };
  };

  const handleNodePointerDown = (
    event: React.PointerEvent,
    nodeId: string,
    x: number,
    y: number
  ) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = svgPoint(event);
    suppressClickRef.current = false;
    dragRef.current = { nodeId, offsetX: point.x - x, offsetY: point.y - y, moved: false };
  };

  const handlePointerMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const point = svgPoint(event);
    const x = clamp(point.x - drag.offsetX, PAD_X, width - PAD_X);
    const y = clamp(point.y - drag.offsetY, PAD_Y, height - PAD_Y);
    const previous = dragged[drag.nodeId];
    if (!previous || Math.abs(previous.x - x) > 0.5 || Math.abs(previous.y - y) > 0.5) {
      drag.moved = true;
    }
    setDragged((prev) => ({ ...prev, [drag.nodeId]: { x, y } }));
  };

  const handlePointerUp = () => {
    if (dragRef.current) suppressClickRef.current = dragRef.current.moved;
    dragRef.current = null;
  };

  const handleHover = (id: string | null) => {
    setHoveredId(id);
    const obj = id ? graph.nodes.find((node) => node.id === id)?.obj ?? null : null;
    onHover?.(obj);
  };

  const dim = (nodeId: string) => {
    if (!activeId) return 1;
    if (nodeId === activeId || neighbors.has(nodeId)) return 1;
    return 0.22;
  };

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${width} ${height}`}
      className="h-full w-full touch-none select-none"
      role="img"
      aria-label="灵感知识图谱"
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={() => {
        handlePointerUp();
        handleHover(null);
      }}
      data-idea-graph-canvas
    >
      <defs>
        <marker
          id="idea-graph-arrow"
          viewBox="0 0 10 10"
          refX="10"
          refY="5"
          markerWidth="5"
          markerHeight="5"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--sg-ink-muted)" />
        </marker>
      </defs>
      {graph.edges.map((edge) => {
        const source = positions[edge.source];
        const target = positions[edge.target];
        if (!source || !target) return null;
        const highlighted =
          activeId !== null && (edge.source === activeId || edge.target === activeId);
        const opacity = activeId ? (highlighted ? 1 : 0.16) : 0.8;
        return (
          <line
            key={edge.id}
            x1={source.x}
            y1={source.y}
            x2={target.x}
            y2={target.y}
            stroke={EDGE_COLOR[edge.colorKey] ?? 'var(--sg-ink-muted)'}
            strokeWidth={highlighted ? 2 : 1.25}
            strokeDasharray={
              edge.dash === 'short' ? '5 3' : edge.dash === 'long' ? '9 5' : undefined
            }
            markerEnd={edge.directional ? 'url(#idea-graph-arrow)' : undefined}
            opacity={opacity}
          />
        );
      })}
      {graph.nodes.map((node) => {
        const position = positions[node.id];
        if (!position) return null;
        const emphasis = nodeEmphasis(node.obj, node.status);
        const color = nodeColor(node.status, colorMode, node.theme ?? undefined);
        const opacity = dim(node.id);
        const title = ideaDisplayTitle(node.obj);
        const summary =
          typeof node.obj.payload.content === 'string'
            ? node.obj.payload.content.trim().replace(/\s+/g, ' ').slice(0, 80)
            : '';
        const radius = emphasis.radius + (node.id === activeId ? 1.5 : 0);
        return (
          <g
            key={node.id}
            data-idea-graph-node={node.id}
            data-pinned={emphasis.pinned ? 'true' : undefined}
            data-status={node.status}
            opacity={opacity}
            onPointerEnter={() => handleHover(node.id)}
            onPointerLeave={() => handleHover(null)}
            onPointerDown={(event) =>
              handleNodePointerDown(event, node.id, position.x, position.y)
            }
            onClick={() => {
              if (suppressClickRef.current) {
                suppressClickRef.current = false;
                return;
              }
              onSelect(node.obj);
            }}
            className="cursor-pointer"
          >
            {/* D8 置顶光晕：描边强调，非置顶无额外环 */}
            {emphasis.pinned && (
              <circle
                cx={position.x}
                cy={position.y}
                r={radius + 5}
                fill="var(--sg-accent-soft)"
                stroke="var(--sg-accent)"
                strokeWidth={1}
              />
            )}
            <circle
              cx={position.x}
              cy={position.y}
              r={radius}
              fill={color.fill}
              stroke={emphasis.pinned ? 'var(--sg-accent)' : color.stroke}
              strokeWidth={emphasis.strokeWidth}
            />
            {emphasis.sizeTier === 2 && (
              <circle
                cx={position.x}
                cy={position.y}
                r={radius - 3}
                fill="none"
                stroke="var(--sg-surface)"
                strokeWidth={0.75}
                opacity={0.6}
              />
            )}
            <text
              x={position.x}
              y={position.y + radius + 14}
              textAnchor="middle"
              fill="var(--sg-ink-secondary)"
              className="pointer-events-none text-meta"
            >
              {title.length > 14 ? `${title.slice(0, 14)}…` : title}
            </text>
            <title>{summary ? `${title}\n${summary}` : title}</title>
          </g>
        );
      })}
    </svg>
  );
}
