# ADR-011：问答来源引用（answer = { text, citations? }）与回答卡片「依据」区块

- 状态：Accepted（已实现，2026-12-25）
- 代码依据：
  - `packages/core/src/types.ts`（`AnswerCitation` / `AnswerPayload`）
  - `packages/core/src/answer-citations.ts`（`sanitizeAnswer` / `sanitizeAnswerCitation` / `filterAnswerCitations` / `describeAnswerCitations` / `answerTextOf`）
  - `packages/core/src/answer-citations.test.ts`（形状兼容、上限、白名单过滤、审计摘要）
  - `server/ai/triage.ts`（`parseTriageAnswer` = `sanitizeAnswer`；`TriageRunResult.answer?: AnswerPayload`）、`server/ai/agent.ts`（`parseAgentAnswer` = `sanitizeAnswer`）
  - `server/ai/prompt.ts`（回答引用与只读红线规则、schema 描述）
  - `src/utils/answerDisplay.ts`（`collectAnswerAllowedIds` / `resolveClientAnswer` 客户端统一解析）
  - `src/App.tsx`（`runAITriageForRaw` / `runAIAgentForRaw` 的 answer 解析、白名单过滤、`scopeAnswer` 回答卡「依据」区块与调试日志）
  - `src/utils/agentOrchestrator.ts`（agent 回路 answer 保持 `AnswerPayload` + 跨轮 citations 合并）
- 关联：`docs/adr/004-ai-orchestration.md`（§2 object 作用域 `answer` 契约）、`docs/adr/007-assistant-agent.md`（agent 工具与观察回路）、`docs/adr/008-server-side-persistence.md`（`output_corrections` 审计）、`docs/adr/009-ai-debug-log.md`（调试日志）、`docs/api-contract.md`（`/api/ai/triage`、`/api/ai/agent`）
- 日期：2026-12-25

---

## 0. 问题

owner 要求：AI 回答对象数据相关问题时，要能看出「这个回答依据了哪些对象、哪些字段」，并且点击可跳回来源对象；同时不能把模型编造的来源当真来源。

此前 `answer` 是纯字符串（`answer: string`）：

- 回答里的数值 / 日期没有可追溯来源，用户只能自己回看对象；
- 模型若在正文里写「根据账单……」也无法验证；
- 未来若模型幻觉出一个不存在的 `object_id`，只靠正文无法拦截。

## 1. 契约（两态兼容）

`answer` 的对外契约（triage / agent 共用）：

```ts
type Answer = string | {
  text: string;
  citations?: Array<{
    object_id: string;   // ≤64 字；客户端必须命中白名单才保留
    spec_urn: string;    // ≤64 字
    title?: string;      // ≤80 字（超出截断）
    fields?: string[];   // ≤12 项，每项 ≤64 字
  }>;
};
```

- **字符串**（旧形状）= 只有正文，完全兼容旧模型 / 旧端点；
- **`{ text, citations? }`** = 正文 + 对象数据来源引用；
- 顶层 `citations` 缺失 / 为空 / 全部非法 → 响应等价于 `{ text }`（不输出空数组字段）。

## 2. 服务端只做形状清洗

`server/ai/triage.ts` 与 `server/ai/agent.ts` 共用 `packages/core/src/answer-citations.ts:sanitizeAnswer`：

- 字符串 → 去首尾空白，非空才保留；
- 对象 → `text` 必须是非空字符串（否则整个 answer 视为缺失）；`citations` 逐项经 `sanitizeAnswerCitation`：`object_id` / `spec_urn` 缺一或超长即丢弃该条，`title` 截断到 80 字，`fields` 去重、丢弃超长、最多 12 项；
- 不合法 / 空 answer → `undefined`，响应里省略 `answer`；
- **服务端不存对象、不做存在性校验**（与 ADR-006 §2.1.1 `object_id` 分工一致）；服务端只负责形状清洗，白名单校验只在客户端。

> Gemini 不支持 `oneOf`，因此 prompt / response schema 的 `answer` 仍声明为 `string`，并在描述与 system instruction 里说明 `{ text, citations }` 形状，由服务端清洗层落地。

## 3. 客户端白名单过滤（安全边界）

`filterAnswerCitations(citations, allowedIds)`（纯函数）与 `resolveClientAnswer(raw, allowedIds)`（客户端入口）：

- **allowedIds = 候选对象 ids ∪ object 作用域当前对象 id ∪ 本轮新建/更新对象 id**；
  - triage 路径：`options.candidateIds` ∪ `options.targetObjectId` ∪ 本轮 `outputs` / `createdIds`；
  - agent 路径：`input.candidateIds` ∪ `input.targetObjectId` ∪ `plan.createdIds` ∪ `plan.outputs` 对象 ids；
