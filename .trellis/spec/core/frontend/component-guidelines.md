# 组件规范

> 代码依据：`src/components/shared/*.tsx`、`docs/design/ui-r8-acceptance.md`、`docs/design/ui-r1-acceptance.md`、`docs/object-ui-contract.md` §4.4。

---

## 1. 文件与导出约定

- 组件用**具名导出** `export function Xxx(...)`（如 `ObjectTable`、`GlobalCalendarView`、`ObjectPageShell`），不用 `export default`。
- 文件头部用简短中文注释写明职责与设计来源（如 `ObjectTable.tsx` 顶部说明 tag chip 语义色）。
- Props 用同文件内的 `interface XxxProps { ... }` 显式声明；可选回调用 `?:`，禁止 `any`。
- 共享组件从 `src/components/shared/index.ts` 导出；对象专属组件留在各自目录。

## 2. 共享组件矩阵（改 UI 先复用这些）

| 组件 | 职责 | 关键契约 |
| --- | --- | --- |
| `ObjectPageShell` | 全对象页统一两行骨架 | Row1：对象专属 icon + 计数（`<header aria-label={label}>`，不渲染对象名大标题）；Row2：左视图切换 / 右筛选排序搜索 + 新建；Row3：内容。9 个对象页 header/toolbar/content 坐标一致 |
| `ObjectTable` | 全站统一表格 | R12 起由 `@tanstack/react-table@8.21.3`（headless，唯一允许的表格依赖，ADR-022）驱动列/行模型：表头三态排序（`sortValue`/`cellTitle` 兜底 + `aria-sort`）、列可见性/顺序/列宽（百分比权重恒和 100，拖拽 + 键盘 ←/→）、opt-in 行选择（`selectable`，全选/半选/单行）、`isExpanded/renderExpanded` 子任务展开；`table-fixed` 不横滚；列配置 popover（`ObjectCheckbox` 勾选/上下重排/恢复默认，持久化 `shiguang_columns_<name>` 兼容 `{order, hidden, widths?}`）；`cellTitle` 提供 hover 全文；`secondary` 次要列默认隐藏；标签用 6 色相稳定散列 `tagChipClass`（FNV-1a） |
| `ObjectCheckbox` | 统一 checkbox | 可见 12px 方框 + 20/16px 热区；自绘 `role="checkbox"`；Todo 表格/看板/子任务树/列配置全部复用 |
| `useObjectFilters`（hook） | 真实筛选 + 持久化 | `shiguang_filters_<urn>`；纯函数 `matchesObjectFilters` / `objectFieldValue` 可单测；生效徽标 + 清除筛选 |
| `GlobalCalendarView` | 全 app 日历视图 | 日程时长铺开（月整天条/周时间轴）、待办按截止落格、账单扣款徽标、提醒打点；图例 icon-only，hover/focus/click 打开面板，范围与格子同源（纯函数 `buildLegendRanges`，月 42 格 / 周 7 天）；视觉来自 `specCalendarVisual` |
| `ScopeComposer` / `ScopeSelector` / `ScopeTargetSelector` | 作用域输入框 | 首页 `capture` 最后成员且 `shrink-0`；对象/类型页底部固定；`@引用` 以 chip 呈现（`src/utils/mentionSegments.ts` + 镜像层），提交文本保持 `@标题 前缀` 不变 |
| `DetailScaffold` | 详情页「返回X」栏 + 固定标题 + 可滚正文 | 只有正文/字段区滚动 |
| `StatusBadge` / `MetaChip` / `EmptyState` / `Toast` / `ViewSwitcher` / `FilterSelect` / `SortSelect` | 通用反馈与控件 | 语义色来自 `src/design/statusSemantics.ts` 与 `designTokens.ts` |

## 3. 组件结构范式

