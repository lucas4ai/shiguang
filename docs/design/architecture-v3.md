# 拾光 Shiguang — 共享组件与复用架构 v3.0（architecture-v3.md）

**版本**：v3.0（Item 132，规范先行）
**配套规范**：`docs/design/design.md` v3.0（数值 / 组件 anatomy / 禁止用法以 design.md 为唯一权威；本文件只回答「代码怎么组织、怎么复用、怎么迁移」）。
**基线**：本地 `main`（含 item 104–131，R31 审计报告 `docs/design/ui-audit-r31.md`）。
**性质**：本文档只做架构设计与迁移计划，**不含业务代码改动**（`src/` / `server/` 未改）。

---

## 0. 目的、约束与非目标

### 0.1 目的

1. **一份实现**：视图一套 `DataView`、右侧栏一套 `DetailPanel` 家族、输入一套 `ScopeComposer`、拖拽一套 `DragHandle/DropIndicator`、侧栏一套 `AppSidebar`。
2. **对象只给 schema**：9 个对象页从「各写 ~900 行视图代码」收敛为「一份 `ObjectViewSchema` + 一个 `<ObjectPage>` 壳」。
3. **可迁移**：所有已有用户偏好（列顺序/隐显、看板偏好、排序、筛选、视图、抽屉宽度、侧栏状态）**不丢失**，键值有兼容读取与一次性迁移。
4. **可分阶段派工**：每个阶段可独立 `pnpm check` + CDP 实测 + 回滚。

### 0.2 约束

| 约束 | 说明 |
| --- | --- |
| 零新依赖 | 只用现有 React 19、Tailwind 4、`lucide-react`、`@shiguang/core`、`@tanstack/react-table`（R12 授权）、`@dnd-kit/core`·`sortable`·`utilities`（已用于 `Board.tsx`）、`cytoscape`（懒加载，仅灵感图谱） |
| 共享层所有权 | `src/App.tsx` 导航骨架、`src/components/shared/*`、`src/design/*` 由基础设施 worker 独占修改（`object-ui-contract.md` §6）；对象 worker 只改自己的适配文件 |
| 服务端 | `@shiguang/core` 必须相对路径引用；**不改** `/api/repo` 路由（视图偏好走既有通用 `meta` 通道 `repository.getMeta/setMeta`，服务端无需改动）；不改检索派生状态 |
| 质量门 | 每阶段 `pnpm check` 全绿（`tsc --noEmit` + 全量单测 + `vite build`）+ 对应 CDP 脚本 + 截图存档 |
| 规范先行 | 任何新数值先写 design.md（§32 登记），再写代码 |

### 0.3 非目标

- 不重做对象数据模型 / schema 字段（`docs/schema-*.md` 不动）。
- 不改 AI 路由 / 分流链路 / `ScopeActionHandler` 语义（`object-ui-contract.md` §4.3）。
- 不做多用户 / 离线同步 / 虚拟化（表格 >100 行虚拟滚动排在数据量验证之后，见 `data-view-components.md` §1.4）。
- 不改灵感图谱渲染（Cytoscape 保持，仅共享工具栏 token 与 `fieldDisplay`）。

---

## 1. 现状问题梳理（重复实现清单）

### 1.1 总览

| 维度 | 现状 | 量化 |
| --- | --- | --- |
| 对象页视图代码 | 9 个 `*View.tsx` 各自手写：列定义、移动端卡片列表、ObjectTable、Board、CardView、AppFlowy 六视图接线、QuickAdd 渲染 | 10 文件合计 **5,159 行**（见 §1.2） |
| 视图数据呈现 | 仅 `NotesView` / `GenericObjectView` 传富列；其余走 `defaultFieldValueGetter` raw 值 | 9 对象 × 6 视图，**R31 P0-1** |
| 对象内新建输入 | `ObjectQuickAdd` × 9 + `TodoQuickAdd` × 1（共用 `QuickAddShell`） | 10 处接入，3 个组件文件 |
| 右侧栏 | `ObjectWorkspace` 一套 + `TaskDetailView` / `IdeaDetailView` / `MediaDetail` 三套自写 | R31 P0-2 |
| 左侧栏 | hover 展开半透明覆盖 + 分区标题/分组导致垂直位移 | R31 P2-1 + Owner 反馈 |
| 样式漂移 | `--sg-space-5/6/8` = 24/24/24、composer radius 15、设置按钮 25–27、figcaption 11px、3 处 `dark:text-slate-950` | R31 P1-1 / P2-2 / P2-3 |

### 1.2 视图层重复（9 对象页 + 视图框架）

| 文件 | 行数 | 其中重复内容（行号） |
| --- | ---: | --- |
| `src/features/TodoView.tsx` | 921 | 列构建 `buildTodoColumns` :100–；看板列 `boardColumns` :452；移动端卡片 `data-todo-table-cards` :601；`<ObjectTable>` :657；`renderBoard` :673–；`<TodoQuickAdd>` :607；`<AppFlowyViewContent>` :902；`useObjectFilters` :409；`SortSelect` :752 |
| `src/features/NotesView.tsx` | 520 | `<ObjectQuickAdd>` :113；`noteColumns` :249；移动卡片 :346；`<AppFlowyViewContent>` :469；`<CardView>` :493；`<ObjectTable>` :507 |
| `src/features/bill/BillView.tsx` | 568 | `<ObjectQuickAdd>` :96；`billColumns` :233；移动卡片 :342；`<ObjectTable>` :383；`renderBoard` :395 + `<Board>` :410；`<AppFlowyViewContent>` :544 |
| `src/features/event/EventView.tsx` | 554 | 移动卡片 :107；`eventColumns` :157；`<ObjectTable>` :260；`<ObjectQuickAdd>` :284；`renderBoard` :376 + `<Board>` :386；`<AppFlowyViewContent>` :510 |
| `src/features/clip/ClipView.tsx` | 509 | `<ObjectQuickAdd>` :115；`clipColumns` :199；移动卡片 :287；`<ObjectTable>` :327；`<AppFlowyViewContent>` :473；`<CardView>` :492 |
| `src/features/contact/ContactView.tsx` | 661 | `buildContactColumns` :204–；`contactColumns` :421；`<CardView>` :451；`<ObjectQuickAdd>` :338；移动卡片 :592；`<ObjectTable>` :642；`<AppFlowyViewContent>` :547 |
| `src/features/idea/IdeaView.tsx` | 621 | `<ObjectQuickAdd>` :162；`ideaColumns` :242；移动卡片 :328；`<ObjectTable>` :409；`renderBoard` :442 + `<Board>` :458；`<AppFlowyViewContent>` :577 |
| `src/features/task/TaskView.tsx` | 514 | `<ObjectQuickAdd>` :141；`taskColumns` :279；移动卡片 :361；`<ObjectTable>` :385；`<AppFlowyViewContent>` :491；`<TaskBoard>`（`src/components/task/TaskBoard.tsx`） |
| `src/features/media/MediaView.tsx` | 435 | `<ObjectQuickAdd>` :129；自有图片网格 + Lightbox；`<AppFlowyViewContent>` :415 |
| `src/features/custom/GenericObjectView.tsx` | 415 | `<ObjectQuickAdd>` :95；`customColumns` :181；`<AppFlowyViewContent>` :311；`<CardView>` :342；移动卡片 :372；`<ObjectTable>` :398 |

**视图框架重复（六视图层）**

| 位置 | 问题 |
| --- | --- |
| `src/features/views/AppFlowyViewContent.tsx` :84–443 | 六视图渲染集合（table :183 / gallery :198 / list :262 / feed :315 / timeline :389）；**通用列 render :106–129 直接输出 `getFieldValue` 原值**（R31 P0-1 根因）；时间线 chip 用 `text-meta` 12px :395–425 |
| `src/features/views/AppFlowyViewContent.tsx` :112–127 | 通用 `ObjectTableColumn` 由 `filterFields` 生成（含派生「已逾期」） |
| `src/features/views/appFlowyViewModel.ts` :86–99 | `defaultFieldValueGetter` → `objectFilterValue`（raw value）；:82 `APPFLOWY_VIEWS_META_KEY = 'appflowy_views_v1'`；:24–35 六类型含 `grid`（与原生表格重复实现） |
| `src/features/views/AppFlowyViewControls.tsx` :106–849 | `AppFlowySortBuilder` :106 / `AppFlowyFilterBuilder` :214 / `AppFlowyViewSettingsPanel` :345 / `AppFlowyViewActions` :555 / `AppFlowyViewToolbar` :768；三处 `dark:text-slate-950` :271 / :479 / :675 |
| `src/features/views/useAppFlowyViews.ts` :110–243 | 视图集合读写（meta `appflowy_views_v1`）、模块级缓存 |
| `src/components/shared/useObjectFilters.tsx` :97 | 派生筛选项 `overdue: '已逾期'` 与数据字段混用同一 `fields` 列表 |
| `src/components/shared/ObjectTable.tsx` | 表格本体（列配置/列宽手柄/排序 UI），**列宽手柄已有**（可复用其手势模型）；无列重排、无行拖拽 |
| `src/components/shared/Board.tsx` + `boardUtils.ts` | 看板（dnd-kit，PointerSensor 6px / TouchSensor 220ms / KeyboardSensor，`DragOverlay`），**拖拽手势基座已有**；各对象自写 `renderCard` + 列推导 |
| `src/components/shared/CardView.tsx` | 画廊/卡片网格基座 | 
| `src/design/dataView.ts` :16–94 | `DATA_CARD / DATA_BOARD / DATA_CARD_GRID / DATA_TABLE` token |

### 1.3 对象内 QuickAdd（内联输入）

| 位置 | 说明 |
| --- | --- |
| `src/components/shared/QuickAddShell.tsx` :48–130 | 内联输入外壳；:114 `focus:outline-none` 且外壳无 `focus-within` 环（R31 P1-2） |
| `src/components/shared/ObjectQuickAdd.tsx` :71– | 通用对象内联输入 |
| `src/components/todo/TodoQuickAdd.tsx` :29– | 待办内联输入 |
| 接入点（9+1） | `TodoView.tsx:607`、`NotesView.tsx:113`、`BillView.tsx:96`、`EventView.tsx:284`、`ClipView.tsx:115`、`ContactView.tsx:338`、`IdeaView.tsx:162`、`TaskView.tsx:141`、`MediaView.tsx:129`、`GenericObjectView.tsx:95` |

### 1.4 右侧栏（DetailPanel 家族）

