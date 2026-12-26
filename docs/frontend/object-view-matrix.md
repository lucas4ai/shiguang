# 拾光 · 对象视图矩阵与上手难度一致性方案

- 作者：liferecords <yjmm10@yeah.net> · 方案文档，不改业务代码、零新依赖。
- 裁决依据：`docs/frontend/00-synthesis-decisions.md` D5（**抽公共骨架、不重写专属视图**）；三条界面契约（侧栏零位移 / composer 恒底 / 关键信息区固定，见 `docs/object-ui-contract.md` §4.4）；光格 token 与动词表（`docs/frontend/visual-identity.md` §3）；9 对象接口矩阵（`docs/object-api-contract.md` §1/§6/§7）。
- 事实来源：逐行核对 `src/features/*View.tsx`、`src/components/*`、`src/features/ObjectWorkspace.tsx`、`src/App.tsx:4517-4560`。

---

## 0. 一句话结论

目标不是「所有对象长得一模一样」，而是**操作骨架一模一样、专属槽按数据形态决定**：9 内置对象 + 自定义对象统一为「1 骨架 + ≤2 视图 + ≤2 页内控件 + 1 行摘要槽」，同一套动词在 10 个对象上位置、文案、快捷键、读屏标签一致。现状为 1–3 视图、3 种筛选控件、2 条详情路径、0/10 页内搜索，综合上手难度 2.5–4.0；按 §4 拉平后全部 ≥4.0，极差 ≤0.5。

> 评分衡量的是**跨对象可迁移性**（学会任一个对象后，换到下一个要不要重学），不是单个对象的功能强度；因此专属槽（Bill 统计条、Event 参与者、Media 网格）允许不同，但槽位与形状必须一致。

---

## 1. 统一视图骨架（每个对象都一样）

### 1.1 列表页：槽位顺序固定，不允许插队或换位

| 槽 | 内容 | 统一规格 | 现状落点 |
| --- | --- | --- | --- |
| S1 页头 | `ObjectPageHeader`：图标 + 标题 + 一句「主维度」描述 + 计数 meta + 右上「新建X」 | 全部 10 个对象（含 Idea 自建 `h2` 迁回） | `TodoView.tsx:485`、`IdeaView.tsx:340` 等 |
| S1.5 摘要槽 | `HeaderStrip`：页头下、视图条上的一行统计 / 横幅 / 徽标 | **有非零事实才渲染，无内容不占位**；`role="status"` | `BillView.tsx:104,135`、`ContactView.tsx:196` |
| S2 视图条 | `ViewSwitcher`（页头正下方，**不进 `actions`**）+ `rightSlot` 排序选择器 | `shiguang_view_<specUrn>` 持久化；排序 `aria-label="{类型}排序方式"` | `ViewSwitcher.tsx:20`、`EventView.tsx:422` 位置例外 |
| S3 筛选条 | `UnderlineTabBar`（含计数）+ `rightSlot` 搜索框 / ≤1 个展示旋钮 | 唯一筛选控件形态；`aria-label="按{维度}筛选{类型}"` | `UnderlineTabBar.tsx:75`；pill 组见 `TodoView.tsx:509`、`MediaView.tsx:339` |
| S4 计数行 | `共 N 条 · 当前显示 M 条` + 筛选态「清除筛选」 | 固定文案，读屏可播报 | `NotesView.tsx:446` 是唯一已有者 |
| S5 内容区 | `flex-1 min-h-0 overflow-y-auto` —— **唯一滚动容器** | 光格行式布局：1px 分隔、无阴影、`StatusBadge` + `MetaChip` + `TagRow` | `docs/object-ui-contract.md` §4.4 |
| S6 composer | `ScopeComposer`（`type` 作用域），`shrink-0` | 恒底、不 sticky、不用 `pb-28` 补白 | `ScopeComposer.tsx:61` |

### 1.2 详情页：返回栏 + 标题 + 操作条固定，只有正文滚动

1. 返回栏 `← 返回{类型}` + 标题 + 右上操作条（状态流转 / 设提醒 / 转类型 / 删除 / 更多）**固定不随内容滚走**；操作条按钮顺序在所有对象一致。
2. 关键信息区：标题 + `StatusBadge` + `MetaChip` 时间/金额/来源行 + `TagRow`，与返回栏同属固定区。
3. 内容区 `flex-1 min-h-0 overflow-y-auto`：通用字段表单之前放 **≤2 组专属槽**；从列表点入的焦点落在返回栏或标题，不丢焦点。
4. S6 composer 为 `object` 作用域、`shrink-0` 恒底；`App.tsx:4518` 的两条详情路径（ObjectWorkspace / 内嵌 DetailView）必须共用同一 `DetailScaffold`。

