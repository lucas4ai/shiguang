# Item 136 验收报告 — v3.0 阶段 3B：对象接入（账单 / 日程 / 联系人）

**基线**：本地 `main` `0c7a431`（item 134 v3.0 阶段 2 DataView 基座 + 待办试点）
**规范**：`docs/design/design.md` v3.0（§21 字阶 · §22 组件 · §24 DataView · §26 对象页）+ `docs/design/architecture-v3.md`（§3.2 对象口径表 · §5 阶段 3B · §8 文件所有权）
**范围**：账单 Bill / 日程 Event / 联系人 Contact 三对象接入 `DataView`（只读看板）；不删除旧组件文件，不改其它对象与 `src/App.tsx`，不改共享层契约（仅 1 处可选 props + 2 处只读口径最小扩展，见 §5）。
**实测脚本**：`scripts/verify-item136-cdp.mjs`（独立端口 + 隔离 `SHIGUANG_DATA_DIR` 临时目录 + 临时 Chrome profile，不触碰 3000 预览与 `~/.shiguang/data`）
**证据**：`docs/design/ui-item136-shots/`（42 张截图）+ `docs/design/ui-item136-shots/metrics.json`（**50/50 checks 全绿**）

---

## 1. 改动清单

### 新增：三对象 schema（纯数据描述 · 无 JSX / 无副作用）

| 文件 | 职责 |
| --- | --- |
| `src/features/bill/billSchema.ts` | 账单 schema：`BILL_FIELDS`（title / status / amount / billing_cycle / category / account / due_at / tags + defaultHidden auto_renew / reminder_at / notes / updated_at）+ `createBillSchema({ onMarkPaid })`（writeField 仅映射 `status → paid` 的 toggle；status 字段 `writable: false` → 看板只读）+ `billSchema` 只读默认实例 |
| `src/features/event/eventSchema.ts` | 日程 schema：`EVENT_FIELDS`（title / status / time / recurrence / location / attendees / tags + defaultHidden start_at / priority / all_day / reminder_at / content / updated_at）+ `filterOnlyFields: [{ key: 'time_bucket' }]`（派生时间桶：今天 / 即将 / 已过）+ `createEventSchema({ relations, contacts })`（参与者 refs 解析）+ `eventStatusOf` / `eventTimeBucketOf` |
| `src/features/contact/contactSchema.ts` | 联系人 schema：`CONTACT_FIELDS`（title / status / category / phone / email / organization / location / birthday / tags + defaultHidden summary / reminder_at / updated_at）+ `filterOnlyFields: [{ key: 'upcoming_celebration' }]`（派生「近期生日 / 纪念日」）+ `createContactSchema()` + `contactTitleOf` / `contactStatusOf` / `contactHasUpcomingCelebration` |

### 改造：三对象页面薄壳（`<ObjectPage schema/>`，导出名与 props 不变）

| 文件 | 改动 |
| --- | --- |
| `src/features/bill/BillView.tsx` | 568 → ~140 行：筛选/排序（`sortBillsBy` + 旧 `shiguang_sort_<urn>` 偏好）→ `createBillSchema({ onMarkPaid })` → `<ObjectPage/>`；保留页头摘要条（HeaderStrip：本月已付 / 未来 7 天待扣 / 订阅年化成本，按币种分组）作为 `headerStrip`；删除旧 AppFlowy 六视图 / TableConfig / BoardConfig / 旧列定义 / 内联 `ObjectQuickAdd`；`onCreate` → 顶栏「新建账单」（ObjectFormModal），空态「跳到输入框」聚焦底部 composer；`onQuickCreate` 仍接受（兼容 App，不渲染内联输入） |
| `src/features/event/EventView.tsx` | 554 → ~110 行：`sortEventsBy` + `createEventSchema({ relations, contacts })` → `<ObjectPage/>`；参与者 / 地点 / 时间范围（含全天）/ 循环（含下次触发）全部保留在 schema 字段；删除旧 AppFlowy 六视图 / 旧列定义 / 内联 `ObjectQuickAdd`；`onSetStatus` 仍接受（只读看板口径，无通用状态写入口） |
| `src/features/contact/ContactView.tsx` | 661 → ~230 行：`sortContactsBy` + `createContactSchema()` → `<ObjectPage/>`；保留 7 天内生日 / 纪念日横幅（HeaderStrip，`headerStrip`）与兼容导出（`CONTACT_VIEWS` / `CONTACT_SORT_OPTIONS` / `ContactSortKey` / `ContactViewId` / `sortContactsBy` / `ContactCardBody`）；删除旧 AppFlowy 六视图 / 旧列定义 / 内联 `ObjectQuickAdd` |

