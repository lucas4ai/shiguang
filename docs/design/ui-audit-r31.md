# R31 · 拾光最新版全面审计与改进意见（item 130，只读审计）

> **基线**：本地 `main 3c212e8`（含 item 104–128：recaps、Linear 配色、design.md v2.1、正文 14px / 6 档字阶、表格紧凑与对齐 / 字体统一、右侧栏统一、日历重构与打磨、AppFlowy 六视图）。
> **审计性质**：只读。**未改任何 `src/` / `server/` 代码**；仅新增本报告与 `docs/design/ui-audit-r31-shots/` 截图 / 实测 JSON，并本地 commit。
> **审计日期**：2026-12-31（周四）；**审计基线**：`pnpm build` 产物 + 隔离实例 `PORT=3291 HOST=127.0.0.1 NODE_ENV=production SHIGUANG_DATA_DIR=E:\Project\ORCA\workspace\shiguang\.qa-audit-r31-3291`（未触碰 3000 预览与 `~/.shiguang/data`；审计结束已关闭并删除临时数据目录）。
> **种子**：`scripts/seed-item104-calendar.mjs`（17）+ `seed-item112.mjs`（8 类侧栏 + 自定义书单 spec + 长标题）+ `seed-item119.mjs`（表格样张）+ `seed-item117.mjs`（Markdown 样张）+ `seed-board-demo.ts`（8 待办 / 6 任务 / 1 笔记）+ `verify-item128-cdp.mjs` 追加的今天 2 条；共 46 对象。
> **浏览器**：headless Chrome + 原生 CDP（零依赖）。视口：1440×900 / 1440×700 / 1280×720 / 1024×640 / 768×800（日历）/ 390×844；浅 / 深色双主题。
> **证据目录**：`docs/design/ui-audit-r31-shots/`（118 PNG + `metrics.json`（日历）+ `metrics-pages.json` / `metrics-extra.json` / `metrics-final.json`）。

---

## 0. 结论摘要

**当前成熟度评级：B+（约 85 / 100）——「规范大面积达标、可按发布候选推进，但最新三块（item126 六视图、item128 右侧栏统一、移动设置）存在可见缺陷与一致性缺口」，修完 P0 后可到 A- 发布级。**

**最关键的 3 个问题**

1. **AppFlowy 六视图数据呈现未收口（P0-1）**：自定义「网格 / 列表 / 画廊 / 看板」直接显示原始枚举、原始 ISO 时间，网格的「子任务」列显示 `[object Object]`（仅笔记 / 自定义对象传入了富列）；时间线条目标题只有 12px。新功能观感与原生表格割裂。
2. **右侧栏 §10.8「统一」未真正落地（P0-2）**：默认 400px 抽屉 < 460px 两列阈值 → 账单 / 日程 / 联系人 / 书单抽屉**全部字段**退化为「label 上置 + 行高 54–56px」，规范要求的 label 76 列 / 行 32 名存实亡；待办抽屉内「状态」label 76 左置而「截止 / 提醒」走 `sg-detail-prop--stack` label 上置（同款 stack 实测 label box 351）混排；任务 / 灵感 / 媒体抽屉仍是各自定制布局（无 `DetailPanelProp`）。
3. **手机设置页布局破损（P0-3）**：390×844 下「每日结算」标题被挤成 1 字宽竖排（16×96px），开关溢出卡片右侧被视口裁掉；「动效 / 提示音」读成「开 动效 [开关]」错序；手机分组标题又被降为 12px（违反「手机不降档」）。

**清单数量：P0 × 4 · P1 × 6 · P2 × 7。**

---

## 1. 总体实测概览（对照 Owner 设计口径）

