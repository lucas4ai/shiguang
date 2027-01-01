# DataView 阶段 3 · Notion 式交互增强验收报告（item 157）

> 基线：`main 6194234`（阶段 0/1/2 全合入）。实现提交：**`6f6a206`**（本报告归档提交紧随其后）。
> 写域：`src/components/dataview/DataViewTable.tsx`、新增 `DataViewCellEditor.tsx` / `DataViewColumnMenu.tsx` / `DataViewContextMenu.tsx`、
> `src/components/dataview/DataView.tsx`、`src/features/ObjectPage.tsx`、`src/index.css`（仅 DataView 交互段 + `@theme static` `--text-tag` 修复）、
> 新增 `src/utils/uiItem157.test.ts`、验收产物 `docs/design/ui-item157-shots/` + 本文件。
> **未改**：`dataViewModel.ts` / `viewConfig.ts` / `useDataViewPrefs.ts` / `types.ts` / `*Schema.ts` / `DataViewToolbar.tsx` / `DataViewTabs.tsx` /
> `DataViewFieldConfig.tsx` / 其它视图组件 / `DataViewFieldCells.tsx`（无需改动）/ `App.tsx` / `ObjectFormModal.tsx` / 冻结验收脚本 `scripts/**`。
> **旧断言校准：0 处**（`uiItem106` 的 `!/rowSelection|selectable|data-table-selection-bar/` 等 DataViewTable 旧防混入断言原样通过，未放宽任何不变量）。

---

## 1. 改动清单

### 1.1 `DataViewTable.tsx`（六项交互宿主）

| 项 | 实现 |
| --- | --- |
| **① 行选择** | 顶部选择条：`[data-selection-toggle]` 开关（`aria-pressed`）+ `[data-selection-count]`「已选 N / 共 M」+ `[data-selection-clear]` 清除（0 选中时整组 `hidden`，DOM 仍在）；表头 `th[data-selection-col] data-column-align="center"` + `[data-select-all]`（`indeterminate` 由可见选中数计算）；每行 `td[data-selection-col]` + `input[type=checkbox][data-row-select=id] aria-label="选择 <标题>"`；普通点击/Ctrl·Cmd 切换（additive），Shift 以 `anchorIdRef` 范围选择（可见行序列）；选择列宽 `SELECTION_COL_WIDTH = 36`，**不带** `data-column-key` / `data-cell-key`（不进对齐矩阵度量）；行 checkbox 点击 `stopPropagation` 不破坏行点击/拖拽；hover/focus/checked 显示（触控常显）。 |
| **② `+ 新建行`** | 未分组：`tbody` 末行 `<tr data-dataview-new-row-row><td colSpan>[data-dataview-new-row]`；分组：每组末行（`！collapsed` 行之后）各一，`data-new-row-group=group.value`，点击 `onCreateRow({ [view.groupBy]: groupValue })`；**表内零 `<textarea>` / 新建行零 `<input>`**（§26.1）；空态入口在 `DataView` 空态 children；手机卡片底部 `[data-dataview-new-row-mobile]`。 |
| **③ 表头列菜单** | th 增加 `[data-column-menu-trigger]`（绝对定位 `right-2`，不占流，hover/focus/`aria-expanded` 显示 + `aria-haspopup="menu"`）；th `mouseenter/mouseover/focus(sort button)/contextmenu` 打开 `DataViewColumnMenu`，`mouseleave/blur`（焦点未在 th 内且未 pinned）关闭；`cycleSort` 与 `aria-sort`（无→asc→desc→无）原样保留；列宽手柄/拖拽手柄/双击自适应不动。 |
| **④ 右键菜单** | `tr` 与 `td[data-cell-key]` 的 `onContextMenu`：先过滤 `input, textarea, select, button, [data-drag-handle], [data-cell-editor]`（不拦截 checkbox/手柄/输入），`preventDefault + stopPropagation`，记录 `ctxFocusRef`（td tabIndex=-1）并聚焦；分组行 `GroupHeaderRow` 右键同菜单；`DataViewContextMenu` 关闭后焦点归还触发目标。 |
| **⑤ inline 编辑** | 可写判定 `canMutate && isCellEditable(schema, def)`（`boardDragWritable`：`def.writable !== false` 且 `schema.writableFields` 含 key/写入口存在）；`td[tabIndex=-1][data-cell-editable]`：可写单元格单击只聚焦选中（不冒泡打开详情）、双击/Enter 进编辑（`preventDefault+stopPropagation`，不触发抽屉）；不可写单元格单击/Enter 仍冒泡 `onOpen`；编辑态渲染 `DataViewCellEditor`，提交 `onMutate ?? schema.writeField`，Esc 取消并回焦单元格；`onMutate` 由 `DataView` 统一透传。 |
| **⑥ 分组折叠 + 选择联动** | `visibleRows`（折叠组行不入可见集合）→ `visibleIds` / `selectedVisibleCount` / 全选状态按**可见语义**；折叠/展开不清空 `selectedIds`（状态保留）；组头在总计数前显示 `[data-group-selected-count]`「已选 k」（总计数仍为文案结尾，兼容既有 `/(\d+)\s*$/` 计数识别）；折叠后组头 + 计数仍在（沿用 `aria-expanded` + `collapsedGroups` 持久化）。 |
| **列菜单/右键写回** | `hideField → onViewChange({ fields: { hidden } })`；`applySort → onViewChange({ sort: [{field,direction}, ...rest].slice(0,3) })`；`toggleGroupByField → { groupBy: key | null }`（`supportsGroupBy(schema, view.type) && groupableFieldsOf(schema)` 校验，否则菜单项禁用 + 可见 `title` 原因）；`autofit → commitWidth(def.key, autoFitColumnWidth(...))`；`fields →` 点击既有工具条 `[data-dataview-toolbar-btn="fields"]`（不新造状态源）。 |

