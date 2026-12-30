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

## 7. Item 89 v2 视觉尺寸校准与商业详情面板重做（2026-12-30 返工）

> 触发：Owner 看截图反馈「右侧栏还有一些无关的字段，右侧栏字体还是偏大，没有统一吧；设置中的控件边距还有点大；
> 移动端的字体也是很大」+ 追加「任务右侧栏按商业产品详情面板标准重做，不必受 Apple 规范约束」。
> 规范：`docs/design/detail-panel.md`（详情面板）、`docs/design/typography.md §0`（字号 / 间距唯一来源）。

### 7.1 实测环境与截图

- 独立生产实例：`PORT=3241 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离目录> node server.js`（未触碰 3000 与主数据目录）。
- 采集脚本：`scripts/verify-item89v2-cdp.mjs`；截图与实测数据：`docs/design/ui-item89-shots/v2/`（PC 8 张 + 手机 9 张（共 17 张） + `metrics.json`）。
  - PC 1440×900：`desktop-1440-{home,todo-table,todo-detail-sidebar,task-detail-sidebar,calendar,search,idea,settings}.png`
  - 手机 390×844：`mobile-390-{home,search,calendar,objects,todo,todo-detail-sheet,task-detail-sheet,settings,idea}.png`
  - before 对照：`docs/design/ui-item89-shots/desktop-1440-todo-detail-sidebar.png`、`desktop-1440-settings.png`、`mobile-390-home.png`（commit `242aa4e`，旧版共享详情面板）。

### 7.2 右侧栏字段裁剪清单（before → after）

| 侧栏元素（before） | 处理（after） | 原因 |
| --- | --- | --- |
| `待办 v1.2.1` / `v{schema_version}` 协议版本胶囊 | 侧栏隐藏（仅整页详情保留） | 协议内部版本，对用户无业务意义 |
| `补充备注 notes` 的 `notes` 内部字段 key | 侧栏隐藏（仅显示中文标签「补充备注」） | 技术键名，非业务信息 |
| `crdt` merge hint 徽标 | 侧栏隐藏 | 合并策略提示，普通用户不可理解 |
| `已锁定` 文字徽标 | 侧栏改为小锁图标（仅提示可悬浮） | 保留必要信息，去文字噪音 |
| `自动生成与协议字段（只读）` 整段（重复规则 `recurrence` / 地点 `location` 等空占位） | 侧栏移除（仅整页详情保留） | 无值的协议字段与空占位行 |
| `2026-12-30 07:11 · 2 条操作` 时间 / 操作计数 | 侧栏移除（整页详情保留） | 系统计数，信息已在元数据抽屉 |
| `创建于 … · 更新于 …` 底部时间脚注（任务/灵感/媒体侧栏） | 侧栏移除 | 重复系统时间戳；需要时开「元数据」 |
| `执行目标 · content` 内部键后缀（任务侧栏） | 改为「执行目标」 | 去内部字段 key |
| 顶部操作条里的「删除」 | 移到底部 `危险操作` 分区（`DetailPanelDangerZone`） | 破坏性操作与主操作分区 |
| 标题 `text-display 22px` / 宽度 560px / 24px 内边距 | 标题 15/22 `sg-detail-panel__title`、宽度 520px、面板 padding 16px（手机 12px） | 商业生产力面板信息密度 |
| 属性字段（补充备注/子任务等）纵向堆叠 + 内部 key | 统一属性行 `DetailPanelProps`（72px 标签列 + 值列，hairline 分隔） | 对齐一致、可扫描、紧凑可编辑 |

实测确认（`metrics.json`）：`detailDrawer.hasSpecVersion=false`、`hasOpCount=false`、`hasReadonlyProtoSection=false`、
`hasInternalKeyNotes=false`、`fieldKeysVisible=0`、`readonlySectionCount=0`；`taskDrawer.hasInternalKey=false`、`hasFooterTimestamps=false`。

### 7.3 「关键页面 × 元素 → 实际 computed 字号 / 间距」对照表

#### PC 1440×900（实测 computed）

