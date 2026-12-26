# ADR-004：用户操作面收敛与 AI 全过程接管可靠性契约

- 状态：Accepted（第一阶段架构基线；本轮只定契约，不动 UI / server）
- 代码依据：`src/App.tsx`、`src/features/CaptureComposer.tsx`、`src/components/shared/ScopeComposer.tsx`、`src/components/shared/scopeActions.ts`、`packages/core/src/*`、`server/ai/prompt.ts`、`server.ts`
- 关联：`docs/adr/001-architecture.md`、`docs/adr/002-data-contract.md`、`docs/object-ui-contract.md`

## 1. 核心原则与用户操作面

用户只面向**具体对象的核心内容**，分类拆分、时间/状态规划、关联、索引、去重合并、生命周期时间戳等全部由 AI 助手自动完成。用户操作面收敛为两个入口：

1. **范围化输入**：首页 `CaptureComposer`（`scope: { kind: 'home' }`，可配 `ScopeSelector`）与类型页/详情页 `ScopeComposer`（`{ kind: 'type' | 'object', specUrn, objectId }`）。输入即原件，不做表单化分类选择。
2. **对象核心内容直接编辑**：`ObjectWorkspace` / `NotePropertiesEditor` / 详情视图中的标题、正文、状态等核心字段，通过 `applyHumanFieldPatch`（`src/App.tsx`）以 `actor_kind: 'human'` 写入；`applySyncOp` 立即写 `field_locks[path] = { locked_by: 'human', hlc, updated_at }`，后续 AI 写入遇到非空锁字段返回 `blocked_by_human_lock`，不再覆盖。

其余动作（AI 分流、路由决策、标签/时间/提醒规划、血缘、索引、墓碑）不暴露多余表单；设置页仅保留 AI 引擎与同步配置。

**human 锁语义澄清（C3）**：`field_locks[...].locked_by='human'` 仅代表「用户直接编辑了该字段」（`applyHumanFieldPatch` / `applyHumanFieldPatchBatch` 的 UI 路径，以及 `handleSoftDelete` 的 UI 删除路径）。跨对象合并（`mergeObjects`）的目标字段并集、标签/raw 血缘并集与源对象墓碑是**系统派生写**，一律使用 `actor_kind:'system'`：不新增 human 锁，目标既有 human 锁原样保留且锁定字段不被合并覆盖（否则合并后 AI 对存活对象的字段会被误判为人工锁定而永久 `blocked_by_human_lock`）。

## 2. 接管链路（逐阶段对应代码）

| 阶段 | 代码位置 | 契约 |
| --- | --- | --- |
| 原件先行落库 | `src/App.tsx` `handleScopeSubmit` → `repository.putRawEntry` | 用户原话完整保存为 `RawEntry`（`raw_id`、`modality`、`blob_ids`、`captured_at`、`hlc`） |
| 幂等键与运行记录 | `packages/core/src/ai-adapter.ts:buildIdempotencyKey`；`putProcessingRun` | `${raw_id}::${prompt_version}::${targetSpec}::${modelTag}`，`ProcessingRun` 记 `status: running → succeeded/failed` 与 `outputs` |
| AI 分流 | `POST /api/ai/triage`；`server/ai/triage.ts`；`server/ai/prompt.ts` | `TRIAGE_SYSTEM_INSTRUCTION` 强制主动规划（≤12 字标题、ISO 8601 时间、状态/优先级/提醒、同主题不拆碎），输出 `{"items":[...]} `；顶层可选 `answer`（对象作用域问答） |
| 输出契约校验 | `validateObjectPayload`（`spec-registry.ts`）+ `applySpecCreationDefaults`（`src/utils/objectDefaults.ts`） | 只校 `required`；新建 / 转置出新对象时 prompt 要求按 spec schema 全字段输出（可空字段显式 `null`、数组给 `[]`），再由 `applySpecCreationDefaults` 补齐内置 spec 缺失字段；`normalizeItem` 保留既有兜底（`status:'open'`、note/idea `content` 回退原文、task `content`/`status` 回退、`media_kind:'photo'`）；未知字段透传 |
| 作用域硬约束 | `buildScopeHint` / `buildObjectContextBlock` / `resolveAllowedSpecUrns` / `filterTriageItemsByScope` / `targetObjectId` | `scopeHint` 仅追加请求文本，不污染原件；object 作用域额外注入【当前对象完整信息】（spec_urn + title + tags + payload 全字段 JSON，见 §2.1）；`allowedSpecUrns` 客户端过滤；`targetObjectId` 只合并不新建 |
| 路由决策 | `routeCapture`（`capture-router.ts`）+ `CaptureRoutePrompt` | `append`（≥0.36）→ `buildCaptureUpdateOps`；`confirm`（≥0.2）→ 用户确认；`new` → 新建对象 |
| 一致性写入 | `SyncOp + tickHLC + applySyncOp + appendOp + putObject`（`src/App.tsx`、`sync-merge.ts`） | 字段级 op 写 `field_locks` / `version_hlc` / `revision`；`set` 替换、`add`/显式 `append` 去重并集；`putRelation(derived_from)` 记录血缘 |
| 索引更新 | `IndexedDBRepository.putObject` → `buildSearchDoc` → `upsertDoc` | 按 spec `search_index` 投影，`history_text` 仅存被替换的用户原文；`refreshState` 收敛 UI |
| 结果反馈 | `formatTriageOutputsNotice`（`scopeActions.ts`）+ `showNotice` + `scopeAnswer` 回答卡 | 「已完成 AI 处理：新建 X 条（明细），更新 X 条（明细）。」；object 作用域返回 `answer` 时，在底部输入框上方展示可关闭的 AI 回答卡（含对象标题；同次有 items 则附字段变更摘要） |

