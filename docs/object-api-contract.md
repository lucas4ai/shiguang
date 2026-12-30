# 拾光 · 对象后端接口契约（九内置对象 + 自定义对象）

> 定位：**按对象类型**列出「后端到底给这个类型提供了什么接口」的单一对照表。
> 事实来源（本文件的所有结论逐条来自下面的代码与 schema，不含推测）：
> `packages/spec/schemas/*.v1.json`（字段/枚举/merge_rules/search_index/actions）、
> `packages/core/src/{search-config,agent-tools,daily-sweep,object-lifecycle,spec-validation}.ts`、
> `server/ai/prompt.ts`（分流规则编号）、`src/utils/{agentOrchestrator,intentRules}.ts`、
> `src/features/*/scopeHandler.ts`（确定性命令）、`src/components/shared/{scopeActions,objectCommands}.ts`。
>
> 关联文档：[`docs/schema-inventory.md`](schema-inventory.md)（逐字段清单与迁移）、
> [`docs/schema-contract.md`](schema-contract.md)（合并规则与自定义 spec 生成）、
> [`docs/schema-core.md`](schema-core.md)（统一核心字段与覆盖表）、
> [`docs/api-contract.md`](api-contract.md)（HTTP 层路由与错误码）、
> [`docs/object-ui-contract.md`](object-ui-contract.md)（UI 布局铁律）。
>
> 一致性维护：改 `scopeHandler` 命令、prompt 规则编号、`search-config` 权重、
> `agent-tools` 工具描述、`daily-sweep` 规则时必须同步本文件；
> `server/ai/prompt.test.ts`、`packages/core/src/agent-tools.test.ts`、
> `src/features/note/scopeHandler.test.ts`、`src/utils/agentOrchestrator.test.ts`
> 已经对其中一部分断言做自动校验。

---

## 0. 三层接口的分工（务必区分）

同一个对象类型在后端有四层能力，不要混谈：

| 层 | 载体 | 谁执行 | 说明 |
| --- | --- | --- | --- |
| ① 数据契约层 | `packages/spec/schemas/<spec>.v1.json` + `packages/core/src/*` | 客户端/服务端共享纯函数 | 字段、枚举、merge_rules、search_index、**声明性** `actions`/`events`（不驱动通用事件总线） |
| ② 确定性命令层 | `src/features/<spec>/scopeHandler.ts` | 浏览器（`runScopeActionHandlers`） | 关键词/句式直写，不经 AI；命中即 `handled:true`，未命中回落 |
| ③ AI 分流层 | `server/ai/prompt.ts`（TRIAGE_SYSTEM_INSTRUCTION 硬规则）+ `src/utils/intentRules.ts` | 模型（`/api/ai/triage`、`/api/ai/agent`） | 决定「这句话应该建成哪个对象」，并规划时间/状态/提醒 |
| ④ Agent 工具层 | `packages/core/src/agent-tools.ts`（`AGENT_TOOL_SPECS`，9 个工具白名单） | 客户端 Orchestrator（`executeAgentPlan`） | 多步复合输入的结构化写入；**无 merge/delete/convert/purge/exec/network**（C5） |

输入的处理顺序固定为：**scope 命令处理器 → 对象页本地兜底命令（`parseLocalObjectCommand`）→ AI triage / agent**。
因此「某类型有没有专属命令」的判据是：② 层有没有该类型的 `scopeHandler`。

---

## 1. 总览矩阵

| 对象 | spec_urn | schema | 必填 | 主内容 | 状态字段 | 提醒字段 | 置顶 | 回看 | 专属命令处理器 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 待办 todo | `urn:shiguang:object:todo:1` | 1.2.1 | `title`,`status` | `notes` | `status`(open/in_progress/done/cancelled) | `reminder_at`（+`due_at`） | — | — | ✅ `src/features/todo/scopeHandler.ts` |
| 笔记 note | `urn:shiguang:object:note:1` | 1.4.0 | `title`,`content` | `content`(Markdown) | `status`(draft/writing/done/archived) | `reminder_at` | `pinned_at` | `reviewed_at` | ✅ `src/features/note/scopeHandler.ts`（本次新增） |
| 视觉 media | `urn:shiguang:object:media:1` | 1.1.1 | `title`,`media_kind` | `caption` / `ocr_text` | —（`media_kind` 为 facet） | ❌ 无字段 | — | `reviewed_at` | ✅ `src/features/media/scopeHandler.ts` |
| 灵感 idea | `urn:shiguang:object:idea:1` | 1.1.0 | `title`,`content` | `content` | `status`(spark/growing/ready/archived) | `reminder_at` | `pinned_at` | — | ✅ `src/features/idea/scopeHandler.ts` |
| 任务 task | `urn:shiguang:object:task:1` | 1.2.0 | `title`,`content`,`status` | `content` | `status`(queued/awaiting_approval/running/completed/failed) | `reminder_at` | — | — | ✅ `src/features/task/scopeHandler.ts` |
| 剪藏 clip | `urn:shiguang:object:clip:1` | 1.2.0 | `title`,`source_url` | `content`(离线快照) | —（`progress` 进度） | ❌ 无字段 | — | `reviewed_at` | ✅ `src/features/clip/scopeHandler.ts` |
| 账单 bill | `urn:shiguang:object:bill:1` | 1.1.0 | `title`,`amount` | `notes` | `status`(unpaid/paid/cancelled) | `reminder_at`（+`due_at`） | — | — | ✅ `src/features/bill/scopeHandler.ts` |
| 日程 event | `urn:shiguang:object:event:1` | 1.0.0 | `title`,`start_at` | `content` | `status`(scheduled/in_progress/done/cancelled) | `reminder_at`（+`start_at`） | — | `reviewed_at` | ✅ `src/features/event/scopeHandler.ts`（object 作用域） |
| 联系人 contact | `urn:shiguang:object:contact:1` | 1.1.0 | `title` | `content` | `status`(active/archived) | `reminder_at`（生日派生） | — | — | ✅ `src/features/contact/scopeHandler.ts`（object 作用域） |
| 自定义 custom | `urn:shiguang:object:custom:<slug>:1` | 1.0.0（生成） | `title` | 用户自定义字段 | 若用户定义了枚举状态字段 | 无内置字段 | — | — | ❌ 无专属处理器（走通用兜底） |

**信封层**（所有类型共有，`additionalProperties: true`）：`object_id` / `spec_urn` / `schema_version` /
`raw_entry_ids` / `tags` / `privacy{local_only,allow_vector}` / `payload` / `field_locks` / `version_hlc` /
`created_at` / `updated_at`；墓碑 `deleted_at` / `purged_at` / `deleted_by` / `delete_reason` /
`restored_at` / `revision`。检索时 `tags`（权重 2.5）与 `spec_urn`（1）是隐式字段。

---

## 2. AI 分流规则编号表（`server/ai/prompt.ts`）

| 规则编号 | 覆盖类型 | 主题 |
| --- | --- | --- |
| 1 | 全部 | 标题提炼（≤12 字动作标题） |
| 2 | 全部 | 时间规划（`started_at` / `due_at`，沿用注入时区） |
| 3 | 全部 | 状态规划（`open` / `in_progress` / `done`+`completed_at` / `cancelled`+`cancelled_at`） |
| 4 | 全部 | 提醒规划（`reminder_at` 必须带时区偏移的 ISO 8601） |
| 5 | 全部 | 拆分原则（一件事拆不拆） |
| 6 | 全部 | 优先级（low/normal/high/urgent） |
| 7 | 附件类 | 图片 OCR 写 `ocr_text` + `caption`，不得杜撰 URL/数字 |
| 8 | 全部 | 输出 JSON 形状（`items[]`、`answer`、可选 `object_id`/`temp_id`） |
| 9 | 全部 | 新建对象必须全字段（可空给 `null`、数组给 `[]`，不输出客户端派生字段） |
| 10 | **event** | 日程分流（`start_at` 必填、`end_at`、`all_day`） |
| 11 | **contact** | 联系人分流（`birthday` date-only、`anniversaries`、派生 `reminder_at`） |
| 12 | 全部 | 口语时段默认时刻表（晚上 19:00 等；event 提醒 = start−1h、todo = due−1h、bill = 到期日 09:00） |
| 13 | **note** | 会议纪要 / 笔记 / 文章 / 总结 / 清单草稿 → Markdown 正文、`render_mode="markdown"`、`status="draft"` |
| 14 | **idea** | 灵感 / 想法 / 点子 / 片段念头；与 todo 的边界（有明确执行动作才 todo） |
| 15 | **media** | 图片 / 截图 / 语音 / 视频 / 附件原件；`ocr_text` 仅基于真实识别、音频转写原文落 `ocr_text` |
| 16 | **task** | 异步多步长任务；`status="queued"`、`content`=可验证执行目标、`permission_scope` 默认 `local_read` |
| 17 | **clip** | URL / 网页剪藏；`source_url` 必填、`content` 由服务端抓取回填、禁止编造网页正文 |

