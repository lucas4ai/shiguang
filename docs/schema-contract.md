# 拾光 · Schema 契约

> 代码依据：`packages/spec/schemas/envelope.v1.json` 与 6 份 `*.v1.json`、`packages/core/src/{types,spec-registry,sync-merge}.ts`。细化规则见 `docs/adr/002-data-contract.md`。

## 1. 核心不变式

1. 信封只增不减：`object_id`、`spec_urn`、`schema_version`、`raw_entry_ids`、`tags`、`privacy`、`payload`、`field_locks`、`version_hlc`、`created_at`、`updated_at` 必填且语义不可变；`additionalProperties: true`。
2. 未知字段透传：所有对象写入保留未知信封键与 payload 键；`validateObjectPayload` 只校验 `required`。
3. 未知 spec 只读降级：未注册 `spec_urn` 通过校验，`buildSearchDoc` 回退 `title|name` + JSON 文本，不写结构化字段。
4. 标签在信封层 `tags: string[]`，不在 payload 另建 `tags`；创建/更新时间在信封层，不在 payload 重复。
5. 六对象统一 `payload.title` 为展示标题；`merge_rules` 必须覆盖每个 `payload_schema.properties` 键（core 单测守卫）。
6. `field_locks` 按 `payload.<field>` 记录人工锁；AI 不得覆盖非空人工锁字段；`source_url` 等 `immutable` 字段写入后不变。

## 2. 新增字段 checklist

- [ ] 在对应 `packages/spec/schemas/<type>.v1.json` 的 `properties` 中新增**可选**字段（不得改 `required`、枚举或已有类型）。
- [ ] 补 `merge_rules` 同名字段（`lww` / `append` / `crdt` / `immutable`）；需要检索时补 `search_index`。
- [ ] 在 `packages/core/src/types.ts` 的对应 `*Payload` 接口加可选属性；如需兼容旧字段，在 `packages/core` 提供纯函数 helper 并补单测。
- [ ] 按 ADR-002 递增 `schema_version`，补「新 payload + 旧 payload」兼容测试。
- [ ] 不改 `actions` / `events`、AI prompt 与 UI 行为，除非单独评审；不建 common schema、不加 `custom_fields`。

## 3. 命名约定

| 语义 | 约定 | 示例 |
| --- | --- | --- |
| 时间点 | `*_at`，ISO 8601 字符串或 `null` | `created_at`、`updated_at`、`due_at`、`reminder_at`、`reviewed_at`、`captured_at`、`pinned_at` |
| 置顶 | `pinned_at`（ISO/null，`lww`）；旧 `pinned: boolean` 仅作兼容保留 | `idea.pinned_at`、`note.pinned_at`（note 1.3.0）；`notePinnedAtOf` / `ideaPinnedAtOf` |
| 时长 | 秒 `*_s`，毫秒 `*_ms`，分钟 `*_minutes` | `media.duration_s`、`timestamps[].start_ms`、`task.estimate_minutes` |
| 数组 | 复数名词，元素结构一致 | `tags`、`subtasks`、`media_refs`、`key_points`、`highlights`、`linked_object_ids` |
| 同概念跨对象同名 | 同义字段一律复用同一名称与单位 | `reviewed_at`（note/media/clip）、`reminder_at`（todo/note/idea/task）、`media_refs`（note/media）、`pinned_at`（idea/note） |
| 布尔/状态 | 状态用枚举字段，布尔用 `is_*` 或形容词，避免 `*_flag` | `status`、`note_status`、`maturity`、`state`、`done`、`pinned` |
