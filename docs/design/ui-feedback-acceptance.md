# 完成反馈 + 过期策略默认值 · 真实浏览器验收（2026-12-29）

基线：`main 2b49768`（含移动端适配）。验收方式：独立 tsx dev 服务监听 `3211`，
数据目录为 `~/.shiguang/data` 的一次性副本（不动 3000 端口 / 主数据）；
桌面视口 1440×900，移动视口 390×844（`viewport --mobile`），截图归档在本目录 `ui-feedback-shots/`。

## 1. 实现位置（A：完成后的反馈效果）

| # | 效果 | 实现 |
| --- | --- | --- |
| 1 | 待办勾选完成：复选框小勾扩散（~200ms）+ 文字划线淡出（200ms）+ 行高收起淡出（~210ms，不排队堆叠、不闪表） | `src/components/shared/ObjectCheckbox.tsx`（`sg-check-pop` / `sg-checkbox-ring`）、`src/features/TodoView.tsx`（`data-todo-strike` + `requestStatusChange` + `collapsing` + `sg-row-collapse` / `sg-row-fade`；`ObjectTable` 新增可选 `rowClassName`）、`src/components/todo/TodoRow.tsx`（划线 340ms → 200ms） |
| 2 | 今日完成计数滚数 +1 + 进度条平滑推进 | `packages/core/src/completion-feedback.ts`（`computeTodayTodoProgress`）+ `src/features/home/HomeDigestPanel.tsx`（`data-today-progress` / `data-today-done-count` `sg-count-bump` / `data-today-progress-fill` `transition-[width]`） |
| 3 | 对象状态流转：状态 chip 变色 + 行/卡片/详情成功色描边脉冲一次（300ms 回落、不重播） | `src/utils/completionFeedback.ts`（`classifyStatusTransition` + 事件总线）、`src/App.tsx`（`subscribeCompletionEvents` → 给 `[data-object-row]` / `[data-object-frame]` 加 `.sg-success-pulse`，320ms 后移除）、`src/components/shared/StatusBadge.tsx`（`transition-colors duration-200`）、`DetailScaffold` / `TodoBoardCard`（`data-object-frame`）、`src/index.css`（`@keyframes sg-success-pulse 300ms`） |
| 4 | 撤销提示：底部居中短条「已完成 · 撤销」/「已收好 · 撤销」，4s 消失、悬浮/聚焦暂停、Esc 关闭、避开输入框与固定工具条 | `src/components/shared/CompletionFeedbackLayer.tsx`（`COMPLETION_BAR_DURATION_MS = 4000`；`measureBottomOffset` 读 `[data-scope-kind]` / `[data-result-dock]` / `[data-mobile-tabbar]` 顶部；实测桌面 bar bottom 432.5 < ResultDock top 444.5 < composer top 490.5） |
| 5 | 里程碑庆祝（当日待办全部清空 / 连续多日完成）：极轻量光晕 + 纸屑 0.9s，每天最多一次，可关 | `packages/core/src/completion-feedback.ts`（`decideMilestone` + `computeCompletionStreak`；`lastCelebratedDayKey === dayKey` 节流，`localStorage` 记当日已庆祝）+ `CompletionFeedbackLayer`（`data-celebration` / `sg-celebration-layer` / `sg-confetti`） |
| 6 | 偶发文案：每 5–8 次完成随机一句（如「搞定一件」），同一会话不重复；纯文本 | `packages/core/src/completion-feedback.ts`（`ENCOURAGEMENT_LINES` / `advanceEncouragement`，`ENCOURAGEMENT_MIN_GAP=5`、`MAX_GAP=8`，`used` 会话内去重）+ `src/utils/completionFeedback.ts`（`noteTodoCompletion` 会话状态） |
| 7 | 其它对象（笔记/灵感/剪藏/收藏/视觉/联系人）：不做完成感；归档/剪藏成功给「已收好」+ 带撤销短条；任务/日程/账单状态流转只脉冲 | `src/App.tsx`（`applyHumanFieldPatch` 里 `stowOwnBatch` + `afterStatusFeedback`）、`src/features/clip/scopeHandler.ts`（剪藏已存档 → `object-stowed` 事件） |
| 8 | 声音默认关闭、设置里可选开启；批量操作只给一次 toast、不逐行脉冲；所有动效开关集中在设置页一项 | `src/utils/completionFeedback.ts`（`DEFAULT_FEEDBACK_PREFS = { motion: true, sound: false }`；`playCompletionChime` WebAudio 纯本地，默认关）+ `src/features/settings/FeedbackPanel.tsx`（「动效与庆祝」一个 panel：动效与庆祝 / 完成提示音）+ `src/features/SettingsView.tsx`（数据组内）+ `applyHumanFieldPatchBatch` 不发逐行事件 |

