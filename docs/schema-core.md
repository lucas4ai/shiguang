# 拾光 · Schema Core（统一核心字段与类型调色板）

> 权威依据：`packages/spec/schemas/*.v1.json` 与 `packages/core/src/types.ts`。本文说明三层结构、跨对象统一的核心字段、字段类型调色板、命名约定、对象×核心字段覆盖表、各对象独有字段，以及自定义对象类型的扩展计划。
>
> 阶段规则：**上线前允许破坏性 schema 重构（直接改名/删除/收紧，不保留旧字段）；上线后冻结为只增不减 + 新 URN 主版本**（见 `docs/adr/002-data-contract.md` §0）。

## 1. 三层结构

```
① 信封层（envelope.v1.json，所有对象共有，只增不减 + 未知字段透传）
   object_id / spec_urn / schema_version / raw_entry_ids / tags / privacy /
   payload / field_locks / version_hlc / created_at / updated_at
   + 墓碑：deleted_at / purged_at / deleted_by / delete_reason / restored_at / revision
        │
        ▼
② 核心 payload 层（跨对象统一的核心字段，见 §2 核心字段表）
   title / summary / content / notes / status / priority / due_at / reminder_at /
   started_at / completed_at / cancelled_at / reviewed_at / captured_at / pinned_at /
   last_edited_at / category / location / media_refs / key_points / trigger_context /
   progress / source_url / ...
        │
        ▼
③ 类型差异层（各 spec 独有的业务字段，见 §5 各对象独有字段表）
   todo: subtasks / recurrence
   note: key_points(关键要点) / aliases / cover_ref / render_mode / word_count / reading_minutes
   media: media_kind / caption / ocr_text / timestamps / extracted_meta / duration_s
   idea: next_question
   task: permission_scope / artifacts / logs / requested_by / estimate_minutes
   clip: site_name（+ 摘录 key_points 复用核心）
   bill: amount / currency / billing_cycle / account / auto_renew
   event: start_at / end_at / all_day / recurrence
   contact: birthday / anniversaries / phone / email / organization
```

- 信封层承载身份、标签、隐私、锁、版本与墓碑；`tags` 只在信封层。
- 核心 payload 层跨对象同名同义（`content` / `status` / `due_at` / `reminder_at` / `reviewed_at` / `captured_at` / `key_points` / `trigger_context` / `pinned_at` / `progress` / `location` / `media_refs` / `source_url`）。
- 类型差异层保留业务独有字段；字段类型统一从 §3 调色板中选择。
- 关联关系统一存 `relations` store（`ObjectRelation{src_id,dst_id,kind,actor_kind,created_at}`），不在 payload 存关联 id 数组。

## 2. 核心字段表

