# 拾光 QA 测试方案（Test Plan）

- 日期：2026-12-24
- 基线：main `11e3d87`（工作区含本轮修复改动，未提交；见 `findings.md` §6）
- 运行环境：`http://localhost:3000`（`pnpm dev`，同源 Vite + Express），`.env` 真实 AI 端点 `llm-api.fuxinsoft.cn · glm-5.x-fx`
- 契约依据：`AGENTS.md`、`docs/adr/004-ai-orchestration.md`、`docs/adr/005-object-recipes.md`、`docs/object-ui-contract.md`、`docs/api-contract.md`、`docs/schema-contract.md`、`docs/schema-inventory.md`
- 测试脚本与原始产物：`docs/qa/scripts/`、`docs/qa/run-output/`（截图在 `run-output/shots/`）

## 1. 目标与范围

### 1.1 目标
1. 核实 owner 反馈「说合并两个账单没有合并、依然保留两个单子」，定位根因。
2. 以测试专家视角覆盖系统全部功能域：输入管线与作用域输入、AI 意图分流与对象选择、对象 CRUD 与**合并**、字段级合并与锁、账单、六对象专属视图、检索、@ 引用与双链、操作留痕、导入导出、规则库、设置与持久化、移动端/布局。
3. 区分「AI 不可用（环境）」与「产品缺陷」，每个缺陷给出根因定位与可执行修复建议。
4. 产出一套可重复执行的测试资产：仓库单测（`pnpm test`）+ QA 离线意图套件 + QA 浏览器 E2E。

### 1.2 不在本轮范围
- 真实上传音频/图片的多模态端到端（ASR/视觉）仅走 API 契约用例与既有 pipeline 测试，不在浏览器逐个上传。
- WebDAV 远端同步双端冲突（仅验证本地 HLC/锁语义）。
- 性能压测（`scripts/bench-search.mjs` 沿用既有基准）。

## 2. 测试策略（分层）

| 层 | 手段 | 入口 | 何时跑 | 是否可 mock |
| --- | --- | --- | --- | --- |
| L1 纯函数单测 | `node:test` + `tsx` | `pnpm test`（`src/**`、`packages/**`、`server/**`） | 每次提交（`pnpm check`） | 纯函数不涉及 AI；**AI 响应一律不 mock** |
| L2 服务端 API 契约 | 真实 Express（`createApp()`，`server/ai/app.test.ts`） | `pnpm test` | 每次提交 | 仅用本地故障服务注入 5xx/超时，不伪造 AI 内容 |
| L3 真实 AI 端到端 | `server/ai/pipeline.test.ts`（真实端点 + fixture；不可达自动 `skip`） | `pnpm test` | CI/本地端点可用时 | **禁 mock**；不可达 → skip 并在输出标注 |
| L4 QA 离线意图套件 | 真实产品函数 + 真实 HTTP（`/api/ai/triage`） | `npx tsx --tsconfig docs/qa/scripts/tsconfig.json docs/qa/scripts/run-offline.ts [ID…]` | 需要回归意图/命令时 | 禁 mock；上游 429/502/503 → 记 `SKIP` |
| L5 浏览器交互 E2E | `puppeteer-core` + 本地 Chromium（headless，真实页面 + 真实 IndexedDB） | `node docs/qa/scripts/run-browser.mjs [E2E-xx…]` | 发布前 / 改 UI 与作用域链路后 | 禁 mock；AI 不可用 → 记 `SKIP` |

### 2.1 真实 AI 调用约束
- 所有 AI 路径必须打真实端点（`POST /api/ai/triage`）；**不允许脚本内编造 items/answer**。
- 端点不可达（429/502/503）时：`server/ai/pipeline.test.ts` 自动 `test.skip` 原因；QA 套件把用例标 `SKIP` 并记录最后一次 HTTP 状态，不判 PASS 也不判 FAIL。
- 每次真实 AI 调用必须带客户端时区（`tz_offset_minutes` / `time_zone`）与注入的「当前时间」（服务端 `buildNowContext`），断言时间字段时按本地时区换算。
- 本日端点稳定性：`llm-api.fuxinsoft.cn · glm-5.x-fx` 多次返回 429（`No deployments available…`）/ 503（ALB 503），导致 L3 6 个用例 `skip`、L4 的 19 个 AI 兜底用例 `SKIP`；AI 健康窗口内的原始结果保留在 `run-output/offline.log` 与 `findings.md` §4。

