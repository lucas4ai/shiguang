# 拾光日历方案：待办与事件（含持续时间）在日历上如何呈现

> 角色：日历视图设计专家 · v1 设计稿 2026-12-26（**只设计，未落地业务代码**）
> 范围：`todo` / `event` / `bill` / `reminder` 的统一日历呈现与实施方案。
> 契约基线：[`object-ui-contract.md`](../object-ui-contract.md) §4.4 布局铁律、[`visual-identity.md`](visual-identity.md) 光格 token、[`object-view-matrix.md`](object-view-matrix.md)、[`00-synthesis-decisions.md`](00-synthesis-decisions.md) D1–D5（D6 由 coordinator 写入该文件 §5，本文只引用）。

## §0 总纲：日历为「少操作」服务，不是为「多操作」服务

owner 2026-12-26 追加原则。与本文其它任何条款冲突时，以此为准。

1. **对齐主流只是手段。** 抄 Google Calendar / Fantastical 的月-周双档、点块进详情、`←/→` 切月切周、`T` 回今天，目的只有一个：**免学习**（用户不用读文档）。产品目的则是**让用户少做事**——凡日历上能自动完成的，都不该让用户手动填：用户说「明天下午3点和张三开会」，日历直接出现块；说「把会议改到4点」，块自己挪。**绝不把用户引到「新建日程」弹窗里手填起止时间。**
2. **日历 = 呈现 + 轻量改判层。** 重编辑只有一条入口：点块进对象详情。轻量改判 = 结果条上 30s 内「撤销 / 拒绝」。拖拽改期、拖边改时长不是第一阶段范围（见 §11 阶段 2/3），先靠一句话自动化改期。
3. 因此本文每条交互都要先过一句自检：**「这一步能不能被 AI 代劳？」** 能代劳的，不给手动控件，只给「说一句」的提示位。

## §1 目标与场景（用户点开日历想问什么）

| # | 问题 | 日历必须给出的答案 |
|---|------|------------------|
| 1 | 今天要干嘛 | 今天格/列上：事件块 + 待办 + 到期账单同屏 |
| 2 | 这周什么时候忙 | 周视图块密度一眼可读（块多=忙，空白=空闲） |
| 3 | 哪天空闲 | 空白格即答案，不靠计数 |
| 4 | 什么快到期 | todo 逾期红点、bill「¥145 到期」徽标、reminder 点标记 |

## §2 现状盘点（file:line 证据）

| 项 | 证据 | 判断 |
| --- | --- | --- |
| Todo 月历（零依赖，297 行） | `src/components/todo/TodoCalendar.tsx:1-297` | 骨架可抽 |
| Todo 落格：`due_at` 回退 `reminder_at` | `TodoCalendar.tsx:47`、`src/features/todo/todoUtils.ts:72` | 语义正确 |
| 每格 ≤3 chip + `+N` | `TodoCalendar.tsx:153`、`:232-242` | 保留（定为统一密度规则） |
| 今天高亮 / 逾期红点 / 跨月 45% | `TodoCalendar.tsx:167-176`（容器 class）、`:180`（今天数字） | 保留 |
| 点日期展开内联 day panel（TodoRow 列表） | `TodoCalendar.tsx:248-295` | 升级为统一 day panel |
| Event `list | calendar` 两视图 | `src/features/event/EventView.tsx:46,61-64` | 保留两档，日历内加月/周 |
| Event 月历只按 `start_at` 落格 | `EventView.tsx:338`、`eventUtils.ts:143` | **持续时间无呈现**（本次要解决的核心问题） |
| Event 每格硬编码 2 条 | `EventView.tsx:357` | 与 Todo 的 3 条不一致 |
| 两套独立网格、周起始日不同 | `eventUtils.ts:128`（周日起始）、`todoDates.ts:343`（周一起始） | 真实一致性缺陷，须统一 |
| 无周/日时间轴 | 两处都只有月格 | 事件 duration 无处落地 |
| all_day 语义 | `docs/schema-inventory.md:145`（start 当天 00:00、end 为结束日次日 00:00） | 跨天可算，无需新字段 |
| bill `due_at` 为 date-only | `docs/schema-inventory.md:128` | 只落日期格，不画时间块 |
| recurrence 有字段无展开器 | `docs/schema-inventory.md:79,146` | 开放问题（§12） |
| 旧裁决「砍 Todo 日历」 | `object-view-matrix.md:67,140` | 本次修订为「保留 + 统一升级」 |
| Todo 已有受控 cursor（切视图保留月份） | `TodoCalendar.tsx:20-27`（`TodoCalendarProps` 的 `cursor` / `onCursorChange`） | 提升为共享契约 |

