# 类型安全

> 代码依据：`packages/core/src/`（类型与校验单一来源）、`packages/spec/schemas/*.v1.json`、`src/components/shared/ObjectTable.tsx`（`import type { ShiguangObject } from '@shiguang/core'`）、`docs/schema-core.md`、`docs/schema-inventory.md`。

---

## 1. 类型来源单一化

- 对象领域类型来自 `@shiguang/core`（`packages/core/src/index.ts`）：`ShiguangObject`、`RawEntry`、`ProcessingRun`、`ObjectRelation`、`BlobRecord`、`ActivityLog`、`AiDebugLog`、`SpecDefinition`、`SyncOp`、`ExportBundle` 等；**不要在 `src/` 里重复定义同名结构**。
- 前端依赖方向：`src/` → `@shiguang/core`（纯函数内核）；`server/` 用相对路径 `../../packages/core/src/index` 引同一类型（不能写裸包名，见 backend quality-guidelines）。
- 对象 payload 字段类型以 `packages/spec/schemas/*.v1.json` + `docs/schema-core.md` 的覆盖表为准（todo / note / media / idea / task / clip / bill / event / contact + 自定义 spec）。

## 2. 校验边界

| 边界 | 校验者 | 说明 |
| --- | --- | --- |
| 服务端 HTTP 入参 | 形状校验 | 主键字段必填，缺失 400 `invalid_request`；**不信任客户端传入的存在性** |
| AI 输出（`/api/ai/triage`、`/api/ai/agent`） | 服务端只形状清洗 + 客户端 `validateObjectPayload` / `applySpecCreationDefaults` | 只校 `required`；`object_id` 必须命中候选/当前对象；citation 按白名单过滤（ADR-006 / ADR-011） |
| 自定义 spec | `validateCustomSpecRow` + `SpecRegistry` | 上线前允许破坏性重构，但改动要同步 `docs/schema-inventory.md` 与 `docs/schema-contract.md` |
| 导入包 | `validateImportBundle`（`@shiguang/core`） | 非法包 400 `invalid_request` 且零写入 |

## 3. 编码约定

- `strict` 编译（`tsconfig.json`）；禁止用 `any` 逃避类型；未知外部输入用 `unknown` + 类型守卫/纯函数收窄（如 `parseTriageAnswer`、`sanitizeAgentSteps` 模式）。
- 组件 props 显式 `interface`；事件回调标 `React.ChangeEvent<HTMLInputElement>` 等具体类型。
- 字面量联合优先：`theme: 'light' | 'dark'`、`scope.kind: 'home' | 'type' | 'object'`、`ApiErrorCode` 枚举；新增状态值同步更新纯函数与测试。
- 导入类型用 `import type { ... }`（如 `import type { ShiguangObject } from '@shiguang/core'`）。
- 派生字段读取用已有纯函数（`resolveStatus`、`objectFieldValue`、`todoUtils`/`taskUtils` 等），不在 JSX 内联 `as` 断言。
- JSON 附件/文档 `extracted_text` 服务端只做字符串 + trim + ≤100,000 字符清洗；客户端按 `attachments[]` 契约构造（ADR-016）。

## 4. 反模式

- ❌ `as any` / `@ts-ignore` 绕过类型（优先修类型或加守卫）。
- ❌ 在 `src/` 重新声明 `ShiguangObject` 的子集接口（会导致与 core 漂移）。
- ❌ 在前端对 AI 输出做 `JSON.parse` 后直接当实体用（必须过 `validateObjectPayload` 与作用域过滤）。
- ❌ 在服务端做存在性校验/白名单（服务端无状态，见 `docs/api-contract.md` §4）。
