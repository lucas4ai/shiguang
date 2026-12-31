# Item 152 验收记录 · v3 DataView 阶段 2E1（List + Gallery 分组渲染与折叠）

> 基线 `main bee18c5`（item 148/149 合并后）。证据：`docs/design/ui-item152-shots/`（`group-before/` `group/` `e1/` 各自 `metrics.json` + 截图）。
> 探针：独立端口（4100–4699 随机）+ `mkdtemp` 隔离 `SHIGUANG_DATA_DIR` + 独立 headless Chrome profile（`scripts/acceptance/harness.mjs`），不接触 3000 / `~/.shiguang/data`。
> 写域：`src/components/dataview/DataViewList.tsx`、`src/components/dataview/DataViewGallery.tsx`、新增 `src/utils/uiItem152.test.ts`、本文件 + 截图；**未改** `DataView.tsx` / `DataViewFieldCells.tsx` / `dataViewModel.ts` / `types.ts` / `viewConfig.ts` / `useDataViewPrefs.ts` / `*Schema.ts` / `index.css` / 其它组件。

---

## 1. 改动

### 1.1 `DataViewList.tsx`

- **分组**：`view.groupBy` + `orderedRows` → `groupRowsByField(schema, orderedRows, view.groupBy, { keepEmpty: false, collapsedGroups: view.collapsedGroups ?? [] })`；`keepEmpty: false` 只过滤 0 行枚举桶（空值行仍落入「未设置」桶显示）。键盘行拖拽进行中（`kbIds`）退化为平铺；有效分组为空（`groupBy` 指向已删字段）同样回退平铺；无 `groupBy` 保持原平铺 DOM 不变。
- **分组头**：`<section data-dataview-group-section>` + `<div data-dataview-group-header="<组值>">`（高 32 = `V3_VIEW.groupRowHeight`，`bg-surface-3`、12/600 `ink-muted`）+ 内层原生 `<button data-group-toggle aria-expanded>`（`ChevronDown` 旋转指示 + label + 计数 `tabular-nums`，计数前显式空格分隔，如 `2026-12 2`）。原生 button → Enter/Space 键盘可达。
- **折叠**：`group.collapsed` 为真时不渲染 `group.rows`（DOM 隐藏，组头+计数仍在）；点击写 `onViewChange({ collapsedGroups: [...] })`（按组值去重集合，加入/移除），经 `useDataViewPrefs.updateView` → `sanitizeViewForSchema` → `repository.setMeta('data_views_v2')` 持久化。
- **展示 hook**：`renderTitleLeading`（行首、按钮外，避免嵌套 button）、`renderTitleBadges`（标题后，同一 flex 行）、`renderFieldAffix`（title / meta 字段：非 `null` 时**替换**纯文本，产出 `data-field-key` / `data-field-kind` / `data-field-affix` 锚点；`null` 回退 `FieldCell`）。统一走 `displayOf`/`FieldCell`，零 `obj.payload` 直读。
- **保持**：行高 40/56（compact 32/48）、`data-list-row` / `data-object-row` / `data-drag-row`、`DragHandle` / `DropIndicator` / `useDataViewDrag` / `liveRegion` / `updateManualOrderForMove`、行尾 `ChevronRight`、分组时 `canReorder=false`（禁行拖，§24.8.1 允许「组内或禁用二选一」）。

### 1.2 `DataViewGallery.tsx`

