# Item 128 验收报告：日历舞台比例协调 + 右侧面板与对象侧栏统一

> 规范权威：`docs/design/design.md` **§10.11（Item 128：舞台比例 + 右栏统一，覆盖 §10.9 / §10.10 被取代的几何与面板取值）**，并同步 §10.8（右侧栏统一）/ §10.9 / §10.10 与 `docs/object-ui-contract.md` §4.4 / §12.6。
> 规范先行：`56ae7e9`（文档先落库）→ 之后才是代码与实测。
> 基线：本地 main `3b1e67e`（含 item 123 v2.1 Linear 配色 / 14px 六档、item 124 点击展开 + 圆形选中、item 125/127 去图例 / 留白 / 让位收缩零遮挡）。
> 浏览器实测：**独立实例 `PORT=3278 HOST=127.0.0.1 NODE_ENV=production SHIGUANG_DATA_DIR=E:\Project\ORCA\workspace\shiguang\.qa-item128-3278`**（不碰 3000 预览与 `~/.shiguang/data`）；种子 `scripts/seed-item104-calendar.mjs`（17 条）+ `scripts/verify-item128-cdp.mjs` 追加的「今天」2 条；验收当天 = **2026-12-31（周四）**；`scripts/verify-item128-cdp.mjs` 输出 **25 张截图 + `metrics.json`**（`docs/design/ui-item128-shots/`），脚本 exit 0。

---

## 1. 结论摘要

| 项 | before（main `3b1e67e` / item 125） | after（item 128 实测） |
| --- | --- | --- |
| 页面容器 | 工具栏 / 边界卡撑满内容区：`x=112 w=1280`（1440×900） | `md:max-w-[1120px] md:mx-auto`：**`x=192..1312 w=1120`，工具栏与边界卡同宽同左右边**（外层 padding 仍 32） |
| 1440×900 卡片高度 | 撑满 820（5 行月） | **高度由内容决定**：5 行 **684**（y=64..748）、6 行 **808**（y=64..872）；矮视口仍按可用高度收缩（660/560 等） |
| 1440×900 网格 / 单元格（5 行，默认） | 1254×752 / **175.7×147.2**（纵横比 1.19，内容仅占 ≈50%） | **1094×616 / 152.8×120**（纵横比 **1.27**；5 行与 6 行**同格高 120**） |
| 1440×900 展开（面板让位） | 网格 922×752、单元格 128.3×147.2、面板 **320×820** | 网格 **682×616**、单元格 **94×120**（可用 80 ≥ 72 → **不触发窄格**，农历仍可见）、面板 **400×684**（与卡等高对齐） |
| 格内图标 | 按钮 20 / 图标 14 / 行高 20（又小又挤） | **按钮 24×24 / 图标 16×16 / 行高 24**；1440 默认可用 139 → 4 图标 + `+`；展开 80 → 2 + `+` |
| 面板宽度 | 固定 320px（独立写死） | **`min(var(--sg-detail-drawer-w), 40vw)`**：默认 **400px**（与对象侧栏共享 `shiguang_detail_panel_width` / 拖拽手柄 / 双击复原 400；<1024 视口 40vw 夹持：768→307） |
| 面板外壳 | `rounded-lg` + `shadow-card` + 自写头/列表样式 | **`rounded-xl` + hairline + `bg-surface` + `--sg-shadow-popover`（与对象抽屉投影逐字节一致）**；复用 `DetailScaffold`（**44px 顶栏** + 左置「✕ 关闭」/「← 返回X」）+ `DetailPanelBody`（padding 16 / gap 24）+ `DetailPanelSection`（12/17/600 大写）+ 条目 14/500 + meta 12/400 tabular + hairline 60% 行分隔 |
| 不变项 | — | 全视口 `overlapPx = 0` / `clippedParts = 0` / `visibleColumns = 7` / `panelOverlapCells = 0` / `onePage = true` / `noHorizontalOverflow = true`；关闭恢复 152.8×120；手机 390×844 紧凑月历 + Sheet 不劣化 |
| 规范 / 回归 / 构建 | — | 规范先行 `56ae7e9`；新增 `src/utils/uiItem128.test.ts`（7 条）+ `scripts/verify-item128-cdp.mjs`；校准 uiItem109/118/124/125/89v3 + calendarAdapter.test（不删不变量）；`pnpm check` 全绿（见 §6） |

