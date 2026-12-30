# ADR-007：AI 助理 = 执行型 Agent —— 能力范围、自主度分级与智能化架构

- 状态：Accepted（设计稿；本文只定契约与分期计划，**不改产品代码**。实施进度逐项标注「已实现 / 缺」，以 main `eed3437` 为准）
- 代码依据：`src/App.tsx`、`src/components/shared/{scopeActions,objectCommands,Toast,toastState}.ts`、`src/features/*/scopeHandler.ts`、`src/utils/{candidateObjects,timeOfDay,undoBatch,intentRules,semanticRecall}.ts`、`src/adapters/indexeddb-repo.ts`、`src/services/semanticRetriever.ts`、`packages/core/src/{types,repository,sync-merge,task-fields,contact-reminder,attendee-relations,semantic-retriever,activity-timeline}.ts`、`packages/spec/schemas/task.v1.json`、`server/ai/{prompt,triage,app}.ts`
- 关联：`docs/adr/001-architecture.md`（本地优先分层）、`docs/adr/002-data-contract.md`、`docs/adr/003-retrieval.md`（倒排/语义召回）、`docs/adr/004-ai-orchestration.md`（C5 跨对象操作契约、§6 30s 拒绝撤销）、`docs/adr/005-final-plan.md`（提醒第一版边界）、`docs/adr/005-object-recipes.md`（event/contact/`attendee`）、`docs/adr/006-assistant-multi-object.md`（候选注入 / `object_id` / 关系契约）、`docs/api-contract.md` §3、`docs/object-ui-contract.md` §4.4
- 日期：2026-12-25

---

## 0. 问题与目标（owner 反馈）

> 「你需要确定一下 ai 能够处理的范围以及 ai 智能化，而不是简单的 ai chat，需要具备 agent 的功能」

### 0.1 为什么现在还只是「AI 分流器」

拾光当前不是 chat（没有对话端点、没有多轮会话、没有流式吐字），但**也不是 agent**：它是一轮「理解 → 生成 `items[]` → 客户端落库」的确定性分流器。

| 维度 | 现在 | 执行型 Agent 应有 |
| --- | --- | --- |
| 目标 | 单轮把原话填成 1~N 个对象（`src/App.tsx:1059` 单次 `POST /api/ai/triage`） | 有目标（plan）、可拆成多步 tool_calls |
| 工具 | 无注册表；能力散落在 `ScopeActionHandler`、AI 落地循环里 | 单一事实来源的 `AgentTool` 注册表 + JSON schema |
| 记忆 | 只注入当前候选对象（`src/utils/candidateObjects.ts:253`）与当前对象全字段（`src/components/shared/scopeActions.ts:182`） | 加 ≤300 字派生画像 + 操作历史引用，不塞全库 |
| 自主度 | 只有 L0/L1（+ 确定性命令 L3 两段式） | L0–L5 分级，按副作用与权限逐级放权 |
| 执行位置 | 客户端（本地 IndexedDB 是唯一真相） | 仍然是客户端 Orchestrator，服务端只做推理代理 |
| 确认/撤销 | 30s 拒绝撤销 UndoBatch（`src/utils/undoBatch.ts:24`）+ 合并路由确认卡（`src/features/CaptureRoutePrompt.tsx`） | 沿用并按级别扩展：`awaiting_approval` 任务确认卡、permission_scope 白名单 |
| 审计 | `RawEntry` / `ProcessingRun` / `SyncOp(OpLog)` / `ActivityLog` / `relations` | 同上，多步按 tool_call 逐条留痕，失败记 `corrections` |
| 可中断 | 只有 `submitting` 布尔互斥（`src/App.tsx:1981`） | 步数/超时/用户取消/拒绝撤销均可中断 |

### 0.2 目标

把拾光的 AI 明确定义为**执行型个人助理 agent**：

1. **有目标**：把用户自然语言目标拆成可验证的 plan / steps；
2. **有工具**：本地确定性能力统一注册为带 JSON schema 的工具，工具清单由注册表生成（单一事实来源）；
3. **有记忆**：本地派生的 `assistantProfile`（≤300 字）+ 候选对象 + 操作历史，不塞全库；
4. **有边界**：按副作用/自主度 L0–L5 分级授权，确认/撤销/白名单/人工锁齐备；
5. **可多步**：Plan → Act → Observe 循环，客户端执行（数据在 IndexedDB），最多 N=4~5 步；
6. **可审计**：`OpLog / ProcessingRun / ActivityTimeline / relations` 逐条可追溯；
7. **可中断**：步数上限、超时、用户取消、30s 拒绝撤销。

**不变的产品定位**：本地优先（服务端只做 AI 代理，密钥不出后端，`docs/api-contract.md` §3）、zero new deps、共享层与 `src/App.tsx` 导航骨架不被对象 worker 改写、`@ 引用` 链路不动。

---

## 1. 现状证据盘点（file:line）

### 1.1 已实现的确定性底座（可直接复用为 Agent 工具）

| 能力 | 证据 | 说明 |
| --- | --- | --- |
| 原件先行 + 幂等运行 | `src/App.tsx:2129` `putRawEntry`；`:1055` `putProcessingRun(pendingRun)`；`packages/core/src/ai-adapter.ts:30` `buildIdempotencyKey` | 原件/运行先落库，AI 失败不产生半成品 |
| 单轮 triage | `src/App.tsx:1059` `fetch('/api/ai/triage')`；`server/ai/app.ts:329`；`server/ai/triage.ts:327` `runAITriage`；`server/ai/prompt.ts:9` `TRIAGE_SYSTEM_INSTRUCTION`、`:116` `TRIAGE_RESPONSE_SCHEMA` | 响应仅 `items[]` + 可选 `answer`，**无 `tool_calls` / `plans` / `relations`** |
| 候选对象注入 | `src/utils/candidateObjects.ts:42` `CANDIDATE_LIMITS`（≤10 条/140 字每行/1800 字整块）、`:253` `buildCandidateBlock`；`src/App.tsx:2147-2151`、`src/components/shared/scopeActions.ts:208` | home/type 注入【候选对象】；object 作用域由【当前对象完整信息】给全字段 |
| `items[].object_id` 更新 | `src/App.tsx:1433-1437` 白名单（候选 ids ∪ targetObjectId）、`:1212` `applyAIPartialUpdate`；`server/ai/triage.ts:27-40` `TriageItem`；`server/ai/prompt.ts:24` | 越界 → 降级新建 + `ProcessingRun.output_corrections`（`src/App.tsx:1484`、`:1683`） |
| attendee 客户端兜底 | `src/utils/candidateObjects.ts:285` `matchAttendeeContacts`（唯一标题命中）；`src/App.tsx:1643-1675`、`packages/core/src/attendee-relations.ts:19` | 新建 event × 全库 live contact 标题子串唯一命中 → `putRelation(attendee, 'ai')`；不靠模型输出 `relations` |
| 30s 拒绝撤销 | `src/utils/undoBatch.ts:24` `UNDO_WINDOW_MS=30_000`、`:58` `createUndoBatch`、`:199` `rollbackUndoBatch`；`src/App.tsx:1989`、`:857`；`src/components/shared/Toast.tsx` / `toastState.ts` | 每次 scope 提交建 UndoBatch，对象/关系/raw/run 全部快照；拒绝时硬删新建、回写 BEFORE、并发修改跳过 |
| 确定性命令层 | `src/components/shared/scopeActions.ts:119` `registerScopeActionHandler`、`:152` `runScopeActionHandlers`、`:49` `ScopeActionContext`；`src/components/shared/objectCommands.ts:320` `planLifecycleCommand`、`:527` `handleObjectLifecycleCommand`、`:612-616` 注册 `*` 兜底；8 个 `src/features/*/scopeHandler.ts`（如 `bill/scopeHandler.ts:224-261`、`task/scopeHandler.ts:72,152-159`） | 合并/删除/转类型、标记已付、任务授权等已确定性实现；先于 AI 执行（`src/App.tsx:2067`） |
| C5 规范句式 | `server/ai/prompt.ts:54-62`；`docs/adr/004-ai-orchestration.md` §2.2；`scopeActions.ts:645/721/754` `parseMerge/Delete/ConvertCommand` | AI 只给规范句式 `answer`，用户重发命中命令层；purge 永远 UI-only（`src/App.tsx:2817-2832`） |
| 意图规则库 | `src/utils/intentRules.ts:51-168` 10 条内置规则；`src/App.tsx:2140` 注入；`src/features/custom/IntentRulePanel.tsx` | 只影响提示，不直接写库；均为单 spec 类型级，**尚无 ADR-006 §2.7 复合规则** |
| 口语时段表 | `server/ai/prompt.ts:36-40` 硬规则 12；`src/utils/timeOfDay.ts` `TIME_OF_DAY_TABLE` | 「晚上→19:00」「提醒提前 1h」硬规则 + 客户端镜像 |
| 人工锁 / 保护字段 | `packages/core/src/sync-merge.ts:160-193`（`:177` `blocked_by_human_lock`）；`scopeActions.ts:295` `PROTECTED_FIELDS`、`:304-327` `mergeObjectScopedPayload` | AI 写入不得覆盖 human 锁字段、`title` 等保护字段；显式 null 清空受 required/human 锁约束 |
| 审计四件套 | `packages/core/src/types.ts:11` `RunStatus`、`:121` `ProcessingOutputRef`、`:128` `ProcessingRun`、`:142` `output_corrections`、`:148` `ObjectRelation`、`:229` `ActivityLog`；`packages/core/src/activity-timeline.ts:147` `buildTimelineEntries`；`src/adapters/indexeddb-repo.ts:729` `putRelation`、`:736` `deleteRelation` | 逐字段 `SyncOp` + `raw_id → run_id → object_id` 血缘 + 时间线 |
| 检索底座 | `src/adapters/indexeddb-repo.ts:900` `repository.query`；`packages/core/src/search-index.ts:168` `queryInvertedIndex`；`src/utils/semanticRecall.ts:12,32`；`packages/core/src/semantic-retriever.ts:91` `vectorSearchAllowed` | 倒排 + 语义（RRF）已就绪；**仅 SearchView / 候选注入使用，未作为 AI 工具暴露** |
| task 对象 schema | `packages/spec/schemas/task.v1.json`（5 态、`permission_scope`、`logs`/`artifacts`、`actions: approve_run`、`events`）；`packages/core/src/task-fields.ts:13,32,126,136,149`；`src/features/task/TaskView.tsx:100-103`；`src/App.tsx:2546` `handleApproveTask` | **schema 与人工授权 UI 已就绪**，但没有 agent 运行时驱动它 |

