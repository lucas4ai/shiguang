# 质量规范与测试策略（前端）

> 代码依据：`package.json`（`pnpm check` = typecheck + test + build）、仓库同目录 `*.test.ts` 布局、`AGENTS.md`「工程约束」、`docs/design/ui-r8-acceptance.md` §4。

---

## 1. 提交前必过闸门

```bash
pnpm check     # tsc --noEmit && pnpm test && vite build —— 必须全绿
```

- `pnpm typecheck`：`tsc --noEmit`，0 error。
- `pnpm test`：`tsx --test --test-concurrency=1 "src/**/*.test.ts" "packages/**/*.test.ts" "server/**/*.test.ts"`（Node 内置 `node:test` + `node:assert/strict`）。
- `pnpm build`：`vite build` + `esbuild server.ts --bundle --platform=node --format=esm --packages=external --outfile=server.js`。

## 2. 测试布局与写法

- **测试与源文件同目录**、同名：`src/utils/format.ts` ↔ `src/utils/format.test.ts`；`src/components/shared/ObjectTable.tsx` ↔ `ObjectTable.test.ts`；`src/features/GlobalCalendarView.tsx` ↔ `GlobalCalendarView.legend.test.ts`。
- 只测纯函数 / 纯逻辑 / 导出的辅助函数与状态机；**无 jsdom、无 @testing-library**，不要把 React 渲染塞进单测。逻辑不可测就先拆纯函数。
- 用 `import { test } from 'node:test'; import assert from 'node:assert/strict';`；中文测试名描述行为与来源（如 `'buildLegendRanges ...'`）。
- 新增任何纯函数（筛选谓词、范围聚合、解析器、状态机、格式化）**必须**配单测。
- 现有基线规模参考：R7 验收时 `1083 tests / 1067 pass / 0 fail / 16 skipped`（skipped 为真实端点 AI 测试，端点不可达自动 skip）。
- AI 相关测试（`server/ai/*.test.ts`）**禁 mock**：走真实端点，不可达时自动 skip（见 backend quality-guidelines）。

## 3. 静态与设计自查（改 UI 必做）

- 按 `web-design-guidelines` 口径复核改动文件：`aria-label`、`aria-hidden`、`focus-visible:ring-*`、无 `outline-none` 无替代、仅 `transition-colors`、`prefers-reduced-motion`、截断单元格有 `title`、hover-only 信息补 focus/click。
- 字体/字号不新增档位；深浅色各核对；`typography.test.ts` 必须仍通过。
- 布局铁律核对：`h-screen overflow-hidden`、滚动列每段 `min-h-0`、composer `shrink-0`、内容区唯一滚动。
- 改共享组件时对照 `docs/design/ui-r8-acceptance.md` 的坐标/交互不变量（9 对象页 header/toolbar/content 对齐）。

## 4. 工程硬约束

- **零新依赖**：只用 React 19、Tailwind CSS 4、现有 `lucide-react` 与 `@shiguang/core`。
- 不提交 `dist/`、`server.js`、`.deploy-data` 等构建/本地产物；工作区脏文件保持完整，不随手动 `git stash`。
- 共享层（`src/components/shared/`、`src/design/`）与 `src/App.tsx` 导航骨架不允许被对象 worker 随意改写（见 `docs/object-ui-contract.md` §6）。
- `@ 引用`链路（`src/utils/mentionSegments.ts` + `CaptureComposer` 镜像层）与 `parseObjectReferences` / `writeReferenceRelations` 不动，提交文本保持 `@标题 前缀`。

## 5. 验证记录（验收口径）

- 功能/UI 改动附真实截图（`docs/design/ui-rN-shots/`）+ 关键指标（如 `metrics.json` 的 `font: true`、无横滚 1310/1312）。
- 报告里写清：`pnpm check` 结果（测试数/通过/失败/skip）、新增单测、实机交互验证、线上/部署情况（如适用）。
- 已知环境坑：CI 存在 UTC 时区敏感测试历史问题（见 `docs/design/ui-r1-acceptance.md`「部署状态」），新测试避免依赖本地时区。

## 6. 反模式

- ❌ 为 UI 组件引入 jsdom/testing-library/vitest 等新依赖。
- ❌ 把断言写进组件文件或用 `TODO`/空测试凑数。
- ❌ 跳过 `pnpm check` 直接 push。
- ❌ 在 `src/` 里 `import` 服务端模块（`server/` 代码只走 HTTP 契约）。