### 1.3 同一套操作动词（位置、文案、快捷键一致）

| 动词 | 位置 | 触发方式 | 各对象等价物（差异只在标签） | 现状缺口 |
| --- | --- | --- | --- | --- |
| 记下 | S6 composer | `Enter` | 新增 / 追加 / 改字段（全 10 对象） | Todo/Bill 多一个页内速加行 |
| 查看 | 结果条、依据行 | 行内「查看」 | 打开对应对象并高亮字段 | 一致 |
| 拒绝 / 撤回 | 结果条整批 | 30s 内「拒绝」 | `UndoBatch` 整批回滚 | 一致 |
| 设提醒 | 详情操作条 + composer | 「提醒我…」 | 7 个有 `reminder_at` 类型生效；Contact 由生日派生 | Media/Clip 无字段，需统一明确提示而非静默 |
| 改状态 | 详情操作条 + composer | 「标记…」 | Todo 完成 / Bill 已付 / Event 完成 / Task 完成 / Idea 推进 / Clip·Media 已回看 / Note 定稿·归档 / Contact 归档 | 标签不同，控件位置相同 |
| 转类型 | 详情操作条「更多」 | 「把这条转成…」 | `objectCommands.ts:320-602`，目标限 9 内置类型 | 自定义对象不可作为目标 |
| 删除 / 恢复 | 详情操作条「更多」 | 「删除这条」 | 软删墓碑可恢复 | 一致 |
| 打开来源 / 导出 | 详情操作条 | 「查看原链接」「导出 Markdown」 | Clip 原文、Task 产物下载 | 仅 Clip/Task 有，按数据形态允许 |

**快捷键基线**：`/` 聚焦当前页搜索、`N` 聚焦新建、`⌘/Ctrl+B` 切视图、`Esc` 返回列表或清空筛选；输入框聚焦与中文输入法合成期一律屏蔽单字母键。

### 1.4 首次进入任意对象详情页的上手路径（不依赖文档）

1. 看页头一句「主维度」+ S1.5 摘要 → 立刻知道这一屏按什么排序、有什么要处理。
2. 看 S2 视图条 → 主视图默认高亮，所有对象都在同一位置、同一键盘操作（←→/Home/End）。
3. 点任一行 → 返回栏在左上角、状态在标题旁、动作在操作条右上角，与刚离开的对象同构；不会操作时直接用底部 composer 说一句话。

---

## 2. 每对象视图矩阵

### 2.1 列表形态与视图集（★ = 默认主视图，取自 `useObjectView` 首项）

| 对象 | 支持视图（数） | 形态 & **为什么**（数据形态决定） | 每视图上手评分 | 综合 |
| --- | --- | --- | --- | --- |
| Todo | ★列表 / 看板 / 日历（**3**，D6 修订：保留日历，已接入共享 `Calendar`） | 列表按 `due_at`/状态分桶，是「今天做什么」的线性答案；看板映射 `status` 四态；日历已接入共享 `Calendar`（`src/components/calendar/Calendar.tsx`，月历 + P1-5 起与 Event 同外壳不同数据源，见 [`calendar-design.md`](calendar-design.md)） | 列表 4 · 看板 3 · 日历 3 | 3.3 |
| Note | ★卡片 / 列表 / 表格（**3 → 2**） | 正文是 Markdown 长文，卡片给首段与目录感；列表密排；表格是 Schema 字段视角（与「全部对象」重复） | 卡片 4 · 列表 5 · 表格 3 | 3.5 |
| Media | ★网格 / 时间线（2） | `media_refs` 缩略图是主角，网格按 `captured_at` 月份分组；时间线把同日素材横排回看 | 网格 5 · 时间线 4 | 3.0 |
| Idea | ★卡片流 / 列表（2） | `content` 短句 + `trigger_context` 适合 flomo 式卡片；列表用于快速扫标题与成熟度 | 卡片流 4 · 列表 5 | 3.0 |
| Task | ★列表 / 看板（2） | `status` 五态是主维度，看板做状态列；不做执行过程可视化（owner 否决） | 列表 4 · 看板 3 | 3.5 |
| Clip | ★列表 / 卡片（2） | `source_url` + `key_points` 摘录是行式信息，卡片给快照预览；站点分组降为筛选 facet | 列表 4 · 卡片 4 | 2.5 |
| Bill | ★到期排序单视图（1） | `due_at` date-only 决定线性顺序 + 三行统计条 + 待扣横幅；账单页自身不再挂日历（ADR-005 砍除维持），但 `due_at` 会在共享日历的日期格上以到期徽标呈现（[`calendar-design.md`](calendar-design.md) §4） | 单视图 4 | 4.0 |
| Event | ★列表 / 日历（2） | `start_at`+`end_at` 区间是主维度，时间轴列表给「今天/即将/已过」，日历给月+周两档（周视图按 duration 画块，见 [`calendar-design.md`](calendar-design.md)） | 列表 5 · 日历 4 | 3.8 |
| Contact | ★分类卡片（1） | `birthday`/`anniversaries` 是 date-only 周期事件，分类分组 + 近期生日横幅足够 | 单视图 4 | 4.0 |
| Custom | ★列表 / 表格（2） | 配方字段无内置语义，列表给前 3 个字段预览，表格给全字段 | 列表 4 · 表格 4 | 4.0 |

