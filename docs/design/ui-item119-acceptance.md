# Item 119 验收报告：design.md 第二阶段 —— 表格规范落地 + 控件尺寸 + 页面标题 / 辅助字段语义扫尾

> 规范权威：`docs/design/design.md` v1.1 §4 表格规范 · §7 间距 / 圆角 / 控件尺寸 / 图标 · §3/§6 页面标题层级 · §5 辅助字段语义（14 项）。
> 基线：本地 main `d5b1a19`（item 117 design.md v1.1 全局 token / 基础层）。原则：ponytail（全走 primitive / semantic token，不新增字号 / 颜色档，零新依赖）。
> 浏览器实测：独立端口 `3279` + 隔离数据副本 `../.qa-item119-data-3279`（未触碰 `3000` / `~/.shiguang/data`）；PC 1440×900 + 手机 390×844，浅 + 深，18 张截图 + `metrics.json`，0 console error。
> 日历模块（`src/features/GlobalCalendarView.tsx` / `src/features/calendar/*` / `src/components/calendar/*`）**未改动**（item 118 并行重构）。

---

## 1. 结论摘要

| 项 | 结果（实测 after） |
| --- | --- |
| 表格规范（§4） | 全对象表格（待办 / 笔记 / 灵感 / 任务 / 剪藏 / 账单 / 日程 / 联系人 / 自定义，共用 `ObjectTable`）：表头 **高 38 / 左右 13 / 12px·600·行高 17px(1.4)·字距 0 / 颜色 light `#666666`（rgb(102,102,102)）· dark `#A0A0A0`（rgb(160,160,160)）**；行高 **46**（42–48 内）；主信息 **13/500** 单行省略 `text-overflow: ellipsis` + `title` 悬停全文；普通字段 **13/400**；日期 / 计数 / 重复规则列 **12/400 `tabular-nums`**；标签 **11/500 · 999px 胶囊** |
| 控件尺寸（§7） | 工具条 Tab / 筛选触发 **13px·500 · 高 32 · 左右 10px**；主操作按钮（新建）**13px·500 · 高 34 · 左右 12px**；单行 Input **13px · 高 34 · 左右 10px**；小按钮 `--control-height-sm` 28；手机保留 44/40 触控热区与 **输入 16px 平台例外**；AI / 多模态输入区（首页 full composer）**14px/400 · shell 高 156 ≥ 最小高 88px**（已声明 `min-height: 88px`）；底部单行 composer 13/400 |
| 图标与热区 | 工具条触发图标 **16px**、紧凑表格排序 / 拖拽 / 复选框图标 **14px**；checkbox 视觉 16px + `::after inset -8px` = **命中区 32×32**（手机 `::after -10px` 仍 40）；手机工具条 40 热区、分段 32 视觉 + 40 热区 |
| 页面标题层级（§3/§6） | 内容页主标题（笔记 / 剪藏 doc title）**18/600/1.35**；后台 / 列表大页主标题 **设置 / 待确认 / 检索 / 历史 / 回收站 20/600（20/28）**；设置外层区块标题 **16/600（16/24）**；弹窗标题 **16/600（新建笔记 16/24 600）**；抽屉标题 **16/24 600**；卡片标题 **14/21**；手机页头 20/28 600 |
| 辅助字段语义（§5） | 新增 `.sg-count`（Count 11/500 tabular-nums，用于对象计数 / 分组计数 / 待确认数 / 历史留痕数 / 侧栏计数）、`.sg-error-text`（Error 12/400）、`.sg-warning-text`（Warning 12/500）；Warning 文案补齐 500；Description（字段描述）11→12/400；Empty State 14/500+11 → **13/500 + 13/400**；Placeholder 随 13px 输入档；Table Header 12/600；Filter Label `.sg-field-label` 12/500；Tooltip 11/400；Keyboard Hint `.sg-kbd` 11/400 保持 |
| 间距 / 圆角 | 布局间距走 4/8/12/16/20/24/32（`--space-1..8` / `--sg-space-*`），紧凑弹层内微间距保留登记值 6px（`--sg-space-1-5`）；圆角收敛到 sm6 / md8 / lg12 / xl16 / pill999：Toast `10px→12px`、composer 拖拽层 `12px→rounded-lg`、勾选框 3px 保留（16px 小格装饰例外） |
| 回归 | `pnpm check` 全绿（`tsc --noEmit` + **1616 项单测全过** + `vite build`）；新增 `src/utils/uiItem119.test.ts`（6 组锁定）；旧测试按新口径校准（不删断言：uiItem76 / uiItem89v3 / uiItem105 / uiR10 / uiR12Table / uiR17 / uiR18） |

