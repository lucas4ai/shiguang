# ADR-006：AI 助手「多对象交叉」能力（候选注入 + 关系编排 + 复合场景）

- 状态：Accepted（设计稿；**实施进度**：撤销批 30s + 右下角 ToastHost 已落（`src/utils/undoBatch.ts`、`src/components/shared/Toast.tsx`，与本文 §3.4 同步更新）；**§6 P0 已实施**（候选对象注入 `src/utils/candidateObjects.ts`、口语时段表 `src/utils/timeOfDay.ts`、`items[].object_id` 更新 + `applyAIPartialUpdate`、attendee 客户端兜底 + 撤销批关系回滚，均带单测与真实端点用例）；P1（`relations[]` 契约 / 编排器 / 多对象 toast 摘要）与 P2 未实施）
- 代码依据：`server/ai/prompt.ts`、`server/ai/triage.ts`、`server/ai/app.ts`、`src/App.tsx`、`src/components/shared/scopeActions.ts`、`src/utils/intentRules.ts`、`src/utils/semanticRecall.ts`、`src/adapters/indexeddb-repo.ts`、`packages/core/src/{search-index,capture-router,object-references,types}.ts`、`packages/spec/schemas/*.json`
- 关联：`docs/adr/004-ai-orchestration.md`（C5 跨对象操作契约、§2 answer 契约）、`docs/adr/003-retrieval.md`（倒排/语义召回）、`docs/adr/005-object-recipes.md`（event / contact / `attendee` 关系）、`docs/schema-contract.md`、`docs/api-contract.md`
- 日期：2026-12-25

---

## 0. 问题与目标（owner 反馈）

> 「我会有很多这样的多对象交叉的情况，你能否帮我处理呢，整个 ai 是我的助理，应该要熟悉我所有想要操作的内容的，目前看助理还是太过片面，需要做进一步完善更新 ai 的功能」

典型输入（owner 原例）：

> 「晚上我要跟郭飞聚餐，请提醒我」（郭飞已是联系人）

期望：**一次输入、多个对象、多个关系** —— 新建 `event`（今晚 19:00，`reminder_at` 18:00）+ 关联已有 `contact`「郭飞」（`attendee` 关系）+ 若语义上还牵出账单/预算则按需（`none` 不强行）。

现状的根因不是「模型不够聪明」，而是**注入给模型的世界太小**：home/type 作用域下 AI 根本看不到用户已有哪些对象，也没有任何字段可以表达「对象之间的关系」。本 ADR 补齐三件事：

1. **给模型看候选对象**（检索当候选对象检索器，注入 `object_id`，取代客户端事后按标题猜）；
2. **给模型关系输出契约**（`relations[]`：`attendee` / `references` / `related_to`），由客户端白名单校验后写入；
3. **给模型复合场景与口语时段规则**（意图规则库补复合条目 + 硬规则时段表 + ≥3 个 worked examples）。

范围红线（与 ADR-004 C5 一致，**不变**）：AI 仍**不能**输出跨对象生命周期动作（merge / delete / convert）。这些继续走「answer 规范句式 → 用户重发 → 确定性命令」链路。本 ADR 只放开 **新建/更新 + 关系写入**。

---

## 1. 现状缺口分析（file:line 证据）

### G1 输出契约：只有 `items[]`，没有对象目录，也没有关系位置

- `server/ai/prompt.ts:9-104` `TRIAGE_SYSTEM_INSTRUCTION` 的返回格式硬规则（L23）：
  `{"items": [{"spec_urn", "tags", "payload", "confidence_note"}], "answer": "..."}` —— **无 `object_id`、无 `relations`**。
- `server/ai/prompt.ts:106-231` `TRIAGE_RESPONSE_SCHEMA`：顶层只有 `answer` + `items`，`items[]` 只有 `spec_urn / tags / payload / confidence_note`（L118-128、L226）。JSON Schema 中没有「引用既有对象」的位置，模型即使认出了郭飞也无法表达。
- `server/ai/triage.ts:26-31` `TriageItem`、`server/ai/triage.ts:44-56` `TriageRunResult` 同样只有 `items + answer`；`sanitizeItems`（`triage.ts:271-297`）逐项复制 `spec_urn / tags / payload / confidence_note`，**没有候选白名单校验的钩子**（任何 `object_id` 都不可能出现）。
- 反向证据：prompt 已经明确把参与人推给「客户端 relations」（`prompt.ts:101`「参与人不要写进 payload（由客户端 relations 的 attendee 关系维护）」），但客户端**没有任何代码写 attendee**（见 G3）。

### G2 上下文注入：home / type 作用域看不到任何已有对象

- `src/components/shared/scopeActions.ts:209-240` `buildScopeHint`：`object` 作用域会拼 `【当前对象完整信息】`（`buildObjectContextBlock`，L182-202，含 spec_urn / title / tags / payload 全字段 JSON）；`type` 只给「作用域锁定 spec_urn」；`home` 只给「范围选择：全部」。**没有任何作用域注入「用户已有哪些对象」**。
- `src/App.tsx:1749-1758`：请求文本 = 原文 + `buildScopeHint(...)` + `buildIntentRulesHint(...)`，三者都只讲「规则」，不讲「候选对象」。
- 结果：`handleScopeSubmit`（`src/App.tsx:1650-1773`）在 home/type 下把原件交给 AI，AI 只能「猜」，落地后再由客户端事后判断要不要合并：

  ```
  src/App.tsx:1219-1231   routeCapture({ text, specUrns:[item.spec_urn], incomingTitle }, objects.filter(sameSpec))
  ```
  `packages/core/src/capture-router.ts:118-176` `routeCapture` 用 title 相等 / containment+Jaccard 打分（`append >= 0.36`、`confirm >= 0.2`）—— **模糊、只按同名对象合并，且只对同 spec 生效**，关系类意图（event↔contact）永远猜不到。

### G3 关系写入：只有 `@ 引用` 与 `[[双链]]`，没有 attendee / related_to

- `src/App.tsx:708-727` `writeReferenceRelations`：只把 `parseObjectReferences(text, ...)` 解析到的 `@标题 前缀` 写成 `kind: 'references'`，且只从 `sourceIds`（本次受影响对象）指向被引用对象。**不解析「提到的电话/姓名」，不写 `attendee`**。
- `src/App.tsx:1878-1898` `applyHumanFieldPatch`：note `content` 保存时把 `[[双链]]` 写成 `references`。同样只覆盖 `references`。
- `packages/core/src/types.ts:13-20` `RelationKind` 已含 `'attendee'`（ADR-005 接线时加的类型），`packages/spec/schemas/event.v1.json:5` 与 `docs/schema-inventory.md:127` 都声明「参与人走 relations store 的 attendee 关系」，但全仓库 `grep attendee` 只有 `packages/core/src/types.ts:19`、`event.v1.json:5`、`server/ai/prompt.ts:101` 与 ADR 文本 —— **零写入点、零读取点、零 UI 展示**（`docs/adr/005-object-recipes.md:218` 已自认「未做」）。
- 展示侧也缺：`src/components/ObjectMetaPanel.tsx:137-145` 只按 `kind === 'references'` 过滤 `outgoingRefs / incomingRefs`，`attendee / related_to` 不展示；`src/features/event/EventView.tsx` 无参与人区块。

### G4 多对象编排：items 可以多 spec，但落地是「各管各的」