| 位置 | 问题 |
| --- | --- |
| `src/components/shared/DetailPanel.tsx` | `DetailPanelBody` :12 / `Section` :26 / `Props` :75 / `Prop` :79（`layout='stack'` :93）/ `StickyFooter` :107 / `Actions` :147 / `TitleField` :275 / `OverflowMenu` :347 / `DangerZone` :403 —— 无字段拖拽，无 `FieldList` |
| `src/features/ObjectWorkspace.tsx` :1119–1130 | 短字段两两包 `.sg-detail-prop-grid` 并强制 `layout="stack"`（R31 P0-2 根因之一）；:1603 `renderDrawerFieldRows` → `DetailPanelProps`；:846–858 待办保留独立 `DetailPanelProps` 分支（与通用分支产生混排） |
| `src/utils/detailPanelWidth.ts` :28 / :108 | `twoColumnMinWidth: 460`（< 默认 400 → 永不两列）；`isDetailPanelNarrow` |
| `src/index.css` :3769–3793 | `--sg-detail-*` token（label 76 / row 32 / pad 16 / gap 24 / textarea 108 / drawer 400）；:3906–3909 行网格；:3888–3903 stack 行样式；:4642–4644 窄面板强制单列 |
| `src/components/task/TaskDetailView.tsx` :521–540 | 自写分区（执行目标 / 摘要 / 产物 / 日志），无 `.sg-detail-prop` |
| `src/components/idea/IdeaDetailView.tsx` :452–475 | 自写分区（灵感正文 / 触发场景 / 下一步问题） |
| `src/components/media/MediaDetail.tsx` :100 / 210 / 221 | 自写空态 / 画面描述 / OCR |
| `src/features/calendar/CalendarDayPanel.tsx` | 日历右栏（已复用 `DetailScaffold` / `DetailPanelBody` / `Section`，宽度走 `--sg-calendar-day-panel-w` 共享偏好） |
| `src/components/shared/DetailScaffold.tsx` / `DetailPanelResizer.tsx` | 44px 顶栏 / 宽度拖拽手柄（已有，可复用） |

### 1.5 左侧栏 / 记录页 / 日历 / 样式

| 位置 | 问题 |
| --- | --- |
| `src/components/ProgressiveSidebar.tsx` :187–467 | 折叠态 hover 展开：内联分组展开 + 分区标题显示导致项垂直位移（Owner 反馈）；内层 `sg-material` 82% 半透明 + blur（R31 P2-1）；:199 `aside` 宽 64、:216 内层绝对定位覆盖层；:39–44 宽 180–340 默认 216；:452 双击复原 |
| `src/index.css` :246 / :966 | `.sg-material` 材质（hover 覆盖层复用 → 叠字） |
| `src/App.tsx` :6879–6894 | `view === 'capture'` 恒 `items-center justify-center`（R31 P0-4）；:6932 `ScopeComposer` 位置 |
| `src/features/home/HomeDigestPanel.tsx` :61–292 | digest 列（:114 `data-home-digest`、:127 事实区、:129 今日、:247 最近）—— 无「待处理 / AI 结果」独立块，信息层级未定义 |
| `src/features/GlobalCalendarView.tsx` :1066 / 1073 / 1160 / 1164 / 1228 | `data-global-calendar` / toolbar / stage / main / panel-slot（几何已达标 item128） |
| `src/components/calendar/WeekGrid.tsx` | 无首屏工作时段滚动；窄列事件块硬截断（R31 P1-4） |
| `src/index.css` :297–299 | `--sg-space-5/6/8` 全 = 24px（§7 应为 20/24/32） |
| `src/index.css` :2028 | `.sg-composer-card { border-radius: 15px }`（非档位） |
| `src/index.css` :3724–3726 / :3738–3752 | `.sg-settings-btn` 无 min-height（25–27px）；`.sg-settings-input` 12px + 仅边框变色 |
| `src/components/shared/SearchInput.tsx` :159 | 输入 `text-label`（12px） |
| `src/index.css` :1497–1501 | `.markdown-body figcaption/.meta` 用 `--fs-11`（应 12） |
| `src/index.css` :2881–2889 / :4395–4403 / :4427–4429 | 移动设置开关 `row-reverse + width:100%`（P0-3）；设置分组标题 12px（P1-3）；设置按钮 38px（P1-3） |
| `src/index.css` :3561–3574 | `.sg-mobile-composer-fab` 居中 56px，bottom 压 Tab Bar（P1-6） |
| `src/design/designTokens.ts` :81 / `src/components/SchemaFieldEditor.tsx` :304 | 陈旧注释「13px 正文基准」「body 13/20」 |

### 1.6 根因总结

1. **没有「视图基座」**：数据查看层被拆成 `ObjectTable` + `Board` + `CardView` + `AppFlowyViewContent`（自带一套 hex 渲染）+ 对象页各写列定义/移动卡片。
2. **没有「显示格式化层」**：字段值 raw 直出，六视图靠「传富列」的特例（只有 note/custom 传了）。
3. **右侧栏「统一」写成了「两套行布局 + 三套自写抽屉」**：窄面板一刀切 stack，且阈值 460 > 默认 400。
4. **样式数值多处双源**：文档 6 档 / 实现 6 档基本对齐，但间距/圆角/焦点环/移动端覆盖散落，没有 v3 token 总表。
5. **交互状态写在页面里**：hover 展开的展开/位移在 `ProgressiveSidebar` 内部耦合；记录页对齐写死在 `App.tsx`。

---

## 2. 目标共享组件树

### 2.1 目录树（目标结构）

```
src/
├─ utils/
│  ├─ fieldDisplay.ts            # ★ v3 显示格式化层（纯函数，无 React）
│  ├─ fieldOrder.ts              # ★ v3 字段顺序模型（spec 级 + view 级合并）
│  ├─ viewConfigMigration.ts     # ★ v3 视图配置迁移（appflowy_views_v1 → data_views_v2）
│  └─ viewConfig.ts              # ★ v3 ViewConfig 类型 / 默认值 / 校验
├─ design/
│  ├─ v3Tokens.ts                # ★ v3 新增 token（拖拽 / chip / 侧栏 / 视图 / 移动）
│  ├─ dataView.ts                # 保留并扩展（DATA_VIEW_* 语义类名）
│  ├─ designTokens.ts / uiKit.ts # 既有（同步 §7 纠正值）
│  └─ useObjectView.ts           # 保留（当前视图 id 持久化）
├─ components/
│  ├─ dataview/                  # ★ v3 视图体系（唯一实现）
│  │  ├─ DataView.tsx            # 外壳 + 配置协调 + 拖拽上下文
│  │  ├─ DataViewTabs.tsx        # 视图标签条（切换/新增/重命名/复制/删除/溢出）
│  │  ├─ DataViewToolbar.tsx     # 统一工具栏（排序/筛选/字段/分组/密度/卡片尺寸）
│  │  ├─ DataViewTable.tsx       # 表格（列重排/列宽/行重排/分组行/移动卡片降级）
│  │  ├─ DataViewBoard.tsx       # 看板（跨列拖拽/列内排序/列折叠/分批）
│  │  ├─ DataViewGallery.tsx     # 画廊（封面 + 标题 + 摘要 + 标签 + meta）
│  │  ├─ DataViewList.tsx        # 列表（40/56 行）
│  │  ├─ DataViewFeed.tsx        # 动态（时间倒序）
│  │  ├─ DataViewTimeline.tsx    # 时间线（日期轴 + 泳道 + 横向滚动指示）
│  │  ├─ DataViewFieldConfig.tsx # 字段配置（显隐/顺序拖拽/宽度/派生字段过滤）
│  │  ├─ DataViewSortPanel.tsx   # 排序面板（≤3 级）
│  │  ├─ DataViewFilterPanel.tsx # 筛选面板（条件组 + 关键词）
│  │  ├─ DataViewEmpty.tsx       # 空态（无数据 / 筛选后空 / 看板空列）
│  │  ├─ DataViewFieldCells.tsx  # kind → 单元格/徽标/标签 渲染映射（调 fieldDisplay）
│  │  ├─ DragHandle.tsx          # ★ 拖拽手柄（唯一图标 GripVertical 14）
│  │  ├─ DropIndicator.tsx       # ★ 落位指示线 / 目标容器高亮
│  │  ├─ useDataViewDrag.tsx     # ★ 统一手势（6px/220ms/60ms 抑制/Esc/自动滚动/播报）
│  │  ├─ useDataViewPrefs.ts     # ★ 视图配置读写（meta + localStorage）
│  │  └─ index.ts
│  ├─ shared/
│  │  ├─ DetailPanel.tsx         # 扩展：DetailPanelFieldList（字段拖拽排序）
│  │  ├─ DetailScaffold.tsx      # 保留（44 顶栏 / 唯一滚动容器）
│  │  ├─ DetailPanelResizer.tsx  # 保留（宽度拖拽）
│  │  ├─ SidebarFlyout.tsx       # ★ 折叠态子项 flyout（§27）
│  │  ├─ ScopeComposer.tsx       # 保留（唯一创建入口；推荐字 chips 按 §22.5）
│  │  └─ …（既有 ObjectTable / Board / CardView 在阶段 2–3 由 DataView 收编后退役或改为内部实现）
│  ├─ ProgressiveSidebar.tsx     # 改：垂直位不变铁律 + 不透明覆盖层 + flyout
│  └─ Calendar… / features/GlobalCalendarView.tsx  # 改：右栏同源（已达标）+ 右键/键盘/周视图
├─ features/
│  ├─ ObjectPage.tsx             # ★ v3 通用对象页壳（页头 + DataView + composer）
│  ├─ <obj>/<Obj>Schema.ts       # ★ 每对象一份 ObjectViewSchema（只描述数据，不写布局）
│  ├─ <obj>/<Obj>View.tsx        # 瘦身为：useObjects + buildSchema + <ObjectPage/>
│  ├─ views/                     # 退役为薄适配（useAppFlowyViews → useDataViewPrefs 兼容层）
│  └─ home/RecordPage.tsx        # ★ v3 记录页（4 块 + composer）
└─ features/calendar/CalendarDayPanel.tsx  # 保留（DetailPanel 家族之一）
```

### 2.2 组件契约：props / 状态 / 持久化键

