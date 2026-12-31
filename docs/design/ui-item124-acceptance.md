# Item 124 · 日历右侧面板改为点击才展开 + 选中日期改圆形标识

> 仓库：shiguang，分支 `lucas4ai/calendar-panel-toggle`，基线 = 本地 `main` `ad3729a`（含 item 118 / 122）。
> Owner 反馈（2 条）：「日历右侧弹窗不默认展开，只有当点击后才会弹出」「选中的日期是对数字圆形标识」。
> 规范先行：**先落库 `docs/design/design.md` §10.9（A/B/C 三节，见 §0 映射表），再对齐代码**；交互口径同步到 `docs/object-ui-contract.md` §12.6。
> 范围：`src/features/GlobalCalendarView.tsx`、`src/features/calendar/CalendarDayPanel.tsx`、`src/components/calendar/Calendar.tsx`、`src/index.css`（仅日历专属段 `.sg-calendar*`）、日历回归单测（校准 + 新增）、验收脚本/文档。
> 未触碰：`App.tsx` 导航骨架、表格 / 配色 / 侧栏通用 token（item 123 的 `--sg-*` 配色改动自动跟随，日历只引用语义 token，不写死色值）。零新依赖。
> 验收环境：`pnpm build` → 隔离实例 `PORT=3271 HOST=127.0.0.1 NODE_ENV=production SHIGUANG_DATA_DIR=E:\Project\ORCA\workspace\shiguang\.qa-item124-3271`（不碰 3000 预览与 `~/.shiguang/data`）；种子 `scripts/seed-item104-calendar.mjs`（17 条）+ `scripts/verify-item124-cdp.mjs` 追加的「今天」2 条。验收当天 = **2026-12-31（周四）**。

---

## 0. 规范先行 → 代码对应表

| 规范（先落库） | 代码 / 资产（对齐实现） |
| --- | --- |
| `design.md` §10.9 A「右侧详情面板：默认不展开、点击才弹出」：默认态 / 展开触发 / 面板形态（320px 滑出 + 180ms 让位）/ 关闭方式（关闭按钮 · 点空白 · Esc）/ 关闭结果 / 切换日期 / 跨月处理 / 面板内容 / 移动端 | `GlobalCalendarView.tsx`（`selectedKey` 初始 `null`、`desktopPanelOpen`、`selectDay`/`closePanel`/`handleMainClick`、Esc document keydown、切月 effect、`data-calendar-panel-slot` 槽位）、`CalendarDayPanel.tsx`（`onClose` + `data-calendar-detail-close`）、`index.css`（`.sg-calendar__panel-slot` + `sg-calendar-panel-in` + reduced-motion） |
| `design.md` §10.9 B「选中日期：圆形标识」：选中 28px 实心 accent 圆 / 今天未选中柔圆 / 未选中正常数字 / hover 轻圆底 / focus 2px accent 50% 环 / 移动端 20px 正圆 / 其余格子结构不变 / 键盘可达 | `Calendar.tsx`（`.sg-calendar__daynum inline-flex h-7 w-7 rounded-full` + `bg-accent-solid` / `bg-accent-soft` / `group-hover:bg-surface-muted` + `data-calendar-daynum-state`；移动端 `h-5 w-5` 同类）、`index.css`（`[data-calendar-date]:focus-visible ~ span .sg-calendar__daynum { box-shadow: var(--sg-shadow-focus) }`） |
| `design.md` §10.9 C「几何与一屏约束」+ §10.7 日历模块条目 | 面板槽位 0 ↔ 320px（+12px 间距）；`main overflow-hidden`、5/6 行月占满 |
| `object-ui-contract.md` §12.6（Item 118 + Item 124 合并口径）、§12.4 图例条目、§4.4 日历滚动容器行 | 同源实现 + `src/utils/uiItem124.test.ts` / `uiItem118.test.ts` / `uiItem113.test.ts` 校准 |
| 验收：`docs/design/ui-item124-acceptance.md` + `docs/design/ui-item124-shots/`（18 张截图 + `metrics.json`）+ `scripts/verify-item124-cdp.mjs` | 实测证据见 §2 |