`bill` 的分流规则分散在硬规则 4（提醒）、硬规则 12（到期日 09:00）与「允许的 spec_urn」第 7 段（账单/订阅全字段约束）。
`todo` 无独立「分流规则」编号（由 1–6 与清单第 1 段覆盖）。
**注意**：允许清单（`server/ai/prompt.ts` 末尾 1.–9.）是字段速查，规则 13–17 只补分流与默认值，不改变任何必填集。

`src/utils/intentRules.ts` 另外提供 10 条**预置意图规则**（关键词命中 → 一句处理指令，附加在请求文本末尾）：
`builtin_bill_due_reminder`、`builtin_remind_me`(todo)、`builtin_amount_bookkeeping`(bill)、`builtin_url_clip`、
`builtin_idea`、`builtin_media_capture`、`builtin_note_article`、`builtin_task_execute`、
`builtin_event_schedule`、`builtin_contact_profile`。
本次同步修正了两处与 schema 不一致的指令：`builtin_media_capture` 的 `media_kind` 枚举（旧文案写
`screenshot/screen_recording`，schema 只有 `whiteboard/receipt/photo/audio/video/document`）与
`builtin_amount_bookkeeping` 的 `billing_cycle`（旧文案写 `once`，schema 只有 `one_time/monthly/quarterly/yearly`）。

`src/utils/agentOrchestrator.ts` 的 `SPEC_CLUE_KEYWORDS` 覆盖 9 种类型（「≥2 个不同类型线索 + 复合连接词」才走 agent）：

| 类型 | 线索词 |
| --- | --- |
| event | 会议、开会、日程、预约、行程、活动、体检、见面、聚餐、约会、面试 |
| contact | 联系人、电话、微信、邮箱、生日、纪念日、朋友、同事、同学 |
| note | 笔记、纪要、记录、文章、总结、报告、文档、**草稿、清单** |
| bill | 账单、扣款、续费、订阅、发票、预算、块钱、元、¥ |
| todo | 待办、提醒、别忘、记得 |
| task | 任务、帮我执行、自动化 |
| idea | 灵感、想法、点子 |
| clip | http://、https://、www.、链接、网址 |
| media | 截图、照片、拍照、录屏、**图片、语音、附件** |

---

## 3. 工具 × 对象矩阵（`AGENT_TOOL_SPECS`，9 个工具，C5 红线不变）

| 工具 | 副作用 / 权限 / 可撤销 | todo | note | media | idea | task | clip | bill | event | contact | custom |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `search_objects` | none / local_read / — | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅（可按 `spec_urn` 限定） |
| `get_object` | none / local_read / — | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `create_object` | write / local_write / 可撤销 | ✅ 必填 `title,status` | ✅ 必填 `title,content` | ✅ 必填 `title,media_kind` | ✅ 必填 `title,content` | ✅ 必填 `title,content,status` | ✅ 必填 `title,source_url` | ✅ 必填 `title,amount` | ✅ 必填 `title,start_at` | ✅ 必填 `title` | ✅ 必填 `title`（URN 形如 `urn:shiguang:object:custom:<slug>:1`） |
| `patch_object` | write / local_write / 可撤销 | ✅ 部分更新（尊重 `field_locks`） | ✅ 追加正文改写 `content`（客户端自动派生 `word_count`/`reading_minutes`/`last_edited_at` 并收集 `[[双链]]` → `references`） | ✅（`caption`/`ocr_text`/`media_kind`/`reviewed_at`） | ✅ | ✅（`status`/`summary`/`logs`） | ✅ 但 `source_url` 是 immutable，改写会被 `applySyncOp` 拒绝 | ✅ | ✅ | ✅（`birthday`/`anniversaries` 会触发派生 `reminder_at`） | ✅（`title` 与用户自定义字段） |
| `set_relation` | write / local_write / 可撤销 | references / related_to | references（双链/引用）/ related_to | references / related_to | 同左 | 同左 | 同左 | 同左 | **attendee（仅 event → contact）** / references / related_to | **attendee 的 dst（仅作为 event 的 attendee 目标）** / references / related_to | references / related_to |
| `set_reminder` | write / local_write / 可撤销 | ✅ `reminder_at` | ✅ | ❌ **无此字段**（步骤会被丢弃） | ✅ | ✅ | ❌ **无此字段** | ✅（默认到期当天 09:00） | ✅ | ✅（由生日/纪念日派生） | ❌ |
| `create_task` | write / local_write / 可撤销 | ❌ | ❌ | ❌ | ❌ | ✅ **唯一产出的类型**（`status=queued`，`permission_scope` 只允许 `local_read`/`local_write`，默认 `local_read`） | ❌ | ❌ | ❌ | ❌ | ❌ |
| `fetch_page` | network_read / network_read / 不可撤销 | 抓取结果只能用于本地 `create_object`/`patch_object`：落到 `clip.content`（配 `source_url`）或 `note.content`（正文标注来源 URL）；`url` 必须逐字出现在用户原文 | | | | | | | | | |
| `answer` | none / local_read / — | 任意类型（引用只能来自候选 / 检索 / 当前对象里真实存在的字段值） | | | | | | | | | |

**白名单外（禁止）**：`merge_objects` / `delete_object` / `convert_object` / `purge_object` / `exec` /
`network` / `http_request` / `run_command` / `fetch_url`（`AGENT_FORBIDDEN_TOOLS`）。
`derived_from` / `merged_into` / `subtask_of` 不在 `AGENT_RELATION_KINDS` 内，模型写入会被 `sanitizeAgentSteps` 丢弃。

工具权限档位（`TOOLS_BY_PERMISSION`）：`local_read` = 只读 4 个（`search_objects`/`get_object`/`answer` + 无副作用工具）；
`local_write` = 只读 + 4 个写工具（`create_object`/`patch_object`/`set_relation`/`set_reminder`/`create_task`）；
`network_read` = 只读 + `fetch_page`；`network` / `exec` 永远为空。

---

## 4. 逐对象契约

每节固定九小节：契约 / AI 分流 / 确定性命令 / Agent 语义 / 时间与提醒 / 关系 / 检索权重 / 生命周期 / 已知缺口。

### 4.1 待办 todo（v1.2.1）

- **契约**：`urn:shiguang:object:todo:1`；必填 `title`、`status`。字段：`status`(open/in_progress/done/cancelled)、
  `priority`(low/normal/high/urgent，默认 normal)、`due_at` / `started_at` / `completed_at` / `cancelled_at` /
  `reminder_at`（ISO 8601 带时区或 null）、`notes`(crdt)、`subtasks[{id,text,done}]`、`recurrence`（文案）、
  `recurrence_rule`（结构化循环规则，ADR-023）、`location`。
  声明性 `actions`：`toggle_done`、`toggle_subtask`、`decompose_subtasks`、`start_todo`、`complete_todo`、
  `cancel_todo`、`reopen_todo`；`events` 5 个（todo.created/updated/completed/cancelled/reopened，仅声明）。
