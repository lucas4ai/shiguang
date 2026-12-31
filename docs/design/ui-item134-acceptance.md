# Item 134 验收报告 — v3.0 阶段 2：DataView 基座 + 待办（Todo）试点

**基线**：本地 `main` `9915e31`（item 133 阶段 1 共享层：v3Tokens / fieldDisplay / fieldOrder / viewConfig + viewConfigMigration / DragHandle·DropIndicator·useDataViewDrag / DetailPanelFieldList）
**规范**：`docs/design/design.md` v3.0（§21 字阶 · §22 组件 · §24 DataView · §26 对象页）+ `docs/design/architecture-v3.md`（§1–§5 / §8 / §9）
**范围**：只做 DataView 基座 + 待办试点；其余 8 个对象页保持旧实现（阶段 3A/3B/3C 接入）。
**实测脚本**：`scripts/verify-item134-cdp.mjs`（独立端口 + 隔离 `SHIGUANG_DATA_DIR` 临时目录 + 临时 Chrome profile，不触碰 3000 预览与 `~/.shiguang/data`）
**证据**：`docs/design/ui-item134-shots/`（19 张截图）+ `docs/design/ui-item134-shots/metrics.json`（44/44 checks 全绿）

---

## 1. 改动清单

### 新增：`src/components/dataview/`（DataView 基座全套）

| 文件 | 职责 |
| --- | --- |
| `types.ts` | `ObjectViewSchema<T>`（specUrn / label / getId / getTitle / getUpdatedAt / fields / filterOnlyFields / boardField / timelineField / feedField / writeField）+ `ViewFieldDef<T>`（`FieldDef<T> + defaultHidden?`） |
| `dataViewModel.ts` | 纯函数模型：字段取值 / `resolveViewFields`（视图 > spec > 旧 columns > schema）/ 筛选（复用 `matchesFilterState`）/ 排序（≤3 级 + `manualOrder`）/ 分组 / 列宽（clamp / default / autoFit）/ 拖拽落位（`resolveInsertIndex` / `moveIdToPosition` / `updateManualOrderForMove` / `mergeManualOrder` / `reorderKeysByBoundary` / `stepIdOrder`）/ 内置六视图 + 旧偏好种子 + 视图清洗 / `createViewForSchema` / `viewTypeAvailability` |
| `useDataViewPrefs.ts` | 视图配置读写：meta `data_views_v2`（`readViewsV2` 自动迁移 `appflowy_views_v1`，60ms 合并防抖写回）+ 当前视图 `shiguang_view_<urn>` + 旧偏好种子 + 内置视图补齐 + 模块级缓存/订阅 |
| `DataView.tsx` | 外壳：Tabs + Toolbar + 唯一滚动内容区 `[data-object-content]` + 空态/骨架；筛选 / 排序 / 搜索 → 视图级 `view.filter` / `view.sort`；`toolbarExtras(api)` 注入固定快捷条 |
| `DataViewTabs.tsx` | 视图标签条（切换 / 新增 6 类型面板 / 双击重命名 / 复制 / 删除 / 溢出「全部视图」菜单；roving tabindex ←→/Home/End/Enter/Space） |
| `DataViewToolbar.tsx` | 统一工具栏（搜索 32·14 / 筛选 / 排序 / 分组 / 字段 / 密度 / 卡片尺寸；按钮 28；面板 300 右缘对齐；Esc/点击外部关闭） |
| `DataViewTable.tsx` | 表格：列重排（表头 DragHandle + 竖线指示）/ 列宽（8px 手柄 + px tooltip + 双击·Enter 自适应 + 键盘 ±8/Shift32）/ 行排序（行首 DragHandle + 横线指示，写 `manualOrder`）/ 分组行 / 手机 `<md` 卡片降级 |
| `DataViewBoard.tsx` | 看板：按可写枚举分列（280–320）/ 跨列拖拽写回对象字段（`writeField`/`onMutate`）/ 列内排序 `manualOrder` / 目标列高亮 + 插入线 + 跟手浮层 + 原位占位 / 列折叠 / 每列 60 + 显示更多 / 键盘 ←→ 换列 + ↑↓ 换位 |
| `DataViewGallery.tsx` | 画廊：封面（首字）+ 标题 14/500 + 摘要 14/400（优先 longtext）+ 标签胶囊 + meta；S/M/L 卡片尺寸切换列数 |
| `DataViewList.tsx` | 列表：40/56（compact 32/48）+ 行首 DragHandle 行排序（`manualOrder`）+ 落位横线 + 键盘 |
| `DataViewFeed.tsx` | 动态：按时间字段倒序（默认 50 条）+ 时间 12/400 tabular |
| `DataViewTimeline.tsx` | 时间线：日期字段横向日期列（168）+ 条目 44 + 横轴滚动 + 无日期桶 |
| `DataViewFieldConfig.tsx` | 字段配置：显隐 checkbox（标题锁定）/ 顺序拖拽（DragHandle + DropIndicator + 键盘）/ 宽度输入 56–480（table/list）/ 恢复默认；派生字段不列 |
| `DataViewSortPanel.tsx` | 排序面板：≤3 级（字段 + 方向切换 + 删除 + 添加；超 3 级禁用；提示手动拖拽顺序被清除） |
| `DataViewFilterPanel.tsx` | 筛选面板：AND/OR 条件组 + 条件行（字段 optgroup：数据字段 / 派生筛选「已逾期」）+ 复用 `ValueControl` |
| `DataViewEmpty.tsx` | 空态（empty / filtered / timeline）+ 骨架（36 高 ×5） |
| `DataViewFieldCells.tsx` | 唯一字段展示出口：`fieldDisplay` → 状态/枚举色点 + 中文、优先级旗标、标签胶囊、日期/数值 tabular、布尔/链接 icon、占位 `—` |
| `DragHandle.tsx` / `DropIndicator.tsx` / `useDataViewDrag.tsx` | 阶段 1 原语（本阶段只复用，不改手势参数） |
| `index.ts` | 统一导出 |