### 1.2 结构性缺口（Agent 化要补的 7 件事）

| # | 缺口 | 证据 |
| --- | --- | --- |
| G1 | **无 Tool 契约与注册表**：server 只有 `/api/ai/{triage,embed,transcribe,transcribe/stream,providers,health}`（`server/ai/app.ts:173,197,201,252,329,379`），无工具清单/调用协议；`grep tool_calls\|AgentTool` 全仓为空 | 能力只能硬编码在 prompt 与 `App.tsx` 落地循环 |
| G2 | **无 Plan / 循环**：`runAITriageForRaw` 一次 fetch 后直接 `for (const item of items)` 写库（`src/App.tsx:1427` 起），无 observation 回传、无多步终止条件 | 无法完成「检索 → 汇总 → 建笔记 → 设提醒」这类链式目标 |
| G3 | **无模型侧关系输出**：`TRIAGE_RESPONSE_SCHEMA` 无 `relations[]`（`server/ai/prompt.ts:116-226`），客户端只有 event→contact 的 attendee 兜底（`src/App.tsx:1643`）；ADR-006 P1 未实施 | 上次的会议纪要/多对象关系无法由模型表达 |
| G4 | **无任务运行时**：`task` 对象可建、可人工授权（`src/App.tsx:2546`），但无 agent 把 `queued → awaiting_approval → running → completed/failed` 与 tool_calls 串起来；`permission_scope` 未作用于工具白名单 | L4 只有壳，没有执行体 |
| G5 | **无记忆画像**：`src/utils/` 无 `assistantProfile.ts`；ADR-006 §2.0 的 ≤300 字画像块未落地 | 「熟悉我所有想操作的内容」目前只靠当次候选注入 |
| G6 | **无主动能力**：`reminder_at` 只是字段，无到期扫描/定时触发/周回顾；`listUpcomingContactCelebrations`（`packages/core/src/contact-reminder.ts:160`）仅在 `ContactView.tsx:169,185` 按需展示；ADR-005 定稿亦注明提醒 v1 不生效 | L5 完全空白 |
| G7 | **多步审计/撤销粒度不足**：`ProcessingRun.outputs` 是对象级（`types.ts:121`）、无 step/tool_call 明细；`formatTriageOutputsNotice`（`scopeActions.ts:504-530`）只报新建/更新条数，不含关系摘要 | 多步失败/部分回滚与可解释性不足 |

---

## 2. AI 能力范围矩阵（按副作用 / 自主度分级）

### 2.1 分级矩阵 L0–L5

> 级别 = **允许的最大副作用 × 自主度**。低级别能力默认包含在所有高级别中；跨级升级必须由显式授权或规范句式确认触发，不因模型「觉得自己会」而自动升级。

| 级别 | 能做什么 | 例子 | 执行方式 | 门禁（确认 · 撤销） | 现状（file:line） |
| --- | --- | --- | --- | --- | --- |
| **L0 只读理解** | 检索、问答、总结、找对象、统计、查关系；**零副作用** | 「上个月的 OpenAI 账单一共多少？」「我和郭飞有哪些日程？」「这个账单什么时候扣款？」 | 纯答案 `answer`；或注册 `search_objects` / `get_object` / `list_relations` 只读工具，只回传 observation 不写库 | 无确认；不写库无需撤销；`local_only` 对象只在本地检索，语义通道受 `vectorSearchAllowed` 守卫（`semantic-retriever.ts:91`） | **部分已实现**：object 作用域问答 `answer` + `items: []`（ADR-004 §2.1、`src/App.tsx:1700` 分支）、search 作用域检索（`src/App.tsx:2050-2065`）、`repository.query`（`indexeddb-repo.ts:900`）；**缺**：L0 以工具形式接入 Agent 循环、跨对象聚合问答 |
| **L1 单步写** | 新建 / 更新对象、写 `references`/`attendee`/`related_to`、设提醒、打标签 | 「明天下午3点和张三开会」「晚上跟郭飞聚餐请提醒我」「把这个账单金额改成 168」 | 单轮 triage：`items[]`（可选 `object_id`）+ 客户端 attendee 兜底；Plan 内单步 `create_object`/`update_object`/`write_relation` | **自动执行 + 30s 内「拒绝」可撤销**（`undoBatch.ts:24`）；作用域锁定 `resolveAllowedSpecUrns` / `filterTriageItemsByScope`；人工锁 `field_locks` 拦截；`object_id` 候选白名单 | **已实现（主体）**：`src/App.tsx:1012-1695`、`:1433-1437` `object_id` 白名单、`:1643-1675` attendee 兜底、`:1212` `applyAIPartialUpdate`、`undoBatch.ts:199`；**缺**：模型侧 `relations[]`（ADR-006 P1）、`requires_confirmation`/`low_confidence`、多对象关系摘要 toast |
| **L2 多步编排** | 一句多对象 / 多关系 / 检索后再写，步骤间有数据依赖 | 「明天下午3点和张三开会，顺便把上次的会议纪要关联上」「把我和郭飞相关的日程整理成一篇笔记，明天提醒我看」 | Plan → Act → Observe 循环（客户端 Orchestrator 执行工具，observation 回传 server 下一轮，≤N=4~5 步）；候选注入 + `items[].object_id` + `relations[]` 仍是单步等价写法 | 每步白名单/schema 校验；整个 plan 共用**一个 UndoBatch**（30s 拒绝 = 整批回滚）；单步失败记 `corrections` 并继续或终止；关系 kind 白名单（ADR-006 §2.3） | **部分已实现**：多 `items[]` 逐个落库（`src/App.tsx:1427` 起）+ 候选注入 + `object_id` 更新 + attendee 兜底 + UndoBatch；**缺**：`relations[]` 契约、客户端 Orchestrator 循环、多步 toast 摘要与部分失败语义 |
| **L3 确定性重操作** | 合并 / 删除 / 转类型 / 批量标记已付 / 状态流转 | 「把「A」合并到「B」」「删除这个账单」「把这条转成待办」「把所有未付账单标记为已付」 | **确定性命令 + 规范句式（C5）**：AI 不直接执行破坏性动作，只回 `answer` 规范句式；用户重发 → `runScopeActionHandlers` 命中 `objectCommands` / `scopeHandler` 执行；**purge 永远 UI-only** | 两段式（生成句式 → 用户确认重发）；`mergeObjects` 冲突提示（`objectCommands.ts:174`）；30s UndoBatch 可回滚软删/合并/字段；purge 无命令、无 AI 工具 | **已实现**：`server/ai/prompt.ts:54-62`、`scopeActions.ts:645/721/754`、`objectCommands.ts:320,527,612-616`、`bill/scopeHandler.ts:224-261`、`src/App.tsx:2720` `mergeObjects`、`:2687` `softDeleteObject`、`:2817-2832` purge UI；**缺**：批量破坏性操作的二次确认卡（若启用模型直调） |
| **L4 任务型长任务** | 落 `task` 对象持续追踪的多步/异步工作，可含外部工具 | 「整理本月账单成报告并查一下 OpenAI 最新价格」「跑一个数据清理任务」 | 落 `task` 对象：`status: queued → awaiting_approval → running → completed/failed`，`logs[]` / `artifacts[]` 逐步追加；`permission_scope: local_read\|local_write\|network\|exec` 限定该任务可调用的工具集合 | **`awaiting_approval` 强制授权门禁**（`approve_run` / `handleApproveTask`）；确认卡列出工具清单与影响范围；`permission_scope` 工具白名单；每步可中断；30s UndoBatch 对其本地写生效 | **仅 schema + 人工授权已实现**：`packages/spec/schemas/task.v1.json`、`packages/core/src/task-fields.ts:13,32,126,136`、`src/features/task/TaskView.tsx:100-103`、`src/App.tsx:2546` `handleApproveTask`、`task/scopeHandler.ts:72`；**缺**：task 运行时、`permission_scope` 与工具注册表的绑定、network/exec 执行器 |
| **L5 主动代理** | 用户配置后按时间/规则主动触发，不等待输入 | 账单到期提醒、联系人生日/纪念日提醒、日程提醒、复合规则触发、每周复盘生成 note | 本地定时/到期扫描器（应用前台轮询 + 打开时补扫，`setInterval` 不常驻后台）；命中规则 → 生成提醒/复盘 note 或 `ProcessingRun(actor_kind:'ai')`；结果写 `ActivityLog` | **用户显式配置开关，可随时关闭**；主动写一律 L1 级副作用 + 30s 拒绝撤销；不自动发系统通知（ADR-005 定稿：第一版应用内提示，不做系统推送）；不自动执行 L3/L4 | **缺**：无调度器、无到期扫描、无周回顾；仅 `reminder_at` 字段与 `listUpcomingContactCelebrations`（`contact-reminder.ts:160`、`ContactView.tsx:169`）按需计算；规则库仅用于输入提示（`intentRules.ts`），不是触发器 |

### 2.2 明确「不做」红线（任何级别都不可越）

