# ADR-001：分层架构与模块所有权

- 状态：Accepted（第一阶段架构基线）
- 适用分支：`lucas4ai/笔记对象优化`
- 关联：`docs/adr/002-data-contract.md`、`docs/adr/003-retrieval.md`、`docs/adr/004-ai-orchestration.md`、`docs/schema-contract.md`、`docs/api-contract.md`、`docs/object-ui-contract.md`

## 1. 分层与依赖方向

依赖只能沿箭头方向单向流动，禁止反向引用或跨层直接访问存储：

```
packages/spec/*.json  ──►  packages/core  ──►  src/adapters  ──►  src/features|components  ──►  src/App.tsx
        ▲                       ▲                                        │
        └───────────────────────┴──────────── server.ts / server/ai ──────┘ (仅共享 spec 契约)
```

| 层 | 目录 | 职责 | 禁止依赖 |
| --- | --- | --- | --- |
| 契约数据 | `packages/spec/schemas/*.json` | 信封与 6 类对象的 `payload_schema` / `merge_rules` / `search_index` / `actions` / `events` | 任何 TS/UI/运行时代码 |
| 纯领域 | `packages/core/src/` | `types.ts`、`hlc.ts`、`sync-merge.ts`、`capture-router.ts`、`capture-merge.ts`、`spec-registry.ts`、`note-fields.ts`、`object-lifecycle.ts`、`repository.ts`（接口） | React、IndexedDB、DOM、`server/*`、网络请求 |
| 存储适配 | `src/adapters/indexeddb-repo.ts` | **唯一**访问 IndexedDB（`shiguang_local_hub` v1，9 个 object store）的实现层，实现 `ShiguangRepository` | 组件/视图状态；不得被 `packages/core` 反向导入 |
| UI 展示与交互 | `src/features/**`、`src/components/**`、`src/design/**` | 对象页面、共享组件、设计令牌、视图持久化 Hook | 直接调用 `indexedDB`；直接改 `server.ts` |
| 应用编排 | `src/App.tsx` | 导航骨架、KeepAlivePane、状态容器、`refreshState()`、AI 分流写入编排 | 对象专属视图细节（仅接线） |
| 服务端 AI 网关 | `server.ts`、`server/ai/**` | 密钥隔离、OpenAI/Gemini/WeMM/Qwen3-ASR 适配、`TRIAGE_SYSTEM_INSTRUCTION` | 浏览器端状态；密钥进入前端包 |

## 2. 输入管线（原件 → AI → 对象 → 索引）

`src/App.tsx` 中的 `runAITriageForRaw` 是唯一写入编排点：

1. `CaptureComposer` / `ScopeComposer` 提交 → `handleScopeSubmit` 先跑 `runScopeActionHandlers` 与本地兜底，再保存 `RawEntry`（`putRawEntry`）。
2. `buildIdempotencyKey(raw_id, prompt_version, targetSpec, modelTag)` + `ProcessingRun`（`status: 'running'` → `succeeded`/`failed`）记录血缘。
3. `POST /api/ai/triage` → `server/ai/triage.ts` + `server/ai/prompt.ts` 输出 `{ items: [{ spec_urn, tags, payload }] }`。
4. `validateObjectPayload` 仅校验 `required`；`scopeHint` / `allowedSpecUrns` / `targetObjectId` 做客户端作用域硬约束。
5. `routeCapture(input, objects)` 产出 `append` / `confirm` / `new`：
   - `append` → `buildCaptureUpdateOps` 生成字段级 `SyncOp` → `applySyncOp(SyncOp + HLC)`（写 `field_locks` 与 `version_hlc`）→ `appendOp` + `putObject`；
   - `confirm` → `CaptureRoutePrompt` 交用户选择；
   - `new` → 构造 `ShiguangObject`（`schema_version` 取 `getSpec().schema_version`）→ `putObject` + `appendOp` + `putRelation(derived_from)`。
6. `IndexedDBRepository.putObject` 内调用 `buildSearchDoc(obj, { history })` 并 `upsertDoc` 更新 `search_docs`；末尾 `refreshState()` 同步 UI 与 `formatTriageOutputsNotice` 反馈。

人工编辑走 `applyHumanFieldPatch`（`src/App.tsx`）：`tickHLC` → `applySyncOp`（`actor_kind: 'human'`，写 `field_locks`）→ `putObject` → `appendOp` → `refreshState`。

## 3. 检索管线

```
SearchView (query / includeHistory / specFilter)
  └─ refreshState() → repository.query('') → search_docs (getAll)
       └─ searchDocMatches(doc, term, { includeHistory })  // packages/core/src/spec-registry.ts
            └─ splitHighlightSegments() / pickRecommendedDocs() // src/utils/
```
`buildSearchDoc` 完全由各 spec 的 `search_index`（`title_field` / `body_fields` / `facet_fields` / `media_refs_field`）投影；未知 spec 回退 `title|name` + `JSON.stringify(payload)`。历史文本仅来自用户原始输入，默认检索不命中。

## 4. 模块所有权与并行开发边界

共享层与对象专属层的硬性边界见 `docs/object-ui-contract.md` §6：`src/design/**`、`src/components/shared/**`、`src/App.tsx` 编排骨架、`server/**`、`package.json`、`pnpm-lock.yaml` 为受保护共享区；6 类对象各自拥有 `src/features/<type>/**` 与 `src/components/<type>/**`，通过 `registerScopeActionHandler` 注册专属命令、由 owner 在 `App.tsx` 统一接线。新增横切能力必须落到 `packages/core` 或 `src/adapters`，不得在对象视图内直连 IndexedDB。

## 5. 工程门禁

`pnpm check` = `pnpm typecheck`（`tsc --noEmit`，strict + noUnused* + noFallthrough* + noImplicitOverride）+ `pnpm test`（`tsx --test` 全量单测）+ `pnpm build`（`vite build` + `esbuild server.ts`）。`.github/workflows/ci.yml` 在 push / pull_request 上以 Node 22 + `pnpm install --frozen-lockfile` 跑同一门禁；构建产物 `dist/`、`server.js` 已被 `.gitignore` 排除。