| 维度 | 结论 | 关键实测（全部来自 `ui-audit-r31-shots/metrics-*.json`） |
| --- | --- | --- |
| §2 字体栈 / 字重 / 字距 / 数字 | ✅ 达标（个别文档残留） | body 栈 `Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei"`；mono 栈含 `ui-monospace / Menlo`；全站 `font-bold` 仅侧栏品牌 1 处；正文字距 0，uppercase 微标签才 +0.02em |
| §3 六档字阶 | ✅ 零越档 | 20+ 页面（浅/深/手机/1440/1024/1280）文本节点扫描：**仅出现 10 / 11 / 12 / 14 / 16 / 18 / 20**，`badCount = 0`；11 只出现在 `.sg-tag`，10 只出现在联系人头像首字（3 处） |
| §4 表格（34/36/12/6 + 对齐 + 字体） | ✅ 达标 | 9 对象页（待办/笔记/灵感/任务/剪藏/账单/日程/联系人/自定义）：表头 34、行高 36–37、单元格 padding `12/12/6/6`、表头 12/600/17 muted、主列 14/500、正文 14/400、数字 14/400 `tabular-nums`；表头与单元格 `data-column-align` 一致（文本/枚举左、数值/日期右、操作居中）；列间 1px 可见分隔；无横向溢出 |
| §4.4 表格字体单一来源 | ✅ 达标 | 各对象页列 render 无 `text-title` / `font-semibold` 等覆盖；徽标 12/500、tag 11/500；行内操作仅待办 `…`（无操作列居中场景） |
| §5 14 项辅助语义 | ✅ 基本达标 | 12/17 meta/label 档统一（场景内未见 11/13/15 游离）；Badge 12/600 定义在 token，表格 StatusCell 12/500 为规范允许窄版 |
| §6 Markdown | ✅ 基本达标（1 处 11px） | 实测：h1 16/600/1.4、h2 16/600/1.45、h3 14/600/1.5、h4 14/600/1.55、p/li 14/400/23.8（1.7）、blockquote 3px + 14、inline code 12 mono、pre code 12、表格 th 12/600 td 14/400；正文列宽 636px（约 72ch）；**图片说明 / `.meta` 实为 11px**（见 P2-3） |
| §7 间距 / 圆角 / 控件 / 图标 | ⚠️ 主体达标，局部离档 | 按钮/输入 28·32·34 档位整体落地；桌面设置小按钮 25–27px（见 P2-2）；`.sg-composer-card` radius 15px（非档位）；`--sg-space-5/6/8` 均 24px（与 §7 不符，见偏差表） |
| §8 配色与 AA | ⚠️ 基本达标，2 处例外 | 实测浅色 canvas `#ffffff` / surface-1 `#f5f6f6`；深色 canvas `#010102` / surface-1 `#0f1011`；accent `#3f4ab8`(light 对 surface-1 6.73) / `#6b77e0`(dark 4.84)；accent-solid `#5e6ad2` + 白字 **4.70**；正文/表头/抽屉都过 AA（19.61 / 5.86 / 5.30 等）。**例外**：① 深色主 CTA hover `#828fff`+白字 2.87（§8.1/§15 已登记 known gap）；② AppFlowy 深色激活按钮 `dark:text-slate-950` 4.29（未登记，见 P1-1） |
| §9 surface 阶梯 / hairline / 焦点环 | ⚠️ 主体达标，输入类有缺口 | surface-1..4 与 hairline 三级落库；侧栏 tab 焦点环 = box-shadow 2px accent/50 ✓；抽屉字段 ✓；搜索框 / Composer focus-within 2px 环 ✓；**QuickAdd 输入框无焦点环、设置输入仅边框变色**（P1-2） |
| §10 组件 token | ⚠️ 主体达标 | 主 CTA 34（`h-11 sm:h-34`）/14·500/白字、次按钮 32/描边、surface 换档 hover/pressed；status pill/菜单/弹窗/sheet 走 token；**表格内数字 14/400** ✓ |
| §10.8 右侧栏统一 | ❌ 未完整落地 | 待办抽屉：w400、顶栏 44、左置「✕ 关闭」12/17/500、padding 16、分组间距 24、标题 16/24/600 clamp2、label 76/12/17/500、值 14/24、行 min-h 32、hover `surface-muted 62%`、描述 textarea 108/14/24、三图标（metadata/reparse/delete，无 raw 禁用）、长标题 2 行省略 + title ✓。**但**：① 默认 400 宽触发 `data-detail-panel-narrow`，两列短字段永不出现；账单/日程/联系人/自定义抽屉全部字段变 label 上置（label box 351px、行高 54–56）；② 待办抽屉内状态 label 左置 vs 截止/提醒 label 上置混排；③ 任务/灵感/媒体抽屉 0 个 `.sg-detail-prop`（自写布局）。详见 P0-2 |
| §10.9–§10.11 日历 | ✅ 全面达标（重跑 item128 验收通过） | 1440×900：容器 1120（x=192..1312）、卡 1120×684（5 行）/ 1120×808（6 行）、网格 1094×616 / 1094×740、单元格 **152.8×120**（5/6 行同高）、图标 24×24/16×16/行高 24；展开：主区 708、卡 708×684、网格 682×616、单元格 **94×120**（不触发窄格）、面板 **400×684** 与卡上下对齐、7 列全可见零遮挡、`maxOverlapPx=0 / clippedParts=0`；1440×700 / 1280×720 / 1024×640 / 768×800（面板 40vw=307、列 41）全部 `onePage=true`、`noHorizontalOverflow=true`；6 行月同验；深色 ✓；手机 390×844 紧凑月历 42 格 + Sheet 11 条、`onePage=true`、面板不渲染；图例不存在；圆形选中 28px；共享宽度 400（键盘 ←→ 408、localStorage 持久化、双击复原 400）；顶栏 44 / 关闭按钮 12/17/500 / 标题 16/24/600 / meta 12/17 / 条目 14/500 + meta 12/400 tabular；投影与对象侧栏同字符串（`rgba(0,0,0,.14) 0 12px 32px, rgba(0,0,0,.06) 0 1px 3px`）；周视图一页不滚动（但可用性见 P1-4） |
| §11 响应式 / 触控 | ⚠️ 主体达标，局部 | 1440/1280/1024 全部无横向溢出、一页骨架成立；手机卡片降级/Sheet/输入 16px 例外达标；**手机设置按钮 38 / Sheet 顶栏图标 36 高 < 40**、手机设置分组标题 12px（P1-3） |
| §13 Do / Don't | ⚠️ 个别触碰 | 未渐变 / 未 spotlight / 主 CTA 非 pill、on-primary 大部分白字；AppFlowy 深色 3 处 `dark:text-slate-950`（P1-1）；composer radius 15px（P2-3） |
| AppFlowy 六视图（item 126） | ❌ 质量不一致 | 网格 = 通用 ObjectTable 但列来自 `filterFields`，raw 值；列表：`执行状态 open 优先级 high 截止时间 2026-12-28T10:30:00+…`；画廊 / 看板同样 raw；时间线条目 12px；仅 NotesView / GenericObjectView 传入富 `columns`。视图创建 / 重命名 / 复制 / 删除 / 设置面板 / 排序 / 筛选 / meta 持久化（服务端 `appflowy_views_v1`）实测可用（6 视图创建后 reload 仍在）；`新增视图` 面板 / `视图设置` / `筛选与排序` 美观一致 |
| 可用性 / look&feel（User 视角） | ⚠️ 良好偏上 | 层级清晰、圆角/hairline/表面阶梯克制统一，Linear 语汇落地良好；主要观感问题：首页 composer 悬空（P0-4）、右侧栏字段堆叠过高（P0-2）、手机设置破损（P0-3）、六视图 raw 值（P0-1）、桌面临界宽度表头截成单字（P1-5） |

---

## 2. 改进意见清单（可直接派工）

### P0（违背规范 / 明显 bug / 可用性硬伤）

#### P0-1 AppFlowy 六视图数据呈现收口（原始枚举 / ISO / `[object Object]`）
- **现状 + 证据**
  - `pc-1440-light-af-grid.png`：自定义「网格」视图列来自 `filterFields`，`执行状态` 列显示 `done / open / in_progress`，`优先级` 显示 `high / medium / low`，`截止时间` 显示被截断的 `2026-03...`，`子任务` 显示 **`[object O...`**，`标签` 显示 `看板,组件`（非 TagChips），并出现派生字段 `已逾期` 列（`overdue / upcoming / none`）。
  - `pc-1440-light-af-list.png`：每行元信息 `执行状态 open 优先级 high 截止时间 2026-12-28T10:30:00+...`（原始 ISO 与英文枚举被硬截断）。
  - `pc-1440-light-af-gallery.png` / `pc-1440-light-af-board.png`：卡片元信息 `执行状态 done 优先级 high` 等原始值；看板已按状态分列却仍在卡片重复 raw 状态。
  - `pc-1440-light-af-timeline.png`：条目名使用 12px（`text-meta`），与表格主列 14/500、卡片标题 16 不一致。
  - 根因：`src/features/TodoView.tsx:902-911`（以及 bill/clip/contact/event/idea/media/task 同构）未向 `AppFlowyViewContent` 传 `columns`；`src/features/views/AppFlowyViewContent.tsx:112-127` 通用列 render 直接输出 `getFieldValue(obj, key)`；`src/features/views/appFlowyViewModel.ts:86-99` `defaultFieldValueGetter` 走 `objectFilterValue`（原始值）；`src/components/shared/useObjectFilters.tsx:97` 的派生筛选项「已逾期」被当作实体字段进入列/字段配置；仅 `NotesView.tsx:469-475`、`GenericObjectView.tsx:311-317` 传了富列；`AppFlowyViewContent.tsx:395-425` 时间线 chip 用 `text-meta`。
- **目标**
  - 所有六视图（grid/gallery/list/feed/board/timeline）的字段值统一走「显示格式化层」：枚举 → 中文标签（可带语义色点/旗标）、日期时间 → 人类可读（short/full time，`tabular-nums`）、数组/对象 → 专用渲染（`TagChips` / 子任务计数 / 不显示 `[object Object]`）；派生筛选字段不出现在数据列（或标注为只读派生列）。
  - 各对象页向六视图提供各自的富列/渲染器（至少复用原生表格 `columns`）；时间线条目名改 14/500（与主信息档一致）。
- **涉及范围**：`src/features/views/AppFlowyViewContent.tsx`、`appFlowyViewModel.ts`、`useAppFlowyViews.ts`、`TodoView.tsx`、`BillView.tsx`、`ClipView.tsx`、`ContactView.tsx`、`EventView.tsx`、`IdeaView.tsx`、`MediaView.tsx`、`TaskView.tsx`、`useObjectFilters.tsx`（字段白名单）、`dataView` 设计 token；补 `appFlowyViewModel.test.ts`。
- **验收标准**
  - 9 个对象页各建一个「网格 / 列表 / 画廊 / 看板」视图：页面文本中零出现 `[object Object]`、`in_progress` / `open` / `done` / `high` / `medium` / `low` 等原始枚举、`T\d{2}:\d{2}:\d{2}` 原始 ISO；日期显示为 `12-28 10:30` / `今天 18:00` 等；标签以胶囊渲染；
  - 字段配置面板不再出现非数据字段（如「已逾期」作为数据列）；
  - 时间线条目标题 computed 14px/500；六视图与原生表格主信息列视觉一致；
  - `pnpm check` 全绿。