| 字段 | 类型 | merge | 语义 | 适用对象 |
| --- | --- | --- | --- | --- |
| `title` | text | lww | 展示标题（所有对象必填） | 全部对象（9 内置） |
| `summary` | text | lww | 摘要 / 执行摘要 | note（摘要）、task（执行摘要）、contact |
| `content` | markdown / text | **crdt** | 主内容字段 | note（Markdown 正文，必填）、idea（想法，必填）、task（执行目标，必填）、clip（离线快照，可选）、event（描述/议程，可选）、contact（备注/简介，可选） |
| `notes` | markdown / text | crdt | 补充备注（不并入 content） | todo、bill |
| `status` | enum | lww | 状态（枚举按 spec 区分，见 §2.1） | todo（必填）、note、idea、task（必填）、bill、event（默认 scheduled）、contact（默认 active） |
| `priority` | enum | lww | 优先级 low/normal/high/urgent | todo、event |
| `due_at` | datetime（todo）/ date（bill） | lww | 截止时间 / 下次扣款日；**date-only 白名单：bill.due_at、contact.birthday、contact.anniversaries[].date** | todo（ISO 8601 带时区）、bill（无时区 `YYYY-MM-DD`） |
| `reminder_at` | datetime | lww | 到期/续费/计划提醒时刻（ISO 8601 带时区） | todo、note、idea、task、bill、event、contact（生日/纪念日派生） |
| `started_at` | datetime | lww | 开始时间 | todo |
| `completed_at` | datetime | lww | 完成时间 | todo、task |
| `cancelled_at` | datetime | lww | 取消时间 | todo |
| `reviewed_at` | datetime | lww | 回看时间；media/clip 也用它派生已/未回看 | note、media、clip、event |
| `captured_at` | datetime | lww | 源内容采集/保存时间（拍摄/收藏） | media（拍摄）、clip（保存，缺省回退信封 created_at）、event |
| `pinned_at` | datetime | lww | 置顶时间；判据 `pinned_at != null` | note、idea |
| `last_edited_at` | datetime | lww | 最近人工编辑时间（系统派生） | note |
| `category` | text | lww | 分类 / 主题 | note、bill、contact（关系分类） |
| `location` | text | lww | 地点（自由文本） | todo、media、event、contact |
| `media_refs` | list\<ref\> | append | 附件 blob_id 列表（去重并集） | note、media、event、contact |
| `key_points` | list\<string\> | append | 要点 / 摘录（note 关键要点；clip 摘录，UI 文案「高亮摘录」） | note、clip、event、contact |
| `trigger_context` | text | lww | 触发来源/场景（由谁/何事/何物触发；原 `source_trigger` 已并入） | idea |
| `progress` | number (0–1) | lww | 进度（0–1，null 未开始/未知） | clip（阅读进度；预留 task 进度） |
| `source_url` | ref（url） | **immutable** | 来源链接（写入后不可变，经 `safeExternalUrl` 校验） | clip（必填） |
| `tags` | list\<string\> | append（信封） | 标签集合（不在 payload 重复） | 全部对象（9 内置，信封层） |
| `relations` | ref（关系表） | append / set（store） | 关联对象（`related_to` / `references` / `derived_from` / `merged_into` / `attendee`） | 全部对象（9 内置，`relations` store） |

> 说明：`common.v1.json` / `custom_fields` 容器仍不做；核心字段以各 spec 的 `payload_schema.properties` 实际声明为准（覆盖表见 §4），未声明该字段的对象不受影响。`event` / `contact` 已作为第 8 / 9 个内置对象注册接线（`listSpecs()` 共 9 个内置 spec，见 ADR-005 §7 实施状态）。

### 2.1 `status` 枚举（统一字段名，保留各类型语义）

| spec | 枚举 | 默认 | 备注 |
| --- | --- | --- | --- |
| todo | `open` / `in_progress` / `done` / `cancelled` | `open` | 状态迁移由 `buildTodoStatusPatch` 维护 `started_at` / `completed_at` / `cancelled_at` |
| note | `draft` / `writing` / `done` / `archived` | `draft` | 整理状态 |
| idea | `spark` / `growing` / `ready` / `archived` | `spark` | 成熟度阶梯；标签映射见 `STATUS_SEMANTICS` |
| task | `queued` / `awaiting_approval` / `running` / `completed` / `failed` | `queued` | 异步执行工作流 |
| bill | `unpaid` / `paid` / `cancelled` | `unpaid` | `overdue` 由 `due_at` 派生，不落库 |
| event | `scheduled` / `in_progress` / `done` / `cancelled` | `scheduled` | 日程状态；时间区间由 `start_at` / `end_at` 表达 |
| contact | `active` / `archived` | `active` | 活跃 / 已归档 |
| media / clip | 无 `status` 字段 | — | 已/未回看由 `reviewed_at != null` 派生 |

`STATUS_FIELD_BY_SPEC` 对所有有状态对象统一返回 `'status'`；`STATUS_SEMANTICS` 负责各 spec 的中文标签与色调。

## 3. 字段类型调色板

