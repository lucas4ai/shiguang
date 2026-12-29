# 数据视图组件（表格 / 看板 / 卡片 / 图谱）统一选型与实测（R12）

> 关联文档：[ui-kit.md](./ui-kit.md)（全站控件基座与组件清单）、
> [typography.md](./typography.md)（R12 笔记类字号阶梯与阅读列宽）、
> [idea-graph-view.md](./idea-graph-view.md)（图谱语义）、
> [../object-ui-contract.md](../object-ui-contract.md)（§4.4 布局铁律）。
>
> 实测原始数据：[r12-perf.json](./r12-perf.json)（`scripts/perf-cdp.mjs` 生成）；
> 截图：`docs/design/ui-r12-shots/`。

## 0. 结论（TL;DR）

| 视图 | 共享组件 | 交互基座（license） | 首屏体积影响（gzip） | 状态 |
| --- | --- | --- | --- | --- |
| 表格 | `ObjectTable`（各对象只传列定义） | TanStack Table v8（MIT）由并行任务 Item 66 落地；本轮修复列配置主列恒首位 | 见 Item 66 报告 | 组件已共享；TanStack 化 Item 66 |
| 看板 | **`src/components/shared/Board.tsx`**（本轮新增） | `@dnd-kit/core` + `@dnd-kit/sortable`（MIT，合计 ~14KB gzip） | 首屏 +14KB 左右（并入共享 vendor） | ✅ 5 个对象看板全部换用 |
| 卡片视图 | **`src/components/shared/CardView.tsx`**（本轮新增） | 原生语义元素（零依赖） | 0（复用了看板/卡片 token） | ✅ 笔记 / 剪藏 / 联系人 / 自定义对象换用 |
| 图谱 | `src/features/idea/graph/IdeaGraphView` + `IdeaGraphCanvas`（单对象专属视图） | **Cytoscape.js 3.35.1**（MIT，441KB raw / **~138KB gzip 懒加载**）+ 内置 `cose` 力导向在 Web Worker 执行 | **0**（React.lazy 切到「图谱」才下载） | ✅ 手写 SVG 力导向下线 |
| 通用弹层/提示 | `shared/Popover`（自研定位引擎，保留）+ `ui/Tooltip`/`ui/Dialog`（Radix，懒加载） | `@radix-ui/react-tooltip` / `react-dialog` / `react-tabs`（MIT） | **0**（`vendor-radix` 分组仅懒加载） | Tooltip/Dialog 已用；其余见 ui-kit.md |

- 首屏初始 JS：改前 `1,521,158 B / gzip 441,906 B` → 改后 `1,566,495 B / gzip 459,381 B`
  （**+45,337 B raw / +17,475 B gzip，+4.0%**），图谱（Cytoscape）+ Radix 全部在按需 chunk 里。
- 所有视图接入约定：**只传数据与字段/列配置，不写布局与外壳**（见 §4）。

## 1. 选型对比与理由

### 1.1 看板拖拽：`@dnd-kit`（选中） vs `pragmatic-drag-and-drop` vs `react-beautiful-dnd`

| 候选 | License | 体积（unpacked / 估算 gzip） | React 19 | 结论 |
| --- | --- | --- | --- | --- |
| **`@dnd-kit/core` 6.3.1 + `@dnd-kit/sortable` 10.0.0 + `@dnd-kit/utilities` 3.2.2** | MIT | 1.06MB unpacked（core）→ 实测打包 ~14KB gzip | ✅ peer `react >=16.8` | **选中**：`PointerSensor` / `TouchSensor`（长按 220ms 8px 容差）/ `KeyboardSensor`（空格拿起、方向键换列、空格/回车放下、Esc 取消）+ 内置中文 `announcements` 无障碍播报；`DragOverlay` 带拖拽浮层；活跃卡以外的卡片可 `memo` 跳过重渲染；纯 React 状态机，无全局单例 |
| `@atlaskit/pragmatic-drag-and-drop` | Apache-2.0 | 多包（core + hitbox + auto-scroll + react-beautiful 适配层），实际 ~15–25KB gzip | ✅ | 性能好，但原生 HTML5 DnD 在触屏 / 键盘无障碍上需自建适配，团队无既有经验，弃 |
| `react-beautiful-dnd` | Apache-2.0 | ~30KB gzip | ❌ 已归档 / 不兼容 React 18+ StrictMode | 弃 |
| 自研 pointer 拖拽 | — | 0 | — | 无障碍（键盘/播报）与触屏长按都要重造，弃 |

