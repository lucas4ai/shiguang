# Item 125 · 日历打磨：去右上图例 · 留白与边界 · **面板展开让位收缩** · 窄/矮视口不重叠 · 数字加大

> **二次修订（Owner 3000 预览验收 · 方案 A「让位收缩」定稿）**：Owner 验收反馈「日历面板展开时右侧被遮挡（周六/周日被面板盖住）」，明确选择 **方案 A：面板展开时月历网格让位收缩出 320px（含 12px 间距），7 列全部可见、零遮挡、无横向滚动、不换行**；关闭后网格恢复原宽；选中日期始终可见。本版**移除首版的「叠加 + 最小左移」逻辑**（`gridShift` / `--sg-calendar-main-shift` / `.sg-calendar__main` / 周列平移锚点），其余保留（无右上图例、留白与边界、圆形选中日期 28px、数字档位 18/12/14/16、矮窄视口不重叠、Item 124 点击才展开/关闭路径）。
> 仓库：shiguang，分支 `lucas4ai/calendar-polish`，基线 = **main `ad21edc`**（含 item 123 Linear 配色 / 正文 14px 六档字阶 / 右侧栏统一、item 124 点击展开 + 圆形选中、item 125 首版）——本分支已 ff 到 `ad21edc` 后在其上修订。
> 规范先行：**先更新 `docs/design/design.md` §10.10-C（让位收缩）/ §10.10-B/D/F、§10.9 面板形态、§10.7 日历条目**，再对齐代码；交互口径同步 `docs/object-ui-contract.md` §4.4 / §12.6。
> 范围：`src/features/GlobalCalendarView.tsx`、`src/components/calendar/Calendar.tsx`、`src/components/calendar/calendarAdapter.ts`、`src/features/calendar/CalendarCellGroups.tsx`、`src/index.css`（仅日历专属段 `.sg-calendar*`）、日历回归单测、验收脚本/文档。
> 未触碰：`App.tsx` 导航骨架、全局配色 / 表格 / 右侧栏通用 token（Item 123 的 Linear 调色板与六档字阶由日历语义 token 自动跟随）。零新依赖（ponytail：复用 `CalendarDayPanel` / `CalendarCellGroups` / `sliceSpecGroupsByWidth` 既有聚合切片思路）。
> 验收环境：`pnpm build` → 隔离实例 `PORT=3272 HOST=127.0.0.1 NODE_ENV=production SHIGUANG_DATA_DIR=E:\Project\ORCA\workspace\shiguang\.qa-item125-3272`（不碰 3000 预览与 `~/.shiguang/data`）；种子 `scripts/seed-item104-calendar.mjs`（17 条）+ `scripts/verify-item125-cdp.mjs` 追加的「今天」2 条；验收当天 = **2026-12-31（周四）**。

---

## 0. 规范先行 → 代码对应表