| 红线 | 约束 | 依据 |
| --- | --- | --- |
| 无确认破坏性批量 / purge | AI 不输出 `purge` 工具；不绕过 C5 两段式直接 merge/delete/convert；批量删除/合并必须逐条结果展示且可撤销（或显式确认卡） | `docs/adr/004-ai-orchestration.md` §2.2、`server/ai/prompt.ts:54-62`、`src/App.tsx:2817-2832` |
| 编造数据 | 不编 `object_id`、不编时间/金额/URL、候选里没有的对象不强行建关系、纯问答不造 `items` | `server/ai/prompt.ts:24-25,34,54-62`、`src/utils/candidateObjects.ts:239` |
| 绕过 `field_locks` / human 锁 | AI 写入一律走 `mergeObjectScopedPayload` + `applySyncOp`；`blocked_by_human_lock` 必须跳过并记 `output_corrections` | `packages/core/src/sync-merge.ts:160-193`、`scopeActions.ts:295,304-327` |
| 未授权 network / exec | `permission: network\|exec` 的工具默认不注册；仅在用户显式授权后临时放行并写 `task.logs`；不执行任意 shell/脚本 | `packages/spec/schemas/task.v1.json` `permission_scope`、`docs/api-contract.md` Origin 白名单 |
| 越权作用域 / 跨作用域写 | `type`/`object` 作用域的 `allowedSpecUrns` 硬过滤；关系目标窗受限；`attendee` 仅 `event → contact`；`derived_from` 仅客户端自写 | `scopeActions.ts:163,268`、`docs/adr/006-assistant-multi-object.md` §2.3/§2.4 |
| 服务端存数据 / 服务端执行本地写 | 服务端不存对象，所有对象读写必须在客户端 Orchestrator；`/api/ai/*` 只做验证、推理、形状清洗与透传 | `docs/api-contract.md` §3、`docs/adr/001-architecture.md` |
| 静默覆盖用户并发编辑 | 撤销批用 `isSameObjectState` 比对 AFTER 状态，不同则跳过并提示 | `src/utils/undoBatch.ts:113`、`docs/adr/004-ai-orchestration.md` §6.4 |

---

## 3. Agent 架构（要补齐什么）

### 3.0 总体拓扑

```
用户输入 (ScopeComposer / CaptureComposer)
   │  先落 RawEntry + UndoBatch + 确定性命令层(scopeActionHandlers / objectCommands)
   ▼
客户端 Orchestrator (src/utils/agentOrchestrator.ts，写库仍由 App.tsx 单一 writer)
   ├─ 上下文构造：now / scopeHint / intentRules / candidateBlock / objectContext / profile
   ├─ 工具注册表 (src/utils/agentTools.ts) ──生成──▶ 工具清单注入 server（单一事实来源）
   │                                       └──校验──▶ 客户端 step 入参白名单
   │
   │  Plan → Act → Observe 循环（≤N=4~5 步，每步经 POST /api/ai/agent/step）
   │    ├─ server 返回 tool_calls[] / answer / stop_reason
   │    ├─ 客户端白名单 + JSON schema 校验 + permission_scope 过滤
   │    ├─ 按工具执行（调用现有确定性能力，走 SyncOp / OpLog / field_locks / UndoBatch）
   │    ├─ 收集 observation（含失败与 corrections）
   │    └─ observation 回传 server 下一轮
   │
   ├─ 任务对象化：长任务落 task（status / logs / artifacts / permission_scope）
   ├─ 门禁：awaiting_approval 确认卡 / 30s 拒绝撤销 / 人工锁
   └─ 反馈与审计：ProcessingRun(outputs + step 明细 + corrections) / Toast / ActivityTimeline
```

### 3.1 Tool 契约 + 工具注册表

#### 3.1.1 `AgentTool` 契约（新文件 `src/utils/agentTools.ts`）

```ts
export type ToolSideEffect = 'none' | 'write' | 'destructive' | 'external';
export type ToolPermission = 'local_read' | 'local_write' | 'network' | 'exec';

export interface AgentTool {
  name: string;                       // 稳定蛇形名，如 'update_object'
  description: string;                // ≤120 字，给模型看
  input_schema: Record<string, unknown>; // JSON Schema（手写轻量校验，零新依赖）
  side_effect: ToolSideEffect;
  permission: ToolPermission;
  requires_confirm?: boolean;         // destructive / external 默认 true
  undoable?: boolean;                 // 是否纳入当前 UndoBatch
  /** 仅本地读/写工具在客户端执行；执行上下文复用 ScopeActionContext 扩展 */
  execute(ctx: AgentToolContext): Promise<ToolObservation>;
}

export interface AgentToolContext {
  scope: ScopeComposerScope;
  allObjects: ShiguangObject[];
  candidateIds: ReadonlySet<string>;
  targetObjectId?: string;
  undoBatch: UndoBatch;
  // 复用现有 ScopeActionContext 原语（scopeActions.ts:49-94）：
  createObject: ScopeActionContext['createObject'];
  patchObject: ScopeActionContext['patchObject'];
  patchObjectFields: ScopeActionContext['patchObjectFields'];
  mergeObjects: NonNullable<ScopeActionContext['mergeObjects']>;
  softDeleteObject: NonNullable<ScopeActionContext['softDeleteObject']>;
  repository: ShiguangRepository;
  // 任务态（L4）：当前 task 的 permission_scope 与日志追加器
  task?: { object_id: string; permission_scope: ToolPermission; appendLog(line: string): Promise<void> };
}
```

`ToolObservation` 统一形状：

```ts
export interface ToolObservation {
  call_id: string;
  ok: boolean;
  /** 回传模型的裁剪结果（≤600 字符/条，绝不含 field_locks / 全库 payload） */
  result?: Record<string, unknown>;
  error?: string;
  /** 客户端拒绝执行的原因（白名单/锁/作用域）→ 写入 ProcessingRun.output_corrections */
  correction?: string;
}
```

#### 3.1.2 工具目录（全部来自现有确定性能力，标注现状）

| 工具名 | 关键入参 | side_effect | permission | confirm | undoable | 复用现有实现 / 状态 |
| --- | --- | --- | --- | --- | --- | --- |
| `search_objects` | `{query, spec_urn?, limit?}` | none | local_read | — | — | `indexeddb-repo.ts:900` `repository.query` + `candidateObjects.ts:114`；**已具备，待注册** |
| `get_object` | `{object_id}` | none | local_read | — | — | `repository.ts:16` `getObject`；**已具备，待注册** |
| `list_objects` | `{spec_urn?, include_deleted?}` | none | local_read | — | — | `repository.ts:17`；须按当前作用域过滤；**已具备，待注册** |
| `list_relations` | `{object_id?}` | none | local_read | — | — | `repository.ts:65` + `attendee-relations.ts:38,73`；**已具备，待注册** |
| `list_upcoming` | `{days}` | none | local_read | — | — | `contact-reminder.ts:160` + 账单 `due_at` 派生；**已具备，待注册** |
| `get_profile` | `{}` | none | local_read | — | — | Phase C 新增，`assistantProfile.ts` 现算 |
| `create_object` | `{spec_urn, payload, tags?}` | write | local_write | 否 | 是 | `src/App.tsx:1861` `createScopedObject` + `applySpecCreationDefaults` + `appendOp` + `derived_from`；**已实现** |
| `update_object` | `{object_id, patch, mode?}` | write | local_write | 否 | 是 | `src/App.tsx:1212` `applyAIPartialUpdate` + `scopeActions.ts:304` `mergeObjectScopedPayload`（含 human 锁与 `PROTECTED_FIELDS`）；**已实现** |
| `write_relation` | `{src_id, dst_id, kind}` | write | local_write | 否 | 是 | `repository.ts:729` `putRelation` + ADR-006 §2.3 kind 白名单 + `deleteRelation`（`:736`）；**客户端已具备，模型侧契约待开** |
| `set_tags` | `{object_id, tags}` | write | local_write | 否 | 是 | `applyHumanFieldPatch(..., 'tags')` 的系统等价路径；**已具备，待注册** |
| `mark_bill_paid` | `{object_ids[]}` | write | local_write | 否 | 是 | `bill/scopeHandler.ts:153,224-261` 原子批量「标记已付」+ 下次 `due_at` 派生；**已实现** |
| `set_task_state` | `{object_id, status, log?}` | write | local_write | 视状态 | 是 | `task-fields.ts:13,126` + `App.tsx:2546`；`awaiting_approval→running` 需用户授权；**已实现原语** |
| `append_task_log` / `add_artifact` | `{object_id, line}` / `{name, kind, blob_id}` | write | local_write | 否 | 是 | `task-fields.ts:126,136,149`；**已实现原语** |
| `derive_reminder` | `{object_id, strategy}` | write | local_write | 否 | 是 | `timeOfDay.ts` + `contact-reminder.ts:136` + `prompt.ts:48` bill 到期派生；**已实现原语** |
| `merge_objects` | `{source_ids[], target_id}` | destructive | local_write | **是** | 是 | `App.tsx:2720` `mergeObjects` + `objectCommands.ts:527` + `undoBatch.ts`；**Phase A 仍走 C5 句式，Phase B 起可由确认卡授权直调** |
| `delete_object` | `{object_id}` | destructive | local_write | **是** | 是 | `App.tsx:2687` `softDeleteObject`（墓碑可恢复）；同上 |
| `convert_object` | `{object_id, spec_urn}` | destructive | local_write | **是** | 是 | `objectCommands.ts:527` convert 分支；同上 |
| `purge_object` | — | — | — | — | — | **不注册为工具**（UI-only，`App.tsx:2817-2832`），永远不可由 AI 调用 |
| `fetch_url` | `{url}` | external | network | **是** | 是（对产物） | Phase C 新增，走 `/api/ai` 服务端代理 + Origin 白名单（密钥不出后端）；须 `permission_scope: network` + 用户授权 |
| `run_exec` | — | — | exec | — | — | **默认不注册**；Phase C 决策点，需独立沙箱与逐次授权 |

#### 3.1.3 单一事实来源（防止 prompt 与客户端漂移）