保留能力：拖拽换列即换状态并持久化（走既有对象写路径：待办 `onSetTodoStatus`、任务 `onSetState`、灵感 `onSetMaturity`）；
卡片内 checkbox / 子任务展开 / 标签 / 优先级 / 截止 / 快捷流转按钮全部保留且**始终可见**；
列计数、空列、筛选/搜索后拖拽、点击进详情、键盘可达、移动端长按拖拽。

### 1.2 图谱：Cytoscape.js（选中） vs Sigma.js/graphology vs @xyflow/react vs @antv/g6

| 候选 | License | 体积（unpacked / gzip） | 力导向 / 大图 | 结论 |
| --- | --- | --- | --- | --- |
| **Cytoscape.js 3.35.1** | MIT | 5.8MB unpacked；实测打包 vendor chunk **441KB raw / 138KB gzip（懒加载）**，布局 worker chunk 444KB raw / 139KB gzip（独立 worker 线程，不占主线程解析成本之外的首屏） | 内置 `cose` 力导向（可无头运行于 Web Worker）；canvas 渲染，数百节点流畅；内置拖拽 / 点击 / 悬停 / pan / zoom / pinch；`line-style: dashed/dotted`、箭头、overlay 光晕原生支持 | **选中**：语义（边虚线/箭头/置顶光晕/邻域高亮）几乎一一对应，迁移最平滑；`headless: true` 让同一套布局可直接搬进 Worker |
| Sigma.js 4 + graphology | MIT | sigma ~180KB raw；graphology + forceatlas2-worker 另计 | WebGL 最强（万级），但边虚线不是原生能力（要写自定义 edge program），文字标签绘制需自管 | 虚线/箭头语义要重写，弃 |
| @xyflow/react 12 | MIT | ~200KB raw | DOM 节点 + SVG 边，200–300 节点时每次拖拽重排 DOM/SVG 成本高；力导向需再引 d3-force | 是节点编辑器而非知识图谱，弃 |
| @antv/g6 5 | MIT | ~1MB+ raw（含布局/渲染整包） | canvas/webgl 能力全，但 API 体量大、中文文档为主，包体积与心智成本最高 | 弃 |

保留语义：节点 = idea、按 status / 主题色相着色（`ideaGraphColor`，色相覆盖 0–359）、5 主题簇扇区播种 + `cose`
中心成环聚类、悬停摘要卡 + 邻域高亮（其余 0.22 透明度）、点击进详情、拖拽节点（不误触详情）、置顶光晕 +
ready 放大 + maturity 尺寸档位、边图例（衍生/引用/合并/相关）、过滤/搜索后图同步、深浅色实时切换。
新增基础图谱交互：滚轮/双指/按钮缩放（档位显示 + 重置）、空白拖动平移、适应视图（fit）、定位节点、
双击节点居中并打开详情、双击空白复位、键盘（方向键平移、`+/-` 缩放、`0` 适应、`Esc` 清高亮）。
图谱区域内滚轮只缩放画布（`pageScrollBefore=0 → pageScrollAfter=0`，不与页面滚动冲突）。

### 1.3 卡片视图：CardView（新增共享组件，零新依赖）

`CardView` 提供网格 + 卡片外壳（圆角/边线/内边距/hover/focus ring/键盘 Enter·Space/点击进详情）+ 两种用法：

