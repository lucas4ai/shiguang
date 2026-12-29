/**
 * 灵感图谱画布（开源图库 Cytoscape.js 渲染 + Web Worker 布局）。
 *
 * 旧版手写 SVG 力导向已被替换：Cytoscape 负责 canvas 渲染、命中测试、拖拽、
 * 悬停 / 点击事件与样式表；力导向由 Cytoscape 内置 `cose` 布局在 Web Worker
 * （`ideaGraphLayout.worker.ts`）里执行，主线程只做 cluster 扇区播种 + 落位。
 *
 * 语义保留（docs/design/idea-graph-view.md）：
 * - 节点 = idea，按 status / 主题色相着色（`ideaGraphColor`），主题簇围绕中心成环；
 * - 悬停 / 选中高亮邻接（其余降透明度），点击进详情，拖拽节点不误触详情；
 * - 置顶光晕（overlay 描边）、ready 放大、maturity 尺寸档位；
 * - 边语义：派生/合并实线带箭头，引用点线，相关虚线，颜色走语义 token；
 * - 深浅色：从 `--sg-*` 变量读取实际颜色，`html.dark` 切换时重算样式表。
 *
 * 性能：100–300 节点实测见 docs/design/data-view-components.md。
 */
import { useEffect, useRef } from 'react';
import cytoscape from 'cytoscape';
import type { ShiguangObject } from '@shiguang/core';
import { ideaDisplayTitle } from '../../../components/idea/ideaMaturity';
import { nodeColor, nodeEmphasis } from './ideaGraphColor';
import type { IdeaGraph } from './ideaGraph';
import {
  COSE_OPTIONS,
  fitPositions,
  layoutIterationsFor,
  seedClusterPositions,
  type GraphPositions,
  type LayoutRequest,
  type LayoutResponse,
} from './ideaGraphLayout';

/** 边语义色（D3）：全部走 R9 语义 token，深浅色自动适配。 */
const EDGE_COLOR_VAR: Record<string, string> = {
  derived_from: 'var(--sg-accent)',
  references: 'var(--sg-status-info)',
  merged_into: 'var(--sg-status-danger)',
  related_to: 'var(--sg-ink-muted)',
};

interface Palette {
  surface: string;
  canvas: string;
  ink: string;
  inkSecondary: string;
  inkMuted: string;
  accent: string;
  accentSoft: string;
  line: string;
  statusInfo: string;
  statusDanger: string;
  statusWarning: string;
  statusSuccess: string;
  statusMuted: string;
}

const PALETTE_VARS: Record<keyof Palette, string> = {
  surface: '--sg-surface',
  canvas: '--sg-canvas',
  ink: '--sg-ink',
  inkSecondary: '--sg-ink-secondary',
  inkMuted: '--sg-ink-muted',
  accent: '--sg-accent',
  accentSoft: '--sg-accent-soft',
  line: '--sg-line',
  statusInfo: '--sg-status-info',
  statusDanger: '--sg-status-danger',
  statusWarning: '--sg-status-warning',
  statusSuccess: '--sg-status-success',
  statusMuted: '--sg-status-muted',
};

/** 用探针元素把 `var(--sg-*)` / `hsl()` 解析成浏览器实际计算的 rgb()/hsl()。 */
function resolveColor(probe: HTMLElement, value: string): string {
  if (!value) return probe.ownerDocument.defaultView?.getComputedStyle(probe).color ?? '#888888';
  // Cytoscape 的颜色解析器只接受逗号分隔的 hsl()（CSS Color 4 的空格语法会整条
  // 样式被丢弃 → 节点掉色），统一交给浏览器解析成 rgb() 再喂给它。
  if (!value.includes('var(') && !value.startsWith('hsl(')) return value;
  const saved = probe.style.color;
  probe.style.color = '';
  probe.style.color = value;
  const resolved = getComputedStyle(probe).color || '#888888';
  probe.style.color = saved;
  return resolved;
}