### 共享层最小扩展（只读边界内，均为可选/只读口径，已登记 §5）

| 文件 | 改动 |
| --- | --- |
| `src/features/ObjectPage.tsx` | 新增可选 prop `headerStrip?: ReactNode`（页头下固定摘要条 `[data-object-header-strip]`，`shrink-0` 不随内容区滚动；缺省不渲染） |
| `src/components/dataview/dataViewModel.ts` | `groupableFieldsOf` 排除 `writable: false` 的只读字段 → 只读对象工具栏分组下拉禁用并提示「该对象无可用状态字段」；只读看板仍按 `schema.boardField` 分列展示 |
| `src/components/dataview/DataViewToolbar.tsx` | 只读看板（`isBoard && groupable.length === 0`）显示可见提示 `[data-dataview-board-hint]`「该对象无可用状态字段 · 只读看板」（原仅 group wrap `title` 提示） |

### 测试 / 脚本 / 文档

- 新增 schema 单测：`src/features/bill/billSchema.test.ts`、`src/features/event/eventSchema.test.ts`、`src/features/contact/contactSchema.test.ts`（kind 合法性 / 枚举中文化 / fieldDisplay 零 raw / 只读看板口径 / 派生只进筛选 / 参与者 refs / 生日派生口径 / writeField toggle）。
- 新增验收不变量：`src/utils/uiItem136.test.ts`（A–G：schema 契约、薄壳无旧实现、共享层只读扩展、三对象零 raw 路径、规范/验收/截图/metrics、零新依赖）。
- 校准受三对象页改动影响的旧测试（不删不变量，按新结构落点）：`uiItem100`（循环列 → eventSchema + FieldCell `data-field-key`）、`uiItem115`（115-7：三对象移出内联 ObjectQuickAdd 列表 → ObjectPage + 无内联输入）、`uiItem76`（三对象改走 ObjectPage + DataView）、`uiItem79`（79-2 / 79-3：同上，状态字段落 schema）、`uiR12Table`（剩余 5 对象仍复用旧 ObjectTable；三对象改判 ObjectPage + schema）。
- 新增 `scripts/verify-item136-cdp.mjs`（50 checks + 42 张截图 + metrics.json）。
- 文档：`docs/design/design.md` 新增 §24.13（Item 136 落地记录）；`docs/design/architecture-v3.md` 阶段 3B 标为已完成；本验收报告。

---

## 2. 三对象 schema 摘要

### 通用口径（三对象共同遵守）

