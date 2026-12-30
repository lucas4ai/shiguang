# 拾光全项目字体与样式盘查（Item 111 · 只读审计）

> ⚠️ **本文已被 `docs/design/design.md`（Owner v1.1 设计规范）取代——字号 / 行高 / 颜色数值一律以 `design.md` 为准。**
> 本文为 Item 111 的只读历史盘查快照（旧阶梯 / 旧字体栈 / 旧色值），仅作追溯，不作实现依据。

> 仓库：shiguang，基线 `f91cdde`（含 item 104–109，本地 main 未 push）。
> 规范来源：`docs/design/typography.md §0`（唯一权威）+ `docs/design/detail-panel.md`。
> 审计方式：**只读**（未改 `src/` 任何源码）。
> 1) 静态扫描 `src/**/*.tsx` / `src/index.css` / `src/design/*.ts` / `src/utils/typography.ts` 全部字号、行高、字重、字距、字体族写法；
> 2) 真实浏览器（Chromium headless CDP）在**独立端口 3299 + 隔离数据副本** `../.qa-font-audit-3299`（由 `qa-data-r1` 复制，61 个对象）上实测 `getComputedStyle`，PC 1440×900 与手机 390×844 各 20+ 场景，共 36 组 (size/lineHeight/weight) 变体；
> **全程未触碰 3000 端口与 `~/.shiguang/data`**。

---

## 结论摘要（TL;DR）

1. **阶梯本身是干净的**：全站正文档位只有 12 / 13 / 15 / 16 / 17 / 22 / 28（PC）与 12 / 14 / 15 / 16 / 18 / 22（手机），静态扫描 **0 处** `text-[Npx]`、**0 处** `text-xs/sm/base/lg/xl`、**0 处** 内联 `fontSize`（唯一例外是 Mermaid 配置）、CSS 里只有 3 个字面量字号（`.sg-tag` 11px、`.sg-tag__mark` 9px、KaTeX `1.06em`）——都在规范锁定例外汇总内。
2. **真正的问题不是「字号数量」，而是四处系统性错配**：① 手机输入控件「≥16px 防缩放」只覆盖 `font-size`，`line-height` 仍跟随原 class → 实测同为 16px 却有 **16/16、16/19、16/20、16/24、16/normal** 五种行高；② 底部 composer 主输入 PC 端实测 **13px / 21.125px**（比手机 16px 还小，且 `21.125px` 不在阶梯里）；③ 详情抽屉用 CSS 把 `text-title / text-section / text-strong / text-display` 二次降档，同名类在三个容器里渲染三种字号；④ `leading-relaxed` / `leading-7` 有 6+2 处越界使用，`<select>` 的 computed `line-height` 恒为 `normal`。
3. **游离字号**：Mermaid 图内文本 **14px/21px**（`mermaidDiagram.ts:67` 写死 `fontSize:'14px'`，PC 与手机都是 14px）；`.sg-tag` 11px、`.sg-tag__mark` 9px、`.sg-kbd` 11px（但 `.sg-kbd` 在 tsx 中 **0 引用**，是死样式）；`.sg-text-2xs` 10px 仅 2 处装饰。
4. **字重**：`font-medium` 339 次、`font-semibold` 97 次、`font-normal` 19 次、`font-bold` 仅 1 处（`ProgressiveSidebar.tsx:229` 品牌字标，合规）+ `.sg-large-title` CSS 700（合规）。**`src/**/*.tsx` 里没有第二处 `font-bold`**。
5. **最需要修的 5 项**（详见 §4.1 表格 + §6）：手机输入行高统一 → 底部 composer 13px → 输入控件另起一套（ObjectFormModal 13 / CustomSpecForm 12）与抽屉二次降档 → `leading-*` 越界与 `<select>` 行高 → 设置面板 4 处 `text-strong` 卡片标题 + 页面标题 `tracking-tight/normal` 混用 + Mermaid 14px。

---

## 1. 字号阶梯全景表（规范定义 → token → 实测值）

### 1.1 CSS token（唯一数值源）

文件：`src/index.css`（`@theme` 76–95 行 PC 基准；`:root` 144–163 行全部为 `var(--text-*)` 别名；`@media (max-width:767px)` 2016–2037 行只覆盖 `--text-*`）。
TS 同源：`src/design/designTokens.ts` → `UNIFIED_SIZE_TOKENS.typography`（150–175 行）；语义组合：`src/utils/typography.ts` `TYPE_SCALE`、`src/design/designTokens.ts` `DESIGN_TYPE_SCALE`、`src/design/uiKit.ts` `UI_TYPOGRAPHY`。

| 档位（tailwind 类） | Token（CSS / `--sg-` 别名 / TS key） | PC 字号·行高 | 手机 字号·行高 | 规范默认字重 | 用途（§0.3） |
| --- | --- | --- | --- | --- | --- |
| 装饰档 | `--text-2xs` / `--sg-text-2xs` / `.sg-text-2xs` / TS `2xs` | 10 / 14 | 10 / 14 | 400–600 | 仅装饰：头像首字（`ContactAvatar` xs）、表格行号（`ObjectTable:318`）；中文不得使用 |
| `text-meta` | `--text-meta` / `--sg-text-meta` / `.sg-meta` `.sg-subtle` `.sg-field-label` / TS `meta` | 12 / 16 | 12 / 16 | 400（表头/标签 500–600） | 元信息、时间戳、计数、表头、图例、工具条按钮、单行辅助说明；多行说明配 `leading-5` → 12/20 |
| `text-body`（`text-ui` 并入） | `--text-body`（`--text-ui` 同值）/ `--sg-text-body` / `.sg-body` / TS `body`·`ui` | 13 / 20 | 12 / 19 | 400–500 | 密度型正文：表格单元格、列表摘要、字段值、弹层说明、新建/编辑弹窗字段值 |
| `text-title` | `--text-title` / `--sg-text-title` / TS `title` | 15 / 22 | 14 / 20 | 500–600 | 行标题、卡片标题、区块标题、弹窗正文标题 |
| `text-reading` | `--text-reading` / `--sg-text-reading` / `.sg-reading`（限宽 72ch）/ TS `reading` | 15 / 26 | 14 / 23 | 400 | 长文阅读：笔记/剪藏/灵感正文、侧栏备注摘要 |
| `text-strong` | `--text-strong` / `--sg-text-strong` / TS `strong` | 16 / 24 | 16 / 24 | 400–600 | 仅输入/强调：composer 主输入、手机全部输入控件（≥16px 防 iOS 缩放）、Markdown H4 |
| `text-section` | `--text-section` / `--sg-text-section` / TS `section` | 17 / 24 | 15 / 22 | 600 | 面板/详情侧栏标题、小节标题、弹窗标题、Markdown H3、详情抽屉标题（`--sg-detail-title-size`） |
| `text-display` | `--text-display` / `--sg-text-display` / TS `display` | 22 / 30 | 18 / 25 | 600 | 页面/详情标题、Markdown H2 |
| `text-hero` | `--text-hero` / `--sg-text-hero` / `.sg-large-title` / TS `hero` | 28 / 36 | 22 / 28 | 600–700 | 品牌字标、移动页头标题（`.sg-large-title` 700）、Markdown H1、`ContactAvatar xl` |

