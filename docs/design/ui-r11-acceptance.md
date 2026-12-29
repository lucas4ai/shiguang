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
| `idea-graph-cases.png` | **线上生产环境 · 补示例数据后**（9 条灵感 8 条关联，展开归档：9 节点 8 边 4 主题簇，含 owner 原有 1 条孤立节点） |
| `idea-graph-demo-v2.png` | **线上生产环境 · 演示数据 v2**（29 条灵感：28 演示 + owner 1 条孤立节点；默认 27 节点 · 39 边 · 5 主题簇，悬停枢纽「把「记一下」做成真正的零摩擦入口」显示摘要与相邻高亮） |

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

## 5. 灵感关联 case（数据与单测）

### 5.1 核查：是数据问题，不是代码读取 bug

| 环境 | idea 数量 | idea↔idea 关联 | 说明 |
| --- | --- | --- | --- |
| 线上 VPS（seed 前） | 1（`obj_idea_01`） | **0** | 15 条关系均为对象↔原件、待办↔视觉等；唯一 `related_to` 是 idea→media，按 D1 只保留 idea 节点故不成边 |
| 本地 `~/.shiguang/data`（seed 前） | 2 | **0** | 35 条关系中 idea 只有 derived_from(raw) 与 related_to(media) |

代码核查：`App.tsx` 通过 `repository.listRelations()` 拉取全量 relations，`IdeaView` 把全量
`objects`/`relations` 传入 `IdeaGraphView`，无分页/特定 kind 过滤导致的边丢失；图里无边是因为
确实没有 idea↔idea 的关联记录。顺手修正一处方向 bug：`merged_into` 存储已是「被合并→目标」，
不再错误翻转方向（`derived_from` 仍从子→父翻转为父→子）。

### 5.2 单测 case（fixture 与演示数据分离）

- `ideaGraph.test.ts` 12 组：图谱逻辑自身用本地 `makeIdea` fixture，覆盖多 kind 共边、双向边、
  孤立节点、已删除对象、非 idea 端点、自环、跨 status 聚类、status 过滤等。
- `ideaGraphDemo.test.ts`（替换原 `ideaGraphCases.test.ts`）5 组：只校验演示数据 v2 的结构与
  质感约束——固定前缀/唯一 ID/确定性时间戳、标题正文非元叙述（禁止出现 图谱/测试/视图/用例/演示）、
  spark 14 / growing 9 / ready 3 / archived 2 与 5 主题簇、每条 ≥1 边 / 4–5 度枢纽 ≥3 / 跨簇桥接 ≥3 /
  4 种 kind 齐全、图模型 28 节点 41 边 5 簇（折叠归档后 26 节点 39 边 5 簇）。

### 5.3 演示数据 v2（28 条真实质感灵感 / 41 条关联 / 5 主题簇）

脚本：`scripts/seed-idea-graph.ts`（`pnpm seed:idea-graph`），只走 `/api/repo` HTTP 数据面
（`POST /objects` + `POST /relations` + `DELETE` 清理）；只写 / 只删保留前缀 `idea_demo_*`，
`--clean` 同时清理 v1 遗留 `idea_case_*`；固定 ID + 固定 version_hlc/时间戳，幂等可重跑，
支持 `--dry-run`。

- 主题簇（5 个）：产品与体验 6 · AI 与工作流 7 · 阅读与写作 5 · 生活与健康 5 · 商业与创投 5
- 成熟度：火花 14 · 孵化中 9 · 可立项 3（01、12 置顶）· 已归档 2（06、18）
- 关联 41 条：`derived_from` 11 · `related_to` 19 · `references` 9 · `merged_into` 2；
  每条灵感至少 1 条边；枢纽（度 4–5）：01(5)、05(4)、07(4)、16(4)、17(4)、21(5)、22(4)；
  跨簇桥接 9 条（产品↔AI、产品↔阅读、产品↔生活、AI↔商业、AI↔阅读、生活↔商业）。
- 主题色相：`themeHue` 改为哈希直接映射 0–359 整圈（原公式只落在 30–167 的绿色带，多主题
  看起来同色）；现在 5 个主题在浅/深色下呈橙 / 紫 / 红 / 粉 / 蓝等区分。
- 图形布局：按主题簇扇区初始化 + 宽屏水平缓拉伸 + 左右 92px / 上下 42px 安全边距，28 节点下
  不再贴边裁字。