- **配置式**（自定义对象 / 通用对象）：`getTitle` + `fields:[{ key, label, render }]` + `getTags`（最多 4 行字段 + 标签行）；
- **富卡片**（笔记 / 剪藏 / 联系人）：`renderCard(item)` 只写正文，外壳与网格由 `CardView` 统一。

替代掉 4 份各自手写的卡片网格 + `<button>/<article>` 外壳 + 键盘处理。

### 1.4 虚拟滚动 / 瀑布流（评估与阈值）

| 场景 | 方案 | 阈值与现状 |
| --- | --- | --- |
| 表格 | TanStack Virtual（`@tanstack/react-virtual`）随 Item 66 的 TanStack Table 落地（不改 `ObjectTable.tsx` 避免与并行任务冲突） | 本轮实测 1008 行首屏渲染 875ms；虚拟化建议阈值 **>100 行**（Item 66 批次） |
| 看板 | 列内**分批渲染**（「显示更多」按钮，每批 `pageSize=60`）+ 卡片正文按条目引用缓存 + `memo` 外壳 | 本轮已落地：1008 卡时 DOM 仅 240 卡（4 列 × 60）+ 4 个「显示更多」，切视图 442ms；阈值 **>60 卡/列** |
| 卡片网格 | 分批渲染（同一 `pageSize` 约定；masonry 仅卡片视图需要，且当前无不等高图片瀑布流需求） | 计划中（P1，CardView 预留 `pageSize` 扩展点） |
| 时间线 / 审计 | 分批 / 虚拟滚动 | 计划中（P2） |

> masonry 不用于表格/看板（网格对齐更利于扫读），仅卡片视图在出现大量不等高图片卡片时再启用（CSS columns / 虚拟 masonry）。

## 2. 依赖与体积（新增）

| 依赖 | 版本 | License | unpacked | 首屏 gzip | 使用位置 |
| --- | --- | --- | --- | --- | --- |
| `@dnd-kit/core` | 6.3.1 | MIT | 1.07MB | 与 sortable/utilities 合计 ~14KB（共享 vendor） | `shared/Board.tsx` |
| `@dnd-kit/sortable` | 10.0.0 | MIT | 264KB | 同上（仅用 `sortableKeyboardCoordinates`） | 同上 |
| `@dnd-kit/utilities` | 3.2.2 | MIT | 19KB | 同上 | 传递依赖 |
| `cytoscape` | 3.35.1 | MIT | 5.8MB | **0 首屏**（`IdeaGraphView` lazy chunk 441KB raw / 138KB gzip；布局 worker 444KB raw / 139KB gzip） | `idea/graph/IdeaGraphCanvas.tsx` + `ideaGraphLayout.worker.ts` |
| `@radix-ui/react-tooltip` | 1.5.3 | MIT | — | **0 首屏**（`vendor-radix` 分组，随图谱/`?` 弹窗懒加载） | 图谱工具条轻提示 |
| `@radix-ui/react-dialog` | 1.3.8 | MIT | — | 同上（`?` 快捷键总表按需加载） | `shared/ShortcutHelp.tsx` |
| `@radix-ui/react-tabs` | 1.2.8 | MIT | — | 0（ui kit API，待迁移使用） | `components/ui/Tabs.tsx` |
| `@types/cytoscape` | 3.31.0 | MIT | dev | — | 类型 |

首屏初始 JS（entry + `<link rel=modulepreload>` 全部 JS，gzip）：

| 构建 | raw | gzip | 说明 |
| --- | --- | --- | --- |
| 基线 `1998beb`（R11） | 1,521,158 B | 441,906 B | 手写 SVG 图谱在首屏包里 |
| 本轮（R12） | 1,566,495 B | **459,381 B** | +4.0% gzip：看板 dnd-kit + Board/CardView 代码 + 图谱拆分省回主包 |