---

## 1. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/features/GlobalCalendarView.tsx` | ① `selectedKey` 由 `useState<string>(todayKey)` 改为 `useState<string \| null>(null)`（**无默认选中今天 → 面板默认不展开**）；② 新增 `closePanel`（清选中日 + 类型筛选 + 二级详情）与 `desktopPanelOpen`；③ 面板由「无条件挂载」改为**槽位 `data-calendar-panel-slot`（默认 0 宽）内条件挂载** `{selectedKey && selectedDayInfo && <CalendarDayPanel … onClose={closePanel} />}`；④ 点主视图空白关闭：`data-calendar-main` 的 `onClick={handleMainClick}`（日期格 / 按钮 / 链接 / `role=button` / 当日清单豁免；不用 document 级监听，编辑失焦先提交不丢数据）；⑤ Esc 关闭：document 级 keydown（二级详情内交给 `DetailScaffold` 返回列表；可见 `[role="dialog"]` 弹层自行处理）；⑥ `handleSelectedKeyChange` 桌面清空 → `closePanel()`（不再回落今天）；⑦ 切月 effect：选中日不属于当前月 → **关闭面板并清除选中态**（不再选中新月份 1 号）；⑧ `switchTier` 无选中日不移动光标；⑨ `anchorDayOf` + `openWeekObject` / `navigateLegend`：周视图事件块 / 图例条目 → 锚定该对象日期并弹出面板二级详情；⑩ `goToday` 仍可回跳并选中今天（面板弹出）；⑪ 手机当日议程 `dayPanel ?? selectedKey ?? todayKey`（仍默认跟今天）；⑫ 双栏容器 `md:gap-3` → `md:gap-0`（间距由面板槽位承担，无面板时无空隙）；根节点新增 `data-calendar-panel-open`。 |
| `src/features/calendar/CalendarDayPanel.tsx` | 新增 `onClose` prop + 头部**关闭按钮**（`data-calendar-detail-close`，`aria-label="关闭当日详情"`，`title="关闭（Esc）"`，lucide `X`）；其余头部（日期标题 + 农历摘要 + 休/班）、分组列表、空态、类型筛选、二级详情全部沿用 Item 118。 |
| `src/components/calendar/Calendar.tsx` | ① 桌面格选中态由「整格 `border-accent bg-accent-soft/60` 圆角描边方框」改为**日期数字 28px 正圆**（`sg-calendar__daynum inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full`）：选中 = `bg-accent-solid text-white dark:text-slate-950`；今天未选中 = `bg-accent-soft text-accent`；空闲 = `text-ink group-hover:bg-surface-muted`（hover 轻圆底）；② 格子根 `group` + `border border-transparent`（去掉整格 today/selected 边框底色，仅保留非本月 `opacity-45`）；③ 日期热区 `<button>` 移除整格 inset 焦点环，焦点环改由日期圆承接；④ 新增 `data-calendar-daynum` / `data-calendar-daynum-state`（`selected`/`today`/`idle`）；⑤ 移动端紧凑格：选中 / 今天同样是 20px 正圆（`h-5 w-5 rounded-full`，今天带休/班角标时回落 accent 数字避免挤格），格子取消整格选中底色，补 `data-calendar-selected` / `data-calendar-daynum*`；其余结构（热区、行 1/行 2、aria-pressed、MobileSheet）不变。 |
| `src/index.css`（仅日历专属段） | ① `.sg-calendar__panel-slot`：`display:flex; flex:0 0 0; width:0; overflow:hidden; transition: flex-basis/width/margin-left 180ms ease`；`[data-open='true']` → `var(--sg-calendar-day-panel-w)` + `margin-left: var(--sg-space-3)`；② `.sg-calendar__panel-slot > .sg-calendar__panel` 滑入动效 `sg-calendar-panel-in`（180ms，opacity + translateX 8px→0）；③ `@media (prefers-reduced-motion: reduce)` 关闭过渡/动效；④ `.sg-calendar [data-calendar-date]:focus-visible ~ span .sg-calendar__daynum { box-shadow: var(--sg-shadow-focus) }`（2px accent 50% 焦点环）。未新增/改写任何全局 token（`--sg-calendar-day-panel-w: 320px` 不变）。 |
| `src/utils/uiItem124.test.ts`（新） | 7 条回归：A 默认不展开 / 槽位 0 宽；B 关闭路径（关闭按钮 · 点空白豁免 · Esc · document 无监听）；B2 跨月关闭 · 今天按钮 · 切档位 · 图例/周视图锚定；C 圆形选中标识（28px / 实心 accent / 今天柔圆 / hover 轻圆底 / 取消整格方框）；C2 focus 环走 `--sg-shadow-focus` + 不写死 hex；D 键盘原生 button + `aria-pressed`；E 移动端既有 Sheet + 议程默认今天 + 20px 圆形。 |
| `src/utils/uiItem118.test.ts` / `uiItem113.test.ts`（校准，不删不变量） | 118-B1/E1 的「`{!isMobile && <CalendarDayPanel`」→「槽位 + `{selectedKey && selectedDayInfo && <CalendarDayPanel`」；`selectedKey` 默认值改 `useState<string \| null>(null)`（无默认今天）；118-C1 选中态断言由「整格 border-accent bg-accent-soft/60」校准为「28px 圆形（`bg-accent-solid` / `today` `bg-accent-soft`）」，保留 `data-calendar-selected` / `opacity-45` / `data-calendar-daynum` 等不变量；113-D1 由「常驻不关」校准为「点击才滑出 + 点主视图空白关闭（`data-calendar-main onClick={handleMainClick}`）+ 无 `onDocClick`」，保留抽屉原口径与移动 Sheet 关闭断言。 |
| `scripts/verify-item124-cdp.mjs`（新） | 无依赖 CDP 实测脚本（PC 1440×900 + 手机 390×844，18 张截图 + `metrics.json`）。 |
| `docs/design/design.md` | 新增 **§10.9 日历右侧详情面板与选中日期标识（Item 124）**（A 面板默认不展开/展开触发/形态/关闭方式/关闭结果/切换日期/跨月处理/面板内容/移动端；B 圆形标识表：选中 28px 实心 accent、今天柔圆、hover 轻圆底、focus 2px accent 50% 环、移动端 20px、键盘可达；C 几何与一屏）；§10.7 日历模块条目补 Item 124 摘要并指向 §10.9。 |
| `docs/object-ui-contract.md` | §4.4 日历滚动容器行、§12.4 图例条目、§12.6 全文校准为 Item 118 + Item 124 口径（默认不展开 / 关闭方式 / 圆形选中标识 / 跨月关闭 / 移动端不变）。 |
| `docs/design/ui-item124-shots/`（新） | 18 张截图 + `metrics.json`。 |

