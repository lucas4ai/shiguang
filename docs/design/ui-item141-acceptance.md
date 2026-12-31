# Item 141 验收报告 — v3.0 阶段 5 · 日历交互补齐（右键 / 键盘 / 周视图 / 右栏核对）

> **基线**：本地 `main fe038c9`（item 139 合并点）。
> **范围**：只改日历相关（`src/features/GlobalCalendarView.tsx`、`src/features/calendar/*`、`src/components/calendar/*`、`src/features/event/weekLayout.ts`、`src/index.css` 日历专属段、日历测试 / 验收脚本 / 文档）；**未改 DetailPanel 共享层**（`DetailScaffold.tsx` / `DetailPanel*.tsx` / `DetailPanelResizer.tsx` 0 改动）。
> **规范**：`docs/design/design.md` §25（§25.3 键盘/右键/Esc/焦点、§25.6 周视图）、§29.3、§31 P1-4 已先行更新。
> **实测**：`scripts/verify-item141-cdp.mjs`（自包含：随机独立端口 + 隔离 `SHIGUANG_DATA_DIR` 临时目录，不触碰 3000 与 `~/.shiguang/data`）→ **44 / 44 assertions passed**，20 张截图 + `metrics.json` 存 `docs/design/ui-item141-shots/`。

---

## 1. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/components/calendar/calendarAdapter.ts` | 新增纯函数：`moveCalendarDayKey` / `isCalendarDayMoveKey`（←→ ±1 日、↑↓ ±7 日、Home/End 行首尾、PageUp/PageDown 换月夹月末）、`formatMoneyCompact`（`¥1,280` / `¥12.50` / `¥1.2 万`，§22.8） |
| `src/components/calendar/Calendar.tsx` | 日期格右键（`contextmenu` → 聚焦 + 选中 + 展开面板，`preventDefault`）；方向键网格导航（跨月自动翻页并保持焦点；面板展开时焦点与选中日同步）；aria-label 升级为 `{YYYY-MM-DD} 周X · N 项`（§25.3 / §29.5）；移除网格内私自的 Esc 清空与 ArrowLeft/Right 换月（Esc 层级收归页面统一：弹层 > 二级详情 > 面板 > 日历）；`T` 今天保留 |
| `src/features/calendar/CalendarCellGroups.tsx` | 桌面类型图标 / `+` 溢出 / 预览条目、手机紧凑类型图标 / `+` 溢出均加 `contextmenu` = 点击 + 聚焦 + `preventDefault` |
| `src/features/calendar/CalendarDayPanel.tsx` | 面板条目右键 = 进入二级详情；面板内 `Tab` 首尾循环（焦点陷阱，含 Shift+Tab 反向；`defaultPrevented` 判断） |
| `src/components/calendar/WeekGrid.tsx` | 首屏工作时段锚点 `data-week-time-axis`；列宽实测（ResizeObserver `<120px` → 窄列去行内图标 + `px-0.5`）；事件块两行可读（标题 14/500 + `时间 · 地点` 12/400 tabular，title 全文 `标题 · 时间 · 地点`，≥64px 允许 `line-clamp-2`）；事件块 / 全天条右键 = 点击；账单 chip 金额缩写 |
| `src/components/calendar/CalendarMarks.tsx` | `BillDueBadge` 可见文案 `¥1,280`（+N）不再拼「到期」被截成 `¥1,280.0…`；语义保留在 `title` / `aria-label`；账单 chip 右键 = 点击 |
| `src/features/GlobalCalendarView.tsx` | 周视图滚动容器：`scrollTop` 跨月↔周保留 + 首次进入自动滚动工作时段（今天在周内 → `max(08:00, now−1h)`，否则 `08:00`，`min(target, maxScroll)`）；触发元素记录 + 面板关闭后焦点归还（点空白关闭不回收）；`DayItemRow` 右键 = 点击 |
| `src/features/event/weekLayout.ts` | `weekInitialScrollMinute(nowMinutes, todayInWeek)` + `WEEK_WORK_START_MIN = 480` 纯函数 |
| `src/index.css` | 日历专属段新增 `.sg-week-block__title`（14/500）、`.sg-week-block--compact`（12/500）、`.sg-week-block__meta`（12/400 tabular） |
| `src/utils/uiItem141.test.ts` | 新增 11 条回归断言（规范 / 右键 / 键盘纯函数与事件 / Esc 与焦点归还 / 周视图 / 金额缩写 / 右栏同源 / 图例 0 残留） |
| `src/utils/uiItem124.test.ts` | 校准 1 条 aria-label 断言（`查看 MM月DD日的清单` → §25.3 的 `{日期} 周X · N 项` helper），不删不变量 |
| `docs/design/design.md` | §25 引言补 Item 141 注记；§25.3 右键覆盖面 + 键盘明细 + Esc 层级 + 焦点归还 + 面板 Tab 陷阱；§25.6 首屏滚动公式 / 事件块两行与窄列 / 账单缩写可见文案；§29.3 日历行；§31 P1-4 标「Item 141 已关闭」 |
| `scripts/verify-item141-cdp.mjs` + `docs/design/ui-item141-shots/` + 本报告 | 实测脚本 / 20 张截图 / `metrics.json` / 验收报告 |

