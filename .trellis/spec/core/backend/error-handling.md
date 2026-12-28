# 错误处理

> 权威源：`docs/api-contract.md` §1；代码依据：`server/ai/app.ts`（统一错误中间件）、`server/ai/auth.ts`、`server/ai/triage.ts`、`server/ai/agent.ts`、`server/ai/fetch-page.ts`、`server/clip/*`、`server/doc/*`、`server/repo/routes.ts`。

---

## 1. 统一错误契约

```json
{ "error": "中文说明", "code": "ApiErrorCode", "details": {}, "provider": "可选" }
```

- HTTP 状态码与 `code` 一一对应（见表于 `api-shapes.md` §2）：400 `invalid_request`、401 `unauthorized`、403 `forbidden`、404 `not_found`、409 `version_conflict`、413 `payload_too_large`、429 `rate_limited`、502 `upstream_error`/`internal_error`、504 `upstream_timeout`。
- `AIProviderError` 保留 `provider` 字段；上游错误统一映射 502/504，不把上游原始响应体透传给前端。
- 流式接口（`/api/ai/transcribe/stream`）在 HTTP 200 后以 SSE 事件 `data: {"error":"...","code":"..."}` 下发错误。

## 2. 两类失败语义（必须区分）

| 类型 | 判定 | 返回 |
| --- | --- | --- |
| 入参非法 / 策略拦截 | 空 URL、非 http(s)、SSRF、无权限、超限、非法形状 | 4xx + `code` + `details.reason`（机器可读） |
| 业务失败（外部世界不可靠） | 抓取 HTTP 错误/超时/网络/非 HTML/重定向被拒、文档解析器缺失/加密/失败 | **HTTP 200** + `{ ok: false, reason, message, status?, warnings? }`，前端降级不阻断 |

- 业务失败 `reason` 集合保持稳定：剪藏/抓取 `http_error|timeout|network_error|non_html_content|redirect_blocked|too_many_redirects`；文档解析 `parser_unavailable|unsupported_format|too_large|encrypted|empty_file|parse_failed|timeout|output_too_large|invalid_blob`；预览 `preview_unavailable`。
- 剪藏抓取失败 → 前端降级为「仅链接 + 警告」，不阻断剪藏创建。

## 3. 优雅降级（不 5xx）

- **视觉通道（ADR-019）**：图片附件走可选视觉引擎（`AI_VISION_*`）；未配置/失败/上游拒收图片时 `/api/ai/triage` **不返回 400/500**：附件记入 `unreadable`、照常文本 triage 返回 200（`vision.degraded=true` + `reason`）；`/api/ai/agent` 记入 `corrections`。
- **文档解析（ADR-016）**：解析器（MarkItDown / soffice）是可选本机 CLI，缺失返回 `{ ok:false, reason:"parser_unavailable" }`，绝不阻断附件提交。
- **Office→PDF 预览**：失败静默降级为安全转义 HTML 阅读版。
- **无人可读的附件**：图片且模型无产出时补一条说明性 `answer`，原件保存路径不变。

## 4. 安全与策略错误

- 认证（F-07）：`node:crypto.timingSafeEqual` 恒定时间比较；缺失/错误统一 401 `{ error, code: "unauthorized" }`；未认证 401 不消耗限流额度。
- Origin 白名单：403 `forbidden`，在静态资源与任何路由之前拒绝。
- 限流：429 `rate_limited` + `Retry-After` 头 + `details: { retry_after, limit, window_ms }`。
- SSRF 守卫（剪藏 `url-guard.ts` 与 `fetch-page` 复用）：回环 / 私网 / 云元数据端点 / 非 http(s) 400 + `details.reason`；重定向逐跳复验。
- 受控联网（ADR-013）：`fetch_page` 的 `url` 必须逐字出现在用户原文（`expected_text`），否则 400 `url_not_in_source`；出站只带 URL 与固定头。
- 偏好提炼（ADR-014）：错误响应**永不携带 `preferences`**（绝不伪造偏好）。
- 并发写（F-05）：409 `version_conflict` + `details.current` + `details.current_version_hlc`；批内 per-op `code: 'version_conflict'` 不中断其他 op。
- 重置接口必须 `{ confirm: "RESET" }`，否则 400 且数据不变。

## 5. 编码约定

- 路由处理器用 `try/catch` 或统一异步错误包装把异常交给错误中间件；不要在处理器里手拼 `res.status(500).json({ error })` 绕过中间件。
- 抛错优先带 `code` + `details.reason`（机器可读），`error` 文案面向人（中文）；`details` 不放敏感信息。
- 合法但无结果的查询返回空集合/`null`（404 仅用于单值读取不存在），不要用 4xx 表示「无数据」。
- 日志在错误分支记录同一 `request_id`（见 `logging-guidelines.md`），但**不打印 API key / 用户原文全文**（调试日志另走 `AiDebugLog`，ADR-009）。

## 6. 反模式

- ❌ 业务失败抛 500（应 HTTP 200 `{ ok:false, reason }`）。
- ❌ 在错误体里透传上游 provider 原始响应（只给 `provider` 名 + 统一中文文案）。
- ❌ 新增错误码/形状而不更新 `docs/api-contract.md` §1 与 `ApiErrorCode`。
- ❌ 未认证请求先扣限流额度（顺序：认证 → 限流）。
- ❌ 用 `catch {}` 吞掉写盘/持久化错误（写盘失败需记录日志并尽量保持一致/自愈）。