`vite.config.ts` 新增 `vendor-radix` 分组（`@radix-ui/*`、`@floating-ui/*` 等）确保 Radix 不进首屏共享 vendor chunk。

## 3. 视图类型 → 组件盘点表

| 视图类型 | 组件 | 使用对象 | 本轮状态 |
| --- | --- | --- | --- |
| 表格 | `shared/ObjectTable`（各对象传 `columns`） | 待办 / 笔记 / 视觉 / 灵感 / 任务 / 剪藏 / 账单 / 日程 / 联系人 / 自定义对象 | 共享（TanStack 化见 Item 66；本轮未改 `ObjectTable.tsx`） |
| 看板 | **`shared/Board`**（各对象传 `columns` + `renderCard` + `onMove`） | 待办（`TodoBoardCard`）/ 任务（`TaskBoard` + `TaskBoardCard`）/ 灵感（`IdeaBoardCard`）/ 账单（`BillView`）/ 日程（`EventView`） | ✅ 全部换用；旧自写列/卡片外壳已删（`ObjectCard` 的 `compactBoard` 分支不再被待办看板使用；`IdeaCard.tsx` 已删除） |
| 卡片视图 | **`shared/CardView`**（`fields` 配置式 或 `renderCard` 富卡片） | 笔记（`NotesView`）/ 剪藏（`ClipCardBody`）/ 联系人（`ContactCardBody`）/ 自定义对象（`GenericObjectView`） | ✅ 4 处换用 |
| 图谱 | `idea/graph/IdeaGraphView` + `IdeaGraphCanvas` + `ideaGraphLayout.worker` | 仅灵感（单对象专属视图，不强行通用；主题簇/成熟度语义绑定 idea） | ✅ Cytoscape 化 + 基础图谱交互 |
| 网格 / 时间线（视觉） | `MediaView` 自有网格 + `MediaTile` + `MediaLightbox` | 视觉（单对象） | 待统一（P2：可复用 `CardView` 网格 + 共享 lightbox 基座） |
| 日历（月/周） | `components/calendar/{Calendar,WeekGrid}` + `GlobalCalendarView` | 平台级日历（单实例） | 保留自研（性能与移动手势已实测，见 `bench-calendar-month.ts`；后续评估 FullCalendar） |
| 活动/审计时间线 | `ActivityTimelineView` / `HistoryView` / `RawEntries` 等 | 历史 / 详情 | 待统一（P2） |
| 详情页骨架 | `shared/DetailScaffold` + `ObjectPageShell` + `NoteBodyPanel` | 各对象详情 | 已共享；R12 更新阅读字号/列宽（见 typography.md） |
| 移动端行降级列表 | 各对象内 `data-*-table-cards` 的手写紧凑行 | 待办 / 灵感 / 剪藏 / 联系人 / 自定义 | 待统一（P2：抽 `CompactRowList`，见 ui-kit.md） |
| 通用控件 | 见 [ui-kit.md](./ui-kit.md) 全量清单 | 全站 | 分批统一 |

自写看板实现清理结果：`TaskBoard` 72→75 行、`TodoView` 看板段 ~100 行删至 ~45 行、`IdeaView` 看板段 ~60 行删至 ~35 行、
`BillView` 看板段 ~95 行删至 ~65 行、`EventView` 看板段 ~85 行删至 ~55 行；`IdeaCard.tsx`（~190 行）删除；
新增共享 `Board.tsx`（~490 行，含拖拽/键盘/触屏/浮层/分批/无障碍）+ `boardUtils.ts`（~75 行）+ `CardView.tsx`（~210 行）。
净效果：布局/拖拽/外壳只有一份实现。

## 4. 统一 props 约定（新对象接入照着传，不再写新实现）

