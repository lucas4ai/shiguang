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
| `POST /api/ai/triage` | JSON `{ text?, modality?, attachments?, settings?, tz_offset_minutes?, time_zone? }`；`attachments` 元素含 `blob_id`/`mime_type`/`filename`/`data_url`；`settings.prompt_version` 缺省 `v1.0`；`tz_offset_minutes` / `time_zone` 为客户端本地时区（服务端据此注入「当前时间」） | `{ provider, provider_id, model_name, prompt_version, source, latency_ms, items: [{ spec_urn, tags, payload, object_id?, temp_id?, confidence_note? }], answer?: string \| { text, citations?: [{ object_id, spec_urn, title?, fields? }] } }`（`object_id` / `temp_id` 为 ADR-006 §2.1.1 可选字段：非空字符串且 ≤64 字才保留，其余形状清洗丢弃；`answer` 为 ADR-011 契约：字符串或 `{ text, citations? }`，服务端只做形状清洗，存在性/白名单校验在客户端） | 400 `invalid_request`（文本与附件同时为空）；403 `forbidden`（Origin 白名单拒绝）；413 `payload_too_large`；502 `upstream_error` / 504 `upstream_timeout`（含 `provider`） | `src/App.tsx:runAITriageForRaw`、作用域 `ScopeActionContext.triage`；`src/components/shared/scopeActions.ts` |
| `POST /api/ai/agent` | JSON `{ text, scope?, candidates?, schema_digest?, rules_hint?, settings?, tz_offset_minutes?, time_zone?, allowed_spec_urns?, target_object_id?, observations?, round? }`；`observations` 为客户端上一轮执行结果 `[{ step_index, tool, ok, result_summary }]`（`result_summary` 裁剪到 ≤600 字符）；`round` 为 1..3 的整数（缺省 1） | `{ provider, provider_id, model_name, prompt_version, source, latency_ms, round, steps: [{ tool, args }], done?, answer?: string \| { text, citations?: [{ object_id, spec_urn, title?, fields? }] }, observations?, corrections? }`（`steps` 经 `sanitizeAgentSteps` 清洗：工具白名单 + 参数形状 + 跨轮总步数 ≤5；`answer` 为 ADR-011 契约，字符串仅正文或 `{ text, citations? }`；`fetch_page` 仅在客户端授予 `network_read` 档位时放行） | 400 `invalid_request`（空文本 / `round` 越界，`details.max_rounds=3`）；403 `forbidden`（Origin 白名单拒绝）；413 `payload_too_large`；502 `upstream_error` / 504 `upstream_timeout`（含 `provider`） | `src/App.tsx:runAgentLoopCore`（观察回路 + 任务运行时）、`src/utils/agentOrchestrator.ts:executeAgentLoop`、`src/utils/taskRuntime.ts`；`docs/adr/007-assistant-agent.md`、`docs/adr/011-qa-citations.md` |
| `POST /api/ai/fetch-page` | JSON `{ url: string, expected_text: string }`（`expected_text` = 用户原文，**只用于服务端本地校验 URL 是否逐字出现在原文里，绝不外发**；客户端由 `buildFetchPageRequestBody` 白名单构造，仅此两个字段） | 成功：`{ ok: true, url, final_url, title, site_name, content_markdown, content_chars, fetched_at }`（复用 `server/clip/capture.ts` 抓取：SSRF 守卫 / 逐跳重定向复验 / 15s 超时 / ≤2MB 截断 / charset 解码 / 正文提取 Markdown；不落 HTML Blob）；业务失败（网络 / HTTP 错误 / 超时 / 非 HTML / 重定向被拒 / 跳数超限）：**HTTP 200** + `{ ok: false, url, reason, message, status? }`（`reason` 同剪藏：`http_error\|timeout\|network_error\|non_html_content\|redirect_blocked\|too_many_redirects`），客户端记 correction 不中断回路 | 400 `invalid_request`（`details.reason` ∈ `empty_url\|malformed_url\|url_not_in_source\|loopback_host\|private_address\|cloud_metadata\|protocol_not_allowed\|missing_host`）；403 `forbidden`（Origin 白名单拒绝）；413 `payload_too_large`；500 `internal_error`。**出站只带 URL**（固定 UA/Accept 头，不带 `expected_text` / 本地对象字段 / prompt） | `src/services/clipCaptureClient.ts:fetchPageForAgent` → `src/utils/agentOrchestrator.ts:executeAgentPlan`（`fetch_page` 步骤，仅 `network_read` 档位注入）；`docs/adr/013-controlled-fetch.md` |
| `POST /api/ai/preferences/distill` | JSON `{ feedback_logs: AiDebugLog[], settings? }`；`feedback_logs` 只含用户输入 + `feedback.verdict`/`note` + 作用域/路径 + 产出摘要（≤50 条，服务端再洗一遍形状并**丢弃对象全文**）；只有 `verdict ∈ wrong/unsure` 且 `note` 非空的记录算证据 | `{ provider, provider_id, model_name, source, latency_ms, considered, rejected, preferences: [{ kind, text, evidence_log_ids }] }`（`kind ∈ naming/format/scope/timing/tone/routing`，`text ≤120` 字，`evidence_log_ids` 必为入参 `log_id` 子集；`considered: 0` 表示无可用证据、**未调用模型**） | 400 `invalid_request`（`settings.base_url` 非法）；403 `forbidden`；413 `payload_too_large`；502 `upstream_error`（上游不可达 / 模型返回非 JSON，客户端提示「提炼失败，请稍后」）；504 `upstream_timeout`。**错误响应永不携带 `preferences`**（绝不伪造偏好） | `src/services/aiClient.ts:distillPreferences` → `src/utils/assistantPreferences.ts:distillPreferenceCandidates` → `src/features/settings/PreferenceLearningPanel.tsx`；`docs/adr/014-preference-learning.md` |