#### P0-2 右侧栏 §10.8 统一真正落地（label 76 / 行 32 / 两列并排）
- **现状 + 证据**
  - `pc-1440-light-drawer-bill.png` / `-event.png` / `-contact.png` / `-custom.png`：**所有字段** label 上置、值在下（`firstProp.label.boxW = 351`，`row.minHeight = 0px`，行高 54 / 56 / 54 / 56），没有 76px label 列；分组标题/图标/内边距虽然统一，但字段区观感与待办抽屉完全不同。
  - `pc-1440-light-drawer-todo.png` / `todo-long-title-drawer.png`：同一抽屉内混排——「状态」label 左置 76px、行 min-h 32 ✓，而同一 `DetailPanelProps` 里的「截止 / 提醒」是 label 上置（`sg-detail-prop--stack`，label 351px）。
  - `pc-1440-light-drawer-task.png` / `-idea.png` / `-media.png`：三个抽屉 `propCount = 0`（无 `.sg-detail-prop`），分别由 `TaskDetailView.tsx:521-540`（执行目标/执行摘要/执行产物/执行日志）、`IdeaDetailView.tsx:452-475`（灵感正文/触发场景/下一步问题）、`MediaDetail.tsx:100/210/221`（空态/画面描述/OCR）自写分区与文案；与 §10.8「8 类对象侧栏共用 DetailPanelBody / Prop，不得自写 label 宽 / 行高 / 内边距」冲突。
  - 机制证据：`src/utils/detailPanelWidth.ts:28/108` `twoColumnMinWidth: 460`，注释明写「含默认 400px」回落单列；`src/features/ObjectWorkspace.tsx:1112-1130` 短字段两两包 `sg-detail-prop-grid` 并强制 `layout="stack"`；`src/index.css:3888-3903` stack 样式 `min-height: 0`；`src/index.css:4642-4644` 窄面板强制 `grid-template-columns: minmax(0,1fr)`。→ **默认 400 宽度下「两列并排短字段」永远不出现，且所有短字段失去 76px label 列**。
  - 另：默认 400 宽下抽屉字段输入高度 29（inline field），label `paddingTop 4` 对齐基线；这是有意设计，可与新方案一并保留。
- **目标**（二选一，与 Owner 对齐后实施；推荐 A）
  - **A（推荐）**：默认 400 宽度下短字段仍用「label 76 左置 + 行 min-h 32」单列行（与待办「状态」一致），仅当用户把面板拖宽 ≥460 时才启用两列并排（label 上置）；即窄态不切 stack，而是单列 row；或把 `twoColumnMinWidth` 降到 360 并在 400 宽允许两列。
  - **B**：把默认抽屉宽度改为 480（回 R29 视觉），并在 design.md 更新默认宽度与 460 关系。
  - 无论 A/B：task / idea / media 抽屉统一改用 `DetailPanelBody + DetailPanelSection + DetailPanelProp`（保留各自特色分区，但字段行走同一 label/value/行高 token），对齐文案/行高/间距。
- **涉及范围**：`src/index.css`（`.sg-detail-prop--stack` / `[data-detail-panel-narrow]` / `--sg-detail-drawer-w`）、`src/features/ObjectWorkspace.tsx`（`renderDrawerFieldRows` / `renderField(...,'stack')`）、`src/utils/detailPanelWidth.ts`、`src/components/shared/DetailPanel.tsx`、`src/components/task/TaskDetailView.tsx`、`src/components/idea/IdeaDetailView.tsx`、`src/components/media/MediaDetail.tsx`；同步 design.md §10.8 / §10.9 两列阈值说明；`uiItem123.test.ts` / `uiItem128.test.ts`。
- **验收标准**
  - 1440×900 默认 400px 抽屉：账单 / 日程 / 联系人 / 自定义 / 待办 / 日历右栏二级详情所有字段行 `label.boxW === 76`、`row.minHeight === '32px'`、label 12/17/500、value 14/24；不再出现 351px label / 54–56px 行；同一抽屉内 label 对齐方式一致（无混排）；
  - 任务 / 灵感 / 媒体抽屉存在 `.sg-detail-prop`，字段 label/value 字阶、行高、hover 62%、分组间距 24 与待办一致；
  - 拖拽到 ≥460：两列并排出现，窄于阈值回落单列，行为有测试锁定。

#### P0-3 手机设置页布局破损（每日结算竖排 / 开关溢出 / 反馈行错序）
- **现状 + 证据**
  - `mobile-390-light-settings-scrolled.png`（及 `mobile-390-light-settings.png`）：390×844 · 设置 → 自动化：
    - 「每日结算」标题被挤成 **16×96px**（竖排「每/日/结/算」），右侧绿色开关 44×26 落在 x=345..389（卡片右缘 372、视口 390）→ 溢出卡片并被视口裁掉；
    - 「动效与反馈」两行读作 **「开 · 动效 · [开关]」「关 · 提示音 · [开关]」**（状态字在最左、标签居中、开关最右）。
  - 根因：`src/index.css:2881-2889` 移动端规则 `[data-settings-root] label:has(> input[type='checkbox']) { display:flex; flex-direction:row-reverse; justify-content:space-between; width:100%; ... }` 把 label 撑满整行；`src/features/settings/DailySweepPanel.tsx:39-51` 的 row 是 `h3 + label`（label width:100% 把 h3 压到 min-content 1 字，并使开关贴右溢出）；`src/features/settings/FeedbackPanel.tsx:19-56` 的 label 含 3 个子节点（input + 文案 + 开/关 span），`row-reverse + space-between` 导致错序。
- **目标**
  - 移动端开关 label 规则仅作用于「input + 单文本」场景：`.sg-settings-row > label:has(> input[type='checkbox'])` 不要 `width:100%`（改 `width:auto; margin-left:auto`），或给 DailySweep 的 title 加 `min-w-0 shrink-0` 并把 label 改为 `shrink-0`（不撑满）；FeedbackPanel 的 label 用「文案 + 状态」固定顺序（`flex-direction: row`, 开关用 `order` 放尾部，不再 row-reverse）。
  - 补回归单测/样式断言。
- **涉及范围**：`src/index.css`（移动设置开关段 2861–2890）、`src/features/settings/DailySweepPanel.tsx`、`src/features/settings/FeedbackPanel.tsx`。
- **验收标准**
  - 390×844 设置页：「每日结算」标题单行（宽 ≥ 64、高 24）；开关完整落在卡片内容区内（right ≤ 卡片右缘 − padding）；「动效」行读序为「动效 开 [开关]」、「提示音 关 [开关]」；无元素超出卡片/视口（`scrollWidth === clientWidth`，overflows 0）；
  - 桌面 1440×900 设置页不回归（仍「每日结算」+ 右置已开启复选框，26px 高）。
  - 截图存档对比。