**评分口径**：5 分基准；视图数 ≥3 −1；除筛选/排序外的展示旋钮或页内速加行每项 −0.5（上限 −1）；详情未走统一骨架 −1；基础动词缺项（提醒/type 新建）−0.5；缺筛选或排序 −0.5。

### 2.2 详情专属槽（**全部保留，不重写**；只把返回栏/操作条抽成公共件）

| 对象 | 保留的专属槽（文件:行） | 统一骨架中的归位 |
| --- | --- | --- |
| Event | 月历落格 + `EventAttendeeSection` 参与者（event→contact，`ObjectWorkspace.tsx:1205`） | 内容区首槽 + 操作条「参与者」 |
| Bill | 按 `due_at` 到期排序 + 页头三行统计条 + 待扣横幅（`BillView.tsx:104,135`） | 统计/横幅归 S1.5；列表归 S5 |
| Media | 缩略图网格 + 灯箱 / 音频视频预览 + OCR/caption + 时间线粒度（`MediaDetail.tsx`、`MediaView.tsx:299`） | 网格归 S5；粒度归 S3 rightSlot |
| Todo | 时间分组、`StatusBadge`、优先级、`subtasks[]`、日历（`TodoView.tsx:90`、`ObjectWorkspace.tsx:614`） | 分组归 S5；状态归操作条 |
| Note | Markdown 渲染 + 悬浮目录 + 元数据抽屉 + 两态编辑（`NoteBodyPanel.tsx`、`ObjectWorkspace.tsx:1002`） | 目录/元数据归操作条；正文归内容区 |
| Clip | 「已存档 / 仅链接」徽标 + `查看原链接` + 重新抓取 + 高亮摘录（`ClipDetailView.tsx:229,278,403`） | 徽标归 S1.5；原文/抓取归操作条；摘录归内容区 |
| Task | 状态机 + 权限范围 + `logs` 时间线 + `artifacts` 下载（`TaskDetailView.tsx:503,531`） | 状态归操作条；日志/产物归内容区 |
| Contact | 生日/纪念日倒计时 + 参与日程 + 近期生日横幅（`ContactEventsSection.tsx`、`ObjectWorkspace.tsx:1215`） | 横幅归 S1.5；日程归内容区 |
| Idea | 成熟度 `spark→growing→ready` 步进 + 孵化为笔记 + 置顶（`IdeaDetailView.tsx:326`） | 步进归操作条/内容区首槽 |
| Custom | 配方字段表单（`SchemaPayloadForm`，`ObjectWorkspace.tsx`） | 通用字段表单即内容区 |

### 2.3 跨视图通用动作一致性矩阵（✓ 有控件 / 固定 有固定规则无控件 / ✗ 无）

