# Item 125 · 日历打磨：去右上图例 · 留白与边界 · 面板叠加不压缩网格 · 窄/矮视口不重叠 · 数字加大

> 仓库：shiguang，分支 `lucas4ai/calendar-polish`，基线 = 本地 `main` `04938bf`（含 item 122 design.md v2.0 / item 124 日历面板点击展开 + 圆形选中）。
> Owner 反馈：「右上角显示所有对象没有必要」「日历界面太满，多调整留出边界」「点击日期右侧栏展开后日历往左移动、大小保持不展开大小」「数字字体稍大」「高度调小日期上对象图标跟文字会重叠」。
> 规范先行：**先落库 `docs/design/design.md` §10.10（A–F 六节），再对齐代码**；交互口径同步到 `docs/object-ui-contract.md` §4.4 / §12.4 / §12.6。
> 字阶：按 **Item 123 design.md v2.1** 登记（正文档 14px；内容档 12/14/16/18/20 + tag 例外 11）。合入时 v2.1 的全局 `--text-*` 尚未在 `main`（123 在 `lucas4ai/linear-theme-table` 进行中），日历专属段用 `--sg-text-display`(18) / `--sg-text-label`(12) / `--fs-14`+`--sg-text-strong`(16) 引用——**123 落库后取值不变**、无需再改日历（已在 §10.10 登记）。
> 范围：`src/features/GlobalCalendarView.tsx`、`src/components/calendar/Calendar.tsx`、`src/components/calendar/WeekGrid.tsx`、`src/features/calendar/CalendarCellGroups.tsx`、`src/index.css`（仅日历专属段 `.sg-calendar*`）、日历回归单测（校准 + 新增）、验收脚本/文档。
> 未触碰：`App.tsx` 导航骨架、全局配色 / 表格 / 右侧栏通用 token（Item 123 的 `--sg-*` 与 `DetailPanel` 间距自动跟随；日历只用语义 token）。零新依赖（ponytail：复用 `CalendarDayPanel` / `CalendarCellGroups` / 既有 `.sg-calendar__*` 类）。
> 验收环境：`pnpm build` → 隔离实例 `PORT=3272 HOST=127.0.0.1 NODE_ENV=production SHIGUANG_DATA_DIR=E:\Project\ORCA\workspace\shiguang\.qa-item125-3272`（不碰 3000 预览与 `~/.shiguang/data`）；种子 `scripts/seed-item104-calendar.mjs`（17 条）+ `scripts/verify-item125-cdp.mjs` 追加的「今天」2 条。

---

## 0. 规范先行 → 代码对应表

