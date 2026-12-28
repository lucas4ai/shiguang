# 对象 Schema 与校验约定

> 权威源：`docs/schema-core.md`（统一核心字段 / 类型调色板 / 覆盖表 / 自定义字段扩展）、`docs/schema-contract.md`（合并规则 / 自定义 spec 生成）、`docs/schema-inventory.md`（七/九对象字段清单 / `custom_specs` 注册）；代码依据：`packages/spec/schemas/*.v1.json`、`packages/core/src/spec-registry.ts`、`spec-validation.ts`、`sync-merge.ts`。

---

## 1. 信封与身份

- 每个对象有 `object_id`、`spec_urn`（内置如 `urn:shiguang:object:todo:1`）、`schema_version`、`tags`、`payload`、`version_hlc`、`revision`、生命周期时间戳（`created_at`/`updated_at`/`deleted_at`/`purged_at`）与 `field_locks`（human 锁）；信封 schema 见 `envelope.v1.json`。
- 内置 9 类对象：`todo`（自己做，`due_at` 软截止 + 子任务）、`task`（派给 AI 执行，`awaiting_approval` + `artifacts`/`logs` + 权限边界）、`event`（到场赴约，`start_at/end_at` 硬区间 + 参与者）、`note`、`media`、`idea`、`clip`、`bill`、`contact`；三者定位不合并（`docs/design/task-todo-event-positioning.md`）。
- 自定义对象（配方）通过 `custom_specs`（`SpecDefinition`）注册：`validateCustomSpecRow` 校验，`SpecRegistry` 合并内置 + 自定义；上线前允许破坏性重构（`docs/schema-contract.md` 阶段规则），但必须同步文档与测试。

## 2. 字段约定（写 schema / 改字段时）

- `payload_schema.required` 保持最小（如 todo 必填 `title` + `status`；event 必填 `title` + `start_at`；contact 必填 `title`；bill 约束 `amount ≥0` 两位小数、`due_at` 无时区 `YYYY-MM-DD`、`billing_cycle ∈ one_time|monthly|quarterly|yearly`、`status ∈ unpaid|paid|cancelled`、禁 `paid_at`/`merchant`/`recurrence`/`overdue`）。
- 时间：ISO 8601 带时区用于 `start_at`/`end_at`/`reminder_at`；无时区日期 `YYYY-MM-DD` 用于 `birthday`/`due_at`(bill)。口语时段解析在 `packages/core/src/time-of-day.ts`（ADR-006 P0-a）。
- 统一核心字段与类型调色板（状态/优先级/标签/关联/提醒）按 `docs/schema-core.md` 覆盖表，不在单个对象里另造同义字段。
- 对象专属字段保留差异（todo 优先级/截止/子任务；task 权限/产物/日志；event 时间/地点/参与者），不要为了「看起来统一」抹平三对象差异。
- `validateObjectPayload` **只校 `required`**；新建/转置时由 `applySpecCreationDefaults`（`src/utils/objectDefaults.ts`）补齐内置 spec 缺失字段；AI 输出要求全字段（可空显式 `null`、数组 `[]`），未知字段透传。

## 3. 合并与锁语义（`sync-merge.ts`）

- 字段级 op：`set` 替换、`add` / 显式 `append` 去重并集；写 `field_locks[path]`、`version_hlc`、`revision`。
- human 锁：仅 UI 直接编辑（`applyHumanFieldPatch`）或 UI 删除（`handleSoftDelete`）标记 `locked_by: 'human'`；AI 写入命中非空锁返回 `blocked_by_human_lock`，不覆盖。
- 系统派生写（跨对象合并 `mergeObjects` 的字段并集/标签/raw 血缘并集/源对象墓碑）一律 `actor_kind: 'system'`：不新增 human 锁，目标既有 human 锁保留且锁定字段不被覆盖。
- 合并规则与作用域合并语义（`mergeObjectScopedPayload`）以 `docs/schema-contract.md` 为准；改动必须配 `sync-merge` 相关单测。

## 4. 自定义 spec 生成

- `SpecDefinition` 字段/注册机制见 `docs/schema-inventory.md`；自定义配方不进服务端 prompt 白名单，经作用域输入框走通用 triage（`buildScopeHint` 注入确切 `spec_urn`，客户端 `filterTriageItemsByScope` + `validateObjectPayload` 校验必填 `title`）。
- 自定义字段扩展/迁移（`payload-migration.ts`）保持幂等、可重跑。

## 5. 反模式

- ❌ 在 `src/` 或 `server/` 硬编码 `spec_urn` / 字段清单而不从 `SpecRegistry` / schema 读取。
- ❌ 在服务端做对象存在性/白名单校验（服务端只形状清洗）。
- ❌ 改必填字段或枚举而不更新 `packages/spec/schemas/*.v1.json`、`docs/schema-*.md`、`server/ai/prompt.ts`、单测。
- ❌ 用 `as any` 绕过 payload 类型/校验。
