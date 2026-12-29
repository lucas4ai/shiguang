# 任务（task）执行能力核查 + 任务视图参考调研

> 基线：`main` 派生 worktree，HEAD `3c883be`（含 P0-1 合并 `290ccb6` / `6f16ed4`）
> 范围：任务执行链路（创建 → 执行 → 工具/权限 → 授权/取消 → 预算/失败 → 视图）、开源运行/任务视图参考、拾光 Task 视图建议
> 属性：**只调研出方案，不改业务代码、不提交**；以当前 `main` 代码与测试为准，文档过期处单独标注
> 约束：owner 已否决「任务执行过程可视化 / 实时围观 / 中断」（`docs/audit/roadmap-commercial.md:71`、`docs/frontend/experience-architecture.md:140`、`docs/design/task-todo-event-positioning.md`）。本文所有参考与建议均为**结果 / 审计导向**，不提议复活实时监控或中断界面。
> 后续扩展：owner 方向更新后的「任务 → 可编排工作流（人工 + AI 搭建）与运行历史」方案见 `docs/design/task-workflow-research.md`；本文作为其 baseline 差距证据。

---

## 0. 结论摘要（先看这段）

1. **任务目前不是「派给 AI 异步执行」的工作队列。** 没有调度器、后台 worker、启动恢复、队列或重试；`docs/object-api-contract.md:303-304` 自己也承认「`permission_scope` 仍是声明性元数据」「没有任务调度器（task 不会自己排队跑完）」。
2. **真正执行发生在客户端输入框提交时，且是内联同步执行。** 只有命中 `detectAgentIntent` 的复合输入会走 `/api/ai/agent` + `executeAgentLoop`（`src/App.tsx:3913`、`:3298`）；非门禁的长任务是在**执行完成后**才补建 task 作为留痕（`src/App.tsx:3447-3484`）。刷新/关页即丢失本次执行，任务对象不会进入「执行中」再被恢复。
3. **triage 规则 16、手动新建、`新建任务 X` 命令、转类型、Agent `create_task` 工具产出的 task 都是 `queued`，没有任何入口会执行它们。** 任务详情对 `queued` 也显示「授权并继续执行」（`src/components/task/TaskDetailView.tsx:285,388-400`），但 `handleApproveTask` 在没有 `pending_plan` 时只会把状态置为 `running` 后返回（`src/App.tsx:4405-4413`）——任务会卡在「执行中」，**不执行、也不重规划**。
4. **P0-1 已在 `main` 落地，且修得比文档新。** 前置门禁真实阻断（`src/App.tsx:3225-3295`）、有 `pending_plan` 时批准重放（`src/App.tsx:4415-4467`）、取消接线（`src/App.tsx:4500-4514`）、`approval_reasons` 展示（`src/components/task/TaskDetailView.tsx:438-452`）均已存在。ADR-007 / parity / implementation-plan 里「门禁失真、批准不续跑、取消未接线」的段落是**过期描述**。
5. **P0-1 仍有残余缺口**（详见 §5/§8）：
   - 无 `pending_plan` 的批准分支把任务卡在 `running`，未按 implementation-plan 要求走重跑；
   - 批准重放时 `buildAppAgentPlanContext()` **没有传 permissionScope/permissionScopes**，白名单校验被跳过（`src/App.tsx:4557-4599`、`src/utils/agentOrchestrator.ts:547-568`），且 `allowedIds` 被放开为全量对象；
   - 批准重放创建的 `undoBatch` **没有记录任何对象 before/after**，toast 却显示可「拒绝」，实际拒绝不会回滚对象（`src/App.tsx:4416-4490`、`src/utils/undoBatch.ts:222-254`）；
   - `TaskDetailView` 的「标记完成/失败」因 App 传了裸 `onSetState`（`src/App.tsx:5532`）而**不派生 `completed_at`、不写日志**，且允许跨终态改状态（`src/components/task/TaskDetailView.tsx:234-251,411-432`）；
   - `error_message` 落库但**详情/列表都不展示**（`src/components/task/` 无渲染）。
6. **工具与权限：** 9 个工具白名单；`local_read` 3 个、`local_write` 8 个、`network_read` 4 个（仅在会话级授予）、`network`/`exec` 为空（`packages/core/src/agent-tools.ts:255-265`）。`task.payload.permission_scope` 字段**从未被执行器读取**；执行期真正拦的是会话级 `permissionScopes`（`src/App.tsx:3126-3139`），且 App 硬编码了 `permissionScope: 'local_write'`（`src/App.tsx:3231,3333`），导致 `network`/`exec` 审批判据在 App 流程里永不触发；同时 `decideAgentFetchPermission/resolveAgentPermissionScopes` 未传 `longTask`（`src/App.tsx:3123-3130`），长任务若含 URL 可在执行期抓网页、事后 task 却只记 `local_write`。
7. **预算与失败：** 硬上限是 **3 轮 / 5 步 / 单步 20s / 整轮 90s / observation ≤600 字**（`packages/core/src/agent-tools.ts:30-40`），任务没有独立预算；「长任务」实际最多约 90 秒、5 次工具调用。失败/部分失败落 `logs` / `summary` / `error_message`，但部分成功（有任一 output 或 answer）仍记 `completed`；`artifacts` 只收 `created` 对象，`updated` 不进产物。
8. **视图现状：** 已有列表（6 列：状态/标题/权限/产物/日志/更新）、看板（5 态列）、内嵌详情（执行目标/摘要/产物/日志/授权操作）。整体仍偏「状态 + 计数」，不是结果/审计导向；缺结果/失败原因/完成时间列、`error_message` 分区、产物对象跳转（`artifact.object_id` 未使用）、结构化步骤/多次运行视图。
9. **测试：** `pnpm check` 可跑且全绿：`tsc --noEmit` + **1087 测试（1071 通过 / 16 skip / 0 失败）** + `vite build` + `esbuild`。但 App 级 P0-1 接线（前置门禁零写入、批准重放、取消）**没有组件/E2E 自动化覆盖**，只有纯函数单测；真实 AI 端点测试因未配置引擎 503 而 skip。
10. **直白判断：** 对照 owner 的预期「AI 帮我干中低等、有工作流的活」，现在能做的只是：**一次输入触发、≤5 步、≤90 秒的客户端 AI 代操作，加一个事后的任务留痕 / 高风险操作审批容器**。不能做：从任务列表派发执行、刷新后继续、失败重试、排队并发、真正异步长任务、多阶段工作流。最大缺口是**没有执行入口与恢复/重试闭环**，其次是**审批重放的权限/撤销/状态落账不严谨**。建议先花约 2–4 人天补 P0 可信度，再做结果/审计视图（约 1.5–2.5 人天）；后台队列/工作流引擎属于 P2，需 owner 先拍板定位。

---

## 1. 核查方法与文档口径校正

**方法**：逐条核对当前 `main` 代码与测试；文档只作线索，与代码冲突时以代码为准。已执行的验证：`pnpm check`（结果见 §11）。

### 1.1 过期 / 目标态文档清单

| 文档 | 原文 / 位置 | 当前代码事实 |
| --- | --- | --- |
| `docs/adr/007-assistant-agent.md:73` | 「G4 无任务运行时……`permission_scope` 未作用于工具白名单」 | 已有客户端任务对象化运行时（`src/utils/taskRuntime.ts`、`src/App.tsx:3225-3484`）与会话级工具白名单校验（`src/utils/agentOrchestrator.ts:547-568`），但**无调度器**、`task.permission_scope` 字段仍未真正参与校验 |
| `docs/adr/007-assistant-agent.md:92` | 目标态「仅 schema + 人工授权已实现；缺 task 运行时…」 | 同上，已部分实现；不代表完整异步运行时 |
| `docs/adr/007-assistant-agent.md:610,617-625` | 「2026-12-26 实现偏差：先执行后规划、批准不续跑、取消未接线」 | **已过期**：P0-1 在 `6f16ed4` / 合并 `290ccb6` 落地（`src/App.tsx:3225-3295,4402-4514`） |
| `docs/frontend/backend-frontend-parity.md:49-53,121-134` | C4/C5/C6/C7 与 R1 标为 🔁/⚠️「失配」 | 基线是 `7de591c`（P0-1 前）；C4/C5/C6/C7 现已接通，R1 整体描述过期；残余缺口见 §5 |
| `docs/frontend/implementation-plan.md:36` | P0-1 ③「`pending_plan` 缺失时……走完整重跑」 | 现码 `src/App.tsx:4405-4413` **只记人工授权并置 running**，未重跑，与验收目标不符 |
| `docs/api-contract.md:26` | 调用方写 `src/App.tsx:runAgentLoopCore` | 全仓无 `runAgentLoopCore` 符号；实际是 `runAIAgentForRaw`（`src/App.tsx:2831`）+ `executeAgentLoop`（`src/utils/agentOrchestrator.ts:1087`） |
| `docs/schema-inventory.md:23,106-113` | task v1.2.0「11 属性」、未列 `runtime/approval_reasons/error_message`；`:110` 说 permission_scope 未实际拦截 | `packages/spec/schemas/task.v1.json:100-117` 已有 14 个属性（含运行期三字段）；权限现状见 §4 |
| `docs/object-api-contract.md:295` | `runtime` 描述为「起止/心跳」 | 代码只写字符串 `runtime:'agent'`（`src/utils/taskRuntime.ts:320`、`packages/spec/schemas/task.v1.json:100-103`），无起止时间/心跳 |
| `docs/design/task-todo-event-positioning.md:3` | 状态「待 owner 拍板」 | 仍待拍板；本文不推翻三者定位，仅补任务能力与视图方案 |
| `docs/schema-inventory.md:66` | `network_read` 仅运行期档位，task `permission_scope` 枚举不变 | 一致；但 task schema 的 `network_read` 不是合法枚举值（`packages/spec/schemas/task.v1.json:33-41`），任务无法持久化「受控联网」档 |