| 规范（先落库 design.md §10.10） | 代码 / 资产（对齐实现） |
| --- | --- |
| A 工具栏移除右上角对象图例排、右侧只留统计计数（12/400 tabular）、类型筛选回退 | `GlobalCalendarView.tsx`（删除 `CalendarLegend` / `CalendarLegendItem` / `buildLegendRanges` / `LEGEND_SPECS` / `LegendEntry` / `LegendSpecRange` / `legendRanges` / `rangeLabel` / `navigateLegend` / `monthDayInRange`；工具栏右侧 `data-calendar-count` 改 `text-label`）；面板内分组筛选不变 |
| B 留白与边界：月历边界卡（`rounded-xl` + hairline + `bg-surface` + 12px 内边距）、格内 padding 6/4px、格子间距 4px、工具栏↔网格 12px、网格↔面板 12px | `Calendar.tsx`（`data-calendar-surface` 包裹星期表头 + 网格，`md:` 前缀只桌面生效；`sg-calendar__cell` 圆角内边距格；角标 `right-1.5 top-1.5`）；`index.css`（`.sg-calendar__cell` 6/4px + 媒体阈值）；`GlobalCalendarView.tsx`（root `md:gap-3`、`PANEL_GAP_PX = 12`） |
| C 面板展开不压缩网格：槽位绝对定位叠加（right:0，宽 0↔320）、舞台 relative + overflow-hidden、被选列遮挡时最小左移（上限 320+12）、关闭回原位 | `GlobalCalendarView.tsx`（`stageRef` + `ResizeObserver` + `gridShift`/`shiftRef` effect：锚点 `[data-calendar-cell]` / `[data-calendar-week-col]`；`--sg-calendar-main-shift`）；`WeekGrid.tsx`（`data-calendar-week-col`）；`index.css`（`.sg-calendar__panel-slot` absolute + width 过渡、`.sg-calendar__main` translateX + 180ms + reduced-motion） |
| D 矮/窄视口不重叠：格内三段纵向 flex（中部 `flex-1 min-h-0` 栈 + 底部 `shrink-0` 图标行，非绝对定位）、`max-height:700/620/520` 分档、`max-width:1023` 格内边距/图标收紧 | `Calendar.tsx`（`data-calendar-cell-stack` / `data-calendar-cell-icons`；删除 `absolute inset-x-0 bottom-1.5`）；`index.css`（`.sg-calendar__cell-icons` 20px + 三档媒体查询）；`CalendarCellGroups.tsx`（`max-lg:h-4 max-lg:w-4` / 图标 `max-lg:h-3 max-lg:w-3` / `max-lg:gap-0`） |
| E 数字档位（v2.1）：日期数字 18/600、农历 12/400、星期 12/600、休/班 12/600、计数 12/400、面板标题 16/600、分组 12/600、对象标题 14/500、元数据 12/400 tabular、空态 14/400 | `index.css`（`.sg-calendar__daynum` → `var(--sg-text-display)`；`.sg-calendar__lunar` / `.sg-calendar__dayoff` → `var(--sg-text-label)`；`.sg-calendar__entry-title` / `.sg-calendar__empty` → `var(--fs-14)`；`.sg-calendar__lunar { display:block }`）；`GlobalCalendarView.tsx`（计数 `text-label`） |
| 验收：`docs/design/ui-item125-acceptance.md` + `docs/design/ui-item125-shots/`（20 张截图 + `metrics.json`）+ `scripts/verify-item125-cdp.mjs` | 实测见 §2；回归 `src/utils/uiItem125.test.ts`（7 条） |
| `object-ui-contract.md` §4.4 / §12.4 / §12.6 + 浮层铁律条目 | 同步 Item 125 口径（图例已移除；面板叠加不压缩网格；格内布局与数字档位） |

---