### 新增 / 改造：对象页

| 文件 | 改动 |
| --- | --- |
| `src/features/ObjectPage.tsx`（新） | 通用对象页壳：页头（标题 20/600 + 计数 + 顶栏「新建」→ `ObjectFormModal`）+ `<DataView>`；不接管底部 composer（composer 仍由 App 渲染为 flex 列 `shrink-0` 最后成员） |
| `src/features/todo/todoSchema.ts`（新） | 待办 schema：9 个数据字段（title / status / priority / due_at / subtasks / recurrence / tags / notes / updated_at，后三者 `defaultHidden`）+ 派生筛选项 `overdue`（已逾期）+ `boardField: 'status'` + `timelineField: 'due_at'` + `feedField: 'updated_at'` + `createTodoSchema({ onSetTodoStatus })` 写入口 |
| `src/features/todo/TodoQuickFilters.tsx`（新） | 快捷筛选条：状态 chips（全部/未完成/进行中/已完成/已取消 + 计数，写视图级 `view.filter`）+ 优先级下拉（`quick_` eq 条件）+ 条件 chips + 清空 |
| `src/features/todo/TodoView.tsx`（新实现） | 瘦身：筛选待办 + 计数 + `createTodoSchema` + `<ObjectPage schema toolbarExtras onCreate onOpen onMutate onGoCapture/>`；**删除内联「添加待办」输入**（不渲染 `TodoQuickAdd` / `QuickAddShell`）；不再引用 AppFlowy 六视图 / `TableConfigControl` / `TodoBoardConfigControl` / `ObjectTable` / `useObjectFilters`；顶栏「新建待办」→ 打开既有 `ObjectFormModal`；空态「跳到输入框」聚焦底部 composer（回退 `onGoCapture`） |
| `src/features/TodoView.tsx` | 兼容 re-export（`export { TodoView } from './todo/TodoView'`，保持 `App.tsx` import 路径不变） |

### 测试 / 脚本 / 文档

