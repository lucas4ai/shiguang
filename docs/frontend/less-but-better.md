# 拾光前端：以「删」换百倍体验（ponytail / ultra）

> 作者：liferecords <yjmm10@yeah.net> · 方案文档，零业务代码改动、零新依赖。
> 判据：owner 已拍板「产品本质是简化，帮用户处理好事情，不要监督 agent 做事」；三条界面契约（侧栏 64→216px 原位展开、composer 恒底、关键信息区固定仅数据区滚动）不可破。
> 规模基线：`src/App.tsx` 5231 行；前端 `src/` 约 5.9 万行；9 内置对象视图 + 全部对象 + 自定义；设置页 12 个面板。

## 1. 该删什么（14 项，按「无用户价值」程度排序）

| # | 删除对象 | 证据（文件:行） | 影响评估 |
|---|---|---|---|
| 1 | 首页闲置水波/纸船/记忆瓶 Canvas 演出 | `src/components/IdleDioramaOverlay.tsx:263`（447 行），`src/features/CaptureComposer.tsx:970`，`src/utils/idleDioramaState.ts`（50 行） | 纯氛围美术，不产生一条结构化数据；首屏常驻双 canvas 循环。删后首页只剩输入框，聚焦更快 |
| 2 | 「合并到已有对象 or 新建」阻断确认弹窗 | `src/features/CaptureRoutePrompt.tsx:21`（118 行），`src/App.tsx:2278`、`2391-2499`、`5208` | 典型「请用户监督 agent」；30s「拒绝」撤销已兜底。删后输入直达写入，少一次模态、少 2 次点击 |
| 3 | 设置页「多端同步通道（Phase 2 预留）」 | `src/features/SettingsView.tsx:758-806` | 4 个选项里 3 个标「预留」，ADR-008 §7 明确多端同步未做；误导用户以为可开启 |
| 4 | 设置页「已注册对象规范」raw JSON 浏览器 | `src/features/SettingsView.tsx:819-879` | 展示 `actions`/`merge_rules`/完整 JSON，是开发者控制台，不是用户功能 |
| 5 | 设置页 Embedding 引擎适配 + ASR 测试 | `src/features/SettingsView.tsx:574-710`、`713-755` | 适配器/维度/测试按钮属服务端 env 与运维；语音能力本身保留，仅删配置与测试 UI |
| 6 | 设置页「检索与语义召回（实验）」+ p95 采样 | `src/features/SettingsView.tsx:404-428`，`src/features/SearchView.tsx:505` | 默认关闭的实验开关 + 毫秒指标，用户不关心；检索结果本身不动 |
| 7 | Toast「反馈」+ DebugFeedbackPanel + 偏好提炼/采纳 | `src/components/shared/Toast.tsx:215-225,237-242`，`src/components/shared/DebugFeedbackPanel.tsx:25`，`src/features/settings/AiDebugLogPanel.tsx:208`，`src/features/settings/PreferenceLearningPanel.tsx:231` | 要求用户给 AI 打分、写说明、逐条采纳偏好 = 监督 agent；内部日志保留供追溯，但移出主流程 |
| 8 | ObjectMetaPanel「测试 AI 补丁合并」 | `src/components/ObjectMetaPanel.tsx:499`、`:169` | 用户元数据抽屉里的开发自测按钮，无业务语义 |
| 9 | 首页 ScopeSelector 类型多选 + 各页 ScopeTargetSelector | `src/components/shared/ScopeComposer.tsx:110,206`，`src/components/shared/ScopeSelector.tsx`，`src/components/shared/ScopeTargetSelector.tsx`（285 行） | 让用户在输入前先指定「AI 可写哪些对象」= 预判分流；默认「全部 / 当前对象」已能工作，选择器只增加决策负担 |
| 10 | Composer 前置快捷推荐 chips | `src/utils/composerSuggestions.ts`（224 行），`src/features/CaptureComposer.tsx:872-892`，`src/components/shared/ScopeComposer.tsx:104,191` | 为 9 类对象维护命令模板教学（「标记已付」「改金额」），是自然语言 Agent 尚未可信时的训练轮 |
| 11 | 对象内多视图切换与展示旋钮 | `src/features/TodoView.tsx:90,501`、`src/features/NotesView.tsx:95`、`src/features/media/MediaView.tsx:67,101,305`、`src/features/idea/IdeaView.tsx:69,126-127`、`src/features/task/TaskView.tsx:69,355`、`src/features/clip/ClipView.tsx:69,335`、`src/features/event/EventView.tsx:422`、`src/features/custom/GenericObjectView.tsx:18,96` | 同一份数据 2–4 种渲染 + 列数/紧凑/时间粒度持久化；不新增信息，只增加状态与维护面 |
| 12 | 「全部对象」Schema 字段表页 + 类型筛选 Tab | `src/App.tsx:4590-4686`、`:4424` | 「按 Schema 展示全部字段」面向开发者，与 9 个类型页、检索页三重重复 |
| 13 | 每页「新建 X」表单弹窗 + 空态「去记录」 | `src/App.tsx:4620-4638,4704-4726,5200`，`src/features/ObjectFormModal.tsx` | 与底部 composer 重复入口；保留一个全局兜底即可 |
| 14 | 历史页跳转设置页调试日志的 `setTimeout` 滚动 | `src/features/HistoryView.tsx:86-92`（`data-history-ai-debug-link` 按钮）+ `src/App.tsx:5085-5093`（`setTimeout` 滚动） | 跨页 DOM 滚动技巧，只为把用户送去开发面板（按钮本身保留，只删 `setTimeout` 跳转） |