## 3. 测试数据设计（固定 fixture）

离线套件：`docs/qa/scripts/build-fixtures.ts`；浏览器套件：`run-browser.mjs` 内 `SEED`（写 `shiguang_local_hub` 的 `objects` + `search_docs` + `inverted_index` + `doc_tokens`，与 App 的 `putObject → buildSearchDoc → writeDocWithIndex` 投影一致）。

| fixture id | spec | 关键字段 | 用途 |
| --- | --- | --- | --- |
| `obj_bill_openai_a` | bill | title `OpenAI会员续费` / 145 / monthly / next_due `2027-01-20` / unpaid / notes `团队版，5 人席位` / tags 订阅,AI | 重复账单 A（保留方）、改字段/提醒/问答主语 |
| `obj_bill_openai_b` | bill | title `OpenAI 会员续费`（多一个空格）/ 145 / 同到期日 / notes `ChatGPT Team 月付` | 重复账单 B（被合并方），归一化后与 A 同名 |
| `obj_bill_rent` | bill | 房租 / 3200 / monthly / `2027-01-05` / unpaid | 非重复账单对照组、标记已付推进日期 |
| `obj_bill_domain` | bill | 域名续费 / 75 / yearly / `2027-03-01` | 取消订阅、无到期日提醒 |
| `obj_todo_report` | todo | 提交周报 / open / due `2026-12-25T18:00+08:00` / subtasks[1] | 改期、状态、子任务、提醒、锁与默认值回归 |
| `obj_todo_dup_a/b` | todo | 同名「预约牙医」两条（notes/priority 不同） | 待办合并/去重、同义短语 |
| `obj_note_sqlite` | note | SQLite WAL 笔记 / body_md | 检索、笔记派生字段不被 AI 改写 |
| `obj_idea_park` | idea | 多Agent协作看板 / spark | 灵感成熟度推进/归档/转任务 |
| `obj_clip_url` | clip | CRDT 入门 / source_url | 剪藏已回看 |
| `obj_task_backup` | task | 整理年度备份 / queued | 任务 running/授权门禁 |
| `obj_media_receipt` | media | 超市小票 / receipt / ocr `合计 186.50 元` | 越界转类型（小票→账单）、附件引用 |

数据设计原则：
- 每个域至少 1 个「正例 + 对照组」（如 OpenAI 两条 + 房租），确保批量/去重不会误伤同 spec 的无关对象。
- 重复项用「空格差异」构造（`OpenAI会员续费` vs `OpenAI 会员续费`），考验标题归一化，而非完全同字符串。
- 时间断言使用「相对当前时间」的输入（明天下午3点 / 提前3天），并用运行机时区换算。
- 浏览器套件每次 `puppeteer.launch` 用全新 profile（干净 IndexedDB），再注入 fixture，避免跨用例脏数据。

## 4. 用例矩阵

字段说明：**优先级** P0（主干/owner 反馈/数据安全）/ P1（常见路径）/ P2（体验细节）；**执行** `单测`（写入仓库 `pnpm test`）/ `离线AI`（L4，先确定性命令、未命中才真实 AI）/ `浏览器`（L5）。

### 4.1 输入管线与作用域输入