| 规范（先落库 design.md §10.10） | 代码 / 资产（对齐实现） |
| --- | --- |
| A 工具栏移除右上角对象图例排、右侧只留统计计数（12/400 tabular）、类型筛选回退 | 沿用首版（`CalendarLegend` / `buildLegendRanges` / `LEGEND_SPECS` 已删；工具栏右侧仅 `data-calendar-count`） |
| B 留白与边界：月历边界卡（`rounded-xl` + hairline + `bg-surface` + 12px 内边距）、格内 padding 6/4px、格子间距 4px、工具栏↔网格 12px、**网格↔面板 12px** | `Calendar.tsx`（`data-calendar-surface` 卡片）；`index.css`（`.sg-calendar__cell` 6/4px + 阈值）；`GlobalCalendarView.tsx`（root `md:gap-3`）；**槽位展开 `margin-left: var(--sg-space-3)` = 12px**（`PANEL_GAP_PX` 已删） |
| C 面板展开**让位收缩**（方案 A）：双栏舞台 + 槽位 flex 成员 0 ↔ 320px+12px；月历/周视图 `flex-1 min-w-0` 同步收缩；**7 列全可见零遮挡**、无滚动、不换行；关闭恢复原宽；选中日期始终可见；移除叠加/平移 | `GlobalCalendarView.tsx`（`data-calendar-stage` → `flex … gap-2 md:flex-row md:gap-0`；`data-calendar-main` → `flex min-h-0 min-w-0 flex-1 flex-col`；删除 `gridShift`/`stageRef`/`shiftRef`/`ResizeObserver` 位移 effect 与 `--sg-calendar-main-shift` inline style）；`index.css`（`.sg-calendar__panel-slot` flex `0 0 0` / width 0 / margin-left 0 → `[data-open='true']` `flex-basis/width: var(--sg-calendar-day-panel-w)` + `margin-left: var(--sg-space-3)`，180ms `flex-basis/width/margin-left` 过渡 + reduced-motion；删除 `.sg-calendar__main` 平移层）；`WeekGrid.tsx`（删除 `data-calendar-week-col` 锚点） |
| C 窄格自适应（让位后格子变窄，仍不重叠 / 不裁切 / 不换行） | `calendarAdapter.ts`（`sliceSpecGroupsByWidth(groups, budgetPx, iconPx, gapPx)` + `CELL_TYPE_ICON_W(20)/W_COMPACT(16)/GAP(2)/GAP_COMPACT(0)` 常量）；`Calendar.tsx`（`gridRef` + `ResizeObserver` 实测格内容宽 → `cellMetrics{availablePx, iconPx, gapPx}`；`data-calendar-cell-narrow='true'`（`< 72px`）；`renderCellContent` 第 4 参 `ctx`）；`CalendarCellGroups.tsx`（`availablePx/iconPx/gapPx` props → `sliceSpecGroupsByWidth`，单槽位保留 `+`，不足 1 图标不渲染）；`index.css`（窄格：`.sg-calendar__dayoff-slot` 改 `position: static` 文档流成员、隐藏农历、居中栈去横向 padding；`.sg-calendar__dayoff-slot` 绝对定位移入日历专属 CSS 以便窄格层叠覆盖） |
| D 矮/窄视口不重叠（含面板展开态）：三段纵向 flex + `max-height:700/620/520` 阈值 + `max-width:1023` 图标收紧 | 沿用首版（`data-calendar-cell-stack` / `data-calendar-cell-icons` 布局成员；`.sg-calendar__cell` / `.sg-calendar__cell-icons` 阈值；`CalendarCellGroups` `max-lg:` 16px 按钮 / 12px 图标 / 零间距）；**新增面板展开态全格扫描纳入验收** |
| E 数字档位（v2.1）：日期数字 18/600、农历 12/400、星期 12/600、休/班 12/600、计数 12/400、面板标题 16/600、分组 12/600、对象标题 14/500、元数据 12/400 tabular、空态 14/400 | 沿用首版（`--sg-text-display` 18 / `--sg-text-label` 12 / `--sg-text-strong` 16 / `--fs-14` 14；**Item 123 v2.1 已落库，实测值不变**） |
| 验收：`docs/design/ui-item125-acceptance.md` + `docs/design/ui-item125-shots/`（21 张截图 + `metrics.json`）+ `scripts/verify-item125-cdp.mjs` | 实测见 §2；回归 `src/utils/uiItem125.test.ts`（7 条）+ `calendarAdapter.test.ts` 新增 `sliceSpecGroupsByWidth` 用例 |

---

## 1. 改动清单（本修订 = 相对 main `ad21edc` 的差异）