## §3 形态选型（讨论 → 结论）

**候选**：A 只月历 / B 月 + 周 / C 月 + 周 + 日。

**结论 1：做 B（月 + 周），不做单独日视图。** 日视图的唯一增量价值是「看某天全文」，但这已被月历 day panel 覆盖（`TodoCalendar.tsx:248`）；时间是唯一日视图不可替代的维度，而它已经在周视图里按 48px/小时展开。第三档入口只增加视图条长度与学习成本，与 D5「上手难度拉平」冲突（`object-view-matrix.md:157` 的「每页展示旋钮 ≤1」）。若真实需求出现，周视图支持「滚到某日 + 缩放」，不加第三档。

**结论 2：抽一个共享 `Calendar`，event / todo / bill 三处复用。**
- 复用点：42 格月历数学、周一起始、`+N` 溢出、day panel、cursor 保留、键盘导航——全部与数据源无关。
- 变化点：每个数据源只提供「某日有哪些条目、以什么形状画」，即一个 `CalendarSource` 适配器（§11 C1）。
- 落位：`src/components/calendar/`（**不放 `src/components/shared/`**）。理由：D5 已把 `shared/` 定义为「全局骨架（标题/元数据/关系/操作条）」，且该目录由骨架任务掌控；日历是专项能力，独立目录可并行开发不冲突。

**结论 3：与「≤2 视图 + 统一骨架」的对齐方式。**
- Event 维持 `list / calendar` 两视图（`object-view-matrix.md:74` 不变）；**月/周是日历视图内部的一档切换，不是第三个视图**（视图条不动，日历标题栏内切换）。
- Todo 恢复 `list / board / calendar` 三视图。修订 `object-view-matrix.md:67,140`：当时砍的理由是「日历与 Event 月历重复」——那指的是**两个各自实现的糟糕重复**；抽成共享组件后，重复从「实现」降为「配置」，砍的前提消失，因此改为**保留，并接入共享 `Calendar`**（正好落 `object-view-matrix.md:157` 第 3 条「挂进共享组件」的应选路径）。
- `object-view-matrix.md` §3.4 第 2 条「不给无时间语义的配方生成日历」保持不变：自定义配方仍只有 `list / table`。

## §4 对象在日历上的视觉语法（清晰区分，不花哨）

光格 token 硬约束：零阴影、1px 分隔、圆角分级 2/6/12（`visual-identity.md:39,42-50`）。**区分靠形状 + 图标 + 文字，颜色只做辅助**（色盲可辨，且不违背 `quiet` 层）。

| 对象 | 形状 | 图标 | 文字 | 颜色 |
| --- | --- | --- | --- | --- |
| event（有时刻） | 时间轴块，高度 ∝ 时长，圆角 2，左缘 2px 竖条 | `Clock` | 标题 + `15:00–17:00`，次行地点 | 竖条 `accent`，块底 `accent-soft` |
| event（`all_day`） | 月格顶部整宽条，高 16px，跨天连续横跨 | `CalendarDays` | 仅标题 | `accent-soft` 更浅一档 |
| todo（有 `due_at`） | 前沿小圆点 + 单行文本 | 无（圆点即语义） | 标题；完成态划线 | 圆点按优先级，复用 `TodoCalendar.tsx:238-244` |
| todo（逾期未完成） | 同上 + 行首 1px 左侧红条 | — | 不划线 | `status-danger` |
| bill（`due_at` 到期日） | 圆角 6 徽标，1px 边，不占块位 | `Wallet` | `¥145 到期` | `line` 边 + `ink` 字（不抢主视觉） |
| reminder（`reminder_at`） | 日格右上 3px 点 | — | `title="这一天有提醒"` | `ink-muted` |
| 已归档过期 event | 同 event 形，褪到 45% | — | 标题保留（不删） | `muted` |

