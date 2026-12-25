# ADR-014：反馈驱动的偏好学习（从调试日志反馈提炼 → 用户确认 → 注入 prompt）

- 状态：Accepted（已实现，2026-12-26）
- 代码依据：
  - `packages/core/src/preference-learning.ts`（纯函数内核：候选校验 / 离线聚类 / 合并 / 采纳 / prompt 块）
  - `packages/core/src/types.ts`（`AiDebugLog.context.preference_ids`，只增字段）
  - `packages/core/src/ai-debug-log.ts`（`context.preference_ids` 清洗 + 导出字段说明）
  - `server/ai/preferences.ts`（真实模型提炼：入参清洗 / 白名单校验 / 解析）
  - `server/ai/app.ts`（`POST /api/ai/preferences/distill`）
  - `src/services/aiClient.ts`（`distillPreferences` + `PreferenceDistillError`）
  - `src/utils/assistantPreferences.ts`（meta 读写 / 注入上下文 / 提炼两条路径）
  - `src/utils/aiDebugLog.ts`（`notePreferenceIds`：回填当轮实际注入的偏好 id）
  - `src/features/settings/PreferenceLearningPanel.tsx`（设置页面板）
  - `src/features/SettingsView.tsx`、`src/App.tsx`（装配 + `handleScopeSubmit` / `handleReparseRaw` 注入）
  - 测试：`packages/core/src/preference-learning.test.ts`、`server/ai/preferences.test.ts`、`src/utils/assistantPreferences.test.ts`
- 关联：`docs/adr/009-ai-debug-log.md`（数据来源：用户反馈日志）、`docs/adr/004-ai-orchestration.md`（`scopeHint` / `rules_hint` 提示分层）、`docs/adr/007-assistant-agent.md`（agent 路径同样每轮注入）、`docs/api-contract.md`（§2 新增 distill 路由）、`docs/adr/008-server-side-persistence.md`（meta 复用 `/api/repo/meta/:key`）
- 日期：2026-12-26

---

## 0. 问题与目标（owner 原话）

> 「偏好注入我觉得有点像根据用户行为进行自我学习，现阶段就像是增加的调试功能一样，我会给你操作以及相应结果反馈，然后你根据其中进行学习提升」

拆成三条可执行的约束：

1. **数据来源是「操作 + 结果反馈」**：不是从对象内容里偷偷推断画像，而是从 AI 调试日志（ADR-009）里用户亲自标的三态（👍 还行 / 👎 不对 / 🤔 不确定）和亲手写的问题说明（`feedback.note`）里提炼。
2. **现阶段它是个调试/可控功能**：提炼出来的东西**默认不生效**——是「候选」，用户逐条勾选「采纳」后才写入并注入。
3. **学习是为了下次少犯同样的错**：偏好只影响提示词（每轮上下文注入），不自动改任何对象、不写死进服务端全局 prompt。

明确*不*做的事（为什么不做自动画像）：

- 自动画像（从对象内容统计用户习惯）无法被用户审计，也容易被一次误判永久污染；
- 自动写入 prompt 常量会跨会话 / 跨用户泄漏，且用户无法撤销；
- 「模型自己觉得该怎么改」不是证据——本设计只把**用户写下的话**当证据。

---

## 1. 决策

1. **纯函数内核 + 三个数据形状**（`packages/core/src/preference-learning.ts`）：
   - `AssistedPreference`：已入库的偏好条目（`id / kind / text / evidence_log_ids / confidence / enabled / created_at / updated_at`）；
   - `PreferenceCandidate`：尚未采纳的候选（模型或离线聚类产出，无 `id / enabled`）；
   - `PreferencePromptSelection`：注入块 + 实际注入 id 列表 + 被截断 id 列表。
2. **仓储零新增**：偏好存在既有 meta（`assistant_preferences`），走 `/api/repo/meta/:key`，不新增 store / DB 版本 / 路由。为什么：偏好是单用户、小体积、可整体覆盖的旁路数据，和 `ai_settings` / `intent_rules` 同级别。
3. **提炼两条路，都不自动写入**：
   - **模型提炼**（默认）：客户端把带反馈的日志裁剪成最小证据（用户输入 + 三态 + 说明 + 作用域/路径 + 产出摘要，**不含对象全文**）→ `POST /api/ai/preferences/distill` → 服务端真实模型归纳 → 形状清洗 + `evidence_log_ids` 白名单校验 → 返回候选。
   - **离线聚类**（兜底）：`groupFeedbackByPattern` 纯函数按关键词场景聚类，直接沿用用户原话当候选文本，不调模型。
   - 两条路都只产出候选，**`enabled: false`**。