#### P0-4 首页 capture：有事实时仍整列垂直居中、composer 悬空不落底
- **现状 + 证据**
  - 1440×900（有 3 条待办 + 今日结算事实，`data-home-digest="facts"`）：`main.justifyContent = center`，内容列 `top = 239 / bottom = 661`（上下各留 239px），**composer 底边 y=661（距视口底 239px）**；`pc-1440-light-capture-home.png`、`pc-1440-dark-capture-home.png`。
  - 1440×700：digest top = 139；1024×640：composer bottom = 531（gap 109）；手机 390×844：digest top 152 / bottom 663（main 803）。
  - 根因：`src/App.tsx:6879-6882` 对 `view === 'capture'` 一律 `items-center justify-center`；`HomeDigestPanel.tsx:113-117` 仅自身子项 `justify-start`，根节点高度为内容高度（auto），在 `main` 的 `justify-center` 下仍整体垂直居中。
  - 与 `docs/object-ui-contract.md §4.4` 布局铁律冲突：「空态时列在视口内垂直居中（justify-center），三秒面板**有事实时列从顶部排布（justify-start）**」「composer 必须完整落在视口底部（底边 ≤ 视口高度 − 内边距）」。
- **目标**：`data-home-digest="facts"` 时内容列从 main 顶部起排（顶距 = 页面 padding 16）；composer 仍是列最后成员（不 sticky），不悬空；空态 (`empty`) 维持垂直居中。
- **涉及范围**：`src/App.tsx:6879-6889`（按 `homeDigest state`/props 切 class，或 `${hasFacts ? 'justify-start' : 'justify-center'}`）、`src/features/home/HomeDigestPanel.tsx`（提供 state 上抛或让 main 用 `:has([data-home-digest="facts"])`）。
- **验收标准**：1440×900 / 1440×700 / 1024×640 / 390×844 有事实时 digest `top ≈ main padding-top`（≤ 24），无上下等距大留白；页面仍 `main.scrollHeight === clientHeight`（一屏不滚动）；空态（0 对象）仍垂直居中；桌面/手机、浅/深色均通过。

---

### P1（一致性 / 体验）

#### P1-1 深色 AppFlowy 激活态 / 创建按钮 `dark:text-slate-950` 违反 on-primary 与 AA
- **现状 + 证据**：`pc-1440-dark-af-add-view-panel.png` 实测「创建视图」按钮 `color: oklch(0.129 0.042 264.695)`（即 slate-950 `#020617`）+ 背景 `rgb(94,106,210)`，对比度 **4.29:1 < 4.5**；`src/features/views/AppFlowyViewControls.tsx:271`（条件组合「全部满足/任一满足」选中态）、`:479`（卡片尺寸「标准/紧凑」选中态）、`:675`（创建视图提交按钮）三处写 `bg-accent-solid text-white dark:text-slate-950`；与 design.md §8.2「深色 CTA 文字统一 on-primary `#ffffff`」、§13/§20 第 6 条（46 处已清除）冲突。
- **目标**：三处删掉 `dark:text-slate-950`，统一 `text-white`（`#ffffff` on `#5e6ad2` = 4.70 AA）；`uiItem123.test.ts` 的 `dark:text-slate-950` 扫描范围从 `src/App.tsx` / 日历扩到 `src/**`。
- **涉及范围**：`src/features/views/AppFlowyViewControls.tsx`、`src/utils/uiItem123.test.ts`（或新增全站断言）。
- **验收标准**：深色下三控件 computed color = `rgb(255,255,255)`，对比度 ≥ 4.5；全仓 `grep dark:text-slate-950 src` 为 0（测试文件除外）。

#### P1-2 输入控件字阶与焦点环未统一（QuickAdd / 设置输入 / 共享 SearchInput）
- **现状 + 证据**
  - `src/components/shared/QuickAddShell.tsx:114` 输入 `focus:outline-none`，外壳无 `focus-within` 样式：聚焦「添加待办，回车创建…」后计算样式 `outline: 2px none …`、无 box-shadow、边框保持 `rgb(230,230,232)`（`focus-ring-input.png`），违反 §9.3「输入框聚焦即显示 2px accent 50% 焦点环」/§10.2。
  - `src/index.css:3738-3752` `.sg-settings-input`：`font-size: var(--sg-text-meta)` = **12px**（桌面应为 14）、`:focus` 仅 `border-color: var(--sg-accent)` 无 2px 环。实测：桌面「高级」输入 12px / 高 27；手机 390 下该 select 仍 12px（应 16 平台例外）；`pc-1440-light-settings-advanced.png`。
  - `src/components/shared/SearchInput.tsx:159` 输入 `text-label`：AppFlowy 工具条「筛选与排序」弹层搜索框 computed **12px**（应 14）、高 32/34；`pc-1440-light-af-list-tools-panel.png`（焦点环在 `.sg-search-field:focus-within` 上正常 2px）。
- **目标**：桌面输入统一 14px（单行高 34 / 紧凑工具条内 32）、手机 16px；聚焦一律 `border-color: accent + box-shadow: var(--sg-shadow-focus)`（QuickAdd 外壳用 `:focus-within`，设置输入合并 `.sg-settings-input:focus` 环并让移动 16px 规则覆盖 class 字号）。
- **涉及范围**：`src/components/shared/QuickAddShell.tsx`、`src/index.css`（`.sg-settings-input` / 移动 input 规则 / quick-add）、`src/components/shared/SearchInput.tsx`；补/扩 `uiItem123` / `uiItem119` 测试。
- **验收标准**：桌面点击 QuickAdd 输入 → 外壳出现 2px accent/50 环、边框 accent；桌面 `.sg-settings-input` computed 14px + 聚焦 2px 环，手机 16px/24；共享 SearchInput 桌面 14px；`pc-1440-light-settings-advanced.png` 重拍无 12px 输入。

#### P1-3 手机端字阶降档与触控下限（设置分组标题 12px、按钮 38、Sheet 顶栏 36）
- **现状 + 证据**
  - `src/index.css:4395-4403` `@media (max-width:767px) [data-settings-root] section h3 { font-size: var(--sg-text-meta) }` → 390 下「外观 / 数据 / 自动化」实测 **12px**（桌面 16px），违反 §11.1/§11.3「手机不覆盖字阶」「字阶与桌面同一套」。
  - `src/index.css:4427-4429` 移动设置 `button { min-height: 38px }` → 实测设置页 12+ 个按钮高 **38px**（`深色 / 导出 Markdown / 导入 / 回收站 / 重置 / 刷新 / 复制诊断信息 / 立即扫描` 等），低于 §11.2「其它可点 ≥40」。
  - 手机详情 Sheet 顶栏：关闭按钮高 **36**、三操作图标 `40×36`（`metrics-pages.json mobile.drawer.close.height=36`、`iconButtons.h=36`），低于「触控 ≥40」。
- **目标**：手机设置分组标题保持 16/600（或至少 14，如需区分可改颜色/字重，不降字阶）；设置按钮/Sheet 顶栏关闭与图标热区 ≥40（视觉可保持 30/36，用 padding/::after 扩热区）。
- **涉及范围**：`src/index.css`（4395–4430 移动设置段、detail header 按钮热区、`--sg-touch-min`）、`src/components/shared/DetailScaffold.tsx` / `.sg-detail-icon-btn`。
- **验收标准**：390×844：设置分组 h3 computed 16px；所有可点按钮/图标/关闭/扫描热区 ≥40（`getBoundingClientRect` 或 ::after 扩展后命中区）；`mobile-390-light-settings.png` 重拍。

