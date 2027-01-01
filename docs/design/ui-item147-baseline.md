# DataView 阶段 0 · 独立验收基线（item 147，先冻结脚本后修）

> **独立验收方产出**：本文件只冻结验收脚本与红灯基线，**不含任何修复实现**；不改 `src/`、既有测试、`design.md`、`docs/design/architecture-v3.md`。
> 基线：`main beaa1b4`（v3.0 阶段 6B 合并后）。证据：`docs/design/ui-item147-baseline-shots/`（每脚本 `metrics.json` + 截图，汇总 `summary.json`）。
> 依据：`docs/design/dataview-quality-audit-v2.md`（§1–§6、§7 阶段 4、附录）、`docs/design/design.md`（§4、§21、§23、§24、§26、§31）、`git show 1fa6bba` 旧对象视图实现。

---

## 1. 脚本清单与用法

| 脚本 | 冻结主题 | 输出目录（默认） |
| --- | --- | --- |
| `scripts/verify-v3-viewset-cdp.mjs` | 默认视图集合 & 可增删 & 旧数据迁移 | `docs/design/ui-item147-baseline-shots/viewset/` |
| `scripts/verify-v3-fields-cdp.mjs` | 字段完整性（出口矩阵）+ 搜索 + 旧偏好键别名 | `docs/design/ui-item147-baseline-shots/fields/` |
| `scripts/verify-v3-group-cdp.mjs` | 分组生效（table/list/gallery）+ 折叠 + 移动卡片 + feed/timeline 口径 | `docs/design/ui-item147-baseline-shots/group/` |
| `scripts/verify-v3-align-cdp.mjs` | 逐单元格对齐（1440×900 / 1024×640）+ Notion 表交互 | `docs/design/ui-item147-baseline-shots/align/` |
| `scripts/verify-v3-typography-cdp.mjs` | 字体统一实测（字号/字重/字距/行高/同角色/输入框/占位符/katex） | `docs/design/ui-item147-baseline-shots/typography/` |

**共享库**（`scripts/acceptance/`）：

| 文件 | 职责 |
| --- | --- |
| `contract.mjs` | **冻结契约单一事实来源**：对象目录 / 默认视图集 / 字段清单与出口 / 对齐矩阵 / 排版登记表 / 必需 DOM 钩子（`DOM_CONTRACT`） |
| `harness.mjs` | 独立端口 + 隔离 `SHIGUANG_DATA_DIR` 启动 `server.js`（缺失自动 `pnpm build`）、headless Chrome + CDP、可见作用域 evaluate、断言记录器、截图、`metrics.json`、`--fail-baseline` |
| `seed.mjs` | 仅写隔离实例的验收种子（9 内置对象 + 自定义「书单」全字段类型 + 辅助自定义「纯文本清单」无状态字段）；含任务产物/日志/权限、剪藏 key_points×10、视觉 `payload.text`、跨月 captured_at、账单周期、生日/今日日程、自定义数字/布尔/枚举/日期/非 string array |
| `styleScan.mjs` | 共享样式扫描（按签名聚合 + 上下文 + 文件猜测）、`analyzeScan` / `tagViolations` / `roleViolations`、composer / katex / 占位符专用探针 |
| `run-all.mjs` | 顺序执行 5 份脚本并写 `summary.json`（`--strict` = 有失败非零；`--only viewset,fields` 可选子集） |

**用法**：

```bash
pnpm build
# 单脚本（红灯基线：只报告不非零）
node scripts/verify-v3-viewset-cdp.mjs --fail-baseline
# 单脚本（验收：有失败即非零退出）
node scripts/verify-v3-fields-cdp.mjs
# 一键全部（基线）/ 严格验收
node scripts/acceptance/run-all.mjs
node scripts/acceptance/run-all.mjs --strict
# 可选：--out <dir>（截图 + metrics.json），--base-url <隔离实例>（复用已起隔离服务；仍只读写该隔离实例）
```

约束：每个脚本独立端口（4100–4699 随机）+ `mkdtemp` 隔离 `SHIGUANG_DATA_DIR` + 独立 Chrome profile/CDP 端口，**不触碰 3000 预览与 `~/.shiguang/data`**；`--fail-baseline` 只报告不非零退出（默认有失败即 `exitCode=1`）。

---

## 2. 冻结的验收契约（实现 worker 需满足的接口）

