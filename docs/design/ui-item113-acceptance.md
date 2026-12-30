# Item 113 · 手机日历补齐信息 + 日历侧栏点主视图口径（R29 P0-3 / P2-2 · B2 / B8）

> 基线：本地 `main` `bc7cff2`（branch `lucas4ai/mobile-calendar`）。范围仅：`src/components/calendar/*`、`src/features/calendar/*`、`src/features/GlobalCalendarView.tsx`、`src/index.css`（仅日历紧凑格热区 / 触摸目标例外段）、回归单测与验收脚本/文档。
> 未触碰 `ObjectWorkspace` / `DetailPanel` / `TaskDetailView` / `IdeaDetailView` / `MediaView` / 侧边栏通用 CSS（item 112）、`App.tsx`（item 114）、待办 / 表格（item 115）。

## 1. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/features/calendar/calendarEntry.ts` | 新增纯函数 `compactCalendarLabel`（手机格内文案压缩 ≤2 字：`圣诞节→圣诞`、`端午节→端午`、`清明节→清明`、`平安夜→平安`、`万圣节→万圣`、`闰六月→闰六`；≤2 字与 `休/班` 原样）。 |
| `src/components/calendar/calendarAdapter.ts` | 新增 `COMPACT_CELL_TYPE_BUDGET`（48px）+ `sliceCompactTypeGroups`（按像素预算贪心收纳「图标 12px + 数量徽标 + `+n`」，保证 390px 下 7 列 52px 格内不溢出）。复用既有 `groupEntriesBySpec` / `sliceSpecGroups`。 |
| `src/features/calendar/CalendarCellGroups.tsx` | 新增 `CalendarCellGroupsCompact`（手机类型图标行，无 hover Popover）：`data-calendar-type-group` / `data-calendar-spec` / `data-calendar-group-count` / `data-calendar-overflow`，图标 12px + `>1` 条时 10px 数字徽标（`.sg-text-2xs` 数字徽标例外）+ `+n`；点击类型 → 该类型当日条目、点击 `+n` → 当日全部。 |
| `src/components/calendar/Calendar.tsx` | 手机紧凑格重做（仍 `min-h-[44px]`，格高 44）：整格日期热区按钮（绝对定位 ≥44px）+ 行 1（h-5）日期数字 & 农历/节气/节日文案 & 休/班角标 + 行 2（h-5）类型图标行（无条目仍占位保证同行日期对齐）。`CalendarSource` 新增 `renderCompactDateLabel` / `renderCompactBadge` / `renderCompactCellContent` / `specLabelOf`，`renderDayPanel` 增加可选 `CalendarDayPanelContext { specUrn, clearSpec }`；内部 `mobileSpec` 状态把「点类型图标 → 该类型当日 Sheet」与 `selectedKey` 联动；Sheet 标题显示「类型 · 日期 · 周几」，并保留「关闭 / 遮罩 / 下滑」关闭。`renderDot` 保留为缺省回落（旧调用方兼容）。 |
| `src/features/GlobalCalendarView.tsx` | ① 新增 `CalendarCellDateLabelCompact`（带 `data-calendar-lunar-label` / `data-calendar-primary-tone` / `title=fullLabel`，12/16 `text-meta`）与 `CalendarCellDayOffBadgeCompact`（`data-calendar-dayoff`，紧贴文案不增高）；② `source` 注入紧凑格三件套 + `specLabelOf`；③ `renderDayPanel` 支持按 `specUrn` 过滤当日条目并渲染「类型 N 条 + 当日全部」头部；④ **P2-2 方案 A**：桌面日历侧边栏打开时挂捕获阶段 `click` 监听 —— 点主视图空白关闭侧栏（与 `ObjectDetailDrawer` 同口径：忽略主视图内按钮/输入/`[role=button]`/`[role=checkbox]`/`[data-object-row]`、侧栏内部、弹层、元数据抽屉、手柄拖拽/双击复原的合成 click），点其他日期/类型图标照常在侧栏切换当日内容；⑤ 月份/周锚点/档位清空选中改为按值比较（「今天」在已处于本月时仍能选中今日并打开当日清单）。 |
| `src/index.css` | 手机紧凑格热区：`main .sg-calendar [data-calendar-compact] [data-calendar-date]` 改整格绝对定位（移除旧 30px 固定宽高与 `::after` 外扩）；为紧凑格内类型图标/`+n` 按钮加 40×40 触摸目标兜底例外（`min-height: 20px; min-width: 0`），避免 52px 格宽下按钮相互遮挡。 |
| `src/components/calendar/calendarAdapter.test.ts` | 新增 `sliceCompactTypeGroups` 预算/溢出回归。 |
| `src/utils/uiItem113.test.ts`（新） | 8 条回归：文案压缩规则、12-22/12-25/01-01/12-28 数据来源、紧凑格结构/热区/字号、农历/节日/休班 data 属性、类型聚合复用与无 Popover、类型 Sheet 联动、P2-2 空白关闭口径 + 失焦先提交。 |
| `src/utils/uiMobile.test.ts` / `uiItem89v3.test.ts` / `uiItem76.test.ts` | 校准旧契约断言（手机紧凑格从 30px 圆 + 3px 色点 → 整格热区 + 农历/类型图标；当日清单条目统一走 `model.entriesForDay` 扁平列表）。 |
| `scripts/verify-item113-cdp.mjs`（新） | 无依赖 CDP 实测脚本（PC 1440×900 + 手机 390×844，截图 + `metrics.json`）。 |
| `docs/object-ui-contract.md` §12.6（新） | 写入平台日历交互口径（P2-2 方案 A + 手机紧凑格规则）。 |
| `docs/design/ui-item113-shots/`（新） | 10 张截图 + `metrics.json`。 |