| 类型 | JSON Schema 形状 | merge 默认 | UI 编辑/展示 | 示例 |
| --- | --- | --- | --- | --- |
| `text` | `{type:'string'}` | lww | 单行/多行文本 | `title`、`category`、`location`、`trigger_context` |
| `markdown` | `{type:'string'}`（语义约定，`render_mode` 控制渲染） | crdt | Markdown 渲染/纯文本 | `note.content`、`clip.content` |
| `number` | `{type:'number'}` | lww | 数字输入 | `clip.progress`、`task.estimate_minutes` |
| `integer` | `{type:'integer', minimum:0}` | lww | 数字（计数） | `note.word_count`、`note.reading_minutes`、`media.timestamps[].start_ms` |
| `money` | `{type:'number', minimum:0, multipleOf:0.01, format:'money'}` | lww | 金额（分精度） | `bill.amount` |
| `boolean` | `{type:'boolean'}` | lww | 开关 | `bill.auto_renew`、`subtasks[].done` |
| `enum` | `{type:'string', enum:[...]}` | lww | 下拉/徽章 | `status`、`priority`、`media_kind`、`billing_cycle`、`permission_scope` |
| `date` | `{type:['string','null'], format:'date'}` | lww | 日期选择（无时区 `YYYY-MM-DD`） | `bill.due_at`、`contact.birthday`、`contact.anniversaries[].date`（date-only 白名单） |
| `datetime` | `{type:['string','null']}`（ISO 8601 **带时区**） | lww | `datetime-local` → 带时区 ISO | `due_at`（todo）、`reminder_at`、`captured_at`、`pinned_at`、`reviewed_at`、`completed_at` |
| `list<string>` | `{type:'array', items:{type:'string'}}` | append | 标签/列表编辑 | `key_points`、`aliases`、`logs` |
| `list<object>` | `{type:'array', items:{type:'object', properties:{...}}}` | append | 结构化列表 | `todo.subtasks`、`task.artifacts`、`media.timestamps` |
| `object` | `{type:'object', additionalProperties:true}` | lww | JSON 编辑器/只读 | `media.extracted_meta` |
| `ref` | `{type:'string'}`（blob_id / url / 关系表 id） | lww / append / immutable | 文件选择/链接/对象选择 | `media_refs`（blob_id，append）、`source_url`（immutable）、`relations`（store） |

**类型约定**

- `*_at` 一律 ISO 8601 带时区（`YYYY-MM-DDTHH:mm:ss+08:00`）；date-only 白名单仅 `bill.due_at`、`contact.birthday`、`contact.anniversaries[].date`（`format: 'date'`，**绝不**用 `datetime` 语义写入，见 ADR-005 §7.4）。
- `*_s` = 秒（`media.duration_s`）；`*_ms` = 毫秒（`timestamps[].start_ms`/`end_ms`）；`*_minutes` = 分钟（`reading_minutes`、`estimate_minutes`）。
- `content` 统一 crdt；`status`、`*_at`、标量统一 lww；数组语义字段默认 append；`source_url` 为 immutable。
- 可空字段用 `type: ['string','null']` 且缺失时显式 `null`（新建路径由 `applySpecCreationDefaults` 补齐）；数组缺失补 `[]`。

## 4. 对象×核心字段覆盖表（按需声明）

✓ = 该 spec 声明该核心字段；`必` = required；`—` = 未声明（按 `additionalProperties: true` 不主动写入）。