```ts
// 表格（既有）
<ObjectTable columns={ObjectTableColumn[]} rows={T[]} rowKey={...} onRowOpen={...} />
// 看板
<Board
  ariaLabel="按状态分列的待办看板"
  columns={[{ id, label, ariaLabel?, aside?, action?, items, emptyText? }]}
  getId={(item) => item.object_id}
  getItemLabel={(item) => title}            // a11y 播报
  onOpen={(item) => openDetail(item)}       // 点击 / Enter
  onMove={(item, from, to) => persist(item, to)}  // 缺省 = 只读看板（不可拖）
  renderCard={(item) => <CardBody/>}        // 只写正文，外壳统一
  layout="scroll" | "grid"; gridClass?; columnWidthClass?; pageSize?: 60
/>
// 卡片视图
<CardView
  items={T[]} getId getLabel onOpen
  fields={[{ key, label, render }]} getTitle getTags maxFields={4}   // 配置式
  // 或 renderCard={(item) => <RichBody/>}                          // 富卡片
/>
```

## 5. 设计 token 映射（`src/design/dataView.ts`）

| Token | 值（组合既有 token） | 表格 | 看板 | 卡片 | 图谱 |
| --- | --- | --- | --- | --- | --- |
| 外壳 | `rounded-lg border border-line bg-surface` | `DATA_TABLE.wrapper` | `DATA_BOARD.column`（`bg-canvas/60`） | `DATA_CARD.base`（`p-3`） | 画布 `rounded-md border-line bg-canvas` |
| 行/卡片标题 | `text-title`（R12 15/22, 500） | 单元格 primary `font-medium text-ink` | `DATA_CARD.title` | `DATA_CARD.title` | 节点标签 12px `ink-secondary` |
| 元信息 | `text-meta`（12/16） | 次要列 / 表头 | `DATA_CARD.meta`（单行 12px muted） | 字段行 `DATA_CARD_GRID.fieldRow` | 图例 / 工具条 12px |
| hover | 边框 `line → line-strong` + `bg-surface-muted/40` | `DATA_TABLE.bodyRow` | 卡片 `DATA_CARD.interactive`（`hover:border-line-strong`） | 同左 | 节点 hover：邻域高亮 + 摘要卡 |
| focus | `ring-1 ring-accent/40` | 行 focus-visible 底色 | 卡片 / 按钮 `focus-visible:ring-1 ring-accent/40` | 同左 | 画布 `focus-visible:ring-1` |
| 拖拽态 | — | — | 原位 `DATA_CARD.placeholder`（opacity-40 + 虚线 accent/50）；浮层 `DATA_CARD.overlay`（accent 边 + `--sg-shadow-popover`）；命中列 `DATA_BOARD.columnOver` | — | 拖拽节点实时跟随（Cytoscape grab/drag），松手后保留位置 |
| 空态 | `text-meta text-ink-muted` + 虚线框 | 表格 emptyText | `DATA_BOARD.emptyColumn` | 宿主 `EmptyState` | 居中 `GitBranch` + 文案 |
| 禁用 | `opacity-40 cursor-not-allowed` | — | `DATA_CARD.action` disabled | — | — |

三者共用同一套字号阶梯（typography.md R12）、同一圆角（`rounded-lg` 卡片）、同一描边色（`--sg-line` /
`--sg-line-strong`）、同一 focus ring（`accent/40`）、同一色板（surface / canvas / accent / status-*），
所以表格、看板、卡片、图谱看得出是同一套设计语言。

## 6. 统一交互约定