---

## 2. 改动清单（相对 main `3b1e67e`）

**规范 / 文档**
- `docs/design/design.md`：**新增 §10.11「日历舞台比例与右栏统一（Item 128）」**（A 舞台比例 · B 右栏外壳统一到 §10.8）；§10.8 日历右栏行重写为「外壳与排版完整并入本节」；§10.9 面板形态 / 关闭方式 / 面板内容行改 400px 同源 + 44px 顶栏 + DetailPanel；§10.10 C 网格让位 / 槽位 / 不变项、F 遗留同步（标明旧值被取代并指向 §10.11）。
- `docs/object-ui-contract.md`：§4.4 日历行、§12.6（标题 → Item 118+124+125+128；页面结构 / 默认不展开 / 关闭方式 / 面板内容与排版 / 底部图标行 / 一屏不滚动）同步。
- `docs/design/ui-item128-acceptance.md`（本文）+ `docs/design/ui-item128-shots/`（25 PNG + `metrics.json`）。

**共享原语（只加可选透传，不改默认行为）**
- `src/components/shared/DetailScaffold.tsx`：新增 `headerAttributes / closeAttributes / scrollAttributes?: Record<string, string | undefined>`（日历右栏挂 `data-calendar-detail-header / data-calendar-detail-close / data-calendar-detail-list`）。
- `src/components/shared/DetailPanel.tsx`：`DetailPanelSection` 新增 `dataAttributes?: Record<string, string | undefined>`（日历分组挂 `data-calendar-detail-group` / `data-calendar-day-type-panel`）。
- 未改 `ObjectDetailDrawer` / `DetailPanelResizer` / `App.tsx` / 全局 token / 表格。

**日历页与面板**
- `src/features/GlobalCalendarView.tsx`：根加 `md:mx-auto md:w-full md:max-w-[1120px]` + 内联 `--sg-calendar-rows`（`monthRows = visibleMonthCells.length / 7`）；挂 `useDetailPanelWidth()`（与对象侧栏共享宽度偏好 / 持久化即时生效）并透传给 `CalendarDayPanel`。
- `src/features/calendar/CalendarDayPanel.tsx`：外壳 `rounded-xl + border-line + bg-surface + shadow-[--sg-shadow-popover]` + `DetailPanelResizeHandle`；一级列表改为 `DetailPresentationProvider value="drawer"` → `DetailScaffold`（44px 顶栏「✕ 关闭」）+ `DetailPanelBody`（标题 `sg-detail-panel__title` + 休/班 badge + `sg-detail-panel__meta` 摘要）+ `DetailPanelSection`（分组标题 12/17/600 大写 + 14px 图标 + 计数，分组间 `divided` hairline）+ `EntryList`（`divide-y divide-line/60`）+ 条目行 `-mx-2 min-h-8 rounded-[4px] hover:bg-surface-muted/60`（图标 16px）+ 空态 14/400 + 类型筛选条（分组头样式 + `sg-detail-btn--ghost`「当日全部」）；二级详情分支不变（同一 `DetailScaffold` + `← 返回X`）。
- `src/features/calendar/CalendarCellGroups.tsx`：桌面类型图标按钮 `h-5 w-5` → **`h-6 w-6`**、图标 `h-3.5 w-3.5` → **`h-4 w-4`**，溢出 `+` 同步（`max-lg:` 16/12 不变）。
- `src/components/calendar/calendarAdapter.ts`：`CELL_TYPE_ICON_W 20 → 24`（`W_COMPACT 16` / `GAP 2` / `GAP_COMPACT 0` 不变）。
- `src/index.css`（仅日历专属段 + 抽屉骨架规则选择器列表）：
  - `.sg-calendar { --sg-calendar-day-panel-w: min(var(--sg-detail-drawer-w), 40vw) }`（旧 320px 删除）；
  - `.sg-calendar__cell-icons { height: 24px }`（旧 20）；
  - 新增 `@media (min-width: 768px)`：`[data-calendar-month-grid] max-height: calc(var(--sg-calendar-rows, 6) * 124px - 4px)`；`[data-calendar-surface], .sg-calendar__panel max-height: calc(var(--sg-calendar-rows, 6) * 124px + 64px)`；
  - `[data-detail-scaffold-header] / [data-detail-scroll] / [data-detail-close]` 规则选择器追加 `[data-calendar-detail-panel]`（与 drawer 同值：44px 顶栏 / padding 0 16 / hairline 底边 / 滚动区上下 0 / 关闭按钮 4·6 12/17/500 ink-secondary）。