- 所有列 / 卡片 / 列表 / 动态 / 时间线输出统一经 `fieldDisplay`（`DataViewFieldCells` 唯一出口）：枚举 / 状态走中文 `options.label` + 语义色点；日期 / 数量 / 金额 `tabular-nums` 右对齐；标签走胶囊（≤2 + `+N`）；空值 `—`。
- **只读看板**：三对象所有字段 `writable: false`、无通用写入口 → `DataViewBoard.writable = false` → **不渲染任何 `DragHandle`**、卡片不可拖、无浮层；`groupableFieldsOf` 为空 → 工具栏分组下拉禁用 + 提示「该对象无可用状态字段」；看板仍按 `schema.boardField` 只读分列展示（列可折叠）。
- **派生字段只进筛选**：派生项只放 `filterOnlyFields`，不进入 `fields.order` / 字段配置 / 数据列 / `view.sort`，仅在筛选面板「派生筛选」optgroup 出现；`viewTypeAvailability(board)` 仍为可用（看板分组字段由 `findFieldDef` 在 `filterOnlyFields` 中解析）。
- **四类拖拽（只读对象无跨列拖拽）**：列重排（表头 `DragHandle` + 2px accent 竖线，键盘 Space/←→/Space）、列宽（右缘 8px 手柄 + 竖线 + `NNNpx` tooltip + 键盘 ±8 + 双击自适应）、行顺序（行首 `DragHandle` + 横线 + `manualOrder`，键盘 Space/↑↓/Space）、字段布局（字段配置面板拖拽 + `DropIndicator`）全部可用并落 `data_views_v2`。
- **持久化**：视图集合 → meta `data_views_v2`（`Record<specUrn, ViewConfig[]>`，内置 6 视图 id = 类型，不可删；自定义 `af_*`）；当前视图 → localStorage `shiguang_view_<urn>`；旧 `appflowy_views_v1` 读迁移写回（v1 不删）；旧 `shiguang_columns_<bill|event|contact>` / `shiguang_board_<bill|event|contact>` 作为内置 table / board 种子并入（短名兼容）；旧 `shiguang_sort_<urn>` 仍作为页面默认行序读取（排序面板写 `view.sort`）。

### 账单 `SPEC_URNS.BILL`（`billSchema.ts`）

| 字段 | kind | 说明 |
| --- | --- | --- |
| `title` | text (220) | 名称（缺省「未命名账单」） |
| `status` | status · writable:false (96) | 选项：未支付 / 已逾期 / 已支付 / 已取消；display = `billStatusOf`（含派生 `overdue`） |
| `amount` | money (104) | CNY → `fieldDisplay` money 数值分支（`¥3,200` / `¥1.2 万`）；外币保留币种前缀（`USD 24.00`）；右对齐 |
| `billing_cycle` | enum · writable:false (88) | 一次性 / 每月 / 每季度 / 每年（修旧 raw 枚举） |
| `category` / `account` | text (100 / 110) | 自由文本 |
| `due_at` | date (120) | 「扣款日」`MM-DD`（跨年 `YYYY-MM-DD`）；右对齐 |
| `tags` | tags (140) | 胶囊 |
| `auto_renew` / `reminder_at` / `notes` / `updated_at` | bool / datetime / longtext / datetime | `defaultHidden` |

- `boardField: 'status'`（只读分列：未支付 / 已逾期 / 已支付 / 已取消）· `timelineField: 'due_at'` · `feedField: 'updated_at'`。
- 写入口：`createBillSchema({ onMarkPaid })` 的 `writeField` 仅把 `status → paid` 映射到既有 `onMarkPaid`（architecture-v3 §3.2「onMarkPaid 仅 toggle，非通用 → board 只读」）；`status` 字段 `writable: false` → 看板仍不显示拖拽手柄。
- 摘要条（HeaderStrip，保留）：本月已付（OpLog 派生）/ 未来 7 天待扣 / 订阅年化成本，按币种分组。

### 日程 `SPEC_URNS.EVENT`（`eventSchema.ts`）

| 字段 | kind | 说明 |
| --- | --- | --- |
| `title` | text (220) | 标题（缺省「未命名日程」） |
| `status` | status · writable:false (96) | 已安排 / 进行中 / 已完成 / 已取消；缺省 `scheduled` |
| `time` | text · align:right (160) | 时间范围：`全天` / `15:00–17:00` / 跨天 `12-25 15:00 – 12-26 09:00` / `时间待定` |
| `recurrence` | text (180 · maxChars 28) | 循环文案 + 下次触发（`recurrenceDisplayInfo`：`每周同一天 · 下次 2027-01-07 09:00`） |
| `location` | text (130) | 地点 |
| `attendees` | refs (140) | 参与者（relations + contacts → `summarizeEventAttendees` → 姓名，`张三、李四 +1`；无则 `—`，不输出对象 JSON） |
| `tags` | tags (140) | 胶囊 |
| `start_at` / `priority` / `all_day` / `reminder_at` / `content` / `updated_at` | datetime / priority / bool / datetime / longtext / datetime | `defaultHidden`（`start_at` 作 timeline 日期轴 + 排序字段；`content` 进搜索） |

