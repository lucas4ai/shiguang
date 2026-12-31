# DataView 阶段 2D · 表格核心修复验收报告（item 151）

> 基线：`main bee18c5`（阶段 0/1 已合入：契约、纯函数、10 schema、CSS 收口、独立验收脚本）。
> 实现提交：`4ac0647`（本验收文档归档提交紧随其后）。
> 写域：`src/components/dataview/DataViewFieldCells.tsx`、`src/components/dataview/DataViewTable.tsx`、`src/index.css`（仅 DataView 表格/分组/gutter 追加段）、新增 `src/utils/uiItem151.test.ts`、验收产物 `docs/design/ui-item151-shots/` + 本文件。
> 未改：`dataViewModel.ts` / `viewConfig.ts` / `types.ts` / `useDataViewPrefs.ts` / `*Schema.ts` / 其它视图组件 / `DataViewToolbar` / `DataViewTabs` / `DataViewFieldConfig` / 对象页 / `App.tsx`；`DataView.tsx` **无需改动**（`onViewChange={updateView}` 已可写回 `view.collapsedGroups` 并持久化 `data_views_v2`）。

---

## 1. 改动清单

### 1.1 `DataViewFieldCells.tsx`（对齐唯一出口 + 占位符 + 展示 hooks）

| 项 | 实现 |
| --- | --- |
| **对齐唯一出口** | 新增并导出 `getCellAlign(def)` → `{ align, textAlignClass, justifyClass, tabular, rootClass, legacyClass }`；显式 `def.align` 优先；否则数值/日期/金额/计数/进度/子任务 → `right` + `tabular-nums`；`bool` / `actions` / `selection` / label 含「操作」→ `center`；其余 `left`。`alignClassOf` 委托同一出口（向后兼容）；`th` 与 `td` 共用同一结果。 |
| **占位符同档** | 新增 `cellTextClassOf(def,size)` / `placeholderClassOf(def,size)` / `placeholderIsTabular(def)`：title→`text-body font-medium`（14/500）、status/enum/priority→`text-meta font-medium`（12/500）、tags→`sg-dataview-tag-text`（11/14/500）、number/money/percent/progress/subtasks/date/datetime/time→`text-body tabular-nums`（14/24/400）、meta→`text-meta`（12/17）；占位符统一叠加 `text-ink-muted/70`，带 `data-size` / `data-placeholder="true"`。 |
| **表格单元格视觉同起点** | `size="cell"` 时枚举/状态色点、优先级旗标、✓/链接图标绝对定位到文字左侧 padding（`right-full + mr`），首字符 == 内容左起点；`tags` 首胶囊 `-ml-1.5` 抵消胶囊自身 padding/border（6px）。卡片/列表（title/meta）保持流内图标+gap，不改既有卡片视觉。 |
| **schema hooks 消费** | `renderFieldAffix(fieldKey, obj, ctx)` 非 null → 以返回节点为准（保留 `data-due-tone` / `data-money-strike` / `data-recurrence-cell` / `data-priority-affix` / `data-media-kind-affix` 等锚点）；null 回退 `FieldDisplayBody`。标题单元格额外消费 `renderTitleLeading`（待办勾选/子任务展开、联系人头像）与 `renderTitleBadges`（Pin / 我 / 已归档）。 |
| **标题前导槽** | 新增 `titleLeadingSlotOf(schema)`（待办 46 / 联系人 24 / 其它 28 / 无 hook 为 0）：前导节点在 DOM 中位于标题之后、CSS `order: -1` 视觉前置（避免联系人头像首字抢占 `textRect` 首字符），固定槽宽使表头 title label 与标题文字同起点（todo/contact `thLeft == tdLeft`）。 |

### 1.2 `DataViewTable.tsx`（表头/单元格/gutter/列宽/分组折叠/移动卡片）

