# Item 135 验收报告 — v3.0 阶段 3A：任务 / 灵感 / 笔记对象接入

**基线**：本地 `main` `0c7a431`（item 134：v3.0 阶段 2 DataView 基座 + 待办试点）
**规范**：`docs/design/design.md` v3.0（§21 字阶 · §24 DataView · §26 对象页）+ `docs/design/architecture-v3.md`（§2 / §3 / §5 阶段 3A / §8 文件所有权）+ `docs/design/ui-item134-acceptance.md`（DataView API 与用法）
**范围**：任务（Task）/ 灵感（Idea）/ 笔记（Note）三个对象接入「一份 `ObjectViewSchema` + 一个 `<ObjectPage/>` 壳」；`src/App.tsx` 未改；旧组件文件保留待阶段 3 末统一下线。
**实测脚本**：`scripts/verify-item135-cdp.mjs`（独立端口 + 隔离 `SHIGUANG_DATA_DIR` 临时目录 + 临时 Chrome profile，不触碰 3000 预览与 `~/.shiguang/data`）
**证据**：`docs/design/ui-item135-shots/`（27 张截图）+ `docs/design/ui-item135-shots/metrics.json`（52/52 checks 全绿）

---

## 1. 改动清单

### 新增：对象 schema 与薄壳

| 文件 | 职责 |
| --- | --- |
| `src/features/task/taskSchema.ts` | 任务 `ObjectViewSchema`：10 数据字段 + 中文状态/权限选项 + `boardField: 'status'` + `timelineField: 'updated_at'` + `feedField: 'updated_at'` + `createTaskSchema({ onSetState })` 写入口 |
| `src/features/task/TaskQuickFilters.tsx` | 任务快捷筛选条（既有状态 chips + 计数、权限下拉、条件 chips、清空），写入 DataView 视图级 `view.filter` |
| `src/features/idea/ideaSchema.ts` | 灵感 `ObjectViewSchema`：9 数据字段 + 中文成熟度选项 + `boardField: 'status'` + `timelineField: 'created_at'` + `feedField: 'updated_at'` + `createIdeaSchema({ onSetMaturity })` 写入口 |
| `src/features/note/noteSchema.ts` | 笔记 `ObjectViewSchema`：10 数据字段 + 中文状态选项 + 只读看板（无 `writeField`）+ `timelineField/feedField: 'updated_at'` + `legacyViewAliases: { card: 'gallery' }` |
| `src/features/note/NotesView.tsx` | 笔记页薄壳实现（`ObjectsPage` + `noteSchema`） |

### 改造：三个对象页瘦身（导出名与 props 接口不变）

| 文件 | 改动 |
| --- | --- |
| `src/features/task/TaskView.tsx` | `createTaskSchema({ onSetState })` + `<ObjectPage/>` + `<TaskQuickFilters/>`（`toolbarExtras`）；删除 `TaskBoard` / `ObjectTable` / `TaskDetailView` 列表内联列定义 / `ObjectQuickAdd` / 旧 `AppFlowyView*` / `TableConfig` / `BoardConfig` 引用；保留 `TaskDetailView`（`selectedObjectId` 内嵌分支不变）、`scopeHandler` side-effect、状态/权限/产物/日志与授权/取消/删除等既有回调；顶栏「新建任务」→ 既有 `ObjectFormModal`（`onCreate`）；空态「跳到输入框」聚焦底部 composer |
| `src/features/idea/IdeaView.tsx` | `createIdeaSchema({ onSetMaturity })` + `<ObjectPage extraViews/>`；删除 `Board` / `IdeaBoardCard` / `ObjectTable` / `ObjectQuickAdd` / 旧 `AppFlowyView*`；`IdeaGraphView` 保留为 `graph` 例外（`React.lazy` 懒加载、视图标签可切换、移动端降级列表走 `fieldDisplay`）；保留 `IdeaDetailView` 与 `registerIdeaScopeHandlers` |
| `src/features/note/NotesView.tsx`（原路径，改为兼容 re-export） | `export { NotesView, type NotesViewProps } from './note/NotesView'`，`App.tsx` import 路径不变 |
| `src/features/NotesView.tsx` → `src/features/note/NotesView.tsx` | `noteSchema` + `<ObjectPage/>`；删除 `ObjectTable` / `CardView` / `ObjectTimeline` / `ObjectQuickAdd` / 旧 `AppFlowyView*` / `TableConfig`；阅读态 Markdown 详情仍在既有 `ObjectWorkspace` / `NoteBodyPanel`（未改）；表格无左侧选择键；时间线由 DataView 内置 `timeline` 承载 |

