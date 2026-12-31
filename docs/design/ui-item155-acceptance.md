# Item 155 · DataView 阶段 2G — 10 对象页 hooks 注入（验收报告）

> 基线：`main bee18c5`（item 148/149 阶段 1A 纯函数 + 1B 10 对象 schema 字段补齐已合并）。
> 写域：`src/features/{todo/TodoView,task/TaskView,idea/IdeaView,note/NotesView,media/MediaView,bill/BillView,event/EventView,contact/ContactView,clip/ClipView,custom/GenericObjectView}.tsx`、
> 新增 `src/utils/uiItem155.test.ts`、3 处旧断言校准、本报告 + `docs/design/ui-item155-shots/`。
> **未改**：`App.tsx` / `ObjectPage.tsx` / `*Schema.ts`（线 B 已冻结）/ `DataView*` 组件 / `index.css` / `scripts/`。
> 实测环境：独立端口（4100–4699 随机）+ `mkdtemp` 隔离 `SHIGUANG_DATA_DIR` + 独立 headless Chrome profile；
> **不触碰 3000 预览与 `~/.shiguang/data`**。截图与度量：`docs/design/ui-item155-shots/{smoke,fields}/`、`fields-before-metrics.json`。

---

## 1. 结论摘要

1. **10 个对象页全部接入线 B 工厂 + 展示 hook 依赖**（表见 §2）：待办补 `onToggleSubtasks`/`isSubtasksExpanded`；笔记由只读常量改为 `createNoteSchema({ blobsById })`；视觉改为 `createMediaSchema({ onMarkReviewed, blobsById })`（吃默认封面角标，删页面自写封面）；联系人补 `blobsById`。其余 6 页的回调已接齐，本轮核对无缺项、只读对象保持只读、自定义配方签名缓存保持。
2. **注入后真正渲染的部分（实测通过）**：笔记画廊 blob 封面（`cover_ref` / `media_refs`，缺省首字回退）2 张图片封面 + 1 张首字回退；视觉默认封面 3 张（1 图片封面 + 2 类型图标占位，3 类型角标、2 未回看点、时长角标 `0:12`/`1:35`）；9 对象 + 书单页全部可打开、默认视图集与回调正常。
3. **标题列 / 字段级 hook 的渲染依赖 D 线**：`DataViewFieldCells` 目前不消费 `schema.renderTitleLeading / renderTitleBadges / renderFieldAffix`（`types.ts` 已定义 Item 146 接口，线 B 已产出节点）。因此待办勾选/子任务展开按钮、笔记 Pin、联系人头像/「我」徽标/生日 affix、视觉/账单/日程字段 affix 在本分支实测计数为 0 —— **注入侧已就位，D 线一落地即可见**（§4 列最小项）。
4. **`verify-v3-fields-cdp.mjs`**：冻结基线（item 147 `main beaa1b4`）52 断言 22 pass / 30 fail → 本分支 **51 pass / 1 fail**（item 148/149 合并前后同为 51/1，item 155 是视图注入层，不改字段/搜索/别名口径）。唯一 FAIL 为「任务：旧列键别名迁移后列顺序保留（`shiguang_columns_task`）→ `storedOrder=[]`」，属 A/B 线（`useDataViewPrefs` / `dataViewModel` 迁移层），非本 item 写域。
5. `pnpm typecheck`、`pnpm test`（1832 pass / 19 skip / 0 fail）、`pnpm build` 与 `pnpm check` 全绿（§6）。

---

## 2. 10 页注入改动