### 2.1 object 作用域上下文注入与 `answer` 输出契约（owner 截图 bug 修复）

**问题**：object 作用域（详情页底部输入框）只注入了「作用域锁定 + spec_urn + 标题」，AI 看不到目标对象的真实字段，于是把提问当成缺字段的新对象处理，回答「未提供具体金额与扣款日，需补充后设置 due_at」。

**修复三层**：

1. **注入完整对象上下文**（`src/components/shared/scopeActions.ts` `buildObjectContextBlock`，由 `buildScopeHint` 在 `scope.kind === 'object'` 时拼接）：请求文本追加【当前对象完整信息】块，含 `spec_urn`、`title`、`tags`、`payload` 全字段 JSON（`JSON.stringify(payload, null, 2)`，含 `status`/`amount`/`due_at`/`notes` 等）；同时附问答提示（提问用 `answer`、纯问答 `items` 为空、二者可兼有）。该块只拼在发往 `/api/ai/triage` 的 `text` 上，`RawEntry.content_text` 仍是用户原话（`src/App.tsx` `runAITriageForRaw` 的 `options.scopeHint` 分支）。无 target 时只发锁定提示；非 object 作用域不注入对象上下文。
2. **输出契约**（`server/ai/prompt.ts` + `server/ai/triage.ts` + `server/ai/app.ts`）：响应 schema 顶层新增可选 `answer: string`（不在 `required`）；`extractJsonObject` 返回类型改为 `{ items?: unknown[]; answer?: string }`；`parseTriageAnswer` 去空白/空串/非字符串 → `undefined`；`TriageRunResult.answer` 与 `/api/ai/triage` 响应仅在非空时带 `answer`。`TRIAGE_SYSTEM_INSTRUCTION` 新增【针对某个具体对象的输入（object 作用域，次高优先级）】段：先读【当前对象完整信息】，提问 → 用 `answer` 回答并引用真实字段值，修改 → `items` 只含需变更字段（部分更新），兼有则同时返回；**禁止在字段已在上下文中且非空时声称「未提供某信息」**，仅缺失/为 null 才可说明。
3. **前端展示**（`src/App.tsx`）：`runAITriageForRaw` 读取响应 `answer`，在 `targetObjectId` 分支末尾设置 `scopeAnswer`（含 `objectId`/`objectTitle`/`answer`/可选 `changedSummary`）；`renderScopeAnswerCard` 在 object 详情页与类型详情页底部 `ScopeComposer` 上方渲染可关闭的回答卡（带 `Sparkles` 标题与关闭按钮），仅在 `scopeAnswer.objectId` 与当前对象一致时显示；新的 `handleScopeSubmit` 开始时清空上一次回答（不跨对象串台）。**纯问答（`items` 为空且 `answer` 非空）不建对象、不写任何字段**，仅落一条 `ProcessingRun(succeeded)` 与 `derived_from` 关系，并提示「AI 已针对当前对象作答（只读回答，未修改对象）」；带 `items` 的问答仍走 `mergeObjectScopedPayload` 部分合并（只写变更字段）并在回答卡底部附变更摘要。