### 1.2 新增子组件

- **`DataViewCellEditor.tsx`**：`isCellEditable` / `cellEditorValueOf` / `cellEditorCommitValue`；status/enum/priority → `<select data-cell-editor>`；bool → checkbox；date/datetime/time → 原生 input；number/money/percent/progress → `input[type=number]`；其余文本 → `input[type=text]`；**tags / subtasks 本轮只读**（双击忽略，见 §6 遗留）。Enter 提交、Esc 取消、失焦提交（`doneRef` 防 Esc 后失焦再写）；`style font/lineHeight/color: inherit` 沿用单元格档位（不新增 CSS 字号/行高声明，`typographyCss` 守卫保持绿）。
- **`DataViewColumnMenu.tsx`**：`role="menu"` + `role="menuitem"`，六项 `[data-column-action]`（`sort-asc` / `sort-desc` / `hide` / `group` / `fields` / `autofit`）；`focusOnMount` 聚焦首项、↑↓ 漫游、Esc `onClose(true)` 归还焦点；hide/group 不可用时 `disabled` + `title` 原因。
- **`DataViewContextMenu.tsx`**：`[data-dataview-context-menu] role="menu"`；`[data-context-action]`；固定定位 + 视口 clamp；首项聚焦、↑↓ 漫游、Esc / 外部 `mousedown` / `scroll` / `resize` 关闭；动作后 `onClose` 由宿主回焦。

### 1.3 `DataView.tsx` / `ObjectPage.tsx` / `index.css`

- **`DataView.tsx`**：新增 `onCreateRow?: (prefill?) => void`，透传 `onMutate={mutate}` / `onCreateRow` 到 `DataViewTable`；空态（empty/filtered/timeline）children 增加 `[data-dataview-new-row]` 入口（既有空态引导文案与 `data-dataview-empty-action` 原样保留）。
- **`ObjectPage.tsx`**：`+ 新建行` → 在**当前 pane 内**渲染 `ObjectFormModal`（`initialSpecUrn={schema.specUrn}`、`initialPayload={newRowForm.prefill}`）；创建复用 App 同源纯函数 + 仓储：`buildNotePayload` / `applySpecCreationDefaults` / `withContactReminderDerived` / `tickHLC` + `repository.putObject` + `appendOp`（日程补「我」参与者关系），并用本地行暂存让新建行即时显示（App 侧对象列表在下次 reload / 全量刷新时合并，见 §6 遗留）。`readOnly` 时不提供新建行入口。
- **`index.css`**：`@theme static` 补 `--text-tag: 11px; --text-tag--line-height: 14px;`（修复 Tailwind v4 裁剪）；文末新增 Item 157 DataView 段（`.sg-row-select` hover/focus/checked/触控常显、`.sg-dataview-col-menu-trigger` hover/focus/展开显、`.sg-dataview-menu` 绝对定位 z-30、`.sg-dataview-cell-editor` 视觉、reduced-motion）。