| 页 | 改动前 | 改动后（注入） | 本轮生效的 hook / 行为 |
| --- | --- | --- | --- |
| 待办 `todo/TodoView.tsx` | `createTodoSchema({ onSetTodoStatus })`；`onToggleSubtask`/`onRenameSubtask` 入参悬空 | `createTodoSchema({ onSetTodoStatus, onToggleSubtasks, isSubtasksExpanded })`；页面 `useState<Set<string>>` 持有展开态；`headerStrip` 渲染展开后的 `SubtaskList`（勾选 + 就地重命名接既有 `onToggleSubtask`/`onRenameSubtask`） | `writeField('status')` 可用（看板/inline）；`renderTitleLeading` 出勾选框（写 `done`/`open`）+ 子任务展开按钮（`aria-expanded` 随状态翻转）；`renderFieldAffix`：完成态标题删除线、`due_at` 逾期/临近 tone、`recurrence` 图标 + 下次时间 |
| 笔记 `note/NotesView.tsx` | `schema={noteSchema}`（只读默认常量，无封面） | `createNoteSchema({ blobsById })`（`useMemo` dep `[blobsById]`） | **实测**：画廊封面 `cover_ref` 优先 → `media_refs` 首个 image blob → 缺省首字；默认视图 `list + gallery` 保持；`renderTitleBadges` Pin（待 D） |
| 视觉 `media/MediaView.tsx` | `createMediaSchema({ onMarkReviewed, renderCover: <MediaCover/> })`（页面自写封面，无角标） | `createMediaSchema({ onMarkReviewed, blobsById })`；删 `MediaCover` / `mediaCoverBlobOf` 引用 | **实测**：默认封面 = 图片 blob + 类型图标角标（`data-media-kind-overlay`）+ 未回看点（`data-media-unreviewed`）+ 时长角标；无图 → 类型图标占位（`data-media-cover="icon"`）；`writeField('review')` 写回 `reviewed_at`；`timelineGranularityKey = shiguang_media_timeline_granularity` 保持 |
| 联系人 `contact/ContactView.tsx` | `createContactSchema()`（丢弃 `blobsById` 入参） | `createContactSchema({ blobsById })`（`useMemo` dep `[blobsById]`）；生日横幅 / `sortContactsBy` / `ContactCardBody` 保留 | `renderTitleLeading` = `ContactAvatar`（blob 经 `blobsById` 解析，缺省文字头像）；「我」/「已归档」徽标；生日 affix（🎂 + 今天/还有 N 天 + 7 天内 accent）——待 D；只读（`writeField` 无） |
| 任务 `task/TaskView.tsx` | `createTaskSchema({ onSetState })` + `onMutate` | 核对一致（无需改） | `writeField('status')` ↔ `onSetState`；完成态标题删除线 affix（待 D） |
| 灵感 `idea/IdeaView.tsx` | `createIdeaSchema({ onSetMaturity })` + `onMutate` | 核对一致（无需改） | `writeField('status')` ↔ `onSetMaturity`；Pin 徽标（待 D）；`graph` 例外视图保留 |
| 账单 `bill/BillView.tsx` | `createBillSchema({ onMarkPaid })` + `onMutate` | 核对一致（无需改） | `writeField('status' → paid)` ↔ `onMarkPaid`；金额删除线 / 到期 tone affix（待 D）；`headerStrip` 统计条保留 |
| 日程 `event/EventView.tsx` | `createEventSchema({ relations, contacts })` | 核对一致（无需改；只读：无 `onMutate`/`writeField`） | 参与者解析 / `priority` affix（待 D）；`time_bucket` 分组维度保持 |
| 剪藏 `clip/ClipView.tsx` | `createClipSchema({ onMarkReviewed })` | 核对一致（无需改） | `writeField('review')` ↔ `onMarkReviewed`；`review` 快捷筛选与看板分组保持 |
| 自定义 `custom/GenericObjectView.tsx` | `buildCustomSchema(spec, { specUrn })` + `customSpecSignature` | 核对一致（无需改） | 配方字段增删/改名 → 签名变化 → schema 重建；只读（`writableFields: []`）；非 string 数组保留可读列 |

**旧断言校准（仅涉及上述视图，3 处）**

