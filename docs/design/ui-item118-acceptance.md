# Item 118 · 日历模块按新设计规范重构（右侧常驻当日详情面板 + 格子只放图标）

> 仓库：shiguang，分支 `lucas4ai/calendar-panel`。基线 = 本地 `main` `b26348d`（含 item 104–115）；
> **已合入 main（merge commit `7819467`）：item 117 `design.md` v1.1 全局 token / 基础层**（`--fs-11..20`、`--sg-text-meta 11/16` / `--sg-text-label 12/17` / `--sg-text-body 13/22` / `--sg-text-strong 16/24`、新字体栈 Inter、深浅新配色）——日历语义字号已按新 token 校准（见 §3）。
> 范围：`src/features/GlobalCalendarView.tsx`、`src/features/calendar/*`、`src/components/calendar/*`、`src/index.css`（仅日历专属段 `.sg-calendar*`）、日历回归单测（校准 + 新增）、验收脚本/文档。
> 未触碰：`App.tsx` 导航骨架、其它页面、全局 token。零新依赖。
> 验收环境：`pnpm build` → 隔离实例 `PORT=3268 HOST=127.0.0.1 NODE_ENV=production SHIGUANG_DATA_DIR=E:\Project\ORCA\workspace\shiguang\.qa-item118-r2-3268`（不碰 3000 / `~/.shiguang/data`），种子 `scripts/seed-item104-calendar.mjs`（17 条）+ `verify-item118-cdp.mjs` 追加的「今天」2 条（todo + event）。验收当天 = **2026-12-31（周四）**。

---

