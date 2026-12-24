# 拾光 · Schema 契约

> 代码依据：`packages/spec/schemas/envelope.v1.json` 与 7 份 `*.v1.json`、`packages/core/src/{types,spec-registry,spec-validation,sync-merge}.ts`。细化规则见 `docs/adr/002-data-contract.md`。

## 1. 核心不变式

1. 信封只增不减：`object_id`、`spec_urn`、`schema_version`、`raw_entry_ids`、`tags`、`privacy`、`payload`、`field_locks`、`version_hlc`、`created_at`、`updated_at` 必填且语义不可变；`additionalProperties: true`。
2. 未知字段透传：所有对象写入保留未知信封键与 payload 键；`validateObjectPayload` 只校验 `required`。
3. 未知 spec 只读降级：未注册 `spec_urn` 通过校验，`buildSearchDoc` 回退 `title|name` + JSON 文本，不写结构化字段。
4. 标签在信封层 `tags: string[]`，不在 payload 另建 `tags`；创建/更新时间在信封层，不在 payload 重复。
5. 七对象统一 `payload.title` 为展示标题；`merge_rules` 必须覆盖每个 `payload_schema.properties` 键（core 单测守卫）。
6. `field_locks` 按 `payload.<field>` 记录人工锁；AI 不得覆盖非空人工锁字段；`source_url` 等 `immutable` 字段写入后不变。

## 1.5 自定义 spec 生成约束（ADR-005 定稿 §4.1 / §4.5）

用户自定义对象（`custom_specs`）在注册、落库、导入三条路径上都过同一闸门 `validateCustomSpecRow`（`packages/core/src/spec-validation.ts`），不合格行一律隔离记录、不注册、不落库：

- **URN 规则**：`spec_urn` 必须匹配 `^urn:shiguang:object:custom:[a-z0-9-]+:1$`（全小写 slug，版本固定 `1`）；不得与内置 URN 冲突。
- **标题**：字符串 1–40 字（trim 后计）。
- **字段上限**：`payload_schema.properties` 总数 ≤32（含 `title`）；`properties` 不能为空。
- **merge_rules 派生**：`merge_rules` 与 `properties` 双向全覆盖（漏字段、多字段都拒绝）；生成器把全部字段派生为 `lww`（自定义字段无 textarea/markdown，不需要 crdt）。
- **字段类型仅 6 类**：text / number / money / date / enum / boolean；生成器映射为 JSON Schema：text→`string`、number→`number`、money→`number`(`format: 'money'`, `minimum: 0`, `multipleOf: 0.01`)、date→`string`(`format: 'date'`)、enum→`string`+`enum`、boolean→`boolean`。
- **search_index 派生**：文本 / 枚举进 `body_fields`（正文检索）；数值 / 金额 / 日期 / 布尔仅进 `facet_fields`（不进正文索引）。
- **actions/events**：`events` 为可选声明（未被消费的声明砍除）；自定义生成器只声明实际存在的 `edit` 动作。
- **导入路径**：`ExportBundle.custom_specs?` 可选携带；`importBundle` 先经 `validateImportBundle` 全量校验（结构、`objects` 非空、逐对象 spec_urn 形状与必填字段、custom_specs 行），再逐行注册入库。
- **删除语义**：删除定义不删对象——存量对象保留为未知 spec 只读降级投影，SearchDoc 立即重建，打开中的对应视图强制关闭。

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