补充规则：同一格里 event 永远在 todo 之上（时间精度更高），bill 徽标每格最多 1 个（多张账单只显示总额与 `+N`）。

## §5 月历格内密度规则

- 每格最多 **3 行**（`TodoCalendar.tsx:153` 定为全局规则，Event 的 2 行 `EventView.tsx:357` 收敛到 3）。
- 行序：全天条 → 有时刻 event（按 start 升序）→ todo（未完成优先、优先级降序，沿用 `TodoCalendar.tsx:53-65` 排序）→ bill 徽标。
- 溢出：第 4 条起折叠为 `+N` 行（现有 `TodoCalendar.tsx:232` 样式），点击展开 day panel 而非跳页。
- 点击语义：点**日期数字**→ day panel（当日全对象列表，按对象类型分组，复用 `TodoRow` 与 Event 行的 compact 形态）；点**条目**→ 进对象详情（`onSelect`）。两者不合并。
- 今天：`accent` 实心数字（`TodoCalendar.tsx:180-190`）；跨月：45% 透明；周末不做色差（避免与「逾期/可用」信号打架），靠列位置识别。
- 格高维持 `min-h-[76px] sm:min-h-[92px]`，确保 3 行 + 溢出行的手感。

## §6 周视图时间轴

- 结构：7 列 × 24 小时，小时高 48px；顶部 24px 全天条带（放 `all_day` event 与 bill 徽标）；左侧 40px 小时刻度；当前时间 1px `accent` 横线 + 圆点。
- 块几何：`top = (startMinutes/60)*48`，`height = (durationMinutes/60)*48`，**最小高 22px**（低于则内容单行省略时间、只留标题，`title` 属性补全）。
- 短事件（15min）：高 12px 不足读 → 提升到 22px 并允许向下溢出 10px，块内只显示标题；若下方 10px 内已有块，则改为「标签式」画在时间线右侧（`15:00 站会`）。
- 重叠：按列贪心分配轨道，最多 3 轨并排（每轨 ≥ 33% 宽）；4 轨以上合并为「块栈」，显示首条 + `+N`，点击进 day panel。
- 跨天 event：本周内跨天 → 按日期切片，每列画一段，段尾加「→」符号表示延续；超出本周 → 第一段加「←」、最后一段加「→」。
- **拖拽不做**（§0 原则 2）：块只读，点击进对象详情；改期通过 composer 一句话（「把会议改到4点」）。阶段 2/3 才评估拖拽（§11）。

## §7 交互与可达性

- 键盘：`←/→` 切月/周（月历内切月，周视图内切周），`T` 回今天，`Enter` 进对象，`Esc` 关 day panel / 返回。`/` 不进日历（页内搜索属列表视图）。
- 焦点：日历容器 `role="grid"`、行 `role="row"`、格 `role="gridcell"`；格内每个 chip 是独立 `button`（`TodoCalendar.tsx:206` 已可聚焦），不把整个日历塞成单一 tab stop。
- 读屏播报（**升级现有简版** `TodoCalendar.tsx:166` 的「N 项待办」）：月格 `3月5日，周三，2 个事件、1 个待办、1 笔账单到期`；周块 `14:00 到 15:00，和张三开会，会议室A`。切月结果用 `aria-live="polite"` 播一次（`2026 年 3 月，共 18 个事件、23 个待办`），不逐块播报。
- `prefers-reduced-motion`：所有块进出/位移改瞬时（沿用现有 `sg-todo-enter` 的降级约定）。

## §8 AI 代劳在日历上的表现（owner 追加原则 3）

日历上所有「变化」都必须是**用户一句话的结果**，且与结果条同步可见：

