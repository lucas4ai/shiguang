# Schema 完整性清单（产品级审查基线）

> 生成日期：2026-12-24（统一 schema 重构后更新） · 事实来源：`packages/spec/schemas/*.v1.json` 与 `packages/core/src/`
> 关联文档：`docs/schema-contract.md`、`docs/schema-core.md`、`docs/adr/002-data-contract.md`、`docs/adr/003-retrieval.md`
>
> **边界说明**：本文件只回答「字段 / 枚举 / 合并 / 检索声明是什么」——逐字段清单与迁移。
> 「**按对象类型到底有哪些后端接口**」（AI 分流规则编号 / 确定性命令 / Agent 工具语义 /
> 时间与提醒 / 关系合法组合 / 检索权重 / 生命周期动作 / 已知缺口）见
> [`docs/object-api-contract.md`](object-api-contract.md)；按对象的能力矩阵以那份文档为权威。

## 0. 信封层 `envelope.v1.json`（v1.0.1，所有对象共有）

`object_id`、`spec_urn`、`schema_version`、`raw_entry_ids`、`tags`、`privacy{local_only,allow_vector}`、`payload`、`field_locks{locked_by,hlc,updated_at}`、`version_hlc`、`created_at`、`updated_at`；墓碑：`deleted_at`、`purged_at`、`deleted_by`、`delete_reason`、`restored_at`、`revision`。`additionalProperties: true`，上线后只增不减（上线前允许破坏性重构，见 ADR-002 §0）。

## 1. 九对象总览（统一重构后机械核对；event / contact 第二波接线已注册）

| Spec | 版本 | 必填 | property 数 | merge_rules 覆盖 | search_index | actions / events |
|---|---|---|---|---|---|---|
| todo | 1.2.1 | `title`, `status` | 12 | 12/12 ✓ | title + 4 body + 3 facet | 7 / 5 |
| note | 1.4.0 | `title`, `content` | 16 | 16/16 ✓ | title + 5 body + 3 facet + media_refs | 8 / 7 |
| media | 1.1.1 | `title`, `media_kind` | 11 | 11/11 ✓ | title + 4 body + 1 facet + media_refs | 2 / 2 |
| idea | 1.1.0 | `title`, `content` | 7 | 7/7 ✓ | title + 3 body + 1 facet | 3 / 2 |
| task | 1.2.0 | `title`, `content`, `status` | 11 | 11/11 ✓ | title + 4 body + 2 facet | 2 / 3 |
| clip | 1.2.0 | `title`, `source_url` | 8 | 8/8 ✓ | title + 3 body + 1 facet | 2 / 2 |
| **bill** | 1.1.0 | `title`, `amount` | 11 | 11/11 ✓ | title + 1 body + 6 facet | 2 / 0 |
| **event** | 1.0.0 | `title`, `start_at` | 14 | 14/14 ✓ | title + 4 body + 4 facet + media_refs | 2 / 0 |
| **contact** | 1.1.0 | `title` | 16 | 16/16 ✓ | title + 10 body + 4 facet + media_refs | 1 / 0 |

**机械检查结果**：106 个 payload 字段，merge_rules 覆盖 106/106，0 漏项；九个对象 `title` 统一、`search_index.title_field` 全部为 `title`；主内容统一 `content`（note/idea/task/clip/event/contact，crdt）、状态统一 `status`（todo/note/idea/task/bill/event/contact）；`additionalProperties: true` 全部保留；未知 spec 只读降级（`validateObjectPayload` 返回 `unknownSpec: true`）。`events` 为可选声明（未被消费的声明按 ADR-005 定稿 §5 砍除，bill/event/contact 无 events）。

### 统一字段映射（破坏性重构，不保留旧字段）

