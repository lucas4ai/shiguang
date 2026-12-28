# 对象页结构审计与 R7 统一落地（owner 第六轮 + 第七轮，Item 49+51）

审计基线：`16cc39c`（2026-12-28）。逐对象盘点页面骨架、视图切换、说明文字、工具条与计数行，
本轮统一到 `ObjectPageShell` 两行骨架；实现提交见 `git log`（`refactor(ui): R7 …`）。

## 1. 改前差异表（问题盘点）

| 对象 | 页头/视图切换 | 页面说明文字 | 工具条与筛选 | 计数行 | 内容形态 |
| --- | --- | --- | --- | --- | --- |
| 待办 todo | 页头内联视图切换 | 无可见说明，仅 `descriptionTitle` tooltip | 页头新建 + 独立状态 Tab 行 + ListTools | `CountLine` | 表格 / 看板 |
| 任务 task | 页头仅操作 | 仅 tooltip | 状态 Tab 行右端 ListTools（排序缺失） | `CountLine` | 列表 / 看板 |
| 日程 event | 页头仅操作 | 仅 tooltip | CountLine 同行右端 ListTools | `CountLine` 与工具同行 | 分组表格 |
| 笔记 note | 页头内联视图切换 | 仅 tooltip | 页头 ListTools + 新建 | `CountLine` | 表格 / 卡片 |
| 剪藏 clip | 页头仅操作 | 仅 tooltip | 回看 Tab 行右端 ListTools | `CountLine` | 仅表格 |
| 灵感 idea | 页头仅操作 | 仅 tooltip | 成熟度 Tab 行右端 ListTools | `CountLine` | 仅表格 |
| 视觉 media | 页头内联视图切换 | 仅 tooltip | 类型 Tab 行右端 ListTools | `CountLine` | 网格 / 时间线 |
| 账单 bill | 页头仅操作 | 仅 tooltip | CountLine 同行 ListTools | `CountLine` | 仅表格 |
| 联系人 contact | 页头仅操作 | 仅 tooltip | CountLine 同行 ListTools | `CountLine` | 仅表格 |
| 自定义 custom | 页头仅操作 | 仅 tooltip | CountLine 同行 ListTools | `CountLine` | 仅表格 |
| App 兜底 | 自写 `h2 + p.pageDesc` | **可见说明行** | 自写新建按钮 | 无 | ObjectCard 网格 |

结论：
1. **结构跳动**：视图切换位置/行数不一，状态筛选在不同页面用 Tab 行或下拉，计数行独立或与工具同行。
2. **说明不统一**：App 自定义兜底有可见 `p.pageDesc`，其余放 tooltip；页面还重复出现对象名（与侧栏/顶栏双份）。
3. **组件复用不足**：各页拼页头 + CountLine + ListTools + ViewSwitcher + 新建；Todo/Task 缺排序，部分筛选状态无效
   （依赖数组漏 `filter` 导致联系人/账单筛选不生效，Todo 的「未完成」筛选与精确状态比较冲突）。
4. **日历图例**：全 app 日历图例是「icon + 对象名」静态行，不能看当前范围条目，也不能从图例直达详情。

## 2. 统一后的结构（`ObjectPageShell`，硬约束见 docs/object-ui-contract.md §12）

```
┌──────────────────────────────────────────────────────────────────────────┐
│ ObjectPageShell  (max-w-[1440px], flex-col gap-2 sm:gap-3)               │
│                                                                          │
│ Row 1  [对象专属 icon 18px] [共 N 条 / 共 shown / total 条 12px]          │  ← 无对象名、无说明文案
│        （对象名与说明归左侧导航栏；页面内不重复显示）                      │
│                                                                          │
│ Row 2  [左：ViewSwitcher（每对象 ≥2 视图）]                               │  ← 同一行、同高（h-11 sm:h-7）
│        [右：ListTools(搜索/排序/字段筛选) + 新建{对象名} 主按钮]           │     同尺寸同风格；单视图留等高占位
│                                                                          │
│ Row 3  内容区（表格 / 看板 / 卡片网格 / 图片网格）                          │  ← 工具条下直接接上
└──────────────────────────────────────────────────────────────────────────┘
```

