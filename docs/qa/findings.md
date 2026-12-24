# 拾光 QA 实跑结果与缺陷清单（Findings）

- 日期：2026-12-24
- 基线：main `11e3d87` + **本轮工作区未提交改动**（见 §6；按 coordinator 要求保留在工作区、不提交、不回滚，供评审）
- 环境：`http://localhost:3000`（`pnpm dev` 运行中），真实 AI 端点 `llm-api.fuxinsoft.cn · glm-5.x-fx`（当日 429/503 频发）
- 关联：`docs/qa/test-plan.md`（用例矩阵）、`docs/qa/scripts/`（可重复执行脚本）、`docs/qa/run-output/`（原始 JSON/日志/截图）

## 1. 结论摘要

| 维度 | 数量 |
| --- | --- |
| 仓库自动测试 `pnpm test` | 355 条：**349 pass / 6 skip / 0 fail**（skip = 真实 AI pipeline 用例，上游 429/503 自动 skip） |
| `pnpm check`（tsc + test + vite build） | **全绿** |
| QA 离线意图套件（55 例：确定性命令 + 真实 AI 兜底） | **36 PASS / 0 FAIL / 19 SKIP**（19 例需真实 AI，当日端点 429/503 → SKIP，未 mock） |
| QA 浏览器 E2E（15 例，真实 Chromium + 真实 IndexedDB + 真实 AI） | **13 PASS / 0 FAIL / 2 SKIP**（2 例依赖真实 AI） |
| 本轮定位缺陷 | **Blocker 4 / Major 7 / Minor 4**，其中 Blocker 4 + Major 4 已在工作区修复并有单测，其余列为待排期优化 |

**owner 反馈核心结论**：「合并两个账单」做不了不是模型偶发，而是**整条链路都没有「合并」这个能力**：
1. `/api/ai/triage` 输出契约只有 `items[].spec_urn + payload`（字段写入）+ 顶层 `answer`，**无法表达「合并 / 删除 / 转类型」动作**；`TRIAGE_SYSTEM_INSTRUCTION` 也没有这类语义。
2. 客户端确定性命令（`parseLocalObjectCommand` + 各 `features/*/scopeHandler.ts`）只有「状态 / 追加备注 / 子任务 / 标记已付 / 改金额 / 提醒 / 成熟度」等字段级命令，**没有 merge / delete / convert**。
3. `ScopeActionContext` 只有 `patchObject / patchObjectFields / createObject`，**没有软删或合并原语**；`App.tsx` 的 `handleSoftDelete` 只接了 UI 删除按钮，未接命令链路。
4. 对象作用域（详情页）上下文只有 `[target]`，AI 与命令都看不到「另一条」；详情页 scope hint 还明确「禁止新建对象」，于是模型只能**改写当前对象字段并在 answer 里声称已合并**（典型幻觉），或输出缺 title 的新 item 被客户端当新对象创建。

## 2. 缺陷清单（按严重级）

> 「根因定位」给出修复前代码位置与行号（基线 11e3d87）：`文件:行`；括号内为本轮修复后位置（工作区未提交）。

### Blocker

#### QA-B01 · 合并/去重意图全链路缺失（owner 反馈）
- 严重级：**Blocker**
- 现象：类型页说「把「OpenAI会员续费」和「OpenAI 会员续费」合并成一条」→ 两条仍在，甚至**新建第三条**；详情页说「把这条合并到「OpenAI会员续费」」→ 只给当前对象设了个续费提醒；「这个和另一条…是重复的，合并一下」→ 只往 notes 追加一句「已合并为一条」，另一条仍在。
- 复现：`run-offline.ts M-01…M-07`（`docs/qa/run-output/offline-M-0*.json` 保留修复前 AI 原始返回）；浏览器 `run-browser.mjs E2E-01/02/09`。
- 期望 vs 实际：
  - 期望：保留一条（字段并集、notes 追加、tags 并集、lineage 保留），另一条软删可恢复；不新建。
  - 修复前实际（AI 健康窗口实测，`glm-5.x-fx`）：
    - M-01：`items:[{spec bill, payload {title:"OpenAI会员续费", amount:0, notes:"合并…为同一条账单；金额、下次扣款日待补充"}}]`，`answer:"已将两者合并为一条账单"` → 客户端 `routeCapture` 判 `new` → **新建第三条 amount 0 的账单**。
    - M-02：`items:[{payload:{reminder_at:"2027-01-20T09:00:00+08:00"}}]`，answer 说「已为…设置续费提醒」→ 与合并无关。
    - M-03：`items:[{payload:{notes:"…；与另一条 OpenAI 会员续费重复，已合并为一条"}}]`，answer「另一条重复记录可删除」→ 只有文案，无动作。
    - M-04（待办）：`items:[{payload:{title:"待办",status:"open",…}}]` → 幻觉默认值，未合并。
    - M-05（首页）：AI 直接新建一条 bill（title 仍待补充）。