1. `AGENT_TOOLS: readonly AgentTool[]` 是唯一定义处；
2. 注入 server 的工具清单由 `AGENT_TOOLS.filter(visibleUnder(permission_scope)).map(({name, description, input_schema}) => ...)` 生成；
3. 客户端执行前用同一条目的 `input_schema` 做轻量校验（手写校验器复用 `packages/core/src/spec-validation.ts` 风格，**零新依赖**），再做白名单校验：
   - `name ∈ AGENT_TOOLS`，且未被当前 `scope` / `permission_scope` 排除；
   - `side_effect === 'destructive' || 'external'` 且 `requires_confirm !== false` → 无授权不得执行（转 `needs_confirmation` 或 `correction`）；
   - `write_relation` 的 `kind` 与 `src/dst` spec 过 ADR-006 §2.3 表；`object_id` ∈ 候选 ∪ 当前对象 ∪ 本轮新建 ID 映射；
   - `execute()` 内部再走 `field_locks` / `PROTECTED_FIELDS` 硬闸门。
4. 每次校验拒绝都产出 `correction`（≤120 字），记入 `ProcessingRun.output_corrections` 并回传模型下一轮，让模型自我纠正而不是静默失败。

### 3.2 Plan → Act → Observe 循环（客户端 Orchestrator）

#### 3.2.1 为什么执行必须在客户端

数据全部在浏览器 IndexedDB（`shiguang_local_hub`）；服务端不存对象、不存检索索引（`docs/api-contract.md` §3）。因此 server **只能提出** tool_calls，**不能执行**任何本地读写。循环由客户端 `src/utils/agentOrchestrator.ts` 驱动，服务端仅提供无状态单步推理 `POST /api/ai/agent/step`（复用现有 `server/ai/chat/*` provider 适配与 `/api/ai/triage` 的 Origin/错误码机制）。

#### 3.2.2 单步协议（向后兼容 `/api/ai/triage`）

保持不变：`/api/ai/triage` 继续服务 L1 单轮分流；`/api/ai/agent/step` 是它的泛化，老链路零改动。

请求（客户端 → server）：

```json
{
  "raw_id": "raw_xxx",
  "text": "用户原话",
  "context": {
    "now": "2026-12-25T11:20:00+08:00",
    "scope_hint": "【范围选择：全部】…",
    "intent_rules": "【意图规则库命中】…",
    "candidates": "【候选对象】- [obj_...] 联系人：张三 ｜ …",
    "object": "【当前对象完整信息】…（仅 object 作用域）",
    "profile": "【用户画像摘要】…（Phase C，≤300 字）"
  },
  "tools": [
    { "name": "search_objects", "description": "…", "input_schema": { "type": "object", "properties": {} } }
  ],
  "budget": { "max_steps": 5, "step_index": 2, "remaining_tool_calls": 8 },
  "history": [
    {
      "step": 1,
      "tool_calls": [{ "id": "c1", "name": "search_objects", "args": { "query": "会议纪要" } }],
      "observations": [{ "id": "c1", "ok": true, "result": { "count": 2, "items": ["obj_77b0…"] } }]
    }
  ],
  "settings": { "…": "AISettings（同 /api/ai/triage）" }
}
```

响应（server → 客户端）：

```json
{
  "thought": "先检索上次的会议纪要，再建日程并关联",
  "tool_calls": [
    { "id": "c2", "name": "create_object", "args": { "spec_urn": "urn:shiguang:object:event:1", "payload": {} } },
    { "id": "c3", "name": "write_relation", "args": { "src_id": "c2", "dst_id": "obj_77b0…", "kind": "references" } }
  ],
  "answer": "…（L0 回答或 L3 规范句式；与 tool_calls 互斥或并存）",
  "stop_reason": "tool_calls | done | needs_confirmation"
}
```

> `src_id: "c2"` 引用同一步 `call_id` 的产出对象（沿用 ADR-006 §2.1.2 `temp_id` 思路），由客户端在完成 `create_object` 后把占位符替换为真实 `object_id` 再执行后续调用；解析不到 → 丢弃该调用 + `correction`。

#### 3.2.3 循环伪代码与终止条件

```ts
async function runAgentLoop(goal: string, ctx: AgentToolContext): Promise<AgentRunOutcome> {
  const batch = ctx.undoBatch;                 // 与 L1 同一个 30s UndoBatch
  const history: AgentStepRecord[] = [];
  const tools = visibleTools(ctx);             // 由注册表按 scope/permission_scope 过滤
  const MAX_STEPS = 5, MAX_CALLS_PER_STEP = 5, STEP_TIMEOUT_MS = 20_000, TOTAL_TIMEOUT_MS = 90_000;
  const seenCalls = new Set<string>();         // 循环失控检测

  for (let step = 1; step <= MAX_STEPS; step++) {
    if (elapsed() > TOTAL_TIMEOUT_MS) return finish('timeout', history);
    const resp = await callAgentStep({ goal, context: buildContext(ctx), tools, budget: { step, MAX_STEPS }, history });
    const calls = validateCalls(resp.tool_calls, tools, ctx);   // 白名单 + schema + 门禁
    if (calls.length === 0 && resp.stop_reason !== 'tool_calls') return finish('done', history, resp.answer);
    if (calls.some(needsConfirmation)) {
      const approved = await showApprovalCard(calls);           // L4 awaiting_approval
      if (!approved) return finish('cancelled_by_user', history);
    }
    const observations: ToolObservation[] = [];
    for (const call of calls.slice(0, MAX_CALLS_PER_STEP)) {
      const sig = stableSignature(call.name, call.args);
      if (seenCalls.has(sig)) { observations.push(rejected('duplicate call')); continue; }
      seenCalls.add(sig);
      observations.push(await executeTool(call, ctx));          // 逐条捕获异常，绝不半途抛穿
    }
    history.push({ step, tool_calls: calls, observations });
    await persistStepAudit(ctx, step, calls, observations);     // ProcessingRun + task.logs
    if (observations.every(o => !o.ok)) return finish('failed', history);
  }
  return finish('step_limit', history);                         // 绝不无限循环
}
```

| 约束 | 值 | 理由 |
| --- | --- | --- |
| 步数上限 | `MAX_STEPS = 4~5`（默认 5） | 覆盖「检索 → 汇总 → 建对象 → 写关系 → 设提醒」；超出即终止并告知用户已完成部分 |
| 单步工具数 | ≤5 | 防止一轮写爆库、token 膨胀 |
| 超时 | 单步 20s、整轮 90s | 与 `server/ai/app.ts` AI 超时策略衔接；超时后已有写入保留并可 30s 拒绝撤销 |
| 重复调用 | `(name, stable args)` 去重 | 防模型在两个工具间来回抖动 |
| 中断 | 用户点「拒绝」/「取消」/ 切换输入 | `submitting` 互斥（`src/App.tsx:1981`）；取消后不写后续步骤，已写部分按 UndoBatch 回滚或保留并明确提示 |

#### 3.2.4 失败 / 部分失败语义

| 场景 | 处理 | 审计 |
| --- | --- | --- |
| 单步单工具失败（校验拒绝 / 人工锁 / 写库异常） | 产出 `ok:false` observation + `correction`，**继续**本步其余工具与下一轮；模型可换工具重试（受去重与步数上限约束） | `ProcessingRun.output_corrections` + `task.logs` |
| 单步全部失败 | 记 `ProcessingRun.status='failed'`（沿用 `RunStatus` 四态 `types.ts:11`，**不新增枚举**），停止循环，toast 提示「原文已保存，可在历史重新解析」 | `error_message` + `corrections` |
| 部分成功、后续步骤耗尽/超时 | `status='succeeded'`，未完成项写入 `output_corrections` 与 toast「已完成 X 步，Y 步未完成」；**整个 UndoBatch 仍可 30s 拒绝回滚** | `ProcessingRun.outputs` + 时间线 |
| 用户取消确认卡 | 不写任何对象，只留 `RawEntry` + `ProcessingRun(status:'failed', error_message:'用户取消')`（ADR-006 §7 D3 裁决 a） | `output_corrections` 记 `user cancelled confirmation` |

### 3.3 任务对象化（L4）

`task` schema 已完整（`packages/spec/schemas/task.v1.json`、`packages/core/src/task-fields.ts`），Agent 化只需把运行时接上：

| `task.status` | 触发条件 | Agent 运行时行为 |
| --- | --- | --- |
| `queued` | 用户输入含长任务/外部依赖/需多步异步，或预计 >1 步且跨权限 | 落 `task` 对象（由 `create_object` 或 `scopeActions.ts` 建），`content` = 可验证执行目标，`requested_by` = 发起人；先不改其它对象 |
| `awaiting_approval` | plan 中存在 `side_effect: destructive\|external` 的工具，或 `permission_scope` 高于 `local_write` | 弹**确认卡**（复用 `CaptureRoutePrompt` 的 dialog 模式）：列出「目标 / 将调用的工具 / 影响对象 / 权限级别」；用户点「授权并继续」→ `handleApproveTask`（`src/App.tsx:2546`，`task/scopeHandler.ts:72`）把状态推进到 `running` 并记一条 `logs`；取消 → `failed` + `user cancelled` |
| `running` | 已授权 | 按 §3.2 循环执行；每步 `appendTaskLog(buildTaskLogLine(...))`，关键产物 `appendTaskArtifact`；每步写 `SyncOp`（`actor_kind:'ai'`） |
| `completed` / `failed` | 循环终止 | 写 `summary` + `completed_at`；`events`（`task.completed` / `task.failed`）经 `ActivityLog` 呈现 |

**`permission_scope` ↔ 工具白名单绑定**（核心门禁）：

| `permission_scope` | 可调用工具集合 | 附加门禁 |
| --- | --- | --- |
| `local_read` | `side_effect: none` 全部 | 无写操作 |
| `local_write` | `none` + `write` | 30s UndoBatch；人工锁/作用域锁定 |
| `network` | 上述 + `fetch_url` | 须 `awaiting_approval` 显式授权；走服务端代理与 Origin 白名单；响应裁剪后入 observation |
| `exec` | 上述 + 显式登记的外部执行器 | **默认不开放**，Phase C 单独决策；禁止任意 shell |

