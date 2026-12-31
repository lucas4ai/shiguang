# DataView 阶段 2E2 验收 · Board / Feed / Timeline 分组 · 只读 · 能力提示（item 153）

> 基线：`main bee18c5`；写域：`DataViewBoard.tsx` / `DataViewFeed.tsx` / `DataViewTimeline.tsx` + 新增 `src/utils/uiItem153.test.ts`（+ 本报告与 `docs/design/ui-item153-shots/`）。
> 依据：`design.md` §24.3 / §24.7 / §24.8 / §24.8.1、`dataview-quality-audit-v2.md` §1.3 / §3 / §4.2 / §7 线 E、`ui-item147-baseline.md`、`verify-v3-group-cdp.mjs`。

---

## 1. 改动清单

### 1.1 `src/components/dataview/DataViewBoard.tsx`

- **分组字段统一走 A 线**：`boardGroupHint(schema, view)` / `boardColumnField(schema, view)`（`view.groupBy → schema.boardField → groupable[0]`，无效 `groupBy` 自动忽略），删除旧的裸回退 `view.groupBy ?? schema.boardField ?? groupable[0]`。
- **无可用分组字段空态**：渲染 `[data-dataview-board-unavailable]` / `[data-board-unavailable-state]`（文案含「该对象无可用状态字段」+ `BOARD_NO_GROUP_FIELD_REASON`），**不渲染任何空列与拖拽手柄**。
- **可写能力统一走 A 线**：`canMutate = !readOnly && Boolean(onMutate ?? schema.writeField)`；`writable = boardWritable(schema, view, canMutate)`（含 `writableFields` 限定 + 字段 `writable !== false`）；`readOnly` / `writableFields` 为空 / 分组字段不可写 → 只读看板：`[data-dataview-board-readonly-hint]` 可见提示、无 `DragHandle`、指针/键盘拖拽回调内亦二次守卫。
- **保留能力**：跨列拖拽（写 `schema.writeField` / `onMutate`）、目标列高亮 + 插入线（`DropIndicator targetBorder` / `data-board-drop`）、跟手浮层、列内 `manualOrder` 排序、列折叠（`view.collapsedColumns` 持久化，兼容旧 `shiguang_board_*` 种子经迁移进入该字段）、每列 60 分批「显示更多（还有 N 张）」、空列虚线「暂无」、键盘 ←/→/↑/↓ + Esc + aria-live。
- **schema hooks 消费**：卡片标题前 `renderTitleLeading`、标题后 `renderTitleBadges`、标题 `renderFieldAffix('title')` 覆盖、字段值 `renderFieldAffix(key)` 覆盖（回退 `FieldCell`）、卡片可选 `renderCover`。
- 补 `role="group" aria-label="<列名>，N 项"`、卡片 `aria-roledescription`（可写时「可拖拽卡片」）。

### 1.2 `src/components/dataview/DataViewFeed.tsx`

- **不消费 `groupBy`**（`supportsGroupBy` 缺省排除 feed）：`view.groupBy` 残留时忽略并渲染可见提示 `[data-dataview-group-hint]`「动态不支持分组，已忽略该视图的分组设置。」；不渲染任何分组头/分组行。
- 保持按时间字段倒序 + 50 条上限 + `dateField/feedField` 解析。
- 消费 `renderTitleLeading` / `renderTitleBadges` / `renderFieldAffix`（回退 `FieldCell`）；行结构改为外壳 div + 内部打开按钮，避免 leading 勾选按钮嵌套在 `<button>` 内（保留 `[data-feed-item]` 钩子）。
- 空态一致（`[data-dataview-feed]` 内「暂无动态」居中块）；只读一致（本视图无写操作，接受可选 `readOnly` 并标注 `data-readonly`）。
- 新增可选 props：`readOnly?`（向后兼容）。

### 1.3 `src/components/dataview/DataViewTimeline.tsx`

