# R12 数据视图（看板 / 卡片 / 图谱）+ UI Kit + 排版 验收与上线记录

> 设计与选型见 [data-view-components.md](./data-view-components.md)、[ui-kit.md](./ui-kit.md)、
> [typography.md](./typography.md)；实测原始数据 `docs/design/r12-perf.json`；截图 `docs/design/ui-r12-shots/`。

## 1. 本轮改动总览

| 项 | 结果 |
| --- | --- |
| 共享看板 `shared/Board.tsx`（dnd-kit） | 待办 / 任务 / 灵感 / 账单 / 日程 5 个看板全部换用；待办/任务/灵感支持拖拽换列持久化；账单/日程为只读看板（状态/分桶为派生值，无写入口） |
| 待办看板卡片 | `TodoBoardCard`：三行信息（标题 / 元信息 / 常显操作），操作不再藏进 hover；删除 `IdeaCard.tsx` 自写卡片 |
| 共享卡片视图 `shared/CardView.tsx` | 笔记 / 剪藏 / 联系人 / 自定义对象 4 处换用（`fields` 配置式 + `renderCard` 富卡片） |
| 图谱 | 手写 SVG 力导向 → Cytoscape.js（lazy chunk）+ `cose` 在 Web Worker；保留主题簇/状态色/悬停摘要/邻域高亮/置顶光晕/边图例/深浅色；新增缩放（滚轮/双指/按钮/`+/-`）、平移（空白拖动/方向键）、适应视图（fit/`0`）、定位节点、双击居中并打开、分页/筛选同步 |
| 大数量渲染 | 看板列内分批（`pageSize=60` + 「显示更多」）；卡片正文按条目引用缓存 + `memo` 外壳；表格虚拟化归 Item 66（`@tanstack/react-virtual`） |
| UI Kit | `src/design/uiKit.ts` + `src/components/ui/{Button,Input,Badge,Progress,Tooltip,Dialog,Tabs}`；看板卡片 → `Button`、子任务进度 → `Progress`、图谱工具条 → Radix `Tooltip`、`?` 快捷键总表 → Radix `Dialog`（懒加载） |
| 排版（R12 笔记类基准） | `meta 12/16 · body 13/20 · title 15/22 · strong 16/24 · reading 16/28 · section 17/24 · display 22/30 · hero 28/36`；笔记长文 16px / 1.75 + 727px（`max-w-[72ch]`）阅读列；`text-[Npx]` 硬编码清零 |

## 2. `pnpm check`

- rebase `origin/main`（并入 Item 66 TanStack Table 改动）后：`tsc --noEmit` 通过；
  单测 **1174 / 1158 pass / 0 fail / 16 skip**（真实 AI 端点不可达自动 skip）；`vite build` + `esbuild server.js` 通过。
- 新增单测：`src/components/shared/boardUtils.test.ts`（5）、`src/features/idea/graph/ideaGraphLayout.test.ts`（5）。

## 3. 首屏体积（gzip）

| 构建 | initial JS raw | gzip |
| --- | --- | --- |
| 基线 `1998beb`（R11） | 1,521,158 B | 441,906 B |
| R12 本轮 | 1,566,495 B | **459,381 B（+4.0%）** |

- Cytoscape（441KB raw / 138KB gzip）+ 布局 worker（444KB / 139KB）+ Radix（`vendor-radix`）全部按需加载（`vendor-radix` 分组见 `vite.config.ts`）。

## 4. 性能实测摘要（详见 `r12-perf.json`）

| 场景 | 结果 |
| --- | --- |
| 表格 1008 行挂载 / 搜索过滤 | 875 ms / 184 ms |
| 看板 1008 卡挂载（240 DOM 卡 + 4「显示更多」） | 442 ms |
| 看板拖拽（跨列 35 步） | 84 帧 avg 19.6 ms · p95 33.4 ms · >33ms 4 帧 |
| 看板滚动 / 显示更多 | avg 19.6 ms；240→300 卡 <250 ms |
| 图谱 226 节点 / 438 边布局（worker） | 633–743 ms（主线程播种 <5 ms 先出图） |
| 图谱 26 节点 / 39 边布局（worker） | 14–16 ms |
| 图谱拖拽节点 | 64 帧 avg 26.6 ms · p95 33.6 ms · >33ms 11 帧 |
| 图谱滚轮缩放 / 页面滚动 | zoom 1.00→1.18；页面 scrollTop 0→0（不冲突） |
| 内存（usedJSHeapSize） | 表格 23.2 MB · 看板 37.8 MB · 图谱 45.0 MB |

## 5. 部署与线上复核

- 提交 `558ef33`（`feat(r12): 看板/卡片/图谱写进共享组件与开源基座…`）推送 `origin/main`；
  GitHub Actions `CI`（成功）与 `deploy-image`（成功，GHCR 镜像与 tar artifact 产出）。
- VPS（`tenxuncloud`，115.159.34.20）：上传 `src-r12-board-graph.tar.gz` → 本地构建镜像 `shiguang:r12-558ef33`
  （`/opt/shiguang/build-r12-board.log`）→ `bash scripts/deploy-vps.sh --image shiguang:r12-558ef33 --tag latest --env-file /opt/shiguang/.env`
  （`/opt/shiguang/deploy-r12-board.log` exit=0；Caddy 备份 `/etc/caddy/Caddyfile.bak.20261229123646`）；
  容器 `shiguang` 状态 `Up (healthy)`，运行镜像 `shiguang:r12-558ef33`。
- 线上复核（2026-12-29）：
  - `GET https://shiguang.liferecords.top/` → **200**；`/api/repo/health` → **200**（objects 46 / relations 56，用户数据未触碰）；
  - 线上 entry `assets/index-BcpFV7Rk.js` 含 `data-board-column`、`data-card-subtask-toggle`；
    容器 dist 含 `IdeaGraphView-DQsNkoI6.js`、`ideaGraphLayout.worker-eEu7lh2K.js`、`vendor-radix-EHKXT2r3.js`（按需 chunk 就位）；
  - 生产浏览器实测（已登录会话）：待办 → 看板 4 列正常渲染（`prod-todo-board.png`）；
    灵感 → 图谱 **27 节点 / 39 边 / 5 主题簇**、`layoutEngine=worker`、`layoutMs=5.8`、缩放档位 100%（`prod-idea-graph.png`）；
    控制台 **0 条目**。
  - 注：本次为文档/截图追加的后续提交未重新部署 VPS（线上运行镜像为 `r12-558ef33`，包含全部功能代码）。

## 6. 遗留 / 后续批次

见 [data-view-components.md](./data-view-components.md) §12 与 [ui-kit.md](./ui-kit.md) §3
（表格虚拟化 Item 66、P1 Dialog/Select/Tooltip 分批、移动端 CompactRowList、MediaView 复用 CardView、
图谱小地图/右键菜单/增量布局）。