> 结论：**以代码为准，现有文档对任务能力的描述既有「低估」（ADR-007/parity 说没运行时）也有「高估」（implementation-plan 说缺计划会重跑、object-api-contract 说 runtime 有起止/心跳）。** 本次不修改这些文档，仅列出供后续同步。

---

## 2. 任务如何被创建（入口、字段、初始状态）

### 2.1 创建入口总表

| # | 入口 | 触发条件 / 代码 | 创建时字段与初始状态 | 是否会被执行？ |
| --- | --- | --- | --- | --- |
| 1 | **Agent 长任务对象化（非门禁）** | 输入命中 `detectAgentIntent`（`src/App.tsx:3913`）→ `runAIAgentForRaw` → `detectLongTaskIntent` 为真（`src/utils/taskRuntime.ts:51-76`、`src/App.tsx:3448`） | `buildTaskRuntimeCreatePayload`（`taskRuntime.ts:291-323`）：`status:'queued'` → 立即 `buildTaskStartUpdate` 置 `running` → 写回 `completed/failed`；`permission_scope:'local_write'`（App 传入，`App.tsx:3231`）；`requested_by:'human'`、`runtime:'agent'`、`summary/artifacts/logs/completed_at/reminder_at/estimate_minutes` 完整初始化 | **已经在同一请求里执行完**；任务只是事后留痕（`App.tsx:3447-3484`） |
| 2 | **高影响门禁（执行前）** | 同一 Agent 流程，`planTaskIntent` 判定 `requiresApproval`（`App.tsx:3225-3232`） | 同上创建 payload，随后 `buildTaskAwaitingApprovalUpdate`（`taskRuntime.ts:265-288`）写 `status:'awaiting_approval'`、`approval_reasons`、`pending_plan`（≤64KB，`taskRuntime.ts:194-238`），并写一条等待授权日志 | **未执行任何工具**（`App.tsx:3217-3223,3277-3295`）；批准后重放（见 §5） |
| 3 | **高影响门禁（执行后复核）** | `executeAgentLoop` 后用真实执行步骤再判 `assessTaskImpact`（`App.tsx:3328-3335`） | 回滚本批 UndoBatch（`App.tsx:3336-3340`）→ 创建 `awaiting_approval` task + `pending_plan = executedSteps`（`App.tsx:3341-3355`） | 写入已回滚；批准后按 `executedSteps` 重放 |
| 4 | **AI triage（规则 16）** | 未命中 `detectAgentIntent` 的输入走 `/api/ai/triage`；服务端规则 16 指示「需要后续异步执行/多步骤长任务 → task，`status=queued`、`permission_scope=local_read`」（`server/ai/prompt.ts:44`） | `App.tsx:1881-1886` 兜底 `status:'queued'`、`content` 用原文；`applySpecCreationDefaults`（`src/utils/objectDefaults.ts:98-108`）补 `permission_scope:'local_read'`、`summary:''`、`artifacts:[]`、`logs:[]`、可空字段 `null`；落库走 `App.tsx:2326-2375` | **不会执行**（无调度器；无 logs/artifacts，无 `runtime`） |
| 5 | **Agent 工具 `create_task`** | `/api/ai/agent` 输出 `tool:'create_task'`，`agentOrchestrator.ts:674-706` 执行；参数仅允许 `local_read/local_write`（`agent-tools.ts:481-485`） | `App.tsx:3148-3157`：`applySpecCreationDefaults`，`status:'queued'`，`permission_scope` 缺省 `local_read`，`requested_by:'human'` | **不会执行**；只是本轮产出的 task 对象 |
| 6 | **任务页 `新建任务 X` / `任务：X` 命令** | `src/features/task/scopeHandler.ts:156-171` 解析命令 | `buildTaskCreatePayload`（`src/features/task/taskUtils.ts:157-173`）：`status:'queued'`、`permission_scope:'local_read'`、`summary:''`、`artifacts:[]`、`logs:[]` | **不会执行** |
| 7 | **任务页「新建任务」按钮 / 看板列头 `+` / 通用对象表单** | `TaskView.tsx:410-423`、`TaskBoard.tsx:44-54` → `App.tsx:5535-5540` 打开 `ObjectFormModal`（`App.tsx:5974-5981`）→ `handleCreateObject`（`App.tsx:4286-4334`） | 走 `applySpecCreationDefaults`（`objectDefaults.ts:98-108`），用户填什么写什么，缺省 `status:'queued'`、`permission_scope:'local_read'`、`logs:[]`、`artifacts:[]` | **不会执行** |
| 8 | **转类型 / 立项** | 确定性命令 `parseConvertCommand`（`objectCommands.ts:585-604`）；`parseConvertIntent` 支持「立项…任务」（`packages/core/src/object-lifecycle.ts:29,59-62`） | `convertedPayload`（`objectCommands.ts:205-206`）：`{title, content, status:'queued', permission_scope:'local_read'}` | **不会执行** |

### 2.2 初始字段与 schema 对齐

- 任务 schema v1.2.0（`packages/spec/schemas/task.v1.json:5-119`）：
  - 必填：`title`、`content`（crdt 执行目标）、`status`（5 态）；
  - 业务字段：`permission_scope`（`local_read/local_write/network/exec`）、`summary`、`artifacts[{name,kind,blob_id?,object_id?}]`、`logs[string]`、`completed_at`、`reminder_at`、`requested_by`、`estimate_minutes`；
  - 运行期字段：`runtime`、`approval_reasons`、`error_message`（`task.v1.json:100-117`）。
- **`pending_plan` 不在 schema properties 中**（`task.v1.json` 无此键，仅靠 `additionalProperties: true` 落库，`:119`）；`objectDefaults.ts` 也不会补它。当前写入路径不裁剪（`createScopedObject` `App.tsx:2777-2824` 不 crop；`mergeObjectScopedPayload` `scopeActions.ts:326-416` 保留现有/新键；`buildCaptureUpdateOps` `packages/core/src/capture-merge.ts:63-123` 只跳过 `SCHEMA_OWNED_FIELDS`），所以能落库，但属于**未声明的隐式字段**。
- `requested_by` 在运行时/Agent 创建路径一律写死 `'human'`（`taskRuntime.ts:318`、`App.tsx:3155,4586`）；triage 规则 16 让模型写「发起方」，但运行时没有区分「用户发起 / AI 自动触发」。
- `estimate_minutes` 在 schema 是 `["number","null"]`（`task.v1.json:93-99`），但通用表单 `inferFieldKind` 只判断 `prop.type === 'number'`（`src/utils/schemaForm.ts:206`），联合类型落到 `text` → 通过表单保存会变成字符串；`TaskDetailView` 做了数字字符串兼容显示（`TaskDetailView.tsx:172-178`）。`TaskView` 的 README 也记录了这一点（`src/features/task/README.md:78-79`）。

---

## 3. 谁在什么时机真正执行任务

### 3.1 执行入口只有两个，全部在客户端

1. **输入框提交的 capture 路径**：`handleScopeSubmit`（`App.tsx:3606`）→ `detectAgentIntent`（`agentOrchestrator.ts:162-180`）为真 → `runAIAgentForRaw`（`App.tsx:2831`）→ `executeAgentLoop`（`App.tsx:3298`）。
   - 触发门槛不低：需要命中 `AGENT_INTENT_MARKERS`（顺便/并把/并且/同时/关联/然后/再把/整理/还有/另外等，`agentOrchestrator.ts:50-65`）**且**（文本覆盖 ≥2 种对象类型线索词，或提到候选对象标题）（`agentOrchestrator.ts:67-90,98-180`）。
   - 不满足时走单轮 triage（`App.tsx:3946-3964`），即便 triage 按规则 16 建了 task，也不会执行。
2. **批准 `pending_plan` 重放**：`handleApproveTask`（`App.tsx:4402-4497`）在 `readTaskPendingPlan` 读到计划时调用 `executeAgentPlan({steps, ctx})`（`App.tsx:4425-4428`），**不重新问模型**。

服务端 `/api/ai/agent` 是**无状态推理代理**：只做 prompt 构建、`sanitizeAgentSteps`/`sanitizeAgentObservations`/`sanitizeAnswer` 形状清洗（`server/ai/agent.ts:1-12,148-310`；`docs/api-contract.md:43`），不读写对象、不保存运行状态。服务端没有任务 runner（`server/` 内与 task 相关的只有提示词与测试，无执行/调度代码）。

### 3.2 刷新 / 关页 / 恢复 / 重试 / 并发 / 排队现状

| 能力 | 现状与证据 |
| --- | --- |
| **刷新/关页后继续** | ❌ 不可能。capture 路径中 `executeAgentLoop` 是当前页面内存里的 `await`；`pendingRun` 先落 `status:'running'`（`App.tsx:2917-2929`），执行完成后才在 `App.tsx:3447-3484` 创建 task。中途刷新：ProcessingRun 残留 `running`、task 尚未创建、结果与日志全丢 |
| **批准重放中途刷新** | ❌ 任务先被 `buildTaskStartUpdate` 置 `running`（`App.tsx:4415`）再重放；刷新后任务停在 `running`，没有任何启动扫描把 stale running 收敛或续跑 |
| **恢复 pending_plan** | ⚠️ 仅在用户点批准时，同一次打开期间重放 `payload.pending_plan`（`App.tsx:4402-4467`）。重放后清空 `pending_plan:null`（`App.tsx:4466-4467`）；task 状态机 `completed/failed` 无出边（`taskRuntime.ts:329-335`），失败后无法再恢复 |
| **重试** | ❌ 任务详情只有「授权/取消/标记完成/标记失败」（`TaskDetailView.tsx:383-453`），无重试按钮；`failed` 是终态；失败后再次「授权」在 `scopeHandler` 被拒（`scopeHandler.ts:86-92`） |
| **排队 / 并发** | ❌ 无任务队列、无并发限制。只有一个 UI `submitting` 布尔（`App.tsx:3611,4003`）在提交期间禁用 composer；直接创建的 `queued` 任务不会被任何循环消费；多标签页也没有锁 |
| **执行主体** | 客户端浏览器内联（`executeAgentLoop`/`executeAgentPlan`），不是后台/服务端。仅受控联网 `fetch_page` 走服务端 `/api/ai/fetch-page` 代理（`src/App.tsx:3131-3143`；`docs/api-contract.md:27`） |