- **分组**：`groupRowsByField(schema, rows, view.groupBy, …)`；分组时根容器改为 `flex flex-col gap-4`（保留 `data-dataview-gallery` / `data-card-size` / `data-grouped`），每组 `<section data-dataview-group-section>` + 分组头（同 List token：32px、`bg-surface-3`、label + 计数、原生 button `data-group-toggle` + `aria-expanded`）+ 组内 `grid gap-3 <cardSize 列数>`；折叠隐藏整个组内网格；无 `groupBy` 保持原网格 DOM。
- **月份分组**：`view.groupBy === 'captured_month'` 时额外给每个分节挂 `data-gallery-month-group="<YYYY-MM>"`（`contract.DOM_CONTRACT.monthGroup`）；`mediaSchema` 的 `captured_month`（`filterOnlyFields` 派生 text）无 options → 动态桶，标签 `YYYY-MM`，按月分节排序（11 月 1 张 / 12 月 2 张）。
- **折叠持久化**：新增可选 `onViewChange?: (patch: ViewConfigPatch) => void`；`DataView.tsx` **未改**（仍原样传 5 个 props），Gallery 缺省回退 `useDataViewPrefs(schema)`（与 `DataView` 同一模块级缓存 + 订阅）调用 `updateView(view.id, patch)`，实测刷新后折叠态保留。后续 D/F 线只需在 `DataView.tsx` 传 `onViewChange={updateView}` 即可去掉回退。
- **展示 hook**：`renderCover`（null/undefined → 首字 `<span>{initial}</span>`，封面 16:9 `aspect-video` 保留）；`renderTitleLeading` / `renderTitleBadges`（标题行 `min-w-0 flex-1` + 徽标）；`renderFieldAffix`（title + meta 字段；非 null 替换，保留 `data-field-key` / `data-field-kind` / `data-field-affix` 锚点）。
- **保持**：cardSize S/M/L 列数（`s: grid-cols-2 md:3 xl:5` / `m: grid-cols-1 sm:2 lg:3 xl:4` / `l: grid-cols-1 lg:2 xl:3`，移动 m/l 单列、s 两列）、卡片 padding 12、标题/摘要 2 行截断、`FieldCell` 出口、`schema.renderCover` 正则不回归。

### 1.3 测试

- 新增 `src/utils/uiItem152.test.ts`（6 test / 全绿）：分组头 + 折叠 + `aria-expanded` + `collapsedGroups` 写回（两视图）、`data-gallery-month-group` + 月份纯函数分桶 + 空值「未设置」桶、cover / titleLeading / titleBadges / fieldAffix 替换与 `data-*` 锚点、cardSize S/M/L + 行高 40/56（compact 32/48）+ 无内联 CSS + `DataView.tsx` 原样调用断言。
- 旧测试**无需校准**：`uiItem134`（134-B 出口 / 134-C 拖拽原语）、`uiItem81`（`<FieldCell` 先于 `<ChevronRight`）、`uiItem135/139/106` 均原样通过（未放宽任何断言）。

---

## 2. `verify-v3-group-cdp.mjs` 前后实测

命令：`node scripts/verify-v3-group-cdp.mjs --fail-baseline --out docs/design/ui-item152-shots/<dir>`（`--fail-baseline` 仅报告；前 = `group-before/`，后 = `group/`；同一基线 `bee18c5`，中间仅替换这两个组件文件）。

| | total | pass | fail |
| --- | ---: | ---: | ---: |
| 前（`group-before/metrics.json`） | 64 | 45 | 19 |
| 后（`group/metrics.json`） | 64 | **52** | **12** |

> 注：item 147 文档记录的 22/25（47 total）是 main `beaa1b4`（148/149 未合并）；本基线 `bee18c5` 已含 A/B/C 线纯函数与 schema，故起点为 45/19。

**由本项翻绿（7 条，全部为 list/gallery）**

- 待办/list/status：出现分组头且分组齐全（`open,in_progress,done,cancelled`）+ 组内行数/计数（`open:2/2 in_progress:1/1 done:1/1 cancelled:1/1`）
- 待办/gallery/status：出现分组头且分组齐全 + 组内行数/计数
- 视觉/gallery/review：出现分组头且分组齐全（`unreviewed,reviewed`）+ 组内行数/计数
- 视觉/gallery/media_kind：出现分组头且分组齐全（`whiteboard,receipt,video`）

**仍红灯（12 条）与归因（均不在本项写域）**