| 文件 | 改动 |
| --- | --- |
| `docs/design/design.md` | ① §10.10 标题 + 权威来源补 Owner 3000 预览验收（方案 A 让位收缩定稿）；**§10.10-C 全节重写**为「面板展开让位收缩（7 列全可见零遮挡）」：舞台双栏、槽位 flex 让位 0↔320+12px、网格收缩实测值（1254×752 → 922×752 / 单元格 175.7 → 128.3 宽 / 行高不变）、7 列零遮挡、选中日期始终可见、关闭恢复、窄格自适应（<72px：角标进流/隐藏农历/去栈 padding/图标按宽收纳）、不变项；② §10.10-B 网格↔面板改槽位 `margin-left: var(--sg-space-3)`；§10.10-D 增「面板展开态同验」；§10.10-F 遗留更新；③ §10.9 面板形态改「月历/周视图同步让位收缩 → 不遮住任何日期列」；④ §10.7 日历模块条目改「左主右辅让位舞台 + Item 125 二次修订」。 |
| `docs/object-ui-contract.md` | §4.4 日历行、§12.6（页面结构 / 右侧面板默认不展开 / 让位收缩 / 窄格 / 一屏）同步为方案 A 口径；去掉叠加 / 不压缩网格 / `--sg-calendar-main-shift` 表述。 |
| `src/features/GlobalCalendarView.tsx` | ① 删除叠加+平移：`PANEL_GAP_PX` / `stageRef` / `shiftRef` / `gridShift` / `stageWidth` / 两个 effect / `CSSProperties` import / inline `--sg-calendar-main-shift` / `.sg-calendar__main`；② 舞台改 `flex min-h-0 min-w-0 flex-1 flex-col gap-2 md:flex-row md:gap-0`（左主右辅），main 改 `flex min-h-0 min-w-0 flex-1 flex-col`（`flex-1 min-w-0` 随槽位展开同步收缩）；槽位仍条件渲染 `{!isMobile && …sg-calendar__panel-slot}`；③ `renderCellContent` 透传 `ctx.availablePx / iconPx / gapPx` 给 `CalendarCellGroups`；④ 头部注释改让位收缩口径。 |
| `src/components/calendar/Calendar.tsx` | ① 新增格宽实测：`NARROW_CELL_CONTENT_PX = 72`、`gridRef`、`cellMetrics{availablePx, iconPx, gapPx}`、`useEffect`（`ResizeObserver` 观察网格，量 `cell.clientWidth - paddingLeft - paddingRight`；`matchMedia('(min-width:1024px)')` 决定图标 20/2 或 16/0）；② 月网格加 `ref={gridRef}` + `data-calendar-cell-narrow`（`availablePx < 72`）；③ `renderCellContent` 类型签名加 `ctx?: { availablePx?, iconPx?, gapPx? }` 并传入；④ 休/班角标槽位 class 改 `sg-calendar__dayoff-slot z-[1] …`（定位进 CSS，窄格可层叠覆盖为 `position: static`）；其余（边界卡 / 三段 flex / 圆形选中 28px / 手机紧凑格 / MobileSheet）不变。 |
| `src/components/calendar/calendarAdapter.ts` | 新增 `CELL_TYPE_ICON_W/COMPACT/W/…` 常量与 `sliceSpecGroupsByWidth(groups, budgetPx, iconPx, gapPx)`：按可用宽度从多到少收紧「k 个图标 + 1 个 `+`」，1 槽位时保留 `+`，`budget < iconPx` 返回空切片；`sliceSpecGroups` / `sliceCompactTypeGroups` 不变。 |
| `src/components/calendar/WeekGrid.tsx` | 删除 `data-calendar-week-col`（平移锚点随叠加方案一并移除）；其余不变。 |
| `src/features/calendar/CalendarCellGroups.tsx` | 新增 props `availablePx? / iconPx? / gapPx?`；有实测宽度时走 `sliceSpecGroupsByWidth`（否则回落 `sliceSpecGroups(groups, MAX_CELL_TYPE_GROUPS)` 保持旧单测/旧调用）；空切片不渲染（无裁切）。 |
| `src/index.css`（仅日历专属段 `.sg-calendar*`） | ① `.sg-calendar__panel-slot` 回到 flex 让位：`display:flex; flex: 0 0 0; width:0; margin-left:0; overflow:hidden; transition: flex-basis/width/margin-left 180ms`；`[data-open='true'] { flex-basis/width: var(--sg-calendar-day-panel-w); margin-left: var(--sg-space-3) }`；② 删除 `.sg-calendar__main` 平移 + reduced-motion 对应项；③ 新增 `.sg-calendar__dayoff-slot { position:absolute; top/right: var(--sg-space-1-5) }` 与窄格规则（`[data-calendar-cell-narrow='true']` → 角标槽位 `position:static; width:100%; margin-bottom:2px`、`.sg-calendar__lunar { display:none }`、`.sg-calendar__cell-stack { padding-left/right: 0 }`）。 |
| `src/components/calendar/calendarAdapter.test.ts` | 新增「Item 125（方案 A）: sliceSpecGroupsByWidth」用例（116px→4+`+`、98px→3+`+`、65px→2+`+`、31px→仅 `+`、10px→空、单类型组→1 图标无 `+`）。 |
| `src/utils/uiItem118.test.ts` / `uiItem124.test.ts` / `uiItem125.test.ts`（校准，不删不变量） | 118-B1 / 124-A1：舞台回到 `md:flex-row md:gap-0`，槽位 CSS 回到 `flex: 0 0 0; width: 0; overflow: hidden` + `[data-open='true'] flex-basis/width 320 + margin-left var(--sg-space-3)` + `transition: flex-basis 180ms`；118-C1 / 125 的 `renderCellContent` 断言更新为 4 参 `(dayKey, _date, _items, ctx)`；125-A 保留图例移除 + 计数 12/400；**125-B1 网格↔面板 12px 改断言槽位 `margin-left: var(--sg-space-3)` + 角标槽位 `.sg-calendar__dayoff-slot`**；**125-C1 重写为让位收缩**（双栏舞台、main `flex-1 min-w-0`、槽位非 absolute、0↔320+12px、过渡）；**125-C2 重写为「移除叠加+最小左移 / 窄格自适应」**（无 `gridShift` / `--sg-calendar-main-shift` / `.sg-calendar__main` / 周锚点；`NARROW_CELL_CONTENT_PX = 72`、`data-calendar-cell-narrow`、CSS 窄格三条规则、ResizeObserver 量宽、`ctx` 透传、`sliceSpecGroupsByWidth`）；125-D1 图标行调用改 4 参；125-F1 去掉周锚点断言。 |
| `scripts/verify-item125-cdp.mjs` | 改为方案 A 实测：metrics 新增 `gridColumns{visibleColumns, cellsVisible, cellsCoveredByPanel, cellsOutOfStage, gridCells}`、`narrowCells`、`mainOffsetPx`（删除 `shiftPx`/`shiftVar`）；流程覆盖每个视口的 **默认 → 点 12-28 让位展开 → 点 12-27 切换 → 关闭恢复原宽**，6 行月 2027-05 于 1440×700 / 1024×640 的**默认 + 展开**，深色默认 + 展开，手机默认 / Sheet / 深色；21 张截图 + `metrics.json`。 |
| `docs/design/ui-item125-acceptance.md` | 本文（二次修订刷新：让位收缩实测 + 7 列可见 + 网格宽度变化数值 + 面板展开态全格扫描）。 |