- **一律**由 `ObjectPageShell` 渲染 Row1/Row2；对象视图只提供 `icon/label/count/views/tools/create` 与内容。
- **对象名不再出现在页面内**；`ObjectPageHeader` 保留导出兼容但不再进页面；App「全部对象」与兜底页同步接入 Row1 图标+计数。
- **计数**：统一 `objectCountText(shown, total)` → `共 N 条` / `共 shown / total 条`；`CountLine` 组件已删除。
- **筛选/排序/搜索**：统一收进 `ListTools` 弹层（同一触发按钮、同一 28px 控件高度）；状态/类型/成熟度筛选
  一律用共享 `useObjectFilters` 的真实 `FilterSelect`（持久化 `shiguang_filters_<specUrn>`），不再有独立 Tab 行。
- **新建按钮**：固定 Row2 最右，文案统一 `新建{对象名}`。
- **空态**：统一 `EmptyState`（`暂无{对象名}` / `没有符合筛选条件的{对象名}` + `去记录`/`清除筛选`）。
- **视图**：10 类对象全部 ≥2 视图，且对象页内不出现日历视图（平台日历是唯一日历入口）：

| 对象 | 视图 | 依据 |
| --- | --- | --- |
| 待办 todo | 表格 / 看板（状态四列） | 列表扫描 + 状态流转 |
| 任务 task | 表格 / 看板（5 态列） | Linear 式看板 + 密集列表 |
| 笔记 note | 表格 / 卡片 | 长文对象保留卡片网格 |
| 视觉 media | 网格 / 时间线 | 图片/音视频例外，不强制表格 |
| 灵感 idea | 表格 / 看板（成熟度四列） | R1 取消卡片流后以看板承接成熟度推进 |
| 剪藏 clip | 表格 / 卡片 | 表格分诊 + Readwise 卡片回看 |
| 账单 bill | 表格 / 看板（未付/逾期/已付/已取消） | 数值表格 + 状态泳道 |
| 日程 event | 表格 / 看板（今天/即将/已过） | 时间分组表格 + 三bucket看板 |
| 联系人 contact | 表格 / 卡片 | 结构化字段表格 + Apple Contacts 卡片 |
| 自定义 custom | 表格 / 卡片 | 配方字段动态列 + 卡片总览 |

- **表格（`ObjectTable`）**：`table-fixed` + 百分比列宽 + `overflow-hidden`，无横向滚动；长文本单元格
  truncate + `cellTitle` hover 全文；次要列 `secondary` 默认隐藏，核心列优先；字段配置 popover 支持
  勾选显示/隐藏、上下重排、恢复默认，持久化 `shiguang_columns_<name>`（分组表共用同一 key，仅首个分组显示入口）。
- **勾选框（`ObjectCheckbox`）**：可见方框 12px 与 13px 正文同量级（外层保留 20/16px 热区），
  表格待办、看板卡片、子任务行、列配置共用同一组件。
- **日历图例**：每个对象只显示专属 icon（与事件条同源 `specCalendarVisual`）；hover/focus 弹出当前
  月/周范围条目数与具体条目标题列表，每条可点击直达对象详情；图例范围与日历格子同源（42 格/7 天）。

## 3. 组件复用替换清单