| `POST /api/ai/embed` | JSON `{ texts?: string[], text?: string, settings?, model?, dimension? }`；≤64 段、每段 ≤8000 字符 | `{ provider, provider_id, model, dimension, count, source, latency_ms, vectors: number[][] }` | 400 `invalid_request`（空文本 / 超段数 / 超字符 / `settings.base_url` 非 http(s)）；413 `payload_too_large`；502 `upstream_error` / 504 `upstream_timeout`（含 `provider`） | `src/services/aiClient.ts:embedTexts` → `src/services/semanticRetriever.ts`（可选语义召回，见 `docs/adr/003-retrieval.md`） |
| `POST /api/clip/capture` | JSON `{ url: string, save_archive?: boolean }`（`save_archive` 默认 true；详见 `docs/adr/010-clip-capture.md`） | 成功：`{ ok: true, url, final_url, title, site_name, author, published_time, description, content_markdown, content_chars, strategy("semantic"\|"text_density"\|"body_fallback"), content_extracted, html_blob_id, fetched_at }`（`html_blob_id` 为原始 HTML 存档 Blob，`blob:sha256:…` 或 null）；业务失败（HTTP 错误 / 超时 / 网络错误 / 非 HTML / 重定向被拒）：**HTTP 200** + `{ ok: false, url, reason, message, status? }`（`reason` ∈ `http_error\|timeout\|network_error\|non_html_content\|redirect_blocked\|too_many_redirects`）——前端降级为「仅链接 + 警告」，不阻断剪藏创建 | 400 `invalid_request`（空 URL / 非 http(s) 协议 / 回环 / 私网 / 云元数据端点等 SSRF 拦截，`details.reason` 机器可读：`empty_url\|malformed_url\|protocol_not_allowed\|missing_host\|loopback_host\|private_address\|cloud_metadata`）；其余业务失败见左（保持 200）；502 `internal_error`（未预期异常） | `src/services/clipCaptureClient.ts:captureClip` → `src/features/clip/scopeHandler.ts`（新建剪藏自动回填）、`src/App.tsx:enrichCreatedClipsWithCapture`（AI 新建 clip 后补抓）、`src/components/clip/ClipDetailView.tsx`（重新抓取按钮） |

## 3. 静态资源与 SPA 回退