- `src/App.tsx:1217-1371`：`for (const item of items)` 从 L1217 起，逐个 item 独立走 `routeCapture → 合并 or 新建`，每个 item 各自 `putRelation(derived_from raw)`；**没有跨 item 的关系、没有统一编排器对象、没有部分失败语义**（中途抛错前面已写的对象留在库里，`ProcessingRun` 只记 failed）。
- `src/App.tsx:1383-1397` 结果提示：`formatTriageOutputsNotice(outputs)`（`src/components/shared/scopeActions.ts:479-504`）只报「新建 N 条 / 更新 M 条」，**不含关系摘要**（「关联联系人 郭飞」这类）。
- 无撤销（历史快照）：编写 ADR 时全 `src/` 无 `undo` 实现、`showNotice` 为 5 秒只读横幅。**已随同批改造落地**：`src/utils/undoBatch.ts`（before/after 快照 + hardDeleteObject/restore 字段 + 并发跳过）+ `ToastHost`（右下角、30s 倒计时、查看对象/拒绝）+ repo 增 `deleteRelation`/`hardDeleteObject`/`deleteRawEntry`/`deleteProcessingRun`（见 §3.4 与 §7 D1/D2 已裁决）。

### G5 口语时段 → 时刻：没有映射表，全靠模型自由发挥

- `server/ai/prompt.ts:13-17` 硬规则 2 只讲「相对时间基于当前时间 + 时区」，硬规则 4 只讲「X 点提示 → reminder_at 写具体时刻」，示例给了「晚上8点 → 20:00」。
- **没有「晚上（不带钟点）」的默认时刻表**：`晚上要跟郭飞聚餐` → `start_at` 该是 19:00 还是 18:00？`reminder_at` 提前多久？全靠模型漂移（同一句可能出 18:00/19:00/20:00）。
- `src/utils/intentRules.ts:49-192` 十条预置规则（`DEFAULT_INTENT_RULES`）全是**类型级关键词**（`到账/续费/提醒我/金额/链接/灵感/截图/文章/任务/日程/联系人`），没有任何复合场景条目（联系人 × 日程、账单 × 联系人、笔记 × 联系人、日程 × 笔记）。

### G6 检索能力闲置：它能当「候选对象检索器」，但没人用

- 倒排索引已就绪：`packages/core/src/search-index.ts:38-56` `tokenizeSearch`（拉丁词 + CJK bigram）、`:168-226` `queryInvertedIndex`（AND 交集 + 字段权重 + 短语加分）；`src/adapters/indexeddb-repo.ts:803-849` `repository.query(term, { specUrn, includeHistory })` 返回 `SearchResult[]`（`score` + `matched_fields`），`SearchDoc` 带 `fields`（逐 payload 字段文本）与 `title / tags / spec_urn / updated_at`（`packages/core/src/types.ts` `SearchDoc`）。
- 语义召回也已就绪但默认关闭：`src/utils/semanticRecall.ts:18-59`（`semanticRecall` + `fuseSearchResults` + `rrfMerge(k=60)`），`src/services/semanticRetriever.ts`（`/api/ai/embed` + `privacy.allow_vector` 守卫）。
- **只有 `SearchView` 用它**（`src/App.tsx:1660-1686` `handleSearchQuery` 走检索页分支）。AI triage 链路完全没用检索 → 「候选对象」这一层天然存在却没接线。

### G7 意图规则库缺复合场景 + 无「时段映射」提示

- 见 G5：`src/utils/intentRules.ts:49-192` 十条规则 `spec_urn` 都是单值（`trigger.spec_urn?: string`，L20），`buildIntentRulesBlock`（L302-318）输出「首选对象类型：<一个 urn>」—— **结构上无法表达「同时涉及 event 与 contact」**。
- 重名/别名：`matchRuleKeywords`（L263-274）是 `haystack.includes(kw)` 子串匹配；「郭飞」这类联系人姓名不可能靠规则库穷举 → 必须靠 §2.1 的候选对象注入。

---

## 2. 设计：AI 助手能力模型

### 2.0 一轮 triage 的完整上下文（设计态）

```
system: TRIAGE_SYSTEM_INSTRUCTION（v1.1：新增 §硬规则 12 口语时段表 + §关系输出契约 + 复合示例）
user text (拼接顺序，向后兼容既有三段):
  1) 【当前时间】…（buildNowContext，不变）
  2) 原始文本：<用户原话>
  3) 作用域提示：buildScopeHint(...)            ← 不变
  4) 意图规则库命中：buildIntentRulesHint(...)   ← 不变（v1.1 增复合规则）
  5) 【候选对象】<本次注入的候选摘要，P0 新增>
  6) object 作用域时的【当前对象完整信息】        ← 不变（已存在）
```

`【候选对象】` 块由**客户端**构造（数据在本地 IndexedDB，服务端不存数据 —— 与 `docs/api-contract.md` §3「无服务端检索端点」一致），内置在 `scopeHint` 之后：

```
【候选对象】以下是你可引用的已有对象（来自本地检索，按相关度排序；object_id 必须逐字照抄，不得编造）：
1. object_id=obj_c1a9f3e2 | spec=urn:shiguang:object:contact:1 | title=郭飞 | updated=2026-12-18 | fields: category=朋友, organization=某某科技, phone=138****0000, summary=大学同学
2. object_id=obj_77b0d1aa | spec=urn:shiguang:object:note:1 | title=周会纪要 12/19 | updated=2026-12-19 | fields: key_points=…（≤2条截断）, content=…（≤80 字截断）
3. …
（无命中时整块省略）
```

**候选检索器（`src/utils/candidateObjects.ts`，纯函数 + 一层轻异步壳）**：

| 项 | 约定 |
| --- | --- |
| 输入 | `text`（用户原话，**未拼 scopeHint**）、当前 `objects`、当前作用域 `ScopeComposerScope`、可选 `semanticRecall` 通道开关 |
| 词法通道 | 复用 `repository.query(text)`（倒排，含字段权重 + CJK 短语加分），取 top `K_LEX = 8`；不足 8 条时用「按 spec 分组最近更新」补位（每类各 1 条，最多补 4 条），保证「联系人」这类短标题对象在长句里也能被看见 |
| 作用域 | `home`：全量；`type`：该 `spec_urn` 检索 top-6 + **contact 最近 3**（关系目标窗，见 §2.4）；`object`：与当前对象同 spec 的最近 3 条 + contact 最近 3 条 |
| 语义通道（P2） | `semanticRecall` + `fuseSearchResults`（RRF k=60），仅在词法命中 < 3 时启用；遵守 `privacy.allow_vector && !local_only` |
| 摘要裁剪 | 每个候选 ≤ **140 字符 / 1 行**：`object_id(全量)` + `spec`（短名）+ `title`（≤20 字）+ `updated_at(YYYY-MM-DD)` + **最多 4 个关键字段**（按 spec 白名单：contact→category/organization/phone/summary；note→key_points/content；event→start_at/location；bill→amount/currency/due_at；todo→status/due_at；其余→content/summary 截断）。字符串字段截断到 40 字，数组最多 2 项 |
| 总量硬上限 | 每块候选 ≤ 10（`K_LEX = 8` + 补位 ≤ 4，按序截到 10），整块 ≤ **1800 字符**；超出按序截断。token 预算（粗估中文 1.5 token/字）：候选块 ≤ 1.5k token，占一轮请求 < 10% |
| 排序 | 词法 `score desc` → `updated_at desc`（`compareSearchResults` 原样复用）；补位项排最后 |
| 隐私 | `local_only` 对象**仍可作候选**（数据不出本机，摘要只发给受信 AI 代理 —— 与既有 scopeHint 注入 payload 同源）；语义通道仍禁 `local_only` |
| 禁止 | 不注入 payload 全字段（只有 object 作用域的当前对象才全字段注入）；不注入 `field_locks`；不注入 `raw_entry_ids` |

**用户画像 / 助手记忆摘要（P2，轻量）**：候选块之后追加一段 ≤ **300 字符**的 `【用户画像摘要】`：
- 最近 7 天更新的对象类型分布（「最近常处理：日程 3、联系人 2、账单 2」）；
- 最常用标签 top 5；
- 常联络联系人 top 3（`attendee` 关系次数）；
- 全部从本地 `objects` / `relations` 现算（纯派生，不落库、不新增 store）。
无数据时整块省略。**不注入**任何外部或跨设备信息。

### 2.1 输出契约扩展（核心，v1.1）

