# ADR-002：对象数据契约与同步合并规则

- 状态：Accepted（第一阶段架构基线）
- 代码依据：`packages/spec/schemas/*.json`、`packages/core/src/{types,spec-registry,sync-merge,hlc,capture-merge}.ts`
- 关联：`docs/adr/001-architecture.md`、`docs/schema-contract.md`

## 1. 信封只增不减与未知字段透传

- `envelope.v1.json` 声明 11 个必填字段（`object_id`、`spec_urn`、`schema_version`、`raw_entry_ids`、`tags`、`privacy`、`payload`、`field_locks`、`version_hlc`、`created_at`、`updated_at`）与 `additionalProperties: true`；后续新增 `deleted_at`、`purged_at`、`deleted_by`、`delete_reason`、`restored_at`、`revision` 均为可选，`ShiguangObject` 用 `[extra: string]: unknown` 索引签名承接未来字段。
- `applySyncOpInner` 使用浅拷贝 `{ ...obj, payload: { ...obj.payload } }` 写入单个路径，未触及的未知信封/ payload 字段原样保留（Protobuf 演化规则）。`buildNotePayload` 等规范化函数同样以 `...base` 开头。
- `validateObjectPayload(specUrn, payload)` **只校验 spec 声明的 `required`**，不拒绝额外字段；对未知 `spec_urn` 返回 `{ valid: true, missingFields: [], unknownSpec: true }`，由 `buildSearchDoc` 与 UI 走只读降级展示，不创建/改写其结构化内容。`SCHEMA_OWNED_FIELDS`（`source_url`、`media_kind`、`extracted_meta`、`media_refs`）由 AI 更新流程跳过，防止协议字段被误改。

## 2. SyncOp / HLC 幂等与冲突合并

- HLC 格式 `<13 位毫秒>-<5 位逻辑计数>-<nodeId>`（`hlc.ts`），字典序即因果序；`tickHLC` 本地递增，`receiveHLC` 收敛远端时钟，`compareHLC` 用于排序与陈旧写入判定。
- `SyncOp` 由 `op_id` 去重（IndexedDB `sync_ops` 主键 `op_id`，重复应用幂等）；`applySyncOp` 成功后 `revision = (obj.revision ?? 0) + 1`，只推进 `version_hlc = max(op.hlc, version_hlc)`。信封 `tags` / `raw_entry_ids` 是字符串集合：`set` 全量替换、`remove` 差集、其余（含 `add`）去重并集。
- 优先级顺序（见 `sync-merge.ts`）：`purged_at` 不可复活 → `immutable` 已赋值则拒绝 → 人工锁 `field_locks[path].locked_by === 'human'` 且当前值非空时阻止 `actor_kind === 'ai'` 覆盖 → 陈旧锁 HLC 拒绝 → 按合并规则落值。

| 规则 | `applySyncOp` 语义 | 典型字段 |
| --- | --- | --- |
| `lww` | HLC 保护的最后写入胜出；`set` 替换、`remove` 删除键 | `title`、`*_at`、标量 |
| `append` | 去重并集，保留并发新增 | `tags`、`highlights`、`key_points`、`aliases`、`subtasks`、`linked_object_ids` |
| `crdt` | 当前由 `applySyncOp` 的 LWW 路径落值，接口预留文本 CRDT 演进 | `body_md`、`snapshot_md`、`notes` |
| `immutable` | 非空即拒绝后续写入 | `clip.source_url` |

**must-fix #3（本次 review 修复）**：spec 的 `append` 默认值过去对无 `merge_hint` 的 `set` 也生效，导致人工删标签/取消子任务/删摘录被旧数组并集回退。现改为：spec 默认 `append` **仅作用于 `op_type === 'add'`**；显式 `op.merge_hint === 'append'`（AI 并集、`media_refs` 追加 op）仍追加；普通 `set` 全量替换，与信封 `tags` 规则一致。回归断言见 `packages/core/src/core.test.ts`。

**合并关系与恢复守卫（C4）**：`mergeObjects` 写入类型化关系 `ObjectRelation{ src_id: source, dst_id: target, kind: 'merged_into', actor_kind: 'system' }`（取代早期 `related_to`），源对象软删墓碑 `delete_reason = 'merged_into:<target_id>'`。`RelationKind` 增 `'merged_into'`（纯 additive，旧数据与导入导出校验兼容）。`applySyncOp` 的 `restore` 分支遇到以 `merged_into:` 开头的 `delete_reason` 一律拒绝（`applied:false, reason:'merged_source_restore_forbidden'`），UI 的 `handleRestore`（含设置页已删列表）给出明确原因提示；合并源不可单独恢复，内容已在存活对象上继续编辑。

## 3. `schema_version` 递增策略

- 语义化版本 `MAJOR.MINOR.PATCH`；`packages/spec/schemas/*.json` 与 `SPEC_URNS` 的 `:1` 主URN 分离，跨大版本才新增 URN。
- 只增可选字段、放宽约束或补 `merge_rules` → MINOR（含 `types.ts` 可选字段与 core 兼容 helper）；纯描述/文案修正 → PATCH；删除/改类型/收紧枚举 → 禁止，需新 URN。
- 当前版本：`todo 1.2.0`、`note 1.3.0`、`media 1.1.0`、`idea 1.0.0`、`task 1.1.0`、`clip 1.1.0`、`envelope 1.0.0`。

## 4. 向后兼容 checklist

1. 新字段在 `payload_schema.properties` 中为可选，旧对象缺字段仍能通过 `validateObjectPayload` 与所有视图读取。
2. 必填 `required`、`additionalProperties: true`、已有枚举与字段类型保持不变。
3. 每个 `payload_schema.properties` 键都必须在 `merge_rules` 中有规则（由 `core.test.ts` 单测守卫）。
4. 新语义字段在 `types.ts` 声明可选类型；兼容旧字段的读取逻辑放 `packages/core`（如 `notePinnedAtOf` 兼容 `pinned`）。
5. 需要检索时补 `search_index`；不改 `actions` / `events` 与 AI prompt，除非单独评审。
6. 更新 `schema_version`，并补核心单测覆盖新旧两种 payload。

## 5. 本次最小 schema 整理（第一性原理）

- 补齐 `merge_rules` 漏项：`clip.site_name`、`media.media_kind`、`media.extracted_meta`、`task.permission_scope` 均为 `lww`；新增 core 单测断言「所有已知 spec 的 payload properties ⊆ merge_rules」。
- 统一置顶口径：`note.v1.json` 新增可选 `pinned_at`（ISO/null，`lww`）并升 `1.2.0 → 1.3.0`；`NotePayload` 加 `pinned_at?`；`note-fields.ts` 新增 `notePinnedAtOf(payload, fallbackAt?)`，`pinned_at` 优先，缺省时由旧 `pinned: true` 回退到 `fallbackAt`（或纪元哨兵）；旧 `pinned` 与 UI 行为均不变。
- 明确不做：不建 common schema、不加 `custom_fields`、不动 UI / AI prompt / `actions` / `events`。