| ID | 前置 | 输入 | 期望 | 优先级 | 执行 |
| --- | --- | --- | --- | --- | --- |
| CFG-01 | 任意作用域 | 提交文本 | 先落 `RawEntry`（原话不变），再 `POST /api/ai/triage`；`scopeHint` 只拼在请求 text 尾部 | P0 | 单测（scope hint）+ 浏览器（E2E-14 抓包） |
| CFG-02 | 首页 | 「这个会员每月扣款 25 元，记得提醒我续费」 | 请求 text = 原话 + `【范围选择：全部】` + `【意图规则库命中】…`；`raw_entries.content_text` 保持原话 | P0 | 离线AI（R-06）+ 浏览器（E2E-14） |
| CFG-03 | 首页 | 选择范围=待办后输入「便利店买水 5 元」 | 只允许生成待办（AI 顺从范围）或被 `filterTriageItemsByScope` 过滤；绝不落 bill | P1 | 离线AI（SC-03） |
| CFG-04 | 类型页 | 任意输入 | `buildScopeHint` 注入「只针对 X（spec_urn 必须为 …）」；越界 spec 输出被过滤 | P0 | 单测 `scopeActions.test.ts` + 离线AI（SC-02） |
| CFG-05 | 详情页 | 任意输入 | 注入「作用域锁定 + 【当前对象完整信息】payload 全字段 JSON」；`targetObjectId` 分支只合并不新建 | P0 | 单测 + 浏览器（E2E-02/05/06/07/15） |
| CFG-06 | 详情页 | 「顺便新建一个待办：明天交水电费」（账单页） | 不得新建 todo（硬过滤） | P0 | 离线AI（SC-01） |
| CFG-07 | 浏览器 | 账单页点 `@周报` | 弹层出现「提交周报 · 待办」；回车插入 chip；textarea 值为 `@提交周报 todo_rep ` | P1 | 浏览器（E2E-11） |
| CFG-08 | 浏览器 | 检索页输入「牙医」 | 词法命中「预约牙医」（不走 AI），`activity_log` 记录 `牙医` | P1 | 浏览器（E2E-12） |
| CFG-09 | 浏览器 | 检索无命中 | 落 `activity_log(triggered_ai=true)` 并走 AI 兜底建对象 | P2 | 浏览器（手工/后续补） |

### 4.2 AI 意图分流与对象选择

| ID | 前置 | 输入 | 期望 | 优先级 | 执行 |
| --- | --- | --- | --- | --- | --- |
| AI-01 | 首页 | 「这个会员每月扣款 25 元，记得提醒我续费」 | 新建 bill：amount 25 / monthly / `reminder_at` 带时区；不拆成 todo | P0 | 离线AI（R-06）+ 浏览器（E2E-14） |
| AI-02 | 首页 | 同上 | 命中「账单到期提醒」「提醒我」「金额/记账」规则并按「作用域锁定 > 规则库 > AI 自主」注入 | P1 | 离线AI（R-06 `rulesInjected`）+ 单测 `intentRules.test.ts` |
| AI-03 | 任意 | 「明天下午3点提醒我提交周报」 | todo：title ≤12 字、`reminder_at`/`due_at` 带本地偏移、status=open | P0 | 既有真实 AI 冒烟（curl 实测见 §6） |
| AI-04 | 详情页 | 「这个账单金额多少？什么时候扣款？」 | 顶层 `answer` 引用 145.00 CNY 与 2027-01-20；`items` 为空；零写入 | P0 | 离线AI（F-12）+ 浏览器（E2E-15） |
| AI-05 | 详情页 | 提问不存在的字段「发票号是多少？」 | answer 说明现有字段无此信息，不编造；不写字段 | P1 | 既有 ADR-004 §2.1 记录 + 手工 |
| AI-06 | 类型页（账单） | 「把「提交周报」待办标记为完成」 | 不产生 todo 写入；说明到待办页（或静默过滤并提示） | P1 | 离线AI（SC-02） |
| AI-07 | 首页 | 输出 `spec_urn` 不在允许范围 | 客户端 `filterTriageItemsByScope` 全量过滤并提示「超出当前作用域」 | P1 | 单测 |
| AI-08 | 任意 | AI 返回 `items` 与 `answer` 混合（对象作用域） | 先局部合并字段，再展示回答卡 + 变更摘要 | P1 | 既有 ADR-004 §2.1 记录 |
| AI-09 | 任何 AI 失败（429/502/503） | 提交 | 提示错误且原文已保存，可历史重解析；不产生半成品对象 | P0 | `server/ai/pipeline.test.ts` E2E⑤ + 浏览器 SKIP 路径 |

> 结论预告（详见 findings.md）：**AI 侧没有「合并/去重/删除/转类型」的输出契约**（`items[].spec_urn + payload` 只能表达字段写入），因此这类意图只能由客户端确定性命令承担；本轮已在客户端补齐（见 §4.3）。

### 4.3 对象 CRUD 与合并（本轮重点）