脚本只读 `scripts/acceptance/contract.mjs`（不读 `src/`）。契约要点：

### 2.1 默认视图集合（`OBJECTS[].defaultViews`）

| 对象 | 默认视图集 | 默认激活 |
| --- | --- | --- |
| 待办 / 任务 / 灵感 / 账单 / 日程 / 联系人 / 剪藏 / 自定义（书单） | `['table']` | `table` |
| 笔记 | `['list', 'gallery']` | `list` |
| 视觉 | `['gallery']` | `gallery` |

- 标签数 ≤ 2；灵感 `graph` 为唯一允许的额外标签例外；任何未请求的 `board / gallery / list / feed / timeline` 标签即 fail。
- 「+ 新增视图」仍提供 6 类型；无状态/枚举字段对象（纯文本清单）`board` 置灰 + 说明；新增视图可重命名 / 可删除 / reload 持久化；默认视图也可删除，但仅剩 1 个时删除禁用 + 提示含「至少保留 1」。
- 旧数据迁移：`data_views_v2` 旧 6 内置 → 与目标默认集不等且**未改过**的内置视图不出现；被改过（fields/sort/filter/collapsedColumns/cardSize 等）的保留为**可删**迁移视图；旧 `shiguang_columns_*` / `shiguang_board_*` / `shiguang_sort_*` / `shiguang_view_*`（`note card→gallery`、`media grid→gallery`、`todo list→table`）别名生效；迁移幂等。

### 2.2 字段清单与出口（`FIELD_CONTRACT`）

每个对象列出「应有字段清单」（合并审计 §2.2 与 `git show 1fa6bba` 旧实现 + 目标恢复清单），每项声明出口：

- `config`：字段配置面板（`[data-field-config-row]`）**且**全展开后表格列（`th[data-column-key]`）可见；
- `filter`：筛选面板字段下拉（`[data-filter-field]` option，含派生 optgroup）；
- `any`：config / filter 任一可达（审计 §2.2 中「spec 字段未进新 schema/filter」的待恢复字段以此口径冻结，避免把系统/长文强塞成列）；
- `defaultVisible`：owner 点名可见字段不得被 `defaultHidden` 隐藏（待办 `tags`；任务权限/产物/日志/更新时间；日程 `priority/start_at`；剪藏 `progress` 等；自定义全部字段含非 string array `numbers`）。
- 派生筛选：待办 `overdue` 需 3 态选项 `overdue/upcoming/none`；日程 `time_bucket` 需 `today/upcoming/past`；其余 `has_ocr/has_excerpt/has_tags/upcoming_celebration` 至少可选。
- 搜索命中矩阵（脚本实测）：任务产物名/日志/权限；剪藏第 2、10 个 key_point；视觉 `payload.text`；账单 `每月`；自定义数字/布尔/枚举/日期/非 string array 元素；待办 notes；日程 notes/content；笔记 aliases；灵感 trigger_context；联系人组织。
- 旧偏好键别名：`shiguang_columns_{task,bill,idea}` 真实旧键（`permission/updated/cycle/due/summary/trigger`）→ 列顺序保留；v2 旧筛选键 `permission → permission_scope` 迁移后保留并生效（badge=1、只 1 行）。

### 2.3 分组口径（`verify-v3-group`）

- 矩阵：待办 table/list/gallery（status/priority）、账单 table（billing_cycle/status）、视觉 gallery/table（review/media_kind）、联系人 table（category/status）、自定义 table（genre）、日程 table（time_bucket/status/priority）、任务/灵感/剪藏 table、笔记 list。
- 断言：控件不被 `writable:false` 禁用、选项含目标字段；分组头出现、分组齐全、**组内行数 = 数据量且组头计数一致**；折叠按钮 `[data-group-toggle]` + `aria-expanded` 切换、行隐藏/恢复、reload 持久化；移动 390×844 表格卡片同样分组；feed/timeline 分组控件为「禁用 + 可见说明」或已支持分组（二选一）。

### 2.4 对齐矩阵与表格交互（`verify-v3-align`）