> 未改 `DetailScaffold` / `DetailPanel*` / `DetailPanelResizer` / `ObjectWorkspace` / 其它对象视图 / 设置 / 记录 / 左栏 / 移动端非日历部分。

---

## 2. 逐条实测（`verify-item141-cdp.mjs`，44/44 通过）

### 2.1 右栏与 §23 同源核对（Item 128 复核）

| 断言 | 实测 |
| --- | --- |
| 宽度 | `cssWidth = 400px`；`--sg-calendar-day-panel-w` 解析为 `min(400px, 40vw)`（与对象侧栏共享 `--sg-detail-drawer-w` / `shiguang_detail_panel_width`） |
| 对齐 | 与月历卡 `topDiff = 0`、`bottomDiff = 0` |
| 顶栏 | `height = 44` / `minHeight = 44px` / `padding-left 16` / `border-bottom 1px`；关闭按钮文案「关闭」12/17/500，`aria-label="关闭当日详情"` |
| 正文 | `padding 16px` / 分组间距（row-gap）`24px` / 圆角 `16px` / 1px hairline / `--sg-shadow-popover` |
| 排版 | 面板标题 16 / 600 / 24；meta 12 / 400 / 17 tabular；分组标题 12 / 600 / 17；条目 14 / 500 / 21；条目 meta 12 / 400 / 18 tabular；条目行 min-height 32 / 圆角 4 |
| 同源对照对象侧栏 | 投影（box-shadow）与对象抽屉**同一字符串**；顶栏 minHeight / paddingLeft、正文 padding、关闭按钮文案、`data-detail-panel-resize` 手柄全部一致（并排截图 `pc-1440x900-object-sidebar.png`） |
| 图例残留 | `[data-calendar-legend]` / `CalendarLegend` = 0 |

### 2.2 右键（`contextmenu` 全部 `defaultPrevented = true`，不弹浏览器原生菜单）

| 场景 | 实测结果 | 截图 |
| --- | --- | --- |
| 右键日期格 | 聚焦该格 + 选中该日（`data-calendar-selected = 今天`）+ 展开当日面板（`day-list`）；`contextmenu.defaultPrevented = true` | `pc-1440x900-right-click-date.png` |
| 右键类型图标 | 聚焦 + 展开面板并按该类型筛选（`data-calendar-day-type-panel = spec`、「当日全部」清除按钮在） | `pc-1440x900-right-click-type-icon.png` |
| 右键面板条目 | 聚焦 + 进入该对象二级详情（`data-calendar-detail-level = detail`） | `pc-1440x900-panel-detail.png` |
| 右键周视图事件块 | 聚焦 + 展开面板并进入该对象二级详情（`detail-object = item141_event_1`） | `pc-1440x900-week-panel-open.png` |
| Esc / 点空白关闭 | 点主视图空白 → 面板关闭；`Esc` 层级：二级详情 → 当日列表（面板仍开）→ 再 Esc 关闭并清选中态；关闭后 `document.activeElement` 回到触发日期格 / 类型图标 | — |
| 右键实现覆盖面（静态断言） | 日期格（桌面/手机/回落）+ 类型图标（桌面/手机）+ `+` 溢出（桌面/手机）+ 预览条目 + 面板条目 + 周视图事件块 / 全天条 / 账单 chip + 手机当日议程条目均 `preventDefault` | `uiItem141.test.ts` 141-B1/B2 |