| 页面 × 元素 | 字号 / 行高 | 字重 | 间距 / 尺寸（实测 computed） |
| --- | --- | --- | --- |
| 设置 · 页面标题 | 22 / 30 | 600 | — |
| 设置 · 卡片标题 | 15 / 22 | 600 | — |
| 设置 · 说明 / 计数 | 12 / 16 | 400 | — |
| 设置 · 卡片（`sg-settings-card`） | — | — | padding 12px，卡内 gap 8px |
| 设置 · 分组（`sg-settings-group`） | — | — | 分组间距 8px（原 10px），header 下方 `pb` 6px→4px |
| 设置 · 按钮（`sg-settings-btn`） | 12 / 16 | 500 | padding 4px 8px（原 14px 8px / 12px 6px），高 26px |
| 设置 · 输入框（`sg-settings-field`） | 12 / 16 | 400 | padding 4px 8px（原 12px 8px） |
| 任务右侧栏 · 标题 | 15 / 22 | 600 | 抽屉宽度上限 520px（原 560px） |
| 任务右侧栏 · 分组标题 | 12 / 16 | 600 | tracking 0.02em，uppercase |
| 任务右侧栏 · 字段框（执行目标/摘要） | 13 / 20 | 400 | padding 4px 8px（原 15px / 12px 8px） |
| 任务右侧栏 · 操作按钮（批准/完成/失败） | 12 / 16 | 500 | padding 4px 8px，视觉高 28px |
| 任务右侧栏 · 日志时间 / 产物副标题 | 12 / 16 | 400 | — |
| 待办右侧栏 · 标题 | 15 / 22 | 600 | 面板 padding 16px，分区间距 12px |
| 待办右侧栏 · 属性标签 | 12 / 16 | 500 | 标签列宽 72px，行高 ≥28px |
| 待办右侧栏 · 属性值 / 字段框 | 13 / 20 | 400 | padding 4px 8px |
| 待办右侧栏 · 标签胶囊 | 11 / 16.8 | 400 | padding 0 5.12px（Item 81 保留） |
| 待办右侧栏 · 头部操作按钮 | 12 / 16 | 500 | padding 4px 8px，头部下内边距 4px |
| 待办表格 · 表头 / 单元格 | 12 / 16（500–600） / 13 / 20 | 400–500 | 单元格 `px-2 sm:px-3 py-1.5`（既有） |
| 日历 · 月标题 / 星期 / 日期 | 15 / 22 / 12 / 16 | 600 / 400–600 | `.sg-calendar` 统一 tabular-nums |
| 检索 · 页标题 / 输入框 | 22 / 30 / 15 / 22 | 600 | — |

#### 手机 390×844（实测 computed）

| 页面 × 元素 | before（v1） | after（v2） | 间距 / 尺寸（实测） |
| --- | --- | --- | --- |
| 全局字号 token | meta 12/16 · body 14/20 · ui 14/18 · title 15/21 · reading 16/26 · section 18/24 · display 24/30 · hero 28/34 | **meta 11/15 · body 13/19 · ui 13/18 · title 14/20 · reading 15/23 · section 16/22 · display 20/26 · hero 24/30**（strong 保持 16/22） | `metrics.json.checks.mobileTokens` 实测同值；`--sg-*` 别名自动跟随 |
| 首页 · 页头标题（`.sg-large-title`） | 28 / 34 | 24 / 30 | compact 20/26 → 18/24 |
| 首页 · 元信息 / 摘要 | 12 / 16 · 14 / 20 | 11 / 15 · 13 / 19 | — |
| 待办列表 · 行标题 | 15 / 21 | 14 / 20 | 行高 ≥44px 保留 |
| 待办列表 · 标签胶囊 | 11 / 15.2 | 11 / 15.2（Item 81 锁定） | — |
| 待办详情 Sheet · 标题 | 22 / 30（旧共享布局） | 14 / 20（600） | 面板 padding 12px，分区间距 8px |
| 待办详情 Sheet · 属性标签 | 12 / 16 | 11 / 15 | 标签列宽 68px，行高 ≥36px |
| 待办详情 Sheet · 字段框 | 15 / 22 | 14 / 19（输入控件统一 `title` 档；composer 仍 16px） | padding 6px 8px |
| 任务详情 Sheet · 标题 / 分组标题 | 22 / 30 / 12 / 16 | 14 / 20 600 / 11 / 15 600 | — |
| 任务详情 Sheet · 字段框 | 15 / 22 | 14 / 19（400） | 按钮视觉 ≥40px 保留 |
| 设置 · 页头标题 / 卡片标题 / 说明 | 28 / 34 · 15 / 21 · 12 / 16 | 24 / 30 · 14 / 20 · 11 / 15 | — |
| 设置 · 卡片 / 分组间距 | padding 10px；卡内 gap 12–16px；分组 10px | padding 10px；卡内 gap **6px**；分组 **6px** | `--sg-settings-card-pad` 组 token 实测 gap 6px |
| 设置 · 按钮 | 12/16，padding 8px 6px–14px 8px | 11 / 15，padding **6px 8px**，高 44px（触控保留） | — |
| 设置 · 输入框 | 16px（全局输入规则） | 14px（`title` 档），padding 6px 8px，高 44px | 仅 `.sg-composer-textarea` 保留 16px |
| 日历 · 日期 / 星期 / 月标题 | 12/16 · 15/21 | 13/20 · 14/20 | — |
| 对象总览 · 对象名 / 计数 | 15/21 · 12/16 | 14/20 · 11/15 | — |

> 说明：上表 before 值来自 `242aa4e`（`docs/design/ui-item89-shots/metrics.json`）；after 值来自 v2 `metrics.json`（`checks.detailDrawer` /
> `checks.taskDrawer` / `checks.settingsDesktop` / `checks.settingsMobile` / `checks.taskSheetMobile` / `checks.mobileTokens` 及每页 computed variants）。

### 7.4 共享组件 / 样式与回归