#### 2.1.1 统一约定：**`items[]` 增可选 `object_id`（有则更新，无则新建）**，不另设 `updates[]`

| 形态 | 语义 | 客户端行为 |
| --- | --- | --- |
| `items[i].object_id` 省略 | 新建对象（= 今日行为） | 走 `routeCapture`（同 spec 同名合并或新建，不变） |
| `items[i].object_id = "obj_xxx"` | **更新该已有对象**（partial payload） | 先校验 `object_id ∈ 候选集 ∩ 现存在库`（§2.4），再按 object 作用域同款 `mergeObjectScopedPayload` + `buildCaptureUpdateOps(action:'supersede')` 写；**不新建、不跳转**；`payload` 只含要改的字段 |

> 为什么不另加 `updates[]`：两套结构 = 两套校验/两套合并/两套错误语义，且模型容易把同一件事拆进两个数组产生**双写**。用同构 `items[]` + 可选 `object_id`，既有 `sanitizeItems` / `filterTriageItemsByScope` / `normalizeItem` / `buildCaptureUpdateOps` 全部复用；对旧模型输出（无 `object_id`）完全向后兼容。
> **`object_id` 只能出现在 AI 识别为「更新」的 item 上**；新建 item 若误带 `object_id` 且 ID 不存在 → 丢弃该 `object_id`（按新建处理）+ 记一条 `corrections` 审计（§2.5），不报错。

#### 2.1.2 新增顶层 `relations[]`

```json
{
  "items": [
    { "spec_urn": "urn:shiguang:object:event:1", "tags": ["聚餐"], "payload": { "...": "全字段" },
      "confidence_note": "今晚 19:00 聚餐，18:00 提醒" }
  ],
  "relations": [
    { "src": { "temp_id": "t1" }, "dst": { "object_id": "obj_c1a9f3e2" }, "kind": "attendee" }
  ]
}
```

- `src` / `dst` 引用对象三种形态（**优先级从上到下**）：
  1. `object_id` —— 必须来自 `【候选对象】` 或 object 作用域的当前对象（**白名单硬校验**）；
  2. `temp_id` —— 指向 `items[i].temp_id`（本次新建 item 的自名，`^[a-z][a-z0-9_-]{0,15}$`，唯一）；
  3. `title` + `spec_urn` —— 兜底：客户端按「同 spec + 标题精确匹配（`getObjectTitle`，大小写不敏感）」解析；命中不唯一或零命中 → **该关系丢弃**（不猜）。
- `kind` 白名单：`attendee` / `references` / `related_to`（**`derived_from` 由客户端写，AI 不得输出**；`subtask_of` / `merged_into` 不在本 ADR 范围）。
- 每轮 `relations` ≤ 12 条（多余的丢弃并在 `corrections` 记账）；`src === dst` 跳过；重复 `(src,dst,kind)` 去重。
- 客户端 `putRelation` 参数：`actor_kind: 'ai'`、`created_at: now`。幂等由 `(src_id, dst_id, kind)` 主键语义保证（`indexeddb-repo.putRelation` 现为覆写 put，同键重写不产生双行）。

`schema`（`server/ai/prompt.ts` `TRIAGE_RESPONSE_SCHEMA` 追加，全部 optional → 老客户端/老模型兼容）：

```json
{
  "items": { "items": { "properties": {
      "temp_id": { "type": "string", "description": "本 item 的临时名，供 relations 引用；仅当 relations 需要引用新建对象时给" },
      "object_id": { "type": "string", "description": "更新已有对象时必填，必须逐字照抄【候选对象】里的 object_id" }
  } } },
  "relations": {
    "type": "array",
    "items": {
      "type": "object",
      "properties": {
        "src": { "$ref": "#/definitions/ObjectRef" },
        "dst": { "$ref": "#/definitions/ObjectRef" },
        "kind": { "type": "string", "enum": ["attendee", "references", "related_to"] }
      },
      "required": ["src", "dst", "kind"]
    }
  },
  "requires_confirmation": { "type": "boolean" },
  "low_confidence": { "type": "boolean" }
}
```
（`ObjectRef` = `{ object_id?: string; temp_id?: string; title?: string; spec_urn?: string }`，无 required。）

`TriageRunResult` / `/api/ai/triage` 响应同步透传：

```json
{
  "provider": "...", "items": [...],
  "relations": [{ "src": {...}, "dst": {...}, "kind": "attendee" }],
  "answer": "...",                     // 既有，不变
  "requires_confirmation": false,      // 可选
  "low_confidence": false,             // 可选
  "corrections": ["relation#2 dropped: dst object_id not in candidates"]  // 可选，见 §2.5
}
```
`server/ai/triage.ts` 负责**形状清洗**（未知 kind 丢弃、每轮 ≤12、`src/dst` 至少一种引用形态）；**存在性校验只能在客户端做**（服务端不存对象）。

#### 2.1.3 `requires_confirmation` / `low_confidence`

| 字段 | 模型何时给 true | 客户端行为 |
| --- | --- | --- |
| `low_confidence` | 关键字段靠猜（时间模糊、对象匹配不唯一、金额无单位） | 正常写入，但 notice 追加「（AI 不确定：<confidence_note>）」；对象与字段不做任何隐藏或降级 |
| `requires_confirmation` | 存在**不可逆或易误建**的动作：`attendee`/`related_to` 指向的候选是模糊匹配（title 兜底命中而非 object_id）、或一轮 `relations` ≥ 4 条 | **不写任何东西**，弹确认卡：列出「将要创建/更新的对象 + 关系」，「确认执行 / 取消」；确认后走同一编排执行器；取消 → 只留原件 + `ProcessingRun(cancelled_by_user)`（不改 `RunStatus` 枚举，用 `status:'failed' + error_message:'用户取消'`；见 §7 D3） |
| 两者皆缺 | — | 直接执行（今日行为） |

**P2 实现**；P0/P1 阶段模型即使返回该字段也**忽略**（记入 `corrections`）。

### 2.2 口语时段 → 默认时刻表（硬规则 12）

写进 `TRIAGE_SYSTEM_INSTRUCTION` 硬规则 12（置字段解析段之后），并做纯函数镜像 `src/utils/timeOfDay.ts`（客户端兜底 + 单测，见 P0 计划 / §3.1 步骤 2 的兜底校验）。

| 说法 | 默认 `start_at` 当地时刻 | 说明 |
| --- | --- | --- |
| 凌晨 | 00:00 | P0 实施值（`TIME_OF_DAY_TABLE` / 硬规则 12） |
| 早上 / 清早 | 08:00 | |
| 上午 | 09:00 | |
| 中午 | 12:00 | |
| 下午 | 14:00 | |
| 傍晚 | 18:00 | |
| 晚上 / 今晚 | **19:00** | owner 原例「晚上聚餐」→ 19:00 |
| 深夜 | 22:00 | |
| 全天/某日无时段 | `all_day = true`（`00:00:00` 起） | 沿用硬规则 10 |

> P0 实施值以上表为准，代码镜像见 `src/utils/timeOfDay.ts`（`TIME_OF_DAY_TABLE` / `resolveDefaultStart` / `deriveReminderFromStart`），prompt 硬规则 12 与之一字对应（`server/ai/prompt.ts`）。

- **带钟点就照钟点**（「晚上8点」→ 20:00，硬规则 4 不变）；时段表只在**无明确钟点**时生效。
- **`reminder_at` 派生**（仅当用户说了「提醒我/提示我/叫我」且未给具体提醒时刻）：event → `start_at − 1h`（取整到半点：19:00 → 18:00）；todo → 若 `due_at` 有值则 `−1h`，否则与 `start_at` 同刻；bill → 沿用既有 `due_at 当天 09:00` 规则（硬规则 4 补充段，不变）。
- 冲突优先级：**明确钟点 > 时段表 > 模型自由判断**；`all_day` 优先于时段表。
- `end_at` 不给默认（保持 `null`），除非用户说「到 X 点 / 持续 N 小时」。
- 时区一律沿用注入的「当前时间」偏移（`buildNowContext`，`server/ai/triage.ts:143-159`，不变）。