- `src/components/calendar/Calendar.tsx`：**未改**（行仍 `repeat(rows, minmax(0,1fr))` + `min-h-0 flex-1`，高度封顶由 CSS `max-height` 完成；窄格实测 / ResizeObserver 逻辑不变）。

**测试 / 脚本**
- 新增 `src/utils/uiItem128.test.ts`（7 条：规范落库 / 舞台限宽 / 内容定高 / 图标层级 / 宽度共享 / 外壳与排版统一 / 不变项）。
- 校准既有断言（**不删不变量**）：`uiItem109.test.ts` 109-B3（旧「固定 320px 不套手柄」→ Item 128 共享宽度模型）、`uiItem118.test.ts` 118-B2 / D1 / E1、`uiItem124.test.ts` 124-B1（关闭按钮改 DetailScaffold 顶栏）、`uiItem125.test.ts` B1 / C1 / D1、`uiItem89v3.test.ts` 89v3-B（44px 顶栏选择器列表）、`calendarAdapter.test.ts`（`sliceSpecGroupsByWidth` 按 24px 图标重算预算）。
- 新增 `scripts/verify-item128-cdp.mjs`（复用 item 125 全格扫描 / 7 列可见 / 一页断言，追加容器 / 图标 / 面板外壳 / 对象侧栏对照 / 手柄调宽实测）。

---

## 3. 逐条实测（均出自 `docs/design/ui-item128-shots/metrics.json`）

### 3.1 目标 1 — 主界面日历比例协调

| 视口 / 状态 | 容器 | 卡片 | 网格 | 单元格 | 纵横比 | 面板 | 7 列可见 | overlapPx / clipped | onePage / 无横向滚动 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1440×900 默认（5 行） | x=192 w=1120 | **1120×684**（y64..748） | 1094×616 | **152.8×120** | 1.27 | — | 7 | 0 / 0 | true / true |
| 1440×900 展开（12-28） | 1120 | **708×684** | 682×616 | **94×120** | 0.78 | **400×684**（与卡上下边 diff 0） | 7 | 0 / 0 | true / true |
| 1440×900 关闭 | 1120 | 1120×684 | 1094×616 | 152.8×120 | 1.27 | —（面板卸载） | 7 | 0 / 0 | true / true |
| 1440×700 默认 / 展开 | 1120 | 1120×620 / 708×620 | 1094×552 / 682×552 | 152.8×107.2 / 94×107.2 | — | 400×620 | 7 | 0 / 0 | true / true |
| 1280×720 默认 / 展开 | x=112 w=1120 | 1120×640 / 708×640 | 1094×572 / 682×572 | 152.8×111.2 / 94×111.2 | — | 400×640 | 7 | 0 / 0 | true / true |
| 1024×640 默认 / 展开 | x=96 w=896 | 896×560 / 484×560 | 870×492 / 458×492 | 120.8×95.2 / 62×95.2（窄格） | — | 400×560 | 7 | 0 / 0 | true / true |
| 768×800 默认 / 展开 | x=88 w=656 | 656×684 / 337×684 | 630×616 / 311×616 | 86.6×120 / 41×120（窄格） | — | **307×684**（40vw 夹持） | 7 | 0 / 0 | true / true |
| 6 行月 2027-05 @1440×900 默认 / 展开 | 1120 | **1120×808** / 708×808 | **1094×740** / 682×740 | **152.8×120 / 94×120**（与 5 行同高） | 1.27 | 400×808 | 7 | 0 / 0 | true / true |
| 6 行月 @1440×700 默认 / 展开 | 1120 | 1120×620 / 708×620 | 1094×552 / 682×552 | 152.8×88.7 / 94×88.7 | — | 400×620 | 7 | 0 / 0 | true / true |
| 6 行月 @1024×640 默认 / 展开 | 896 | 896×560 / 484×560 | 870×492 / 458×492 | 120.8×78.7 / 62×78.7（窄格） | — | 400×560 | 7 | 0 / 0 | true / true |