- 非生产：`createViteServer({ server: { middlewareMode: true }, appType: 'spa' })` 挂载 `vite.middlewares`，与 API 同端口开发。
- 生产：`express.static(dist)` + `app.get('*', index.html)`（仅当 `dist` 存在）；`pnpm build` 产出 `dist/` 与 `server.js`，`pnpm start` 启动后者。

## 4. 契约约束

- `text` 与 `settings` 均由客户端传入；`scopeHint` 仅追加到 `triage.text`，原件 `RawEntry` 不受影响（见 `docs/adr/004-ai-orchestration.md`）。
- **`/api/ai/agent` 观察回路（ADR-007 §3.2 / D5）**：服务端无状态，只做 prompt 构建与形状清洗（`sanitizeAgentSteps` / `sanitizeAgentObservations` / `sanitizeAnswer`）；`round` > 3 或 `round` 非整数直接 400（跨轮总步数仍 ≤5）。轮次/步数/超时（3 轮 / 5 步 / 单步工具 20s / 整轮 90s）、重复调用去重、`awaiting_approval` 门禁与 `permission_scope ↔ 工具白名单`（`TOOLS_BY_PERMISSION`，`network`/`exec` 仍不开放；ADR-013 新增 `network_read` 档只放行 `fetch_page`，仅当用户原文含 URL + 明确获取意图且非 task 运行时，与 `local_write` 取并集）全部在客户端 Orchestrator 执行与校验。
- **回答引用契约（ADR-011）**：`/api/ai/triage` 与 `/api/ai/agent` 的 `answer` 改为 `string | { text, citations?: AnswerCitation[] }`（字符串是旧形状完全兼容）。`AnswerCitation = { object_id(≤64字), spec_urn(≤64字), title?(≤80字截断), fields?(≤12项，每项≤64字) }`。服务端只做形状清洗（`sanitizeAnswer`），**不做存在性校验**；客户端按白名单（候选对象 ids ∪ object 作用域当前对象 id ∪ 本轮新建/更新对象 id）过滤 `citations`，越界 id 丢弃并记入 `ProcessingRun.output_corrections` 与调试日志，回答卡只渲染白名单内的引用并可点击跳对象。全链路遵循只读红线（敏感内容 / 「只问我别记下来」→ 只回答、`items`/`steps` 为空、零写入）。详见 `docs/adr/011-qa-citations.md`。
- **受控联网 `fetch_page`（ADR-013）**：唯一联网工具；`url` 必须逐字出现在用户原文（`expected_text`）里，客户端二次校验 + 服务端 `checkFetchPageRequest` 400 `url_not_in_source`；出站只带 `{ url, expected_text }`（`expected_text` 只做本地校验不外发，抓取只带 URL 与固定头），不携带任何本地对象字段 / 文件名 / prompt；复用剪藏 SSRF / 超时 / 大小 / 逐跳重定向守卫；本地数据处理与 task 运行时禁联网。详见 `docs/adr/013-controlled-fetch.md`。
- `POST /api/clip/capture`（剪存档，ADR-010）：抓取在本机服务端执行（SSRF 守卫 / 15s 超时 / 2MB 截断 / 逐跳重定向复验 / charset 解码）；HTML 存档 Blob 与 `/api/repo` 共享同一 `SHIGUANG_DATA_DIR`；业务失败保持 HTTP 200 + `{ ok:false, reason }` 供前端降级，入参非法或 SSRF 拦截才是 400。