### 2.3 关系 kind 校验表（客户端 Orchestrator 的硬闸门）

| kind | src 允许 spec | dst 允许 spec | 备注 |
| --- | --- | --- | --- |
| `attendee` | **仅** `event` | **仅** `contact` | 与 `docs/adr/005-object-recipes.md:164` 一致；反向（contact→event）**拒绝** |
| `references` | 任意已存在/本次新建对象 | 任意（除 raw） | 与 `@ 引用` / `[[双链]]` 同语义，可去重叠加 |
| `related_to` | 任意 | 任意（除 raw） | 宽松关系；`requires_confirmation` 对它更敏感（≥4 条即问） |
| `derived_from` | — | — | **AI 禁止输出**；客户端自写（src=对象, dst=raw_id） |

额外硬校验（任一不满足 → 丢弃该关系 + `corrections` 记账，不阻断其余写入）：

1. `src` / `dst` 解析到**非空 object_id**（`object_id` 白名单 ∈ 候选集 ∪ 当前对象 ∪ 本次新建 item 的 temp_id→object_id 映射；`title` 兜底仅在同 spec 且**唯一**命中时通过）；
2. 解析到的对象 `spec_urn` 在表允许范围内；
3. `src_id !== dst_id`；
4. 目标对象 `deleted_at` / `purged_at` 为空（软删对象不得被新关系指向）；
5. 同 `(src_id, dst_id, kind)` 已存在 → 跳过（幂等）；
6. 一轮总数 ≤ 12。

### 2.4 作用域与候选的交互（`type` / `object` 作用域的关系目标窗）

| 作用域 | `items[]` | 候选对象 | 关系目标 |
| --- | --- | --- | --- |
| `home` | 全部 9 内置 spec（既有 `resolveAllowedSpecUrns`） | 全量检索 top-8 + 补位 | 候选内任意 |
| `type` | 锁定为该 `spec_urn`（既有 `filterTriageItemsByScope`） | 该 spec 检索 top-6 + **contact 最近 3**（关系目标窗，新增） | 允许 `references`/`related_to` 指向窗内 contact；`attendee` 仅当 `type === event` |
| `object` | 只合并进当前对象（既有 `targetObjectId`） | 同 spec 最近 3 + contact 最近 3 | 允许从当前对象发 `references`/`related_to`；`attendee` 仅当当前对象是 event |
| `search` | 既有（检索优先，命中即返回） | 不注入（已有命中列表） | — |

> 关系目标窗只解决「type 作用域下想挂一个联系人」这一件事，窗口极小（≤3），不会越出作用域锁定的语义。

### 2.5 `corrections`（可审计的「AI 说了但客户端没执行」）

`ProcessingRun.output_corrections?: string[]`（新可选字段）与响应顶层 `corrections?: string[]` 同名。**每条 ≤ 120 字符**，形如：
`relation#2 dropped: attendee dst must be contact（got note）` / `item#1 object_id=obj_xxx not in candidates → created instead` / `requires_confirmation ignored in this phase`。

- 目的：owner 可解释性 + 真实验收时的调试抓手（不改 `ActivityLog.kind`，不新增 store）。
- 它是**可选诊断字段**（`ProcessingRun` 新增 `output_corrections?: string[]` 由 P1 引入；不改既有 `outputs: ProcessingOutputRef[]` 形状，不新增枚举值）。

### 2.6 复合意图 worked examples（写进 prompt §【示例】与验收清单）

#### a) 「晚上我要跟郭飞聚餐，请提醒我」（郭飞已是 contact，`obj_c1a9f3e2`）

注入：`【当前时间】2026-12-25T11:20:00+08:00`（周五）+「原始文本」+ 候选块（#1 郭飞 contact）。模型输出：

```json
{
  "items": [{
    "spec_urn": "urn:shiguang:object:event:1",
    "tags": ["聚餐"],
    "temp_id": "t1",
    "payload": {
      "title": "跟郭飞聚餐",
      "content": "",
      "status": "scheduled", "priority": "normal",
      "start_at": "2026-12-25T19:00:00+08:00", "end_at": null, "all_day": false,
      "location": null,
      "reminder_at": "2026-12-25T18:00:00+08:00",
      "recurrence": null, "captured_at": "2026-12-25T11:20:00+08:00", "reviewed_at": null,
      "key_points": [], "media_refs": []
    },
    "confidence_note": "「晚上」按时段表取 19:00，提前 1 小时提醒"
  }],
  "relations": [
    { "src": { "temp_id": "t1" }, "dst": { "object_id": "obj_c1a9f3e2" }, "kind": "attendee" },
    { "src": { "temp_id": "t1" }, "dst": { "object_id": "obj_c1a9f3e2" }, "kind": "related_to" }
  ]
}
```
（第二条 `related_to` 是冗余：`attendee` 已表达参与人 → 客户端去重策略：同一 `(src,dst)` 已有 `attendee` 时 `related_to` 跳过；`corrections` 记 `relation#2 skipped: duplicate (src,dst) covered by attendee`。）

落地结果：`event` 新建（19:00，`reminder_at` 18:00）+ `relations`：`event --attendee--> contact 郭飞`；`RawEntry → event`（`derived_from`，客户端自写）；toast：「已完成 AI 处理：新建 1 条（新建日程『跟郭飞聚餐』），关联 1 条（参与人 郭飞）。」

#### b) 「明天下午3点和张三开会，顺手把上次的会议纪要也挂上」

注入：候选块含 `#1 张三（contact，obj_d4e5…）`、`#2 周会纪要 12/19（note，obj_77b0…）`（检索命中「会议 纪要」）。输出：

```json
{
  "items": [{
    "spec_urn": "urn:shiguang:object:event:1", "tags": ["会议"], "temp_id": "t1",
    "payload": { "title": "和张三开会", "content": "", "status": "scheduled", "priority": "normal",
      "start_at": "2026-12-26T15:00:00+08:00", "end_at": null, "all_day": false, "location": null,
      "reminder_at": null, "recurrence": null, "captured_at": "2026-12-25T11:20:00+08:00",
      "reviewed_at": null, "key_points": [], "media_refs": [] }
  }],
  "relations": [
    { "src": { "temp_id": "t1" }, "dst": { "object_id": "obj_d4e5…" }, "kind": "attendee" },
    { "src": { "temp_id": "t1" }, "dst": { "object_id": "obj_77b0…" }, "kind": "references" }
  ]
}
```
（「下午3点」= 明确钟点 → 15:00，压过「下午」时段表 15:00 同值；用户未说提醒 → `reminder_at: null`。没检索到纪要时**不得编标题**：`references` 整条省略，**不**建假 note；`corrections` 不需要记 —— 因为模型被要求「候选里没有就别写 relations」。）

#### c) 「又扣了 OpenAI 每月 145」

场景 1：候选 `#1 OpenAI会员续费（bill，obj_b1…，amount=145, currency=CNY, billing_cycle=monthly, due_at=2027-01-20, status=unpaid）` 命中 → **更新**而非新建：

```json
{
  "items": [{
    "spec_urn": "urn:shiguang:object:bill:1", "tags": ["AI 工具"],
    "object_id": "obj_b1…",
    "payload": { "status": "unpaid", "due_at": "2027-02-20", "reminder_at": "2027-02-20T09:00:00+08:00" }
  }],
  "requires_confirmation": false
}
```
（只给要改的字段（就在候选/当前对象 payload 里已存在的字段），**不重写未变字段**（硬规则 9 末段「object 作用域部分更新」同理）；`due_at` 按 `billing_cycle=monthly` 从 2027-01-20 锚定推到下一次 2027-02-20，`reminder_at` 沿用「到期当天 09:00」；`status` 保持 `unpaid`（本次已扣，续费日已顺延）。**不写 `paid_at` / `merchant` / `recurrence`**（契约已删，硬规则 9 不变）。该 item 带 `object_id` → 客户端走 `applyAIPartialUpdate`（`mergeObjectScopedPayload` + `buildCaptureUpdateOps(action:'supersede')`），只改这三字段，未提及字段原样保留。）

