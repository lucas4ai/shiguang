# 日志规范

> 代码依据：`server/ai/app.ts`（请求日志 + `request_id`）、`server.ts`（启动 / 漂移自愈日志）、`docs/adr/009-ai-debug-log.md`（AI 调试日志，客户端侧）、`docs/api-contract.md` §1。

---

## 1. 请求日志（服务端）

- 每个请求结束记录一行结构化日志：`method path status duration_ms request_id`；响应头 `x-request-id` 回传同一 id。
- 错误日志带同一 `request_id`，便于串联；不要吞掉未预期异常（错误中间件记录后回 502 `internal_error`）。
- 使用 `console.log` / `console.error` 输出 JSON 或键值字段（现有风格见 `server/ai/app.ts`），不引入新日志库（零新依赖）。
- 日志级别语义：`console.error` 仅未预期异常/启动失败；业务失败（HTTP 200 `{ ok:false }`）记 info/warn 级别即可，不制造噪音。

## 2. 启动与后台任务日志

- 启动打印：数据目录 / 仓储模式 / `blob_store: local|s3 (endpoint, bucket, prefix)`（**无密钥**）/ 非回环缺 token 时打印原因并 `exit 1`。
- 派生状态自愈：输出 `drift_detected` / `rebuilt` 与耗时；无漂移不写盘。
- 可配置日志字段（详见既有实现）：`SHIGUANG_DATA_DIR`、`HOST`、`PORT`、`SHIGUANG_BLOB_STORE`、AI 引擎 `active_provider`（不含 key）。

## 3. AI 调试日志（ADR-009）

- AI 调试日志是**纯本地用户数据**（客户端采集 → `/api/repo/ai-debug-logs` 持久化，add/feedback/clear 路由见 api-contract §5），不新增专门日志上报通道。
- 离开设备的两条通道都是本地文件导出：① 设置页专用导出 `{ format: 'shiguang-ai-debug-log-v1', exported_at, schema, logs }`；② 备份包 `ExportBundle.ai_debug_logs?`（可选、向后兼容）。
- 反馈接口 `POST /api/repo/ai-debug-logs/:id/feedback` 只 patch `verdict` / `note`；偏好提炼（ADR-014）只送 `verdict ∈ wrong/unsure` 且有 `note` 的证据，服务端再洗一遍形状并**丢弃对象全文**。
- 开关 `shiguang_ai_debug_logs_enabled`（localStorage）；包含用户输入与原始响应摘要，导出前提醒用户脱敏。

## 4. 隐私与安全红线

- **禁止打印**：AI API key（`AI_*_API_KEY` / `GEMINI_*` / `BYO_*`）、Authorization token 原文、完整用户原文/附件正文到服务端日志、S3 密钥/签名。
- `AiDebugLog` 导出内容属用户可见数据时，仍需避免把 token/密钥写入（鉴权 header 永不进调试日志）。
- 错误体与日志的 `details` 不放敏感路径/密钥；匿名健康接口裁剪 `data_dir` / `blob_store`。

## 5. 反模式

- ❌ 用 `console.log` 打印整个 `req.body` / `req.headers`（可能含 token、用户原文）。
- ❌ 新增日志依赖（winston / pino 等）——零新依赖。
- ❌ 日志里没有 `request_id` 的错误行（无法与请求关联）。
- ❌ 把 AI 调试日志接到第三方遥测/上报。
