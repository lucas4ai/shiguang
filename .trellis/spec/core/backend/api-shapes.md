# API 形状与路由约定

> 权威源文档：`docs/api-contract.md`（§1 错误格式、§2 路由清单、§5 数据面）与 `docs/object-api-contract.md`（对象能力矩阵）。本文件只提炼写代码时必须遵守的形状，细节以源文档为准。

---

## 1. 统一响应形状

| 场景 | 形状 |
| --- | --- |
| 读接口（`/api/repo/*`） | 裸实体 / 数组（如 `ShiguangObject[]`），单值不存在 404 `not_found`（客户端映射 `null`） |
| 写接口（`/api/repo/*`） | `{ "ok": true }`；`merge_ops` 返回 `{ ok: true, object }` |
| AI 接口（`/api/ai/*`） | `{ provider, provider_id, model_name, prompt_version, source, latency_ms, ...业务字段 }`；`answer` 为 `string | { text, citations? }` |
| 错误 | `{ error: "<中文说明>", code: "<ApiErrorCode>", details?, provider? }`（向后兼容 `data.error`） |
| SSE | HTTP 200 后以 `data: {"error":"...","code":"..."}` 下发错误；结尾 `data: [DONE]` |
| 健康 | `GET /api/health` 仅运维/自检，**前端零调用**；前端走 `GET /api/ai/providers` + `GET /api/repo/health` |

- 每个响应带 `x-request-id`；`POST /api/repo/reset` 必须带 `{ confirm: "RESET" }`。
- `GET /api/health`（匿名）只返回 `{ ok: true }` 及 `hasBuiltinAI` 等布尔；`GET /api/repo/health`（匿名）裁剪 `data_dir` / `blob_store` 敏感字段。
- `GET /api/ai/providers` 描述 `chat` / `embedding` / `asr` / `vision` 的 `default_provider`、`active_provider`、`fallback_order`、`providers[]` —— **绝不含密钥**。

## 2. 错误码（`ApiErrorCode`）

`invalid_request`(400) · `payload_too_large`(413) · `version_conflict`(409，`details.current` + `details.current_version_hlc`) · `upstream_timeout`(504) · `upstream_error`(502) · `forbidden`(403 Origin) · `unauthorized`(401) · `rate_limited`(429，`details: { retry_after, limit, window_ms }` + `Retry-After` 头) · `not_found`(404) · `internal_error`(502 未预期异常)

- 超限响应 `details.limit_bytes` 给出上限；triage 超限 `details.hint=/api/repo/blobs/raw`。
- 只更新既有 `ApiErrorCode`，不发明新码；错误文案中文。

## 3. 路由分组

### `/api/ai/*`（无状态代理，[docs/api-contract.md](../../../../docs/api-contract.md) §2）
- `GET /api/ai/providers`
- `POST /api/ai/triage`：JSON `{ text?, modality?, attachments?, settings?, tz_offset_minutes?, time_zone? }` → `{ items: [{ spec_urn, tags, payload, object_id?, temp_id?, confidence_note? }], answer?, unreadable?, vision? }`；`attachments[].extracted_text` 仅形状清洗（字符串/trim/≤100,000 字符）后注入【文档正文】块，禁联网。
- `POST /api/ai/agent`：`{ text, scope?, candidates?, schema_digest?, rules_hint?, settings?, tz_offset_minutes?, time_zone?, allowed_spec_urns?, target_object_id?, observations?, round? }` → `{ steps: [{ tool, args }], done?, answer?, observations?, corrections? }`；`steps` 经 `sanitizeAgentSteps`（工具白名单 + 参数形状 + 总步数 ≤5），`round ∈ 1..3`。
- `POST /api/ai/embed`（≤64 段、每段 ≤8000 字符）、`POST /api/ai/transcribe` + `/transcribe/stream`（multipart，≤25MB）。
- `POST /api/ai/fetch-page`：`{ url, expected_text }`；`expected_text` 只做本地「URL 逐字出现在原文」校验、绝不出站；业务失败 HTTP 200 `{ ok:false, reason }`；400 `details.reason ∈ empty_url|malformed_url|url_not_in_source|loopback_host|private_address|cloud_metadata|protocol_not_allowed|missing_host`。
- `POST /api/ai/preferences/distill`：`{ feedback_logs, settings? }` → `{ considered, rejected, preferences }`；**错误响应永不携带 `preferences`**（绝不伪造偏好）；`considered: 0` 表示未调用模型。