- **`th` / `td` 同源对齐**：`th` 删除硬编码 `text-left`，`th`/`td` 同时挂 `data-column-align`、`text-{left|right|center}` 与 `tabular-nums`（右列）；flex 包装层 `justify-start/end/center`；排序按钮复用同 `textAlignClass`。
- **gutter 与手柄**：首列（标题）`th`/`td` 统一预留 `calc(cellX + var(--sg-dataview-gutter))`（桌面 24 / 触控 40）；行手柄 `.sg-dataview-row-handle` 绝对定位在 gutter（`left:0`），`tr` 同时挂 `data-dataview-row` + `data-drag-row`；`canReorderRows=false`（排序/分组/单行/只读）时手柄 `disabled` 隐藏但 gutter 仍占位（标题 x 恒定）。非首列 `th` 列拖拽手柄 `.sg-dataview-col-handle` 绝对定位 `left:-8px`（图标 14 落在 `[-3,11]`，不挤起点 12 的 label），不占布局流；`th` 仍保留 `data-drag-row` 供 hover 显示。
- **列宽 / 日期**：`columnWidthOf` 支持首列补偿（默认宽 + gutter 24 + 前导槽，保持文字可用宽与 schema 设计一致）、`date`/`datetime`/`time` 最小宽 **168**（16 字符 ×8=135 + padding 24 + 余量）、表头 label 最小宽（CJK 12 / ASCII 7 + padding 24 + 余量 8，避免 `阅读时长（分）` 等被裁切）；存储宽优先（不重复补偿）。
- **表宽与横向提示**：`<table style={{ width: \`max(100%, ${totalWidth}px)\`, minWidth: totalWidth }}>`；窄表铺满容器（见 `group-todo-table-status.png`）；超宽时 `[data-dataview-hscroll-hint]` 渐隐提示（`overflowX` 由 `ResizeObserver` + resize 实时测量）。
- **sticky 表头**：`th` 挂 `.sg-dataview-th`（`position: sticky; top: 0; z-index: 2` + 不透明合成表面）；去掉内层 `overflow-x-auto`，由 `[data-dataview-body]` 同时承担纵/横向滚动，保证 sticky 相对 body 生效。
- **列线 / 行线**：`th`/`td` 全部 `border-r border-line/70`（移除 `last:border-r-0`，末列同样可见）；行 `border-b border-line/70`；行高 36 / compact 32、表头 34 / compact 32 保持。
- **分组渲染 + 折叠（§24.8.1）**：`groupRowsByField(schema, orderedRows, view.groupBy, { keepEmpty:false, collapsedGroups: view.collapsedGroups })`；桌面分组行同时挂 `data-dataview-group-row` / `data-dataview-group-header`，原生 `<button data-group-toggle aria-expanded>`（点击/Enter/Space）+ `ChevronDown` 旋转；折叠后组头 + 计数保留、组内行隐藏；点击写回 `onViewChange({ collapsedGroups: toggleGroupCollapsed(...) })`（持久化 `data_views_v2`，刷新保持）；空值组按 `未设置` 正常显示；只读分组可用；分组下 `manualOrder` 语义不变（`canReorderRows=false` 禁行拖拽，仅组内排序留给后续）。导出纯函数 `isGroupCollapsed` / `toggleGroupCollapsed` 供单测。
- **移动端 390 卡片降级**：保留 `data-dataview-table-cards` 结构与既有类名（`divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface md:hidden`）；按同一 `groups` 渲染分组头（`data-dataview-group-header` + `data-group-toggle aria-expanded`）与组内卡片（折叠同样隐藏）；卡片项加 `data-dataview-card-row` / `data-list-row` 供分组脚本识别；卡片标题走同一 `FieldCell`（hooks：待办勾选、联系人头像、affix）。

### 1.3 `src/index.css`（文件末尾新增 DataView item 151 段，不动其它段）

- `:root { --sg-dataview-gutter: 24px }` + `@media (hover: none) { [data-dataview-table-grid] { --sg-dataview-gutter: 40px } }`（触控 40）。
- `.sg-dataview-th` sticky / z-index 2 / 不透明合成背景；`.sg-dataview-row-handle` `left:0`、`.sg-dataview-col-handle` `left:-8px` 绝对定位。
- `.sg-dataview-title-leading { order:-1 }`、`.sg-dataview-title-badges` 不参与收缩。
- `[data-dataview-row]:focus-within .sg-drag-handle { opacity:1 }`；表格手柄 `transition-property: background-color, color`（显隐即时生效，验收 hover/focus 立即为 1）；`[data-dataview-row] .sg-drag-handle:disabled { opacity:0 }`（排序/分组时仍占 gutter）。
- `.sg-dataview-hscroll-hint` 右侧渐隐（absolute right 0 / 24px / pointer-events none）。
- affix 领先图标绝对定位：`[data-recurrence-cell] > svg` / `[data-media-kind-affix] > svg` / `[data-priority-affix] > span[aria-hidden='true']`（`right:100%; margin-right:4px`）。
- DataView 内标签 11/14 自保：`[data-dataview] .sg-tag` 与 `.sg-dataview-tag-text` 取 `--sg-text-tag` / `--sg-leading-tag`（当前构建 `--text-tag` 主题变量未进产物，见 §5 遗留）。

