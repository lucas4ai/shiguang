# Item 164 阶段 8 收尾验收报告（shiguang v3.0 · Owner 拍板 4 项 + 文档/规范/注释/死文件清零）

> **基线**：`main` `24e940e`（Item 138 独立验收报告，run-all 493/493）。
> **实现 commit**：`1287373`（本报告单独 commit，最终 hash 见 `git log -1` / 交付说明）。
> **性质**：worker 自测 + 冻结验收脚本实跑（不采信口头，全部以本轮 metrics 为准）；历史脚本 `verify-item140/141` 仍属借据/陈旧（见 §7）。
> **环境**：Windows 11 · Node v24.12.0 · pnpm 12.21.0 · Chrome headless CDP；`TEMP/TMP = E:\ora-temp\tmpdir`。
> **隔离**：全部实例为 `server.js` 独立端口（4100–4699）+ `mkdtemp` 隔离 `SHIGUANG_DATA_DIR`；未触碰 3000 预览与 `~/.shiguang/data`；不 push；仅本地 commit。

---

## 1. Owner 拍板 4 项 — 逐项结果

### 1.1 行选择列缺省关闭、可开启（§24.6.1 #1）✅

| 项 | 落库 | 实测（`verify-item164-cdp.mjs` / `verify-v3-align-cdp.mjs`） |
| --- | --- | --- |
| 配置类型 | `src/utils/viewConfig.ts` `ViewConfig.selection?: boolean`；`normalizeViewConfig` 仅 `selection === true` 落字段（省略/false → 缺省关闭）；`createViewConfig` 保留显式 true | 单测：`viewConfig.test.ts` +1（8/8 pass）、`dataViewModel.test.ts` +1（20/20 pass） |
| 持久化 | 开关 toggle 写 `onViewChange({ selection: !selectionOn })` → `updateView` → 服务端 meta `data_views_v2`（`normalizeViewConfig` 保留 true）；`createViewForSchema.copyFrom` 继承开启态 | `verify-v3-align`：开启 → 刷新（`navigate` 重载 + 重开待办表）→ 仍显示选择列（`aria-pressed=true`）；关闭 → 恢复无选择列 |
| 渲染 | `DataViewTable.tsx`：`const selectionOn = view.selection === true`（原 `useState(true)` 常显已删）；桌面选择列 + 移动卡片 `data-row-select-mobile` 同一开关；关闭时清空已选；全选 / indeterminate / Ctrl·Cmd / Shift / 已选计数 / 清除全部保留 | `verify-item164`：桌面默认无选择列/无行复选框/开关 `aria-pressed=false` → 开启出现（10 行复选框 + 全选）→ 刷新保持 → 关闭恢复；移动 390 卡片同测（默认 0 → 开启 ≥1 → 刷新保持） |
| 开关位置 | 表格上方选择工具条 `[data-selection-toggle]`（明确「选择」按钮，桌面/手机均可见） | 桌面 1440×900 + 移动 390×844 均实测可点 |
| 验收脚本校准 | `verify-v3-align-cdp.mjs` B1 前新增 4 条断言：① 缺省关闭（默认无选择列）② 开关开启后出现 ③ 刷新持久化 ④ 关闭恢复；既有选择断言（全选/已选 2/indeterminate/Ctrl/Shift/清除）先开启选择列再测，断言强度不变 | `align` **246/246 pass**（原 242 + 4） |
| 规范 | `design.md` §24.6.1 #1 保持「缺省关闭」口径并补「开关写 `data_views_v2` 持久化 / 移动卡片同遵循」；§24.15 新增「Item 164 变更记录」 | design.md 自洽 |

### 1.2 手机推荐 chips 视觉高 24px ✅

