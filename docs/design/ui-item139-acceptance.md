# Item 139 验收报告 — shiguang v3.0 阶段 3 合并收口（135 + 136 + 137）

**分支**：`lucas4ai/v3-merge`（worktree `E:/Project/ORCA/workspace/shiguang/v3-merge`，base `main 3e98e5a`）
**合入来源**：`lucas4ai/v3-phase3b`（Item 136：账单 / 日程 / 联系人）、`lucas4ai/v3-phase3c`（Item 137：剪藏 / 视觉 / 自定义）；两者均基于 `0c7a431`，`main` 已含 Item 135（任务 / 灵感 / 笔记，`3e98e5a`）
**范围**：仅合并 + 共享层可选扩并集 + 冲突测试校准到最终统一状态；**不改业务语义**，不碰 3000 预览实例与 `~/.shiguang/data`，旧组件文件**保留不物理删除**（留给收尾 item）
**提交**：`b23c6c1`（merge 3B）→ `663e786`（merge 3C：共享层并集 + 测试校准）→ 本收口提交（item139 测试 / 文档 / design.md §24.14 / architecture-v3 §3.4 + 阶段表）
**证据**：`docs/design/ui-item139-shots/`（顶层 7 张代表截图 + `metrics.json` 汇总；`run-134/135/136/137/` 为四份 CDP 脚本在合并后重跑的原始 metrics + 125 张截图）

---

## 1. 冲突清单与解决方式

| # | 文件 | 冲突来源 | 解决方式 |
| --- | --- | --- | --- |
| 1 | `src/components/dataview/types.ts` | 135 `legacyViewAliases` / `ExtraDataView`（+ `ComponentType` import） vs 137 `renderCover` / `defaultViewId` / `defaultCardSize` / `timelineGranularityKey` | **并集**：`ObjectViewSchema` 同时保留 `legacyViewAliases` + 4 个 137 可选字段；`ExtraDataView<T>` / `ComponentType` import 保留 |
| 2 | `src/components/dataview/useDataViewPrefs.ts` | 135 `readSavedViewId(schema)` + `legacyViewAliases` + `extraViewIds` 校验 vs 137 `readSavedViewId(urn, fallback)` + `defaultViewId` 回退 | **语义合并**：`readSavedViewId(schema)` 内部 `fallback = schema.defaultViewId ?? 'table'`，仍走 `legacyViewAliases` 且不覆盖内置同名 id；`activeId` 初始化沿用 schema 版；缺失视图回退 = `defaultViewId` → 首个内置视图；effect 依赖同时含 `extraViewIds` 与 `defaultViewId` |
| 3 | `src/utils/uiItem115.test.ts` | 三批各自校准 115-7「对象页接入」段 | 按**最终统一状态**重写：10 页 `ObjectPage` + 无内联 QuickAdd + 保留可选 `onQuickCreate` 入参 + 顶栏 `createLabel`；共享原语文件断言保留 |
| 4 | `src/utils/uiItem79.test.ts` | 79-3「全量表格排查」三批各留一份循环 | 重写为 10 页统一排查（`<ObjectPage` / `schema=` / 无 AppFlowyView·TableConfigControl·`<ObjectPageShell`·ListTools·`<ObjectTable`·ObjectQuickAdd·TableSidePanel·rowGroup）；DataViewTable 单表；旧文件保留存在性断言 |
| 5 | `src/utils/uiItem76.test.ts` | 「统一作用域 / 单一表格」段 | 重写为 10 页统一 `ObjectPage + DataView`（`DataViewTable` 单表 + `data_views_v2`） |
| 6 | `src/utils/uiItem106.test.ts` | 106 B/C 段：135（笔记已迁 DataView）vs 137（视觉迁 DataViewTimeline） | 统一：笔记与视觉均由 `DataViewTimeline` 承载（共享 `TimelineGranularityControl` + `groupByTimelineGranularity` + `renderCover`；视觉 `timelineGranularityKey` / `defaultViewId: 'gallery'`）；滚动容器归 `DataView` `[data-object-content]` |
| 7 | `src/utils/uiR12Table.test.ts` | 「其余对象页」段 | 重写为 10 页 + schema 文件清单（含 `todoSchema`），统一 `ObjectPage` + 无旧 `ObjectTable` |
| 8 | 自动合并（无冲突） | `ObjectPage.headerStrip`（136）、`DataViewToolbar` 只读提示（136）、`dataViewModel` 分组排除（136）与 `defaultCardSize`（137）、`DataViewGallery/Timeline`（137） | 保留原样；合并后逐项回归（见 §2、§4） |
| 9 | `src/features/{task,idea,note}/*View.tsx` 注释 | 135 注释含 `ObjectQuickAdd / QuickAddShell` 字样 | 改写注释（不影响业务），使 `grep` 在 `src/features` + `App.tsx` 归零 |
| 10 | `src/utils/uiItem139.test.ts` | 新增 | 共享层并集行为 + 最终状态 + CDP 证据 + 文档规范回归 |