- 新增 `src/components/dataview/dataViewModel.test.ts`（8 组纯函数单测）+ `src/utils/uiItem134.test.ts`（A–G 验收不变量）。
- 校准受待办页改动影响的旧测试（不删不变量，按新结构落点）：`uiItem105`（105-3/4/5/6/8/10）、`uiItem115`（115-2/4/5）、`uiItem119`（119-A）、`uiItem76`、`uiItem79`（79-2/3）、`uiItem81`（81-1/4）、`uiItem84to88`、`uiItem89v4`、`uiItem92`、`uiMobile`（R16）、`uiR12Table`、`ObjectTable.test`、`todoCancelUi`、`uiFeedback`。
- 新增 `scripts/verify-item134-cdp.mjs`（44 项断言 + 19 张截图 + metrics.json）。
- 文档：`docs/design/design.md` 新增 §24.12 + §24.4 三行补充；`docs/design/architecture-v3.md` 阶段 2 标为已完成 + §4.1 旧键兼容补注；本验收报告。

---

## 2. DataView API 摘要

### Schema / 视图

```ts
ObjectViewSchema<T> = {
  specUrn; label;
  getId(obj); getTitle(obj); getUpdatedAt(obj);
  fields: ViewFieldDef<T>[];            // 数据字段（derived 不进这里）
  filterOnlyFields?: ViewFieldDef<T>[]; // 派生筛选项（如 overdue）
  boardField?; timelineField?; feedField?; titleField?;
  writeField?(obj, fieldKey, value): void | Promise<void>; // 看板跨列写回
}
```

### 持久化键

| 数据 | 键 / 位置 | 说明 |
| --- | --- | --- |
| 视图集合 | 服务端 meta `data_views_v2` | `{ version: 2, views: Record<specUrn, ViewConfig[]> }`；60ms 合并防抖写回；`readViewsV2` 缺失时读 `appflowy_views_v1` 迁移并写回（v1 不删） |
| 当前视图 | localStorage `shiguang_view_<specUrn>` | 值 = view.id（`af_` 前缀保留；非法 id 回退首个内置视图） |
| 排序 / 筛选 | `ViewConfig.sort` / `ViewConfig.filter`（在 `data_views_v2` 内） | 全部 v2 视图（含内置）统一写视图级（不再双写 `shiguang_sort_`/`shiguang_filters_`） |
| 手动排序 | `ViewConfig.manualOrder`（≤200，仅 `sort` 为空生效） | 设置排序规则即清除 `manualOrder` |
| 列宽 | `ViewConfig.fields.widths`（56–480） | 双击/Enter 自适应 = `max(88, 最长展示字符×8+80)` clamp 56–480 |
| 列顺序 / 隐显 | `ViewConfig.fields.order` / `hidden` | 优先级：view > `shiguang_field_order_v1[urn]` > 旧 `shiguang_columns_*` > schema；title 恒首不可拖/不可隐藏 |
| 旧偏好种子 | `shiguang_columns_<urn|short>` / `shiguang_board_<urn|short>` / `shiguang_todo_sort` | 双后缀兼容（待办短名 `shiguang_columns_todo` / `shiguang_board_todo`）→ 内置 `table` order/hidden + 内置 `board` collapsedColumns + table sort 种子 |
| 视图集合 / 布局偏好 | 无新增 | 服务端无改动（复用既有 `repository.getMeta/setMeta` 通用 meta 通道） |

### 内置视图

`table`（表格）/ `board`（看板）/ `gallery`（画廊）/ `list`（列表）/ `feed`（动态）/ `timeline`（时间线）—— id = 视图类型，不可删除（可重命名 / 复制）；自定义视图 id `af_*`。

### 四类拖拽（全部复用阶段 1 `DragHandle` / `DropIndicator` / `useDataViewDrag`）