> 任务创建时 `permission_scope` 取满足目标的最小级别（默认 `local_read` / `local_write`）；升级必须经用户确认卡，不允许模型自行把 `local_write` 改成 `network`。

### 3.4 记忆 / 画像（不塞全库）

新增 `src/utils/assistantProfile.ts`（纯派生函数，不新增 store）：

```ts
buildProfileSummary(objects: readonly ShiguangObject[], relations: readonly ObjectRelation[]): string
```

注入 `【用户画像摘要】` 块，硬上限 **≤300 字符**（沿用 ADR-006 §2.0 的 P2 设计）：

| 维度 | 计算方式 | 示例 |
| --- | --- | --- |
| 类型分布 | 最近 7 天更新的对象按 spec 计数 top 3 | 「最近常处理：日程 3、联系人 2、账单 2」 |
| 常用标签 | 全库 live 对象 `tags` 频次 top 5 | 「常用标签：工作、订阅、朋友」 |
| 常联络联系人 | `attendee` 关系统计 top 3（`attendee-relations.ts:73`） | 「常联络：郭飞、张三」 |
| 会话/操作历史引用 | 仅注入最近 3 条 `ActivityLog` 摘要或 `ProcessingRun` 的 `raw_id → 标题` 索引（≤2 行），不注入全量历史 | 「上次处理：跟郭飞聚餐（event）」 |

**隐私约束**：`local_only` 对象可参与本地派生统计，但画像块只含聚合计数与标题级引用，不含 `payload` 内容、不含 `field_locks` / `raw_entry_ids`；无数据时整块省略；语义通道仍受 `vectorSearchAllowed`（`packages/core/src/semantic-retriever.ts:91`）守卫。

### 3.5 主动能力（L5，用户配置后触发）

新增 `src/utils/agentProactive.ts`（应用前台调度，不做后台常驻/系统推送，符合 `docs/adr/005-final-plan.md` §0 提醒边界）：

| 触发器 | 数据源 | 产物 | 开关 |
| --- | --- | --- | --- |
| 账单到期/待扣 | `bill.due_at` + `reminder_at`（默认到期当天 09:00，`prompt.ts:48`） | 应用内提醒 toast + `ActivityLog` | 「主动提醒」设置项，默认可关 |
| 联系人 birthday / 纪念日 | `packages/core/src/contact-reminder.ts:136,160` `listUpcomingContactCelebrations` | 未来 7 天提醒；不自动建 todo/event | 同上 |
| 日程 / 待办提醒 | `event.reminder_at` / `todo.reminder_at` | 应用内提醒 | 同上 |
| 规则库复合触发 | 用户编辑的 `intent_rules`（`src/utils/intentRules.ts` + `IntentRulePanel` 扩展触发条件：时间/周期/到期） | 命中后按规则指令生成 L1 写或提醒；**不触发 L3/L4** | 每条规则独立启停（已有 UI） |
| 周回顾 | 最近 7 天 `objects` / `ProcessingRun` / `ActivityLog` 聚合 | 生成 1 条 `note`（「本周回顾 YYYY-Www」）+ `derived_from` 血缘，30s 可拒绝 | 用户开启「每周回顾」后触发 |

**触发审计**：每次主动触发写一条 `ProcessingRun`（`actor_kind:'ai'` 的 `SyncOp` + `ActivityLog`，说明触发源），结果 toast 带「拒绝」；同一天同一 `(trigger_key, object_id)` 幂等去重，不重复打扰。

### 3.6 Guardrails 与审计

| 闸门 | 实现位置 | 保障 |
| --- | --- | --- |
| 工具白名单 + JSON schema | `src/utils/agentTools.ts`（Phase A） | 模型只能调用注册表内、当前作用域/权限可见的工具；入参形状不合法即拒 |
| 作用域锁定 | `scopeActions.ts:163,268`、`src/App.tsx:2160-2168` | `type`/`object` 不越 spec；`object_id` 候选白名单 |
| 关系 kind 白名单 | ADR-006 §2.3、`attendee-relations.ts` | `attendee` 仅 `event→contact`；`derived_from` 客户端自写；≤12 条/轮 |
| `field_locks` / human 锁 | `sync-merge.ts:160-193`、`scopeActions.ts:295,304-327` | `blocked_by_human_lock` 记 `correction`，不覆盖 |
| C5 红线保持 | `server/ai/prompt.ts:54-62`、`objectCommands.ts:527` | Phase A/B 默认仍走规范句式；Phase B 仅允许经确认卡直调 destructive 工具 |
| 30s UndoBatch | `undoBatch.ts:24,58,199`、`src/App.tsx:1989` | 整轮多步共享一个批次；并发修改跳过（`isSameObjectState`） |
| 确认路径 | `CaptureRoutePrompt.tsx`（已有先例）、`task.awaiting_approval` + `handleApproveTask` | destructive / external / 高影响前必停 |
| 审计全景 | `ProcessingRun`（含 `output_corrections`）/ `OpLog` / `ActivityLog` / `relations` / `activity-timeline.ts:147` | 每步 `tool_call → observation → 写回对象` 可回放 |
| 可解释性 | toast 摘要 + `task.logs` + `corrections` | 用户看得见「做了什么、拒绝了什么、为什么」 |

---

## 4. 多步验收示例（worked examples）

> 说明：以下为 **目标态**（Phase A/B 完成）的 step 列表与 JSON；每项标注当前已实现部分与差距。时间均基于注入的「当前时间」`2026-12-25T11:20:00+08:00`（周五）。

### 4.1 例 A：「明天下午3点和张三开会，顺便把上次的会议纪要关联上」

客户端预注入：`【候选对象】` 含 `obj_d4e5…`（contact：张三）、`obj_77b0…`（note：周会纪要 12/19）。

Step 1（server → tool_calls，客户端执行）：

```json
{
  "tool_calls": [
    { "id": "c1", "name": "create_object", "args": {
      "spec_urn": "urn:shiguang:object:event:1",
      "tags": ["会议"],
      "payload": {
        "title": "和张三开会", "content": "", "status": "scheduled", "priority": "normal",
        "start_at": "2026-12-26T15:00:00+08:00", "end_at": null, "all_day": false,
        "location": null, "reminder_at": null, "recurrence": null,
        "captured_at": "2026-12-25T11:20:00+08:00", "reviewed_at": null,
        "key_points": [], "media_refs": []
      }
    }},
    { "id": "c2", "name": "write_relation", "args": {
      "src_id": "c1", "dst_id": "obj_d4e5…", "kind": "attendee"
    }},
    { "id": "c3", "name": "write_relation", "args": {
      "src_id": "c1", "dst_id": "obj_77b0…", "kind": "references"
    }}
  ],
  "stop_reason": "tool_calls"
}
```

客户端 observation（回传）：

```json
{
  "step": 1,
  "tool_calls": ["c1", "c2", "c3"],
  "observations": [
    { "id": "c1", "ok": true, "result": { "object_id": "obj_new_event", "title": "和张三开会" } },
    { "id": "c2", "ok": true, "result": { "kind": "attendee", "dst": "张三" } },
    { "id": "c3", "ok": true, "result": { "kind": "references", "dst": "周会纪要 12/19" } }
  ]
}
```

Step 2：`stop_reason: "done"` + `answer: ""`。

- **门禁**：`create_object` / `write_relation` 均 `write / local_write / undoable` → 自动执行 + 30s 拒绝撤销；`attendee` 通过 `event→contact` 白名单；`references` 指向候选内 note。
- **落地**：`event` 1 条 + `relations` 2 行 + `derived_from raw` + `SyncOp` + `ProcessingRun(outputs=[created])`；toast「已完成 AI 处理：新建 1 条（新建日程「和张三开会」），关联 2 条（参与人 张三、引用「周会纪要 12/19」）。」带「查看对象 / 拒绝」。
- **现状差距**：`create_object` + `object_id` 更新 + attendee 客户端兜底已实现（`src/App.tsx:1433,1643`）；**`write_relation` 模型侧契约与多对象关系 toast 摘要缺失**（ADR-006 P1 未实施）；若候选里没有纪要，**不得编标题**，省略 `c3`（`prompt.ts:25`）。
- **Phase A 临时降级**：在 `write_relation` 注册前，模型仍只输出 `items[]`，由客户端对新建 event 做 attendee 兜底（`src/App.tsx:1643`），但 `references → note` 无法完成 → 作为 ADR-006 P1 的前置项先落地关系契约。

### 4.2 例 B：「把我和郭飞相关的日程整理成一篇笔记，明天提醒我看」

Step 1（定位联系人 + 相关日程）：

```json
{ "tool_calls": [
  { "id": "c1", "name": "search_objects", "args": { "query": "郭飞", "spec_urn": "urn:shiguang:object:contact:1", "limit": 3 } }
], "stop_reason": "tool_calls" }
```

Observation：`{ "id": "c1", "ok": true, "result": { "items": ["obj_gf"] } }`

Step 2（按关系与标题取日程）：

```json
{ "tool_calls": [
  { "id": "c2", "name": "list_relations", "args": { "object_id": "obj_gf" } },
  { "id": "c3", "name": "search_objects", "args": { "query": "郭飞", "spec_urn": "urn:shiguang:object:event:1", "limit": 8 } }
], "stop_reason": "tool_calls" }
```

Observation：`c2` 返回 `attendee` 关系列表（如 `obj_ev1`、`obj_ev2`）；`c3` 返回标题/描述命中项并去重（≤8）。

Step 3（建笔记 + 引用 + 提醒）：

