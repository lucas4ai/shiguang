# 灵感知识图谱视图：设计决策（参考 Obsidian Graph View）

> 日期：2026-12-28　状态：已定稿
> 范围：灵感（idea）的关联可视化视图。**只做视图与关联语义的补全，不动 schema、不新建存储**（见文末边界）。

## Context

灵感的天然形态是片段：一个念头、一次对话里的启发、一个待验证的点。它的价值不在于单条记录，而在于**彼此串联**——一个灵感衍生出另一个、两个灵感互相印证、一个成型后吸收了多个零散火花。串起来之后，才能看清哪些念头在成长、哪些已经可以独立成篇。

shiguang 已经有支撑这张网的数据基础：

- 灵感对象 v1（`packages/spec/schemas/idea.v1.json`）承载片段本体：`title` / `content` / `trigger_context` / `status`（`spark → growing → ready → archived`）/ `next_question`。
- 关联对象**不放在 payload，而是走共享的 `relations` store**（`ObjectRelation: src_id / dst_id / kind / actor_kind / created_at`），现有 `RelationKind` 已含 `derived_from / related_to / references / merged_into` 等。

也就是说，"节点"和"边"都已存在，缺的只是一个把它们**可视化成网**的视图。参考 Obsidian Graph View 的双链图谱交互，为灵感补一个知识图谱视图。

## Decision

### D1 视图定位：灵感关联网络，不是通用全对象图谱

- 该视图是**灵感专属**的关联网络视图，节点仅为 idea，边仅为涉及 idea 的 relations。不做跨全部对象的全局图谱，避免图过大糊成一团、也与 `objects` / `GlobalCalendarView` 等视图职责不重叠。
- 作为灵感类型页的一个视图，与列表视图并列，沿用现有 `ViewSwitcher`（列表 / 看板 / 时间轴）的切换框架，新增"图谱"一个入口。

### D2 节点与着色：用 status 表达成长阶段

- **节点 = idea**，节点上展示标题，悬停/选中展开摘要。
- **按 `status` 着色**，与 Obsidian 按标签/类型着色对齐，一眼分辨成长阶段：
  - `spark` 火花（低饱和、弱化）
  - `growing` 孵化中（中饱和）
  - `ready` 独立篇（高亮、醒目）
  - `archived` 已归档（去色/置灰，默认可折叠）
- 置顶（`pinned_at`）节点加角标，与列表的置顶语义一致。

### D3 边与语义：复用 kind，补灵感专属关联类型

- 边直接读现有 `relations`，按 `kind` 区分含义，**不新建关联存储**：
  - `derived_from`：衍生关系（父 → 子，方向性）
  - `references`：引用/支撑（可双向）
  - `merged_into`：合并（被合并 → 目标）
  - `related_to`：一般相关
- **待补灵感语义 kind**（需 owner 确认后扩展 `RelationKind`，仍走 relations store，不改 idea payload）：
  - `evidence_of`（互相印证）：两个灵感互相支撑。
  - `expands`（延伸）：一个灵感是另一个的延伸展开。
- 不同 kind 用不同线型/颜色区分，避免整张图是一堆无差别连线。

### D4 交互：对齐 Obsidian Graph View

- **点击节点** → 跳该灵感详情页（复用现有详情页与 `Esc` 返回焦点）。
- **选中节点** → 高亮其所有关联边与相邻节点（Obsidian 的 hover/click highlight 范式），其余节点淡出。
- **拖拽** → 手动调整节点位置，位置作为视图本地状态（不写入 schema，刷新后可重排，不引入持久化复杂度）。
- **多选 + 操作** → 选中两个以上节点可建关联、或对同主题节点触发合并（走现有 `merged_into` + `mergeObjectScopedPayload` 合并路径）。

### D5 过滤与布局

- **过滤**：按 `status`、按时间范围（创建/`pinned_at`）、按标签（若有）过滤，图自动重算并只保留命中节点及其关联边。
- **布局**：先用**力导向 / 聚类图**起步；节点多时按主题或 status 聚类分组，避免连线交叉成麻。归档节点默认折叠，减少干扰。

### D6 实现路径：先画网，再补语义

- **阶段一（零数据改动）**：直接用现有 `relations` 渲染关联网络，跑通节点着色、点击跳转、悬停高亮。验证串联体验，不新增 kind。
- **阶段二**：按需补灵感语义 kind（D3 的 `evidence_of` / `expands`），再做多选合并、聚类与过滤交互。

### D7 灵感专属字段方案

字段仍存于 idea payload（`packages/spec/schemas/idea.v1.json`），关联继续走 relations store，**不新建存储**。

| 字段 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `title` | string | 必填 | 灵感标题 |
| `content` | string | 必填 | 核心片段（crdt 合并） |
| `status` | enum `spark\|growing\|ready\|archived` | `spark` | 成长阶段，结构着色依据 |
| `trigger_context` | string | — | 来源场景，辅助判断主题 |
| `next_question` | string | — | 待验证的点 |
| `theme` | string | — | **新增**：主题标签，图谱聚类分组的键 |
| `maturity_score` | number | `0` | **新增**：成长量化，用于排序/筛选/强调 |
| `related_ids` | string[] | `[]` | **新增**：便捷索引；关联目标仍以 relations 为准 |
| `pinned_at` | ISO 时间 | `null` | 置顶，节点重点强调 |
| `reminder_at` | ISO 时间 | `null` | 提醒 |

关联语义（边）走 relations，补 `evidence_of`（互相印证）、`expands`（延伸）两种 kind，不入 payload。