- 对齐矩阵（`ALIGN_BY_KIND`）：`text/longtext/enum/priority/status/tags/refs/url` 左；`number/money/percent/progress/date/datetime/time/subtasks` 右 + `tabular-nums`；`bool/操作/选择` 居中；**表头与单元格同对齐**（`th/td` 的 `text-align`、`data-column-align`、wrapper `justify-content` 一致）。
- 对象 × 双视口（1440×900 / 1024×640）逐列测量：表头文本起点 vs 单元格内容起点（左比 left、右比 right、中比 center，差 ≤1px）；行高 36 / 表头 34（compact 32/32）；占位符 `—` 字号/行高 == 同列实值；日期列 `scrollWidth ≤ clientWidth` 不截断；表宽 == 容器宽 或 有横向渐隐提示（`[data-dataview-hscroll-hint]`）；列线 1px 且 alpha ≥ 0.65；`<tr data-drag-row>`；行手柄 hover/focus opacity=1；表头 sticky（可滚时滚动后 th.top == 容器 top）；`canReorderRows=false`（排序/分组）标题 x 不跳动 ≤1px，默认态标题起点 ≥ 24（gutter 固定）。
- Notion 交互（待办可写；账单 status 只读字段）：选择列（`[data-selection-col]` / `[data-select-all]` / `[data-row-select]` / `[data-selection-count]` / `[data-selection-clear]`）全选 indeterminate、选 2 显示已选 2、Ctrl/Cmd 追加、Shift 范围、全选、清除；表头 hover 菜单（`[data-column-menu]` + `[data-column-action]`：`sort-asc/sort-desc/hide/group/fields/autofit`，隐藏列/按此列分组生效）；单元格右键菜单（`[data-dataview-context-menu]` + `[data-context-action]`：`open/copy/hide/group/sort`，Esc 关闭 + 焦点归还单元格，打开详情成功）；inline 编辑（双击可写 status 进入 `[data-cell-editor]` 并提交持久化、Esc 取消、Enter 键盘进入、只读账单 status 不进入编辑）；`+ 新建行`（`[data-dataview-new-row]`）打开弹窗、分组时预填 groupBy 值；分组行折叠。

### 2.5 排版登记表（`TYPOGRAPHY_RULES`，对齐 §21 + 审计 §5.3）

- 字号 ∈ `{11,12,14,16,18,20}`；字重 ∈ `{400,500,600}`（品牌「拾光」700 白名单）；字距 0（uppercase 微标签 ≤0.02em）。
- 行高登记：11→`{14, 11(mark)}`；12→`{17, 16.8, 16.2, 13.2, 18, 19.2}`（日历/Markdown 登记例外）；14→`{24, 23.8, 21, 21.7}`；16→`{24, 22.4, 23.2, 21.6}`；18→`{24, 21.6}`；20→`{28}`；未登记值即违规（含 12/20、14/20、14/22.75、16/26 等）。KaTeX 内部排版节点（scriptlevel/相对 em 字号 + 1.2 行高）不进全站字阶/行高扫描，由专用 `KATEX_PROBE` 断言「`.katex` 根绝对档 ∈ 六档」覆盖（Item 161 口径校准）。
- tag 11/14（桌面与手机均不得被断点覆盖行高）；AI 输入框桌面 14/24、手机 16/24（记录页 full + 对象页/移动 FAB Sheet bottom 一致），placeholder 同字号；卡片/列表/看板首行标题 14/500、表格主列标题 14/500（仅标题单元格正文；`[data-title-badge]` / `[data-title-leading]` / `[data-title-check]` / ContactAvatar 等标题 hooks 按各自角色规范，Item 161 口径校准）、对象总览卡内不得出现 16（卡标题 14/500）；按钮 28 高 = 12/17/500、32/34 高 = 14/24/500（排除 menu item / tab）；占位符 `—` 字号/行高 == 同列实值；`.katex` 绝对档 ∈ 六档（14.84 判违规）。
- 覆盖表面（38 个 stop）：记录页桌面/手机、对象总览、9 对象 + 自定义默认视图+页头、待办六视图、字段配置浮层、视图标签菜单、待办抽屉、笔记内容页（Markdown + code + katex）、日历月/周/右栏、设置页桌面/手机、移动卡片 + Sheet + AI 输入 Sheet + 搜索框 + 移动日历 + 笔记移动。

### 2.6 冻结的 DOM 钩子（缺失 = fail，不崩溃）

已存在（Item 134–143）沿用：`[data-dataview]` / `[data-dataview-tab]` / `[data-dataview-tab-add]` / `[data-dataview-create-panel]` / `[data-create-view-type]` / `[data-dataview-toolbar-btn]` / `[data-dataview-group]` / `[data-field-config-row]` / `[data-field-visible]` / `[data-dataview-header] th[data-column-key][data-column-align]` / `td[data-cell-key][data-column-align]` / `[data-dataview-row]` / `[data-drag-handle]` / `[data-dataview-group-row]` / `[data-dataview-search]` / `[data-filter-field]` / `[data-filter-add]`。