| 核心字段 | todo | note | media | idea | task | clip | bill | event | contact |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `title` | ✓ 必 | ✓ 必 | ✓ 必 | ✓ 必 | ✓ 必 | ✓ 必 | ✓ 必 | ✓ 必 | ✓ 必 |
| `summary` | — | ✓ | — | — | ✓ | — | — | — | ✓ |
| `content` | — | ✓ 必 (crdt) | — | ✓ 必 (crdt) | ✓ 必 (crdt) | ✓ (crdt) | — | ✓ (crdt) | ✓ (crdt) |
| `notes` | ✓ | — | — | — | — | — | ✓ | — | — |
| `status` | ✓ 必 | ✓ | — | ✓ | ✓ 必 | — | ✓ | ✓ | ✓ |
| `priority` | ✓ | — | — | — | — | — | — | ✓ | — |
| `due_at` | ✓ (datetime) | — | — | — | — | — | ✓ (date-only) | — | — |
| `reminder_at` | ✓ | ✓ | — | ✓ | ✓ | — | ✓ | ✓ | ✓ |
| `started_at` | ✓ | — | — | — | — | — | — | — | — |
| `completed_at` | ✓ | — | — | — | ✓ | — | — | — | — |
| `cancelled_at` | ✓ | — | — | — | — | — | — | — | — |
| `reviewed_at` | — | ✓ | ✓ | — | — | ✓ | — | ✓ | — |
| `captured_at` | — | — | ✓ | — | — | ✓ | — | ✓ | — |
| `pinned_at` | — | ✓ | — | ✓ | — | — | — | — | — |
| `last_edited_at` | — | ✓ | — | — | — | — | — | — | — |
| `category` | — | ✓ | — | — | — | — | ✓ | — | ✓ |
| `location` | ✓ | — | ✓ | — | — | — | — | ✓ | ✓ |
| `media_refs` | — | ✓ | ✓ | — | — | — | — | ✓ | ✓ |
| `key_points` | — | ✓ | — | — | — | ✓ | — | ✓ | ✓ |
| `trigger_context` | — | — | — | ✓ | — | — | — | — | — |
| `progress` | — | — | — | — | — | ✓ | — | — | — |
| `source_url` | — | — | — | — | — | ✓ 必 (immutable) | — | — | — |
| `tags`（信封） | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `relations`（store） | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

> `event` / `contact` 已注册进 `listSpecs()`（第 8 / 9 个内置对象），已纳入搜索权重 / 状态语义 / 默认填充 / AI 分流 / 导航视图。

## 5. 各对象独有字段表

### todo v1.2.1（13 属性）
`title`、`status`(enum, 必)、`priority`、`due_at`、`notes`、`subtasks`（list\<object\>: `{id,text,done}`，append）、`started_at`、`completed_at`、`cancelled_at`、`reminder_at`、`recurrence`（重复规则文案，RFC3339 间隔或自然语言）、**`recurrence_rule`**（结构化循环规则 object\|null，ADR-023：`freq` / `holidayAnchor`+`offsetDays`+`offsetUnit`+`holidayNames` / `dayFilter` / `lunarMonth`+`lunarDay`+`lunarLeap` / `time` / `endsAt`；由 `recurrence.ts` 纯函数求下一次触发）、`location`。

### note v1.4.0（16 属性）
`title`、`summary`、`content`(必, crdt)、`key_points`（关键要点，append）、`category`、`status`(enum)、`aliases`（别名，append）、`media_refs`（append）、`cover_ref`（封面 blob_id）、`pinned_at`、`render_mode`（markdown/plain）、`word_count` / `reading_minutes` / `last_edited_at`（系统派生）、`reviewed_at`、`reminder_at`。

### media v1.1.1（11 属性）
`title`、`media_kind`(enum, 必)、`caption`、`ocr_text`、`media_refs`、`timestamps`（list\<object\>: `{start_ms,end_ms,label}`）、`extracted_meta`（object）、`reviewed_at`、`captured_at`、`location`、`duration_s`。

### idea v1.1.0（7 属性）
`title`、`content`(必, crdt)、`trigger_context`（触发来源/场景，原 `source_trigger` 已并入）、`status`(enum)、`next_question`、`reminder_at`、`pinned_at`。
（关联对象走 `relations` store；`linked_object_ids` 已删除。）

### task v1.2.0（11 属性）
`title`、`content`(必, crdt，执行目标)、`status`(enum, 必)、`permission_scope`(enum)、`summary`、`artifacts`（list\<object\>: `{name,kind,blob_id?}`）、`logs`（list\<string\>）、`completed_at`、`reminder_at`、`requested_by`、`estimate_minutes`。

### clip v1.2.0（8 属性）
`title`、`source_url`(必, immutable)、`content`（离线快照 Markdown，可选，crdt）、`key_points`（摘录要点，append；UI 文案「高亮摘录」）、`site_name`、`reviewed_at`、`captured_at`（保存时间，缺省回退信封 `created_at`）、`progress`（0–1 阅读进度）。