function readPalette(probe: HTMLElement): Palette {
  const style = getComputedStyle(probe);
  const palette = {} as Palette;
  for (const [key, cssVar] of Object.entries(PALETTE_VARS) as Array<[keyof Palette, string]>) {
    const raw = style.getPropertyValue(cssVar).trim();
    palette[key] = resolveColor(probe, raw ? `var(${cssVar})` : '#888888');
  }
  return palette;
}

function buildStylesheet(palette: Palette): cytoscape.StylesheetJson {
  return ([
    {
      selector: 'node',
      style: {
        'background-color': 'data(fill)',
        'border-color': 'data(stroke)',
        'border-width': 'data(borderWidth)',
        width: 'data(size)',
        height: 'data(size)',
        label: 'data(label)',
        color: palette.inkSecondary,
        'font-size': 12,
        'font-weight': 400,
        'text-valign': 'bottom',
        'text-halign': 'center',
        'text-margin-y': 6,
        'text-wrap': 'none',
        'text-max-width': 140,
        'overlay-color': palette.accent,
        'overlay-padding': 6,
        'overlay-opacity': 0,
        'z-index': 10,
      },
    },
    {
      selector: 'node.pinned',
      style: {
        'border-color': palette.accent,
        'border-width': 2.5,
        'overlay-color': palette.accent,
        'overlay-opacity': 0.14,
        'overlay-padding': 5,
      },
    },
    {
      selector: 'node.selected',
      style: {
        'border-color': palette.accent,
        'overlay-color': palette.accent,
        'overlay-opacity': 0.2,
        'overlay-padding': 6,
      },
    },
    {
      selector: 'node.active',
      style: {
        'border-color': palette.accent,
        'overlay-color': palette.accent,
        'overlay-opacity': 0.26,
        'overlay-padding': 6,
        'z-index': 30,
      },
    },
    {
      selector: 'node.dim',
      style: {
        opacity: 0.22,
      },
    },
    {
      selector: 'edge',
      style: {
        'curve-style': 'straight',
        'line-color': 'data(color)',
        width: 'data(width)',
        'line-style': 'data(lineStyle)',
        opacity: 0.78,
        'target-arrow-shape': 'data(arrow)',
        'target-arrow-color': 'data(color)',
        'arrow-scale': 0.7,
        'z-index': 1,
      },
    },
    {
      selector: 'edge.active',
      style: {
        width: 2,
        opacity: 1,
      },
    },
    {
      selector: 'edge.dim',
      style: {
        opacity: 0.15,
      },
    },
  ] as unknown) as cytoscape.StylesheetJson;
}

const TEXT_LABEL_MAX = 14;

function nodeLabel(obj: ShiguangObject): string {
  const title = ideaDisplayTitle(obj);
  return title.length > TEXT_LABEL_MAX ? `${title.slice(0, TEXT_LABEL_MAX)}…` : title;
}

function buildNodeElement(
  node: IdeaGraph['nodes'][number],
  colorMode: 'theme' | 'status',
  probe: HTMLElement
): cytoscape.ElementDefinition {
  const emphasis = nodeEmphasis(node.obj, node.status);
  const color = nodeColor(node.status, colorMode, node.theme ?? undefined);
  const diameter = Math.round((emphasis.radius + (node.pinned ? 4 : 0)) * 2 * 100) / 100;
  return {
    group: 'nodes',
    data: {
      id: node.id,
      label: nodeLabel(node.obj),
      fill: resolveColor(probe, color.fill),
      stroke: emphasis.pinned ? resolveColor(probe, 'var(--sg-accent)') : resolveColor(probe, color.stroke),
      borderWidth: emphasis.pinned ? 2.5 : emphasis.enlarged ? 2 : 1.5,
      size: diameter,
      status: node.status,
      pinned: node.pinned,
    },
    position: { x: 0, y: 0 },
  } as cytoscape.ElementDefinition;
}