### 共享层最小可选扩展（向后兼容，供并行对象 worker 复用）

| 文件 | 扩展（全部为可选 props / 可选 schema 字段，缺省行为不变） |
| --- | --- |
| `src/components/dataview/types.ts` | 新增 `ObjectViewSchema.legacyViewAliases?: Record<string, string>`；新增 `ExtraDataView<T>`（`id / label / icon? / render({rows})`） |
| `src/components/dataview/useDataViewPrefs.ts` | `useDataViewPrefs(schema, extraViewIds?)`：当前视图校验计入额外视图 id；`readSavedViewId` 按 `schema.legacyViewAliases` 解析旧 id（且不覆盖内置同名 id，如 `list`） |
| `src/components/dataview/DataView.tsx` | `DataViewProps.extraViews?`：额外标签参与切换 + 激活时渲染 `render({ rows: sorted })`（应用当前筛选/排序）；`data-dataview-view` 仍为内置 `view.type`，`data-dataview-view-id` 可为额外 id；`boardWritable` 传给工具栏 |
| `src/components/dataview/DataViewTabs.tsx` | `DataViewTabsProps.extraViews?`：渲染只读额外标签（`data-extra-view="true"`，不可重命名/复制/删除）+ 溢出菜单项 + roving tabindex 计入 |
| `src/components/dataview/DataViewToolbar.tsx` | `boardWritable?: boolean`（缺省 true）：只读看板显示 `data-dataview-board-hint`「当前看板只读（该对象没有可写的状态字段）」 |
| `src/features/ObjectPage.tsx` | `ObjectPageProps.extraViews?` 透传给 `DataView` |

### 测试 / 脚本 / 文档

- 新增 `src/utils/uiItem135.test.ts`（A–G：schema 契约、fieldDisplay 零 raw 值、薄壳、共享扩展兼容、持久化种子/清洗、验收证据）。
- 校准受三对象页改动影响的旧测试（不删不变量，按新结构落点）：`uiItem106`、`uiItem115`、`uiItem119`、`uiItem76`、`uiItem79`、`uiItem81`、`uiMobile`、`uiR12Table`（`uiItem134` 断言未破）。
- 新增 `scripts/verify-item135-cdp.mjs`（52 项断言 + 27 张截图 + metrics.json）。
- 本验收报告 + 截图目录 `docs/design/ui-item135-shots/`。

---

## 2. 每个对象 schema 摘要

### 任务 `taskSchema`（`src/features/task/taskSchema.ts`）

- **specUrn / 标题**：`SPEC_URNS.TASK`；`getTitle` = `payload.title`（空 → 未命名任务）；`getUpdatedAt` = `updated_at`。
- **字段（10）**：`title`（text/260）· `status`（status/writable，排队中 neutral / 待授权 warning / 执行中 info / 已完成 success / 失败 danger，`display → normalizeTaskState`）· `permission_scope`（enum，本地读取 / 本地写入 / 网络请求 / 受控执行，`display → taskPermissionScopeOf`）· `artifacts`（number，`taskArtifactsOf().length`，0 → `—`）· `logs`（number，`taskLogsOf().length`，0 → `—`）· `content`（longtext/60，画廊摘要）· `updated_at`（datetime）· `created_at`（datetime，defaultHidden）· `summary`（longtext，defaultHidden）· `tags`（tags，defaultHidden）。
- **boardField**：`status`（5 列，可跨列拖拽）。
- **timelineField / feedField**：`updated_at` / `updated_at`（task.v1 payload 无 `due_at`，按更新时间排布；DataViewTimeline 支持任意 datetime 字段）。
- **writeField**：`createTaskSchema({ onSetState })`：仅 `status` → `onSetState(obj, normalizeTaskState(value))`；缺省/未知字段 no-op；无依赖时 `writeField` 缺省（只读）。
- **派生筛选**：无独立 `filterOnlyFields`（`permission_scope` 作为 enum 数据字段直接进筛选面板，中文字段/取值）。
- **重建的既有能力**：状态 chips + 计数 / 权限下拉快捷筛选（`TaskQuickFilters` → `view.filter`）；详情/授权/取消/删除/AI 整理仍走 `TaskDetailView` 与既有回调。