### 3.3 关键语义结论：Task 在两条链路里的角色不同

- **非门禁长任务**：task 是「提交完成后的执行回执」，不是执行单元。任务创建时状态从 `queued → running → completed/failed` 在同一段代码里同步写完（`App.tsx:3448-3484`），没有真正的 `running` 等待期。
- **高影响门禁**：task 是「待授权计划容器」——唯一一种在**执行前**创建 task、且 `awaiting_approval` 真正阻断（零工具执行）的路径（`App.tsx:3225-3295`）。
- **其他所有入口（triage/手动/命令/转类型/create_task）**：task 只是一个 `queued` 数据对象，没有执行器接手；点「授权并继续执行」还会因为没有 `pending_plan` 而落入 §5.3 的卡死分支。

---

## 4. 工具集与权限

### 4.1 当前工具白名单（单一事实来源 `packages/core/src/agent-tools.ts`）

9 个注册工具（`agent-tools.ts:80-239`）：`search_objects`、`get_object`、`create_object`、`patch_object`、`set_relation`、`set_reminder`、`create_task`、`fetch_page`、`answer`。

C5 禁止工具明确不在注册表（`agent-tools.ts:54-64`）：`merge_objects`、`delete_object`、`convert_object`、`purge_object`、`exec`、`network`、`http_request`、`run_command`、`fetch_url`。

| `permission_scope` | 允许工具 | 数量 | 说明 |
| --- | --- | --- | --- |
| `local_read` | `answer`、`get_object`、`search_objects` | 3 | 只读本地 |
| `local_write` | 上述 3 + `create_object`、`patch_object`、`set_relation`、`set_reminder`、`create_task` | 8 | 本地读写；**不含 `fetch_page`** |
| `network_read`（运行期档位，非 task schema 枚举） | `local_read` 3 + `fetch_page` | 4 | 仅受控抓取一个用户原文里的 URL（ADR-013） |
| `network` / `exec` | 空 | 0 | Agent v1 不开放（`agent-tools.ts:255-265` 及测试 `agent-tools.test.ts:174-205`） |

### 4.2 `permission_scope` 是否真实拦截？

**结论：分三层，不能简单说「真拦截」或「纯声明」。**

1. **执行器层面有白名单检查，但只在调用方传入 scope 时生效。**
   `executeAgentPlan` 对每一步做：`grantedScopes = [ctx.permissionScope, ...ctx.permissionScopes]`；仅当 `grantedScopes.length > 0` 才用 `isToolAllowedForScopes` 跳过越权工具并记 correction（`src/utils/agentOrchestrator.ts:547-568`）。若调用方不传 scope，**检查直接跳过**。
2. **capture 路径传的是「会话级权限」，不是 task 的 `permission_scope`。**
   `runAIAgentForRaw` 用 `resolveAgentPermissionScopes({text, base:['local_write'], hasAttachments})` 构造 `permissionScopes` 并传给 `executeAgentLoop`（`App.tsx:3126-3143`）；该路径里 `base` 恒为 `local_write`，且：
   - `decideAgentFetchPermission` / `resolveAgentPermissionScopes` 的调用**没有传 `longTask`**（`App.tsx:3123-3130`），与 `agentOrchestrator.ts:108-113,141-160` 注释「不是 task 运行时的长任务路径」不一致 → 长任务若原文含 URL，可能在 capture 执行期被授予 `network_read` 并调用 `fetch_page`；事后 task 却用 `local_write` 落盘（`App.tsx:3231`、`taskRuntime.ts:169-173`），权限审计记录偏低；
   - App 给 `planTaskIntent` 的 `permissionScope` 恒为 `'local_write'`（`App.tsx:3231,3333`），所以 `planTaskIntent` 中「请求 `network`/`exec` → approvalReasons」分支（`taskRuntime.ts:175-177`）在 App 流程里**永不触发**（仅纯函数单测覆盖，`taskRuntime.test.ts:91-105`）。
3. **批准重放路径基本失去权限校验。**
   `handleApproveTask` 的 `buildAppAgentPlanContext()`（`App.tsx:4557-4599`）没有任何 `permissionScope/permissionScopes` 字段，`executeAgentPlan` 的 `grantedScopes` 为空 → 白名单检查被跳过；同时 `allowedIds: new Set(objects.map(...))`（`App.tsx:4557-4558`）把候选范围放开为全量对象，绕过了「id 必须来自候选/检索」防线。
   - 仍有兜底：`sanitizeAgentSteps` 仍拒绝 C5 工具与越界 `create_task` scope（`agent-tools.ts:516-563`）；重放 ctx 没有 `fetchPage`，所以 `fetch_page` 会以「未授予受控联网权限」跳过（`agentOrchestrator.ts:821-827`）。
   - **但 `task.payload.permission_scope` 字段本身在两条执行路径都从未被读取**（capture 读会话级 scope；重放不读 scope）。字段目前更接近声明/展示元数据。
4. **`network` / `exec` 是否开放**：均未开放（`TOOLS_BY_PERMISSION` 为空；无 shell/文件写入执行器；`docs/object-api-contract.md:277-279,303-304`）。唯一外联是 `fetch_page` 受控抓取（服务端 SSRF 守卫见 `docs/api-contract.md:27`）。
5. **`pending_plan` 持久化**：有，纯函数 `buildTaskPendingPlan`/`readTaskPendingPlan`，体积上限 64KB，空计划/非法形状返回 `null`（`taskRuntime.ts:194-259`）；写入在 gate 路径（`taskRuntime.ts:265-288`）；但 schema 未声明（见 §2.2），且重放不重新评估 `permission_scope`。

---

## 5. 授权门禁与取消

### 5.1 `awaiting_approval` 是否真阻断：**是（对 gate 命中路径）**

- 判定在 `executeAgentLoop` **之前**：`planTaskIntent({text, candidateCount, plannedSteps: sanitizeAgentSteps(steps).steps, permissionScope:'local_write'})`（`App.tsx:3225-3232`）。命中 `requiresApproval` → 创建 task + `awaiting_approval` + `pending_plan` → `return`（`App.tsx:3233-3295`）。注释明确「`executeAgentLoop` 尚未运行，这里没有任何工具执行」（`App.tsx:3216-3223`），结果条文案「等待授权（零工具执行）」（`App.tsx:3275`）。
- 执行后再复核：用 `plan.roundRecords.flatMap(r => r.steps)` 真实执行步骤再判（`App.tsx:3328-3335`）；命中则 `rollbackUndoBatch` 回滚本批写入（`App.tsx:3336-3340`）并创建 `awaiting_approval` task（`App.tsx:3341-3355`），结果条说明「已撤销 N 处写入，等待授权」（`App.tsx:3386-3402`）。
- `approval_reasons` 在详情逐条展示（`TaskDetailView.tsx:287-291,438-452`；`ObjectWorkspace.tsx:762-788`）。

### 5.2 影响评估判据是否有效：**有效但覆盖面窄、偏向保守/可绕过**

`assessTaskImpact`（`taskRuntime.ts:104-148`）：门禁阈值 = 5 个对象（`taskRuntime.ts:41`）。

- 判据 A（文本）：同时满足「批量更新动词正则（改成/更新为/设为/标记为…）+ 批量量词（批量/全部/所有/统一/都…）+ affectedCount ≥5」（`taskRuntime.ts:88-90,112-123`）。`affectedCount = max(candidateCount, 文本中所有 "N 个", 0)`——`candidateCount` 是本次传入候选对象总数（`App.tsx:3227`），不是模型真正会改的对象数，可能**过度拦截**；反过来，量词/动词措辞不命中（如「把这 6 条都处理一下」中的「处理」不在动词表）则**不拦截**。
- 判据 B（计划）：统计 `plannedSteps` 中 `patch_object`/`set_reminder` 的 `object_id` + `set_relation` 的 src/dst 去重 id，≥5 才拦截（`taskRuntime.ts:125-145`）。`create_object` 不计入（批量新建不受此门禁）；`tmp_` 前缀与非法 id 不计。
- 判据 C（权限）：`requestedScope === 'network' | 'exec'` 才写 reason（`taskRuntime.ts:175-177`）；如 §4.2 所述，App 永远传 `local_write`，此判据在 App 路径无效。
- **预判只覆盖首轮计划**（`App.tsx:3225-3231`），后续轮由事后复核 + 回滚兜底（`App.tsx:3328-3403`）。纯函数测试覆盖阈值 4/5/6、计划命中、权限门禁（`src/utils/taskRuntime.test.ts:91-133,354-393`），但**没有自动化测试覆盖 App 中「回滚 + 建待授权任务」的接线**。

### 5.3 批准是否续跑：**有 `pending_plan` 时真正续跑；没有时卡死在 `running`**