- 根因定位：
  1. `server/ai/prompt.ts:87-104`（`TRIAGE_RESPONSE_SCHEMA.items` 只有 `spec_urn/tags/payload`，无 action/target）；`TRIAGE_SYSTEM_INSTRUCTION` 无合并/去重/删除语义。
  2. `src/App.tsx:1514 handleScopeSubmit`：`runScopeActionHandlers` → `parseLocalObjectCommand` → 直接进 AI；中间没有 lifecycle 分支。
  3. `src/components/shared/scopeActions.ts:352 parseLocalObjectCommand`（基线）：仅 状态/追加备注/子任务。
  4. `src/features/bill/scopeHandler.ts:218 handleBillObjectCommand`（基线）：仅 已付/改金额/提醒。
  5. `src/App.tsx:1451 buildScopeContext`（基线）：object scope `objects = [target]`，无同类兄弟对象可找。
  6. `ScopeActionContext`（基线 `scopeActions.ts:45-76`）无 `mergeObjects` / `softDeleteObject` 原语。
- 本轮修复（工作区）：新增 `src/components/shared/objectCommands.ts`（`*` 最低优先级 handler：合并/去重/删除/转类型）+ `scopeActions.ts` 纯解析/合并函数（`parseMergeCommand:595`、`parseDeleteObjectCommand:671`、`parseConvertCommand:704`、`mergeObjectPayloads:754`、`findObjectsByTitle`、`normalizeObjectTitle`）+ `ScopeActionContext` 新可选原语（`allObjects:63`、`mergeObjects:68`、`softDeleteObject:70`）+ `App.tsx:2075 softDeleteObject` / `:2102 mergeObjects`（人类 op、字段并集、`raw_entry_ids` 并集、`related_to` 关系、源软删、墓碑 reason 可追溯）。验证：离线 M-01…M-07 全 PASS，浏览器 E2E-01/02/09 PASS。

#### QA-B02 · 删除/取消意图缺失且会造垃圾对象
- 严重级：**Blocker**
- 现象：
  - 详情页「删除这个账单」→ AI 只把 `status` 改成 `cancelled`（未软删，账单仍在列表）。
  - 类型页「删除「房租」这条账单」→ AI 返回 `payload:{status:"cancelled"}` **不带 title** → `routeCapture` 无法匹配 → **新建一条 title=「待办/房租」的垃圾对象**。
  - 首页「删掉「提交周报」这个待办」→ AI 返回 `payload:{status:"cancelled"}` + title「待办」→ 新建垃圾待办。
- 复现：`run-offline.ts D-01/D-03/D-05`（离线 JSON 保留 AI 原始 items）；浏览器 `E2E-07`。
- 期望 vs 实际：期望写入 `deleted_at` 软删墓碑（可恢复）并移出检索；实际只改状态或新建对象。
- 根因定位：`scopeActions.ts parseLocalObjectCommand`（基线）无删除支；`objectCommands` 不存在；`bill/scopeHandler.ts handleBillObjectCommand` 无取消订阅支；`App.tsx runAITriageForRaw`（`src/App.tsx:1188 routeCapture`）只按 title 相似度路由，AI 给缺 title 的 payload 必然 `new`。
- 本轮修复：`objectCommands.ts planLifecycleCommand`（对象作用域 `useCurrent`/标题匹配；类型/首页按归一化标题匹配；未命中返回**受控提示**而不是落 AI 建对象）；`bill/scopeHandler.ts:329` 取消订阅支（`不续费/取消订阅/退订` → cancelled + auto_renew=false + reminder=null，排在提醒分支之后避免吞「取消提醒」）；`todo/scopeHandler.ts` 「取消这个待办」+ `scopeActions.ts` 「取消这个待办/账单」→ cancelled。验证：D-01…D-05 PASS，E2E-07 PASS。