> 合并顺序：先 3B（仅 3 处测试冲突）后 3C（7 处冲突，含 2 处共享层）。

---

## 2. 共享层最终接口并集清单（全部可选，缺省 = Item 134 行为）

| 来源 | 扩展 | 落点 |
| --- | --- | --- |
| 135（3A） | `ObjectViewSchema.legacyViewAliases?` | `components/dataview/types.ts` · `useDataViewPrefs` |
| 135（3A） | `ExtraDataView<T>` + `ObjectPage.extraViews` + `DataView.extraViews` + `useDataViewPrefs(schema, extraViewIds)` | `types.ts` · `ObjectPage.tsx` · `DataView.tsx` · `DataViewTabs.tsx` · `useDataViewPrefs.ts` |
| 135（3A） | `ObjectPage.toolbarExtras` / `headerActions`；`DataViewToolbar.boardWritable?` | `ObjectPage.tsx` · `DataViewToolbar.tsx` |
| 136（3B） | `ObjectPage.headerStrip?: ReactNode`（`[data-object-header-strip]` 固定摘要条） | `ObjectPage.tsx` |
| 136（3B） | `groupableFieldsOf` 排除 `writable: false`；只读看板提示「该对象无可用状态字段 · 只读看板」 | `dataViewModel.ts` · `DataViewToolbar.tsx` |
| 137（3C） | `renderCover?` / `defaultViewId?` / `defaultCardSize?` / `timelineGranularityKey?` | `types.ts` · `DataViewGallery.tsx` · `DataViewTimeline.tsx` · `useDataViewPrefs.ts` · `dataViewModel.ts`（`cardSize: schema.defaultCardSize ?? 'm'`） |

并集后行为（`uiItem139.test.ts` 139-A/A2 锁定）：
- 待办/任务/灵感仍可写分组（`groupableFieldsOf` 非空）；账单/日程/联系人/视觉分组为空、看板可用且只读；
- 视觉 `ensureBuiltinViews` 画廊 `cardSize='s'`、`defaultViewId='gallery'`、`timelineGranularityKey='shiguang_media_timeline_granularity'`；其余 7 个 schema 画廊仍 `'m'`、六内置视图齐全；
- 笔记 `legacyViewAliases.card='gallery'` 保留且不覆盖内置同名 id；
- 自定义配方 `buildCustomSchema` 动态生成字段（无 `derived` 进 `fields`）。

---

## 3. 测试校准摘要

