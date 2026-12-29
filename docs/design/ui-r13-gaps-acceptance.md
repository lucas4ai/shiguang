# R13 剩余缺口补齐 + 真实浏览器验收（2026-12-29）

分支 `lucas4ai/shiguang-gaps-r1`（基于 main 88195d2，含语义检索 provider 可切换合并）。
验收方式：独立 tsx dev 服务监听 `3210`，数据目录为 `~/.shiguang/data` 的一次性副本（不动主工作树 / Owner 正在预览的 3000 端口数据），
桌面视口 1440×900，逐页截图（archive 在本目录 `ui-r13-gaps-shots/`）。

## 1. 代码补齐

| 缺口 | 实现 |
| --- | --- |
| 检索结果页联系人命中没有头像 | `src/features/SearchView.tsx` 接入 `ContactAvatar`：联系人命中行（结果流 + 推荐卡）显示头像，`payload.avatar_ref → blobsById` 有上传渲染 blob，无上传走文字头像，`isSelfContact(obj)` 透传 isSelf（与联系人列表 / 卡片一致） |
| CardView 仍是各自字段清单 | `CardView` 新增可选 `specUrn`，经 `useObjectFieldConfig(specUrn)` + 新纯函数 `applyFieldConfigToFields`（`src/utils/objectFieldConfig.ts`）统一改显示名 / 过滤隐藏字段 / 按配置顺序重排（配置外的视图派生列保留相对顺序排末尾）；`GenericObjectView` 的表格列 / 卡片 / 移动端卡片 / 排序 / 搜索字段全部改用同一份配置字段 |
| 日历视图各自字段清单 | `GlobalCalendarView` 用新 `useObjectFieldConfigResolver()` 读取数据级配置：只消费驱动落格的日期字段（`start_at` / `due_at` / `birthday` / `anniversaries` / `reminder_at` / `status`）——字段隐藏则对应日历条目（含图例条目）不再出现，条目标签跟随改名（如 截止时间 / 下次扣款日 / 提醒时间）；标题 / 时间仍由视图自身呈现 |
| IdeaGraphView 各自字段清单 | 图谱悬停/选中摘要改为配置驱动：状态 / 主题 / 置顶 / 核心想法 / 待验证问题按数据级配置的可见性过滤、显示名（`待验证问题：…`）与顺序（`detailMeta` / `detailBlocks` 按 `config.order` 排序）渲染 |

## 2. 验收中发现并修复的问题

| # | 现象 | 修复 |
| --- | --- | --- |
| F1 | **灵感详情的 AI 标签不区分、无法确认**：`IdeaDetailView` 自带 `IdeaTagEditor` 只渲染普通 `TagList`，`tag_sources=ai` 的标签显示为手动标签，也没有「确认 AI 标签」入口（只有 ObjectWorkspace 有）；30 条灵感都走这个详情 | `IdeaDetailView` 的标签编辑器接入 `aiTagsOfObject(obj)`（虚线 + AI 标识）与「确认 AI 标签」按钮；`IdeaView` / `App` 透传已有的 `handleConfirmAITags`。实测点击后 AI 标签转实线并弹「已确认 3 个 AI 标签为你的标签。」|
| F2 | **检索页滑到底时最后一条结果被 fixed composer 遮住**（search 作用域 composer 是 `fixed bottom-3`，整页滚动无底部留白） | `SearchView` 根容器加 `pb-32`（实测滑到底最后一条结果 bottom 772 < composer top 794）|
| F3 | **日历点日期看不到当日清单**：清单展开在 42 格网格下方（y≈1005，视口 900），点日期只有格子高亮，清单在屏外 | `Calendar` 选中日期后把 `[data-calendar-day-panel]` `scrollIntoView({ block: 'nearest' })`，实测面板滚入视口（671–900）|
| F4 | **设置页「当前生效 provider」字段标签被长值挤成两行**（`当前生效` / `provider`）| `SemanticIndexPanel` 的 `dt` 统一加 `shrink-0 whitespace-nowrap` |
| F5 | **设置页语义召回说明写死 SiliconFlow bge-m3**，与可切换 provider 后实际生效的本地 WeMM 冲突 | 文案改为「按当前生效的 embedding provider（优先本地 AI_EMBEDDING_*，未配置时回退 SiliconFlow BAAI/bge-m3）」|
| F6 | **灵感详情短正文下方留出大片空白**（编辑 textarea 固定 4 行估算，把触发场景 / 下一步问题卡片推远约 85px）| 按实际折行（≈34 字/行，下限 2 行）估算 rows，实测正文与「触发场景」卡片间距 97px → 64px（仅剩保存态行 + 段间距）|
| F7 | **日程参与者空状态文案暴露内部协议**（「关系写入 attendee（event → contact）」）| 改为用户语言「暂未添加参与者。点「添加参与者」从联系人里选，可多选。」|

回归锁定：`src/utils/r13FieldConfigParity.test.ts`（字段配置三视图同源、SearchView 头像接线、检索页底部留白、日历清单滚动、灵感 AI 标签确认、设置页文案 / 标签不换行）。

