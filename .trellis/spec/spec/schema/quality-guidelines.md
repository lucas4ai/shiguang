# 质量规范（共享内核 / schema）

> 代码依据：`packages/core/src/*.test.ts`（约 30 个同目录单测）、`server/repo/engine.test.ts`（跨层对齐断言）、`packages/core/src/index.ts`、`AGENTS.md`。

---

## 1. 测试与闸门

- 每个模块同目录配 `*.test.ts`，`node:test` + `node:assert/strict`，随 `pnpm check` 全量运行。
- 纯函数覆盖优先：边界值、空集合、非法输入、幂等、时区显式化；时间断言不依赖本机时区（显式 `tz_offset_minutes` / `time_zone` 或 UTC）。
- **跨层对齐**：`server/repo/engine.test.ts` 断言服务端派生索引/检索/run_contributions 与 `@shiguang/core` 纯函数结果一致；改 `search-index.ts` / `sync-merge.ts` / `due-reminders.ts` 等必须同时跑通该对齐测试。
- 全量闸门：`pnpm check`（`tsc --noEmit` + 全量测试 + `vite build` + esbuild 打包）必须全绿。

## 2. 编码约定

- 纯函数、确定性、无副作用：不访问 `window`/`document`/`fs`/网络/时钟（需要"当前时间"时作为参数传入，参考 `collectDueReminders(objects, now)` / `time-of-day.ts`）。
- 导出统一走 `packages/core/src/index.ts`；跨包引用类型用 `import type`。
- 禁止 `any` 逃逸；外部输入用 `unknown` + 守卫/清洗函数收窄（`validateObjectPayload`、`sanitizeAnswer`、`sanitizeAgentSteps` 模式）。
- 零新依赖：纯 TypeScript 实现（倒排、HLC、SigV4 等均手写）。
- 错误/边界返回明确（`null` / 空数组 / 结构化结果），不抛异常给调用方处理预期失败（除非是编程错误）。
- 中文注释说明设计依据（ADR 编号 / 文档路径），便于后续 worker 追溯。

## 3. 契约同步清单

- 改 `repository.ts` 接口：`IndexedDBRepository` + `ServerRepository` + `HttpRepository` + `server/repo/routes.ts` + `docs/api-contract.md` §5 + 三处测试。
- 改 schema 字段/必填/枚举：`packages/spec/schemas/*.v1.json` + `docs/schema-core.md` / `schema-inventory.md` / `schema-contract.md` + `server/ai/prompt.ts` 允许清单 + `spec-validation.test.ts`。
- 改检索权重/投影：`search-config.ts` / `search-index.ts` + `docs/adr/003-retrieval.md` + `engine.test.ts` 对齐断言。
- 改提醒/结算/引用：对应 ADR（015 / 012 / 011 / 013）+ core 单测 + 服务端对应测试。

## 4. 反模式

- ❌ 在 core 里放 IO / DOM / Node API 或隐式读取系统时钟。
- ❌ 在 `src/` 或 `server/` 复制一份 core 逻辑（双份语义漂移）。
- ❌ 单测 mock 时间/取巧跳过关键边界（时间应作为参数注入后直接测）。
- ❌ 新增依赖（如 lodash / date-fns / json-schema 校验库）——现为手写实现。