- **AI 分流**：硬规则 1–6（标题 / 时间 / 状态 / 提醒 / 拆分 / 优先级）、规则 12（口语时段表）、允许清单 §1；
  意图规则 `builtin_remind_me`；线索词 待办/提醒/别忘/记得。**无专属分流规则编号**（由通用硬规则覆盖）。
- **确定性命令**（`src/features/todo/scopeHandler.ts`，type + object 双作用域）：
  - type：「新建 明天下午3点 开会」「添加 车辆保养」「把车辆保养改到明天」「车辆保养改到 下周一 3点」
    「把车辆保养推迟一天」「车辆保养 设为已完成」「把 X 标记为进行中」。
  - object：「改到明天」「推迟到周五」「取消这个待办」「设为进行中」「标记为已完成」「加子任务 买牛奶」
    「追加备注 带上充电器」。
  - 状态迁移通过 `buildTodoStatusPatch` 派生 `completed_at` / `cancelled_at`（core 纯函数）。
- **Agent 语义**：`create_object`（必填 `title`,`status`；`started_at` 无明确说明填当前时间）；
  `patch_object` 部分更新（对 triage 注入的默认值有专门防护：不会把已完成的待办改回 `open`、不会把 `priority` 降回
  `normal`、不会用当前时刻覆盖已有 `started_at`）；`set_reminder` 直接写 `reminder_at`；
  `set_relation` 只允许 `references` / `related_to`（`subtask_of` 声明存在但**无写入方**）。
- **时间与提醒**：`due_at` 为截止时刻（ISO 带时区）；`reminder_at` 是独立的提醒时刻字段，无提醒时刻时默认
  `due_at − 1h`（prompt 规则 12）。**每日结算**：`open`/`in_progress` 且 `due_at + 24h` 已过 → 生成
  「已逾期」notice（**默认只提示不写库**；`autoCompleteOverdueTodos` 显式开启才会写
  `status=done`+`completed_at`，且尊重 `payload.status` 人工锁与「今日已扫过」幂等守卫）。
- **关系**：`derived_from`（todo → 产生它的 raw_entry，由客户端写入）；`references`（@引用 / 关联）；
  `related_to`；`merged_into`（合并时由 `buildMergedIntoRelation` 写入来源对象）。
- **检索权重**（`search-config.ts`）：`title` 3、`tags` 2.5、`subtasks[].text` 1.2、`notes` 1、`location` 1、
  `recurrence` 0.5；facet（`status` / `priority` / `due_at`）走默认 2。
- **生命周期**：合并（同 spec 池）+ 软删（墓碑可恢复）+ 转类型（`parseConvertCommand`：待办转笔记/灵感/任务/剪藏/视觉/账单/日程/联系人；
  `convertedPayload` 落到 todo 时为 `{title,status:'open',priority:'normal',started_at:now,notes}`）；
  转成 todo 后的来源对象被软删、`delete_reason='converted_to:<newId>'`。
- **循环规则（ADR-023 / item 92）**：`recurrence_rule` 由 `@shiguang/core` 的 `recurrence.ts` 求下一次触发，
  每日结算把 `reminder_at` 派生到下一次 occurrence（`reason: recurrence_reminder_derived`），`due-reminders`
  照旧只认 `reminder_at` → 同一规则反复提醒且不重复响。`recurrence`（自由文本）仅作人类可读文案。
- **已知缺口**：`count`（最多触发 N 次）未实现（只支持 `endsAt`）；`subtask_of` 关系无写入方；
  `actions`（拆子任务 / 重开等）为声明性元数据，未接事件总线。

### 4.2 笔记 note（v1.4.0）

- **契约**：`urn:shiguang:object:note:1`；必填 `title`、`content`（Markdown，merge=crdt）。字段：`summary`、
  `key_points[]`、`category`、`status`(draft/writing/done/archived，默认 draft)、`aliases[]`、`media_refs[]`、
  `cover_ref`、`pinned_at`（**唯一置顶字段**：`pinned_at != null` 即置顶）、`render_mode`(markdown/plain，默认 markdown)、
  `word_count` / `reading_minutes` / `last_edited_at`（**系统派生**）、`reviewed_at`、`reminder_at`。
  声明性 `actions`：`toggle_pin`、`set_render_mode`、`set_status`、`mark_reviewed`、`summarize`、`export_markdown`、
  `extract_todos`、`restore_note`；`events` 7 个（声明性）。
- **AI 分流**：**规则 13**（会议纪要 / 笔记 / 文章 / 总结 / 清单草稿 / 把网页或文件内容整理成笔记 → note，
  `content` 用 Markdown、`render_mode="markdown"`、`status` 默认 `draft`；只是念头用 idea、有区间活动用 event）；
  允许清单 §2（明确禁止模型输出 `pinned_at` / `word_count` / `reading_minutes` / `last_edited_at` / `reviewed_at` /
  `reminder_at`——这些由客户端维护）；意图规则 `builtin_note_article`；线索词含 纪要 / 草稿 / 清单。
- **确定性命令**（`src/features/note/scopeHandler.ts`，**本次新增**，type + object 双作用域，模块加载即注册）：
  - type：「新建笔记 周会纪要：…」「记录笔记 X」「笔记：X」→ 新建 `{title, content, summary:'', status:'draft', render_mode:'markdown'}`；
    「把 架构梳理 设为 撰写中」「把 旧笔记 归档」；「把 置顶候选 置顶」「取消置顶 已置顶」；
    「给 对象矩阵 加标签 #架构、文档」「删除 对象矩阵 的标签 架构」。
  - object：「追加正文：…」「补一段 …」（Markdown 空行分隔追加 → `payload.content`）；
    「标题改为「对象后端接口矩阵」」「改名为 X」；「加标签 #架构 文档」「删除标签 架构」；
    「状态改为 已定稿」「定稿」「归档」；「切换为纯文本」「Markdown 渲染」；
    「置顶这条笔记」「取消置顶」；「提醒我 明天 9 点」「取消提醒」（写 `reminder_at`，本地时区偏移）；
    「摘要：…」「分类：…」「加要点：…」「加别名 …」「标记已回看」；
    「关联 [[SQLite FTS5]]」→ 正文追加 `[[SQLite FTS5]]`；「关联 提交周报」（非 note 目标）→ 追加
    `@提交周报 <idprefix>` mention。未命中一律 `handled:false` 回落通用兜底 / AI。
  - 依赖 App 的两个既有派生：`applyHumanFieldPatch` 对 note 的 `payload.*` 写入会成对写
    `word_count`/`reading_minutes`/`last_edited_at`（`buildNoteEditPatch`，system op）；
    对 `payload.content` 写入会 `parseWikiLinks` → `matchWikiLinkToNotes` → 写 `references` 关系。
- **Agent 语义**：`create_object`（必填 `title`,`content`，全字段含 `key_points:[]`/`aliases:[]`/`media_refs:[]`、
  `cover_ref:null`、`render_mode:"markdown"`、`status:"draft"`）；`patch_object` 追加正文（`content` 走 append
  语义不覆盖）；`set_reminder` 直接写 `reminder_at`；`set_relation` 用 `references`（双链 / 引用）；
  `fetch_page` 抓取结果回填 `note.content` 时必须在正文标注来源 URL（prompt【联网抓取的硬规则】）。
  不传 `pinned_at`（客户端派生/人工）。
- **时间与提醒**：`reminder_at`（ISO 带时区）、`reviewed_at`、`last_edited_at`（派生）、`pinned_at`（置顶时间戳，非时间语义）。
  **每日结算不涉及 note**（`daily-sweep.ts` 的 switch 没有 note 分支）。**到点提醒**：见 §6（客户端 pass 已实现，服务端不调度）。
- **关系**：`references`（`[[双链]]` / `@引用` → 其它对象；双链匹配标题或 `aliases`，未命中静默忽略）；
  `related_to`；`derived_from`（note → raw_entry）；`merged_into`。