### 1.4 新增单测 `src/utils/uiItem157.test.ts`（8 项全绿）

`157-A` 行选择 DOM 契约 / indeterminate / Shift·Ctrl / 可见行语义 / hover CSS；`157-B` `+ 新建行` 入口 / 分组预填 / 无内联输入 / ObjectPage 弹窗；`157-C` 列菜单六动作 + 写回 + Esc 焦点归还；`157-D` 右键菜单 role/动作/Esc/外部点击/焦点归还/过滤 checkbox·手柄·输入；`157-E` 可写判定（todo status ✓ / priority·title ✗ / bill status ✗ / contact·tags·subtasks ✗）+ 编辑器 Esc/Enter/失焦 + td 接线；`157-F` 折叠 + 选择联动；`157-G` `--text-tag` `@theme static` + 字段 kind 归因；`157-H` 新文件无任意字号 / 无 `.payload` 直读 / 无 HTML 直出 / 零新依赖。

---

## 2. 实测证据（独立端口 + 隔离 `SHIGUANG_DATA_DIR`，不触碰 3000 / 主数据）

产物：`docs/design/ui-item157-shots/`（`evidence.json` 实测值 + 9 张截图 + `verify-v3-align-metrics.json` + align 脚本关键截图 5 张）。

| # | 交互 | 实测（`evidence.json` / 脚本断言） | 截图 |
| --- | --- | --- | --- |
| 1 | **行选择** | `thAlign=center / tdAlign=center`；选 2 行：`countText="已选 2 / 共 5"`、`selectAllIndeterminate=true`、`rowAriaLabel="选择 验收基线：整理默认视图集合"`、`rowChecked=true`、清除可见；align 6 条全绿：Ctrl/Cmd 2→3、Shift 第1→第3=3 行、全选=5/5、清除后计数隐藏；`[data-selection-count]` 文案含「已选」+ 当前数 | `157-selection-two.png`、`157-selection-count-align.png` |
| 2 | **`+ 新建行`** | 未分组 `[data-dataview-new-row]` 可见（`text=新建`）；点击后 pane 内 `[role="dialog"] aria-label="新建待办"` 打开（非行内输入；表内零 `<textarea>`/新建行零 `<input>`，单测 157-B 锁）；分组后每组末行入口（`data-new-row-group=open/in_progress/done/cancelled`），点 `in_progress` 组：`statusSelectValue="in_progress"` / `statusSelectText="进行中"`（**真预填**）；空态入口存在 | `157-new-row-grouped-prefill.png`、`157-new-row-modal-align.png` |
| 3 | **表头列菜单** | hover status 列头 → `[data-column-menu] role=menu`，`[data-column-action]` = `sort-asc/sort-desc/hide/group/fields/autofit`；键盘：聚焦排序按钮即开菜单（`menuOnFocus=true`），点触发器首项 `sort-asc` 获焦，**Esc → `menuVisible=false`、焦点归还 trigger、`aria-expanded=false`**；「隐藏此列」→ `th[data-column-key="status"]` 消失；「按此列分组」→ 分组行出现且 `[data-dataview-group].value="status"`；列头点击循环排序 + `aria-sort` 保留（标题 x 稳定 215.5/215.5/215.5） | `157-column-menu-keyboard.png`、`157-column-menu-hover-align.png` |
| 4 | **右键菜单** | 单元格右键：`role=menu`，动作 `open/copy/hide/group/sort/sort-desc`（标签 打开详情/复制值/隐藏此列/按此列分组/升序/降序）；Esc 关闭且 `activeTag=TD`（焦点归还单元格）；「打开详情」→ 详情面板可见；分组行右键：`toggle-group`（折叠分组）→ `expanded=false`、行数 5→3、组头仍在；checkbox/手柄/输入/编辑器右键不被拦截（单测 157-D + 源码 guard） | `157-context-menu-cell.png`、`157-context-menu-align.png`、`157-context-menu-group.png`、`157-group-collapsed-from-context.png` |
| 5 | **inline 编辑** | todo `status` 双击 → `[data-cell-editor]` 为 `<select>`（`value=open`）；改 `done` + Enter → `/api/repo/objects` 读回 `acc_todo_open.payload.status="done"`，刷新后单元格「已完成」（独立实测 `persisted acc_todo_open = done` / `after reload cell 已完成`）；Esc 取消（改 cancelled 后 Esc）→ 仓库仍 `done`；键盘：`td.focus()` 成功（`tabIndex="-1"`、`data-cell-editable="true"`）→ Enter 出 `<select value=open focused=true>` → Esc 收起且文本仍「未开始」；账单 status：`editor=false / editableAttr=null`（双击不进编辑）；双击不打开抽屉 | `157-inline-edit-keyboard.png`、`157-inline-edit-align.png` |
| 6 | **分组折叠 + 选择联动** | 选 open 组 1 行 + in_progress 组 1 行：计数「已选 2 / 共 5」，open 组头 chips「未开始 已选 1 2」（总计数仍结尾）；折叠 open 组：可见行 5→3、计数按可见语义「已选 1 / 共 3」、折叠组头仍显示「已选 1」；再次展开：计数恢复「已选 2 / 共 5」（**选中状态不丢**）；`aria-expanded` 同步、刷新持久化（`verify-v3-group` collapse 5/5 绿） | `157-collapsed-group-selection.png`、`157-group-collapsed-from-context.png` |

