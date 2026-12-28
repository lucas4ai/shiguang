# 后端目录结构与装配

> 代码依据：`server.ts`、`server/ai/app.ts`、`server/repo/*`、`server/clip/*`、`server/doc/*`、`Dockerfile`、`package.json`（`build`/`start`）。

---

## 1. 目录职责

```
server.ts                    入口：dotenv、createApp()、listen（默认 HOST=127.0.0.1 · PORT=3000）、
                             SHIGUANG_DATA_DIR 装配、后台派生状态自愈、SIGINT/SIGTERM 优雅刷盘
server/ai/                   AI 代理层（无状态）
  app.ts                     Express 装配：中间件（request_id、Origin 白名单、认证、限流、JSON 上限）、
                             路由挂载（/api/ai/*、/api/repo/*、/api/clip/*、/api/doc/*）、静态资源/SPA 回退、统一错误处理
  auth.ts                    F-07 最小认证：SHIGUANG_AUTH_TOKEN（Bearer / X-Shiguang-Token，timingSafeEqual）、匿名白名单
  config.ts                  环境变量解析：AI_CHAT_* / AI_VISION_* / AI_EMBEDDING_* / AI_ASR_* / GEMINI_*（只读回退）
  registry.ts                引擎注册与 fallback 顺序；describeAIEngines()（不含密钥）
  chat/                      chat 适配器：openai-compatible.ts（/v1/chat/completions）、openai-responses.ts（/v1/responses，视觉）、gemini.ts
  embedding/                 embedding 适配器：openai-compatible.ts（/v1/embeddings）、google.ts
  transcription/             ASR 适配器：openai-compatible.ts（/v1/audio/transcriptions）、multipart.ts（流式 SSE）
  triage.ts / prompt.ts      分流：TRIAGE_SYSTEM_INSTRUCTION、extractJsonObject、parseTriageAnswer、形状清洗
  agent.ts                   Agent 规划器：steps/observations/corrections 清洗（sanitizeAgentSteps 等，总步数 ≤5、round 1..3）
  fetch-page.ts / net.ts     受控联网 fetch_page（ADR-013，复用剪藏 SSRF 守卫）
  preferences.ts             偏好提炼（ADR-014，/api/ai/preferences/distill）
  time-normalize.ts          口语时段表 & 时区归一（ADR-006 P0-a）
  types.ts                   AIProviderError 等共享类型
server/repo/                 持久化数据面（ADR-008）
  store.ts                   PersistentStore：集合内存 Map + JSON 落盘 + WAL + 原子写 + 防抖 + 损坏隔离
  engine.ts                  ServerRepository（ShiguangRepository 的服务端实现；维护 search_docs / inverted_index / doc_tokens / run_contributions；派生自愈；BlobStore）
  routes.ts                  /api/repo/* 路由（单条 CRUD、batch、blobs/raw、search-docs/rebuild、query、reminders/due|ack、export/import/reset）
  blob-store*                local（blobs.json 行内 base64）/ s3（手写 SigV4，ADR-017）实现
server/clip/                 剪藏抓取（ADR-010）：capture.ts、extract.ts、html-dom.ts、url-guard.ts（SSRF）、routes.ts
server/doc/                  文档解析与预览（ADR-016）：parse.ts（MarkItDown / soffice CLI 按需）、routes.ts
```

## 2. Express 装配顺序（改动中间件必须保持的次序）

`server/ai/app.ts` 的单请求管线（顺序即契约）：

1. `request_id` 生成 + 响应头 `x-request-id` + 请求结束结构化日志。
2. Origin 白名单（ADR-005 定稿 §3.1）：带 `Origin` 的请求必须来自本机/同 Host/`APP_URL`，否则 403 `forbidden`（在静态资源之前拒绝）。
3. 认证（F-07）：配置 `SHIGUANG_AUTH_TOKEN` 或非回环 `HOST` 时校验 Bearer / `X-Shiguang-Token`；匿名仅 `GET /api/health`、`GET /api/repo/health`，`/api/doc/preview/:blob_id` 与 `/api/repo/blobs/:id/raw` 额外接受 `?token=`。
4. 限流（F-07）：`/api/ai/triage|agent|embed|transcribe[/stream]` 滑动窗口（默认 10 次/分钟，`AI_RATE_LIMIT_PER_MIN`），未认证 401 不消耗额度（认证在限流之前）。
5. 请求体大小限制（JSON 元数据 2MB、triage 10MB、batch 5MB、raw 附件 25MB、音频 multipart 25MB）→ 413 `payload_too_large`。
6. 业务路由 → 静态资源 / SPA 回退（生产 `express.static(dist)` + `app.get('*', index.html)`；非生产 Vite middlewareMode 同端口）。
7. 统一错误处理中间件 → `{ error, code, details?, provider? }`。

## 3. 构建与部署

- `pnpm build` = `vite build`（前端） + `esbuild server.ts --bundle --platform=node --format=esm --packages=external --outfile=server.js`（后端单文件）。
- `pnpm start` = `node server.js`；dev = `tsx server.ts`（Vite middleware 同端口 3000）。
- `Dockerfile` 单镜像部署，CI `deploy-image` → GHCR → VPS `docker pull` + `scripts/deploy-vps.sh`。
- **`packages-core` 不能在服务端写裸包名 import**（esbuild `--packages=external` 不会打包 workspace 包），统一写 `../../packages/core/src/index`。

## 4. 反模式

- ❌ 在 `server/ai/app.ts` 之外新建第二个 Express app 或监听端口（单端口同源是架构契约）。
- ❌ 把业务校验/白名单写进服务端（服务端无状态，只做形状清洗）。
- ❌ 在 `server/` 里 `import` 前端 `src/` 代码（依赖方向：`src` → `packages/core`；`server` → `packages/core`）。
- ❌ 在路由处理器里直接读写 `PersistentStore`（一律经 `ServerRepository` 以保持派生索引一致）。