#### P1-4 日历周视图可用性（首屏 00:00、事件被底边截断）
- **现状 + 证据**：`pc-1440x900-week.png`：周档位默认停 `00:00`，首屏 00:00–15:00 绝大多数为空，14:00–16:00 的事件块落在卡片底边被视口截断（15:00 行只剩标题上半截）；打开面板后列宽约 96px，事件标题截成「日历数字…」「和贝塔…」；全天行账单 chip 截成「¥1,280.0…」「¥4,200.0…」。`WeekGrid.tsx` 未提供默认滚动到工作时段 / 当前时刻，也未在窄列给事件块最小可读宽度或 tooltip。
- **目标**：周视图初次进入自动滚动到 08:00（或当前时刻 - 1h，且"今天"在周内时优先当前时刻）；事件块保留 title + hover 完整提示，窄列时堆叠/缩小字号但保留可辨；全天账单 chip 显示金额缩写（`¥1,280`）不截成小数点；切换月/周保留滚动位置。
- **涉及范围**：`src/components/calendar/WeekGrid.tsx`、`src/features/GlobalCalendarView.tsx`、`src/index.css`（周事件块）。
- **验收标准**：1440×900 周视图首屏滚动 `scrollTop` 使 08:00 在顶部附近（或当前时刻可见）；14–16 点事件完整可见不被裁；事件块无 `scrollWidth > clientWidth` 的裸文本截断（有 title 全文）；1440×700 / 1024×640 与打开 400 面板同样无重叠、无截断（截图对比）。

#### P1-5 1024×640 + 400px 抽屉：表格表头被截成单字
- **现状 + 证据**：`rt-1024x640-drawer-todo.png`：1024 宽、侧栏 64、抽屉 400 → 主区约 560；6 列表头被截成「执 / 优 / 截 / 子 / 重」单字 + 省略号，标题列仅 4–5 字（「把看板统…」），composer 推荐 chip 右侧被裁（「改截止」）；`rt-1024x640-todo.png`（无抽屉）尚可。§11.1 只要求「1024 抽屉开启时主区让位」，未规定降级形态；这是平板宽度真实可用性下降。
- **目标**：≥1024 且抽屉开启时避免表格被 6 列硬挤：可选①抽屉在 <1280 用覆盖层（不压缩主区，主区保留 960）；②表格在可用宽 <640 时降级为 4 列（隐藏子任务/重复规则，进详情）或允许内部横向滚动 + 表头最小宽；③将 1024 断点下抽屉宽度按 40vw 夹持（同日历右栏）。需与 Owner 定口径后补 design.md §11。
- **涉及范围**：`src/App.tsx` / `src/index.css`（`data-detail-drawer-open` 让位规则）、`ObjectTable.tsx`（响应式列策略）/`TodoView.tsx`。
- **验收标准**：1024×640 打开待办抽屉：表头不出现单字 + 省略号；主信息列 ≥8 字可读；无横向溢出；composer chips 不被裁；截图存档。

#### P1-6 手机端 FAB 与底部 Sheet / Tab Bar 叠压
- **现状 + 证据**：`mobile-390-light-sheet-todo.png` / `mobile-390-light-sheet-fab2.png`：打开详情 Sheet（高 743、bottom 803）时 `.sg-mobile-composer-fab` 仍显示（fixed y=775..831 z=40，Sheet 容器 z=70），**在 Sheet 下方露出蓝色半圆并压在 Tab Bar 上**；实测 `peeks=true`。同时常驻态 FAB 56px 圆心居中（x=167..223），覆盖「检索 / 日历」两个 Tab 相邻的约 28px 热区（`mobile.home.tabs`：检索 98..195、日历 195..293）。
- **目标**：Sheet / dialog / 全屏浮层打开时隐藏 FAB（`html[data-sheet-open]` 或 `:has([data-object-detail-sheet]) { display:none }`）；常驻态 FAB 与 Tab Bar 不争抢热区（下沉到 Tab Bar 上沿以上，或改为 Tab Bar 中央独立项并把 Tab 改为 5 项/避让 56px）。
- **涉及范围**：`src/index.css:3561-3574`（`.sg-mobile-composer-fab`）、`src/components/shared/MobileSheet.tsx` / Sheet 容器挂状态。
- **验收标准**：390×844 打开待办 Sheet：FAB `display:none`，底部无蓝弧；关闭 Sheet 恢复；FAB 与任一 Tab 热区零重叠（元素矩形不相交）或 Tab 命中区 ≥44 宽。

---

### P2（打磨）

#### P2-1 侧边栏 hover 展开态半透明叠字
- **现状 + 证据**：`pc-1440-light-sidebar-hover-overlay.png`：折叠态 hover 展开为 216px 绝对定位覆盖层（`aside` 仍 64，`innerW=216`、`position:absolute`），底色 `surface 82%` + `backdrop-filter blur(20px)`（`ProgressiveSidebar.tsx:216` / `index.css:246/966`）；在无 GPU/降级环境或低端机（`@media max-width:767px` 关闭 blur）内容透出，与侧栏文字叠成两层，读感混乱。
- **目标**：hover 展开态用不透明 `surface-1`（或 96% + blur）保证覆盖处内容完全不可见；或副选：hover 展开改为「内容区让位 216px」的平滑推挤（不遮挡）。
- **涉及范围**：`src/index.css`（`--sg-material` / `.sg-material`）、`ProgressiveSidebar.tsx`。
- **验收标准**：hover 展开截图文字无透叠；浅/深色、1440/1280 均清晰；移动端 Tab Bar 材质保持现状。

#### P2-2 设置页桌面小按钮低于 28px 最小档
- **现状 + 证据**：1440×900 设置页实测按钮高：`导出 JSON 25 / 导出 Markdown 27 / 导入 27 / 重置示例数据 25 / 刷新 27 / 重建检索索引 27 / 复制诊断信息 27 / 立即扫描 27`（§7 小按钮最小 28；§10.1 小按钮 28 左右 8）。`.sg-settings-btn` 仅 `padding: --sg-settings-btn-py --sg-settings-btn-px`（4/8），无 `min-height`（`index.css:3724-3726`）。
- **目标**：`.sg-settings-btn { min-height: var(--control-height-sm); }`（28）；文字 12/17/500 保持；主操作按钮 34。
- **涉及范围**：`src/index.css`（`.sg-settings-btn`）、可选 `SettingsView`。
- **验收标准**：桌面所有设置按钮高 ∈ {28, 32, 34}；手机 ≥40（联动 P1-3）。

#### P2-3 规范 / 实现文档与 token 漂移（汇总表见 §3）
- **现状 + 证据**
  - `docs/design/design.md` §13 Do's 表格行仍写「表头 **36** / 行高 **40**，单元格上下 8」，与 §4/§18/§20 终值 **34 / 36 / 6** 冲突；
  - §18 验收清单「Markdown 标题层级控制在 `18 -> 16 -> 15 -> 14 -> 13`」「status-badge = 11/600」与 §6（18/16/16/14/14）/ §10.4（12/600）冲突；
  - §6 图片说明/来源/时间 12/400 与 §17 CSS `.markdown-body figcaption/.meta { font-size: var(--fs-11) }`（11px）冲突，且**实现同样用 11px**（`src/index.css:1497-1501`）；
  - `src/index.css:297-299` `--sg-space-5 / -6 / -8` 全部 = 24px，与 §7 `--space-5 20 / --space-6 24 / --space-8 32` 不一致（当前应用中 `--sg-space-5` 被 detail 分组间距使用，值为 24 恰好符合 §10.8，但命名与 §7 语义不符）；
  - `.sg-composer-card { border-radius: 15px }`（`index.css:2028`）不在 radius 档位（xs4/sm6/md8/lg12/xl16）；
  - 陈旧注释：`index.css:325-330` 仍写「表头 38 / 左右 13 / 行高 46」、`designTokens.ts:81` 「13px 正文基准」、`SchemaFieldEditor.tsx:304` 「body 13/20」；
  - item 126 六视图（网格/画廊/列表/动态/看板/时间线 + 视图设置/持久化）**未写入 design.md 任何章节**（§3/§10/§12 均无），属「代码做了规范没写」。