| ID | 前置 | 输入 | 期望 | 优先级 | 执行 |
| --- | --- | --- | --- | --- | --- |
| M-01 | 账单类型页（含 OpenAI 两条 + 房租） | 「把「OpenAI会员续费」和「OpenAI 会员续费」合并成一条」 | 合并为 1 条（保留先提及者，notes 追加、tags 并集），另一条软删；房租不动；不新建 | P0 | 单测 + 离线AI（M-01）+ 浏览器（E2E-01） |
| M-02 | 账单详情页（`OpenAI 会员续费`） | 「把这条合并到「OpenAI会员续费」」 | 当前合并进目标并软删；详情页切到保留对象 | P0 | 单测 + 离线AI（M-02）+ 浏览器（E2E-02） |
| M-03 | 账单详情页 | 「这个和另一条 OpenAI 会员续费是重复的，合并一下」 | 归一化标题匹配唯一同名同 spec 对象并合并 | P0 | 单测 + 离线AI（M-03） |
| M-04 | 待办详情页（`预约牙医` x2） | 「把这条合并到另一条「预约牙医」」 | notes 追加、子任务并集、源软删 | P0 | 离线AI（M-04） |
| M-05 | 首页 | 「我有两条一样的 OpenAI 会员续费账单，帮我删掉重复的那条」 | 找重复组并合并；不新建第三条 | P1 | 单测 + 离线AI（M-05） |
| M-06 | 账单类型页 | 「把这两条重复账单合并成一条」 | 不点名也能按「归一化标题 + spec」成组（OpenAI 两条），一组才执行 | P1 | 单测 + 离线AI（M-06）+ 浏览器（E2E-09） |
| M-07 | 待办类型页 | 「删掉重复的「预约牙医」」 | 同名待办合并为一条 | P1 | 离线AI（M-07） |
| B-01 | 账单类型页 | 「把两条 OpenAI 会员续费都标记为已付」 | 两条都 paid 且 `next_due_at` 各推进一个周期 | P1 | 单测（`bill/scopeHandler.test.ts`）+ 离线AI（B-01） |
| B-02 | 账单类型页 | 「把所有未付账单标记为已付」 | 只更新 unpaid 的（3/3），跳过已付/已取消 | P1 | 单测 + 离线AI（B-02）+ 浏览器（E2E-08） |
| B-03 | 账单类型页 | 「删掉重复的 OpenAI 会员续费账单」 | 去重合并，房租不动 | P1 | 离线AI（B-03） |
| D-01 | 账单详情页（房租） | 「删除这个账单」 | 软删（`deleted_at` 墓碑，可恢复），非仅改 cancelled | P0 | 单测 + 离线AI（D-01）+ 浏览器（E2E-07） |
| D-02 | 账单详情页（域名续费） | 「这个域名不续费了，取消掉」 | status=cancelled + auto_renew=false + reminder_at=null | P0 | 单测 + 离线AI（D-02） |
| D-03 | 账单类型页 | 「删除「房租」这条账单」 | 命中的房租被软删，不新建「待办」式垃圾对象 | P0 | 单测 + 离线AI（D-03） |
| D-04 | 待办详情页 | 「取消这个待办」 | status=cancelled + cancelled_at | P1 | 单测 + 离线AI（D-04） |
| D-05 | 首页 | 「删掉「提交周报」这个待办」 | 命中并软删，不新建 | P1 | 离线AI（D-05） |
| T-01 | 账单详情页 | 「把这条账单转成待办」 | 新建待办（title 沿用，notes 迁移）+ 软删原账单 | P0 | 单测 + 离线AI（T-01） |
| T-04 | 灵感详情页 | 「这个想法可以立项了，帮我建个任务」 | 新建 task（goal 取灵感正文）+ 软删原灵感 | P2 | 单测 + 离线AI（T-04） |
| S-02 | 账单详情页 | 「这个已经付过了，改成已付」 | status=paid（自然语言走 AI 局部更新） | P0 | 离线AI（S-02） |
| S-05 | 待办详情页 | 「已经做完了」 | status=done + completed_at | P1 | 离线AI（S-05） |
| S-06 | 待办详情页（done） | 「这个还没做完，重新打开」 | status=open，completed_at 清空 | P1 | 离线AI（S-06） |

### 4.4 字段级合并与人工锁