## 1. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/features/calendar/CalendarDayPanel.tsx`（新，取代 `CalendarSidebar.tsx`） | 右侧**常驻**当日详情面板：宽度 `.sg-calendar__panel`（320px，范围 300–360；不再套抽屉可拖宽度 / 手柄）；头部 = 日期标题（16/600/1.4，`{M} 月 {D} 日 · 周X`）+ 公历/农历摘要（`daySummaryParts`）+ 休/班标识；中部 = 当日对象按类型分组列表（`groupEntriesBySpec` + `CELL_SPEC_ORDER`，对象主标题 13/500/1.5 两行截断，元数据 12/400/1.5 tabular-nums）+ 空状态（13/400）+ 类型筛选条（`当日全部`）；点条目 → 面板内二级详情（`DetailPresentationProvider value="drawer"` + App 注入 `renderDetail`，`返回X` 回到当日列表）。 |
| `src/features/GlobalCalendarView.tsx` | ① 顶部工具栏（`data-calendar-toolbar`）：左 = 年月/周标题（16/600/1.35，`hideNav` 接管月历自带导航）+ 上月/下月（上/下一周）+ 今天 + 月/周切换；右 = 图例（筛选/预览入口）+ 统计计数（`本月/本周 N 项`，tabular-nums）；② 左主右辅双栏（`data-calendar-stage`）：左 = 月历/周时间轴（1fr），右 = `CalendarDayPanel` 常驻（`!isMobile` 无条件挂载）；③ 选中日状态 `selectedKey` 默认 `todayKey`、点日期立即切换、切月后选中日不在可见网格内回落新月份 1 号、Esc 回落今天；④ 面板两级（列表 → 详情）+ 类型筛选（点格内类型图标）；⑤ 周视图 / 图例点击在桌面进面板二级详情（主视图留日历），手机走既有路由；⑥ 删除「点主视图关闭侧栏」捕获监听与旧侧边栏状态；⑦ 桌面格不再注入全天条 / chip 文字（`renderDayTop`），新增 `renderDateBadge`（休/班角标槽位）。 |
| `src/components/calendar/Calendar.tsx` | ① `hideNav` 隐藏自带导航（统一由工具栏承接）；② 月视图 7 列 × **5–6 行**（`visibleMonthCellCount`，`gridTemplateRows: repeat(rows, minmax(0,1fr))`，5 行/6 行都占满）；③ 星期表头固定高 32–38px（`h-8 md:h-9` = 32/36，含 border-box）、单行 `whitespace-nowrap`、12/600/1.4、与网格同列对齐；④ 桌面格按新信息量重排：整格热区 + 右上角绝对定位角标槽位（`data-calendar-dayoff-slot`）+ 居中信息栈（`.sg-calendar__daynum` 16/600/1.2 + 农历/节日 `.sg-calendar__lunar` 11/400/1.35）+ 底部只放对象图标（绝对定位、无对象不占高）；⑤ 选中态 `border-accent + bg-accent-soft/60`（`data-calendar-selected`），今天/选中日期数字 accent 色，非本月整格 `opacity-45`；⑥ 新增 `CalendarSource.renderDateBadge`；旧 chip 分支保留为无 `renderDateLabel` 数据源的回落。 |
| `src/components/calendar/CalendarCellGroups.tsx` | 桌面/手机类型图标组**只渲染图标**（删除 `>1` 计数数字与 `+n` 文案，数量只在 `title` / `aria-label` / 悬浮预览）；溢出折叠为 lucide `Plus` 图标；桌面图标去描边/底色（14px 对象色 icon，hover/focus 共享 `Popover` 预览保留）；根容器 `flex-nowrap justify-center` 不换行撑破格子。 |
| `src/components/calendar/calendarAdapter.ts` | 新增纯函数 `visibleMonthCellCount`（5–6 行）、`dayKeysBetween`（周统计区间）；`sliceCompactTypeGroups` 预算去掉计数宽度（仅图标 12px + gap + `+` 图标 12px，48px 预算）。 |
| `src/features/calendar/calendarEntry.ts` | 新增纯函数 `daySummaryParts`（面板摘要：`农历冬月二十 · 元旦`，节假日优先/去重）。 |
| `src/components/calendar/WeekGrid.tsx` | 新增 `hideHeader`（周标题 / 上/下一周 / 今天交给顶部工具栏）。 |
| `src/index.css` | 仅日历专属段：`--sg-calendar-day-panel-w: 320px` + `.sg-calendar__panel` 与 `.sg-calendar__page-title / __weekday / __daynum / __lunar / __dayoff / __panel-title / __panel-meta / __group-title / __entry-title / __entry-meta / __empty`。字号一律走 item 117 语义 token：`--sg-text-strong`（16：页面/面板标题、日期数字）、`--sg-text-body`（13：对象标题、空态）、`--sg-text-label`（12：星期表头、分组标题、面板摘要/元数据）、`--fs-11`（11：农历/节日、休/班角标）；行高/字重/字距按 Owner 规范逐类声明。已清理旧 `leading-4/leading-5` 工具类，无旧 10/17/22/28 档。 |
| 合并校准（merge `7819467`） | 合入 main item 117 后按新 token 校准日历全部文字类：日历组件旧 `text-meta leading-4` 按 design.md §5 语义分流——标签/按钮/条目/chip → `text-label`（12/17）；metadata/time/count/农历 → `text-meta`（11/16）；`text-body leading-5` → `text-body`（13/22）；手机紧凑格休/班角标用 `.sg-calendar__dayoff`（11/600/1.1）；`CalendarSidebar.tsx` 保留删除（modify/delete 已解决）。 |
| `src/utils/uiItem118.test.ts`（新） | 10 条回归：纯函数（5–6 行格数 / 跨年区间 / 周标题 / 面板摘要）+ 双栏/常驻面板/默认今天/两级详情 + 格子信息量（无 chip / 无计数文案 / 角标槽位）+ 排版 token/尺寸 + 一屏/移动端降级。 |
| `src/utils/uiItem113.test.ts` / `uiItem109.test.ts`（校准，不删断言） | Item 113：D1/D2 由「点主视图空白关闭侧栏」校准为「面板常驻 + 点日期立即切换」；C1 由「图标 + 数量/`+n`」校准为「只图标 + `+` 图标 + 数量只在 title/aria」。Item 109-B3 由「日历侧栏共用抽屉宽度 token/手柄」校准为「常驻固定 320px（300–360）面板」。 |
| `scripts/verify-item118-cdp.mjs`（新） | 无依赖 CDP 实测脚本（PC 1440×900 + 手机 390×844，15 张截图 + `metrics.json`）。 |
| `docs/object-ui-contract.md` | §4.4 日历滚动容器行、§12.4 图例条目跳转、§12.6 全量重写为 Item 118 口径。 |
| `docs/design/ui-item118-shots/`（新） | 15 张截图 + `metrics.json`。 |

---

## 2. 逐条对照 Owner 规范（实测证据，均出自 `metrics.json` 与截图）

### 规范 1 — 页面整体：左主右辅双栏 + 常驻 320px 当日详情面板