- 新增共享原语：`src/components/shared/DetailPanel.tsx`（`DetailPanelBody` / `DetailPanelSection` / `DetailPanelProps` /
  `DetailPanelProp` / `DetailPanelDangerZone`），任务 / 待办 / 灵感 / 媒体 / 事件参与人 / 联系人日程侧栏统一复用；
  样式 token 全部落于 `src/index.css` 的 `--sg-detail-*` / `--sg-settings-*`（PC / 手机同源）。
- 新增回归：`src/utils/uiItem89v2.test.ts`（侧栏降档无字面量、字段裁剪、设置页共享类、移动端阶梯与输入规则、Item 81 标签锁定）。
- `pnpm check` 全绿（tsc + 全部单测 + build）、`pnpm build` 全绿；独立端口 3241 实测通过；未 push，未触碰 3000 预览。

## 8. Item 89 v3 专家团评审后的视觉重做（2026-12-30）

> 触发：Owner 评价 v2「太丑了，找专家团，参考其他 app 做调整」。三位设计专家（商业生产力 / 移动消费级 / 设计系统与排版）
> 对照 Linear、Notion、Airtable、Things 3、TickTick、Todoist、iOS Inset Grouped、Bear/Craft 评审结论：
> **v2 只是把字号调小，没建立视觉层级与质感；是把 PC 原语等比放大到手机；控件拼盘 / 灰底表单框 / 弱对比 / 无主次。**
> 规范更新：`docs/design/typography.md §0`（阶梯 / 颜色 / 间距）、`docs/design/detail-panel.md`（v3 全文重写）。

### 8.1 实测环境与截图

- 独立生产实例：`PORT=3241 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离目录> node server.js`（未触碰 3000 与主数据目录）。
- 采集脚本：`scripts/verify-item89v3-cdp.mjs`；结果目录：`docs/design/ui-item89-shots/v3/`（**18 张截图 + `metrics.json`**）。
  - PC 1440×900（8 张）：`desktop-1440-{home,todo-table,todo-detail-sidebar,task-detail-sidebar,calendar,search,idea,settings}.png`
  - 手机 390×844（10 张）：`mobile-390-{home,search,calendar,calendar-day-sheet,objects,todo,todo-detail-sheet,task-detail-sheet,settings,idea}.png`
  - before 对照：`docs/design/ui-item89-shots/v2/`（v2 被否决版）与 `docs/design/ui-item89-shots/`（v1）。

### 8.2 专家意见落地清单（逐条 A / B / C）

#### A. 视觉体系（全站）

| 专家意见 | 落地 | 证据 |
| --- | --- | --- |
| 阶梯拉开反差、压缩六连档、中文最小 12px、手机行高不更紧、不单靠字重 | 内容档收敛为 **meta 12/16 · body 13/20（ui 并入）· title 15/22 · section 17/24 · display 22/30 · hero 28/36**；`reading` 复用 title 字号 + 26 行高（15/26）；`strong 16/24` 仅输入档；取消 14/16 中间档；中文最小 12px（`.sg-tag` 11px 锁定，Tab 标签升到 12）；手机同字号同行高 | `typography.md §0.3`、`uiItem89v3.test.ts A1`、`metrics.mobileTokens` |
| 三层表面与对比度 | canvas `#F2F2F7` → surface `#FFFFFF` + 轻阴影 `0 1px 3px rgba(0,0,0,.06)` → inset `#F8F8FB`；`ink-muted #5F5F64`（**5.69:1**）、`ink-subtle #6E6E73`（**4.54:1 AA**）、`accent #A25700`、`accent-solid #9A5200`（白字 **5.86:1**）、`accent-soft` 12% | `index.css` tokens、`uiItem89v3.test.ts A2`（测试内实时算对比度） |
| 每屏唯一实心主 CTA、危险操作收菜单 | `DetailPanelStickyFooter` + `DetailOverflowMenu`：任务侧栏仅 `批准并继续执行` primary、`取消` ghost；待办 `完成待办` primary；灵感 `推进` primary；`元数据 / AI 整理 / 删除` 收进顶栏 `⋯`（danger 红字） | `uiItem89v3.test.ts A3`、`metrics.checks.taskDrawer`（primary 1 / ghost 1） |
| 统一组件语言（分组标题/表单框/子任务/hover focus/动效/ObjectCard 泄漏） | 分组标题统一 `icon + 12/16 600 大写 tracking + 计数`（Task/Todo/Idea/Media/Event/Contact）；备注/摘要/执行目标改 `.sg-detail-prose-field` **15/26 无灰底**、hover/focus 才现边；子任务改 `.sg-detail-subtask-row` 列表行（无边框行内输入 + hover 删除）；hover surface-muted / focus accent ring / 150ms；`ObjectCard.tsx` `rowMeta + leading-relaxed` 泄漏修复为 `leading-5` | `uiItem89v3.test.ts A4`、`SchemaFieldEditor.tsx`、`ObjectCard.tsx` |

#### B. PC 详情侧栏 + 列表