| 组件 | Props（核心） | 自持状态 | 持久化 |
| --- | --- | --- | --- |
| `DataView<T>` | `schema: ObjectViewSchema<T>`；`rows: T[]`；`views: ViewConfig[]`；`activeViewId`；`onActiveViewChange`；`onViewsChange`；`onOpen(item)`；`onMutate(patch)`；`readOnly?`；`loading?` | 拖拽上下文（`dragging | null`、`dropTarget`）、工具栏弹层开合、筛选关键词（本地受控） | 视图集合 → `data_views_v2`（meta）；当前视图 → `shiguang_view_<urn>`；排序/筛选 → 视图级 `sort/filter` 或 `shiguang_sort_<urn>` / `shiguang_filters_<urn>` |
| `DataViewTabs` | `views`、`activeId`、`onSelect`、`onCreate/onRename/onDuplicate/onDelete` | 溢出菜单开合、重命名字 | — |
| `DataViewToolbar` | `schema`、`view`、`onViewChange(patch)`、`density`、`cardSize`、`filterCount`、`sortCount`、`onOpenPanel` | 当前面板 | 写回 `view` |
| `DataViewTable` | `schema`、`rows`、`view`、`onViewChange`、`onOpen`、`onReorderRows(ids)`、`onOpenFieldConfig`、`selectable?` | 列拖拽/列宽拖拽/行拖拽的局部态（ghost、宽度预览、指示线位置） | `view.fields.order/widths`、`view.manualOrder`、`view.density` |
| `DataViewBoard` | `schema`、`rows`、`groupField`、`view`、`onMove(item, fromCol, toCol, index)`、`onOpen`、`pageSize=60` | DragOverlay / 目标列 / 占位 | 跨列 → `onMutate`（对象字段写路径）；列内顺序 → `manualOrder`；列折叠 → `view.collapsedColumns`（兼容旧 `shiguang_board_<urn>`） |
| `DataViewGallery` | `schema`、`rows`、`view`、`onOpen`、`cardSize` | — | `view.cardSize` / `fields.order` |
| `DataViewList` | `schema`、`rows`、`view`、`onOpen`、`onReorderRows` | 行拖拽 | `manualOrder` |
| `DataViewFeed` | `schema`、`rows`、`dateField`、`limit=50` | — | `view.dateField` |
| `DataViewTimeline` | `schema`、`rows`、`dateField`、`laneField?`、`scale`、`onReschedule?`、`onOpen` | 横向滚动位置（保留） | `view.dateField` |
| `DataViewFieldConfig` | `schema.fields`（**已过滤 derived**）、`view.fields`、`onChange` | 拖拽排序局部态 | `view.fields.order/hidden/widths` |
| `DataViewSortPanel` / `DataViewFilterPanel` | `schema`、`filterOnlyFields`（派生项）、`value`、`onApply` | 草稿条件 | `view.sort` / `view.filter`（内置视图回写 `shiguang_sort_/filters_<urn>`） |
| `DragHandle` | `label`、`size='sm'|'md'`、`onPointerDown`、`onKeyDown`、`alwaysVisible?`、`disabled?` | — | — |
| `DropIndicator` | `axis: 'x'|'y'`、`position`（px/区间）、`span`（长度）、`targetBorder?` | — | — |
| `useDataViewDrag` | `axis`、`threshold`、`onMove(delta)`、`onDrop()`、`onCancel()`、`announce` | pointer/keyboard 会话、自动滚动 rAF | — |
| `DetailScaffold` | `title`、`presentation: 'drawer' | 'sheet' | 'calendar'`、`onClose`、`onBack`、`actions`、`footer` | — | — |
| `DetailPanelBody / Section` | `children`、`divided?`、`title`、`count`、`icon` | — | — |
| `DetailPanelFieldList`（★新增） | `fields: { key; label; content }[]`、`order`、`onReorder(keys)`、`draggable=true`、`onResetOrder?` | 拖拽会话（拿起的 key、落位 index、指示线 y） | 写 `shiguang_field_order_v1[specUrn]` |
| `DetailPanelProp` | `label`、`children`、`layout='row'`（v3 恒 row，移除 stack）、`handle?: ReactNode`、`htmlFor?` | — | — |
| `DetailPanelResizer` | `width`、`onWidthChange`、`onReset`、`min/max` | 手势 | `shiguang_detail_panel_width`（与日历共享） |
| `SidebarFlyout`（★新增） | `items`、`activeId`、`anchorRect`、`onSelect`、`onMouseEnter/Leave` | 打开项 | — |
| `ProgressiveSidebar`（改） | `items`、`activeId`、`onSelect` | `collapsed`、`width`、`hovered`、`expandedGroups`、`navScrollTop` | `shiguang_sidebar_collapsed` / `shiguang_sidebar_width` / `shiguang_sidebar_groups` |
| `ScopeComposer`（保留） | 既有 props；v3：chips 12/500 h24、移动 16px、浏览器/输入 focus ring | 既有 | 既有 |
| `RecordPage`（★新增） | `facts`、`pending`、`aiResults`、`recent`、`onOpen`、`composer` | — | — |
| `AppSidebar` = `ProgressiveSidebar` + `SidebarFlyout` | — | — | 同上 |
| `CalendarStage` = `GlobalCalendarView` 内 `data-calendar-stage` 区域 | 既有 | 既有（`selectedKey`、`tier`、`typeFilter`、`detailStack`） | 既有（宽度共享 `shiguang_detail_panel_width`） |

### 2.3 数据流（单向）

```
server meta/data_views_v2 ──▶ useDataViewPrefs ──▶ views: ViewConfig[]
        │                                              │
        ▼                                              ▼
  localStorage 兼容层（shiguang_view_/sort_/filters_/columns_/board_）──读取时合并──▶ activeView
                                                       │
  objects: T[] ──▶ DataView<T> ──▶ schema.fields ──▶ fieldDisplay(def, value) ──▶ DataViewFieldCells
                                                       │
                              ┌────────────────────────┼────────────────────────┐
                              ▼                        ▼                        ▼
                        DataViewTable          DataViewBoard/…          DataViewFieldConfig
                              │                        │                        │
                              └──────── onViewChange / onMutate ◀── 拖拽回写 ────┘
```

- **数据不变式**：`fieldDisplay` 不读 DOM / 不读 localStorage（纯函数，`ctx = { now, tz, compact }` 注入）；`DataView*` 不直接读对象字段做展示（一律经 `fieldDisplay`）；`DataView` 不改对象数组顺序（除 `manualOrder` 的视图级排序）。
- **写路径**：拖拽跨列 → `onMutate`（各对象既有写入口，见 §3.3）；列/字段/宽度/排序/筛选 → `onViewChange`；字段顺序（右侧栏）→ `fieldOrder.writeFieldOrder`。

---

## 3. 对象适配层接口（各对象只提供 schema）

### 3.1 `ObjectViewSchema<T>`

```ts
// src/utils/viewConfig.ts（类型）+ 各对象 features/<obj>/<Obj>Schema.ts（实例）
import type { ShiguangObject } from '@shiguang/core';

export type FieldKind =
  | 'text' | 'longtext' | 'enum' | 'priority' | 'status' | 'tags'
  | 'date' | 'datetime' | 'time' | 'number' | 'money' | 'percent'
  | 'progress' | 'subtasks' | 'bool' | 'refs' | 'url';

export interface FieldOption {
  value: string;
  label: string;                                // 中文标签（表头/徽标/选项都取它）
  tone?: 'neutral' | 'info' | 'success' | 'warning' | 'danger';
}

export interface FieldDef<T = ShiguangObject> {
  key: string;                                  // 字段/派生 key
  label: string;                                // 中文列名（表头/字段名统一来源）
  kind: FieldKind;
  options?: FieldOption[];                      // enum/priority/status/tags 的中文 + 语义色
  align?: 'left' | 'right' | 'center';          // 缺省按 kind 推导（§4.3 矩阵）
  writable?: boolean;                           // false = 只读（系统字段/派生）
  derived?: boolean;                            // true = 仅筛选可用，不进数据列/字段配置
  width?: number;                               // 默认列宽 px（table）/ 卡片字段权重
  maxChars?: number;
  display?: (obj: T) => unknown;                // 可选：从对象派生展示值（仍走 fieldDisplay）
}

export interface ObjectViewSchema<T extends ShiguangObject = ShiguangObject> {
  specUrn: string;
  label: string;                                // 「待办」等
  getId(obj: T): string;
  getTitle(obj: T): string;
  getUpdatedAt(obj: T): string;                 // feed / 活动排序
  fields: FieldDef<T>[];                        // 数据字段（derived !== true）
  filterOnlyFields?: FieldDef<T>[];             // 派生筛选项（如「已逾期」）
  boardField?: string;                          // 看板默认分组字段 key（可写 enum）
  timelineField?: string;                       // 时间线默认日期字段 key
  feedField?: string;                           // 动态默认时间字段 key
  writeField?: (obj: T, fieldKey: string, value: string) => Promise<boolean> | boolean;
  // ★ 看板跨列 / 行内改字段的唯一写入口；缺省 = 该视图只读（不可拖）

  // ── Item 146（DataView 阶段 0 契约冻结）· 全部可选、向后兼容 · 字面定义在 `src/components/dataview/types.ts` ──
  defaultViews?: DataViewType[];     // 默认视图集（首个 = 默认激活；缺省 ['table']；note ['list','gallery']、media ['gallery']）
  defaultHidden?: string[];          // 统一作用于所有默认视图（与 ViewFieldDef.defaultHidden 取并集）
  renderTitleLeading?: (obj: T, ctx: FieldDisplayContext) => ReactNode;   // 待办勾选 / 联系人头像 / 笔记封面
  renderTitleBadges?: (obj: T, ctx: FieldDisplayContext) => ReactNode;    // 我 / 已归档 / Pin / 循环
  renderFieldAffix?: (fieldKey: string, obj: T, ctx: FieldDisplayContext) => ReactNode | null; // 生日提示 / 金额删除线 / tone
  searchText?: (obj: T) => string;   // 搜索补充（产物名/日志/权限/key_points/payload.text…）
  writableFields?: string[];         // 可写字段集合（缺省由 writeField 推断）；看板跨列 / inline 编辑门禁
  groupableFields?: string[];        // 可分组字段集合（缺省由 groupableFieldsOf 推导；分组能力 ≠ 可写）
  supportsGroupBy?: DataViewType[];  // 哪些视图支持 groupBy（缺省 ['table','list','gallery','board']）
  legacyKeyAliases?: Record<string, string>; // 旧列/筛选键→新键（仅读取迁移层；写回恒新键）
}
```

**规则**

1. `schema.fields` 的每个 `kind` 必须是 `fieldDisplay` 支持的 17 种之一；`enum/priority/status/tags` 必须给 `options`（否则 `fieldDisplay` 输出 `未设置` 并在 dev 下 warn）。
2. `derived: true` 的项只放 `filterOnlyFields`（不要在 `fields` 里放 `derived`），`DataViewFieldConfig` 只读 `fields`。
3. `writeField` 必须映射到既有对象写入口（不改 schema、不改 version_hlc 语义）。
4. 对象页**不再**传 `ObjectTableColumn.render`；需要特殊视觉的（如优先级旗标）由 `kind` 决定（`priority` → `PriorityFlag` sm）。
5. `schema` 是纯对象（无 JSX、无副作用），可被 `fieldDisplay.test.ts` / 页面快照复用。