---

## 2. 逐条实测（均出自 `docs/design/ui-item124-shots/metrics.json`）

### 2.1 目标 1 — 右侧面板默认不展开、点击才弹出

| Owner / 规范要求 | 实测证据 |
| --- | --- |
| 进入日历时**不显示**右侧面板，无「默认选中今天」 | `defaultState`：`panel = null`（`[data-calendar-detail-panel]` 不存在）、`selectedCells = []`、`panelOpenAttr = "false"`；今天 12-31 仅 `data-calendar-daynum-state="today"`（柔圆，非选中态）。`desktop-1440-default-no-panel.png`。 |
| 主视图为月历独占宽度（左侧 1fr 占满） | `defaultState`：`monthGrid = {x:112,y:104,w:1280,h:780,bottom:884}`、`stage.w = 1280`、面板槽位 `rect.w = 0`、`computedWidth = "0px"`、`overflow: hidden`（0 宽不占位、无 12px 空隙）。 |
| 点击日期 → 面板弹出并显示该日对象（分组列表） | 点 2026-12-28 → `panelOpen1228`：`panel.rect = {x:1072,y:62,w:320,h:822,bottom:884}`、**`computedWidth = "320px"`**、`panel.day = "2026-12-28"`、`title = "12 月 28 日 · 周一"`、`entryCount = 8`、`groupSpecs = [todo, event, clip, bill, contact, media]`、`hasCloseBtn = true`；槽位 `rect.w = 320`。`desktop-1440-panel-open-1228.png`。 |
| 面板形态：右侧滑出 + 平滑让位 + 不遮住被点日期 + 无横向滚动 | 面板弹出时网格 `948×780`（`112..1060`）、面板 `1072..1392`（间距 12px）→ 网格与面板**零重叠**（被点 12-28 格仍在网格内可见）；槽位 CSS `transition: flex-basis/width/margin-left 180ms ease` + `sg-calendar-panel-in` 滑入（`prefers-reduced-motion` 关闭）；`noHorizontalOverflow = true`、`docScroll.scrollW = 1440`。 |
| 面板内明确关闭按钮 | `panel.hasCloseBtn = true`（`[data-calendar-detail-close]`，`aria-label="关闭当日详情"`）；点它 → `afterCloseBtn`：`panel = null`、`selectedCells = []`、`panelSlot.rect.w = 0`、`monthGrid.w = 1280`、`panelOpenAttr = "false"`。`desktop-1440-closed-by-button.png`。 |
| 点主视图空白区域关闭（编辑失焦先提交，不丢数据） | 面板展开时点星期表头空白（`[data-calendar-weekdays]`）→ `beforeBlankClick.panel.day = "2026-12-28"` → `afterBlankClick`：`panel = null`、`selectedCells = []`、`monthGrid.w = 1280`。实现为 `data-calendar-main` 的 `onClick`（`pointerdown → blur` 先于 `click`，表单失焦提交链路不变；未使用 document 级监听 `onDocClick`）。 |
| Esc 关闭 | 面板展开（焦点在日期按钮）派发 Escape → `afterEsc`：`panel = null`、`selectedCells = []`、`monthGrid.w = 1280`。`desktop-1440-closed-by-esc.png`。 |
| 再次点其它日期切换为新日期内容 | 面板展开时点 12-15 → `after1215`：`day = "2026-12-15"`、`entryCount = 0`、`empty = "这一天没有条目"`、`selectedCells = ["2026-12-15"]`、槽位仍 320（不闪退）；再点 12-28 → `afterSwitchBack`：`day = "2026-12-28"`、`entryCount = 8`、`level = list`。`desktop-1440-empty-day.png`。 |
| 点击类型图标 / 条目入口也弹出面板 | 无面板态点 12-28 待办类型图标 → `afterTypeOpen`：`panel.filter = "urn:shiguang:object:todo:1"`、`entryCount = 3`、`selectedCells = ["2026-12-28"]`；点「当日全部」→ `entryCount = 8`。`desktop-1440-type-filter.png`。 |
| 点条目进详情可返回仍留日历 | 点条目 → `afterEntry`：`level = detail`、`detailTitle = "核对十二月同步协议快照"`、`backLabel = "返回待办"`、`stillOnCalendar = true`；点返回 → `afterBack`：`level = list`、`entryCount = 8`、`panel.day = "2026-12-28"`。`desktop-1440-entry-detail.png` / `desktop-1440-detail-back.png`。 |
| 周视图事件块 / 图例条目入口 | 周档位无选中日：`weekTier`：`panel = false`、`slotWidth = 0`、`weekGridPresent = true`、`title = "2026 年 12 月 28 日 – 2027 年 1 月 3 日"`（`desktop-1440-week-no-panel.png`）；点周事件块 → `weekEventClick`：`panelOpen = true`、`level = detail`、`day = "2026-12-28"`（`desktop-1440-week-event-detail.png`）；Esc → `weekEsc1 = {panelOpen: true, level: "list"}`（返回当日列表），再 Esc → `weekEsc2 = {panelOpen: false, slotWidth: 0, selectedCells: []}`。图例条目：`legendEntry`：`before.panel = false` → 点条目 → `panelOpen = true`、`level = detail`、`entryId = "item104_event_1"`、`day = "2026-12-28"`、`detailTitle = "周四架构评审"`、`stillOnCalendar = true`。 |
| 跨月切换：选中日不在当前月 → 面板关闭（明确处理并测试） | 面板展开（选中 12-28）点下一月 → `monthSwitch.afterNext`：`title = "2027 年 1 月"`、`panelPresent = false`、`selectedCells = []`、`slotWidth = 0`；点上一月回 12 月 → `backTitle = "2026 年 12 月"`（仍无面板）。`desktop-1440-month-switch-closed.png`。 |
| 「今天」按钮仍可跳转并选中 | 点今天 → `afterToday`：`panel.day = "2026-12-31"`、`title = "12 月 31 日 · 周四"`、`meta = "农历冬月廿三"`、`entryCount = 2`、`selectedCells = ["2026-12-31"]`。`desktop-1440-today-selected.png`。 |
| 移动端保持既有当日 Sheet，不新增常驻面板 | `mobileLayout`：`panel = null`、`panelSlot = null`（不渲染槽位）；`mobileSheet`：`open = true`、`rows = 8`、`panelPresent = false`、`onePage = true`（`mobile-390-day-sheet.png`）；遮罩关闭 → `mobileSheetClosed = {open: false, selectedCells: []}`；今天按钮 → `mobileToday`：`sheetOpen = true`、`title = "2026 年 12 月"`、`onePage = true`、`noHorizontalOverflow = true`。`mobile-390-default.png`。 |