| 原字段 | 新字段 |
|---|---|
| `note.body_md` / `idea.body` / `task.goal` / `clip.snapshot_md` | `content`（note/idea/task 必填；clip 可选；均 crdt） |
| `note.note_status` / `idea.maturity` / `task.state` | `status`（枚举保留各类型语义） |
| `note.pinned`（boolean） | 删除，只留 `pinned_at`（`pinned_at != null` 即置顶） |
| `clip.saved_at` | `captured_at`（与 media 统一，ISO 8601 带时区） |
| `clip.reading_progress` | `progress`（0–1） |
| `bill.next_due_at` | `due_at`（bill 仍为无时区 `YYYY-MM-DD`） |
| `clip.highlights` | `key_points`（UI 文案「高亮摘录」） |
| `idea.source_trigger` | 并入 `trigger_context`（触发来源/场景） |
| `idea.linked_object_ids` | 删除，关系统一走 `relations` store |

## 1.5 自定义 spec（custom_specs）注册机制（ADR-005 定稿 §4）

- 存储：IndexedDB `custom_specs` store（DB v5），`spec_urn` 为主键；导出包 `ExportBundle.custom_specs?` 可选携带（向后兼容）。
- 注册闸门 `validateCustomSpecRow`（`packages/core/src/spec-validation.ts`）：URN 必须匹配 `^urn:shiguang:object:custom:[a-z0-9-]+:1$`、不得冒用内置 URN、payload properties 与 merge_rules 双向全覆盖、字段数 ≤32、标题 ≤40 字。**不合格行隔离记录（结构化 console.warn）且不注册、不落库。**
- 生成约束（`src/features/custom/customSpec.ts`）：字段类型仅 text/number/money/date/enum/boolean 六类；文本/枚举进 `body_fields`，数值/金额/日期/布尔仅 `facet_fields`；全部 merge_rules 派生为 `lww`；slug 冲突自动加数字后缀。P1 扩展计划（longtext/datetime/list/url，relation/attachment 列 P1）见 `docs/schema-core.md` §7。
- 启动 / 导入 / 重置统一走 `syncCustomSpecsFromRepo`：先注销全部 custom，再逐行校验注册；导出/导入包在 `importBundle` 前经 `normalizeLegacyBundle` 迁移旧字段，再经 `validateImportBundle` 全量校验（含 custom_specs 行）。
- 删除定义：存量对象保留并降级为未知 spec 只读投影，SearchDoc 立即重建，打开中的视图强制关闭（面板对有存量的定义要求二次确认）。

## 1.6 AI 调试日志（ai_debug_logs，ADR-008）

- 存储：IndexedDB `ai_debug_logs` store（**DB v6**），`log_id` 为主键；类型 `AiDebugLog` / `DebugLogVerdict` 在 `packages/core/src/types.ts`，纯函数内核在 `packages/core/src/ai-debug-log.ts`（截断 / 反馈合并 / 筛选 / 摘要 / 导出包）。
- 一次提交 = 一条：`input_text`（用户原话，截断 4000）→ `response`（provider/model/latency/answer ≤2000/steps ≤40 条/corrections ≤20 条/error）→ `result`（created_ids / updated_ids / summary）→ `feedback`（三态 `ok`/`wrong`/`unsure` + note，编辑即存）。
- 开关：localStorage `shiguang_ai_debug_logs_enabled` + meta `ai_debug_logs_enabled` 双写，默认**开**；关闭后不写新行，旧行保留；上线可改默认值下线（详见 ADR-008 §3）。
- 导出包：设置页专用导出 `format: 'shiguang-ai-debug-log-v1'`（含字段说明）；全量备份 `ExportBundle.ai_debug_logs?` 可选携带，`importBundle` 宽松校验（缺字段 / 空数组合法）。
- 覆盖路径：单轮 triage / 多步 agent / scope-command / 本地命令 / 历史重解析；30s「拒绝」自动写 `feedback.verdict='wrong'`（不覆盖已写 note）。

## 1.7 回答引用与受控联网类型（`packages/core/src/types.ts` / `answer-citations.ts` / `fetch-gate.ts`，ADR-011 / ADR-013）

