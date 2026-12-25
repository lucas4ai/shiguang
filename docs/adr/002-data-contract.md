# ADR-002：对象数据契约与同步合并规则

- 状态：Accepted（开发期修订：统一 schema 契约）
- 代码依据：`packages/spec/schemas/*.json`、`packages/core/src/{types,spec-registry,sync-merge,hlc,capture-merge}.ts`
- 关联：`docs/adr/001-architecture.md`、`docs/schema-contract.md`、`docs/schema-core.md`

## 0. 阶段规则（上线前 vs 上线后）

「只增不减」的前提是**产品已成熟/已上线**。拾光当前仍在规划与开发阶段、尚未上线：

- **上线前（当前阶段）**：允许破坏性 schema 重构——字段直接改名、删除、收紧枚举，**不保留 deprecated 旧字段**，不在 payload 里保留旧键，也不做双写兼容；字段名/语义按 `docs/schema-core.md` 的统一核心字段表收口（`content` / `status` / `pinned_at` / `captured_at` / `progress` / `due_at` / `key_points` / `trigger_context`）。本地开发数据由一次性迁移（`packages/core/src/payload-migration.ts` + `IndexedDBRepository.ensurePayloadMigration`）读时归一化并写回；旧导出/导入包在 `importBundle` 校验前经 `normalizeLegacyBundle` 一次性迁移。
- **上线后（冻结）**：冻结为**只增不减** + 新增可选字段/放宽约束只升 MINOR，删除/改名/收紧枚举必须新增 URN 主版本（`urn:shiguang:object:<type>:2`）；旧字段保留只读兼容并在下一个主版本移除。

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
| `append` | 去重并集，保留并发新增 | `tags`、`key_points`、`aliases`、`subtasks`、`media_refs`、`artifacts`、`logs` |
| `crdt` | 当前由 `applySyncOp` 的 LWW 路径落值，接口预留文本 CRDT 演进 | `content`（note/idea/task/clip）、`notes` |
| `immutable` | 非空即拒绝后续写入 | `clip.source_url` |

**must-fix #3（本次 review 修复）**：spec 的 `append` 默认值过去对无 `merge_hint` 的 `set` 也生效，导致人工删标签/取消子任务/删摘录被旧数组并集回退。现改为：spec 默认 `append` **仅作用于 `op_type === 'add'`**；显式 `op.merge_hint === 'append'`（AI 并集、`media_refs` 追加 op）仍追加；普通 `set` 全量替换，与信封 `tags` 规则一致。回归断言见 `packages/core/src/core.test.ts`。

**合并关系与恢复守卫（C4）**：`mergeObjects` 写入类型化关系 `ObjectRelation{ src_id: source, dst_id: target, kind: 'merged_into', actor_kind: 'system' }`（取代早期 `related_to`），源对象软删墓碑 `delete_reason = 'merged_into:<target_id>'`。`RelationKind` 增 `'merged_into'`（纯 additive，旧数据与导入导出校验兼容）。`applySyncOp` 的 `restore` 分支遇到以 `merged_into:` 开头的 `delete_reason` 一律拒绝（`applied:false, reason:'merged_source_restore_forbidden'`），UI 的 `handleRestore`（含设置页已删列表）给出明确原因提示；合并源不可单独恢复，内容已在存活对象上继续编辑。

## 3. `schema_version` 递增策略

- 语义化版本 `MAJOR.MINOR.PATCH`；`packages/spec/schemas/*.json` 与 `SPEC_URNS` 的 `:1` 主 URN 分离。
- **上线前**：破坏性字段改名/删除/收紧枚举照常直接改 schema，并按 MINOR 递增（阶段规则见 §0）；纯描述修正按 PATCH 递增。
- **上线后**：只增可选字段、放宽约束或补 `merge_rules` → MINOR；纯描述/文案修正 → PATCH；删除/改名/收紧枚举 → 禁止，需新 URN 主版本。
- 当前版本（统一重构后）：`todo 1.2.1`、`note 1.4.0`、`media 1.1.1`、`idea 1.1.0`、`task 1.2.0`、`clip 1.2.0`、`bill 1.1.0`、`envelope 1.0.1`。
- 字段统一映射（2026 开发期重构）：`note.body_md`→`content`、`idea.body`→`content`、`task.goal`→`content`、`clip.snapshot_md`→`content`；`note.note_status`/`idea.maturity`/`task.state`→`status`；`note.pinned` 删除只留 `pinned_at`；`clip.saved_at`→`captured_at`、`clip.reading_progress`→`progress`；`bill.next_due_at`→`due_at`（仍为全库唯一 date-only 字段）；`clip.highlights`→`key_points`；`idea.source_trigger` 并入 `trigger_context`；`idea.linked_object_ids` 删除，关系统一走 `relations` store。

## 4. 兼容性 checklist

**上线前（当前）**：

1. 不需要在 payload 里保留旧字段；改名/删除直接改 schema、types、helpers、UI、prompt 与测试。
2. 新增或变更字段后补一次性迁移（`normalizeLegacyObject`）与单测，覆盖本地 IndexedDB 旧数据与旧导出包；迁移不是兼容层。
3. 每个 `payload_schema.properties` 键都必须在 `merge_rules` 中有规则（由 `core.test.ts` 单测守卫）。
4. 需要检索时补 `search_index`；同步更新 `SEARCH_FIELD_WEIGHT_OVERRIDES` / `SEARCH_FIELD_LABELS`（同源单测守卫）。
5. 更新 `schema_version` 与 CHANGELOG。

**上线后（冻结）**：

1. 新字段在 `payload_schema.properties` 中为可选，旧对象缺字段仍能通过 `validateObjectPayload` 与所有视图读取。
2. 必填 `required`、`additionalProperties: true`、已有枚举与字段类型保持不变。
3. 删除/改名/收紧枚举必须新 URN 主版本，旧 URN 只读降级。

## 5. 当前统一契约摘要

- 主内容字段统一为 `content`（merge 规则 `crdt`；note/idea/task/clip 必填，clip 可选）；补充备注保留 `notes`（todo/bill）。
- 状态字段统一为 `payload.status`（`lww`），枚举保留各类型语义：todo `open/in_progress/done/cancelled`、note `draft/writing/done/archived`、idea `spark/growing/ready/archived`、task `queued/awaiting_approval/running/completed/failed`、bill `unpaid/paid/cancelled`；`STATUS_FIELD_BY_SPEC` 全部为 `'status'`。
- 置顶只用 `pinned_at`（ISO 8601 带时区 / null，置顶判据 `pinned_at != null`）；`note.pinned` 已删除。
- 采集/保存时间统一 `captured_at`（media 拍摄时间 / clip 收藏时间）；进度统一 `progress`（0–1）；截止/扣款日统一 `due_at`（todo 为带时区 datetime，bill 为唯一 date-only `YYYY-MM-DD`）；摘录/要点统一 `key_points`；触发来源/场景统一 `trigger_context`（idea）；关联对象复用 `relations` store。
- 字段类型调色板、对象×核心字段覆盖表与差异字段说明见 `docs/schema-core.md`。
