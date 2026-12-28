# 拾光后端规范（`server/` + `server.ts`）

> 路径约定：本目录 `.trellis/spec/core/backend/` 是**仓库服务端（仓库根 `server.ts`、`server/ai`、`server/repo`、`server/clip`、`server/doc`）**的规范入口。
> 契约源文档：`docs/api-contract.md`（§1 错误格式、§2 路由清单、§5 `/api/repo/*`）、`docs/adr/008-server-side-persistence.md`（持久化）、`docs/object-api-contract.md`（对象能力矩阵）、`docs/adr/004`（AI 编排）、`docs/adr/019`（视觉双通道）。
> 前端规范见 `.trellis/spec/core/frontend/`；共享 schema / 纯函数内核见 `.trellis/spec/spec/schema/`。

---

## 指南索引

| 文档 | 内容 | 状态 |
| --- | --- | --- |
| [directory-structure.md](./directory-structure.md) | `server/` 目录分层、Express 装配、单端口与打包 | 已填实 |
| [api-shapes.md](./api-shapes.md) | 路由约定、响应形状、错误码、认证/Origin/限流、`/api/ai/*` 与 `/api/repo/*` | 已填实 |
| [error-handling.md](./error-handling.md) | `ApiErrorCode`、HTTP 200 业务失败约定、SSRF/流式错误、优雅降级 | 已填实 |
| [database-guidelines.md](./database-guidelines.md) | 数据落盘 `PersistentStore`、`ServerRepository` 派生索引、HLC/merge_ops、BlobStore、自愈 | 已填实 |
| [logging-guidelines.md](./logging-guidelines.md) | 结构化请求日志 `request_id`、AI 调试日志、启动/漂移日志、禁止泄露密钥 | 已填实 |
| [quality-guidelines.md](./quality-guidelines.md) | 测试策略（真实端点禁 mock）、相对导入 `@shiguang/core`、`pnpm check`、E2E 场景 | 已填实 |

---

## 开发前检查清单（Pre-Development Checklist）

1. 读 `docs/api-contract.md` 对应章节 + 相关 ADR（数据面改 ADR-008，AI 改 ADR-004/006/007/011/013/016/019，剪藏 ADR-010，文档解析 ADR-016，Blob ADR-017）。
2. 改仓储方法：`packages/core/src/repository.ts` 接口 + `IndexedDBRepository` + `ServerRepository` + `HttpRepository` + `server/repo/routes.ts` + `docs/api-contract.md` §5 同步（AGENTS.md 硬约束）。
3. 服务端引用 `@shiguang/core` **必须相对路径** `../../packages/core/src/index`（`esbuild --packages=external` 会漏打包裸包名）。
4. 新错误沿用 `{ error(中文), code(ApiErrorCode), details?, provider? }`，不要发明新错误码。
5. 改 AI 提示词/出口分发时同步 `server/ai/prompt.ts` 与 `docs/object-api-contract.md` 的分流规则编号。
6. 改动后 `pnpm check` 全绿；`server/ai/*.test.ts` 不得 mock。

## 质量检查清单（Quality Check）

- 所有 `/api/*` 错误形状统一、含 `code`；请求日志 `method path status duration_ms request_id` + 响应头 `x-request-id`。
- 密钥/URL 不外泄：`GET /api/ai/providers`、`GET /api/health`、`GET /api/repo/health` 不含 API key / `data_dir` 细节（token 关闭时）/ S3 URL。
- 服务端只做**形状清洗**；存在性/白名单校验在客户端（服务端无业务状态）。
- 业务失败（剪藏抓取、fetch-page、文档解析）保持 HTTP 200 + `{ ok:false, reason }`；入参非法/SSRF/超限才是 4xx。
- 写入走 `ServerRepository` 单条方法（派生索引 / `run_contributions` 一致）；批量走 `/api/repo/batch` 且整批 `flush()` 一次。
- 未引入新依赖（零新依赖，S3 为手写 SigV4）。