| 项 | 落库 | 实测 |
| --- | --- | --- |
| CSS | `src/index.css` 手机断点 `.sg-composer-suggestions button`：`min-height: 24px !important` / `height: 24px`（`--chip-height` 同值 §22.5）；`::before` 外扩 `inset: -10px -1px` → 热区 **44px**（≥40 下限，保持既有 44 热区）；单行横滑 + 右缘 24px 渐隐 mask 不动 | `verify-item164`：chip `visualH=24`（max 也 24）/ `minHitH=44`（expand t/b=10）/ `overflow-x:auto` / `scrollW 828 > clientW 366` / `mask-image ... calc(100% - 24px)` / `data-chips-fade-right=true` |
| 冻结脚本校准 | `verify-item162-cdp.mjs`：断言改为「chip 视觉 24 + 热区 ≥40（伪元素外扩 10 → 44）」，其余热区/渐隐/横滑断言不放宽；`verify-v3-typography-cdp.mjs` 未断言 32，无需改 | `verify-item162` **316/316 pass**（6 组合 × 3 视口 × 浅/深）；`verify-v3-typography` **54/54** |
| 规范 | design.md §24.15 / §28.8 登记「视觉 32 → 24，热区 44 ≥40」；§22.5 原文（h24 / 热区 ≥40）无需例外 | — |

### 1.3 笔记阅读页主标题 18/600 `.doc-title` ✅

| 项 | 落库 | 实测 |
| --- | --- | --- |
| 组件 | `src/features/ObjectWorkspace.tsx` 笔记阅读态（content-first 分支）主标题 `<input id="workspace-title">`（及回退 `<h1>`）套 `doc-title !mb-0`（`.doc-title` 18/600/24，`!mb-0` 保持既有 header 间距；`.doc-title` 由死 CSS 变为被消费） | `verify-item164`：`.doc-title` 存在（count=1，INPUT，文本「验收排版样本笔记」）computed `18px / 600 / 24px` |
| 冻结脚本 | `verify-v3-typography-cdp.mjs` 新增断言：笔记内容页 `.doc-title` 存在且 computed `18/600/24`（存在性 + 字体；原 53 条不变） | `typography` **54/54 pass**（原 53 + 1） |
| 规范 | design.md §21.4 登记消费点；§24.15 Item 164 记录 | — |

### 1.4 删除旧组件 / 死文件 ✅（详见 §3 删除清单）

- 先抽出 2 个残余业务引用到小模块（`BoardCardMeta` 三件无消费者，直接随 BoardCard 删除）：
  - `StatusCell` / `hasStatusSemantics` → **`src/components/shared/statusCell.tsx`**（`CalendarDayPanel.tsx`、`GlobalCalendarView.tsx` 改直接 import；`shared/index.ts` 导出）。
  - `objectCountText` → **`src/components/shared/objectMeta.ts`**（10 个对象 View 改 import；`shared/index.ts` 导出）。
- 清理 `src/App.tsx` 残留 `onQuickCreate` 传参（:6263 与 `quickCreateForType` / 9 处 prop 传参全部删除）；10 个 View 的 `onQuickCreate?` prop 声明全部移除；`src/components/shared/index.ts` 移除 9 条旧导出（ObjectTable / ObjectPageShell / TableConfigControl / ListTools / Board / boardUtils / CardView / QuickAddShell / ObjectQuickAdd）。
- 验证：`verify-item164-cdp.mjs` 扫描 `src/**`（非测试）→ 0 个旧组件 import / JSX 引用；App 无 `onQuickCreate`；`shared/index.ts` 无旧导出；`pnpm check`（tsc + 1857 tests + build）全绿。

---

## 2. 文档 / 规范 / 注释收尾（报告前 5 差距 2/4/5）