| 对象 | 页内搜索 | 筛选 | 排序 | 提醒 | 导出 | 视图快捷键 |
| --- | --- | --- | --- | --- | --- | --- |
| Todo | ✗ | ✓ pill `:509` | ✓ `:467` | ✓ | ✗ | ✗ |
| Note | ✗ | ✓ 2×select `:398,413` | ✓ `:428` | ✓ | ✗ | ✗ |
| Media | ✗ | ✓ pill `:339` | 固定 `captured_at` | ✗ 无字段 | ✗ | ✗ |
| Idea | ✗ | ✓ tab `:382` | ✓ | ✓ | ✗ | ✗ |
| Task | ✗ | ✓ tab+select `:361,203` | ✓ `:221` | ✓ | ✗ | ✓ `⌘/Ctrl+B :137` |
| Clip | ✗ | ✓ tab `:341` | 固定 `captured_at` | ✗ 无字段 | ✓ Markdown | ✗ |
| Bill | ✗ | ✗ | 固定 `due_at` | ✓ | ✗ | ✗ |
| Event | ✗ | ✗ | 固定 `start_at` | ✓ | ✗ | ✗ |
| Contact | ✗ | ✗ | ✗ | ✓ 派生 | ✗ | ✗ |
| Custom | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ |

---

## 3. 上手难度一致性审计与拉平

### 3.1 差距清单（为什么会「换一个对象就要重学」）

1. **详情页两条路径**：6 个对象走 `ObjectWorkspace`（返回栏 `ObjectWorkspace.tsx:899-905`），4 个走内嵌 DetailView，返回栏各自实现（`MediaView.tsx:136-146` 手写 svg、`IdeaDetailView.tsx:254`、`TaskDetailView.tsx:293`、`ClipDetailView.tsx:174`），操作条位置/按钮顺序完全不同 → 最大难度断点。
2. **筛选控件 3 种形态**：pill group（Todo/Media）、`UnderlineTabBar`（Idea/Task/Clip）、`<select>`（Note）；Bill/Event/Contact/Custom 干脆没有 → 键盘导航与读屏语义不一致。
3. **视图数 1–3**：Todo 3、Note 3 且自建切换器（`NotesView.tsx:367-389`）、其余 1–2 且用 `ViewSwitcher`；Event 把 `ViewSwitcher` 塞进页头 `actions`（`EventView.tsx:422`）。
4. **页内控件不对称**：Idea 2 个展示旋钮（`:199-232`）、Media 1 个粒度（`:305`）、Clip 1 个分组（`:143`），其余 0 个；Todo/Bill 独有页内速加行（`:532` / `:310`）。
5. **摘要槽不对称**：Bill 有统计条、Contact 有生日横幅，Event/Todo/Idea/Task/Media/Clip/Custom 进入列表第一眼没有「这一屏有什么事」的等价信号。
6. **页内搜索 0/10、排序仅 5/10、快捷键仅 Task 有**：用户只能靠 `search` 页或 composer 兜底。
7. **动词缺项**：Media/Clip 无 `reminder_at`（`object-api-contract.md` §7），Event/Contact 无 type 作用域确定性新建命令，Custom 无 scopeHandler → 同一句「设提醒 / 新建」在十个对象上结果不同。

### 3.2 通用组件抽取清单（**共享层扩展，不重写专属视图**）

| 公共件 | 合并对象 | 落点 |
| --- | --- | --- |
| `DetailScaffold` | 返回栏 + 标题 + 操作条 + 内容区滚动容器 + 固定焦点序 | 新建 `src/components/shared/DetailScaffold.tsx`；接入 `ObjectWorkspace.tsx:899-905`、`MediaView.tsx:136-148`、`IdeaDetailView.tsx:250-265`、`TaskDetailView.tsx:289`、`ClipDetailView.tsx:170` |
| `UnderlineTabBar`（复用） | 作为唯一筛选条，替代 pill group | `TodoView.tsx:509`、`MediaView.tsx:339` |
| `SortSelect` | 统一排序 select、持久化键 `shiguang_sort_<specUrn>` | 新建 `src/components/shared/SortSelect.tsx`；接入 10 个列表页 S2 rightSlot |
| `HeaderStrip` + `StatCells` | 泛化 Bill 三行统计条与 Contact 生日横幅 | 由 `BillView.tsx:104` 的 `billStats` 版式抽公共件，供 S1.5 使用 |
| `SearchInput` | 当前对象页内过滤（不碰全局检索） | 新建 `src/components/shared/SearchInput.tsx`，放 S3 rightSlot |
| `SectionGroup`（复用） | 时间分组 / 状态分组 / 分类分组统一折叠语义 | 现有 `src/components/shared/SectionGroup.tsx` |
| `objectShortcuts` | 把 Task 独有的 `⌘/Ctrl+B` 升为全局快捷键表 | 新建 `src/utils/objectShortcuts.ts`，迁出 `TaskView.tsx:137-158` |