场景 2：无候选命中 → 新建 + 若原话提到组织/联系人（「OpenAI」若在 contact 候选里）则 `related_to`：

```json
{
  "items": [{ "spec_urn": "urn:shiguang:object:bill:1", "tags": ["AI 工具"], "temp_id": "t1",
    "payload": { "...": "bill 全 11 字段，amount=145, currency=CNY, billing_cycle=monthly" } }],
  "relations": [{ "src": { "temp_id": "t1" }, "dst": { "object_id": "obj_org_openai" }, "kind": "related_to" }]
}
```

#### d)（补充，笔记 × 标签 × 联系人）「记一下：郭飞说下周三之前把方案发他」

```json
{
  "items": [{
    "spec_urn": "urn:shiguang:object:note:1", "tags": ["郭飞", "方案"], "temp_id": "t1",
    "payload": { "title": "郭飞要方案", "content": "郭飞说下周三（2026-12-30）之前把方案发他。",
      "summary": "", "key_points": [], "category": "", "status": "draft", "aliases": [],
      "media_refs": [], "cover_ref": null, "render_mode": "markdown" }
  }],
  "relations": [{ "src": { "temp_id": "t1" }, "dst": { "object_id": "obj_c1a9f3e2" }, "kind": "related_to" }]
}
```
（「下周三」来自既有相对时间规则 → 检查是否要建 `todo`：用户只说「记一下」→ 只记 note，不强行拆 todo；`related_to` 指向郭飞。）

### 2.7 复合意图规则库补充（`src/utils/intentRules.ts`）

`IntentRuleTrigger.spec_urn?: string` 保持可选单值（**不破坏** `IntentRulePanel` 的下拉与 `buildIntentRulesBlock` 的「首选对象类型：X」），新增可选 `secondary_spec_urn?: string` 与 `relation_kind?: 'attendee' | 'references' | 'related_to'`；`buildIntentRulesBlock` 追加一行「可关联对象类型：<secondary>；关系：<kind>」。新增 4 条内置规则（`builtin: true`）：

| id | 名称 | 关键词 | spec_urn | secondary | relation | 指令要点 |
| --- | --- | --- | --- | --- | --- | --- |
| `builtin_event_with_contact` | 约会 / 聚餐 / 见面 | 跟…吃、聚餐、吃饭、约、见面、拜访、一起、碰面 | `event` | `contact` | `attendee` | 建 event（时段表取时刻），把提到的联系人用 `attendee` 挂上（object_id 必须来自【候选对象】，纯 title 命中也要写）；未提到联系人就不要造 |
| `builtin_event_with_note` | 会议 / 开会 + 纪要 | 开会、会议、评审、复盘、纪要、议程 | `event` | `note` | `references` | 建 event；「纪要/议程/上次的…」→ 用 `references` 关联候选里的 note；候选里没有就省略关系而不是造对象 |
| `builtin_bill_with_org` | 扣费 / 续费 + 组织 | 扣了、扣款、续费、订了、买了、每月、年费 | `bill` | `contact` | `related_to` | 先看候选里有没有同名 bill（有则 `object_id` 更新、`billing_cycle` 顺延），没有才新建；提到的组织/人有 contact 候选则 `related_to` |
| `builtin_note_with_contact` | 记一下 + 某人 | 记一下、记下、帮我记、转账、说、说了 | `note` | `contact` | `related_to` | 建 note；提到的人用 `related_to` 挂上候选 contact；只在「时间 + 提醒」明确时才另建 todo |

并把「口语时段表」作为**纯提示**加进规则库？—— **不加**（时段表是硬规则 12 的世界知识，放规则库会被用户编辑/删除而破坏确定性）。规则库只放「复合场景」。

---

## 3. 客户端编排执行器（Orchestrator）

新增纯逻辑模块（`packages/core` 便于单测；写库仍走 `App.tsx`），设计：

```
src/utils/triagePlan.ts        ← 纯函数：候选 → 校验 → 生成「执行计划」(TriagePlan)
packages/core/src/relation-guard.ts ← 纯函数：关系 kind 白名单表 + 校验
src/App.tsx                    ← 执行器：按 plan 逐条写库（复用既有写入路径）
```

### 3.1 顺序（一次 `runAITriageForRaw` 调用内部）

```
1. 解析响应           extractJsonObject → sanitizeItems（server）→ client 归一化
2. 校验               validateObjectPayload + filterTriageItemsByScope
                     ├─ items[].object_id ∈ 候选白名单 → 标为 update；不存在/越界 → 降级为 created + corrections
                     ├─ relations[] 过 relation-guard（§2.3 表）→ 通过/丢弃 + corrections
                     └─ requires_confirmation / low_confidence（P2）
3. 生成 TriagePlan    有序步骤：CreateItem(temp_id?)/UpdateItem(object_id)/WriteRelation(src,dst,kind)/LinkRaw/Toast
                     （纯函数、可快照断言 → 单测重点）
4. 执行（顺序写）       a) 新建：normalizeItem → applySpecCreationDefaults → putObject + appendOp + putRelation(derived_from raw)
                        b) 更新：mergeObjectScopedPayload + buildCaptureUpdateOps(action:'supersede')（尊重 human 锁）
                        c) 关系：resolve(src/dst) → relation-guard → putRelation(actor_kind:'ai')
                        d) 血缘：每个受影响对象 putRelation(derived_from raw)
                        e) 刷新：refreshState()（既有；多对象写必然全量）
5. 反馈               formatTriageOutputsNotice(outputs, relationSummaries) → showNotice
                     + 可选「撤销」动作（§3.4）
```

**部分失败语义（P1 定义）**：单个 item 写入抛错 → 记入 `corrections`（`item#2 failed: …`），继续后续 item；整轮 `ProcessingRun` 记 `succeeded_with_errors` ？—— `RunStatus` 只有 `pending|running|succeeded|failed`，**不新增枚举**：保持 `succeeded`，把失败明细放 `output_corrections` + `error_message`（仅当**全部** item 失败才记 `failed`）。P0 阶段保持现状（首次抛错即失败），P1 再改成逐项容错。

### 3.2 `mergeObjectScopedPayload` 复用（更新路径）

`items[].object_id` 的更新必须与 object 作用域同语义（部分更新、尊重 human 锁、不清空未提及字段）：
- 复用 `src/App.tsx:1040-1100` 那段 `current → mergeObjectScopedPayload → buildCaptureUpdateOps(action:'supersede', allowNullClear:true) → appendOp` 的写法，抽成 `applyAIPartialUpdate(target, partialPayload, tags, raw)` 局部函数供两条路径共用（object 作用域 targetObjectId 分支 + item.object_id 更新分支）。**不新增第二套合并逻辑**。
- 约束：不得更新已成 `deleted_at` / `purged_at` 的对象（→ corrections）。

### 3.3 关系摘要（toast）

`formatTriageOutputsNotice`（`src/components/shared/scopeActions.ts:479-504`）签名扩展为 `(outputs, relationSummaries?: RelationSummary[])`（第二参可省略 → 既有调用零改动）。`RelationSummary = { kind, srcTitle, dstTitle }`：
- 摘要文案：`关联 1 条（参与人 郭飞）` / `关联 2 条（引用「周会纪要 12/19」、相关「郭飞」）`；
- 总数 > 2 用 `等 N 项`（与既有 style 一致）；
- 整句示例：`已完成 AI 处理：新建 1 条（新建日程「跟郭飞聚餐」），关联 1 条（参与人 郭飞）。`

### 3.4 撤销批（Undo Batch）——已实现（30s 拒绝撤销，`src/utils/undoBatch.ts`）