| 断言 | 数量 | 实测 | 归因 |
| --- | ---: | --- | --- |
| 账单/table/status 组头+计数 | 2 | `groups=[unpaid, overdue, cancelled]`（期望 `paid`） | 表格 + B 线 `billStatusOf`：`paid` 且 `due_at` 已过 → `overdue`（`billUtils.ts:58-70`），与验收种子/期望口径不一致 |
| 笔记/list/status 组头+计数 | 2 | `groups=[draft]`（期望 `published,draft`） | List 分组渲染正确（已出组头）；`noteSchema` 的 `NOTE_STATUSES` 无 `published`，`getNoteMeta` 归一化为 `draft`（B 线 schema/种子枚举口径） |
| collapse ×4（table 折叠 + aria + reload + button 语义） | 4 | 脚本在**待办 table** 上测折叠：`[data-dataview-group-row]` 无 toggle | D 线 / 151 表格核心（或 153）：`DataViewTable` 分组行折叠（table 移动卡片同理） |
| mobile ×2（390×844 表格卡片分组） | 2 | `[data-dataview-table-cards]` 平铺 `groups=[]` | D 线 / 151：`DataViewTable` 手机卡片分支消费 `groupBy` |
| unsupported ×2（feed / timeline 控件口径） | 2 | 控件 `disabled=false`、无可见说明、无分组 | 153（视图/泳道）+ 154（工具条禁用与可见提示） |

> List/Gallery 的折叠、持久化、键盘、移动端不在 `verify-v3-group` 覆盖内（该脚本折叠/移动只测 table），由下方探针实测补齐。

---

## 3. List + Gallery 独立探针实测（25/25 pass）

`docs/design/ui-item152-shots/e1/metrics.json`（`acc152-e1`，隔离实例，25 断言全绿 + 11 张截图）。

| 分组 | 实测 |
| --- | --- |
| 分组（list） | 待办 list 按 status：4 组、计数 `open 2 / in_progress 1 / done 1 / cancelled 1`、`loose=0`；分组头实测高 **32px**、`BUTTON[data-group-toggle]`、`aria-expanded="true"`、文本 `未开始 2` |
| 折叠 + 持久化（list） | 点击 → `aria-expanded=false`、行 5→3；`reload` 后仍 `false`、3 行；再次点击恢复 5 行 |
| 键盘（list） | 原生 button focus 后 `Enter` → `false`、`Space` → `true`（原生按键激活） |
| 分组（gallery） | 待办 gallery 按 status：4 组、计数正确（`open 2` 等），分节网格 `loose=0` |
| 折叠 + 持久化（gallery） | 点击 open 折叠 → reload 后仍 `aria-expanded=false`、总卡片 3（`useDataViewPrefs` 回退持久化生效） |
| 月份分组（gallery） | 视觉 gallery `groupBy=captured_month`：`2026-11 1` / `2026-12 2` 两个分节；`[data-gallery-month-group]` = `["2026-11","2026-12"]` 与分组头组值一一对应（`YYYY-MM` 标签） |
| cover（gallery） | 笔记 gallery 无 blob：`renderCover` 返回 null → 3 张卡片回退首字「验」；封面容器 `aspect-ratio: 16 / 9`；社交媒体封面走页面注入 `renderCover`（见 §4 遗留 2） |
| title hooks | 待办 list：`[data-title-leading="todo"]` + 内置 checkbox（`role=checkbox`）；已完成/已取消标题 `[data-field-affix="title"]` + `[data-title-closed="true"]`，computed `text-decoration-line: line-through`，`data-field-key="title"` 锚点保留；联系人 list：`[data-contact-avatar]`×3、`[data-title-badge="self"]`×1、`[data-title-badge="archived"]`×1；灵感 gallery：`[data-title-badge="pin"]`×1 |
| fieldAffix | 账单 list：`[data-field-affix="amount"][data-money-strike="true"]`（已取消账单金额删除线）命中；`data-field-key="amount"` |
| 空值/无 groupBy | 单元测试：`captured_month` 缺值行落「未设置」桶（`value=''`、label `未设置`、count 1）；`keepEmpty:false` 过滤 0 行桶；无 `groupBy` 两视图均走平铺分支（静态断言 + 前序截图对比） |
| 移动 390×844 | 待办 list：4 个分组头可见可折叠（点击 → `expanded=false`、`rows=0`），`docScroll=390=clientW`、`listScroll=364=listClient` 无横溢；视觉 gallery（cardSize `s`）：2 列（卡片宽 177）、月份分组头 2 个可见、`docScroll=390`、`galScroll=366=galClient` 无横溢 |