| 项 | 落库 | 验证 |
| --- | --- | --- |
| `AGENTS.md` 必读表升 v3.0 | 删 v2.1 / 13px 基准 / 表头 36 / 行高 40 旧描述；指向 design.md **v3.0**（§21–§32 全章 / Linear 调色板 / 6 档字阶 / 行高唯一映射 / 右侧栏统一 / DataView / 移动端）、新增 `architecture-v3.md` 与 `owner-requirements-review.md` 行；补「验收命令（v3.0 冻结口径）」段（`pnpm check` / `run-all --strict` / item162 / item142 / item164，`TEMP=E:\ora-temp`）；表格依赖例外改指 `src/components/dataview/DataViewTable.tsx`（旧 ObjectTable 已删） | `uiItem123` / `uiItem117` / `uiItem122` 断言同步校准并通过 |
| `CHANGELOG.md` 补 v3 摘要 | 顶部新增 `[Unreleased] — v3.0 阶段 8 收尾 + v3 用户可见变更摘要（item 164）`：Linear 风格、14px 六档、右侧栏统一/字段拖拽、DataView 六视图/默认视图/字段恢复/分组/Notion 交互/拖拽/对齐、记录页 4 块、左侧栏、日历、移动端、设置页 + item164 4 项 + Removed 死文件清单 + 验证命令 | 人工核对 |
| 4 处陈旧注释清理 | `src/design/uiKit.ts:131/133`（title/section/reading/dense/meta 档位与字阶注释 → v3.0 §21）、`src/components/MarkdownRenderer.tsx:281`（→ §21.4 h1/h2 16/600 · h3/h4 14/600 · h5/h6 12/600）、`src/components/shared/ObjectCheckbox.tsx:15`（12–13px → 14px）、`src/components/SchemaFieldEditor.tsx:307`（13/1.7 → 14/24）；另更新 `RecordPage.tsx` / `ResultDock.tsx` 旧 HomeDigestPanel 注释 | `uiItem133` / `uiV3Tokens` 通过 |
| `.doc-title` 死 CSS | 已由笔记阅读页消费（见 §1.3），不再是死样式 | `verify-v3-typography` + `verify-item164` |
| `design.md` §27.2 flyout | 两处断言表（§27.2 表 / 验收断言表）改「折叠 rail 展开层右缘 + 4（实测 `220 = 216 + 4`）」 | design.md 内自洽 |
| `design.md` §23.6 hero 豁免 | 约束 ⑥：「待办 hero 三行（状态 / 截止 / 提醒）为固定主控件 `DetailPanelProps`，不参与字段拖拽（Item 164 登记豁免，v3.1 再评估纳入）」 | — |
| `design.md` §24.6.1 / §24.15 | §24.6.1 #1 保持缺省关闭 + 持久化/移动同遵循；§24.15 新增 Item 164 变更记录（6 行：selection / chips 24 / doc-title / 死文件清理 / 规范取值校准 / 文档注释收尾） | — |
| `design.md` §25.6 / §21.4 / §28.8 / §31.4 / §32 #26 | §25.6 让位行补 `<1280` 周视图面板覆盖层（1024 列宽 ≥64）；§21.4 登记 `.doc-title` 消费点；§28.8 补 Item 164 chips 校准行；§31.4 补 Item 164 整改状态；§32 #26 标注 AGENTS/CHANGELOG 已升级 | — |
| Report §4 其余「部分」可小改项 | ① `ContactAvatar xs` 字重 `font-semibold`(600) → **`font-medium`(500)**（对齐 §21 `--fs-11` 500，§22 头像规范无需改）；② 1024×640 周视图 + 400 面板：`index.css` `<1280`（768–1279）周视图面板改 **覆盖层**（`position:absolute; top:0; right:0; bottom:0`，`z-index:5`，`margin-left:0`），`GlobalCalendarView` 根加 `data-calendar-tier={tier}`；实测 1024×640 列宽 **120.6px**（原 63.1）、7 列可见、无横溢、一页不滚动、slot `position:absolute`；③ 待办 hero 豁免已登记；④ tags/subtasks inline 编辑与 `data-field-affix` 双义维持 P2 文档登记，不改实现 | `verify-item164` week 2 断言 + `verify-item142` 43/0 |
| 验收证据 | 本报告 + `docs/design/ui-item164-shots/`（154 张 PNG：item164 自身 8 张 + run-all 98 张 + item142 12 张 + item162 36 张）+ 各 `metrics.json` + `scripts/verify-item164-cdp.mjs` | — |

---

## 3. 删除文件清单与行数统计（Owner 批准删除）

与基线 `24e940e` 对比（`git show HEAD:<path>` 行数）：