**真实验证（2026-12-24，`llm-api.fuxinsoft.cn · glm-5.x-fx`，`POST /api/ai/triage`）**：账单「OpenAI会员续费」（amount 145 / currency CNY / billing_cycle monthly / due_at 2027-01-20 / status unpaid / auto_renew true / notes 团队版）：
- 提问「这个账单什么时候扣款？金额多少？」→ `answer`「下次扣款日是 2027-01-20，金额 145.00 CNY…」、`items: []`；
- 提问缺失字段「发票号是多少？」→ `answer` 正确说明现有信息无此字段；
- 修改「改成每月 20 号扣款」→ `items` 只含 `billing_cycle`/`due_at`，无 `answer`；
- 混合「现在金额多少？顺便把状态改成已付」→ `answer` 引用 145.00 CNY + `items` 只含 `status: paid`。

### 2.1.1 object 作用域 = 默认目标、允许跨对象（owner 需求）

**问题**：用户在某个对象详情页输入的内容可能与其他对象有关（「顺便把『张三』的生日提醒一下」「给『张三』加电话」「明天和张三开会」），旧契约把 object 作用域硬锁在 `[target.spec_urn]`，`filterTriageItemsByScope` 丢掉其他 spec 的输出，AI 无法跳出当前对象交互。

**契约（默认目标 ≠ 硬锁定；跨对象 ≠ 乱改）**：

1. **提示词**（`buildScopeHintCore` object 分支）：【默认目标对象】默认优先处理当前这一条 `{label}` 对象「`title`」（追加/修改、部分更新、不改 title）；但用户明确提到其他对象或跨对象关系时（提到别的对象名称、给别的对象加字段、关联笔记/联系人/日程、新建另一类对象、合并/删除/转类型等），**可以跨对象处理**：输出对应的 items（含其他 `spec_urn`，或 `object_id` 命中【候选对象】里已有对象）与 relations；只更新/新建用户确实提到的对象，不得无依据改动其他对象，也不得重复创建已有对象（优先命中候选里的同义对象）。问答 answer 规则与 C5 跨对象 merge/delete/convert 规范句式保持不变。
2. **允许范围**：object 作用域的 `resolveAllowedSpecUrns` = 全部已注册 spec（不再 `[target.spec_urn]`）；`targetObjectId` 仍指向默认目标对象。
3. **候选注入**：object 作用域也注入【候选对象】块（`buildCandidateBlock` 候选池 = 全部 live 对象，默认目标行标 `（默认目标）`），AI 可引用其他对象真实 `object_id`；同时仍注入【当前对象完整信息】全字段。
4. **写入路由**（`runAITriageForRaw` 统一 items 循环）：
   - 同 spec 且无独立 `object_id` → 合并/局部更新默认目标对象（原 `applyAIPartialUpdate` 路径，默认行为不变）；
   - 带 `object_id`（白名单：本次候选 ∪ target）→ 更新该对象（复用 `applyAIPartialUpdate`，spec 不符/已删/越界则丢弃 object_id 走新建 + corrections）；
   - 其他 spec（或同 spec 明确新建）→ 走正常新建路径（`normalizeItem` 全字段 + `applySpecCreationDefaults` + `routeCapture`）；`affectedIds` / `outputs` 覆盖所有 touched 对象；未提及的默认目标不写（仅纯问答/无其他输出时保留 raw 血缘）。
5. **Agent 路径**：`detectAgentIntent` 触发与 `runAIAgentForRaw` 同样允许 object 作用域（复合/多步线索时），allowedSpecUrns 放开，candidateIds 含默认目标，`target_object_id` 传入默认目标。
6. **约束**：AI 只能改/建用户明确提到的对象；人工锁与 30s 整批撤销不变。真实端点验收（`server/ai/pipeline.test.ts`）：bill 上下文 + 联系人候选下输入「顺便把『张三』的生日提醒一下」/「给『张三』加电话 138…」→ items 含 contact 且 bill 不被乱改；「跟『张三』明天下午3点开会」→ event + attendee。