| 类型 | 触发 | 落位指示（实时） | 持久化 | 键盘 |
| --- | --- | --- | --- | --- |
| ① 列重排 | 表头左侧 `DragHandle`（标题锁定） | 2px accent 竖线（`data-drop-indicator` + `data-col-drop`，高 = 表头 34+12） | `view.fields.order` | Space/Enter 拿起 → ←/→ → Space/Enter 放下 → Esc；`aria-live` 播报 |
| ② 列宽 | 列右缘 8px 手柄 | 竖线（`data-col-resize-indicator`）+ `NNNpx` tooltip（`data-col-resize-tooltip`） | `view.fields.widths`（≥56 ≤480） | 手柄 focus：←/→ ±8（Shift 32）、Enter 自适应；双击自适应 |
| ③ 行排序 | 行首 `DragHandle`（表格/列表） | 2px accent 横线（`data-row-drop`）+ 原位 `sg-drag-source` | `view.manualOrder` | Space → ↑/↓ → Space；Esc；播报 |
| ④ 看板跨列 | 卡片左上 `DragHandle` | 目标列高亮（`data-drop-target` + `data-board-target="true"`）+ 卡片间插入线（`data-board-drop`）+ 跟手浮层（`data-drag-overlay`）+ 原位占位 | `onMutate` → `onSetTodoStatus`（对象 `payload.status`）；列内 `manualOrder` | Space 拿起 → ←/→ 换列、↑/↓ 换位 → Space 放下；Esc；播报 |

统一手势参数（阶段 1 原语未改）：6px 起拖阈值 / 触控长按 220ms + 8px 容差 / 拖后 60ms 抑制 click / Esc 取消 / 边缘 40px 自动滚动（≤12px/帧）。

---

## 3. 实测证据（`verify-item134-cdp.mjs` · 44/44）

| 验收项 | 断言（metrics.checks） | 证据（metrics 字段 / 截图） |
| --- | --- | --- |
| 旧偏好迁移：预置 `appflowy_views_v1` + `shiguang_columns_todo` + `shiguang_board_todo` → 自动写 `data_views_v2` | `migrationV2Written` / `migrationLegacyViewKept` / `migrationTableOrderKept` / `migrationBoardCollapsed` / `migrationLegacyTabVisible` | `migration.tableOrder = title, priority, due_at, status, subtasks, recurrence, tags, notes, updated_at`；`tableHidden = [tags]`；`boardCollapsed = [done]`；`af_legacy_view` 标签可见 |
| 六视图全部可用 + 零 raw 值 | `cleanSixBuiltins` / `sixViewsOk` / `rawValuesZero` | `views.table/board/gallery/list/feed/timeline`（`rawMatches=[]`）；截图 `pc-1440-light-view-{table,board,gallery,list,feed,timeline}.png` |
| ① 列重排 + 实时指示 + reload 保持 + 键盘 | `colReorderIndicator` / `colReorderChanged` / `colReorderPersisted` / `colKeyboard` | `drag.columnReorder`；截图 `pc-drag-01-column-reorder-indicator.png` |
| ② 列宽拖拽 + 指示/tooltip + 双击自适应 + reload | `colResizeIndicator` / `colResizeChanged` / `colResizeDblClick` / `colResizePersisted` | `drag.columnResize`；截图 `pc-drag-02-column-resize-indicator.png` |
| ③ 行顺序拖拽 + 实时指示 + reload + 键盘 | `rowReorderIndicator` / `rowReorderChanged` / `rowReorderPersisted` / `rowKeyboard` | `drag.rowReorder`；截图 `pc-drag-03-row-reorder-indicator.png` |
| ④ 看板跨列写回状态并移动卡片 + 指示 + reload | `boardCrossColIndicator` / `boardCrossColMoved` / `boardCrossColPersisted` | `drag.boardCrossColumn.statusAfter = in_progress`；截图 `pc-drag-04-board-cross-column-indicator.png` |
| 视图新增 / 重命名 / 复制 / 删除 / reload + 内置不可删 | `viewCreate` / `viewRename` / `viewDuplicate` / `viewDelete` / `viewPersisted` / `builtinUndeletable` | `viewCrud`；截图 `pc-panel-01-create-view.png` |
| 面板：筛选（派生「已逾期」）/ 排序 / 字段配置 / 密度 | `filterPanelDerived` / `filterApplied` / `filterCleared` / `sortPanel` / `fieldConfigDerivedHidden` / `fieldConfigDrag` / `densityCompact` | `panels`；截图 `pc-panel-02-filter.png` / `03-filter-applied` / `04-sort` / `05-field-config`；密度声明行高 36 ↔ 32（实测含 1px 底边 37 ↔ 33） |
| 布局铁律：无内联输入 / composer 落底 / 一页不滚动 / 仅内容区滚动 / 关键区固定 | `noInlineQuickAdd` / `composerDocked` / `singleScrollArea` / `fixedChrome` | `layout`：`quickAddCount=0`、`composerBottom=884`（900 视口）、滚动前后 `composerBottom=884`、`pageScroll 740=740`、`mainScroll 900=900`、`contentScrollable=auto`、工具栏 top 滚动前后差 0 |
| 字阶 6 档（浅/深） | `fontScaleSixTiers` | `fontScale`（浅）+ `fontScaleDark`：`badCount=0`，sizeSet ⊆ {11,12,14,16,18,20} |
| 手机 390×844 卡片降级可用 | `mobileCardsUsable` / `mobileBoard` | `mobile`：`cardsVisible=1` / `gridVisible=0` / `cardRows=5` / `overflowX=0` / `pageScroll 759=759`；截图 `mobile-390-light-table-cards.png` / `mobile-390-light-board.png` |
| 截图存档 | `screenshots`（19 张） | `docs/design/ui-item134-shots/*.png`（PC 1440 浅/深、六视图、4 拖拽指示、5 面板、手机 2 张） |