| 专家意见 | 落地（v2 → v3 实测） |
| --- | --- |
| 抽屉 ~480px、遮罩减淡 | 520px → **480px**；遮罩 `bg-black/20 + blur` → **`bg-black/[0.14]` 无 blur**；面板 hairline + shadow-popover |
| 顶栏 ~44px：关闭 + `⋯` | 顶栏 **44px**（`data-detail-scaffold-header`）；关闭左置、`⋯` 右置（`DetailOverflowMenu`：元数据 / AI 整理 / 删除）；`metrics.detailDrawer.headerHeight=44`、`overflowMenu=true` |
| 标题 ~17/24 600；Pinned 行 ≤3 项；标签另起一行 | 标题 **17/24 600**（手机 15/22 600）；Pinned 行 `进行中 · 高 · 01-02 12:41`（状态点+文字 / 优先级旗 / 截止，12/16 同基线）；标签单独一行 |
| 分组标题 12/16 600 muted uppercase、段间 24、标题下 8、hairline | `--sg-detail-panel-gap: 24px`、`.sg-detail-section--divided`（hairline + padding-top 8）、section 内 gap 8；实测 `sectionGap=24px`、`sectionDividedPadding=8px` |
| 属性行 label 76px 12/16 500 muted、值 13/20、行高 32、hover 整行浅底、无边框编辑 | `--sg-detail-prop-label-w: 76px`、`--sg-detail-row-min-h: 32px`、`.sg-detail-prop:hover` 整行浅底；行内 input/select/textarea 透明无边框（hover 浅底 / focus accent ring）；状态+优先级合并一行 |
| 长文 15/26 阅读档、无灰底 | `.sg-detail-prose-field`：实测 `fontSize=15px`、`lineHeight=26px`、`background=rgba(0,0,0,0)`、`borderColor=rgba(0,0,0,0)` |
| 底部 sticky 主操作 | `.sg-detail-sticky-footer`（sticky bottom + surface 94% + blur + hairline）；待办/任务/灵感抽屉均渲染，`primaryCount=1` |
| 列表行高 ~40、表头 12/600、首列 500、日期右对齐、空态 | `OBJECT_SPACING.tableCellY py-1.5 → py-2` + `[data-object-table] tbody td height:40px`；首列 `ink / 500`；日期列 `tabular-nums` 右对齐；EmptyState 保留 |
| 任务/待办/日程/灵感/剪藏/联系人统一 DetailPanel 原语与 token | `TaskDetailView` / `IdeaDetailView` / `MediaDetail` / `ObjectWorkspace`（待办/日程/账单/联系人/自定义）/ `EventAttendeeSection` / `ContactEventsSection` 全部使用 `DetailPanelBody/Section/Prop/StickyFooter/OverflowMenu` 与 `.sg-detail-*` token；笔记/剪藏整页保留阅读排版 |

#### C. 移动端（390×844）

| 专家意见 | 落地（v2 → v3 实测） |
| --- | --- |
| 字阶：meta 12/16、body 13/20、title 15/22、display 20/26；输入 ≥16px | 实测 `metrics.mobileTokens`：meta **12/16**（v2 11/15）、body **13/20**（v2 13/19）、title **15/22**（v2 14/20）、reading 15/26、section 17/24、display 20/26、hero 24/30、`strong` 16/24；全部输入控件 **16px**（`diff.inputSize=16px`）；Tab 标签 12px |
| 详情 sheet：88dvh、顶圆角 16、拖拽条 36×4、头部 44、属性行 40、单主按钮、状态+优先级合并、无空白圆角方块 | 实测 `detailSheetMobile`：`sheetRadius=16px`、`handle=36×4`、`headerHeight=44`、`--sg-detail-row-min-h=40`（状态+优先级合并行实测 55，普通属性行 40）、`stickyFooter=true`、`primaryCount=1`；状态属性行合并 select + 三档旗（移除空白复选框方块）；面板 padding 12 / 分区 gap 12 |
| 列表：行 44、左右 16、gap 8、checkbox 20/44、hairline、卡片圆角 12 无阴影、元信息 12/16 muted、仅逾期红 | 卡片容器圆角 12 去阴影；待办行左右 16 / gap 8；checkbox 20 视觉 + 44 热区保留；元信息 12/16 muted；首页逾期徽标/时间由 warning 改 **danger 红**；双行行高 48 保留 |
| 设置页 inset-grouped：组标题 12/16 uppercase、组间 16、行 44、开关 44×26、按钮 40 主 / 38 次、去全宽堆叠 | 实测 `settingsMobile`：`rootGap=16px`、卡 padding 10 / 卡内 gap 8、按钮 padding 6/10 高 **38–40px**（v2 全宽堆叠 44px）、输入 40、toggle 44×26、分组标题 12/16 600 uppercase muted；`[data-settings-actions]` 改为横向自动换行（不再 `width:100%`） |
| 日历：日期 13px、圆 ~30px、下半屏「当日议程」列表 | 紧凑日期圆 `h-[30px] min-w-[30px]`（原 32）；新增 `[data-calendar-mobile-agenda]` 下半屏当日议程（标题 `icon + 当日议程 + 计数 + 日期`、空态「当日暂无议程」；种子数据 12-30 无议程，点 12-28 的 `mobile-390-calendar-day-sheet.png` 展示条目列表） |

### 8.3 before / after computed 对照（v2 → v3，实测）