补充实测：

| 项 | 实测 |
| --- | --- |
| 容器 / 参数 | `container.maxWidth = "1120px"`、`container.rowsVar = "5"`（6 行月 `"6"`）；1440×700/1280×720/1024×640/768×800 卡高 = `min(可用, rows*124+64)`：620 / 640 / 560 / 684 ✔ |
| 工具栏与卡对齐 | 1440×900：`toolbar {x:192,w:1120,right:1312}`、`surface {x:192,w:1120,right:1312}`（同一容器内，左右边一致） |
| 格内层级 | 1440×900：`daynumFont 18px/600/21.6`、`lunarFont 12px/400/16.2`（不变）；`iconMetrics = { button 24×24, svg 16×16, rowHeight 24, visibleIcons 4, overflow true }`；展开 `visibleIcons 2 + overflow`；1024 展开 `1 + overflow`；768 展开仅 `+`（可用 31px，同 item 125 不劣化） |
| 展开态不触发窄格 | 1440×900 展开：`narrowCells = false`、`lunarHidden = 0`（可用内容宽 80 ≥ 72） |
| 不变项 | 全域 `legendPresent = false`；`panelPresentWhenClosed = false`；`mainScroll {scrollH,clientH,overflowY:'hidden'}` 逐视口 `scrollH === clientH`；手机 390×844 `onePage = true`、`noHorizontalOverflow = true`、`compactCells = 42`、面板不渲染（`panelPresent = false`）、Sheet 行 8 条 |

### 3.2 目标 2 — 日历右栏与对象侧栏统一（`panelShell1228` vs `objectSidebarShell`，同 1440×900 视口）

| 项 | 对象详情侧栏（实测） | 日历右栏（实测） | 结论 |
| --- | --- | --- | --- |
| 宽度 | **400×900**（x=1040..1440，贴右浮动抽屉） | **400×684**（x=912..1312，舞台内让位槽位） | 同宽 400（同一 `--sg-detail-drawer-w`）；<1024 视口日历按 40vw 夹持 |
| 宽度偏好 / 手柄 | `DetailPanelResizeHandle` 8px（x=1041..1049）+ `useDetailPanelWidth` | `DetailPanelResizeHandle` 8px（x=913..921）+ 同一 `useDetailPanelWidth` | 共享 localStorage `shiguang_detail_panel_width`：实测 `resizeA11y = { before:400, after:408（键盘 ← 步长 8）, stored:"408", reset:400（双击复原）, resetStored:"400" }` |
| 投影 | `rgba(0,0,0,.14) 0 12px 32px, rgba(0,0,0,.06) 0 1px 3px`（`--sg-shadow-popover`） | **同一字符串** | ✔ 浮层规范同源（旧 `--sg-shadow-card` 已移除） |
| 描边 / 底色 | `border-left 1px rgb(230,230,232)` + `bg-surface rgb(245,246,246)` | `border 1px rgb(230,230,232)` + `bg-surface rgb(245,246,246)` + 圆角 16 | ✔ 同 hairline / surface（面板为舞台内卡 → 四边 hairline + `rounded-xl` 与月历卡同半径） |
| 顶栏 | `min-height 44 / padding-left 16 / border-bottom 1px`（h=44，y=0..44） | **44**（y=65..109）、`padding-left 16`、`border-bottom 1px` | ✔ 同一 CSS 规则（选择器列表共用） |
| 关闭按钮 | 左置「✕ 关闭」12/17/500 `rgb(75,78,87)`，`x=1057`（面板左 +17）、h=30 | 左置「✕ 关闭」**12/17/500 同色**，`x=929`（面板左 +17）、h=30，`data-detail-close` + `data-calendar-detail-close` | ✔ 位置 / 字阶 / 配色一致（旧右置 28px 图标按钮已移除） |
| 正文内边距 / 分组间距 | `padding 16` | **`padding 16` / `row-gap 24`**、滚动容器 `padding-top/bottom 0` | ✔ 同 `--sg-detail-panel-pad` / `--sg-detail-panel-gap` |
| 标题 | `16px/600/24px rgb(14,14,16)` | `sg-detail-panel__title` **16/600/24** 同色（`12 月 28 日 · 周一` + 休/班 badge） | ✔ 同档（旧面板头部 16/1.4 已并入 detail token） |
| 摘要 / meta | 12/17 muted | `sg-detail-panel__meta` **12/400/17 `rgb(99,102,111)`**（农历冬月二十） | ✔ |
| 分组标题 | 12/17/600 大写 `ink-muted` + 14px 图标 + 计数 | `DetailPanelSection` **12/600/17 uppercase `rgb(99,102,111)` letter-spacing .24px** + 14px 图标 + 计数（6 组） | ✔ 同原语（旧 `.sg-calendar__group-title` 自写样式不再用于结构） |
| 条目行 | `.sg-detail-prop` min-h 32 / 圆角 4 / hairline 60% / hover surface-muted 62% | `sg-calendar__entry-row` **min-h 32 / 圆角 4 / hairline 60%（`divide-line/60`）/ hover surface-muted 60%**，`-mx-2` 与字段行同出血 | ✔ |
| 条目字阶 | 值 14/24/400 | 标题 **14/500/21**（2 行截断）+ meta **12/400/18 tabular-nums** | ✔ 沿用 item 125 档位并随 detail 行距 |
| 空态 | — | `sg-calendar__empty` 14/400 `ink-muted` 居中（12-27 空态截图） | ✔ 同档 |
| 类型筛选条 | — | `DetailPanelSection`（分组头样式）+ `sg-detail-btn sg-detail-btn--ghost`「当日全部」 | ✔ 走 detail 按钮原语 |
| 二级详情 | `DetailScaffold`（← 返回 / 关闭） | 同一 `DetailScaffold`（`drawerBackLabel="返回X"`）+ App 注入 `renderObjectDetail` | ✔ 两级顶栏高度 / 按钮语汇 / 字阶一致 |