| 行为 | 表格 | 看板 | 卡片 / 图谱 |
| --- | --- | --- | --- |
| 点击 | 行点击进详情 | 卡片点击进详情（拖拽不误触：PointerSensor 6px 位移阈值 + 拖后 60ms 抑制 click） | 卡片点击进详情；图谱节点单击进详情 |
| 键盘 | Tab 聚焦行，Enter 打开 | Tab 聚焦卡片 → **空格拿起** → ←/→ 换列 → **空格/回车放下** → Esc 取消；**Enter 打开详情**；aria-live 中文播报 | 卡片 Tab + Enter/Space；图谱画布聚焦后方向键平移、`+/-`、`0`、`Esc` |
| hover | 行底色 | 卡片边框强化 + 操作按钮始终可见（hover 仅强化，不是唯一可见途径） | 卡片边框强化；图谱邻域高亮 + 摘要卡 |
| 选中 | — | 拖拽中 `data-board-dragging` / 命中列 `data-board-column-over` | 图谱 `selected` 类 + 邻域高亮 |
| 空态 | 表格占位文案 | 虚线空列「暂无」/ 列专属文案 | 宿主 EmptyState / 图谱空态 |
| 加载 | — | 分批「显示更多（还有 N 张）」 | 图谱 `Suspense` 骨架「正在加载图谱…」 |
| 移动端 | 行降级为紧凑卡片 | 触屏长按 220ms（8px 容差）拖拽；列横向滚动；`touch-action: manipulation` | 卡片整卡可点；图谱双指缩放 / 单指拖节点 / 空白拖动平移 |

## 7. 看板：待办卡片改版（owner 追加项）

改前（旧 `ObjectCard compactBoard`，见 `todo-board-light-before.png`）：标题换行 2 行、截止/优先级/子任务进度条/
笔记/标签/锁定计数堆成 4–6 行，操作按钮 `sm:opacity-0 group-hover:opacity-100`（悬浮才出现）；列内卡片高度不一。

改后（`TodoBoardCard` + 共享 `Board`，见 `todo-board-light-after.png` / `todo-board-dark-after.png`）：
- **三行结构**：① checkbox + 单行标题（超长截断 + `title` 全文）+ 右侧截止；② 单行元信息：优先级 / 子任务 `x/y` +
  细进度条（点开才展开子任务，默认折叠）/ 最多 2 个标签 + `+N`；③ 常显操作行（开始 / 完成 / 重开 + 取消图标）。
- 人工锁定计数不再进看板卡片（保留在表格列与详情）；段落式 `notes` 不进看板卡片。
- 操作按钮**始终可见**（触屏与键盘同样可达），hover 只做底色强化。
- 视觉统一：外壳走 `DATA_CARD`（`rounded-lg border-line bg-surface p-3`，与表格行同字号 `text-title` 15px / `text-meta` 12px）。

拖拽持久化映射：

| 对象 | 列 = | 拖拽持久化 | 只读原因 |
| --- | --- | --- | --- |
| 待办 | `payload.status`（open / in_progress / done / cancelled） | `onSetTodoStatus` | — |
| 任务 | `payload.status`（queued / awaiting_approval / running / completed / failed） | `onSetState` | — |
| 灵感 | `payload.status`（spark / growing / ready / archived） | `onSetMaturity` | — |
| 账单 | 派生状态（unpaid / overdue / paid / cancelled） | 不启用拖拽 | 视图仅传 `onMarkPaid`，无通用状态写入口；overdue 是派生值不是可写状态 |
| 日程 | 时间桶（今天 / 即将 / 已过） | 不启用拖拽 | 分桶由 `start_at` 相对时间派生，换桶≠改状态 |

## 8. 图谱架构（Cytoscape + Worker）

- **渲染/交互**：`IdeaGraphCanvas.tsx` 持有 Cytoscape 实例；节点 `data(fill/stroke/size/label)` 从
  `ideaGraphColor` + `nodeEmphasis` 计算，颜色经探针元素把 `var(--sg-*)` / `hsl()` 解析成浏览器计算的 `rgb()`
  （Cytoscape 不接受 CSS4 空格 `hsl()`，否则整条样式被丢弃 → 掉色）；`MutationObserver(html.class)` 监听深浅色切换重建样式表。
- **布局**：`ideaGraphLayout.ts` 纯函数做「主题簇扇区播种」(`seedClusterPositions`) + `fitPositions`；
  `ideaGraphLayout.worker.ts` 在 Web Worker 里跑 Cytoscape 内置 `cose`（`randomize:false` 从播种位置 relax，
  `numIter` 按节点数 420/300/180/140），主线程先立刻画播种位置，worker 回填后平滑就位；worker 不可用/报错时回退主线程同参 `cose`。