- `AnswerCitation`：`{ object_id(≤64), spec_urn(≤64), title?(≤80，截断), fields?(≤12 项，每项 ≤64) }`——回答引用的对象来源（不落库，只在 `/api/ai/triage`、`/api/ai/agent` 响应与调试日志中出现）。
- `AnswerPayload`：`{ text: string, citations?: AnswerCitation[] }`——`answer` 的两态契约，与旧字符串形状兼容；清洗纯函数 `sanitizeAnswer` / `sanitizeAnswerCitation` / `filterAnswerCitations` / `describeAnswerCitations`，客户端白名单 = 候选 ids ∪ 当前对象 id ∪ 本轮新建/更新对象 ids（`content` 以外的回答引用永远不写对象）。
- `FetchPageRequestBody`：`{ url: string, expected_text: string }`——`/api/ai/fetch-page` 的严格出站白名单（`expected_text` 仅服务端本地校验 URL 是否在原文，不外发；抓取只带 URL 与固定 UA/Accept 头）。响应 `FetchPageSuccess | FetchPageFailure`（`{ ok: true, …, content_markdown, fetched_at }` / `{ ok: false, url, reason, message, status? }`）。
- `AgentToolPermission` 新增运行期档位 `network_read`（只放行 `fetch_page`；`TOOLS_BY_PERMISSION.network` / `.exec` 仍为空）。task 对象的 `payload.permission_scope` 枚举保持不变的声明性元数据（`local_read/local_write/network/exec`），不因本 ADR 改 schema。
- **无对象 payload schema 变更**：回答引用与抓取结果都不新增对象字段（抓取正文只通过既有 `note.content` / `clip.content` 回填并标注来源 URL）。

## 2. 逐对象字段表

### todo v1.2.1
| 字段 | 类型 | 合并 | 说明 |
|---|---|---|---|
| title / status | string / enum(open,in_progress,done,cancelled) | lww | 必填 |
| priority | enum(low,normal,high,urgent) | lww | — |
| due_at / started_at / completed_at / cancelled_at / reminder_at | string\|null (ISO 8601 带时区) | lww | 生命周期时间戳，状态迁移由 `buildTodoStatusPatch` 维护 |
| notes | string | crdt | 补充备注（不并入 content） |
| subtasks | array | append | 人工删除走 `set` 替换（见 ADR-002 修正） |
| recurrence / location | string\|null | lww | 重复规则文案 / 地点 |
| recurrence_rule | object\|null | lww | 结构化循环规则（ADR-023）：`freq`(daily/workday/weekly/monthly/yearly/holiday/lunar)、`holidayAnchor`/`anchorPoint`/`holidayNames`/`offsetDays`/`offsetUnit`、`dayFilter`、`lunarMonth`/`lunarDay`/`lunarLeap`、`time`、`endsAt`；每日结算据此派生 `reminder_at`（`recurrence_reminder_derived`） |

### note v1.4.0
| 字段 | 类型 | 合并 | 说明 |
|---|---|---|---|
| title / content | string | lww / crdt | 必填；content 为 Markdown 正文 |
| summary / category / status(draft,writing,done,archived) / render_mode(markdown,plain) | string/enum | lww | — |
| key_points / aliases / media_refs | array | append | — |
| cover_ref / pinned_at / last_edited_at / reviewed_at / reminder_at | string\|null | lww | `pinned_at` 为唯一置顶字段；`last_edited_at` 系统派生 |
| word_count / reading_minutes | integer | lww | **系统派生字段**（编辑正文时自动维护） |

### media v1.1.1
| 字段 | 类型 | 合并 | 说明 |
|---|---|---|---|
| title / media_kind | string / enum(whiteboard,receipt,photo,audio,video,document) | lww | 必填 |
| caption / ocr_text / extracted_meta | string / object | lww | — |
| media_refs / timestamps | array | append | — |
| reviewed_at / captured_at / location / duration_s | string\|null / number\|null | lww | captured_at 拍摄时间；duration_s 秒 |

### idea v1.1.0
| 字段 | 类型 | 合并 | 说明 |
|---|---|---|---|
| title / content | string | lww / crdt | 必填 |
| trigger_context / next_question | string | lww | trigger_context 统一表达触发来源/场景 |
| status | enum(spark,growing,ready,archived) | lww | 成熟度状态 |
| reminder_at / pinned_at | string\|null | lww | pinned_at 用于卡片流置顶 |