目标形态需新增（脚本已断言；实现 worker 必须提供，命名已冻结在 `contract.DOM_CONTRACT`）：

| 钩子 | 用途 |
| --- | --- |
| `tr[data-drag-row]` | 行手柄 hover 规则命中 `<tr>`（当前只命中 `th`） |
| `[data-dataview-group-header="<value>"]` + `[data-group-toggle]`（`aria-expanded`） | table/list/gallery 统一分组头与折叠按钮（table 可同时保留 `data-dataview-group-row`） |
| `[data-dataview-hscroll-hint]` | 表宽超容器时的横向渐隐/滚动提示 |
| `[data-selection-col]` / `[data-select-all]` / `[data-row-select="<id>"]` / `[data-selection-count]` / `[data-selection-clear]` | 行选择列 + 全选 indeterminate + 已选计数 + 清除 |
| `[data-column-menu]` + `[data-column-action="sort-asc\|sort-desc\|hide\|group\|fields\|autofit"]` | 表头 hover 菜单 |
| `[data-dataview-context-menu]` + `[data-context-action="open\|copy\|hide\|group\|sort"]` | 单元格右键菜单（`role="menu"`，Esc 关闭并归还焦点到单元格） |
| `[data-cell-editor]` | inline 编辑容器（仅 writable 字段；双击 / Enter 进入，Enter/失焦提交，Esc 取消） |
| `[data-dataview-new-row]` | 表格 `+ 新建行`（打开 `ObjectFormModal`，分组时预填 groupBy 值） |
| `[data-dataview-group-hint]`（或 toolbar 内可见文字） | feed/timeline 不支持分组时的**可见**说明（不能只给 title） |

---

## 3. 当前 main（`beaa1b4`）红灯基线结果

命令：`pnpm build && node scripts/acceptance/run-all.mjs`（`--fail-baseline` 只报告）。汇总：`summary.json`。

| 脚本 | 总断言 | pass | fail | 截图 | 结论 |
| --- | ---: | ---: | ---: | ---: | --- |
| viewset | 81 | 36 | **45** | 34 | 红灯 |
| fields | 52 | 22 | **30** | 24 | 红灯 |
| group | 47 | 22 | **25** | 26 | 红灯 |
| align | 242 | 57 | **185** | 8 | 红灯 |
| typography | 53 | 45 | **8** | 36 | 红灯 |
| **合计** | **475** | **182** | **293** | 128 | 全部红灯 |

> 明细见 `docs/design/ui-item147-baseline-shots/<key>/metrics.json`（每条断言 `ok/detail` + 截图索引 + 原始测量 `extra`）。

### 3.1 viewset（45 fail）失败要点

- **默认视图给多了（P0，10 对象全中）**：实测全部对象标签 = `[table, board, gallery, list, feed, timeline]`（灵感另加 `graph`）；笔记默认激活 `table` 而非 `list`；视觉虽默认激活 `gallery` 但 6 标签齐；标签数 6（灵感 7）> 2；出现未请求的 `board/gallery/list/feed/timeline`。
- **删除守卫**：仅剩 1 个的语义错位（现为「内置视图不可删除」，非「至少保留 1 个」）；默认视图 `table` 删除被禁用（`内置视图不可删除`），无法满足「默认视图可删 + 至少留 1」。新增/重命名/删除自定义视图 / reload 持久化 / board 置灰（纯文本清单）已通过。
- **旧数据迁移**：用户排序 / 筛选 / 字段配置 / 看板折叠列保留已通过；但旧 6 内置**未收敛**（`gallery/feed/timeline` 等未改内置仍占标签）；被改过的 `board` 仍不可删（`内置视图不可删除`）；旧 `shiguang_view_todo=list` 落到已存在的 `list` 标签（未回退 `table`）；笔记仍 6 标签（未收敛 `list+gallery`）；视觉未收敛为单 `gallery`；刷新后仍保留 6 标签（迁移不幂等收敛）。

### 3.2 fields（30 fail）失败要点