### 1.4 新增单测 `src/utils/uiItem151.test.ts`（7 项全绿）

`151-A` 对齐唯一出口全 kind / 显式 align / 操作·选择·bool center / tabular；`151-B` 占位符档位继承 + `ink-muted/70` + `data-size`；`151-C` gutter 24/40 + sticky + 手柄绝对定位 + hover/focus CSS + `tr[data-drag-row]`；`151-D` `max(100%, totalWidth)` + 渐隐提示 + 日期/时间最小宽 168 + 首列补偿 + label min 宽；`151-E` `collapsedGroups` 纯函数 / `groupRowsByField` 折叠与空值组（`未设置`）/ aria-expanded / 移动卡片同分组；`151-F` hooks 消费与标题前导槽；`151-G` 数据锚点 + 单表实现 + border-line/70 + 移动卡片无 sticky。

---

## 2. 实测证据

### 2.1 `pnpm check`（tsc + 全部单测 + build）

- `pnpm typecheck`：通过。
- `pnpm test`：**1846 tests / 1827 pass / 0 fail / 19 skipped**（skipped 为既有 AI 真实端点不可达用例）。
- `pnpm build`：通过（`server.js` + `dist` 成功）。
- 既有断言校准：**0 处**（`uiItem134/135/136/139/81/89v4/92/106/119/mobile` 等 DataViewTable 文字/类名断言全部原样通过，未放宽任何不变量）。

### 2.2 `verify-v3-align-cdp.mjs`（独立端口 + 隔离 `SHIGUANG_DATA_DIR`）

产物：`docs/design/ui-item151-shots/align/metrics.json` + 截图。

| 版本 | total | pass | fail |
| --- | ---: | ---: | ---: |
| 基线 `ui-item147-baseline` | 242 | 57 | 185 |
| 本提交（`4ac0647`） | 242 | **207** | **35** |

分组：`align:1440x900` 104 pass / 6 fail；`align:1024x640` 100 pass / 10 fail；`align:interaction` 3 pass / 19 fail。

实测要点（20 组「对象 × 双视口」，字段配置全展开=全部字段）：

| 项 | 实测 |
| --- | --- |
| 逐列对齐矩阵（align / data-column-align / text-align / justify / tabular） | 282 列测量；**278 列** th/td 文本起点（左比 left、右比 right、中比 center）差 ≤1px；仅 4 列残差（见 §4 契约缺口：灵感 `reminder_at`、视觉 `reviewed_at` 各 ×2 视口）。 |
| 标题起点稳定性（`canReorderRows=false`） | 默认 **179** / 排序后 **179** / 分组后 **179**（差 0px）；`data-drag-row` 落在 `tr` 本体。 |
| 占位符 == 同列实值字号/行高 | 10 对象 × 2 视口全部通过（含 `task.permission_scope` 12/17、`note.aliases/key_points`、`contact.nicknames`、`clip.key_points` 11/14）。 |
| 日期列不截断 | 20/20 组 `dateTrunc = 0`（`scrollWidth ≤ clientWidth`）；日期/datetime/time 最小宽 168。 |
| 行高 / 表头 / 密度 | default 行 `37 / 36.5`、表头 `34`；compact 行 `33 / 32.5`、表头 `32`（全部 20 组）。 |
| 列线（1px 且 alpha ≥0.65） | 20/20 通过（`border-line/70` → 1 / 0.7）。 |
| 表宽 / 超宽提示 | 全字段展开时 20/20 `tableW > wrapClientW` 且 `[data-dataview-hscroll-hint]` 可见（tableW 1692–2764 / wrap 1310@1440、894@1024）；窄表铺满见 `group/group-todo-table-status.png`（默认字段下表宽 == 容器宽，无右侧留白）。 |
| sticky 表头 | 20/20 `position: sticky`（`top:0`，测试视口 `canScroll=false`，无不滚走）；实现为 body 唯一滚动容器 + `.sg-dataview-th`。 |
| 行手柄 hover/focus | focus 路径 **全部通过**（`[data-dataview-row]:focus-within` → opacity 1）；hover 路径 12/20 组通过，8 组为脚本指针越界（见 §4）。 |
| 分组折叠（align 最小复查） | `[data-dataview-group-row]` + `[data-group-toggle aria-expanded]` 存在且为 true。 |