- 派生筛选项（`filterOnlyFields`）：`time_bucket`（时间分组：今天 / 即将 / 已过，kind status · writable:false · options 中文，display = `eventTimeBucketOf`）。
- `boardField: 'time_bucket'`（只读分列：今天 / 即将 / 已过）· `timelineField: 'start_at'` · `feedField: 'updated_at'`。
- 写入口：无（`writeField` 缺省 → 看板只读）；`onSetStatus` prop 保留兼容 App，不作为看板写入口。

### 联系人 `SPEC_URNS.CONTACT`（`contactSchema.ts`）

| 字段 | kind | 说明 |
| --- | --- | --- |
| `title` | text (180) | 姓名（`contactTitleOf`，缺省「未命名联系人」；详情保留「我」置顶与头像） |
| `status` | status · writable:false (88) | 活跃 / 已归档（缺省 active） |
| `category` | text (100) | 分组（自由文本）；看板分列字段 |
| `phone` / `email` / `organization` / `location` | text (130 / 170 / 130 / 110) | 既有列保留 |
| `birthday` | date (120) | 生日（含出生年份 → `YYYY-MM-DD`；7 天内生日 / 纪念日由横幅 + 派生筛选项呈现） |
| `tags` | tags (140) | 胶囊 |
| `summary` / `reminder_at` / `updated_at` | longtext / datetime / datetime | `defaultHidden` |

- 派生筛选项（`filterOnlyFields`）：`upcoming_celebration`（近期生日 / 纪念日：7 天内且非归档；bool 语义，筛选面板 是 / 否）。
- `boardField: 'category'`（只读分列：按分类动态桶，未知值「未设置」）· `timelineField: 'updated_at'` · `feedField: 'updated_at'`。
- 摘要条（HeaderStrip，保留）：7 天内「近期生日 / 纪念日」横幅（`listUpcomingContactCelebrations`）。
- 写入口：无（`writeField` 缺省 → 看板只读）。

---

## 3. 实测证据（`verify-item136-cdp.mjs` · 50/50）

