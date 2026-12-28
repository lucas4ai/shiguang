# 质量规范与测试策略（后端）

> 代码依据：`package.json`（`pnpm check` / `test`）、`server/**/*.test.ts`、`AGENTS.md`「工程约束」、`docs/api-contract.md` §4 AI 接管 E2E 场景清单。

---

## 1. 提交前闸门

```bash
pnpm check   # tsc --noEmit + 全量 node:test + vite build & esbuild server bundle
```

- 测试与源文件同目录同名（`server/repo/routes.test.ts`、`server/ai/pipeline.test.ts`、`server/clip/capture.test.ts`、`server/doc/parse.test.ts`）。
- 运行器：`tsx --test --test-concurrency=1 "src/**/*.test.ts" "packages/**/*.test.ts" "server/**/*.test.ts"`（`node:test` + `node:assert/strict`）。
- 临时数据目录用 `os.tmpdir()` 隔离（参考 `server/repo/store.test.ts` / `blob-store.integration.test.ts`），测试结束清理；不要写 `~/.shiguang/data`。
- **时区敏感测试坑**：CI 曾出现 UTC 时区敏感测试失败（`docs/design/ui-r1-acceptance.md`）；时间断言显式传 `tz_offset_minutes` / `time_zone` 或固定 UTC，不要依赖本机时区。

## 2. 测试分层

| 层 | 文件 | 关注点 |
| --- | --- | --- |
| 存储落盘 | `server/repo/store.test.ts` | 防抖/WAL/原子写/损坏隔离/flushSync |
| 仓储与检索对齐 | `server/repo/engine.test.ts` | 派生索引与 `@shiguang/core` 纯函数语义一致（硬约束）、F-06 自愈 |
| 数据面路由 | `server/repo/routes.test.ts`、`reminders-routes.test.ts` | HTTP 形状、错误码、batch、blobs/raw、409 冲突、reminders 只读/幂等 |
| Blob 后端 | `server/repo/blob-store.integration.test.ts` | local / s3 双后端读写回退与 purge |
| AI 代理 | `server/ai/app.test.ts`、`auth.test.ts`、`triage.test.ts`、`prompt.test.ts`、`agent.test.ts`、`fetch-page.test.ts`、`preferences.test.ts`、`time-normalize.test.ts`、`vision.test.ts` | 形状清洗、认证/限流/Origin、错误映射、降级 |
| AI E2E | `server/ai/pipeline.test.ts` | 真实端点 + fixture 快照（8 场景见 api-contract §4：原件落库/幂等/targetObjectId 合并/锁不覆盖/失败原文保留/P0-a oral time/P0-b 候选更新/P0-c 空库建 event） |
| 剪藏 / 文档 | `server/clip/*.test.ts`、`server/doc/*.test.ts` | SSRF 守卫、抓取策略、解析器缺失降级、预览安全转义 |

## 3. AI 测试禁 mock（硬约束）

- `server/ai/*.test.ts` 必须走**真实端点**；端点不可达时**自动 skip**（`test.skip` / 条件 skip），不要写 `mock`/`stub` 上游响应。
- 需要确定性断言时用 fixture 快照 + 真实调用返回做形状/语义断言（见 `pipeline.test.ts`）；不伪造 AI 输出。
- 端点来自 `.env`（本地福昕网关 / 线上智谱官方；embedding/ASR 本地回环），测试不硬编码地址。

## 4. 导入与打包约束

- 服务端引用 `@shiguang/core` **必须相对路径**：`import { ... } from '../../packages/core/src/index'`（写裸包名 `@shiguang/core` 会被 `esbuild --packages=external` 漏打包，运行期崩）。
- 零新依赖：只用 Node 内置 + 现有 express/dotenv 等；S3 手写 SigV4；CLI 工具（MarkItDown/soffice）经 `execFile` 参数数组（30s 超时 / stdout ≤2MB / 临时随机目录用完即删 / 剔除代理 env 并 `NO_PROXY=*`）。
- 单端口同源（dev 与 prod 都 3000）；不新增第二个服务/进程（embedding/ASR 是外部本机服务）。

## 5. 契约同步清单（改后端必查）

- 改 repository 方法：`packages/core/src/repository.ts` + `IndexedDBRepository` + `ServerRepository` + `HttpRepository` + `server/repo/routes.ts` + `docs/api-contract.md` §5（六处同步）。
- 改错误码/形状：`docs/api-contract.md` §1 + 对应路由测试。
- 改对象字段/合并规则：`docs/schema-*.md` + `packages/spec/schemas/*.v1.json` + `validateObjectPayload`。
- 改 AI 分流/提示词/出口：`server/ai/prompt.ts` + `docs/object-api-contract.md`（分流规则编号 1–17 与逐对象矩阵）+ `server/ai/pipeline.test.ts`。
- 改检索/派生：`server/repo/engine.test.ts` 对齐断言必须保持通过。

## 6. 反模式

- ❌ 在 `server/` 写 `import ... from '@shiguang/core'`。
- ❌ mock AI 端点或用假响应写 `server/ai/*.test.ts`。
- ❌ 新增依赖或用原生模块（SQLite 等，ADR-008 明确零新依赖、JSON 落盘）。
- ❌ 跳过 `pnpm check` 直接 push；忽略时区依赖测试。
- ❌ 绕过 `ServerRepository` 在路由层写派生状态。