| 文件 | 断言 | 校准 |
| --- | --- | --- |
| `src/utils/todoCancelUi.test.ts:33` | `createTodoSchema({ onSetTodoStatus })` | → `createTodoSchema({ onSetTodoStatus, onToggleSubtasks, isSubtasksExpanded })` |
| `src/utils/uiItem134.test.ts:254` | 同上 | 同上 |
| `src/utils/uiItem106.test.ts:236` | `mediaView` 含 `renderCover` | → `createMediaSchema({ onMarkReviewed, blobsById })`（封面改由 schema 默认封面承担） |

**新增测试 `src/utils/uiItem155.test.ts`（12 用例，全绿）**：`155-A..E` 源码级 10 页注入断言；`155-F..J` 工厂注入行为（勾选写状态 / 子任务展开切换 / 笔记封面 blob 与首字回退 / 视觉默认封面角标与回看写回 / 联系人头像·徽标·生日 affix / 只读对象无写入口）；`155-K` 自定义配方签名缓存与动态字段；`155-L` 写域约束（未改 schema/DataView DOM）。

---

## 3. 实测冒烟（独立端口 + 隔离数据目录）

探针：仓库外临时脚本 `%TEMP%/item155/smoke.mjs`（复用 `scripts/acceptance/harness.mjs` + `seed.mjs`，seed 33 条；追加真实 1×1 PNG blob 到隔离实例后 PUT 回写：`acc_note_pinned.cover_ref`、`acc_note_draft.media_refs`、`acc_media_nov.media_refs`、`acc_contact_self.avatar_ref`）。
命令：`node %TEMP%/item155/smoke.mjs --out docs/design/ui-item155-shots/smoke`。
结果：`total=15 pass=12 fail=3`（3 个 FAIL 均为「待 D 线消费 schema hook」项，见下）。度量：`docs/design/ui-item155-shots/smoke/metrics.json`（含 `probes` / `item155Seed` / `checks`）。

| # | 断言 | 结果 | 关键度量 |
| --- | --- | --- | --- |
| 1 | 待办打开（默认 `table`） | ok | `rows=5`，`objectRows=10` |
| 2 | 任务打开（`table`） | ok | `rows=3` |
| 3 | 灵感打开（`table,graph`） | ok | `rows=3`，`graph` 例外标签保留 |
| 4 | 笔记打开（`list,gallery`，默认 `list`） | ok | `objectRows=3` |
| 5 | 笔记切画廊 → blob 封面 / 首字回退 | **ok** | `noteCover=2`（`cover_ref` + `media_refs`），`cards=3`（第 3 张首字「验」），两张 `img` `naturalWidth=1` 成功解码；截图 `02-note-gallery-covers.png` |
| 6 | 视觉打开（`gallery`） | ok | `cards=3` |
| 7 | 视觉默认封面（类型图标 / 未回看 / 时长角标） | **ok** | `mediaCover=3`（`image=1` + `icon=2`）、`kindOverlay=3`、`unreviewed=2`、时长角标 `0:12` / `1:35`；截图 `03-media-gallery-covers.png` |
| 8 | 账单打开（`table`） | ok | `rows=4` |
| 9 | 日程打开（`table`） | ok | `rows=3` |
| 10 | 联系人打开（`table`） | ok | `rows=3`，生日横幅 `headerStrip=1` |
| 11 | 剪藏打开（`table`） | ok | `rows=3` |
| 12 | 自定义「书单」打开（`table`） | ok | `rows=2` |
| 13 | 待办标题列勾选 / 子任务展开按钮 | **FAIL（待 D）** | `titleLeadingTodo=0 titleChecks=0 subtaskToggle=0 dueTone=0 recurrenceCell=0` |
| 14 | 联系人头像 /「我」徽标 / 生日 affix | **FAIL（待 D）** | `contactAvatar=0 contactAvatarImage=0 self=0 celebration=0`（生日横幅 `banner=1` 仍正常） |
| 15 | 笔记标题 Pin 徽标 | **FAIL（待 D）** | `titleBadgePin=0`（`objectRows=3`） |

