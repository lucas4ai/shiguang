# ADR-022 ObjectTable 接入 TanStack Table v8（表格依赖例外）

- 状态：已采纳（R12，2026-12-29）
- 日期：2026-12-29
- 相关：`src/components/shared/ObjectTable.tsx`、`src/components/shared/objectTableModel.ts`、
  `src/components/shared/ObjectCheckbox.tsx`、`docs/design/ui-r12-table-open-source.md`、
  `docs/object-ui-contract.md` §12.2
- Owner 授权：「shiguang 的表格组件可以使用开源的表格组件进行优化一下」——仅表格能力允许新增一个依赖。

## 1. 背景

`ObjectTable` 是 9 类内置对象页 + 自定义配方共用的唯一表格骨架（R4/R6/R7/R10 逐步叠加），
排序在表外（`ListTools` + `SortSelect`）、列配置/主列归一化/子任务展开都是手写状态；
R12 目标是补上表头排序、列宽可调、行选择（全选/半选）等表格核心能力，同时不破坏既有的
零横滚、长文本截断、列配置持久化、弹层 portal、44px 热区与浅/深色 token 约束。

## 2. 决策

引入 **`@tanstack/react-table@8.21.3`**（exact 锁版本，MIT，headless）作为唯一新增运行时依赖：

- 只提供列/行模型与状态机（`useReactTable`、core/sorted/expanded row model、`flexRender`、
  columnVisibility/columnOrder/columnSizing/rowSelection/expanded state）；
- 不生成任何 DOM 样式，视觉与 DOM 结构仍由 `ObjectTable` + 光格 / Apple HIG token 控制；
- 表格状态由库驱动，列配置 localStorage 键 `shiguang_columns_<name>` 与 `{order, hidden}` 结构保持兼容
  （新增可选 `widths` 百分比字段，旧数据可读、旧代码忽略）。

### 候选对比

| 候选 | 结论 | 理由 |
| --- | --- | --- |
| **@tanstack/react-table v8.21.3** | 选用 | headless、MIT、peer `react>=16.8`（React 19 实测可用）、解包 ~120KB（本项目 gzip +3.4KB）、API 成熟；排序/选择/展开/列宽/可见性全有 |
| @tanstack/react-table v9.3.8 | 未选 | 新 major（feature 插件式重构），生态样例少于 v8；本仓库只是轻量接入，取稳定 v8 并锁 exact |
| AG Grid / MUI X DataGrid | 未选 | 体积数百 KB 起、自带强样式体系与 Apple HIG/光格 token 冲突、DOM/无障碍不可控 |
| react-data-grid / ka-table | 未选 | 生态小、排序/列宽/选择/展开仍需自写，样式约束多 |
| 继续手写 | 未选 | 排序/列宽/选择/展开都要自研状态机；Owner 已授权引入开源表格库 |

## 3. 例外范围（硬约束）

- **允许**：仅 `@tanstack/react-table` 一个运行时依赖（exact 版本），且仅用于 `ObjectTable` 相关文件。
- **仍禁止**：组件库、状态库、测试框架、自带强样式的重型 DataGrid、为表格再引第二个依赖
  （如虚拟化库；500 行实测数据见 `docs/design/ui-r12-table-open-source.md` §5，暂不引入）。
- `AGENTS.md` / `.trellis/spec/core/frontend/index.md` / `component-guidelines.md` 已同步该例外。

## 4. 迁移与回滚

- 对外契约零破坏：`ObjectTableProps` / `ObjectTableColumn` 旧字段全部保留；11 处调用点中除
  `NotesView` 传 `selectable` 演示 opt-in 行选择外零改动；既有导出纯函数（`orderObjectTableColumns`、
  `normalizeColumnOrder`、`moveColumn`、`defaultPrefs`、`loadColumnPrefs`、`tagChipClass` 等）继续导出。
- 列宽百分比模型恒和 100%，配合 `table-fixed` + `<col style={{width: `${n}%`}}>`，任何拖拽/恢复默认
  都不会横向溢出；`columnSizing` 关闭 TanStack 默认 `minSize=20` 的值域钳制（改用百分比权重）。
- 行渲染 `React.memo`（`MemoObjectTableRow`）：排序/切列时只重排 DOM 节点，不重跑 500+ 行单元格。
- **回滚**：revert R12 组件 commit + 移除依赖即可；旧 localStorage 数据双向可读（`widths` 为附加可选字段）。
