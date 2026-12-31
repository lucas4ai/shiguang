# Item 137 验收报告 — v3.0 阶段 3C：剪藏 / 视觉 / 自定义对象接入 DataView

**基线**：本地 `main` `0c7a431`（item 134 阶段 2：DataView 基座 + 待办试点）
**规范**：`docs/design/design.md` v3.0（§21 字阶 · §24 DataView · §26 对象页 · §28.5 移动端视图）+ `docs/design/architecture-v3.md`（§3.2 剪藏/媒体/自定义 · §5 阶段 3C · §8 并行边界）
**范围**：仅剪藏 `src/features/clip/*`、视觉 `src/features/media/*`、自定义 `src/features/custom/*` + 必要的共享层最小可选扩展 + 新测试 / 旧测试校准 / 本 item 脚本与文档；**未改 `src/App.tsx`**、未改其余对象页、未删除任何旧组件文件。
**实测脚本**：`scripts/verify-item137-cdp.mjs`（独立端口 + 隔离 `SHIGUANG_DATA_DIR` 临时目录 + 临时 Chrome profile，不触碰 3000 预览与 `~/.shiguang/data`）
**证据**：`docs/design/ui-item137-shots/`（37 张截图）+ `docs/design/ui-item137-shots/metrics.json`（**49/49 checks 全绿**）

---

## 1. 改动清单

### 新增 schema / 工厂（对象只提供 schema，不写布局）

