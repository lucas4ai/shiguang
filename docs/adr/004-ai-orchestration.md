# ADR-004：用户操作面收敛与 AI 全过程接管可靠性契约

- 状态：Accepted（第一阶段架构基线；本轮只定契约，不动 UI / server）
- 代码依据：`src/App.tsx`、`src/features/CaptureComposer.tsx`、`src/components/shared/ScopeComposer.tsx`、`src/components/shared/scopeActions.ts`、`packages/core/src/*`、`server/ai/prompt.ts`、`server.ts`
- 关联：`docs/adr/001-architecture.md`、`docs/adr/002-data-contract.md`、`docs/object-ui-contract.md`

## 1. 核心原则与用户操作面

用户只面向**具体对象的核心内容**，分类拆分、时间/状态规划、关联、索引、去重合并、生命周期时间戳等全部由 AI 助手自动完成。用户操作面收敛为两个入口：

1. **范围化输入**：首页 `CaptureComposer`（`scope: { kind: 'home' }`，可配 `ScopeSelector`）与类型页/详情页 `ScopeComposer`（`{ kind: 'type' | 'object', specUrn, objectId }`）。输入即原件，不做表单化分类选择。
2. **对象核心内容直接编辑**：`ObjectWorkspace` / `NotePropertiesEditor` / 详情视图中的标题、正文、状态等核心字段，通过 `applyHumanFieldPatch`（`src/App.tsx`）以 `actor_kind: 'human'` 写入；`applySyncOp` 立即写 `field_locks[path] = { locked_by: 'human', hlc, updated_at }`，后续 AI 写入遇到非空锁字段返回 `blocked_by_human_lock`，不再覆盖。

其余动作（AI 分流、路由决策、标签/时间/提醒规划、血缘、索引、墓碑）不暴露多余表单；设置页仅保留 AI 引擎与同步配置。

## 2. 接管链路（逐阶段对应代码）

| 阶段 | 代码位置 | 契约 |
| --- | --- | --- |
| 原件先行落库 | `src/App.tsx` `handleScopeSubmit` → `repository.putRawEntry` | 用户原话完整保存为 `RawEntry`（`raw_id`、`modality`、`blob_ids`、`captured_at`、`hlc`） |
| 幂等键与运行记录 | `packages/core/src/ai-adapter.ts:buildIdempotencyKey`；`putProcessingRun` | `${raw_id}::${prompt_version}::${targetSpec}::${modelTag}`，`ProcessingRun` 记 `status: running → succeeded/failed` 与 `outputs` |
| AI 分流 | `POST /api/ai/triage`；`server/ai/triage.ts`；`server/ai/prompt.ts` | `TRIAGE_SYSTEM_INSTRUCTION` 强制主动规划（≤12 字标题、ISO 8601 时间、状态/优先级/提醒、同主题不拆碎），输出 `{"items":[...]} `；顶层可选 `answer`（对象作用域问答） |
| 输出契约校验 | `validateObjectPayload`（`spec-registry.ts`） | 只校 `required`，缺字段由 `normalizeItem` 按 spec 兜底（`status:'open'`、`body_md`/`body`/`goal` 回退原文、`media_kind:'photo'`）；未知字段透传 |
| 作用域硬约束 | `buildScopeHint` / `buildObjectContextBlock` / `resolveAllowedSpecUrns` / `filterTriageItemsByScope` / `targetObjectId` | `scopeHint` 仅追加请求文本，不污染原件；object 作用域额外注入【当前对象完整信息】（spec_urn + title + tags + payload 全字段 JSON，见 §2.1）；`allowedSpecUrns` 客户端过滤；`targetObjectId` 只合并不新建 |
| 路由决策 | `routeCapture`（`capture-router.ts`）+ `CaptureRoutePrompt` | `append`（≥0.36）→ `buildCaptureUpdateOps`；`confirm`（≥0.2）→ 用户确认；`new` → 新建对象 |
| 一致性写入 | `SyncOp + tickHLC + applySyncOp + appendOp + putObject`（`src/App.tsx`、`sync-merge.ts`） | 字段级 op 写 `field_locks` / `version_hlc` / `revision`；`set` 替换、`add`/显式 `append` 去重并集；`putRelation(derived_from)` 记录血缘 |
| 索引更新 | `IndexedDBRepository.putObject` → `buildSearchDoc` → `upsertDoc` | 按 spec `search_index` 投影，`history_text` 仅存被替换的用户原文；`refreshState` 收敛 UI |
| 结果反馈 | `formatTriageOutputsNotice`（`scopeActions.ts`）+ `showNotice` + `scopeAnswer` 回答卡 | 「已完成 AI 处理：新建 X 条（明细），更新 X 条（明细）。」；object 作用域返回 `answer` 时，在底部输入框上方展示可关闭的 AI 回答卡（含对象标题；同次有 items 则附字段变更摘要） |