| 测试文件 | 校准内容（保留断言精神，改为最终统一状态） |
| --- | --- |
| `src/utils/uiItem115.test.ts` | 115-7：10 个对象页全部 `<ObjectPage/>`，无 `ObjectQuickAdd` / `QuickAddShell` / `data-object-quick-add` / `handleCreateClick` / `{quickAdd}`；保留可选 `onQuickCreate` 入参（App 兼容）；顶栏 `createLabel` 逐对象；共享原语/App 回调断言保留 |
| `src/utils/uiItem79.test.ts` | 79-3：10 页逐一断言 `ObjectPage` + `schema=` + 无旧六视图/旧控件/旧表格/内联输入/分组行；`DataViewTable` 单表；旧组件文件保留存在性；历史/Markdown 表格无残留 |
| `src/utils/uiItem76.test.ts` | 全量视图统一 `ObjectPage + DataView`、`DataViewTable` 单表、`data_views_v2` 持久化 |
| `src/utils/uiItem106.test.ts` | 106 B/C：视觉与笔记时间线统一由 `DataViewTimeline` 承载（共享粒度控件 / 分桶 / `renderCover`），滚动容器归 `DataView` `[data-object-content]` |
| `src/utils/uiR12Table.test.ts` | 10 页 + schema 文件（含 `todoSchema`）均 `ObjectPage` 且无旧 `ObjectTable` |
| `src/utils/uiItem139.test.ts` | **新增**：共享层并集行为、10 页最终状态、`ObjectQuickAdd/TodoQuickAdd/QuickAddShell` 在 `src/features` + `App.tsx` 归零、旧文件保留、四份 CDP metrics + 验收文档 + 规范记录 |
| 未冲突旧测试 | `uiItem134/135/136`、`schema.test.ts`（bill/event/contact/clip/media/custom/todo/task/idea/note）、`uiItem100/119/133/123/105/95` 等原样通过（全量 1757 tests，0 fail，19 AI 端点 skip） |

---

## 4. 质量门与实测

| 项 | 结果 |
| --- | --- |
| `pnpm check`（`tsc --noEmit` + 全单测 + `vite build`） | **全绿**（tests 1757 / pass 1737 / fail 0 / skipped 19（AI 真实端点不可达自动 skip）） |
| `pnpm build` | **绿**（vite build + server.js bundle） |
| `verify-item134-cdp.mjs`（独立端口 3855 + 隔离 `SHIGUANG_DATA_DIR`） | **44/44 checks**，19 截图 → `docs/design/ui-item139-shots/run-134/` |
| `verify-item135-cdp.mjs`（端口 4195 + 隔离） | **52/52 checks**，27 截图 → `run-135/` |
| `verify-item136-cdp.mjs`（端口 3685 + 隔离） | **50/50 checks**，42 截图 → `run-136/`（账单/日程/联系人只读看板提示 + 无拖拽手柄） |
| `verify-item137-cdp.mjs`（端口 3944 + 隔离） | **49/49 checks**，37 截图 → `run-137/`（视觉画廊封面/时间线粒度/自定义动态字段/六视图零 raw） |
| 合计 | **195 checks 全绿、125 张截图**（`docs/design/ui-item139-shots/metrics.json` 汇总 `failedChecks: []`） |
| 全仓扫 | `grep -rn "ObjectQuickAdd\|TodoQuickAdd\|QuickAddShell" src/features src/App.tsx` = **0**；10 个对象页均 `<ObjectPage` + schema 文件存在；`App.tsx` 仅三批既有改动，未被改坏 |

代表截图（`docs/design/ui-item139-shots/` 顶层）：`01-todo-board.png`、`02-note-gallery.png`、`03-mobile-task-cards.png`、`04-bill-table.png`、`05-event-readonly-board.png`、`06-clip-gallery.png`、`07-media-gallery-mobile.png`。

---

## 5. 遗留（交收尾 item）

1. **物理删除旧组件**：`ObjectTable.tsx` / `ObjectPageShell.tsx` / `ListTools.tsx` / `TableConfigControl.tsx` / `Board.tsx` / `CardView.tsx` / `ObjectQuickAdd.tsx` / `QuickAddShell.tsx` / `TodoQuickAdd.tsx` / `AppFlowyViewContent.tsx` / `AppFlowyViewControls.tsx` / `useAppFlowyViews.ts` 仍保留（本次按约定不删），及对应旧断言（`uiItem105/119/123` 等）同步迁移。
2. `App.tsx` 仍向对象页传可选 `onQuickCreate`（页面保留可选入参、不再渲染内联输入），可随收尾清理。
3. 阶段 2/3 沿用遗留：看板列拖拽重排、画廊/时间线条目拖拽、表格 >100 行虚拟滚动（见 design.md §24.12）。
4. 阶段 4+：右侧栏统一、日历、样式统一、移动端（见 architecture-v3 §5）。