- `object_id` 命中白名单才保留；越界 id 一律丢弃，绝不渲染成可点击来源；
- 越界引用生成一条 ≤120 字的审计说明（含 object_id），并入 `ProcessingRun.output_corrections`（`pushCorrection` → 调试日志 `noteCorrection`）；
- 同一 `object_id` 只保留第一条（回答卡一行一个来源）；
- 非法形状的 citation 在 `sanitizeAnswer` 阶段已丢弃，不进入白名单判定。

客户端所有 answer 读取路径都走同一条链路：

- `runAITriageForRaw`：`sanitizeAnswer(data.answer)` 取正文 → 本轮 outputs 确定后 `resolveClientAnswer(...)` 过滤 citations；
- `runAIAgentForRaw`：首轮响应与观察回路 `requestPlan` 每轮响应都 `sanitizeAnswer(json.answer)`，`agentOrchestrator` 以 `AnswerPayload` 跨轮累积（正文去重拼接、citations 按 object_id 去重），最终由 App 统一白名单过滤；
- toast / 文案 / 回答卡正文都取 `answer.text`（不存在直接假设 `answer` 为 string 的分支）。

## 4. 只读红线（prompt 硬规则，与「主动规划」同级）

`TRIAGE_SYSTEM_INSTRUCTION` 与 `AGENT_SYSTEM_INSTRUCTION` 增加【回答引用与只读红线】：

- 回答类输出在 `answer` 给 citations；citations 的 `object_id` 只能逐字来自【候选对象】块或【当前对象完整信息】，块里没有的对象一律当不存在，禁止编造 id；没有依据就只返回字符串正文；
- 涉及密码 / 验证码 / 私钥、证件号、银行卡号 / CVV、医疗结论、法律结论、财务敏感数据，或用户明确说「只问我 / 别记下来 / 不要保存」时：
  - **只返回 `answer`，`items` / `steps` 必须为空数组 `[]`**，不得新建或修改任何对象；
  - 此类回答不给 citations 指向敏感字段（可以只说明结论，或引用对象标题而不引用 `fields`）。

客户端对此红线不额外拦截用户正常提交（红线由模型遵循 prompt + 客户端白名单防止虚假引用；纯问答本就不写库）。

## 5. 回答卡 UI（`scopeAnswer`）

- `scopeAnswer` state 增加 `citations?: AnswerCitation[]`；仅存已过滤后的引用；
- 在正文下方渲染「依据」区块（仅当 `citations.length > 0`）：
  - 每行 = 类型徽标（`getSpecLabel(spec_urn)`）+ 标题（citation.title → 本地对象标题 → object_id 回退）+ 命中字段 chips（`fields`）；
  - 整行可点击 → `openObjectById(object_id)` 跳转到来源对象详情；
  - 无 citations 时不渲染该区块；
- agent 路径在 object 作用域返回 answer 时同样设置回答卡（含引用与 `changedSummary`）；非 object 作用域仍按 notice 展示 `answer.text`。

## 6. 调试日志（ADR-009 延伸）

- `noteResponse({ answer }).answer` 记 `answer.text`（截断 2000 由既有日志限制处理）；
- 新增一条 `noteStep`：`describeAnswerCitations(filtered, dropped)` 的单行摘要，例如
  `回答引用 1 条（OpenAI 会员续费）；丢弃 1 条越界引用`；没有引用且没有丢弃时不写空行；
- 越界引用同时以 `noteCorrection` 进入调试日志（与 `output_corrections` 同源）。

## 7. 测试

- `packages/core/src/answer-citations.test.ts`：字符串 / 对象 / 非法形状兼容、上下限截断、白名单过滤、越界审计、`describeAnswerCitations`；
- `src/utils/answerDisplay.test.ts`：客户端 `collectAnswerAllowedIds`（候选 ∪ 当前对象 ∪ 新建/更新）与 `resolveClientAnswer`（保留 / 丢弃 / corrections / debugSummary / 非法输入容错 / 去重）；
- `src/utils/agentOrchestrator.test.ts`：`executeAgentPlan` 保留 `{ text, citations }`，`executeAgentLoop` 跨轮合并 answer 与 citations；
- `server/ai/triage.test.ts`：`parseTriageAnswer` 形状清洗（不含存在性校验）；prompt 规则断言；
- 真实端点用例（`server/ai/pipeline.test.ts`，端点不可达 `t.skip`）：object 作用域提问 → `answer.text` 非空；若返回 citations，每个 `object_id` 都在 allowedIds（候选 ∪ 当前对象）内。