### 3.3 该砍的（为一致性减入口）与该补的（为一致性补骨架）

**砍（专属实现保留，只减视图/旋钮入口）**
1. Note 表格视图 → 2 视图（与「全部对象」字段表三重重复，见 `less-but-better.md` §1 #12）。
2. ~~Todo 日历视图 → 2 视图~~ **（D6 2026-12-26 修订：保留，已接入共享 `Calendar`——P1-5/6 落地：`TodoCalendar.tsx` 已薄化为共享外壳的 `CalendarSource` 适配器，与 Event 同用 `buildMonthGrid` 周一起始网格）**。原裁理由是「与 Event 月历重复」，属两份独立实现的重复；抽共享组件后重复降为配置，砍的前提消失。见 [`calendar-design.md`](calendar-design.md) 与 [`00-synthesis-decisions.md`](00-synthesis-decisions.md) §5 D6。
3. Idea 列数 1/2/3 + 紧凑两个旋钮 → 响应式列与固定行高（`IdeaView.tsx:199-232`）。
4. Clip「按站点分组」开关 → 站点进筛选 facet（`ClipView.tsx:143-165`）。
5. Todo/Bill 页内速加行 → 统一交给「新建X」+ composer（`TodoView.tsx:532-660`、`BillView.tsx:310-352`）。
6. 全产品「每页 ≤1 个展示旋钮」：只保留 Media 的时间线粒度（`MediaView.tsx:305`）。

**补（不增信息噪音，补可迁移的骨架）**
1. 10 个对象补页内 `SearchInput`（`/` 聚焦）与统一 `SortSelect`。
2. 10 个对象补 `HeaderStrip`：Bill 统计 / Contact 生日 / Clip 存档与未回看 / Media 未回看 / Todo 逾期数 / Task 待授权数 / Event 今日数 / Idea 可立项数 / Note 草稿数 / Custom 计数；**只有非零事实时才渲染**。
3. 统一提醒降级：Media/Clip 操作条不显示「设提醒」，composer 收到提醒意图时给出同一句明确提示，绝不静默丢弃。
4. Event/Contact 补 type 作用域确定性新建命令，Custom 明确标注「仅通用命令」，把缺口从隐式变显式。

### 3.4 自定义对象自动套用骨架的规则

1. 列表页自动套 S1–S6：`GenericObjectView.tsx:62-100` 已有 `ObjectPageHeader` + `ViewSwitcher(list/table)`；按配方字段类型自动生成控件——`enum` → S3 筛选 tabs（每枚举字段 1 组，最多 2 组）、`date`/`number`/`money` → S2 排序选项、`text` → S3 搜索、`money`/`number` → S1.5 计数摘要；超过 2 组枚举字段只取前 2 组，其余留给 `search`。
2. 视图集自动定为 `list + table` 两视图，不给无状态/无时间语义的配方生成看板或日历；页内控件上限与内置一致（筛选 + 排序 + 搜索）。
3. 详情自动走 `ObjectWorkspace` 的 `SchemaPayloadForm`（`docs/object-api-contract.md` §5）：返回栏/操作条与内置同形；无 `reminder_at` 时不渲染「设提醒」；自定义字段最多 32 个（`customSpec.ts`），表单按分组折叠、仍是内容区唯一滚动。
4. 配方变更后视图偏好键 `shiguang_view_<specUrn>` 仍有效，失效视图回退 `list`（`useObjectView.ts:25-30`）。

---

## 4. 实施清单（按「改动量小 × 一致性收益大」排序）