```json
{ "tool_calls": [
  { "id": "c4", "name": "create_object", "args": {
    "spec_urn": "urn:shiguang:object:note:1", "tags": ["郭飞", "日程整理"],
    "payload": {
      "title": "郭飞相关日程", "content": "- 12/25 19:00 跟郭飞聚餐\n- 12/28 14:00 项目复盘",
      "summary": "与郭飞相关的 2 条日程整理", "key_points": [], "category": "整理",
      "status": "draft", "aliases": [], "media_refs": [], "cover_ref": null, "render_mode": "markdown"
    }
  }},
  { "id": "c5", "name": "write_relation", "args": { "src_id": "c4", "dst_id": "obj_ev1", "kind": "references" } },
  { "id": "c6", "name": "write_relation", "args": { "src_id": "c4", "dst_id": "obj_ev2", "kind": "references" } },
  { "id": "c7", "name": "create_object", "args": {
    "spec_urn": "urn:shiguang:object:todo:1", "tags": ["提醒"],
    "payload": {
      "title": "看郭飞日程笔记", "status": "open", "priority": "normal",
      "started_at": "2026-12-25T11:20:00+08:00",
      "due_at": null, "reminder_at": "2026-12-26T09:00:00+08:00",
      "completed_at": null, "cancelled_at": null, "notes": "提醒查看《郭飞相关日程》",
      "subtasks": [], "recurrence": null, "location": null
    }
  }},
  { "id": "c8", "name": "write_relation", "args": { "src_id": "c7", "dst_id": "c4", "kind": "references" } }
], "stop_reason": "tool_calls" }
```

Step 4：`stop_reason: "done"` + `answer: "已整理 2 条与郭飞相关的日程到笔记《郭飞相关日程》，并设了明天 09:00 的提醒。"`。

- **门禁**：全程 `none/local_read` + `write/local_write` → 自动执行 + 单一 30s UndoBatch；`search_objects` observation 仅回传裁剪后的 ID/标题/关键字段（≤600 字符），不把全库 payload 发给模型。
- **现状差距**：`search_objects` / `list_relations` / `create_object` 底层已具备但未注册为工具；`write_relation` 模型侧契约缺失；toast 无关系摘要。另需拍板：「提醒我看」是建 `todo`（示例采用，语义清晰）还是写 `note.reminder_at`（schema 有此字段 `note.v1.json:108`，但 `prompt.ts:34` 禁止 AI 输出，需改客户端派生规则）→ 见 §7 D2。
- **不能编造**：`c2`/`c3` 均无命中 → 不建假笔记、不写假关系，直接 `answer` 说明未找到相关日程。

### 4.3 例 C：「合并两个 OpenAI 账单」（L3 确定性命令，两段式）

Step 1（AI 识别为确定性重操作，**只给规范句式，不执行**）：

```json
{
  "items": [],
  "answer": "把「OpenAI 会员续费」合并到「OpenAI 月账单」"
}
```

客户端展示规范句式（`src/App.tsx:1700` 附近 `answerText` 分支）；**不产生任何对象写入**，只留 `RawEntry` + `ProcessingRun(succeeded)`。

用户重发规范句式 → 命中 `runScopeActionHandlers`（`src/App.tsx:2067`）→ `parseMergeCommand`（`scopeActions.ts:645`）→ `planLifecycleCommand`（`objectCommands.ts:320`）→ `mergeObjects`（`src/App.tsx:2720`）：字段取并集、备注追加、源对象写软删墓碑、冲突提示（`objectCommands.ts:174`）。

- **门禁**：C5 两段式 = 用户确认；`mergeObjects` 写前快照进入 UndoBatch；toast 带「查看对象 / 拒绝」，30s 内拒绝可完整回滚源墓碑、目标字段与关系（`undoBatch.test.ts` 已覆盖合并墓碑回滚）。
- **现状**：**已实现**（`server/ai/prompt.ts:54-62`、`objectCommands.ts:527,612-616`、`docs/adr/004-ai-orchestration.md` §2.2、`docs/adr/004-ai-orchestration.md` §6）。
- **Phase B 演进**：若启用 `merge_objects` 工具直调，仍必须先落 `task(status:'awaiting_approval')` 弹确认卡，用户点「授权并继续」后才执行；**C5 两段式保持为默认路径**，不因引入 tool 而静默放开破坏性写。

### 4.4 例 D（L4 补充）：「整理本月账单成报告，顺便查一下 OpenAI 最新价格」

Step 1（落任务对象，不直接写业务对象）：

```json
{ "tool_calls": [
  { "id": "c1", "name": "create_object", "args": {
    "spec_urn": "urn:shiguang:object:task:1", "tags": ["月度报告"],
    "payload": {
      "title": "本月账单报告", "content": "汇总本月账单生成报告，并查 OpenAI 最新价格",
      "status": "awaiting_approval", "permission_scope": "network",
      "summary": "", "artifacts": [], "logs": ["2026-12-25T11:20:00+08:00 等待用户授权 network"],
      "completed_at": null, "reminder_at": null, "requested_by": "human", "estimate_minutes": 5
    }
  }}
], "stop_reason": "needs_confirmation" }
```

客户端弹确认卡：「将调用 `list_objects(bill)`、`create_object(note)`、`fetch_url`；权限 `network`；授权并继续 / 取消」。

授权后 `status: running`（`src/App.tsx:2546`），Step 2~4 在 `permission_scope=network` 工具子集内循环：`list_objects(spec_urn=bill)` → `create_object(note, ...)` + `add_artifact` → `fetch_url(url)`（服务端代理）→ `append_task_log` → `set_task_state(status:'completed', summary:'…')`。

- **现状**：task schema + `awaiting_approval` 人工授权 UI 已实现（`packages/spec/schemas/task.v1.json`、`src/features/task/TaskView.tsx:100-103`、`src/App.tsx:2546`）；**运行时与 `fetch_url` 执行器缺失**（Phase B/C）。

---

## 5. 分期实施计划（每期可独立验收）

### Phase A —— Agent 骨架：Tool registry + Plan→Act→Observe + 客户端 Orchestrator

**目标**：L0/L1/L2 以工具化循环跑通；多步合并撤销；**保持 C5 与既有 `/api/ai/triage` 完全兼容**（本期不开放 destructive/external 工具）。

| 改动文件 | 内容 |
| --- | --- |
| `src/utils/agentTools.ts`（新） | `AgentTool` 契约、`AGENT_TOOLS` 注册表（§3.1.2 只读 + write 工具）、`visibleTools(scope, permission_scope)`、`validateToolCall`（轻量 JSON schema + 白名单）、`buildToolCatalog()`；纯函数 + 单测 |
| `src/utils/agentOrchestrator.ts`（新） | §3.2.3 循环、步数/超时/去重、`ToolObservation` 收集、与 `UndoBatch` 绑定的逐条执行与容错；纯逻辑可测，写库经注入的 `AgentToolContext` |
| `server/ai/agent.ts`（新）+ `server/ai/app.ts` | `POST /api/ai/agent/step`：无状态单步推理，复用 `server/ai/chat/*` provider、`TRIAGE_SYSTEM_INSTRUCTION` 的安全硬规则与 `/api/ai/triage` 错误码/Origin 白名单；`tool_calls`/`answer`/`stop_reason` 形状清洗；真实端点测试（`server/ai/pipeline.test.ts` 风格，不可达自动 skip，**禁 mock**） |
| `src/App.tsx` | `handleScopeSubmit` 按目标级别路由：L1 仍走既有 `runAITriageForRaw`（零回归）；L2 走 `runAgentLoop`；两者共用同一个 `undoBatch` 与 `finalizeUndoBatch` |
| `src/components/shared/scopeActions.ts` | `formatTriageOutputsNotice` 增可选 `relationSummaries?` / 多步摘要（向后兼容） |
| `packages/core/src/types.ts` | `ProcessingRun` 增可选 `steps?: Array<{step, tool_calls, ok_count, failed_count}>`（不改 `RunStatus` 枚举） |
| 测试 | `agentTools.test.ts` / `agentOrchestrator.test.ts` / `server/ai/agent.test.ts`；`pnpm check` 全绿 |

**验收**：
1. 例 A（多步 create + 2 条 relations）真实端点跑通，`relations` store 有 `attendee` 与 `references` 行；未知 `object_id` 被丢弃并记 `output_corrections`；
2. 例 B 的 `search_objects → create_object(note) → create_object(todo)` 循环 ≤5 步完成，observation 不泄露全库 payload；
3. 例 C 保持两段式不变；重复调用/超时触发 `step_limit`/`duplicate call` 终止，无死循环；
4. 多步后点「拒绝」→ 新建对象、关系、raw、run 全部清理，已有对象字段回到写前值；
5. 既有 445 单测 + 真实端点用例零回归。

> 前置依赖：ADR-006 P1 的 `relations[]` 形状契约（`server/ai/prompt.ts` / `triage.ts`）建议与 Phase A 同批落地，否则例 A/B 的关系只能靠客户端兜底。

### Phase B —— 任务对象化 + 门禁：task 生命周期、确认卡、permission_scope

**目标**：L3 可选直调破坏性工具（仍默认 C5），L4 长任务可执行、可授权、可追踪。

| 改动文件 | 内容 |
| --- | --- |
| `src/utils/agentTools.ts` | 注册 `merge_objects` / `delete_object` / `convert_object` / `set_task_state` / `append_task_log` / `add_artifact`，统一 `requires_confirm: true`；`purge_object` **仍不注册** |
| `src/utils/agentOrchestrator.ts` | 与 `task` 对象双向绑定：`queued → awaiting_approval → running → completed/failed`，每步追加 `logs` / `artifacts`；`permission_scope` → `visibleTools` 映射与越权拒绝 |
| `src/components/AgentApprovalCard.tsx`（新） | 复用 `CaptureRoutePrompt` dialog 模式：展示计划工具列表、权限级别、影响对象、「授权并继续 / 取消」；取消走 `failed('用户取消')` |
| `src/App.tsx` | 接入 `handleApproveTask`（`:2546`）作为循环恢复入口；把 destructive tool_calls 转成 `task.awaiting_approval`；确认卡取消不写业务对象 |
| `docs/adr/004-ai-orchestration.md` / `docs/api-contract.md` | 补记 Phase B 的破坏性工具门禁仍不绕过 C5 默认两段式 |