function buildEdgeElement(
  edge: IdeaGraph['edges'][number],
  probe: HTMLElement
): cytoscape.ElementDefinition {
  return {
    group: 'edges',
    data: {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      color: resolveColor(probe, EDGE_COLOR_VAR[edge.colorKey] ?? 'var(--sg-ink-muted)'),
      width: edge.directional ? 1.5 : 1.25,
      lineStyle: edge.dash === 'none' ? 'solid' : edge.dash === 'short' ? 'dotted' : 'dashed',
      arrow: edge.directional ? 'triangle' : 'none',
    },
  } as cytoscape.ElementDefinition;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** 供宿主工具条调用的画布 API（缩放 / 适应视图 / 定位节点）。 */
export interface IdeaGraphApi {
  zoomIn: () => void;
  zoomOut: () => void;
  /** 适应视图（zoom to fit + 复位平移；重排带拖拽锚点的视图）。 */
  resetView: () => void;
  /** 按标题 / 正文子串定位第一个命中节点：居中 + 高亮 + 悬停摘要。 */
  locateNode: (query: string) => ShiguangObject | null;
  /** 当前缩放档位（1 = 100%）。 */
  getZoom: () => number;
}

export interface IdeaGraphCanvasProps {
  graph: IdeaGraph;
  width: number;
  height: number;
  colorMode: 'theme' | 'status';
  selectedObjectId: string | null;
  onSelect: (obj: ShiguangObject) => void;
  onHover?: (obj: ShiguangObject | null) => void;
  /** 宿主注入的回调 ref：画布把缩放 / 定位 API 挂上去。 */
  apiRef?: { current: IdeaGraphApi | null };
  /** 缩放档位变化（工具条显示 100%）。 */
  onZoomChange?: (zoom: number) => void;
}

interface GraphMetrics {
  nodes: number;
  edges: number;
  layoutMs: number;
  engine: 'worker' | 'main-thread' | 'seed';
}

export function IdeaGraphCanvas({
  graph,
  width,
  height,
  colorMode,
  selectedObjectId,
  onSelect,
  onHover,
  apiRef,
  onZoomChange,
}: IdeaGraphCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);
  const probeRef = useRef<HTMLElement | null>(null);
  const paletteRef = useRef<Palette | null>(null);
  const onSelectRef = useRef(onSelect);
  const onHoverRef = useRef(onHover);
  const graphRef = useRef(graph);
  const colorModeRef = useRef(colorMode);
  const widthRef = useRef(width);
  const heightRef = useRef(height);
  const selectedRef = useRef<string | null>(selectedObjectId);
  const hoveredRef = useRef<string | null>(null);
  const adjacencyRef = useRef<Map<string, Set<string>>>(new Map());
  const objByIdRef = useRef<Map<string, ShiguangObject>>(new Map());
  const draggedRef = useRef<GraphPositions>({});
  const rawLayoutRef = useRef<GraphPositions | null>(null);
  const layoutRequestRef = useRef(0);
  const layoutGenerationRef = useRef(0);
  const suppressTapRef = useRef(false);
  const lastTapRef = useRef<{ id: string; at: number } | null>(null);
  const apiRefInternal = useRef<IdeaGraphApi | null>(null);
  const onZoomChangeRef = useRef(onZoomChange);
  onZoomChangeRef.current = onZoomChange;
  const workerRef = useRef<Worker | null>(null);
  const layoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  onSelectRef.current = onSelect;
  onHoverRef.current = onHover;
  graphRef.current = graph;
  colorModeRef.current = colorMode;
  widthRef.current = width;
  heightRef.current = height;
  selectedRef.current = selectedObjectId;

  const reportMetrics = (metrics: GraphMetrics) => {
    const container = containerRef.current;
    if (!container) return;
    container.dataset.graphNodes = String(metrics.nodes);
    container.dataset.graphEdges = String(metrics.edges);
    container.dataset.layoutMs = String(metrics.layoutMs);
    container.dataset.layoutEngine = metrics.engine;
    container.dispatchEvent(new CustomEvent('idea-graph:layout', { detail: metrics, bubbles: true }));
  };

  /** 高亮当前悬停 / 选中节点的邻接，其余压暗。 */
  const applyFocus = () => {
    const cy = cyRef.current;
    if (!cy) return;
    const activeId = hoveredRef.current ?? selectedRef.current;
    const adjacency = adjacencyRef.current;
    cy.batch(() => {
      cy.elements().removeClass('active selected dim');
      if (selectedRef.current) {
        cy.getElementById(selectedRef.current).addClass('selected');
      }
      if (!activeId) return;
      const neighbors = adjacency.get(activeId) ?? new Set<string>();
      cy.nodes().forEach((node) => {
        const id = node.id();
        if (id === activeId) node.addClass('active');
        else if (!neighbors.has(id)) node.addClass('dim');
      });
      cy.edges().forEach((edge) => {
        const { source, target } = edge.data() as { source: string; target: string };
        if (source === activeId || target === activeId) edge.addClass('active');
        else edge.addClass('dim');
      });
    });
    const container = containerRef.current;
    if (container) container.style.cursor = activeId ? 'pointer' : 'default';
  };

  /** 把坐标（已 fit 到画布）应用到 Cytoscape 节点（含用户拖拽过的锚点）。 */
  const applyPositions = (positions: GraphPositions) => {
    const cy = cyRef.current;
    if (!cy) return;
    const dragged = draggedRef.current;
    cy.batch(() => {
      cy.nodes().forEach((node) => {
        const id = node.id();
        const point = dragged[id] ?? positions[id];
        if (point) node.position({ x: point.x, y: point.y });
      });
    });
  };

  const scheduleLayout = (positions: GraphPositions, generation: number) => {
    const nodes = graphRef.current.nodes
      .map((node) => positions[node.id])
      .map((point, index) => ({
        id: graphRef.current.nodes[index]!.id,
        x: point?.x ?? widthRef.current / 2,
        y: point?.y ?? heightRef.current / 2,
      }));
    const edges = graphRef.current.edges.map((edge) => ({ source: edge.source, target: edge.target }));
    const request: LayoutRequest = {
      requestId: ++layoutRequestRef.current,
      nodes,
      edges,
      width: widthRef.current,
      height: heightRef.current,
    };
    const started = performance.now();

    const applyResult = (result: LayoutResponse | null) => {
      if (layoutGenerationRef.current !== generation) return;
      if (result?.error) {
        runMainThreadLayout(request, generation);
        return;
      }
      if (!result || Object.keys(result.positions).length === 0) return;
      rawLayoutRef.current = result.positions;
      const fitted = fitPositions(result.positions, widthRef.current, heightRef.current);
      applyPositions(fitted);
    };

    // 主线程兜底：worker 不可用 / 报错时，用同一套 cose 参数在主线程（下一步宏任务）跑。
    const runMainThreadLayout = (req: LayoutRequest, gen: number) => {
      setTimeout(() => {
        if (layoutGenerationRef.current !== gen) return;
        try {
          const elements = [
            ...req.nodes.map((node) => ({
              data: { id: node.id },
              position: { x: node.x, y: node.y },
            })),
            ...req.edges.map((edge, index) => ({
              data: { id: `t${index}`, source: edge.source, target: edge.target },
            })),
          ];
          const headless = cytoscape({ headless: true, elements });
          const layout = headless.layout({
            name: 'cose',
            ...COSE_OPTIONS,
            numIter: layoutIterationsFor(req.nodes.length),
          } as unknown as Parameters<typeof headless.layout>[0]);
          const t0 = performance.now();
          layout.run();
          const durationMs = Math.round((performance.now() - t0) * 10) / 10;
          const raw: GraphPositions = {};
          headless.nodes().forEach((node) => {
            raw[node.id()] = { x: node.position('x'), y: node.position('y') };
          });
          headless.destroy();
          if (layoutGenerationRef.current !== gen) return;
          rawLayoutRef.current = raw;
          applyPositions(fitPositions(raw, widthRef.current, heightRef.current));
          reportMetrics({
            nodes: req.nodes.length,
            edges: req.edges.length,
            layoutMs: durationMs,
            engine: 'main-thread',
          });
        } catch {
          /* 布局失败时保留 cluster 播种位置 */
        }
      }, 0);
    };

    const worker = workerRef.current;
    if (worker) {
      const handleMessage = (event: MessageEvent<LayoutResponse>) => {
        if (event.data.requestId !== request.requestId) return;
        worker.removeEventListener('message', handleMessage);
        applyResult(event.data);
        reportMetrics({
          nodes: request.nodes.length,
          edges: request.edges.length,
          layoutMs: event.data.durationMs,
          engine: 'worker',
        });
      };
      worker.addEventListener('message', handleMessage);
      worker.postMessage(request);
      reportMetrics({
        nodes: request.nodes.length,
        edges: request.edges.length,
        layoutMs: Math.round((performance.now() - started) * 10) / 10,
        engine: 'seed',
      });
      return;
    }
    runMainThreadLayout(request, generation);
  };

  /** 适应视图：按当前节点包围盒 fit，并把平移 / 缩放复位。 */
  const resetView = () => {
    const cy = cyRef.current;
    if (!cy) return;
    const nodes = cy.nodes();
    if (nodes.length === 0) return;
    cy.animate({
      fit: { eles: nodes, padding: 48 },
      duration: prefersReducedMotion() ? 0 : 220,
    });
  };

  const zoomBy = (factor: number) => {
    const cy = cyRef.current;
    if (!cy) return;
    const next = Math.min(cy.maxZoom(), Math.max(cy.minZoom(), cy.zoom() * factor));
    cy.animate({ zoom: next, duration: prefersReducedMotion() ? 0 : 120 });
  };

  // 1) 挂载 Cytoscape 实例（一次），并绑定事件。
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const probe = document.createElement('span');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;width:0;height:0;';
    container.appendChild(probe);
    probeRef.current = probe;
    const palette = readPalette(probe);
    paletteRef.current = palette;

    const cy = cytoscape({
      container,
      elements: [],
      style: buildStylesheet(palette),
      layout: { name: 'preset' },
      // 图谱区域内滚轮 / 双指缩放画布（Cytoscape 在 canvas 上接管 wheel 并
      // preventDefault，页面本身不滚动）；空白处拖动平移。
      userZoomingEnabled: true,
      minZoom: 0.35,
      maxZoom: 2.6,
      userPanningEnabled: true,
      boxSelectionEnabled: false,
      autoungrabify: false,
      autounselectify: true,
      pixelRatio: 'auto',
      motionBlur: false,
      textureOnViewport: false,
    });
    cyRef.current = cy;
    // QA / 调试钩子：只读实例（DOM 上可取节点屏幕坐标做自动化悬停 / 拖拽测量）。
    (container as unknown as { __sgCy?: cytoscape.Core }).__sgCy = cy;
    const api: IdeaGraphApi = {
      zoomIn: () => zoomBy(1.25),
      zoomOut: () => zoomBy(0.8),
      resetView,
      locateNode: (query: string) => {
        const needle = query.trim().toLowerCase();
        if (!needle) return null;
        const hit = cy.nodes().filter((node) => {
          const obj = objByIdRef.current.get(node.id());
          if (!obj) return false;
          const haystack = [
            String(obj.payload?.title ?? ''),
            String(obj.payload?.content ?? ''),
            String(obj.payload?.trigger_context ?? ''),
            ...(obj.tags ?? []),
          ]
            .join(' ')
            .toLowerCase();
          return haystack.includes(needle);
        })[0];
        if (!hit) return null;
        hoveredRef.current = hit.id();
        applyFocus();
        const obj = objByIdRef.current.get(hit.id()) ?? null;
        // 定位后同步悬停摘要卡（工具条搜索 → 居中 + 邻域高亮 + 摘要）。
        onHoverRef.current?.(obj);
        cy.animate({
          center: { eles: hit },
          zoom: Math.max(cy.zoom(), 1.25),
          duration: prefersReducedMotion() ? 0 : 220,
        });
        return obj;
      },
      getZoom: () => cy.zoom(),
    };
    apiRefInternal.current = api;
    if (apiRef) apiRef.current = api;
    onZoomChangeRef.current?.(cy.zoom());

    cy.on('mouseover', 'node', (event) => {
      const id = event.target.id() as string;
      hoveredRef.current = id;
      applyFocus();
      onHoverRef.current?.(objByIdRef.current.get(id) ?? null);
    });
    cy.on('mouseout', 'node', () => {
      hoveredRef.current = null;
      applyFocus();
      onHoverRef.current?.(null);
    });
    cy.on('zoom', () => {
      onZoomChangeRef.current?.(cy.zoom());
    });
    cy.on('tap', 'node', (event) => {
      if (suppressTapRef.current) {
        suppressTapRef.current = false;
        return;
      }
      const id = event.target.id() as string;
      const now = performance.now();
      const last = lastTapRef.current;
      const isDouble = Boolean(last && last.id === id && now - last.at < 380);
      lastTapRef.current = isDouble ? null : { id, at: now };
      const obj = objByIdRef.current.get(id);
      if (!obj) return;
      if (isDouble) {
        // 双击（触屏双点）：居中并放大到该节点，同时打开详情。
        cy.animate({ center: { eles: event.target }, zoom: Math.max(cy.zoom(), 1.35), duration: 220 });
        onSelectRef.current(obj);
        return;
      }
      onSelectRef.current(obj);
    });
    cy.on('dblclick', (event) => {
      // 双击空白：复位视图（pan/zoom 归位）。
      if (event.target === cy) resetView();
    });
    cy.on('drag', 'node', (event) => {
      suppressTapRef.current = true;
      const node = event.target as cytoscape.NodeSingular;
      const position = node.position();
      draggedRef.current[node.id()] = { x: position.x, y: position.y };
    });
    cy.on('free', 'node', () => {
      setTimeout(() => {
        suppressTapRef.current = false;
      }, 80);
    });
    cy.on('grab', 'node', () => {
      container.style.cursor = 'grabbing';
    });
    cy.on('tapend', () => {
      applyFocus();
    });
    // 背景拖拽平移画布（大图浏览），不触发选择。
    cy.on('pan', () => {
      /* viewport 变化无需重算模型坐标 */
    });

    // 主题切换（html.dark）→ 重算调色板与样式表。
    const observer = new MutationObserver(() => {
      const nextPalette = readPalette(probe);
      paletteRef.current = nextPalette;
      cy.style(buildStylesheet(nextPalette));
      applyFocus();
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });

    return () => {
      observer.disconnect();
      probe.remove();
      probeRef.current = null;
      cyRef.current = null;
      delete (container as unknown as { __sgCy?: cytoscape.Core }).__sgCy;
      apiRefInternal.current = null;
      if (apiRef && apiRef.current === api) apiRef.current = null;
      cy.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2) 图数据 / 着色模式变化 → 重建元素 + cluster 播种 + 触发 worker 布局。
  useEffect(() => {
    const cy = cyRef.current;
    const probe = probeRef.current;
    if (!cy || !probe) return;
    const adjacency = new Map<string, Set<string>>();
    const objects = new Map<string, ShiguangObject>();
    for (const node of graph.nodes) {
      adjacency.set(node.id, new Set());
      objects.set(node.id, node.obj);
    }
    for (const edge of graph.edges) {
      adjacency.get(edge.source)?.add(edge.target);
      adjacency.get(edge.target)?.add(edge.source);
    }
    adjacencyRef.current = adjacency;
    objByIdRef.current = objects;
    // 清理已消失节点的拖拽锚点
    for (const id of Object.keys(draggedRef.current)) {
      if (!objects.has(id)) delete draggedRef.current[id];
    }

    const seed = seedClusterPositions(graph, widthRef.current, heightRef.current);
    const generation = ++layoutGenerationRef.current;
    rawLayoutRef.current = null;

    cy.batch(() => {
      cy.elements().remove();
      cy.add([
        ...graph.nodes.map((node) => buildNodeElement(node, colorMode, probe)),
        ...graph.edges.map((edge) => buildEdgeElement(edge, probe)),
      ]);
      cy.nodes().forEach((node) => {
        const point = draggedRef.current[node.id()] ?? seed[node.id()];
        if (point) node.position({ x: point.x, y: point.y });
      });
    });
    cy.resize();
    cy.viewport({ zoom: 1, pan: { x: 0, y: 0 } });
    applyFocus();
    reportMetrics({
      nodes: graph.nodes.length,
      edges: graph.edges.length,
      layoutMs: 0,
      engine: 'seed',
    });

    if (layoutTimerRef.current) clearTimeout(layoutTimerRef.current);
    layoutTimerRef.current = setTimeout(() => {
      layoutTimerRef.current = null;
      scheduleLayout(seed, generation);
    }, 24);

    return () => {
      if (layoutTimerRef.current) {
        clearTimeout(layoutTimerRef.current);
        layoutTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, colorMode]);

  // 3) 画布尺寸变化 → cy.resize + 重新 fit 布局坐标。
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.resize();
    const raw = rawLayoutRef.current;
    if (raw) {
      applyPositions(fitPositions(raw, width, height));
    } else {
      applyPositions(seedClusterPositions(graphRef.current, width, height));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, height]);

  // 4) 选中变化 → 只更新高亮态（不重算布局）。
  useEffect(() => {
    selectedRef.current = selectedObjectId;
    applyFocus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedObjectId]);

  // 5) worker 生命周期（懒创建，失败静默回退主线程布局）。
  useEffect(() => {
    if (typeof Worker === 'undefined') return;
    let worker: Worker | null = null;
    try {
      worker = new Worker(new URL('./ideaGraphLayout.worker.ts', import.meta.url), {
        type: 'module',
      });
      worker.addEventListener('error', () => {
        if (workerRef.current === worker) workerRef.current = null;
      });
      workerRef.current = worker;
    } catch {
      workerRef.current = null;
    }
    return () => {
      workerRef.current = null;
      worker?.terminate();
    };
  }, []);

  useEffect(
    () => () => {
      if (layoutTimerRef.current) clearTimeout(layoutTimerRef.current);
    },
    []
  );

  // 无障碍：画布整体可聚焦，方向键平移（Enter 打开当前选中）。
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const cy = cyRef.current;
    if (!cy) return;
    const step = event.shiftKey ? 80 : 32;
    const pan = cy.pan();
    if (event.key === 'ArrowLeft') cy.pan({ x: pan.x + step, y: pan.y });
    else if (event.key === 'ArrowRight') cy.pan({ x: pan.x - step, y: pan.y });
    else if (event.key === 'ArrowUp') cy.pan({ x: pan.x, y: pan.y + step });
    else if (event.key === 'ArrowDown') cy.pan({ x: pan.x, y: pan.y - step });
    else if (event.key === '+' || event.key === '=') zoomBy(1.25);
    else if (event.key === '-' || event.key === '_') zoomBy(0.8);
    else if (event.key === '0') resetView();
    else if (event.key === 'Escape') {
      hoveredRef.current = null;
      applyFocus();
      onHoverRef.current?.(null);
    } else return;
    event.preventDefault();
  };

  return (
    <div
      ref={containerRef}
      data-idea-graph-canvas
      data-idea-graph-engine="cytoscape"
      data-idea-graph-color-mode={colorMode}
      data-idea-graph-reduced-motion={prefersReducedMotion() ? 'true' : undefined}
      role="application"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      aria-label={`灵感知识图谱，${graph.nodes.length} 个节点，${graph.edges.length} 条边；滚轮缩放、空白处拖动平移、方向键平移、加减号缩放、0 适应视图，双击节点居中并打开详情`}
      className="h-full w-full touch-none select-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40"
    />
  );
}