### 2.2 新建 / 转换对象全字段赋值（含显式 null）

**问题**（owner 反馈）：新建对象时 AI 只填「关键信息」。实测 `text="OpenAI"` 的 todo payload 只有 title/status/priority/started_at/due_at/notes，`reminder_at`/`completed_at`/`cancelled_at`/`subtasks`/`recurrence`/`location` 被直接省略，详情页出现大片空字段；同时还凭空造了无依据的 `due_at`。

**契约（与 object 作用域「部分更新」互不冲突，按场景适用）**：

1. **新建 / 跨类型转置出新对象 → 全字段**：`TRIAGE_SYSTEM_INSTRUCTION` 硬规则 9 要求 payload 覆盖目标 spec `payload_schema.properties` 全部字段——required 给非空合理值；optional 能推断就推断、有默认值用默认值（bill.currency=CNY、bill.billing_cycle=one_time、bill.status=unpaid、todo.status=open、todo.priority=normal、note.status=draft、note.render_mode=markdown）；输入完全没提到且语义不适用的可空字段**显式给 `null`**，数组给 `[]`，**不得省略字段**；不新增 schema 外字段、不写客户端维护的派生字段（note 的 word_count / reading_minutes / last_edited_at / pinned_at）。**时间类字段无依据不得编造**（用户没说就不给 due_at / reminder_at 的具体时刻，只填得出来的；`started_at` 例外，按硬规则 2 默认当前时间）。
2. **object 作用域修改已有对象 → 部分更新**：仍按 §2.1 只输出需变更字段，不被全字段规则影响。
3. **客户端兜底**：新建路径（`src/App.tsx` 两处 `newObj`）在 `normalizeItem` 之后调用 `applySpecCreationDefaults(spec_urn, payload)`，对九个内置 spec 补齐缺失字段（可空 → `null`、数组 → `[]`、文本 → `''`、枚举 → schema 默认值；bill amount 仍按分取整）。已给出的值（含显式 `null`）一律保留，未知 / 自定义 spec 原样透传。
4. **server 侧语义**：`sanitizeTodoPayload` 的 full（新建）分支不再 `delete` 可空时间字段的显式 `null`（仅非法时间串仍清理），`started_at` 为 null 时仍补当前时间；partial（object 作用域）分支行为不变。

**真实验证（2026-12-25，`llm-api.fuxinsoft.cn · glm-5.x-fx`，`runAITriage` 直连）**：
- `text="OpenAI"` → 规划为 note，payload 覆盖 note 全部非派生字段（summary / content / key_points / category / status / aliases / media_refs / cover_ref / render_mode 均在，无省略）；
- `text="新建账单 OpenAI会员续费 145 每月20号扣款"` → bill 11 个字段齐全（currency=CNY / billing_cycle=monthly / due_at=2027-01-20 / status=unpaid / category=订阅 / account="" / auto_renew=true / reminder_at=2027-01-20T09:00:00+08:00 / notes 均在）；
- `text="提醒我明天下午3点给客户回电话"` → todo 12 个字段齐全（completed_at / cancelled_at / recurrence / location = null，subtasks = []），且不再虚构 15:30 的 due_at；
- `text="把这条转成待办"` → `items: []` + 规范命令句式 `answer`（C5 契约不变）。

**proposal→resubmit（跨对象操作契约，C5）**：AI 不输出跨对象 actions（schema 无 merge/delete/convert 动作），也**不直接做 destructive 写**。`TRIAGE_SYSTEM_INSTRUCTION` 的【跨对象操作意图】段要求：遇到合并 / 删除 / 转类型意图时，禁止编造 `items` 或回答「已完成」，必须返回空 `items` 并在顶层 `answer` 给出规范确定性命令句式（「把「A」合并到「B」」「删除「A」」「把这条转成待办」）。客户端将非空 `answer` 以提示展示（object 作用域为回答卡，其他作用域为 notice），用户重新提交该句式即命中确定性命令层（`parseMergeCommand` / `parseDeleteObjectCommand` / `parseConvertCommand` → `objectCommands.ts`）执行。审计仍依赖源 tombstone（`delete_reason`）与 SyncOps，不新增 ActivityLog.kind。

## 3. 意图规则库（Intent Rule Library，owner 要求：预置规则协助意图分析）

