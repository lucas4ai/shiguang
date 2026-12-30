import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Archive, GitBranch, Maximize2, Minus, Network, Plus, Search } from 'lucide-react';
import {
  SPEC_URNS,
  type IdeaMaturity,
  type ObjectRelation,
  type ShiguangObject,
} from '@shiguang/core';
import { ideaDisplayTitle } from '../../../components/idea/ideaMaturity';
import { STATUS_TONE_CLASS, STATUS_SEMANTICS } from '../../../design';
import { useObjectFieldConfig } from '../../../design/fieldConfig';
import { fieldConfigLabel, isFieldVisible } from '../../../utils/objectFieldConfig';
import { buildIdeaGraph } from './ideaGraph';
import { IdeaGraphCanvas, type IdeaGraphApi } from './IdeaGraphCanvas';
import { Tooltip, TooltipProvider } from '../../../components/ui/Tooltip';

type GraphColorMode = 'theme' | 'status';
type GraphStatusFilter = IdeaMaturity | 'all';
/** 图谱摘要里的一个配置驱动块（按数据级字段顺序排列）。 */
interface DetailItem {
  key: string;
  order: number;
  node: ReactNode;
}

const IDEA_STATUS_LABELS = STATUS_SEMANTICS[SPEC_URNS.IDEA];
const STATUS_FILTER_OPTIONS: ReadonlyArray<{ value: GraphStatusFilter; label: string }> = [
  { value: 'all', label: '全部状态' },
  ...(['spark', 'growing', 'ready', 'archived'] as const).map((status) => ({
    value: status,
    label: IDEA_STATUS_LABELS[status]?.label ?? status,
  })),
];

const EDGE_LEGEND: ReadonlyArray<{ label: string; color: string; dash?: string }> = [
  { label: '衍生', color: 'var(--sg-accent)' },
  { label: '引用', color: 'var(--sg-status-info)', dash: '2 3' },
  { label: '合并', color: 'var(--sg-status-danger)' },
  { label: '相关', color: 'var(--sg-ink-muted)', dash: '9 5' },
];

interface IdeaGraphViewProps {
  objects: readonly ShiguangObject[];
  relations: readonly ObjectRelation[];
  onSelect: (obj: ShiguangObject) => void;
  selectedObjectId?: string | null;
}