### 3.3 目标 3 — 规范先行

- `56ae7e9` 先落库：`design.md` §10.11（A 舞台比例 / B 右栏统一）+ §10.8/§10.9/§10.10 指向 + `object-ui-contract.md` §4.4 / §12.6。
- 实测回写：§10.11 的数值全部与 `metrics.json` 对齐（容器 x=192..1312、网格 1094×616 / 1094×740、单元格 152.8×120、展开 682×616 / 94×120、可用内容宽 139 / 80 / 52 / 31、768 面板 307 / 列 41、6 行 @1440×700 88.7）。

---

## 4. 截图清单（`docs/design/ui-item128-shots/`，25 张）

| 文件 | 内容 |
| --- | --- |
| `pc-1440x900-default.png` | 1440×900 默认：1120 居中舞台、卡 1120×684、单元格 152.8×120、图标 24/16 |
| `pc-1440x900-panel-open-1228.png` | 展开 12-28：让位至 400px 面板（44px 顶栏「✕ 关闭」+ 标题 16/600 + 分组 Section），网格 682×616、单元格 94×120、7 列零遮挡 |
| `pc-1440x900-panel-open-1227.png` | 切换 12-27 空态（14/400 居中） |
| `pc-1440x900-panel-closed.png` | 关闭按钮关闭 → 槽位 0、网格恢复 152.8×120、选中态清除 |
| `pc-1440x900-dark-default.png` / `pc-1440x900-dark-panel-open-1228.png` | 深色默认 / 展开（Linear token 随主题） |
| `pc-1440x900-week.png` | 周视图（舞台限宽 1120 下仍一页不滚动、无横向溢出；展开面板 400 让位） |
| `pc-1440x900-object-sidebar.png` | **对象详情侧栏对照**（待办抽屉 400×900、44px 顶栏、同 hairline / 投影 / 标题 16/600） |
| `pc-1440x700-default.png` / `-panel-open.png` | 矮视口（卡 620、6 行月同验 88.7） |
| `pc-1280x720-default.png` / `-panel-open.png` | 1280×720 |
| `pc-1024x640-default.png` / `-panel-open.png` | 1024×640（展开窄格：农历隐藏、角标进流、1 图标 + `+`） |
| `pc-768x800-default.png` / `-panel-open.png` | 768×800（卡 684；展开面板 40vw = 307、列 41、仅 `+`） |
| `pc-1440x900-6rows-2027-05[-panel-open].png` | 6 行月（卡 808、单元格 152.8×120 / 94×120，与 5 行同高） |
| `pc-1440x700-6rows-2027-05[-panel-open].png` | 6 行月矮视口（88.7） |
| `pc-1024x640-6rows-2027-05[-panel-open].png` | 6 行月窄视口（78.7，展开窄格） |
| `mobile-390x844-default.png` / `mobile-390x844-day-sheet.png` / `mobile-390x844-dark-default.png` | 手机 390×844（紧凑月历 + Sheet，不劣化） |
| `metrics.json` | 上述全部实测（含 `overlapScan` / `gridColumns` / `container` / `iconMetrics` / `panelShell*` / `resizeA11y` / `objectSidebarShell` / `mobile*`） |