- **defaultHidden 越权**：待办 `tags` 默认未勾选；日程 `priority` / `start_at` 默认未勾选；剪藏 `progress` 默认未勾选；自定义非 string array `numbers` 整列缺失（`customFieldFromProperty` 返回 null）。
- **字段清单缺口（config/table/filter 出口矩阵）**：待办缺 `started_at/completed_at/cancelled_at/reminder_at/recurrence_rule/location`；任务缺 `completed_at/reminder_at/requested_by/estimate_minutes/runtime/approval_reasons/error_message`；笔记缺 `content/key_points/media_refs/cover_ref/render_mode/reviewed_at/reminder_at/reading_minutes/last_edited_at`；账单缺 `currency`；日程缺 `end_at/key_points/media_refs/captured_at/reviewed_at/recurrence_rule`；联系人缺 `avatar_ref/is_self/nicknames/anniversaries/content`；剪藏缺 `key_points/reviewed_at`；书单缺 `numbers`。
- **派生筛选**：待办 `overdue` 仍是布尔「是/否」（期望 3 态 `overdue/upcoming/none`）；日程 `time_bucket` 选项探针未取到（期望 `today/upcoming/past`）。
- **搜索**：任务产物名/日志/权限 0 命中；剪藏第 2/10 key_point 0 命中；视觉 `payload.text` 0 命中；自定义数字/布尔/枚举/日期/非 string array 0 命中；日程 notes 0 命中（标题/正文/待办 notes/笔记 aliases/灵感触发场景/联系人组织命中已通过）。
- **旧偏好键别名**：`shiguang_columns_{task,bill,idea}` 真实旧键写入后 reload 列顺序未按旧顺序（旧键被静默丢弃/新键回退 schema 顺序）；v2 旧筛选键 `permission` 被 sanitize 丢弃（badge=null、未过滤仍 3 行）；旧隐藏项保留通过。

### 3.3 group（25 fail）失败要点

- **只读对象分组被误杀**：账单（status/billing_cycle）、联系人（category/status）、日程（time_bucket/status/priority）、自定义（genre）分组下拉 `disabled=true`（title「该对象无可用状态/分类字段」）；视觉 `media_kind` 不在选项（选项仅 `review`）。
- **视图不消费 groupBy**：待办 list/gallery、视觉 gallery、笔记 list 设分组后无分组头（`groups=[]`）；笔记 list 同；table 分组（待办 status/priority、视觉 review、剪藏 review、任务/灵感）分组头/计数已通过。
- **折叠全缺**：分组行无 `[data-group-toggle]`/`aria-expanded`，点击无效；reload 持久化无从验证。
- **移动卡片**：390×844 `[data-dataview-table-cards]` 可见但卡片平铺（`groups=[]`）。
- **feed/timeline**：分组控件仍可操作但无任何分组（死控件），也无可见禁用说明。

### 3.4 align（185 fail）失败要点

对象 × 双视口（1440×900 / 1024×640，各 10 对象）逐列测量。已通过：行高 36 / 表头 34、compact 32/32（全部对象）；占位符字号一致（8/10 对象，2 对象列不匹配：见 metrics）。

失败项（每个视口每对象均中）：

| 断言 | 实测 |
| --- | --- |
| 逐列对齐矩阵 | `th` 写死 `text-align:left`（右对齐列 th 也为 left）；`td` computed `text-align:start`；`center` 分支未实现（bool 列 still left）；wrapper justify 与 kind 不一致的列（左右列）|
| th 表头文本起点 == td 内容起点 | 非首列表头左缘比单元格右移 ~16–29px（隐形列拖拽手柄占流）；标题列表头 12px vs 行内 40px（行手柄占流）→ diff 28px；1024 同样 |
| 日期列不截断 | 待办 `due_at`、视觉 `captured_at`/`updated_at`、剪藏 `captured_at`/`updated_at`、日程 `start_at`/`updated_at`、账单/联系人/自定义 `updated_at` 全列 `scrollW≈135 > clientW≈108–116`（省略号截断） |
| 表宽 == 容器宽 或渐隐提示 | 窄表（待办等）`tableW < wrapClientW`（未铺满）；超宽表（剪藏/日程/视觉等）`tableW > wrapClientW` 且无 `[data-dataview-hscroll-hint]` |
| 列线可见（alpha ≥ 0.65） | `th border-line/60`（alpha 0.6）、`td border-line/40`（alpha 0.4）均低于阈值 |
| `<tr data-drag-row>` 存在 | 行 `<tr>` 无 `data-drag-row`（仅 `th` 有）→ CSS hover 规则不命中行手柄 |
| 行手柄 hover/focus opacity=1 | 实测 hover/focus 后仍 `opacity:0`（手柄在标题格内且规则不命中） |
| 表头 sticky | `position: relative`，无 sticky |
| 标题 x 不跳动 | 默认态标题 x=137（含行手柄），排序/分组后 109 → 差 28px |
| Notion 交互（21 fail + 1 pass） | 选择列/全选/已选计数/Ctrl-Cmd 追加/Shift 范围/清除全部缺失（`selectionCols=0`）；表头 hover 菜单缺失；右键菜单缺失；双击/Enter inline 编辑缺失（`[data-cell-editor]` 无）；`+ 新建行` 缺失；分组行折叠缺失；仅「只读字段双击不进入编辑」通过（因编辑器整体未实现） |