| 验收项 | metrics.checks | 证据（metrics 字段 / 截图） |
| --- | --- | --- |
| 旧偏好迁移（账单：`appflowy_views_v1` + `shiguang_columns_bill` + `shiguang_board_bill` → 自动写 `data_views_v2`） | `migrationV2Written` / `migrationLegacyViewKept` / `migrationTableOrderKept` / `migrationTableHiddenKept` / `migrationBoardCollapsed` / `migrationLegacyTabVisible` | `migration.tableOrder = title, amount, status, due_at, tags, category, …`；`tableHidden = [tags]`；`boardCollapsed = [cancelled]`；`af_legacy_bill` 标签可见 |
| 三对象打开 + 六视图可用 + 零 raw 值 | `allObjectsOpened` / `sixViewsPerObject` / `rawValuesZero` | `objects.{bill,event,contact}.views.{table,board,gallery,list,feed,timeline}` `rawMatches=[]`（raw 扫描覆盖 unpaid/paid/overdue/cancelled/scheduled/in_progress/done/active/archived/one_time/monthly/quarterly/yearly/high/medium/low + ISO + `[object Object]`）；截图 `pc-1440-light-{obj}-view-{viewId}.png`（18 张） |
| 看板只读：分列展示 + **零拖拽手柄** + 分组禁用与提示 + 跨列拖拽不写回 | `boardReadonlyColumns` / `boardReadonlyNoHandles` / `boardGroupHint` / `boardCrossColNoWrite` | 账单 4 列（未支付 2 / 已逾期 1 / 已支付 1 / 已取消 1）、日程 3 列（今天 1 / 即将 1 / 已过 2）、联系人 4 列（朋友 2 / 同事 1 / 未设置 1 / 合作伙伴 1）；`handlesInBoard=0`、`draggableCards=0`；`groupDisabled=true`、`groupTitle`/`hintText` 含「该对象无可用状态字段」；跨列拖拽尝试 `overlayDuring=false`、`statusBefore===statusAfter`、卡片仍在源列；截图 `pc-1440-light-{obj}-board-readonly.png` + `mobile-390-light-{obj}-board.png` |
| ① 列重排（指示线 + 键盘 + reload 持久化） | `colReorderIndicator` / `colReorderChanged` / `colReorderPersisted` / `colKeyboard` | 三对象：`indicator = { present:true, w:2, bg: rgb(94,106,210), dragging:true }`；键盘 Space→ArrowRight→Space 生效；截图 `pc-drag-{obj}-01-column-reorder.png` |
| ② 列宽（指示线 + tooltip + 键盘 ±8 + reload） | `colResizeIndicator` / `colResizeChanged` / `colResizeKeyboard` / `colResizePersisted` | `indicator.tooltip = 159px / 159px / 151px`；键盘 +8px（`159→167`、`159→167`、`151→159`）；截图 `pc-drag-{obj}-02-column-resize.png` |
| ③ 行顺序（指示线 + 键盘 + reload） | `rowReorderIndicator` / `rowReorderChanged` / `rowReorderPersisted` / `rowKeyboard` | 三对象：`indicator = { present:true, h:2, w:1312, bg: rgb(94,106,210) }`；键盘 Space→ArrowDown→Space + aria-live「已拿起/移动到…」；截图 `pc-drag-{obj}-03-row-reorder.png` |
| 拖拽落盘（`data_views_v2`） | `dragPersistedToMeta` | 三对象 table 视图均写入 `fields.order` / `fields.widths` / `manualOrder` |
| 视图 CRUD + 内置不可删 + 三对象内置视图落库 | `viewCreate` / `viewRename` / `viewDuplicate` / `viewDelete` / `viewPersisted` / `builtinUndeletable` / `cleanPerObjectBuiltins` | 账单新增 gallery「验收视图」→ 改名「验收视图改名」→ 复制 → 删副本 → reload 保持；三对象 `table/board/gallery/list/feed/timeline` 均在 `data_views_v2` |
| 面板：筛选（账单状态=已逾期）/ 排序 / 字段配置（派生不列 + 拖拽）/ 密度 / 派生筛选只进筛选 | `billFilterStatusOverdue` / `sortPanel` / `fieldConfigDerivedHidden` / `fieldConfigDrag` / `densityCompact` / `derivedFiltersFilterOnly` | 账单筛选 overdue → 1 行（房租）且清除后恢复 5 行；排序按金额；字段配置无 derived key 且拖拽生效；密度声明行高 36 ↔ 实测 37/33；日程派生「时间分组」/ 联系人派生「近期生日 / 纪念日」仅在筛选面板「派生筛选」optgroup 出现；截图 `pc-panel-01-bill-filter-overdue.png` / `pc-panel-02-field-config.png` / `pc-panel-03-event-filter-derived.png` |
| 既有能力保留 | `billHeaderStrip` / `eventAttendeesRetained` / `contactBirthdayBanner` | 账单摘要条「未来 7 天待扣 ¥4,200.00 · USD 24.00 / 订阅年化成本 …」；日程有参与者 / 地点 / 时间列且渲染「张三」（关系解析）；联系人横幅「近期生日 / 纪念日 · 张三 · 生日（3 天后）」+ 生日 / 分类列 |
| 布局铁律：无内联输入 / composer 落底 / 一页不滚动 / 仅内容区滚动 / 关键区固定 | `noInlineQuickAdd` / `composerDocked` / `singleScrollArea` / `fixedChrome` | 三对象：`quickAddCount=0`；`composerBottom=884`（900 视口）；`pageScroll 740=740`、`mainScroll 900=900`；`contentScrollable=auto`；滚动前后 header/tabs/toolbar top 差 0 |
| 字阶 6 档（浅 / 深） | `fontScaleSixTiers` | 三对象浅色 + 深色：`badCount=0`，`sizeSet ⊆ {11,12,14,16,18,20}` |
| 手机 390×844 卡片降级 + 只读看板 + FAB 落底 | `mobileCardsUsable` / `mobileBoard` | 三对象：`cardsVisible=1` / `gridVisible=0` / `cardRows=5/4/5` / `overflowX=0` / `pageScroll 759=759` / FAB 落底 `bottom=831`（844 视口）；看板列 4/3/4、`handles=0`、提示可见；截图 `mobile-390-light-{obj}-cards.png` / `mobile-390-light-{obj}-board.png` |
| 截图存档 | `screenshots`（42 张） | `docs/design/ui-item136-shots/*.png`（六视图 ×3、只读看板 ×3、拖拽 ×9、面板 ×3、深色 ×3、手机 ×6 等）+ `metrics.json` |