---

## 2. 改动清单

**Token 与基础层**
- `src/index.css`
  - 新增表格工具类 `.sg-table-head-cell`（高 38 / padding-inline 13 / 12/1.4/600 / 字距 0 / secondary）、`.sg-table-cell`、`.sg-table-row`（高 46）。
  - 新增 §5 语义类 `.sg-count`（11/500 tabular-nums）、`.sg-error-text`（12/400 danger）、`.sg-warning-text`（12/500 warning）。
  - 新增 §7 工具类 `.sg-control-sm/md/lg`（`min-height: --control-height-sm/md/lg`）与 `.sg-checkbox::after`（`inset: -8px` → 32×32 命中区）。
  - `.sg-composer-shell[data-variant='full'] { min-height: 88px }`（AI 输入区最小高）。
  - 移动断点：`.sg-composer-shell .sg-composer-textarea, .sg-composer-shell .sg-composer-mirror` 同走 16px 平台例外（与 full 变体桌面 14px 对齐镜像度量）；紧凑 iOS 分段 `font-size 11→13/22`（Tab 13/500，保留 32 视觉 / 40 热区、左右 10px）。
  - 删除旧 Item 89 v3 冲突规则：`[data-object-table] tbody td { height: 40px }`、`tbody td:first-child { ink/500 }`、`thead th { ink-muted }` → 改为 `thead th { color: --sg-ink-secondary }`（design.md §4.1）。
  - `.sg-search-field` 桌面高 `32→--control-height-lg 34`。
  - 桌面工具条按钮左右内边距不再被统一压回 6px（回到 token 10–12px）。
- `src/design/designTokens.ts`：`OBJECT_SPACING` 表格 token（`tableCellX: px-[var(--table-header-px)]` / `tableCellY: py-[10px]` / `tableHeadY: h-[var(--table-header-height)]` / `tableRowY: h-[var(--table-row-height)]`）；新增 `TABLE_TEXT`（header / primary / body / meta / tag / empty）与 `CONTROL_HEIGHTS`（sm/md/lg → `--control-height-*`）；`CONTROL_TOKENS` 改 13/500·32（trigger / option）、单行 Input 34（field）；`DENSITY.button` primary 13/34/px12、secondary 13/32、icon 32×32；`DESIGN_TYPE_SCALE.composerInput` → `text-title`（14）、`emptyTitle/emptyDesc` → 13。
- `src/design/uiKit.ts`：`UI_BUTTON.size` xs 12/28/px8 · sm 13/32/px10 · md 13/34/px12；`iconSize` 28/32/34；`UI_INPUT` 13/34/px10；`UI_TABS.trigger` 13/500/32；移除 base `leading-4`（行高交给字号档）。
- `src/components/shared/objectTableModel.ts`：新增 `isMetaCellColumn`（数值/日期 + 循环/重复/参与者/产物/日志）与 `columnCellToneOf`（`primary | meta | body`）。

**表格（全对象）**
- `src/components/shared/ObjectTable.tsx`：行挂 `.sg-table-row`；表头走 `TABLE_TEXT.header` + `OBJECT_SPACING.tableHeadY`；单元格按 `columnCellToneOf` 输出主信息 13/500 / meta 12/400 tabular / 普通 13/400；空表占位 13/400；排序 / 拖拽图标 14px，拖拽手柄 32×32 热区、排序按钮高 32；空态 / 状态 / 分类 chip 语义（Status / Category 11/500）。
- 各对象视图列渲染：待办（截止 / 子任务 / 循环）、笔记（字数 / 更新时间）、灵感（更新时间）、任务（产物 / 日志 / 更新时间）、账单（扣款日）、日程（时间 / 循环 / 参与者）、剪藏（收藏于）、联系人（生日）由 `text-meta`（11）→ `text-label`（12）；表格内 Pin / Repeat / Cake 图标 14px。
- 新增种子 `scripts/seed-item119.mjs`（带截止 / 子任务 / 循环 / 标签的待办样张）。