- 有 `pending_plan`（`App.tsx:4404-4431`）：
  1. `buildTaskStartUpdate` → `running` + 开始日志（`App.tsx:4415`；`taskRuntime.ts:379-403`）；
  2. `executeAgentPlan({steps: pendingPlan.steps, ctx: buildAppAgentPlanContext()})` 重放，不重新问模型（`App.tsx:4425-4428`）；
  3. 写回每步日志/产物（`buildTaskRoundUpdate`）+ 完成/失败（`buildTaskCompletionUpdate`），清 `pending_plan:null`，`patchTaskObject` 落库（`App.tsx:4433-4490`）；
  4. 成功给可拒绝 toast（`App.tsx:4469-4489`）。
- **缺口 A（无 `pending_plan` 分支）**：`App.tsx:4405-4413` 只执行 `buildTaskStartUpdate` 把状态置 `running`，提示「无保存的计划，本次只记录人工授权」后返回。`queued`/`awaiting_approval` 都会进这里；`TaskDetailView` 对 `queued` 也显示「授权并继续执行」（`:285,398`）。结果：任务永久卡在「执行中」。这与 `docs/frontend/implementation-plan.md:36` ③「缺失时走完整重跑」不一致，也与按钮文案承诺不符。
- **缺口 B（重放权限/范围）**：`buildAppAgentPlanContext` 不传权限 scope、`allowedIds` 全量放开（`App.tsx:4557-4599`）——见 §4.2。
- **缺口 C（重放撤销失效）**：`handleApproveTask` 创建 `undoBatch` 并记录关系快照（`App.tsx:4416-4421`），但 `buildAppAgentPlanContext().patchObject` 直接 `patchTaskObject`、`createObjectFromPlan` 直接写库（`App.tsx:4565-4577,4602-4646`），**都没有调用 `recordUndoObjectBefore`**；`finalizeUndoBatch` 只快照 `batch.objects`（`undoBatch.ts:102-110`），故其对象表为空，拒绝时 `rollbackUndoBatch` 的循环（`undoBatch.ts:222-254`）不会回滚任何对象，但 toast 仍标 `rejectable: true`（`App.tsx:4486`）。
- **缺口 D（重放后的写入身份）**：`createObjectFromPlan` 把重放新建对象记为 `actor_kind:'human'`（`App.tsx:4636`），`patchTaskObject` 用 `actor_kind:'system'`（`App.tsx:4536`），而重放是 AI 计划执行，审计身份不准确。

### 5.4 取消是否可用：**已接线可用**

- `handleCancelTask`（`App.tsx:4500-4514`）：已 `failed` 幂等提示、已 `completed` 拒绝、否则 `patchTaskObject(buildTaskCancelUpdate)` → `status:'failed'` + `error_message:'用户取消'` + `output_corrections:['user cancelled approval']` + `completed_at:null` + 取消日志（`taskRuntime.ts:526-548`）。
- 接线：`TaskView`/`TaskDetailView`（`App.tsx:5530-5531`、`TaskDetailView.tsx:401-410,253-258`）、`ObjectWorkspace`（`App.tsx:5322`、`ObjectWorkspace.tsx:797-805`）、`ObjectCard` 的待授权按钮（`App.tsx:5452`、`ObjectCard.tsx:632-644`）。
- 文本命令：`取消 <标题>` / `取消任务`（`scopeHandler.ts:186-195,264-267` 及测试 `scopeHandler.test.ts:191-217`）。
- 注意：取消入口只在 `awaiting_approval` 显示（`TaskDetailView.tsx:401`）；`queued` 任务无法从详情取消（可从文本命令/App 的 `handleCancelTask` 取消）；`running` 任务无中断按钮（符合 owner 已否决「中断」）。

### 5.5 状态机与人工改状态：**纯函数有状态机，UI 写路径绕过它**

- `TASK_STATE_TRANSITIONS` 只允许 `queued→awaiting/running/failed`、`awaiting→running/failed`、`running→completed/failed`，`completed/failed` 为终态（`taskRuntime.ts:329-340`）。
- 但 `scopeHandler.applyTaskState` 直接 `patchObject('payload.status', next)`（`scopeHandler.ts:44-70`），无非法迁移校验；`TaskDetailView`：
  - `applyState` 在 `onSetState` 存在时直接调用并 `return`（`TaskDetailView.tsx:234-239`）；
  - App 传入的 `onSetState` 是 `(o, next) => applyHumanFieldPatch(o, 'payload.status', next)`（`App.tsx:5532`），**不派生 `completed_at`、不写日志**；
  - 结果：任务详情点「标记完成/失败」只改 `status`，`completed_at` 为空、无日志；按钮渲染条件只判断 `status !== 'completed' / !== 'failed'`（`TaskDetailView.tsx:411-432`），**允许把 `failed` 标成 `completed`、把 `completed` 标成 `failed`**，破坏终态与审计一致性。
  - 对比：`scopeHandler.applyTaskState` 会派生 `completed_at` + 日志（`scopeHandler.ts:58-65`），但不走终态校验。

---

## 6. 预算与失败处理

### 6.1 预算 / 上限

| 限制 | 值 | 证据 |
| --- | --- | --- |
| 每轮/单目标最大步数 | **5 步**（跨轮共享 `consumed`） | `packages/core/src/agent-tools.ts:30`；`src/utils/agentOrchestrator.ts:1092,1145,1250,1297`；`sanitizeAgentSteps` 再钳制（`agent-tools.ts:516-563`） |
| 最大规划轮数 | **3 轮** | `agent-tools.ts:33`；`agentOrchestrator.ts:1088-1091,1301` |
| 单工具调用超时 | **20s** | `agent-tools.ts:36`；`agentOrchestrator.ts:394-439,447-448` |
| 整轮/整目标超时 | **90s**（规划请求也被钳到剩余预算） | `agent-tools.ts:37`；`agentOrchestrator.ts:1093-1097,1140-1156` |
| 观察摘要长度 | ≤600 字 | `agent-tools.ts:40,570-615` |
| 任务级预算 | **无**（沿用上述会话回路上限；没有 task 字段可调） | `taskRuntime.ts`/`task.v1.json` 无预算字段 |
| 批准重放预算 | 单次 `executeAgentPlan`：最多 5 步、每步 20s；**无整轮 90s 包裹** | `App.tsx:4425-4428`；`executeAgentPlan` 默认 `stepTimeoutMs = AGENT_STEP_TIMEOUT_MS`（`agentOrchestrator.ts:447`） |
| 并发限制 | 无；仅前端 `submitting` 单次提交互斥 | `App.tsx:3611,4003` |

> 这意味着「长任务」并不是长跑任务：**最多 3 轮规划、5 次工具调用、90 秒内结束**。

### 6.2 失败 / 部分失败如何落库

- `executeAgentLoop` 不抛错：每步失败记 correction 并继续安全步（`agentOrchestrator.ts:884-904`）；一轮全部失败则停止（`:1289-1292`）；重复调用跳过（`:1213-1226`）；规划超时/请求失败分别记 `timeout`/`request_failed`（`:1168-1185`）。
- 每轮写日志：每步 `[系统] 第N轮 step#i <tool> 成功/失败：<摘要≤160字>` + 轮汇总「成功 x / 失败 y」（`taskRuntime.ts:449-478`）；`buildTaskCompletionUpdate` 写终态日志 + `summary`（成功）或 `error_message`（失败）（`taskRuntime.ts:484-519`）。
- capture 长任务判定成功：`ok = plan.outputs.length > 0 || Boolean(resolvedAnswer.text)`（`App.tsx:3466`）。**只要有一个产物或一句 answer 就记 `completed`**，即使部分步骤失败；失败时才写 `error_message = plan.corrections[0] ?? '计划未产生可执行变更'`（`App.tsx:3467-3476`）。
- 批准重放判定成功：`outcome.outputs.length > 0`（`App.tsx:4441-4457`）；只有 answer、没有对象变更会记 `failed`（「计划已重放，未产生对象变更」），取消/失败写 `error_message`（`App.tsx:4452-4464`）。
- `artifacts` 只记录 `action === 'created'` 的对象（`taskRuntime.ts:428-443`）；`updated` 对象不会进产物列表（只出现在日志/摘要文本）。
- 错误呈现：
  - 提交时 toast/notice 会显示失败原因（如 `App.tsx:4491-4496` 的 error notice）；
  - 落库后：`error_message` 在**详情/列表都不展示**（`src/components/task/` 无读取 `error_message` 的渲染，仅 `TaskDetailView.tsx:42` 注释提到取消语义）；用户只能在日志时间线末行看到「任务失败：…」；`logs` 是纯字符串数组，无结构化字段/失败筛选。
  - `cancel` 的 `error_message:'用户取消'` 同样不单独渲染；日志里有一行「用户取消授权，任务终止」，`output_corrections` 也不展示。

---

## 7. 任务视图 / 详情现状与字段对齐

### 7.1 当前视图结构