### 2.1 object 作用域上下文注入与 `answer` 输出契约（owner 截图 bug 修复）

**问题**：object 作用域（详情页底部输入框）只注入了「作用域锁定 + spec_urn + 标题」，AI 看不到目标对象的真实字段，于是把提问当成缺字段的新对象处理，回答「未提供具体金额与扣款日，需补充后设置 next_due_at」。

**修复三层**：

1. **注入完整对象上下文**（`src/components/shared/scopeActions.ts` `buildObjectContextBlock`，由 `buildScopeHint` 在 `scope.kind === 'object'` 时拼接）：请求文本追加【当前对象完整信息】块，含 `spec_urn`、`title`、`tags`、`payload` 全字段 JSON（`JSON.stringify(payload, null, 2)`，含 `status`/`amount`/`next_due_at`/`notes` 等）；同时附问答提示（提问用 `answer`、纯问答 `items` 为空、二者可兼有）。该块只拼在发往 `/api/ai/triage` 的 `text` 上，`RawEntry.content_text` 仍是用户原话（`src/App.tsx` `runAITriageForRaw` 的 `options.scopeHint` 分支）。无 target 时只发锁定提示；非 object 作用域不注入对象上下文。
2. **输出契约**（`server/ai/prompt.ts` + `server/ai/triage.ts` + `server/ai/app.ts`）：响应 schema 顶层新增可选 `answer: string`（不在 `required`）；`extractJsonObject` 返回类型改为 `{ items?: unknown[]; answer?: string }`；`parseTriageAnswer` 去空白/空串/非字符串 → `undefined`；`TriageRunResult.answer` 与 `/api/ai/triage` 响应仅在非空时带 `answer`。`TRIAGE_SYSTEM_INSTRUCTION` 新增【针对某个具体对象的输入（object 作用域，次高优先级）】段：先读【当前对象完整信息】，提问 → 用 `answer` 回答并引用真实字段值，修改 → `items` 只含需变更字段（部分更新），兼有则同时返回；**禁止在字段已在上下文中且非空时声称「未提供某信息」**，仅缺失/为 null 才可说明。
3. **前端展示**（`src/App.tsx`）：`runAITriageForRaw` 读取响应 `answer`，在 `targetObjectId` 分支末尾设置 `scopeAnswer`（含 `objectId`/`objectTitle`/`answer`/可选 `changedSummary`）；`renderScopeAnswerCard` 在 object 详情页与类型详情页底部 `ScopeComposer` 上方渲染可关闭的回答卡（带 `Sparkles` 标题与关闭按钮），仅在 `scopeAnswer.objectId` 与当前对象一致时显示；新的 `handleScopeSubmit` 开始时清空上一次回答（不跨对象串台）。**纯问答（`items` 为空且 `answer` 非空）不建对象、不写任何字段**，仅落一条 `ProcessingRun(succeeded)` 与 `derived_from` 关系，并提示「AI 已针对当前对象作答（只读回答，未修改对象）」；带 `items` 的问答仍走 `mergeObjectScopedPayload` 部分合并（只写变更字段）并在回答卡底部附变更摘要。