| 原实现 | 替换为 shared 单一实现 |
| --- | --- |
| 各视图自拼 `ObjectPageHeader + CountLine + ListTools + ViewSwitcher + 新建` | `ObjectPageShell`（icon+count / views / tools / create） |
| App 自写 `<h2> + p.pageDesc + 新建按钮` | 全部对象页头改为 icon+计数；兜底页接入 `GenericObjectView` |
| Todo / Idea / Clip / Task / Media / Event / Bill / Contact 的独立状态/类型 Tab 行 | `ListTools` 弹层 + `useObjectFilters` + `FilterSelect` |
| 各页自写计数行文案与单位 | `objectCountText()` + Row1 `count` |
| 各页自写 checkbox / `sg-todo-check` | `ObjectCheckbox`（表格、看板、子任务、列配置） |
| 各页自写筛选状态与 localStorage | `useObjectFilters`（真实筛选、持久化、activeCount、清除筛选） |
| 表格自带横向滚动 + 无列配置 | `ObjectTable`（不横滚、截断 hover、次要列、字段配置持久化） |
| 平台日历静态图例（icon+对象名） | 图例 icon-only + hover/focus 范围条目面板（可点击直达详情） |

## 4. 全站其他列表形态：不能统一到 ObjectTable 的例外与理由

| 位置 | 形态 | 不改为 ObjectTable 的理由 |
| --- | --- | --- |
| 首页 `HomeDigestPanel`「今天要处理的」(`src/features/home/HomeDigestPanel.tsx`) | 桌面双列紧凑网格行 | 首页固定骨架（不滚动、composer 为列末成员）内的「事实摘要」；行内是动作按钮（完成 / 标记已付 / 查看）而非字段列，且需要空态垂直居中；强行套表格会破坏 §4.4 首页布局契约 |
| 详情页关联区（`IdeaDetailView` 关联对象 Chip 行、`ObjectWorkspace` 元数据关联、`ContactEventsSection` 参与日程） | 详情内嵌 Chip/紧凑行列表 | 随详情内容区滚动、无独立工具栏/列配置需求；关联对象不是当前 spec 的同构集合，列语义跨类型不统一；转为表格会把详情页变成第二张数据表 |
| `SearchView` 检索结果 | 带匹配摘要/分数/关联来源的结果列表 | 结果按相关度排序且含非字段信息（命中片段、语义分、原始输入关联），不是对象字段表 |
| `HistoryView` / `TrashView` / 审计日志 | 事件/操作/原始输入流 | 实体是 raw / run / op 记录而非对象；字段与对象表不同构 |
| `objects`「全部对象」页跨 spec 列表 | 按类型 tab 的混合对象卡片 | 跨 spec 字段列不统一（配方/9 对象混排）；按 spec 进入对象页后即为 `ObjectTable`。保留卡片兜底并在页面内统一 Row1 图标+计数；后续可按 spec 分组再表格化 |

## 5. 实机验收证据（1440×900，浅/深色）

截图目录：`docs/design/ui-r8-shots/`（含 `metrics.json`）。测量结果（浅色 9 个对象页完全一致）：

| 页 | Row1 header (x,y,w,h) | Row2 toolbar | Row3 content | 表格宽度 / 容器 |
| --- | --- | --- | --- | --- |
| todo / note / idea / task / clip / bill / event / contact | `96,24,1312,18` | `96,54,1312,28` | `96,94,1312,**` | `1310 / 1312`（无横滚） |
| media（网格，无表格） | `96,24,1312,18` | `96,54,1312,28` | `96,94,1312,**` | — |

- 深浅色截图：`todo|note|media|idea|task|clip|bill|event|contact-{light,dark}.png`、
  `calendar-{light,dark}.png`、`home-{light,dark}.png`。
- hover / 弹层态：`todo-table-row-hover-light.png`、`todo-filter-panel-open-light.png`、
  `todo-column-config-open-light.png`、`calendar-legend-hover-{light,dark}.png`。
- 交互断言（实机）：列配置勾选「标签」→ `localStorage.shiguang_columns_todo.hidden=[]` → 刷新后表头出现「标签」；
  筛选「已完成」→ 计数 `共 2 / 7 条`、渲染 2 行、触发按钮徽标 `1`；控制台零错误。