- **列表（默认，`TaskView.tsx:244-317`）**：`ObjectTable` 列 = 状态 / 标题 / 权限 / 产物（数）/ 日志（数，`secondary:true` 默认隐藏）/ 更新时间。`ObjectTable` 会把「标题」自动置首列（`ObjectTable.tsx:212-219`）。手机端降级卡片仅显示状态/标题/更新时间（`TaskView.tsx:322-345`）。
- **筛选 / 搜索 / 排序**：`useObjectFilters` + `FilterSelect`（状态、权限、标签，`TaskView.tsx:152-160`）；页内搜索覆盖标题、权限、产物名、最近 20 条日志（`:170-180`），**不搜 content/summary/error_message**；排序 = 按状态（待授权→执行中→排队→失败→完成，`taskUtils.ts:40-46`）/ 最近更新 / 创建时间（`TaskView.tsx:81-85`）。
- **看板（`TaskBoard.tsx:15-71`）**：5 态列 + 计数 + 列头 `+` 按状态预填新建；卡片显示状态、更新时间、标题、`content` 两行、标签、权限/产物/日志 chip（`TaskBoardCard.tsx:20-86`）。
- **详情（`TaskView.tsx:357-372` 内嵌 `TaskDetailView`，App 已把 task 排除出通用 `ObjectWorkspace`：`App.tsx:5289`）**：
  - 头部：状态徽标、权限 chip、`requested_by` chip、`estimate_minutes` chip、更新时间；可编辑标题、标签行（`TaskDetailView.tsx:313-381`）；
  - 操作栏：`awaiting_approval`/`queued` → 「批准并继续执行 / 授权并继续执行」；`awaiting_approval` → 「取消」+ 等待文案 + `approval_reasons` 列表；非 completed → 「标记完成」；非 failed → 「标记失败」（`:383-453`）；
  - 正文：执行目标 `content`（可编辑，`:455-486`）、执行摘要 `summary`（可编辑，`:488-518`）、执行产物 `artifacts`（名称/kind/blob 缩略图与下载，`:520-543` 及 `ArtifactRow:86-133`）、执行日志时间线（`HH:MM` + 语义色点，`:545-582`）、footer `created_at/updated_at/completed_at` + 计数（`:584-590`）；元数据抽屉入口（`:300-311`）。
- **未使用组件**：`src/components/task/TaskListRow.tsx:28` 定义完整但全仓无引用（列表已改 `ObjectTable`）；`TaskView` 的 README 仍是 `onCreate`/App 接线建议的旧稿（`src/features/task/README.md:26-55`），部分已被 R5–R9 重构覆盖。

### 7.2 与 schema / 运行期字段对齐缺口

| 字段（`task.v1.json`） | 列表 | 看板 | 详情 | 缺口 |
| --- | --- | --- | --- | --- |
| `title` / `content` | 标题 / —（搜索不含） | 标题 / 摘要 2 行 | 标题可编辑 / 执行目标可编辑 | 列表不显示 content/summary；搜索不命中 content/summary |
| `status` | ✅ | ✅ 列 | ✅ badge + 操作 | 操作可跨终态（§5.5） |
| `permission_scope` | ✅ chip | ✅ chip | ✅ chip | 详情不可编辑；重放不读取（§4.2） |
| `summary` | ❌ | ✅（content 而非 summary） | ✅ 执行摘要可编辑 | 列表无结果摘要列 |
| `artifacts` | 数量 | 数量 | 列表（名称/kind/blob） | 只读 `created`；`artifact.object_id` **未渲染为可跳转链接**（`ArtifactRow` 不读 object_id） |
| `logs` | 数量 | 数量 | 时间线 | 纯字符串，无步骤/失败筛选；`error_message` 等只能从末行日志间接看到 |
| `completed_at` | ❌ | ❌ | footer 文本 | 标记完成不一定写入（§5.5），且列表无「完成时间」 |
| `requested_by` | ❌ | ❌ | ✅ chip | 运行时一律 `'human'`；不可编辑 |
| `estimate_minutes` | ❌ | ❌ | ✅ chip（兼容数字字符串） | 通用表单把联合类型存成字符串（`schemaForm.ts:206`）；详情不可编辑 |
| `reminder_at` | ❌ | ❌ | ❌ | task 有 `reminder_at` 但详情无入口 |
| `runtime` | ❌ | ❌ | ❌ | 写入了但从不展示 |
| `approval_reasons` | 仅状态色 | 仅警示边框 | ✅ 待授权时展示 | 非待授权时不展示审计依据 |
| `error_message` | ❌ | ❌ | ❌ | 落库但无任何展示（失败任务看起来只有「失败」） |
| `pending_plan`（未声明字段） | ❌ | ❌ | ❌ | 审批依据只能看到 reasons，看不到将执行什么 |
| `output_corrections` | ❌ | ❌ | ❌ | 取消原因/纠正记录不可见 |

**字段对齐判断**：schema 的 14 个声明字段里，列表仅覆盖 5 个（`title/status/permission_scope/artifacts/logs`）；详情覆盖 11 个，缺 `reminder_at`、`runtime`、`error_message`；`pending_plan`/`output_corrections` 也未展示。视图对「结果/审计」最重要的 `summary`（列表缺）、`error_message`、`completed_at`（列表缺）、`artifact.object_id`（不可跳转）、`pending_plan` 都缺失或不可用。

---

## 8. 对照 owner 预期：「AI 帮我干中低等有工作流的活」——直白判断

### 8.1 现在能干什么

- **一次输入内的多步代操作**：命中 `detectAgentIntent` 的复合请求可由 AI 规划并顺序执行最多 3 轮 / 5 步工具（检索、读对象、建对象、改对象、写关系、设提醒、建任务、受控抓网页、回答），整批 30s 可撤销（`App.tsx:3616-3621`、`undoBatch` 链路），受 `field_locks` 保护。
- **高风险操作先审后做**：批量改 ≥5 个对象 / 计划命中 ≥5 个已有对象时，前置门禁真实阻断（零写入），落 `awaiting_approval` + 计划；批准后按原计划重放（有 `pending_plan` 时）；可取消。
- **留痕**：长任务会生成 task，带 `summary`、每步/每轮 `logs`、新建对象 `artifacts`、`completed_at`/`error_message`；可搜索、可按状态/权限筛选、可在详情回溯日志与产物附件。
- **审批依据展示**：`approval_reasons`、`pending_plan` 已是可知信息（后者只是未展示）。

### 8.2 现在不能干什么

- **不能从任务列表「派活」并让它自己跑**：所有手动/命令/triage/转类型/create_task 生成的 `queued` 任务都没有执行器；「授权并继续执行」只会把它们置为 `running` 后卡住（无 `pending_plan`）。
- **不能异步/跨刷新执行**：执行是当前页面内联 `await`；刷新/关页即中断且无法恢复；长任务实际上限约 90s / 5 步。
- **不能重试、不能排队、不能并发控制**；失败是终态。
- **不能做多阶段/可复用工作流**：没有计划模板、步骤间依赖编排、每步独立审批、或任务级预算；所谓「长任务」只是同一会话观察回路。
- **审计不完整**：失败原因不展示；产物不能跳到对象；updated 对象不进产物；审批重放不校验权限、撤销批为空、状态写入绕过状态机；`permission_scope` 是展示性字段。
- **工具边界仍窄**：无 exec、无通用 network、无删除/合并/转类型工具（C5 红线，属有意设计）；只能处理本地对象读写与受控单页抓取。

### 8.3 最大缺口（按影响排序）

1. **缺「任务 → 执行」入口与生命周期闭环**（queued 不执行、无恢复/重试/队列）——决定「任务」是不是真的能派活。
2. **审批重放的可信度缺口**（无 `pending_plan` 卡死、权限白名单放开、撤销无效、状态/时间戳/日志落账不一致）——决定已有能力是否可被信任。
3. **结果/审计视图缺失**（error_message/结果摘要/完成时间/产物跳转/计划摘要）——决定用户能否验收 AI 的工作。
4. **文档与测试漂移**（ADR/parity/schema-inventory 过期；App 接线无自动化验收）。

### 8.4 缺口与预估工作量（P0 / P1 / P2）

> 预估按单人熟悉本仓代码计；不含 UI 视觉返工。**不改业务代码，仅作排期参考。**