| 要求 | 实测证据 |
| --- | --- |
| 顶部工具栏左 = 年月标题（16–20/600/1.3–1.4 单行）+ 上月/下月/今天 + 月/周切换 | 标题 `2026 年 12 月`：computed `16px / 600 / 21.6px(1.35) / whiteSpace: nowrap`，`lines: 1`，rect `107×22` 左对齐；`[data-calendar-nav-prev]` / `[data-calendar-nav-next]` / `[data-calendar-today-btn]` / `[data-calendar-tier]`（月/周）实测可用（`monthNav`：上一月 → `2026 年 11 月`、下一月 → `2026 年 12 月`、今天 → 12 月且选中 2026-12-31）。周视图工具栏标题 `2026 年 12 月 28 日 – 2027 年 1 月 3 日`，导航 aria 自动切 `上一周/下一周`（`weekTier`）。 |
| 工具栏右 = 筛选入口（可选）+ 统计计数（tabular-nums） | 右侧 = 图例（`CalendarLegend`，筛选/预览入口，9 个对象 icon）+ `[data-calendar-count]` `本月 16 项`：computed `11px/400/16px`（`text-meta` 新 meta 档），`tabular-nums`（`countFont.numeric = tabular-nums`）；周档显示 `本周 14 项`。 |
| 主日历区星期表头固定高 32–38px、与网格对齐、单行不换行（12/600/1.4 居中、字距 0） | `[data-calendar-weekdays]` 高度 **36px**（`h-9`，mobile 32px）；computed `12px / 600 / 16.8px(1.4)`；`wraps: false`；与网格同 `grid-cols-7`（面板左缘 x=1060 == 网格右缘 x=1060）。 |
| 月视图 7 列 × 5–6 行 | 2026-12（5 行月）：`data-calendar-rows=5`、**35 格**、单格 `132×153`；2027-05（6 行月）：`data-calendar-rows=6`、**42 格**（网格同为 `948×780`，行高自动均分）；两月网格 rect 同为 `948×780`（`y=104..884`）占满内容区。 |
| 当日详情面板固定宽 320px（300–360）**常驻**，不再点击弹出抽屉/遮罩 | `[data-calendar-detail-panel]` rect = `{x:1072, y:62, w:320, h:822, bottom:884}`，`{!isMobile && <CalendarDayPanel …>}` 无条件渲染（首屏未点击任何日期即存在；`desktop-1440-calendar.png`）。无关闭按钮 / 无拖拽手柄 / 不再监听点主视图关闭（`uiItem113.test.ts` D1 校准）。 |
| 面板顶部 = 选中日期标题（16/600/1.4，含日期+星期）+ 公历/农历摘要 + 节假日/调休标识 | 标题 `12 月 31 日 · 周四`：computed `16px / 600 / 22.4px(1.4)`；摘要 `农历冬月廿三`：`12px / 400 / 17.4px(1.45)`（`--sg-text-label`）；跨月 01-01：标题 `1 月 1 日 · 周五`、摘要 `农历冬月廿四 · 元旦`、头部 `[data-calendar-dayoff]="休"`（`desktop-1440-cross-month-0101.png`）。 |
| 面板中部 = 当日对象数据列表（按对象类型分组，承接格子文字与摘要） | 点 12-28 → `entryCount: 8`、`groupSpecs: [todo, event, clip, bill, contact, media]`，前 4 条 `核对十二月同步协议快照 / 续保车险并上传保单 / 整理报销凭证与发票 / 周四架构评审`（`desktop-1440-day-switch.png`）；分组头 computed `12px / 600 / 16.8px`；对象主标题 `13px / 500 / 19.5px(1.5)`、`-webkit-line-clamp: 2`（首屏今天条目「日历新规范验收：右侧当日面板复核」实测 2 行截断）；元数据 `12px / 400 / 18px(1.5)` + `tabular-nums`（`截止时间 · 今天 10:00`、`下次扣款日 · ¥1,280.00`）。 |
| 点击任意日期 → 选中态 + 面板**立即切换**为该日全部对象；默认选中今天 | 首屏 `selectedCells: ['2026-12-31']`（今天）、面板 day=2026-12-31、`dayoff/entryCount: 2`；点 12-28 → 面板 `day=2026-12-28`、8 条；选中格 `data-calendar-selected="true"`、`border-accent + bg-accent-soft/60`、日期数字 `text-accent`（截图中 12-31 今天与 12-28 选中有清晰层级差）。 |
| 当日无对象 → 面板空状态（13px/400） | 点 12-15 / 2027-05-01：`[data-calendar-detail-empty]` `这一天没有条目`，computed `13px / 400`（`emptyFont`，`desktop-1440-empty-day.png` / `desktop-1440-6rows-2027-05.png`）。 |
| 点对象条目 → 面板内二级详情（带返回，主视图始终留在日历），沿用既有详情渲染 | 点 12-28 待办 → `level=detail`、`object=item104_todo_1`、`backLabel=返回待办`、`detailTitle=核对十二月同步协议快照`、`stillOnCalendar=true`（`desktop-1440-entry-detail.png`：TodoDetailView 完整表单 + 状态/优先级/截止/备注/完成按钮）；点「返回待办」→ `level=list`、`entryCount=8`（`desktop-1440-detail-back.png`）。 |