### 2.2 目标 2 — 选中日期圆形标识

| 要求 | 实测 computed |
| --- | --- |
| 选中日期圆形高亮（不是整格圆角描边方框） | 选中 12-28：`data-calendar-daynum-state = "selected"`；`daynum rect = {x:164,y:785,w:28,h:28}` → **直径 28px**、`borderRadius = "9999px"`（正圆）、`centered = true`（圆心 == 格水平中心）、`bg = rgb(150,104,31)`（= `--sg-accent-solid` `#96681f`）、`color = rgb(255,255,255)`。格子根不再有 accent 描边/底色（`border-transparent`）。`desktop-1440-panel-open-1228.png`。 |
| 未选中数字恢复正常 | 12-28 未选中（默认态）：`state = "idle"`、`diameter = 28`、`bg = rgba(0,0,0,0)`（透明无圆底）、`color = rgb(34,34,34)`（`text-ink`）。 |
| today 保留圆形或弱化区分（与选中区分开） | 12-31 今天未选中（默认态）：`state = "today"`、`diameter = 28`、`borderRadius = "9999px"`、`bg = color(srgb 0.950588 0.928941 0.894588)`（= `--sg-accent-soft` 柔圆）、`color = rgb(150,104,31)`（`text-accent`）—— 与选中「实心 accent + 白字」清晰区分不冲突（`desktop-1440-default-no-panel.png` 同日可见两者差异）。 |
| 配色用主题 accent 语义 token，不写死色值 | 圆标识类只用 `bg-accent-solid` / `bg-accent-soft` / `text-accent` / `text-white dark:text-slate-950` / `text-ink` / `group-hover:bg-surface-muted`；`uiItem124.test.ts` 124-C2 断言日期圆块内无 hex 字面量。深色主题自动跟随：`darkTheme.selectedCircle = {bg: rgb(231,180,93)（= 深色 --sg-accent-solid #e7b45d）, color: oklch(0.129 …)（深色前景）, diameter: 28, radius: "9999px"}`、`bodyBg = rgb(17,17,17)`、`panelBg = rgb(25,25,25)`、`onePage = true`（`desktop-1440-dark-panel-open.png`）。 |
| hover 轻微圆底 | 面板展开态 hover 空闲日 12-15 → `hoverCircle = {state: "idle", bg: "rgb(241, 241, 239)"}`（= `--sg-surface-muted`；格无悬停框/底色）。`desktop-1440-hover-circle.png`。 |
| focus 2px accent 50% 环 | 键盘 Enter 选中后（`:focus-visible` 命中）：`keyboardEnter.focusMatchesVisible = true`、`daynumFocusRing = "color(srgb 0.588235 0.407843 0.121569 / 0.5) 0px 0px 0px 2px"`（2px `--sg-focus-ring` = accent 50%）、`pressedAfter = "true"`、`panelOpen = true`、`panelDay = "2026-12-28"`、`selected = "true"`。`desktop-1440-keyboard-enter.png`。 |
| 格子其它结构不变 | 右上角休/班角标（`data-calendar-dayoff`，01-01「休」）、日期数字 16/600、农历/节日 11/400 单行、底部仅对象类型图标组 + 溢出 `+` + 悬浮预览均沿用 Item 118（`uiItem118.test.ts` 118-C1/C2 不变项仍绿；截图可见）。 |
| 移动端圆形标识 | 手机紧凑格：今天未选中 = `20×20`、`borderRadius: 9999px`、`bg = accent-soft`、`color = accent`；选中 12-28 = `20×20` 正圆、`bg = rgb(150,104,31)`（实心 accent）、白字（`mobileSheet.selectedCircle`）。 |
| 键盘可达（Enter/Space）、aria-pressed 正确 | 日期热区为原生 `<button data-calendar-date aria-pressed={isSelected}>`；实测 focus + Enter → `pressedAfter = "true"`、`selected = "true"`、面板弹出该日；初始 `pressedBefore = "false"`（无默认选中）。 |