### bill v1.1.0（11 属性）
`title`、`amount`(money, 必)、`currency`（默认 CNY）、`billing_cycle`(enum: one_time/monthly/quarterly/yearly)、`due_at`（**无时区 `YYYY-MM-DD`**，唯一 date-only）、`status`(enum: unpaid/paid/cancelled；overdue 派生不落库)、`category`、`account`、`auto_renew`、`reminder_at`（到期/续费提醒时刻，ISO 8601 带时区）、`notes`。

### event v1.0.0（14 属性，已接线）
`title`(必)、`content`（描述/议程，可选，crdt）、`status`(enum: scheduled/in_progress/done/cancelled，默认 scheduled)、`priority`(enum, 默认 normal)、`start_at`（必，ISO 8601 带时区）、`end_at`（string\|null，区间 `[start_at, end_at)`）、`all_day`（boolean，默认 false）、`location`、`reminder_at`、`recurrence`（复用 todo 重复规则语义）+ `recurrence_rule`（结构化循环规则，同 todo）、`captured_at`、`reviewed_at`、`key_points`（append）、`media_refs`（append）。参与人走 `relations` store 的 `attendee` 关系，不在 payload 存 id 列表；统一约定 `src_id` = event `object_id`、`dst_id` = contact `object_id`、`kind` = `'attendee'`、`actor_kind` = `'human'`，删除用 `deleteRelation`，详见 ADR-005 §7.2 / §7.7。完整字段表与视图约定见 ADR-005 §7.2。

### contact v1.1.0（16 属性，已接线）
`title`(必，姓名/称呼)、`is_self`（boolean，默认 false；「我」本人标识：全局唯一、不可删除，联系人选择器置顶并带「我」徽标，默认创建者/默认参与者语义来源；lww）、`nicknames`（array\<string\>，append；昵称/别名，供 AI 参与者实体链接与检索命中）、`summary`、`content`（备注/简介，可选，crdt）、`status`(enum: active/archived，默认 active)、`category`（关系分类自由文本）、`phone`、`email`、`organization`、`location`、`birthday`（string\|null，`format: date`，`YYYY-MM-DD`）、`anniversaries`（array\<{label, date(date)}\>，lww）、`reminder_at`（生日/纪念日派生提醒，ISO 8601 带时区）、`media_refs`（append）、`key_points`（append）。生日/纪念日每年按 `MM-DD` 重复，由应用派生 `reminder_at`（下一个未来日期当地 09:00）并提前 7 天进入待办横幅，不另建对象或待办；详见 ADR-005 §7.3–7.4。

## 6. 保留为差异的字段（不强行统一）

| 差异点 | 说明 |
| --- | --- |
| `billing_cycle` vs `recurrence` / `recurrence_rule` | bill 用结构化枚举（用于周期推算下次扣款日）；todo/event 的 `recurrence` 是人类可读文案，**可执行的循环语义在结构化 `recurrence_rule`**（ADR-023：法定节假日/工作日/农历/钟点/过滤），每日结算按它派生 `reminder_at` |
| `dayFilter`（recurrence_rule 内） | 落点过滤：`skipWeekend`（普通周末跳过）/ `keepIfLegalHoliday`（落点属法定节假日段则保留）/ `workdayOnly`（只要工作日，含调休补班日）/ `skipMakeupWorkday`；被排除 → 跳过本次（不顺延） |
| `artifacts` vs `media_refs` | task 产出物 `{name,kind,blob_id?}`（带名称/类型）；`media_refs` 是纯 blob_id 数组 |
| media 专用 | `media_kind` / `caption` / `ocr_text` / `extracted_meta` / `timestamps` / `duration_s`（媒体语义强，不复用 text/list 导致误读） |
| task 专用 | `permission_scope` / `requested_by` / `estimate_minutes` / `logs` / `artifacts` |
| clip 专用 | `site_name`（来源站点；`source_url` 已列为 core optional/immutable）；摘录复用核心 `key_points` |
| bill 专用 | `amount` / `currency` / `auto_renew` / `account` / `billing_cycle` |
| note 专用/派生 | `word_count` / `reading_minutes` / `render_mode` / `aliases` / `cover_ref` / `last_edited_at`（其中 `render_mode` / `aliases` 列 core 可选） |
| 时间单位 | `*_s` 秒（`duration_s`）、`*_ms` 毫秒（`timestamps[].start_ms`）、`*_minutes` 分钟（`reading_minutes` / `estimate_minutes`） |
| `due_at` 双语义 | todo 为带时区 datetime；bill 保持 date-only `YYYY-MM-DD`（同名字段不同 format，在 schema description 与本文注明） |
| media/clip 无 `status` | 已/未回看是 `reviewed_at` 派生语义，不新增持久化状态字段 |
| event 专用 | `start_at` / `end_at` / `all_day` / `recurrence`（时间区间 + 全天 + 重复；参与人走 `relations` store 的 `attendee`，不在 payload 存 id 数组） |
| contact 专用 | `phone` / `email` / `organization` / `birthday` / `anniversaries`（生日/纪念日为 date-only；`anniversaries` 用 lww 整组替换避免重复；派生 `reminder_at`，不另建对象/待办） |