### 2.3 `verify-v3-group-cdp.mjs`（同隔离端口/数据）

产物：`docs/design/ui-item151-shots/group/metrics.json` + 截图。

| 段 | total | pass | fail | 说明 |
| --- | ---: | ---: | ---: | --- |
| group（对象×视图×字段矩阵） | 56 | 45 | 11 | **table 矩阵全部通过**（待办/任务/灵感/剪藏/日程/联系人/自定义/视觉 review/账单 billing_cycle 等）；11 fail = list/gallery 视图未消费 groupBy（E 线，9 条）+ 账单 `status` 组（2 条，`billStatusOf` 派生 `overdue` 与冻结 seed 期望不一致，B/A 线 schema display，非表格逻辑）。 |
| collapse（折叠/展开/持久化/键盘语义） | 5 | **5** | 0 | 点击折叠 `expanded=true→false`、行数 5→3（open 组 2 行隐藏）；**reload 后保持折叠**（totalRows=3）；再次点击展开 → 5；组头为原生 `button[aria-expanded]`（Enter/Space 可用）。 |
| mobile 390×844 | 2 | **2** | 0 | `[data-dataview-table-cards]` 可见 / grid 隐藏；按组渲染 `open:2 in_progress:1 done:1 cancelled:1`，`loose=0`，组头计数正确。 |
| unsupported（feed/timeline） | 2 | 0 | 2 | 工具条禁用+可见说明属 F 线（未改 Toolbar）。 |

关键截图：

- 对齐/表宽/收起：`docs/design/ui-item151-shots/group/group-todo-table-status.png`（窄表铺满、分组行 32、标题前勾选 + 完成态删除线 affix、逾期 danger affix、标签 11/14）
- 折叠：`docs/design/ui-item151-shots/group/group-todo-collapsed.png`
- 移动卡片分组：`docs/design/ui-item151-shots/group/group-mobile-todo-cards.png`
- 全字段超宽 + 渐隐提示：`docs/design/ui-item151-shots/align/align-1440x900-last.png`、`align-1024x640-last.png`
- 标题 x 稳定：`docs/design/ui-item151-shots/align/align-title-x-stable.png`

---

## 3. 旧断言校准清单

**无**（0 处修改既有测试）。实现时刻意保留既有断言依赖的文字/结构不变量：

- `uiItem134`：`<table>` 单表、`data-dataview-row`、`data-column-align`、`data-col-resize-handle`、`canReorderRows ... (view.sort?.length ?? 0) === 0`、`V3_VIEW.table.cellX/cellY/headerHeight/compactRowHeight`、无任意字号字面量；
- `uiItem81`：手机卡片块内 `<FieldCell>` 先于 `<ChevronRight>`（分组头用 `ChevronDown`）、无 `px-3.5/px-4`、无静态「今天/已完成/已取消」分组标题；
- `uiItem89v4` / `uiMobile` / `uiItem92`：卡片容器 `rounded-xl border border-line bg-surface md:hidden`、`min-h-11 ... px-3 py-2`、`const cardMeta = metaFields ... .slice(0, 4)`；
- `uiItem106`：DataViewTable 仍无选择列（阶段 3 项未提前混入）；
- `uiItem119`：`text-body tabular-nums text-ink-secondary` 字面量保留。

---

## 4. 剩余失败归因（全部非本轮写域）

### 4.1 verify-v3-align（35 fail）