```tsx
// src/components/shared/ObjectTable.tsx（节选）
export function tagChipClass(tag: string): string {
  return TAG_CHIP_PALETTE[tagHash(tag) % TAG_CHIP_PALETTE.length];
}
```
- 纯计算（散列、格式化、范围聚合）抽成**文件内或 `src/utils/` 的具名纯函数**并导出，便于单测；组件本体只做渲染与事件绑定。
- **ObjectTable（R12）约定**：表格状态全部走 `useReactTable`（受控 `sorting / columnVisibility / columnOrder / columnSizing / rowSelection / expanded`）；列配置/列宽/选择/排序纯函数集中在 `src/components/shared/objectTableModel.ts`（由 `ObjectTable.tsx` 重新导出，单测 import 路径不变）；列宽用**百分比权重且可见列恒和 100**（含选择列 3.2%），禁止 px 宽度避免横向滚动；新增表格能力只扩 `ObjectTableColumn`/`ObjectTableProps` 可选字段，不破坏既有调用点。
- 视觉常量（色板、间距、圆角、字号）从 `src/design/designTokens.ts` 读取，不在 JSX 里散落魔法数字。
- 状态语义色统一走 `resolveStatus` / `STATUS_SEMANTICS`，不按对象重定义颜色。

## 4. 交互与无障碍（`web-design-guidelines` 自查项）

- 图标按钮 / 无 label 控件必须有 `aria-label`；装饰 icon 加 `aria-hidden="true"`。
- 交互控件统一 `focus-visible:ring-*`；禁止 `outline-none` 且无替代。
- 只用 `transition-colors`，禁止 `transition: all`；遵循 `prefers-reduced-motion`。
- hover 弹出的信息（如图例面板）必须同时支持 focus + click（触屏/键盘可达），带 `aria-haspopup` / `aria-expanded` / `aria-controls`，Esc 关闭、点击外部关闭、`focus-within` 不丢焦点。
- 表格行点击沿用 `tr tabIndex=0 + Enter + focus-visible` 模式（R12 行视图 `MemoObjectTableRow` 保持同一 DOM 钩子 `data-object-row`；排序/切列只重排 DOM，不重跑行内容）。
- 截断单元格必须给 `title`（`cellTitle(obj)`）全文。
- 可排序表头用 `<button aria-label="按{列}排序">` + `th[aria-sort]`（ascending/descending/none）+ 排序指示 icon；列宽手柄 `role="separator" aria-orientation="vertical" aria-label="调整{列}列宽"`，拖拽 + 键盘 ←/→；选择列 `ObjectCheckbox` 半选用 `indeterminate`（`aria-checked="mixed"`）。

## 5. 布局铁律（`docs/object-ui-contract.md` §4.4，硬约束）

- 视口外壳 `h-screen overflow-hidden`；滚动列每段 flex 子项都带 `min-h-0`。
- 关键信息区（页头 / 返回栏 / 标题栏 / 操作栏）固定；`ObjectWorkspace` 详情页返回栏 + 标题固定，只有正文/字段区滚动。
- 底部 composer 永远是 flex 列 `shrink-0` 成员：不用 `sticky`、不用 `pb-28` 补白。
- 首页 `capture` 一页不滚动，空态垂直居中、有事实从顶部排布，水平 `max-w-4xl`（R12 从 672px 放宽到 896px，用宽度换高度；推荐单行、双列网格标题不截断）。
- `objects` / `search` / `history` / `settings` 为 `main` 级整页滚动（仅 `search` 保留 search 作用域 composer）。

## 6. 反模式

- ❌ 在对象页自建表格或 `<table>` 而不复用 `ObjectTable`（先查 `docs/design/object-page-audit.md` §4 是否属已登记例外）。
- ❌ 为表格再引入第二个依赖（如虚拟化库 / 重型 DataGrid）或绕开 `ObjectTable` 自写排序/列宽状态；表格依赖例外仅 `@tanstack/react-table`（ADR-022）。
- ❌ 页面内再渲染对象名大标题（对象名归侧边栏/移动端顶栏）。
- ❌ 新增 `<input type="checkbox">` 原生复选框（用 `ObjectCheckbox`）。
- ❌ 静态「icon+对象名」图例（已删除，改为 `CalendarLegend` icon-only + 面板）。
- ❌ 在 JSX 写 `text-[13px]` 等硬编码字号（用 6 档语义 token）。