- `items[].spec_urn` / `payload` 必须符合 `packages/spec/schemas/*.json`；客户端用 `validateObjectPayload` 校验并做作用域硬过滤。
- **`items[].object_id` / `temp_id` 分工（ADR-006 §2.1.1 / §4）**：服务端只做**形状清洗**（非空字符串、≤64 字，否则丢弃该字段）与透传；**存在性/白名单校验只在客户端**（服务端不存对象）——`object_id` 必须命中本次注入的候选 `ids`（`src/utils/candidateObjects.ts:buildCandidateBlock`）或 object 作用域的当前对象，越界即丢弃该 `object_id`（按新建处理）并记入 `ProcessingRun.output_corrections`，永不对未知 id 写库。
- **prompt 允许清单（ADR-005 定稿 §4.6）**：system instruction 声明 9 个内置 spec（todo / note / media / idea / task / clip / **bill** / **event** / **contact**）；分流硬规则编号 1–17（10 event / 11 contact / 12 口语时段表 / **13 note / 14 idea / 15 media / 16 task / 17 clip**）与逐对象接口矩阵见 `docs/object-api-contract.md`。event 要求必填 `title` + `start_at`（ISO 8601 带时区），支持 `end_at`/`all_day`/`location`/`recurrence`/`reminder_at`/`priority`/`status`（默认 scheduled）；contact 要求必填 `title`，支持 `phone`/`email`/`organization`/`category`/`birthday`(无时区 `YYYY-MM-DD`)/`anniversaries`/`reminder_at`（生日纪念日派生）/`status`（默认 active）。账单输出约束：`amount` ≥0 两位小数、`due_at` 为无时区 `YYYY-MM-DD`、`billing_cycle ∈ one_time/monthly/quarterly/yearly`、`status ∈ unpaid/paid/cancelled`；禁止输出 `paid_at` / `merchant` / `recurrence` 与 `overdue` 状态。**自定义对象不在服务端白名单**——用户自定义配方经作用域输入框走通用 triage：`buildScopeHint` 把确切的 `spec_urn` 注入提示词，客户端 `filterTriageItemsByScope` 硬过滤 + `validateObjectPayload`（自定义 spec 已注册，校验必填 `title`）后写入。
- **AI 接管 E2E 场景清单**（`server/ai/pipeline.test.ts`，真实端点 + fixture 快照，不 mock AI 响应；端点不可达显式 skip）：① 原件落库（fixture 原文全程保留、对象回链 raw_id）② 幂等（同 raw+prompt_version+model 的 idempotency key 稳定）③ targetObjectId 合并（作用域输出并入既有对象、人工标签保留、不新建）④ 锁不覆盖（人工锁字段拒绝 AI 写入 `blocked_by_human_lock`）⑤ 失败原文保留（上游 5xx → 502 `upstream_error`，原件不受影响）⑥ ADR-006 P0-a 口语时段表（「晚上我要跟郭飞聚餐，请提醒我」+ 候选块 → event `start_at` 当地 19:00 / `reminder_at` 18:00）⑦ P0-b 候选对象更新（候选给 bill → 「把这个账单金额改成 168」→ `items[].object_id` = 该 bill 真实 id，且只回传变更字段）⑧ P0-c 无候选（空库）仍能建 event。
- 上游端点由 `server/ai/config.ts` 与 `.env.example` 控制（`AI_CHAT_*`、`AI_EMBEDDING_*`、`AI_ASR_*`），默认 WeMM embedding `http://localhost:7860/v1/embeddings`、Qwen3-ASR `http://localhost:8000/v1`；`BYO_AI_API_KEY` / `BYO_EMBEDDING_API_KEY` 不进入前端包。
## 5. 数据面 `/api/repo/*`（服务端持久化，ADR-008）

> 边界说明：本节描述 HTTP 路由与错误契约（数据面）。**按对象类型的后端能力矩阵**（AI 分流规则编号、确定性命令、Agent 工具语义、提醒/每日结算、关系合法组合、检索权重、生命周期约束与已知缺口）见 [`docs/object-api-contract.md`](object-api-contract.md)；本文件不重复对象级矩阵。

> 代码依据：`server/repo/{store,engine,routes}.ts`、`server/ai/app.ts`（`createApp({ repository? })` 挂载）、`server.ts`（`SHIGUANG_DATA_DIR`、优雅刷盘）、`src/adapters/http-repo.ts`。默认仓储 = `HttpRepository`（`VITE_USE_HTTP_REPO=0` 回退浏览器 IndexedDB）。