- **不消费 `groupBy`**：`view.groupBy` 残留时忽略并渲染 `[data-dataview-group-hint]`「时间线暂不支持分组，已忽略该视图的分组设置。」。
- 保持日期轴分桶（日/周/月刻度即日/月/年粒度）、`timelineGranularityKey` 粒度持久化 + `TimelineGranularityControl`、`renderCover` 图片卡片、无日期列（`__undated__` / `unknown` → 「无日期」）、`data-dataview-timeline-scroll` 横向轴。
- 消费 `renderTitleLeading` / `renderTitleBadges` / `renderFieldAffix`（回退 `FieldCell`）。
- **横向拖拽改日期（可写时）**：`boardDragWritable(schema, dateKey, canMutate)` 门禁；可写时条目前渲染 `DragHandle`，指针 / 键盘（←/→）沿日期列移动，目标列高亮（`DropIndicator targetBorder` / `data-timeline-target`）、跟手浮层、aria-live；落位由 `dateValueForTimelineBucket` 推导新日期值（保留原时间部分，月/年桶按目标月 clamp 日），写 `schema.writeField` / `onMutate`。当前 10 个对象 schema 的 `writableFields` 均不含日期字段 → 默认只读、不渲染手柄（路径按门禁待对象页注入写入口后生效）。
- 空日期/无日期条目仍归末尾「无日期」列；`buckets.length === 0` 时给居中空态。
- 新增可选 props：`onMutate?` / `readOnly?`（DataView 尚未透传，见 §5 遗留）。

### 1.4 新增 `src/utils/uiItem153.test.ts`（6 条断言组）

- A1：`boardColumnField` / `boardGroupHint` / `boardWritable` / `boardDragWritable` 协调（显式 groupBy、无效回退、无分组字段原因、只读对象、`writableFields` 限定）。
- A2：SSR 渲染 `DataViewBoard` —— 无分组字段 → 不可用空态 + 原因文案 + 无列/无手柄；只读对象 → 只读分列 + 只读提示 + 无手柄；`writableFields` 为空 → 无手柄；可写对象 → 渲染手柄；分组字段切到不可写字段 → 只读列无手柄。
- A3：Board 源码契约（A 线函数、空态、折叠持久化、分批、hooks、无裸回退）。
- B1：`supportsGroupBy` / `groupByUnsupportedMessage`；Feed/Timeline 残留 `groupBy` 提示与不渲染分组；Feed 时间倒序；Timeline 日期轴 + 无日期列。
- B2：Timeline 粒度 / `renderCover` / 横向拖拽门禁 / `dateValueForTimelineBucket`（日、跨月 clamp、年、无日期不可落位）。
- C：三个视图对 `renderTitleLeading` / `renderTitleBadges` / `renderFieldAffix` / `renderCover` 的 hooks 消费（SSR 标记断言）。

### 1.5 旧断言校准

**无需校准**：`pnpm check`（`tsc --noEmit` + 全部单测 + `vite build`）在未改动任何既有测试的前提下全绿（1845 tests / 1826 pass / 19 skip / 0 fail）。

---

## 2. 实测

| 命令 | 结果 |
| --- | --- |
| `pnpm check` | ✅ exit 0（typecheck + 1845 tests 0 fail + vite build） |
| `pnpm build` | ✅ exit 0（dist + server.js） |
| `node scripts/verify-v3-group-cdp.mjs --fail-baseline`（修改前） | total=64 / pass=45 / fail=19（unsupported 0/2） |
| `node scripts/verify-v3-group-cdp.mjs --fail-baseline`（修改后） | total=64 / pass=45 / fail=19（unsupported 0/2，其余组无回归） |

### 2.1 verify-v3-group 前后对照（Board / Feed / Timeline 相关）

| 断言 | 修改前 | 修改后 | 说明 |
| --- | --- | --- | --- |
| `待办/feed：分组控件禁用 + 可见说明，或已支持分组` | ❌ fail | ❌ fail | 脚本读工具条 `[data-dataview-group]` 的 `disabled` 与工具栏内可见 hint；工具条属 **F 线**写域（本任务不改 `DataViewToolbar.tsx`），组件层已在 `view.groupBy` 残留时给出可见说明。遗留见 §5-1。 |
| `待办/timeline：分组控件禁用 + 可见说明，或已支持分组` | ❌ fail | ❌ fail | 同上（F 线接线）。 |
| group / collapse / mobile 各组 | 45 pass / 19 fail | 45 pass / 19 fail | 无回归（Board 不在该脚本矩阵内；Feed/Timeline 不计入分组矩阵）。 |

> Board 与 Feed/Timeline 的组件级验证由 `uiItem153.test.ts` 与 §2.2 的隔离 CDP 截图/指标覆盖。

### 2.2 隔离 CDP 截图与指标（`docs/design/ui-item153-shots/`）

隔离端口（4514）+ `mkdtemp` 隔离 `SHIGUANG_DATA_DIR` + 独立 Chrome profile；不触碰 3000 / `~/.shiguang/data`。指标见 `docs/design/ui-item153-shots/metrics.json`（`extra`）：