### 2.1 键盘 / 焦点 / aria 可访问性实测项

- 行选择：`[data-select-all]` 原生 checkbox（`indeterminate` 属性正确）；行 checkbox `aria-label="选择 <标题>"`；选择开关 `aria-pressed`。
- 列菜单：`role="menu"` / `role="menuitem"`；触发器 `aria-haspopup="menu"` + `aria-expanded`（开 `true` / Esc 后 `false`）；键盘聚焦排序按钮开菜单、↑↓ 漫游、Enter 触发、**Esc 关闭 + 焦点归还触发器**（实测 `focusReturnedToTrigger=true`）；`aria-sort` 三态保留。
- 右键菜单：`role="menu"` / `role="menuitem"`；打开聚焦首项、↑↓ 漫游、**Esc 关闭 + 焦点归还单元格**（实测 `activeTag=TD`）、外部 `mousedown` / 滚动 / resize 关闭。
- inline 编辑：单元格 `tabIndex=-1` + Enter 进入编辑并聚焦控件；编辑中 Enter 提交 / Esc 取消（`doneRef` 防失焦重复提交）；编辑控件 `aria-label=<字段 label>`；Esc 后焦点归还单元格（`refocusCell`）。
- 分组：`[data-group-toggle]` 原生 button + `aria-expanded`；折叠态保留组头 + 计数；组头选中 chip 位于总计数之前（不破坏计数语义）。
- 触控/减少动效：`@media (hover:none)` 行选择常显；`@media (prefers-reduced-motion: reduce)` 关过渡。

### 2.2 `pnpm check`（tsc + 全部单测 + build）

- `pnpm typecheck`：通过。
- `pnpm test`：**1888 tests / 1869 pass / 0 fail / 19 skipped**（skipped 为既有 AI 真实端点不可达用例）；新增 `uiItem157.test.ts` 8/8；既有 DataView 断言 0 处修改。
- `pnpm build`：通过（`dist` + `server.js`）。
- `--text-tag` 构建产物实测：`dist/assets/*.css` 含 `--text-tag:11px`、`--text-tag--line-height:14px` 与 `.text-tag{font-size:var(--text-tag);line-height:var(--tw-leading,var(--text-tag--line-height))}`；全局 `.sg-tag`（`font-size: var(--text-tag)`）运行时解析到 11/14。

### 2.3 `verify-v3-align-cdp.mjs` 前后数字（隔离端口 + 隔离数据目录）

