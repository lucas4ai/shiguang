# Item 114 验收实测（记录页去重/层级 + 待确认修复 + 设置收口 + composer 统一 + 视图恢复）

> 基线：本地 main `bc7cff2`（含 item 110 审计报告）。
> 验收环境：`pnpm build` → `PORT=3262 HOST=127.0.0.1 NODE_ENV=production SHIGUANG_DATA_DIR=E:\Project\ORCA\workspace\shiguang\.qa-item114-3262 node server.js`
> （独立端口 + 隔离数据目录，不触碰 3000 / `~/.shiguang/data`；验收后关闭该实例）。
> 浏览器：headless Edge + 原生 CDP（零依赖），`scripts/verify-item114-cdp.mjs`。
> 视口：PC **1440×900** / 手机 **390×844**（mobile emulation）。原始数据见同目录 `metrics.json`。

## 0. 种子数据（隔离副本）

- demo 种子（首次加载）+ `scripts/seed-item104-calendar.mjs`（9 类对象：待办/日程/账单/联系人/任务/笔记/灵感/剪藏/视觉）。
- 注入：自定义对象规范「书单」（4 字段）+ 1 条存量书单对象；待确认 3 条（`item104_todo_1` 高优 → 升级项，asked_at 最新；`item104_todo_2` asked_at 最早；`item104_bill_1` 居中）；撤销台账 2 条（`event_ended_done:timeout` / `todo_overdue_ask:auto`）；每日结算摘要 1 条 + 到点提醒日志 1 条。

## 1. 逐条实测证据

### P0-4 待确认可刷新恢复

| 检查 | 实测（metrics.json） |
| --- | --- |
| 进入待确认 | `localStorage.shiguang_last_view === 'pending'` |
| 真实 F5（`Page.reload`） | `[data-pending-review-view]` 仍在、`stillPending=true`、条目 3 条、`captureShown=false` |
| 手机 390×844 F5 | `stillPending=true`、`lastView='pending'` |

### P0-5 记录页去重「今日结算」

| 检查 | 桌面 1440×900 | 手机 390×844 |
| --- | --- | --- |
| `main.innerText` 中「今日结算」次数 | **1** | **1** |
| `[data-result-dock-advance]`（旧「今日推进」行） | false | false |
| `[data-result-dock]`（无撤销批次时不占位） | false | false |
| 提醒计数并入同处 | true（「… · 2 条提醒已响」） | true |
| 信息块数（`section` ×2 + 「你随时能问」） | **3** | **3** |

### P0-6 对象页 composer 贴底一致（gap = 16）

`MobileComposerDock` 默认 `shrink-0 pb-0`（单一来源；底部留白交给 main 的 `py-4` = 16px），待办 `desktopClassName` 特例已移除。

| 对象页 | dockBottom | innerHeight | gap | dock padding-bottom | main padding-bottom |
| --- | --- | --- | --- | --- | --- |
| 待办 | 884 | 900 | **16** | 0px | 16px |
| 笔记 | 884 | 900 | **16** | 0px | 16px |
| 视觉 | 884 | 900 | **16** | 0px | 16px |
| 灵感 | 884 | 900 | **16** | 0px | 16px |
| 任务 | 884 | 900 | **16** | 0px | 16px |
| 剪藏 | 884 | 900 | **16** | 0px | 16px |
| 账单 | 884 | 900 | **16** | 0px | 16px |
| 日程 | 884 | 900 | **16** | 0px | 16px |
| 联系人 | 884 | 900 | **16** | 0px | 16px |
| 书单（自定义） | 884 | 900 | **16** | 0px | 16px |

（两轮测量均在 `data-detail-drawer-open` 未打开状态下进行；无横向溢出 `docScrollW=1440`。）

### P1-4 设置页收口

默认态（PC + 手机）实测：