### 3.2 9 对象 + 自定义（schema 关键字段口径）

| 对象 | specUrn（常量） | title 取值 | 看板 `boardField` | 时间线/动态字段 | tags / subtasks | 写入口 `writeField` |
| --- | --- | --- | --- | --- | --- | --- |
| 待办 | `SPEC_URNS.TODO` | `payload.title` | `payload.status`（open / in_progress / done / cancelled） | `payload.due_at` | `payload.tags` / `payload.subtasks` | `onSetTodoStatus`（+ 既有字段 patch） |
| 任务 | `SPEC_URNS.TASK` | `payload.title` | `payload.status`（queued / awaiting_approval / running / completed / failed） | `payload.due_at` | `payload.tags` | `onSetState`（`TaskView` 既有） |
| 灵感 | `SPEC_URNS.IDEA` | `payload.title` | `payload.status`（spark / growing / ready / archived） | `payload.created_at` | `payload.tags` | `onSetMaturity` |
| 账单 | `SPEC_URNS.BILL` | `payload.title` | **无**（状态派生 → board 只用「状态」只读列；不可拖，或按 `payload.paid` 分组只读） | `payload.due_date` | `payload.tags` | `onMarkPaid`（仅 toggle，非通用 → board 只读） |
| 日程 | `SPEC_URNS.EVENT` | `payload.title` | **无**（时间桶派生） | `payload.start_at` | `payload.tags` | 无（board 只读） |
| 剪藏 | `SPEC_URNS.CLIP` | `payload.title` | 可选 `payload.kind`（只读） | `payload.created_at` | `payload.tags` | 既有 patch（若存在） |
| 联系人 | `SPEC_URNS.CONTACT` | `payload.name` | 可选 `payload.group`（若有） | `payload.birthday`（月日型，timeline 用 `created_at` 更稳） | `payload.tags` | 既有 patch |
| 媒体 | `SPEC_URNS.MEDIA` | `payload.title` | `payload.kind`（只读） | `payload.created_at` | `payload.tags` | 无 |
| 笔记 | `SPEC_URNS.NOTE` | `payload.title` | 可选 `payload.folder`（若存在） | `payload.updated_at` | `payload.tags` | 既有 patch |
| 自定义 | `urn:shiguang:custom:<id>` | `payload.title` / `payload.name` | schema 第一个 `enum` 字段（`custom_specs`） | 第一个 `date` 字段 | 自定义 `tags` | 既有 custom patch |

> `boardField` 缺省或 `writeField` 缺失 → `DataViewBoard` 为**只读看板**（可看不可拖；工具栏「分组」提示「该对象无可用状态字段」），不再各写 `renderBoard`。

### 3.2.1 Item 146 契约冻结：默认视图集与字段恢复清单（阶段 1 线 B 消费）`[N]`

| 对象 | `defaultViews` | 默认激活 | 必须恢复的展示出口 / 字段（详见 design.md §24.5.1） | 旧键别名（`legacyKeyAliases`） |
| --- | --- | --- | --- | --- |
| 待办 | 缺省 `['table']` | `table` | `tags` 默认可见；标题前勾选（`renderTitleLeading`）；子任务展开；完成态删除线/弱化；`due_at` tone；循环 icon+下次（`renderFieldAffix`）；`overdue` 恢复三态 | `due→due_at`、`updated→updated_at` |
| 任务 | 缺省 `['table']` | `table` | `searchText`: 产物名 + 日志 + 权限；完成态标题弱化；`updated_at` 保持可见 | `permission→permission_scope`、`state→status`、`updated→updated_at` |
| 灵感 | 缺省 `['table']` | `table` | 标题 Pin（`renderTitleBadges`）；`graph` 不入默认集（`extraViews` 例外可移除） | `summary→content`、`trigger→trigger_context`、`updated→updated_at` |
| 笔记 | **`['list','gallery']`** | **`list`** | 封面（`renderCover` + `cover_ref`/`media_refs`）；Pin（`renderTitleBadges`） | 中文列键 `标题/状态/分类/摘要/标签/字数/更新时间` → 英文键；旧 `card → gallery` |
| 视觉 | **`['gallery']`** | `gallery`（`defaultCardSize:'s'`） | 画廊按 `captured_at` 月分节；`media_kind` 图标/角标；未回看角标；`payload.text`/`ocr_text` 进搜索 | `kind→media_kind`、`reviewed→review`、`updated→updated_at`；旧 `grid → gallery` |
| 账单 | 缺省 `['table']` | `table` | `money` 已取消删除线；`due_at` tone（`renderFieldAffix`）；`currency` 进 schema | `cycle→billing_cycle`、`due→due_at`、`updated→updated_at` |
| 日程 | 缺省 `['table']` | `table` | `priority`/`start_at` 默认可见或明确出口；`time_bucket` 可分组（只读）；`content`/notes 进搜索 | `notes→content`、`updated→updated_at` |
| 联系人 | 缺省 `['table']` | `table` | 头像（`renderTitleLeading`）+ 我/归档徽标；生日 `renderFieldAffix`；`category` 可分组（自由文本） | `updated→updated_at` |
| 剪藏 | 缺省 `['table']` | `table` | `progress` 默认可见；`key_points` 全量进搜索 | `site→site_name`、`captured→captured_at`、`updated→updated_at` |
| 自定义 | 缺省 `['table']` | `table` | 非 string 数组字段不得丢（至少可读 label）；搜索覆盖全部字段 | 无（字段键即旧键） |

> **字段完整性硬门槛**：每个 spec 字段必须落在 `schema.fields ∪ filterOnlyFields ∪ 白名单`（白名单仅限 `avatar_ref` / `media_refs` / `cover_ref`），否则视为 schema 漏字段；`defaultHidden` 仅限次级字段且统一作用于所有默认视图。逐项验收见 design.md §24.5.1 / §31.5。

### 3.3 示例（待办 schema，目标形态）

```ts
// src/features/todo/todoSchema.ts
import { SPEC_URNS } from '../../utils/specUrns';
import type { ObjectViewSchema } from '../../utils/viewConfig';

export const todoSchema: ObjectViewSchema = {
  specUrn: SPEC_URNS.TODO,
  label: '待办',
  getId: (o) => o.object_id,
  getTitle: (o) => String(o.payload?.title ?? '未命名待办'),
  getUpdatedAt: (o) => String(o.updated_at ?? ''),
  boardField: 'status',
  timelineField: 'due_at',
  feedField: 'updated_at',
  fields: [
    { key: 'title', label: '标题', kind: 'text', width: 260 },
    {
      key: 'status', label: '状态', kind: 'status', writable: true,
      options: [
        { value: 'open', label: '未开始', tone: 'neutral' },
        { value: 'in_progress', label: '进行中', tone: 'info' },
        { value: 'done', label: '已完成', tone: 'success' },
        { value: 'cancelled', label: '已取消', tone: 'neutral' },
      ],
    },
    {
      key: 'priority', label: '优先级', kind: 'priority', writable: true,
      options: [
        { value: 'high', label: '高', tone: 'danger' },
        { value: 'medium', label: '中', tone: 'warning' },
        { value: 'low', label: '低', tone: 'neutral' },
      ],
    },
    { key: 'due_at', label: '截止时间', kind: 'datetime' },
    { key: 'subtasks', label: '子任务', kind: 'subtasks' },
    { key: 'tags', label: '标签', kind: 'tags' },
    { key: 'notes', label: '备注', kind: 'longtext' },
  ],
  filterOnlyFields: [{ key: 'overdue', label: '已逾期', kind: 'derived' }],
  writeField: (obj, key, value) => /* → App 注入的 onSetTodoStatus / patch */,
};
```

其余 8 对象按同一模板（`<obj>/<Obj>Schema.ts`）；`GenericObjectView` 由 `custom_specs` 动态生成 `fields`（每个自定义字段 → `kind` 映射：string→text、date→date、enum→enum+options、tags→tags…）。

### 3.4 共享层最终接口并集（Item 139 · 阶段 3 合并收口）

> 阶段 3 的三批（3A=135 / 3B=136 / 3C=137）各自在共享层做了**向后兼容的可选扩展**；合并后最终接口 = 三批并集，全部可选、缺省行为与阶段 2（Item 134）一致。

| 来源 | 接口 / 行为（`src/components/dataview/*` + `ObjectPage.tsx`） | 缺省（未声明时） |
| --- | --- | --- |
| 3A（Item 135） | `ObjectViewSchema.legacyViewAliases?: Record<string, string>`（旧视图 id 别名，仅读取兼容，不覆盖内置同名 id）；`ExtraDataView<T>` + `ObjectPage.extraViews` / `DataView.extraViews` / `useDataViewPrefs(schema, extraViewIds)`（对象专属视图例外，如灵感 `graph`）；`ObjectPage.toolbarExtras` / `headerActions`；`DataViewToolbar.boardWritable?: boolean`（写入口缺失时的只读提示） | 无别名 / 无额外视图；`extraViewIds = []` |
| 3B（Item 136） | `ObjectPage.headerStrip?: ReactNode`（页头下固定摘要条 `[data-object-header-strip]`，账单统计 / 联系人生日横幅）；`dataViewModel.groupableFieldsOf` 过滤 `writable: false`（只读对象分组下拉禁用）；`DataViewToolbar` 只读看板可见提示「该对象无可用状态字段 · 只读看板」（`[data-dataview-board-hint]`） | 无摘要条；分组字段按可写 enum/status/priority 计算 |
| 3C（Item 137） | `ObjectViewSchema.renderCover?(obj): ReactNode`（画廊 / 时间线封面，回退首字封面）；`defaultViewId?`（默认当前视图，缺省 `'table'`）；`defaultCardSize?: 's' \| 'm' \| 'l'`（画廊内置视图默认卡片尺寸，缺省 `'m'`）；`timelineGranularityKey?`（时间线年/月/日分桶偏好持久化键，缺省不分桶） | `'table'` / `'m'` / 无封面 / 无粒度分桶 |

**兼容不变量**：三批扩展同时生效——`useDataViewPrefs.readSavedViewId(schema)` 同时消费 `defaultViewId`（137）与 `legacyViewAliases`（135），缺失视图回退优先 `defaultViewId` 再内置视图；`DataView` 同时接受 `extraViews`（135）与 `boardWritable`（136）；`DataViewGallery` / `DataViewTimeline` 消费 `renderCover`（137）且时间线复用 `TimelineGranularityControl` + `groupByTimelineGranularity`；`dataViewModel.defaultBuiltinViews` 的 gallery `cardSize` = `schema.defaultCardSize ?? 'm'`。回归锁在 `src/utils/uiItem139.test.ts`。

---

## 4. 数据与持久化契约变化（兼容迁移）

### 4.1 键值清单