### 灵感 `ideaSchema`（`src/features/idea/ideaSchema.ts`）

- **specUrn / 标题**：`SPEC_URNS.IDEA`；`getTitle` = `ideaDisplayTitle`（title → content 首行 → 无标题灵感）。
- **字段（9）**：`title`（text/260）· `status`（status/writable，成熟度：火花 neutral / 孵化中 info / 可立项 success / 已归档 muted，`display → ideaMaturityOf`）· `content`（longtext/60，label 摘要，画廊摘要）· `trigger_context`（text/24）· `tags`（tags）· `updated_at`（datetime）· `created_at`（datetime，defaultHidden）· `pinned_at`（bool，`display → isIdeaPinned`，defaultHidden）· `next_question`（longtext，defaultHidden）。
- **boardField**：`status`（4 列：火花/孵化中/可立项/已归档，可跨列拖拽写回）。
- **timelineField / feedField**：`created_at` / `updated_at`。
- **writeField**：`createIdeaSchema({ onSetMaturity })`：仅 `status` → `onSetMaturity(obj, normalizeIdeaMaturity(value))`；无依赖时只读。
- **图谱例外**：`IdeaGraphView` 不在 schema 内；IdeaView 通过 `extraViews` 提供 `graph` 标签（lazy 加载，移动端降级列表）。

### 笔记 `noteSchema`（`src/features/note/noteSchema.ts`）

- **specUrn / 标题**：`SPEC_URNS.NOTE`；`getTitle` = `getObjectTitle`。
- **字段（10）**：`title`（text/260）· `status`（status，草稿 neutral / 撰写中 info / 已定稿 success / 已归档 muted，`display → getNoteMeta.status`）· `category`（text/16，`getNoteMeta.category`）· `summary`（longtext/60，`getNoteMeta.preview`：summary || stripMarkdown(content)）· `tags`（tags，`getNoteMeta.tags`）· `word_count`（number，`getNoteMeta.wordCount`）· `updated_at`（datetime）· `created_at`（datetime，defaultHidden）· `pinned_at`（bool，`getNoteMeta.isPinned`，defaultHidden）· `aliases`（tags，defaultHidden）。
- **boardField**：`status`（4 列；**只读看板**：无 `writeField` → 无拖拽手柄 + 工具栏提示「当前看板只读（该对象没有可写的状态字段）」）。
- **timelineField / feedField**：`updated_at` / `updated_at`（笔记流时间线由 DataView 内置 `timeline` 视图承载）。
- **writeField**：无（NotesView 列表页没有字段写回回调；状态/字段编辑仍在既有详情 `ObjectWorkspace` / `NotePropertiesEditor`）。
- **旧视图 id 别名**：`legacyViewAliases: { card: 'gallery' }`（旧 `shiguang_view_<note urn>` / `shiguang_note_view_mode` 存 `card` → 命中内置「画廊」）。

> 三个 schema 的 `fields` 均不含 `derived` 项；所有字段展示统一经 `fieldDisplay`（`DataViewFieldCells` / `displayOf`），零英文枚举 / 零 ISO / 零 `[object Object]`。

---

## 3. 持久化与旧偏好迁移