1. **19 条 `align:interaction`（阶段 3 / D2 交互项，任务明确留后续）**：行选择列（全选 indeterminate / 行复选框 / 已选计数 / 清除 / Ctrl-Cmd / Shift 6 条）、表头 hover 菜单（含隐藏列 / 分组生效 3 条）、单元格右键菜单（含 Esc 还原焦点 / 打开详情 3 条）、inline 编辑（双击 / 提交持久化 / Esc / Enter 4 条）、`+ 新建行`（入口 / 弹窗 / 分组预填 3 条）。当前仅「只读字段双击不进入编辑」通过。
2. **8 条契约字段 kind 缺口（非实现错误）**：item 149 schema 新增了 `idea.reminder_at`（datetime）与 `media.reviewed_at`（datetime），但冻结的 `scripts/acceptance/contract.mjs` `FIELD_CONTRACT` 未登记该两键；脚本 `kindsFor` 对未登记键回退 `'text'` → 期望左对齐，而实现按 design §4.3 的 `datetime` 右对齐 + tabular（`align` 矩阵与起点差 2 项 ×2 列 ×2 视口 = 8）。需契约维护者在 `FIELD_CONTRACT.idea/media` 补这两键后即转绿；本轮不改脚本/契约。
3. **8 条行手柄 hover 指针越界（验收脚本测量方式）**：脚本 `enableAllFields` 打开全部（含 hidden）字段，叠加日期最小宽后 tableW 1692–2764px；`hoverSelector('[data-dataview-row]')` 取整行矩形中心 x，部分对象在 1024/1440 视口中心落在视口外，CDP 鼠标未命中 `tr` → `opacity=0`；同一断言 focus 路径全绿，窄表/可见区内对象 hover 也绿。实现 CSS 规则 `[data-drag-row]:hover .sg-drag-handle { opacity:1 }` 与 `tr[data-drag-row]` 均在位（单测 151-C 锁定）。

### 4.2 verify-v3-group（13 fail）

- list / gallery 分组渲染缺失：9 条（E 线 `DataViewList/Gallery` 未消费 `groupBy`/`collapsedGroups`）；
- `账单/table/status` 2 条：`billStatusOf`（schema display）把逾期未付账单派生为 `overdue`，与冻结 seed 期望 `unpaid/paid/cancelled` 分桶不一致（B/A 线 schema display 与契约口径，`groupRowsByField` 未改）；
- feed / timeline 分组控件禁用 + 可见说明：2 条（F 线 `DataViewToolbar`）。

### 4.3 其它观察（未在写域，交后续线）

- **`--text-tag` 主题变量未进构建产物**：`@theme` 中 `--text-tag: 11px` 被 Tailwind v4 裁剪（仅 `--text-tag--line-height` 输出），导致 `.sg-tag` 在 DataView 外 font-size 回退 14px（Item 150 CSS 收口遗留）。本轮在 DataView 作用域内用 `[data-dataview] .sg-tag` / `.sg-dataview-tag-text` 绑定 `--sg-text-tag` / `--sg-leading-tag` 保住表格 11/14；全局 tag 档位需 Item 150/F 线跟进（把 `--text-tag` 纳入 `@theme static` 或改用 `--sg-text-tag`）。
- **移动端工具条裁切**（`标准` 按钮右缘被 390 视口裁切）：F 线，不在本轮。
- 表宽超宽时 `[data-dataview-body]` 出现原生横向滚动条（body 为横向滚动容器以保 sticky 表头）：可接受；如需隐藏滚动条美化归后续样式线。

---

## 5. 遗留（阶段 3 / 后续线）

- 阶段 3 交互（D2）：行选择列（缺省关，`ViewConfig.selection`）/ `+ 新建行`（ObjectFormModal 预填 groupBy）/ 表头 hover 菜单 / 单元格·分组行·表头右键菜单 / 单元格 inline 编辑（可写字段，双击/Enter；Esc 取消）。
- E 线：`DataViewList` / `DataViewGallery` 消费 `groupBy` + `collapsedGroups`（table 与移动卡片已通）。
- F 线：`DataViewToolbar` feed/timeline 分组禁用 + 可见说明；移动端工具条不裁切；Tabs 两端渐隐。
- B/A 线：`bill.status.display` 与冻结 seed 分组口径对齐；`contract.mjs` `FIELD_CONTRACT` 补 `idea.reminder_at` / `media.reviewed_at`（datetime）以消除 8 条脚本残差。
- 全局 `--text-tag` 构建变量修复（Item 150 CSS 线）。