**验收**：
1. 例 D 落 `task(awaiting_approval, permission_scope:'network')`，取消 → 无任何业务对象写入 + `failed('用户取消')`；授权 → `running` 并逐步追加 `logs`；
2. `permission_scope:'local_read'` 的任务即使模型输出 `create_object` 也被拒并记 `correction`；`local_write` 任务调用 `fetch_url` 被拒；
3. 直调 `merge_objects`（若开启）必须先经确认卡 + 30s 拒绝撤销；`purge` 在工具清单中永远不存在；
4. `pnpm check` 全绿。

### Phase A/B 实施进度（A2，main 40bf702 + A2 改动）

A2 在 A1（单轮 5 步 / 8 工具 / 整批 UndoBatch）上补完 **观察回路** 与 **task 对象化执行 + 门禁**，D1–D5 全部按裁决落地：

| 交付项 | 实现位置 | 说明 |
| --- | --- | --- |
| 观察回路（Plan→Act→Observe） | `src/utils/agentOrchestrator.ts:executeAgentLoop`、`server/ai/agent.ts`（`observations` / `round` / `done`）、`server/ai/app.ts` | 首轮 + 最多 2 轮带 observation 的再规划（`AGENT_MAX_ROUNDS=3`）；跨轮总步数 ≤5（`sanitizeAgentSteps(steps, remainingSteps)`）；单轮规划受剩余 90s 总预算约束，**每步工具调用** 20s 超时（`withStepTimeouts`）；跨轮 `(tool, stable args)` 去重；空 `steps` / `done` / 步数或轮次触顶 / 单轮全失败 / 超时全部显式 `stopReason` |
| 整批撤销与单条 toast | `src/App.tsx:runAgentLoopCore` / `runAIAgentForRaw` | 多轮共享同一个 `UndoBatch` 与一条 toast（拒绝 = 整批回滚 + 恢复草稿）；`ProcessingRun` 只在有可用计划时懒创建，结束时一次落 `outputs` + `output_corrections` |
| task 对象化运行时 | `src/utils/taskRuntime.ts`（纯函数）+ `src/App.tsx:runLongTaskForRaw` / `runTaskBody` | 「帮我把…整理成…」类长任务落 `task`（`status: queued`，`runtime:'agent'`，`logs` 起始行），`queued→running→completed/failed` 由运行时驱动；每步摘要 + 每轮汇总追加 `logs`，新建对象写入 `artifacts`（含 `object_id`），完成写 `summary` + `completed_at`（ISO 8601），失败写 `error_message` |
| `permission_scope ↔ 工具白名单` | `packages/core/src/agent-tools.ts:TOOLS_BY_PERMISSION` / `isToolAllowedForPermission`；执行期校验在 `executeAgentPlan` | `local_read` = 只读工具；`local_write` = 读 + 写；`network` / `exec` **白名单为空**（D4 永久不开放）；越权调用记 `correction` + 记为 failed step 并跳过 |
| `awaiting_approval` 门禁与取消语义 | `src/utils/taskRuntime.ts:assessTaskImpact` / `buildTaskCancelUpdate`、`src/components/task/TaskDetailView.tsx`、`src/features/ObjectWorkspace.tsx`、`src/App.tsx:handleApproveTask` / `handleCancelTask`、`src/features/task/scopeHandler.ts:取消 <标题>` | 高影响但非 C5 禁止的操作（**批量更新 ≥5 个对象**，或计划命中 ≥5 个已有对象，或请求 `network`/`exec`）先落 `awaiting_approval`；任务详情 / 对象工作台提供「批准并继续执行 / 取消」；批准 → `running` + 恢复观察回路（新 UndoBatch + 单条 toast），取消 → `failed` + `error_message:'用户取消'` + `output_corrections:['user cancelled approval']`，**枚举不变**（不新增 `cancelled`）。<br>**⚠️ 2026-12-26 实现偏差（本行为目标态）**：现码 `App.tsx:2876` 先执行 `executeAgentLoop`、`:2925` 才 `planTaskIntent({plannedSteps: []})`（门禁事后补写、计划判据永久失效），`handleApproveTask`（`:3981-3991`）只改状态不续跑，`App.tsx` 未传 `onCancelTask`。收敛方案与实施项见 [`docs/adr/018-frontend-direction.md`](018-frontend-direction.md) §Consequences 与 [`docs/frontend/implementation-plan.md`](../frontend/implementation-plan.md) P0-1。 |
| D1（L3 永久两段式） | `AGENT_TOOL_SPECS` / `AGENT_FORBIDDEN_TOOLS` | 观察回路与任务运行时都不注册 merge/delete/convert/purge；`AGENT_FORBIDDEN_TOOLS` 的 8 个名字在单测中断言不存在 |
| D2（提醒落 todo） | 既有 triage / agent `create_task` 路径不变 | 「提醒我看笔记」仍按 `todo` + `references → note` 处理，note schema 与 prompt 禁令未改 |
| D4（exec 不开放） | `TOOLS_BY_PERMISSION.exec = []`、`create_task.permission_scope` 仍限制在 `local_read/local_write` | schema 枚举保留 `network`/`exec`，运行时永远不可用 |

> Phase B 原计划的独立 `src/components/AgentApprovalCard.tsx` 未新建：授权/取消入口复用了既有的任务详情（`TaskDetailView`）与对象工作台（`ObjectWorkspace`）操作栏 + `handleApproveTask`，避免出现两套确认 UI；C5 规范句式两段式路径完全未改。

#### 实现偏差说明（2026-12-26 复核，本 ADR 描述的是**目标态**）

上表「`awaiting_approval` 门禁与取消语义」一行描述的是目标态，当前 `main` 的实现与此有三处偏差，**用户看到的承诺大于代码实际行为**：

1. **门禁事后补写**：`App.tsx` 先跑 `executeAgentLoop`（真实执行工具），之后才用 `planTaskIntent({ plannedSteps: [] })` 落 `awaiting_approval`；「未授权不执行」在第一条路径上不成立，且空 `plannedSteps` 让 `assessTaskImpact` 的第二条判据（计划命中 ≥5 个已有对象）**永久失效**。
2. **批准不续跑**：`handleApproveTask` 只把 `status` 改成 `running` 并追加一条日志，没有恢复观察回路 / 重放计划的任何代码，「批准并继续执行」（`TaskDetailView`）名不副实。
3. **取消无效果**：`App.tsx` 从未向 `TaskDetailView` 传 `onCancelTask`，而按钮渲染条件含已传入的 `onSaveField` 恒为真 → 按钮可见、点击后 `handleCancel` 直接 `return`，无任何反馈（`buildTaskCancelUpdate` 已存在但只在文本命令 `取消 <标题>` 路径生效）。

这三条的收敛方案（计划提前落库 + 执行后复核 + 批准重放 `pending_plan` + 取消接线 + `approval_reasons` 逐条展示）见 [`docs/adr/018-frontend-direction.md`](018-frontend-direction.md) §Consequences 与 [`docs/frontend/implementation-plan.md`](../frontend/implementation-plan.md) **P0-1**；另见 [`docs/frontend/backend-frontend-parity.md`](../frontend/backend-frontend-parity.md) §4「R1」。**在 P0-1 落地前，不要把上表的门禁 / 续跑 / 取消描述当作已实现能力对外承诺。**

### Phase C —— 记忆 + 主动 + 外部工具

**目标**：L5 主动代理与画像；受控 network/exec。

| 改动文件 | 内容 |
| --- | --- |
| `src/utils/assistantProfile.ts`（新） | `buildProfileSummary(objects, relations)` ≤300 字符；候选块之后追加 `【用户画像摘要】`；`local_only` 聚合隐私单测 |
| `src/utils/agentProactive.ts`（新）+ `src/App.tsx` | 到期扫描（bill due / contact 生日纪念日 / event·todo reminder）、规则库复合触发、周回顾生成 note；前台定时 + 打开补扫；同日幂等去重；设置页总开关 |
| `src/utils/intentRules.ts` + `src/features/custom/IntentRulePanel.tsx` | 复合规则（ADR-006 §2.7）+ 触发条件扩展（周期/到期）；每条独立启停 |
| `src/utils/candidateObjects.ts` | 语义候选通道（词法命中 <3 时 `semanticRecall` + `fuseSearchResults` RRF k=60），受 `vectorSearchAllowed` 守卫 |
| `server/ai/app.ts`（新代理端点） | `fetch_url` 的 `/api/ai/fetch` 代理（Origin 白名单、响应体上限、HTML→文本裁剪）；`run_exec` 保持默认关闭，须独立决策 |
| 设置页 | 「主动提醒」「每周回顾」「外部工具权限」开关 + 授权记录查看 |

**验收**：
1. 画像块 ≤300 字符且无 `payload` 内容/`field_locks`；开启 `local_only` 时语义通道不外发；
2. 造未来 1 天到期的 bill / 生日 contact → 打开应用或前台触发扫描生成提醒 + `ActivityLog`，同日重复扫描不产生重复提醒；关闭开关后不触发；
3. 周回顾生成 1 条 note 且 30s 可拒绝；
4. `network` 工具仅在 `awaiting_approval` 授权后可用，日志留痕；`exec` 默认不可用；
5. `pnpm check` 全绿。

---

## 6. 风险与缓解