| 项 | 行为 |
| --- | --- |
| 视图集合 | 服务端 meta `data_views_v2`；三个对象内置 6 视图 id = `table / board / gallery / list / feed / timeline`（不可删除，可重命名/复制）；自定义 `af_*` |
| 旧 `appflowy_views_v1` | 首次读缺失 v2 时自动迁移并写回 v2（v1 保留不删）；`af_legacy_task` 等旧视图保留 |
| 旧列/看板偏好 | `shiguang_columns_<urn|short>` / `shiguang_board_<urn|short>` 双后缀兼容（短名 `task` / `idea` / `note`），并入内置 `table` 的 `fields.order/hidden` 与内置 `board` 的 `collapsedColumns` |
| 旧视图 id | 待办旧 `list` 语义沿用 item 134 落库（命中内置列表）；笔记旧 `card` → `gallery`（别名）；灵感旧 `graph` → 额外视图 `graph` 直接命中；任务旧 `board` 命中内置看板 |
| 排序 / 筛选 | 全部 v2 视图统一写 `view.sort` / `view.filter`（在 `data_views_v2` 内）；任务快捷筛选写 `view.filter` 条件组 |
| 字段顺序 / 宽度 / manualOrder / 折叠列 | `view.fields.order/hidden/widths` · `view.manualOrder` · `view.collapsedColumns`（全部随 `data_views_v2` 持久化，reload 保持） |

---

## 4. 实测证据（`scripts/verify-item135-cdp.mjs` · 52/52 · 27 张截图）