| 文件 | 行数 |
| --- | ---: |
| `src/components/shared/ObjectTable.tsx` | 976 |
| `src/features/views/AppFlowyViewControls.tsx` | 849 |
| `src/components/shared/objectTableModel.ts` | 777 |
| `src/components/shared/Board.tsx` | 720 |
| `src/components/shared/ObjectTable.test.ts`（旧单测） | 504 |
| `src/features/views/AppFlowyViewContent.tsx` | 443 |
| `src/features/views/appFlowyViewModel.ts` | 408 |
| `src/components/todo/TodoBoardConfigControl.tsx` | 394 |
| `src/features/todo/todoBoardPrefs.ts` | 360 |
| `src/components/shared/TableConfigControl.tsx` | 338 |
| `src/features/home/HomeDigestPanel.tsx` | 292 |
| `src/components/todo/TodoBoardCard.tsx` | 281 |
| `src/features/views/useAppFlowyViews.ts` | 243 |
| `src/features/home/homeDigestRows.ts` | 202 |
| `src/components/shared/CardView.tsx` | 190 |
| `src/components/shared/ObjectQuickAdd.tsx` | 189 |
| `src/components/shared/FieldConfigDialog.tsx` | 185 |
| `src/features/views/appFlowyViewModel.test.ts`（旧单测） | 184 |
| `src/components/shared/QuickAddShell.tsx` | 160 |
| `src/components/idea/IdeaBoardCard.tsx` | 142 |
| `src/components/shared/ListTools.tsx` | 140 |
| `src/components/task/TaskBoardCard.tsx` | 124 |
| `src/components/todo/TodoQuickAdd.tsx` | 120 |
| `src/features/home/homeDigest.test.ts`（旧单测） | 116 |
| `src/components/shared/ObjectPageShell.tsx` | 89 |
| `src/utils/uiItem95.test.ts`（旧单测） | 74 |
| `src/components/shared/boardUtils.ts` | 68 |
| `src/components/task/TaskBoard.tsx` | 63 |
| `src/components/shared/boardUtils.test.ts`（旧单测） | 57 |
| `src/features/views/index.ts`（桶文件） | 4 |
| **合计 30 个文件（24 生产 + 5 旧单测 + 1 桶）** | **8,692** |

新增小模块：`src/components/shared/statusCell.tsx`（26 行）+ `src/components/shared/objectMeta.ts`（6 行）。净减少 ≈ **8,660 行**。

> 说明：`boardUtils.ts` / `objectTableModel.ts` / `FieldConfigDialog.tsx` 属随 ObjectTable/Board 一并失去业务消费者的死实现（原验收报告 §11.4 清单外，但同属旧表/旧看板内部件），已一并删除并列出。

---

## 4. 测试改动清单（仅删死实现专属断言；业务不变量保留并校准）

- **删除旧实现专属单测（5 个文件）**：`ObjectTable.test.ts`、`boardUtils.test.ts`、`appFlowyViewModel.test.ts`、`homeDigest.test.ts`、`uiItem95.test.ts`。
- **校准（保留业务不变量，改按 DataView/fieldDisplay/RecordPage/ObjectPage 口径）**：`uiItem105`、`uiItem106`、`uiItem115`、`uiItem119`、`uiItem123`、`uiItem84to88`、`uiItem114`、`uiItem133`、`uiItem134`、`uiItem139`、`uiItem143`、`uiItem76`、`uiItem79`、`uiItem82`、`uiMobile`、`uiR10`、`uiR10ComposerSuggestions`、`uiR12HomeBreathing`、`uiR12Table`、`uiR17`、`uiR18`、`uiV3Tokens`、`uiItem107`、`uiItem117`、`uiItem122`、`uiItem142`、`todoCancelUi`、`uiFeedback`、`r13FieldConfigParity`、`uiItem162`。
- **新增单测**：`viewConfig.test.ts` +1（selection 归一 / 缺省关闭）、`dataViewModel.test.ts` +1（sanitize/copy/new 的 selection 语义）。
- **脚本校准**：`verify-v3-align-cdp.mjs`（+4 选择列断言，242→246）、`verify-v3-typography-cdp.mjs`（+1 `.doc-title` 断言，53→54）、`verify-item162-cdp.mjs`（chips 视觉 24 断言）、`verify-item164-cdp.mjs`（新建，17 断言）；`scripts/acceptance/seed.mjs` 预置 `meta.daily_sweep_last_at` 固定种子数据确定性（避免启动自动结算在「当前时刻 > 日程结束 + 6h 宽限」时把 `acc_event_today` 归档为 done → 原 `verify-v3-group` 时间相关 flake；Item 164 期间实测复现并修复，非放宽断言）。