| ID | 前置 | 输入 | 期望 | 优先级 | 执行 |
| --- | --- | --- | --- | --- | --- |
| F-01 | 账单详情页 | 「改金额为 160」 | amount=160，其余字段不变（原子 batch） | P0 | 单测 + 离线AI（F-01）+ 浏览器（E2E-03 同类） |
| F-02 | 账单详情页 | 「下个月涨到 160 元了」 | 局部 amount=160 | P0 | 离线AI（F-02） |
| F-03 | 账单详情页 | 「下次扣款日改到 2027-02-05」 | next_due_at=2027-02-05（无时区 YYYY-MM-DD） | P0 | 离线AI（F-03） |
| F-04 | 账单详情页 | 「房租改成每年付一次」 | billing_cycle=yearly | P1 | 离线AI（F-04） |
| F-05 | 账单详情页 | 「把标题改成 ChatGPT Team 续费」 | 用户明确改名生效（确定性）；AI 路径仍不允许改 title | P1 | 单测 + 离线AI（F-05） |
| F-06 | 待办详情页 | 「改到明天下午3点」 | due_at 落明天 15:00 本地；status/priority 不变 | P0 | 单测 + 离线AI（F-06）+ 浏览器（E2E-04） |
| F-07 | 待办详情页 | 「这个很重要，标成紧急」 | priority=urgent（或 high） | P1 | 离线AI（F-07） |
| F-08 | 账单详情页 | 「追加备注：发票号 INV-2026-001」 | notes 追加一行，原文保留不重复（确定性） | P0 | 单测 + 离线AI（F-08）+ 浏览器（E2E-05） |
| F-09 | 账单详情页 | 「备注一下发票号是 INV-2026-001」 | 自然语言也追加；AI 复述原文时不得重复拼接 | P1 | 单测（`mergeObjectScopedPayload`）+ 离线AI（F-09） |
| F-10 | 待办详情页 | 「加子任务：发给张总」 | subtasks 去重并集 | P1 | 单测 + 离线AI（F-10） |
| F-11 | 账单详情页 | 「付费账号改成 billing@corp.com，关掉自动续费」 | account + auto_renew=false | P1 | 离线AI（F-11） |
| F-13 | 待办详情页（in_progress，旧 started_at） | 「提醒我明天上午10点看一下」 | **只写 reminder_at**；status/priority/started_at/title 不被服务端默认值（`待办`/`open`/`normal`/now）覆盖 | P1 | 单测（`sanitizeTodoPayload partial`）+ 离线AI（F-13） |
| LOCK-01 | 任意对象，某字段被人工编辑（`field_locks=human`） | AI 尝试改写该字段 | `blocked_by_human_lock`，跳过且其余字段照常 | P0 | `packages/core/src/core.test.ts` / `capture-merge.test.ts` |
| LOCK-02 | 同上 | 人工 `set` 整数组后 AI 追加旧值 | 删除不被旧数组回退（append 仅作用于 add） | P1 | `capture-merge.test.ts` |
| F-12 | 账单详情页 | 「这个账单金额多少？什么时候扣款？」 | answer 引用真实字段；零写入 | P0 | 离线AI（F-12）+ 浏览器（E2E-15） |

### 4.5 账单域

| ID | 前置 | 输入 | 期望 | 优先级 | 执行 |
| --- | --- | --- | --- | --- | --- |
| B-04 | 账单详情页 | 「标记已付」 | 单次原子 batch：status=paid + next_due_at 推进（锚定原 due）；不写 paid_at/merchant | P0 | 单测 + 离线AI（S-01）+ 浏览器（E2E-03） |
| B-05 | 账单类型页 | 「把房租标记为已付」 | next_due_at 2027-01-05 → 2027-02-05 | P0 | 单测 + 离线AI（S-03）+ 浏览器（E2E-03） |
| B-06 | 账单类型页 | 「新建账单 iCloud 21 每月15号」 | amount 21 / monthly / next_due_at = 最近未来 15 号 | P0 | 单测 + 离线AI（N-02）+ 浏览器（E2E-03） |
| B-07 | 账单详情页 | 「到期后提醒我续费」 | reminder_at = next_due_at 当天 09:00+08:00 | P0 | 单测 + 离线AI（R-01）+ 浏览器（E2E-06） |
| B-08 | 账单详情页 | 「提前3天提醒我」 | reminder_at = due-3 天 09:00 | P0 | 单测 + 离线AI（R-02） |
| B-09 | 账单详情页（有 reminder） | 「取消提醒」 | reminder_at=null（不被取消订阅分支吞掉） | P1 | 单测 + 离线AI（R-03） |
| B-10 | 账单详情页（next_due_at=null） | 「到期提醒我」 | 不编造日期，提示先设扣款日 | P1 | 单测 + 离线AI（R-05） |
| B-11 | 账单类型页 | 输出越界字段 paid_at/merchant/overdue | `normalizeItem` 兜底清洗；schema 拒绝 | P1 | `server/ai/pipeline.test.ts` + 单测 |
| B-12 | 账单视图 | 列表/日历/统计 | 按 next_due_at 排序、金额右对齐、即将扣款高亮、月度统计不串 | P1 | 浏览器手测（本次截图抽查） |