## 2. 规则说明（手机紧凑格）

- **标签优先级**沿用 core `calendarDayInfo`：法定节假日名 > 农历节日 > 二十四节气 > 公历节日 > 农历日/月名。每格只显示优先级最高的一项。
- **文案长度**：中文 12px（`text-meta` 12/16）；格宽 390px 下 52px，为保证「日期 + 文案 + 休/班」不溢出，文案压缩到 ≤2 字（`compactCalendarLabel`）：
  - 以「节」结尾的 3 字名去掉「节」（圣诞节→圣诞、端午节→端午、清明节→清明、万圣节→万圣）；
  - `平安夜 → 平安`、`闰六月 → 闰六`（闰月月名取前两字）；
  - 原样保留：`廿二 / 二十 / 冬月`、`冬至`、`大暑`、`元旦`、`春节`、`休 / 班`。
  - 完整名称不丢：`[data-calendar-lunar-label]` 的 `title` 与单元格 `aria-label` 保留 `fullLabel`（如 `2026年12月25日 · 周五 · 农历冬月十七`；日历页 `aria-label` 另有类型计数）。
- **法定假 / 调休**：`休`（accent 淡底）/ `班`（muted 淡底）紧跟文案之后（`data-calendar-dayoff`），不新增行高；当日为法定假时日期数字改用主题色粗体（避免实心圆 + 文案 + 角标超宽）。
- **类型聚合图标**：沿用桌面同一份 `groupEntriesBySpec(entriesForDay(day), CELL_SPEC_ORDER)`；手机用 `sliceCompactTypeGroups` 按 48px 宽度预算收纳：图标 12px，同类型 >1 条时显示 10px 数字（`.sg-text-2xs` 纯数字徽标例外，>9 条显示 `9+`），余下类型折叠为 `+n`（n = 被折叠的类型数）。12-28 实测显示「待办(3) + 日程 + `+4`」，宽度 47px ≤ 52px，无溢出。
- **高度**：格高固定 44px（`min-h-[44px]`，≤48）：行 1 `h-5`（20）+ 行 2 `h-5`（20）+ 垂直居中留白 4px；整页 390×844 一页不滚动（`docScrollH=844=winH`）。

## 3. 实测证据（`scripts/verify-item113-cdp.mjs` → `docs/design/ui-item113-shots/metrics.json`）

环境：`pnpm build` → 隔离实例 `PORT=3261 HOST=127.0.0.1 NODE_ENV=production SHIGUANG_DATA_DIR=E:\Project\ORCA\workspace\shiguang\.qa-item113-3261`（不触碰 3000 / `~/.shiguang/data`），种子 `scripts/seed-item104-calendar.mjs`（17 条对象：12-28 全类型、12-22 冬至、12-25 圣诞节、01-01 元旦、12-30 今日 3 条）。

### 3.1 手机 390×844（P0-3）

