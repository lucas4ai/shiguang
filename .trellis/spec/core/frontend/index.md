# 拾光前端规范（`src/`）

> 路径约定：本目录 `.trellis/spec/core/frontend/` 是**仓库 Web 前端（`src/` + `index.html` + `src/index.css`）**的规范入口。
> 仓库根 `src/` 不单独是一个 pnpm workspace 包（`packages/core` 与 `packages/spec` 才是），Trellis 的 `core` 包 spec 槽位在这里承担全站前端规范。
> 服务端规范见 `.trellis/spec/core/backend/`；共享 schema / 纯函数内核见 `.trellis/spec/spec/schema/`；
> 产品级契约源文档：`docs/object-ui-contract.md`（布局铁律 §4.4）、`docs/design/typography.md`、`docs/schema-core.md`。

---

## 指南索引

| 文档 | 内容 | 状态 |
| --- | --- | --- |
| [directory-structure.md](./directory-structure.md) | `src/` 分层、features/components/adapters 职责边界 | 已填实 |
| [component-guidelines.md](./component-guidelines.md) | 共享组件（ObjectTable / ObjectPageShell / GlobalCalendarView / ScopeComposer 等）、props、组合 | 已填实 |
| [hook-guidelines.md](./hook-guidelines.md) | 自定义 hooks 与纯函数模块的取舍（useObjectFilters / useObjectView / useFocusTrap） | 已填实 |
| [state-management.md](./state-management.md) | 状态分层：App.tsx 状态、仓储调用、localStorage 持久化键、scope 上下文 | 已填实 |
| [styling-and-theme.md](./styling-and-theme.md) | Tailwind 4 `@theme` token、6 档字号、浅深色、交互与无障碍 | 已填实 |
| [quality-guidelines.md](./quality-guidelines.md) | 测试策略（node:test + 同目录 `*.test.ts`）、`pnpm check`、禁忌模式 | 已填实 |
| [type-safety.md](./type-safety.md) | `@shiguang/core` 类型、spec schema 校验、禁止 `any` 逃逸 | 已填实 |

---

## 开发前检查清单（Pre-Development Checklist）

1. 读 `AGENTS.md` + `docs/object-ui-contract.md` §4.4 布局铁律（页面骨架固定，只有内容区滚动）。
2. 改 UI 前确认字体/字号：只允许 6 档 token（12/13/14/16/20/24），禁止 `text-[Npx]`，见 `styling-and-theme.md`。
3. 列表/筛选/列配置改动优先复用 `src/components/shared/ObjectTable.tsx`（R12：TanStack Table v8 驱动，纯函数在 `objectTableModel.ts`）+ `useObjectFilters.tsx`，不要自建表格。
4. 对象页骨架一律走 `ObjectPageShell`（Row1 icon+计数 / Row2 视图切换+筛选排序搜索+新建 / Row3 内容）。
5. 新纯函数尽量放 `src/utils/*.ts` 并同目录配 `*.test.ts`；UI 组件默认不写 jsdom 测试（无 DOM 测试依赖）。
6. 改动后跑 `pnpm check`（`tsc --noEmit` + 全量单测 + `vite build`）必须全绿。

## 质量检查清单（Quality Check）

- 无新增依赖（只用 React 19 / Tailwind 4 / 现有 `lucide-react` / `@shiguang/core`）；**唯一例外**：表格库 `@tanstack/react-table@8.21.3`（exact，headless/MIT，ADR-022），不得再引组件库/状态库/测试框架/重型 DataGrid。
- 无 `text-[Npx]`、无 `transition: all`、无无 `aria-label` 的图标按钮、无未替代的 `outline-none`。
- 交互控件 `focus-visible:ring-*`；装饰 icon `aria-hidden="true"`；遵循 `prefers-reduced-motion`。
- `min-h-0` 沿滚动列每一段 flex 子项都在；底部 composer 是 `shrink-0` 成员（不用 sticky / `pb-28`）。
- 共享层（`src/components/shared/`、`src/design/`、`src/App.tsx` 导航骨架）不随单对象页面需求随意改写。