| 版本 | total | pass | fail | 备注 |
| --- | ---: | ---: | ---: | --- |
| 基线 `ui-item147-baseline` | 242 | 57 | 185 | — |
| item 151（`4ac0647`） | 242 | 207 | 35 | — |
| **本提交（`6f6a206`）** | **242** | **223** | **19** | 明细见 `docs/design/ui-item157-shots/verify-v3-align-metrics.json` |

分组：`align:1440x900` 104 pass / 6 fail（与 item151 持平）；`align:1024x640` 99 pass / 11 fail；`align:interaction` **20 pass / 2 fail**（item151 为 3 pass / 19 fail）。
交互断言逐条转绿：行选择 6 条、表头菜单 3 条、右键菜单 3 条、inline 编辑双击 + Enter 2 条、`+ 新建行` 3 条、标题 x 稳定 1 条、只读字段 1 条共 20 条。

### 2.4 其它验收脚本回归（同一隔离服务/种子，仅确认无新增回归）

| 脚本 | 结果 | 剩余归因（均非本轮写域） |
| --- | --- | --- |
| `verify-v3-group-cdp.mjs` | 61/65 pass | 账单 status 派生 `overdue` 分桶（2 条，B/A 线 schema display）、笔记 list 分组（2 条，E 线 `DataViewList` 未消费 groupBy） |
| `verify-v3-viewset-cdp.mjs` | 79/81 pass | 笔记/视觉旧 6 内置迁移收敛（2 条，item156 A 线迁移） |
| `verify-v3-fields-cdp.mjs` | 51/52 pass | 任务旧列键别名迁移列顺序（1 条，A 线迁移） |

---

## 3. 剩余 19 fail 归因（全部非本轮实现错误）

### 3.1 8 条 · 冻结契约 `FIELD_CONTRACT` kind 缺口（改脚本，未改）

- item149 schema 新增 `idea.reminder_at`、`media.reviewed_at`，两者均为 `kind: 'datetime'`（`ideaSchema.ts:92`、`mediaSchema.ts:176`，符合 design §4.3 日期右对齐 + tabular）。
- 冻结 `scripts/acceptance/contract.mjs` 的 `FIELD_CONTRACT.idea` / `media` 未登记这两键 → 脚本 `kindsFor` 对未登记键回退 `'text'`（期望 left），与实现 datetime 右对齐冲突（对齐矩阵 + 起点差 × 2 字段 × 2 视口 = 8）。
- **未改脚本**（冻结口径）。建议契约维护者在 `contract.mjs` 的 `idea.fields` 补 `{ key: 'reminder_at', kind: 'datetime', outlets: ['any'] }`、`media.fields` 补 `{ key: 'reviewed_at', kind: 'datetime', outlets: ['any'] }`，8 条即转绿。

### 3.2 9 条 · 宽表行手柄 hover 指针越界（脚本测量方式，非实现）

- 脚本 `hoverSelector('[data-dataview-row]')` 取整行 `<tr>` 矩形中心 x；`enableAllFields` 全字段展开后 tableW 2150–2770px，行中心 x 在 1024/1440 视口外 → CDP 指针未命中 `tr` → `hover=0`；同一断言 focus 路径 **20/20 全绿**（`[data-dataview-row]:focus-within .sg-drag-handle`），窄表对象 hover 也绿；CSS 规则见 151-C/157-A 单测锁定。
- 本轮新增 36px 选择列使全字段表宽 +36px，较 item151 多 1 组临界对象（1024 待办）落到视口外（8→9 条）。
- **结论：实现无需改动，建议脚本调整**（二选一）：① hover 首个可见子元素（如 `[data-dataview-row] td[data-cell-key="title"]` 或 `td[data-cell-key]`）而非整行中心；② 把 hover 坐标 clamp 到视口内 / 先 `scrollLeft` 对齐表首。未改冻结脚本。

### 3.3 2 条 · `align:interaction` inline 编辑持久化/Esc（脚本自身状态依赖）