4. **确认机制 = 逐条采纳**：设置页候选卡片默认全部不勾选；「采纳选中」→ `adoptPreferences` 按 text 合并（并集证据 + 提升 confidence）后**只把被采纳的条目**置为 `enabled: true` 并写 meta。
5. **注入位置 = 每轮上下文**：`handleScopeSubmit`（含 agent 分支）与 `handleReparseRaw` 在 `buildScopeHint(...)` / `buildIntentRulesHint(...)` 之后追加 `【偏好】` 块（≤300 字，按 confidence 降序截断）。**不**改 `server/ai/prompt.ts` 的 `TRIAGE_SYSTEM_INSTRUCTION`，避免偏好跨会话 / 跨用户污染。
6. **可追溯**：调试日志 `context.preference_ids` 记录当轮**实际注入**的偏好 id（300 字上限外的不会出现），设置页每条偏好可展开「依据哪几条反馈」并跳转到对应日志。
7. **可撤销**：任一条目可关开关（立即从下一轮 prompt 消失）/ 改文本 / 删除；删除不影响对象，也不删除日志。
8. **失败绝不编造**：端点不可达 / 非法 JSON → 502 `upstream_error`（客户端提示「提炼失败，请稍后」）；没有可用反馈证据时服务端**不请求模型**，直接返回空候选。

---

## 2. 数据模型

```ts
// packages/core/src/preference-learning.ts
export type AssistedPreferenceKind =
  | 'naming' | 'format' | 'scope' | 'timing' | 'tone' | 'routing';

export interface AssistedPreference {
  id: string;
  kind: AssistedPreferenceKind;
  text: string;                       // ≤120 码点，中文祈使句
  evidence_log_ids: string[];          // ≤20 条，指向 ai_debug_logs.log_id
  confidence: 1 | 2 | 3;               // 1 偶发 / 2 多条一致 / 3 反复或亲手确认
  enabled: boolean;                    // 默认 false：提炼 ≠ 采纳
  created_at: string;
  updated_at: string;
}

export interface PreferenceCandidate {
  kind: AssistedPreferenceKind;
  text: string;
  evidence_log_ids: string[];
  confidence?: 1 | 2 | 3;
}

export const ASSISTED_PREFERENCE_LIMITS = {
  text: 120,        // 单条偏好文本
  promptBlock: 300, // 注入块总字数
  evidence: 20,     // 单条偏好的证据上限
  list: 50,         // 偏好条数上限
} as const;

export const ASSISTED_PREFERENCES_META_KEY = 'assistant_preferences';
```

调试日志只增一个可选字段（向后兼容，缺省 = 未记录）：

```ts
export interface AiDebugLog {
  // …
  context?: {
    candidates?: string[];
    spec_urn?: string;
    object_id?: string;
    /** ADR-014：当轮实际注入提示词的偏好 id。 */
    preference_ids?: string[];
  };
}
```

---

## 3. 提炼链路

```
设置页点「从反馈提炼」
  → collectDistillFeedbackLogs(aiDebugLogs)         // 只取 verdict∈{wrong,unsure} 且 note 非空
  → POST /api/ai/preferences/distill { feedback_logs }
      → sanitizeDistillLogs                        // 服务端再洗一遍形状 + 去重 + 限 50 条
      → 0 条可用证据 → 直接返回空候选（不调模型）
      → provider.complete(system_instruction, temperature: 0, json_object)
      → parseDistillResponse                       // 未知 kind / 空文本 / 超 120 字 / 无证据 / 证据越界 → 丢弃
  → sanitizePreferenceCandidates(响应, { allowedLogIds })  // 客户端二次校验白名单
  → 候选卡片（全部不勾选）
  → 用户勾选 → adoptPreferences(existing, chosen)   // 合并证据 + 只启用被采纳项
  → saveAssistedPreferences → meta `assistant_preferences`
```