**锁定装饰例外（§0.3）**：`.sg-tag` 11px / `1.05rem`（手机 `0.95rem`，`index.css:435-449` + `2589-2592`）、`.sg-tag__mark` 9px（`index.css:460-464`）、`.sg-kbd` 11px（`index.css:419-431` 用 `--sg-text-tag:11px`，行高 `--sg-leading-kbd:1.4`）、KaTeX `1.06em`（`index.css:906-907`）、`.sg-large-title--compact` 20/26（手机 18/24，`index.css:2039-2040`；`--sg-compact-title-size:20px` 在 `index.css:170-171`）。

### 1.2 字距 / 字重 token

| Token | 值 | 位置 | 允许范围（§0.4） |
| --- | --- | --- | --- |
| `--tracking-tight` | -0.02em | `index.css:98` | 仅 ≥22px 大标题（实测 22px 标题 `ls=-0.44px`） |
| `--tracking-normal` | 0em | `index.css:99` | 默认（中文正文/标题） |
| `--tracking-wide` | +0.02em | `index.css:100` | 仅 uppercase 全角大写微标签 ≤12px |
| `--sg-tracking-display/-label/-tab` | -0.02em / +0.02em / **+0.01em** | `index.css:172-174` | 装饰例外（display 标题 / 分组标签 / 移动 Tab Bar） |
| `--sg-weight-regular/medium/semibold/bold` | 400 / 500 / 600 / 700 | `index.css:202-205` | 四档字重唯一来源（`UNIFIED_SIZE_TOKENS.fontWeights` 同值） |

---

## 2. 实际使用分布（按字号，PC / 手机分开）

> 说明：文件路径相对仓库根；行号为 `text-*` 类出现处（同一行多处重复只列一次）。手机端「字号降档」由断点 token 自动生效，因此**同一个类在 PC 与手机渲染不同字号**（见列）。实测证据见 §5。

### 2.1 10px（`text-2xs` / `.sg-text-2xs`，仅装饰）

| 位置 | 用途 | PC/手机 |
| --- | --- | --- |
| `src/components/shared/ContactAvatar.tsx:13` | 头像 `xs` 尺寸首字 | 10/14 两端相同 |
| `src/components/shared/ObjectTable.tsx:318` | 表格行号（`sg-num sg-text-2xs leading-none`） | 10/14 |

### 2.2 11px（`.sg-tag` 标签胶囊，锁定例外）

| 位置 | 用途 | 实测 |
| --- | --- | --- |
| `src/components/shared/Tag.tsx:63,70,91,108,120`（`sg-tag` / `sg-tag__mark` / `--remove` / `--action`） | 全站标签胶囊（`TagChip` / `TagList` / `SuggestedTagList`） | PC 11/16.8 · 手机 11/15.2 |
| `src/components/shared/ObjectTable.tsx:75`（`return 'sg-tag'`） | 表格标签列复用同一胶囊 | 同上 |
| `src/index.css:435-449`（`.sg-tag { font-size:11px; line-height:1.05rem }`）· `2589-2592`（手机 `line-height:0.95rem`） | 唯一字面量字号 | — |
| `src/index.css:460-464`（`.sg-tag__mark { font-size:9px; line-height:1 }`） | AI 标签「AI」小标识 | 实测 9/9 |
| `src/index.css:419-431`（`.sg-kbd { font-size: var(--sg-text-tag); line-height: var(--sg-leading-kbd) }`，11px/mono） | 键位帽样式（**tsx 中 0 引用，死样式**） | — |

### 2.3 12px（`text-meta` / `.sg-meta` / `.sg-subtle` / `.sg-field-label`）——全站占比最高（845 处 / 102 文件）

PC 12/16（多行说明 `leading-5` → 12/20）· 手机 12/16（不变）。这是阶梯里唯一**两端同值**的内容档。