- **信任模型（阶段 1，单用户本地部署）**：无登录 / 无 token；依赖 `HOST` 默认 `127.0.0.1` 回环绑定 + 第 1 节全局 Origin 白名单（跨站浏览器请求在路由前 403 `forbidden`）。无 `Origin` 的调用（curl / 本机进程）按设计被信任——加认证前不要 `HOST=0.0.0.0` 暴露到不可信网络。
- **响应约定**：读接口返回裸实体 / 数组；写接口返回 `{ "ok": true }`；单值读取不存在返回 404 `not_found`（客户端映射为 `null`）；错误体同第 1 节 `{ error, code, details? }`；请求日志与 `x-request-id` 同第 1 节。
- **落盘**：`SHIGUANG_DATA_DIR`（默认 `~/.shiguang/data`）下每集合一个 `*.json`，内存 Map 为读写权威，80ms 防抖 + `tmp + rename` 原子写；`SIGINT`/`SIGTERM` 时 flush。`blobs.json` 含 base64 `data_url`。

| 路由 | 请求 | 响应（200） | 说明 |
| --- | --- | --- | --- |
| `GET /api/repo/health` | — | `{ ok, backend: 'json', data_dir, collections: { <name>: <count> } }` | 连通性 / 集合计数（含 `objects`、`search_docs` 等 15 个集合） |
| `GET /api/repo/meta/:key` | — | `{ value: T \| null }` | 对应 `getMeta` |
| `PUT /api/repo/meta/:key` | `{ value }` | `{ ok: true }` | 对应 `setMeta` |
| `GET /api/repo/objects?spec_urn=&include_deleted=1` | — | `ShiguangObject[]`（`updated_at` desc） | `listObjects` |
| `GET /api/repo/objects/:id` | — | `ShiguangObject` / 404 | `getObject` |
| `POST /api/repo/objects` | `ShiguangObject`（需 `object_id`） | `{ ok: true }` | `putObject`（服务端同步维护 search_docs / inverted_index） |
| `DELETE /api/repo/objects/:id` | — | `{ ok: true }` | `hardDeleteObject`（30s 撤销回滚专用，非用户软删） |
| `GET /api/repo/raw-entries` · `POST /api/repo/raw-entries`（需 `raw_id`）· `DELETE /api/repo/raw-entries/:id` | `RawEntry` | 列表 / `{ ok: true }` | `listRawEntries` / `putRawEntry` / `deleteRawEntry` |
| `GET /api/repo/processing-runs?raw_id=` · `POST`（需 `run_id`）· `DELETE /:id` | `ProcessingRun` | 列表 / `{ ok: true }` | `listProcessingRuns` / `putProcessingRun` / `deleteProcessingRun`（维护 `run_contributions`） |
| `GET /api/repo/relations?object_id=` · `POST`（`src_id`/`dst_id`/`kind`）· `DELETE ?src_id=&dst_id=&kind=` | `ObjectRelation` | 列表 / `{ ok: true }` | `listRelations` / `putRelation` / `deleteRelation` |
| `GET /api/repo/blobs` · `GET /api/repo/blobs/:id` · `POST /api/repo/blobs`（需 `blob_id`）· `POST /api/repo/blobs/:id/purge` | `BlobRecord` | 列表 / 实体 / `{ ok: true }` | `listBlobs` / `getBlob` / `putBlob` / `purgeBlob` |
| `GET /api/repo/ops?object_id=` · `POST /api/repo/ops`（需 `op_id`） | `SyncOp` | 列表 / `{ ok: true }` | `listOps` / `appendOp` |
| `GET /api/repo/snapshots?object_id=` · `POST /api/repo/snapshots`（需 `snapshot_id`） | `ObjectSnapshot` | 列表 / `{ ok: true }` | `listSnapshots` / `putSnapshot` |
| `GET /api/repo/activity-logs` · `POST /api/repo/activity-logs`（需 `log_id`） | `ActivityLog` | 列表 / `{ ok: true }` | `listActivityLogs` / `putActivityLog` |
| `GET /api/repo/ai-debug-logs` · `POST`（需 `log_id`）· `DELETE /:id` · `DELETE /api/repo/ai-debug-logs` · `POST /:id/feedback` `{ verdict?, note? }` | `AiDebugLog` / patch | 列表 / `{ ok: true }` / 更新后日志 | `listAiDebugLogs` / `putAiDebugLog` / `deleteAiDebugLog` / `clearAiDebugLogs` / `updateAiDebugLogFeedback`（ADR-009；导出包 `ai_debug_logs` 可选） |
| `GET /api/repo/custom-specs` · `POST /api/repo/custom-specs`（需 `spec_urn`）· `DELETE /api/repo/custom-specs/:urn` | `SpecDefinition` | 列表 / `{ ok: true }` | `listCustomSpecs` / `putCustomSpec` / `removeCustomSpec` |
| `GET /api/repo/embeddings` · `GET /api/repo/embeddings/:object_id` · `POST /api/repo/embeddings`（需 `object_id` + `vector[]`） | `ObjectEmbedding` | 列表 / 实体 / `{ ok: true }` | `listEmbeddings` / `getEmbedding` / `putEmbedding` |
| `GET /api/repo/search-docs/:object_id` · `POST /api/repo/search-docs`（需 `object_id`）· `DELETE /api/repo/search-docs/:object_id` | `SearchDoc` | 实体 / `{ ok: true }` | `getDoc` / `upsertDoc` / `removeDoc` |
| `POST /api/repo/search-docs/rebuild` | `{ objects: ShiguangObject[] }` | `{ count }` | `rebuildAll`（重建 docs + 倒排 + doc_tokens，保留 history） |
| `GET /api/repo/query?term=&spec_urn=&include_history=1` | — | `SearchResult[]` | `query`（bigram 倒排 AND + 字段权重 + CJK 短语加分） |
| `GET /api/repo/export?device_id=` | — | `ExportBundle` | `exportBundle` |
| `POST /api/repo/import` | `{ bundle: ExportBundle }` | `{ objects, rawEntries, ops }` | `importBundle`（`@shiguang/core` 校验，非法包 400 `invalid_request` 且零写入） |
| `POST /api/repo/reset` | — | `{ ok: true }` | 清空所有集合（客户端随后重新播种演示数据） |