- **目标**：一次性文档校准 commit（规范先行）；删除 13/15 与 11 辅助档残留表述；统一 `--space-5/6/8` 与 §7 或改文档；`.sg-composer-card` 改 16/12；补「§10.12 六视图规范」（各视图字阶、元信息格式化、空态、字段来源、视图工具栏持久化）；清理陈旧注释。
- **涉及范围**：`docs/design/design.md`（§4/§6/§7/§10/§11/§13/§17/§18/§20 + 新增六视图节）、`docs/object-ui-contract.md`、`src/index.css`、`src/design/designTokens.ts`、`src/components/SchemaFieldEditor.tsx`。
- **验收标准**：`grep` 规范内不再出现互相冲突的表头/行高/Markdown/status-badge 数值；六视图有规范章节且与实现逐项对应；`pnpm check` 全绿。

#### P2-4 AppFlowy 视图细节打磨
- **现状 + 证据**
  - 时间线：条目名 12px（`AppFlowyViewContent.tsx:395-425`）；日期轴列 `min-w-[168px]`，1440 只看 5 天（`pc-1440-light-af-timeline.png`），更多日期需横向滚动但无滚动提示/滚动条样式；空泳道占高；
  - 新增视图 popover（300px）左缘 x=42，压到左侧导航轨（`pc-1440-light-af-add-view-panel.png`）；
  - 视图标签多时 1024 被裁（`rt-1024x640-todo.png` 顶部「审计-」截断）；9 个视图 + 新增视图 + 工具栏一行偏挤（`pc-1440-light-sidebar-hover-overlay.png` 顶部）；
  - 视图设置面板字段列表高度 520 截断但可滚动；筛选/排序弹层正常。
- **目标**：时间线条目 14/500 + 日期列自适应/横向滚动指示（渐变/条）；新增视图 popover clamp 到内容区（不压导航轨）；视图标签条支持水平滚动/折叠到「更多」菜单；视图设置面板高度随视口 80vh 内滚动。
- **涉及范围**：`AppFlowyViewContent.tsx`、`AppFlowyViewControls.tsx`、`Popover` 定位（`popoverPosition.ts` 已有视口钳制，需加左边界约束）、`UnderlineTabBar` 溢出处理。
- **验收标准**：1024×640 视图标签完整可点（或可横滚不裁）；popover left ≥ 侧栏右缘；时间线名 14/500；无内容溢出。

#### P2-5 对象总览信息密度偏低
- **现状 + 证据**：`pc-1440-light-objects.png`：一屏仅 ~6 张卡，单卡高 ~108px 仅 3 行（meta 12 / 标题 16 / 摘要 14），实测 44 条时 `main.scrollHeight = 7481`（审计后期 46 条更长）。对比 Linear 紧凑密度可读性偏空。
- **目标**：单卡高度压到 72–88（meta 与标题同行收紧 / 摘要 1 行 / 减小 padding 12→10），或 1024+ 两列网格；保持 12/14/16 字阶不动。
- **涉及范围**：`src/App.tsx`（对象总览卡）/ `src/features` 对应 ObjectOverview 组件、`index.css`。
- **验收标准**：1440×900 首屏 ≥8 条；单卡高 ≤88；无横向溢出；浅/深色一致。

#### P2-6 深色主 CTA hover 对比度（已登记 known gap，待 Owner 拍板）
- **现状 + 证据**：design.md §8.1 AA 规则 5 / §15 已登记：深色 `--sg-accent-hover #828fff` + 白字 **2.87:1**（瞬时 hover），基态 `#5e6ad2` + 白字 4.70。实测一致。
- **目标**（可选）：改深色 hover 为 `#8b95ea` + 深字，或 `#4c57c4` 降明度（白字 ≥ 4.5），与「全站文字 ≥ 4.5」完全对齐；若坚持 Linear 原值，在 §15 明确「已获 Owner 接受的瞬时例外」并保持登记。
- **涉及范围**：`src/index.css`（`.dark --sg-accent-hover`）、`design.md §8.1/§15/§17`、`uiItem123` 测试。
- **验收标准**：如改：脚本比值 ≥4.5；如留：文档有 Owner 接受记录，无遗漏。

#### P2-7 手机记录页推荐 chips 截断 / 侧栏 composer 细节
- **现状 + 证据**：`mobile-390-light-capture.png` 底部推荐 chip「明天提醒我：给重要的事设…」在 390 视口被横向裁掉且无渐隐/滚动提示（可横滑）；详情 Sheet 内「补充备注」空态占位较高（4 行定高 108，空值也占 108px）。
- **目标**：chips 行加右缘渐隐或允许换行第二行（保持一屏）；空描述可在保持定高 token 下显示淡 placeholder 提示。
- **涉及范围**：`src/App.tsx`（home suggestion chips）、`src/index.css`（chips）、`src/components/shared/DetailPanel`（textarea placeholder）。
- **验收标准**：390×844 仍一屏不滚动；chips 截断处有可感知横滑/渐隐；浅/深色一致。

---

## 3. 规范与实现偏差表

### 3.1 规范写了 / 代码没做到

| # | 规范条目（design.md / contract） | 规范要求 | 实现现状（证据） | 级别 |
| --- | --- | --- | --- | --- |
| 1 | §10.8 右侧栏统一（label 76/68、行 32/40、两列并排） | 8 类对象侧栏共用 DetailPanelProp，label 76 列、行 min-h 32、短字段两列并排（窄 <460 回落单列） | 默认 400 < 460 ⇒ 短字段全部 `layout="stack"`：账单/日程/联系人/自定义 label box **351px**、行高 **54–56**；待办内「状态」label 76 与「截止/提醒」label 351 混排（`pc-1440-light-drawer-*.png`；`detailPanelWidth.ts:28/108`、`ObjectWorkspace.tsx:1112-1130`、`index.css:3888-3903/4642`） | P0-2 |
| 2 | §10.8「不得自写 label 宽/行高/内边距」（任务/灵感/媒体） | 三抽屉共用 DetailPanelBody/Prop | 三抽屉 `propCount=0`，各自定制布局（`TaskDetailView.tsx:521-540`、`IdeaDetailView.tsx:452-475`、`MediaDetail.tsx:100/210/221`；`pc-1440-light-drawer-task/idea/media.png`） | P0-2 |
| 3 | §9.3 / §10.2 输入聚焦 2px accent 50% 环 + 14/34 | 输入框聚焦即显示环；桌面 14px、单行高 34 | QuickAdd 输入 `focus:outline-none` 无 focus-within 环（`QuickAddShell.tsx:114`，`focus-ring-input.png`）；`.sg-settings-input` 12px/27px 高、仅边框变色（`index.css:3738-3752`）；共享 `SearchInput` 12px（`SearchInput.tsx:159`） | P1-2 |
| 4 | §8.1/§8.2 / §20-6 深色 CTA on-primary `#ffffff` | 深色 accent-solid 上文字白字；AA ≥4.5 | AppFlowy 3 处 `dark:text-slate-950`（`AppFlowyViewControls.tsx:271/479/675`），实测 4.29:1（`pc-1440-dark-af-add-view-panel.png`） | P1-1 |
| 5 | §4.4 布局铁律 capture 有事实从顶部 + composer 落视口底 | facts → justify-start；composer bottom ≈ 视口底 − padding | main 恒 `justify-center`（`App.tsx:6879-6882`）；composer 底 661 / 900（gap 239）（`pc-1440-light-capture-home.png`，`metrics-extra.json`） | P0-4 |
| 6 | §11.1 / §11.3 手机不覆盖字阶；§11.2 触控 ≥40 | 手机字阶与桌面同一套；按钮/图标热区 ≥40 | 手机设置分组 h3 被覆盖为 12px（`index.css:4395-4403`）；设置按钮 38px（`index.css:4427-4429`）；Sheet 顶栏关闭/图标高 36（`metrics-pages.json mobile.drawer`） | P1-3 |
| 7 | §6 图片说明/来源/时间 12/400 | 12px | `.markdown-body figcaption/.meta` 使用 `--fs-11`（`index.css:1497-1501`；§17 示例同误） | P2-3 |
| 8 | §7 间距步进 4/8/12/16/20/24/32；圆角档位 | `--space-5=20 / --space-6=24 / --space-8=32`；radius ∈ {4,6,8,12,16,24,999} | `--sg-space-5/6/8` 均 24px（`index.css:297-299`）；`.sg-composer-card` border-radius 15px（`index.css:2028`） | P2-3 |
| 9 | §7 小按钮最小 28px | 小按钮 28 | 桌面设置按钮 25–27px（`.sg-settings-btn` 无 min-height，`index.css:3724`） | P2-2 |
| 10 | §10.8 两列并排短字段可实现性 | 规范写「两列并排 + 窄回落」，但默认宽度 400（§10.9/§10.11 同源）永远 <460 | 规范自相矛盾：默认 400 永不出现两列（`detailPanelWidth.ts:108` 写明「含默认 400px」） | P0-2 / 规范澄清 |