| 文件 | 行号 |
| --- | --- |
| `App.tsx` | 6091,6114,6150,6153,6155,6166,6182,6189,6323,6340,6350,6361,6371,6391,6422,6440,6459,6806 |
| `components/ArticleInfoPanel.tsx` | 116,121,137,141,155,170,173,174,235 |
| `components/calendar/Calendar.tsx` | 221,227,245,367,408,434,438,453,468,472 |
| `components/calendar/CalendarMarks.tsx` | 82 |
| `components/calendar/WeekGrid.tsx` | 80,98,104,213,228,237,252,278,283,289,304 |
| `components/CameraCaptureModal.tsx` | 301,317,362,370,387,394,411,420 |
| `components/clip/ClipCard.tsx` | 38 |
| `components/clip/ClipDetailView.tsx` | 183,193,225,283,301,313,320,334,357,374,378,381,434 |
| `components/clip/ClipListRow.tsx` | 61,118 |
| `components/idea/IdeaBoardCard.tsx` | 46,54 |
| `components/idea/IdeaDetailView.tsx` | 82,83,84,112,132,140,301,512,531,540,574 |
| `components/MarkdownRenderer.tsx` | 269,296 |
| `components/media/MediaDetail.tsx` | 91,100,117,215,224,228,236,252,259 |
| `components/media/MediaLightbox.tsx` | 88 |
| `components/media/MediaTile.tsx` | 76,86,87,97,105 |
| `components/MermaidBlock.tsx` | 110,126,128,138,142 |
| `components/MobileTabBar.tsx` | 55 |
| `components/NotePropertiesEditor.tsx` | 14,46,154,220,323,331,351 |
| `components/ObjectCard.tsx` | 82,356,364,378,390,555,603 |
| `components/ObjectMetaPanel.tsx` | 64,65,84,87,170,178,222,258,298,306,307,312,327,338,353,358,362,366,375,386,390,399,413,417,429,446,455,484,489,495,499,501,516,528,567 |
| `components/ProgressiveSidebar.tsx` | 277,322,387 |
| `components/SchemaFieldEditor.tsx` | 89,150,181,183,192,220,261,279,442,505,507 |
| `components/SchemaPayloadForm.tsx` | 77,80,97,102,107,134,141,145,158 |
| `components/shared/AppErrorBoundary.tsx` | 48,52 |
| `components/shared/Board.tsx` | 272 |
| `components/shared/CompletionFeedbackLayer.tsx` | 179,201,212 |
| `components/shared/ContactAvatar.tsx` | 14 |
| `components/shared/ContactListRow.tsx` | 63,71,71,78,78,85,85,93 |
| `components/shared/DebugFeedbackPanel.tsx` | 73,73,77,89,101,112,120,129,136,146 |
| `components/shared/DetailScaffold.tsx` | 141 |
| `components/shared/DocPreviewModal.tsx` | 73,83,92 |
| `components/shared/FieldConfigDialog.tsx` | 127,136,145,161,170,177 |
| `components/shared/FilterSelect.tsx` | 26,104 |
| `components/shared/HeaderStrip.tsx` | 95,109 |
| `components/shared/ListTools.tsx` | 61,118 |
| `components/shared/MetaChip.tsx` | 112 |
| `components/shared/ObjectMentionPopover.tsx` | 74,91,92 |
| `components/shared/ObjectPageHeader.tsx` | 44 |
| `components/shared/ObjectPageShell.tsx` | 70 |
| `components/shared/ObjectTable.tsx` | 99,121,822,929 |
| `components/shared/ObjectTimeline.tsx` | 48,88,104 |
| `components/shared/PriorityFlag.tsx` | 61,105 |
| `components/shared/RecurrenceSummary.tsx` | 57,203,209,213,221,241,250,260,277,293,307,322,347,393,426,438,490,507,515 |
| `components/shared/ResultDock.tsx` | 99 |
| `components/shared/ScopeComposer.tsx` | 232 |
| `components/shared/ScopeSelector.tsx` | 84,92,106,121 |
| `components/shared/ScopeTargetSelector.tsx` | 110,163,171,181,185,207,221,240,261,270 |
| `components/shared/SearchInput.tsx` | 159,185,193 |
| `components/shared/SectionGroup.tsx` | 65 |
| `components/shared/ShortcutHelp.tsx` | 80,88,91 |
| `components/shared/TableConfigControl.tsx` | 110,123,135,139,148,169,210,226,235,240,321 |
| `components/shared/Tag.tsx` | 178 |
| `components/shared/Toast.tsx` | 313,349,358,366,369,381,390,399 |
| `components/shared/TrashView.tsx` | 115,123,125,152,155,175,185,212,229,243 |
| `components/shared/useObjectFilters.tsx` | 585,598,662,671,703,721 |
| `components/task/TaskBoardCard.tsx` | 51,57 |
| `components/task/TaskDetailView.tsx` | 78,79,80,119,131,419,472,480,486,572,596,611,627 |
| `components/task/TaskListRow.tsx` | 70 |
| `components/todo/SubtaskList.tsx` | 110,113,150 |
| `components/todo/TodoBoardCard.tsx` | 122,177 |
| `components/todo/TodoBoardConfigControl.tsx` | 55,80,105,145,161,176,193,215,288 |
| `components/todo/TodoQuickAdd.tsx` | 141,150,153 |
| `components/UnderlineTabBar.tsx` | 88,100 |
| `features/ActivityTimelineView.tsx` | 70,135,160,165,199,209,215,230,238,239,263,283 |
| `features/auth/LoginGate.tsx` | 41,46,52,78,87 |
| `features/bill/BillView.tsx` | 171,195,290,346 |
| `features/calendar/CalendarCellGroups.tsx` | 100,105,173,195,273,296,306 |
| `features/calendar/CalendarSidebar.tsx` | 108,132,248 |
| `features/CaptureComposer.tsx` | 235,246,983,1074,1127,1137,1140,1147,1160,1205,1218,1424,1453,1540,1553,1564,1582,1597,1609 |
| `features/CaptureRoutePrompt.tsx` | 49,68,76,99,111 |
| `features/clip/ClipView.tsx` | 229,249,280,285,336,355 |
| `features/contact/ContactEventsSection.tsx` | 47,73 |
| `features/contact/ContactView.tsx` | 140,146,155,212,290,514,559,564,573,575,581 |
| `features/custom/CustomObjectPanel.tsx` | 51,62,63,74,80 |
| `features/custom/CustomSpecForm.tsx` | 91,105,114,121,125,143,151,159,174,195,200,201 |
| `features/custom/GenericObjectView.tsx` | 268,323 |
| `features/custom/IntentRulePanel.tsx` | 89,98,106,119,133,135,145,156,170,176,188,201,213,225,235 |
| `features/event/EventAttendeeSection.tsx` | 180,193,202,253,258,262,273,297 |
| `features/event/EventView.tsx` | 84,117,184,204,234,378,475 |
| `features/GlobalCalendarView.tsx` | 449,457,471,476,506,567,573,611,618,1085,1091,1112,1128,1204,1268,1271 |
| `features/HistoryView.tsx` | 41,115,126,139,172,191,203,236,256,258,271,274,276,280,282,293,305,306,310,313,317,320,333,347,365,384,386,396,401,405,408,421,432,445,453,458,460,462,465,468,482 |
| `features/home/HomeDigestPanel.tsx` | 134,165,199,211,247,276 |
| `features/idea/graph/IdeaGraphView.tsx` | 74,273,296,317,345,348,374,386,401 |
| `features/idea/IdeaView.tsx` | 267,307,314,339,356,389,523 |
| `features/ingest/IngestStatusBar.tsx` | 86,127,134,142,178,195,209,218 |
| `features/media/MediaView.tsx` | 189,197,320 |
| `features/NoteBodyPanel.tsx` | 190,237,271,307,334,350 |
| `features/NotesView.tsx` | 87,159,177,182,206,295,305,341,344 |
| `features/ObjectFormModal.tsx` | 162,200,244,272,277,284 |
| `features/ObjectWorkspace.tsx` | 197,222,226,294,301,332,363,369,704,723,729,737,813,869,875,880,886,890,895,900,920,933,950,958,964,981,1003,1012,1031,1067,1185,1294,1360,1387,1422,1438,1475,1493,1506,1515,1521,1522,1542,1572,1609,1613,1678,1684,1685,1702 |
| `features/ocr/OcrPanel.tsx` | 190,230,233,250,260,284,285,291,304,315,328,347,351,358,371,376 |
| `features/PendingReviewView.tsx` | 64,70,108,146 |
| `features/SearchView.tsx` | 471,486,509,514,543,559,569,589,594,621,674,687,694,719,723,737,751,756,780,790,800,808,855,870,880,903,913,919,997,1012,1064 |
| `features/settings/AiDebugLogPanel.tsx` | 247,265,273,284,290,313,323,353,360,366,374,391,400,407,434,437,441,450,508,512,513,522,525,528,538,547,554,561,564,571,577,578,584,594,597,607,613,617,620,631,636,647,653,658,671,683 |
| `features/settings/DailySweepPanel.tsx` | 41,60,69,82,88,94 |
| `features/settings/ExternalServicesPanel.tsx` | 140,157,167,176,188,194,209,210,212,221,234,239,242,245,247,257 |
| `features/settings/FeedbackPanel.tsx` | 26,39 |
| `features/settings/PreferenceLearningPanel.tsx` | 258,272,284,289,300,309,320,353,367,374,381,395,398,407,416,425,435,442,461,462,478,507,514,521,538,546,558,581,583,587,595,611 |
| `features/settings/SemanticIndexPanel.tsx` | 105,124,143,176,180,189,200,214,220,232,241,245,247,251 |
| `features/SettingsView.tsx` | 350,366,373,384,392,410,425,437,443,477,484,534,545,552,560,604,613,659,672,727,742,754,846,854,864,885,893,903,916,935,957 |
| `features/task/TaskView.tsx` | 200,220,285,300,313,339 |
| `features/TodoView.tsx` | 177,199,223,476,533,546,764 |

### 2.4 13px（`text-body` / `.sg-body`，76 处 / 36 文件）

PC 13/20 · 手机 12/19；抽屉内 `text-title` 也被降到这一档（见 §4.3）。