- 分组顺序：`appearance → data → automation → advanced`；「深色」主题切换位于 `appearance` 组（`themeGroup='appearance'`，`data-settings-theme-toggle` 仅 1 处）。
- 默认 `innerText`：`hasAbsPath=false`、`hasUrn=false`、`hasHlc=false`、`hasBlobLocal=false`；「复制诊断信息」按钮存在。
- 「运行状态」只留 连接 / 索引一致性 / 自愈 / 重建；Blob 与数据目录收进默认折叠的「诊断信息」（展开后才见 `Blob local（本机数据目录）` + `E:\…\.qa-item114-3262`）。
- 高级默认折叠（`advancedOpen=false`），展开后 5 个分组全部默认折叠：搜索与检索 / AI 引擎与调试 / 意图规则 / 同步与设备 / 自定义对象。
- 自定义对象列表（展开分组后）：`书单 · 4 个字段 · 1 条存量对象`，`listHasUrn=false`；URN 仅通过「复制标识」按钮进剪贴板（`data-custom-spec-copy`）。
- 配方表单输入 computed：显示名 `13px/20px`、slug `13px/20px`、字段输入全部 `13px/20px`。
- 每日结算摘要默认折叠：`sweepOpen=false`，一行摘要高 16px、`text-overflow: ellipsis`（右侧显示「3 条提示」）。

### P1-5 待确认修复

- 排序（PC + 手机一致）：`item104_todo_1`（escalated=true）→ `item104_todo_2`（false, asked_at 最早）→ `item104_bill_1`（false）。升级项置顶，其余按 `asked_at` 升序。
- 撤销台账文本（PC / 手机）：
  - `待办逾期待确认 · 整理报销凭证与发票 / 12-30 22:00 · 待办 · 自动处理`
  - `日程结束归档 · 周四架构评审 / 12-30 22:14 · 日程 · 超时自动处理`
  - `undoHasRawRuleId=false`、`undoHasUrn=false`、`undoHasExpiryPrefix=false`。
- 手机 390×844 操作行：`flex-wrap: wrap`、`overflow-x: visible`、`scrollWidth === clientWidth (340)`；9 个操作按钮全部在视口内（`buttonsAllInViewport=true`）；按钮最小高 **40px**（热区 ≥40）。

### P1-7 记录页层级与长句

| 检查 | 桌面 1440×900 | 手机 390×844 |
| --- | --- | --- |
| 区块标题（今天要处理 / 刚刚替你处理好） | 12px/16px 600 | 12px/16px 600 |
| 行标题（今天要处理的行） | **15px/22px 500** | **14px/20px 500** |
| 系统长句（刚刚替你处理好） | 13/20，`line-clamp: 2`，实测高 20px（≤2 行） | 13/20，`line-clamp: 2`，实测高 40px（=2 行，不再单行硬截断） |
| 一屏不滚动 | `docH=900=viewportH`，`main overflow hidden`，`main scrollH=clientH=900` | `docH=844=viewportH`，`docW=390` |
| 与 composer 间距 | 事实区 `space-y-2.5 pb-2`（较原 `space-y-3 pb-3` 收紧），实测事实末块→composer 70px | 同源收紧 |

## 2. 截图

- `desktop-1440-record.png` — 记录页（3 块信息、今日结算 ×1、进度并入表头）
- `desktop-1440-pending.png` — 待确认（升级项置顶 + 中文规则名台账）
- `desktop-1440-settings.png` / `desktop-1440-settings-advanced.png` / `desktop-1440-settings-custom.png`
- `desktop-1440-dock-todo.png` / `desktop-1440-dock-note.png` / `desktop-1440-dock-custom.png`
- `mobile-390-record.png` / `mobile-390-pending.png` / `mobile-390-settings.png`

## 3. 控制台与遗留

- `consoleErrors = []`。
- 遗留（未纳入本任务）：桌面记录页 / 详情页的其它审计项（P0-1/P0-2/P0-3 由 item 112/113 负责；P1-1/P1-2/P1-3 由 item 115 负责）。
- 首页 composer 仍按既有 R12 布局随内容列垂直居中（非贴底），本任务未改变首页布局契约（仅收紧事实区间距）。