---

## 2. 逐条实测（均出自 `docs/design/ui-item125-shots/metrics.json`，2026-12-31 实测）

### 2.1 目标 1 — 移除右上角对象图例排（保留）

| 要求 | 实测证据 |
| --- | --- |
| 右上角图例排不存在 | 全部 27 个状态快照 `legendPresent = false`（`[data-calendar-legend]` 无节点）；`pc-1440x900-default.png` 右上角仅「本月 16 项」。 |
| 工具栏只保留标题 + 上下月/周 + 今天 + 月/周切换 + 计数 | `pc1440x900Default.toolbar = {x:112,y:16,w:1280,h:36}`；`count = {rect:{x:1334,y:26,w:58,h:17}, font:{size:"12px", weight:"400", lineHeight:"17px"}}`（12/400 tabular-nums）。 |
| 类型筛选回退 | 面板内按对象类型分组 + 「当日全部」筛选条；格内类型图标点击 → 面板 + 该类型筛选；悬浮预览仍走共享 `Popover`（`CalendarCellGroups`）。 |

### 2.2 目标 2 — 留白与边界（保留，Linear 配色随 Item 123）

| 项 | 实测 |
| --- | --- |
| 页面留白 | 1440×900：工具栏 `x=112, y=16..52`；舞台 `{x:112,y:64,w:1280,h:820}`（底 884，下 16）。沿用 App 页面内边距（§11.1），未改全局 padding token。 |
| 月历边界卡 | `surface = {x:112,y:64,w:1280,h:820}`、`padding: 12px`、`border: 1px`、`radius: 16px`、`bg = rgb(245,246,246)`（浅色 Linear `#f5f6f6`；深色 `rgb(15,16,17)`）。 |
| 格子间距 / 格内边距 | `gridGap = 4px`；`cellPadding = 6px`（1440×900 / 1280×720），`4px`（1440×700 / 1024×640 / 768×800）。角标 `.sg-calendar__dayoff-slot` `top/right: 6px` 与格内 padding 对齐。 |
| 工具栏 ↔ 网格 / 网格 ↔ 面板 | 工具栏底 `52` ↔ 舞台顶 `64` = 12px；面板展开时槽位 `margin-left: var(--sg-space-3)` = **12px**（1440×900 展开：卡片右缘 `1060` ↔ 面板左缘 `1072`）。 |

