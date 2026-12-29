# 拾光 Shiguang

本地优先（Local-First）的多模态个人中枢：原始输入 → AI 理解分流 → 结构化对象（待办 / 笔记 / 视觉 / 灵感 / 任务 / 剪藏 / 账单 + 用户自定义配方）→ 倒排检索与操作留痕。

**数据归属（阶段 1，ADR-008）**：默认由本机服务端落盘到 `SHIGUANG_DATA_DIR`（默认 `~/.shiguang/data`），浏览器走 `/api/repo/*` HTTP 仓储 —— 网页访问同一个服务即共享同一份数据（换浏览器 / 无痕 / 同网段设备都能看到，重启数据仍在）。浏览器 IndexedDB 保留为一次性迁移来源与逃生阀（`VITE_USE_HTTP_REPO=0`）。服务端只做 AI 代理时密钥不出后端。多用户 / 离线同步留后续（ADR-008 §7）。

## 快速开始

```bash
pnpm install          # Node >= 22, pnpm >= 12
pnpm dev              # 开发：tsx server.ts（Vite middleware 同端口）
pnpm build            # 产出 dist/ + server.js
pnpm start            # 生产：node server.js（express.static(dist)）
pnpm typecheck        # tsc --noEmit
pnpm test             # node:test（含真实 AI 端点 E2E，端点不可达自动 skip）
pnpm check            # typecheck + test + build 全绿门禁
```

## 端口拓扑

| 端口 | 服务 | 说明 |
| --- | --- | --- |
| `3000` | 应用 + AI 代理 + 数据面（`server.ts` → `server/ai/app.ts` + `server/repo/*`） | 唯一对外入口；默认绑定 `127.0.0.1`（`HOST` 可覆盖），跨站浏览器请求被 Origin 白名单 403 拒绝 |
| `7860` | WeMM-Embedding-Omni（OpenAI 兼容 `/v1/embeddings`） | 本地向量服务（如 dev-one-4090 SSH 隧道）；服务端代理转发，浏览器不直连 |
| `8000` | Qwen3-ASR（OpenAI 兼容 `/v1/audio/transcriptions`） | 本地语音转写服务；`max_model_len=32768` 约支持 30 分钟单条音频 |

AI 路由由 `.env` 决定（`AI_CHAT_*` / `AI_EMBEDDING_*` / `AI_ASR_*` / 可选 `AI_VISION_*`），未配置时回退 Gemini（`GEMINI_API_KEY` 只读）。多模型轮询用 `AI_CHAT_CANDIDATES`（分号分隔 `base_url|model|api_key[|label]`，或 JSON 数组）或 `AI_CHAT_MODELS`（共享 base/key），按序轮转 + 429/5xx/超时冷却自动切换，旧模型自动作为兜底，详见 [ADR-021](docs/adr/021-chat-model-pool.md)。完整变量见 [.env.example](.env.example)。

**图片输入（ADR-019）**：主 chat 网关的 `/v1/chat/completions` 只收 text，配了 `AI_VISION_*`（`AI_VISION_API_STYLE=responses` + 支持图片的模型如 `glm-5.x`）时图片走 `POST /v1/responses`；不配也不报错——图片记入 `unreadable` 后照常做文本 triage，原件仍然保存。