### 3.2 代码做了 / 规范没写（或写漏）

| # | 实现 | 缺口 |
| --- | --- | --- |
| 1 | item 126 AppFlowy 六视图 + 视图工具栏（网格/画廊/列表/动态/看板/时间线、新增/重命名/复制/删除、字段显隐/顺序/分组/日期轴/卡片尺寸、排序/筛选/搜索、服务端 meta `appflowy_views_v1` 持久化、视图标签栏） | design.md 全篇未登记六视图规范（字阶、元信息格式、空态、字段来源、持久化键）；object-ui-contract §12.3 仍只列旧视图矩阵 |
| 2 | `--sg-space-1-5: 6px`、间距实际收敛为 4/6/8/12/16/24 | §7/§17 primitive `--space-*` 无 6 档，文档与 token 名不同源 |
| 3 | 手机端设置开关样式（checkbox → 44×26 iOS switch，`index.css:2861-2889`） | design.md 未登记该移动端组件变体（仅 §11 泛述触控） |
| 4 | 侧栏 hover 就地展开覆盖层（`ProgressiveSidebar` 216px 绝对定位 + 82% 材质） | design.md §10.6 sidebar 只写宽/项高/选中态，未登记 hover 展开行为（也是 P2-1 观感问题来源） |
| 5 | 搜索页/对象总览/待确认/历史/回收站的样式与信息架构（如对象总览 108px 卡、待确认升级卡琥珀描边、结果条/Toast 规则） | design.md 未覆盖（部分在 object-ui-contract / 验收文档） |

---

## 4. 亮点 / 已达成清单（无需再改或保持）

1. **字阶体系落地彻底**：20+ 页面（浅/深/PC/手机/各断点）文本节点扫描只出现 10/11/12/14/16/18/20，**0 越档**；无 13/15 残留（`metrics-pages.json` / `metrics-extra.json`）。
2. **表格 v2.1 全面达标**：9 对象页表头 34、行高 36–37、`padding 12/12/6/6`、主列 14/500 / 数字 14/400 `tabular-nums`、表头 12/600 muted、对齐矩阵（文本左 / 枚举左 / 数值日期右 / 操作居中）、`data-column-align` 表头单元格一致、列间 1px 可见分隔、无横向溢出、`TABLE_TEXT` 单一来源（`metrics-pages.json tables.*`）。
3. **日历（item 124/125/127/128）全部验收复跑通过**：1120 居中舞台与工具栏/卡左右对齐（x=192..1312）；5/6 行同格高 120（152.8×120 / 94×120）；展开让位 400 面板、网格 682×616、7 列全可见零遮挡、全格 overlap 0 / clipped 0；8 个视口 + 6 行月 + 深色 + 手机紧凑月历/Sheet 全 `onePage`、无横向溢出；圆形选中 28px、今天柔圆、无图例、点击才展开、关闭/空白/Esc/跨月关闭；右栏与对象侧栏共享 400 宽度（拖拽 / 键盘 ←→ 408 / 持久化 / 双击复原 400）、同一 44px 顶栏/关闭按钮/16 padding/24 gap/标题 16-24-600/分组 12-17-600/条目 14-500 + meta 12 tabular/同投影字符串（`metrics.json`）。
4. **侧栏（待办）+ 日历右栏统一语言落地**：DetailScaffold 44 顶栏左置「✕ 关闭」、padding 16 / gap 24、标题 16/24/600 两行省略 + title、label 76/12/17/500、value 14/24、行 min-h 32、hover `surface-muted 62%`、描述 textarea 108/14/24 / resize none / 内滚、三图标固定（metadata/reparse/delete；无 raw 禁用）跨 8 类抽屉一致、长标题可读不硬裁（`pc-1440-light-drawer-*.png`、`todo-long-title-drawer`）。
5. **Linear 调色板与 AA**：浅/深 token 与 §8.1 逐项一致；无旧棕金残留；实测正文/次级/表头/抽屉文字对比度 19.61 / 14.28 / 5.86 / 5.30 / 4.70（CTA 基态）等全部 ≥ AA（除已登记 hover 2.87 与 P1-1 4.29）；surface-1..4 / hairline 三级完整。
6. **Markdown（§6）**：h1/h2 16/600、h3/h4 14/600、正文/列表/引用 14/400/23.8、行内 code 12 mono、代码块 pre code 12 mono、文内表 th 12/600 td 14/400、正文列宽 636px（约 72ch），标题层级与间距完全对表（`pc-1440-light-note-reader.png`）。
7. **记录页去重与回访状态修复**：全页「今日结算」仅 1 次（R29 B4 修复）；`INITIAL_VIEW_IDS` 已含 `pending`（R29 B3 修复）；对象页 composer 底边统一 gap 16（todo / note / bill / media / event 实测 bottom 884 @900）；手机端待确认操作按钮换行不溢出（40px 高，`actionsOverflowX=false`，`mobile-390-light-pending.png`）。
8. **设置页信息架构明显改善**：默认仅 外观 / 数据 / 自动化 / 高级（折叠）；「运行状态」只显示 已连接/一致/自愈/重建 与「诊断信息」折叠，不再暴露数据目录路径（`pc-1440-light-settings.png` / `pc-1440-dark-settings.png` 观感良好）。
9. **六视图框架本身可用**：六种视图创建、切换、重命名、复制、删除、字段显隐/顺序/分组/日期轴/卡片尺寸、排序/筛选/搜索均可用；服务端 meta 持久化（reload 后 6 个视图与当前 timeline 视图仍在）；空态/关键词标题清晰（`metrics-extra.json appflowy.persistence`）。
10. **焦点环主体落地**：侧栏 tab 2px accent/50 box-shadow、抽屉字段 2px ring、搜索框/Composer focus-within 2px ring 实测生效。