### 2.3 目标 3 — 面板展开**让位收缩**（方案 A · 7 列全可见零遮挡 · 关闭恢复原宽）

`gridColumns` 断言口径：统计月网格全部日期格——`visibleColumns` = 完整落在舞台内且与面板零重叠的列数；`cellsCoveredByPanel` = 与面板交叠面积 > 0 的格数；`cellsOutOfStage` = 越出舞台的格数。

| 状态 | 槽位 / 面板 | 月网格 `month-grid` | 单元格 | 7 列 / 遮挡 | 被选日期 | 一页 / 横滚 |
| --- | --- | --- | --- | --- | --- | --- |
| 1440×900 默认（无面板） | slot `w=0, static`、panel 无 | `{x:125,y:119,w:1254,h:752}` | 175.7×147.2 | 7 列 / 0 遮挡（35 格全可见） | — | `900=900` / 无 |
| 1440×900 **展开 12-28** | slot `w=320`、panel `{x:1072,y:64,w:320,h:820}`（320px） | **`{x:125,y:119,w:922,h:752}`**（宽 1254 → 922，让出 332px = 320+12；高不变 752） | **128.3×147.2**（宽 −47.4；行高不变） | **7 列 / 0 遮挡**（35 格全可见、`cellsOutOfStage=0`） | cell `{x:125,y:724,w:128,h:147}`，`selectedVsPanelOverlapPx=0` | ✓ / 无 |
| 1440×900 展开态点 12-27（周日列） | 同上 | `{x:125,y:119,w:922,h:752}`（尺寸不变） | 128.3×147.2 | **7 列 / 0 遮挡**（周日列完整可见） | cell `{x:919,y:573,w:128,h:147}` right 1047 ↔ panel 1072（净距 12+），overlap 0 | ✓ / 无 |
| 1440×900 **关闭面板** | slot `w=0`、panel 无、`selectedKey=null` | **`{x:125,y:119,w:1254,h:752}`（恢复原宽）** | 175.7×147.2 | 7 列 / 0 遮挡 | — | ✓ / 无 |
| 1440×900 深色 默认 / 展开 | 同浅色（surface `rgb(15,16,17)`） | 1254×752 → **922×752** | 175.7 → **128.3** ×147.2 | 7 列 / 0 遮挡 | overlap 0 | ✓ / 无 |
| 1440×700 默认 | slot 0 | `{w:1254,h:552}` | 175.7×107.2 | 7 / 0 | — | `700=700` / 无 |
| 1440×700 展开 12-28 / 12-27 | slot 320、panel `{x:1072,y:64,w:320,h:620}` | **`{w:922,h:552}`** | **128.3×107.2** | **7 / 0** | overlap 0 | ✓ / 无 |
| 1440×700 关闭 | slot 0 | `{w:1254,h:552}`（恢复） | 175.7×107.2 | 7 / 0 | — | ✓ / 无 |
| 1280×720 默认 / 关闭 | slot 0 | `{x:109,w:1126,h:572}` | 157.4×111.2 | 7 / 0 | — | `720=720` / 无 |
| 1280×720 展开（12-28 / 12-27） | slot 320、panel `{x:928,y:64,w:320,h:640}` | **`{x:109,w:794,h:572}`**（宽 1126 → 794） | **110×111.2** | **7 / 0**（`narrow=false`，农历可见） | overlap 0 | ✓ / 无 |
| 1024×640 默认 / 关闭 | slot 0 | `{x:109,w:870,h:492}` | 120.8×95.2 | 7 / 0 | — | `640=640` / 无 |
| 1024×640 展开（12-28 / 12-27） | slot 320、panel `{x:672,y:64,w:320,h:560}` | **`{x:109,w:538,h:492}`**（宽 870 → 538） | **73.4×95.2** | **7 / 0**（`narrow=true`：角标进流 + 农历隐藏 35 格 + 图标按宽收纳 2 图标+`+`） | overlap 0 | ✓ / 无 |
| 768×800 默认 / 关闭 | slot 0 | `{x:101,w:630,h:652}` | 86.6×127.2 | 7 / 0 | — | `800=800` / 无 |
| 768×800 展开（12-28 / 12-27） | slot 320、panel `{x:424,y:64,w:320,h:720}` | **`{x:101,w:298,h:652}`**（宽 630 → 298） | **39.1×127.2** | **7 / 0**（`narrow=true`：农历隐藏 35 格、仅 1 图标槽位 → 保留 `+`） | overlap 0 | ✓ / 无 |
| 6 行月 2027-05 · 1440×700 默认 / 展开 | slot 0 → 320、panel `{x:1072,w:320,h:620}` | `{w:1254,h:552}` → **`{w:922,h:552}`** | 175.7×88.7 → **128.3×88.7** | **7 / 0**（42 格全可见） | 12 日 cell right 518，overlap 0 | ✓ / 无 |
| 6 行月 2027-05 · 1024×640 默认 / 展开 | slot 0 → 320、panel `{x:672,w:320,h:560}` | `{w:870,h:492}` → **`{w:538,h:492}`** | 120.8×78.7 → **73.4×78.7** | **7 / 0**（42 格全可见；`narrow=true`，农历隐藏 42 格） | 12 日 cell `{x:264,w:73,h:79}`，overlap 0 | ✓ / 无 |