## 主要 `.env` 变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | 绑定地址；默认仅本机回环（ADR-005 定稿 §3.1），`0.0.0.0` 显式暴露（注意：阶段 1 无认证，`/api/repo` 与 AI 代理同权限） |
| `PORT` | `3000` | 服务端口 |
| `SHIGUANG_DATA_DIR` | `~/.shiguang/data` | 服务端数据目录（每集合一个 `*.json`，ADR-008）；启动时创建并加载，`SIGINT`/`SIGTERM` 刷盘 |
| `VITE_USE_HTTP_REPO` | 未设（=HTTP 仓储） | `0` / `false` / `indexeddb` → 回退浏览器 IndexedDB 仓储（逃生阀，ADR-008 §5） |
| `APP_URL` | `http://localhost:3000` | 部署来源；同时用于 Origin 白名单 |
| `AI_CHAT_*` | — | Chat 引擎（OpenAI 兼容网关或 Gemini），`AI_CHAT_API_KEY` 只在服务端；`AI_CHAT_CANDIDATES` / `AI_CHAT_MODELS` / `AI_CHAT_COOLDOWN_MS` 配置多模型轮询（ADR-021） |
| `AI_EMBEDDING_*` | `localhost:7860` | 向量引擎与维度（`AI_EMBEDDING_DIMENSION_PARAM` 兼容 vLLM/OpenAI） |
| `AI_ASR_*` | `localhost:8000` | 语音转写引擎 |
| `AI_VISION_*` | 未设（= 关闭） | 可选视觉引擎（ADR-019）：`AI_VISION_PROVIDER` / `AI_VISION_BASE_URL` / `AI_VISION_API_KEY` / `AI_VISION_MODEL` / `AI_VISION_API_STYLE`(`chat`\|`responses`) / `AI_VISION_TIMEOUT_MS`。关闭时图片走优雅降级（`unreadable`，不报错） |
| `GEMINI_API_KEY` | — | 只读回退；切换引擎请改 `AI_*`，勿动 Google 变量 |
| `BYO_AI_API_KEY` | — | 客户端自定义网关指向其它端点时的服务端密钥 |

## 数据持久化（服务端落盘，ADR-008）

- **一份服务 = 一份数据**：`pnpm dev` / `pnpm build && pnpm start` 后，任何浏览器、标签页、无痕窗口或同网段设备访问 `http://<本机IP>:3000` 都读写同一份数据；文件落在 `SHIGUANG_DATA_DIR`（默认 `~/.shiguang/data`，重启服务数据仍在）。
- **数据面 API**：`/api/repo/*`（`objects` / `raw-entries` / `processing-runs` / `relations` / `blobs` / `ops` / `snapshots` / `activity-logs` / `custom-specs` / `embeddings` / `search-docs` / `query` / `export` / `import` / `reset` / `meta` / `health`），完整清单见 [docs/api-contract.md](docs/api-contract.md) §5；`curl http://localhost:3000/api/repo/health` 可看 `data_dir` 与各集合计数。
- **迁移**：首次连接空服务端时，若当前浏览器 IndexedDB 里已有数据 → 自动一次性上传到服务端（幂等；本地 IndexedDB 保留不删）；本地没有数据则写入演示数据集。设置页「重置演示数据」= 清空服务端并重新播种。
- **检索**：倒排索引（`search_docs` / `inverted_index`）由服务端用与 IndexedDB 版相同的 `@shiguang/core` 纯函数维护，`query` 结果在各端一致。
- **多标签实时同步**：阶段 1 无推送，其他标签刷新即最新；多用户 / 认证 / 离线同步见 [docs/adr/008-server-side-persistence.md](docs/adr/008-server-side-persistence.md) §7。

## 数据库（浏览器 IndexedDB `shiguang_local_hub`）v4 → v5

> 阶段 1 起 IndexedDB 不再是默认主存储（见上节 / ADR-008），仅在 `VITE_USE_HTTP_REPO=0` 或作为首次迁移来源时使用；以下 v5 结构保持不变。

- **v5 新增 `custom_specs` store**：用户自定义对象配方（ADR-005 §4），主键 `spec_urn`；注册前逐行过 `validateCustomSpecRow` 闸门（URN 形状 / 非内置 / merge_rules 覆盖 / ≤32 字段 / 标题 ≤40 字），不合格行隔离不注册。
- **升级**：IndexedDB `version` 由 4 → 5，`onupgradeneeded` 只增 store，既有数据不动；导出包 `ExportBundle.custom_specs?` 为可选字段，旧 v1 导出包可正常导入。
- **回滚限制**：v5 数据库**不能**被 v4 代码打开（IndexedDB 版本号只升不降，降级会抛 `VersionError`）。回滚需先在 v5 版本导出全量 JSON（设置页「导出 JSON 全量包」），再用旧版本清库重建导入——custom_specs 之外的 v1 包内容完整无损。