截图（`docs/design/ui-item152-shots/e1/`）：`e1-todo-list-grouped.png`、`e1-todo-list-collapsed.png`、`e1-todo-gallery-grouped.png`、`e1-todo-gallery-collapsed.png`、`e1-media-gallery-month.png`、`e1-contact-list-hooks.png`、`e1-bill-list-affix.png`、`e1-idea-gallery-pin.png`、`e1-note-gallery-fallback.png`、`e1-mobile-todo-list-grouped.png`、`e1-mobile-media-gallery-month.png`。

---

## 4. 遗留（需 D / F / G 线接线，均不在本项写域）

1. **`DataView.tsx` 传 `onViewChange` 给 Gallery（F/D 线，一行）**：当前 Gallery 以 `useDataViewPrefs(schema)` 回退写回（实测持久化正常）；`DataView.tsx` 原样未动，建议后续传 `onViewChange={updateView}` 与 List 对齐，去掉回退 hook。
2. **视觉画廊封面角标丢失（G 线 `MediaView.tsx:158-162`）**：`MediaView` 注入 `renderCover: (obj) => <MediaCover … />`，`MediaCover` 无 blob 时 `return null`——但返回的是**元素**（非 null），Gallery 的 `cover ?? 首字` 判定为有值 → 实测 3 张视觉卡片封面区为空（`[data-media-cover]=0`、`unreviewed=0`、`[data-media-kind-overlay]=0`，见 `e1/metrics.json > cover`）。需 G 线改用 `createMediaSchema({ blobsById })` 的默认 `defaultMediaCover`（图片封面 + 类型 glyph/角标 + 未回看 + 时长，且无 blob 时返回 null 走首字回退）。
3. **待办子任务展开入口未注入（G 线 `TodoView.tsx:63`）**：`createTodoSchema({ onSetTodoStatus })` 未传 `onToggleSubtasks` → `[data-todo-subtask-toggle]` 缺失（探针实测 `subtask:false`）；完成勾选 `[data-title-leading]` 已正常渲染。
4. **生日 / 到期 affix 的可见槽位**：List meta 仅前 3、Gallery meta 仅前 2 个可见字段；联系人 `birthday`（第 7 可见字段）、账单 `due_at`（第 6）默认不在 meta 槽内 → 探针中 `[data-celebration-days]=0`、`[data-due-tone]=0`（`metaKeys` 已记录）。`renderFieldAffix` 消费路径已由账单 `amount`（删除线）与待办 `title` 证明；如需生日/到期提示在列表/画廊默认可见，由 D 线（表格 cell affix）或后续调整 meta 选择策略承接。
5. **`index.css` 建议片段（本次未改 `index.css`，供 151/后续统一加）**：无需新增 CSS；分组头全部用既有 token 类（`bg-surface-3` / `text-meta` / `font-semibold` / `tabular-nums` / `border-line/70`）+ `V3_VIEW.groupRowHeight` inline 高度。若后续希望分组头在触控端热区 ≥40，建议在 `index.css` 加 `@media (hover:none) { [data-group-toggle]{ min-height:40px } }` 并同步 token 注释。
6. **继承项（B 线/种子口径，非本项）**：账单 `paid`+过期 → `overdue`、笔记 `published` → `draft` 导致 `verify-v3-group` 的 bill/table/status、note/list/status 分组期望不匹配（见 §2 表）。
7. **D 线 / 153 / 154**：table 分组折叠、table 手机卡片分组、feed/timeline 分组控件禁用 + 可见说明（`verify-v3-group` 剩余 8 条）。

---

## 5. 质量门

- `pnpm check`：typecheck 通过、全部单测通过（含新增 `uiItem152.test.ts` 6 条）、`vite build` + `server.js` 打包通过。
- `verify-v3-group-cdp.mjs`：64 断言 52 pass / 12 fail（前 45/19，翻绿 7 条无新增红灯）。
- 独立探针 `acc152-e1`：25/25 pass；截图 11 张；全部使用隔离端口 + 隔离数据目录。