**已落地**（替代本节原 P1 草案）：`ToastHost` 右下角 toast 30s 倒计时，带「查看对象」「拒绝」；`handleScopeSubmit` 为 AI 与确定性命令建立 UndoBatch（对象 before/after 快照、raw/run/relation 追踪）；拒绝时硬删新建对象/回写字段与关系/删除 raw 与 run，并发修改跳过，30s 过期视为接受；`ScopeComposer`/`CaptureComposer` 暴露 `restoreDraft` 恢复原文与附件。以下为原设计要点（供参考）：

- `showNotice` 扩展：`showNotice(kind, text, opts?: { actionLabel?: string; onAction?: () => void; durationMs?: number })`，notice state 增 `action?: { label, run }`，横幅右侧在关闭按钮前渲染按钮；`durationMs` 默认 5000，带 action 时 8000（**30s 只是任务描述里的说法，实际不存 30s 计时器**；见 §7 D2）。
- 可撤销的批：一次 `runAITriageForRaw` 产生的**全部写入**。撤销需要「反操作」：
  - 新建的对象 → `softDeleteObject(obj, 'AI 撤销')`（既有软删路径，留存 tombstone，可恢复）；
  - 更新的对象 → 用写前快照（本次写入前的 `payload` 深拷贝）回放：`applyHumanFieldPatchBatch` 等价的系统写（`actor_kind:'system'`，不产生 human 锁）把被改的 `payload.*` 恢复为写前值；
  - 新写的关系 → `repository.deleteRelation(src,dst,kind)`（**需新增 repo 方法**，IndexedDB `relations` store 需可删，见 §7 D1）；
  - `ProcessingRun` 追加 `output_corrections: ['撤销于 12:01:03']`（不改 `status`）。
- 并发：撤销批与编排共用 `submitting` 互斥（`handleScopeSubmit` 已有 `setSubmitting(true)`）→ 撤销按钮在 `submitting` 时禁用；撤销执行期间同样 `submitting=true`。

---

## 4. 兼容与边界

| 项 | 结论 |
| --- | --- |
| C5「AI 不输出跨对象生命周期动作」 | **不变**。`merge / delete / convert` 仍走 answer 规范句式 → 确定性命令（`server/ai/prompt.ts:47-55`、`docs/adr/004-ai-orchestration.md` §2.2 proposal→resubmit）。本 ADR 只放开「新建/更新 + 关系」。 |
| 旧模型 / 旧响应 | `object_id` / `relations` / `requires_confirmation` / `low_confidence` / `corrections` 全 optional；无这些字段时行为与今日**逐字节一致**。 |
| `object_id` 幻觉 | 客户端白名单硬校验（候选 ∪ 当前对象 ∪ temp_id 映射；title 兜底要求同 spec 且唯一）→ 否则降级 corrections，**绝不**对任意 ID 写入。 |
| 关系误建 | kind 白名单（§2.3）+ 数量上限 12 + `requires_confirmation`（P2）+ 可撤销批（P1）。 |
| 作用域锁定 | `filterTriageItemsByScope` 不变；`type`/`object` 作用域只开「关系目标窗」（contacts ≤3）不越界；`attendee` 仍只允许 event↔contact。 |
| `@ 引用` / `[[双链]]` 链路 | 不动（`writeReferenceRelations` / `parseObjectReferences` / 双链 references 保持不变）；AI `references` 与之同 kind 叠加，`putRelation` 幂等去重。 |
| `local_only` | `local_only` 对象可作候选（摘要只发本机 AI 代理，与既有 payload 注入同源）；语义通道仍禁 `local_only`（`vectorSearchAllowed`，`src/services/semanticRetriever.ts:22-33` 已有守卫）。 |
| token 预算 | 候选块 ≤ 1800 字符（≤10 条 × 140 字符），画像块 ≤ 300，合计 < 10% 单轮。超限截断并 `corrections` 记账。 |
| 服务端不存数据 | 候选构造/校验/写入全在客户端；`/api/ai/triage` 只做**形状清洗**与透传（`docs/api-contract.md` §3 不变：无服务端检索端点）。 |
| 隐私 | 候选摘要只含 `object_id / spec / title / updated_at / 关键字段截断`；不注入 payload 全字段（object 作用域除外）、不注入 `field_locks` / `raw_entry_ids`。 |
| `derived_from` | 客户端自写，AI 不得输出；`sanitize` 层若见 `kind: 'derived_from'` 直接丢弃。 |

---

## 5. 风险与缓解

| 风险 | 触发 | 缓解 |
| --- | --- | --- |
| token 膨胀 | 候选 8-10 条 × 长字段；`object` 作用域全字段 payload 已有 ~1-2k token | 摘要硬上限（140 字符/条、整块 1800）；字段白名单 + 截断（40 字 / 数组 2 项）；P0 真实验收记录 `latency_ms` 与请求字符数 |
| 幻觉 `object_id` | 模型照抄错字 / 编造 | 客户端白名单校验（候选 ∪ 当前对象 ∪ temp_id）；越界 → 丢弃 + `corrections`；**永不**对未知 ID 写库；单测断言「未知 id 不产生任何 `putObject` / `putRelation`」 |
| 关系误建（尤其 `attendee` 挂错人） | 同名联系人（两个「张三」）、标题兜底误命中 | kind 白名单（§2.3）；`title` 兜底要求同 spec **唯一**命中，否则丢弃；`requires_confirmation`（P2）；撤销批（P1）；`corrections` 可审计 |
| 关系重复 / 脏数据 | 既有 `@ 引用` 与 AI `references` 叠加；重复执行同一条输入 | `(src,dst,kind)` 去重 + `putRelation` 幂等；`attendee` 覆盖同 `(src,dst)` 的 `related_to` |
| 并发写 | 撤销批与编排、两个 ScopeComposer 同时提交 | `submitting` 互斥（撤销按钮禁用）；写前快照只在同一次 `runAITriageForRaw` 作用域内有效 |
| 旧响应不兼容 | 老模型返回无 `object_id` / `relations` | 全 optional；`corrections` 缺失不报错；`formatTriageOutputsNotice` 第二参可选 |
| 语义候选把 `local_only` 发出去 | P2 RRF 通道 | `vectorSearchAllowed` 守卫（既有）+ 单测 |
| 服务端 schema 校验 vs 客户端白名单不一致 | schema 放行 `/api/ai/triage` 返回但客户端丢弃 | 服务端只做形状（`relations` 长度/枚举），客户端做存在性；`docs/api-contract.md` §4 同步写明这一分工 |
| 撤销恢复字段被 human 锁挡住 | 更新路径本就走 `mergeObjectScopedPayload`（尊重锁）| 撤销只回放本次实际写过的 `payload.*`；写前值来自本轮 `getObject` 快照，`blocked_by_human_lock` 不出现（本轮没写锁字段） |

---

## 6. 分期实施计划（每阶段可独立交付、可独立验收）

### P0 —— 候选注入 + `object_id` 更新 + 口语时段表 + attendee 客户端兜底（**不改 prompt 关系契约**）