## 2. 该合并什么

**2.1 9 对象视图 → 1 骨架 + 少量专属槽位**（侧栏「对象」二级 9 项收为 1 项，页内按状态/类型筛选）：

```
┌─ 对象 ──────────────────────────────────────────┐
│ [全部] [待处理] [账单] [日程] [视觉] …           │  ← 一行类型/状态筛选，非 9 个侧栏入口
│ ┌ 标题 / 状态点 / 时间 ────────── 来源 ↗ ┐      │  ← 统一骨架（envelope + title/status）
│ │ 正文或摘要（Markdown / 摘录 / OCR）    │      │
│ │ [专属槽 1–2 项]  #tag  · 依据 N 条     │      │
│ └────────────────────────────────────────┘      │
│ 专属槽：todo=截止/子任务 · bill=金额/已付 ·      │
│ event=起止/参与者 · contact=生日/电话 ·          │
│ media=缩略图/回看 · clip=原文链接/高亮 ·         │
│ idea=成熟度/触发场景 · task=权限/执行日志 ·      │
│ note=正文/目录                                  │
└─────────────────────────────────────────────────┘
         ↑ 底部 ScopeComposer 恒底（契约不变）
```

**2.2 设置页 12 面板 → 3 组**（保留 `main` 级整页滚动、无 composer）：

```
数据          导出/导入 JSON · 主题 · 软删恢复（删除 #3/#4/#6）
自动化        每日结算开关 + 上次摘要 · 提醒说明（「自动做完 + 可拒」）
高级(折叠)    自定义对象配方 · AI 节点 · 意图规则（删除 #5/#7/#8/#14）
```

## 3. 该保留什么（不能碰）

1. **底部 ScopeComposer**：`src/components/shared/ScopeComposer.tsx:61`，首页居中、类型/详情页 `shrink-0` 恒底；`@` 引用镜像层度量铁律见 `docs/object-ui-contract.md:§4.5`。
2. **Toast 30s「拒绝」撤销**：`src/components/shared/Toast.tsx:65-99`、`src/App.tsx:3294`，`UNDO_WINDOW_MS` + `UndoBatch` 整批回滚——「不弹确认」的前提。
3. **回答「依据」**：`src/App.tsx:4467-4495`，白名单过滤后逐条可点击跳源（`docs/adr/011-qa-citations.md`）。
4. **到点提醒 + 每日结算**：`src/utils/dueReminders.ts:186`、`src/utils/dailySweep.ts:51`，只读提醒/批量可逆结算，不自动置账单已付或完成逾期待办。
5. **人工字段锁**：`field_locks` / `PROTECTED_FIELDS` 在 `mergeObjectScopedPayload` 与 `applyHumanFieldPatch` 链路，AI 不得覆盖。
6. **@引用 / `[[双链]]`**：`src/utils/mentionSegments.ts`、`src/App.tsx:3641`，提交文本 `@标题` 前缀不变。
7. **历史可追溯**：`HistoryView` 的原件 / OpLog / 快照 / `derived_from` 血缘、设置页导出包。
8. **界面契约**：侧栏 64→216px 原位展开（`src/components/ProgressiveSidebar.tsx:246-263`）、composer 恒底、关键信息区固定仅数据区滚动（`docs/object-ui-contract.md:§4.4`）。

## 4. 极简闭环

