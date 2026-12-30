# item 105 验收：待办看板独立配置 + 卡片规整；待办表格 / 新建对象残留修复

- 环境：独立端口 **3241**（不触碰 3000）、隔离数据目录 `SHIGUANG_DATA_DIR=%TEMP%/sg-item105-<rand>`、
  `NODE_ENV=production node server.js`（`pnpm check` / `pnpm build` 产物）+ headless Chrome（PC 1440×900 / 手机 390×844）
- 播种：`npx tsx scripts/seed-board-demo.ts --base-url http://127.0.0.1:3241`（8 条待办 + 6 条任务 + 1 条笔记）
- 脚本：`node scripts/verify-item105-cdp.mjs --base-url http://127.0.0.1:3241 --out docs/design/ui-item105-shots`
- 证据：本目录 `metrics.json`（`results` 全部 true）+ 15 张截图（`baseline-*.png` 为改动前对照）

## 新增偏好（`src/features/todo/todoBoardPrefs.ts`）

键：**`shiguang_board_todo`**（与表格列偏好 `shiguang_columns_todo` 完全独立，互不清除/覆盖）。

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `columns` | `['open','in_progress','done','cancelled']` | 列顺序；归一时非法/重复项丢弃、缺省项补末尾 |
| `hiddenColumns` | `[]` | 隐藏列；至少保留 1 列可见（全隐藏归一为 `[]`） |
| `collapsedColumns` | `[]` | 折叠列（只隐藏列内卡片，列头保留计数） |
| `wipLimit` | `{}` | 每列 WIP 上限（1–99，整数；留空/0/非法 = 不限；仅提示不阻止拖拽/新建） |
| `cardFields` | `{ priority: true, due: true, subtasks: true, tags: true, description: true }` | 卡片显示字段勾选 |
| `density` | `'comfortable'` | 卡片密度 `comfortable`（`p-3 gap-2`）/ `compact`（`p-2 gap-1`） |

## 逐条实测对照（Owner 反馈 4 / 5 → 目标 1–9）

| # | 目标 | 实测证据（`metrics.json.checks`） | 截图 |
| --- | --- | --- | --- |
| 1 | 看板配置与表格配置独立 | 看板视图出现 `data-board-config-trigger`（表格视图只有 `TableConfigControl`，无看板设置）；面板 sections = `columns` / `card-fields` / `density`，fields = 5 项，WIP 4 列输入；写入 `shiguang_board_todo`（`boardPrefsAfterConfig.board`），`localStorage['shiguang_columns_todo']` 始终 `null`；面板 256×480 portal 到 body，手机走 `MobileSheet` | `desktop-1440-board-config.png`、`desktop-1440-board-configured.png`、`mobile-390-board-config-sheet.png` |
| 2 | 列宽 / 滚动规整，无双重滚动 | 4 列等宽 319px（内容区 1312 宽，无横向溢出：画布 `scrollWidth=1312=clientWidth`，`document.scrollWidth=1440=winW`）；列间 gap 12px；手机列宽 272px；同列内保持筛选/搜索/`sortTodos` 的稳定顺序（`groupTodoBoardItems`） | `desktop-1440-todo-board.png`、`mobile-390-todo-board.png` |
| 3 | 卡片层级统一 | 卡片高 163px：勾选框+标题一行 → 元信息一行（优先级/截止/子任务进度，`flex-nowrap`）→ 标签单独一行（最多 2 + 计数）→ 描述（notes）1 行 `truncate`；紧凑密度卡片高 163→117；关闭「描述摘要」后 `desc=null` | `desktop-1440-todo-board.png`、`desktop-1440-board-configured.png` |
| 4 | checkbox 尺寸 + 间距不变量 | 桌面视觉框 16×16、框→标题视觉间距 6px；手机外层热区 20×20 + 内缩 2px = 视觉 16px、间距 6px（沿用 `ObjectCheckbox` item 89 v4） | `desktop-1440-todo-board.png`、`mobile-390-todo-board.png` |
| 5 | 偏好持久化、刷新/切表互不影响 | 折叠「已完成」→ `collapsedColumns:['done']`、列高 187→44、卡片数 0；切回表格 `hasTableConfig=true / hasBoardConfig=false`、`shiguang_columns_todo=null`；刷新后仍是折叠 + `description:false` + `density:'compact'` + `wipLimit.open:1` | `desktop-1440-board-collapsed.png`、`desktop-1440-board-reloaded.png`、`desktop-1440-board-default-restored.png` |
| 6 | composer 贴底 + 输入字号统一 | 视口 900；composer 外层 bottom 884、shell bottom 884，距视口底 **16px**（= main padding-bottom，已去掉待办 dock 额外 `pb-3`，无 sticky/pb-28）；textarea 字号 **13px** / 行高 21.125px（桌面 body 档；手机强制 16px 防缩放） | `desktop-1440-todo-table.png`、`mobile-390-todo-table.png` |
| 7 | 筛选顺手 | 工具条下方一行快捷筛选：5 个状态 chip（全部 8 / 未完成 6 / 进行中 2 / 已完成 1 / 已取消 1，12px）+ 优先级下拉 + 生效条件 chips；点「已完成」→ 行数 1、生效 chip「执行状态 等于 已完成」、激活徽标 1；再选高优先级 → 徽标 2、条件 chips 2 条；点清除 → chips 0、全部 chip `aria-pressed=true`；既有 `ListTools` 折叠筛选与条件构建器保留 | `desktop-1440-quick-filter-done.png`、`desktop-1440-quick-filter-priority.png` |
| 8 | 新建待办 / 新建对象 | 新建对象弹窗 8 个输入控件 computed 字号全部 **13px**（`text-body leading-5`），`hasLww=false`、`rawKeys=[]`（merge hint / 内部 key 不再展示；详情字段同类清理）；表格底部一行式新建 `TodoQuickAdd`（输入 13px / 手机 16px，聚焦展开优先级/截止/标签，Enter 创建 8→9 条且输入清空、不跳转）；空态同样渲染；看板「新建待办」仍走完整弹窗 | `desktop-1440-new-todo-modal.png`、`desktop-1440-quickadd-expanded.png`、`desktop-1440-quickadd-created.png` |
| 9 | 列对齐统一 | 表头/单元格同一 `columnAlignOf`：标题 `left`、执行状态 `center`、优先级 `center`、截止 `right + tabular-nums`、子任务 `right + tabular-nums`、重复规则 `center`；表头与单元格 `text-align` 一致；列间常驻 hairline `1px solid`（末列 `0px`），拖拽手柄竖条 `h=28` 全高 | `desktop-1440-todo-table.png` |

## 未做 / 需 Owner 拍板

- 看板未做跨列拖拽以外的列宽手动拖拽（列宽自适应 `min-w-272 max-w-420 flex-1`：≥3 列填满，列少时列宽上限 420px 左对齐）；如要每列独立可拖宽度需再引入一套看板列宽偏好。
- 折叠列的列体不渲染（不接收拖入），拖出/拖入折叠列暂不支持；如需支持，可仅保留列头的 drop 热区。
- WIP 上限仅做超限红色提示（不阻止新建/拖入），符合 Obsidian Kanban 默认「只提示」。
- 表格居中/右对齐为共享 `ObjectTable` 全局变化（所有对象页生效）；如某些对象页想要不同对齐，可在该页列定义上显式写 `align`。
- 自定义配方表单 `CustomSpecForm` 的字段输入仍是 `text-title` 15px（不属待办/新建对象弹窗范围），如需全站表单统一到 body 13px 可另开小项。