| 键 | 现状（位置） | v3.0 处理 | 迁移 / 兼容 |
| --- | --- | --- | --- |
| `appflowy_views_v1`（服务端 meta） | `useAppFlowyViews.ts` / `appFlowyViewModel.ts:82` | 新写入统一到 **`data_views_v2`**（`{ version: 2, views: ViewConfig[] }`，`grid` type 归一为 `table`） | 读：`data_views_v2` ✓ → 否则读 `appflowy_views_v1` 并**原地迁移**（写回 v2）；v1 键保留不删（回滚用） |
| `shiguang_view_<urn>` | `useObjectView.ts:32` | 保留（当前视图 id，`af_` 前缀不变） | 无 |
| `shiguang_sort_<urn>` / `shiguang_filters_<urn>` | `SortSelect.tsx:19` / `useObjectFilters.tsx:445` | 保留为**内置视图**的 sort/filter 存储；自定义视图用 `view.sort/filter` | 首次 `data_views_v2` 迁移时，为每个 spec 生成一个内置 `table` 视图（id 沿用内置 id，sort/filter 读旧键的现值快照） |
| `shiguang_columns_<urn>` / `shiguang_idea_columns` | `objectTableModel.ts:216`（`loadColumnPrefs`） | 保留为内置 table 的 `fields.order / fields.hidden` 来源；同时作为 spec 级字段顺序的种子 | 读 `shiguang_field_order_v1[urn]` 缺失时 → 取 `shiguang_columns_<urn>.order` → schema 默认顺序；**Item 134**：读取按 `urn` 与短名（`shiguang_columns_todo`）双后缀兼容（`legacyStorageKeySuffixes`） |
| `shiguang_board_<urn>` | `BillView`/`EventView`/`TodoView` 看板偏好 | 保留读；归一为 `ViewConfig.collapsedColumns / hideEmptyColumns`（仅 board 视图） | `viewConfigMigration` 读取并入 v2；**Item 134**：同样按 `urn` 与短名（`shiguang_board_todo`）双后缀兼容，作为内置 board 视图 `collapsedColumns` 种子 |
| **`shiguang_field_order_v1`**（新） | — | `{ [specUrn]: string[] }`（spec 级字段顺序，右侧栏拖拽写入） | 缺失 → 由 `shiguang_columns_<urn>.order` 种子；未知 key 丢弃；新字段追加末尾 |
| `shiguang_detail_panel_width` | `detailPanelWidth.ts:18` | 保留（对象侧栏 + 日历右栏共享） | 无；`twoColumnMinWidth` 460 → **520**（值本身不变） |
| `shiguang_sidebar_collapsed` / `_width` / `_groups` | `ProgressiveSidebar.tsx:33/41/63` | 保留 | 无 |
| `shiguang_view_urn` / `shiguang_spec_filter` | `ClipView.tsx:99` / 其他 | 保留（不动） | 无 |
| `shiguang_media_timeline_granularity` / `shiguang_note_timeline_granularity` | MediaView / NotesView | 保留；v3 归一到 `view.settings`（时间线刻度）**可选**（阶段 3 处理） | 读旧键作默认值 |
| `shiguang_filter_and_sort` 类伪键（`shiguang_filters_` 前缀） | `useObjectFilters.tsx` | 保留 | 无 |

> 服务端**无改动**：`repository.getMeta/setMeta` 是通用键值通道（服务端 `meta.json`），新增 `data_views_v2` 键不需改 `/api/repo` 路由或 `docs/api-contract.md` §5 的方法签名；只在 `docs/api-contract.md` 里登记「已知 meta 键」清单（阶段 4 文档同步）。

### 4.2 `appflowy_views_v1` → `data_views_v2` 迁移算法

```ts
// src/utils/viewConfigMigration.ts
const V2_KEY = 'data_views_v2';
const V1_KEY = 'appflowy_views_v1';

export function migrateViewsV1ToV2(input: unknown): { version: 2; views: ViewConfig[] } {
  // 1) 解析 v1: { views: [{ id, name, type, settings: { fieldOrder, hiddenFields, sort, filter, groupBy, dateField, cardSize, ... } }] }
  // 2) 逐视图：
  //    - type: 'grid' → 'table'（合并；保留原 id 前缀 af_）
  //    - fields.order = settings.fieldOrder ?? seedFromColumnsKey(schemaUrn)
  //    - fields.hidden = settings.hiddenFields ?? []
  //    - fields.widths = {}（v1 无宽度 → 默认百分比权重）
  //    - sort = settings.sort ?? []（≤3 级）
  //    - filter = settings.filter ?? null
  //    - groupBy / dateField / cardSize 原样；density 默认 'default'
  //    - manualOrder 不写
  // 3) 派生字段剔除：任何出现在 fields.order/hidden 的 derived key（overdue 等）移除
  // 4) 未知 key 丢弃；空 views → 返回 { version:2, views: [] }（由页面补内置默认视图）
}
export function readViews(repo): Promise<{ version: 2; views: ViewConfig[] }> {
  // 先读 data_views_v2；无效/缺失 → 读 appflowy_views_v1 → 迁移 → setMeta(V2_KEY, migrated)
}
```

**默认视图（Item 146 修订）**：每对象只 seed `schema.defaultViews ?? ['table']`（笔记 `['list','gallery']`、视觉 `['gallery']`，见 design.md §24.3.1）；视图 id 仍沿用类型名（`table`/`gallery`/`list`…）以便旧 `shiguang_view_<urn>` 稳定命中；**默认视图可重命名 / 可删除**（仅要求至少保留 1 个）；旧 6 内置（含用户改过的 `board`/`timeline` 等）由**读取时幂等收敛迁移 `migrateViewsV2(schema, existing, seed)`** 处理（design.md §24.3.2，不新增 `data_views_v3`、不丢用户排序/筛选/字段配置）；`defaultHidden` 统一作用于所有默认视图。

### 4.3 字段顺序（三级优先级）

```
DataView（视图内）:  view.fields.order        （写 data_views_v2，字段配置面板拖拽）
                       ↓ 缺失则继承
DetailPanel（侧栏）:  shiguang_field_order_v1[urn]  （写 localStorage，字段行拖拽）
                       ↓ 缺失则继承
历史种子:             shiguang_columns_<urn>.order  （只读；不被 v3 写入）
                       ↓ 缺失则
默认:                 schema.fields 声明顺序
```

- 隐藏集合 `fields.hidden` **只存在于视图级**（侧栏永远显示所有字段，不跟随隐藏）。
- `字段配置` 面板显示：schema 数据字段（按 `fields.order`）+ 继承来的 spec 级顺序；不在面板里出现 derived。
- 右侧栏「恢复默认顺序」= 删 `shiguang_field_order_v1[urn]` 条目（回退到 columns 键 / schema）。

### 4.4 回滚

| 改动 | 回滚方式 |
| --- | --- |
| `data_views_v2` 写入 | v1 键不删；降级回旧版代码后旧版读 `appflowy_views_v1` 仍可用（丢失 v3 期间的视图改动 = 可接受） |
| `shiguang_field_order_v1` 写入 | 删除该键即回默认顺序 |
| 其余键（宽度/侧栏/视图 id） | 未改键名与语义，无需迁移 |
| 代码回滚 | 每阶段独立 commit + 分支；旧组件（`ObjectTable`/`Board`/`CardView`/`AppFlowyViewContent`）在阶段 3 全部接入完成之前**不删**（保留可回退路径） |

---

## 5. 迁移步骤（分阶段派工，先文档 → 基础组件 → 逐对象接入 → 样式统一 → 移动端）

> 每阶段 = 1 个 worker（或 1 批并行 worker，文件所有权见 §8）；验收 = `pnpm check` 全绿 + 该阶段 CDP 脚本 + 验收报告 `docs/design/ui-item<NNN>-acceptance.md` + 截图。阶段号是**顺序**，Item 号由派工时分配。

### 阶段 0 · 规范先行（本任务，已完成）

| 项 | 内容 |
| --- | --- |
| 产物 | `docs/design/design.md` v3.0（§21–§32）、`docs/design/architecture-v3.md` |
| 验收 | 文档自洽（无冲突数值）、R31 19 条全部有规范落点与验收断言（design.md §31）、`pnpm check` 不回归（本次已跑：design.md 相关 56 条断言全过） |
| 风险 | AGENTS.md 仍引用「design.md v2.1（Item 123）」且 `uiItem123.test.ts` 断言该字面量 → 阶段 8 一并升级（本任务只改 docs/，不动 AGENTS.md 与测试） |
| 回滚 | 纯文档 commit，`git revert` |

### 阶段 1 · 基础组件与 token（共享层，1 worker）

| 项 | 内容 |
| --- | --- |
| 范围 | ① `src/design/v3Tokens.ts`（§30 新增 token）+ `index.css` 纠正（`--sg-space-5/6/8`=20/24/32、`--sg-space-1-5`、`--chip-height`、`--sg-detail-two-col-min: 520`、`--sg-drawer-overlay-max: 1279`、拖拽 token、`.sg-composer-card` radius 12、figcaption 12px、`.sg-settings-btn` min-h 28）② `fieldDisplay.ts` + `fieldDisplay.test.ts` ③ `fieldOrder.ts` + `fieldOrder.test.ts` ④ `viewConfig.ts` + `viewConfigMigration.ts` + 测试 ⑤ `DragHandle.tsx` / `DropIndicator.tsx` / `useDataViewDrag.tsx` ⑥ `DetailPanelFieldList`（拖拽字段行）+ `DetailPanelProp` 移除 `stack` ⑦ `DetailPanel.twoColumnMinWidth` 460→520（`detailPanelWidth.ts`）+ `ObjectWorkspace.renderDrawerFieldRows` 改单列 label 左置 ⑧ 配方/界面基础：`.sg-tag` / chip / 表头在 `index.css` 的最终值 |
| 产物 | 共享组件 + 单测 + `uiV3Tokens.test.ts`；**不改任何对象页** |
| 验收 | `pnpm check` 全绿；`fieldDisplay` 17 kind 全覆盖；`fieldOrder` 合并/迁移测试；§21.6 扫描脚本（新建 `verify-item132-fontscale.mjs`）在基线页面上仍 `badCount=0`；焦点环/输入 14（P1-2 的设置输入 + SearchInput 一并修）实测通过 |
| 风险 | 改动 `--sg-space-5/6/8` 会影响大量现有 padding（现多处以为 space-5=24）→ **迁移规则**：先把所有引用 `--sg-space-5` 的地方改为显式 24（或 `--sg-detail-panel-gap`），再改 token 值；用 `grep -- '--sg-space-5'` 逐条核对 |
| 回滚 | 独立 commit；token 值回滚 + 组件文件新增不引用（不接线即无影响） |