| 用户说了 | 日历即时反应 | 与结果条的关系 |
| --- | --- | --- |
| 「明天下午3点和张三开会」 | 明天列/格出现块，180ms 生长动画（reduced-motion 直接显形） | 同一瞬间出现结果条「已加到 3月6日 15:00–16:00 · 撤销」 |
| 「把会议改到4点」 | 旧位置块下沉、新位置块升起（各 180ms），块上时间文字即时更新 | 结果条「已改到 16:00 · 撤销（30s）」 |
| 「取消明天的会」 | 块褪到 20% 并划线，30s 后移出 | 结果条「已取消 · 撤销（30s）」 |
| 撤销/拒绝 | 块回弹到原位置，无二次确认 | 复用 UndoBatch，不新增弹窗（D3 精神） |
| 每日结算 / 过期归档 | 过期 event 褪到 45%、不清除；reminder 点保留；不新增「已过期」区块 | 不产生新通知，与「今日推进」安心条同源 |

实现约束：改判只在块上做视觉过渡，**点击进详情仍是唯一重编辑路径**；任何「新建日程」按钮只保留为无语境时的兜底（不主动引导，§0 原则 1）。

## §9 性能与实现约束

- 零新依赖：纯 CSS `grid`（`grid-cols-7`、绝对定位块）+ 现有 token，不用日期库、不引入拖拽库。
- 渲染预算：1000 事件/月 → 一次 `useMemo` 建 `Map<dayKey, Item[]>`（复用 `TodoCalendar.tsx:44-66` 模式），**禁止每格 `filter`**（现 `EventView.tsx:338` 每格调 `eventsOnLocalDay`，42 格 × N 次全量扫描；42×1000 次比较是当前实现的主要风险点）。
- 可见范围过滤：只把当前 cursor 覆盖的 42 天（月）或 7 天（周）内条目送进 grid；周视图块按分钟整数索引，重叠轨道计算在纯函数里（可单测）。
- 光标保留：`cursor: { year, month }` 提升为共享 prop（现 `TodoCalendar.tsx:10-14` 已有），月↔周↔列表切换不回今天；`animationKey` remount 不重置 cursor。

## §10 契约与裁决对齐检查

| 契约 | 检查结论 |
| --- | --- |
| composer 恒底（§4.4） | 日历是内容区成员，自身 `min-h-0` + 内部滚动，不把 composer 挤出视口 |
| 关键信息区固定 | 日历标题栏（月份 + 切档 + 今天）固定，仅网格滚动 |
| 页面骨架固定、只有内容区滚 | 月历高度随容器自适应，不引入整页滚动 |
| D1–D5 | 不违：无新增页面级旋钮（D4）、沿用公共骨架与视图条位置（D5）、月/周切换在日历内部 |
| `object-view-matrix.md` | 同步修订 §2.1 Todo 行与 §3.3 第 2 条（见下） |
| 零新依赖 / 光格 token | 只用 CSS grid + `--sg-*`，零阴影零渐变 |

## §11 实施清单（9 条，可并行）