- 截图：`pc-1440x900-default.png` / `pc-1440x900-panel-open-1228.png` / `pc-1440x900-panel-open-1227.png` / `pc-1440x900-panel-closed.png` / `pc-1440x900-dark-default.png` / `pc-1440x900-dark-panel-open-1228.png` / `pc-1440x700-default.png` / `pc-1440x700-panel-open.png` / `pc-1280x720-default.png` / `pc-1280x720-panel-open.png` / `pc-1024x640-default.png` / `pc-1024x640-panel-open.png` / `pc-768x800-default.png` / `pc-768x800-panel-open.png` / `pc-1440x700-6rows-2027-05.png` / `pc-1440x700-6rows-2027-05-panel-open.png` / `pc-1024x640-6rows-2027-05.png` / `pc-1024x640-6rows-2027-05-panel-open.png`。
- **不换行**：单元格内日期数字（18/600 固定 28px 圆 `shrink-0`）、农历（`truncate` 单行）、图标行（`flex-nowrap` + 按宽度切片）均为单行；宽格（≥1280×720）农历正常显示，窄格按规则隐藏；图标不换行、不裁切（`clippedParts = 0`）。
- **叠加 + 最小左移已移除**：源码无 `gridShift` / `--sg-calendar-main-shift` / `.sg-calendar__main` / `data-calendar-week-col`（`uiItem125.test.ts` 125-C2 锁定）；`mainOffsetPx = 0`（无平移），面板不再覆盖任何日期格。

### 2.4 目标 4 — 窄 / 矮视口不重叠（默认 + 面板展开 + 6 行月全格扫描）