### 2.3 一屏不滚动（三种状态均验证）

| 状态 | 实测 |
| --- | --- |
| 默认无面板 | `docScroll {scrollH:900, clientH:900, scrollW:1440}`、`main {scrollH:900, clientH:900, overflowY:"hidden"}`、`onePage = true`、`noHorizontalOverflow = true` |
| 面板展开（12-28 / 今天） | `onePage = true`、`noHorizontalOverflow = true`、`docScroll 900/900`、`main overflowY: hidden`（面板列表内部滚动） |
| 6 行月（2027-05，面板展开） | `sixRowOpen`：`gridRows = "6"`、`monthGrid = 948×780`（`bottom 884`）、`panel.rect = 320×822`（`bottom 884`）、`onePage = true`、`noHorizontalOverflow = true`（`desktop-1440-6rows-2027-05.png`）；切月已自动关闭面板（`sixRowMonth.panelPresent = false`、`onePage = true`） |

---

## 3. 质量门禁

- `pnpm check`（`tsc --noEmit` + 全部单测 + `vite build` + `esbuild server.ts`）：**exit 0**，`tests 1638 / pass 1619 / fail 0 / skipped 19`（19 条为 AI 真实端点不可达自动 skip）；含新增 `uiItem124.test.ts` 7 条，校准 `uiItem118.test.ts` / `uiItem113.test.ts` 后全绿。
- `pnpm build`：通过（dist + server.js 生成）。
- 浏览器实测：`scripts/verify-item124-cdp.mjs` exit 0 → `docs/design/ui-item124-shots/metrics.json` + 18 张截图（PC 1440×900 浅/深 + 手机 390×844）。