#### QA-B03 · 批量指令（「两条都…」「所有未付账单…」）只改一条或造多条垃圾
- 严重级：**Blocker**
- 现象：
  - 类型页「把两条 OpenAI 会员续费都标记为已付」→ 改造前基线 `bill/scopeHandler.ts` 的 `paidMatch` 只 `fuzzyMatchBillTitle` 单条，**只标了其中一条**（且 `OpenAI会员续费` 与 `OpenAI 会员续费` 有空格差异，归一化不处理）。
  - 「把所有未付账单标记为已付」→ AI 返回 3 个 `{spec bill, payload:{status:"paid"}}`（无 title）→ `routeCapture` 将**新建 3 条垃圾账单**（离线 `offline-B-02.json` 的 `branch.created` 3 条）。
- 复现：`run-offline.ts B-01/B-02/B-03`；浏览器 `E2E-08`。
- 期望 vs 实际：期望命中的多条都更新（或全部未付）；实际更新 1 条 / 产出 3 条新建。
- 根因定位：`src/features/bill/scopeHandler.ts:203-232`（基线单条 paidMatch）；`src/features/bill/billUtils.ts:154 fuzzyMatchBillTitle` 仅单条且按原始字符串比较（空格敏感）；`App.tsx:1188 routeCapture` 对无 title item 兜底 `new`。
- 本轮修复：`billUtils.ts fuzzyMatchBillTitles`（归一化多匹配）；`bill/scopeHandler.ts:203` 批量分支（「把(这)?(两|三|N)条? X 都标记为已付」「把所有/全部/未付 账单标记为已付」）；离线 B-01/02/03 PASS，E2E-08 PASS（3/3 paid）。

#### QA-B04 · 转类型（账单→待办、灵感→任务）缺失，AI 用字段改写冒充
- 严重级：**Blocker**
- 现象：详情页「把这条账单转成待办」→ AI 只给账单写 `reminder_at` + notes「…已设为待办跟进，到期当天 09:00 提醒」，answer 声称「已把…转为待办跟进」——**没有待办产生**；灵感「这个想法可以立项了，帮我建个任务」→ AI 只把 `maturity` 改成 `ready`。
- 复现：`run-offline.ts T-01/T-04`（`offline-T-01.json` 保留 AI 原始 items/answer）。
- 期望 vs 实际：期望新建目标类型对象（迁移 title/notes/body）+ 软删原对象；实际零新对象。
- 根因定位：对象作用域 `buildScopeHint` 锁定单一 `spec_urn` 且 `filterTriageItemsByScope` 硬过滤跨 spec → AI **结构上不可能**产出另一 spec；又没有确定性转换命令。`server/ai/prompt.ts` 亦无跨类型语义。
- 本轮修复：`scopeActions.ts parseConvertCommand:704`（「转成/转为/变成/改为/改成 <类型>」「立项…建个任务」）+ `objectCommands.ts` convert 分支（`convertedPayload` 按目标 spec 迁移字段）+ `App.tsx createObject + softDeleteObject`。验证：T-01/T-04 PASS。

### Major

#### QA-M01 · 账单「追加备注」未走确定性命令，AI 复述原文导致备注重复
- 严重级：Major
- 现象：账单详情页「追加备注：发票号 INV-2026-001」→ 修复前落到 AI；AI 返回 `notes:"团队版，5 人席位；发票号 INV-2026-001"`（复述了原文），`mergeObjectScopedPayload` 再 `existing + "\n\n" + incoming` → 结果 `团队版，5 人席位` **重复出现两次**。
- 复现：`run-offline.ts F-08/F-09`；修复前 `offline-F-08.json` 的 `objectBranch.applied` 显示重复。
- 根因定位：`src/components/shared/scopeActions.ts` 基线 `APPEND_FIELD_BY_SPEC` 漏了 `SPEC_URNS.BILL`（6 对象有、第 7 个账单没有）→ `parseLocalObjectCommand` 返回 null → AI 路径；`mergeObjectScopedPayload` 的 `APPEND_TEXT_FIELDS` 盲目拼接不判包含。
- 本轮修复：`scopeActions.ts:337 APPEND_FIELD_BY_SPEC` 补 `bill:'notes'`；`mergeObjectScopedPayload` 文本追加加包含判重（next 含 prev → 取 next；prev 含 next → 保持）。验证：F-08（确定性）APPEND 正确；F-09（AI 路径）单测覆盖去重；浏览器 E2E-05 PASS。