**控件 / 按钮 / 输入（共用 token 自动生效 + 定点校准）**
- `ObjectPageShell`（工具条等高占位 32、计数 `.sg-count`）、`ListTools`（图标 16、计数 500）、`TableConfigControl`（图标 16）、`FilterSelect`（内边距对齐）、`UnderlineTabBar`（Tab 13/500/32、图标 16）、`SearchInput`（清空按钮 32×32）、`QuickAddShell`（提交 34、更多字段 32、错误 `.sg-error-text`）、`ObjectQuickAdd` / `TodoQuickAdd`（单行输入 13/34）、`ScopeComposer`（检索徽标图标 14）、`CaptureComposer`（full 输入 14/400、镜像层同步、操作按钮 34）、`App.tsx` 全部对象 CTA 13/34、`ActivityTimelineView` / `HistoryView` / `IdeaGraphView` / `SearchView`（触发 13/32、单行输入 13/34）。
- `ObjectCheckbox`：`sg-checkbox` 32×32 命中区（视觉 16/20 不变）。

**页面标题**
- `SettingsView` / `PendingReviewView` / `SearchView` / `HistoryView` / `TrashView`：大页主标题 `text-display`(18) → `text-hero`(20/28 600)；`SettingsView` 外层区块标题 `text-title`(14) → `text-section`(16/24 600)（卡片内标题仍 14/21）。
- `ObjectWorkspace` doc title 18/600/1.35、`UI_DIALOG.title` / `ObjectFormModal` / 抽屉标题 16/600 保持并实测。

**§5 语义修复**
- `SectionGroup` / `ObjectPageHeader` / `MetaChip` / `ProgressiveSidebar` / `PendingReviewView` / `ActivityTimelineView` 计数 → `.sg-count`（11/500）。
- Warning 文案（App / RecurrenceSummary / TaskDetailView / PendingReview）补 `font-medium`（12/500）。
- `SchemaPayloadForm` 字段描述 11→12/400；`FieldConfigDialog` 复选标签 11→12。
- `EmptyState`（经 `DESIGN_TYPE_SCALE.emptyTitle/emptyDesc`）→ 13/500 + 13/400。
- `Toast` 圆角 10→12；`CaptureComposer` 圆角 12→`rounded-lg`。

**测试与脚本**
- 新增 `src/utils/uiItem119.test.ts`（119-A 表格规范 / 119-B 列语义派生 / 119-C 控件尺寸 / 119-D 标题层级 / 119-E 辅助字段语义 / 119-F 圆角间距 + 日历零改动）。
- 校准：`uiItem76.test.ts`（page-cta 13/34/px12）、`uiItem89v3.test.ts`（表格行高 / 首列 / 表头颜色新口径）、`uiItem105.test.ts`（full composer 14px + bottom 13px）、`uiR10.test.ts` / `uiR12Table.test.ts`（空表占位仍存在）、`uiR17.test.ts`（tableCellY）、`uiR18.test.ts`（表头高 token / 控件 13·32 / field 34）。
- 新增 `scripts/verify-item119-cdp.mjs`（表头 / 行 / 单元格 / 控件 / 标题 / composer / 热区 / 图标探针）。

---

## 3. 实测对照（before → after）

> before 取自 item 117 验收记录 + 旧 CSS（`[data-object-table] tbody td {height:40px}` / 表头 `text-meta` 系旧档）；after 来自 `docs/design/ui-item119-shots/metrics.json`。

### 3.1 表格（PC 1440 浅 + 深）

| 探针 | before（item 117 基线） | after（item 119 实测） |
| --- | --- | --- |
| 表头高 | ≈25px（`py-1` + 17 行高） | **38px**（`--table-header-height`） |
| 表头左右内边距 | 12px（`px-3`） | **13px**（`--table-header-px`） |
| 表头字号 / 字重 / 行高 | 12px / 600 / 17px ✅（颜色 `#6e6e6e` ink-muted） | **12px / 600 / 17px（1.4）**，字距 0（`normal`），颜色 **light rgb(102,102,102) #666666 · dark rgb(160,160,160) #A0A0A0** |
| 行高 | 40px（CSS 硬编码） | **46px**（`--table-row-height`，42–48 内） |
| 主信息单元格 | 13/22，首列 CSS 强制 500（选择列 / 日期首列会被误染） | **13/22 · 500 · `text-overflow: ellipsis`**（由列语义决定，仅主列；`title` 悬停全文） |
| 普通字段 | 13/22 · 400 | **13/22 · 400** |
| 日期 / 计数 / 循环列 | 11px（`text-meta`） | **12px · 400 · `tabular-nums` · 行高 17px**（截止 `12-28 17:34` / 子任务 `1/3` / 重复规则 `每周一`） |
| 标签胶囊 | 11/500 · 999px（117 已落） | **11/500 · `border-radius: 999px`**（笔记表格实测） |
| 排序图标 | 12×12 | **14×14**（紧凑表格） |
| 勾选框命中区 | 16 视觉 / 桌面命中 20 | **16 视觉 + `::after inset -8px` = 32×32**（手机仍 40） |
| 空表占位 | 11px | **13/400** |

