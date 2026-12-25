# 拾光 Shiguang

本地优先（Local-First）的多模态个人中枢：原始输入 → AI 理解分流 → 结构化对象（待办 / 笔记 / 视觉 / 灵感 / 任务 / 剪藏 / 账单 + 用户自定义配方）→ 倒排检索与操作留痕。数据全部存在浏览器 IndexedDB，服务端只做 AI 代理，密钥不出后端。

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
| `3000` | 应用 + AI 代理（`server.ts` → `server/ai/app.ts`） | 唯一对外入口；默认绑定 `127.0.0.1`（`HOST` 可覆盖），跨站浏览器请求被 Origin 白名单 403 拒绝 |
| `7860` | WeMM-Embedding-Omni（OpenAI 兼容 `/v1/embeddings`） | 本地向量服务（如 dev-one-4090 SSH 隧道）；服务端代理转发，浏览器不直连 |
| `8000` | Qwen3-ASR（OpenAI 兼容 `/v1/audio/transcriptions`） | 本地语音转写服务；`max_model_len=32768` 约支持 30 分钟单条音频 |

AI 路由由 `.env` 决定（`AI_CHAT_*` / `AI_EMBEDDING_*` / `AI_ASR_*`），未配置时回退 Gemini（`GEMINI_API_KEY` 只读）。完整变量见 [.env.example](.env.example)。

## 主要 `.env` 变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | 绑定地址；默认仅本机回环（ADR-005 定稿 §3.1），`0.0.0.0` 显式暴露 |
| `PORT` | `3000` | 服务端口 |
| `APP_URL` | `http://localhost:3000` | 部署来源；同时用于 Origin 白名单 |
| `AI_CHAT_*` | — | Chat 引擎（OpenAI 兼容网关或 Gemini），`AI_CHAT_API_KEY` 只在服务端 |
| `AI_EMBEDDING_*` | `localhost:7860` | 向量引擎与维度（`AI_EMBEDDING_DIMENSION_PARAM` 兼容 vLLM/OpenAI） |
| `AI_ASR_*` | `localhost:8000` | 语音转写引擎 |
| `GEMINI_API_KEY` | — | 只读回退；切换引擎请改 `AI_*`，勿动 Google 变量 |
| `BYO_AI_API_KEY` | — | 客户端自定义网关指向其它端点时的服务端密钥 |

## 数据库（IndexedDB `shiguang_local_hub`）v4 → v5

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
| [docs/schema-core.md](docs/schema-core.md) | 统一核心字段表 + 类型调色板 + 对象×核心字段覆盖表 + 自定义扩展计划 |
| [docs/schema-contract.md](docs/schema-contract.md) | Schema 不变式 + 阶段规则（上线前破坏性重构 / 上线后只增不减） + 自定义 spec 生成约束 |
| [docs/schema-inventory.md](docs/schema-inventory.md) | 九对象字段清单 + custom_specs 注册机制 |
| [docs/api-contract.md](docs/api-contract.md) | HTTP API 契约（错误码 / Origin 白名单 / prompt 允许清单 / E2E 场景） |
| [docs/object-ui-contract.md](docs/object-ui-contract.md) | 共享设计层 + 对象专属目录所有权 + 布局铁律（§4.4） |
| [AGENTS.md](AGENTS.md) | AI agent 入口：项目定位、必读文档、布局铁律、工程约束 |
| [docs/local-ai-services.md](docs/local-ai-services.md) | 本地 AI 服务（7860/8000）排障 |
| [CHANGELOG.md](CHANGELOG.md) | 用户可见变更 |

## 目录速览

```
packages/core/src/     # @shiguang/core：spec registry、SyncOp/HLC、检索、校验
packages/spec/schemas/ # 7 份内置对象 schema（含 bill.v1）
server/ai/             # AI 代理：triage / embed / transcribe + Origin 白名单
src/features/<type>/   # 各对象专属视图 + scopeHandler（bill / custom 为 ADR-005 新增）
src/components/shared/ # 共享设计层（ScopeComposer / ViewSwitcher / ...）
```