#### 字号阶梯（`UNIFIED_SIZE_TOKENS` / `metrics.mobileTokens`）

| 档位 | PC v2 | PC v3 | 手机 v2 | 手机 v3 |
| --- | --- | --- | --- | --- |
| meta | 12/16 | 12/16 | 11/15 | **12/16** |
| body | 13/20 | 13/20 | 13/19 | **13/20** |
| ui | 14/22 | **13/20（并入 body）** | 13/18 | **13/20** |
| title | 15/22 | 15/22 | 14/20 | **15/22** |
| strong | 16/24 | 16/24（仅输入/强调） | 16/22 | **16/24** |
| reading | 16/28 | **15/26** | 15/23 | **15/26** |
| section | 17/24 | 17/24 | 16/22 | **17/24** |
| display | 22/30 | 22/30 | 20/26 | 20/26 |
| hero | 28/36 | 28/36 | 24/30 | 24/30 |
| 输入控件（手机） | 16px | 16px | 14px | **16px** |
| Tab 标签（手机） | 12px | 12px | 10px | **12px** |

#### 颜色 / 对比度（`--sg-*`，WCAG 对 canvas `#F2F2F7`）

| Token | v2 | v3 | 对比度（canvas / white） |
| --- | --- | --- | --- |
| `--sg-ink-muted` | `#6E6E73` | **`#5F5F64`** | 4.54 → **5.69** / 6.35 |
| `--sg-ink-subtle` | `color-mix(muted 78%, canvas)`（≈3:1） | **`#6E6E73`** | ≈3.0 → **4.54（AA）** / 5.07 |
| `--sg-accent`（文字/描边/选中） | `#9D5E0C` | **`#A25700`** | 4.66 → **4.83** / 5.39 |
| `--sg-accent-solid`（实心 CTA 底） | （无，用 accent） | **`#9A5200`** | 白字 5.39 → **5.86** |
| `--sg-surface-inset` | （无） | **`#F8F8FB`** | 第三层输入面 |
| `--sg-shadow-card` | `0 1px 2px .04` | **`0 1px 3px .06` + 0.5px ring** | 轻阴影 + 内描边 |

#### 详情 drawers（PC 任务 / 待办实测）

| 指标 | v2 | v3 |
| --- | --- | --- |
| 抽屉宽度 | 560 → 520px | **480px**（`panelWidth=480`） |
| 遮罩 | `bg-black/20` + blur | **`bg-black/[0.14]` 无 blur** |
| 顶栏 | 44px + 可见「元数据」按钮 | **44px**：关闭 + `⋯` 溢出菜单（`headerHeight=44`, `overflowMenu=true`） |
| 标题 | 15/22 600 | **17/24 600** |
| 面板 padding / 分区 gap | 16 / 12px | 16 / **24px**（手机 12 / 12） |
| 分组分隔内衬 | 12px | hairline + **8px**（段间 24 由容器 gap 提供） |
| 属性行 label 列 / 最小行高 | 72 / 28px | **76 / 32px**（手机 68 / 40；状态+优先级合并行实测 39 / 55） |
| 属性 label / 值字号 | 12/16 500 / 13/20 | 12/16 500 / 13/20（不变，对齐与 hover 整行改进） |
| 长文字段（备注/摘要） | 15/22 灰底字段框 | **15/26 prose 无底色**（hover/focus 才现边） |
| 子任务 | 每行灰底输入框 + 垃圾桶 | **列表行 32px** + 无边框输入 + hover 删除 |
| 主操作按钮 | 任务 4 个同权重（批准/取消/完成/失败） | **唯一 primary（批准并继续执行）+ 取消 ghost**（`primaryCount=1, ghostCount=1`），底部 sticky |
| 破坏性操作 | 顶栏可见 / 底部常驻 | **收进 `⋯` 菜单**（danger 红字） |
| 待办侧栏 Pinned / 状态 | 无 Pinned；状态独立复选框方块 | **Pinned 行（进行中 · 高 · 01-02 12:41）**；状态+优先级合并一行；底部 `完成待办` primary |

#### 设置页（实测 `checks.settingsDesktop` / `checks.settingsMobile`）

| 指标 | PC v2 | PC v3 | 手机 v2 | 手机 v3 |
| --- | --- | --- | --- | --- |
| 分组（组间）间距 | 8px | 8px | 6px | **16px（inset-grouped）** |
| 分组内 gap | 8px | 8px | 6px | 8px |
| 卡片 padding / 卡内 gap | 12 / 8 | 12 / 8 | 10 / 6 | 10 / **8** |
| 按钮 padding / 高 | 4·8 / 26px | 4·8 / 26px | 6·8 / 44px | **6·10 / 38px（主 40）** |
| 操作区布局 | 横向 | 横向 | **纵向全宽堆叠** | **横向自动换行** |
| 输入控件字号 / 高 | 12/16 · 32 | 12/16 · 32 | 16px · 44 | **16px · 40** |
| 分组标题 | 12/16 600 uppercase | 同 | 13/18 600 uppercase | **12/16 600 uppercase muted** |
| 页头标题 / 卡片标题 | 22/30 / 15/22 | 同 | 24/30 / 15/22 | 24/30 / 15/22 |