> **状态：已实施（2026-12-25）**。落地与上表的差异 / 补充说明：
> - 候选块行格式按「`- [object_id] 类型：标题 ｜ 关键字段摘要`」落地（`CANDIDATE_BLOCK_HEADER` 说明块读法），作用域窗口按 **home 全量 / type 仅该 spec / object & search 不注入**（object 作用域已由【当前对象完整信息】给全字段）；单条 ≤140 字、整块 ≤1800 字、命中 top-8 + 每 spec 最近 1 条补位 ≤4、总 ≤10。
> - `buildScopeHint(scope, selectedSpecUrns, target, candidateBlock?)` 增可选第 4 参（另有 `appendCandidateBlock(hint, block)`），空块时与旧调用逐字节一致。
> - `runAITriageForRaw` 新增 `applyAIPartialUpdate` 共用函数（object 作用域与 `items[].object_id` 更新共用同一套 `mergeObjectScopedPayload` + `buildCaptureUpdateOps(action:'supersede', allowNullClear)` + 人工锁）；`object_id` 白名单 = 本次候选 `ids` ∪ object 作用域 target，越界/已删/spec 不符 → 丢弃该 `object_id` 按新建处理并写 `ProcessingRun.output_corrections`（`ProcessingRun.output_corrections?: string[]` 已加入 `packages/core/src/types.ts`）。
> - attendee 兜底：新建 event × 全库 live contact 标题子串唯一命中（同名不唯一跳过、标题 <2 字跳过、长标题遮蔽其前缀）→ `putRelation(attendee, actor_kind:'ai')`；toast 追加「关联参与人：X。」；同批新建 event + attendee 关系走既有 UndoBatch 的 relations 快照/回滚（拒绝时一并删除）。
> - `server/ai/triage.ts` 的 `sanitizeItems` 导出并保留 `object_id` / `temp_id`（非空字符串 ≤64 字，否则丢弃字段）；`/api/ai/triage` 现在也透传客户端 `tz_offset_minutes` / `time_zone`（此前被忽略）。
> - 单测：`src/utils/candidateObjects.test.ts`、`src/utils/timeOfDay.test.ts`、`server/ai/triage.test.ts`（sanitize + prompt 硬规则 12 / object_id 契约）、`src/components/shared/scopeActions.test.ts`（候选块注入）；真实端点：`server/ai/pipeline.test.ts` 的 P0-a/b/c。
> - 浏览器冒烟（临时实例，新 server 代码 + 全新 IndexedDB）：建 contact「郭飞」→ 首页提交「晚上我要跟郭飞聚餐，请提醒我」→ event（`start_at` 19:00 / `reminder_at` 18:00）+ `object_relations` 里 `(event, contact, attendee, ai)`+ toast「…新建日程「跟郭飞聚餐」。关联参与人：郭飞。」；「拒绝」删新建 event 且连带删除其 attendee 关系（不误删其它 event 的关系）；「查看对象」跳转事件详情；无应用层 console 错误。

**目标**：owner 原例能跑通（event 建出来 + 郭飞自动关联），不需要模型学会输出 `relations`。

| 改动文件 | 内容 |
| --- | --- |
| `src/utils/candidateObjects.ts`（新） | `buildCandidateBlock(text, objects, scope, opts) → { block: string; ids: string[] }`；`pickCandidates(...)` 纯函数（词法 top-8 + 补位 ≤4 + 作用域窗口）；`FIELD_WHITELIST`（按 spec）；摘要裁剪；单测 |
| `src/utils/timeOfDay.ts`（新） | `TIME_OF_DAY_TABLE`（§2.2）+ `resolveDefaultStart(text, nowLocal)` + `deriveReminderFromStart(start)`；纯函数 + 单测（含「晚上8点」被明确钟点压过） |
| `src/components/shared/scopeActions.ts` | `buildScopeHint` 增可选参数 `candidateBlock?: string`（或新增导出 `appendCandidateBlock(hint, block)`；不改既有调用语义） |
| `src/App.tsx` | `handleScopeSubmit`：`scopeHint` 之后追加候选块；`runAITriageForRaw`：`data.items[].object_id` 经过白名单校验（`ids` 集合）→ 命中走 `applyAIPartialUpdate`（从 targetObjectId 分支抽出的共用函数），未命中 → 丢弃 + `corrections`；triage 后**客户端兜底 attendee**：对新建 event，用 `parseObjectReferences` 同款「联系人标题/姓名子串命中」在「候选 ∩ contact」里找唯一命中 → `putRelation(attendee, actor_kind:'ai')`（零模型改动） |
| `server/ai/prompt.ts` | 硬规则 12（时段表）；硬规则 8 的返回格式加注「`items[]` 可选 `object_id`（仅当【候选对象】里有的更新）」；`【候选对象】` 块的读法说明 |
| `server/ai/triage.ts` | `sanitizeItems` 保留 `object_id`、`temp_id`（形状：非空字符串、≤64 字） |
| `server/ai/app.test.ts` / `triage.test.ts` | 形状保留 + 无 `object_id` 老响应不变 + 时段表硬规则文案存在 |
| `server/ai/pipeline.test.ts` | 真实端点：`晚上我要跟郭飞聚餐，请提醒我`（注入候选块）→ 断言 event `start_at` 当地 19:00、`reminder_at` 18:00；`item.object_id` 更新用例（候选里给 bill → 断言部分字段更新） |
| 浏览器冒烟 | 种子数据（有联系人郭飞？→ 若无则先建一条 contact）→ home 提交原例 → 断言 event 落地 + `relations` 里 `attendee → 郭飞` + toast 摘要 |

**验收（P0）**：
1. `pnpm check` 全绿；
2. 真实 AI 端点：原例产出 event，`start_at` = 今天当地 19:00、`reminder_at` = 18:00；
3. 真实 AI 端点：带候选块的「改成… / 改到…」能命中 `object_id` 更新已有对象（而不是新建同名对象）；
4. 浏览器：原例后 `event` 详情页 `relations` 出现 `attendee → 郭飞`（用 IndexedDB 检查或 meta 面板）；`relations` store 里 `(event, contact, attendee)` 一行；
5. 无候选（空库）时原例仍建 event（不因缺候选而失败）。

> **验收结果（2026-12-25 实施）**：1 ✅ `pnpm check` 全绿（445 tests，含新增 30+ 条单测与 3 条真实端点用例）；2 ✅ `server/ai/pipeline.test.ts` P0-a（event `start_at` 当地 19:00 / `reminder_at` 18:00）；3 ✅ P0-b（候选 bill → `items[0].object_id` = 该 bill 真实 id，只回传 `amount` 部分更新）；4 ✅ 浏览器冒烟：`object_relations` 有 `(event, contact, attendee, ai)` 一行，「拒绝」时随新建 event 一并删除；5 ✅ P0-c 空库仍建 event。

### P1 —— `relations` 契约 + 多对象 toast 摘要 + 撤销批 + 编排器

**目标**：模型直接输出 `relations[]`；一次输入多对象 + 多关系；可撤销。

| 改动文件 | 内容 |
| --- | --- |
| `packages/core/src/relation-guard.ts`（新） | `RELATION_RULES` 表（§2.3）+ `validateRelation(src, dst, kind, ctx)` 纯函数 + 单测（合法/越界/自环/软删/重复/上限） |
| `src/utils/triagePlan.ts`（新） | `buildTriagePlan({ items, relations, candidates, objects, raw, scope }) → TriagePlan`（步骤数组 + corrections）；纯函数 + 单测（多对象多关系、temp_id 解析、title 兜底、幻觉 ID 降级） |
| `server/ai/prompt.ts` | 新增 §【关系输出契约】（`relations[]` 三形态引用、kind 白名单、attendee 只允许 event→contact、**禁止编造 object_id**、候选里没有就省略关系）；「允许的 spec_urn」event 段落已写「参与人走 relations」（L101）保持；§【示例】加 3 个复合示例（§2.6 a/b/c） |
| `server/ai/triage.ts` | `TriageItem` 增 `object_id? / temp_id?`；`TriageRunResult` 增 `relations?: TriageRelation[]`；`sanitizeRelations`（形状：src/dst 至少一种、kind ∈ 三枚举、≤12、去重）+ `parseTriageRelations`；`app.ts` 响应透传 `relations` |
| `src/App.tsx` | 执行器按 `TriagePlan` 顺序写；`applyAIPartialUpdate` 共用；逐项容错（corrections）；relations 写入（`actor_kind:'ai'`）；toast 摘要（`formatTriageOutputsNotice(outputs, relationSummaries)`）；撤销批（`showNotice` opts + 写前快照 + `softDeleteObject` / 系统恢复写法 / `deleteRelation`）；`ProcessingRun.output_corrections` |
| `src/adapters/indexeddb-repo.ts` | 新增 `deleteRelation(src_id, dst_id, kind)`（`relations` store 需索引或全表过滤；DB 版本不变，仅方法新增） |
| `src/components/shared/scopeActions.ts` | `formatTriageOutputsNotice(outputs, relationSummaries?)`；`RelationSummary` 类型 |
| `src/utils/intentRules.ts` | 4 条复合内置规则（§2.7）+ `secondary_spec_urn` / `relation_kind` 字段 + `buildIntentRulesBlock` 追加行 + 单测 |
| `src/utils/intentRules.test.ts` / `scopeActions.test.ts` | 命中/注入块/摘要格式/一致单测 |
| `server/ai/pipeline.test.ts` | 真实端点：复合示例 a/b/c（+ d）断言 `relations`；`attendee` 越界（event→event）被丢；未知 `object_id` 被丢且无写入 |
| 浏览器冒烟 | 原例 + 例 b + 例 c（已有 bill 更新场景）全流程；撤销按钮点击后对象软删/关系消失/字段回滚；多对象 toast 文案 |