截图（`docs/design/ui-item155-shots/smoke/`）：`01-{todo,task,idea,note,media,bill,event,contact,clip,custom}-default.png`（10 页默认视图）、`02-note-gallery-covers.png`、`03-media-gallery-covers.png`、`04-contact-hooks.png`。

---

## 4. 需 schema / D 线补的最小项（实测缺口）

| # | 缺口 | 归属 | 最小改动 | 影响的本 item 验收点 |
| --- | --- | --- | --- | --- |
| 1 | `DataViewFieldCells` / `DataViewTable` / `DataViewList` 未消费 `schema.renderTitleLeading / renderTitleBadges / renderFieldAffix`（文字内 `titleLeading` / `titleBadges` / `fieldAffix` 全靠 D 线渲染） | **D 线**（`src/components/dataview/DataView*.tsx`，写域外） | 标题单元格（及 `FieldCell`）在三处调用 schema 回调；`FieldCell` 先用 `renderFieldAffix(key, obj, ctx)`，返回 null 再回退 `FieldDisplayBody`；标题列前插 `renderTitleLeading`、后插 `renderTitleBadges`（不改字号字重） | 待办勾选/子任务展开按钮/逾期 tone/循环图标；笔记 Pin；联系人头像/「我」·「已归档」徽标/生日 affix；任务标题删除线；账单金额删除线/到期 tone；视觉 `media_kind` affix；日程 `priority` affix（`verify-v3-fields` 不测这些，属阶段 2 展示恢复验收） |
| 2 | `scripts/acceptance/contract.mjs` 冻结的 DOM 钩子与线 B 现有标记不一致：`DOM_CONTRACT.titleCheck = '[data-title-check]'`、`fieldAffix(kind) = '[data-field-affix="<kind>"]'`；线 B 现产出 `data-title-leading="todo"`、`data-due-tone`、`data-celebration-days`、`data-priority-affix`、`data-money-strike`、`data-media-kind-affix`、`data-title-badge="pin|self|archived"`（后者已对齐） | **B 线（schema）或 D 线（消费层包一层）** | 二选一：① B 线在 `ObjectCheckbox` 外包一层 `[data-title-check]`、affix 节点补 `data-field-affix="due|celebration|recurrence|priority|money|media_kind"`；② D 线消费时在 wrapper 上挂 `data-title-check` / `data-field-affix` | 后续以 `contract.DOM_CONTRACT` 断言展示型恢复的脚本（本轮无脚本断言此二键） |
| 3 | 表格/列表**行内展开**没有槽位：`ObjectViewSchema` 已有 `isSubtasksExpanded` / `onToggleSubtasks`（只驱动展开按钮 `aria-expanded`），但 DataView 无 `renderRowExpansion` 之类出口，无法把 `SubtaskList` 渲染到目标行下方 | **B 线加 schema 可选字段 + D 线渲染**（最小：`renderRowExpansion?: (obj: T, ctx) => ReactNode`，table `tr` 后附 `<tr data-row-expansion>` / list 行尾；或 D 线在 `isSubtasksExpanded` 行内插入展开区） | 过渡实现：本 item 在 `TodoView` 经 `ObjectPage.headerStrip` 渲染展开区（`[data-todo-subtask-panel]`，`SubtaskList` 复用既有勾选/重命名回调）——D 线提供行内槽位后即可删除该过渡面板 | 待办子任务展开后列表可见（当前需 D 线先消费展开按钮才可触发） |
| 4 | `verify-v3-fields` 唯一 FAIL：任务旧列键别名迁移后列顺序保留（`shiguang_columns_task` → `storedOrder=[]`，headers 多出 `status`/`tags`） | **A/B 线**（`useDataViewPrefs` / `dataViewModel` 迁移层） | 修 `shiguang_columns_*` 旧键→`fields.order` 写回（`permission → permission_scope`，旧 `updated` 已生效） | fields 1 条断言 |

