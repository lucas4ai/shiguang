/**
 * 数据视图共享设计 token（表 / 看板 / 卡片 / 图谱）。
 *
 * 目标（docs/design/data-view-components.md）：三种开源数据视图 —— TanStack Table
 * 驱动的表格、dnd-kit 驱动的看板、Cytoscape 驱动的图谱 —— 以及共享 CardView
 * 看起来是同一套设计语言：同一字号阶梯、同一圆角（卡片 rounded-lg）、同一
 * 边线（--sg-line / --sg-line-strong）、同一色板（surface / surface-muted /
 * accent / accent-soft / status-*）、同一交互态（hover 加边线、focus ring
 * accent/40、拖拽占位 opacity-40 + 虚线边、overlay 浮起 + 阴影）。
 *
 * 只组合既有 `src/design/designTokens.ts` 与 `src/index.css` 的 `--sg-*`
 * 变量，不引入任何新的颜色 / 字号 / 圆角数值。
 */

/** 卡片外壳（看板卡片 + CardView 卡片共用同一套外观）。 */
export const DATA_CARD = {
  /** 常态：surface 底、line 边、圆角 12px、内边距 12px、行间距 8px。 */
  base:
    'group relative flex w-full min-w-0 flex-col gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-2 text-left transition-colors',
  /** Item 105：紧凑密度卡片（内边距 8px、行间距 4px），沿用同一表面语言。 */
  baseCompact:
    'group relative flex w-full min-w-0 flex-col gap-1 rounded-lg border border-line bg-surface p-2 text-left transition-colors',
  /** 可交互卡片：hover 加强边线 + focus ring；cursor-pointer。 */
  interactive:
    'cursor-pointer hover:border-line-strong focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40',
  /** 拖拽中的原位占位（仍占位、降透明、虚线描边）。 */
  placeholder: 'opacity-40 border-dashed border-accent/50',
  /** 拖拽 overlay 卡片（跟随指针，浮起阴影 + accent 描边）。 */
  overlay:
    'rounded-lg border border-accent/50 bg-surface p-3 shadow-[var(--sg-shadow-popover)] ring-1 ring-accent/20 cursor-grabbing',
  /** 被强调（置顶 / 待处理等）时的弱强调底色。 */
  emphasis: 'border-accent/40 bg-accent-soft/30',
  /** 卡片标题：14px medium（与表格行标题一致），单行截断。 */
  title: 'min-w-0 truncate text-title font-medium text-ink',
  /** 卡片标题弱化态（已关闭 / 已取消：删除线 + 弱化 ink）。 */
  titleMuted: 'min-w-0 truncate text-title font-medium text-ink-muted line-through',
  /** 卡片辅助元信息行：12px muted、单行、不换行。 */
  meta: 'flex min-w-0 items-center gap-x-2 gap-y-1 overflow-hidden text-meta leading-4 text-ink-muted',
  /** 卡片内快捷操作按钮（始终可见；hover 仅强化）。 */
  action:
    'inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-meta font-medium leading-4 text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-40',
  /** 卡片内图标操作按钮（始终可见）。 */
  iconAction:
    'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-40',
} as const;

/** 看板列与看板画布。 */
export const DATA_BOARD = {
  /**
   * 横向滚动画布（列定宽 / 可选自适应填充）。
   * Item 105：去掉 `-mx-1 px-1` 负外边距，避免把画布撑得比内容区宽 8px 而在
   * 数据区下方多出一条横向滚动条（看板内双滚动条）。
   */
  scroll: 'flex items-start gap-3 overflow-x-auto pb-1 no-scrollbar',
  /** 响应式网格画布（列等分）。 */
  grid: 'grid items-start gap-3',
  /** 列外壳：与表格容器同一档圆角/边线，底色 canvas/60。 */
  column: 'flex min-w-0 flex-col gap-2 rounded-lg border border-line bg-canvas/60 p-2 transition-colors',
  /** 拖拽悬停命中的列：accent 边线 + accent-soft 微光。 */
  columnOver: 'border-accent/50 bg-accent-soft/20',
  /** 列头：标签 + 右侧计数。 */
  columnHeader: 'flex items-center justify-between gap-2 px-1 pt-0.5',
  /** 列计数：12px tabular。 */
  columnCount: 'text-meta leading-4 tabular-nums text-ink-muted',
  /** 列头图标按钮（新建「+」）。 */
  columnAction:
    'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-accent-soft hover:text-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40',
  /** 列内卡片栈。 */
  columnBody: 'flex min-h-2 flex-col gap-2',
  /** 空列占位。 */
  emptyColumn: 'rounded-md border border-dashed border-line/80 px-2 py-5 text-center text-meta text-ink-muted',
} as const;

/** 卡片网格（CardView）+ 通用卡片元素。 */
export const DATA_CARD_GRID = {
  /** 默认响应式列数：手机 1 / sm 2 / xl 3（笔记 / 剪藏 / 联系人 / 自定义对象一致）。 */
  grid: 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3',
  /** 卡内字段列表（自定义对象卡片：字段名 ↔ 值两列对齐）。 */
  fieldRow: 'flex items-baseline justify-between gap-3 text-meta leading-4',
  fieldLabel: 'shrink-0 text-ink-muted',
  fieldValue: 'min-w-0 truncate text-right text-ink-secondary',
  /** 空态 / 加载态占位（骨架卡片）。 */
  skeleton: 'h-[76px] animate-pulse rounded-lg border border-line bg-surface-muted/60',
} as const;

/** 表格共享 token（TanStack Table 版 ObjectTable 与本文件其它视图对齐）。 */
export const DATA_TABLE = {
  wrapper: 'overflow-hidden rounded-lg border border-line bg-surface',
  headRow: 'border-b border-line bg-surface-muted/40 text-meta text-ink-muted',
  headCell: 'px-3 py-2 text-left font-medium',
  bodyRow:
    'border-b border-line/70 transition-colors last:border-b-0 hover:bg-surface-muted/40 focus-visible:outline-none focus-visible:bg-surface-muted/50',
  cell: 'px-3 py-2 text-body text-ink-secondary',
} as const;