---

## 5. 验收要点对照（Owner 反馈 → 实测）

| Owner 反馈 / 目标 | 实测结论 |
| --- | --- |
| 「主界面日历大小不协调」 | 舞台 1280 → **1120 居中**；卡不再拉满视口（5 行 684 / 6 行 808）；单元格 175.7×147.2 → **152.8×120**（纵横比 1.19 → 1.27，内容占比 50% → 65%）；5/6 行同格高；展开态 94×120 不触发窄格 |
| 「格子巨大、内容很小、页面单调」 | 日期圆 28/18·600 为锚点不变；图标按钮 20→**24**、图标 14→**16**、行高 20→**24**；默认 4 图标 + `+` 全容下（可用 139px）；卡片与工具栏左右对齐（x=192..1312 同边） |
| 「右侧栏跟其他右侧栏也不一样」 | 宽度 320 → **400 与对象侧栏共享**（`--sg-detail-drawer-w` + 同一手柄 / 持久化 / 双击复原）；外壳 `rounded-xl + hairline + surface + --sg-shadow-popover`（投影与对象抽屉字符串一致）；顶栏 **44px 左置「✕ 关闭」**；正文 padding 16 / gap 24；标题 16/24/600；分组标题 12/17/600 大写；条目 14/500 + meta 12/400 tabular；hairline 60% 行分隔 |
| 「面板展开让位收缩用新宽度、仍 7 列零遮挡」 | 1440×900 展开：槽位 400 + 12px 间距、网格 682×616、`visibleColumns = 7`、`cellsCoveredByPanel = 0`、`maxOverlapPx = 0`、`clippedParts = 0`；关闭恢复 152.8×120 |
| 既有验收项不破坏 | 图例仍无；圆形选中 28px 实心 accent；点击展开 / 关闭按钮 / 空白 / Esc；跨月关闭；矮视口不重叠；onePage；无横向滚动；手机 Sheet / 紧凑月历不劣化（均见 metrics） |

---

## 6. 回归 / 构建 / 提交

- `pnpm typecheck`：通过。
- `pnpm test`：**1658 项 / 1639 pass · 0 fail**（19 skip：AI 端点不可达自动 skip）；新增 `src/utils/uiItem128.test.ts`（7 条全绿）。
- `pnpm build`：`vite build` + `esbuild server` 通过。
- 验收脚本：`node scripts/verify-item128-cdp.mjs --base-url http://127.0.0.1:3278 --out docs/design/ui-item128-shots`（exit 0）。
- commit：规范先行 `56ae7e9`；代码 + 测试 + 验收文档/截图见 git log（item 128 提交，未 push）。

---

## 7. 遗留 / 边界

- 1440×900 面板展开（400px）时单元格 94×120（纵向 0.78 比例）——7 列全可见 + 面板与对象侧栏同宽 400 的必然取舍；可用内容宽 80 ≥ 72，农历仍可见，图标 2 + `+` 不换行不裁切。用户把面板拖到 640px 上限时网格会进入窄格（农历隐藏、角标进流、仅 `+`），仍零重叠零裁切。
- <1024 视口（768×800）面板按 `40vw` 夹持（307px，列 41px，同 item 125 不劣化）；若后续要求平板也固定 400，需要另立「窄视口面板形态」规范。
- 日历面板仍为舞台内让位卡（`rounded-xl`），非对象抽屉那种贴视口右缘的通栏抽屉——这是 item 124/125「让位收缩 7 列全可见」方案的既定形态；本轮只统一宽度 / 外壳 token / 顶栏 / 排版语言。
- 周档位（周视图）时间轴几何未改（沿用 item 118），仅随舞台限宽 1120 与面板 400 让位收缩；尚未单独截图，留给下一次周视图打磨。