## 4. 遗留项 / 说明

1. **二级详情态不单独放关闭按钮**：沿用 Item 118「返回X → 当日列表」链路（DetailScaffold 的 Esc 语义 = 返回上一级），关闭面板走「返回X」后点关闭按钮，或 Esc 两段（返回列表 → 关闭）。如需详情态一键关闭，可在后续 item 里给 panel 顶层加悬浮关闭按钮（需避让详情操作条）。
2. **面板让位是布局让位而非覆盖式抽屉**：按「不遮住被点日期为准」采用槽位让位（网格 1280 → 948px）；若后续希望主视图保持固定宽度、面板浮在右侧覆盖，需新增遮罩/浮层原语（本 item 按 ponytail 复用现有 flex 双栏 + 槽位过渡）。
3. **面板槽位 `overflow: hidden` 会裁掉面板外投影**（`--sg-shadow-card` 极轻，实测视觉无差）：若后续 item 123/122 换成更重的浮层投影，可改为「展开完成后 overflow: visible」的延迟切换。
4. **item 123 配色同步**：日历只引用 `--sg-accent` / `--sg-accent-solid` / `--sg-accent-soft` / `--sg-surface-muted` / `--sg-focus-ring` / `--sg-shadow-focus` 等语义 token，未碰任何通用 token；item 123 合入 `--sg-*` 配色后圆标识 / 面板颜色自动跟随（本分支实测为旧配色，语义 token 已对齐）。