| 文件 | 行号 |
| --- | --- |
| `components/calendar/Calendar.tsx` | 295,490 |
| `components/clip/ClipDetailView.tsx` | 391,428 |
| `components/clip/ClipListRow.tsx` | 111 |
| `components/MarkdownRenderer.tsx` | 273,342 |
| `components/ObjectCard.tsx` | 290,454,514,541,585,645,748 |
| `components/ProgressiveSidebar.tsx` | 375 |
| `components/SchemaFieldEditor.tsx` | 71,202,251,306 |
| `components/shared/AppErrorBoundary.tsx` | 58,65 |
| `components/shared/ContactAvatar.tsx` | 15 |
| `components/shared/FieldConfigDialog.tsx` | 122 |
| `components/shared/HeaderStrip.tsx` | 99 |
| `components/shared/ObjectTable.tsx` | 252 |
| `components/shared/ObjectTimeline.tsx` | 47 |
| `components/shared/Toast.tsx` | 228 |
| `components/task/TaskDetailView.tsx` | 615 |
| `components/todo/SubtaskList.tsx` | 86,102 |
| `components/todo/TodoQuickAdd.tsx` | 108 |
| `components/ui/Input.tsx` | 36 |
| `features/ActivityTimelineView.tsx` | 171,194,206,225 |
| `features/auth/LoginGate.tsx` | 45,70 |
| `features/bill/BillView.tsx` | 235,329,333,407 |
| `features/calendar/CalendarSidebar.tsx` | 103 |
| `features/CaptureComposer.tsx` | 1292,1404,1498,1512,1525 |
| `features/CaptureRoutePrompt.tsx` | 46,75 |
| `features/clip/ClipView.tsx` | 277 |
| `features/contact/ContactView.tsx` | 555 |
| `features/custom/GenericObjectView.tsx` | 315 |
| `features/event/EventView.tsx` | 113 |
| `features/GlobalCalendarView.tsx` | 611 |
| `features/HistoryView.tsx` | 164,198,253,272,290,309,403,429 |
| `features/home/HomeDigestPanel.tsx` | 207,259,266 |
| `features/NotesView.tsx` | 173,216 |
| `features/ObjectFormModal.tsx` | 194,219 |
| `features/PendingReviewView.tsx` | 158,247 |
| `features/SearchView.tsx` | 451,772,894 |
| `features/task/TaskView.tsx` | 336 |

### 2.5 14px（仅手机 `text-title` 14/20 + Mermaid 游离 14/21）

| 位置 | 用途 | 实测 |
| --- | --- | --- |
| 手机断点 token `--text-title:14px / 20px`（`index.css:2026-2027`） | 手机端行标题/卡片标题（`text-title` 全部引用，见 §2.6） | 手机 14/20（实测：检索「推荐内容」、笔记列表标题、待办列表行标题、对象总览行、设置卡片标题） |
| `src/utils/mermaidDiagram.ts:67` `fontSize: '14px'` | **Mermaid 图内节点文本（游离档）** | PC 14/21 · 手机 14/21（`code` 内 `.nodeLabel p`） |

### 2.6 15px（`text-title` 62 处 / 29 文件；`text-reading` 15/26）

PC 15/22 · 手机 14/20（`text-reading`：PC 15/26 · 手机 14/23）。

| 文件 | 行号 |
| --- | --- |
| `App.tsx` | 6088,6304,6455 |
| `components/calendar/Calendar.tsx` | 208,429,483 |
| `components/calendar/WeekGrid.tsx` | 213 |
| `components/CameraCaptureModal.tsx` | 357 |
| `components/clip/ClipListRow.tsx` | 97 |
| `components/ObjectCard.tsx` | 243 |
| `components/ProgressiveSidebar.tsx` | 302,419 |
| `components/shared/AppErrorBoundary.tsx` | 45 |
| `components/shared/ContactAvatar.tsx` | 16 |
| `components/shared/DocPreviewModal.tsx` | 64 |
| `components/shared/HeaderStrip.tsx` | 99 |
| `components/shared/ListTools.tsx` | 81,89 |
| `components/shared/MobileComposerDock.tsx` | 84 |
| `components/shared/MobileSheet.tsx` | 283 |
| `components/shared/TrashView.tsx` | 111,122,148 |
| `features/CaptureComposer.tsx` | 1073 |
| `features/custom/CustomSpecForm.tsx` | 101 |
| `features/event/EventView.tsx` | 352 |
| `features/idea/IdeaView.tsx` | 304 |
| `features/NotesView.tsx` | 168,214,336 |
| `features/ObjectWorkspace.tsx` | 1435,1496 |
| `features/ocr/OcrPanel.tsx` | 181 |
| `features/PendingReviewView.tsx` | 96,153 |
| `features/SearchView.tsx` | 451,501,584,617,683,718,771,789,889,1032,1040,1061 |
| `features/settings/DailySweepPanel.tsx` | 40 |
| `features/settings/ExternalServicesPanel.tsx` | 136,152 |
| `features/settings/FeedbackPanel.tsx` | 22 |
| `features/SettingsView.tsx` | 359,365,473,569,591,602,653,753,878,951 |
| `features/TodoView.tsx` | 513 |

`text-reading`（PC 15/26 · 手机 14/23）：

| 文件 | 行号 |
| --- | --- |
| `components/MarkdownRenderer.tsx` | 465,472 |
| `components/SchemaFieldEditor.tsx` | 309 |
| `features/NoteBodyPanel.tsx` | 301,330 |

### 2.7 16px（`text-strong` 14 处 / 9 文件 + 手机全部输入控件）

PC 16/24 · 手机 16/24；手机断点 `index.css:2046-2052` 把 `input/textarea/select` 强制 16px（只改字号，不改行高 → 见 §4.2）。

| 文件 | 行号 |
| --- | --- |
| `components/MarkdownRenderer.tsx` | 295 |
| `components/ProgressiveSidebar.tsx` | 229 |
| `components/shared/TrashView.tsx` | 211 |
| `features/auth/LoginGate.tsx` | 40 |
| `features/CaptureComposer.tsx` | 1265,1275,1292,1292,1404,1404 |
| `features/custom/CustomObjectPanel.tsx` | 38 |
| `features/custom/IntentRulePanel.tsx` | 81 |
| `features/settings/AiDebugLogPanel.tsx` | 245 |
| `features/settings/PreferenceLearningPanel.tsx` | 249 |

### 2.8 17px（`text-section` 2 处 + 详情面板标题/大月历标题）

PC 17/24 · 手机 15/22。

| 文件 | 行号 |
| --- | --- |
| `components/MarkdownRenderer.tsx` | 293 |
| `features/ObjectFormModal.tsx` | 138 |

另：`--sg-detail-title-size`（`index.css:3122-3123`，手机 `3143-3144` 降为 `text-title`）——PC 实测详情抽屉标题 17/24（`<h1>`/`<input>`），媒体时间线月份标题 17/24 500（`ObjectTimeline`/`MediaTimeline` `text-section`）。

### 2.9 18px（手机 `text-display` 18/25）

| 位置 | 用途 | 实测 |
| --- | --- | --- |
| 手机断点 `--text-display:18px / 25px`（`index.css:2034-2035`） | 手机端 Markdown H2（`MarkdownRenderer.tsx:291`）、手机端 `text-display` 标题 | 手机 18/25（实测笔记详情 Sheet「设计目标 / 分流流程」） |

### 2.10 22px（`text-display` 22/30，18 处 / 9 文件；手机 `.sg-large-title` = hero 22/28 700）

| 文件 | 行号 |
| --- | --- |
| `components/idea/IdeaDetailView.tsx` | 322,333 |
| `components/MarkdownRenderer.tsx` | 291 |
| `components/shared/TrashView.tsx` | 110,110 |
| `components/task/TaskDetailView.tsx` | 442,453 |
| `features/HistoryView.tsx` | 106 |
| `features/ObjectWorkspace.tsx` | 1419,1419,1428,1428,1568,1582 |
| `features/PendingReviewView.tsx` | 56 |
| `features/SearchView.tsx` | 419 |
| `features/SettingsView.tsx` | 340,340 |

### 2.11 28px（`text-hero` 28/36，2 处）

| 文件 | 行号 |
| --- | --- |
| `components/MarkdownRenderer.tsx` | 289 |
| `components/shared/ContactAvatar.tsx` | 17 |