公共约束：`prefers-reduced-motion: reduce` 与设置页关闭「动效与庆祝」（`html.sg-motion-off`）双闸停用全部完成反馈动画；
文案与撤销短条保留（不打断可撤销路径）；所有动效走 CSS 类，无新增依赖。

### 配置项清单

| 配置 | 位置 | 默认 |
| --- | --- | --- |
| 动效与庆祝 | `localStorage["shiguang_completion_feedback_prefs_v1"].motion`（设置页开关） | `true`（开） |
| 完成提示音 | 同上 `.sound`（设置页开关） | `false`（默认关闭） |
| 撤销短条时长 | `COMPLETION_BAR_DURATION_MS`（`CompletionFeedbackLayer.tsx`） | `4000ms`（悬浮/聚焦暂停） |
| 里程碑阈值 / 每日一次 | `STREAK_MILESTONE_DAYS = 3`；`localStorage["shiguang_feedback_celebrated_day_v1"]` | 3 天 / 每天最多一次 |
| 偶发文案间隔 | `ENCOURAGEMENT_MIN_GAP=5` / `MAX_GAP=8`；文案池 `ENCOURAGEMENT_LINES`（6 句） | 5–8 次完成一句 |

## 2. 实现位置与配置（B：过期策略 5 个推荐默认值）

见 `docs/design/expired-info-policy.md` §11（拍板与落地校准）。摘要：

- 内核：`packages/core/src/expiry-policy.ts`（`DEFAULT_EXPIRY_RULES` / `DEFAULT_EXPIRY_POLICY_CONFIG`，全部规则读 `config.rules`，无硬编码类型阈值）。
- 执行器：`src/utils/expiryPolicy.ts`（`expiry_policy_config_v1` 覆盖层 / `expiry_policy_state_v1`（含 `deferCounts`）/ `expiry_policy_undo_v1` 30 天 × 200 条撤销台账 / ActivityLog `scope: 'expiry_policy'`, `reason: 'expiry:<rule_id>'`）。
- 待确认队列：`src/features/PendingReviewView.tsx`（默认策略 select 默认「问一次，沉默超时收敛」；升级项 warning 描边；可撤销台账列表）。
- 默认值：`enabled: true`、`mode: 'ask'`、todo 3 天问 → 沉默 7 天归档（不写 `done`）、bill 30 天问 → 沉默 14 天归档（永不 `paid`）、note/idea 90 天、event 按 `end_at`（+6h）、循环对象只 notify 不动整条。

## 3. 浏览器验收记录（截图见 `ui-feedback-shots/`）