### 3.5 typography（8 fail）失败要点

- 表面覆盖 38 stop 全部可达（记录页/总览/10 对象默认+待办六视图/字段配置浮层/标签菜单/待办抽屉/笔记内容页/日历月周三态/设置桌面+移动/移动卡片+Sheet+AI Sheet+搜索+日历）。扫描元素数见 `metrics.json > scansSummary`。
- 通过：字重集合、字距、占位符字号（待办/账单/日程）、卡片/列表/看板标题 14/500、表格主列标题 14/500、总览卡不出现 16、katex 探测可达、AI placeholder 字号 == 实值。
- 失败：
  1. 字号越档：`.sg-md .katex` computed 14.84px（`1.06em` 相对字号）；
  2. 行高越登记表（39 组）：对象总览卡 `14/20`（`leading-5`）；tag `11/16.8`；联系人生日提示 `12/20`；AI 输入框 `14/22.75`（`leading-relaxed`）；以及扫描到的其他未登记组合（详见 `metrics.json > violations.badLineHeight`）；
  3. tag 11/14（桌面）：`.sg-tag` 行高 16.8；
  4. tag 11/14（手机）：移动 `.sg-tag` 行高 15.2（断点覆盖）；
  5. 按钮档位（55 组）：28 高按钮 12/17/**400**（CaptureComposer 等）、部分 32/34 高按钮 14/24/**400** 等与「28→12/17/500、32/34→14/24/500」不符；
  6. AI 输入框桌面：14/**22.75**（应 14/24，full + bottom 一致）；
  7. AI 输入框手机：16/**26**（应 16/24，full + bottom 一致）；
  8. katex 绝对档：14.84（应 ∈ 六档）。
- 说明：`.sg-tag__mark` 11/11、日历行高、Markdown 标题/代码行高已按登记例外放行（不报违规）。

---

## 4. 后续实现完成后 · 验收命令与通过标准

```bash
pnpm build
pnpm check                      # tsc + 单测 + vite build 全绿（实现侧要求）
node scripts/acceptance/run-all.mjs --strict
```

**通过标准（全绿定义）**：

1. 5 份脚本全部 `exit=0` 且各自 `metrics.json` 的 `summary.fail === 0`（`summary.json > fail === 0`，`total === pass`）；
2. `--strict` 模式下 `run-all.mjs` 退出码为 0；
3. 截图（每脚本 `<out>/**.png`）+ `metrics.json` 重新生成并归档到 `docs/design/ui-item147-baseline-shots/`（或实现阶段指定目录）；
4. 若实现阶段确需调整冻结契约（新增/改名 DOM 钩子、放宽某条规范），**必须同步修改 `scripts/acceptance/contract.mjs` 与本文件并说明理由**（由 owner/规范维护者确认），不得通过删断言、跳过对象、改口径让脚本「变绿」；
5. 回归约束：`verify-v3-*` 每个脚本独立端口 + 隔离 `SHIGUANG_DATA_DIR`，运行期间不得读写 `~/.shiguang/data` 或 3000 端口，不得依赖固定端口。

**实现侧修复顺序建议**（与审计 §7 阶段 4 对齐，均以本基线脚本转绿为目标）：

1. 规范修订 + `types.ts` 契约扩展（`defaultViews` / `defaultHidden` 作用域 / 搜索扩展 / 分组能力 / `collapsedGroups`）；
2. 纯函数层（`dataViewModel.ts`：默认集与迁移、搜索/筛选别名、groupable/boardWritable/collapsedGroups）→ 主要让 `viewset` / `fields` 的迁移与搜索段转绿；
3. 10 个 `*Schema.ts`（defaultViews / 默认可见字段 / 恢复字段与展示扩展）→ `fields` 转绿；
4. CSS/排版（tag/kbd/markdown/katex/移动 tag 行高、AI composer leading、overview 卡行高）→ `typography` 转绿；
5. 表格核心（对齐矩阵、gutter/手柄、sticky、列线、表宽/渐隐、日期列宽、占位符、折叠）→ `align` 主体转绿；
6. 分组视图（list/gallery/board/feed/timeline 消费 groupBy + 移动卡片分组 + 只读对象分组）→ `group` 转绿；
7. Notion 交互（选择列 / 表头菜单 / 右键菜单 / inline 编辑 / `+ 新建行` / 折叠）→ `align:interaction` 转绿；
8. 最后统一 `pnpm check` + `run-all --strict` 全绿并归档截图/metrics。

---

## 5. 证据索引

- 汇总：`docs/design/ui-item147-baseline-shots/summary.json`
- viewset：`.../viewset/metrics.json` + 34 张截图（默认视图集合 / 新增面板 / 删除守卫 / board 置灰 / 旧数据迁移前后）
- fields：`.../fields/metrics.json` + 24 张截图（每对象全字段表格 / 任务搜索 / 别名迁移）
- group：`.../group/metrics.json` + 26 张截图（对象×视图×字段分组 / 折叠 / 移动卡片 / feed·timeline 控件）
- align：`.../align/metrics.json` + 8 张截图（含 1440/1024 末态、标题 x 稳定性、选择计数、右键菜单、inline 编辑、新行弹窗）
- typography：`.../typography/metrics.json` + 36 张截图（记录页/总览/六视图/抽屉/笔记 Markdown+katex/日历月周面板/设置桌面+手机/浮层/移动卡片+Sheet+AI Sheet）

> 本基线仅新增/修改：`scripts/acceptance/*`、`scripts/verify-v3-*.mjs`、本文件、`docs/design/ui-item147-baseline-shots/*`。未改 `src/`、既有测试、`design.md`、`docs/design/architecture-v3.md`；未 push。

---

## 6. Item 161 验收口径校准（脚本侧，非契约变更）

> 完整逐条裁定与前后对照见 `docs/design/ui-item161-acceptance-calibration.md`；本次只校准探针/角色识别口径，**不改 `contract.mjs`、不删断言、不降强**（总断言数保持 493）。

| 脚本 | 校准 |
| --- | --- |
| `scripts/acceptance/harness.mjs` | `hoverSelector` 落点改为「元素矩形 ∩ 视口」可视点（4px 安全边距，完全可见时等价旧中心点）；修复宽表（tableW > 2×视口）整行中心在视口外 → CDP 不派发 mousemove、`:hover` 物理不可达的探针缺陷 |
| `scripts/verify-v3-align-cdp.mjs` | 行手柄 hover 仍以整行 `<tr>` 为目标（断言 hover/focus opacity=1 不变），输出 `hoverEvidence` + 20 张真实 hover 截图；`resetTableSort()` 循环点到 `aria-sort=none`（三态循环，单次点击落 descending 并持久化）；reload 后取单元格限定桌面行 `[data-dataview-row][data-object-row=…]`（避开移动卡片 DIV） |
| `scripts/acceptance/styleScan.mjs` | `tableTitle` 仅认标题单元格正文（排除 `data-title-badge` / `data-title-leading` / `data-title-check` / ContactAvatar hooks 子树）；`analyzeScan` 将 KaTeX 内部节点计入 `katexExempt`、不进全站字阶/行高扫描（绝对值由 `KATEX_PROBE` 断言） |
| `scripts/verify-v3-typography-cdp.mjs` | 笔记内容页探针跳过行首拖拽手柄/选择等交互控件，点含标题文本的主按钮；`katexExempt` 计数写入 metrics |
| `scripts/verify-item142-cdp.mjs` | 总览卡标题/摘要行高旧期望 `14px/…/20px` → `14px/…/24px`（同步 design.md §21.1.1 / §26.3 规范唯一事实源） |

结果：`run-all.mjs --strict` **493/493 fail=0**（此前 480/493）；`verify-item142-cdp.mjs` **43 passed / 0 failed**（此前 40/3）。证据：`docs/design/ui-item161-shots/`。