| 验收项 | 断言（metrics.checks） | 证据（metrics 字段 / 截图） |
| --- | --- | --- |
| 旧偏好迁移（任务）：预置 `appflowy_views_v1` + `shiguang_columns_task` + `shiguang_board_task` → 写 `data_views_v2` | `migrationV2Written` / `migrationLegacyViewKept` / `migrationTableOrderKept` / `migrationTableHidden` / `migrationBoardCollapsed` / `migrationLegacyTabVisible` | `tableOrder = title, status, permission_scope, artifacts`；`tableHidden = [logs]`；`boardCollapsed = [completed]`；`af_legacy_task` 标签可见 |
| 三对象内置六视图 + 干净默认态 | `cleanSixBuiltins` | `data_views_v2` 中 task / idea / note 均含 6 内置 id |
| 旧视图 id 别名 | `noteCardAlias` / `ideaGraphAliasAndLoaded` | 笔记 `shiguang_view_<note> = card` → `viewId=gallery`、`galleryCards=4`；灵感 `shiguang_view_<idea> = graph` → `viewId=graph`、`extra=graph` |
| 六视图全部可用 + 零 raw 值（三对象） | `taskSixViewsOk` / `ideaSixViewsOk` / `noteSixViewsOk` / `rawValuesZero` | `report.objects.{taskViews,ideaViews,noteViews}`：六视图 `rawMatches=[]`，行数 6 / 5 / 4；截图 `pc-1440-light-task-{table,board,gallery,list,feed,timeline}.png`、`idea-{table,board}.png`、`note-{gallery,table,timeline}.png` |
| 灵感图谱例外（懒加载 + 可用） | `ideaGraphAliasAndLoaded` / `ideaGraphCanvas` | `graphView=true`、`canvas=true`、`graphEmpty=false`；截图 `pc-1440-light-idea-graph.png` |
| 笔记阅读态 Markdown 详情 | `noteMarkdownRead` | 点击行 → `ObjectWorkspace` 渲染 `.markdown-body`（标题/正文可见）；截图未变 |
| 笔记表格无左侧选择键 | `noteNoRowSelection` | `checkboxCount=0`、`selectionBar=0`、`colSelect=0`；`DataViewTable` 无 selectable/rowSelection |
| 笔记只读看板提示 | `noteBoardReadOnly` | `hint="当前看板只读（该对象没有可写的状态字段）"`、`handles=0`、`cols=4`；截图 `pc-1440-light-note-board.png` |
| ① 列重排（任务）+ 实时竖线 + reload 保持 | `colReorderIndicator` / `colReorderChanged` / `colReorderPersisted` | `indicator {w:2,h:46,bg:rgb(94,106,210)}`；`title,status,permission_scope… → title,permission_scope,status…`；截图 `pc-drag-01-column-reorder-indicator.png` |
| ② 列宽拖拽 + px tooltip + 双击自适应 + reload | `colResizeIndicator` / `colResizeChanged` / `colResizeDblClick` / `colResizePersisted` | `112px → 183px（tooltip "183px"）→ 双击 104px → reload 104px`；截图 `pc-drag-02-column-resize-indicator.png` |
| ③ 行顺序拖拽（灵感）+ 实时横线 + reload 保持 | `rowReorderIndicator` / `rowReorderChanged` / `rowReorderPersisted` | `indicator {w:1312,h:2}`；`v135_idea_spark ↔ v135_idea_growing` 顺序互换并保持；截图 `pc-drag-05-row-reorder-indicator.png` |
| ④ 看板跨列写回（任务 5 列 / 灵感 4 列）+ 实时指示 + reload | `taskBoardCrossIndicator` / `taskBoardCrossMoved` / `taskBoardCrossPersisted` / `ideaBoardCrossIndicator` / `ideaBoardCrossMoved` / `ideaBoardCrossPersisted` | 任务：`queued → running`（`statusAfter=running`、reload 后卡片仍在 running 列、`cols=5`）；灵感：`spark → growing`（`statusAfter=growing`、reload 保持、`cols=4`）；`indicator {target, line:true, overlay:true}`；截图 `pc-drag-06/07-*.png` |
| 工具栏：任务快捷筛选（状态 chips + 权限下拉） | `taskQuickFilters` / `taskQuickFilterApply` | 6 个状态 chips（含计数）+ `全部权限` 下拉；筛选 `running` → 2 行 / 徽标 1 / 条件 chip 1；清空 → 6 行 |
| 面板：筛选（中文字段）/ 排序 / 字段配置 / 密度 | `filterPanel` / `sortPanel` / `fieldConfigDerivedHidden` / `densityCompact` | 筛选面板含「状态 / 权限」中文字段；排序面板字段可选；字段配置无派生项 + 宽度输入；密度声明 36（实测 37 ↔ 33）；截图 `pc-panel-02/04/05-*.png` |
| 视图新增 / 重命名 / 复制 / 删除 / reload + 内置不可删（笔记） | `viewCrud` / `viewPersisted` / `builtinUndeletable` | `af_*` 新建 → 改名「验收视图改名」→ 复制 → 删除副本；reload 后改名视图保留、副本消失；内置删除按钮 disabled |
| 布局铁律 | `noInlineQuickAdd` / `createBtnPresent` / `composerDocked` / `singleScrollArea` / `fixedChrome` | `quickAddCount=0`、`inlineInputs=0`；`composerBottom=884`（900 视口，滚动前后不变）；`mainScroll 900=900`、`pageScroll 740=740`、`contentScrollable=auto`；工具栏滚动前后 delta 0；顶栏 `data-object-create` 存在 |
| 字阶 6 档（浅/深） | `fontScaleSixTiers` | 浅/深 `badCount=0`，`sizeSet ⊆ {11,12,14,16,18,20}` |
| 手机 390×844 卡片降级 + 图谱降级 | `mobileTaskCards` / `mobileIdeaGraphFallback` / `mobileNoteCards` | 任务：`cardsVisible=1 / gridVisible=0 / cardRows=6 / overflowX=0 / pageScroll 759=759`；灵感图谱：`fallbackVisible=true / rows=5 / overflowX=0`；笔记：`cardsVisible=1 / cardRows=4 / overflowX=0`；截图 `mobile-390-task-cards.png`、`mobile-390-idea-graph-fallback.png`、`mobile-390-note-cards.png` |
| 深色 + 截图存档 | `screenshots` | 27 张（PC 浅色 14：任务六视图 + 灵感表格/看板/图谱 + 笔记画廊/表格/看板/时间线；拖拽 5 张；面板 3 张；PC 深色 3 张；手机 3 张）；`components/dataview` 沿用既有 6 档字阶断言 |

