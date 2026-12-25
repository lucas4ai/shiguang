# 拾光 · HTTP API 契约

> 代码依据：`server.ts`、`server/ai/app.ts`（Express，默认 `PORT=3000`，**默认绑定 `127.0.0.1`（`HOST` 可覆盖）**，`express.json({ limit: '10mb' })`）与 `src/services/aiClient.ts`、`src/App.tsx`、`src/components/shared/scopeActions.ts`。服务端独占 AI 密钥，浏览器不直连上游模型；跨站浏览器请求被 Origin 白名单拒绝。

## 1. 错误格式（统一契约）

- 所有 `/api/*` 错误响应统一为 `{ "error": "<中文说明>", "code": "<ApiErrorCode>", "details?": ..., "provider?": "..." }`，向后兼容既有的 `data.error` 读取方；`AIProviderError` 保留 `provider` 字段。
- `ApiErrorCode`：`invalid_request`（400 入参错误）、`payload_too_large`（413 请求体超限，JSON 10MB / 音频 multipart 25MB）、`upstream_timeout`（504 上游 AI 超时，默认 chat/embedding 120s，`AI_*_TIMEOUT_MS` 可配）、`upstream_error`（502 上游不可用）、`forbidden`（403 Origin 白名单拒绝，ADR-005 定稿 §3.1）、`not_found`（404 未知 API 路由）、`internal_error`（502 未预期异常）。
- **Origin 白名单**（ADR-005 定稿 §3.1）：带 `Origin` 头的请求必须来自本机（localhost / 127.0.0.1 / ::1 / *.localhost）、与请求 `Host` 同主机名，或 `APP_URL` 配置的来源；否则 403 `forbidden`，在任何路由（含静态资源）之前拒绝。无 `Origin` 的调用（curl / 服务端间调用）不受影响。
- SSE 流式错误在 HTTP 200 后以事件 `data: {"error":"...","code":"..."}` 下发。
- 每个请求记录结构化日志 `method path status duration_ms request_id`，并通过响应头 `x-request-id` 回传；错误日志带同一 `request_id`。

## 2. 路由清单（server.ts 实际存在）

| 路由 | 请求 | 响应（200） | 错误码 | 调用方 |
| --- | --- | --- | --- | --- |
| `GET /api/health` | 无 | `{ ok: true, hasBuiltinAI, hasCustomAIKey, engines: { chat: { default_provider, active_provider }, embedding: {...}, asr: {...} } }` | 无显式失败分支（未知路径见 `not_found`） | 运维健康探测；`docs/local-ai-services.md` |
| `GET /api/ai/providers` | 无 | `describeAIEngines()`：`chat` / `embedding` / `asr` 的 `default_provider`、`active_provider`、`fallback_order`、`providers[]`（不含密钥） | 无显式失败分支 | `src/services/aiClient.ts:fetchAIProviders` → `SettingsView` |
| `POST /api/ai/transcribe` | `multipart/form-data`，字段 `file=<audio>`（≤25MB），可选 `model`、`language` | `{ text, duration_ms, provider, provider_id, model, source, latency_ms }` | 400 `invalid_request`（非 multipart / 空音频 / 非 `audio/*`）；413 `payload_too_large`；502 `upstream_error` / 504 `upstream_timeout`（含 `provider`） | `src/services/aiClient.ts:transcribeAudio` |
| `POST /api/ai/transcribe/stream` | 同上，`multipart/form-data` | `text/event-stream`：增量 `data: {"text":"<累计文本>"}`；结束 `data: {"done":true, text, duration_ms, provider, provider_id, model, latency_ms}` + `data: [DONE]` | 400 `invalid_request`（入参错误）；流内 `data: {"error":"...","code":"upstream_error\|upstream_timeout"}` | `src/services/aiClient.ts:streamTranscribeAudio` |
| `POST /api/ai/triage` | JSON `{ text?, modality?, attachments?, settings?, tz_offset_minutes?, time_zone? }`；`attachments` 元素含 `blob_id`/`mime_type`/`filename`/`data_url`；`settings.prompt_version` 缺省 `v1.0`；`tz_offset_minutes` / `time_zone` 为客户端本地时区（服务端据此注入「当前时间」） | `{ provider, provider_id, model_name, prompt_version, source, latency_ms, items: [{ spec_urn, tags, payload, object_id?, temp_id?, confidence_note? }] }`（`object_id` / `temp_id` 为 ADR-006 §2.1.1 可选字段：非空字符串且 ≤64 字才保留，其余形状清洗丢弃） | 400 `invalid_request`（文本与附件同时为空）；403 `forbidden`（Origin 白名单拒绝）；413 `payload_too_large`；502 `upstream_error` / 504 `upstream_timeout`（含 `provider`） | `src/App.tsx:runAITriageForRaw`、作用域 `ScopeActionContext.triage`；`src/components/shared/scopeActions.ts` |
| `POST /api/ai/embed` | JSON `{ texts?: string[], text?: string, settings?, model?, dimension? }`；≤64 段、每段 ≤8000 字符 | `{ provider, provider_id, model, dimension, count, source, latency_ms, vectors: number[][] }` | 400 `invalid_request`（空文本 / 超段数 / 超字符 / `settings.base_url` 非 http(s)）；413 `payload_too_large`；502 `upstream_error` / 504 `upstream_timeout`（含 `provider`） | `src/services/aiClient.ts:embedTexts` → `src/services/semanticRetriever.ts`（可选语义召回，见 `docs/adr/003-retrieval.md`） |

