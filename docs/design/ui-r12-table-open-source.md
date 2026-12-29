# 拾光 R12 · 用开源表格组件优化共享 ObjectTable（TanStack Table v8）验收记录

日期：2026-12-29 · 分支：`lucas4ai/objecttable-open-source` → `main` · Trellis 任务：`.trellis/tasks/12-29-objecttable-open-source`

> Owner 指令（2026-12-29）：「shiguang 的表格组件可以使用开源的表格组件进行优化一下」。
> 本仓库零新依赖策略的**唯一例外**：仅允许为表格能力引入一个开源表格组件（ADR-022）。

## 1. 选型与理由（详见 ADR-022）

选用 **`@tanstack/react-table@8.21.3`**（exact 锁版本、MIT、headless、peer `react>=16.8`，React 19 实测可用）：

- 只提供列/行模型与状态机（排序、列可见性/顺序/列宽、行选择、展开、`flexRender`），**零样式**，
  视觉与 DOM 结构仍由 `ObjectTable` + 光格/Apple HIG token 控制，不破坏现有审美与不变量；
- 打包增量极小：主 chunk `890.08 kB → 900.72 kB`（gzip `250.70 → 254.37 kB`，+3.4 kB gzip）；
- 对比：AG Grid / MUI X DataGrid（重、自带强样式、与 Apple HIG 冲突）、react-data-grid / ka-table（生态小、
  排序/列宽/选择/展开仍需自写）、TanStack v9（新 major 插件式重构，生态样例少于 v8，本仓库轻量接入取稳定 v8）。
- 仍不引第二个表格相关依赖（不引虚拟化库；500 行实测见 §5）。

## 2. 做了什么（目标 → 落地）

| # | 目标 | 落地 |
| --- | --- | --- |
| 1 | 核心状态迁到库 | `ObjectTable` 由 `useReactTable` 驱动：`getCoreRowModel` / `getSortedRowModel` / `getExpandedRowModel`、`flexRender`、受控 `sorting / columnVisibility / columnOrder / columnSizing / rowSelection / expanded`；纯函数抽到 `src/components/shared/objectTableModel.ts`（并从 `ObjectTable.tsx` 重新导出，既有 import 路径不变） |
| 2 | 表头排序 | 可排序列（`sortValue` 优先，缺省回退 `cellTitle`，9 类对象页主列均开箱可排）点击/键盘三态 `asc → desc → none`；`th[aria-sort]`、`ArrowUp/ArrowDown/ChevronsUpDown` 指示 icon、`aria-label="按{列}排序"`；`Intl.Collator('zh-Hans-CN', { numeric:true, sensitivity:'base' })` 中文拼音 + 数字自然序，空值 `sortUndefined:'last'` 恒末位；单列排序（不与工具栏 `SortSelect` / `shiguang_sort_*` 双源冲突） |
| 3 | 列可见性 / 列配置 | 列配置 popover（`Popover` portal 基座）行为不变：`ObjectCheckbox` 勾选显示/隐藏、上下移（主列恒首位，7afbe66 修复保留，边界精确禁用）、恢复默认（同时重置列宽）；持久化键 `shiguang_columns_<name>` 与 `{order, hidden}` 完全兼容，新增可选 `widths` 百分比字段（旧数据可读）；9 个对象页仅 `NotesView` 传 opt-in `selectable`，其余调用点零改动 |
| 4 | 列宽可调（新增） | 表头右缘 `role="separator" aria-orientation="vertical"` 手柄：指针拖拽（pointer capture）+ 键盘 `←/→`（±1.5%，Shift ±4%）；宽度用**百分比权重恒和 100**（`selectable` 时选择列 3.2% + 数据列 96.8%），最小宽度主列 18% / 数据列 8%，邻列转移；`table-fixed` + `<col width:%>` 保证任何状态**不出现横向滚动**、长文本继续 `truncate + title` |
| 5 | 行选择（新增 opt-in） | `selectable` 开启后列首渲染 `__select__` 选择列：表头全选 / **半选**（`ObjectCheckbox` 新增 `indeterminate` → `aria-checked="mixed"` + Minus 横线，12px 方框与 20/16px 热区不变）/ 逐行选择；TanStack `rowSelection` + `pruneRowSelection` 剪枝 + `onSelectionChange`；`NotesView` 接入并显示安静选择条（`已选 N 条笔记` + `清除选择`） |
| 6 | 展开（子任务层级） | `getRowId = rowKey`、`expanded` 由调用方 `isExpanded` 派生（受控只读），`getExpandedRowModel` 驱动；`data-subtask-expanded-row` 钩子与 Todo 子任务展开/折叠行为不变；Todo 分组表 `SectionGroup` + `configStorageKey="shiguang_columns_todo"` 不变 |
| 7 | 空态 / 截断 / 无障碍 | 空态占位行 `colSpan={safeColumns.length}` + `px-3 py-6` 保留；单元格 `max-w-0 overflow-hidden` + `truncate` + `title={cellTitle}`；`th scope="col"`、`aria-sort`、行 `tabIndex=0` + Enter 打开 + `focus-visible:ring-inset`、列宽手柄/复选框均有 `aria-label` 与 focus-visible 环；仅 `transition-colors`，无新动画（R9 reduced-motion 不变量保持） |
| 8 | 性能 | 行渲染 `React.memo`（`MemoObjectTableRow`）：排序/切列只重排 DOM 节点，不重跑 500+ 行单元格；`columns/data` 稳定引用；`columnSizing` 关闭 TanStack 默认 `minSize=20` 钳制 |

