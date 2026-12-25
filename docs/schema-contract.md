# 拾光 · Schema 契约

> 代码依据：`packages/spec/schemas/envelope.v1.json` 与 7 份 `*.v1.json`、`packages/core/src/{types,spec-registry,spec-validation,sync-merge,payload-migration}.ts`。细化规则见 `docs/adr/002-data-contract.md`，统一核心字段与类型调色板见 `docs/schema-core.md`。

## 0. 阶段规则（上线前允许破坏性重构）

「只增不减」的前提是产品已经上线。拾光目前仍在规划开发阶段、尚未上线：

- **上线前（当前）**：允许直接修改 schema——字段改名/删除/收紧枚举，**不保留 deprecated 旧字段**，不做双写兼容；字段名统一按 `docs/schema-core.md` 核心字段表收口。旧本地数据由一次性迁移（`normalizeLegacyObject` + IndexedDB `ensurePayloadMigration`）读时归一化并写回；旧导出包在 `importBundle` 校验前经 `normalizeLegacyBundle` 迁移。
- **上线后（冻结）**：冻结为只增不减：新增可选字段/放宽约束只升 MINOR，删除/改名/收紧枚举必须新增 URN 主版本（`:2`），旧字段只读兼容。

## 1. 核心不变式

1. 信封只增不减：`object_id`、`spec_urn`、`schema_version`、`raw_entry_ids`、`tags`、`privacy`、`payload`、`field_locks`、`version_hlc`、`created_at`、`updated_at` 必填且语义不可变；`additionalProperties: true`。
2. 未知字段透传：所有对象写入保留未知信封键与 payload 键；`validateObjectPayload` 只校验 `required`。
3. 未知 spec 只读降级：未注册 `spec_urn` 通过校验，`buildSearchDoc` 回退 `title|name` + JSON 文本，不写结构化字段。
4. 标签在信封层 `tags: string[]`，不在 payload 另建 `tags`；创建/更新时间在信封层，不在 payload 重复。
5. 九对象统一 `payload.title` 为展示标题、主内容统一 `payload.content`、状态统一 `payload.status`（枚举保留各类型语义）；`merge_rules` 必须覆盖每个 `payload_schema.properties` 键（core 单测守卫）。
6. `field_locks` 按 `payload.<field>` 记录人工锁；AI 不得覆盖非空人工锁字段；`source_url` 等 `immutable` 字段写入后不变。
7. 时间字段：`*_at` 统一 ISO 8601 **带时区**（如 `2027-01-20T09:00:00+08:00`）；全库唯一 date-only 例外为 `bill.due_at`（`YYYY-MM-DD`, `format: 'date'`）。
8. 置顶只用 `pinned_at != null`（note/idea）；关联关系统一写 `relations` store（不再存 payload 的关联 id 列表）。

## 1.5 自定义 spec 生成约束（ADR-005 定稿 §4.1 / §4.5）

用户自定义对象（`custom_specs`）在注册、落库、导入三条路径上都过同一闸门 `validateCustomSpecRow`（`packages/core/src/spec-validation.ts`），不合格行一律隔离记录、不注册、不落库：