**真实验证（2026-12-24，`llm-api.fuxinsoft.cn · glm-5.x-fx`，`POST /api/ai/triage`）**：账单「OpenAI会员续费」（amount 145 / currency CNY / billing_cycle monthly / next_due_at 2027-01-20 / status unpaid / auto_renew true / notes 团队版）：
- 提问「这个账单什么时候扣款？金额多少？」→ `answer`「下次扣款日是 2027-01-20，金额 145.00 CNY…」、`items: []`；
- 提问缺失字段「发票号是多少？」→ `answer` 正确说明现有信息无此字段；
- 修改「改成每月 20 号扣款」→ `items` 只含 `billing_cycle`/`next_due_at`，无 `answer`；
- 混合「现在金额多少？顺便把状态改成已付」→ `answer` 引用 145.00 CNY + `items` 只含 `status: paid`。

## 3. 可靠性契约（失败行为与兜底）

| 契约 | 失败时会怎样 | 怎么兜住 |
| --- | --- | --- |
| 原件不丢 | AI 超时/未配置/HTTP 5xx → `sendAIError` 返回 `{ error }`，`runAITriageForRaw` 抛错 | `RawEntry` 与 `ProcessingRun(failed)` 已在调用前落库；提示「原文已保存，可在历史重新解析」，不产生半成品对象 |
| 幂等不重复 | 同一原件重复触发/重解析 | `buildIdempotencyKey` 绑定 raw+prompt+model；`routeCapture` + `buildCaptureUpdateOps` 优先合并到已有对象，不盲目新建；`sync_ops` 以 `op_id` 去重 |
| 不越作用域 | AI 输出含范围外 `spec_urn` 或详情页越界建议 | `filterTriageItemsByScope` 硬过滤；`targetObjectId` 分支只走 `mergeObjectScopedPayload` + `applySyncOp` 合并进目标对象，绝不新建/跳转；越界时提示「原文已保存为原件」 |
| 不覆盖人工锁 | AI 尝试改写人工编辑或删除数组元素 | `field_locks` 优先，`blocked_by_human_lock` 跳过；must-fix #3 后 spec 默认 `append` 仅作用于 `add`，人工 `set` 全量替换，删除不再被旧数组回退（`sync-merge.ts`） |
| 结果可解释 | 用户看不出 AI 改了什么 | `ProcessingRun.outputs` + `formatTriageOutputsNotice` 明细 + `SyncOp` 字段级变更 + `raw_id → run_id → object_id` 血缘（`raw_entry_ids` / `processing_runs` / `relations`） |
| 失败可恢复 | 错误提示笼统或重试产生脏对象 | `AIProviderError` 保留 `status`/`provider` 映射到 4xx/502；`HistoryView` 与 `ObjectWorkspace` 提供「重新解析原始输入」（`handleReparseRaw` / `handleReparseObject`），只重放原件并尊重人工锁 |

## 4. 可验证性（CI 目标）

- 现有单元测试：`src/components/shared/scopeActions.test.ts`（作用域提示、object 上下文注入、过滤、命令解析、通知格式）与 `packages/core/src/{capture-router,capture-merge,core}.test.ts` 覆盖决策、合并与锁语义；`server/ai/triage.test.ts` 覆盖 `answer` 解析与 schema；`pnpm check` 必须全绿。
- **已落地（去 mock 化）**：`server/ai/pipeline.test.ts` 以**真实 AI 端点 + fixture 输入数据**跑通「原件 `RawEntry` → `/api/ai/triage` → items 校验 → 作用域过滤 → `routeCapture` → `applySyncOp` → `buildSearchDoc`」全链路；真实 AI 端点不可用时 `test.skip` 并输出原因，绝不伪造 AI 响应。失败注入用例（超时、5xx、越界 spec、人工锁冲突）使用本地故障服务（5xx/挂起）与纯 core 逻辑，不 mock AI 响应内容；`server/ai/app.test.ts` 为本地真实 Express 契约测试（保持）。