## 3. 静态资源与 SPA 回退

- 非生产：`createViteServer({ server: { middlewareMode: true }, appType: 'spa' })` 挂载 `vite.middlewares`，与 API 同端口开发。
- 生产：`express.static(dist)` + `app.get('*', index.html)`（仅当 `dist` 存在）；`pnpm build` 产出 `dist/` 与 `server.js`，`pnpm start` 启动后者。

## 4. 契约约束

- `text` 与 `settings` 均由客户端传入；`scopeHint` 仅追加到 `triage.text`，原件 `RawEntry` 不受影响（见 `docs/adr/004-ai-orchestration.md`）。
- `items[].spec_urn` / `payload` 必须符合 `packages/spec/schemas/*.json`；客户端用 `validateObjectPayload` 校验并做作用域硬过滤。
- **`items[].object_id` / `temp_id` 分工（ADR-006 §2.1.1 / §4）**：服务端只做**形状清洗**（非空字符串、≤64 字，否则丢弃该字段）与透传；**存在性/白名单校验只在客户端**（服务端不存对象）——`object_id` 必须命中本次注入的候选 `ids`（`src/utils/candidateObjects.ts:buildCandidateBlock`）或 object 作用域的当前对象，越界即丢弃该 `object_id`（按新建处理）并记入 `ProcessingRun.output_corrections`，永不对未知 id 写库。
- **prompt 允许清单（ADR-005 定稿 §4.6）**：system instruction 声明 9 个内置 spec（todo / note / media / idea / task / clip / **bill** / **event** / **contact**）。event 要求必填 `title` + `start_at`（ISO 8601 带时区），支持 `end_at`/`all_day`/`location`/`recurrence`/`reminder_at`/`priority`/`status`（默认 scheduled）；contact 要求必填 `title`，支持 `phone`/`email`/`organization`/`category`/`birthday`(无时区 `YYYY-MM-DD`)/`anniversaries`/`reminder_at`（生日纪念日派生）/`status`（默认 active）。账单输出约束：`amount` ≥0 两位小数、`due_at` 为无时区 `YYYY-MM-DD`、`billing_cycle ∈ one_time/monthly/quarterly/yearly`、`status ∈ unpaid/paid/cancelled`；禁止输出 `paid_at` / `merchant` / `recurrence` 与 `overdue` 状态。**自定义对象不在服务端白名单**——用户自定义配方经作用域输入框走通用 triage：`buildScopeHint` 把确切的 `spec_urn` 注入提示词，客户端 `filterTriageItemsByScope` 硬过滤 + `validateObjectPayload`（自定义 spec 已注册，校验必填 `title`）后写入。
- **AI 接管 E2E 场景清单**（`server/ai/pipeline.test.ts`，真实端点 + fixture 快照，不 mock AI 响应；端点不可达显式 skip）：① 原件落库（fixture 原文全程保留、对象回链 raw_id）② 幂等（同 raw+prompt_version+model 的 idempotency key 稳定）③ targetObjectId 合并（作用域输出并入既有对象、人工标签保留、不新建）④ 锁不覆盖（人工锁字段拒绝 AI 写入 `blocked_by_human_lock`）⑤ 失败原文保留（上游 5xx → 502 `upstream_error`，原件不受影响）⑥ ADR-006 P0-a 口语时段表（「晚上我要跟郭飞聚餐，请提醒我」+ 候选块 → event `start_at` 当地 19:00 / `reminder_at` 18:00）⑦ P0-b 候选对象更新（候选给 bill → 「把这个账单金额改成 168」→ `items[].object_id` = 该 bill 真实 id，且只回传变更字段）⑧ P0-c 无候选（空库）仍能建 event。
- 上游端点由 `server/ai/config.ts` 与 `.env.example` 控制（`AI_CHAT_*`、`AI_EMBEDDING_*`、`AI_ASR_*`），默认 WeMM embedding `http://localhost:7860/v1/embeddings`、Qwen3-ASR `http://localhost:8000/v1`；`BYO_AI_API_KEY` / `BYO_EMBEDDING_API_KEY` 不进入前端包。
- **AI 调试日志的导出形状（ADR-008）**：调试日志是纯本地数据，不新增 HTTP 路由；离开设备的两条通道均为客户端本地文件 —— ① 设置页「AI 调试日志」专用导出 `{ format: 'shiguang-ai-debug-log-v1', exported_at, schema: { store, fields, verdicts, limits }, logs: AiDebugLog[] }`（含字段说明，供开发排查）；② 全量备份包 `ExportBundle` 可选带 `ai_debug_logs?: AiDebugLog[]`（向后兼容：旧包缺失 / 空数组合法；导入校验宽松，仅要求「必须是数组」，行缺 `log_id` 时跳过该行）。
