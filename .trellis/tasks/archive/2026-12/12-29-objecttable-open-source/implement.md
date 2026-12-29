# Implement — ObjectTable 开源表格组件优化（TanStack Table v8）

> 每个阶段结束后跑对应验证；`pnpm check` 是收尾硬门槛。

## Phase 0 — 依赖与基线

- [ ] 0.1 `git -c http.proxy=http://127.0.0.1:7897 -c https.proxy=http://127.0.0.1:7897 fetch origin` + `git rebase origin/main`（已基于 9501566，保留 `7afbe66` 列配置主列恒首位修复）。
- [ ] 0.2 记录改前基线：`pnpm build` 产物体积、`pnpm test` 数量；真实浏览器改前截图/指标（可选，若时间紧以代码前状态跑一次 verify 脚本 `before`）。
- [ ] 0.3 `pnpm add @tanstack/react-table@8.21.3 --save-exact`（代理/镜像必要时切换）；`pnpm ls @tanstack/react-table` 确认版本与 lockfile 更新。

## Phase 1 — 纯函数模型（`objectTableModel.ts`）

- [ ] 1.1 新建 `src/components/shared/objectTableModel.ts`，迁/导出既有纯函数：
      `columnKey` / `isPrimary` / `PRIMARY_COLUMN_LABELS` / `normalizeColumnOrder` / `moveColumn` /
      `orderObjectTableColumns` / `defaultPrefs` / `loadColumnPrefs` / `ColumnPrefs`（含可选 `widths`）。
- [ ] 1.2 新增纯函数：`SELECT_COLUMN_ID`、`nextSortDirection`、`tableSortValue`、`compareTableValues`、
      `defaultColumnWidths`、`normalizeColumnWidths`、`resizeColumnWidths`、`visibilityFromPrefs`、
      `columnOrderWithSelection`、`pruneRowSelection`、`selectedRowsFrom`。
- [ ] 1.3 扩展 `src/components/shared/ObjectTable.test.ts`：既有断言保留 + 新纯函数测试
      （宽度和恒 100 / 最小值钳制 / 邻列转移 / 归一化；排序三态；选择剪枝；旧 localStorage 无 widths 兼容；
      主列恒首位；列宽边界）。
- [ ] 1.4 验证：`pnpm exec tsx --test src/components/shared/ObjectTable.test.ts` 通过。

## Phase 2 — ObjectTable 接入 TanStack Table

- [ ] 2.1 `ObjectTable.tsx` `useReactTable`（core/sorted/expanded row models；`getRowId=rowKey`；
      `enableMultiSort:false`；`autoReset*:false`；受控 prefs→columnVisibility/columnOrder/columnSizing）。
- [ ] 2.2 表头：`aria-sort` + 排序按钮三态（`ArrowUp`/`ArrowDown`/`ChevronsUpDown`）+ 列宽手柄
      （`role="separator"` pointer 拖拽 + 键盘 ←/→/Shift±4%；`data-column-resize`）。
- [ ] 2.3 表体：`flexRender` 逐 cell（保留 `max-w-0 overflow-hidden`、`truncate`、`title={cellTitle}`、`align`），
      展开行 `renderExpanded` 渲染为 `data-subtask-expanded-row`，空态保留 `colSpan={safeColumns.length}` + `px-3 py-6`。
- [ ] 2.4 列配置 popover 保留（Popover portal、ObjectCheckbox、上下移精确禁用、恢复默认重置 order/hidden/widths）；
      R10 源断言字面量必须保留。
- [ ] 2.5 行选择（opt-in `selectable` + `onSelectionChange`）：`__select__` 选择列（全选/半选/单行），
      `ObjectCheckbox` 新增 `indeterminate`（视觉/热区不变）；`pruneRowSelection` 剪枝。
- [ ] 2.6 `ObjectTable` 重新导出既有纯函数（测试 import 路径不变）。
- [ ] 2.7 验证：`pnpm typecheck` + `pnpm test`（含 `src/utils/uiR9.test.ts` / `uiR10.test.ts` / `typography.test.ts`）。

## Phase 3 — Notes 选择接入 + 组件测试

- [ ] 3.1 `NotesView.tsx` 表格视图 `selectable` + 选择条（`已选 N 条` + `清除选择`，仅选择非空时显示）。
- [ ] 3.2 源级集成测试（`ObjectTable.test.ts` 或 `src/utils/uiR12Table.test.ts`）：
      `useReactTable` / `getSortedRowModel` / `getExpandedRowModel` / `flexRender` / `@tanstack/react-table` import；
      `package.json` 精确版本；`ObjectCheckbox` 无原生 checkbox；选择列不可隐藏。
- [ ] 3.3 验证：`pnpm check` 全绿（typecheck + 全量 test + build）。

## Phase 4 — 真实浏览器验证与性能

- [ ] 4.1 启动 QA 实例：`QA_PORT=3112 node scripts/run-verify.mjs --fresh`（必要时写入验证数据：todo 分组/子任务/多行对象）。
- [ ] 4.2 编写 `docs/qa/scripts/verify-object-table.mjs`（puppeteer-core + 本地 Chromium）：1440/1280 桌面 + 390/375 移动 ×
      浅/深色；断言：排序（点击表头 → 顺序 + `aria-sort` + 指示 icon）、筛选（ListTools）、列配置弹层（勾选/上下移/恢复/刷新持久化）、
      列宽拖拽 + 键盘调整（无横向溢出 + 长文本截断保持）、选择（全选/半选/清除）、Todo 分组 + 子任务展开、空态、
      console error 0、表格无横滚（`scrollWidth <= clientWidth`）。
- [ ] 4.3 性能测量：改前/改后同法（500 行表格渲染耗时、排序点击到稳定耗时、DOM 行数、JS bundle 大小）；数据写入验收文档。
- [ ] 4.4 截图落 `docs/design/ui-r12-shots/`（浅/深、桌面/移动、排序/筛选/列配置/选择/列宽/分组/长文本截断/空态 + 改前/改后）。

## Phase 5 — 文档 / spec / ADR

- [ ] 5.1 `docs/design/ui-r12-table-open-source.md` 验收记录（选型理由、优化点、保留不变量、测试/浏览器/性能数据、截图索引）。
- [ ] 5.2 `docs/adr/022-object-table-tanstack.md`（选型决策 + 依赖例外范围与回滚）。
- [ ] 5.3 更新 `AGENTS.md` 依赖约束（表格依赖例外）；`.trellis/spec/core/frontend/component-guidelines.md`（ObjectTable 矩阵/TanStack 约定）、
      `index.md`（质量清单依赖例外）、`state-management.md`（`shiguang_columns_<name>` 增加可选 `widths`）、
      `docs/object-ui-contract.md` 表格小节（R12 增量）。
- [ ] 5.4 `docs/design/typography.md` 无需新增档位（确认无 `text-[Npx]`）。

## Phase 6 — 提交 / 归档 / 部署复核

- [ ] 6.1 分步提交（1: 依赖+纯函数+组件+测试，2: 浏览器脚本+截图+文档/spec/ADR，3: Trellis 台账）；不 amend。
- [ ] 6.2 `git -c ... fetch origin && git -c ... rebase origin/main` → `git push origin HEAD:main`；观察 CI（`gh run` 或 API）绿。
- [ ] 6.3 线上复核 https://shiguang.liferecords.top 200 与构建资源生效；GHCR 慢时 VPS 本地 build 兜底。
- [ ] 6.4 Trellis：`task.py finish` → `task.py archive 12-29-objecttable-open-source` → `add_session.py`；简报（中文）交付 coordinator。