**问题**：相似说法（「会员到期提醒」/「提醒我明天续费」/「每月扣款 25 元」）在 AI 分流时容易被错误归类（账单被拆成待办、金额没落到 `billing_cycle`）。确定性命令（`parseLocalObjectCommand` / scope handlers）覆盖不了这种语义层歧义，需要一层可预置、可编辑、可关闭的提示规则。

### 3.1 数据模型与预置（`src/utils/intentRules.ts`）

- `IntentRule { id, name, enabled, trigger: { keywords: string[]; scope?: 'any'|'home'|'type'|'object'|'search'; spec_urn?: string }, instruction: string, builtin: boolean }` —— 关键词触发 + 作用域 + 首选对象类型 + 一句处理指令。
- `DEFAULT_INTENT_RULES`（**10 条**内置，`builtin: true`，全部 `enabled: true`、`scope: 'any'`；原 8 条经 ADR-006 §2.7 增补 2 条复合规则后为 10 条，详见 `src/utils/intentRules.ts` 的 10 个 `builtin_*` id）：

| id | 名称 | 关键词 | spec_urn | 指令要点 |
| --- | --- | --- | --- | --- |
| `builtin_bill_due_reminder` | 账单到期提醒 | 到期、续费、扣款、会员、订阅、自动续 | `bill` | 按账单处理（不拆成待办）：`due_at`、`amount/currency`、`billing_cycle`，`reminder_at` 到达到当天 09:00 本地或提前 N 天 |
| `builtin_remind_me` | 提醒我 | 提醒我、提示我、叫醒、别忘了提醒 | `todo` | 按待办处理，title ≤12 字，写 `due_at` + `reminder_at`（ISO 8601） |
| `builtin_amount_bookkeeping` | 金额 / 记账 | 元、¥、块钱、每月、扣款、会员、订阅 | `bill` | 抽 `amount` + `currency`（默认 CNY）+ `billing_cycle`，有日期写 `due_at` |
| `builtin_url_clip` | 网址 / 链接 | http://、https://、www.、链接、网址 | `clip` | 按剪藏处理：`source_url` 保留原链，title ≤12 字，`summary` |
| `builtin_idea` | 灵感 / 想法 | 灵感、想法、点子、突然想到 | `idea` | 按灵感处理：title 概括、`body` 留原话、可补 tags |
| `builtin_media_capture` | 截图 / 照片 | 截图、照片、拍照、截屏、录屏 | `media` | 按视觉处理：`media_kind`、`caption`、保留 `blob_ids` |
| `builtin_note_article` | 文章 / 笔记 | 文章、笔记、总结、整理一下、读书 | `note` | 按笔记处理：title ≤12 字、`content`、`status: draft` |
| `builtin_task_execute` | 执行 / 任务 | 帮我执行、AI任务、ai 任务、跑一下、自动化 | `task` | 按任务处理：title 目标、`content` 可验证、`status: queued` |

- 纯函数 API：`matchIntentRules(text, rules, scope)` → `IntentRuleMatch[]`（大小写不敏感子串匹配，跳过 `enabled === false` / 作用域不匹配 / 重复 id，同一规则多关键词命中只计一次）；`matchRuleKeywords`；`ruleAppliesToScope`；`buildIntentRulesBlock(matched)` → 以「【意图规则库命中】…」开头、每条规则一行的文本块（无命中返回 ''）；`buildIntentRulesHint(text, rules, scope)` 一步到位；`resolveIntentRules(stored)`（读取时兜底 + 清洗，无效/空列表回落 `DEFAULT_INTENT_RULES` 副本）；`restoreDefaultIntentRules(current)`（还原内置规则、保留自定义）；`parseKeywordsInput` / `formatKeywordsInput`（「、」或逗号分隔）。
- 单测：`src/utils/intentRules.test.ts`（命中/未命中/禁用/作用域/内置不重复/兜底清洗/恢复预置/关键词往返）。

### 3.2 持久化

- 规则存 IndexedDB meta：`repository.getMeta<IntentRule[]>('intent_rules')` / `setMeta('intent_rules', rules)`（常量 `INTENT_RULES_META_KEY`）；首次无记录时 `App.tsx` 写入 `cloneDefaultIntentRules()`，之后刷新保留用户编辑。
- `App.tsx`：`intentRules` 状态（初始化即预置副本，避免首帧空列表）；boot 阶段随 `ai_settings` / `sync_settings` 一起读取；`handleSaveIntentRules` 同时更新状态与 meta。

