# 第八轮 UI：对象切换去闪烁 + Apple HIG 改造

## 状态

- **in-progress** — 由并行 Orca worker（dispatch `ctx_d2d3b26de6cf`，worktree `apple-hig-no-flicker`）实施中。
- **其他 worker 不要重复实施本任务**；本目录仅作登记与上下文入口。

## Goal

在 R7 对象页统一骨架（`ObjectPageShell` + 全对象双视图 + `ObjectTable`）的基础上，完成第八轮 UI 改造：

1. **对象切换去闪烁**：在侧边栏切换对象 / 对象页切换视图时消除不必要的整页重挂载、骨架闪跳、滚动位置重置与过渡抖动，保持关键信息区几何稳定（对象页 header/toolbar/content 坐标一致）。
2. **Apple HIG 改造**：按 Apple Human Interface Guidelines 口径收敛视觉与交互细节——层级清晰、克制的动效与材质、触摸热区与可点区域、浅/深色一致、可访问性（focus-visible、aria、reduced-motion）。

## 约束（不可破）

- 遵循 `docs/object-ui-contract.md` §4.4 布局铁律：视口外壳 `h-screen overflow-hidden`；滚动列每段 flex 子项 `min-h-0`；关键信息区固定、只有内容区滚动；底部 composer 是 `shrink-0` 成员（不用 sticky / `pb-28`）；首页 capture 一页不滚动。
- 遵循 `docs/design/typography.md`：唯一 6 档字号（12/13/14/16/20/24）、自托管 Inter + 系统中文黑体、时间/金额 sans + `tabular-nums`，禁止新增 `text-[Npx]` 或新字号档位。
- 零新依赖（React 19 / Tailwind 4 / 现有 `lucide-react` / `@shiguang/core`）。
- 共享层（`src/components/shared/`、`src/design/`）与 `src/App.tsx` 导航骨架的改动需评估全对象页（9 类对象 + 首页 + 日历 + 移动端）影响，不破坏既有验收不变量。
- 不动 AI / 持久化契约（`docs/api-contract.md`、ADR-008 数据面）与 `@ 引用` 链路。
- `pnpm check` 必须全绿（`tsc --noEmit` + 全量单测 + `vite build`）。

## 参考与验收基线

- **验收记录（前置 R6+R7 基线，本轮的验收口径与截图规范沿用）**：`docs/design/ui-r8-acceptance.md`
  （对象页坐标一致、全对象双视图、`ObjectTable` 筛选/列配置/hover 全文、checkbox 复用、日历 icon-only 图例 + 面板、设计审查项、typography 一致性、`pnpm check` + 线上 200/字体验证）。
- 字体与 Type Scale：`docs/design/typography.md`。
- 布局契约：`docs/object-ui-contract.md` §4.4。
- 其它前置记录：`docs/design/ui-r1-acceptance.md`（R1–R10 逐条验收）、`docs/design/object-page-audit.md`（列表例外与理由）、`docs/design/task-todo-event-positioning.md`。
- 截图目录惯例：`docs/design/ui-r8-shots/`（浅/深 + hover/弹层 + `metrics.json`）。

## Acceptance Criteria

- [ ] 对象切换（侧边栏在 9 类对象 + 日历/搜索/历史/设置 + 首页之间切换）无整页闪烁/骨架闪跳，内容区滚动与关键信息区几何稳定；控制台 0 error。
- [ ] Apple HIG 改造落地：动效克制且遵循 `prefers-reduced-motion`、热区/可点区域达标（移动 `h-11` 与 44px 热区）、焦点可见、浅/深色一致。
- [ ] 不破坏 `docs/design/ui-r8-acceptance.md` 已验收不变量（9 对象页 header/toolbar/content 坐标一致、`ObjectTable` 无横滚、浅/深色截图口径）。
- [ ] Typography 仍为 6 档 token（无新增 `text-[Npx]`），`src/utils/typography.test.ts` 通过。
- [ ] 新增纯函数有同目录 `*.test.ts`；`pnpm check` 全绿。
- [ ] 验收记录与截图补齐（建议新增 `docs/design/ui-r9-acceptance.md` 或按 owner 口径更新），并在提交信息中说明线上/部署状态。

## Notes

- 实施者：并行 worker `ctx_d2d3b26de6cf`（worktree `apple-hig-no-flicker`）。
- 本 PRD 仅登记范围与口径；具体实现方案由实施 worker 在其分支补充 `design.md` / `implement.md` 并更新本目录 `implement.jsonl` / `check.jsonl`。