```
输入                处理好                    可反悔                  到点提醒
─────              ──────                  ──────                  ────────
┌──────────────┐   ┌────────────────────┐   ┌────────────────────┐  ┌──────────────────┐
│ 拾光          │   │                    │   │ 已完成：新建「周报」 │  │ 到点：明天 9:00  │
│              │   │  （无中间态、       │   │ 更新「车辆保养」   │  │  车辆保养         │
│  明天9点提醒  │──▶│   无确认弹窗）     │──▶│ [查看] [拒绝 28s]  │  │ [查看]           │
│  车辆保养 ↵   │   │                    │   └────────────────────┘  └──────────────────┘
│  [↵]          │   │  composer 恒底      │        30s 内点「拒绝」        自动 ack / 已读
└──────────────┘   └────────────────────┘        = UndoBatch 全回滚
```

| 步 | 最少点击数 | 最少状态切换 | 说明 |
|---|---|---|---|
| 输入 | 1（聚焦）+ Enter | 1（idle → submitting → 已写） | 语音/附件不额外增点击；无 scope 选择 |
| 处理好 | 0 | 0（同步落库 + toast） | 合并/新建/改字段由后端默认决定 |
| 可反悔 | 1（「拒绝」） | 1（UndoBatch rollback） | 不点即视为接受，30s 后自动收起 |
| 到点提醒 | 0（弹提醒）；可选 1（「查看」） | 0（只读查询 + ack） | 不修改对象字段 |

## 5. 最小高收益改造 Top5

> 「改动」= 改 + 增行数（删行不计），每项均 ≤100 行、零新依赖、不破三条契约；按「收益 ÷ 改动量」排序。

| 排名 | 改造 | 删 / 改 / 增 | 用户感知收益 |
|---|---|---|---|
| 1 | 删首页 IdleDioramaOverlay + idle 状态机 | −497 / ~15 / 0 | 首页一屏只剩输入框，零装饰 canvas 与 CPU，注意力直接落到「写什么」 |
| 2 | 删 CaptureRoutePrompt + 默认自动决策（合并优先，30s「拒绝」兜底） | −230 / ~20 / ~8 | 全产品唯一阻断式确认弹窗消失，输入→写好一步到位 |
| 3 | 删设置页 6 个低价值面板（同步预留/规范 JSON/Embedding/ASR/语义实验/性能） | −420 / ~20 / 0 | 设置从 12 块变 3 组，用户不再被「预留/实验」吓退 |
| 4 | 删对象多视图与展示旋钮，保留单骨架 + 1 默认视图 | −350 / ~55 / 0 | 9 类对象一套骨架，无视图偏好状态与切换动画维护 |
| 5 | 删 Toast「反馈」与元数据「测试 AI 补丁合并」 | −150 / ~20 / 0 | 主流程不要求用户评价/教 AI；「拒绝」本身即最干净的负反馈 |

## 6. 质疑清单（ultra 级）

- **100× 不该靠前端实现的部分**：合并/去重/转类型/字段冲突应由后端 triage 契约与 `If-Match` 吞掉（`docs/qa/findings.md:49` 已证明确定性命令可做），前端连「确认合并」都不该出现；AI 节点、Embedding、ASR 应完全由服务端 env 决定；到点结算应由服务端调度，浏览器只负责展示结果。
- **伪需求**：任务执行可视化（已否决）、多端同步预留 UI、语义召回实验开关、p95 延迟展示、Spec Registry JSON 浏览器、逐条采纳偏好学习、提示词版本标签、设备 ID 编辑。
- **反问**：9 个对象真的需要 9 个侧栏入口吗？用户真的需要在输入前选「作用域」吗？删除前真的需要二次确认而非 30s 撤销吗？「100× 体验」是不是等于「把设置页从 12 块删到 3 块 + 去掉所有弹窗和仪表盘」？
- **底线校验**：删的是「让用户监督/配置/欣赏 agent」的 UI，不是「把事情处理好」的能力；UndoBatch、依据、字段锁、历史血缘一条不动。

---

**跳过了什么**：未改任何业务代码、未跑 `pnpm check`、未逐行审计 `src/utils/agentOrchestrator.ts` 与 `server/` 的写入链路（仅以 `App.tsx` 接线和 ADR 为准）。
**未检查什么**：未做真机浏览器交互回归与视觉截图；未核对每个被建议删除的开关在 QA 脚本 `docs/qa/` 中的断言依赖。
**用户须知的风险**：① 删除 `CaptureRoutePrompt` 后合并决策前移，需确保 AI/路由误判率足够低，否则「拒绝」点击率会上升；② 删除 Toast「反馈」会切断 ADR-014 偏好学习现有数据源（可用 UndoBatch「拒绝」事件替代，但需另立设计）；③ 视图/设置删除会与既有 QA 用例和文档（§4.4、§4.6、ADR-009/014）冲突，实施时需同步更新断言与契约。