## 7. 自定义对象类型扩展计划

当前自定义配方（`custom_specs`，ADR-005 §4）只支持 6 类字段（text/number/money/date/enum/boolean），全部 merge `lww`；后续按统一核心字段/类型调色板扩展：

| 阶段 | 类型 | JSON Schema 映射 | merge 默认 | 说明 |
| --- | --- | --- | --- | --- |
| **P0（当前）** | `text` / `number` / `money` / `date` / `enum` / `boolean` | 见 `docs/schema-contract.md` §1.5 | lww | 现有 6 类 |
| **P1（下一步）** | `longtext` | `{type:'string'}`（语义 markdown/textarea） | crdt | 对应核心 `content`/`notes` 的多行文本 |
| **P1** | `datetime` | `{type:['string','null']}` ISO 8601 带时区 | lww | 对应 `*_at` datetime |
| **P1** | `list` | `{type:'array', items:{type:'string'}}` | append | 对应 `key_points`/`aliases` 类字符串列表 |
| **P1** | `url` | `{type:'string'}`（经 `safeExternalUrl` 校验） | lww / immutable | 对应 `source_url` 语义 |
| **P1（列 P1）** | `relation` | 存 `relations` store，不落 payload | append / set | 关联其他拾光对象（复用 `ObjectRelation`） |
| **P1（列 P1）** | `attachment` | `{type:'string'}` blob_id（`media_refs` 语义） | append | 附件引用，复用 blob store |

- 自定义 spec 上限 32 字段、`merge_rules` 与 `properties` 双向全覆盖、URN `urn:shiguang:object:custom:<slug>:1`；扩展字段类型时必须同步 `validateCustomSpecRow`、`customSpec.ts` 生成器与测试。
- 自定义对象也遵循统一核心字段命名（`title`/`content`/`status`/`*_at`），字段类型从本调色板选择。

## 8. 命名约定

| 语义 | 约定 | 示例 |
| --- | --- | --- |
| 时间点 | `*_at`（ISO 8601 带时区，或 null）；date-only 白名单：`bill.due_at`、`contact.birthday`、`contact.anniversaries[].date` | `due_at`、`reminder_at`、`captured_at`、`pinned_at`、`reviewed_at`、`completed_at`、`start_at`、`end_at` |
| 时长 | 秒 `*_s`、毫秒 `*_ms`、分钟 `*_minutes` | `duration_s`、`start_ms`、`estimate_minutes`、`reading_minutes` |
| 主内容 / 备注 | 统一 `content`；补充备注 `notes` | `note.content`、`todo.notes`、`bill.notes` |
| 状态 / 布尔 | 状态统一 `status`（枚举）；布尔用形容词或 `is_*`，避免 `*_flag` | `status`、`done`、`auto_renew` |
| 列表 | 复数名词，元素结构一致 | `key_points`、`aliases`、`media_refs`、`subtasks`、`artifacts`、`logs` |
| 进度 | `progress`（0–1 或 null） | `clip.progress` |
| 同概念跨对象 | 同义字段复用同一名称与单位 | `content`、`status`、`due_at`、`reminder_at`、`reviewed_at`、`captured_at`、`pinned_at`、`key_points`、`trigger_context`、`location`、`progress`、`media_refs` |