### 规范 2 — 日期格子内部结构（严格控制信息量）

| 要求 | 实测证据（2026-12-28 / 2027-01-01 格） |
| --- | --- |
| 右上角绝对定位角标槽位「休」「班」（10–11/600/1.1–1.2 单字不换行），不挤压数字 | 2027-01-01：`badge="休"`，computed `11px / 600 / 12.1px(1.1)`，`badgeRect {x:764,y:736,w:19,h:12}` 位于格右上；日期数字 `numRect {x:717,y:790,w:10,h:19}` 居中 —— 两者零重叠；`dayoffCount=3`（01-01/02/03）。 |
| 中上部水平居中：公历日期数字（16/600/1.2 tabular-nums），第一视觉锚点 | `numFont: 16px / 600 / 19.2px(1.2)`，`numeric: tabular-nums`，`numRect` 水平居中于 132px 格（x=168..188，格 x=112..244）。 |
| 中下部居中紧随数字：农历日期或节假日名（11/400/1.35，居中单行省略，节假日优先） | 12-28：`二十`，`11px / 400 / 14.85px(1.35)`；12-22 `冬至`（tone solar-term）、12-25 `圣诞节`（tone festival）、01-01 `元旦`（tone holiday，`desktop-1440-cross-month-0101.png`）；`.sg-calendar__lunar` 为 `block truncate text-center`，`lunarCount=35`（5 行月全有）。 |
| 底部居中：对象图标组——**只图标**，不带任何说明文字/计数文案；数量仅 `title`/悬停/克制提示；无对象不占额外高度；多图标横向紧凑排列或折叠 `+`，不换行撑破 | 12-28：4 个类型图标（todo/event/clip/bill）w=20 无文字（`text: ""`），全部 `groupButtonsWithText: 0`、`cellGroupsHaveText: false`；`title="待办 · 3 条"` 等；溢出为 `+` 图标（`overflow.text=""`，`title="还有 2 类共 8 条"`，w=20）+ `overflowX: false`（不撑破格）；无对象日（如 12-23）无 icon 节点、日期数字+农历仍垂直居中；`.sg-calendar__entry-meta` 等不参与格内。 |
| 悬浮某类型图标仍可预览该类型当日全部条目（保留 item 104 能力） | hover 12-28 待办图标 → `[data-calendar-cell-popover="2026-12-28::…todo:1"]` 打开，`entries: 3`：`核对十二月同步协议快照 12-28 09:00 / 续保车险并上传保单 12-28 10:30 / 整理报销凭证与发票 12-28 23:59`；移开自动关闭（`popoverClosed.open=false`，`desktop-1440-hover-preview.png`）。点类型图标 → 面板类型筛选 `filter=…todo:1`、`entryCount: 3`，点「当日全部」→ 8 条（`desktop-1440-type-filter.png`）。 |

### 规范 3 — 右侧面板排版

| 要求 | 实测 computed |
| --- | --- |
| 面板日期标题 16/600/1.4 | `16px / 600 / 22.4px` |
| 分组标题（对象类型名）12–13/500–600/1.4 | `12px / 600 / 16.8px`（`.sg-calendar__group-title`） |
| 对象主标题 13/500/1.5 最多 2 行截断 | `13px / 500 / 19.5px` + `webkitLineClamp: 2` |
| 摘要/元数据 11–12/400/1.45–1.5（时间/来源/金额 tabular-nums） | 面板头部摘要 `12px / 400 / 17.4px(1.45)`；条目元数据 `12px / 400 / 18px(1.5)` + `tabular-nums`（均走 `--sg-text-label`） |
| 换字体栈 / 新配色校验（item 117 生效） | 全量文本 `fontFamily` 首项 = **Inter**（`-apple-system` 为旧栈）；浅色 `text-ink rgb(34,34,34)` / `text-ink-muted rgb(110,110,110)`（AA 安全值 #6E6E6E）/ accent `rgb(150,104,31)`（#96681F）；深色 `body bg rgb(17,17,17)`（#111）、面板 `rgb(25,25,25)`（#191919）；日历无语义字号档漂移（实测：16/600、13/500、12/400·600、11/400·600）。 |