#### QA-M02 · 状态口语词缺口（设成/改成/别名）导致确定性命令漏接
- 严重级：Major
- 现象：待办详情页「设成进行中」→ 修复前 `parseLocalObjectCommand` 与 todo 详情 `statusCmd` 都不含 `设成/改成` → 落 AI（N-04）；账单「改成已付」不带「标记为」→ 漏接；`已付/未付/取消` 等口语别名不映射到 `paid/unpaid/cancelled`。
- 复现：`run-offline.ts N-04`（修复前 `path=ai`）。
- 根因定位：`src/components/shared/scopeActions.ts:359`（基线 status 正则）、`src/features/todo/scopeHandler.ts:39`（基线 `STATUS_RE`）、`scopeActions.ts:364-372`（基线只按枚举值或中文标签精确匹配）。
- 本轮修复：两处正则补 `设成|改成|改为|变成|变更为`；新增 `STATUS_LABEL_ALIASES`（已付/未付/取消/已完成/进行中…）按目标 spec 语义校验后映射。验证：单测 + N-04 PASS。

#### QA-M03 · 灵感详情页「归档这个灵感」不识别，AI 误写 maturity=ready
- 严重级：Major
- 现象：灵感详情页「归档这个灵感」→ 修复前 idea object handler 正则要求「把…归档」或裸「归档」，不认「归档这个灵感」→ 落 AI → AI 返回 `maturity:"ready"`（语义应为 `archived`）。
- 复现：`run-offline.ts N-08`（修复前 `applied={"maturity":"ready"}`）。
- 根因定位：`src/features/idea/scopeHandler.ts:231` 基线归档正则 `^(?:把它|将它|把这个|把该对象|把该灵感)?\s*(?:对象|灵感)?归档\s*TAIL$`（尾随「这个灵感」不匹配）。
- 本轮修复：正则放宽到前置/后置指代词（`src/features/idea/scopeHandler.ts:225`）；同时给 `registerIdeaScopeHandlers` 的 `推进成熟度` 补单测（N-06 修复前也落到 AI）。验证：N-06/N-08 PASS，浏览器 E2E-10 PASS，idea 单测 +2。

#### QA-M04 · 服务端对「对象作用域局部更新」也注入 todo 默认值
- 严重级：Major
- 现象：待办详情页只说「提醒我明天上午10点看一下」→ 修复前服务端 `sanitizeTodoPayload` 仍补齐 `title:"待办"`、`status:"open"`、`priority:"normal"`、`started_at:now`；客户端靠 `mergeObjectScopedPayload` 的 todo 守卫（status open 不回退 / priority normal 不回退 / started_at 120s 内忽略）与 `PROTECTED_FIELDS` 兜住，但 **AI 原始 items 被污染**：一旦新增字段或守卫漏项就会回退（F-13 的原始 AI payload 即 `title:待办/status:open/...`）。
- 复现：`run-offline.ts F-13`；`docs/qa/run-output/offline-F-13.json` 的 `aiRaw.items[0].payload`。
- 根因定位：`server/ai/triage.ts:186 sanitizeTodoPayload`（基线）对所有 todo item 无条件注入默认；`sanitizeItems:225` 不区分作用域；`runAITriage:254` 未把「含【当前对象完整信息】」的请求标为局部更新。
- 本轮修复：`server/ai/triage.ts:190-236` 新增 `options.partial`（仅清洗已提供字段、不注入默认、不补 started_at）；`sanitizeItems:267` 带 `partialTodo`；`runAITriage:372` 按 `cleanText.includes('【当前对象完整信息】')` 判定。单测：`server/ai/triage.test.ts` 新增 partial 用例。**⚠ 运行中的 dev server 是 `tsx server.ts`（非 watch），此服务端改动需重启 `pnpm dev` 才生效；客户端守卫已在生效状态。**

#### QA-M05 · 合并策略细节：目标标量优先，源的高优先级/更晚状态被忽略
- 严重级：Major（体验/语义）
- 现象：待办合并（M-04）目标 `priority:normal`、源 `priority:high` → 合并后仍 `normal`；两条同名账单若金额/到期日不一致，一律保留目标值。
- 根因：`scopeActions.ts:754 mergeObjectPayloads` 设计为「target wins on scalar conflicts, empty target filled from source」。
- 建议：对 `priority` 取更高者（urgent>high>normal>low），对 `status` 取更「进展」者（done > in_progress > open；cancelled 需用户确认），对 `next_due_at` 取更早者，对 `amount` 不一致时在通知里显式提示「金额不一致（145 vs 160），已保留 X」。当前先按确定性可解释策略落地并在通知中写明并集字段。

#### QA-M06 · 对象作用域「再加一个独立的待办」缺乏引导
- 严重级：Major（体验）
- 现象：待办详情页说「再加一个独立的待办：整理下周会议议程」→ scope 锁死当前对象，AI 只能把内容塞进当前对象的 `subtasks`，用户以为建了新待办。
- 复现：`run-offline.ts T-03`（修复后判定：未新建对象 = PASS，但无引导）。
- 建议：`parse……` 增加「再加一个/新建一个」检测，在对象作用域直接提示「请到待办页或首页新建」；或在确认后跳转到类型页。