| 文件 | 职责 |
| --- | --- |
| `src/features/clip/clipSchema.ts` | 剪藏 schema：11 个数据字段（title / review(status, 可写) / site_name / excerpt(longtext) / archive(enum) / tags / captured_at / source_url(url) / progress / content / updated_at）+ 派生筛选项 `has_excerpt`（有摘录）+ `boardField: 'review'`（跨列拖拽写回 `reviewed_at`）+ `timelineField: 'captured_at'` + `feedField: 'updated_at'` + `createClipSchema({ onMarkReviewed })` 写入口 |
| `src/features/media/mediaSchema.ts` | 视觉 schema：10 个数据字段（title / media_kind(enum, 只读) / review(status, 可写) / caption(longtext) / ocr_text / captured_at / location / duration_s / tags / updated_at）+ 派生筛选项 `has_ocr` + `boardField: 'media_kind'`（只读看板）+ `timelineField: 'captured_at'` + `feedField: 'updated_at'` + `defaultViewId: 'gallery'` + `defaultCardSize: 's'` + `timelineGranularityKey: 'shiguang_media_timeline_granularity'` + `mediaCoverBlobOf`（首个 image/* blob data_url）+ `createMediaSchema({ onMarkReviewed, renderCover })` |
| `src/features/custom/customSchema.ts` | 通用工厂 `buildCustomSchema(spec)`：由 `custom_specs` 的 `payload_schema.properties` 动态生成字段 —— string→text / `format:date`→date / `format:date-time`→datetime / `enum`→enum+options（中文标签 + 语义色）/ `array(string)`→tags / number·integer→number / `format:money`→money / boolean→bool / `format:textarea|longtext|markdown`（及 content/notes/summary 等长文键）→longtext；含标题（恒首列）、缺省补信封 `tags`、`updated_at` 隐藏兜底、派生筛选 `has_tags`、看板 = 第一个 enum 字段（只读）、时间线 = 第一个 date/datetime 字段；`customSpecSignature(spec)` 供 memo 失效；缺失 / 未注册 spec 仍有最小可用 schema |

### 对象页瘦身（全部改为 `<ObjectPage schema/>` 薄壳，导出名与 props 不变）

| 文件 | 改动 |
| --- | --- |
| `src/features/clip/ClipView.tsx` | 509 → 201 行：`createClipSchema({ onMarkReviewed })` + `<ObjectPage/>`；保留详情内嵌 `ClipDetailView`（摘录增删 / 回看 / 快照 / 重新抓取回调）；新增 `ClipQuickFilters`（回看状态 chips + 计数，写入视图级 `view.filter`）；标题右侧保留「导出 Markdown」入口（`headerActions`）；删除内联新建输入、旧 AppFlowy 六视图 / `useAppFlowyViewIntegration` / `ObjectTable` / `TableConfigControl` / `useObjectFilters` / `useObjectFieldConfig` 引用 |
| `src/features/media/MediaView.tsx` | 435 → 233 行：`createMediaSchema({ onMarkReviewed, renderCover })` + `<ObjectPage/>`；画廊（默认视图）封面走 `MediaCover`（blob data_url 图片，缺省/失败回退首字）；时间线复用 `DataViewTimeline`（图片封面优先 + 年/月/日粒度，持久化沿用 `shiguang_media_timeline_granularity`）；新增 `MediaQuickFilters`（媒体类型 chips + 未回看计数）；保留详情分支 `MediaDetail` + `DetailPanelActions`（元数据 / AI 整理 / 删除回调）与全部既有 props；删除内联新建输入与旧视图引用 |
| `src/features/custom/GenericObjectView.tsx` | 415 → 76 行：`buildCustomSchema(spec, { specUrn })` + `<ObjectPage/>`；`useMemo` 依赖 `[specUrn, customSpecSignature(spec)]`，配方增删/改名/改类型后 schema 与视图跟随；删除内联新建输入与旧视图引用 |

### 共享层最小可选扩展（只增可选字段 / 缺省行为不变，已报告）

| 文件 | 扩展 |
| --- | --- |
| `src/components/dataview/types.ts` | `ObjectViewSchema` 新增 4 个可选字段：`renderCover?(obj): ReactNode`、`defaultViewId?`、`defaultCardSize?`、`timelineGranularityKey?` |
| `src/components/dataview/DataViewGallery.tsx` | 封面区：`schema.renderCover(obj)` 有值则渲染（图片封面），否则回退既有首字封面；容器加 `overflow-hidden` |
| `src/components/dataview/DataViewTimeline.tsx` | ① `timelineGranularityKey` 存在时按年/月/日分桶（复用 `timelineUtils.groupByTimelineGranularity`，顶部渲染共享 `TimelineGranularityControl` 并写回该键）；② `renderCover` 存在时条目前渲染 16:9 封面；无新字段时行为与 Item 134 完全一致 |
| `src/components/dataview/useDataViewPrefs.ts` | `readSavedViewId(urn, fallback)` 与缺失视图回退优先 `schema.defaultViewId`（缺省仍 `'table'`） |
| `src/components/dataview/dataViewModel.ts` | `defaultBuiltinViews` 的 gallery `cardSize` 取 `schema.defaultCardSize ?? 'm'`（缺省仍 `'m'`） |

> 未改 `src/components/dataview/*` 的其他文件、`ObjectPage.tsx`、`DetailPanel*`、`App.tsx`；未新增依赖；服务端无改动（视图集合仍走 meta `data_views_v2`）。

### 测试 / 脚本 / 文档

- 新增：`src/features/clip/clipSchema.test.ts`、`src/features/media/mediaSchema.test.ts`、`src/features/custom/customSchema.test.ts`（共 10 例：字段口径 / fieldDisplay 零 raw / writeField / 封面 blob / 通用工厂类型映射 / 配方签名随增删字段变化 / 未注册 spec 兜底）。
- 校准旧测试（保持不变量、按新结构落点，未删断言）：
  - `uiItem106`（视觉时间线迁入 DataViewTimeline + 粒度键兼容；笔记仍走 ObjectTimeline）、
  - `uiItem115`（115-6 自定义日期映射迁到 `customSchema.ts`；115-7 从「渲染 ObjectQuickAdd」改为「剪藏/视觉/自定义不再渲染内联输入 + 走 ObjectPage」）、
  - `uiItem76` / `uiItem79` / `uiR12Table`（剪藏/视觉/自定义移出「仍用旧 ObjectTable」清单，改断 v3 ObjectPage + DataView）、
  - `r13FieldConfigParity`（自定义页字段标签改为配方 property title + 签名缓存断言）。
- 新增 `scripts/verify-item137-cdp.mjs`（49 项断言 + 37 张截图 + metrics.json）。
- 本验收报告 `docs/design/ui-item137-acceptance.md`。
- `src/features/todo/TodoView.tsx`：仅清理 1 行注释字面量（旧 `TodoQuickAdd / QuickAddShell` 提法），使最终 `grep ObjectQuickAdd|TodoQuickAdd|QuickAddShell src/features src/App.tsx` 可清零；无任何行为改动。

---

## 2. Schema 摘要

| 对象 | specUrn | 字段（key:kind） | 派生筛选 | boardField（可拖?） | timeline / feed | 默认视图 |
| --- | --- | --- | --- | --- | --- | --- |
| 剪藏 Clip | `SPEC_URNS.CLIP` | title:text / review:status（未回看·已回看）/ site_name:text / excerpt:longtext / archive:enum（已存档·仅链接）/ tags:tags / captured_at:datetime / source_url:url / progress:progress（hidden）/ content:longtext（hidden）/ updated_at:datetime（hidden） | `has_excerpt`（有摘录） | `review` ✅ 可写（`onMarkReviewed` → reviewed_at；取消 → null） | captured_at / updated_at | table |
| 视觉 Media | `SPEC_URNS.MEDIA` | title:text / media_kind:enum（白板·票据·照片·音频·视频·文档，只读）/ review:status / caption:longtext / ocr_text:longtext（hidden）/ captured_at:datetime / location:text（hidden）/ duration_s:text（hidden）/ tags:tags / updated_at:datetime（hidden） | `has_ocr`（有 OCR 文本） | `media_kind` ⛔ 只读（无手柄；工具栏切「回看」分组后 `review` 可拖） | captured_at / updated_at | **gallery**（`defaultCardSize: 's'` → 手机 2 列图片墙） |
| 自定义 | `spec.spec_urn` | title:text + 配方 property 动态映射（见 §1）；缺省补 `tags`；`updated_at` 隐藏兜底 | `has_tags`（有标签） | 第一个 enum 字段 ⛔ 只读（自定义页无字段写入口） | 第一个 date/datetime 或 updated_at / updated_at | table |

- 所有视图字段值唯一出口 `fieldDisplay`：枚举/状态输出中文标签 + 语义色点（未知枚举 → `未设置`，不输出 raw value）；日期/时间短格式（`MM-DD` / `MM-DD HH:mm` / 今天·明天·昨天 / 跨年带年）；金额 `¥65`；布尔 `✓ 是 / 否`；长文摘要截断；标签胶囊 11/500。
- 看板只读语义：`DataViewBoard` 仅当 `groupDef.writable !== false` 且存在写入口（`onMutate ?? schema.writeField`）时渲染拖拽手柄 —— 视觉 `media_kind` / 自定义 enum 显式 `writable: false`，实测卡片手柄数 = 0。

---

## 3. 实测证据（`verify-item137-cdp.mjs` · 49/49）

| 验收项 | 断言（metrics.checks） | 证据（metrics 字段 / 截图） |
| --- | --- | --- |
| 剪藏六视图可用 + 零 raw 值 | `clipSixViewsOk` / `clipRawValuesZero` / `clipDefaultTableView` | `clip.views.{table,board,gallery,list,feed,timeline}` 全部 `rawMatches=[]`、`bodyTextLen>0`；截图 `pc-1440-light-clip-view-*.png` |
| 剪藏快捷回看筛选 + 计数 | `clipQuickFilterApplied`（未回看 2 条 / 徽标 1）/ `clipQuickFilterCleared`（4 条） | `panels.clip.filterApplied` / `filterCleared`；截图 `pc-1440-light-clip-quick-filter.png` |
| 剪藏面板：派生筛选 / 字段配置 / 密度 | `clipFilterPanelDerived`（optgroup 派生筛选 → 有摘录）/ `clipFieldConfigDerivedHidden` / `clipFieldConfigDrag` / `clipDensityCompact`（36 ↔ 32，实测 37 ↔ 33） | `panels.clip.filterPanel` / `fieldConfig` / `density`；截图 `pc-panel-clip-filter.png`、`pc-panel-clip-field-config.png` |
| 剪藏导出入口保留 | `clipExportEntry` | `clip.exportButton = true` |
| ① 列重排（实时竖线 + reload 保持） | `colReorderIndicator` / `colReorderChanged` / `colReorderPersisted` | `drag.columnReorder`：`site_name` 拖到 `review` 前 → reload 保持；截图 `pc-drag-01-column-reorder-indicator.png` |
| ② 列宽（竖线 + px tooltip + reload 保持） | `colResizeIndicator` / `colResizeChanged` / `colResizePersisted` | `drag.columnResize.site_name`：120 → 183 → reload 183；截图 `pc-drag-02-column-resize-indicator.png` |
| ③ 行排序（横线 + reload + 键盘） | `rowReorderIndicator` / `rowReorderChanged` / `rowReorderPersisted` / `rowKeyboard` | `drag.rowReorder`：首行拖到第 2 行、reload 保持；Space 拿起 → ↑↓ → Space 放下 + `aria-live` 播报 + `data-keyboard-drop`；截图 `pc-drag-03-row-reorder-indicator.png` |
| ④ 看板跨列写回 `reviewed_at` | `boardCrossColIndicator` / `boardCrossColMoved` / `boardCrossColWroteReviewedAt` | `drag.boardCrossColumn`：未回看 → 已回看；目标列高亮 + 插入线 + 跟手浮层；reload 后 `payload.reviewed_at = 2026-12-31T13:23:03.062Z`；截图 `pc-drag-04-board-cross-column-indicator.png` |
| 布局铁律（剪藏 + 自定义页） | `clipLayoutNoInlineQuickAdd` / `clipLayoutComposerDocked` / `clipLayoutSingleScrollArea` / `clipLayoutFixedChrome` / `customLayoutNoInlineQuickAdd` / `customLayoutComposerDocked` | `layout.clip` / `custom.layout`：`quickAddCount=0`、`contentTextareas=0`、`composerBottom=884`（900 视口，滚动前后不变）、`mainScroll 900=900`、`pageScroll 740=740`、`contentScrollable=auto`、工具栏 / 标签 / 页头滚动前后 top 差 0 |
| 视觉默认画廊 + 封面走 blob data_url | `mediaDefaultGallery` / `mediaGalleryCoverFromBlob` | `media.defaultView=gallery`；`media.gallery`：5 卡 / 2 封面 / `coverSrc=data:image/png;base64,…` / `coverLoaded=true`；截图 `pc-1440-light-media-gallery-cover.png`、`pc-1440-light-media-view-gallery.png` |
| 视觉六视图 + 零 raw 值 | `mediaSixViewsOk` / `mediaRawValuesZero` | `media.views.*`（未知 `media_kind: 'image'` 的种子对象在画廊显示 `未设置` 而非 raw `image`）；截图 `pc-1440-light-media-view-*.png` |
| 视觉时间线（图片封面 + 粒度键兼容） | `mediaTimelineCoverAndItems` / `mediaTimelineGranularityCompat` | `media.timeline.day`：5 条目 / 2 封面 / 粒度控件可见；切「年」→ `shiguang_media_timeline_granularity = 'year'` → reload 后仍按年（`pressed='年'`，5 条目）；截图 `pc-1440-light-media-timeline-year.png` |
| 视觉看板按媒体类型只读 | `mediaBoardReadonlyByKind` | `media.board.cols` = `whiteboard|receipt|photo|audio|video|document|image`；列头标签 `白板 1…未设置 1`（非 raw `image`）；卡片 5 / 拖拽手柄 0；截图 `pc-1440-light-media-board-readonly.png` |
| 视觉类型快捷筛选 | `mediaKindQuickFilter` | 点「票据」→ 1 张卡（十二月房租票据）；截图 `pc-1440-light-media-kind-filter.png` |
| 自定义六视图 + 零 raw / `[object Object]` | `customSixViewsOk` / `customRawValuesZero` | `custom.views.*` 全部 `rawMatches=[]`；截图 `pc-1440-light-custom-view-*.png` |
| 自定义动态 schema 字段 | `customDynamicFields` / `customNoRawEnumOrIso` | `custom.table.headers` = title / 导演(text) / 类型(enum 中文) / 看片日期(date `12-28`) / 收藏时间(datetime `12-20 09:00`) / 评分(number) / 票价(money `¥65`) / 收藏(bool `✓ 是`/`否`) / 观后感(longtext 摘要) / 主演(tags) / 标签；行文本无 raw 枚举 / ISO / `[object Object]`；截图 `pc-1440-light-custom-table.png` |
| 自定义看板只读 + 派生筛选 | `customBoardReadonlyByEnum` / `customFilterPanelDerived` | `custom.board.cols` = `剧情|科幻|动画`、手柄 0；筛选面板含派生「有标签」；截图 `pc-1440-light-custom-board-readonly.png` |
| 配方增删字段后 schema / 视图跟随 | `customSpecAddRemoveFollows` | 删除 `ticket`、新增 `sequel` → reload：表头新增 `sequel`、移除 `ticket`，`rawAfter=[]`；截图 `pc-1440-light-custom-after-spec-change.png` |
| 字阶 6 档（浅/深 + 自定义页） | `fontScaleSixTiers` | `fontScale.clipLight.sizeSet = [11,12,14,20]`（⊆ 6 档）、`clipLight/clipDark/customDark badCount=0`；截图 `pc-1440-dark-clip-table.png`、`pc-1440-dark-custom-table.png` |
| 手机 390×844 降级 | `mobileClipCardsUsable` / `mobileMediaGalleryUsable` / `mobileCustomCardsUsable` | 剪藏：卡片 1 / 表格 0 / 4 行 / overflowX 0 / 一屏不滚动；视觉：画廊 2 列（`gridColumns=2`）/ 5 卡 / 2 封面 / overflowX 0；自定义：卡片 1 / 3 行 / overflowX 0；截图 `mobile-390-light-clip-cards.png` / `mobile-390-light-media-gallery.png` / `mobile-390-light-custom-cards.png` |
| 截图存档 | `screenshots`（37 张 ≥ 20） | `docs/design/ui-item137-shots/*.png` + `metrics.json` |

### 质量门

- `pnpm check`（`tsc --noEmit` + 全部单测 1728 / 通过 1709 / 失败 0 + `vite build`）全绿。
- `pnpm build` 全绿（`dist/` + `server.js`）。
- 零新依赖（`package.json` dependencies 未变）。
- `grep -rn "ObjectQuickAdd\|TodoQuickAdd\|QuickAddShell" src/features/clip src/features/media src/features/custom` = **0**；`grep -rn "AppFlowyView\|TableConfigControl\|ObjectTable\|ObjectQuickAdd" src/features/{clip,media,custom}/*View.tsx` = **0**。
- 全仓 `src/features src/App.tsx` 剩余引用仅存在于本批未触碰的其他对象页（3A/3B 批次文件：`NotesView / IdeaView / TaskView / BillView / EventView / ContactView`），由并行批次清理后合计为 0。

---

## 4. 遗留 / 需后续处理

1. **`grep ObjectQuickAdd|TodoQuickAdd|QuickAddShell = 0` 的最终清零**：本工作区（仅 3C）已保证剪藏 / 视觉 / 自定义 3 页 0 引用 + `TodoView` 注释清理；其余 6 个对象页属 3A/3B 并行批次，合并后由收尾 item 复核全仓 grep=0 并删除 `QuickAddShell.tsx` / `ObjectQuickAdd.tsx` / `TodoQuickAdd.tsx` / `AppFlowyView*` / `ObjectTable` 等旧文件（本 item 一个文件未删）。
2. **自定义对象看板只读**：`GenericObjectView` 既有 props 无字段写入口（`App.tsx` 未传 `onSaveField`），故自定义看板按 §3.2 设为只读（`media_kind` 同理只读；剪藏「回看」与视觉「回看」分组可拖）。若后续给自定义页接入 human patch，只需在 `buildCustomSchema` 传入 `onSaveField` 并给 enum 字段 `writable: true`。
3. **`timelineGranularityKey` 仍写旧键名**：视觉粒度偏好沿用 `shiguang_media_timeline_granularity`（兼容既有用户偏好）；架构文档 §4.1 提到「v3 归一到 view.settings」尚未做，留给阶段 4 视图配置收口统一加键（与 Item 134 看板列顺序遗留同批处理）。
4. **画廊/时间线封面用 `<img>` 直接渲染 data_url**：未做缩略图生成（沿用 `BlobRecord.data_url`）；大图在画廊/时间线同时挂载的数量受默认 4–5 卡影响可控，性能回归阈值未改。
5. **自定义对象字段级配置（R13 `object_field_config_v1`）**：自定义页迁入 DataView 后字段标签/顺序改用「配方 property title + 视图级 `view.fields.order` / `shiguang_field_order_v1`」；旧「设置页字段配置」对自定义页面不再覆盖标签，如需保留需在 `buildCustomSchema` 读取 `useObjectFieldConfig` 并在 schema 上合并（本 item 按 §24 单一出口口径未引入）。
6. **`design.md` / `architecture-v3.md` 落库记录**：为避免与并行批次（3A/3B）在同一文档段落冲突，本 item 未改两份规范正文；建议阶段 3 收尾统一补 `§24.12` 之后的对象接入落库记录并把阶段 3 三批标记为已完成。
7. **手机端视图标签条**：视觉默认画廊在 390 宽下标签条横向滚动，当前激活的「画廊」标签可能位于视口外（标签条本身可横滑，未做激活项自动滚入视野；留待阶段 7 移动端统一处理）。