## 1. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/features/GlobalCalendarView.tsx` | ① **删除右上角图例整条链路**：`CalendarLegend` / `CalendarLegendItem` / `buildLegendRanges` / `LEGEND_SPECS` / `LegendEntry` / `LegendSpecRange` / `legendRanges` / `rangeLabel` / `navigateLegend` / `monthDayInRange`，工具栏右侧只剩 `data-calendar-count`（`text-label` = 12/400 tabular）；② 舞台改单栏 `relative overflow-hidden`（`md:gap-0`，移除 `md:flex-row` 与 `md:gap-0` 双栏挤压）；`data-calendar-main` 加 `.sg-calendar__main` + `--sg-calendar-main-shift` inline style；③ 新增 `gridShift` 逻辑（`stageRef` + `ResizeObserver` 测舞台宽；锚点 `[data-calendar-cell=key]` / `[data-calendar-week-col=key]`；`overlayW = panelW + 12`，`next = clamp(anchorRight - (stageW - overlayW), 0, overlayW)`；关闭/无选中/改选左侧 → 0）；④ 根容器 `gap-2 md:gap-3`；⑤ 农历 class 去掉 `block`（改由 `.sg-calendar__lunar { display:block }` 接管，矮视口阈值可隐藏）；⑥ 头部注释补 Item 125。 |
| `src/components/calendar/Calendar.tsx` | ① 星期表头 + 月/紧凑网格收进 `data-calendar-surface` 边界卡：`flex min-h-0 flex-1 flex-col gap-2 md:gap-1.5 md:overflow-hidden md:rounded-xl md:border md:border-line md:bg-surface md:p-3`（手机无卡）；② 桌面格：`rounded-md` → `rounded-lg` + `sg-calendar__cell`（格内 padding 走 CSS）；角标槽位 `right-1.5 top-1.5`；中部居中栈加 `data-calendar-cell-stack` + `flex min-h-0 ... flex-1 overflow-hidden`；③ 底部图标槽位由 **绝对定位** `absolute inset-x-0 bottom-1.5` 改为**布局成员** `data-calendar-cell-icons` + `sg-calendar__cell-icons ... w-full shrink-0`（无对象仍占位 → 全行日期对齐）；④ 热区按钮 `rounded-lg` 跟随格圆角；其余结构（圆形选中 28px / focus 环 / aria-pressed / 手机紧凑格 / MobileSheet）不变。 |
| `src/components/calendar/WeekGrid.tsx` | 日列表头加 `data-calendar-week-col={col.dayKey}`（周档位面板叠加时的位移锚点）；其余不变。 |
| `src/features/calendar/CalendarCellGroups.tsx` | 桌面类型图标按钮 / 溢出 `+` 按钮加 `max-lg:h-4 max-lg:w-4`、图标 `max-lg:h-3 max-lg:w-3`、容器 `max-lg:gap-0`（768px 宽格内 4 图标 + `+` 仍完整不被裁）；`Popover` 悬浮预览与点击筛选不变。 |
| `src/index.css`（仅日历专属段 `.sg-calendar*`） | ① 字阶：`.sg-calendar__daynum` → `var(--sg-text-display)`（18）、`.sg-calendar__lunar` → `var(--sg-text-label)`（12）+ `display:block`、`.sg-calendar__dayoff` → `var(--sg-text-label)`（12）、`.sg-calendar__entry-title` → `var(--fs-14)`、`.sg-calendar__empty` → `var(--fs-14)`；② `.sg-calendar__cell { padding: var(--sg-space-1-5) }` + `@media (max-width:1023px)` / `@media (max-height:700px)` → `var(--sg-space-1)`；`.sg-calendar__cell-icons { height: 20px }`；`@media (max-height:620px)` 隐藏 `.sg-calendar__lunar`；`@media (max-height:520px)` 隐藏 `.sg-calendar__cell-icons`；③ `.sg-calendar__panel-slot` 由 flex 槽位改为**绝对定位叠加**（`position:absolute; top/right/bottom:0; z-index:20; width:0` ↔ `[data-open='true'] { width: 320px }`，`transition: width 180ms ease`）；④ 新增 `.sg-calendar__main { transform: translateX(calc(-1 * var(--sg-calendar-main-shift, 0px))); transition: transform 180ms ease }` + reduced-motion。未改写任何全局 token（`--sg-calendar-day-panel-w: 320px` 不变）。 |
| `src/features/GlobalCalendarView.legend.test.ts` → `GlobalCalendarView.range.test.ts` | 图例聚合测试随功能移除；保留 `monthRangeKeys` / `weekRangeKeys` 与「每 spec 一个专属 icon」不变量（改为 3 条）。 |
| `src/utils/uiItem118.test.ts` / `uiItem124.test.ts` / `uiItem113.test.ts` / `uiR10.test.ts` / `r13FieldConfigParity.test.ts`（校准，不删不变量） | 118：舞台单栏断言替换 `md:flex-row`、底部图标行改布局成员断言、字阶改 Item 125 值、根容器 gap；124：槽位 absolute/width 过渡、舞台单栏、周视图锚点、格 `rounded-lg`、热区 `rounded-lg`；113：`data-calendar-main` 正则放宽（新增 style 行）；R10：日志 portal 铁律对象由已删的 `GlobalCalendarView` 图例改为 `CalendarCellGroups` 格内预览弹层；R13：图例聚合断言改为「图例已移除，字段可见性仍作用于格子/面板」。 |
| `src/utils/uiItem125.test.ts`（新） | 7 条回归：A 图例移除/计数 12、工具栏保留项与筛选回退；B 边界卡/格内 padding/间距/角标对齐；C1 槽位绝对定位叠加 + 无 `md:flex-row`；C2 `--sg-calendar-main-shift` 公式/clamp/回原位/周锚点；D 三段 flex + 非绝对定位 + 三档阈值 + 窄视口收紧；E 全部字阶（含无 11/13/15 字面量）；F 一页/移动端/周视图不劣化。 |
| `scripts/verify-item125-cdp.mjs`（新） | 无依赖 CDP 实测：PC 1440×900（默认 / 展开 12-28 / 展开周日列移位 / 关闭 / 深色默认 / 深色展开）、1440×700、1280×720、1024×640（含周日列移位）、768×800（各默认 + 展开）、6 行月（2027-05 于 1440×700 / 1024×640）、手机 390×844（默认 / Sheet / 深色）；全格重叠/裁切扫描 → `metrics.json` + 20 张截图。 |
| `docs/design/design.md` | 新增 **§10.10 日历打磨（Item 125）** A–F 六节（图例移除 / 留白边界数值 / 叠加+位移公式 / 矮窄视口阈值 / 字阶表 / 不变与遗留）；§10.7 日历模块条目更新。 |
| `docs/object-ui-contract.md` | §4.4 日历行、§12.4（图例已移除）、§12.6 全文校准为 Item 118 + 124 + 125 口径；浮层铁律 / 弹层基座条目把「日历图例」改为「日历格子类型预览弹层（`CalendarCellGroups`）」。 |