- **检索权重**：`title` 3、`aliases` 2.5、`tags` 2.5、`summary` 2、`category` 1.5、`key_points` 1.2、`content` 1；
  facet `render_mode` 走默认 2（`status` 亦为 facet）。
- **生命周期**：合并（同 spec；`content` 走 append 段落合并、数组 union、标量冲突保留 target 并在提示里列出冲突字段）；
  软删可恢复（`restore_note` 语义）；转类型（`convertedPayload` 落到 note 时 `{title, content: notesText || title, status:'draft'}`，
  正文取自来源对象的 append 字段拼接文本）；被 `idea` 的「孵化为笔记」命令新建（`src/features/idea/scopeHandler.ts`）。
- **已知缺口**：`media_refs` / `cover_ref` 无专属命令（仅字段与表单）；`extract_todos` / `summarize` / `export_markdown`
  为声明性 action，无确定性命令；「关联 <非 note 标题>」只写入正文 mention，**跨类型 references 关系不会即时落库**
  （由后续 triage / 本地命令路径的 `writeReferenceRelations` 补齐）；`@引用` 的 `idprefix` 由 `formatMention` 生成，
  依赖对象 id 的 `objectIdPrefix`。

### 4.3 视觉 media（v1.1.1）

- **契约**：`urn:shiguang:object:media:1`；必填 `title`、`media_kind`(whiteboard/receipt/photo/audio/video/document)。
  字段：`caption`、`ocr_text`、`media_refs[]`（blob_id）、`timestamps[]`、`extracted_meta{}`、`reviewed_at`、
  `captured_at`、`location`、`duration_s`。声明性 `actions`：`rerun_ocr`、`save_as_note`；`events` 2 个。
  **无 `content` 字段，无 `reminder_at` 字段。**
- **AI 分流**：**规则 15**（图片 / 截图 / 录屏 / 语音 / 视频 / 附件原件 → media；`caption` 描述画面、
  `ocr_text` 只写真实识别到的文字、识别不出给空串、严禁杜撰；**音频转写原文逐字写入 `ocr_text`**，
  要成文整理时另建 note 并标注来源；`captured_at`/`location`/`duration_s` 有依据才填）+ 硬规则 7；
  意图规则 `builtin_media_capture`（本次已修正枚举与字段名为 schema 合法值）；线索词含 图片/语音/附件。
- **确定性命令**（`src/features/media/scopeHandler.ts`，type + object）：
  - type：「标记 <标题> 已回看」；「新建白板 X」「新建票据 X」「添加一张照片 X」（按 kind 词新建，写 `media_refs`
    等默认值）；「按 票据 筛选」（只提示，不写库）。
  - object：「标记已回看 / 回看过了」；「改为白板」「类型改为票据」（`media_kind`）；
    「追加描述 X / 补充描述 X」（`caption` 空行追加）。「备注 X」走通用兜底（`APPEND_FIELD_BY_SPEC[MEDIA]='caption'`）。
- **Agent 语义**：`create_object`（必填 `title`,`media_kind`，`media_refs` 记 blob_id，无依据字段给 null/[]）；
  `patch_object`（`caption`/`ocr_text`/`media_kind`/`reviewed_at`）；**`set_reminder` 不可用**（无 `reminder_at`，
  步骤会在执行期被丢弃 / 记 correction）；`set_relation` 用 `references`（如指向来源 note / event）/ `related_to`。
- **时间与提醒**：`captured_at`（拍摄/采集时间，ISO 带时区）、`reviewed_at`、`duration_s`（秒，非时间戳）。
  无 `reminder_at`，**不参与每日结算**。**没有到点提醒**（该类型没有 `reminder_at` 字段，不是调度缺口）。
- **关系**：`references`（media → note / clip 等来源）、`related_to`、`derived_from`（media → raw_entry / blob 来源输入）、
  `merged_into`。
- **检索权重**：`title` 3、`tags` 2.5、`caption` 2、`ocr_text` 1、`location` 1、`extracted_meta` 0.8；
  facet `media_kind` 走默认 2。
- **生命周期**：合并（`caption` 走 append 段落、数组 union）、软删、转类型（`convertedPayload` → media 时
  `{title, media_kind:'document', caption: notesText}`）。`save_as_note`（OCR 转笔记）为声明性 action，当前由对象页按钮驱动，
  无 scope 命令。
- **已知缺口**：**无 `content` 字段**——「音频转写文本进 content」在 media schema 里落 `ocr_text`（已在规则 15 写明）；
  `timestamps[]` / `extracted_meta` / `duration_s` 仅数据字段，无专属命令；`rerun_ocr` / `save_as_note` 无 scope 命令；
  无 `reminder_at`（因此 media 不可能被提醒）。

### 4.4 灵感 idea（v1.1.0）

- **契约**：`urn:shiguang:object:idea:1`；必填 `title`、`content`。字段：`trigger_context`（统一表达触发来源/场景）、
  `status`(spark/growing/ready/archived)、`next_question`、`reminder_at`、`pinned_at`（卡片流置顶）。
  声明性 `actions`：`advance_status`、`promote_to_note`、`expand_angles`；`events` 2 个。
- **AI 分流**：**规则 14**（灵感 / 想法 / 点子 / 片段念头 → idea，`content` 保留原话、`trigger_context` 写触发场景、
  `status` 默认 `spark`、`next_question` 写待验证问题；**有明确执行动作 + 时间/提醒才落 todo**，纯念头不拆 task）+
  允许清单 §4；意图规则 `builtin_idea`；线索词 灵感/想法/点子。
- **确定性命令**（`src/features/idea/scopeHandler.ts`，type + object，`registerIdeaScopeHandlers()` 由 IdeaView 挂载时注册 / 卸载注销）：
  - type：「新建灵感 X」「记录灵感 X」「灵感：X」→ 新建 `status:'spark'`；「把 <标题> 推进」「推进到可立项」；
    「把 <标题> 设为/标记为 可立项」；「把 <标题> 归档」。
  - object：「推进成熟度」「推进」「推进到可立项」「升级」「设为 孵化中」「归档」；
    「追加 X / 补充 X / 补一句」→ `content` 空行追加；「触发场景：X / 触发来源：X」「下一步问题：X」；
    「孵化为笔记」→ `createObject(NOTE, {title, content, summary, category:'灵感孵化', status:'draft'})`。
- **Agent 语义**：`create_object`（必填 `title`,`content`，`status:"spark"` 起步）；`patch_object`（`content` 追加、
  `status`、`trigger_context`、`next_question`）；`set_reminder` ✅；`set_relation` 用 `references` / `related_to`。
- **时间与提醒**：`reminder_at`（ISO 带时区）、`pinned_at`（置顶时间戳）。**每日结算不涉及 idea**。到点提醒走客户端 pass（ADR-015，§6；服务端不主动调度）。
- **关系**：`references`（关联 / 孵化来源）、`related_to`、`derived_from`、`merged_into`。
- **检索权重**：`title` 3、`tags` 2.5、`next_question` 2、`trigger_context` 1.5、`content` 1；facet `status` 走默认 2。
- **生命周期**：合并（`content`/`trigger_context`/`next_question` append 段落）、软删、转类型
  （`convertedPayload` → idea `{title, content: notesText || title, status:'spark'}`）；`parseConvertCommand` 的
  「这个想法可以立项了，帮我建个任务」→ convert 到 task。
- **已知缺口**：「把某个想法里的 `next_question` 变成待办 / 验证任务」无确定性命令；`expand_angles` 为纯声明；
  pinned_at 无 idea 专属命令（idea 的置顶只在 UI 侧按钮，note 有 scope 命令）。

### 4.5 任务 task（v1.2.0）