## 3. 保留的不变量（回归锁定）

- **布局铁律**：表格容器 `relative hidden min-w-0 overflow-hidden rounded-xl … md:block`（桌面表格 / 移动端调用方卡片降级），不改变对象页骨架与底部 composer。
- **R10 弹层基座**：列配置仍走 `<Popover>` portal 到 `body` + fixed 定位（`anchorRef={triggerRef}`、`w-56 sg-popover p-1`、Esc 关闭/焦点归还）；空表占位行字面量与测试断言原样保留。
- **R9 / typography**：无新增字号（无 `text-[Npx]`）、仅用既有 `text-meta`/`text-body` token、`ObjectCheckbox` 方框仍 12px + 20/16px 热区、`prefers-reduced-motion` 不退化；`typography.test.ts` / `uiR9.test.ts` / `uiR10.test.ts` / `uiR10ComposerSuggestions.test.ts` 不改语义全通过。
- **列配置与筛选持久化**：`shiguang_columns_<name>`、`shiguang_filters_<urn>`、`shiguang_sort_<urn>` 键与既有 JSON 结构兼容；主列（标题/名称/姓名/custom primary）恒首位。
- **9 类对象页 + 自定义配方**：`TodoView / TaskView / NotesView / IdeaView / ClipView / BillView / EventView / ContactView / GenericObjectView` 全部继续复用 `ObjectTable`；Todo 分组表仅首组显示「字段」入口。
- **范围**：不动后端 / AI 分流 / schema / 检索 / 首页 composer / 灵感图谱。

## 4. 单测与构建

- `pnpm check` 全绿：`tsc --noEmit` 0 error；**1164 tests / 1148 pass / 0 fail / 16 skipped**（rebase 合入首页 R12 后）；`vite build` + `esbuild server.js` 成功。
- 新增/扩展测试：
  - `src/components/shared/ObjectTable.test.ts`：既有 6 项（主列排序、legacy 顺序归一化、moveColumn 边界、checkbox 复用）+
    新增 8 项 R12 纯函数（默认/归一化列宽恒和、隐藏列宽度保留、窄表缩放、`widths` 读写与旧数据兼容、
    邻列转移与最小宽度/边界、三态排序、`tableSortValue`/`compareTableValues` 中文+数字序、
    `visibilityFromPrefs`/`columnOrderWithSelection`、`pruneRowSelection`/`selectedRowsFrom`）。
  - `src/utils/uiR12Table.test.ts`（新增 7 项源级回归）：仅 `@tanstack/react-table@8.21.3` 精确依赖 & 禁重型 DataGrid、
    TanStack 核心状态接线、排序 aria/指示、列宽拖拽+键盘+百分比和恒 100、选择列/半选/ObjectCheckbox 约束、
    R10/R9/调用点不变量。
- 构建产物对比：index chunk `890.08 kB`（gzip 250.70）→ `900.72 kB`（gzip 254.37），+10.6 kB min / +3.7 kB gzip。

## 5. 真实浏览器验证（puppeteer-core + 本地 Chromium，生产构建 QA 实例 :3115）

脚本：`docs/qa/scripts/verify-object-table.mjs`（独立 QA 数据目录 `.qa-verify-data-3115`，`/api/repo/reset` + 55 条确定性种子对象，
不触碰真实数据；改前基线在临时 worktree `9501566` 的 :3116 实例采集）。