## 契约与决策文档索引

| 文档 | 内容 |
| --- | --- |
| [docs/adr/001-architecture.md](docs/adr/001-architecture.md) | 分层架构决策 |
| [docs/adr/002-data-contract.md](docs/adr/002-data-contract.md) | 信封 / SyncOp / HLC / 合并策略 |
| [docs/adr/003-retrieval.md](docs/adr/003-retrieval.md) | bigram 倒排 + 语义召回 |
| [docs/adr/004-ai-orchestration.md](docs/adr/004-ai-orchestration.md) | AI 分流链路与幂等 |
| [docs/adr/005-object-recipes.md](docs/adr/005-object-recipes.md) | 对象内核 + 固定/自定义对象（§6 实施状态） |
| [docs/adr/008-server-side-persistence.md](docs/adr/008-server-side-persistence.md) | 服务端持久化（落盘 / `/api/repo` / 迁移 / Phase 2–3） |
| [docs/adr/009-ai-debug-log.md](docs/adr/009-ai-debug-log.md) | AI 调试日志（输入 → 处理 → 反馈 → 可导出审计，可关闭） |
| [docs/adr/010-clip-capture.md](docs/adr/010-clip-capture.md) | 剪存档（服务端抓取正文 Markdown + HTML Blob 存档） |
| [docs/adr/012-daily-sweep.md](docs/adr/012-daily-sweep.md) | 每日结算（一天一次的时间派生状态：规则表 / 幂等 / 整批撤销） |
| [docs/adr/019-vision-provider.md](docs/adr/019-vision-provider.md) | 视觉双通道（主 chat 纯文本 + 可选 `/v1/responses` 视觉引擎）与「图片不可读」优雅降级 |
| [docs/schema-core.md](docs/schema-core.md) | 统一核心字段表 + 类型调色板 + 对象×核心字段覆盖表 + 自定义扩展计划 |
| [docs/schema-contract.md](docs/schema-contract.md) | Schema 不变式 + 阶段规则（上线前破坏性重构 / 上线后只增不减） + 自定义 spec 生成约束 |
| [docs/schema-inventory.md](docs/schema-inventory.md) | 九对象字段清单 + custom_specs 注册机制 |
| [docs/api-contract.md](docs/api-contract.md) | HTTP API 契约（错误码 / Origin 白名单 / prompt 允许清单 / E2E 场景） |
| [docs/object-ui-contract.md](docs/object-ui-contract.md) | 共享设计层 + 对象专属目录所有权 + 布局铁律（§4.4） |
| [AGENTS.md](AGENTS.md) | AI agent 入口：项目定位、必读文档、布局铁律、工程约束 |
| [docs/design/trellis-workflow.md](docs/design/trellis-workflow.md) | Trellis 使用手册：spec 索引、任务台账、开工/收尾流程与命令速查 |
| [docs/local-ai-services.md](docs/local-ai-services.md) | 本地 AI 服务（7860/8000）排障 |
| [CHANGELOG.md](CHANGELOG.md) | 用户可见变更 |

## 目录速览

```
packages/core/src/     # @shiguang/core：spec registry、SyncOp/HLC、检索、校验
packages/spec/schemas/ # 7 份内置对象 schema（含 bill.v1）
server/ai/             # AI 代理：triage / embed / transcribe + Origin 白名单
server/repo/           # 服务端持久化：PersistentStore（JSON 落盘）+ ServerRepository + /api/repo 路由
src/adapters/          # repository.ts 仓储选择 · http-repo.ts / indexeddb-repo.ts
src/features/<type>/   # 各对象专属视图 + scopeHandler（bill / custom 为 ADR-005 新增）
src/components/shared/ # 共享设计层（ScopeComposer / ViewSwitcher / ...）
```