- 校验：写接口只做形状校验（主键字段必填，缺失 → 400 `invalid_request`）；业务校验（`validateObjectPayload` / `validateCustomSpecRow` / `validateImportBundle`）留在客户端与服务端 `importBundle`。
- 完整方案、迁移策略与 Phase 2/3（多用户 / 离线同步）见 `docs/adr/008-server-side-persistence.md`。

- **AI 调试日志的导出形状（ADR-009）**：调试日志是纯本地数据，不新增 HTTP 路由；离开设备的两条通道均为客户端本地文件 —— ① 设置页「AI 调试日志」专用导出 `{ format: 'shiguang-ai-debug-log-v1', exported_at, schema: { store, fields, verdicts, limits }, logs: AiDebugLog[] }`（含字段说明，供开发排查）；② 全量备份包 `ExportBundle` 可选带 `ai_debug_logs?: AiDebugLog[]`（向后兼容：旧包缺失 / 空数组合法；导入校验宽松，仅要求「必须是数组」，行缺 `log_id` 时跳过该行）。

- **每日结算（ADR-012）的持久化影响**：同样**不新增 HTTP 路由 / 不新增集合**。一次 sweep 只走已有写入路径：① `POST /api/repo/ops` 追加 `actor_kind: 'system'`、`reason: 'daily_sweep'` 的 ops（与人工编辑同一 `applySyncOp` 通道）；② `POST /api/repo/objects` 落盘对象；③ `POST /api/repo/activity-logs` 写 `kind: 'system'` 的审计行（`ActivityLog.kind` 从 `'search'` 扩为 `'search' | 'system'`，旧记录完全兼容；时间线渲染为系统行，不入倒排索引）；④ `PUT /api/repo/meta/:key` 写三个既有 meta：`daily_sweep_enabled`（boolean）、`daily_sweep_last_at`（ISO string）、`daily_sweep_last_summary`（`DailySweepSummary`）。服务端不主动调度：是否扫描由浏览器决定（ADR-012 §1.5）。