- **URN 规则**：`spec_urn` 必须匹配 `^urn:shiguang:object:custom:[a-z0-9-]+:1$`（全小写 slug，版本固定 `1`）；不得与内置 URN 冲突。
- **标题**：字符串 1–40 字（trim 后计）。
- **字段上限**：`payload_schema.properties` 总数 ≤32（含 `title`）；`properties` 不能为空。
- **merge_rules 派生**：`merge_rules` 与 `properties` 双向全覆盖（漏字段、多字段都拒绝）；生成器把全部字段派生为 `lww`（自定义字段无 textarea/markdown，不需要 crdt）。
- **字段类型仅 6 类**：text / number / money / date / enum / boolean；生成器映射为 JSON Schema：text→`string`、number→`number`、money→`number`(`format: 'money'`, `minimum: 0`, `multipleOf: 0.01`)、date→`string`(`format: 'date'`)、enum→`string`+`enum`、boolean→`boolean`。统一核心字段扩展计划（longtext/datetime/list/url，relation/attachment 列 P1）见 `docs/schema-core.md`。
- **search_index 派生**：文本 / 枚举进 `body_fields`（正文检索）；数值 / 金额 / 日期 / 布尔仅进 `facet_fields`（不进正文索引）。
- **actions/events**：`events` 为可选声明（未被消费的声明砍除）；自定义生成器只声明实际存在的 `edit` 动作。
- **导入路径**：`ExportBundle.custom_specs?` 可选携带；`importBundle` 先经 `normalizeLegacyBundle` 迁移旧字段，再经 `validateImportBundle` 全量校验（结构、`objects` 非空、逐对象 spec_urn 形状与必填字段、custom_specs 行），再逐行注册入库。
- **删除语义**：删除定义不删对象——存量对象保留为未知 spec 只读降级投影，SearchDoc 立即重建，打开中的对应视图强制关闭。

## 2. 新增 / 修改字段 checklist

- [ ] 在对应 `packages/spec/schemas/<type>.v1.json` 的 `properties` 中声明字段（上线前可直接改名/删除/收紧，上线后只能新增可选字段）。
- [ ] 补 `merge_rules` 同名字段（`lww` / `append` / `crdt` / `immutable`）；需要检索时补 `search_index` 并同步 `search-config` 权重/标签。
- [ ] 在 `packages/core/src/types.ts` 对应 `*Payload` 接口更新字段类型。
- [ ] 破坏性改名/删除时补 `normalizeLegacyObject` 映射与迁移单测（不是保留旧字段）。
- [ ] 按 ADR-002 §3 递增 `schema_version`，更新 CHANGELOG 与本文件 / `docs/schema-inventory.md`。
- [ ] 同步 UI / scope handlers / AI prompt / 测试。

## 3. 命名约定

| 语义 | 约定 | 示例 |
| --- | --- | --- |
| 主内容 | 统一 `content`（merge `crdt`） | `note.content`、`idea.content`、`task.content`、`clip.content` |
| 补充备注 | `notes`（不并入 content） | `todo.notes`、`bill.notes` |
| 状态 | 统一 `status`，枚举按 spec 区分（`lww`） | `status`: todo/note/idea/task/bill |
| 时间点 | `*_at`，ISO 8601 **带时区**字符串或 `null` | `created_at`、`updated_at`、`due_at`（todo/task/bill 中 bill 例外 date-only）、`reminder_at`、`reviewed_at`、`captured_at`、`pinned_at`、`completed_at` |
| date-only 例外 | `bill.due_at`，无时区 `YYYY-MM-DD`（`format: 'date'`） | `bill.due_at` |
| 置顶 | 只用 `pinned_at`（ISO/null，`lww`）；判据 `pinned_at != null` | `note.pinned_at`、`idea.pinned_at` |
| 时长/计数 | 秒 `*_s`，毫秒 `*_ms`，分钟 `*_minutes` | `media.duration_s`、`timestamps[].start_ms`、`task.estimate_minutes`、`note.reading_minutes` |
| 进度 | 统一 `progress`（0–1 或 null） | `clip.progress`（预留 task 进度） |
| 摘录/要点 | 统一 `key_points: string[]`（`append`） | `note.key_points`、`clip.key_points`（UI 文案「高亮摘录」） |
| 触发场景/来源 | 统一 `trigger_context`（`lww`） | `idea.trigger_context`（由谁/何事/何物触发） |
| 数组 | 复数名词，元素结构一致 | `tags`、`subtasks`、`media_refs`、`key_points`、`artifacts`、`logs` |
| 关联关系 | 复用 `relations` store，不在 payload 存 id 数组 | `ObjectRelation{kind: related_to/references/derived_from}` |
| 同概念跨对象同名 | 同义字段一律复用同一名称与单位 | `content`、`status`、`due_at`、`reminder_at`、`reviewed_at`、`captured_at`、`key_points`、`trigger_context`、`pinned_at`、`progress`、`location`、`media_refs` |