### task v1.2.0
| 字段 | 类型 | 合并 | 说明 |
|---|---|---|---|
| title / content / status | string / enum(queued,awaiting_approval,running,completed,failed) | lww / crdt / lww | 必填；content 为执行目标（crdt） |
| permission_scope | enum(local_read,local_write,network,exec) | lww | 权限边界声明（目前为元数据，未实际拦截执行） |
| summary | string | lww | 执行摘要 |
| artifacts / logs | array | append | 产物 / 执行日志 |
| completed_at / reminder_at / requested_by / estimate_minutes | string\|null / number\|null | lww | estimate_minutes 分钟 |

### clip v1.2.0
| 字段 | 类型 | 合并 | 说明 |
|---|---|---|---|
| title / source_url | string | lww / **immutable** | 必填；source_url 不可变且经 `safeExternalUrl` 校验 |
| content / key_points / site_name | string / array / string | crdt / append / lww | content 离线快照；key_points 摘录（UI 文案「高亮摘录」） |
| reviewed_at / captured_at / progress | string\|null / number\|null | lww | captured_at 保存时间；progress 0–1 阅读进度 |

### bill v1.1.0（ADR-005 定稿仲裁版 + 统一重构）
| 字段 | 类型 | 合并 | 说明 |
|---|---|---|---|
| title / amount | string / number(minimum 0, multipleOf 0.01) | lww | 必填 |
| currency | string, default `"CNY"` | lww | 统计按币种分组，禁止跨币种相加 |
| billing_cycle | enum(one_time,monthly,quarterly,yearly) | lww | `custom` 枚举值已砍（与 recurrence 重叠） |
| due_at | string\|null, format `date` | lww | **无时区 `YYYY-MM-DD`**；全库唯一 date-only 例外；展示/提醒时转本地 |
| status | enum(unpaid,paid,cancelled) | lww | **overdue 由 due_at 派生，不落库** |
| category / account | string | lww | — |
| auto_renew | boolean | lww | — |
| reminder_at | string\|null (ISO 8601 带时区) | lww | 到期/续费提醒时刻；due_at 为无时区日期 |
| notes | string | crdt | 补充备注 |

按仲裁砍除：`recurrence`（与 billing_cycle 重叠）、`merchant`（与 account 二选一）、`paid_at`（由 OpLog 留痕替代——「本月已付」从 status=paid 操作派生）；`mark_paid` 以上一次 `due_at` 为锚点推算下次（月末锚定修复 1/31→2/28→3/28 漂移），且以单次原子 batch patch 落库（`patchObjectFields`）。

### event v1.0.0（日程 / 事件，第 8 个内置对象，已注册接线）
| 字段 | 类型 | 合并 | 说明 |
|---|---|---|---|
| title / start_at | string | lww | 必填；start_at 为 ISO 8601 带时区 |
| content | string | crdt | 描述 / 议程 |
| status | enum(scheduled,in_progress,done,cancelled) | lww | 默认 scheduled |
| priority | enum(low,normal,high,urgent) | lww | 默认 normal |
| end_at / reminder_at / captured_at / reviewed_at | string\|null (ISO 8601 带时区) | lww | end_at 区间 `[start_at, end_at)` |
| all_day | boolean | lww | 默认 false；true 时 start_at 取当天 00:00，end_at 取结束日次日 00:00 |
| location / recurrence | string\|null | lww | 地点 / 重复规则文案（复用 todo 语义） |
| recurrence_rule | object\|null | lww | 结构化循环规则（复用 todo 语义，ADR-023） |
| key_points / media_refs | array | append | 要点 / 议程、附件引用 |
| 参与人 | relations store | append | `attendee` 关系指向 contact（不写 payload）；`RelationKind` 已增 `attendee`；统一约定 `src_id` = event、`dst_id` = contact、`kind` = `'attendee'`；UI 增删走 `putRelation` / `deleteRelation`（验证见 ADR-005 §7.7） |