### 2.3 键盘可达

| 键位 | 实测结果 |
| --- | --- |
| `Enter`（日期格） | 打开面板（= 点击），`data-calendar-selected = 今天`，`aria-pressed = true`，焦点留在日期格 |
| `aria-label` | `2027-01-01 周五 · 8 项`（桌面 + 手机同 helper，格式 `{日期} 周X · N 项`） |
| 焦点环 | 日期数字圆 `box-shadow` 非 none（`--sg-shadow-focus` = 2px accent 50%）；CSS 断言同源 token |
| `→` / `↓` | `ArrowRight` 焦点 +1 日（`2027-01-02`）且选中日与面板同步；`ArrowDown` 焦点 +7 日（跨月自动翻页保持焦点，选中同步） |
| `Home` / `End` | 行首（周一）/ 行尾（周日） |
| `PageDown` / `PageUp` | 下一月同日（自动翻页 + 焦点保持 + 选中同步）/ 回上一月同日；月末夹到当月最后一天（纯函数：`2027-01-31 PageDown → 2027-02-28`） |
| `Esc` | 关闭面板（闭态按下不改选中/不展开）；关闭后焦点留在/归还触发格 |
| 面板 `Tab` | 焦点陷阱：末个可聚焦元素 `Tab` → 第 1 个（索引 0）；第 1 个 `Shift+Tab` → 末个；`defaultPrevented` 时不重复接管 |
| 工具条 / 档位 / 类型图标 | 原生 `<button>`；档位 `role="tablist"` + `role="tab"` + `aria-selected`；上一/下一 `aria-label`；类型图标 `aria-label` 保留；拖拽宽手柄沿用共享 `role="separator"` + `aria-valuenow/valuetext/keyshortcuts` |

### 2.4 周视图可用性（R31 P1-4 → 关闭）

| 项 | 实测 |
| --- | --- |
| 首屏滚动公式 | `weekInitialScrollMinute`：今天在周内 → `max(08:00, now−1h)`；不在周内 → `08:00`；深夜（00:06）取 08:00。1440×900 实测 `scrollTop = 437`（`min(目标 466, 最大可滚动 437)` 贴底 → 有效顶部时刻 07:23，08:00 位于可视区顶部 ≈35px）；`1440×700` / `1024×640` 内容更高 → 精确顶对齐 |
| 14–16 点事件 | 「周视图可用性走查」14:00–16:00 块完整落在滚动视口内（`h = 96`，可见）；`pc-1440x900-week.png` |
| 事件块两行 | 标题 14/500 + `时间 · 地点` 12/400 tabular（如 `14:00–16:00 · 会议室 B`）；`title` 全文 `标题 · 时间 · 地点` + `aria-label`；≥64px 块允许标题 2 行（`line-clamp-2`） |
| 窄列（面板展开 ≈ 95px） | 列宽 95.1px，行内图标移除（`narrowBlocks = 5/5`）、内边距收紧；2h 块标题折两行「周视图可用性 / 走查」；1h 块「日历数字档…」+ 时间行完整，`title` 全文保留；无裸文本裁切（`truncatedWithoutTitle = 0`） |
| 全天行账单金额 | 可见文案 `¥1,280`（不截断、无小数点），`title = 平安车险续费 · ¥1,280.00`；`+N` 合并多笔 |
| 切换月↔周保留 `scrollTop` | 周视图 `scrollTop = 300` → 切月 → 切回周：`scrollTop = 300`（首次进入才自动定位） |
| 1440×900 / 1440×700 / 1024×640 面板展开 | 7 列全可见（`colsVisible = 7`）、块不越列、`panelVsMainOverlapPx = 0`、`onePage = true`、`noHorizontalOverflow = true`、`truncatedWithoutTitle = 0`；列宽分别 95.1 / 95.1 / 63.1px（1024 面板 400 展开时接近最小可读宽 64，块仍带 `title` 全文与时间行） |