### 质量门

- `pnpm check`（`tsc --noEmit` + 全部单测 + `vite build`）全绿。
- `pnpm build` 全绿（`dist/` + `server.js`）。
- 零新依赖（`package.json` dependencies 保持 20 项，未新增）。

### 复现命令（隔离环境，不触碰 3000 预览与 `~/.shiguang/data`）

```bash
pnpm build
node scripts/verify-item135-cdp.mjs            # 自启隔离端口 + 临时 SHIGUANG_DATA_DIR + 临时 Chrome profile
# 输出：docs/design/ui-item135-shots/*.png + metrics.json（52/52 checks）
```

---

## 5. 遗留 / 说明

1. **笔记看板只读**：`NotesView` props 仅有 `objects / blobsById / onSelect / onCreate / onQuickCreate`，无字段写回回调；按「无 `writeField` = 只读看板」口径，看板不显示拖拽手柄并给出只读提示（笔记状态编辑仍走既有详情）。若希望笔记看板可拖改状态，需 App 给 `NotesView` 传 `onSaveField`（`applyHumanFieldPatch`）后再在 `createNoteSchema` 接 `writeField`（会触碰 `src/App.tsx`，本批按文件所有权未改）。
2. **笔记画廊封面**：`DataViewGallery` 使用首字封面（通用画廊），未接 `blobsById` 的笔记 `cover_ref` / `media_refs` 图片封面；需在 `DataViewGallery` 增加可选 `renderCover` 后接线（阶段 3C 媒体图片墙可一并处理）。
3. **任务搜索范围**：旧 `TaskView` 页内搜索覆盖「标题 / 权限 / 产物名 / 日志行」；接入 DataView 后关键词搜索走 `searchTextOf`（标题 + 标签 + text/longtext 字段：content/summary），权限改为筛选面板字段、产物/日志改为计数列；如需按产物名/日志全文搜索，需在共享层扩展 `schema.searchFields` 或 `searchText` 钩子。
4. **旧排序键不迁移**：`shiguang_task_sort` / `shiguang_idea_sort` / `shiguang_note_sort` 为旧本地排序偏好，读迁移仅覆盖 `shiguang_columns_*` / `shiguang_board_*` / `appflowy_views_v1` / `shiguang_todo_sort`；旧排序未并入 v2 `view.sort`（可在排序面板重设，按 architecture-v3 §4.4 回滚口径可接受）。
5. **任务时间线字段**：architecture-v3 §3.2 表写 `payload.due_at`，但 task.v1 schema 无 `due_at` 字段；本批 `timelineField = 'updated_at'`（按更新时间排布），如需按完成/提醒时间可切字段。
6. **笔记时间线粒度**：旧 `shiguang_note_timeline_granularity`（年/月/日）与 `TimelineGranularityControl` 不再由笔记页自写；DataViewTimeline 按日分桶。旧键保留未删，粒度能力并入 DataView 时间线配置可留后续统一（共享层）。
7. **DataView 继承遗留**（item 134 §4）：看板列拖拽重排、画廊/时间线条目拖拽、表格 >100 行虚拟滚动未做；`TaskDetailView` / `IdeaDetailView` 右侧栏统一属阶段 4。
8. **旧组件文件保留**：`ObjectTable.tsx` / `Board.tsx` / `CardView.tsx` / `TaskBoard.tsx` / `IdeaBoardCard.tsx` / `AppFlowyView*` / `ObjectQuickAdd.tsx` / `QuickAddShell.tsx` 未删（阶段 3 全部合并后统一收尾）。
9. **`ObjectPageShell` / `ObjectQuickAdd` 仍被其它对象页引用**：阶段 3B/3C 对象（账单/日程/联系人/剪藏/视觉/自定义）保持旧实现。