**验收（P1）**：
1. `pnpm check` 全绿（含新的 `relation-guard` / `triagePlan` 单测 ≥ 20 条）；
2. 真实 AI 端点：原例输出 `relations[{kind:'attendee', dst:{object_id: 郭飞}}]`；b 输出 `references → note`；未知 `object_id` → 客户端丢弃 + `corrections`；
3. 浏览器：`relations` store 有 `(event,contact,attendee)`；toast 含「关联 1 条（参与人 郭飞）」；「撤销」8 秒内可点且生效（event 软删、attendee 行删除、修改的 bill 字段回滚到写前值）；
4. 幂等：重复提交同一句 → 不产生重复 relation（`putRelation` 幂等）。

### P2 —— 用户画像/记忆摘要 + 语义候选（RRF）+ `requires_confirmation` / `low_confidence`

| 改动文件 | 内容 |
| --- | --- |
| `src/utils/assistantProfile.ts`（新） | `buildProfileSummary(objects, relations)` ≤300 字符（7 天类型分布 / 标签 top5 / 常用联系人 top3）；纯派生 |
| `src/utils/candidateObjects.ts` | 语义通道：词法命中 <3 时 `semanticRecall` + `fuseSearchResults`（RRF k=60）；`local_only` 守卫单测 |
| `src/App.tsx` | 确认卡（`requires_confirmation` → 不写任何东西，弹确认 UI，确认后走同一执行器）；`low_confidence` → notice 追加「AI 不确定」 |
| `server/ai/prompt.ts` | `requires_confirmation` / `low_confidence` 何时给 true 的硬规则；画像块读法 |
| 测试 | 确认卡渲染/取消（原样不写库，只写 raw + run）；语义候选 mock retriever（`semanticRecall.test.ts` 风格）；`profile` 纯函数单测 |

**验收（P2）**：真实端点 `low_confidence` 命中（模糊时间）→ notice 带「AI 不确定」；`requires_confirmation` 命中（4 条关系）→ 无写入、确认卡可见；确认 → 执行；取消 → 无对象变化。语义召回通道开关开启且有 `local_only` 对象时，`local_only` 不出现在候选块里。

---

## 7. 待 coordinator 确认的决策点（最多 3）

| # | 决策点 | 备选 | 建议 |
| --- | --- | --- | --- |
| **D1（已裁决 a）** | **关系撤销需要在 `indexeddb-repo` 新增 `deleteRelation`（当前 `repository` 只有 `putRelation` / `listRelations`，`relations` store 无删除路径）** —— 是给 relations store 加「物理删」方法，还是用「写一条墓碑关系」/或干脆 P1 撤销只做「新建对象软删 + 更新字段回滚」而**不**撤关系？ | (a) 新增 `deleteRelation`（最简、DB 版本不变）；(b) 不撤关系（撤销不彻底）；(c) 关系墓碑 kind（污染 `RelationKind`） | **(a)** 新增 `deleteRelation`，仅 P1 用，同步在 `docs/schema-contract.md` §命名约定 mentions 该方法的语义（store 层能力，不改 schema） |
| **D2（已裁决：实现 30s 拒绝撤销，见 §3.4 已落地）** | **「30s undo batch」编写 ADR 时尚不存在**（无 undo 实现，只有 5s 只读 notice）。是本 ADR 新建一个撤销机制（P1，notice 带「撤销」按钮，8s 窗口），还是先不建、等 owner 确认时间窗？ | (a) P1 建（8s 按钮 + 写前快照）；(b) 本次不做撤销，只做多对象 toast；(c) 真做 30s 计时 + 持久化撤销栈 | **(a)**：P1 落地「8 秒可点撤销」，不引入 store、不做 30s 计时；若 owner 明确要 30s 再在 P2 加计时器（同机制加 `durationMs`） |
| **D3** | **`requires_confirmation` 的用户取消路径用哪个 `RunStatus`**（枚举只有 `pending|running|succeeded|failed`） | (a) `failed` + `error_message:'用户取消'`（不改枚举）；(b) 新增 `cancelled` 枚举值（改类型 + 全量消费方）；(c) 不写 run（不推荐，审计缺失） | **(a)**：不破坏枚举，`output_corrections` 记 `user cancelled confirmation`；P2 时若 owner 要区分展示再加 `cancelled` |

（若 D1/D2/D3 与 coordinator 判断不同，实施 worker 以 coordinator 的裁决为准；本文 §3.4 的撤销设计与 §2.1.3 的取消语义按裁决调整。）

---

## 8. 附：现状证据速查（file:line）

| 缺口 | 证据 |
| --- | --- |
| 返回格式只有 items+answer | `server/ai/prompt.ts:23`、`server/ai/prompt.ts:106-231`（`TRIAGE_RESPONSE_SCHEMA`）、`server/ai/triage.ts:26-31`、`:44-56` |
| `items[]` 无 object_id/temp_id | `server/ai/triage.ts:271-297` `sanitizeItems` |
| 无候选对象注入 | `src/components/shared/scopeActions.ts:209-240` `buildScopeHint`；`src/App.tsx:1749-1758` |
| 事后按标题猜 | `src/App.tsx:1219-1231`、`packages/core/src/capture-router.ts:118-176` |
| 关系只写 references | `src/App.tsx:708-727` `writeReferenceRelations`、`src/App.tsx:1878-1898` 双链 |
| attendee 零写入 / 零展示 | `packages/core/src/types.ts:19`（类型）、`packages/spec/schemas/event.v1.json:5`、`server/ai/prompt.ts:101`；`src/components/ObjectMetaPanel.tsx:137-145` 只过滤 references |
| 多对象无编排 / 无关系摘要 | `src/App.tsx:1217-1371`（逐 item 独立，`for` 循环始于 L1217）、`src/components/shared/scopeActions.ts:479-504` `formatTriageOutputsNotice` |
| 无 undo | `grep -rn undo src` 空；`src/App.tsx:508-514` `showNotice` 5s；`src/App.tsx:3040-3057` notice 只带关闭按钮 |
| 无时段表 | `server/ai/prompt.ts:13-17`（硬规则 2/4）、`:31-34` 硬规则 10；无「晚上 → 19:00」 |
| 规则库 10 条单 spec、无复合 | `src/utils/intentRules.ts:49-192`、`:20` `spec_urn?: string`、`:302-318` `buildIntentRulesBlock` |
| 检索已就绪未接 AI | `packages/core/src/search-index.ts:38-56,168-226`；`src/adapters/indexeddb-repo.ts:803-849`；`src/utils/semanticRecall.ts:18-59`；仅 `src/App.tsx:1660-1686`（search 作用域）用 |
| 契约红线位置 | `server/ai/prompt.ts:47-55`（跨对象意图 = 只给命令句式）；`docs/adr/004-ai-orchestration.md` §2.2 |
| 测试落点 | `server/ai/triage.test.ts:13-194`；`server/ai/pipeline.test.ts:78,157,403-547`；`src/utils/intentRules.test.ts`；`src/components/shared/scopeActions.test.ts` |