#### 列表 / 日历

| 指标 | v2 | v3 |
| --- | --- | --- |
| PC 表格行高 / 首列 | 32px（py-1.5）/ 400 | **40px（py-2 + height 40）/ 500 ink** |
| 移动端卡片 | 圆角 12 + shadow | **圆角 12、无阴影**；待办行左右 16 / gap 8 |
| 移动端首页逾期 | warning 橙色 | **danger 红色** |
| 日历日期圆 | 32px | **30px** |
| 日历下半屏 | 无 | **当日议程列表**（`data-calendar-mobile-agenda`，空态 + 选中日清单 Sheet） |

### 8.4 验证

- `pnpm check` 全绿（tsc + 1439 单测 / 1420 pass / 0 fail / 19 skipped + vite build）；`pnpm build` 全绿。
- 新增回归：`src/utils/uiItem89v3.test.ts`（A1–A4 / B / C 共 6 条锁 v3 核心不变量与对比度计算）。
- 独立端口 3241 实测通过后已关闭；3000 预览未触碰；仅本地 commit，未 push。

## 9. Item 89 v4 移动端内容区边距 / checkbox 间距 / 字号再收紧（2026-12-30）

> Owner 针对 v3 移动端 390×844 反馈：「手机端表格跟页面边距还有那么大，我的内容都不够放了；checkbox 跟内容为啥间隔那么大；字体也有点大」。

### 9.1 实测环境与截图

- 独立生产实例：`PORT=3241 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离目录> node server.js`（未触碰 3000 与主数据目录）。
- 采集脚本：`scripts/verify-item89v4-cdp.mjs`；结果目录：`docs/design/ui-item89-shots/v4/`（**18 张截图 + `metrics.json`**）。
  - PC 1440×900（8 张，回归不劣化）：`desktop-1440-{home,todo-table,todo-detail-sidebar,task-detail-sidebar,calendar,search,idea,settings}.png`
  - 手机 390×844（10 张）：`mobile-390-{home,search,calendar,calendar-day-sheet,objects,todo,todo-detail-sheet,task-detail-sheet,settings,idea}.png`
  - before 对照：`docs/design/ui-item89-shots/v3/`（v3 基线）。

### 9.2 整改前后数值对照（390×844，实测 `metrics.json`）

| 指标 | v3（before） | v4（after） | 变化 |
| --- | --- | --- | --- |
| 页面左右 padding（`pagePaddingX`） | 16px（`px-4`） | **12px（`px-3`）** | −4px / 侧 |
| 待办卡片列表 left / 宽度 | 16px / 358px | **12px / 366px** | 内容宽 +8px |
| 卡片行左右内边距 | 12px（`px-3`，与页面叠加 → 左缩进 29px） | **8px（`px-2`）** | 左缩进 21px（−8px） |
| 待办行行内 gap | 6px（`gap-1.5`） | **4px（`gap-1`）** | −2px |
| checkbox 外层占位（手机） | 40px（被 `button[aria-label]` 全局 40px 撑开） | **20px**（20px 占位 + `::after -10px` 40px 热区） | −20px，不挤压内容 |
| checkbox 可见方框 | 12px | **16px** | +4px，更清晰 |
| checkbox 方框 → 标题文字视觉间距 | ≈20px | **6px**（`boxToTitleGapPx=6`） | −14px，紧贴内容 |
| 待办行标题字号 / 行高 | 15 / 22 | **14 / 20**（500） | 更紧凑 |
| 列表正文 / 摘要 body | 13 / 20 | **12 / 19** | −1 字号，行高 1.58 不压扁 |
| 元信息 meta | 12 / 16 | 12 / 16 | 不变（中文最小 12px） |
| 页面标题 display | 20 / 26 | **18 / 25** | −2 |
| 移动页头 `.sg-large-title`（hero） | 24 / 30 | **22 / 28** | −2 |
| 详情 / 弹窗标题 section | 17 / 24 | **15 / 22** | −2 |
| 长文阅读 reading | 15 / 26 | **14 / 23** | −1 |
| 详情 Sheet 标题（输入） | 16 / 22 | **16 / 20**（输入 ≥16px 规则保留） | 行高 −2 |
| 详情 Sheet 属性值 / 标签 | 13 / 20 · 12 / 16 | **12 / 19 · 12 / 16** | −1 |
| 设置页页头 / 卡片标题 / 正文 / meta | 24 / 30 · 15 / 22 · 13 / 20 · 12 / 16 | **22 / 28 · 14 / 20 · 12 / 19 · 12 / 16** | 全面 −1~2 |
| 设置 inset-grouped 间距 / 按钮高 | root 16 / group 8 / card 8 / 按钮 38–40 | 同（保持 v3） | 不劣化 |
| 日历日期圆 | 30px | 30px（日期字 13→12） | 同圆更紧凑 |
| 手机输入控件 | 16px | **16px**（`diff.inputSize=16px`） | 不变（iOS 防缩放） |
| 手机 Tab 标签 | 12px | 12px | 不变 |
| PC 1440×900 阶梯 / 抽屉 / 设置 | v3 定稿 | 同 v3（`uiItem89v4.test 89v4-4` 锁定） | 不劣化 |