#### QA-M07 · 「这张小票其实是账单」跨类型诉求无处理
- 严重级：Major
- 现象：首页「这张小票其实是账单，金额 186.50」→ AI 只把原 media 的 `caption` 追加「（账单，金额 186.50 元）」，既不新建 bill 也不建立关系。
- 复现：`run-offline.ts T-02`（健康窗口实测 caption 被改写、无新对象）。
- 根因：跨类型语义既不在确定性命令里，AI schema 也无法表达「新建另一类型 + 关联原对象」两步。
- 建议：确定性「X 其实是 Y」模式（media→bill 迁移 ocr/amount）或扩展 triage schema 的 action；当前列为开放项。

### Minor

#### QA-N01 · AI items 无目标对象标识，类型/首页多对象选择靠标题猜测
- 严重级：Minor（根因类）
- 现象：B-02/D-03/D-05 修复前 AI 只回字段不带 title/object_id → `routeCapture` 判 `new`，产生垃圾对象。已由确定性层覆盖，但**任何未覆盖的 AI 话术**仍可能触发。
- 建议：`/api/ai/triage` 增加可选 `object_id`/`action`（merge/delete/update/create）输出；`App.tsx runAITriageForRaw` 对「同名多候选」只在 `confirm` 时询问，对「payload 缺 title 且无 object_id」的更新型 item 不再默认新建（可丢弃并提示）。

#### QA-N02 · 合并去重后 `related_to` 关系与软删对象的关系可读性
- 严重级：Minor
- 现象：合并后写入 `related_to`（`object_relations` 无 `merged_into` 枚举），墓碑 `delete_reason=merged_into:<id>` 仅在 `sync_ops.reason`；UI 关系列表里只有「相关」。
- 建议：`RelationKind` 增 `merged_into`（`packages/core/src/types.ts:13`），软删对象详情展示「已合并到 X」。

#### QA-N03 · 列表行缺稳定测试钩子，E2E 脆弱
- 严重级：Minor
- 现象：待办/账单列表标题 `span` 内含装饰子节点（`<span aria-hidden …>`），且无 `data-object-id`；浏览器 E2E 需按 `title` 属性/文本节点兜底找元素（`run-browser.mjs openDetail`）。
- 建议：列表行根元素加 `data-object-row` / `data-object-id={obj.object_id}`，详情入口加 `aria-label`。

#### QA-N04 · 上游 AI 网关当日不稳定（环境）
- 严重级：Minor（环境，非产品代码缺陷）
- 现象：`llm-api.fuxinsoft.cn · glm-5.x-fx` 多次 429 `No deployments available for selected model` / 503 ALB 503；`pipeline.test.ts` 6 例 skip、离线套件 19 例 SKIP、浏览器 2 例 SKIP；产品行为正确：错误提示 + 原文已存 + 可历史重解析（E2E-05 SKIP 时也验证了 502 原文保留路径）。
- 建议：CI 对 skip 数设阈值与告警；或在 `.env` 配 fallback 网关（`AI_CHAT_FALLBACK` 若已有机制）。

## 3. owner「合并两个账单」根因链（一图流）

```
用户: 「把「OpenAI会员续费」和「OpenAI 会员续费」合并成一条」
        │  详情页：buildScopeHint 注入【当前对象完整信息】+「只针对当前这一条…禁止新建」
        ▼
handleScopeSubmit
  ├─ runScopeActionHandlers  → bill handler 只认 已付/改金额/提醒 → {handled:false}
  ├─ parseLocalObjectCommand → 只认 状态/追加备注/子任务 → null          ← 修复前断点①
  ├─ (缺失) 合并/删除/转类型命令层                                      ← 修复前断点②
        ▼
runAITriageForRaw → POST /api/ai/triage
  ├─ 输出契约 = items[].{spec_urn,tags,payload} + answer
  │    · 无 merge/delete/convert 动作                                   ← 根因③（server/ai/prompt.ts）
  │    · 对象作用域禁新建 → 模型改写当前对象 + answer 谎称「已合并」
  └─ 客户端 targetObjectId 分支：mergeObjectScopedPayload（PROTECTED title，notes 追加）
        → 只写字段；没有删除兄弟对象的能力                                ← 断点④（无删除/合并原语）
        类型/首页：AI 返回缺 title 的 item → routeCapture 判 new → 新建垃圾对象
```
修复后：`handleScopeSubmit` 在 AI 之前多了一层 `*` handler（`src/components/shared/objectCommands.ts`）：
`parseMergeCommand` / `parseDeleteObjectCommand` / `parseConvertCommand` → `planLifecycleCommand`（按作用域：对象=当前对象；类型/首页=归一化标题匹配 + 重复组成组 + 缺目标受控提示）→ `ctx.mergeObjects`（App：`mergeObjectPayloads` + 人类 op batch + raw 并集 + `related_to` + 源软删 reason=merged_into:<id>）或 `ctx.softDeleteObject` / `ctx.createObject + softDeleteObject`。