| 级别 | 编号 | 缺口 / 任务 | 建议改动面 | 预估 |
| --- | --- | --- | --- | --- |
| **P0** | P0-1 | 修「无 `pending_plan` 的批准」：不得置 `running` 卡死；保持原状态并明确提示「待重新描述/需执行入口」，或按 implementation-plan 原意走一次重新规划执行 | `src/App.tsx:4405-4413`、`TaskDetailView.tsx:285,398` | 0.5–1 人天 |
| **P0** | P0-2 | 状态写入统一走状态机并派生 `completed_at`/日志：App 的 `onSetState` 改接带派生的 handler（可复用 `scopeHandler.applyTaskState` 思路），禁止 completed/failed 跨终态改写 | `src/App.tsx:5532`、`TaskDetailView.tsx:234-251,411-432`、`taskRuntime.ts:329-403`、`scopeHandler.ts:44-70` | 0.5 人天 |
| **P0** | P0-3 | 批准重放补权限与范围复核：把 `task.permission_scope`/会话 scope 传入 `executeAgentPlan`；`allowedIds` 只放开 pending_plan 涉及对象（或按计划引用解析）；记录 `longTask` 到抓取授权判定，避免任务权限记录偏低 | `src/App.tsx:3123-3130,4425-4428,4557-4599`、`agentOrchestrator.ts:547-568`、`taskRuntime.ts:161-188` | 0.5–1 人天 |
| **P0** | P0-4 | 修批准重放的撤销批：`buildAppAgentPlanContext` 的 create/patch 走 `recordUndoObjectBefore`，并补 `runIds`；重放写入 `actor_kind` 用 `ai`/`system` 明确区分 | `src/App.tsx:4416-4490,4517-4550,4557-4646`、`undoBatch.ts` | 0.5 人天 |
| **P0** | P0-5 | 失败/取消可见：详情展示 `error_message`、`runtime`、`completed_at`；列表加「结果」列/失败原因；`estimate_minutes` 联合 number 类型修正 | `TaskDetailView.tsx`、`TaskView.tsx`、`schemaForm.ts:187-212` | 0.5–1 人天 |
| **P0** | P0-6 | App 接线自动化验收 + 文档校正（ADR-007/parity/implementation-plan/api-contract/schema-inventory/object-api-contract），把「无 pending_plan 重跑」「门禁零写入」「取消」「撤销」纳入测例 | `docs/**`、测试（可抽纯编排函数或用现有浏览器脚本） | 1–1.5 人天 |
| **P1** | P1-1 | **给任务补显式执行入口**：任务详情/命令「执行此任务」→ 由 task.content 触发一次 agent run（复用门禁/权限/预算/Undo）；同步执行 or 后台执行需 owner 先定（见 §10 决策项） | `App.tsx`、`ScopeComposer`/`scopeHandler`、`TaskDetailView` | 2–4 人天（纯客户端同步）；若后台队列另计 |
| **P1** | P1-2 | 重试 / 重跑：允许 `failed`/`completed` 发起新 run（保留旧日志，追加运行边界或新 `attempts`）；启动时把 stale `running` 收敛为 `failed`（「执行被中断」），不自动续跑 | `App.tsx`、`taskRuntime.ts`、`TaskDetailView` | 2–3 人天 |
| **P1** | P1-3 | **结果/审计视图升级**（§10 方案）：结果摘要/失败原因列、详情结果区、授权依据与计划摘要（只读后验）、产物对象跳转、列表完成时间、移动端降级、日志可读性 | `TaskView.tsx`、`TaskDetailView.tsx`、`TaskBoardCard.tsx`（只读视图，不动执行） | 1.5–2.5 人天 |
| **P1** | P1-4 | 把 `pending_plan` 正式纳入 task schema（v1.3 可选 object/lww）；如需跨刷新审计/重试，再评估结构化 `runs`/`steps`（additive） | `packages/spec/schemas/task.v1.json`、core types/tests、docs、视图 | 只加 `pending_plan` 0.5 人天；结构化 runs 2–3 人天 |
| **P1** | P1-5 | 任务级预算与多阶段计划（先定义「中低等工作流」边界：步数、轮次、是否每步审批、超时） | `taskRuntime.ts`、`agentOrchestrator.ts`、task schema（可选字段）、App | 3–5 人天（需 owner 先定范围） |
| **P2** | P2-1 | 后台队列/调度器（服务端 worker、并发上限、重启恢复、幂等、多端锁） | 新增 server runner + repository/API 契约 + ADR | 5–10 人天+，**需 owner 决策** |
| **P2** | P2-2 | 任务模板 / 工作流配方（周报整理、票据归档等固定步骤/工具白名单） | schema/配置/执行器/UI | 3–6 人天 |
| **P2** | P2-3 | 定时/重复任务（复用提醒 runtime 需谨慎，owner 已否决后台常驻定时器；仅到点可见 pass 或手动） | `dueReminders`/任务字段/UI | 2–4 人天，**需 owner 决策** |
| **P2** | P2-4 | 列表多选/批量操作（取消/重试/归档）与审计导出 | `TaskView.tsx`、`ObjectTable` 多选已有能力评估 | 1–2 人天 |

**为什么优先 P0 而不是先做视图**：当前任务页如果只做漂亮的结果视图，会把「queued 不可执行」「批准可能卡死」「重放可撤销是假象」暴露得更明显；先把执行/审批/状态落账修到可信（约 2–4 人天），再上结果/审计视图（约 1.5–2.5 人天），投入小且不碰 schema/后端。

---

## 9. 任务 / 运行视图参考开源产品（结果 / 审计导向）

> 再次确认约束：owner 已否决「任务执行过程可视化 / 实时围观 / 中断」。以下只借鉴**事后可查的结果、步骤摘要、授权记录、产物、日志、重试/恢复语义**；凡是偏向实时追踪、实时日志流、运行中中断/信号的产品特性，只列为「不适合」，不建议照搬。

### 9.1 对比总表