- **契约**：`urn:shiguang:object:task:1`；必填 `title`、`content`、`status`。字段：`status`
  (queued/awaiting_approval/running/completed/failed)、`permission_scope`(local_read/local_write/network/exec，
  **声明性**：`network`/`exec` 在 Agent v1 不开放)、`summary`、`artifacts[]`、`logs[]`、`completed_at`、
  `reminder_at`、`requested_by`、`estimate_minutes`、以及运行期字段 `runtime`、`approval_reasons`、`error_message`
  （由 `src/utils/taskRuntime.ts` 维护）。声明性 `actions`：`approve_run`、`mark_completed`；`events` 3 个。
- **AI 分流**：**规则 16**（异步多步长任务 → task，`status="queued"`、`content` 写可验证执行目标/完成标准、
  `permission_scope` 默认 `local_read`、`local_write` 需明确授权、`network`/`exec` 一律不填；一句话能做完的用 todo）+
  允许清单 §5；意图规则 `builtin_task_execute`；线索词 任务/帮我执行/自动化。
- **确定性命令**（`src/features/task/scopeHandler.ts`，type + object，模块加载即注册）：
  - type：「新建任务 X」「任务：X」→ 新建 `status:'queued', permission_scope:'local_read'`；
    「把 <标题> 设为 running / 完成 / 失败 / 待授权 / 排队中」（写 status + 派生时间戳 + 日志行）；
    「授权 <标题> / 批准执行 <标题> / 允许执行 <标题>」→ 等价 `handleApproveTask`（转 `running`）；
    「取消 <标题> / 拒绝 / 放弃」。
  - object：「追加日志 X / 记录日志 X」→ `appendTaskLog`（`logs` 时间线）；「追加执行说明 X / 补充说明 X」→ `summary` 追加；
    「标记完成」等状态命令。
- **Agent 语义**：`create_task`（**唯一**产出 task 的工具：`content` 必填、`title` 缺省用 content 提炼、
  `permission_scope` 只允许 `local_read`/`local_write`，传 `network`/`exec` 会被 sanitizer 拒绝并记 correction）；
  `create_object` 也能建 task（需显式 `status`）；`patch_object`（`status`/`summary`/`logs`）；
  `set_reminder` ✅；`set_relation` 用 `references`（产物 note/clip）与 `related_to`。
- **时间与提醒**：`completed_at`、`reminder_at`、`estimate_minutes`、运行期 `runtime`（起止/心跳）。
  **每日结算不涉及 task**。到点提醒由客户端跑（`src/utils/dueReminders.ts:runDueReminderPass`，ADR-015 §1.5；启动 + 每次变可见 + 可见时每 60s tick，服务端不主动调度），运行期由 `src/utils/taskRuntime.ts` 驱动
  （`awaiting_approval` 门禁 + 步数/超时预算）。
- **关系**：`references`（task → 产物对象）、`related_to`、`derived_from`、`merged_into`。
- **检索权重**：`title` 3、`tags` 2.5、`summary` 2、`content` 1.5、`artifacts[].name` 1.5、`logs` 0.8；
  facet `status` / `permission_scope` 走默认 2。
- **生命周期**：合并（`content`/`summary` append、数组 union）、软删（运行中任务被删时由运行时收敛）、转类型
  （`convertedPayload` → task `{title, content: notesText || title, status:'queued', permission_scope:'local_read'}`）。
- **已知缺口**：`permission_scope` 仍是**声明性元数据**（执行期不真正拦截 `exec` 级动作，见 schema-inventory §4）；
  没有「任务调度器」（task 不会自己排队跑完，需运行时入口触发）；`artifacts` / `estimate_minutes` / `requested_by` 无专属命令。

### 4.6 剪藏 clip（v1.2.0）

- **契约**：`urn:shiguang:object:clip:1`；必填 `title`、`source_url`（merge=**immutable**，经 `safeExternalUrl` 校验）。
  字段：`content`（离线快照 Markdown，crdt）、`key_points[]`（UI 文案「高亮摘录」）、`site_name`、`reviewed_at`、
  `captured_at`、`progress`(0–1)。声明性 `actions`：`open_source`、`export_markdown`；`events` 2 个。
  **无 `reminder_at` 字段。**
- **AI 分流**：**规则 17**（URL / 网页链接 → clip，`source_url` 必填并逐字沿用、`content` 由服务端抓取回填、
  无正文依据给空串、严禁凭链接编造正文、不要用 note 代替 clip）+ 允许清单 §6 + 【联网抓取的硬规则】（ADR-013）；
  意图规则 `builtin_url_clip`；线索词 http(s)://、www.、链接、网址。
- **确定性命令**（`src/features/clip/scopeHandler.ts`，type + object，模块加载即注册）：
  - type：「新建剪藏 <url> [标题]」「收藏 <url>」「剪藏 <url>」/ 直接粘贴 URL → 新建 + **自动调
    `/api/clip/capture`**（ADR-010）回填 `title`/`site_name`/`content`；抓取失败降级「仅链接」并在 `content`
    写 `> ⚠️ 原文抓取失败（reason）…` 警告行；「把 <标题> 标记已回看」「标记 <标题> 已回看」。
  - object：「追加高亮 X / 添加摘录 X」→ `key_points` 追加（重复文本静默提示）；「标记已回看 / 回看过了」；
    「取消已回看」→ `reviewed_at=null`。「重新抓取」在详情页按钮（`src/components/clip/ClipDetailView.tsx`）触发。
- **Agent 语义**：`create_object`（必填 `title`,`source_url`；客户端 `enrichCreatedClipsWithCapture` 会补抓正文）；
  `patch_object`（`content` / `key_points` / `progress` / `reviewed_at`；**`source_url` 不可改写**——`applySyncOp`
  对 immutable 字段返回 `applied:false`）；**`set_reminder` 不可用**（无字段）；
  `set_relation` 用 `references` / `related_to`；`fetch_page` 抓取结果直接落 `clip.content`。
- **时间与提醒**：`captured_at`（保存时间）、`reviewed_at`、`progress`（阅读进度，非时间戳）。
  无 `reminder_at`。**每日结算**：未回看且 `progress` 非正、`captured_at`（缺则 `created_at`）超过 7 天 →
  生成「积压未读剪藏」notice（**只提示，不写字段**）。
- **关系**：`references`、`related_to`、`derived_from`、`merged_into`。
- **检索权重**：`title` 3、`tags` 2.5、`site_name` 2、`source_url` 1.5、`key_points` 1.5、`content` 0.8；
  facet `site_name` 已在 override 内（2）。
- **生命周期**：合并（`content` append、`key_points` union、`source_url` 保留 target）、软删、转类型
  （`convertedPayload` → clip `{title, source_url: 源 source_url 或 shiguang://converted/<id>, content, key_points:[]}`）；
  **转类型的目标若为 clip 会带一个占位 source_url**（`shiguang://converted/...`），需人工替换。
- **已知缺口**：无 `reminder_at`（稍后读没有提醒）；`progress` 由 UI 维护，无 scope 命令；`open_source` /
  `export_markdown` 为声明性 action（前端按钮实现，不是 scope 命令）。

### 4.7 账单 bill（v1.1.0）

- **契约**：`urn:shiguang:object:bill:1`；必填 `title`、`amount`(number ≥0，0.01 步长)。字段：`currency`(默认 CNY)、
  `billing_cycle`(one_time/monthly/quarterly/yearly)、`due_at`（**全库唯一 date-only 例外** `YYYY-MM-DD`）、
  `status`(unpaid/paid/cancelled；**`overdue` 由 `due_at` 派生，不落库**)、`category`、`account`、`auto_renew`、
  `reminder_at`（ISO 带时区）、`notes`。已砍除字段：`paid_at`、`merchant`、`recurrence`。
  声明性 `actions`：`mark_paid`、`edit_amount`；`events` 0 个。
