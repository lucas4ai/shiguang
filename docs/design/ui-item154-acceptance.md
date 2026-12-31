# Item 154 · v3 DataView 阶段 2F — Toolbar + Tabs + FieldConfig/Sort/Filter 接线新契约（验收报告）

> 基线：`main bee18c5`（item 148/149：线 A 纯函数 + 线 B 10 对象 schema 已并入）。写域：`src/components/dataview/{DataViewTabs,DataViewToolbar,DataViewFieldConfig}.tsx` + 新增 `src/utils/uiItem154.test.ts` + 旧测试校准 `src/utils/uiItem134.test.ts` + 本报告与 `docs/design/ui-item154-shots/`。
> **未改**：`index.css`、`DataView.tsx`、`dataViewModel.ts`、`viewConfig.ts`、`types.ts`、`useDataViewPrefs.ts`、`*Schema.ts`、各视图组件、对象页、`App.tsx`（本项无需 D 线补接线：现有 props 已足够）。
> 依据：`design.md` §24.3 / §24.3.1 / §24.3.2 / §24.4 / §24.5 / §24.5.1 / §24.6 / §24.6.1 / §24.7 / §24.8.1；`dataview-quality-audit-v2.md` §1.3 / §1.4 / §2.7 / §3.3 / §4.2 / §7 线 F；`ui-item147-baseline.md` §3.1。

---

## 1. 改动清单

| 文件 | 改动 |
| --- | --- |
| `src/components/dataview/DataViewTabs.tsx` | 删除守卫改走 A 线 `viewDeleteGuard(views, id)` + `VIEW_DELETE_GUARD_MESSAGE`：**所有视图（含默认视图）可删**，仅剩 1 个时 `data-tab-action="delete"` `disabled` + `title="至少保留 1 个视图"` + 菜单内可见文案 `[data-tab-delete-hint]`；移除 `isBuiltinViewId` 禁用分支与「内置视图不可删除」文案。标签条仍只渲染 `views` + `extraViews`（`BUILTIN_VIEW_TYPES` 仅用于「+ 新增视图」6 类型面板，`viewTypeAvailability` 置灰 + 原因保留）；横滚渐隐 / min-width 64 / 更多菜单 / 面板 clamp / 重命名（双击 + 菜单）/ 复制 全部保持。 |
| `src/components/dataview/DataViewToolbar.tsx` | 分组控件接新契约：<br>· 字段池 = `groupableFieldsOf(schema)` ∪ `{view.groupBy, boardField}`（`findFieldDef` 补齐），只读对象（账单/日程/联系人/自定义）不再禁用；<br>· 当前视图类型 `supportsGroupBy=false`（feed/timeline）→ `groupByUnsupportedMessage`（「动态不支持分组」/「时间线暂不支持分组」）写进控件 `disabled` + `title` + **可见说明** `[data-dataview-group-hint]`；无可分组字段时同样给可见 meta 说明；<br>· board 视图分组 = 列字段 `boardColumnField(schema, view)`（`view.groupBy ?? boardField ?? groupable[0]`），不渲染「不分组」空选项（不再「选了不生效」），下拉 selected 即当前列字段；table/list/gallery 菜单文案一致 `按「X」分组`；<br>· 选中/清除 `onViewChange({groupBy})` → `useDataViewPrefs.updateView` 写 `data_views_v2`；<br>· 工具行右侧动作组 `flex shrink-0 flex-wrap` → `flex min-w-0 flex-wrap justify-end`：**修复 390 移动工具栏 6px 溢出裁切**（6B 契约保持）；<br>· 筛选/排序/字段/密度/卡片尺寸/只读看板提示（`boardReadOnly` / `data-dataview-board-hint`）全部保持。 |
| `src/components/dataview/DataViewFieldConfig.tsx` | 列出全部数据字段（含 `defaultHidden`，隐藏态可勾选恢复），`defaultHiddenKeysOf(schema)` 命中项追加可见标记 `[data-field-default-hidden]`「默认隐藏」+ title 说明；顺序/显隐/宽度写回 `view.fields`、DragHandle/DropIndicator/键盘拖拽、面板 `max-h-[80vh]` 内滚（6B/143 锚点）保持。 |
| `src/components/dataview/DataViewSortPanel.tsx` | 无需改动：`dataFieldsOf(schema)` 已返回全部数据字段（含 defaultHidden、不含 filterOnly 派生）——已由 `uiItem154.test.ts` 与 CDP 实测锁定。 |
| `src/components/dataview/DataViewFilterPanel.tsx` | 无需改动：`buildFilterFields(schema, rows)` 已返回 `schema.fields` + `filterOnlyFields` 全量（含 defaultHidden；`overdue` 三态 / `time_bucket` 三档由 schema options 驱动）——同上锁定。 |
| 新增 `src/utils/uiItem154.test.ts` | 8 个测试（154-A/A2/B/B2/C/C2/D/E）：Tabs 删除守卫 + 默认视图集；Toolbar 分组接线与 10 对象实测；筛选/排序字段池与派生口径；搜索唯一出口 `searchTextOf`；FieldConfig 默认隐藏标记 + 写回；写域边界（DataView.tsx 现有 props 足够）。 |
| 校准 `src/utils/uiItem134.test.ts` | 唯一旧断言 `assert.match(tabs, /disabled=\{isBuiltinViewId\(menuView\.id\)\}/)` → 改为 `!tabs.includes('isBuiltinViewId')` + `viewDeleteGuard(views, menuView.id)` + `disabled={!deleteGuard.allowed}` + `data-tab-delete-hint`（**不放宽**：把旧「按 id 前缀禁用」改为新「按数量禁用」契约断言）。其余 134/135/136/139/143/105 测试零改动全绿（`boardReadOnly = isBoard && groupDisabled`、`该对象无可用状态字段 · 只读看板` 等锚点保留）。 |

