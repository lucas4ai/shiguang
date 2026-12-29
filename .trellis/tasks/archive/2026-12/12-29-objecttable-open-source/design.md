# Design — ObjectTable 接入 TanStack Table v8

## 1. 选型对比

| 候选 | 版本/许可 | 体积（估算） | React 19 | 样式可控 | 结论 |
| --- | --- | --- | --- | --- | --- |
| **@tanstack/react-table v8** | 8.21.3 / MIT | 小（解包 ~120KB，gzip 后 ~15–20KB） | peer `react>=16.8`，React 19 实测可用 | headless，零样式，全部视觉继续用现有 Tailwind + 光格 token | **选用** |
| @tanstack/react-table v9 | 9.3.8 / MIT | 相近 | 支持 | headless | v9 为新 major（API 重构为 feature 插件式），生态/文档与回归样例少于 v8；本仓库只做轻量接入，选成熟稳定的 v8.21.3 并锁 exact 版本 |
| AG Grid / MUI X DataGrid | 商业/重许可 | 数百 KB – 1MB+ | 支持 | 强样式体系，需大量覆盖才能贴 Apple HIG / 光格 | 不选（体积/样式冲突/a11y DOM 不可控） |
| react-data-grid / ka-table | MIT | 中 | 部分 | 自带样式/交互约定 | 不选（生态小、排序/列宽/选择/展开需自写） |
| 继续手写 | — | 0 | — | 完全可控 | 现状：排序/列宽/选择/展开都要自研；Owner 已授权引入开源表格库 |

选型结论：引入 `@tanstack/react-table@8.21.3`（exact 锁版本），headless 只提供状态机与行/列模型，
样式与 DOM 结构仍由 `ObjectTable` 控制，不破坏既有不变量与视觉体系。

## 2. 架构与数据流

```
ObjectTable props (既有 API 不变)
  columns (ObjectTableColumn<T>[]) ──map──▶ ColumnDef<T, unknown>[]  (+ opt-in 选择列 __select__)
  rows (T[])                          ──▶ data / getRowId(rowKey)
prefs（localStorage shiguang_columns_<name>：{order, hidden, widths?}）
  ├─ order   ─▶ table state.columnOrder
  ├─ hidden  ─▶ table state.columnVisibility
  ├─ widths  ─▶ table state.columnSizing（百分比权重，归一化恒和 100）
  └─ 列配置 popover（既有 UI / Popover 基座）──▶ updatePrefs(纯函数 normalize/move)
table state（TanStack）
  sorting ──▶ getSortedRowModel()
  expanded ──▶ getExpandedRowModel()（数据来自调用方 isExpanded，只读）
  rowSelection ──▶ 选择列（ObjectCheckbox，含 indeterminate）
渲染
  thead：visibleLeafColumns → th(aria-sort) + 排序按钮（可选） + 拖拽/键盘列宽手柄
  tbody：row.getVisibleCells() → flexRender → 既有单元格截断/title 逻辑
        展开行仍由 renderExpanded(row.original) 渲染为紧随的 <tr data-subtask-expanded-row>
  空态：rows.length === 0 → 单行占位 td colSpan={safeColumns.length}（保留 R10 断言）
```

### 2.1 向后兼容的列 API

`ObjectTableColumn<T>` 保持既有字段（`key/label/secondary/primary/width/align/render/cellTitle/ariaLabel`），
新增可选：

- `sortValue?: (obj: T) => string | number | null | undefined` —— 显式排序值；缺省时用 `cellTitle` 作为排序值
  （9 个对象页的主列都有 `cellTitle`，因此开箱即可按标题/名称/姓名排序）。两者都没有的列不可排序（保留纯表头）。
- `resizable?: boolean` —— 默认 true（至少 2 个可见列时可拖拽/键盘调宽）。
- `sortDescFirst?: boolean` —— 可选。

`ObjectTableProps<T>` 保持既有字段，新增：

- `selectable?: boolean`（默认 false）：启用行选择列（`__select__`，全选/半选/单行）；选择列不可隐藏、不可排序、不可调宽。
- `onSelectionChange?: (selected: T[]) => void`（可选回调）。
- `resizable?: boolean`（默认 true）：表格级列宽调整开关。

既有调用点（9 类对象页 + 自定义配方）：**不改**（仅 `NotesView` 传 `selectable` 作为 opt-in 演示与验证）。
既有导出纯函数全部保留（`orderObjectTableColumns` / `normalizeColumnOrder` / `moveColumn` /
`defaultPrefs` / `loadColumnPrefs` / `tagChipClass` 等）；新纯函数放 `src/components/shared/objectTableModel.ts`，
由 `ObjectTable.tsx` 重新导出，单测直接测纯函数（避免新增 DOM 测试依赖）。