- **度量**：容器 `data-graph-nodes/edges/layout-ms/layout-engine` + 自定义事件 `idea-graph:layout`（浏览器实测/自动化用）；
  `el.__sgCy` 为只读 QA 钩子。
- **性能**：见 §9。

## 9. 性能预算与实测（`docs/design/r12-perf.json`，headless Chrome 159 / 1440×900，本地 prod 构建）

| 场景 | 实测 | 预算 | 结论 |
| --- | --- | --- | --- |
| 表格 1008 行 切换挂载 | 875 ms（DOM 行 ×2：桌面表格 + 移动端降级卡片） | ≤1000 ms | 通过；虚拟化建议随 Item 66（>100 行） |
| 表格 1008 行 搜索过滤（输入 → 222 行命中） | 184 ms | ≤250 ms | 通过 |
| 看板 1008 卡 切换挂载（分批 60/列 → 240 卡） | 442 ms | ≤600 ms | 通过 |
| 看板 1008 卡 拖拽帧间隔（跨 2 列，35 步） | 84 帧 · avg **19.6 ms** · p95 33.4 ms · >33ms 4 帧 · >50ms 3 帧 | avg ≤25ms、p95 ≤35ms | 通过（拖拽跨列时 4 次 >33ms = 乐观换列重排） |
| 看板滚轮滚动 | 45 帧 · avg 19.6 ms · p95 33.4 · >33ms 2 帧 | p95 ≤35ms | 通过 |
| 看板「显示更多」 | 240 → 300 卡 250ms 内 | ≤400ms | 通过 |
| 图谱 226 节点 / 438 边 布局 | worker **633–743 ms**（主线程播种 <5ms 先出图）；26 节点 / 39 边 **14–16 ms** | worker ≤1000ms，主线程不阻塞 | 通过 |
| 图谱切换挂载（lazy chunk 已下载） | 931 ms（含 Cytoscape 初始化 + 226 节点首绘） | ≤1200ms | 通过 |
| 图谱拖拽节点帧间隔 | 64 帧 · avg 26.6 ms · p95 33.6 ms · >33ms 11 帧 · >50ms 2 帧 | avg ≤33ms | 通过（~38fps 拖拽重绘 canvas） |
| 图谱滚轮缩放 | zoom 1.00 → 1.18（4 格），页面 `scrollTop` 0 → 0 | 缩放生效且不滚动页面 | 通过 |
| 图谱按钮缩放 / fit | 缩小 0.94 → 放大 1.18 → 适应 0.89（档位标签 89%） | 生效 | 通过 |
| 图谱平移 | pan (61,19) → (161,-41)（空白拖动） | 生效 | 通过 |
| 图谱定位节点 | 输入「压测灵感 #42」→ zoom 1.25 + 摘要卡显示命中 | 生效 | 通过 |
| 内存（JS heap used） | 表格 23.2 MB · 看板 37.8 MB（240 卡 DOM）· 图谱 45.0 MB（含 cytoscape + worker 回填） | ≤80 MB | 通过 |

> 说明：rAF 帧间隔在 headless 前台页测得（~60Hz 基准 ≈16.7ms/帧）；Orca 后台标签页 rAF 被浏览器节流到 ~1fps，
> 不可用于帧率测量，故性能脚本用独立 headless Chrome 跑（`scripts/perf-cdp.mjs`）。

压测数据脚本：`scripts/seed-perf-stress.ts`（`--todos 1000 --ideas 200`，前缀 `perf_*`，`--clean` 清理）；
演示数据：`scripts/seed-board-demo.ts`（待办 / 任务 / 长文笔记）。

## 10. 回归与测试