| 簇 | 灵感（id 尾号 · 成熟度 · 标题） |
| --- | --- |
| 产品与体验 | 01 可立项 把「记一下」做成真正的零摩擦入口 · 02 孵化中 离线也能用的本地优先记录 · 03 火花 给每条内容加一个「回来的理由」 · 04 火花 批量整理应该像分拣快递一样快 · 05 火花 搜索框应该能直接回答问题 · 06 已归档 给重要的人和事留一个专属入口 |
| AI 与工作流 | 07 孵化中 让 AI 先分类，再让我确认 · 08 孵化中 工作流里的 AI 应该少说话多交活 · 09 火花 给模型准备一份「公司黑话」字典 · 10 火花 本地小模型足够处理一半的分流 · 11 火花 把重复劳动交给固定的指令模板 · 12 可立项 上下文比提示词更值钱 · 13 火花 让 AI 学会在不确定时停下来 |
| 阅读与写作 | 14 孵化中 划线的下一步应该是写一句话 · 15 孵化中 把零散批注攒成一篇初稿 · 16 火花 写作从「讲清楚一件事」开始 · 17 火花 读完一本书只输出一张卡片 · 18 已归档 收藏文章前先问「我会读吗」 |
| 生活与健康 | 19 孵化中 睡眠质量先看起床时间 · 20 火花 把体检报告拍下来存成可搜索的记录 · 21 火花 晚饭后散步十五分钟是最便宜的复盘 · 22 孵化中 给家里每个物品一个到期提醒 · 23 火花 周末安排一段没有安排的空白 |
| 商业与创投 | 24 孵化中 小生意最缺的是可复用的报价模板 · 25 火花 订阅生意的流失都藏在续费前两周 · 26 孵化中 垂直工具的天花板取决于客单价而非用户数 · 27 火花 早期项目最有用的反馈来自不买单的人 · 28 可立项 现金流比增长率更早决定团队生死 |

一键清理（同样只动演示前缀，用户数据不动）：

```bash
SHIGUANG_AUTH_TOKEN=... npx tsx scripts/seed-idea-graph.ts \
  --base-url https://shiguang.liferecords.top --clean
# 本地：npx tsx scripts/seed-idea-graph.ts --base-url http://127.0.0.1:3000 --clean
```

### 5.4 备份与执行结果（v2）

- 线上备份：`/opt/shiguang/backups/data-before-demo-v2-20261229111045.tar.gz`
  （本地留档 `/tmp/shiguang-prod-data-before-demo-v2-20261229111045.tar.gz`；v1 前备份
  `data-before-idea-cases-20261229105604.tar.gz` 仍在）。
- 本地备份：`~/.shiguang/backups/data-before-demo-v2-20261229110933.tar.gz`
  （v1 前备份 `data-before-idea-cases-20261229105532.tar.gz` 仍在）。
- 清理 v1：线上 `idea_case_*` 8 对象 / 8 关系清空 → 回到 18 objects / 15 relations；
  本地 8 / 8 清空 → 31 live objects / 35 relations；owner 原有数据未改动。
- 写入 v2：线上 objects `18 → 46`（+28）、relations `15 → 56`（+41）、ideas `1 → 29`，
  derived_consistent=true；本地 live objects `31 → 59`（+28）、relations `35 → 76`（+41）、
  ideas `2 → 30`；owner 原有灵感（线上 1 条、本地 2 条）保留为孤立节点。
- 线上实机复核：灵感页「共 29 条」，图谱默认 `27 节点 · 39 边 · 5 主题簇`
  （28 演示 - 2 归档 + owner 1 条），悬停枢纽 01 显示摘要卡片并高亮相邻节点/边；截图
  `docs/design/ui-r11-shots/idea-graph-demo-v2.png`。
- 部署：提交 `c564f45`（演示数据 v2 + 布局优化）与 `455d7e7`（主题色相全圈）推送
  `origin/main`，CI 与 deploy-image 成功；VPS 以源码 tar 构建镜像
  `shiguang:r11d-455d7e7` 并 `deploy-vps.sh --image shiguang:r11d-455d7e7 --tag latest
  --env-file /opt/shiguang/.env` 上线（日志 `/opt/shiguang/deploy-r11d.log`，回滚基线
  `shiguang:r11c-c564f45`）；重启后数据仍为 46 objects / 56 relations，控制台 0 错误。
