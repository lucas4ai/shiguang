# PRD — 用开源表格组件优化共享 ObjectTable（TanStack Table）

## 背景 / Owner 指令（2026-12-29）

「shiguang 的表格组件可以使用开源的表格组件进行优化一下」

现状：所有对象页（todo / task / note / idea / clip / bill / event / contact / custom，共 9 类 + 自定义配方）共享
`src/components/shared/ObjectTable.tsx`（552 行手写表格）：自己维护列偏好（`shiguang_columns_<name>`）、
主列恒首位归一化、排序/筛选在表格外（`ListTools` + `SortSelect` + `useObjectFilters`）、列宽只有静态百分比、
子任务展开由调用方传 `isExpanded/renderExpanded`。仓库此前为「零新依赖」策略；**Owner 本次明确授权例外：
允许为表格能力引入一个开源表格组件/库**（仅限表格所需依赖，不引组件库/状态库/测试框架）。

## 目标

1. **引入一个开源 headless 表格库**（默认推荐评估 TanStack Table v8 `@tanstack/react-table`，MIT、无样式锁死、
   React 19 兼容），把 ObjectTable 的核心表格状态与行为迁到库上：
   - 排序（表头点击/键盘，三态 asc→desc→none、`aria-sort`、排序指示 icon）；
   - 字段筛选/列可见性（保留既有列配置 popover 与 `shiguang_columns_<name>` localStorage 键兼容，
     `{order, hidden}` 旧数据可读；新增可选 `widths` 字段向后兼容）；
   - 行选择（opt-in `selectable`：全选 / 半选 indeterminate / 逐行选择，复用 `ObjectCheckbox` 视觉与热区）；
   - 展开（子任务层级 `isExpanded`/`renderExpanded` 迁移到库的 expanded 行模型，行为与 DOM 钩子不变）；
   - 分组表（Todo `SectionGroup` + 共享列配置键）与 9 类对象页行为不变；
   - 长文本截断 + `title` 全文、空态占位、键盘可达与 aria 不退化。
2. **体验优化**：
   - 表头交互反馈（排序指示、筛选/列配置弹层定位与关闭沿用 `Popover` 基座，不被裁剪）；
   - 列宽可调（表头边缘拖拽 + 键盘 ←/→ 调整；百分比归一化恒和 100%，**默认/调整后都不出现横向滚动**，
     保持 `table-fixed` + 截断；"恢复默认"重置列顺序/可见性/列宽）；
   - 大数据量性能：>数百行排序/切列/选择无明显卡顿，并给出改前/改后测量数据（渲染行数/耗时）。
3. **不破坏既有不变量**：
   - 9 类对象页 + 分组表 + 待办/任务子任务层级 + `ObjectCheckbox`（可见 12px 方框、20/16px 热区、与正文同号）
   - 列配置持久化键 `shiguang_columns_<name>` 与 `{order, hidden}` 兼容；主列（标题/名称/姓名/custom primary）恒首位；
   - 既有筛选行为（`useObjectFilters`）、`SortSelect`、浅/深色 token、移动端（表格隐藏 + 调用方卡片降级）、
     44px 热区、R9 reduced-motion / 焦点可见 / R10 弹层 portal 不变；
   - 表格默认不横滚（1310px 内容区无横向溢出）。
4. **测试**：新增/更新表格纯函数与行为单测；既有 `uiR7*/uiR8*/uiR9*/uiR10*`（仓库现有 `uiR9.test.ts` /
   `uiR10.test.ts` / `uiR10ComposerSuggestions.test.ts`）与 `typography.test.ts` 继续通过；`pnpm check` 全绿。
5. **文档与验收**：
   - `docs/design/ui-r12-table-open-source.md` + 截图 `docs/design/ui-r12-shots/`（浅/深色、桌面 1440/1280、
     移动 390/375、排序/筛选/列配置/选择/分组/长文本截断/空态 + 改前/改后对照与性能数据）；
   - 选型理由与迁移/回滚记录（ADR-022 或文档章）；更新 `AGENTS.md` 依赖例外说明、
     `.trellis/spec/core/frontend/component-guidelines.md` / `index.md` / `state-management.md` 等；
   - 真实浏览器验证（puppeteer 脚本，落 `docs/qa/scripts/verify-object-table.mjs` + JSON 报告）。

## 范围

- 可改：`src/components/shared/ObjectTable.tsx` 及相邻表格组件/hooks/utils/新纯函数模块、相关测试、
  `package.json` / `pnpm-lock.yaml`、相关 docs 与 `.trellis/` 文档；为演示 opt-in 选择能力对
  `src/features/NotesView.tsx` 做最小接入（选择栏 + 传 `selectable`）。
- 不动：后端、AI 分流、schema、检索、首页 composer（另一 worker #65 home-composer-breathing）、
  灵感图谱/演示数据等其他 worker 范围。

## 验收标准

- [ ] `@tanstack/react-table` 成为唯一新增运行时依赖（exact 版本锁定，MIT），并记录依赖例外范围与理由。
- [ ] ObjectTable 的排序 / 列可见性 / 列顺序 / 列宽 / 行选择 / 行展开状态由 TanStack Table 驱动，既有 props 完全兼容（9 类对象页调用点除 NotesView 选择接入外零改动）。
- [ ] 表头排序：可排序列（有 `sortValue` 或 `cellTitle`）点击/键盘三态排序 + `aria-sort` + 指示 icon；无排序值列保持纯表头。
- [ ] 列配置 popover 行为不变（勾选/上下移/恢复默认/持久化），旧 localStorage 偏好归一化与 `widths` 向后兼容。
- [ ] 列宽拖拽 + 键盘调整：百分比归一化、最小宽度保护、主列恒首位、恢复默认可重置；任何状态无横向溢出、长文本截断保持。
- [ ] 行选择（opt-in）：全选/半选/单行选择正确，`ObjectCheckbox` 复用（含 indeterminate 视觉），选择变化回调 `onSelectionChange`，行减少时自动剪枝。
- [ ] 子任务展开/折叠、Todo 分组表、空态、`data-object-table` / `data-object-row` / `data-subtask-expanded-row` / `data-table-column-config` 钩子保留。
- [ ] `pnpm check` 全绿；新增表格纯函数/组件集成测试；既有 uiR9/uiR10/typography 测试不改语义通过。
- [ ] 真实浏览器（1440/1280/390/375 × 浅/深）验证排序、筛选、列配置、选择、分组、长文本截断、空态、无横向溢出、无 console error，附改前/改后对比与性能数据。
- [ ] 提交并 rebase 后推 `origin/main`，CI 绿；复核 https://shiguang.liferecords.top 200 与线上生效（GHCR 慢时 VPS 本地 build 兜底）。
- [ ] Trellis 任务走完 finish → archive → add_session，经验回写 spec，中文简报交付。