---

## 2. 逐条实测（均出自 `docs/design/ui-item125-shots/metrics.json`）

### 2.1 目标 1 — 移除右上角对象图例排

| 要求 | 实测证据 |
| --- | --- |
| 右上角图例排（全部对象类型图标常驻行）不存在 | 全部视口 `legendPresent = false`（`[data-calendar-legend]` 无节点）；`pc-1440x900-default.png` 右上角只剩「本月 16 项」。 |
| 工具栏只保留：年月标题 + 上下月/周 + 今天 + 月/周切换 + 统计计数 | `pc-1440x900Default.toolbar = {x:112,y:16,w:1280,h:36}`；`count.text = "本月 16 项"`、`count.font = {size:"12px", weight:"400", lineHeight:"17px"}`（12/400 tabular-nums，`text-label`）；标题/导航/今天/档位均在（`uiItem125.test.ts` 125-A1 锁定）。 |
| 需要类型筛选走面板内 / 其它入口 | 面板内仍按对象类型分组（`groupEntriesBySpec` + `CELL_SPEC_ORDER`）+ 类型筛选条「当日全部」（`data-calendar-day-type-clear`）；点格子内对象类型图标 → 面板弹出并按该类型筛选（`CalendarCellGroups` 的 `Popover` 悬浮预览保留）；周视图事件块 → 面板二级详情。 |

### 2.2 目标 2 — 日历留白与边界（实测数值）

| 项 | 实测 computed / rect |
| --- | --- |
| 页面留白 | 1440×900：工具栏 `x=112`（左 32 + 侧栏 80）→ `y=16..52`（上 16）；舞台 `{x:112,y:64,w:1280,h:820}` → 底 `884`（下 16）。沿用 App 页面内边距（§11.1），未改全局 padding token。 |
| 月历边界卡 | `surface = {x:112,y:64,w:1280,h:820}`、`padding = 12px`、`border = 1px`（`border-line` hairline）、`radius = 16px`、`bg = rgb(255,255,255)`（浅色；深色 `rgb(25,25,25)`）。`pc-1440x900-default.png` 可见 hairline 卡边界。 |
| 格子间距 | `gridGap = 4px`（`gap-1`，与星期表头列对齐；表头↔网格 6px）。 |
| 格内边距（不贴边） | 1440×900 / 1280×720：`cellPadding = 6px`（`--sg-space-1-5`）；1440×700 / 1024×640 / 768×800：`cellPadding = 4px`（矮/窄阈值收紧）。休/班角标 `right-1.5 top-1.5`（6px）与格内边距对齐。 |
| 工具栏 ↔ 网格 | 工具栏底 `52` ↔ 舞台顶 `64` → **12px**（根容器 `md:gap-3`）。 |
| 网格 ↔ 面板 | 面板左缘 `1072` ↔ 被选列右缘 `1060` → **12px**（`PANEL_GAP_PX`；展开 12-28 时面板 `1072..1392`，网格 `125..1379`，网格卡右缘被面板覆盖，被选日 12-28 在左侧完全不被遮）。面板 `rounded-lg` + `border-line` + `--sg-shadow-card`，上下与舞台/卡对齐（`y:64..884`）。 |

### 2.3 目标 3 — 面板展开不改变网格尺寸（叠加 + 最小左移）