- 冻结脚本 title-x 段：点击 `[data-column-sort=priority]` → 排序 `asc`；**复位只再点一次** → 三态循环（无→asc→desc→无）落到 `desc` 并持久化到 `data_views_v2`。
- 因此 B4 打开待办表时按 priority desc 排序，首行是 `acc_todo_done`（low，已完成）而非 `acc_todo_open`；脚本把首行 status 改为 `done` 是 no-op，`acc_todo_open` 仍 `open` → `stored=open` 失败；Esc 段仍读 `acc_todo_open` 期望 `done` 也随之失败。
- **实现实测正常**（同一构建、隔离环境）：
  - 直接编辑 `acc_todo_open`（首行即它时）：改 `done` + Enter → `GET /api/repo/objects` 读回 `acc_todo_open.payload.status = "done"`；reload 后单元格「已完成」；再进编辑改 `cancelled` + Esc → 仓库仍 `done`（证据见 §2 表 #5 与 `ui-item157-shots/evidence.json` `inlineEditKeyboard`）。
- **建议脚本修正**：title-x 复位改为点击两次（desc→无），或 B4 把选择器限定到 `[data-object-row="acc_todo_open"] td[data-cell-key="status"]`。未改冻结脚本。

---

## 4. 写域偏离 / 需协调者知悉的决策（均在报告登记，无隐瞒）

1. **选择列默认开启**（与 design §24.6.1「`ViewConfig.selection` 缺省 false」的差异）：`viewConfig.ts` / `useDataViewPrefs.ts` 在禁改域，无法新增 `ViewConfig.selection`；且冻结脚本 B1 在未点击任何开关前即要求 `[data-selection-col] / [data-select-all] / [data-row-select] ≥3 / [data-selection-count] / [data-selection-clear]` 已渲染并可用。故实现为 DataViewTable 本地开关 `[data-selection-toggle]`（`aria-pressed`，关闭即隐藏选择列并清空选择，默认开启）。如需「默认关闭」，需解禁 `viewConfig.ts` 加 `selection?: boolean` + 工具栏/字段配置入口，并同步脚本先开启选择列。
2. **`+ 新建行` 弹窗由 `ObjectPage` 在 pane 内渲染 `ObjectFormModal`**：App root 的 `ObjectFormModal` 不在 `.sg-view-pane:not([hidden])` 作用域内，冻结脚本 `__q('[role="dialog"]')`（pane 作用域）找不到；且 `App.tsx` / 视图组件禁改，无法给 `onCreate` 透传 payload。因此 ObjectPage 直接渲染 pane 内弹窗并用同源纯函数 + 仓储创建（`putObject` + `appendOp`，日程补「我」关系），本页乐观并入新建行（`createdRows`，按 id 与父级 rows 去重）。
   - **已知限制**：新建对象写入服务端成功、本页即时可见、刷新后完全一致；但 App 的 `objects` 切片在本次会话内不会自动刷新（未改 App.tsx），新建行的详情点击/其它页/搜索在当前会话内需刷新后才可见；`ObjectFormModal` 无 Esc 关闭（既有行为，未改）。后续若允许改 App：建议 App 透传 `onCreateSubmit(specUrn, payload, tags)` 并以 `refreshObjectSlices` 收口，保持 App 单写入口径。

---

## 5. 遗留（非本轮 / 后续线）

- **tags inline 编辑**：按任务允许「简化处理」，本轮只读（双击忽略、走详情编辑），单测 157-E 显式断言。
- **移动端卡片行选择**：卡片分支未加每卡片 checkbox（选择条/开关渲染；`[data-row-select]` 仅存在于桌面表格 DOM）。如需移动多选，可在卡片左上角复用 `handleRowSelect`（注意不破坏 `uiItem81/92/Mobile` 卡片结构断言）。
- **选择开关 / 已选状态不跨刷新持久化**（本地组件 state；跨视图切换保留在挂载期）。
- **`--text-tag` 全局生效**已修复（`@theme static`）；`text-tag` 工具类（Toolbar 徽标 / Tabs「当前」）现解析 11/14。
- 契约/脚本口径项：§3.1（contract 补两键）、§3.2（hover 探针改瞄准可见子元素/夹取视口）、§3.3（title-x 复位点两次或限定 acc_todo_open）。
- 其它视图线遗留（非本轮）：bill status 派生分组口径、笔记 list 分组、旧 6 内置迁移收敛、任务旧列键别名迁移列顺序。
