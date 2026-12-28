# 共享包目录结构与模块地图

> 代码依据：`packages/spec/schemas/`、`packages/core/src/`、`packages/*/package.json`、`pnpm-workspace.yaml`。

---

## 1. `@shiguang/spec`（`packages/spec/`）

- 只有 `schemas/*.v1.json`（`exports: { "./schemas/*": "./schemas/*" }`）：
  `envelope.v1.json`（信封：`object_id` / `spec_urn` / `schema_version` / `tags` / `payload` / `version_hlc` / `revision` / 生命周期字段）+
  9 个内置对象 `todo` / `note` / `media` / `idea` / `task` / `clip` / `bill` / `event` / `contact`（各 `.v1.json`）。
- 每个文件含 `spec_urn`（如 `urn:shiguang:object:todo:1`）、`schema_version`、`title`、`description`、`payload_schema`（JSON Schema：`required`、`properties`、`enum`、类型/描述）。
- 这是对象字段的**单一来源**；自定义对象（配方，`custom_specs` 注册）由 `SpecDefinition` 动态生成 schema（见 `docs/schema-inventory.md`）。

## 2. `@shiguang/core`（`packages/core/src/`，纯函数内核）

| 模块 | 职责 |
| --- | --- |
| `types.ts` | 核心实体类型：`ShiguangObject`、`RawEntry`、`ProcessingRun`、`ObjectRelation`、`BlobRecord`、`ActivityLog`、`AiDebugLog`、`SpecDefinition`、`SyncOp`、`ExportBundle` 等 |
| `spec-registry.ts` / `spec-validation.ts` | `SpecRegistry`、`validateObjectPayload`（只校 required）、`validateCustomSpecRow`、`validateImportBundle` |
| `sync-merge.ts` / `hlc.ts` | `applySyncOp`（字段级 op、`field_locks`、`version_hlc`、`revision`）、`tickHLC`、`applyHumanFieldPatch`、`mergeObjectScopedPayload`、`mergeObjects` |
| `capture-router.ts` / `capture-merge.ts` | `routeCapture`（append≥0.36 / confirm≥0.2 / new）、`buildCaptureUpdateOps` |
| `search-index.ts` / `search-config.ts` / `history-index.ts` | `buildSearchDoc`、bigram 倒排/权重/CJK 短语加分、`history_text` 保留被替换原文 |
| `semantic-retriever.ts` | 语义召回纯逻辑（embedding 相似度合并） |
| `ai-adapter.ts` / `ai-settings.ts` / `ai-debug-log.ts` | `buildIdempotencyKey`（`${raw_id}::${prompt_version}::${targetSpec}::${modelTag}`）、AI 设置形状清洗、调试日志形状 |
| `agent-tools.ts` / `fetch-gate.ts` / `answer-citations.ts` | Agent 工具白名单与参数形状、`TOOLS_BY_PERMISSION`、`decideControlledFetch`（ADR-013）、`sanitizeAnswer` / citation 白名单辅助（ADR-011） |
| `time-of-day.ts` / `due-reminders.ts` / `contact-reminder.ts` | 口语时段表（ADR-006 P0-a）、`collectDueReminders`（ADR-015）、生日/纪念日派生提醒 |
| `daily-sweep.ts` / `object-lifecycle.ts` / `object-references.ts` | 每日结算纯逻辑（ADR-012）、生命周期/墓碑、`@引用` 解析与关系 |
| `todo-transition.ts` / `idea-fields.ts` / `note-fields.ts` / `task-fields.ts` | 对象字段派生/状态迁移辅助 |
| `activity-timeline.ts` / `blob-store.ts` / `payload-migration.ts` / `preference-learning.ts` | 时间线投影、Blob 抽象类型与描述、payload 迁移、偏好学习纯逻辑 |
| `repository.ts` | `ShiguangRepository` 接口（三实现共享契约） |
| `index.ts` | barrel：统一导出所有公共函数与类型 |

## 3. 依赖方向

```
packages/spec (JSON Schema，无代码依赖)
  ↑
packages/core (纯 TS，无运行期依赖) ← src/ (前端，通过 @shiguang/core)
                                   ← server/ (后端，通过相对路径 ../../packages/core/src/index)
```

- `packages/core` **不得** import `src/` 或 `server/`，也不得使用 DOM / Node/fs 等运行时 API。
- 前端用包名 `@shiguang/core`；服务端用相对路径（esbuild `--packages=external` 约束，见 backend quality-guidelines）。

## 4. 反模式

- ❌ 在 `packages/core` 放有副作用的函数/IO 调用（耗时/读写文件应留在 `server/` 或 `src/services/`）。
- ❌ 在 `src/` 或 `server/` 重写 core 已实现的纯逻辑（检索、合并、提醒、时段表等）导致双份语义。
- ❌ 绕过 `index.ts` barrel 深引用内部文件（跨包时）。