### D8 色彩规范：结构层 + 强调层，不单调且突出重点

分两层着色，避免整张图单调，同时让重点可被快速识别：

- **状态色（结构层）**：`spark → growing → ready → archived` 用由浅到深的色阶，表达成长进度（参考 Capacities 按类型着色）。这是"结构"，一眼看出哪些在成长。
- **主题色（强调层）**：按 `theme` 着色，同主题同色、不同主题区分（参考 Obsidian 按标签着色）。这是"内容"，把散落灵感按主题归成簇。
- **重点强调**：`pinned_at` 置顶节点加描边/光晕；`ready` 高饱和且节点放大；`maturity_score` 越高，节点尺寸/亮度再提一档，形成"重点 > 成长 > 一般"的视觉层级。
- **叠加与切换**：默认按 `theme` 着色，提供"按状态着色"视图内切换（参考 Obsidian 着色模式切换）。状态用**色阶**、主题用**色相**，两者区分，避免混色看花。
- **降噪**：`archived` 节点去色置灰、默认折叠。

## 参考产品

- **Obsidian Graph View（主参考）**：双链知识图谱标杆，节点着色、悬停高亮相邻、按标签/状态过滤、搜索定位的交互最值得对齐。
- Logseq / Roam：大纲式双链，适合灵感"片段串联"的心智模型。
- Heptabase：白板式可视化整理，适合把零散灵感摊开再连。

## 实现方案

### 接入点：作为 IdeaView 的第三个视图

- `IdeaView`（`src/features/idea/IdeaView.tsx`）当前已有 `table` / `board` 两个 `IdeaViewMode`，`IDEA_VIEWS` 直接加 `{ id: 'graph', label: '图谱', icon: Network }`，`IdeaViewMode` 扩为 `'table' | 'board' | 'graph'`。
- 复用现有 `useObjectView(SPEC_URNS.IDEA, IDEA_VIEWS)` 与 `ViewSwitcher`，切换逻辑、持久化（`shiguang_view_...`）、视图进入动画全部自动生效，无需改动。
- 图谱所需的节点（`objects`）和边（`relations`）**已经由 `IdeaViewProps` 传入**：`objects` 即灵感列表，`relations` 已是该页可用的关联数据。阶段一零新增数据请求。

### 组件拆分

- **`IdeaGraphView.tsx`**（`src/features/idea/graph/`）：图谱视图容器。接收 `objects` / `relations` / `onSelect` / `selectedObjectId`，内部管理布局状态与着色切换，渲染 `<IdeaGraphCanvas>` + 顶部工具条（着色切换、过滤、缩放）。
- **`IdeaGraphCanvas.tsx`**：纯渲染层。用 SVG 绘制节点与边（不引第三方图算法库，力导向布局用轻量自实现或 `d3-force`，节点规模在个人灵感量级下足够）；负责悬停高亮、点击、拖拽重排。
- **`ideaGraph.ts`**：纯函数工具（与 `ideaFlow.ts` 同风格，可单测）。负责由 `objects + relations` 构建图模型：`buildIdeaGraph(objects, relations) → { nodes, edges }`，含过滤、聚类分组、边方向归一。不引 React。
- **`ideaGraphColor.ts`**：着色规范（D8）的实现——状态色阶、主题色相、重点强调的取值与判定，供 canvas 与工具条共用。

### 数据流

1. `IdeaView` 按 `viewMode === 'graph'` 渲染 `<IdeaGraphView objects={filtered} relations={relations} ... />`，过滤沿用现有 `FILTERS`（status 过滤）结果。
2. `IdeaGraphView` 用 `useMemo` 调 `buildIdeaGraph(objects, relations)` 得到 `{ nodes, edges }`；过滤变化时自动重算。
3. 边筛选：只保留两端都在当前节点集合内的 relations，按 `kind` 映射线型/颜色（D3）。
4. 交互回写：拖拽位置存组件本地 state（不持久化）；建关联/合并复用现有 `relations` 写入路径与 `merged_into` + `mergeObjectScopedPayload`，通过既有 `onSaveField` / scope 操作，不改数据层。

### 着色与交互落点

- 着色切换：工具条一个 `segmented`，`主题 / 状态`，对应 D8 两层，`ideaGraphColor` 提供取值。
- 悬停高亮：`IdeaGraphCanvas` 内维护 `hoveredId`，命中节点的相邻边与节点高亮，其余降透明度（Obsidian 范式）。
- 点击跳详情：复用现有 `onSelect`；有 `selectedObjectId` 时（详情页内嵌）走 `onOpenObjectById`。
- 拖拽：`pointerdown/move/up` 改节点坐标，节点数多时默认折叠 `archived` 降噪。

### 测试与校验

- `ideaGraph.test.ts`：覆盖 `buildIdeaGraph` 的边筛选、方向归一、聚类分组、空图。
- `ideaGraphColor.test.ts`：覆盖状态色/主题色/重点强调的判定。
- `pnpm check`（tsc + 全量 + vite build）必须通过；图谱视图遵循 `object-ui-contract.md` 4.4 布局（`main` 为唯一滚动容器，工具条固定、canvas 在内容区滚动）。

## 边界与不做

- **不改 idea schema、不新建存储**：节点和边都复用现有数据，图谱只是这些数据的另一种可视化。
- **不做跨全部对象的全局图谱**，不做知识库级推理/自动建边（自动串联留待后续，避免误连）。
- **拖拽位置不做持久化**，保持视图本地状态，降低存储与冲突复杂度。
- 需 owner 拍板后再动 `RelationKind` 扩展；其余视图、交互可先按阶段一推进。