- **改后：64/64 断言通过**，全程 0 页面错误 / 0 console error；**改前基线：41/41 通用不变量通过**。
- 场景：桌面 1440×900（浅/深）、1280×800（浅）；移动 390×844（浅/深）、375×812（浅/深）。
- 覆盖断言摘要：
  - 笔记表格（12 行）：列宽百分比恒和 100、表格/页面无横向滚动、长文本 `truncate` + `title` 全文；
    移动端表格隐藏 + 卡片降级、无横向溢出；
  - 待办分组表（已逾期/今天/明天/未来/无日期/已完成 6 组）：仅首组有「字段」入口、无横向溢出；
    子任务展开行出现 + 再点折叠；
  - 其余对象页（task/idea/bill/event/contact/clip）表格渲染且无横向溢出（浅/深各 6 页）；
  - 表头排序：首点 `aria-sort=ascending` 首行 `A-`，再点 `descending` 首行 `L-`，三击清除回默认序；
  - 字段筛选：状态=已完成 → 仅 1 行（Todo 分组/表格联动）；
  - 列配置：弹层 portal 到 body、视口内、不被表格裁剪；勾选「摘要」出现列、下移「分类」顺序变化、
    刷新后保持（`shiguang_columns_note` 存储）、恢复默认还原、Esc 关闭；
  - 列宽：拖拽标题列手柄 `29.23% → 36.11%`、键盘 `→` 微调、恒定和 100、无横滚、恢复默认回 `29.23%`；
  - 行选择：全选 12 行 + 选择条 `已选 12 条笔记`；取消一行 → 表头 `aria-checked="mixed"` + `已选 11 条`；
    清除选择 → 0 选中 + 选择条消失；
  - 空态：空结果占位行/空态文案存在；键盘 Enter 打开行详情。
- 截图：`docs/design/ui-r12-table-shots/` 共 **63 张 PNG**（改后 36 + 改前对照 27）：
  - 桌面/移动 × 浅/深：`after-{desktop-1440-light|desktop-1440-dark|desktop-1280-light|mobile-390-light|mobile-390-dark|mobile-375-light|mobile-375-dark}-{note,todo}.png`，
    以及桌面 1440 浅/深的 `task/idea/bill/event/contact/clip` 全对象页；
  - 交互态：`after-interact-{sort-asc,sort-desc,filter-done,column-config,column-resize,selection-all,selection-indeterminate,empty-state,todo-subtasks-expanded}.png`；
  - 性能：`after-perf-500-rows-note.png`；改前对照：`before-*.png`（对应场景）。
- 报告 JSON：`docs/design/ui-r12-table-shots/object-table-verify-after.json` / `object-table-verify-before.json`（含全部断言与指标）。

### 性能数据（512 行笔记表格，桌面 1440 生产构建，两次测量取第 2 次）

| 指标 | 改前（手写 ObjectTable） | 改后（TanStack Table v8） |
| --- | --- | --- |
| 挂载到 512 行渲染完成（冷） | 161.6 / 161.4 ms | 267.0 / 285.7 ms |
| 工具栏 `SortSelect` 切换排序（共用基线） | 541.8 / 550.0 ms（均值） | 536.4 / 483.3 ms（均值） |
| 表头点击排序（新能力，三态切换） | —（无表头排序） | 359.4 / 470.2 ms（均值；首击升序 100ms 左右） |
| 主 chunk gzip | 250.70 kB | 254.37 kB |

- 说明：Chrome Profiler 采样显示排序重排的 JS 自身耗时仅约 **~30 ms**（React 行 memo 生效，`areRowViewPropsEqual` 1ms，
  `compareTableValues` 2ms），其余为 512 行 DOM 重排的布局/绘制（headless 软件渲染环境）；未引入虚拟化以保留
  真实 DOM 行钩子（`data-object-row` / `data-subtask-expanded-row`）与无障碍语义。改后工具栏排序较改前略快；
  表头排序为新增能力，代价与既有排序同量级；挂载冷启动因为 TanStack 列/行模型初始化略增（约 +110ms / 512 行）。
  > 后续若需处理 1000+ 行，可在保留 `data-object-row` 语义的前提下评估虚拟化（需另立任务与依赖例外）。

## 6. 部署与线上复核

- **CI**：push `origin/main` 后 GitHub Actions `CI`（run `52447500488`，commit `8db7827`）成功；
  `deploy-image`（run `52447500484`）同步构建 GHCR 镜像。
- **VPS 本地 build 兜底**（不卡 GHCR pull）：`git archive 8db7827` 打包 → scp 到 VPS `/opt/shiguang/src-r12-table.tar.gz`
  → 解压 `/opt/shiguang/r12-table-src` → `docker build -t shiguang:r12-table-8db7827`（`/opt/shiguang/build-r12-table.log`，496MB）
  → `./deploy-vps.sh --image shiguang:r12-table-8db7827 --tag latest --env-file /opt/shiguang/.env`（exit=0，
  `/opt/shiguang/deploy-r12-table.log`，Caddy 备份 `Caddyfile.bak.20261229122156`）。
- **线上复核（2026-12-29 12:22 CST）**：
  - `curl -sI https://shiguang.liferecords.top/` → `HTTP/1.1 200 OK` + `Alt-Svc: clear`；
  - `GET /api/repo/health` → `{"ok":true,...}` 200；
  - 容器 `shiguang` 运行 `shiguang:r12-table-8db7827`（`Up … (healthy)`）；
  - 线上入口资源 `assets/index-Dpl361p7.js` 中命中 `__select__` / `data-sort-button` / `data-column-resize` /
    `shiguang_columns_` → 确认 R12 表格代码已在生产生效。