### 规范 4 — 交互与状态

| 要求 | 实测证据 |
| --- | --- |
| 选中态 / 非本月日期弱化层级 | 选中：`border-accent bg-accent-soft/60` + 日期数字 accent；非本月（如 11-30、01-01..03 在 12 月网格内）：整格 `opacity-45`（截图中明显弱化）。 |
| 移动端降级（下方抽屉 / Tab，格子仍只放图标不放说明文字） | 手机 390×844：不渲染右侧面板（`panel: null`），紧凑月历 42 格 `52×44` + 底部 `MobileSheet`；`groupButtonsWithText: 0`、`cellGroupsHaveText: false`。点 12-28 → Sheet「12月28日 · 周一8 项」8 行（`mobile-390-day-sheet.png`）；点待办图标 → Sheet「待办 · 12月28日周一」3 行 + 「当日全部」（`mobile-390-type-sheet-todo.png`）；当日议程默认跟随今天（`agendaRows: 2`）；`mobile-390-calendar.png` / `mobile-390-calendar-grid-zoom.png`。 |

### 规范 5 — 一页视图（1440×900 整月 + 右侧面板一屏不滚动，5/6 行都占满，无双滚动条）

| 检查 | 实测 |
| --- | --- |
| 页面滚动 | `docScroll {scrollH:900, clientH:900, scrollW:1440}`；`main {scrollH:900, clientH:900, overflowY:'hidden'}`；无横向溢出。 |
| 网格 / 面板落位 | 网格 `{x:112,y:104,w:948,h:780,bottom:884}`；面板 `{x:1072,y:62,w:320,h:822,bottom:884}`；底边均 = 内容区底边 884（`main py-4`）。面板列表内部滚动：`todayPanelList {scrollH:753, clientH:753}`（内容少于视口时不出现滚动条；12-28 8 条时列表内部滚动，页面仍不滚）。 |
| 6 行月（2027-05） | `rows=6`、`cellCount=42`、网格 rect 仍 `948×780`（`bottom=884`）、面板 `bottom=884`、`docScroll 900/900`、`main overflowY: hidden`（`desktop-1440-6rows-2027-05.png`）。 |
| 周视图 | 工具栏标题 + 周网格（自带导航隐藏）+ 面板常驻；`onePage: true`（`desktop-1440-week.png`）。 |
| 深色主题 | 切深色：`html.dark=true`、`body bg rgb(17,17,17)`（#111）、面板 `rgb(25,25,25)`（#191919）、选中格 oklab accent-soft/60、`onePage: true`（`desktop-1440-dark.png`）。 |

---

## 3. 与既有规范的匹配（item 117 `design.md` v1.1 已合入，merge `7819467`）

- **字号映射（语义 token，不写死档位）**：
  | 日历元素 | 规范 | CSS token（item 117） | 实测 computed |
  | --- | --- | --- | --- |
  | 工具栏年月/周标题、面板日期标题 | 16/600/1.35–1.4 | `--sg-text-strong` | 16 / 600 / 21.6（1.35）/ 22.4（1.4） |
  | 日期格公历数字 | 16/600/1.2 | `--sg-text-strong` | 16 / 600 / 19.2（1.2） |
  | 星期表头 | 12/600/1.4 | `--sg-text-label`（12/17） | 12 / 600 / 16.8 |
  | 农历/节假日名 | 11/400/1.35 | `--fs-11` | 11 / 400 / 14.85 |
  | 休/班角标（桌面格 + 手机紧凑格） | 11/600/1.1–1.2 | `--fs-11` + `.sg-calendar__dayoff` | 11 / 600 / 12.1 |
  | 面板分组标题 | 12/600/1.4 | `--sg-text-label` | 12 / 600 / 16.8 |
  | 对象主标题（2 行截断） | 13/500/1.5 | `--sg-text-body`（13/22） | 13 / 500 / 19.5，`line-clamp 2` |
  | 面板摘要 / 条目元数据 | 12/400/1.45–1.5 | `--sg-text-label` | 12 / 400 / 17.4；12 / 400 / 18 + tabular-nums |
  | 空状态 | 13/400 | `--sg-text-body` | 13 / 400 |