### 9.3 改动清单

| 类别 | 文件 / 位置 | 改动 |
| --- | --- | --- |
| 页面/卡片边距 | `src/design/designTokens.ts`（`OBJECT_SPACING.pagePaddingX` / `SPACING.pageX`） | `px-4 sm:px-6 lg:px-8` → **`px-3 sm:px-6 lg:px-8`**（PC 不变） |
| 卡片行内边距 | `TodoView.tsx`（移动行 `px-3→px-2`、展开子项 `px-2`、gap `1.5→1`）、`NotesView` / `IdeaView` / `TaskView` / `BillView` / `EventView` / `ClipView` / `ContactView` / `GenericObjectView`（卡片 `px-3`/`px-3.5` → `px-2`；双行 gap→1.5）、`App.tsx` 对象总览行 `gap-2 px-2` | 消除 12px 页面 + 12/14px 卡片叠加缩进 |
| checkbox | `src/components/shared/ObjectCheckbox.tsx`（可见框 12→16px，勾/半选 icon 10→12px） + `src/index.css` v4 区段（手机 `main button[role='checkbox']` 20px 占位 + `::after inset:-10px` 40px 热区） | 视觉紧贴、热区不挤压内容；行内视觉间距约 20→6px |
| 移动字阶 | `src/index.css` 手机断点唯一数值源 `--text-*`、`src/design/designTokens.ts` `UNIFIED_SIZE_TOKENS.typography.mobile` | meta 12/16 · body 12/19 · ui 12/19 · title 14/20 · reading 14/23 · section 15/22 · display 18/25 · hero 22/28；strong 16/24 输入档；compact 18/24 |
| 手机 Sheet 长文 | `src/index.css` v4 校正区段 | 详情 Sheet 长文文本域保持 16px（iOS 输入）+ 舒适行高 |
| 文档 | `docs/design/typography.md §0`（§0.3 手机数值 + §0.5 移动端边距行 + §0.9 v4）、`docs/design/detail-panel.md`（§3/§5/§7 手机数值）、`docs/design/ui-feedback-acceptance.md §9` | 规范同步 |
| 回归 | 新增 `src/utils/uiItem89v4.test.ts`（4 条锁定边距 / checkbox / 移动字阶 / PC 不劣化），校准 `uiMobile.test.ts` / `uiItem89.test.ts` / `uiItem89v2.test.ts` / `uiItem89v3.test.ts` | 单一 token 源与不变量 |

### 9.4 验证

- `pnpm check` 全绿（tsc + 1443 单测 / 1424 pass / 0 fail / 19 skipped + vite build）；`pnpm build` 全绿。
- 独立端口 3241 实测通过后已关闭；3000 预览未触碰；仅本地 commit，未 push。

---

## 10. Item 95 · 表格列宽拖拽调整（2026-12-30）

> Owner：「表格视图，目前拖拽字段，排序都支持了，但是调整宽度目前好像不支持」。
> 根因：R12 已实现列宽拖拽（`resizeColumnWidths` + `data-column-resize`），但手柄是贴在表头右缘内侧的
> **6px 全透明热区**（`w-1.5 bg-transparent`，仅直接命中才 hover 变色），既无可见边界/手柄，也没有
> 单列恢复默认的入口，实际使用中「看起来就是不能拖」。

### 10.1 交互与改动

| 需求 | 落点 | 实现 |
| --- | --- | --- |
| 可发现 + 可拖拽 | `ObjectTable.tsx` 表头 | 手柄改为跨列边界的 **8px 热区**（`-right-1 w-2 z-10`），内嵌 2px 可见竖条：hover 表头显示 `line-strong` 边界、键盘 focus 显示 accent、拖拽中该列整条边界 `accent-solid` 高亮（`data-resizing` / `data-resizing-column` 钩子）；`title` 提示「拖动调整列宽（双击恢复默认，键盘 ←/→）」；`aria-valuemin/max/now` + `aria-keyshortcuts` |
| 实时预览 / 边界 | 已有纯函数 | 拖拽中实时改 `<col width:%>`（百分比权重恒和 100，无横向滚动）；邻列转移 + 最小宽度主列 18% / 数据列 8%；拖拽期间 `body` 禁选文本 + `col-resize` 光标（pointer capture + pointer move/up/cancel） |
| 键盘调宽 | 已有 | 手柄可聚焦，`←/→` ±1.5%、`Shift+←/→` ±4% |
| 双击恢复单列默认 | `objectTableModel.resetColumnWidth` + `ObjectTable` | `pointerdown` 被 `preventDefault` 后浏览器不派发 `dblclick`，改为自判 400ms 内同手柄二次按下 → 该列回到 `defaultColumnWidths` 默认百分比，其余可见列等比缩放补位（恒和 100 / selectable 96.8）；隐藏列已存宽度不动 |
| 菜单「恢复默认列宽」 | `TableConfigControl.tsx` | 表格设置面板新增独立按钮：只移除 `prefs.widths`（列顺序 / 显隐 / 排序不变），无自定义列宽时禁用；并加一行提示「拖动表头右缘调宽，双击手柄恢复该列」；原「恢复默认」语义不变（`defaultPrefs` 全量重置） |
| 持久化与复用 | 既有 `shiguang_columns_<name>` localStorage | 列宽仍写同一 `ColumnPrefs.widths`（每对象/每视图：`todo` / `note` / `custom_<spec>` …），不另起存储；与排序 `sorting`、列重排 `order`、显隐 `hidden` 互不影响、可同时回读 |
| 手势不冲突 | 表头 DOM 分区 | 排序按钮 `data-sort-button`（表头标签区）/ 列重排 grip `data-column-drag-handle`（标签左侧，HTML5 drag）/ 列宽手柄 `data-column-resize`（表头右缘 8px 跨边界 pointer 拖拽）三者区域分离；列重排与调宽各写各字段（`order` vs `widths`） |
| 移动端 | `<md` 表格隐藏 | 保持既有卡片降级（`hidden md:block`），不渲染可见列宽热区（实测 390×844 `visibleResizeHandles=0`），item 89 v4 紧凑边距不变（卡片行 left 13 / width 364） |