### 质量门

- `pnpm check`（`tsc --noEmit` + 全部单测 + `vite build`）全绿。
- `pnpm build` 全绿。
- 零新依赖（`package.json` dependencies 未变）。

---

## 4. 共享层改动说明（最小可选 / 只读口径）

| 文件 | 改动 | 兼容性 |
| --- | --- | --- |
| `src/features/ObjectPage.tsx` | 可选 prop `headerStrip?: ReactNode`（页头下 `[data-object-header-strip]` 固定摘要条） | 缺省不渲染，待办页与既有调用零影响 |
| `src/components/dataview/dataViewModel.ts` | `groupableFieldsOf` 过滤 `writable: false` | 待办 `status`/`priority` 显式 `writable: true`，行为不变；只读对象分组下拉禁用并触发既有提示文案 |
| `src/components/dataview/DataViewToolbar.tsx` | 只读看板（`isBoard && groupable.length === 0`）渲染可见提示 `[data-dataview-board-hint]`「该对象无可用状态字段 · 只读看板」 | 可写看板（待办等）不渲染；仅补可见提示，原 `title` 提示保留 |

---

## 5. 遗留 / 需拍板

1. **联系人头像列**：`DataView` 通用字段无 avatar kind，联系人表格 / 列表不再显示头像（详情侧栏、旧 `ContactCardBody` 保留头像；画廊用首字封面）。如需表格内头像，建议阶段 4+ 以 schema 可选 `renderLeading` 统一支持。
2. **联系人生日倒计时**：表格 `birthday` 列为日期（含出生年份 → `YYYY-MM-DD`）；「N 天后 / 今天」倒计时由页头横幅（7 天内）+ 派生筛选项 + 详情呈现，未在每行内重复。
3. **联系人卡片视图**：旧 `card` 视图 id 不在 v2 内置视图集合（`gallery` 承担卡片网格；`shiguang_view_<contact>` 存 `card` 时回退首个内置 `table`；`list` 命中内置「列表」）。如需别名迁移（`card → gallery`）需在共享 `useDataViewPrefs` 加一次性映射，本批按 §8 共享层只读未改。
4. **旧 `shiguang_sort_<urn>` 偏好**：仍作为三对象页面默认行序读取（`readSortValue` + `sortBillsBy/sortEventsBy/sortContactsBy`）；排序面板写视图级 `view.sort`（`data_views_v2`），旧键不再双写（与 architecture-v3 §4.4 回滚口径一致）。
5. **日程参与者解析**：`createEventSchema({ relations, contacts })` 依赖 App 传入的 `relations` / `contacts`；关系更新后 schema `useMemo` 重算，但 `useDataViewPrefs.schemaKey` 不含 `filterOnlyFields`（无影响：参与者在 `fields` 内且仅显示值变化）。
6. **旧组件下线**：`ObjectQuickAdd` / `Board` / `CardView` / `ObjectTable` / `AppFlowyView*` 文件保留待阶段 3 末统一删除；`src/features/views` 薄适配层仍在其它 5 对象页使用。
7. **手机端对象页 composer**：沿用既有 `MobileComposerDock` FAB 规则（§28.4，统一收口在阶段 7）；本批保证 `<md` 卡片降级可用、无横向溢出、一屏不滚动、FAB 落底。
8. **旧测试 `uiItem100` 的 `data-recurrence-cell` / `data-recurrence-chip` 锚点**：旧 DOM 锚点随旧表格退役，循环列改由 `DataView` `FieldCell` 统一输出（`data-field-key="recurrence"`）；断言已按新结构校准（不删不变量）。