- **旧档清理**：日历模块（`Calendar.tsx` / `GlobalCalendarView.tsx` / `CalendarCellGroups.tsx` / `CalendarDayPanel.tsx` / `WeekGrid.tsx`）已无 `leading-4/leading-5` 旧行高工具类，无 `text-display/hero/section/brand` 大标题档，无旧 10/17/22/28 内容档（`uiItem118.test.ts` 118-D1 锁定）；旧 `text-meta leading-4` 按 design.md §5 分流——按钮/标签/条目/chip → `text-label`（12/17），metadata/time/count/农历 → `text-meta`（11/16），正文类 → `text-body`（13/22）。
- **字体栈 / 配色**：继承 item 117（`--font-sans` Inter 起头；浅色 `#222/#6E6E6E/#96681F`、深色 `#111/#191919`），实测见 §2；日历只引用语义类（`text-ink / text-ink-muted / text-accent / bg-surface / bg-surface-muted / bg-accent-soft / border-line / border-accent`），未硬编码新色值。
- **行高/字距**：按 Owner 规范写入日历专属 CSS（`.sg-calendar__*`），字距 `letter-spacing: 0px`（computed `normal` = 0 字距）。
- **对象色/图标**：沿用 `SPEC_CALENDAR_VISUAL`（icon + accent，与图例/对象色同源，`uiR12HomeBreathing.test.ts` 仍通过）；农历/节气/节假日/休班数据全部来自 `@shiguang/core` 既有 `calendarDayInfo`。
- **无障碍**：日期格为原生 `<button>`（`aria-pressed` / `aria-label`）、类型图标 `<button>`（`aria-haspopup/expanded/controls` + `title`）、面板条目 `<button>`、返回为原生按钮；键盘 Tab / Enter / Esc 可达（Esc 回落今天 / 关闭移动 Sheet）。
- **零新依赖**：仅用现有 React 19 + Tailwind 4 + `lucide-react`（新增 `ChevronLeft/Right`、`Plus` 均为既有依赖图标）。

---

## 4. 质量门禁

- `pnpm check`（`tsc --noEmit` + 全部单测 + `vite build` + `esbuild server.ts`）：全绿（`tests 1620 / pass 1601 / fail 0 / skipped 19`，19 条为 AI 真实端点不可达自动 skip；含 item 117 新增 `uiItem117.test.ts` 与日历 `uiItem118.test.ts` 10 条，校准 `uiItem113.test.ts` / `uiItem109.test.ts` 与 item 117 对日历旧断言的更新）。
- `pnpm build`：通过（dist + server.js 生成）。
- 浏览器实测（item 117 token 合入后重跑）：`scripts/verify-item118-cdp.mjs` 全部步骤 exit 0，输出 `docs/design/ui-item118-shots/metrics.json` + 15 张截图（已覆盖 item 117 新配色/Inter 字体栈）。

## 5. 遗留项 / 说明

1. **面板底部「快速新建当前日期对象」入口**（Owner 规范标注「可选」）：未实现——需要 App 级创建对象回调（`ObjectFormModal` / `handleCreateObject` 接线），本次按约束不改 `App.tsx` 导航骨架；可作为后续 item 的独立小需求。
2. **独立「视图设置」入口**：工具栏右侧以图例（筛选/预览）+ 统计计数承担，未单独加设置面板（Owner 规范标注筛选入口可选）。
3. **item 117 已合入**（merge `7819467`）：design.md v1.1 token（`--fs-11..20`、`--sg-text-meta/label/body/strong`、Inter 字体栈、深浅新配色）已生效；日历语义字号已全部换到新 token（`var(--fs-11)` 无回退值），旧行高工具类清零，CDP 实测确认 Inter 与新配色渲染。
4. **日历面板不再与对象详情抽屉共享可拖宽度**（Item 109 宽度模型）：按 Owner 新规范固定 320px（300–360）；`uiItem109.test.ts` B3 已校准为固定宽面板契约。
5. **手机紧凑月历仍渲染 42 格**（沿用 Item 113 一页 44px 高契约），桌面月历按 5–6 行自适应（12 月 5 行 35 格）。