| 场景 | 实测 |
| --- | --- |
| 待办看板（可写） | `view=board`，列 `[open, in_progress, done, cancelled]`，`handles=5`（每张卡片可拖），无只读提示 |
| 账单看板（只读） | 列 `[unpaid, overdue, paid, cancelled]`，`handles=0`，`readOnlyHint=只读看板（该字段不可写回）` |
| 待办动态（残留 groupBy=status） | `groupHint=动态不支持分组，已忽略该视图的分组设置。`，`feedItems=5`，无分组头 |
| 待办时间线（残留 groupBy=status） | `groupHint=时间线暂不支持分组，已忽略该视图的分组设置。`，`timelineItems=5`，无条目手柄 |
| 工具条分组控件（F 线未接线） | `feed/timeline` 下 `[data-dataview-group]` 仍 `disabled=false`（遗留 §5-1） |

截图索引：

- `docs/design/ui-item153-shots/board-todo-writable.png` — 待办看板（可写：手柄 + 分列）
- `docs/design/ui-item153-shots/board-bill-readonly.png` — 账单看板（只读：无手柄 + 只读提示）
- `docs/design/ui-item153-shots/feed-todo-groupby-residual.png` — 动态残留 groupBy 可见说明
- `docs/design/ui-item153-shots/timeline-todo-groupby-residual.png` — 时间线残留 groupBy 可见说明
- `docs/design/ui-item153-shots/timeline-todo.png` — 时间线日期轴 + 无日期列
- `docs/design/ui-item153-shots/group/*.png` + `metrics.json` — `verify-v3-group-cdp.mjs` 修改后全量输出（含 feed/timeline 控件口径截图）

---

## 3. 约束遵守

- 仅修改 `src/components/dataview/DataViewBoard.tsx`、`DataViewFeed.tsx`、`DataViewTimeline.tsx`；新增 `src/utils/uiItem153.test.ts`、本文件与 `docs/design/ui-item153-shots/`。
- 未改 `index.css`、`DataView.tsx`、`DataViewTable/List/Gallery/Toolbar/Tabs`、`dataViewModel.ts` / `viewConfig.ts` / `types.ts` / `*Schema.ts`、对象页 / `App.tsx`；未改任何既有测试断言。
- 零新依赖；未 push。

---

## 4. 提交

- commit：`feat(item153): DataView 阶段 2E2 — Board/Feed/Timeline 分组·只读·能力提示 + hooks 消费`（本地 commit，未 push；hash 见 `git log -1`）。

---

## 5. 遗留（需 D / F 线接线或后续 item）

1. **F 线 `DataViewToolbar.tsx`**：按 `supportsGroupBy(schema, view.type)` 禁用 feed/timeline 分组控件，并在工具条内给出可见说明（`[data-dataview-group-hint]`，文案用 `groupByUnsupportedMessage`）——这是 `verify-v3-group` 两条 `unsupported` 断言转绿的唯一缺口；同时统一看板置灰/只读文案（当前工具条「该对象无可用状态字段」/「只读看板…」与本组件空态/只读提示文案可对齐）。
2. **D 线 `DataView.tsx`**：向 `DataViewTimeline` 透传 `onMutate` / `readOnly`（当前仅 `schema.writeField` 直连可用，页面级 `onMutate` 与只读模式无法传到时间线日期拖拽）；`DataViewFeed` 的 `readOnly` 同样未透传（本视图无写操作，不影响功能）。
3. **D 线 `DataViewFieldCells.tsx`**：建议把 `renderFieldAffix` 消费收进 `FieldCell`（共享唯一出口）；当前 Board / Feed / Timeline 各自内联 `HookedFieldCell`（无共享文件写权限），后续可去重；`renderTitleLeading` / `renderTitleBadges` 同理可在共享行组件收敛。
4. **Board 列重排（P2，可选）**：未实现——`ViewConfig` 无看板列顺序字段，需 A 线契约扩展（`columnOrder?`）后才能持久化，本任务不动 `viewConfig.ts` / `types.ts`。
5. **Board 无分组字段空态的端到端截图**：UI 新建面板已对无分组字段对象置灰看板类型，无法通过正常 UI 进入该视图；该空态由 `uiItem153.test.ts` 的 SSR 渲染断言覆盖（若需 CDP 截图，需 seed 支持预置 board 视图的迁移用例）。
6. **Timeline 泳道（groupBy）**：按 §24.8.1 仍未实现，保持「不支持 + 可见说明」口径（F 线禁用后与规范一致）。
7. **Timeline 日期拖拽的真实写入链路**：`dateValueForTimelineBucket` + `boardDragWritable` 门禁已就绪，但 10 个对象 schema 当前 `writableFields` 均未包含日期字段，故实际 UI 上不出现手柄；待对象页为日期字段注入写入口（并完成 §5-2 透传）后即可用。
