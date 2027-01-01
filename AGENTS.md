# AGENTS.md — 拾光 Shiguang 工作约定

本文件是给在本仓库工作的 AI agent 的最小入口。动手前请先读完本文件，再读它指向的契约文档。

## 项目定位

拾光是一个 **本地优先（Local-First）的个人多模态中枢**：

- 原始输入（文字 / 图片 / 音频 / 视频 / 链接 / 文件）→ AI 理解分流 → 结构化对象
  （待办 / 笔记 / 视觉 / 灵感 / 任务 / 剪藏 / 账单 + 用户自定义配方）。
- 数据存储（阶段 1，ADR-008）：默认由本机**服务端落盘**到 `SHIGUANG_DATA_DIR`（默认 `~/.shiguang/data`），
  浏览器走 `/api/repo/*` HTTP 仓储（`src/adapters/http-repo.ts`）——访问同一服务即共享同一份数据。
  浏览器 IndexedDB（`shiguang_local_hub`）保留为一次性迁移来源 + 逃生阀（`VITE_USE_HTTP_REPO=0`）。
  多用户 / 认证 / 离线同步留后续（ADR-008 §7）。服务端 AI 密钥不出后端。
- 技术栈：React 19 + TypeScript + Vite + Tailwind CSS 4 + Express，单端口 `3000`（dev 与 prod 同源）。
- 架构分层：`packages/core`（纯函数内核）→ `src/adapters`（仓储）→ `src/features` + `src/components`（UI）→ `src/App.tsx`（导航骨架）；
  服务端 `server/ai`（AI 代理）+ `server/repo`（持久化：`PersistentStore` → `ServerRepository` → `/api/repo` 路由）。

## 必读文档清单（改代码前先读契约）

| 文档 | 什么时候必须读 |
| --- | --- |
| [docs/adr/](docs/adr/) | 任何架构 / 数据 / 检索 / AI / 对象内核改动 |
| [docs/schema-core.md](docs/schema-core.md) | 统一核心字段 / 类型调色板 / 对象×核心字段覆盖表 / 自定义字段扩展 |
| [docs/schema-contract.md](docs/schema-contract.md) | 改对象字段、合并规则、自定义 spec 生成（阶段规则：上线前允许破坏性重构） |
| [docs/schema-inventory.md](docs/schema-inventory.md) | 改七对象字段清单 / `custom_specs` 注册机制 |
| [docs/api-contract.md](docs/api-contract.md) | 改 HTTP API、错误码、Origin 白名单、E2E 场景；`/api/repo/*` 数据面见 §5 |
| [docs/adr/008-server-side-persistence.md](docs/adr/008-server-side-persistence.md) | 改仓储 / 持久化 / `SHIGUANG_DATA_DIR` / `/api/repo` / 仓储选择与迁移 |
| [docs/design/design.md](docs/design/design.md) | **改任何 UI / 字号 / 间距 / 圆角 / 颜色 / 主题 / Markdown 渲染 —— design.md v3.0（Item 164 收尾；v3.0 新增 §21–§32 全章）是唯一权威：Linear 调色板（§8）、严格 6 档字阶 11/12/14/16/18/20 + 行高唯一映射（§21–§22）、全场景字阶登记（§21.3）、右侧栏统一与字段拖拽（§23）、DataView 六视图 / 默认视图 / 字段完整性 / Notion 交互 / 拖拽 / 对齐（§24）、日历（§25）、记录页 4 块与对象内内联输入移除（§26）、左侧栏（§27）、移动端（§28）、可访问性（§29）、token 总表（§30）、R31 验收矩阵（§31）、v2.1→v3.0 差异表（§32）；表格紧凑档 34·36·12·6；全文 `[S]`/`[L]`/`[M]` 标注来源（§0 来源与优先级）** |
| [docs/object-ui-contract.md](docs/object-ui-contract.md) | **改任何 UI / 布局 / 共享组件（§4.4 布局铁律是权威；字号 / 颜色数值一律回到 design.md）** |
| [docs/design/architecture-v3.md](docs/design/architecture-v3.md) | 改 DataView 基座 / 共享组件边界 / 阶段 8 收尾与旧实现清理（§2 共享组件、§4 数据流、§5 阶段表） |
| [docs/design/owner-requirements-review.md](docs/design/owner-requirements-review.md) | 需求逐条验收对照 / R31 关闭矩阵 / 阶段 8 收尾清单（Item 138 基线，Item 164 收口） |

> **验收命令（v3.0 冻结口径）**：`pnpm check`（`tsc --noEmit` + 全名单测 + `vite build`）；`pnpm build` 后
> `node scripts/acceptance/run-all.mjs --strict`（DataView/排版五脚本：`verify-v3-viewset / fields / group / align / typography`，
> 独立端口 + 隔离 `SHIGUANG_DATA_DIR`）；移动端 `node scripts/verify-item162-cdp.mjs`；记录页/左栏/总览 `node scripts/verify-item142-cdp.mjs`；
> 阶段 8 收尾 `node scripts/verify-item164-cdp.mjs`。临时目录 `TEMP=E:\ora-temp`（不写 C 盘、不碰 3000 预览与 `~/.shiguang/data`）。
>
> `docs/design/typography.md` 与 `docs/design/detail-panel.md` 已被 design.md v2.1/v3.0 取代，仅保留历史沿革与工程契约补充。
> v3.0 硬约束：**严格 6 档字阶 11/12/14/16/18/20**（正文基准 14px）+ 行高唯一映射（§21.1.1）；**Linear 调色板**（§8，旧棕金 accent 退出、on-primary 白字、ink-tertiary 仅装饰）；表面层级不跳档（canvas → surface-1..4）、hairline 三级 1px、焦点环 2px accent 50%；强调色只用于品牌字标 / 主 CTA / 焦点环 / 链接；**右侧栏统一**（§10.8/§23 `DetailPanel`）；**DataView 单一表格实现**（§24 `src/components/dataview/DataViewTable.tsx`，默认视图集 / 字段完整性 / Notion 交互 / 六视图）；**移动端 §28**（设置页 / FAB / Sheet / chips）。Linear 的 80px display / 负字距 / `#010102` 营销画布 / lavender 主色**不进应用内**（见 design.md §16 附录）。