| 要求 | 实测证据 |
| --- | --- |
| 默认（无面板）网格尺寸 = 基准 | `pc1440x900Default`：`monthGrid = {x:125,y:119,w:1254,h:752}`、`cellSize = {w:175.7,h:147.2}`、`gridRows = 5`、面板槽位 `rect.w = 0`、`computedWidth = 0px`、`position = absolute`、`shiftPx = 0`。 |
| 展开面板后**网格宽度/高度/列宽/行高完全不变** | `pc1440x900Open1228`：`monthGrid = {x:125,y:119,w:1254,h:752}`（**w 1254、h 752 与默认一致**）、`cellSize = {w:175.7,h:147.2}`（一致）、`gridRows = 5`；面板 `rect = {x:1072,y:64,w:320,h:820}`、`computedWidth = 320px`、槽位 `rect.w = 320`、`position = absolute`。旧行为（网格 1280→948 压缩）已消除（`uiItem125.test.ts` 125-C1 / 无 `md:flex-row`）。 |
| 面板叠加在网格之上（不挤压；被选日期尽量可见） | 展开 12-28（周一列）：`shift = 0`（不被遮，无需平移）、`selectedCell = {x:125,y:724,w:176,h:147}`、`selectedVsPanelOverlapPx = 0`；面板覆盖右侧区域（周六/日列位置），视觉上「网格大小不变、面板贴右」。`pc-1440x900-panel-open-1228.png`。 |
| 被选日期会被面板挡住 → 网格整体左移最小距离，被选列可见 | 关闭态点周日列 12-27：`shiftPx = 319`（`--sg-calendar-main-shift = 319px`）、`monthGrid = {x:-194,y:119,w:1254,h:752}`（**宽/高不变，仅整体左移**）、`selectedCell = {x:884,y:573,w:176,h:147}`（右缘 `1060`）、面板 `x = 1072` → `selectedVsPanelOverlapPx = 0`、净距 **12px**；`gridRows = 5`、`cellSize` 不变。`pc-1440x900-panel-open-sunday-shift.png`。窄视口同验：`pc-1024x640OpenSunday`：`shiftPx = 319`、`monthGrid = {x:-210,y:119,w:870,h:492}`（w/h 不变）、`selectedCell.right = 660` ↔ 面板 `x = 672`（gap 12）、overlap 0。`pc-1024x640-panel-open-sunday-shift.png`。 |
| 关闭面板后网格回到原位 | `pc1440x900Closed`（点关闭按钮后）：`panel = null`、`panelSlot.rect.w = 0`、`selectedKey = null`、`shiftPx = 0`、`monthGrid = {x:125,y:119,w:1254,h:752}`（回原位）。`pc-1440x900-panel-closed.png`。 |
| 320px 宽度语义 / 无横向滚动 / 键盘焦点不劣化 | 面板恒 320px（`computedWidth = 320px`，`--sg-calendar-day-panel-w: 320px` 未改）；所有视口 `noHorizontalOverflow = true`、`docScroll.scrollW === innerWidth`（1440 / 1280 / 1024 / 768 / 390）；关闭方式（关闭按钮 / 点空白 / Esc）与圆形选中 28px、focus 环、`aria-pressed`、键盘 Enter 由 `uiItem124.test.ts` 全绿保留。 |
| 面板展开前后 6 行月同样不变 | 1440×700 2027-05：`gridRows = 6`、`grid = {x:125,y:119,w:1254,h:552}`、`cell = {w:175.7,h:88.7}`。 |

### 2.4 目标 4 — 窄 / 矮视口不重叠（全格扫描 `overlapPx = 0`）

扫描口径（`verify-item125-cdp.mjs` `overlapScan`）：对每个日期格内 **日期数字 / 农历 / 休班角标 / 各对象类型图标** 两两求交叠面积（`maxOverlapPx`），并检查每一块是否完整落在格内（`clippedParts` = 越界 > 0.6px 的块数）。