- **AI 分流**：硬规则 4（提醒）、硬规则 12（bill 提醒默认到期当天 09:00）+ 允许清单 §7（全字段覆盖、`due_at` 无时区、
  `billing_cycle` 四值、禁输出 `paid_at`/`merchant`/`recurrence`/`overdue`）+ 硬规则「object 作用域：到期后提醒续费 /
  提前 N 天提醒 / 取消提醒 → 改 `reminder_at`，`due_at` 为空不要瞎编」；意图规则
  `builtin_bill_due_reminder` + `builtin_amount_bookkeeping`（本次修正了 `billing_cycle` 枚举）；
  线索词 账单/扣款/续费/订阅/发票/预算/块钱/元/¥。
- **确定性命令**（`src/features/bill/scopeHandler.ts`，type + object，模块加载即注册）：
  - type：「新建账单 <名称> <金额> 每月X号」（解析金额 + 每月 N 号 → 最近未来 `due_at` + `billing_cycle=monthly`）；
    「把 <名称> 标记已付」（单条 / 「把两条 X 都标记为已付」/「把所有未付账单标记为已付」→ `mark_paid` 以上一个
    `due_at` 为锚点推算下一个扣款日，**单次原子 batch** `patchObjectFields`，月末锚定不漂移）。
  - object：「标记已付 / 标记为已付」；「改金额为 X / 金额改为 X」（原子 batch）；「到期后提醒续费」「提前 N 天提醒我」
    「设置提醒」「提醒时间 2027-01-20 09:00」（`planBillReminder`：默认到期当天 09:00 本地，提前 N 天，显式日期优先）；
    「取消提醒」；「取消订阅 / 不续费了 / 不再续费 / 关闭自动续费 / 退订」→ `auto_renew=false`（带「提醒」的句子不走此分支）。
- **Agent 语义**：`create_object`（必填 `title`,`amount`，账单必须覆盖全部 11 字段；`due_at:null`、`reminder_at:null`
  无依据给 null）；`patch_object`（`amount`/`status`/`due_at`/`reminder_at`/`auto_renew`…；`amount` 变更走字段锁保护）；
  `set_reminder` ✅（`reminder_at` ISO 带时区）；`set_relation` 用 `references`（发票 note / 合同）/ `related_to`。
- **时间与提醒**：`due_at`（date-only，展示/提醒时转本地）、`reminder_at`（ISO 带时区，独立字段）。
  **每日结算**：`unpaid`（或 status 缺失）且 `due_at` 已过 → notice「账单「X」已过到期日（MM-DD）」；
  超过 30 天 → notice「已逾期 N 天仍未付，是否标记已付？」。**永不自动标记已付**（ADR-012 §2.3）。
- **关系**：`references`（账单 → 发票/凭证 note 或 media）、`related_to`、`derived_from`、`merged_into`。
- **检索权重**：`title` 3、`tags` 2.5、`category` 1.5、`account` 1.5、`notes` 1；
  facet 默认 2：`status` / `billing_cycle` / `due_at` / `currency`。
- **生命周期**：合并（`notes` append、数组 union；`amount`/`due_at`/`status` 冲突保留 target 并上报冲突）；
  软删；转类型（`convertedPayload` → bill：`amount` 继承源（非负否则 0）、`currency:'CNY'`、
  `billing_cycle:'one_time'`、`due_at:null`、`status:'unpaid'`、`reminder_at:null`）。
  「两条一样的续费账单，删掉重复的那条」走 merge（`deleteDuplicates`）。
- **已知缺口**：「本月已付」的历史流水由 OpLog 留痕，**没有 `paid_at` 字段**（契约刻意删除）；
  跨币种不合并统计（`billStats` 按币种分组）；`mark_paid` / `edit_amount` 为声明性 action 名（实现走 scopeHandler）。

### 4.8 日程 event（v1.0.0）

- **契约**：`urn:shiguang:object:event:1`；必填 `title`、`start_at`（ISO 带时区）。字段：`content`(crdt)、
  `status`(scheduled/in_progress/done/cancelled，默认 scheduled)、`priority`(low/normal/high/urgent，默认 normal)、
  `end_at`（区间 `[start_at, end_at)`）、`all_day`（默认 false；true 时 `start_at`=当天 00:00、`end_at`=结束日次日 00:00）、
  `location`、`reminder_at`、`recurrence`、`captured_at`、`reviewed_at`、`key_points[]`、`media_refs[]`。
  **参与人不进 payload**，走 relations 的 `attendee`。声明性 `actions`：`mark_done`、`reschedule`；`events` 0 个。
- **AI 分流**：硬规则 10（日程分流，`start_at` 必填，有区间填 `end_at`，只给日期 → `all_day=true`，
  `status` 默认 `scheduled`，不要把有区间的事件拆成 todo）、硬规则 12（「请提醒我」→ `reminder_at = start_at − 1h`）+
  允许清单 §8；意图规则 `builtin_event_schedule`；线索词 会议/开会/日程/预约/行程/活动/体检/见面/聚餐/约会/面试。
- **确定性命令**（`src/features/event/scopeHandler.ts`，**仅 object 作用域**，App.tsx 模块加载注册）：
  「标记完成 / 完成这条日程」→ `status:'done'`；「进行中 / 开始」→ `in_progress`；「标记为已安排 / 重新安排」→ `scheduled`；
  「取消这条日程 / 作废」→ `cancelled`（写入走 `patchObjectFields` 原子 batch）。**无 type 作用域命令**。
  参与人增删由 `EventAttendeeSection`（`putRelation` / `deleteRelation`，`attendee`）完成，非 scope 命令。
  改期（`reschedule`）无 scope 命令，走 AI 补丁。
- **Agent 语义**：`create_object`（必填 `title`,`start_at`，全字段含 `all_day:false`、`priority:'normal'`、
  `status:'scheduled'`、`key_points:[]`、`media_refs:[]`，可空给 null；**参与人不写进 payload**）；
  `patch_object`（`start_at`/`end_at`/`status`/`location`/`reminder_at`/`recurrence`…）；
  `set_reminder` ✅（`reminder_at`）；`set_relation` **`attendee` 只允许 event → contact**
  （`src/utils/agentOrchestrator.ts` 对 src/dst 类型做校验，非法组合丢弃并记 correction），
  另可用 `references`（关联 note/clip）/ `related_to`。
- **时间与提醒**：`start_at` 必填、`end_at`（缺省时每日结算按 `start_at + 2h` 估算结束）、`captured_at`、`reviewed_at`、
  `reminder_at`。**每日结算**：`status==='scheduled'` 且 `end + 6h` 已过 → 原子写
  `status:'done'` + `reviewed_at: now`（尊重 `payload.status` / `payload.reviewed_at` 人工锁与「今日已扫过」守卫）。
  到点提醒走客户端 pass（ADR-015；启动 + 变可见 + 可见时 60s tick，服务端不调度）。
- **关系**：`attendee`（**唯一合法组合：src=event，dst=contact**，`ATTENDEE_RELATION_KIND`；
  `attendee-relations.ts` 统一约定）；`references`（议程 note / 附件）；`related_to`；`derived_from`；`merged_into`。
- **检索权重**：`title` 3、`tags` 2.5、`location` 1.5、`key_points` 1.2、`content` 1、`recurrence` 0.5；
  facet 走默认 2：`status` / `priority` / `start_at` / `all_day`。
- **生命周期**：合并（`content`/`key_points` 合并、`location`/时间字段冲突保留 target）、软删、转类型
  （`convertedPayload` → event：`start_at` 取源 `start_at`，否则取源 `due_at`，都没有则用当前时间；其余取默认值）。
- **已知缺口**：无 type 作用域确定性命令（列表页新建/改期只能走 AI triage 或表单）；`recurrence` 无展开器；
  `all_day` 无独立命令；`reschedule` 为声明性 action（无 scope 命令）。

### 4.9 联系人 contact（v1.1.0）