## 3. 逐页验收记录（截图见 `ui-r13-gaps-shots/`）

| 页面 | 结论 | 截图 |
| --- | --- | --- |
| 对象总览（全部 60）| 正常；统计并入页头行 | `01-objects-overview` |
| 待办表格 | 表头 `⋮⋮`（GripVertical）拖拽手柄 hover 显现（`data-column-drag-handle`）；「共 7 条 · 筛选 · 新建待办」同排；筛选 popover 条件 + 「已逾期」字段在列；固定头 + 数据区唯一滚动 + composer 固定 | `03-todo-page-table` `04-todo-filter-bar` `04b-todo-filter-fields` `04c-todo-two-conditions` `05-table-drag-handle` |
| 灵感表格 | 30 条内部滚动（单一滚动容器 75–736），页头与 composer 固定 | `06-idea-page` |
| 新建对象弹窗 | 中文胶囊标签页、无 URN、AI 指令输入框固定常驻、内部字段折叠进「更多字段（2）」默认不显示 | `07-new-object-modal` `07b-...-bottom` `07c-...-more` |
| 灵感详情 / 对象详情 | 固定返回栏 + 标题区，正文 / 字段区滚动；AI 输入框固定底部（object 作用域）；`start_at` 等协议 key 次要降级、字段描述弱化；AI 标签可确认 / 移除 | `08-object-detail-top` `09-object-detail-ai-tags` |
| 笔记表格 / 笔记详情 | 标签彩色胶囊；Markdown 层级（h2 / 流程图）正常 | `24-notes-table` `25-note-detail` |
| 检索页 | 空态 → 输入过程标题 / 输入框 / scope bar 坐标不变（h1 y=24、input y=71 全程不变）；结果态「关键词 + 语义混合检索 · 语义命中 N 条」+ 单条「语义 0.xx」徽标；联系人命中行显示文字头像（郭 / 我）；滑到底不被 composer 遮挡 | `10-search-empty` `11-search-results` `12-search-scrolled-bottom` `13-search-contact-avatar` |
| 联系人 | 表格行文字头像（我 / 林 / 郭）+「我」徽标 | `14-contacts` |
| 日程 / 日程详情 | 「已过 5」默认折叠（过期收敛）；参与者区块：文字头像 +「我」徽标，选择器多选（checkbox + 头像 + 我徽标），点选后 chips 即时更新 | `15-event-view` `16-event-detail` `17-event-attendee-picker` `17b-event-attendee-chips` |
| 日历（月 / 周）| 日期数字与星期表头同一水平中心；日期内对象 chip（icon + 时间 + 标题，超出 `+N`）；图例 icon 行；当日清单分对象列出并带状态；周视图 24h 网格 + 今日徽标；点日期清单滚入视口 | `18-calendar-month` `19-calendar-day-panel` `20-calendar-week` |
| 设置页 | 外部依赖检测：自动枚举 7 项（OCR / 语义向量 / Chat / Vision / 本地 Embedding / ASR / MarkItDown）+ 掩码 + 延迟 + 模型可用数 + 缓存时间 + 单测 / 全部检测；语义召回：生效 provider、阈值、覆盖率 59/59、降级链 local → siliconflow → 关键词、provider 切换 + 阈值校准提示 | `21-settings-top` `22-settings-semantic` `23-settings-external-health` |

## 4. 仍遗留 / 需 Owner 决定

1. **AI 参与者解析的「多候选点选 / 一键新建联系人」** 在真实浏览器里未触发：该 UI 是 AI 分流（`/api/ai/triage` 的 attendee resolution）失败后的待确认提示，需要真实新建带参与者的日程并调用模型。纯函数与文案由 `attendeeResolution.test.ts` 覆盖；本次只实测了选择器多选 + 头像 +「我」徽标。若要验收完整链路需 Owner 同意消耗一次真实模型调用。
2. **对象详情 / 灵感详情的 `datetime-local` 空值显示原生「年/月/日 --:--」**（提醒 / 结束时间）：可接受的原生控件占位，若要更精致需自绘日期输入（超出本次缺口范围）。
3. **卡片 / 看板 / 列表行的标签组件未传 `aiTags`**（`IdeaBoardCard` / `TodoBoardCard` / `TaskBoardCard` / `BillView` / `EventView` / `CardView` 等）：当前这些位置所有标签按手动标签样式渲染，只有对象详情与灵感详情区分 AI 标签。是否全部补齐属设计口径，需 Owner 确认。
4. **self 联系人默认名为「我」时头像 +「我」徽标 + 名字三重重复**（联系人表、参与者 picker / chips）：数据相关（默认 `SELF_CONTACT_DEFAULT_TITLE = '我'`），是否在名字已为「我」时隐藏徽标需 Owner 定。
5. **日历当日清单行内类型 chip 与分组标题重复**（「日程 · 3」组内每行仍带「日程」chip），属可读性取舍，未改动。
6. **语义检索说明 / 外部服务端点展示真实 IP:端口与模型名**：当前为运维向信息，若设置页要做成普通用户可读，需再收敛一轮文案。