---

## 2. 实测

### 2.1 `pnpm check`（typecheck + 全部单测 + vite build）

```
tsc --noEmit            ✓
tests 1847 / pass 1828 / fail 0   （19 skip：AI 真实端点不可达自动 skip，同基线）
vite build + esbuild    ✓（dist + server.js）
```

新增 `uiItem154.test.ts` 8/8 通过；`uiItem134/135/136/139/143/105` 通过。

### 2.2 `node scripts/verify-v3-viewset-cdp.mjs`（前后数字）

隔离端口 + 隔离 `SHIGUANG_DATA_DIR`，未触碰 3000 / `~/.shiguang/data`。证据：`docs/design/ui-item154-shots/viewset-before/`（改动前，现 main）、`.../viewset-after/`（改动后），各 34 张截图 + `metrics.json`。

| 运行 | 总断言 | pass | fail | defaults | manage | migration |
| --- | ---: | ---: | ---: | --- | --- | --- |
| item147 冻结基线（main beaa1b4，6B） | 81 | 36 | 45 | — | — | — |
| **改前**（main bee18c5，A/B 线并入后，本项未改） | 81 | 75 | 6 | 55/0 | 10/**3** | 10/**3** |
| **改后**（本项） | 81 | **79** | **2** | 55/0 | **13/0** | **11/2** |

**本项转绿（4 条）**：
1. `仅剩 1 个视图时删除按钮禁用 + 提示至少保留 1 个` — 现 `disabled=true, title=至少保留 1 个视图`，菜单内可见文案同。
2. `默认视图也可删除（删后仍 ≥1）` — 待办新增 list 后删除默认 `table` 成功并回退到剩余视图。
3. `默认视图删除刷新后持久化`。
4. `待办：迁移保留的 board 视图可删除` — `board` 迁移视图（用户改过）可删。

**仍红 2 条（均属 A 线 `dataViewModel.ts` 迁移模板，本项写域外，归因如下）**：

| 断言 | 实测 | 根因（已用 `buildDefaultViewFor` 实测比对） |
| --- | --- | --- |
| `笔记：旧 6 内置收敛为 list+gallery` | `ids=[table, gallery, list]` | `migrateViewsV2` 以 `buildDefaultViewFor(schema, type, {}, { legacyTemplate: true })` 判定「用户改过」。`legacyTemplate` 仍吃 schema 派生默认：笔记 `fields[].defaultHidden`（created_at/pinned_at/aliases/content/key_points/render_mode/reading_minutes/reviewed_at/reminder_at/last_edited_at）被写进 table 模板 `fields.hidden`，而旧 `data_views_v2` pristine table 的 `hidden:[]` → 被误判「改过」而保留。 |
| `视觉：旧 6 内置收敛为 gallery 且旧 grid→gallery` | `ids=[table, gallery, feed]` | 同机制三处：① table 模板带 `fields.hidden`（ocr_text/reviewed_at/location/duration_s/updated_at）vs pristine `[]`；② gallery 模板 `cardSize: 's'`（`defaultCardSize`）vs 旧 pristine `'m'`；③ feed 模板 `dateField: schema.feedField ('updated_at')` vs 旧 pristine `'captured_at'`。 |

**建议修复（A 线，本项未改）**：`legacyTemplate: true` 必须产出与 Item 134 落库模板逐字段同形的「旧模板」（table `hidden: []`；gallery/board `cardSize: 'm'`；feed/timeline `dateField` 以 schema 值为准但迁移判定时忽略 `dateField` 差异或接受 `captured_at`/`updated_at` 任一），即「改过」判定只比较用户可写配置（sort/filter/groupBy/fields.order/hidden(非默认派生)/widths/density/cardSize(非 defaultCardSize 派生)/collapsedColumns/manualOrder…），不能用 schema 派生默认参与 `sameView`。

### 2.3 本项 CDP 验收采集（15/15 绿）

证据：`docs/design/ui-item154-shots/acceptance/`（12 张截图 + `metrics.json`，隔离端口 + 隔离数据目录）。

| 组 | 实测（节选） |
| --- | --- |
| group (7/7) | feed：`disabled=true` + 可见说明「动态不支持分组」；timeline：`disabled=true` + 「时间线暂不支持分组」；board：`value=status`、options 无空项（列字段=分组）；账单（只读）：控件可用、options 含 `billing_cycle/status/category/account`、选择 → reload 持久化；日程：options 含 `time_bucket/status/priority/...`。 |
| fieldconfig (2/2) | 待办 table 字段配置 15 行，`notes` 隐藏态 + 「默认隐藏」标记可见；勾选后 `notes` 表格列出现（可恢复）。 |
| filter (2/2) | 筛选字段池 = `title…updated_at`（含 defaultHidden `notes`/`updated_at`）+ 派生 `overdue`；`overdue` 值选项 = 已逾期 / 未逾期 / 无截止。 |
| sort (1/1) | 排序字段池含 defaultHidden `notes`/`updated_at`，不含派生 `overdue`。 |
| search (1/1) | 工具栏输入 → `view.filter.query` 生效（筛选计数徽标出现）；`applyViewFilter` 唯一走 `searchTextOf`（源码断言 + 单测）。 |
| tabs (1/1) | 仅剩 1 个视图：删除项 `disabled` + `title`/可见文案均含「至少保留 1 个视图」。 |
| mobile (1/1) | 390×844：`toolbarScrollW == clientW == 366`，5 个控件全部在视口内（`clipped=0`），按钮行换行（density 落第二行右对齐），标签条无溢出（`tabsOverflow=-12`）；见 `12-mobile-390-toolbar.png`。 |

补充（信息性，非本项验收）：`verify-v3-group-cdp.mjs`（`docs/design/ui-item154-shots/group-after/`）跑出 47/64，其中 **unsupported 组 2/2 绿**（feed/timeline 分组控件禁用 + 可见说明）；余下失败集中在 list/gallery/移动卡片分组渲染与 `[data-group-toggle]` 折叠（E 线）与 table 分组计数（D/E 线），无一条指向工具栏分组控件本身。

### 2.4 截图索引（`docs/design/ui-item154-shots/acceptance/`）

| 文件 | 内容 |
| --- | --- |
| `01-todo-feed-group-disabled.png` | 待办 feed：分组控件禁用 + 可见说明「动态不支持分组」 |
| `02-todo-timeline-group-disabled.png` | 待办 timeline：分组控件禁用 + 「时间线暂不支持分组」 |
| `03-todo-board-group-column.png` | 待办 board：分组值 = 列字段（状态），无「不分组」 |
| `04-bill-group-readable.png` | 账单（只读）：分组可用 + `billing_cycle` 已选（持久化） |
| `05-event-group-time-bucket.png` | 日程：分组 options 含 time_bucket/status/priority |
| `06-todo-field-config-default-hidden.png` | 字段配置：defaultHidden 字段标「默认隐藏」（隐藏态） |
| `07-todo-notes-restored.png` | 勾选恢复 notes → 表格列出现 |
| `08-todo-filter-overdue-tristate.png` | 筛选：overdue 三态（已逾期 / 未逾期 / 无截止） |
| `09-todo-sort-fields.png` | 排序：字段池全量含 defaultHidden、不含派生 |
| `10-todo-search-query.png` | 工具栏搜索 query 写入 view.filter.query |
| `11-todo-delete-guard-hint.png` | 仅剩 1 个视图：删除项禁用 + 可见文案「至少保留 1 个视图」 |
| `12-mobile-390-toolbar.png` | 移动 390×844：工具栏不裁切（控件换行、无横向溢出） |

`viewset-before/`、`viewset-after/` 各含 viewset 脚本 34 张截图 + `metrics.json`（默认视图集 / 新增面板 / 删除守卫 / 默认视图删除 / board 置灰 / 旧 6 内置迁移前后）。

---

## 3. 遗留 / 需其他线跟进

| 归属 | 事项 | 说明 |
| --- | --- | --- |
| **A 线（`dataViewModel.ts`）** | `buildDefaultViewFor({legacyTemplate:true})` 参与「用户是否改过」判定时仍受 schema 派生默认影响 | 导致 `verify-v3-viewset` 余下 2 条失败（笔记残留 `table`；视觉残留 `table`+`feed`）。修法见 §2.2 表下「建议修复」；属纯函数迁移层，本项写域外未改。 |
| D 线（`DataViewTable.tsx`） | 无必须项 | 本项全部能力（分组控件 / 字段配置 / 筛选 / 排序 / 搜索 / 删除守卫）经现有 `DataView.tsx` props 完成，**未改 `DataView.tsx`**。 |
| E 线（list/gallery/移动卡片分组 + 折叠） | 仍红 | `verify-v3-group` 余下 17 条（分组渲染 / `[data-group-toggle]` / 移动卡片分组）与 `verify-v3-align`、`verify-v3-fields`、`verify-v3-typography` 未在本项范围。 |
| 其他 | `verify-v3-{fields,align,typography}` 未在本项重跑 | 本项只改 Toolbar/Tabs/FieldConfig，工具栏结构与 6B/143 锚点未变；`uiItem134/135/136/139/143/105` 单测覆盖这些锚点且全绿。 |

---

## 4. 复现命令

```bash
pnpm check
node scripts/verify-v3-viewset-cdp.mjs --out docs/design/ui-item154-shots/viewset-after --fail-baseline
# 其余证据：docs/design/ui-item154-shots/{viewset-before,acceptance,group-after}/metrics.json
```