| 视口 | 行数 | 网格 / 单元格 | 格内 padding | `maxOverlapPx` | `clippedParts` | 农历 / 图标隐藏 | 一页不滚动 | 横向溢出 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1440×900 默认 | 5 | 1254×752 / 175.7×147.2 | 6px | **0** | 0 | 0 / 0 | `scrollH 900 = clientH 900` | 无（scrollW 1440） |
| 1440×900 面板展开 12-28 | 5 | 1254×752 / 175.7×147.2 | 6px | **0** | 0 | 0 / 0 | ✓ | 无 |
| 1440×900 面板展开周日列（左移 319） | 5 | 1254×752 / 175.7×147.2 | 6px | **0** | 0 | 0 / 0 | ✓ | 无 |
| 1440×900 深色 默认 / 展开 | 5 | 同上 | 6px | **0** | 0 | 0 / 0 | ✓ | 无 |
| 1440×700 默认 / 展开 | 5 | 1254×552 / 175.7×107.2 | 4px | **0** | 0 | 0 / 0 | `700 = 700` | 无 |
| 1280×720 默认 / 展开 | 5 | 1126×572 / 157.4×111.2 | 6px | **0** | 0 | 0 / 0 | `720 = 720` | 无（1280） |
| 1024×640 默认 / 展开 | 5 | 870×492 / 120.8×95.2 | 4px | **0** | 0 | 0 / 0 | `640 = 640` | 无（1024） |
| 1024×640 展开周日列（左移 319） | 5 | 870×492 / 120.8×95.2 | 4px | **0** | 0 | 0 / 0 | ✓ | 无 |
| 768×800 默认 / 展开 | 5 | 630×652 / 86.6×127.2 | 4px | **0** | 0 | 0 / 0 | `800 = 800` | 无（768） |
| 1440×700 · 6 行月 2027-05 | 6 | 1254×552 / 175.7×88.7 | 4px | **0** | 0 | 0 / 0 | ✓ | 无 |
| 1024×640 · 6 行月 2027-05 | 6 | 870×492 / 120.8×78.7 | 4px | **0** | 0 | 0 / 0 | ✓ | 无 |
| 390×844 手机默认（42 格紧凑） | 6 | — | — | **0** | 0 | — | ✓ | 无（390） |

- 截图：`pc-1440x700-default.png` / `pc-1440x700-panel-open.png` / `pc-1280x720-default.png` / `pc-1280x720-panel-open.png` / `pc-1024x640-default.png` / `pc-1024x640-panel-open.png` / `pc-1024x640-panel-open-sunday-shift.png` / `pc-768x800-default.png` / `pc-1440x700-6rows-2027-05.png` / `pc-1024x640-6rows-2027-05.png`。
- 根治方式：格内图标行由绝对定位改为**布局成员**（`shrink-0` 固定 20px，无对象仍占位），中部日期数字 + 农历为 `flex-1 min-h-0 overflow-hidden` 可压缩栈 → 结构上不可能重叠；阈值分档 `max-height:700px` 收紧 padding、`max-height:620px` 隐藏农历、`max-height:520px` 隐藏图标行（本轮视口均为 5/6 行月，无需触发 620/520 档，实测 `lunarHidden = 0`、`iconsHidden = 0`，即农历与图标均完整可读）；`max-width:1023px` 图标收紧至 16px 按钮 / 12px 图标 / 零间距，768px 宽格内 4 图标 + `+` 不裁切（`clippedParts = 0`）。
- 一页不滚动：所有视口 `onePage = true`、`docScroll.scrollH === clientH`、`scrollW === innerWidth`；`main` 桌面 `overflow-hidden`。手机 `main` 整页滚动（内容自然高度，`scrollH 844 = clientH 844`）。

### 2.5 目标 5 — 数字稍大（实测 computed，浅/深一致）

| 元素 | 实测 | 规范（§10.10 E） |
| --- | --- | --- |
| 公历日期数字 | `{size: 18px, weight: 600, lineHeight: 21.6px}`（`--sg-text-display`） | **18 / 600 / 1.2**（16 → 18） |
| 农历 / 节假日名 | `{size: 12px, weight: 400, lineHeight: 16.2px}` | **12 / 400 / 1.35**（11 → 12） |
| 星期表头 | `{size: 12px, weight: 600, lineHeight: 16.8px}` | 12 / 600 / 1.4（不变） |
| 休 / 班角标 | `{size: 12px, weight: 600, lineHeight: 13.2px}` | **12 / 600 / 1.1**（11 → 12） |
| 工具栏统计计数 | `{size: 12px, weight: 400, lineHeight: 17px}`（tabular） | **12 / 400 tabular**（11 → 12） |
| 面板日期标题 | `{size: 16px, weight: 600, lineHeight: 22.4px}` | 16 / 600 / 1.4（不变） |
| 面板日期摘要 | `{size: 12px, weight: 400, lineHeight: 17.4px, tabular-nums}` | 12 / 400 / 1.45 |
| 面板分组标题 | `{size: 12px, weight: 600, lineHeight: 16.8px}` | 12 / 600 / 1.4 |
| 面板对象标题 | `{size: 14px, weight: 500, lineHeight: 21px}`（2 行截断） | **14 / 500 / 1.5**（13 → 14） |
| 面板元数据 | `.sg-calendar__entry-meta` 12/400/1.5 `tabular-nums` | 12 / 400 / 1.5 tabular |
| 面板空态 | `.sg-calendar__empty` `var(--fs-14)` / 400 | **14 / 400**（13 → 14） |