### 4.6 六对象专属视图与专属命令

| ID | 对象 | 输入 | 期望 | 优先级 | 执行 |
| --- | --- | --- | --- | --- | --- |
| O-01 | 待办 | 「标记为已完成」/「设成进行中」/「取消这个待办」 | status + 生命周期时间戳（completed_at/cancelled_at/started_at） | P0 | 单测（todo/scopeHandler.test.ts）+ 离线AI（S-04/D-04/N-04） |
| O-02 | 待办 | 「加子任务：发给张总」/「追加备注 X」 | subtasks/notes 追加 | P1 | 单测 + 离线AI（F-10） |
| O-03 | 剪藏 | 「标记已回看」 | reviewed_at 写入 | P2 | 离线AI（N-05） |
| O-04 | 灵感 | 「推进成熟度」/「归档这个灵感」 | maturity spark→growing / archived | P2 | 单测（idea/scopeHandler.test.ts）+ 离线AI（N-06/N-08）+ 浏览器（E2E-10） |
| O-05 | 灵感 | 「孵化为笔记」 | 新建 note + derived_from 关系 | P2 | 既有 idea 单测 |
| O-06 | 任务 | 「标记为 running」 | state=running（受 permission_scope 门禁） | P2 | 离线AI（N-07） |
| O-07 | 视觉 | 附件引用 | `media_refs` 追加为 schema-owned op，不覆盖 | P1 | 单测（App 分支逻辑）+ 手工 |

### 4.7 检索 / 留痕 / 导入导出 / 规则库 / 设置 / 布局

| ID | 域 | 用例 | 期望 | 优先级 | 执行 |
| --- | --- | --- | --- | --- | --- |
| R-10 | 检索 | 中文 2-gram + 精确短语；历史输入默认不参与（includeHistory） | `query()` 命中标题/字段/标签，按权重排序；未命中才走 AI | P0 | 单测 `search-index.test.ts` + 浏览器（E2E-12） |
| R-11 | 留痕 | 任一确定性命令/AI 写入 | 产生 `sync_ops`（actor human/ai/system、path、reason）、处理结果通知、血缘 `derived_from` | P1 | 浏览器 `readState().ops` 断言（E2E-01/07）+ 单测 |
| R-12 | 导入导出 | `validateImportBundle` / 导入后重建索引 | 非法 bundle 拒绝；导入后 search_docs/inverted_index 重建 | P1 | 既有单测（`indexeddb-repo.test.ts`） |
| R-13 | 规则库 | 8 条内置规则可启停/改指令/新增/删除/恢复；重载保留 | 规则变更即存 meta，重载后仍生效；禁用规则不注入 | P0 | 单测 `intentRules.test.ts` + 浏览器（E2E-13） |
| R-14 | 设置 | AI 引擎路由、BYO 密钥不入前端包 | `/api/ai/providers` 不泄露 key；自定义 engine 才传 base_url | P1 | 单测/接口契约（`api-contract.md`） |
| R-15 | 布局 | 首页一屏不滚动、类型页/详情页骨架固定 + composer 固定底部 | 视口内无外层滚动条；composer 完整落在视口底 | P0 | 浏览器截图抽查（`run-output/shots`）+ `object-ui-contract §4.4` |
| R-16 | 持久化 | 软删后「全部对象→已删除」可恢复；purge 后不可恢复 | `buildRestoreOp` 生效；purge 不可逆 | P1 | 既有 core 单测 + 浏览器（E2E-07 后手工恢复） |

**用例合计**：矩阵 80 条（4.1 9 + 4.2 9 + 4.3 24 + 4.4 16 + 4.5 12 + 4.6 7 + 4.7 7 = 84 条中已落地执行见 §5）。

## 5. 已落地执行清单（本轮实跑）