## 4. 真实 AI 原始返回记录（AI 健康窗口，2026-12-24 20:5x–21:0x）

> 当日 21:10 之后上游持续 429/503，以下为健康窗口内 `POST /api/ai/triage` 的真实返回（未 mock；请求 text 为原话 + `buildScopeHint` + `buildIntentRulesHint`）。修复后 AI 兜底用例在端点不可用时标 SKIP，不重放伪造响应。

| 用例 | 请求要点 | AI 原始 items / answer（摘要） | 修复前写入 | 修复后 |
| --- | --- | --- | --- | --- |
| M-01 类型页合并两条 | 作用域锁定 bill + 已有对象标题列表 | `items:[{bill, payload:{title:"OpenAI会员续费", amount:0, notes:"合并…待补充"}}]`；`answer:已将两者合并为一条账单…` | **新建第 3 条 amount 0 账单** | 确定性合并 PASS（E2E-01） |
| M-02 详情页合并到 X | 对象上下文 OpenAI 会员续费 | `items:[{payload:{reminder_at:"2027-01-20T09:00:00+08:00"}}]`；answer 称设置续费提醒 | 只写 reminder_at | 确定性合并 PASS（E2E-02） |
| M-03 详情页「和另一条 X 重复」 | 同上 | `items:[{payload:{notes:"…重复，已合并为一条"}}]`；answer「另一条重复记录可删除」 | 只追加 notes，另一条仍在 | 确定性合并 PASS |
| D-03 类型页删除「房租」 | 作用域 bill | `items:[{bill, payload:{status:"cancelled"}}]`（无 title）；answer 已标为已取消 | **新建垃圾对象** | 软删 PASS |
| B-02 所有未付标记已付 | 作用域 bill | 3×`{bill, payload:{status:"paid"}}`（无 title） | **新建 3 条垃圾** | 批量 PASS（E2E-08 3/3） |
| T-01 账单转待办 | 对象上下文 bill 房租 | `items:[{payload:{reminder_at:"2027-01-05T09:00:00+08:00", notes:"…已设为待办跟进…"}}]`；answer「已把…转为待办跟进」 | 只改字段，无待办 | 确定性 convert PASS |
| F-08 追加备注 | 对象上下文 bill | `items:[{payload:{notes:"团队版，5 人席位；发票号 INV-2026-001"}}]` | 重复拼接 notes | 确定性 append PASS（E2E-05） |
| F-13 待办设提醒 | 对象上下文 todo（in_progress，旧 started_at） | `items:[{payload:{reminder_at:"2026-12-25T10:00:00+08:00", title:"待办", status:"open", priority:"normal", started_at:now}}]` | 客户端守卫跳过回退，仅 reminder_at；AI 原文被默认值污染 | partial sanitize（需重启 dev 生效） |
| N-08 归档这个灵感 | 对象上下文 idea | `items:[{payload:{maturity:"ready"}}]` | 误写 ready | 确定性归档 PASS（E2E-10） |
| S-02 改成已付 | 对象上下文 bill | `items:[{payload:{status:"paid"}}]` | PASS | 保持（AI 路径） |
| S-05 已经做完了 | 对象上下文 todo | `items:[{payload:{status:"done", completed_at:…}}]` | PASS | 保持 |
| S-06 重新打开 | 对象上下文 todo（done） | `items:[{payload:{status:"open"}}]` | PASS | 保持 |
| F-02 涨到 160 | 对象上下文 bill | `items:[{payload:{amount:160}}]` | PASS | 保持 |
| F-03 改扣款日 | 对象上下文 bill | `items:[{payload:{next_due_at:"2027-02-05"}}]` | PASS | 保持 |
| F-04 改成每年 | 对象上下文 bill | `items:[{payload:{billing_cycle:"yearly"}}]` | PASS | 保持 |
| F-07 标成紧急 | 对象上下文 todo | `items:[{payload:{priority:"urgent"}}]` | PASS | 保持 |
| F-11 账号+自动续费 | 对象上下文 bill | `items:[{payload:{account:"billing@corp.com", auto_renew:false}}]` | PASS | 保持 |
| F-12 金额/扣款日问答 | 对象上下文 bill | `items:[]`；`answer:"…145.00 CNY…2027-01-20…"` | PASS（零写入） | 保持（E2E-15 SKIP 仅因端点） |
| R-04 待办提醒 | 对象上下文 todo | `items:[{payload:{reminder_at:"2026-12-25T09:00:00+08:00"}}]` | PASS | 保持 |
| R-06 会员 25 元提醒 | 首页（规则库注入） | 新建 bill amount 25 / monthly / `reminder_at` 带 +08:00 | PASS | 保持（E2E-14 SKIP 仅因端点） |
| N-01 多指令混合 | 对象上下文 bill | `items:[{payload:{amount:150, status:"paid", notes:"…发票号 INV-9"}}]` | PASS（notes 未重复） | 保持 + notes 去重兜底 |
| SC-01 账单页越界新建待办 | 对象上下文 bill | `items:[{payload:{notes:…水电费…}}]`（无 todo） | PASS（作用域硬过滤/不越界） | 保持 |
| SC-02 账单类型页处理待办 | 作用域 bill | `answer` 拒绝并说明到待办页 | PASS | 保持 |
| SC-03 首页范围=待办输入账单内容 | 范围选择：待办 | `items:[{todo, payload:{title:"便利店买水", notes:"…5 元"}}]`（AI 顺从范围） | PASS（未落 bill） | 保持 |

