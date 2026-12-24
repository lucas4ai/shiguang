# Schema 完整性清单（产品级审查基线）

> 生成日期：2026-12-24 · 分支 `lucas4ai/笔记对象优化` · 事实来源：`packages/spec/schemas/*.v1.json` 与 `packages/core/src/`
> 关联文档：`docs/schema-contract.md`、`docs/adr/002-data-contract.md`、`docs/adr/003-retrieval.md`

## 0. 信封层 `envelope.v1.json`（v1.0.0，所有对象共有）

`object_id`、`spec_urn`、`schema_version`、`raw_entry_ids`、`tags`、`privacy{local_only,allow_vector}`、`payload`、`field_locks{locked_by,hlc,updated_at}`、`version_hlc`、`created_at`、`updated_at`；墓碑：`deleted_at`、`purged_at`、`deleted_by`、`delete_reason`、`restored_at`、`revision`。`additionalProperties: true`，只增不减。

## 1. 六对象总览（完整性机械核对）

| Spec | 版本 | 必填 | property 数 | merge_rules 覆盖 | search_index | actions / events |
|---|---|---|---|---|---|---|
| todo | 1.2.0 | `title`, `status` | 12 | 12/12 ✓ | title + 4 body + 3 facet | 7 / 5 |
| note | 1.3.0 | `title`, `body_md` | 17 | 17/17 ✓ | title + 5 body + 3 facet + media_refs | 8 / 7 |
| media | 1.1.0 | `title`, `media_kind` | 11 | 11/11 ✓ | title + 4 body + 1 facet + media_refs | 2 / 2 |
| idea | 1.0.0 | `title`, `body` | 9 | 9/9 ✓ | title + 4 body + 1 facet | 3 / 2 |
| task | 1.1.0 | `title`, `goal`, `state` | 11 | 11/11 ✓ | title + 4 body + 2 facet | 2 / 3 |
| clip | 1.1.0 | `title`, `source_url` | 8 | 8/8 ✓ | title + 3 body + 1 facet | 2 / 2 |

**机械检查结果**：68 个 payload 字段，merge_rules 覆盖 68/68，0 漏项；六个对象 `title` 统一、`search_index.title_field` 全部为 `title`；`additionalProperties: true` 全部保留；未知 spec 只读降级（`validateObjectPayload` 返回 `unknownSpec: true`）。

## 2. 逐对象字段表

### todo v1.2.0
| 字段 | 类型 | 合并 | 说明 |
|---|---|---|---|
| title / status | string / enum(open,in_progress,done,cancelled) | lww | 必填 |
| priority | enum(low,normal,high,urgent) | lww | — |
| due_at / started_at / completed_at / cancelled_at / reminder_at | string\|null (ISO 8601) | lww | 生命周期时间戳，状态迁移由 `buildTodoStatusPatch` 维护 |
| notes | string | crdt | — |
| subtasks | array | append | 人工删除走 `set` 替换（见 ADR-002 修正） |
| recurrence / location | string\|null | lww | v1.2 新增 |

### note v1.3.0
| 字段 | 类型 | 合并 | 说明 |
|---|---|---|---|
| title / body_md | string | lww / crdt | 必填 |
| summary / category / note_status(draft,writing,done,archived) / render_mode(markdown,plain) | string/enum | lww | — |
| key_points / aliases / media_refs | array | append | — |
| cover_ref / pinned / pinned_at / last_edited_at / reviewed_at / reminder_at | string\|null / boolean | lww | `pinned_at` v1.3 新增，兼容旧 `pinned` |
| word_count / reading_minutes | integer | lww | **系统派生字段**（编辑正文时自动维护） |

### media v1.1.0
| 字段 | 类型 | 合并 | 说明 |
|---|---|---|---|
| title / media_kind | string / enum(whiteboard,receipt,photo,audio,video,document) | lww | 必填 |
| caption / ocr_text / extracted_meta | string / object | lww | — |
| media_refs / timestamps | array | append | — |
| reviewed_at / captured_at / location / duration_s | string\|null / number\|null | lww | v1.1 新增 captured_at/location/duration_s |

### idea v1.0.0
| 字段 | 类型 | 合并 | 说明 |
|---|---|---|---|
| title / body | string | lww / crdt | 必填 |
| trigger_context / next_question / source_trigger | string\|null | lww | — |
| maturity | enum(spark,growing,ready,archived) | lww | — |
| linked_object_ids | array | append | 去重并集 |
| reminder_at / pinned_at | string\|null | lww | pinned_at 用于卡片流置顶 |

### task v1.1.0
| 字段 | 类型 | 合并 | 说明 |
|---|---|---|---|
| title / goal / state | string / enum(queued,awaiting_approval,running,completed,failed) | lww | 必填 |
| permission_scope | enum(local_read,local_write,network,exec) | lww | 权限边界声明（目前为元数据，未实际拦截执行） |
| summary | string | lww | — |
| artifacts / logs | array | append | — |
| completed_at / reminder_at / requested_by / estimate_minutes | string\|null / number\|null | lww | v1.1 新增后两项 |

### clip v1.1.0
| 字段 | 类型 | 合并 | 说明 |
|---|---|---|---|
| title / source_url | string | lww / **immutable** | 必填；source_url 不可变且经 `safeExternalUrl` 校验 |
| snapshot_md / highlights / site_name | string / array / string | crdt / append / lww | — |
| reviewed_at / saved_at / reading_progress | string\|null / number\|null | lww | v1.1 新增后两项 |

## 3. 一致性核对（跨对象）

| 公共概念 | 采用字段 | 覆盖对象 |
|---|---|---|
| 标题 | `title` | 6/6 |
| 创建/更新时间 | 信封 `created_at`/`updated_at` | 6/6 |
| 标签 | 信封 `tags` | 6/6 |
| 提醒 | `reminder_at` | todo, note, idea, task（media/clip 无，属业务选择） |
| 回看 | `reviewed_at` | note, media, clip |
| 置顶 | `pinned_at`（note 另有旧 `pinned` 兼容） | note, idea |
| 地点 | `location` | todo, media |
| 附件引用 | `media_refs` | note, media |

**命名冲突残留**：`note.pinned`(boolean) 与 `pinned_at`、`note.last_edited_at` 与信封 `updated_at`、`media.captured_at` / `clip.saved_at` 与信封 `created_at` —— 均有明确语义区别并已在 schema description 注明，不构成冲突。

## 4. 完整性的边界（刻意不补）

以下**不是** schema 缺口，是按第一性原理刻意预留给 `additionalProperties: true` 自然生长的能力：
- 无 `common.v1.json` / 公共字段族声明（ADR-002 明示）
- 无 `custom_fields` 自定义字段容器（扩展位已是信封的 `additionalProperties`）
- `actions`/`events` 仅为声明性元数据，无参数/载荷 JSON Schema，不驱动通用事件总线
- `permission_scope` 为声明性字段，未实际拦截 `exec` 级操作

## 5. 文档与代码一致性（拷问记录见 product-readiness-audit.md）

- `packages/core/src/search-config.ts` 的字段权重表与六份 schema 的 `search_index` 同源，并由 `search-config.test.ts` 强制校验。
- `packages/core/src/core.test.ts` 断言「所有已知 spec 的 payload properties ⊆ merge_rules」，防止再漏。
- 已知单一版本断言 `core.test.ts:271` 写死 `todo schema_version === 1.2.0`，todo schema 升级时必须同步更新。