function GraphToolbarSegment({
  value,
  onChange,
  options,
  ariaLabel,
}: {
  value: string;
  onChange: (next: string) => void;
  options: ReadonlyArray<{ value: string; label: string }>;
  ariaLabel: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-line bg-surface p-0.5"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={`inline-flex h-10 items-center rounded-sm px-2.5 text-body transition-colors sm:h-[var(--control-height-md)] ${
              active
                ? 'bg-accent-soft font-medium text-accent'
                : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * 图谱容器：状态过滤 + 着色切换 + 归档折叠 + 节点摘要 + Cytoscape 画布
 * （开源图库渲染 + Web Worker 力导向布局，见 IdeaGraphCanvas.tsx）。
 * 遵守 object-ui-contract §4.4：页头/工具条固定，数据区由宿主 pane 唯一滚动；
 * canvas 自身定高不滚动，避免双滚动条。
 */
export function IdeaGraphView({
  objects,
  relations,
  onSelect,
  selectedObjectId,
}: IdeaGraphViewProps) {
  const [colorMode, setColorMode] = useState<GraphColorMode>('theme');
  const [statusFilter, setStatusFilter] = useState<GraphStatusFilter>('all');
  const [archivedCollapsed, setArchivedCollapsed] = useState(true);
  const [hoveredObj, setHoveredObj] = useState<ShiguangObject | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 960, height: 480 });
  const [zoom, setZoom] = useState(1);
  const [locateQuery, setLocateQuery] = useState('');
  const [locateMiss, setLocateMiss] = useState(false);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const canvasApiRef = useRef<IdeaGraphApi | null>(null);

  useEffect(() => {
    const shell = shellRef.current;
    if (!shell || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        setCanvasSize({ width: Math.max(width, 320), height: Math.max(height, 240) });
      }
    });
    observer.observe(shell);
    return () => observer.disconnect();
  }, []);

  const visibleObjects = useMemo(
    () =>
      objects.filter((obj) => {
        if (obj.spec_urn !== SPEC_URNS.IDEA || obj.deleted_at) return false;
        if (!archivedCollapsed) return true;
        return obj.payload?.status !== 'archived';
      }),
    [objects, archivedCollapsed]
  );

  const graph = useMemo(
    () =>
      buildIdeaGraph(visibleObjects, relations, {
        status: statusFilter === 'all' ? null : statusFilter,
      }),
    [visibleObjects, relations, statusFilter]
  );

  const clusterCount = graph.clusters.filter((cluster) => cluster.theme !== null).length;
  const archivedCount = objects.filter(
    (obj) =>
      obj.spec_urn === SPEC_URNS.IDEA &&
      !obj.deleted_at &&
      obj.payload?.status === 'archived'
  ).length;

  /** 悬停优先、其次当前选中节点：展开摘要（D2）。 */
  const detailObj =
    hoveredObj ??
    (selectedObjectId
      ? objects.find((obj) => obj.object_id === selectedObjectId && !obj.deleted_at) ?? null
      : null);
  const detailStatus = detailObj ? IDEA_STATUS_LABELS[String(detailObj.payload?.status)] : null;
  const detailContent =
    typeof detailObj?.payload.content === 'string'
      ? detailObj.payload.content.trim().replace(/\s+/g, ' ').slice(0, 100)
      : '';
  const detailTheme =
    typeof detailObj?.payload.theme === 'string' ? detailObj.payload.theme.trim() : '';
  const detailQuestion =
    typeof detailObj?.payload.next_question === 'string'
      ? detailObj.payload.next_question.trim().slice(0, 100)
      : '';

  // R13 数据级字段配置：图谱摘要只消费自己展示的字段（状态 / 主题 / 置顶 / 核心想法 /
  // 待验证问题）—— 可见性、显示名、顺序与表格 / 详情同源。
  const { config: ideaFieldConfig } = useObjectFieldConfig(SPEC_URNS.IDEA);
  const fieldVisible = (key: string) => isFieldVisible(ideaFieldConfig, key);
  const fieldOrder = (key: string) =>
    ideaFieldConfig[key]?.order ?? Number.MAX_SAFE_INTEGER;
  const detailMeta: DetailItem[] = [];
  if (detailStatus && fieldVisible('status')) {
    detailMeta.push({
      key: 'status',
      order: fieldOrder('status'),
      node: (
        <span
          key="status"
          className="inline-flex items-center gap-1"
          title={fieldConfigLabel(ideaFieldConfig, 'status')}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${STATUS_TONE_CLASS[detailStatus.tone]}`}
            aria-hidden="true"
          />
          {detailStatus.label}
        </span>
      ),
    });
  }
  if (detailTheme) {
    detailMeta.push({
      key: 'theme',
      order: fieldOrder('theme'),
      node: <span key="theme">#{detailTheme}</span>,
    });
  }
  if (detailObj && Boolean(detailObj.payload?.pinned_at) && fieldVisible('pinned_at')) {
    detailMeta.push({
      key: 'pinned_at',
      order: fieldOrder('pinned_at'),
      node: (
        <span key="pinned_at" title={fieldConfigLabel(ideaFieldConfig, 'pinned_at')}>
          置顶
        </span>
      ),
    });
  }
  detailMeta.sort((a, b) => a.order - b.order);
  const detailBlocks: DetailItem[] = [];
  if (detailContent && fieldVisible('content')) {
    detailBlocks.push({
      key: 'content',
      order: fieldOrder('content'),
      node: (
        <p
          key="content"
          className="mt-1 line-clamp-2 text-ink-secondary"
          title={fieldConfigLabel(ideaFieldConfig, 'content')}
        >
          {detailContent}
        </p>
      ),
    });
  }
  if (detailQuestion && fieldVisible('next_question')) {
    detailBlocks.push({
      key: 'next_question',
      order: fieldOrder('next_question'),
      node: (
        <p key="next_question" className="mt-1 truncate text-ink-muted">
          {fieldConfigLabel(ideaFieldConfig, 'next_question')}：{detailQuestion}
        </p>
      ),
    });
  }
  detailBlocks.sort((a, b) => a.order - b.order);

  return (
    <TooltipProvider delayDuration={240}>
    <section
      data-idea-graph-view
      className="flex min-h-0 min-w-0 flex-col gap-2 rounded-lg border border-line bg-surface"
      aria-label="灵感图谱"
    >
      <div
        data-idea-graph-toolbar
        className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line p-2 sm:gap-2 sm:p-2.5"
      >
        <GraphToolbarSegment
          value={colorMode}
          onChange={(next) => setColorMode(next === 'status' ? 'status' : 'theme')}
          options={[
            { value: 'theme', label: '按主题' },
            { value: 'status', label: '按状态' },
          ]}
          ariaLabel="图谱着色模式"
        />
        <GraphToolbarSegment
          value={statusFilter}
          onChange={(next) => setStatusFilter(next as GraphStatusFilter)}
          options={STATUS_FILTER_OPTIONS}
          ariaLabel="按成熟度筛选"
        />
        <Tooltip content={archivedCollapsed ? '把已归档灵感也放进图谱' : '折叠已归档灵感，减少干扰'}>
          <button
            type="button"
            onClick={() => setArchivedCollapsed((collapsed) => !collapsed)}
            aria-expanded={!archivedCollapsed}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-body font-medium text-ink-muted transition-colors hover:border-line-strong hover:bg-surface-muted hover:text-ink sm:h-[var(--control-height-md)]"
          >
            <Archive className="h-3.5 w-3.5" aria-hidden="true" />
            {archivedCollapsed ? `展开归档（${archivedCount}）` : '折叠归档'}
          </button>
        </Tooltip>
        <div
          role="group"
          aria-label="图谱缩放与视图"
          className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-line bg-surface p-0.5"
        >
          <Tooltip content="缩小（-）">
            <button
              type="button"
              onClick={() => canvasApiRef.current?.zoomOut()}
              aria-label="缩小图谱"
              className="inline-flex h-10 w-8 items-center justify-center rounded-sm text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40 sm:h-[var(--control-height-md)] sm:w-[var(--control-height-md)]"
            >
              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </Tooltip>
          <span
            data-idea-graph-zoom
            className="min-w-[42px] text-center text-meta tabular-nums text-ink-muted"
            aria-label={`当前缩放 ${Math.round(zoom * 100)}%`}
            title="滚轮 / 双指 / +/- 缩放；0 或「适应」复位"
          >
            {Math.round(zoom * 100)}%
          </span>
          <Tooltip content="放大（+）">
            <button
              type="button"
              onClick={() => canvasApiRef.current?.zoomIn()}
              aria-label="放大图谱"
              className="inline-flex h-10 w-8 items-center justify-center rounded-sm text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40 sm:h-[var(--control-height-md)] sm:w-[var(--control-height-md)]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip content="适应视图（0）：把所有节点收进画布并复位平移">
            <button
              type="button"
              onClick={() => canvasApiRef.current?.resetView()}
              aria-label="适应视图"
              className="inline-flex h-10 shrink-0 items-center gap-1 rounded-sm px-2.5 text-body text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40 sm:h-[var(--control-height-md)]"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              适应
            </button>
          </Tooltip>
        </div>
        <form
          role="search"
          aria-label="定位灵感节点"
          className="inline-flex h-10 shrink-0 items-center gap-1 rounded-md border border-line bg-surface px-2.5 sm:h-[var(--control-height-md)]"
          onSubmit={(event) => {
            event.preventDefault();
            const hit = canvasApiRef.current?.locateNode(locateQuery) ?? null;
            setLocateMiss(!hit && locateQuery.trim().length > 0);
          }}
        >
          <Search className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
          <input
            type="search"
            value={locateQuery}
            onChange={(event) => {
              setLocateQuery(event.target.value);
              setLocateMiss(false);
            }}
            placeholder="定位节点…"
            aria-label="定位灵感节点"
            aria-invalid={locateMiss || undefined}
            className="h-full w-24 min-w-0 bg-transparent text-label text-ink placeholder:text-ink-muted focus:outline-none sm:w-28"
          />
        </form>
        <span className="ml-auto inline-flex items-center gap-1.5 text-meta text-ink-muted tabular-nums">
          <Network className="h-3.5 w-3.5" aria-hidden="true" />
          {graph.nodes.length} 节点 · {graph.edges.length} 边
          {clusterCount > 0 ? ` · ${clusterCount} 主题簇` : ''}
        </span>
      </div>

      <div
        ref={shellRef}
        className="relative h-[min(64vh,620px)] min-h-[340px] min-w-0 overflow-hidden rounded-md border border-line bg-canvas"
      >
        {graph.nodes.length > 0 ? (
          <IdeaGraphCanvas
            graph={graph}
            width={canvasSize.width}
            height={canvasSize.height}
            colorMode={colorMode}
            selectedObjectId={selectedObjectId ?? null}
            onSelect={onSelect}
            onHover={setHoveredObj}
            apiRef={canvasApiRef}
            onZoomChange={setZoom}
          />
        ) : (
          <div
            data-idea-graph-empty
            className="flex h-full items-center justify-center px-4 text-center text-meta text-ink-muted"
          >
            <GitBranch className="mr-2 h-4 w-4" aria-hidden="true" />
            {objects.length === 0
              ? '暂无灵感：先记录一条灵感，再来看它的关联网络。'
              : '暂无命中节点：调整状态筛选或展开归档看看。'}
          </div>
        )}

        {graph.nodes.length > 0 && detailObj && (
          <div
            data-idea-graph-detail
            className="pointer-events-none absolute left-2 top-2 max-w-[280px] rounded-lg border border-line bg-material-strong p-2.5 text-meta shadow-sm"
          >
            <p className="truncate font-medium text-ink">{ideaDisplayTitle(detailObj)}</p>
            {detailMeta.length > 0 && (
              <div className="mt-1 flex flex-wrap items-center gap-2 text-ink-muted">
                {detailMeta.map((item) => item.node)}
              </div>
            )}
            {detailBlocks.map((item) => item.node)}
          </div>
        )}

        {graph.nodes.length > 0 && (
          <div
            data-idea-graph-legend
            className="pointer-events-none absolute bottom-2 left-2 flex flex-wrap items-center gap-2 rounded-md border border-line bg-material-strong px-2 py-1 text-meta text-ink-muted"
          >
            {EDGE_LEGEND.map((item) => (
              <span key={item.label} className="inline-flex items-center gap-1">
                <svg width="14" height="4" aria-hidden="true">
                  <line
                    x1="0"
                    y1="2"
                    x2="14"
                    y2="2"
                    stroke={item.color}
                    strokeWidth="1.5"
                    strokeDasharray={item.dash}
                  />
                </svg>
                {item.label}
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
    </TooltipProvider>
  );
}