模型提示词约束（`PREFERENCE_DISTILL_SYSTEM_INSTRUCTION`）：只归纳 `note` 明确指向的行为差异；一句话、≤120 字、中文祈使句；`evidence_log_ids` 必须逐字复制入参 `log_id`，不许编造、不许空数组；归纳不出就返回空数组。

**为什么不把整条日志丢给模型**：日志里有用户输入原文（可能含隐私）与对象产出摘要。入参裁剪到「输入 400 字 / 说明 400 字 / 产出 4 行 × 140 字」，且明确排除 `payload`、`created_ids`、`payload_chars`；服务端测试断言序列化后的入参里不出现这些字段。

---

## 4. 注入链路（每轮，≤300 字）

```ts
const preferenceContext = buildPreferenceContext(assistantPreferences); // selectPreferencesForPrompt
debugRecorder.notePreferenceIds(preferenceContext.ids);                 // 追溯：实际注入的 id
const scopeHint = withPreferenceBlock(rulesHint, preferenceContext.block);
```

- 只取 `enabled === true` 且文本合法的条目；
- 排序：confidence 降序 → 证据条数降序 → 原顺序；
- 逐条累加（含 `【偏好】` 标题行），一旦下一条超过 300 字即停止，余下记入 `skippedIds`；
- 空块时 `withPreferenceBlock` 原样返回基础提示（调用方无分支、不留多余换行）。

注入点（两处，三路）：

| 路径 | 注入字段 |
| --- | --- |
| `handleScopeSubmit` → 单轮 triage | `scopeHint`（`scopeHintBase` + 意图规则块 + `【偏好】`） |
| `handleScopeSubmit` → agent 分支（ADR-007） | `scopeHint`（`buildScopeHint` + `【偏好】`）；`rulesHint`（意图规则 + `【偏好】`） |
| `handleReparseRaw`（历史重解析） | `runAITriageForRaw({ scopeHint: 偏好块 })` |

服务端 `prompt.ts` 的 system instruction 常量**保持不含用户偏好**——偏好是「这一轮、这个用户」的上下文，不是全局规则。

---

## 5. 可追溯与撤销

- **追溯**：偏好 → `evidence_log_ids` → `ai_debug_logs` 行（设置页「依据」展开显示那条反馈的说明与时间）；回答 → 日志 `context.preference_ids` → 当轮用了哪几条偏好。
- **撤销**：
  - 关开关：下一轮 prompt 立刻不含该条（`enabled: false` 立即持久化）；
  - 改文本：`updatePreferenceText`（折叠空白 + ≤120 字截断）；
  - 删除：`removePreference`（只删偏好，不动日志与对象）；
  - 清空日志：偏好还在，但「依据」展开会显示「（这条反馈已删除）」，用户可据此自行决定删不删偏好。
- **不会发生的事**：偏好永远不写对象字段、不写 schema、不参与同步、不影响检索。

---

## 6. 测试与验收

- `packages/core/src/preference-learning.test.ts`：prompt 块 ≤300 字硬断言、confidence 降序截断、重复文本合并证据 + 置信度提升、证据白名单越界整条丢弃、meta 脏数据清洗、手写/开关/编辑/删除。
- `server/ai/preferences.test.ts`：形状清洗（👍 不作证据、对象全文不上行）、非法 JSON 抛错、证据白名单、空数组 / 无可用证据 → 200 空候选且不调模型、上游 5xx → 502 `upstream_error`（响应无 `preferences`）、真实端点用例 skip 约定（不 mock、不伪造）。
- `src/utils/assistantPreferences.test.ts`：meta 读写与清洗、注入上下文 id、`collectDistillFeedbackLogs` 不上传对象全文、离线聚类。
- `docs/api-contract.md` 记录新路由；`docs/schema-inventory.md` 不变（无新 store）。

## 7. 后续（不在本期）

- 候选按 (kind, 语义) 做语义级去重（当前是文本归一化去重）；
- 「偏好命中统计」：用 `preference_ids` 统计某条偏好出现后 👎 率是否下降，用来建议用户删掉无效偏好；
- 偏好分作用域（home / type / object）而非全局注入——本期刻意保持全局 + 300 字上限，避免提示词膨胀。