| # | 任务 | 文件:行落点 | 预估行数 | 验收标准 |
| --- | --- | --- | --- | --- |
| C1 | 抽取共享 `Calendar` 外壳 + `CalendarSource` 适配器契约（`itemsOn(dayKey)` / `renderChip` / `dayPanelRow`） | 新建 `src/components/calendar/Calendar.tsx` ~180 | ~180 | Event 与 Todo 都用同一外壳；`buildMonthGrid` 与 `buildMonthCells` 只留一份（周一起始） |
| C2 | 统一月历数学与 cursor 契约，删重复网格 | `src/features/todo/todoDates.ts:337,343`（保留）、`src/features/event/eventUtils.ts:121-141`（改为委托） | −40 | 周起始日一致；`eventUtils` 不再自带网格；单测覆盖 42 格与跨年 |
| C3 | Todo 接入共享 Calendar（恢复 3 视图，修 `object-view-matrix` 裁决） | `src/components/todo/TodoCalendar.tsx:1-297`（薄化为适配器）、`src/features/TodoView.tsx:93,451-460` | −120 | 待办日历行为零回归（3 条 + `+N`、day panel、逾期红点） |
| C4 | Event 月历接入 + 每格 3 条 + 全天条（跨天横跨） | `src/features/event/EventView.tsx:258-448`（`renderCalendarView`） | −180 | 月历显示持续时间线索；跨天全天事件横跨多日；`+N` 与 Todo 同规则 |
| C5 | Event 周视图（时间轴 0–24h，块高∝时长，重叠 ≤3 轨，最小高 22px，当前时间线） | 新建 `src/components/calendar/WeekGrid.tsx` ~220 + 纯函数 `src/features/event/weekLayout.ts` ~120 | ~340 | 15min 事件可读；1000 事件/月首屏 < 100ms（本地测）；reduced-motion 无动画 |
| C6 | bill 到期徽标 + reminder 点标记接入月格/周顶部条 | 新建 `src/components/calendar/CalendarMarks.tsx` ~60；`BillView.tsx:104`（读 `due_at` 派生） | ~80 | 账单不抢主视觉；每格最多 1 徽标 + `+N` |
| C7 | AI 代劳的日历表现（新建/改期/取消的块过渡 + 与结果条同步 + 30s 撤销回弹） | 新建 `src/components/calendar/calendarTransitions.ts` ~50；结果条调用点 `src/features/event/scopeHandler.ts` | ~90 | 一句话后块出现/移动/褪色；撤销回弹；不引导弹窗 |
| C8 | 可达性（键盘 `←/→/T/Enter/Esc`、读屏播报词、`aria-live` 切档、焦点环） | `Calendar.tsx`、`WeekGrid.tsx` 内联 | ~70 | 键盘可走完月历与周视图；播报含对象类型计数；无 tab 陷阱 |
| C9 | 测试与文档同步（网格/重叠/溢出单测、修订 `object-view-matrix.md` §2.1 Todo 行与 §3.3-2、引用 D6） | 新建 `src/components/calendar/*.test.ts` ~200；`docs/frontend/object-view-matrix.md:67,140` | ~220 | `pnpm check` 全绿；matrix 中「砍 Todo 日历」条目消失，改为「保留 + 共享日历升级」 |

**阶段划分**：**阶段 1 = C1–C4 + C6–C9**（只读 + 点进详情 + 一句话代劳）；**阶段 2（可选）= 拖拽改期/改时长**（`WeekGrid.tsx` 增量 ~120 行 + 落库 patch，须先确认 owner 是否接受「手动编辑作为逃生阀」）；**阶段 3 = recurrence 展开器接入**（依赖 core 新增纯函数，见 §12）。

## §12 开放问题（留待 grill 拷问）

1. **recurrence 无展开器**：schema 有 `recurrence`（`docs/schema-inventory.md:79,146`）但 core 无展开函数。日历上重复事件画「只画本次 + `Repeat` 图标」会误导用户（以为只有一次），画「虚线预测未来」又需要新纯函数。倾向：先画本次 + `Repeat` 图标 + 备注「重复未展开」，展开器进阶段 3。
2. **时区与跨天边界**：库内为 ISO 带时区（`docs/schema-inventory.md:144`），日历按本地日切片；跨时区旅行/夏令时切换日出 23/25 小时，需要显式决定「按本地墙钟还是按绝对时长画块」。
3. **大量 overdue 的降噪**：逾期路 todo 用红条逐条标记，若一个月积累 60 条逾期，红条会淹没有效信息。是否设「逾期聚合到 day panel、格内只留一个计数」的阈值（如 >5 条降噪）。
4. **bill 与 event 抢视觉**：账单徽标在格内位置（顶部 vs 底部）未定；若同格既有全天条又有账单，顶部条密度上升。
5. **周视图窄屏**：7 列 × 48px 小时在 375px 宽下每列仅约 47px，块内文字几乎不可读——是否窄屏降级为「3 日视图」或「日列表 + 时间刻度」（与 §0 只做两档的结论有摩擦，需 owner 裁决）。

---

**跳过了什么**：未改任何业务代码、未跑 `pnpm check`、未做真机读屏与性能实测。
**风险**：恢复 Todo 日历视图会触及 `docs/qa/` 中既有「2 视图」断言；C1 抽取需保证 Event 与 Todo 的 `+N`/day panel 行为零回归，落地时须同步 `docs/object-ui-contract.md` §7。