### 阶段 2 · `DataView` 基座 + 待办试点（1 worker，可与阶段 1 部分并行但依赖其产物）

| 项 | 内容 |
| --- | --- |
| 状态 | **已完成（Item 134 落库）**：`docs/design/ui-item134-acceptance.md` + `docs/design/ui-item134-shots/`（metrics 44/44）+ `scripts/verify-item134-cdp.mjs` |
| 范围 | `src/components/dataview/*`（§2.1 全量：`DataView` + Tabs/Toolbar/Table/Board/Gallery/List/Feed/Timeline/FieldConfig/SortPanel/FilterPanel/Empty/FieldCells/useDataViewPrefs/useDataViewDrag`）；`ObjectPage.tsx` 通用壳；`todoSchema.ts` + `TodoView` 换用 `<ObjectPage/>`（试点，其他 8 对象暂不动） |
| 落库校准 | ① `ObjectViewSchema` 类型落在 `src/components/dataview/types.ts`（`ViewFieldDef<T> = FieldDef<T> + defaultHidden?`）；② 内置视图 id = 视图类型（`table`/`board`/`gallery`/`list`/`feed`/`timeline`，**Item 134 当时不可删除 → Item 146 修订见 §3.2.1 / design.md §24.3.1：默认集按对象，全部可删至少留 1**）；③ 旧偏好键双后缀兼容（`shiguang_columns_<urn|short>` / `shiguang_board_<urn|short>`，待办短名 `shiguang_columns_todo` / `shiguang_board_todo`）；④ v2 全部视图统一写 `view.sort` / `view.filter`（不再双写旧 `shiguang_sort_`/`shiguang_filters_`）；⑤ `todoSchema` 字段含 `defaultHidden`（tags/notes/updated_at；Item 146 已修订：`tags` 恢复默认可见）；⑥ 遗留：看板列重排 / 画廊·时间线条目拖拽 / >100 行虚拟滚动（见 design.md §24.12） |
| 验收 | 待办页六视图全可用且**无 raw 值**（R31 P0-1 在待办上关闭）；四类拖拽（列重排/列宽/行排序/看板跨列）实时指示线 + 持久化；`manualOrder` 生效；视图集合写 `data_views_v2` 且 v1 迁移后 reload 仍在；`verify-item132-dataview.mjs` 待办段通过；待办表格度量仍 34/36/12/6 且对齐矩阵不变（`uiItem123` 相关断言不回归） |
| 风险 | 与现有 `ObjectTable` 的 `uiItem105/119/123` 断言冲突 → 保留 `ObjectTable.tsx` 与 `objectTableModel.ts` 不被改（`DataViewTable` 内部可复用其 `TABLE_TEXT`/`columnAlignOf` 等纯函数），断言继续通过 |
| 回滚 | `TodoView` 切回旧实现（旧组件未删）；`data_views_v2` 键可忽略（旧版读 v1） |

### 阶段 3 · 逐对象接入（3 批，可并行但共享层只读）

| 批次 | 对象 | 验收 |
| --- | --- | --- |
| 3A ✅ 已完成（Item 135 落库） | 任务、灵感、笔记（`TaskView`/`IdeaView`/`NotesView` → schema + `<ObjectPage/>`；`TaskBoard` 退役；`IdeaGraphView` 保留为 `graph` 例外；笔记保留阅读态 Markdown §6） | 六视图无 raw 值；笔记 `CardView` 退役（→ gallery）；idea 图谱仍懒加载 |
| 3B ✅ 已完成（Item 136 落库） | 账单、日程、联系人（只读看板；`BillView`/`EventView`/`ContactView` → schema；`billSchema`/`eventSchema`/`contactSchema`） | board 只读提示正确（`[data-dataview-board-hint]`「该对象无可用状态字段」+ 无 `DragHandle`）；分组字段缺失时不显示拖拽手柄；`verify-item136-cdp.mjs` 50/50 + 42 截图（见 design.md §24.13） |
| 3C ✅ 已完成（Item 137 落库） | 剪藏、媒体、自定义（`MediaView` 图片墙接入 gallery `renderCover`；`GenericObjectView` 由 `custom_specs` 生成 schema；`ClipView`） | 自定义 spec 增删字段后 schema 跟随；无 `[object Object]`；`verify-item137-cdp.mjs` 49/49 + 37 截图 |
| 3 阶段合并收口（Item 139）✅ | 三批并入 `main`（先 3B 后 3C）：共享层可选扩展取并集（§3.4）+ 冲突测试校准到最终统一状态；全部 10 个对象页已迁 `<ObjectPage/>` + schema | 四份 CDP 脚本全绿（134 44/44、135 52/52、136 50/50、137 49/49）；`grep ObjectQuickAdd\|TodoQuickAdd\|QuickAddShell` 在 `src/features` + `App.tsx` = 0；旧文件保留不物理删除（见 design.md §24.14） |
| 收尾 | 删除 `<ObjectQuickAdd>` / `<TodoQuickAdd>` 9+1 接入点 → 删 `QuickAddShell.tsx` / `ObjectQuickAdd.tsx` / `TodoQuickAdd.tsx`；删除 `AppFlowyViewContent.tsx` / `AppFlowyViewControls.tsx` / `useAppFlowyViews.ts`（若已完全被 `DataView` 取代）与 `Board.tsx` / `CardView.tsx` / `ObjectTable.tsx`（在最后一批接入且断言迁移完成后） | `grep ObjectQuickAdd|TodoQuickAdd|QuickAddShell` = 0（测试除外）；9 对象页行数显著下降；`verify-item132-dataview.mjs` 全 9 对象通过（R31 P0-1 全关闭） |

**阶段 3 风险**：对象 worker 触碰共享层 → 以 §8 文件所有权约束；`ObjectTable.test.ts` / `uiItem105` / `uiItem119` / `uiItem123` 强绑定旧实现 → 迁移顺序必须是「`DataViewTable` 复用 `objectTableModel` 纯函数 → 断言仍过 → 最后才删旧组件」。
**回滚**：每批独立 commit；旧 View 文件在批次内保留至验证通过。

### 阶段 4 · 右侧栏统一 + 字段拖拽 + 视图配置收口（1 worker）

| 项 | 内容 |
| --- | --- |
| 范围 | `TaskDetailView.tsx` / `IdeaDetailView.tsx` / `MediaDetail.tsx` 接入 `DetailPanelBody/Section/FieldList`（保留各自特色分区，字段行走 `DetailPanelProp`）；`ObjectWorkspace` 抽屉统一走 `DetailPanelFieldList`（字段顺序持久化 + 拖拽手柄 + 指示线）；`<1280` 抽屉覆盖层（P1-5）+ 表头最小宽/列降级；`DetailPanelProp` 默认单列 label 76（默认 400）；两列 ≥520（label 左置）；`data-detail-panel-narrow` 不再切 stack；日历右栏同步（宽度偏好已共享，核对几何） |
| 验收 | `verify-item132-detail-panel.mjs`：账单/日程/联系人/自定义/待办/任务/灵感/媒体/笔记 9 类抽屉 `label.boxW===76`、`row.minHeight==='32px'`、无 54–56 行、无混排、`propCount>0`；拖到 ≥520 出现两列；字段拖拽顺序持久化 + reload 保持；1024×640 抽屉为覆盖层且表头无单字截断；R31 P0-2 全关闭、P1-5 关闭 |
| 风险 | `uiItem107`/`uiItem109`/`uiItem123` 断言 stack / 460 → 需与断言同步更新（允许改测试，因为规范已先行变更并登记 §32-5）；`ObjectWorkspace` 1603 行改造面大 → 先抽 `renderDrawerFieldRows` 为独立函数并加单测 |
| 回滚 | 旧 `layout="stack"` 样式保留但不再引用（可快速回退）；字段顺序键删除即回默认 |

### 阶段 5 · 日历（1 worker，改动小，多为交互补齐）

| 项 | 内容 |
| --- | --- |
| 范围 | ① 确认图例代码 0 残留（已达标，加回归断言）；② 右栏核对与 §23 同源（宽度/顶栏/内边距/标题/空态/投影）；③ **右键**日期格/事件块/条目 与 **键盘**（Tab/Enter/Space/←→↑↓/Home/Esc/焦点归还）实现；④ 周视图首屏 08:00/当前时刻 −1h + 事件块 2 行 + 金额缩写（P1-4）；⑤ 切换月/周保持 `scrollTop`；分段切换保持选中日 |
| 验收 | `verify-item132-calendar.mjs`（复用 `verify-item128-cdp.mjs` 几何段 + 新增交互段）：7 列可见零遮挡、全格 overlap 0、一页不滚动、1120 舞台、面板 400、圆形选中 28、右键展开、键盘可达（含 `aria-pressed`）、周视图首屏工作时段；R31 P1-4 关闭 |
| 风险 | 右键/键盘新增 keydown 与既有 `DetailScaffold` Esc（二级返回）冲突 → 明确层级顺序：可见弹层 > 二级详情 > 面板 > 日历；用 `event.defaultPrevented` 判断 |
| 回滚 | 独立 commit；右键/键盘为增量 handler |

### 阶段 6 · 样式统一（记录页 / 左侧栏 / 对象总览 / 设置页桌面 / 样式 token 收口）（1–2 worker）

| 项 | 内容 |
| --- | --- |
| 状态 | **阶段 6A ✅ 已完成（Item 142 落库）**：记录页 4 块 + 布局铁律（R31 P0-4）、侧栏 hover 覆盖层不透明 + 垂直位不变（P2-1）、对象总览卡 ≤88 + 首屏 ≥8（P2-5）、推荐 chips 换行不裁（P2-7 桌面）。**阶段 6B ✅ 已完成（Item 143 落库）**：设置页桌面收口 + block 20/group 12/card 12 + 按钮 {28,34} + 输入 14/34/聚焦环（P2-2）、`dark:text-slate-950` 全站清零（P1-1）、视图标签溢溢渐隐 + min-width 64 + `clampPopoverLeft` + 字段面板 80vh 内滚（P2-4）、`.sg-kbd`/陈旚注释清理（P2-3）。证据：`docs/design/ui-item142-acceptance.md` / `ui-item143-acceptance.md` + `verify-item142/143-cdp.mjs` |
| 范围 | ① `src/App.tsx` capture 分支 + `RecordPage`（4 块：今日状态 / 待处理 / AI 结果 / 最近活动 + 空态 + 布局铁律；R31 P0-4）；② `ProgressiveSidebar`：垂直位不变铁律（项 44 / gap 4 / 分区占位 28 / 头部 56 / 折叠不内联展开）+ `SidebarFlyout` + 覆盖层 100% 不透明（P2-1）+ 保持 scroll + active 2px accent 竖条；③ 对象总览卡 ≤88 / 三列 / ≥8 条（P2-5）；④ 设置页桌面按钮 28（P2-2）、`.sg-settings-input` 14 + 2px 环（P1-2）、`SearchInput` 14；⑤ `dark:text-slate-950` 全站清零（P1-1，`AppFlowyViewControls` 若已退役则改新 `DataViewToolbar` 并加全站断言）；⑥ 陈旧注释清理（P2-3）；⑦ 视图标签溢出 / popover clamp（P2-4，若阶段 2 未做） |
| 验收 | `verify-item132-home.mjs`（P0-4 四视口 + 空态）、`verify-item132-sidebar.mjs`（垂直位不变 ≤1px、elementFromPoint 命中同项、无叠字、flyout 位置、scroll 保持）、`verify-item132-fontscale.mjs`（全站 6 档 + `--sg-space-5/6/8` + composer radius 12 + figcaption 12）；对象总览首屏 ≥8 卡；R31 P0-4 / P1-1 / P1-2 / P1-3(桌面部分) / P2-1 / P2-2 / P2-3 / P2-4 / P2-5 / P2-7(桌面) 关闭 |
| 风险 | `ProgressiveSidebar` 改动影响全局导航（共享层）→ 必须独立 commit + 截图前后对比；`RecordPage` 依赖 `HomeDigestPanel` 数据 → 先抽 `useHomeFacts()` 纯函数（可单测） |
| 回滚 | 侧栏旧 hover 逻辑保留分支（feature flag `VITE_SIDEBAR_V3_HOVER=0` 可选）；记录页旧 `HomeDigestPanel` 保留至验收通过 |

### 阶段 7 · 移动端（1 worker）

| 项 | 内容 |
| --- | --- |
| 范围 | ① 设置页移动（P0-3：开关行 anatomy + 删 row-reverse 规则 + DailySweep/Feedback 布局；P1-3：分组 16/600、按钮 40、Sheet 顶栏命中 40；P2-2 手机段）；② FAB 右下 16 / bottom=tabbar+16 + `html[data-overlay-open]` 隐藏（P1-6）；③ 推荐字 chips 横滑 + 右缘渐隐 + 热区 40（P2-7）；④ 详情长文本空值 placeholder；⑤ 移动卡片降级改由 `DataViewTable` 的 `<md` 分支产出（`CompactRowList` 合入 `DataViewTable` 或独立 `CompactRowList.tsx`）；⑥ 手机 16 输入例外全量核对（含 `.sg-settings-input`） |
| 验收 | `verify-item132-mobile.mjs`：390×844 设置页（标题单行、开关在卡片内、读序正确、分组 16px、命中 ≥40、overflow 0）、Sheet 打开 FAB `display:none`、FAB 与 Tab 矩形零相交、chips 可横滑 + 渐隐、一屏不滚动；R31 P0-3 / P1-3 / P1-6 / P2-7 关闭 |
| 风险 | 移动 `@media` 规则与桌面共享 class → 改动必须限定在 `@media (max-width:767px)` 内并写测试（`uiMobile.test.ts` 扩展） |
| 回滚 | 独立 commit；FAB 位置为 CSS-only 可快速回退 |

### 阶段 8 · 收尾（1 worker）

| 项 | 内容 |
| --- | --- |
| 范围 | ① 全量跑 `design.md §31` 验收矩阵（19 条）并出总验收报告 `docs/design/ui-item132-acceptance.md`；② `AGENTS.md` 升级到 design.md v3.0 + `docs/object-ui-contract.md` 同步（§4.4 / §12.3 六视图矩阵 → 指向 §24）；③ 更新断言：`uiItem117`/`uiItem123`（`版本**：v2.1` → 兼容 v3.0 的正则）、`uiItem128`、`uiItem119`、`appFlowyViewModel.test.ts`；④ 清理陈旧文件与注释、跑性能回归（`scripts/perf-cdp.mjs` 阈值不变）+ 打包体积不增（无新依赖） |
| 验收 | `pnpm check` 全绿；§31 每条断言在报告中留证据（JSON + 截图）；`grep` 旧组件/旧键写入 0 处 |
| 回滚 | 收尾 commit 可独立 revert（不动业务代码语义） |

### 5.1 阶段依赖图

```
阶段0（规范）
   └─▶ 阶段1（token/纯函数/拖拽基座）
          ├─▶ 阶段2（DataView 基座 + 待办试点）
          │      └─▶ 阶段3A/3B/3C（逐对象接入 + QuickAdd 下线）
          ├─▶ 阶段4（右侧栏统一 + 字段拖拽）  ← 依赖阶段1 的 DetailPanelFieldList/fieldOrder
          ├─▶ 阶段5（日历交互）              ← 可与 4 并行（文件不重叠）
          ├─▶ 阶段6（记录页/左栏/总览/样式）  ← 依赖阶段1 token 纠正 [6A ✅ / 6B ✅]
          └─▶ 阶段7（移动端）                ← 依赖阶段1、6(FAB/Switch 样式同文件需串行)
   └─▶ 阶段8（收尾验收）