| 场景 | 视口 | 结论 | 截图 |
| --- | --- | --- | --- |
| 首页今日完成进度（滚数 + 进度条） | 1440×900 | `今日已完成 6/6` + 进度条 100%；完成一条后计数 +1、条宽平滑推进；三秒面板布局铁律不变 | `desktop-home-progress.png` |
| 待办表格勾选完成 + 撤销短条 | 1440×900 | 勾选后行收起淡出 → 移入已完成组（划线保留）；底部居中短条「已完成 · 撤销 ×」停在 ResultDock / composer 之上（bar bottom 432.5 < dock top 444.5 < composer top 490.5），不遮输入框与固定工具条；点「撤销」后对象回滚为未开始、短条关闭（已在真实浏览器验证 `买数学课本` open→done→undo→open） | `desktop-todo-complete-undo.png` |
| 笔记归档「已收好」+ 撤销 | 1440×900 | 元数据面板改状态为已归档 → chip 即时变色、短条「已收好 · 撤销」；点撤销后状态回滚为草稿（已验证） | `desktop-stowed-undo.png` |
| 待确认队列（空态） | 1440×900 | 默认策略下拉 = 「问一次，沉默超时收敛」（mode=ask）；「立即扫描」可用 | `desktop-pending-empty.png` |
| 待确认队列（升级项） | 1440×900 | 账单「云服务续费」逾期 88 天：warning 描边 + 三角「需要优先处理」、copy「已逾期 88 天，是否已付？」、`超时后自动归档（1-12 19:30）`；操作：已完成 / 不再需要（归档）/ 按默认处理；「全部按默认处理」；`{days}` 已校准为已逾期天数 | `desktop-pending-review.png` |
| 设置页「动效与庆祝」 | 1440×900 | 数据组内一个 panel：动效与庆祝（默认开）/ 完成提示音（默认关闭）；关闭动效 → 根元素 `sg-motion-off`（实测 class 切换生效），再开启恢复 | `desktop-settings-feedback.png` |
| 首页今日完成进度（移动） | 390×844 | 进度条 + 计数正常，无横向溢出；Large Title「记录」保留 | `mobile-home-progress.png` |
| 首页完成一条 + 撤销短条（移动） | 390×844 | 短条停在 ResultDock 之上、不遮 composer 与底部 Tab 栏 | `mobile-todo-complete-undo.png` |
| 待办列表（移动，已完成 7） | 390×844 | 划线动画落在标题上；单卡行高/标签（≤2）不退化 | `mobile-todo-list.png` |
| 待办勾选 + 撤销短条（移动） | 390×844 | 行收起后移入已完成；短条悬在 composer 上方、底部 Tab 栏完整 | `mobile-todo-complete-undo-bottom.png` |
| 待确认队列（移动） | 390×844 | 升级卡（warning 描边）+ 操作按钮（44px 热区）+ 默认策略 select + 「立即扫描」；「更多 → 待确认」入口可用 | `mobile-pending-review.png` |
| 设置页「动效与庆祝」（移动 iOS 开关） | 390×844 | 两个开关渲染为 iOS 51px 开关（R14 样式），默认开 / 默认关正确 | `mobile-settings-feedback.png` |

验收中修复的问题：
1. `listPendingReviews` 的 `{days}` 之前按「问询时长」计算（当天恒为 0 天）→ 改为按锚点算已逾期天数（实测 88 天）。
2. `bill_long_overdue` 升级标记在待确认视图之前恒为 false → 已按「账单逾期 > 30 天」补齐（实测 warning 描边 + 三角）。
3. 完成短条初版只避让 composer，在首页会压住「今日推进」结果条 → `measureBottomOffset` 改为同时避让 `[data-result-dock]` 与 `[data-mobile-tabbar]`（实测 bar 与 dock 间距 12px）。
4. 过期策略 `defer` 顺延次数未跨轮累计（`max_defers` 永远不触发）→ 新增 `state.deferCounts` 并由内核累加、执行器持久化。

### 合并 R15（be7d6d0）后的说明

本页移动端截图（5 Tab：记录 / 待办 / 日历 / 检索 / 更多）拍摄于 R15 合并之前；main 合入后移动端改为
**4 Tab（记录 / 检索 / 日历 / 对象）**，待确认入口收到「对象」Tab 总览页工具行（`data-mobile-objects-tool="pending"`），
待办在「对象」Tab 下的类型页。完成反馈层不依赖导航结构：底部短条仍读取 `[data-mobile-tabbar]` / `[data-scope-kind]` /
`[data-result-dock]` 顶部避让；两处冲突（`TodoView` 手机端行密度、`HomeDigestPanel` 事实区间距）取 R15 紧凑值并保留全部完成反馈逻辑。

## 4. 自动化验证

- `pnpm check` 全绿（`tsc --noEmit` + 全部单测 + `vite build`）。
- 新增 / 校准单测：
  - `packages/core/src/expiry-policy.test.ts`：5 项默认值断言（enabled/mode=ask/72h→7d 归档/720h→14d/2160h/event_end+6h/todo 仅一条规则）、`mode=auto` 直接收敛、顺延累计 → 达 `max_defers` 归档、循环对象 notify-only（无 patch/ask/pending）、配置按 id 合并默认规则。
  - `packages/core/src/completion-feedback.test.ts`：时区日界、今日进度、连续天数、偶发文案 5–8 间隔与会话去重、里程碑每天一次 / 连续 3 天 / 未完成不庆祝。
  - `src/utils/completionFeedback.test.ts`：状态流转分类（completion / stowed / transition）、事件总线一次性投递与退订、偏好默认（动效开 / 声音关）、完成瞬间进度与里程碑。
  - `src/utils/uiFeedback.test.ts`：A1–A8 源码级不变量 + B 默认值 / 可覆盖 / 撤销台账锁定。