注：修复前 `docs/qa/run-output/offline.log` 为最初的完整实跑日志；`offline-<ID>.json` 为修复后最近一次运行（AI 不可用的用例标 `SKIP` 并记录 HTTP 状态）。

## 5. 自动化覆盖缺口（测试视角）

1. **合并/去重/删除/转类型**：基线 0 单测、0 命令、0 提示词 → 本轮新增 `objectCommands.test.ts`（13 例）+ `scopeActions.test.ts`（+7 例）+ bill 批量/取消（+3 例）+ todo（新文件 3 例）+ idea（+1 例）+ triage partial（+1 例），共 **+28 例**。
2. **账单批量命令** 此前无测试；**账单 notes 追加** 此前无确定性路径与测试。
3. **对象作用域越界/局部更新**：客户端守卫有单测（`mergeObjectScopedPayload ignores server-injected todo defaults…`），服务端 sanitize 的 partial 语义此前无测试。
4. **纯函数有、集成无**：`scopeActions` 的提示词/过滤有单测，但「命令 → 真实 repository → 索引/关系同步」缺集成测试；本轮用 QA 离线/浏览器套件覆盖了关键 13 条浏览器链路（E2E-01…13），建议把其中稳定的确定性用例迁到 `src/**/*.test.ts` 或 Playwright（当前仓库零新依赖约束下未引入）。
5. **AI 语义回归样例少**：`intentRules.test.ts` 仅测规则匹配，未测「规则 + 提示词」对真实模型的引导效果；建议按 `docs/qa/scripts/build-fixtures.ts` 固化一组「AI 健康窗口快照」（记录原始 requests/response 作为可对比基线，但断言仍打真实端点）。
6. **移动端/布局**：仅截图抽查（1440×900）；`object-ui-contract §4.4` 的 `min-h-0` / 单滚动条 / composer 贴底等不变量缺少自动断言（建议加 Playwright 视口断言或 DOM 度量单测）。

## 6. 本轮工作区改动（未提交，供 coordinator 评审）

> 说明：owner 在会话中追加「功能上测试也增加一些测试，有问题及时修改，避免我一测试功能都是问题」，据此在 QA 报告之外落了以下最小修复；随后 coordinator 纠正边界为只读交付物，已停止新增产品代码，全部改动保留在工作区（不提交、不回滚）。`pnpm check` 全绿。