## 布局铁律（§4.4，改 UI 必看）

**页面骨架固定，只有内容区滚动**：

- 视口外壳 `h-screen overflow-hidden`；沿内容列的每一段 flex 子项都要 `min-h-0`
  （否则 `min-height: auto` 会被高内容顶出视口 → 双滚动条 / 底部被剪）。
- **关键信息区（页头 / 返回栏 / 标题栏 / 操作栏）固定**，除整页滚动型视图外不得随内容滚走。
  详情页（ObjectWorkspace）的「返回X」栏 + 标题固定，只有正文 / 字段表单区域滚动。
- **底部 composer（type / object 作用域）永远是 flex 列的 `shrink-0` 成员**：不用 sticky、
  不用 `pb-28` 补白；数据区滚动时它几何不动，且完整落在视口底部（底边 ≤ 视口高度 − 内边距）。
- **首页 `capture`**：一页呈现不滚动，`ScopeComposer` 是输入列的**最后成员且 `shrink-0`**（空态列在视口内垂直居中、有事实时列从顶部排布；水平 `max-w-2xl`）。
- **对象类型页 / 详情页**：页头 + 数据区内部滚动 + composer 固定底部。
- **`objects` / `search` / `history` / `settings`**：`main` 级整页滚动（不锁 h-screen）；
  只有 `search` 保留 search 作用域 composer。
- 不要加回已删除的 `.sg-main-grid`（旧 `min-height: calc(100vh - 56px)`）与 `--sg-composer-space`。

完整表格与不变量见 [docs/object-ui-contract.md](docs/object-ui-contract.md) §4.4。

## 工程约束

- **`pnpm check` 必须全绿**（`tsc --noEmit` + 全部单测 + `vite build`）。提交前自己先跑。
- **零新依赖（唯一例外：表格库）**：只用 React 19、Tailwind CSS 4、现有 `lucide-react` 与 `@shiguang/core`。
  例外（Owner 2026-12-29 授权、ADR-022 / R12）：表格能力允许且仅允许 `@tanstack/react-table`（v8 exact，headless / MIT，见
  `src/components/dataview/DataViewTable.tsx`；旧 `ObjectTable.tsx` 已由 Item 164 删除）；仍禁止引入组件库、状态库、测试框架或自带强样式的重型 DataGrid。
- **AI 测试禁 mock**：`server/ai/*.test.ts` 走真实端点，端点不可达时自动 skip，不要写 mock。
- 共享层与 `src/App.tsx` 导航骨架不允许被对象 worker 随意改写（见 object-ui-contract §6）。
- `@ 引用`：输入框内呈现为可移除 chip（`src/utils/mentionSegments.ts` + `CaptureComposer` 镜像层），
  提交文本保持 `@标题 前缀` 不变，`parseObjectReferences` / `writeReferenceRelations` 链路不动。
- 不提交 git（除非用户明确要求）；工作区脏文件保持完整。
- **持久化（ADR-008）**：`ShiguangRepository` 接口（`packages/core/src/repository.ts`）有三个实现
  （`IndexedDBRepository` / `ServerRepository` / `HttpRepository`）——新增或改变 repository 方法时
  三处 + `server/repo/routes.ts` 路由 + `docs/api-contract.md` §5 必须同步；检索派生状态
  （`search_docs` / `inverted_index` / `doc_tokens` / `run_contributions`）由服务端用 `@shiguang/core`
  纯函数维护，语义必须与 `server/repo/engine.test.ts` 的对齐断言一致。服务端代码引用 `@shiguang/core`
  必须用相对路径（`../../packages/core/src/index`），不能写裸包名（`--packages=external` 会漏打包）。

<!-- TRELLIS:START -->
# Trellis Instructions

These instructions are for AI assistants working in this project.

This project is managed by Trellis. The working knowledge you need lives under `.trellis/`:

- `.trellis/workflow.md` — development phases, when to create tasks, skill routing
- `.trellis/spec/` — package- and layer-scoped coding guidelines (read before writing code in a given layer)
- `.trellis/workspace/` — per-developer journals and session traces
- `.trellis/tasks/` — active and archived tasks (PRDs, research, jsonl context)

If a Trellis command is available on your platform (e.g. `/trellis:finish-work`, `/trellis:continue`), prefer it over manual steps. Not every platform exposes every command.

If you're using Codex or another agent-capable tool, additional project-scoped helpers may live in:
- `.agents/skills/` — reusable Trellis skills
- `.codex/agents/` — optional custom subagents

Managed by Trellis. Edits outside this block are preserved; edits inside may be overwritten by a future `trellis update`.

<!-- TRELLIS:END -->
