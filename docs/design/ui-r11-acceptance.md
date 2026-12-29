# UI R11 验收记录：灵感知识图谱视图接入

> 目标：恢复此前由 Lucas助理 worker 完成但**从未提交/合并**的灵感知识图谱实现，补齐交互与规范对齐后上线。
> 设计决策见 [idea-graph-view.md](./idea-graph-view.md)（Obsidian Graph View 风格，阶段一零数据改动）。

## 1. 来源与剥离

- 源：主工作树 `E:/Project/OPC/shiguang` 的未提交改动（Lucas助理 worker 产物）。
- 搬入：`src/features/idea/graph/`（6 文件）、`docs/design/idea-graph-view.md`，以及 `src/features/idea/IdeaView.tsx` 中的图谱接入。
- **未搬入**：主工作树 `ObjectTable.tsx` / `ObjectTable.test.ts` 的列排序/主列固定 WIP（属于另一会话 `lucas4ai/fix-object-table-column`，与图谱无关）。

## 2. 补齐与修正

| 项 | 说明 |
| --- | --- |
| 布局 | canvas 改为定高容器（`h-[min(60vh,560px)] min-h-[320px]`），杜绝无界 flex 高度与双滚动条；仍由宿主 pane 唯一滚动，工具条固定在内容区顶部 |
| 力导向 | 改为纯函数 `useMemo` 同步计算（去除 effect/setState 互馈的潜在重渲染循环），新增主题簇内聚力（D5）与边界钳制 |
| 拖拽 | 修复 `onPointerUp` 先清空 `dragRef` 导致拖拽后仍触发 `onClick` 进详情的问题；拖拽坐标为视图本地状态 |
| 强调（D8） | `nodeEmphasis` 真正落到渲染：置顶金色光晕+描边、ready 放大、成熟度尺寸档位；节点描边改用 `var(--sg-surface)` |
| 摘要（D2） | 悬停/选中显示标题、状态、主题、置顶与正文摘要卡片（共享 `STATUS_TONE_CLASS` / `STATUS_SEMANTICS` / `ideaDisplayTitle`），SVG `<title>` 同步 |
| 状态标签与图例 | 复用 `STATUS_SEMANTICS[SPEC_URNS.IDEA]`，新增边语义图例（衍生/引用/合并/相关） |
| 字体 token | 移除 SVG 标签硬编码 `text-[10px]`，统一 `text-meta`（12px）；其余控件沿用 `h-10 sm:h-6` / `rounded-md` / `border-line` / `text-meta` 等既有 token |
| 空态 | 区分「暂无灵感」与「筛选无命中」，均给出明确文案 |

## 3. 验收

- `pnpm check` 全绿：`tsc --noEmit` + 1113 tests（1097 pass / 0 fail / 16 skip 真实 AI 端点） + `vite build` + `esbuild server.js`。
- `ideaGraph.test.ts` / `ideaGraphColor.test.ts` 全通；新增/既有对象页骨架、ViewSwitcher（`表格 / 看板 / 图谱` 三档）未改动，无日历视图新增。
- 本地浏览器回放（浅/深色 × 按主题/按状态、5–6 节点 4–5 边 3 主题簇）：节点着色、置顶光晕、归档折叠/展开、状态筛选空态、悬停高亮与摘要、点击进详情与 Esc 返回、拖拽不误触详情、刷新后视图保持均通过；0 应用控制台错误。

### 截图（`docs/design/ui-r11-shots/`）

| 文件 | 内容 |
| --- | --- |
| `idea-graph-light-theme.png` | 浅色 · 按主题着色 · 默认折叠归档 |
| `idea-graph-light-status.png` | 浅色 · 按状态着色（火花/孵化中/可立项） |
| `idea-graph-dark-status.png` | 深色 · 按状态着色 |
| `idea-graph-light-hover.png` | 浅色 · 悬停高亮相邻 + 摘要卡片 |
| `idea-graph-production.png` | **线上生产环境**（`https://shiguang.liferecords.top` 灵感页 · 图谱视图，真实数据 1 节点 0 边） |

## 4. 部署与线上复核

- 提交 `0087243` 推送 `origin/main` → CI `check`（1m7s）与 `deploy-image`（3m1s）均成功。
- VPS（115.159.34.20）以 `0087243` 源码 tar 构建镜像 `shiguang:r11-0087243`，
  `./deploy-vps.sh --image shiguang:r11-0087243 --tag latest --env-file /opt/shiguang/.env` 部署成功
  （日志 `/opt/shiguang/deploy-r11.log`，回滚基线镜像 `shiguang:r10-d2401a6`）。
- 线上复核：`curl -sI https://shiguang.liferecords.top/` → HTTP 200 + `Alt-Svc: clear`；
  `/api/repo/health` → 200（derived_consistent=true）；线上 bundle `assets/index-CsauoZJn.js`
  含 `data-idea-graph-view`；生产浏览器打开「灵感」页，ViewSwitcher 左侧出现
  `表格 / 看板 / 图谱` 三档，切到「图谱」真实渲染 1 节点 0 边（生产数据仅 1 条灵感，
  未造测试数据），截图见上表；0 应用控制台错误。