| 文件 | 改动 |
| --- | --- |
| `src/components/shared/scopeActions.ts` | 新原语声明 `allObjects/mergeObjects/softDeleteObject`；`APPEND_FIELD_BY_SPEC` 补 bill；状态词扩充 + 别名；「取消这个待办/账单」；标题改名命令；`mergeObjectScopedPayload` 文本追加判重；新增 `normalizeObjectTitle/findObjectsByTitle/parseMergeCommand/parseDeleteObjectCommand/parseConvertCommand/mergeObjectPayloads` |
| `src/components/shared/objectCommands.ts`（新增） | 共享 `*` 最低优先级 handler：合并/去重/删除/转类型；`findDuplicateGroups`、`planLifecycleCommand`、`handleObjectLifecycleCommand`、`registerObjectLifecycleHandlers` |
| `src/App.tsx` | `softDeleteObject`、`mergeObjects` 单写入原语（字段并集、raw 并集、related_to、源软删带 reason）；`buildScopeContext` 注入 `allObjects/mergeObjects/softDeleteObject`；side-effect import objectCommands；`handleSoftDelete` 复用 `softDeleteObject` |
| `src/features/bill/billUtils.ts` | 新增 `fuzzyMatchBillTitles`（空格/标点归一化多匹配，供批量命令用） |
| `src/features/bill/scopeHandler.ts` | 批量「…都标记为已付」「所有未付账单标记为已付」；对象作用域取消订阅/不续费（在提醒分支之后）；批量消息列出每条新到期日 |
| `src/features/todo/scopeHandler.ts` | `STATUS_RE` / 详情状态正则补 `设成|改成|改为|变成`；详情「取消这个待办」；`applyTodoStatus` 先算 patch 再写 status（避免活引用被提前改写导致 patch 为空） |
| `src/features/idea/scopeHandler.ts` | 详情「归档这个灵感 / 归档这条 / 把它归档」正则放宽 |
| `server/ai/triage.ts` | `sanitizeTodoPayload(..., {partial})`：请求含【当前对象完整信息】时不注入 todo 默认值（需重启 dev 生效） |
| 测试 | `src/components/shared/objectCommands.test.ts`（新，13）；`scopeActions.test.ts` +7；`bill/scopeHandler.test.ts` +3；`src/features/todo/scopeHandler.test.ts`（新，3）；`idea/scopeHandler.test.ts` +1；`server/ai/triage.test.ts` +1 |
| `docs/qa/`（新） | 本文件、`test-plan.md`、`scripts/`（fixtures、离线/浏览器套件、AI 重试脚本）、`run-output/`（JSON/日志/截图） |

验证命令与结果（2026-12-24）：
- `pnpm typecheck`：通过
- `pnpm test`：355 条，349 pass / 6 skip / 0 fail
- `pnpm build`：通过（仅既有 chunk 体积提示）
- 离线套件 55 例：36 PASS / 0 FAIL / 19 SKIP
- 浏览器套件 15 例：13 PASS / 0 FAIL / 2 SKIP

## 7. 待办与优化建议（按优先级）

**P0（建议本周处理）**
1. 重启 dev server 让 `server/ai/triage.ts` 的 partial sanitize 生效；然后回归 F-13 真实 AI 用例（需端点恢复）。
2. 把本轮客户端确定性命令（合并/删除/批量/转类型）纳入 `docs/adr/004-ai-orchestration.md` §2 的「可靠性契约」与 `docs/object-ui-contract.md` 的对象命令表（文档同步，代码已实现并测试）。
3. 给 `/api/ai/triage` 契约补 `action`/`object_id` 维度（QA-N01）：让 AI 也能表达「把 A 合并到 B / 软删 X / 转类型」，或至少在 `TRIAGE_SYSTEM_INSTRUCTION` 明确「无合并/删除能力时用 `answer` 说明并请用户在作用域输入里用命令措辞」。

**P1**
4. 合并冲突策略细化（QA-M05）：priority 取更高、status 取更进展、next_due_at 取更早、amount 不一致提示。
5. 对象作用域「再加一个/新建一个」检测 → 引导到类型页（QA-M06）。
6. 跨类型「其实是」迁移（media/小票 → bill，QA-M07）。
7. 列表行/详情入口加 `data-object-id` / `data-object-row` 测试钩子（QA-N03），把 13 条稳定的浏览器 E2E 迁入 CI（当前零新依赖下可继续用 puppeteer-core 脚本 + `pnpm check` 之外单独 job）。
8. `RelationKind` 增 `merged_into` 并在已删除视图/关系面板展示「已合并到 X」（QA-N02）。

**P2**
9. 「合并重复」多组重复时返回可点选确认的交互（当前仅文本提示组名）。
10. 合并/转换后自动写一条 `activity_log`（当前只有 `sync_ops` + notice；可查但不进动态时间线）。
11. 为 AI 健康窗口结果建立可对比快照（requests/response 原文归档），避免端点抖动掩盖回归。
12. 移动端视口（390×844）下的 composer 固定与单滚动条自动断言。