| 套件 | 数量 | 结果 | 说明 |
| --- | --- | --- | --- |
| 仓库自动测试 `pnpm test` | 355 条（327 旧 + 28 新增） | 349 pass / 6 skip / 0 fail | skip 为 `server/ai/pipeline.test.ts` 真实端点用例（上游 429/503 时自动 skip）；`pnpm check`（tsc + test + build）全绿 |
| QA 离线意图套件（`run-offline.ts`，55 例） | 55 | 36 PASS / 19 SKIP / 0 FAIL | 36 例全走确定性路径且通过；19 例需真实 AI 兜底，因上游 429/503 记 SKIP（AI 健康窗口的实测结果见 `findings.md` §4） |
| QA 浏览器 E2E（`run-browser.mjs`，15 例） | 15 | 13 PASS / 2 SKIP / 0 FAIL | 2 例（首页 AI 分流、账单问答回答卡）依赖真实 AI，端点不可用记 SKIP |

### 5.1 如何运行
```bash
# 仓库自动测试（tsc + 全部单测 + vite build）
pnpm check

# QA 离线意图套件（真实产品函数 + 真实 /api/ai/triage；可指定 ID）
npx tsx --tsconfig docs/qa/scripts/tsconfig.json docs/qa/scripts/run-offline.ts
npx tsx --tsconfig docs/qa/scripts/tsconfig.json docs/qa/scripts/run-offline.ts M-01 M-02 T-01

# QA 浏览器 E2E（真实 Chromium + 真实 IndexedDB；依赖本机 Chrome 1255 与 3000 端口在跑）
node docs/qa/scripts/run-browser.mjs
node docs/qa/scripts/run-browser.mjs E2E-01 E2E-05
```
产物：`docs/qa/run-output/offline-summary.json`、`offline-<ID>.json`（含请求 text、AI 原始返回、写入 diff、判定）、`browser-summary.json`、`shots/E2E-*.png`。

## 6. 覆盖缺口分析（自动化视角，测试前基线）

- **「合并 / 去重 / 删除 / 转类型」意图：0 单测、0 命令、0 提示词语义** → 本轮补齐（见 findings §6 改动清单）。
- **批量命令（两条都…/所有未付…）**：账单 type handler 只做单条 `fuzzyMatchBillTitle`，无批量单测。
- **账单「备注追加」确定性命令**：`parseLocalObjectCommand` 的 `APPEND_FIELD_BY_SPEC` 漏了 bill，导致走 AI，且 `mergeObjectScopedPayload` 的文本追加在 AI 复述原文时会产生重复（F-08/F-09）。
- **状态词别名**：「设成进行中」「改成已付」不在 `parseLocalObjectCommand`/todo 详情正则里，落到 AI；本轮补齐 `设成|改成|改为|变成` 与口语别名（已付/未付/取消…）。
- **灵感详情**「归档这个灵感」正则只认「把…归档 / 归档」，不认「归档这个灵感」；本轮补宽容正则。
- **服务端 todo 默认值注入**：`sanitizeTodoPayload` 对对象作用域的局部更新也注入 `title:待办/status:open/priority:normal/started_at:now`，靠客户端 guard 兜住；本轮新增 `partial` 模式（仅在请求含【当前对象完整信息】时启用），并有单测；**注意：运行中的 dev 服务未重启，此服务端改动需重启 `pnpm dev` 后生效**。
- **合并/删除的 AI 表达力**：`/api/ai/triage` 输出契约只有 `items[].payload` 字段写入，无「soft-delete X / merge A→B」动作。因此 AI 遇到这类话术只能：(a) 改写当前对象字段并在 answer 里声称已合并；(b) 输出一个 payload 不完整的新 item → 客户端 `routeCapture` 可能新建垃圾对象（修复前 D-03/D-05/B-02/M-05 即如此）。建议后续在 ADR-004 里给 items 增加 `action: 'merge' | 'delete' | 'convert'` 与 `target_object_id`，并把该语义写进 `TRIAGE_SYSTEM_INSTRUCTION`；本轮先在客户端确定性层兜住。
- **浏览器 E2E 选择器契约**：列表标题 span「提交周报」内部带装饰子节点 + title 属性，按「无子节点文本」找元素会失败；建议给列表行/详情入口加 `data-object-id` / `data-object-row` 稳定测试钩子（本次 E2E 用 title 兜底）。
- **纯 AI 场景自动化受上游稳定性影响**：`llm-api.fuxinsoft.cn · glm-5.x-fx` 当天 429/503 频发，L3 6 个用例自动 skip、L4/L5 的 AI 用例 SKIP；建议 CI 里对这类 skip 显式输出汇总，并保留一份「AI 健康窗口」的结果快照避免回归盲区。
