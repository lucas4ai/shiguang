# 前端目录结构与分层

> 代码依据：`src/` 实际目录、`AGENTS.md`「架构分层」、`docs/object-ui-contract.md`。

---

## 分层（自底向上）

```
packages/core/src/        纯函数内核（@shiguang/core）：类型、schema 校验、applySyncOp、检索、AI 适配 —— 无 DOM / 无 IO
packages/spec/schemas/    对象 JSON Schema 单一来源（*.v1.json）
src/adapters/             仓储实现：http-repo.ts（默认）/ indexeddb-repo.ts（逃生阀）/ seed-data.ts
src/services/             与后端 HTTP 通信的薄客户端：aiClient.ts、clipCaptureClient.ts、docParseClient.ts、semanticRetriever.ts、authToken.ts
src/utils/                纯函数工具（每个都配同名 *.test.ts）—— 可测逻辑优先落这里
src/design/               设计 token 与视图偏好 hooks：designTokens.ts、statusSemantics.ts、useObjectView.ts、useMobileViewport.ts
src/components/           通用/共享组件（shared/ 下为跨对象复用件）+ 对象专属子组件（calendar/、clip/、idea/、media/、task/、todo/、logo/）
src/features/             页面级视图与业务编排：ObjectWorkspace、各对象 View（TodoView/TaskView/NotesView/...）、GlobalCalendarView、SearchView、HistoryView、SettingsView、CaptureComposer
src/App.tsx               导航骨架 + 全局状态 + AI 分流/Agent 回路/提醒轮询/主题切换的编排中心
src/index.css             Tailwind 4 入口：@font-face、@theme token、浅深色变量、全局基础层
```

## 关键目录约定

### `src/features/<对象>/`（todo / task / idea / bill / event / clip / note / contact / custom / media / home）

- 每个对象目录下放：`XxxView.tsx`（列表/看板/卡片视图）、`scopeHandler.ts`（该对象作用域下的提交处理，配 `scopeHandler.test.ts`）、`xxxUtils.ts`（字段派生，配单测）。
- 详情页统一由 `src/features/ObjectWorkspace.tsx` 承载，对象专属详情在 `src/components/<对象>/`（如 `components/clip/ClipDetailView.tsx`、`components/task/`、`components/todo/`）。
- 对象页骨架必须用 `src/components/shared/ObjectPageShell.tsx`，列表必须用 `ObjectTable`（例外与理由记录在 `docs/design/object-page-audit.md` §4）。

### `src/components/shared/`（跨对象共享层 —— 改动需最高谨慎）

- 表格：`ObjectTable.tsx`（`table-fixed` + 列配置 popover + `cellTitle` hover 全文 + 排序）、`ObjectCheckbox.tsx`、`useObjectFilters.tsx`、`SortSelect.tsx`、`FilterSelect.tsx`、`ListTools.tsx`、`ViewSwitcher.tsx`。
- 骨架与反馈：`ObjectPageShell.tsx`、`ObjectPageHeader.tsx`、`DetailScaffold.tsx`、`EmptyState.tsx`、`StatusBadge.tsx`、`MetaChip.tsx`、`Toast.tsx`、`ResultDock.tsx`、`TrashView.tsx`。
- 输入与作用域：`ScopeComposer.tsx`、`ScopeSelector.tsx`、`ScopeTargetSelector.tsx`、`scopeActions.ts`、`objectCommands.ts`、`ObjectMentionPopover.tsx`。
- `index.ts` 是对外 barrel，新增共享组件要一并导出。

### `src/adapters/`

- 默认仓储是 `HttpRepository`（`/api/repo/*`，同源 HTTP）；`VITE_USE_HTTP_REPO=0` 回退 `IndexedDBRepository`（`shiguang_local_hub`）。
- 新增/修改 `ShiguangRepository` 方法时，**三处实现 + `server/repo/routes.ts` + `docs/api-contract.md` §5 必须同步**（见 AGENTS.md）。
- `repository.ts` 只做选择与类型，不写业务。

## 反模式

- ❌ 在 `src/components/shared/` 里引入对象专属字段（应留在 `src/features/<对象>/` 或 `src/components/<对象>/`）。
- ❌ 在 `src/utils/*.ts` 里 import React 或访问 `window`/`document`（保持纯函数可测；DOM 依赖放 hook/组件）。
- ❌ `src/services/` 里直接拼业务对象或做校验（服务端只做形状清洗，存在性/白名单校验在客户端上层）。
- ❌ 新增页面直接 `import` 旧 `.sg-main-grid` / `--sg-composer-space` 等已删除类名（见 `docs/object-ui-contract.md` §4.4）。