> 说明：`renderCover` 是唯一已在 D 线之前被 `DataViewGallery` / `DataViewTimeline` 消费的 hook（Item 137），所以笔记/视觉封面本轮实测即可见。

---

## 5. `verify-v3-fields-cdp.mjs` 前后对比

| 阶段 | 命令 / 输出 | total | pass | fail | 说明 |
| --- | --- | ---: | ---: | ---: | --- |
| 冻结基线（item 147，`main beaa1b4`） | `docs/design/ui-item147-baseline.md` §3 | 52 | 22 | 30 | fields 22/30 红灯基线 |
| item 155 之前（`main bee18c5` + 线 A/B，本次实测） | `node scripts/verify-v3-fields-cdp.mjs --out %TEMP%/item155/fields-before`（度量留档 `ui-item155-shots/fields-before-metrics.json`） | 52 | **51** | **1** | 字段完整性 27/27、搜索 18/18、别名 6/7 |
| item 155 之后（本分支） | `node scripts/verify-v3-fields-cdp.mjs --out docs/design/ui-item155-shots/fields`（截图 12 张 + `metrics.json`） | 52 | **51** | **1** | 与 before 完全一致（本 item 只做视图注入，不改字段/搜索/别名口径）；唯一残留 FAIL = 任务旧列键别名（§4 #4，A/B 线） |

明细：`fields` 组 27/27、`search` 组 18/18、`aliases` 组 6/7。

---

## 6. 质量门

| 门 | 命令 | 结果 |
| --- | --- | --- |
| 类型 | `pnpm typecheck`（`tsc --noEmit`） | 通过 |
| 单测 | `pnpm test` | `tests 1851 / pass 1832 / fail 0 / skipped 19`（AI 真实端点不可达 skip，无 mock） |
| 构建 | `pnpm build`（`vite build` + `esbuild server.ts`） | 通过（仅既有 chunk 体积告警） |
| 全门 | `pnpm check` | 全绿（见提交前实跑） |

---

## 7. 写域 / 文件清单

- 改：`src/features/todo/TodoView.tsx`、`src/features/note/NotesView.tsx`、`src/features/media/MediaView.tsx`、`src/features/contact/ContactView.tsx`
- 核对未改：`src/features/task/TaskView.tsx`、`src/features/idea/IdeaView.tsx`、`src/features/bill/BillView.tsx`、`src/features/event/EventView.tsx`、`src/features/clip/ClipView.tsx`、`src/features/custom/GenericObjectView.tsx`
- 旧断言校准：`src/utils/todoCancelUi.test.ts`、`src/utils/uiItem106.test.ts`、`src/utils/uiItem134.test.ts`
- 新增：`src/utils/uiItem155.test.ts`、`docs/design/ui-item155-acceptance.md`、`docs/design/ui-item155-shots/`（`smoke/` 12 张截图 + `metrics.json`；`fields/` 12 张截图 + `metrics.json`；`fields-before-metrics.json`）
- 未动：`src/App.tsx`、`src/features/ObjectPage.tsx`、`src/features/*/*Schema.ts`、`src/components/dataview/*`、`src/index.css`、`scripts/`

## 8. 遗留

1. **D 线消费 schema hook**（§4 #1/#2/#3）：待办勾选/子任务展开按钮与行内展开区、笔记 Pin、联系人头像/徽标/生日 affix、字段级 affix 的**真实渲染**需 D 线合并后在集成分支复测一次冒烟（本分支探针可直接复跑：`%TEMP%/item155/smoke.mjs`；D 线落地后 3 个 FAIL 应转 ok）。
2. **任务旧列键别名迁移**（§4 #4）：1 条 fields 断言归 A/B 线。
3. 本报告中的冒烟为桌面 1440×900；移动端 390×844 冒烟与 `verify-v3-*` 其余 4 份脚本（viewset/group/align/typography）不在本 item 范围。