另：`--sg-compact-title-size` → 手机 Large Title 滚动收起态 **18/24**（`index.css:2039-2040` 断点内覆盖，PC 基准 20/26；本次抽测未触发滚动收起，静态确认存在）。

### 2.12 `text-ui`（13/20，与 `body` 同值）

`src/**/*.tsx` **0 处引用**（仅 CSS/TS token 保留兼容），符合 §0.3「`ui` 并入 body」。

---

## 3. 字体家族 / 字重 / 行高 / 字距 / 数字对齐

### 3.1 字体家族（实测 `getComputedStyle(document.body).fontFamily`）

```
-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "PingFang SC",
"Hiragino Sans GB", Inter, "Segoe UI Variable", "Segoe UI", "Microsoft YaHei UI",
"Microsoft YaHei", "HarmonyOS Sans SC", "Noto Sans SC", "Noto Sans CJK SC", system-ui, sans-serif
```

- 定义：`src/index.css:31-32`（`--font-display` / `--font-sans` 同序）、`--font-time: var(--font-sans)`（33 行）、`--font-mono`（34 行）。
- 自托管 Inter：`@font-face` `index.css:5-22`（`inter-latin-ext-var.woff2` + `inter-latin-var.woff2`，`font-weight: 400 700`，`font-display: swap`，unicode-range 拆分）；`index.html` preload latin 子集；**实测 `document.fonts.check('13px Inter') === true`**。
- `font-mono`（23 个 tsx 文件、82 处）只用于 ID / 路径 / 代码块 / JSON / 日志 / `run_id` / kbd；`font-display` 13 处（页面大标题 + Markdown 标题 + 品牌字标）；`font-sans` 2 处（composer 镜像层，强制与输入框同栈）。
- `.sg-calendar`（`index.css:377-382`）统一 `font-sans + tabular-nums + font-feature-settings: normal`，实测日历日期/星期/日程全部 `-apple-system` 系。

### 3.2 字重分布（静态计数 + 实测）

| 字重 | 类 | 静态出现次数 | 典型用途 |
| --- | --- | --- | --- |
| 400 | 默认 / `font-normal` 19 | — | 正文、元信息、阅读档 |
| 500 | `font-medium` 339 | 339 | 行标题、卡片标题、控件/按钮、表头强调、Tab 选中态 |
| 600 | `font-semibold` 97 | 97 | 页面/详情/小节标题、表头 `th`、分组标题 |
| 700 | `font-bold` 1 | 1 | **仅** `src/components/ProgressiveSidebar.tsx:229` 品牌字标「拾光」（+ CSS `.sg-large-title` `index.css:2098`，均为规范允许） |

实测分布（全部场景聚合）：400 = 主体、500 次之、600 集中在标题/表头、700 仅移动端 `.sg-large-title` 与 PC 品牌字标。`font-weight` 无任何 `<b>`/`<strong>` 意外 700（Markdown 加粗为 `font-semibold`）。

### 3.3 行高搭配

- 自带行高（省略 `leading-*`）为主流；显式变体统计：`leading-4` 204 处、`leading-5` 100 处（合规：meta 单行 / meta·body 多行）。
- 越界使用：`leading-relaxed` 10 处（其中 4 处为 composer 四层例外 → 合规；**6 处越界**见 §4.4）、`leading-7` 2 处（28px，与 reading 档 26 冲突）、`leading-none` 3 处（手机 Tab Bar 标签，被 CSS `line-height:14px` 覆盖）。
- **`<select>` 的 computed `line-height` 在 Chromium 恒为 `normal`**（即使 class 写 `leading-4`，`--tw-leading` 已解析为 `1rem`）：实测设置页 23 个 `select` = 12px/normal（PC）/ 16px/normal（手机）。

### 3.4 字距

- `tracking-tight` 15 处：全部落在 ≥22px 页面/详情标题与 Markdown H1/H2（合规），实测 `ls = -0.44px`（-0.02em × 22px）。
- `tracking-normal` 7 处：`HistoryView.tsx:106` 等页面标题（与上一行的 `tracking-tight` 做法不一致，见 §4.5）。
- `tracking-wide` 16 处：全部是 `text-meta uppercase` 分组/小节标签（12px 微标签，规范允许形态），但**其中 14 处的文案是中文**（`ObjectWorkspace.tsx:1493/1506/1515/1678`、`ObjectMetaPanel.tsx:84/170`、`ArticleInfoPanel.tsx:116`、`NoteBodyPanel.tsx:307/334`、`AiDebugLogPanel.tsx:522/561/613/631`、`ShortcutHelp.tsx:80`）——`uppercase` 对中文无效、`+0.02em` 字距仍然生效，属 §0.7.3「中文不用 tracking-wide」的灰色地带。

### 3.5 `tabular-nums` / `.sg-num`

- `tabular-nums` 出现在 **79 个 tsx 文件、227 处**；`.sg-num` 3 处、`.sg-time` 多处；日期 / 金额 / 计数 / 日历统一 sans + tabular-nums，实测未发现 mono/serif 数字混搭。
- 唯一例外：`.sg-kbd` 走 `font-mono`（合法：kbd），但因为 0 引用所以不影响页面。

---

## 4. 游离 / 不一致清单（重点）

### 4.1 Top 5 需要修