## 5. 遗留项

1. **声音提示音**：仅实现「设置开启后播放一段 WebAudio 短音」（`playCompletionChime`），真实浏览器里未验证可听效果（受自动化环境无声卡限制）；默认关闭，不影响主线。
2. **卡片/看板/日历/详情列表的今日进度**：今日完成计数目前只在首页三秒面板呈现（唯一「今日」语境），待办页/看板不重复显示；若希望待办页页头也显示需 Owner 定位置（会占用现有页头计数行）。
3. **批量操作**：`applyHumanFieldPatchBatch`（如「标记已付」）与待确认「全部按默认处理」有意不发逐行脉冲，只保留一次结果 toast；若希望批量也保留一次性脉冲需另立口径。
4. **里程碑「连续多日完成」**：按 `completed_at` 本地日界统计待办（≥3 天）；跨设备/主数据历史仅本机对象集，未引入独立连续天数落库（避免新增 schema）。
5. **过期策略的「已问次数 / 每日汇总卡」**：当前 `global_ask_cap_per_day` 语义 = 全部 ask 聚合为一张卡（0 = 不提问只提示），并非按天重置的计数表；如需「每天最多问 N 次」的严格配额，需在 `expiry_policy_state_v1` 增加按日计数并配一轮评审。
6. **默认规则中 `task_stale_close` / `task_awaiting_approval_expire` / `clip_unread_notify`** 维持设计文档默认（300+ 天量级阈值与 7 天通知），本次验收数据未触发；纯函数已覆盖阈值逻辑，端到端触发待真实脏数据场景。

## 6. Item 89 全项目字体与排版统一验收（2026-12-30）

规范正文见 `docs/design/typography.md` §0（Item 89 定稿，覆盖历史章节中的冲突数值）。

### 6.1 实测环境

- 独立生产实例：`PORT=3241 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离目录> node server.js`，
  **未触碰 3000 预览与主数据目录**。
- 采集脚本：`scripts/verify-item89-cdp.mjs`（无依赖 CDP，headless Chrome）；
  结果目录：`docs/design/ui-item89-shots/`（14 张截图 + `metrics.json`）。

### 6.2 截图清单

| 视口 | 截图 |
| --- | --- |
| PC 1440×900 | `desktop-1440-home.png`、`desktop-1440-todo-table.png`、`desktop-1440-todo-detail-sidebar.png`、`desktop-1440-calendar.png`、`desktop-1440-search.png`、`desktop-1440-idea.png`、`desktop-1440-settings.png` |
| 手机 390×844 | `mobile-390-home.png`、`mobile-390-todo.png`、`mobile-390-calendar.png`、`mobile-390-objects.png`、`mobile-390-search.png`、`mobile-390-settings.png`、`mobile-390-idea.png` |

### 6.3 实测结论

- `metrics.json` 记录每页可见文本真实 `computed style`：字号全部落在 §0.3 阶梯内（10 / 11 / 12 / 13 / 14 / 15 / 16 / 22 / 24 / 28px），
  行高与字号档自带值或 `leading-4` / `leading-5` 一致；中文正文/标题无 `tracking-wide`，字体栈为 Apple 系统字体优先 + 自托管 Inter 回退。
- 手机断点 token 实测：`meta 12/16 · body 14/20 · title 15/21 · strong 16/22 · reading 16/26 · display 24/30 · hero 28/34`，
  且 `--sg-text-display = var(--text-display)`、`--sg-leading-display = var(--text-display--line-height)` 双源漂移消除；
  `document.fonts.check('13px Inter') === true`。
- 关键页面视觉复核：PC 待办表格 + 右侧详情侧边栏、设置、日历、检索、灵感；手机 4 Tab（记录 / 检索 / 日历 / 对象）、待办行、对象总览、设置、灵感，
  层级清晰、无过小不可读或过大突兀；Item 76–83 验收项（11px 标签胶囊、移动端底部「+」、表格工具条配置、侧边栏精简、底部 Sheet 裁剪）均保持。

### 6.4 自动化与工程验证

- `pnpm check` 全绿（`tsc --noEmit` + 1425 单测 + `vite build`），`pnpm build` 全绿。
- 新增 `src/utils/uiItem89.test.ts` 5 条断言：CSS/TS token 三向一致、零游离硬编码字号、行高搭配收敛、共享 token 模块同源、
  composer 四层度量与 Item 81 标签胶囊不变量。