### 3.2 控件 / 图标 / Composer

| 探针 | before | after |
| --- | --- | --- |
| 工具条 Tab（表格 / 看板） | 12px · 500 · 高 28 · px 8 | **13px · 500 · 高 32 · px 10** |
| 筛选触发（ListTools） | 12px · 500 · 高 28 · px 8（桌面被 CSS 压回 6） | **13px · 500 · 高 32 · px 10** |
| 新建主按钮（CTA） | 12px · 500 · 高 28 · px 6–8 | **13px · 500 · 高 34 · px 12** |
| 单行 Input（历史页筛选 / quick-add） | 12 · 高 28 · px 8 | **13 · 高 34 · px 10** |
| 检索首页搜索框 | 高 32（输入 14px） | **字段高 34（输入 13px）** |
| 工具条触发图标 | 14×14 | **16×16** |
| AI / 多模态输入区（首页 full composer） | 16px · shell 156 | **14px/400 · shell 156 · `min-height: 88px`**（手机 16px 平台例外保留：mobile textarea 16/26） |
| 底部单行 composer | 桌面 13（bottom） | **13/400**，shell 89 |
| 手机 Tab 文案（紧凑分段） | 11px | **13px · 500**（视觉 32 / 热区 40 保留） |
| 手机输入控件 | 16px | **16px（平台例外保留）** |

### 3.3 页面标题

| 页面 | before | after |
| --- | --- | --- |
| 设置 / 待确认 / 检索 / 历史 / 回收站（大页主标题） | 18/24 600（`text-display`） | **20/28 600（`text-hero`）** |
| 手机记录页 / 设置页页头 | 20/28 600 | **20/28 600** |
| 笔记详情 doc title | 18/24 600 | **18/24 600（1.35）** |
| 设置页外层区块标题（外观 / 数据 / 自动化） | 14/21 600（卡片档） | **16/24 600（`text-section`）** |
| 卡片标题（主题 / 运行状态 / 每日结算） | 14/21 600 | **14/21 600** |
| 新建笔记弹窗标题 | 16/24 600 | **16/24 600** |
| 详情抽屉标题 | 16/24 600 | **16/24 600** |

### 3.4 §5 辅助字段自查（14 项落地）

| 语义 | 规格 | 落点 / 实测 |
| --- | --- | --- |
| Tooltip | 11/400 | `UI_TOOLTIP.content` `text-meta`（11/16） |
| Placeholder | 13/400 | 输入档 13px 后 placeholder 继承 13（`placeholder:text-ink-muted`） |
| Helper Text | 11/400 | 表单辅助说明 `.sg-meta` / `text-meta` 11/16 |
| Description | 12/400 | `SchemaPayloadForm` 字段描述（11→12）、`FieldConfigDialog` 复选标签（11→12） |
| Metadata | 11/400 | `.sg-meta` 11/16（时间 / 来源 / 创建更新） |
| Count | 11/500 | 新增 `.sg-count`（对象计数 / 分组计数 / 待确认 / 历史留痕 / 侧栏计数 / MetaChip 计数） |
| Badge | 11/600 | `UI_BADGE` 11/600 |
| Empty State | 13/400 | `EmptyState` 标题 13/500 + 说明 13/400（原 14/500 + 11） |
| Error Message | 12/400 | 表单错误 `text-label` + 新增 `.sg-error-text`（12/400 danger） |
| Warning Message | 12/500 | 新增 `.sg-warning-text`；App / RecurrenceSummary / TaskDetail / 待确认 warning 补 500 |
| Keyboard Hint | 11/400 | `.sg-kbd` 11/400 保持 |
| Breadcrumb | 12/400 | 详情返回栏 / 面包屑 text-label 12/17 |
| Filter Label | 12/500 | `.sg-field-label` 12/500 + 筛选 chip 12/500 |
| Table Header | 12/600 | `TABLE_TEXT.header` + `[data-object-table] thead th` 实测 12/600/17 |

---

## 4. 实测证据（独立端口 3279 + 隔离数据目录）