| 产品 | 入口列表看什么 | 详情页结构 | 最适合借鉴的 1 点 | 不适合拾光的部分 |
| --- | --- | --- | --- | --- |
| **Dify**（开源 LLM 工作流/Agent 平台）<br>[Logs 文档](https://docs.dify.ai/en/self-host/use-dify/monitor/logs) | 每个对话或 run 一行；列含标题、终端用户/账号、User Rate/Op. Rate、Workflow 的 TRIGGER BY（WebApp/Webhook/Schedule/Integration）；支持按消息/输入输出/run ID 搜索；可 CSV 导出；可配置日志保留天数 | 点开 run：结果、输入与输出及状态/Token 总计、node-by-node trace 定位失败或慢节点；对话内可看 token/延迟、原始 prompt、Agent 工具迭代；支持评分/注释；「Test With Params」用该 run 输入在编辑器重跑；权限：导出需 Owner/Admin | **Run 级「结果 + 输入输出 + 失败节点定位」**——AI 任务详情应让用户先看到结果是什么、哪步失败/为什么，而不是先看空字段；同样适合的还有反馈评分（拾光已有 AI 调试日志反馈可复用） | 节点级实时 trace / 编辑器内重跑 / 多租户成员与审计 / Token BI 面板对个人本地应用太重；不引入工作流画布 |
| **n8n**（开源工作流自动化）<br>[Executions 列表](https://docs.n8n.io/build/understand-workflows/understand-executions/view-all-executions) / [调试重跑](https://docs.n8n.io/build/understand-workflows/understand-executions/debug-executions) | 全部执行的列表；按工作流、状态（Failed/Running/Success/Waiting）、执行开始时间、Custom data 过滤；可对失败执行点「Retry execution」 | 失败重试语义：从保存的执行状态恢复（已完成节点保留结果，失败节点重跑；每次 retry 是新执行）；可选按当前工作流或原始工作流重试；成功不能 retry；「Debug/Copy to editor」把执行数据 pin 到首节点；删除工作流同时删执行历史 | **失败重试的边界语义**：重试是新 run、不重复已完成步骤、需提示副作用；列表按状态/时间筛选 + Custom data 过滤也适合任务筛选（如权限/发起人/标签） | 节点级 JSON 输入输出、画布/dirty nodes、workflow 编辑与 pin data、实时等待状态排队（Waiting）对拾光过重；不照搬画布 |
| **GitHub Actions**（开源协议/公开源码 CI）<br>[Run logs 文档](https://docs.github.com/en/enterprise/2.22/user/actions/managing-workflow-runs/using-workflow-run-logs) | 仓库 Actions → 工作流 → run 列表；run 页顶部可看进行中/完成与结果（success/failure/canceled/neutral）；左侧 job 列表 | run → job → step 层级；每步可展开日志、看耗时；失败可展开失败步骤日志并搜索；可下载日志归档与 artifacts；失败可 re-run；只读权限可看 | **Run → Job → Step 的结果/日志/产物层级与「下载日志+产物」**：与拾光「task 产物（对象/blob）+ 日志 + 重试」高度同构；同时「结果 badge 在首屏最显眼」值得照搬 | YAML 工作流定义、runner/环境/权限/计费、checks API、实时日志流与运行中取消不适合/不需要；不把 task 变成 DevOps 面板 |
| **Plane**（开源项目管理/issue 平台）<br>[工作项详情](https://docs.plane.so/work-items/work-item-details) / [工作项总览](https://docs.plane.so/work-items/overview) | 列表/看板/日历/表格/时间线多布局；按属性/筛选 + PQL、保存视图、Your Work 聚合；列表主列状态/优先级/负责人/日期 | 详情（侧 peek / modal / 全屏）：头部操作（等待审批时可 Approve/Reject、订阅、复制链接、copy as prompt、归档/复制/删除）；标题+meta 行（state/priority/assignee/起止日期/停留时长）；描述版本历史；工具条（子项/依赖/关系/链接/附件/关联页面）；右侧栏 Details（父级/标签/估算/耗时）+ 项目结构 + 自定义属性；底部 created by/when、updated、completed；活动/评论另区 | **对象详情的信息架构**：头部操作 + meta 行 + 主描述 + 右侧属性/底部时间元数据；以及「等待审批时头部直接给 Approve/Reject」与拾光 `awaiting_approval` 高度契合；版本历史/活动可映射拾光的日志/元数据抽屉 | 团队协作（成员/投票/订阅/通知）、项目/周期/模块/迭代/估算/自定义属性、PQL、多布局过重；个人本地应用只取「详情分区 + 审计元数据」 |
| **Temporal Web UI**（开源 durable workflow UI）<br>[Web UI 文档](https://docs.temporal.io/web-ui) | Workflows 页面表格列出保留期内执行；按状态、Workflow ID、类型、起止时间、Search Attributes 筛选；Saved Views；Task Failures 预置视图（连续 5 次任务失败标记） | 详情顶部元数据（Start/Close/Duration、Run ID、Type、Task Queue、Parent、SDK、State Transitions）；Input/Results；History 有 Timeline/All/Compact/JSON（约 40 种事件）、可下载/导入事件历史；Relationships 树、Workers、Pending Activities、Call stack、Queries、Metadata；操作含 Cancel/Signal/Update/Reset/Terminate、Start Like This One | **「失败视图 + 状态迁移/失败原因可查」以及 run 可重试/可恢复的状态语义**：失败任务应有原因与可重试入口；Saved Views 思路可简化为任务列表的保存筛选（拾光现有筛选持久化已接近） | 事件历史/40 种事件/JSON/call stack/workers/pending activities 偏开发者调试；Cancel/Signal/Terminate 是运行中控制（owner 已否决中断与实时围观）；**不照搬 Event History UI，只借鉴 durable 语义** |

### 9.2 每个产品「只学一点」的落地映射

- **Dify → 任务详情的「执行结果」首屏**：展示结果摘要、失败原因、输入（content）与产出（artifacts/summary），把「失败/哪一步失败」放在首屏。
- **n8n → 失败任务的「重试是新 run」语义**：先修 P0 状态/撤销，再加「重试」时保留旧日志边界，不重复已完成副作用（拾光若做，可结合 UndoBatch 提示）。
- **GitHub Actions → run → step → log/artifact 的层级与可下载**：task 交付物要能点开产物对象/下载 blob；日志按轮/步骤已有结构，视图应呈现「步骤摘要」而不是纯文本墙。
- **Plane → 对象详情信息架构**：meta 行 + 主内容 + 分组属性侧栏/底栏；等待审批的头部操作与拾光现有操作栏一致，可补「状态停留/完成时间」等审计元数据。
- **Temporal → 只学「失败可查 + 状态迁移记录」**：不学实时事件流、不学运行中取消/信号；拾光已有 `logs` 记录状态迁移，可把状态变更摘要化展示。

> 其他可选参考（未展开）：Langfuse / LangSmith / OpenHands 的 agent trace（输入/输出/步骤/耗时/token 的后验 trace）与拾光 AI 调试日志（`AiDebugLogPanel`）定位接近；若未来需要「AI 运行审计」，优先复用现有调试日志与任务 logs，不引入独立观测系统。

---

## 10. 拾光 Task 视图建议（结果 / 审计导向，不复活实时监控）

> 本节只出方案，不改代码。所有建议与 `docs/object-ui-contract.md` 一致：
> - §4.4 布局铁律：`h-screen overflow-hidden`、内容列逐段 `min-h-0`；对象类型页「页头固定 + 数据区内部滚动 + composer `shrink-0` 固定底部」（`object-ui-contract.md:142-188`）；详情 `DetailScaffold` 返回栏/标题/操作条固定、仅正文滚动（`:403`）；
> - §12.2 共享 `ObjectTable`：主字段列（标题）恒首列左对齐、`table-fixed` 不横向滚动、`secondary` 列可配置持久化、手机端调用方卡片降级（`:484-499`）；`ObjectTable` 自动把「标题」列置首（`ObjectTable.tsx:212-219`）；
> - 零新依赖；不新增视图形态（task 保持「表格 / 看板」两视图，`object-ui-contract.md:389,506`）。

### 10.1 列表视图（`ObjectTable` + `ListTools`）

**默认可见列（≤6，避免横向滚动）**：

| 列 | 内容与渲染 | 备注 |
| --- | --- | --- |
| 标题（primary，锁定首列） | `getObjectTitle`，completed 弱化；`cellTitle` hover 全文 | 现有逻辑保留 |
| 状态 | `StatusCell`（5 态） | 注意 `awaiting_approval` 行保留 warning 强调（沿用列表行样式/状态色） |
| **结果**（新增） | 优先 `summary` 单行截断；`failed` 显示 `error_message`（或「用户取消」），danger 色；`queued/awaiting/running` 分别显示「未开始/待授权/执行中」弱化文案；空则 `—` | 这是「结果导向」的核心列；`cellTitle` 挂全文；搜索也索引该列 |
| 权限 | `CategoryChip`（`TASK_PERMISSION_LABELS`） | 现有保留 |
| 产物 | `artifacts.length`（`tabular-nums`）；0 显示 `—` | 现有保留；可选点击进详情产物区 |
| 更新时间 / 完成时间 | `completed` 任务优先显示 `completed_at`，其余 `updated_at`；或分两列（更新时间可见、完成时间 secondary） | 与现有列配置兼容；`formatShortTime` |

**默认隐藏（`secondary: true`，用户可在「字段」配置里开启）**：日志数、发起人（`requested_by`）、预估时长（`estimate_minutes`）、完成时间、标签、`runtime`（如果未来展示）。列配置沿用 `shiguang_columns_task` 持久化（`ObjectTable.tsx` 已有能力），不需要新机制。

**敏感/长内容**：`summary`/`error_message` 截断 + tooltip；不要把 `logs` 全量塞列表。

**筛选 / 搜索 / 排序**：
- 筛选：保留 状态（带计数）+ 权限 + 标签；可加「结果」派生筛选（全部 / 成功 / 失败 / 待授权）——若不想增加筛选组，可把「失败」并进状态筛选（已有）+ 结果列，不必新增。
- 搜索：在现有「标题/权限/产物名/最近日志」基础上补 `content`、`summary`、`error_message`、`requested_by`（覆盖用户验收 AI 工作的文本）——注意搜索只针对最近一条/全量对象内存过滤（`TaskView` 已是内存 `useObjectFilters` + 本地过滤），无后端改动。
- 排序：按状态（现有）、最近更新（现有）、创建时间（现有），可补「按完成时间」。

**看板**：保留 5 态列；卡片在标题/content 下加一行**结果摘要**（`summary` 或 `error_message`/「待授权」），底部 chip 保留权限/产物/日志；列头计数保持；不加运行中进度/实时刷新。

**手机降级**：`md:hidden` 卡片补一行结果摘要 + 权限/产物计数（现在只有状态/标题/更新时间，`TaskView.tsx:322-345`）。

### 10.2 详情视图（`DetailScaffold`，结果优先的分区顺序）

保持 `DetailScaffold` 返回栏 + 操作区固定、正文唯一滚动、底部 composer 不遮挡（由 App 外壳保证）。建议正文分区顺序：

1. **头部（现有，微调）**：状态徽标、权限 chip、发起人 chip、预估时长 chip、更新时间；标题可编辑；标签行。`completed_at` 的展示从 footer 提到头部或结果区。
2. **执行结果（新，首屏核心）**：
   - `completed`：`summary`（多行，可编辑补充执行说明——现有编辑功能保留）+「完成于 …」；
   - `failed`：`error_message` 用 danger 区块展示（区分「用户取消」与其他失败），显示 `completed_at`（失败时为空）、最后一条系统日志；
   - `queued/awaiting_approval`：明确文案「尚未执行」（`awaiting_approval` 指向「待授权」区块）；**不要**用引导性进度条。
   - 小字显示 `runtime`（如「执行方式：客户端 Agent 回路 · agent」），可选；让审计知道谁执行。
3. **执行目标 `content`（现有可编辑）**：保留 hero 样式，放在结果区之后或之前均可；建议「结果 → 目标 → 授权依据」或「目标 → 结果」按 owner 读序决定（结果优先更符合验收）。
4. **授权与计划摘要（`awaiting_approval` 或存在 `approval_reasons/pending_plan` 时）**：
   - 逐条展示 `approval_reasons`（现有待授权已做；批准/失败后也保留展示供回溯）；
   - 若 `pending_plan.steps` 存在，展示**只读计划摘要**：步骤数、每步工具名 + 参数摘要（object_id 对应标题若可查、clip 长度 ≤ 现有日志风格）；明确标注「历史计划，非实时进度」；
   - 操作：`awaiting_approval` → 批准 / 取消（现有）；`queued` → **在 P0-1 修复前不要显示「授权并继续执行」**（避免误导），改为「尚未排队执行」+ 指向执行入口（P1-1）；`running` → 不提供中断（owner 已否决）；`failed/completed` → 若 P1-2 落地，显示「重新执行」，否则无重试按钮。
5. **执行产物（现有，增强）**：
   - `ArtifactRow` 若 `artifact.object_id` 存在 → 可点击跳转对应对象（`onOpenObjectById`，需 TaskView 增加 prop 并由 App 传入，复用 `ObjectMetaPanel` 的打开对象能力）；
   - blob 下载/缩略图保留；`kind` 显示为对象类型标签（`existing getSpecLabel` 或 kind 原值）；空态文案明确「仅记录新建产物」；
   - 产物列表旁可显示 `summary` 中的「更新 N 条」提示（若后续 schema 支持结构化 runs 再单列 updated 对象）。
6. **执行日志时间线（现有，微调）**：保留时间线 + 语义色点；可为日志行加简单分类徽标（系统/人工/AI；按行首 `[系统]` 与关键词判断已有 `logDotTone`），默认展开；不实时刷新/不轮询；长日志可折叠（`SectionGroup` 已支持折叠，可保留默认展开但提供折叠）。
7. **Footer**：创建/更新/完成时间、状态·产物数·日志数（现有）；`reminder_at` 可放 footer 或属性区，若版本支持提醒。
8. **元数据抽屉**：沿用现有入口（OpLog/血缘/字段锁/关系）。

**明确不做**：实时步骤流、进度百分比轮询、运行中暂停/中断/终止、SSE 日志、通知/系统常驻。批准/取消是「执行前授权」而非「运行中中断」，与 owner 否决项不冲突。

### 10.3 是否需要新增字段或视图（及影响面）

| 项 | 是否必须 | 影响面 / 说明 |
| --- | --- | --- |
| 结果/失败列、详情结果区、error/runtime/completed_at 展示、产物对象跳转 | 否（现有字段即可） | **仅 UI + App 接线**：`TaskView.tsx` 列定义与搜索、`TaskDetailView.tsx` 分区、`TaskViewProps` 增加 `onOpenObjectById`（App 传 `openObjectById`）；无 schema/仓储/API 改动。需遵守 §4.4 与 `ObjectTable`/`DetailScaffold` |
| 修 `estimate_minutes` 表单类型 | 否 schema 改动 | `src/utils/schemaForm.ts:187-212` 增加 `["number","null"]` 联合类型判断（内置影响面小，需测 schemaForm 测试） |
| 将 `pending_plan` 声明进 `task.v1.json` | 建议（P1-4） | **schema additive（v1.3）**：加可选 `pending_plan` object（merge `lww`，不进 `search_index`）；同步 `docs/schema-inventory.md`、`docs/schema-core.md`、`docs/object-api-contract.md`、`packages/core/src/task-fields.ts` 类型/测试；无需 repository/HTTP 新方法；现有数据 `additionalProperties` 兼容；`cropPayloadForWrite` 将保留该字段（当前靠 `additionalProperties` 侥幸保留） |
| 结构化步骤/多次运行（`runs[]` / `steps[]` / `attempts`） | 可选（P1-2/P1-4 配套） | **schema additive + 影响较广**：新字段并入 `search_index`（可选）、core 类型/测试、运行时 builder、重放/重试逻辑、视图渲染；服务端索引按 schema 重建（`/api/repo` 派生检索需重建 search_docs，遵循 ADR-008 运维路径）；建议只在做「重试/多次运行」时一并引入，避免先加空字段 |
| 新视图（如运行历史时间线页） | 不建议 | 维持 task 表格/看板两视图；日志/计划在详情内用 `SectionGroup` 折叠即可，避免多一套页面骨架 |
| 任务执行器/队列 | 不是视图字段问题 | 若走 P1-1/P2-1，涉及 `App.tsx`/新增服务端口/契约/ADR；须 owner 先决策（见下） |

### 10.4 需 owner 决策（单独标注，不替 owner 推翻既有结论）

1. **Task 的定位二选一**（与 `docs/design/task-todo-event-positioning.md` 的「待 owner 拍板」相关）：
   - **A. 保持「输入触发、同步内联执行 + 事后任务留痕/审批容器」**：成本低（先做 P0 + P1-1 的执行入口/P1-3 视图），但任务不是后台长跑队列，「长任务」上限 90s/5 步；
   - **B. 做真正的「任务队列 + 后台执行器」**：需新增服务端 runner、队列/并发/重启恢复/幂等/多端锁、任务级预算与取消语义设计，约 5–10 人天+，并需新 ADR；这**不等于**复活「实时可视化/围观/中断」（仍不做实时进度 UI），但会触碰此前「不做后台常驻定时器/系统通知」的边界，需 owner 明确授权。
2. **是否允许「重试/重跑」**：n8n 的语义是每次 retry 新 run、不重复已完成步骤；对本地对象写入要决定重放范围（全部步骤 vs 仅失败步骤）与是否沿用 30s 撤销，需 owner 确认。
3. **是否补任务提醒/定时**：task 已有 `reminder_at` 字段，但「到点提醒」是否纳入任务、是否受 ADR-015「不做后台常驻定时器」约束，需 owner 拍板。
4. **执行入口触发方式**：P1-1 若做，任务详情点「执行此任务」是同步等待（90s 内）还是加入队列（需 B 决策）。

---

## 11. 关键测试与验收证据

### 11.1 `pnpm check` 实测（本次核查）

- 命令：`pnpm check`（`package.json:18`：`pnpm typecheck && pnpm test && pnpm build`）
- 结果：**exit 0**
  - `tsc --noEmit` 通过；
  - 单测：**1087 tests / 1071 pass / 16 skip / 0 fail**（`tsx --test --test-concurrency=1 "src/**/*.test.ts" "packages/**/*.test.ts" "server/**/*.test.ts"`）；
  - `vite build` + `esbuild server.ts` 成功。
- skip 说明：16 条 skip 主要来自真实 AI 端点测试（当前环境未配置 `AI_CHAT_*`/`GEMINI_API_KEY`，`/api/ai/agent` 返回 503；见 `server/ai/agent.test.ts` 的 skip 提示），按仓库规范不写 mock。

### 11.2 与任务链路相关的测试覆盖

| 文件 | 用例数 | 覆盖内容 | 缺口 |
| --- | --- | --- | --- |
| `src/utils/taskRuntime.test.ts`（393 行） | 18 | 长任务意图、标题、创建 payload、network/exec 门禁（纯函数）、影响评估阈值、状态机、开始/轮次日志/产物、完成/失败、取消语义、权限白名单、pending_plan round-trip/64KB、P0-1 纯函数验收（6 对象命中 / 3 对象不误拦） | 未测 App 接线：真实 `executeAgentLoop` 前门禁零写入、事后回滚、`handleApproveTask` 重放/清 pending_plan、无 pending_plan 分支、撤销批 |
| `src/features/task/scopeHandler.test.ts`（233 行） | 11 | 类型/对象作用域命令：新建、授权、取消、设状态、追加说明/日志；取消幂等语义 | 未覆盖 TaskDetailView 按钮与 App `onSetState` 派生缺口 |
| `src/features/task/taskUtils.test.ts`（125 行） | 6 | 状态/权限筛选计数、排序、fuzzy title、buildTaskCreatePayload | 视图列/搜索未组件测试 |
| `src/utils/agentOrchestrator.test.ts`（899 行） | 28 | 步数/轮数/超时/重复调用/失败继续、权限 scope 拦写工具、观察回传、fetch_page、answer 契约、`onPlanExecuted` 回调 | 未覆盖 `buildAppAgentPlanContext`（重放 ctx 缺 scope/撤销） |
| `packages/core/src/task-fields.test.ts`（114 行） | 7 | Task schema v1.2、状态/权限归一化、logs/artifacts 防御读取、日志时间戳、状态词解析 | — |
| `packages/core/src/agent-tools.test.ts`（283 行） | 11 | 工具注册表、C5 禁止、TOOLS_BY_PERMISSION、sanitize 参数、步数/轮数上限、create_task scope | — |
| `docs/qa/scripts/verify/D.ts` | — | 用 HTTP 仓储模拟长任务创建→running→日志/产物落库（非 App 浏览器链路） | 未验证浏览器内 `executeAgentLoop`/门禁 |
| `docs/qa/scripts/run-offline.ts` N-07 | — | 详情页命令「标记为 running」（任务状态命令） | 非审批/重放链路；`verify3200` 脚本只覆盖 P0-6/9/12 |

**结论**：纯函数与工具层覆盖较好（能证明白名单、预算、门禁判定、取消 patch 正确）；**但 App.tsx 里的 P0-1 关键接线（前置门禁零工具执行、事后回滚、批准重放、取消按钮、onSetState 派生）没有自动化端到端/组件级验证**，本次只能通过代码走查确认；建议 P0-6 抽出可测编排函数或补现有浏览器脚本。

---

## 12. 下一步建议（给协调者 / owner 的排序）

1. **先拍定位（owner）**：若保持「同步内联执行 + 任务审计/审批容器」，则按 A 走；若要「任务真正异步排队执行」，需先批 P2-1 并另立 ADR（不影响本文的视图方案，但影响是否值得现在补执行器）。
2. **P0 可信度修复（约 2–4 人天）**：先修 P0-1~P0-6（无 pending_plan 批准卡死、状态/onSetState 落账、重放权限/范围/撤销、失败可见、估算字段类型、接线测试与文档校正）。这一步不碰 schema/后端，收益最大。
3. **结果/审计视图升级（约 1.5–2.5 人天）**：按 §10.1/§10.2 做列表「结果」列 + 详情结果区/错误展示/产物跳转/授权与计划摘要；保持 `ObjectTable` / `DetailScaffold` / 布局铁律；不做实时可视化。
4. **P1 执行闭环（按 owner 定位决定）**：给 queued 任务补显式执行入口（P1-1）+ 重试/中断恢复（P1-2）+ 把 `pending_plan` 纳入 schema（P1-4）；若做多阶段工作流再谈 P1-5。
5. **不建议现在做的**：实时进度/日志流/运行中中断、任务专属看板进度条、独立观测系统；这些与 owner 既有否决冲突或收益低。

---

## 附：关键 file:line 证据索引（便于复核）

- 创建：`src/utils/taskRuntime.ts:51-76,161-188,291-323`；`src/App.tsx:3148-3157,3225-3295,3447-3484,1881-1886,2326-2375,4286-4334`；`src/features/task/scopeHandler.ts:156-171`；`src/features/task/taskUtils.ts:157-173`；`src/components/shared/objectCommands.ts:205-206`；`server/ai/prompt.ts:44`；`packages/spec/schemas/task.v1.json:5-119`。
- 执行/恢复：`src/App.tsx:3298,4415-4428,4557-4599`；`src/utils/agentOrchestrator.ts:1087-1335`；`server/ai/agent.ts:148-310`；`docs/object-api-contract.md:303-304`；`packages/core/src/agent-tools.ts:30-40`。
- 工具/权限：`packages/core/src/agent-tools.ts:54-64,80-239,255-265,481-485,516-563`；`src/utils/agentOrchestrator.ts:108-180,547-568`；`src/App.tsx:3123-3143,3231,3333`；`src/utils/taskRuntime.ts:161-188,194-288`。
- 门禁/审批/取消：`src/utils/taskRuntime.ts:41,88-148,329-340,379-403,526-548`；`src/App.tsx:3216-3295,3328-3403,4402-4514`；`src/components/task/TaskDetailView.tsx:234-291,383-453`；`src/features/task/scopeHandler.ts:44-128`；`src/utils/undoBatch.ts:199-254`。
- 预算/失败/日志/产物：`src/utils/taskRuntime.ts:428-519`；`src/utils/agentOrchestrator.ts:884-964,1087-1305`；`src/App.tsx:3466-3484,4441-4489`。
- 视图：`src/features/task/TaskView.tsx:76-183,244-372`；`src/components/task/TaskDetailView.tsx:151-178,313-590`；`src/components/task/TaskBoard.tsx:15-71`；`src/components/task/TaskBoardCard.tsx:20-86`；`src/components/shared/ObjectTable.tsx:212-219`；`docs/object-ui-contract.md:142-188,396,484-499`。
- 过期文档：`docs/adr/007-assistant-agent.md:73,92,610,617-625`；`docs/frontend/backend-frontend-parity.md:49-53,121-134`；`docs/frontend/implementation-plan.md:36`；`docs/api-contract.md:26`；`docs/schema-inventory.md:23,66,106-113`；`docs/object-api-contract.md:295,303-304`。