### 3.3 注入链路（与 ADR-004 分层一致）

- **不污染原件**：`RawEntry.content_text` 始终是用户原话；规则块只拼在发往 `/api/ai/triage` 的 `text` 上（`runAITriageForRaw` 的 `options.scopeHint` 分支：`${raw.content_text}\n\n${scopeHint}`）。
- `handleScopeSubmit` 里规则块的拼接顺序：`buildScopeHint(scope, extras.selectedSpecUrns, ctx.target)` → 追加 `buildIntentRulesHint(text, intentRules, scope.kind)`（`scope.kind` 直接作为 `IntentRuleScope`：`home` / `type` / `object` / `search`）。`buildScopeHint` 签名未变，既有单测不受影响。
- 优先级：**作用域锁定 > 意图规则库 > AI 自主**。规则块文案显式写明「与作用域锁定冲突时以作用域锁定为准」；`filterTriageItemsByScope` / `targetObjectId` 的硬约束不变。
- 规则只影响提示，不直接写库；命中多条一并注入（如「会员每月扣款 25 元，记得提醒我续费」同时命中「提醒我」+「金额 / 记账」）。确定性命令（`parseLocalObjectCommand` / scope handlers）仍先于 AI 执行，命中即不走 triage。

### 3.4 设置页 UI（`src/features/custom/IntentRulePanel.tsx`）

- `SettingsView` 在「AI 理解引擎路由（BYO-AI）」之后插入 `IntentRulePanel`（props：`intentRules` / `onSaveIntentRules`）。
- 每条规则一行卡片（`[data-intent-rule]` / `[data-intent-rule-enabled]`）：启停 checkbox（`[data-intent-rule-toggle]`）、名称输入、预置/自定义徽标、删除按钮（`[data-intent-rule-delete]`）、关键词输入（「、」或逗号分隔）、首选对象类型下拉（`listSpecs()` 标题 + 视觉留空选项）、生效作用域下拉、处理指令文本域。
- 顶部操作：「新增规则」（`[data-intent-rules-add]`，新增 `custom_rule_<id>`）/「恢复预置规则」；计数行显示「共 N 条 · 已启用 M 条 · 修改即保存到本地 IndexedDB」。改动即存（每次编辑调 `onSave`）。

### 3.5 真实验证（2026-12-24，3000 dev）

- 设置页：10 条预置规则渲染齐全；取消勾选「账单到期提醒」→ 状态持久化（重载后仍为 `enabled: false`）；新增自定义规则「报销发票」（关键词「报销、发票」，指令「按账单处理，notes 写发票号。」）→ 重载后名称/关键词/指令保留；删除自定义规则、恢复预置规则后回到 10 条全启用。
- 提交「这个会员每月扣款 25 元，记得提醒我续费」：抓到的 `/api/ai/triage` 请求 `text` 为原话 + `【范围选择：全部】…` + `【意图规则库命中】…`（命中「提醒我」与「金额 / 记账」两条，含 `spec_urn` 与指令）；被禁用的「账单到期提醒」未注入；`raw_entries` 中原件文本仍为原话。

## 4. 可靠性契约（失败行为与兜底）