扫描口径：每格内 日期数字 / 农历 / 休班角标 / 各对象类型图标 两两交叠面积 `maxOverlapPx`；每块越出格边 > 0.6px 记 `clippedParts`。

| 视口 / 状态 | 行数 | 格尺寸 | 格内 padding | `maxOverlapPx` | `clippedParts` | 农历隐藏 | 一页不滚动 | 横向溢出 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1440×900 默认 / 展开 / 切换 / 关闭 / 深色 | 5 | 175.7×147.2 / 128.3×147.2 | 6px | **0** | **0** | 0 | ✓ | 无 |
| 1440×700 默认 / 展开 / 关闭 | 5 | 175.7×107.2 / 128.3×107.2 | 4px | **0** | **0** | 0 | ✓ | 无 |
| 1280×720 默认 / 展开 / 关闭 | 5 | 157.4×111.2 / 110×111.2 | 6px | **0** | **0** | 0 | ✓ | 无 |
| 1024×640 默认 / 关闭 | 5 | 120.8×95.2 | 4px | **0** | **0** | 0 | ✓ | 无 |
| 1024×640 展开（12-28 / 12-27） | 5 | 73.4×95.2 | 4px | **0** | **0** | 35（窄格规则） | ✓ | 无 |
| 768×800 默认 / 关闭 | 5 | 86.6×127.2 | 4px | **0** | **0** | 0 | ✓ | 无 |
| 768×800 展开（12-28 / 12-27） | 5 | 39.1×127.2 | 4px | **0** | **0** | 35（窄格规则） | ✓ | 无 |
| 6 行月 2027-05 · 1440×700 默认 / 展开 | 6 | 175.7×88.7 / 128.3×88.7 | 4px | **0** | **0** | 0 | ✓ | 无 |
| 6 行月 2027-05 · 1024×640 默认 / 展开 | 6 | 120.8×78.7 / 73.4×78.7 | 4px | **0** | **0** | 0 / 42（窄格规则） | ✓ | 无 |
| 手机 390×844 默认（紧凑 42 格） | 6 | — | — | **0** | **0** | — | `844=844` | 无 |

- 27 个状态快照全部满足：`maxOverlapPx = 0`、`clippedParts = 0`、`onePage = true`、`noHorizontalOverflow = true`、`visibleColumns = 7`、`cellsCoveredByPanel = 0`、`cellsOutOfStage = 0`、`selectedVsPanelOverlapPx = 0`、`legendPresent = false`。
- 结构根治：格内图标行仍是布局成员（`shrink-0` 20px），中部栈 `flex-1 min-h-0 overflow-hidden` → 不重叠；高度阈值 `max-height:700px` 收紧 padding / `<=620px` 隐藏农历 / `<=520px` 隐藏图标行（本轮视口未触发 620/520，`iconsHidden = 0`）；**新增窄格规则**（实测可用内容宽度 < 72px，仅面板展开的 1024×640≈65px 与 768×800≈31px 触发）：`.sg-calendar__dayoff-slot` 改文档流布局成员（不再绝对定位压日期数字 —— 修掉 6 行月 + 1024×640 + 展开时 2027-05-01..03 的 21px² 角标/数字重叠）、隐藏农历（窄格放不下单行农历）、居中栈去横向 padding（28px 圆形日期数字完整不裁切）；图标行按可用宽度收纳（1024×640 展开：2 图标 + `+` = 64 ≤ 65px；768×800 展开：仅 1 槽位 → 保留 `+`；1440×900 展开：4 图标 + `+` = 108 ≤ 116px）。

### 2.5 目标 5 — 数字档位（Item 123 v2.1 已落库，实测不变）