| # | 项 | 文件:行落点 | 预估行数 | 验收标准（含可访问性） |
| --- | --- | --- | --- | --- |
| 1 | Event 视图条移出页头 `actions` | `EventView.tsx:415-433` | ~15 | 视图条在页头正下方；读屏中页头后第一个 `tablist` 即视图切换 |
| 2 | 筛选条统一为 `UnderlineTabBar` | `TodoView.tsx:509-530`、`MediaView.tsx:339-360` | ~60 | 仅一种筛选控件；←→/Home/End 可切；`role="tablist"` + `aria-selected` + `aria-label="按{维度}筛选{类型}"`，旧 `aria-pressed` pill 消失 |
| 3 | 砍 Idea 两旋钮、Clip 站点分组 | `IdeaView.tsx:199-232`、`ClipView.tsx:143-165` | −60 | 页内展示旋钮 ≤1；卡片列数随断点响应；`aria-pressed` 残留清零 |
| 4 | 砍 Todo/Bill 页内速加行 | `TodoView.tsx:532-660`、`BillView.tsx:310-352` | −120 | 新建只保留「新建X」+ composer；composer 提交/撤销链路不变 |
| 5 | Note 迁共享 `ViewSwitcher` + 砍表格视图 | `NotesView.tsx:361-390`、`src/utils/noteViews.ts` | ~20 | 视图持久化统一 `shiguang_view_<specUrn>`；卡片/列表 2 视图，键盘左右切换 |
| 6 | 抽 `DetailScaffold` 并接入 5 条详情路径 | 新建 `src/components/shared/DetailScaffold.tsx`；`ObjectWorkspace.tsx:899-905`、`MediaView.tsx:136-148`、`IdeaDetailView.tsx:250-265`、`TaskDetailView.tsx:289-305`、`ClipDetailView.tsx:170-182` | ~150 | 10 个对象返回栏文案/位置/焦点环一致；`Esc` 返回列表且焦点回到触发行；仅内容区滚动；composer 恒底完整可见 |
| 7 | 抽 `SortSelect` 并补齐 5 个对象排序 | 新建 `src/components/shared/SortSelect.tsx`；`MediaView.tsx:299`、`ClipView.tsx:335`、`BillView.tsx:286`、`EventView.tsx:415`、`ContactView.tsx:218` | ~70 | 10/10 页有排序，`aria-label="{类型}排序方式"`，键盘可操作，选择后读屏播报当前值 |
| 8 | `HeaderStrip` 槽位统一 | `BillView.tsx:104-133`、`ContactView.tsx:196-215`、`MediaView.tsx:276-287` + 其余 6 页 S1.5 | ~90 | 槽位固定在页头下、视图条上；有事实才渲染且 `role="status"`；无内容不占位；高对比度满足光格 `quiet` |
| 9 | 补页内 `SearchInput` | 新建 `src/components/shared/SearchInput.tsx`；10 个列表页 S3 rightSlot | ~120 | `/` 聚焦、`Esc` 清空；`aria-label="在{类型}中搜索"`；结果数变化通过 `aria-live="polite"` 播报；输入法合成期不触发单字母快捷键 |
| 10 | 全局快捷键表 | 新建 `src/utils/objectShortcuts.ts`；迁出 `TaskView.tsx:137-158` | ~60 | `N` 新建、`/` 搜索、`⌘/Ctrl+B` 切视图、`Esc` 返回在 10 对象一致；输入框/合成期屏蔽；焦点不丢失 |
| 11 | 动词缺口显式化 | `src/components/shared/scopeActions.ts`、`src/features/event/scopeHandler.ts`、`src/features/contact/scopeHandler.ts` | ~50 | Media/Clip 提醒给统一提示；Event/Contact 支持 type 作用域新建；同一句话在 10 对象上要么生效、要么同文案说明不支持 |
| 12 | 自定义对象自动套骨架 | `GenericObjectView.tsx:62-100`、`src/features/custom/customSpec.ts` | ~90 | 任意新配方即刻有筛选/排序/搜索/摘要槽；仍只 `list/table` 两视图；详情操作条与内置同形 |

**通用验收**：`pnpm check` 全绿、零新依赖；侧栏 64→216px 原位展开零位移；`capture` 一屏不滚、`type`/`object` 页只有 S5 滚动且 composer 恒底；浅/深主题与 `prefers-reduced-motion` 下所有对象视图焦点环、读屏标签、键盘路径一致；`data-*` 测试锚点不删。

---

**跳过了什么**：未改任何业务代码、未跑 `pnpm check`、未做真机读屏回归。
**风险**：砍 Note 表格会触及既有 QA 断言（`docs/qa/`）；Todo 日历已按 D6 修订保留（不再砍），共享日历抽取已落地（P1-5/6：`src/components/calendar/Calendar.tsx` 共享外壳 + `TodoCalendar.tsx`/`EventView.tsx` 双适配器，周一起始唯一实现），后续仅增量修改；相关行为锁定单测见 `src/components/calendar/*.test.ts` 与 `src/components/todo/todoCalendar.test.ts`。