### contact v1.1.0（联系人，第 9 个内置对象，已注册接线）
| 字段 | 类型 | 合并 | 说明 |
|---|---|---|---|
| title | string | lww | 必填（姓名 / 称呼） |
| summary / content | string | lww / crdt | 关系摘要 / 备注简介 |
| status | enum(active,archived) | lww | 默认 active |
| category / phone / email / organization / location | string\|null | lww | 关系分类 / 联系方式 / 机构 / 所在地 |
| birthday | string\|null, format date | lww | 无时区 `YYYY-MM-DD`，每年按 MM-DD 重复 |
| anniversaries | array\<{label,date(date)}\> | **lww** | 纪念日列表，整组替换 |
| reminder_at | string\|null (ISO 8601 带时区) | lww | 由 `deriveContactReminderAt` 派生（下一个未来 MM-DD 当地 09:00；平年 02-29 按 02-28） |
| is_self | boolean | lww | 「我」本人标识：全局唯一、不可删除（`packages/core/src/self-contact.ts`） |
| nicknames | array\<string\> | append | 昵称 / 别名 / 常用称呼（AI 参与者实体链接 + 检索命中） |
| media_refs / key_points | array | append | 头像/名片附件、沟通要点 |

## 3. 一致性核对（跨对象）

| 公共概念 | 采用字段 | 覆盖对象 |
|---|---|---|
| 标题 | `title` | 9/9 |
| 主内容 | `content`（crdt） | note, idea, task, clip, event, contact |
| 创建/更新时间 | 信封 `created_at`/`updated_at` | 9/9 |
| 标签 | 信封 `tags` | 9/9 |
| 状态 | `status`（枚举按 spec） | todo, note, idea, task, bill, event, contact |
| 提醒 | `reminder_at` | todo, note, idea, task, bill, event, contact（media/clip 无，属业务选择） |
| 截止 / 扣款日 | `due_at` | todo（datetime）、bill（date-only） |
| 回看 | `reviewed_at` | note, media, clip, event |
| 采集/保存 | `captured_at` | media, clip, event |
| 置顶 | `pinned_at` | note, idea |
| 要点/摘录 | `key_points` | note, clip, event, contact |
| 触发场景/来源 | `trigger_context` | idea |
| 进度 | `progress` | clip（预留 task） |
| 地点 | `location` | todo, media |
| 附件引用 | `media_refs` | note, media |
| 关联关系 | `relations` store | 9/9 |

**命名约定**：时间 `*_at` 统一 ISO 8601 带时区（唯一 date-only 例外：`bill.due_at`、`contact.birthday`、`contact.anniversaries[].date`）；`*_s` 秒、`*_minutes` 分钟；主内容 `content`，备注 `notes`；关联关系不落 payload。

## 4. 完整性的边界（刻意不补）

以下**不是** schema 缺口，是按要求刻意保留的边界：
- 无 `common.v1.json` / 公共字段族声明（统一核心字段以 `docs/schema-core.md` 文档 + 各 spec `properties` 覆盖表约定）
- 无 `custom_fields` 自定义字段容器（扩展位已是信封的 `additionalProperties`）
- `actions`/`events` 仅为声明性元数据，无参数/载荷 JSON Schema，不驱动通用事件总线
- `permission_scope` 为声明性字段，未实际拦截 `exec` 级操作

## 5. 文档与代码一致性

- `packages/core/src/search-config.ts` 的字段权重表/标签表与各 schema 的 `search_index` 同源，并由 `search-config.test.ts` 强制校验。
- `packages/core/src/core.test.ts` 断言「所有已知 spec 的 payload properties ⊆ merge_rules」，防止再漏。
- 本地开发旧数据结构由 `packages/core/src/payload-migration.ts` 一次性迁移（`normalizeLegacyObject` / `normalizeLegacyBundle`），IndexedDB 启动时在 `ensurePayloadMigration` 写回并重建索引；旧导出包在 `importBundle` 校验前自动迁移。
- schema 版本断言写在各字段测试文件与 `core.test.ts` / `note-fields.test.ts` / `task-fields.test.ts`，升级时同步更新。