### 2.6 深色主题 + 手机（不劣化）

| 项 | 实测 |
| --- | --- |
| 深色默认 / 展开（1440×900） | `darkToggle = true`；`surface.bg = rgb(25,25,25)`（`--sg-surface` 深色）、卡边界/面板随 `--sg-border`；网格尺寸与浅色一致（1254×752 / 175.7×147.2）、`overlapScan = 0`、`onePage = true`；`pc-1440x900-dark-default.png` / `pc-1440x900-dark-panel-open-1228.png`。 |
| 手机 390×844 默认 | `legendPresent = false`（图例同样移除）；42 格紧凑格全格 overlap 0 / 裁切 0；`onePage = true`、`noHorizontalOverflow = true`；`surface padding 0 / border 0`（无桌面卡片，不占横向空间）；`mobile-390x844-default.png`。 |
| 手机 点日期 → 当日 Sheet | `mobileSheet = {open: true, rows: 8, panelPresent: false, legendPresent: false, onePage: true, noHorizontalOverflow: true}`（既有 `MobileSheet` 降级不变）；`mobile-390x844-day-sheet.png`。 |
| 手机 深色 | `mobileDark = {dark: true, onePage: true, noHorizontalOverflow: true}`；`mobile-390x844-dark-default.png`。 |

---

## 3. 质量门禁

| 门禁 | 结果 |
| --- | --- |
| `pnpm typecheck`（`tsc --noEmit`） | 通过 |
| `pnpm test`（tsx --test：`src/**` + `packages/**` + `server/**`） | 全绿（含新增 `src/utils/uiItem125.test.ts` 7 条；`uiItem118/124/113`、`uiR10`、`r13FieldConfigParity` 已按新行为校准，未删不变量） |
| `pnpm build`（`vite build` + `esbuild server.ts`） | 通过 |
| `pnpm check` | 全绿（见 commit 前实跑输出） |

---

## 4. 遗留项 / 说明

1. **Item 123（design.md v2.1 全局 14px / 字阶收敛 / Linear 调色板）合入时**：日历专属段已按 v2.1 档位写值并只用语义 token（`--sg-text-display` 18 / `--sg-text-label` 12 / `--sg-text-strong` 16 / `--fs-14` 14），v2.1 落库后无需再改日历；`CalendarDayPanel` 的 Item 123 右侧栏统一（`DetailPanel` token）由 123 分支负责，本分支只改字阶（CSS 类，不动 JSX 结构）以避免冲突。
2. 面板叠加后，未被选中的右侧列（多为周六/日）在面板展开时会被面板覆盖；关闭面板或改选左侧日期即恢复完整网格（Owner 反馈口径「网格大小不变、面板叠加/贴右」）。若后续需要「展开时永不遮挡任何列」，需引入缩放或横向滚动，属新决策。
3. 点非本月尾格日期（如 12 月网格里的 1 月 3 日）沿用 Item 124 「跨月自动关闭」行为：选中后因不属于当前月立即关闭面板（本轮未改）。
4. 周档位时间轴沿用 Item 118 几何，仅补 `data-calendar-week-col` 锚点使其随面板叠加平移（未新增周视图截图，`uiItem125.test.ts` 125-C2/F1 锁定锚点与入口）。
5. 极端矮视口（`max-height <= 620px` 隐藏农历 / `<= 520px` 隐藏图标行）为本轮新增的最小高度阈值保护，未在 900–640 验收区间触发（实测农历/图标均可见），属预留兜底。