| 风险 | 触发 | 缓解 |
| --- | --- | --- |
| **token 膨胀** | 多步每轮重发 `tools + context + history`，5 步线性放大 | 候选块 ≤1800 字 / ≤10 条（`candidateObjects.ts:42`）、画像 ≤300 字、observation ≤600 字符/条、历史只保留裁剪摘要（ID/标题/状态），工具清单只发当前 `permission_scope` 可见子集；记录 `latency_ms` 与请求字符数 |
| **工具误调 / 幻觉参数** | 模型调不存在工具、编 `object_id`、越作用域、改 human 锁字段 | 注册表 + `input_schema` 双校验；`object_id` 候选白名单（`App.tsx:1433-1437`）；关系 kind 白名单（ADR-006 §2.3）；`field_locks`/`PROTECTED_FIELDS`；每次拒绝产出 `correction` 回传模型纠正 |
| **多步部分失败** | Step 2 成功、Step 3 失败，用户不知道哪些已写 | 每步 observation 与 `ProcessingRun.outputs/corrections` 留痕；单步异常内建容错不半途抛穿；整轮共享一个 30s UndoBatch，用户可一键拒绝全部；toast 明确「已完成 X / 未完成 Y」 |
| **循环失控 / 成本失控** | 模型反复重试同一工具或互相调用 | `MAX_STEPS=5`、`MAX_CALLS_PER_STEP=5`、20s/步 + 90s/轮超时、`stableSignature` 重复调用去重、`submitting` 互斥；触顶即终止并保留已完成部分 |
| **本地数据隐私** | `local_only` 对象内容被发到服务端或向量化 | 服务端只做推理代理与工具调度，不存对象（`docs/api-contract.md` §3）；候选/画像只发摘要与聚合计数；语义通道 `vectorSearchAllowed` 守卫（`semantic-retriever.ts:91`）；`fetch_url` 等外部工具须显式授权 |
| **用户心智 / 打扰** | 每步都弹确认卡，或该确认时不确认 | 分级门禁：L0/L1/L2 自动 + 30s 拒绝；L3 默认 C5 规范句式；L4 仅 `awaiting_approval` 弹一次卡（不是每步）；L5 用户开关 + 同日幂等去重；不打断输入、提交后不跳转、toast 右下角（`docs/adr/004-ai-orchestration.md` §6、`object-ui-contract.md` §4.4） |
| **prompt 与注册表漂移** | ADR-006 契约/工具清单与实际执行不一致 | 工具清单由 `AGENT_TOOLS` 生成（单一事实来源）；单测断言「注入清单 == 注册表可见子集」；服务端只做形状清洗、客户端做存在性/白名单（`docs/api-contract.md:33`） |
| **既有链路回归** | 引入 agent 循环破坏 445 个单测与真实端点用例 | `/api/ai/triage` 与 `runAITriageForRaw` 保持原样；agent 循环并行入口，按级别切换；每期 `pnpm check` 全绿 |

---

## 7. 决策点（coordinator 已裁决 2026-12-25）

| # | 决策点 | 备选 | 建议 |
| --- | --- | --- | --- |
| **D1 ✅裁决 (a)** | **L3 破坏性工具（merge/delete/convert）是否允许模型经确认卡直调，还是永久保持 C5 规范句式两段式？** | (a) 永久两段式，不注册 destructive 工具；(b) Phase B 起允许 `awaiting_approval` 确认卡直调，C5 为默认；(c) 允许自动直调 + 30s 撤销 | **采纳 (a)**：永久两段式，AI 工具白名单不含 merge/delete/convert/purge；仍走 answer 规范句式 → 用户重发 → 确定性命令 + 30s 撤销。用户心智一致、风险最低。 |
| **D2 ✅裁决 (a)** | **例 B「明天提醒我看（一篇笔记）」的落点**：建 `todo` 还是写 `note.reminder_at`？ | (a) 建 `todo` + `references → note`（语义清晰、复用 todo 提醒）；(b) 仅写 `note.reminder_at`（需放开 `prompt.ts:34` 对该字段的禁止，并定义客户端派生）；(c) 两者都建 | **采纳 (a)**：建 `todo` + `references → note`，不改 note schema/prompt 禁令。 |
| **D3 ✅裁决 (a)** | **L5 主动提醒的触达方式**：仅应用内 toast，还是接入系统通知 / 邮件？ | (a) 仅应用内 toast + `ActivityLog`（符合 ADR-005 定稿「v1 不做系统推送」）；(b) 增加浏览器 Notification API（需权限与后台常驻讨论） | **采纳 (a)**：仅应用内 toast + ActivityLog；系统通知留待后续单独 ADR。 |
| **D4 ✅裁决 (a)** | **`permission_scope: exec` 是否纳入路线图？** | (a) 永久不开放 exec（只保留 schema 枚举）；(b) Phase C 引入受控、逐次授权的命令执行器；(c) 仅白名单固定命令（如本地导出） | **采纳 (a)**：不开放 exec（schema 枚举保留）；如未来做仅限白名单固定命令。 |
| **D5 ✅裁决 (b)** | **多步循环的步数上限与超时取值**：`5 步 / 90s` 还是更保守？ | (a) 4 步 / 60s；(b) 5 步 / 90s；(c) 8 步 / 120s | **采纳 (b)**：5 步 / 90s；真实端点验收后可按 latency_ms 调。 |

---

## 8. 附：现状证据速查

| 项 | 证据 |
| --- | --- |
| 单轮 triage，无 tool_calls/relations | `server/ai/prompt.ts:116-226`、`server/ai/triage.ts:27-56`、`src/App.tsx:1059,1083-1106` |
| 服务端端点清单（无 agent / fetch） | `server/ai/app.ts:173,197,201,252,329,379` |
| 候选注入 + `object_id` 白名单 + corrections | `src/utils/candidateObjects.ts:42,253`、`src/App.tsx:1433-1437,1484,1683`、`packages/core/src/types.ts:142` |
| attendee 客户端兜底 | `src/utils/candidateObjects.ts:285`、`src/App.tsx:1643-1675`、`packages/core/src/attendee-relations.ts:19` |
| 30s UndoBatch / Toast | `src/utils/undoBatch.ts:24,58,113,199`、`src/App.tsx:1989,857`、`src/components/shared/Toast.tsx` |
| 确定性命令 + 作用域 handler | `src/components/shared/scopeActions.ts:49,119,152,645,721,754`、`objectCommands.ts:320,527,612-616`、`src/features/*/scopeHandler.ts`、`src/App.tsx:2067` |
| C5 / purge 边界 | `server/ai/prompt.ts:54-62`、`docs/adr/004-ai-orchestration.md` §2.2、`src/App.tsx:2817-2832` |
| 人工锁 / 保护字段 | `packages/core/src/sync-merge.ts:160-193`、`scopeActions.ts:295,304-327` |
| task schema + 授权 | `packages/spec/schemas/task.v1.json`、`packages/core/src/task-fields.ts:13,32,126,136`、`src/features/task/TaskView.tsx:100-103`、`src/App.tsx:2546`、`src/features/task/scopeHandler.ts:72` |
| 检索 / 画像 / 主动缺口 | `src/adapters/indexeddb-repo.ts:900`、`src/utils/semanticRecall.ts:12,32`、`packages/core/src/semantic-retriever.ts:91`、`packages/core/src/contact-reminder.ts:136,160`、`src/features/contact/ContactView.tsx:169,185` |

---

## 9. 增补（ADR-023 / item 100，2026-12-30）：4 个只读「日历类」工具

工具注册表（`packages/core/src/agent-tools.ts` 的 `AGENT_TOOL_SPECS`，仍是单一事实来源）新增 4 个
**只读**工具（`side_effect: none` / `permission: local_read` / `undoable: false`，不需要 UndoBatch）：

| 工具名（Owner 口径） | 入参（schema 摘要） | 出参 / observation | 实现 |
| --- | --- | --- | --- |
| `holiday_calendar`（holiday.calendar） | `{ date?: 'YYYY-MM-DD', year?: 2004–2027 }`（缺省 = 今年） | 某天：`day_kind`（legal_holiday/makeup_workday/weekend/workday）+ 假期名 + 假期段 + is_workday/is_rest_day；某年：法定节假日段（名称/起止/天数）+ 调休补班日 + 总天数 | `packages/core/src/holiday-calendar.ts` |
| `lunar_convert`（lunar.convert） | `{ date? }` 或 `{ lunar_year, lunar_month, lunar_day, is_leap? }` | 公历→农历（年月日 + 是否闰月 + 农历月日中文写法 + 农历节日）或农历→公历 | `packages/core/src/lunar-calendar.ts` |
| `lunar_info`（lunar.info） | `{ date?, year? }`（缺省 = 今天，按当前时区） | 今天/指定日农历几月几日 + 是否闰月 + 农历节日 + 该农历年闰月与十二个月大小 | `lunar-calendar.ts` + 固定节日表 |
| `recurrence_next`（recurrence.next） | `{ rule?: RecurrenceRule, text?: string, count? 1–10, now?: ISO }` | 未来 n 次触发（`at` 带时区偏移 / `date` / `label`）+ 规则文案 + 未覆盖年份 `warning` + 数据范围 | `packages/core/src/recurrence.ts`（`text` 走 `parseRecurrenceText` 最小自然语言解析） |

要点：
- **纯函数执行器** `packages/core/src/calendar-tools.ts`（`runCalendarTool(name,args,ctx)`）+ 客户端编排器
  `src/utils/agentOrchestrator.ts` 的 switch 里直接调用（不读写仓储、不需要网络、不是 MCP/HTTP）；
  服务端 prompt（`AGENT_SYSTEM_INSTRUCTION` 第 11 条）强制「日历/农历/循环规则事实必须走工具查，不许凭
  记忆编」，并写明数据范围（法定节假日 2004–2027、农历 1900–2100）与未覆盖时的如实回答要求。
- **未覆盖年份 / 非法入参**：`ok:false` + `error` + 可读 `summary`，编排器记 `correction` 并把 `summary`
  作为 observation 回传（模型据此如实回答，不猜）；observation 摘要一律 ≤ 600 字。
- **权限**：三个只读档位（`local_read`/`local_write`/`network_read`）都放行（`TOOLS_BY_PERMISSION`
  由 `side_effect === 'none'` 推导），`network` / `exec` 仍为空；白名单工具数 9 → 13，
  既有 C5 红线断言（无 merge/delete/convert/purge/exec/network）不变。
- prompt 制品：`server/ai/prompt.ts` 的 `buildHolidayContext` 追加「今天农历：…」一行（triage 无工具循环，
  靠注入的当前时间上下文答「今天农历几号」）。