### 2.2 排序

- 排序只作用在传入 `rows` 的当前视图内（不改调用方筛选/`SortSelect` 默认排序），表头排序是增量能力；
  工具栏 `SortSelect`（`shiguang_sort_<specUrn>`）保持原语义。
- 三态循环：未排序 → asc → desc → 未排序（`nextSortDirection` 纯函数）；单列排序 `enableMultiSort: false`。
- `aria-sort="ascending" | "descending" | "none"` 挂在 `<th>`；排序按钮 `aria-label="按{label}排序"`，
  icon：`ArrowUp` / `ArrowDown` / `ChevronsUpDown`（弱化），全部 `aria-hidden`。
- 比较器：数字/布尔按原生比较；字符串用 `Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' })`
  （中文按拼音、数字按数值），空值排最后（asc/desc 均稳定）。
- 排序 state 不持久化（每次挂载默认按调用方行序；避免与 `shiguang_sort_*` 双源冲突）；`autoResetSorting: false`。

### 2.3 列可见性 / 列顺序（兼容旧 localStorage）

- 既有 `shiguang_columns_<name>` 键与 JSON `{order: string[], hidden: string[]}` 完全兼容；新增可选
  `widths?: Record<string, number>`（百分比）。读取时：旧数据无 `widths` → 使用默认宽度；未知键过滤；
  主列恒首位（`normalizeColumnOrder` / `moveColumn` 既有行为保留）。
- TanStack `columnVisibility` 由 `hidden` 派生（主列与选择列强制可见），`columnOrder` 为 `['__select__'?, ...prefs.order]`。
- 列配置 popover UI 不变（`<Popover>` portal、`ObjectCheckbox` 勾选、上下移按 `canMoveUp/canMoveDown` 精确禁用、
   恢复默认同时重置 order/hidden/widths），满足 R10 源断言。
- 分组表（Todo）：`configStorageKey="shiguang_columns_todo"` 共享，非首组 `configurable={false}` 保持。

### 2.4 列宽（自适应 + 可调，永不横滚）

- 宽度模型：百分比权重（`Record<columnKey, number>`），可见列（含选择列）**归一化恒和 100**；
  `table-fixed` + `w-full` + `<col style={{width: `${weight}%`}}>`，因此无论拖拽/恢复默认都不会横向溢出。
- 默认宽度保持现状：主列 30%，其余均分 70%（若列定义带 `width` 字符串如 `'28%'` 则优先解析）；
  `selectable` 时选择列固定 `3.2%`（约 42px @1310px），数据列按 96.8% 等比缩放。
- 交互：表头右缘 `role="separator" aria-orientation="vertical" tabIndex={0}` 手柄
  （`aria-label="调整{label}列宽"`），指针拖拽（pointerdown + window pointermove/pointerup）与键盘
  ←/→（±1.5%，Shift ±4%）调整；`data-column-resize` 钩子；hover/focus 才显形，不影响静态观感。
- 约束：数据列最小 8%（主列最小 18%），调整量从相邻可见列转移（无相邻则由另一侧承担），
  余量不足即钳制；归一化后写回 `prefs.widths`。
- 恢复默认：清空 `widths` 回到默认百分比。

### 2.5 行选择（opt-in）

- `selectable` 时在列首加 `__select__`（TanStack display column），`enableRowSelection` 驱动；
  表头全选框 `checked=allSelected` / `indeterminate=someSelected`，行复选框 `row.getIsSelected()`；
  全部复用 `ObjectCheckbox`（新增 `indeterminate` prop：可见 12px 方框内显示横线，热区 20/16px 不变，不新增原生 checkbox）。
- 选择变化：`onRowSelectionChange` 写内部 state；`rows` 变化时把已不存在的 rowKey 剪枝（`pruneRowSelection` 纯函数）
  并回调 `onSelectionChange(selectedRows)`；选择状态不做 localStorage 持久化。
- 行 `aria-selected`、`data-selected` 供样式/测试；点击 checkbox 不触发行打开（`ObjectCheckbox` 已 stopPropagation）。
- 接入演示：`NotesView` 表格视图传 `selectable`，表格上方仅在有选择时显示安静选择条
  （`已选 N 条` + `清除选择` 按钮，`role="status"`）。

### 2.6 展开（子任务层级）

- `getRowId: rowKey`；`getRowCanExpand: (row) => isExpanded?.(row.original) === true && renderExpanded 存在`；
  `state.expanded` 由调用方 `isExpanded(row.original)` 派生（受控只读，`onExpandedChange` 为 no-op），
  展开状态仍由调用方（TodoView/TaskView 的 expandedSubtasks）持有，行为与 `data-subtask-expanded-row` 不变。