### `/api/repo/*`（数据面，ADR-008；详见 `docs/api-contract.md` §5 路由表）
- 对象：`GET/POST/PUT/DELETE /api/repo/objects[/:id]`；`POST`/`PUT` 支持 `If-Match: <version_hlc>` / body `expected_version_hlc`（409 `version_conflict`）与 `mode: 'merge_ops'` + `ops: SyncOp[]`（`op_id` 幂等、`version_hlc` 单调）。
- 附件：`POST /api/repo/blobs/raw`（原始字节流 ≤25MB，`blob_id = blob:sha256:<hex>` 服务端计算）与 `GET /api/repo/blobs/:id/raw`（原始字节，`X-Blob-Source: local|blob_store`）；`POST /api/repo/blobs` 仅元数据，内联 `data_url` 解码 ≤512KB（超限 413），大附件走 raw。
- 批量：`POST /api/repo/batch`（`ops` ≤500，JSON ≤5MB；`putObject` 可带 `expected_version_hlc`，冲突按 per-op `code: 'version_conflict'` 返回；部分成功仍 200；整批结束 `store.flush()` 一次）。
- 检索：`GET /api/repo/query?term=&spec_urn=&include_history=1`（F-06 后台重建期间返回 `[]` + `X-Repo-Rebuilding: 1`）；`POST /api/repo/search-docs/rebuild`（空体 = 用服务端 objects 全量重建）。
- 提醒（ADR-015，零新集合）：`GET /api/repo/reminders/due?now=<ISO>`（只读、纯函数 `collectDueReminders`）；`POST /api/repo/reminders/ack`（幂等写 meta `reminder_seen_v1` + `kind:'system'` ActivityLog，**永不写对象字段**）。
- 备份：`GET /api/repo/export` / `POST /api/repo/import` / `POST /api/repo/reset`（`{ confirm: "RESET" }`）。
- 其余集合（raw-entries / processing-runs / relations / ops / snapshots / activity-logs / ai-debug-logs / custom-specs / embeddings / search-docs / meta）单条 CRUD 与主键必填校验见 §5 表。

### `/api/clip/*`、`/api/doc/*`
- `POST /api/clip/capture`：成功 `{ ok:true, ..., html_blob_id, strategy }`；业务失败 **HTTP 200** `{ ok:false, reason, message, status? }`（`reason` 同剪藏）；SSRF/入参非法 400 `details.reason`。
- `POST /api/doc/parse`（`{ blob_id }`，100,000 字符截断，结果缓存 meta `doc_parse_cache_v1`）、`GET /api/doc/preview/:blob_id`（PDF inline 优先 / 安全转义 HTML / Office→PDF 可选默认关闭）。

## 4. AI 引擎端点约定（勿写错）

| 环境 | chat 端点 | 说明 |
| --- | --- | --- |
| 本地开发 | 福昕网关 `https://llm-api.fuxinsoft.cn/v1`（`AI_CHAT_BASE_URL`，模型 `glm-5.x-fx`） | `.env.example` 默认；`AI_VISION_*` 走同网关 `/v1/responses`（`AI_VISION_API_STYLE=responses`，`glm-5.x`） |
| 线上生产（VPS Docker） | **智谱官方**（bigmodel，`glm-4.5` / `glm-4.5v`） | 见 `docs/qa/release-test-report-v1.md` |
| 本地 embedding / ASR | `http://localhost:7860/v1`（WeMM Embedding Omni，dimension 1024）/ `http://localhost:8000/v1`（Qwen3-ASR-1.7B） | 经 `dev-one-4090-tunnel` SSH 转发；回环免 key（`docs/local-ai-services.md`） |
| Google 回退 | `GEMINI_*` **只读**（AI Studio 部署注入），切引擎只改 `AI_*` 变量 | `.env.example` 顶部 RULE |

- 服务端独占密钥，浏览器不直连上游；`BYO_AI_API_KEY` / `BYO_EMBEDDING_API_KEY` 仅在客户端指向非服务端配置网关时附加，不进前端包。

## 5. 校验边界

- 写接口仅**形状校验**（主键字段必填，缺失 400 `invalid_request`）；`validateObjectPayload` / `validateCustomSpecRow` / `validateImportBundle` 在客户端与 `importBundle`。
- `items[].object_id` / `temp_id` 只形状清洗（非空字符串 ≤64 字），存在性/白名单校验在客户端。
- 服务端不存业务状态、不猜测客户端意图；新增能力优先在既有路由/字段上扩展并保持向后兼容（上线前允许破坏性重构，但需同步契约文档与测试）。

## 6. 反模式

- ❌ 新增 `/api/health` 的前端调用（硬口径：前端零调用）。
- ❌ 在响应里回传 API key / 上游 URL / `data_dir`（匿名接口）/ S3 URL。
- ❌ 业务失败返回 5xx（剪藏/fetch-page/doc parse 业务失败是 HTTP 200 `{ ok:false, reason }`）。
- ❌ 新增错误形状（只用 `{ error, code, details?, provider? }`）。