---

## 5. bug 复现步骤（逐条）

| # | Bug | 复现步骤 | 证据 |
| --- | --- | --- | --- |
| B1 | AppFlowy 自定义视图暴露原始值 / `[object Object]` | 1440×900 → 待办 → 点「新增视图」→ 类型「网格」→ 创建 → 观察「执行状态 / 优先级 / 截止时间 / 子任务 / 标签 / 已逾期」列；再分别建「列表 / 画廊 / 看板 / 时间线」 | `pc-1440-light-af-grid.png`（`[object O...`、`done/open/in_progress`、`2026-03...`）、`-list.png`（`2026-12-28T10:30:00+...`）、`-gallery.png`、`-board.png`、`-timeline.png`（12px 标题） |
| B2 | 手机设置页「每日结算」竖排 + 开关溢出；反馈行错序 | 390×844 → 底部「对象」→ 设置 → 滚到「自动化」 | `mobile-390-light-settings-scrolled.png`（每日结算 16×96px 竖排、开关 x345..389 超出卡片 372；「开 动效 [开关]」「关 提示音 [开关]」） |
| B3 | 右侧栏字段全部 label 上置（非待办对象） | 1440×900 → 账单 / 日程 / 联系人 / 书单 → 点任意一行打开抽屉；对照待办抽屉 | `pc-1440-light-drawer-bill.png` / `-event.png` / `-contact.png` / `-custom.png`（label box 351、行高 54–56）vs `-todo.png`（状态 label 76） |
| B4 | 首页 composer 悬空 / 有事实仍垂直居中 | 1440×900 打开记录页（存在待办与今日结算）→ 量 `[data-scope-kind]` 或目测底部大段留白 | `pc-1440-light-capture-home.png`（composer bottom 661 / 视口 900，gap 239）；`metrics-extra.json extra.homeDesktop` |
| B5 | 深色 AppFlowy 激活按钮对比度 4.29 | 深色主题 → 待办 → 新增视图 → 观察「创建视图」按钮文字（深色暗字） | `pc-1440-dark-af-add-view-panel.png`（computed color `oklch(0.129 0.042 264.695)`，bg `rgb(94,106,210)`） |
| B6 | QuickAdd 输入聚焦无焦点环 | 1440×900 → 待办 → 点击底部「添加待办，回车创建…」输入框 → 观察边框/环 | `focus-ring-input.png`（outline `2px none`、无 shadow、边框 hairline） |
| B7 | 手机 Sheet 打开时 FAB 露半圆压 Tab Bar | 390×844 → 待办 → 点任一行打开 Sheet → 看底部中央 | `mobile-390-light-sheet-todo.png` / `mobile-390-light-sheet-fab2.png`（Sheet bottom 803，FAB y775..831，`peeks=true`） |
| B8 | 周视图停在 00:00、事件被底边截断 | 1440×900 → 日历 → 切「周」 | `pc-1440x900-week.png`（首屏 00:00–15:00，14–16 点事件块在卡底被裁，标题「日历数字…」） |
| B9 | 1024×640 抽屉开启后表头截成单字 | 1024×640 → 待办 → 点任一行打开抽屉 | `rt-1024x640-drawer-todo.png`（表头「执/优/截/子/重」） |

> 非阻断观察：日历右栏列表在 1440 展开态单元格 94×120（纵横比 0.78）是「7 列全可见 + 400 同宽面板」的既定取舍，§10.11 已登记；拖到 640 上限进入窄格（农历隐藏、仅 `+`）仍零重叠零裁切。日历面板为舞台内让位卡（rounded-xl）而非贴视口右缘通栏抽屉，属 item 124/125/128 既定形态。

---

## 6. 证据索引（`docs/design/ui-audit-r31-shots/`，118 PNG + 4 JSON）

- **日历（item128 脚本重跑，25 张 + `metrics.json`）**：`pc-1440x900-default / -panel-open-1228 / -panel-open-1227 / -panel-closed / -dark-default / -dark-panel-open-1228 / -week / -object-sidebar / -6rows-2027-05(-panel-open)`、`pc-1440x700-*`、`pc-1280x720-*`、`pc-1024x640-*`、`pc-768x800-*`、`pc-1440x700-6rows-*`、`pc-1024x640-6rows-*`、`mobile-390x844-default / -day-sheet / -dark-default`。
- **PC 浅色（`metrics-pages.json`）**：`pc-1440-light-capture / objects / table-{todo,note,idea,task,clip,bill,event,contact,custom} / drawer-{todo,bill,event,contact,custom,task,idea,media} / search / settings / pending / history / trash / filter-panel / table-config / new-object`；`pc-1440-light-capture-home`、`pc-1440-light-note-reader`、`pc-1440-light-clip-open`、`pc-1440-light-media-grid`、`pc-1440-light-settings-advanced`、`pc-1440-light-sidebar-hover-overlay`。
- **PC 深色**：`pc-1440-dark-capture-home / -settings / -table-todo / -table-note / -custom / -drawer-todo / -af-add-view-panel`；`mobile-390-dark-capture / mobile-390-dark-todo / mobile-390-dark-settings`。
- **六视图（`metrics-extra.json`）**：`pc-1440-light-af-add-view-panel / af-grid / af-gallery / af-list / af-feed / af-board / af-timeline / af-view-settings / af-list-tools-panel`。
- **响应式（`metrics-final.json`）**：`rt-1440x700-*`、`rt-1280x720-*`、`rt-1024x640-*`（capture / todo / note / bill / media / settings / drawer-todo）。
- **手机（`metrics-pages.json` / `metrics-extra.json` / `metrics-final.json`）**：`mobile-390-light-capture(-home / -after-tab) / objects / todo / note / settings / settings-scrolled / pending / sheet-todo / sheet-fab2 / sheet-fab`。
- **实测 JSON**：`metrics.json`（日历 item128 全量几何/扫描/调宽）、`metrics-pages.json`（逐页 typo / overflow / table / drawer / dark contrast）、`metrics-extra.json`（capture 几何 / Markdown / 六视图 / dark 面板 / sidebar hover / focus）、`metrics-final.json`（断点 / 手机 / docks）。
- **脚本**：审计驱动脚本在隔离临时目录（不在仓库内，未提交）；日历几何直接复用基线脚本 `scripts/verify-item128-cdp.mjs` 重跑（exit 0）。

---

## 7. 建议的执行顺序

1. **先修 P0-3（手机设置样式 3 行 CSS + 2 组件）与 P0-4（首页 class 切换）**：改动小、收益高，当天可闭环。
2. **P0-2 右侧栏统一**：先与 Owner 确认 A/B 方案（默认 400 保持则窄态用 label-left 单列，460+ 才两列；或默认 480），一次改 `DetailPanel`/`ObjectWorkspace`/`index.css` + task/idea/media 三抽屉接入。
3. **P0-1 六视图格式化**：抽 `formatFieldDisplay`（枚举/日期/数组）→ 各 View 传富列，补单测；顺带 P2-4（timeline 14px、popover/tab 溢出）。
4. **P1 批处理**：P1-1（3 处 class + 全站扫描测试）、P1-2（输入 14/34 + 焦点环）、P1-3（手机字阶/触控）、P1-4/5（周视图 + 1024 抽屉口径）、P1-6（FAB）。
5. **P2 与规范校准**：P2-3 文档先行 commit，再 P2-1/2/4/5/6/7。