- 展开行渲染紧随父行 `<tr><td colSpan={safeColumns.length}>renderExpanded(...)</td></tr>`。

### 2.7 空态 / 截断 / 无障碍

- 空态占位行保持 `colSpan={safeColumns.length}` + `px-3 py-6`（R10 源断言逐字保留）。
- 单元格仍 `max-w-0 overflow-hidden` + `truncate`（右对齐列不加 truncate 以保留 tabular-nums），
  `title={cellTitle(obj)}` 全文不变。
- 行 `tabIndex=0` + Enter 打开 + `focus-visible:ring-inset`（沿用）；表头排序按钮/列宽手柄/复选框均带 `aria-label` 与 focus-visible 环；
  仅用 `transition-colors`，无新动画，遵循 reduced-motion（R9 不变量）。
- R10 源断言需保留的字面量：`relative hidden min-w-0 overflow-hidden rounded-xl`、
  `<div className="absolute right-2 top-1 z-10">`、`<Popover ... ariaLabel="配置表格字段">`、`anchorRef={triggerRef}`、
  `className="w-56 sg-popover p-1"`、无 `absolute ... top-full/bottom-full` 弹层。

### 2.8 性能

- TanStack 行模型有 memo 缓存；`columns` / `data` 引用尽量稳定（`useMemo`）。
- 排序/列宽/可见性变更走库的不可变状态，避免整表重算筛选项与列配置。
- 测量：脚本 `docs/qa/scripts/verify-object-table.mjs` 在浏览器注入 500 行数据表（或取对象页真实数据），
  记录「挂载 → 首屏行渲染」与「排序点击 → 稳定」耗时、DOM 行数；改前/改后同法对比，结论写入验收文档。
  若 >数百行仍卡顿明显，再评估虚拟化；当前以测量数据为准（不预置虚拟化依赖）。

## 3. 迁移步骤与回滚

1. 安装 `@tanstack/react-table@8.21.3`（pnpm-lock 更新）；`pnpm typecheck` 验证兼容。
2. 抽取纯函数模块 `objectTableModel.ts`（列 key/主列/顺序/宽度/排序方向/选择剪枝）并补齐单测（先绿）。
3. 重写 `ObjectTable.tsx` 渲染管线为 TanStack 驱动，保留既有源断言字面量与 DOM 钩子；跑既有测试。
4. `ObjectCheckbox` 增 `indeterminate`（不影响既有调用）；`NotesView` 最小接入 `selectable` + 选择条。
5. 跑 `pnpm check`；真实浏览器 + 500 行性能测量；截图/patch 验收文档与 spec/ADR、AGENTS 依赖例外。
6. 提交分步（依赖+模型+组件+测试 / 文档+验收 / Trellis 台账），rebase `origin/main` 后推送，CI 绿 → 部署复核。

**回滚**：单 commit 可逆。`ObjectTable` 对外 props/导出/持久化键均未破坏，如需回退只需 revert 组件与依赖 commit；
旧 localStorage 数据（仅 `{order, hidden}`）在新旧实现间双向可读（`widths` 为附加可选字段，旧代码读取时忽略）。

## 4. 测试策略

- 纯函数单测（`ObjectTable.test.ts` 扩展）：`nextSortDirection`、`compareTableValues` / `tableSortValue`、
  `defaultColumnWidths` / `normalizeColumnWidths` / `resizeColumnWidths`（和恒 100、最小宽度、边界）、
  `pruneRowSelection`、`visibilityFromPrefs`、`columnOrderWithSelection`、旧 `widths` 缺失兼容。
- 源级集成断言（不新增 DOM 测试框架）：`ObjectTable.tsx` 使用 `useReactTable` / `getSortedRowModel` /
  `getExpandedRowModel` / `flexRender` / `@tanstack/react-table`；`package.json` exact 依赖版本；
  R10 弹层/容器断言保留；`ObjectCheckbox` 无原生 checkbox、无 `sg-todo-check`。
- 既有测试全量：`pnpm check`（typecheck + tests + build），uiR9/uiR10/typography 不改语义。
- 真实浏览器：`docs/qa/scripts/verify-object-table.mjs`（puppeteer-core + 本地 Chromium，QA 实例 3112）：
  1440/1280/390/375 × 浅/深，覆盖排序、筛选、列配置、列宽拖拽、选择（全选/半选）、分组、子任务展开、
  长文本截断、空态、无横向溢出、无 console error，并采样性能数据；截图落 `docs/design/ui-r12-shots/`。