---

## 5. 最终验证结果（本轮实跑）

| 门 | 结果 | 产物 |
| --- | --- | --- |
| `pnpm check`（`tsc --noEmit` + 单测 + `vite build`） | **exit 0**：tsc 0 错；**1857 tests / 1838 pass / 0 fail / 19 skipped**（AI 真实端点不可达按约定 skip）；`vite build` 成功；`server.js 715.2kb` | 本轮实跑 |
| `pnpm build` | 成功（vite build + esbuild server.js） | `dist/` / `server.js` |
| `node scripts/acceptance/run-all.mjs --strict` | **498 / 498 pass，fail 0**（5 脚本 exit=0）：`viewset 81/81`（130s）、`fields 52/52`（240s）、`group 65/65`（143s）、`align 246/246`（247s）、`typography 54/54`（121s） | `docs/design/ui-item164-shots/run-all/summary.json` + 各 `metrics.json` + 98 张截图 |
| `verify-item164-cdp.mjs` | **17 / 17 pass，fail 0**（选择列默认/开启/持久化/关闭 + 移动卡片同遵循；chips 24/热区44/渐隐；`.doc-title` 18/600/24；死文件物理删除 + 0 残余引用 + App/shared 清理；1024×640 周视图覆盖层 + 列宽 120.6≥64；清理后各页可渲染 15 页无 ErrorBoundary） | `docs/design/ui-item164-shots/metrics.json` + 8 张截图 |
| `verify-item162-cdp.mjs` | **316 / 316 pass，fail 0**（3 视口 × 浅/深） | `docs/design/ui-item164-shots/item162/` |
| `verify-item142-cdp.mjs` | **43 passed / 0 failed**（12 截图） | `docs/design/ui-item164-shots/item142/` |
| `verify-v3-typography-cdp.mjs` | **54 / 54 pass**（含笔记阅读页 `.doc-title` 存在性 + computed 18/600/24） | `run-all/typography/` |
| `verify-v3-align-cdp.mjs` | **246 / 246 pass**（含选择列默认关闭 / 开启 / 持久化 / 恢复 4 条新断言，原选择断言先开启再测） | `run-all/align/` |

> 断言总数变化：run-all 493 → **498**（align 242→246、typography 53→54，其余不变），fail=0。

---

## 6. 截图与证据索引（`docs/design/ui-item164-shots/`，共 154 张 PNG）

| 目录 | 内容 | PNG |
| --- | --- | ---: |
| 根目录 | item164 实测 8 张：`sel-default-off.png` / `sel-toggle-on.png` / `sel-mobile-on.png` / `chips-mobile-24.png` / `note-doc-title-18.png` / `pages-overview.png` / `pages-todo-after-cleanup.png` / `week-1024x640-panel.png` + `metrics.json` | 8 |
| `run-all/` | 5 脚本 498/498 截图 + summary/metrics | 98 |
| `item142/` | `verify-item142-cdp.mjs` 43/0 截图 + metrics | 12 |
| `item162/` | `verify-item162-cdp.mjs` 316/0 截图 + metrics | 36 |

---

## 7. 遗留 / 借据（非阻塞）

- **历史脚本**：`verify-item140/141` 等旧 item 脚本已陈旧（item161 §5 已登记）；其中 `verify-item141-cdp.mjs` 在 1024×640 周视图 + 面板断言 `panelVsMainOverlapPx===0` / `colWidth>=60` 仍是旧让位口径，未随 Item 164 覆盖层校准（不属阶段 8 门槛；DataView/排版验收以 `verify-v3-*` 为准）。
- **P2（保留文档登记，不改实现）**：`tags` / `subtasks` inline 编辑只读；`data-field-affix` 双义；`verify-item140` 字段拖拽手势回归借据。
- **规范豁免**：待办 hero 三行（状态/截止/提醒）不参与字段拖拽（§23.6 约束 ⑥ 已登记，v3.1 再评估）。
- **种子确定性**：`scripts/acceptance/seed.mjs` 预置 `daily_sweep_last_at` 以避免启动自动结算按当前时刻改写种子日程状态（仅测试种子，不改运行时代码）。