- 截图目录：`docs/design/ui-item119-shots/`（18 张 PNG + `metrics.json`；0 console error）。
- 脚本：`scripts/verify-item119-cdp.mjs`；种子：`scripts/seed-item119.mjs`。
- 关键实测（`metrics.json`）：
  - `pc-1440-light-todo-table` / `pc-1440-dark-todo-table`：header `{height:38, paddingLeft:13px, fontSize:12px, fontWeight:600, lineHeight:17px, color: rgb(102,102,102) / rgb(160,160,160)}`；row `46`；cell 主信息 `13/500/22 ellipsis`、普通 `13/400/22`、截止/子任务/循环 `12/400/17 tabular-nums`；checkbox `16 + inset -8px`；sortIcon `14×14`。
  - `pc-1440-light-note-table`：row 46、header 38/13/12·600、tag `{11px, 500, 999px}`。
  - `pc-1440-light-{todo-table,note-table}`：toolbarTab `{h:32, 13px, 500, px10}`、toolbarTrigger `{h:32, 13px, 500, px10}`、pageCta `{h:34, 13px, 500, px12}`。
  - `pc-1440-light-history`：searchInput `{h:34, 13px, px10}`；`pc-1440-light-search`：pageTitle `{20/28/600}`（field 34）。
  - `pc-1440-light-{settings,pending,search,history}`：pageTitle `{20/28/600}`；settings sectionTitle `{16/24/600}`。
  - `pc-1440-light-capture`：composer full `{shell 156, textarea 14px/400}`；`pc-1440-*-todo-table` composer bottom `{89, 13px/400}`。
  - `pc-1440-light-object-form-modal`：dialogTitle `{16/24/600}`；`pc-1440-light-detail-drawer`：drawer title `{16/24/600}`。
  - `mobile-390-light-capture` / `mobile-390-dark-capture`：页头 `{20/28/600}`、textarea `{16px/26px}`（平台例外）；`mobile-390-light-settings`：页头 `{20/28/600}`；`mobile-390-light-todo`：Tab `{13px/500, h 32, px10}`。
- Before 对照引用：`docs/design/ui-item117-shots/metrics.json`（117 基线：date 列 11px / 表格行高 40 / 工具条 28 12px / composer 16px / 设置 18 档）与 `docs/design/ui-item117-acceptance.md` §5。

---

## 5. 争议 / 未做点（留后续或需 Owner 拍板）

1. **常规按钮 32 / 主操作与单行 Input 34 的 2px 混排**：同一工具条内「视图切换 / 筛选」32px 与「新建」34px 并排（design.md §7 明确分档）。实测垂直居中无跳动，如 Owner 希望工具条完全等高，可把主操作按钮也收 32（一处 token 之差）。
2. **表格垂直内边距 10px**：为让行高落在 42–48 且内容 22px 居中，单元格 `padding-block: 10px`（由 `--table-row-height: 46` 兜底）。非 4px 步进倍数的垂直 padding 属表格专用派生值，已收进 `OBJECT_SPACING.tableCellY`。
3. **6px 微间距保留**：弹层 / chip 内 `--sg-space-1-5`（6px，R18 登记）保留；页面 / 卡片 / 表单主力间距全部为 4/8/12/16/20/24/32。
4. **小按钮 28px 档（`UI_BUTTON.size.xs` / 筛选 chip）**：常规对象页工具条不再有 28 桌面档，28 只服务卡片内紧凑按钮与筛选 chip（12/500 → 实际 chip `font-medium`）。
5. **表格内 8px 列宽手柄**：`role="separator"` 竖条保持 8px 跨列边界热区（§12.2 Item 95 契约），与「可交互热区 ≥32×32」冲突，按既有契约保留（表头 38 高 + 双击复原）。
6. **图标 16px 全站扫尾**：已核对工具条 / 触发按钮 / 页头动作 / 表格图标；卡片内部装饰性小图标（如 Pin 13→14 已调）与日历模块（item 118）未逐一重排，留后续视觉巡检。
7. **手机紧凑分段 / 移动页头**：保留原 32 视觉 + 40 热区与 16px 输入平台例外；仅在字号档上回归 13/500（Tab）与 20/28（页头）。
8. **设置页「每日结算」标题手机窄屏竖排换行**：item 117 基线已存在（非本次回归），未改动布局。
9. **日历模块（item 118 并行）**：`GlobalCalendarView` / `features/calendar/*` / `components/calendar/*` 一律未动，`uiItem119.test.ts` 119-F 已断言 GlobalCalendarView 不含 Item 119 token 引用。