| # | 问题 | 位置（文件:行号） | 当前实测值 | 规范值 | 影响范围 |
| --- | --- | --- | --- | --- | --- |
| 1 | **手机输入控件行高错配**：断点只改 `font-size:16px`，行高仍跟随原 class（`leading-4` / `leading-5` / token / 无） | `src/index.css:2046-2052`（强制 16px）；受影响 class：`text-meta leading-4`、`text-body leading-5`、`text-meta leading-5`、`text-body`、`text-title`、`sg-detail-inline-field` | 16/**16**（设置页 19 个 input、标签输入）、16/**19**（详情 Sheet 5 个、手机搜索框）、16/**20**（11 个 textarea、QuickAdd）、16/**normal**（22 个 select）、16/24（仅 detail-prop / settings-field 因额外规则） | 统一 `strong 16/24`（§0.3「手机全部输入控件 ≥16px」） | 设置页、对象详情 Sheet、新建对象 Sheet、手机搜索、QuickAdd、意图规则/偏好学习面板 |
| 2 | **底部 composer 主输入 PC 端 13px**：`isBottom ? 'text-strong sm:text-body'` | `src/features/CaptureComposer.tsx:1292`（@ 镜像层）、`:1403-1405`（textarea）；hom？`1265/1275` 镜像与提示层恒 `text-strong` | PC **13px / 21.125px**（`leading-relaxed` 1.625×13）；手机 16px/26 | 主输入 `text-strong` 16/24（四层同档，仅 `leading-relaxed` 例外：16/26） | 每个对象类型页 + 检索页 + 详情抽屉的底部 composer（PC 全站 10+ 页面）。PC 比手机还小一档，且 21.125px 不在阶梯内 |
| 3 | **输入控件另起一套**：新建对象弹窗字段 / 自定义类型表单字段用 12–13px | `src/features/ObjectFormModal.tsx:194`（AI 指令）、`:219`（标签）；`src/features/custom/CustomSpecForm.tsx:114,143,151,159,174`（slug/字段名/字段 key/label/placeholder） | PC 13/20（ObjectFormModal）、PC 12/16（CustomSpecForm）；手机 16/20 / 16/normal | §0.6「表单/输入：字段/AI 指令/详情输入 `text-title`」；§R13+「新建对象弹窗输入框 15/22」 | 新建对象弹窗、新建自定义对象表单（字段编辑器）——同一弹窗里 12px 和 15px 混用（`CustomSpecForm.tsx:101` 对象名是 `text-title`，其余字段 12px） |
| 4 | **行高越界**：`leading-relaxed`（非 composer 例外）+ `text-reading leading-7` | `ArticleInfoPanel.tsx:21`、`ObjectCard.tsx:459`、`NotePropertiesEditor.tsx:257,269`、`SchemaFieldEditor.tsx:366`、`App.tsx:6104`；`NoteBodyPanel.tsx:330`、`SchemaFieldEditor.tsx:309` | 12/19.5（ObjectCard 要点，14 处）、13/21.125（5+1 处）、15/28（源码编辑器） | 仅两种显式变体 `leading-4` / `leading-5`；reading 档自带 26（15/26） | 笔记/灵感/剪藏侧栏、Markdown 源码编辑器、ObjectCard 要点列表、底部 composer 回答 |
| 5 | **抽屉二次降档导致同名类三种字号** | `src/index.css:3018-3031`（`.text-display→title`、`.text-section/.text-strong→title`、`.text-title→body`，仅作用于 `[data-object-detail-drawer]` / `[data-object-detail-sheet]`） | `text-title` = PC 15/22（页面）/ PC 13/20（抽屉）/ 手机 14/20（页面）；`text-section` = 17/24（页面）/ 15/22（手机）→ 抽屉内变 15/22 / 17/24 | §0.6 右侧栏写「标题 `title` 15/22」，但 `detail-panel.md` 与 `--sg-detail-title-size` 是 `section` 17/24 | 所有详情抽屉/Sheet 内的字段、标题、按钮（组件写法必须记住自己在哪个容器里） |

### 4.2 手机输入控件行高（明细）

| 控件 | 位置 | 实测（手机 390） |
| --- | --- | --- |
| 设置页文本输入 `text-meta ... w-full` | `SettingsView.tsx` 等（19 个） | 16 / **16**（`text-meta` 手机行高 16） |
| 设置页 `select` | 23 个（含 `SettingsView.tsx:770`、`SemanticIndexPanel.tsx:192`、`PreferenceLearningPanel.tsx:350`） | 16 / **normal** |
| 设置页多行 `textarea text-meta leading-5` | `AiDebugLogPanel.tsx` / `IntentRulePanel.tsx` 等 11 个 | 16 / 20 |
| 详情 Sheet 字段 `sg-detail-inline-field` / `text-body leading-5 textarea` | `ObjectWorkspace.tsx` 详情字段 | 16 / **19**（textarea）、16 / 19（datetime input） |
| 详情 Sheet `text-title` 标题输入 | `TaskDetailView.tsx:442`、`IdeaDetailView.tsx:322`、`ObjectWorkspace.tsx:1419` | 16 / **20**（`--sg-drawer-title` 手机 14/20 + 强制 16px）；笔记详情用的是 `text-display` 标题 → 16 / **25**（display 手机行高 25 被留下） |
| 详情 Sheet 标签输入 `text-?` | `ObjectWorkspace.tsx`（`+ 标签`） | 16 / **16** |
| 新建对象 Sheet 字段 `text-body leading-5` | `ObjectFormModal.tsx:194,219` | 16 / 20 |
| 手机搜索框 `text-body sm:text-title` | `SearchView.tsx`（`SearchInput`） | 16 / **19** |
| 手机 QuickAdd `text-body leading-5` | `TodoQuickAdd.tsx` | 16 / 20 |
| 例外（正确）：详情属性区 / 设置页 `.sg-settings-field` | `index.css:3648-3660`、`.sg-detail-prop` 组 | 16 / 24 ✅ |

### 4.3 组件级「另起一套」明细

| 组件 | 位置 | 现状 | 规范 | 影响 |
| --- | --- | --- | --- | --- |
| 新建对象弹窗字段 | `ObjectFormModal.tsx:194,219` | 13/20（PC） | 15/22（`text-title`） | 全站新建对象入口（PC + 手机 Sheet） |
| 自定义对象字段编辑器 | `CustomSpecForm.tsx:114,143,151,159,174` | 12/16（PC）/ 16/normal（手机 select） | 15/22 | 设置 → 自定义对象类型 |
| 自定义对象面板/意图规则/偏好学习/AI 调试日志卡片标题 | `CustomObjectPanel.tsx:38`、`IntentRulePanel.tsx:81`、`PreferenceLearningPanel.tsx:249`、`AiDebugLogPanel.tsx:245` | `text-strong` 16/24 600 | 卡片标题 `text-title` 15/22（手机 14/20） | 设置页 4 处标题比同级卡片标题大一档，实测 16/24 600 与 15/22 600 并存 |
| 设置页分组标题（手机） | `index.css:3681-3686`（生效）**与** `index.css:2186-2190`（被覆盖的死规则：`--sg-text-body` 12/19） | 12/16 600 uppercase + 0.02em | §0.6 写「手机 13/18 uppercase」——**文档与实现不符**（实现=meta 12/16，文档=13/18）；另存在重复冲突规则 | 设置页全部分组标题 |
| Markdown 只读协议字段表表头 | `MarkdownRenderer.tsx:348` | 13/20 600（继承 body） | 表头 `text-meta 12/600` | 笔记详情「协议字段（只读）」表格 |
| Markdown 行内代码 | `MarkdownRenderer.tsx:141` `text-[0.85em]` | 相对值（约 12.75px @15px） | §0.3 未定义相对档；§0.7.1 禁止 `text-[Npx]`（em 不违规但未登记） | Markdown 行内 code |
| 时间线分组标题 | `ObjectTimeline.tsx:47`（`text-body font-medium`） | 13/20 500（PC）/ 12/19（手机） | 分组区标题语义应 `text-section`（`TYPE_SCALE.groupHeader`） | 笔记/视觉/待办时间线分组日期行 |
| 日历日期格数字 | `Calendar.tsx:295`（`text-body leading-5`）、`Calendar.tsx:367`（`text-meta leading-4`） | 12/20 500（手机）、12/16 500（PC 圆点日期） | 规范：`.sg-calendar` 上下文 + `text-meta leading-4` + `tabular-nums` | 日历月/周视图 |
| 全对象总览行标题 | `ObjectCard.tsx:243`（`TYPE_SCALE.cardTitle`） | 15/22 500 | 对象类型表格单元格是 13/20（`text-body`）——**同一批对象在「全部对象」是 15/22、在类型页表格是 13/20** | 总览页 vs 类型页 |
| Mermaid 图文本 | `src/utils/mermaidDiagram.ts:67` `fontSize:'14px'` | PC/手机 14/21（Mermaid 自带 1.5 行高，`.nodeLabel p`） | 阶梯无 14px/21 档（14 仅手机 title 14/20） | 任何 ```mermaid 代码块（笔记/剪藏） |
| `.sg-kbd` | `index.css:419-431` | 11px/mono，**tsx 0 引用** | 死样式，建议删除或接上 `ShortcutHelp` | 无（仅维护成本） |

### 4.4 行高越界明细

| 位置 | class | 实测 | 规范 |
| --- | --- | --- | --- |
| `src/components/ArticleInfoPanel.tsx:21` | `leading-relaxed`（`InfoRow` 值） | 12/19.5 | `leading-5`（12/20） |
| `src/components/ObjectCard.tsx:459` | `leading-relaxed`（要点 `li`，14 处） | 12/19.5 | `leading-5` |
| `src/components/NotePropertiesEditor.tsx:257,269` | `CONTROL_CLASS + leading-relaxed` | 13/21.125（textarea 12px 时 12/19.5） | `leading-5` / `leading-4` |
| `src/components/SchemaFieldEditor.tsx:366` | `inputClass + leading-relaxed` | 13/21.125 | 同上 |
| `src/App.tsx:6104` | `whitespace-pre-wrap leading-relaxed`（scope 回答） | 16/26 | 视作正文 `leading-5` 或 reading |
| `src/features/NoteBodyPanel.tsx:330` | `font-mono text-reading leading-7` | 15/**28**（手机 14/28） | `text-reading` 自带 15/26（手机 14/23） |
| `src/components/SchemaFieldEditor.tsx:309` | `font-mono text-reading leading-7` | 15/28 | 同上 |
| `src/features/CaptureComposer.tsx:1265,1275,1291,1403` | `leading-relaxed` 四层 | 16/26 ✅（首页）；13/21.125（`isBottom` PC） | 唯一例外的四层，同档要求被 `sm:text-body` 破坏（见 §4.1-2） |
| 所有 `<select>` | class 里 `text-meta` / `leading-4` | 12/**normal**（PC）、16/**normal**（手机） | 应为 12/16、16/24 |

### 4.5 字重 / 字距 / 字体细节

| 项 | 位置 | 现状 | 说明 |
| --- | --- | --- | --- |
| 页面标题 tracking 混用 | `HistoryView.tsx:106`（`tracking-normal`） vs `SearchView.tsx:419` / `SettingsView.tsx:340` / `PendingReviewView.tsx:56` / `TrashView.tsx:110`（`tracking-tight`） | 同为 22px 中文页面标题，一处 normal 其余 tight | §0.4 规定「中文正文/标题一律 normal，tight 仅 ≥22px 大标题」，二者都在允许边缘，但应统一 |
| 中文微标签吃 `tracking-wide` | 见 §3.4（14 处中文） | `uppercase` + 中文 + `+0.02em` | 建议仅对拉丁标签保留 `tracking-wide` |
| `text-meta leading-4 leading-5` 并存 | `src/features/GlobalCalendarView.tsx:611`（`text-body leading-5 ... md:text-meta md:leading-4`） | 实测 PC 12/20、手机 12/20（`leading-5` 胜出） | 意图是 PC 12/16，实际 PC 也是 20 |
| 手机 Tab Bar 标签 | `index.css:2056-2058` | 12px/**14px**（字面量 `line-height:14px`） | §R15 写「固定 10/12」，§R17 写「标签 10」，实现是 12/14（中文最小 12px 更合理，但文档需同步；且用了字面量行高） |
| `.sg-tag` 手机行高 | `index.css:2591` `line-height:0.95rem` | 11/15.2 | 与 PC `1.05rem` 一致地走 rem 字面量（锁定例外内），可接受 |
| `--sg-compact-title-size` | `index.css:170-171`（手机 `2039-2040`） | PC `20px`/`26px`、手机 `18px`/`24px` 字面量 token | 装饰例外，未在 §0.3 表内列出，建议登记 |
| `.sg-kbd` 死样式 | `index.css:419-431` | 0 引用 | — |
| 字体族一致 | 全站单一 sans 栈 + `font-mono` 仅 ID/代码 | 实测 79 文件 `tabular-nums`、23 文件 `font-mono` | 无第二字体族混排；Inter 已加载 ✅ |

### 4.6 规范文档本身与实现/彼此的漂移（供后续同步）

| 规范处 | 写法 | 实测/实现 |
| --- | --- | --- |
| `typography.md §0.6` 右侧栏 | 标题 `title` 15/22 · 属性标签 12/16 · 值 `body` 13/20 | 实测抽屉标题 **17/24**（`--sg-detail-title-size: var(--text-section)`，`index.css:3122`；`detail-panel.md` 写 17/24） |
| `typography.md §0.6` 设置页（手机分组标题） | 手机 13/18 uppercase | CSS `index.css:3681` 是 **12/16**（另 `2186` 有 12/19 的被覆盖规则） |
| `typography.md §0.7-7 / R14-R15` | 手机 body 13/19、title 15/21、hero 28/34、Tab Bar 10/12 | §0.9/§0.3 与 `@media` token 是 **body 12/19、title 14/20、hero 22/28、Tab 12/14**（以 §0.3 为准，旧段未删） |
| `typography.md R12 §3` | `text-reading` 16/28、`text-title` 15/22、`text-display` 22/30 | 现状 reading **15/26**（§0.3 已改），R12 表未同步 |
| 设计文档 `docs/design/detail-panel.md` | 属性标签 76px 12/16 500 · 值 13/20 | 实测一致 ✅ |

---

## 5. 浏览器实测 computed（PC 1440×900 / 手机 390×844）

> 方法：隔离实例 `PORT=3299 SHIGUANG_DATA_DIR=../.qa-font-audit-3299`（61 对象真实数据副本），CDP 遍历 `body *` 中所有自含文本/表单元素，记录 `fontSize / lineHeight / fontWeight / letterSpacing`，按 (size,lineHeight,weight) 聚合。下表只列该页**出现的档位**（`xN` = 元素数）。

### 5.1 PC 1440×900

| 页面（场景） | 实测档位（px/px · 字重） |
| --- | --- |
| 记录首页 / capture | 12/16 400·500·600 · 12/20 400·500 · 13/20 400·500 · 16/24 400（sr-only）· **16/26 400（提示层 `leading-relaxed`）** |
| 侧边栏（待办页 hover） | 12/16 400·500·600 · 13/20 400·500 · **13/21.125 400（底部 composer textarea）** |
| 待办表格 | 12/16 400×20·500×29·600×6 · 13/20 400·500 · 13/21.125 · 16/24（sr-only） |
| 待办看板 | 11/16.8（`.sg-tag`）×8 · 12/16 · 12/20 · 13/21.125 · 15/22 500（卡片标题）×7 |
| 待办详情抽屉 | 11/16.8 ×2 · 12/16 400·500·600 · **13/normal（`select`）** · 13/20 400·500 · 13/21.125 · 17/24 600（抽屉标题） |
| 笔记表格 | 11/16.8 ×14 · 12/16 · 13/20 500（单元格标题）×7 · 13/21.125 |
| 笔记时间线 | 11/16.8 · 12/16 · 12/20 · 13/20 400/500（分组日期 `text-body`）· 15/22 600（行标题）· 13/21.125 |
| 视觉时间线 | 12/16 · 12/20 · 13/21.125 · **17/24 500（月份标题 `text-section`）** |
| 灵感（列表 + 抽屉） | 9/9（`sg-tag__mark`）· 11/16.8 · 12/16 · 13/20 · 15/26（正文 `sg-detail-prose-field`）· 17/24 600（抽屉标题）· 13/21.125 |
| 任务 | 12/16 · 13/20 500 · 13/21.125 |
| 日历 | 12/16 400×36·500×66·600 · 15/22 600（月标题）· 13/20 500（日程条） |
| 检索 | 12/16 400（含 mono kbd）· 12/20 400/500 · 13/21.125 · 15/22 400（搜索框 `sm:text-title`）· 15/22 600 · 22/30 600（`sg-large-title`，ls -0.44px） |
| 历史 | 12/normal 400（`select`）· 12/16（202 处）· 13/20 400（200 条留痕）· 22/30 600（`tracking-normal`） |
| 设置 | 12/16 400×180·500×157 · 12/20 400 · **12/normal 400×23（select）** · 15/22 400/600 · **16/24 600×4（`text-strong` 卡片标题）** · 22/30 600 |
| 待确认 | 12/16 400/500/600（分组标题 uppercase ls 0.24px）· 13/normal（select）· 13/20 400 · 15/22 500 · 22/30 600 |
| 新建对象弹窗 | 12/16 · **12/19.5（`<li class="leading-relaxed">`）** · 12/20 · 13/20（AI 指令/标签输入）· **13/normal（select）** · 15/22 500×60（对象总览行标题）· 17/24 600（弹窗标题 `text-section`） |
| 笔记详情抽屉（长文） | 11/16.8 · 12/16 · 12/20 · 13/20 400/600（`th` 13/20 600）· **14/21（Mermaid `.nodeLabel p`×6）** · 15/22（`text-title` 摘要）· 15/26 400/600（阅读正文）· 22/30 600（H2 + 标题输入） |
| 设置 · AI 调试日志展开 | 同「设置」 |

### 5.2 手机 390×844

| 页面（场景） | 实测档位 |
| --- | --- |
| 首页 capture | 12/14 500·600（Tab Bar 标签，ls 0.12px）· 12/16 · 12/19（`text-body` 列表）· 12/20 · 16/26（composer 提示层）· **22/28 700（`.sg-large-title`，ls -0.44px）** |
| 检索 | 12/14（Tab）· 12/16 · 12/20 · 14/20 500/600（`text-title`）· **16/19（搜索框）** · 22/28 700 |
| 日历 | 12/14（Tab）· 12/16 · **12/20 500×41（日期圆点 `text-body leading-5`）** · 14/20 600（月标题） |
| 对象总览 | 12/14（Tab）· 12/16 · 12/14 500/600（分组标题）· 14/20 400×14（行）· 22/28 700 |
| 待办列表 | 11/15.2（`.sg-tag` 手机档）· 12/14 · 12/16 · 12/20 · 14/20 500（行标题）· **16/20（QuickAdd 输入）** |
| 待办详情 Sheet | 11/15.2 · 12/14 · 12/16 · **12/19（checkbox）** · 12/20 · 14/20 500 · **16/16（标签输入）×1 · 16/19（datetime/textarea）×5 · 16/20（QuickAdd）×1 · 16/normal（select）×1 · 16/20 600（抽屉标题输入）** |
| 笔记列表 | 11/15.2 · 12/14 · 12/16 · **12/19 500（分组日期 `text-body`）** · 12/20 400（摘要 `text-body leading-5`）· 14/20 600（行标题） |
| 视觉列表 | 12/14 · 12/16 · 15/22 500（`text-section` 月份标题，手机 15/22 = section 手机档 ✅） |
| 设置 | 12/14（Tab）· 12/16（161+147 处）· **12/16 600 uppercase（分组标题，覆盖了 §0.6 的 13/18）** · 12/20 · 14/20 600（卡片标题）· **16/normal（select×22）· 16/16（input×19 + font-mono 输入）· 16/16 500（input×10）· 16/20（textarea×11）** · 16/24 600×4（`text-strong` 卡片标题）· 22/28 700 |
| 新建对象 Sheet | 12/14 · 12/16 · 12/20 500（类型 chip）· 14/20 400 · 15/22 600（`text-section` 弹窗标题 = 手机 15/22 ✅）· **16/20（字段输入）· 16/normal（select）** |
| 笔记详情 Sheet | 11/15.2 · 12/14 · 12/16 · 12/20 · 14/20 400（`text-title` 降档）· **14/21（Mermaid）×7** · 14/23 400/600（reading 正文 ✅）· **16/25 600（标题输入：强制 16px 撞上 display 手机行高 25）** · **18/25 600（Markdown H2 = 手机 display ✅）** · 22/28 700 |
| 字体检查 | `document.fonts.check('13px Inter') === true`；`body` 字体族 = 规范栈 ✅ |

---

## 6. 建议修复顺序（供后续 item 参考，本次不改源码）

1. **手机输入行高统一**（`src/index.css:2046-2052`）：在断点内对 `input/textarea/select` 同时写 `line-height: var(--sg-text-strong--line-height)`（24px），或改回让输入控件自带类生效并给 `select` 单独设 `height`；顺带统一 5 种 16px 行高（16/16、16/19、16/20、16/normal）。
2. **底部 composer 改回 `text-strong`**（`CaptureComposer.tsx:1292,1403-1405`）：移除 `sm:text-body`，恢复 16px + `leading-relaxed`（16/26，四层同档）；若产品确实要 PC 紧凑 13/20，则显式写 `leading-5` 并把「底部 composer」写进 §0 的例外清单，不要留 21.125px。
3. **输入控件收口到一档**：`ObjectFormModal.tsx:194,219` → `text-title`（或统一到 `text-body` 并在 §0.6 明示）；`CustomSpecForm.tsx:114,143,151,159,174` → `text-title`；抽屉的 `.text-title→body` 降档（`index.css:3018-3031`）建议改为**显式语义类**（`.sg-detail-value` 等）而不是按 Tailwind 类名劫持，避免同名类三种字号；同步 `typography.md §0.6` 与 `detail-panel.md` 的抽屉标题值（17/24 vs 15/22）。
4. **行高收口**：把 6 处 `leading-relaxed` 改 `leading-5`（`ArticleInfoPanel:21`、`ObjectCard:459`、`NotePropertiesEditor:257,269`、`SchemaFieldEditor:366`、`App.tsx:6104`）；`text-reading leading-7` 两处去掉 `leading-7`（`NoteBodyPanel:330`、`SchemaFieldEditor:309`）；`GlobalCalendarView:611` 合并冲突的 `leading-5/md:leading-4`。
5. **字重/字距/游离字号**：4 处 `text-strong` 卡片标题降回 `text-title`（`CustomObjectPanel:38`、`IntentRulePanel:81`、`PreferenceLearningPanel:249`、`AiDebugLogPanel:245`）；页面标题统一 `tracking-normal`（或全部 tight 并登记）；Mermaid `fontSize` 改 `'15px'`（PC）/随 `text-reading` 走 CSS 覆盖（`mermaidDiagram.ts:67`）；删除死样式 `.sg-kbd`（或接到快捷键帮助）；同步 `typography.md` R12/R14-R15 与 §0.6 的过期数值，并清掉 `index.css:2186-2190` 被覆盖的重复规则、手机 Tab Bar 的 `line-height:14px` 字面量。

---

## 附：审计可复现命令

```sh
# 1) 隔离数据副本 + 独立端口（不碰 3000 / ~/.shiguang/data）
cp -r ../qa-data-r1 ../.qa-font-audit-3299
PORT=3299 SHIGUANG_DATA_DIR=../.qa-font-audit-3299 HOST=127.0.0.1 node --import tsx server.ts

# 2) 静态扫描（零硬编码字号断言）
grep -rnE "text-\[[0-9.]+px\]|\btext-(xs|sm|base|lg|xl|2xl|3xl)\b" src --include=*.tsx
grep -n "font-size\|line-height\|letter-spacing\|font-family\|font-weight" src/index.css

# 3) 浏览器 computed 实测（临时 CDP 脚本，未入库）
#    typography-audit.mjs / typography-audit2.mjs / typography-audit3.mjs
#    → 26 + 12 场景，输出 typo-metrics.json / typo-metrics2.json
```