| 契约 | 失败时会怎样 | 怎么兜住 |
| --- | --- | --- |
| 原件不丢 | AI 超时/未配置/HTTP 5xx → `sendAIError` 返回 `{ error }`，`runAITriageForRaw` 抛错 | `RawEntry` 与 `ProcessingRun(failed)` 已在调用前落库；提示「原文已保存，可在历史重新解析」，不产生半成品对象 |
| 幂等不重复 | 同一原件重复触发/重解析 | `buildIdempotencyKey` 绑定 raw+prompt+model；`routeCapture` + `buildCaptureUpdateOps` 优先合并到已有对象，不盲目新建；`sync_ops` 以 `op_id` 去重 |
| 不越作用域 | AI 输出含范围外 `spec_urn` 或详情页越界建议 | `filterTriageItemsByScope` 硬过滤；`targetObjectId` 分支只走 `mergeObjectScopedPayload` + `applySyncOp` 合并进目标对象，绝不新建/跳转；越界时提示「原文已保存为原件」 |
| 不覆盖人工锁 | AI 尝试改写人工编辑或删除数组元素 | `field_locks` 优先，`blocked_by_human_lock` 跳过；must-fix #3 后 spec 默认 `append` 仅作用于 `add`，人工 `set` 全量替换，删除不再被旧数组回退（`sync-merge.ts`） |
| 结果可解释 | 用户看不出 AI 改了什么 | `ProcessingRun.outputs` + `formatTriageOutputsNotice` 明细 + `SyncOp` 字段级变更 + `raw_id → run_id → object_id` 血缘（`raw_entry_ids` / `processing_runs` / `relations`） |
| 失败可恢复 | 错误提示笼统或重试产生脏对象 | `AIProviderError` 保留 `status`/`provider` 映射到 4xx/502；`HistoryView` 与 `ObjectWorkspace` 提供「重新解析原始输入」（`handleReparseRaw` / `handleReparseObject`），只重放原件并尊重人工锁 |

## 5. 可验证性（CI 目标）

- 现有单元测试：`src/utils/intentRules.test.ts`（意图规则库）、`src/components/shared/scopeActions.test.ts`（作用域提示、object 上下文注入、过滤、命令解析、通知格式）与 `packages/core/src/{capture-router,capture-merge,core}.test.ts` 覆盖决策、合并与锁语义；`server/ai/triage.test.ts` 覆盖 `answer` 解析与 schema；`pnpm check` 必须全绿。
- **已落地（去 mock 化）**：`server/ai/pipeline.test.ts` 以**真实 AI 端点 + fixture 输入数据**跑通「原件 `RawEntry` → `/api/ai/triage` → items 校验 → 作用域过滤 → `routeCapture` → `applySyncOp` → `buildSearchDoc`」全链路；真实 AI 端点不可用时 `test.skip` 并输出原因，绝不伪造 AI 响应。失败注入用例（超时、5xx、越界 spec、人工锁冲突）使用本地故障服务（5xx/挂起）与纯 core 逻辑，不 mock AI 响应内容；`server/ai/app.test.ts` 为本地真实 Express 契约测试（保持）。

## 6. 输入结果反馈契约（右下角 toast + 30s 拒绝撤销 + 提交后不跳转）

**问题**（owner 反馈）：提交输入后 AI 成功即自动 `navigateView` + `setSelectedObjectId`，用户被带离当前视图/滚动位置；提示是 header 下的整条 notice banner（capture 首页还看不到），且处理结果无法撤回。

**契约**：

1. **输入后不自动跳转**：`runAITriageForRaw` 成功分支不再 `navigateView` / `setSelectedObjectId`；`handleScopeSubmit` 及确定性命令（scope handlers / `parseLocalObjectCommand`）成功路径同样不跳转、不选中、不改滚动位置。仅用户显式操作（点击卡片、按钮、弹窗确认，或点击 toast 的「查看」）才跳转。
2. **统一右下角 Toast**：删除顶栏 notice banner 与 `notice` 状态；`showNotice(kind, text, options?)` 统一驱动 `src/components/shared/Toast.tsx` 的 `ToastHost`（`fixed right-6 bottom-6 z-[70] w-[360px]`，不占文档流、不影响 §4.4 布局铁律）。支持 `info` / `error` 配色、关闭按钮、淡入上移 140ms 轻量动画（reduced-motion 关闭）。所有视图（含 capture 首页）共用同一 host；同时到达的 toast 不吞并，最多叠 4 条（`toastState.ts` 纯函数 `appendToast/removeToast`，超限丢最旧）。
3. **「查看」与按动作分组的分行**（owner：「新增 `待办` … `联系人` … 一行一个；查看是对对象，而不是仅一个查看」+ 摘要模板改为「动作分组」）：
   - `ToastItem.lines?: ToastLine[]`（`{ action: 'created'|'updated'|'deleted', specLabel, text: '标题（关键字段摘要）', objectId? }`）。无 lines 的 toast 保持原 `text` 渲染；有 lines 时按「**新增：/更新：/删除：**」三组归类渲染（`groupToastLines`，created→updated→deleted）：每组标题行加粗，其下每行一个对象 = 反引号式类型标签 + ≤60 字摘要（按 spec 抽取关键字段：todo due_at/priority/status、contact birthday/phone/category、bill amount/currency/due_at、event start_at/location、note 摘要/字数、idea/task status、clip source_url、media media_kind）；组内最多 4 行，超出显示「等 N 条」（`sliceToastLines`）。
   - 单对象结果也走同格式（一行）。摘要由纯函数 `formatTriageOutputLines`（`scopeActions.ts`）生成，`runAITriageForRaw` 与 Agent 路径把 outputs 对应的写入后对象汇总为 lines（含每对象 `objectId`）；确定性 scope-command（合并/删除/转类型）由 `parseTriageMessageLines` 从 message 文案提取「新增/更新/删除「标题」」句子归组（其余文案留在 toast 正文）。`notifyBatchOutcome` 统一传入 `pushToast({ lines, rejectable })`。
   - 每行末尾跟「查看」「拒绝」两个小按钮：查看 = `onViewObject(toastId, objectId)` → `openObjectById(objectId)`（`navigateView(resolveViewForSpec(spec_urn))` + 选中对象）；多行时只关闭该行（全部看完才移除 toast 并放弃撤销批）。拒绝 = 所有组共用同一个 UndoBatch，任意「拒绝」按钮触发同一次整批 30s 回滚 + 恢复草稿（重复的拒绝按钮点击等价）。无 lines 的旧 toast 仍显示单个「查看对象」按钮。倒计时逻辑不变。