```

### 5.2 item 144 修复阶段 0–4（DataView 质量审计 v2 整改 · 写域归属）

> 来源：`docs/design/dataview-quality-audit-v2.md`（item 144）§7。与上表阶段 1–8 的关系：上表 1–8 为 v3.0 基线建设（已做到阶段 6B，阶段 7 移动端待办）；本节是审计后的**修复流水**，复用同一批文件但写域不相交、可并行开工。规范口径已全部冻结在 `design.md`（§4.3.1 / §21.1.1 / §21.3.1 / §24.3.1–§24.15 / §31.5）与 `src/components/dataview/types.ts`。

| 阶段 | 内容 | 写域（独占） | 依赖 | 验收 / 门禁 |
| --- | --- | --- | --- | --- |
| **0 · 契约冻结** ✅（Item 146 本任务） | 规范修订 + `ObjectViewSchema` 类型扩展（仅类型） | `docs/design/design.md`、`docs/design/architecture-v3.md`、`docs/object-ui-contract.md`（如需）、`src/components/dataview/types.ts`（仅类型） | — | `pnpm check` / `pnpm build` 全绿；现有 schema 零修改编译通过；不改运行时 / 不改断言 |
| **1 · 纯函数 / Schema / CSS（三线并行）** | **线 A**：默认集/收敛迁移/删除守卫/searchTextOf/筛选字段/LEGACY_KEY_ALIASES/groupable+boardDragWritable/collapsedGroups 纯函数 + 测试；**线 B**：10 个 `*Schema.ts`（`defaultViews`/`defaultHidden`/字段补齐/`render*`/`searchText`/`writableFields`/`legacyKeyAliases`）；**线 C**：`index.css` 行高/tag/kbd/katex/断点覆盖 + token 测试 | **A**：`src/components/dataview/dataViewModel.ts`、`useDataViewPrefs.ts`、`src/utils/viewConfig.ts`、`viewConfigMigration.ts`、`dataViewModel.test.ts`；**B**：`src/features/*/*Schema.ts` + 各 `*Schema.test.ts`；**C**：`src/index.css`、`src/design/designTokens.ts`、`src/design/v3Tokens.ts`、`src/utils/uiV3Tokens.test.ts` | 阶段 0（`types.ts` 签名） | 线 A/B/C 文件零重叠；单测全绿；`migrateViewsV2` 幂等 + 不丢配置（design.md §24.3.2） |
| **2 · UI 组件（按文件切分）** | **线 D**：对齐/同起点/gutter/占位符/sticky/表宽/日期列宽/行手柄 + affix 消费；**线 E**：list/gallery/board/feed/timeline 分组渲染与折叠（修 feed/timeline 死控件）；**线 F**：工具条分组提示/隐藏 + 标签条删除守卫；**线 G**：10 个对象页展示型字段薄注入 | **D**：`DataViewFieldCells.tsx` + `DataViewTable.tsx`；**E**：`DataViewList/Gallery/Board/Feed/Timeline.tsx`；**F**：`DataViewToolbar.tsx` + `DataViewTabs.tsx`；**G**：`src/features/<obj>/<Obj>View.tsx` | 阶段 1 合并 | `verify-item144-align-cdp.mjs`（线 D）；group / fields 脚本（线 E/F/G）；design.md §31.5 硬门槛 |
| **3 · 交互增强（P1）** | 行选择 / `+ 新建行` / 表头 hover 菜单 / 单元格右键菜单 / inline 编辑 / 分组折叠接线（design.md §24.6.1 六项） | 新增 `DataViewCellEditor.tsx` / `DataViewColumnMenu.tsx` / `DataViewContextMenu.tsx` / `DataViewSelection.tsx` + `DataViewTable.tsx` 接线（**单 worker 串行**，避免与线 D 冲突） | 线 D 合并 | 交互段验收脚本；不违反 §26.1（`+ 新建行` 开 `ObjectFormModal`） |
| **4 · 测试 / 验收** | 5 份 `verify-item144-{viewset,fields,group,align,typography}-cdp.mjs` + 共享 `scripts/lib/styleScan.mjs`（行高/字重/字距/同角色/占位符）+ 更新旧断言（默认集/只读分组/表头枚举）；metrics/截图归档 | `scripts/**`、`src/utils/uiItem134/135/136/137/139/140/141.test.ts`、`uiV3Tokens.test.ts`（去 `1.06em` allowlist） | 可与 2/3 交错准备；**验收脚本先冻结** | `pnpm check` 全绿 + 五份脚本全绿 + 截图/metrics；design.md §31.5 硬门槛逐条过 |

**阶段 1–4 冲突提示（沿用审计 §7）**：

- `dataViewModel.ts` 是 A/B/C 三块纯函数的公共写域 → **单 worker 串行**（或顺序 PR），勿并行。
- `DataViewTable.tsx` 同时承接对齐、分组、移动卡片与交互增强 → 线 D 先合，阶段 3 后置串行。
- `index.css` 排版修改（线 C）与 DataView 无文件冲突，可最早开工。
- 各对象页（线 G）只做薄注入，依赖阶段 0 签名 + 线 B 字段名。
- **纪律**：任何阶段不得由实现方自行放宽不变量断言（design.md §31.5）；规范与实现冲突 → 先改规范（登记 design.md §24.15）再改实现。

---

## 6. 风险与回滚

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| `--sg-space-5/6/8` 修正波及全局 padding | 大面积视觉位移 | 阶段 1 先 `grep -- '--sg-space-5\|--sg-space-6\|--sg-space-8' src` 清点（当前多处假定 24），逐处改为显式值再改 token；CDP 截图逐页对比 |
| `DataView` 替换 `ObjectTable`/`Board`/`CardView` 破坏既有断言 | `pnpm check` 红 | `DataViewTable` 复用 `objectTableModel` 纯函数（`columnAlignOf` / `TABLE_TEXT` / `columnKey`）；旧组件保留到阶段 3 末；断言迁移集中在阶段 8 前逐批更新 |
| 视图偏好迁移丢用户数据 | 用户列顺序/视图丢失 | v2 键与原 v1 键并存；迁移函数幂等、纯函数可测；读失败回退 v1/默认；不删 v1 |
| 抽屉宽度 400 vs 两列 520 语义变化 | 用户已存宽度（320–640）行为改变（旧：≥460 两列 label 上置；新：≥520 两列 label 左置） | 规范先行（§32-5）；验收测 400 / 500 / 520 / 640 四点；`uiItem109/123` 断言同步 |
| 侧栏改动影响全局导航 | 全站点击路径 | 共享层独占 + 前后截图 + 断言（垂直位不变 / elementFromPoint 命中）+ feature flag 兜底 |
| 记录页重构影响 composer 输入链路 | 创建对象主路径 | 不改 `ScopeComposer` 语义与 `ScopeActionHandler`；只改布局容器（`App.tsx` capture 分支）+ 新增块组件；`CaptureComposer.test.ts` 不回归 |
| 删除 QuickAdd 后用户找不到创建入口 | 可用性 | 空态文案指向底部输入框 + `/` 快捷键聚焦 composer + 顶栏 `ObjectFormModal` 保留；验收含空态截图 |
| 服务端 meta 键新增 | 兼容性 | 通用 meta 通道无 schema 校验；只增键不改旧键 |
| 阶段并行写冲突 | 覆盖共享层 | §8 文件所有权 + 每阶段单写者；对象 worker 只写 `features/<obj>/*` |

---

## 7. 测试与验收策略

| 层级 | 内容 |
| --- | --- |
| 单测（新建） | `src/utils/fieldDisplay.test.ts`（17 kind：中文枚举 / 日期短格式 / 今天明天 / 金额 / 计数 / 空值 / 未知枚举 / tags 折叠 / subtasks 计数）、`fieldOrder.test.ts`（合并优先级 / 未知 key / 新字段追加 / 默认回退）、`viewConfigMigration.test.ts`（v1→v2 / grid→table / 派生剔除 / 幂等）、`sidebarGeometry.test.ts`（折叠/展开项 y 计算表，纯函数）、`homeBlocks.test.ts`（4 块排序/隐藏规则/空态）、`dataviewDrag.test.ts`（落位 index 解析 / 阈值 / 取消） |
| 单测（更新） | `uiItem117` / `uiItem123`（版本正则兼容 v2.1/v3.0、字号 6 档、表头/行高终值）、`uiItem128`（日历 400 共享）、`uiItem107`/`uiItem109`（两列 520 / 无 stack）、`uiItem119`（控件 28/32/34 + 6 档）、`uiMobile.test.ts`（P0-3/P1-3/P1-6 样式断言）、`appFlowyViewModel.test.ts`（或迁移后 `dataViewViewModel.test.ts`） |
| 新增断言测试 | `src/utils/uiV3Tokens.test.ts`（§30 同源：6 档 / space 20·24·32 / twoCol 520 / 新增 token 双侧存在 / 无 10·13·15·17·22·28 字面量） |
| CDP 实测（新建脚本） | `scripts/verify-item132-fontscale.mjs`（§21.6 全站扫描）、`verify-item132-detail-panel.mjs`（§23 + 拖拽持久化）、`verify-item132-dataview.mjs`（§24 六视图 + 四类拖拽 + 无 raw 值）、`verify-item132-calendar.mjs`（§25）、`verify-item132-home.mjs`（§26.2）、`verify-item132-sidebar.mjs`（§27）、`verify-item132-mobile.mjs`（§28） |
| 验收报告 | 每阶段 `docs/design/ui-item<NNN>-acceptance.md` + `docs/design/ui-item<NNN>-shots/`；阶段 8 总报告对照 `design.md §31` 19 条逐条打勾 |
| 测试与验收纪律（Item 146 · design.md §31.5） | 不变量断言不得由实现 worker 自行放宽；`verify-item144-*.mjs` 由独立验收方在阶段 4 前冻结；默认视图集 / 字段完整性 / 分组渲染 / 逐单元格对齐 / 字体基线为硬门槛；单测用真实旧键与旧 6 内置数据；CDP 限定到可见 `[data-dataview]` 根 |
| 性能 / 体积 | 沿用 `scripts/perf-cdp.mjs` 阈值（表格 1008 行挂载 ≤1000ms、看板拖拽 avg ≤25ms/p95 ≤35ms）；打包体积不新增依赖（首屏 gzip 不高于 R12 基线 +5%） |

---

## 8. 并行边界与文件所有权

| 角色 / 阶段 | 独占写权限 | 只读 | 禁改 |
| --- | --- | --- | --- |
| 阶段 1（基础设施） | `src/design/v3Tokens.ts`、`src/utils/fieldDisplay.ts`、`fieldOrder.ts`、`viewConfig.ts`、`viewConfigMigration.ts`、`src/components/dataview/DragHandle.tsx`、`DropIndicator.tsx`、`useDataViewDrag.tsx`、`src/components/shared/DetailPanel.tsx`（FieldList）、`src/utils/detailPanelWidth.ts`、`src/index.css`（token 段） | 其他 | 各对象 `*View.tsx` |
| 阶段 2（DataView 基座） | `src/components/dataview/*`、`src/features/ObjectPage.tsx`、`src/features/todo/*` | `design/*`、`shared/*` | 其他 8 对象页、`App.tsx` |
| 阶段 3A/3B/3C（对象 worker） | `src/features/<obj>/*`、`src/components/<obj>/*`（仅该对象） | `dataview/*`、`shared/*`、`design/*` | 共享层、`App.tsx`、其他对象 |
| 阶段 4（右侧栏） | `DetailPanel.tsx`（FieldList 与 Prop）、`ObjectWorkspace.tsx`、`TaskDetailView.tsx`、`IdeaDetailView.tsx`、`MediaDetail.tsx`、`index.css`（`.sg-detail-*` 段） | `dataview/*` | 对象 View 列表页 |
| 阶段 5（日历） | `src/features/GlobalCalendarView.tsx`、`src/components/calendar/*`、`src/features/calendar/*` | `shared/DetailScaffold.tsx` | `App.tsx` 导航骨架 |
| 阶段 6（样式统一） | `src/App.tsx`（仅 capture 布局分支 + 记录页挂载）、`src/features/home/*`、`src/components/ProgressiveSidebar.tsx`、`src/components/shared/SidebarFlyout.tsx`、`src/features/settings/*`、对象总览组件、`index.css`（移动段除外） | `dataview/*` | 导航骨架结构（§6.1 严禁修改清单） |
| 阶段 7（移动端） | `src/index.css`（`@media (max-width:767px)` 段）、`DailySweepPanel.tsx`、`FeedbackPanel.tsx`、`MobileSheet.tsx`、`DetailScaffold.tsx`（顶栏热区）、FAB 规则 | 其余 | 桌面布局 |
| 阶段 8（收尾） | `AGENTS.md`、`docs/object-ui-contract.md`、测试断言文件、`docs/design/ui-item132-*.md` | 全部 | 业务语义 |

> 共享层（`src/design/*`、`src/components/shared/*`、`src/components/dataview/*`、`src/App.tsx`）在对应阶段之外**只读**；任何需要共享层变更的对象 worker 必须上报「需求条目」由该阶段 worker 统一改（避免东一块西一块）。

---

## 9. 附录：现状行号索引（派工定位用）

| 主题 | 位置 |
| --- | --- |
| 九对象页视图重复 | `TodoView.tsx:100/452/601/607/631/657/673/752/902` · `NotesView.tsx:113/249/346/469/493/507` · `BillView.tsx:96/233/342/383/395/410/544` · `EventView.tsx:107/157/260/284/376/386/510` · `ClipView.tsx:115/199/287/327/473/492` · `ContactView.tsx:204/338/421/451/547/592/642` · `IdeaView.tsx:162/242/328/409/442/458/577` · `TaskView.tsx:141/279/361/385/491` · `MediaView.tsx:129/415` · `GenericObjectView.tsx:95/181/311/342/372/398` |
| 六视图框架 | `AppFlowyViewContent.tsx:84/106/112/183/198/262/315/389/395` · `appFlowyViewModel.ts:24/82/86` · `AppFlowyViewControls.tsx:106/214/271/345/479/555/675/768` · `useAppFlowyViews.ts:110/236` · `useObjectFilters.tsx:97/445` |
| 既有拖拽基座 | `Board.tsx`（dnd-kit sensors / `DragOverlay` / 分批 60） · `boardUtils.ts` · `ObjectTable.tsx`（列宽手柄 :153/339/412 附近） · `objectTableModel.ts:200/216/557/578/615` |
| 右侧栏 | `DetailPanel.tsx:12/26/75/79/93/107/147/275/347/403` · `DetailScaffold.tsx:88/190` · `ObjectWorkspace.tsx:679/846/1112/1119/1603` · `detailPanelWidth.ts:18/28/108` · `index.css:3769–3793/3888–3909/4642–4644` · `TaskDetailView.tsx:521` · `IdeaDetailView.tsx:452` · `MediaDetail.tsx:100/210/221` · `CalendarDayPanel.tsx` |
| 左侧栏 | `ProgressiveSidebar.tsx:33/39/41/56/63/76/85/100/104/155–174/187/199/214/216/261/287/302/452` · `index.css:246/966` |
| 记录页 | `App.tsx:6879–6894/6932` · `HomeDigestPanel.tsx:61/114/127/129/247/283` |
| 日历 | `GlobalCalendarView.tsx:643/676/685/1066/1073/1160/1164/1228` · `WeekGrid.tsx` · `CalendarDayPanel.tsx` · `index.css` `.sg-calendar__*` |
| 样式漂移 | `index.css:297–299/1497–1501/2028/3561–3574/3724–3726/3738–3752/4395–4403/4427–4429/2881–2889` · `SearchInput.tsx:159` · `QuickAddShell.tsx:114` · `designTokens.ts:81` · `SchemaFieldEditor.tsx:304` |
| 设计 token 镜像 | `src/index.css`（:root / @theme / `--sg-*`） · `src/design/designTokens.ts` · `src/design/dataView.ts` · `src/design/uiKit.ts` · `src/utils/typography.ts` |

---

> **与 design.md 的关系**：任何数值冲突以 `docs/design/design.md` v3.0 为准（§21–§32）；本文件的阶段划分与文件路径是**执行建议**，派工时可按实际 item 号重排，但「先文档 → 基础组件 → 逐对象接入 → 样式统一 → 移动端」的顺序不变。