- **契约**：`urn:shiguang:object:contact:1`；必填 `title`（姓名/称呼）。字段：`summary`、`content`(crdt)、
  `status`(active/archived，默认 active)、`category`（关系分类）、`phone`、`email`、`organization`、`location`、
  `birthday`（**无时区** `YYYY-MM-DD`，每年按 MM-DD 重复）、`anniversaries[{label,date}]`（date 同为 date-only，
  merge=**lww 整组替换**）、`reminder_at`（由 `deriveContactReminderAt` 派生）、`media_refs[]`、`key_points[]`。
  声明性 `actions`：`set_status`；`events` 0 个。
- **AI 分流**：硬规则 11（联系人分流：`birthday` 无时区 `YYYY-MM-DD`、年份未知按当前年补齐/已过取明年、
  `anniversaries` `[{label,date}]`、有生日/纪念日时派生下一个未来 MM-DD 当地 09:00 的 `reminder_at`、`status` 默认 active、
  不要把生日纪念日另建 todo/event）+ 允许清单 §9；意图规则 `builtin_contact_profile`；
  线索词 联系人/电话/微信/邮箱/生日/纪念日/朋友/同事/同学。
- **确定性命令**（`src/features/contact/scopeHandler.ts`，**仅 object 作用域**，App.tsx 模块加载注册）：
  「把张三生日设成3月5号」「生日改成 1990-03-05」（`parseContactDate`：完整日期 / 月日自动补年）→ 写 `birthday`
  并派发 `deriveContactReminderAt` 派生的 `reminder_at`；「把结婚纪念日设成5月1号」→ 写 `anniversaries`（整组 lww）；
  「标记为已归档 / 恢复活跃」→ `status`。**无 type 作用域命令**。
- **Agent 语义**：`create_object`（必填 `title`，其余可空给 null / 数组给 []）；`patch_object`
  （`birthday`/`anniversaries` 变更 → 客户端以 system op 派生 `reminder_at`，尊重 `payload.reminder_at` 人工锁）；
  `set_reminder` ✅；`set_relation`：可作为 **event 的 `attendee` dst**，自身可发 `references`（名片 note/media）/
  `related_to`。
- **时间与提醒**：`birthday` / `anniversaries[].date` 是 date-only；`reminder_at` 是「下一个未来的 MM-DD 当天当地 09:00」
  的 ISO 带时区时刻（平年 02-29 按 02-28）。**每日结算**：重算 `reminder_at`（`contact_reminder_derived`），
  跨年后自动滚到下一个未来日期（尊重人工锁）。到点提醒走客户端 pass（ADR-015，含可见时 60s tick）。
- **关系**：`attendee`（**仅作为 dst**，src=event）；`references`；`related_to`；`derived_from`；`merged_into`。
- **检索权重**：`title` 3、`tags` 2.5、`summary` 2、`organization` 2、`phone` 2、`email` 1.8、`category` 1.5、
  `anniversaries[].label` 1.5、`content` 1、`key_points` 1.2、`location` 1；facet `status` / `birthday` 走默认 2。
- **生命周期**：合并（`anniversaries` 是**数组但 merge=lww**：`mergeObjectPayloads` 对数组一律 union，
  与 schema 的 lww 口径存在差异，合并后需人工核对纪念日；`content`/`summary` append、`phone`/`email` 冲突保留 target）、
  软删、转类型（`convertedPayload`：contact 走默认分支 `{title, ...}` 保留 `content` 类字段）。
- **已知缺口**：无 type 作用域命令（列表页无确定性新建）；无「追加沟通要点」专属命令（走通用 `追加备注 X` 兜底 →
  `APPEND_FIELD_BY_SPEC[CONTACT]='content'`）；`birthday` 变更后不重新计算年龄；无「生日/纪念日转日程」命令。

---

## 5. 自定义对象（custom specs，ADR-005 定稿 §4）

- **注册链路**：设置页「新建对象 · 自定义对象配方」（`src/features/custom/CustomSpecForm.tsx` + `customSpec.ts` 生成）→
  `validateCustomSpecRow` 闸门（`spec-validation.ts`）→ 落库 `custom_specs`（IndexedDB store DB v5 / 服务端
  `GET|POST|DELETE /api/repo/custom-specs`，详见 `docs/api-contract.md` §5）→ `syncCustomSpecsFromRepo` 注册进
  `spec-registry`。不合格行被隔离 + 结构化 `console.warn`，不注册不落库。
- **URN 与校验**：必须匹配 `^urn:shiguang:object:custom:[a-z0-9-]+:1$`；不得冒用内置 URN；`title` 1–40 字；
  `payload_schema.properties` 非空且 ≤32 个字段；`merge_rules` 与 properties **双向全覆盖**（缺项 / 多项都拒）；
  生成的 spec 固定 `schema_version:'1.0.0'`、`required:['title']`、`additionalProperties:true`、全部字段 merge=lww。
- **字段类型**：仅 6 类 —— `text` / `number` / `money` / `date` / `enum` / `boolean`（`customSpec.ts`）。
  文本 / 枚举进 `search_index.body_fields`，数值 / 金额 / 日期 / 布尔**只**进 `facet_fields`；
  `title` 名字保留不可用；字段名重复会被拒；slug 冲突自动加数字后缀。
- **`additionalProperties`**：生成的 schema 与信封层都保留 `true` —— 运行时写入 schema 外字段不会报错
  （未知字段透传）；`validateObjectPayload` 对未注册 URN 返回 `unknownSpec: true`（只读降级投影）。
- **通用 triage 兜底**：自定义对象**不在 prompt 的 9 个规范 URN 白名单内**（`server/ai/prompt.ts` 只列 9 个内置 spec），
  走「作用域输入框 + 通用 triage」路径：`buildScopeHint` 在 `type` 作用域把确切 `spec_urn` 注入提示
  （`spec_urn 必须为 "<urn>"`）、`object` 作用域注入【当前对象完整信息】全字段 JSON，
  客户端再用 `filterTriageItemsByScope` 硬过滤 + `validateObjectPayload`（自定义 spec 已注册时校验必填 `title`）后写入。
  自定义对象**无专属分流规则编号、无 `SPEC_CLUE_KEYWORDS` 线索词**，也**不会进 `intentRules` 内置规则**。
- **字段命令兜底**：没有 `scopeHandler`，因此只有以下通用能力：
  - object 作用域的 `parseLocalObjectCommand`：`改状态为 X / 标记为 X`（需该 spec 有 `status` 语义）、
    `追加备注 X / 补内容 X`、`标题改为 X`、`取消这条`（spec 有 `cancelled` 语义时）。
  - scope 生命周期命令（`objectCommands.ts`，注册在 `*`）：合并 / 去重 / 删除 / 转类型
    （**转类型的目标只能是 9 个内置类型**，`CONVERT_SPEC_WORDS` 没有自定义 spec）。
  - Agent 工具：`create_object`（`spec_urn` = 自定义 URN，payload 按该 spec 的 `required`/properties 给全）、
    `patch_object`（`title` 与自定义字段）、`set_relation`（`references`/`related_to`）、
    `search_objects`（可按自定义 URN 限定）、`get_object`。`set_reminder` 不可用（无 `reminder_at` 字段，除非
    用户在配方里自建了同名字段——那时也只是普通字段，不会被任何提醒逻辑消费）。
- **检索权重**：`getSearchFieldWeight` 的兜底 —— `title` 3、`tags` 2.5、facet 字段 2、其余 body 字段 1；
  无 per-spec override（`SEARCH_FIELD_WEIGHT_OVERRIDES` 只含 9 个内置对象）。
- **已知缺口**：无 `scopeHandler`（无确定性新建 / 专属字段命令）；无 AI 分流规则与线索词（只能靠作用域注入）；
  `set_reminder` / 提醒 / 每日结算 / 转类型成自定义 spec 全不支持；删除配方定义后，存量对象降级为未知 spec 只读投影
  （SearchDoc 立即重建，打开中的视图强制关闭）。

---

## 6. 跨对象的「时间 · 提醒 · 每日结算」总表