| 元素 | 实测 computed |
| --- | --- |
| 公历日期数字 | `{size: 18px, weight: 600, lineHeight: 21.6px}`（`--sg-text-display`） |
| 农历 / 节假日名 | `{size: 12px, weight: 400, lineHeight: 16.2px}` |
| 星期表头 | `{size: 12px, weight: 600, lineHeight: 16.8px}` |
| 休 / 班角标 | `{size: 12px, weight: 600, lineHeight: 13.2px}` |
| 工具栏统计计数 | `{size: 12px, weight: 400, lineHeight: 17px}` |
| 面板日期标题 | `{size: 16px, weight: 600, lineHeight: 22.4px}` |
| 面板日期摘要 | `{size: 12px, weight: 400, lineHeight: 17.4px, tabular-nums}` |
| 面板分组标题 | `{size: 12px, weight: 600, lineHeight: 16.8px}` |
| 面板对象标题 | `{size: 14px, weight: 500, lineHeight: 21px}`（2 行截断） |
| 面板元数据 / 空态 | `.sg-calendar__entry-meta` 12/400/1.5 tabular；`.sg-calendar__empty` `var(--fs-14)` / 400 |

### 2.6 深色主题 + 手机（不劣化）

| 项 | 实测 |
| --- | --- |
| 深色 1440×900 默认 / 展开 | `darkToggle = true`；`surface.bg = rgb(15,16,17)`（Linear 深色）、网格 1254×752 → 922×752、单元格 175.7 → 128.3 ×147.2、7 列全可见 / 0 遮挡、`overlapScan 0`、`onePage = true`；`pc-1440x900-dark-default.png` / `pc-1440x900-dark-panel-open-1228.png`。 |
| 手机 390×844 默认 | 42 格紧凑月历 7 列全可见、`legendPresent = false`、全格 overlap 0 / 裁切 0、`onePage = true`（`844=844`）、`noHorizontalOverflow = true`；`mobile-390x844-default.png`。 |
| 手机 点日期 → 当日 Sheet | `{open: true, rows: 8, panelPresent: false, legendPresent: false, onePage: true, noHorizontalOverflow: true}`；`mobile-390x844-day-sheet.png`。 |
| 手机 深色 | `{dark: true, onePage: true, noHorizontalOverflow: true}`；`mobile-390x844-dark-default.png`。 |

---

## 3. 质量门禁

| 门禁 | 结果 |
| --- | --- |
| `pnpm typecheck`（`tsc --noEmit`） | 通过 |
| `pnpm test` | 全绿（含 `uiItem125.test.ts` 7 条、`calendarAdapter.test.ts` 新增 `sliceSpecGroupsByWidth` 用例；`uiItem118/124/113`、`uiR10`、`r13FieldConfigParity` 校准后不删不变量） |
| `pnpm build`（`vite build` + `esbuild server.ts`） | 通过 |
| `pnpm check` | 全绿（commit 前实跑） |

---

## 4. 遗留项 / 说明

1. **768px 宽 + 面板展开**：槽位占 320+12px 后月历卡片仅 324px、列宽 ~39px（7 列全可见的必然代价）；已用窄格规则（角标进流 + 隐藏农历 + 单 `+` 图标槽位 + 去栈 padding）保证零重叠零裁切，读数可点日期在面板查看。若未来要求 768 也保留类型图标/农历，需另定「窄视口面板改覆盖层或 Sheet」的决策。
2. 窄格（可用内容宽度 < 72px，仅 `1024×640 展开`、`768×800 展开` 触发）隐藏农历、图标收纳为 ≤2 个 + `+`（768 仅 `+`）；≥1280×720 坐标与 1440×900 展开时类型图标完整（4 图标 + `+`），农历正常显示。
3. 面板展开时槽位由 flex 让位（`flex-basis/width/margin-left` 180ms 过渡）：每帧网格列宽等比变化（CSS grid 自动重排），无换行/溢出；`prefers-reduced-motion` 关闭过渡与滑入动效。
4. 点非本月尾格日期沿用 Item 124「跨月自动关闭」行为；周档位沿用 Item 118 几何（随让位同样收缩，未新增周视图截图，`openWeekObject` 入口由 `uiItem125.test.ts` 125-F1 锁定）。
5. 首版「叠加 + 被选列遮挡时最小左移」仅保留在 `docs/design/design.md` §10.10 权威来源说明与 git 历史中，代码/测试/脚本已全部改为方案 A。
