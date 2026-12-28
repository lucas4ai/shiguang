# 共享 Schema 与纯函数内核规范（`packages/spec` + `packages/core`）

> 路径约定：init 自动按 pnpm workspace 生成的 `.trellis/spec/spec/frontend/` 与本仓库事实不符（`packages/spec` 只有 JSON Schema、无前端），按 `trellis-spec-bootstrap` 规则**重塑为 `.trellis/spec/spec/schema/`**。
> 本目录覆盖两个共享 workspace 包：`@shiguang/spec`（`packages/spec/schemas/*.v1.json`）与 `@shiguang/core`（`packages/core/src/` 纯函数内核）。
> 前端规范 → `.trellis/spec/core/frontend/`；服务端规范 → `.trellis/spec/core/backend/`。
> 契约源文档：`docs/schema-core.md`、`docs/schema-contract.md`、`docs/schema-inventory.md`、`docs/adr/002-data-contract.md`、`docs/adr/003-retrieval.md`。

---

## 指南索引

| 文档 | 内容 | 状态 |
| --- | --- | --- |
| [directory-structure.md](./directory-structure.md) | `packages/spec/schemas` 与 `packages/core/src` 模块地图、依赖方向 | 已填实 |
| [schema-guidelines.md](./schema-guidelines.md) | 对象 schema 约定（spec_urn / envelope / required / 自定义 spec 注册）、类型与校验函数 | 已填实 |
| [quality-guidelines.md](./quality-guidelines.md) | 纯函数与同步合并/检索/提醒的测试与对齐要求、零新依赖、契约同步 | 已填实 |

---

## 开发前检查清单

1. 改对象字段前读 `docs/schema-core.md`（统一核心字段 / 类型调色板 / 对象×字段覆盖表）与 `docs/schema-contract.md`（合并规则 / 自定义 spec 生成）。
2. `packages/core/src/` 保持**纯函数、无 DOM、无 IO、无 Node API**（浏览器与服务端共用）。
3. 每个模块同目录配 `*.test.ts`（`node:test`）；语义同时被 `server/repo/engine.test.ts` 对齐断言与前端单测依赖。
4. 改 `repository.ts` 接口要同步三实现 + 服务端路由 + `docs/api-contract.md` §5。
5. 新增对象类型/配方要同步 `packages/spec/schemas/<name>.v1.json` + `spec-registry.ts` + `docs/schema-inventory.md` + `server/ai/prompt.ts` 允许清单。

## 质量检查清单

- 纯函数可被 `src/` 与 `server/`（相对路径）同时引用；无循环依赖。
- 导出统一在 `packages/core/src/index.ts`（barrel）。
- `pnpm check` 全绿；`server/repo/engine.test.ts` 对齐断言不破。
- 无占位符、无 `any` 逃逸；时间处理显式时区（参考 `time-of-day.ts`）。