4. **「拒绝」= 30 秒内撤销**：提交时创建 `UndoBatch`（`src/utils/undoBatch.ts`）并快照关系表；所有写路径（`applyHumanFieldPatch` / `applyHumanFieldPatchBatch` / `createScopedObject` / `mergeObjects` / `softDeleteObject` / `handleSetTodoStatus` 及 `runAITriageForRaw` 的三条写入分支）在写入前经 `recordUndoObjectBefore` 记录对象 BEFORE 快照（`null`=本次新建），提交结束由 `finalizeUndoBatch` 记录 AFTER 快照；`rawIds` / `runIds` 一并登记。AI 结果与确定性命令（如「标记已付」「合并」「删除」「转类型」）的 toast 均带「拒绝」+ 倒计时。
   - 拒绝时 `rollbackUndoBatch`：本次新建对象经 `IndexedDBRepository.hardDeleteObject` 硬删并清理其 search_docs / inverted index / doc_tokens / ops / relations / run_contributions / embeddings；本次修改/删除/合并的已有对象写回 BEFORE 状态（生成 `actor_kind:'system'`、`reason:'undo:<batchId>'` 的补偿 SyncOp，恢复 payload / tags / field_locks / raw_entry_ids / 墓碑字段）；关系按提交前快照恢复/删除；`deleteProcessingRun` / `deleteRawEntry` 清理本次原件与运行记录。
   - **并发保护**：回滚前用 `isSameObjectState(current, after)` 比对对象是否仍等于本次写入后的状态；已被后续修改的对象跳过并在结果 toast 里说明，不静默覆盖用户新编辑。
   - **30s 自动消失 = 接受**：toast 倒计时结束、点关闭、点「查看对象」或被新 toast 挤出上限时，`undoBatchesRef` 中对应批次被丢弃（不可再拒绝），不产生任何回滚。
   - **输入恢复**：提交时保存 `text` 与 `blobs`；拒绝后经 `ScopeComposer` 的 `draftHandleRef`（`CaptureComposer` 的 `ComposerDraftHandle.restoreDraft`）把原文回填 textarea 并恢复附件（含 `@` mention 原文），toast 替换为「已拒绝本次处理…并恢复输入」短提示。
5. **可验证性**：`src/utils/undoBatch.test.ts` 覆盖新建回滚（硬删+清理）、修改字段/标签/锁/关系回滚、合并墓碑回滚、并发跳过；`src/components/shared/toastState.test.ts` 覆盖并排不吞/同 id 替换/超限丢最旧；`pnpm check` 全绿。

---

> 关联：AI 助理的能力范围分级（L0–L5）、Tool 注册表与 Plan→Act→Observe 循环设计见 [ADR-007：AI 助理 = 执行型 Agent](007-assistant-agent.md)；本文的 C5 两段式、30s 拒绝撤销与作用域/人工锁契约是 ADR-007 的底座，不因 Agent 化而改变。