| 检查 | 实测 |
| --- | --- |
| 一页不滚动 | `docScroll {scrollH:844, clientH:844, scrollW:390}`；`main {scrollH:803, clientH:803}`；无横向溢出 |
| 格数与格高 | 42 格，紧凑网格 `366×264`（12,127 → 378,391），单格 `52×44`（44 ≤ 48） |
| 农历/节气/节日 | `lunarCount=42`（42 格全有，12/16 `text-meta`）；12-22「冬至」（`tone=solar-term`）；12-25「圣诞」（`tone=festival`，title=`…圣诞节…`，完整名见 `fullLabel`）；12-28「二十」（`tone=lunar`）；12-30「廿二」 |
| 法定假 / 休 | `dayoffCount=3`：2027-01-01「元旦」+`休`（`tone=holiday`，title 含「元旦假期」）、01-02「元旦 休」、01-03「元旦 休」 |
| 类型图标聚合 | `typeGroupCount=8`、`overflowCount=1`；12-28：待办(3) 19px + 日程 12px + `+4` 13px，行宽 47px，`overflowX=false`；12-30：待办/日程/视觉 3 图标；12-22/12-25/01-01：各 1 个类型图标 |
| 点日期 → 当日清单 Sheet | tap 12-28 顶部日期区 → Sheet「12月28日 · 周一 · 8 项」，8 行（含生日/账单/3 待办/剪藏/日程/视觉）；`daySheetClosedByBackdrop` 点遮罩（195,25）→ `open:false` |
| 点类型图标 → 该类型全部 | tap 12-28 待办图标（19×20）→ Sheet 标题「待办 · 12月28日 周一」，头部「待办 3 条 + 当日全部」，3 行均为待办（核对同步协议 / 续保车险 / 整理报销） |
| 「当日全部」回退 | tap → Sheet 回到「12月28日 · 周一 · 8 项」8 行（类型面板消失） |
| 点 `+4` 溢出 | tap → 当日全部 8 行 Sheet |
| 跨月 01-01 | tap 2027-01-01 格 → Sheet「1月1日 · 周五 · 1 项 / 元旦假期行程确认」 |
| 今天按钮 | tap → `aria-pressed` 选中 2026-12-30，Sheet「12月30日 · 周三 3 项 今天」（修正了改前被月份 effect 清空的既有 quirk） |
| 月份切换 | 上一月 →「2026 年 11 月」，下一月回「2026 年 12 月」，`stillOnePage=true` |

截图：`mobile-390-calendar.png`、`mobile-390-calendar-grid-zoom.png`（2× 裁切：12-22 冬至 / 12-25 圣诞 / 01-01 元旦休 / 12-28 类型聚合）、`mobile-390-day-sheet-1228.png`、`mobile-390-type-sheet-todo.png`、`mobile-390-type-sheet-all.png`。

### 3.2 PC 1440×900 + 手机一致性（P2-2 方案 A）

| 检查 | 实测 |
| --- | --- |
| 桌面日历未回归 | 42 格 `179×116`，网格 `1280×717`（底 884 ≤ 900），`lunar=42`、`dayoff=3`、`typeGroups=10`；截图 `desktop-1440-calendar.png` |
| 点类型图标 → 侧栏一级 | 12-28 待办 → 侧栏「待办 · 12 月 28 日」3 条，仍在日历视图；`desktop-1440-sidebar-type-list.png` |
| 侧栏二级 + 编辑失焦先提交 | 点首条 → 详情，编辑备注为 `item113-blur-commit-marker`；真实鼠标点主视图空白（84,495）→ **侧栏关闭、仍在日历、`blurCommitSaved=true`（API 读回 notes 含 marker）**；`desktop-1440-sidebar-detail-editing.png` / `desktop-1440-sidebar-closed-by-main-click.png` |
| 点其他日期仍切换当日内容 | 重开类型侧栏 → 点 12-25 日期数字 → 侧栏变为「12 月 25 日 · 全部条目」1 条（`side=day`、`level=list`）；`desktop-1440-sidebar-switched-day.png` |
| 拖拽调和手柄不误关 | 拖拽左缘手柄 400→440，侧栏保持 open；双击复原回 400 仍 open |
| 再点空白关闭 | `sidebarGone=true`、`stillOnCalendar=true` |
| 手机一致性 | 手机无侧栏，走 `MobileSheet`：点遮罩（195,25）关闭当日/类型 Sheet（`daySheetClosedByBackdrop.open=false`、`sheetClosedAfterAll.open=false`）；与对象抽屉「点外部/遮罩关闭」口径一致 |

## 4. 命令验证

- `pnpm check`（`tsc --noEmit` + 全部单测 + `vite build`）→ 通过（见提交前执行记录）。
- `pnpm build` → 通过。
- `node scripts/verify-item113-cdp.mjs --base-url http://127.0.0.1:3261 --out docs/design/ui-item113-shots` → exit 0，产出 10 张截图 + `metrics.json`。

## 5. 遗留 / 说明

1. 手机紧凑格类型图标行为了 52px 格宽内的点击精度，热区为 20px 高（行高 20）宽度按图标实际宽度（19–23px / `+n` 13px）；日期点击已由整格 ≥44px 热区承接，若后续要放大类型图标热区需扩大格宽或改成组选择 Sheet。
2. 360px 宽度下节假日「2 位日期 + 元旦 + 休」一行会按 `truncate` 压缩（390 基准实测余量 5px）；<360 未纳入本轮基准。
3. MobileSheet 的 `onPointerDown` 在 `pointerType !== 'touch'`（桌面鼠标模拟手机）时会 `setPointerCapture`，导致鼠标点击 Sheet 内按钮被面板捕获；真机触摸（`pointerType=touch`）正常，验收脚本手机交互用 `Input.dispatchTouchEvent` 模拟真机，不改共享 `MobileSheet`（避免影响其他 item）。
4. 12-28 的「任务 / 笔记 / 灵感」提醒未落格属既有数据级字段配置行为（桌面与手机一致），不在本 item 范围。