### 质量门

- `pnpm check`（`tsc --noEmit` + 全部单测 + `vite build`）全绿（见交付说明）。
- `pnpm build` 全绿（产物含 `dist/` + `server.js`）。
- 零新依赖（`package.json` dependencies 未变）。

---

## 4. 遗留 / 需拍板

1. **看板列拖拽重排**（design.md §24.3 矩阵中 board「列重排」）：本阶段实现列折叠 + 卡片跨列/列内排序，未做列顺序拖拽（`ViewConfig` 暂无列顺序字段，需在 `viewConfig` 增加 `columnOrder?: string[]` — 属阶段 1 共享层文件，本阶段按 §8 只读，留给后续统一加键）。
2. **画廊 / 时间线条目拖拽**：矩阵中「卡片重排（手动排序）」「条目横向拖拽改日期」本阶段未实现（画廊/时间线只读展示 + 点击打开）；时间线改期需要各对象既有日期字段写入口（`writeField` 目前仅接 `status`）。
3. **表格 >100 行虚拟滚动**：未实现（沿用 `data-view-components.md` §1.4 阈值，待数据量验证）。
4. **旧 `shiguang_view_<urn>` 值 `list`**：旧待办表格视图 id 与内置 `list`（列表）同名；读到时命中「列表」内置视图（旧 `shiguang_columns_todo` 顺序已并入「表格」）。如需强制映射回「表格」，需在 `useDataViewPrefs` 增加一次性别名迁移（会破坏新 `list` 的持久化语义，故本阶段未做，请拍板是否接受现状）。
5. **排序 / 筛选旧键不双写**：v2 全部视图统一写 `view.sort` / `view.filter`；旧 `shiguang_sort_<urn>` / `shiguang_filters_<urn>` 不再更新（回滚到旧版会丢失 v3 期间的排序/筛选改动 = 可接受，与 architecture-v3 §4.4 回滚口径一致）。
6. **待办表格行内「勾选完成」**：DataViewTable 为通用数据表（无对象专属 checkbox 列），完成态改由详情 / 看板拖拽 / 卡片承担；旧待办行收起淡出动画不再作用于表格视图（`TodoRow` / 卡片 / 详情保留）。若需在表格内保留勾选列，建议以 schema 可选 `rowCheckbox?: { field, from, to }` 形式在阶段 3 统一加（避免破坏通用性）。
7. **旧组件下线**：`TodoQuickAdd` / `TodoBoardConfigControl` / `AppFlowyViewContent` / `AppFlowyViewControls` / `useAppFlowyViews` / `ObjectTable` / `Board` / `CardView` 文件保留（阶段 3 末统一删除）；`src/features/views` 薄适配层待阶段 3 收口。
8. **手机端 composer**：待办页手机端仍沿用既有底部 FAB 规则（§28.4），统一收口在阶段 7；本阶段只保证 `<md` 卡片降级可用、页面不横向溢出、一屏不滚动。