### 10.2 实测（独立端口 3241，PC 1440×900 / 手机 390×844）

脚本：`scripts/verify-item95-cdp.mjs`（`pnpm build` → 隔离 `SHIGUANG_DATA_DIR` + `PORT=3241` → 无依赖 CDP 实测）。
截图 + `metrics.json`：`docs/design/ui-item95-shots/`。

| 检查 | 实测 |
| --- | --- |
| hover 手柄 | 热区 8×28px，`cursor: col-resize`，竖条背景 `rgba(60,60,67,0.24)`（可见），`elementFromPoint` 命中手柄 |
| 拖拽标题列 +140px | `30% → 39.5%`，邻列执行状态 `17.5% → 8%`（触最小宽度 8%），总和恒 100，`data-resizing-column=title` 拖拽中整条边界 `rgb(154,82,0)` |
| 无横向滚动 | `tableScrollW === tableClientW`，`docScrollW <= winW`（拖拽前/中/后/刷新均成立） |
| 刷新持久化 | `localStorage.shiguang_columns_todo.widths` 回读 `title=39.5`，同时 `sorting=[{id:'priority',desc:false}]`（排序 + 列宽共存） |
| 双击手柄 | 标题 `39.5% → 29.99%`（回默认 30%），其余列 `8/17.5/17.5/17.5 → 9.26/20.25/20.25/20.25`，排序保留 |
| 列重排共存 | 设置面板「下移执行状态」改 `order` 后 `title` 宽度仍 `39.5%` |
| 恢复默认列宽 | 点击后 `prefs.widths === undefined`，`order`（title, priority, status, …）与 `sorting`（priority 升序）保留；列宽回到 `30/17.5×4`；按钮随即禁用 |
| 手机 390×844 | 表格 `display:none`（`tableVisible=false`），卡片 7 行（row left 13 / width 364 = item 89 v4），无可见列宽手柄，无横向滚动 |
| 断言汇总 | 25/25 全过（`metrics.json.ok === true`） |

截图：`desktop-1440-todo-before` / `desktop-1440-handle-hover` / `desktop-1440-todo-dragging` /
`desktop-1440-todo-after` / `desktop-1440-todo-persisted` / `desktop-1440-todo-dblclick-reset` /
`desktop-1440-table-config` / `desktop-1440-table-config-reset` / `mobile-390-todo`。

### 10.3 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/components/shared/objectTableModel.ts` | 新增 `resetColumnWidth`（恢复单列默认宽度 + 等比补位，恒和不变式） |
| `src/components/shared/ObjectTable.tsx` | 可见列宽手柄（跨边界 8px 热区 + 竖条 hover/focus/拖拽态）、双击自判重置、拖拽态 body 禁选 / 光标、`aria-valuenow`、`data-resizing*` 钩子 |
| `src/components/shared/TableConfigControl.tsx` | 「恢复默认列宽」按钮（只清 `widths`，无自定义时禁用）+ 拖拽提示行 |
| `src/components/shared/ObjectTable.test.ts` | 新增 `resetColumnWidth` 与「列宽 × 排序 × 列重排 × 持久化共存」用例 |
| `src/utils/uiItem95.test.ts`（新增） | 4 条结构回归：可发现手柄 / 双击重置 / 恢复默认列宽只清 widths / 移动端无热区 |
| `scripts/verify-item95-cdp.mjs`（新增） | 3241 端口 CDP 实测 + 截图 + `metrics.json`（25 项断言） |
| `docs/object-ui-contract.md` §12.2 / 本文件 §10 | 契约与验收同步 |

### 10.4 验证

- `pnpm check` 全绿（tsc + 全量单测 + vite build）；`pnpm build` 全绿。
- 独立端口 3241 实测 25/25 断言通过后已关闭；3000 预览未触碰；仅本地 commit，未 push。