### 2.5 布局与主题（回归不劣化）

| 视口 | 实测 |
| --- | --- |
| 1440×900 月默认 | 35 格 5 行、7 列、`maxOverlapPx = 0`、`clippedParts = 0`、`onePage`、无横向溢出、无面板（closed）、无图例 |
| 1440×900 月展开 | 面板 400×684、7 列全可见、`cellsCoveredByPanel = 0`、`selectedVsPanelOverlapPx = 0`、`onePage`、无横向溢出 |
| 1440×700 / 1024×640 月默认 + 展开 | 7 列零遮挡、`overlapPx = 0`、`clippedParts = 0`、`onePage`、无横向溢出 |
| 深色主题 1440×900 | 月默认 / 月展开 / 周视图均一页、无横向溢出、7 列、overlap 0；截图 `pc-1440x900-dark-*.png` |
| 手机 390×844（浅 / 深） | 紧凑月历 42 格 + 点日期底部 Sheet（8 条当日条目，不渲染右栏 / `panelPresent = false`）；`aria-label = 2027-01-01 周五 · 8 项`、`aria-pressed = true`；一页、无横向溢出；深色 42 格一页 |

### 2.6 截图 / 证据

- `docs/design/ui-item141-shots/metrics.json`：全部断言 + 逐视口 metrics（含 `weekFirst.expected`、`panelShell`、`objectSidebarShell`、`weekOpenPanel.blockTwoLine` 等）。
- 20 张截图（浅 / 深、PC 1440×900 / 1440×700 / 1024×640、手机 390×844、右键态、面板展开、周视图 + 面板窄列）。

---

## 3. 工程校验

| 项 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过 |
| `pnpm build` | 通过（vite build + server.js 打包） |
| 日历 / utils 相关单测 | `src/utils/*.test.ts` + `src/components/calendar/*.test.ts` + `GlobalCalendarView.range.test.ts` + `weekLayout.test.ts`：**678 / 678 通过**（含新增 `uiItem141.test.ts` 11/11） |
| `pnpm check`（全量单测） | 1768 项：**1748 pass / 1 fail / 19 skipped**；唯一失败 = **既有基线问题（非本项引入）**：`src/features/event/eventSchema.test.ts`「时间桶派生（今天 / 即将 / 已过）与 filter 取值一致」——该断言依赖真实系统时钟（`filterOnlyFields.time_bucket.display` 调 `eventTimeBucketOf(obj)` 未接 `ctx.now`），在基线 `fe038c9` 上跨过 2026-12-31 后即失败（现在系统日期 2027-01-01）。本项按范围约束未改 eventSchema / DataView 共享层，遗留见下。 |
| CDP 验收 | `node scripts/verify-item141-cdp.mjs`：**44 / 44 passed**（自包含隔离实例） |

---

## 4. 遗留 / 后续

1. **既有基线测试时钟依赖**（交阶段 8 收尾 / 日程 schema 归属）：`eventSchema` 派生字段 `time_bucket.display` 未消费 `ctx.now`，导致全量 `pnpm check` 在 2027-01-01 之后恒有 1 条失败；与本项（日历）无关，需在 `eventSchema` 或 `dataViewModel/fieldDisplay` 透传 `ctx.now` 后校准该断言。
2. 1024×640 周视图 + 面板 400 展开时列宽 63.1px（块 60px），1h 事件标题单行仅可辨 2–3 字 + 时间行，均带 `title` 全文（规范最小可读宽 64；如需进一步可读需调整面板在 1024 的覆盖层策略，属阶段 4 P1-5 口径）。
3. 周视图 1440×900 首屏因内容高度不足贴底（08:00 位于顶部 ≈35px 而非 0px）——已写入 §25.6 公式 `min(target, maxScroll)`；如需严格顶对齐可加底部滚动余量（不改一页不滚动前提）。