| 对象 | 时间字段 | `reminder_at` | 每日结算（ADR-012，`packages/core/src/daily-sweep.ts`） |
| --- | --- | --- | --- |
| todo | `started_at` / `due_at` / `completed_at` / `cancelled_at`（ISO 带时区） | ✅ | 逾期 24h → **notice 仅提示**；`autoCompleteOverdueTodos=true` 才写 `status=done`+`completed_at` |
| note | `last_edited_at`（派生）/ `reviewed_at` / `pinned_at` | ✅ | ❌ 不参与 |
| media | `captured_at` / `reviewed_at` | ❌ | ❌ 不参与 |
| idea | `pinned_at` | ✅ | ❌ 不参与 |
| task | `completed_at` / + 运行期 `runtime` | ✅ | ❌ 不参与 |
| clip | `captured_at` / `reviewed_at` | ❌ | 未回看 + progress=0 + 超 7 天 → **notice 仅提示** |
| bill | `due_at`（**date-only**） | ✅ | 已过到期日 → notice；超 30 天 → notice「是否标记已付」（**永不自动已付**） |
| event | `start_at` 必填 / `end_at` / `captured_at` / `reviewed_at` | ✅ | `scheduled` 且结束（缺 `end_at` 按 `start_at+2h`）+6h → 写 `status=done`+`reviewed_at` |
| contact | `birthday` / `anniversaries[].date`（**date-only**） | ✅（派生） | 重算 `reminder_at`（下一个未来 MM-DD 当地 09:00，跨年滚动） |

**每日结算的统一约束**：只写对象自己的时间戳已经「证明发生过」的事；需要人工判断的一律只出 notice；
幂等（同一天已扫过 + 对象当日被改过 → 跳过）；尊重 `field_locks.locked_by='human'`；
所有写入以 `actor_kind:'system'`、`reason:'daily_sweep'` 的 SyncOp 落库，并写一条 `kind:'system'` 的 ActivityLog；
开关/上次时间/上次摘要落 meta（`daily_sweep_enabled` / `daily_sweep_last_at` / `daily_sweep_last_summary`），
**服务端不主动调度，由浏览器决定是否扫描**（详见 `docs/adr/012-daily-sweep.md`）。

**到点提醒（已实现，ADR-015）**：调度在**客户端**，不在服务端——启动完成、`visibilitychange` 变可见、以及**页面可见时每 60s**
（`src/utils/reminderTicker.ts`，P0-6；`src/App.tsx` 的 reminders effect），经 `src/utils/dueReminders.ts:runDueReminderPass`（`:186`）→ `GET /api/repo/reminders/due`
（服务端跑纯函数 `packages/core/src/due-reminders.ts:collectDueReminders` `:167`）→ 逐条写 `activity_log` → 一条汇总 toast
→ `POST /api/repo/reminders/ack` 幂等确认（meta `reminder_seen_v1`）。30s 冷却、`dueReminderBusyRef` 防重入、失败静默。
**有意不做**：系统通知 / 后台定时器（ADR-015 §1.6），因此页面常开时不会在到点瞬间响——这是已知的产品取舍，不是缺口。

---

## 7. 已知缺口总表（明确标注「仅数据字段、无专属命令」）

| 缺口 | 涉及对象 | 现状 |
| --- | --- | --- |
| **到点提醒不做后台定时器 / 系统通知** | 全部（含 7 个有 `reminder_at` 的类型） | 客户端 pass 已实现（ADR-015）：启动 + 变可见 + **页面可见时每 60s tick**（`src/utils/reminderTicker.ts`，`docs/frontend/implementation-plan.md` P0-6）。**有意不做**后台常驻定时器与系统通知（ADR-015 §1.6）；标签页隐藏期间不响，回来立即补一次 |
| **重复规则展开器** | todo / event 的 `recurrence_rule` | **已部分补齐（ADR-023 / item 92）**：结构化 `recurrence_rule` 由纯函数展开（节假日前/后 N 天、工作日、农历、weekday/monthly/yearly…），每日结算派生 `reminder_at`；老的自然语言 `recurrence` 文本仍不展开（UI 标注「老数据，暂不自动触发」） |
| **仅数据字段、无专属命令** | note `media_refs`/`cover_ref`；media `timestamps`/`extracted_meta`/`duration_s`；idea `pinned_at` 命令；task `artifacts`/`estimate_minutes`/`requested_by`；clip `progress`；event `all_day`/`recurrence`；contact `key_points`/`media_refs` | 只能通过表单、AI 部分更新或（部分）通用兜底 `追加备注 X` 写入 |
| **无 type 作用域确定性命令** | event、contact | 列表页没有确定性新建/改期命令，只能 AI triage 或表单；object 作用域命令已具备 |
| **无专属 scopeHandler** | 自定义对象 | 仅通用兜底（`parseLocalObjectCommand` + 生命周期命令 + Agent 工具） |
| **声明性 `actions`/`events` 未驱动执行** | 9 个内置对象 | 如 note `extract_todos`/`summarize`/`export_markdown`、media `rerun_ocr`/`save_as_note`、event `reschedule`、idea `expand_angles`、task `approve_run`/`mark_completed` 仅元数据 |
| **`permission_scope` 不实际拦截** | task | 声明性字段；`network`/`exec` 在 `TOOLS_BY_PERMISSION` 里永远为空（D4） |
| **`subtask_of` 关系无写入方** | todo | `RelationKind` 声明存在，但无任何代码写入它（子任务走 payload `subtasks[]`） |
| **跨类型 `@引用` 关系非即时** | note（追加 mention 时） | `[[双链]]` 在 `applyHumanFieldPatch` 里即时写 `references`；`@标题 前缀` mention 只进正文，关系依赖后续 `writeReferenceRelations` |
| **合并数组字段口径与 schema merge_rules 不同** | contact `anniversaries`（schema=lww，合并实现 union）；note/idea 等 `aliases`/`key_points` 一致 | `mergeObjectPayloads` 对所有数组统一 union |
| **转类型到 clip 的占位 URL** | clip | `shiguang://converted/<id>` 占位，需人工替换 |
| **无 `reminder_at` 字段** | media、clip | `set_reminder` 步骤在执行期被丢弃（已写入工具描述与矩阵） |

---

## 8. 本次补齐项（与代码同步）

1. **新增 `src/features/note/scopeHandler.ts`**（+ `scopeHandler.test.ts`，15 例）：note 的 type/object 作用域确定性命令
   （追加正文、改标题、标签增删、置顶/取消置顶、提醒设置/取消、状态与 render_mode、摘要/分类/要点/别名/回看、`[[双链]]`/`@引用`），
   模块加载即注册（`src/App.tsx` 增加一行副作用导入，与 event/contact 同款接线）。
2. **`server/ai/prompt.ts` 新增硬规则 13–17**（note / idea / media / task / clip 的分流与默认值）；
   `server/ai/prompt.test.ts`（新文件，7 例）断言编号 1–17 连续、每条规则的关键约束、以及与允许清单的必填字段一致。
3. **`packages/core/src/agent-tools.ts`**：9 个工具的 `description` 补「适用对象」说明（含 9 个内置对象的必填字段、
   `set_relation` 的 `attendee` 唯一组合、`set_reminder` 不支持 media/clip）；**未增工具、未改权限档位、C5 红线不变**；
   `agent-tools.test.ts` 增加 1 例断言。
4. **`src/utils/agentOrchestrator.ts`**：`SPEC_CLUE_KEYWORDS` 补线索词（note 加 草稿/清单；media 加 图片/语音/附件），
   `agentOrchestrator.test.ts` 增加 1 例断言。
5. **`src/utils/intentRules.ts`**：修正 `builtin_media_capture`（`media_kind` 枚举值 + `media_refs`）与
   `builtin_amount_bookkeeping`（`billing_cycle` = `one_time/monthly/quarterly/yearly`）两处与 schema 不一致的指令文案。
6. **文档索引**：`docs/schema-inventory.md`（§0 新增「本文件与对象接口契约的分工」）与 `docs/api-contract.md`（§4 prompt 允许清单
   段落 + §5）指向本文件。