- 单测：`shared/boardUtils.test.ts`（乐观跨列重排、目标列缺失回退、落点解析、pending 优先）、
  `idea/graph/ideaGraphLayout.test.ts`（簇扇区播种确定性/落在画布内/同簇更近、fitPosition 缩放居中/退化输入、迭代数随规模递减）；
  既有 `ideaGraph.test.ts` / `ideaGraphColor.test.ts` / `ideaGraphDemo.test.ts` 全通（建模与着色语义未变）。
- `pnpm check` 全绿（见交付说明）。
- 浏览器实测（本地 prod 构建 + 演示数据）：待办看板拖拽换列并持久化（API 回读 `status` 变更 + `version_hlc` 更新）、
  拖拽中浮层/占位态、任务看板、灵感看板、图谱（主题/状态着色、悬停摘要与邻域高亮、深浅色、缩放/平移/fit/定位/拖节点）、
  笔记长文阅读、`?` 快捷键对话框（Radix Dialog：Esc 关闭）、0 应用控制台错误（仅 Cytoscape 提示自定义 wheel 灵敏度——已改回默认值消除）。

## 11. 截图（`docs/design/ui-r12-shots/`）

| 文件 | 内容 |
| --- | --- |
| `todo-board-light-before.png` / `todo-board-dark-before.png` | 改前 · 旧自写待办看板（卡片高、信息换行、操作 hover 才显示） |
| `todo-board-light-after.png` / `todo-board-dark-after.png` | 改后 · 共享 Board + 精简 TodoBoardCard（操作常显） |
| `todo-board-drag-overlay.png` | 拖拽中：accent 浮层卡片 + 目标列虚线占位 + 命中列高亮 |
| `todo-board-light-after-drag.png` | 拖拽落位并持久化后（未开始 4→3 / 进行中 2→3，列头计数同步） |
| `task-board-light.png` | 任务看板（5 态列 + 列头「+」+ 卡片流转按钮） |
| `idea-board-light.png` | 灵感看板（4 成熟度列 · 网格布局） |
| `idea-graph-light-theme.png` / `idea-graph-dark-theme.png` | 图谱 · 按主题（5 主题簇）· 浅/深色 |
| `idea-graph-light-status.png` / `idea-graph-dark-status.png` | 图谱 · 按状态（火花/孵化中/可立项）· 浅/深色 |
| `idea-graph-light-hover.png` | 图谱悬停：摘要卡 + 邻域高亮（其余压暗） |
| `idea-graph-200nodes-before-zoom.png` | 226 节点 / 438 边（压测数据）缩放前 100% |
| `idea-graph-zoomed-in.png` | 按钮放大到 182%（档位显示 + 定位输入框） |
| `idea-graph-panned.png` | 空白拖动平移后 |
| `idea-graph-fit-reset.png` | 「适应」复位后（100% / pan 0,0） |
| `note-longform-light.png` | 笔记长文阅读（R12 排版：16px / 1.75 / 727px 阅读列） |
| `shortcut-dialog-radix.png` | `?` 快捷键总表（Radix Dialog 基座） |

## 12. 遗留 / 后续

1. **表格虚拟化**：属 Item 66（TanStack Table + `@tanstack/react-virtual`，阈值 >100 行）；本轮未改 `ObjectTable.tsx`。
2. **移动端行降级列表**：6 处 `data-*-table-cards` 仍手写（P2 抽 `CompactRowList`）。
3. **视觉网格/时间线**：`MediaView` 可复用 `CardView` 网格 + 共享 lightbox 基座（P2）。
4. **看板列内排序**：当前顺序由各自排序规则派生（拖拽只换列不换序）；如需手动排序需引入 `@dnd-kit/sortable` 的 sortable item + 持久化 `rank` 字段。
5. **图谱**：小地图/缩略图、右键菜单、图的增量布局（当前每次筛选重建图并重跑 worker 布局，>200 节点约 0.6–0.7s 可接受）。
