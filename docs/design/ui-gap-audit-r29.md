# R29 · Owner 原始 9 项反馈逐条复查（gap audit，只查不改）

> 基线：`main aea2435`（含 item 104–108）。审计对象：Reader Owner 原始 9 条 Web UI 反馈 + 总体要求。
> 审计方式：只读审计 + 真实浏览器实测；**未改任何 `src/` / `server/` 代码**。
> 结论：字体统一与侧边栏主体已大面积落地，但存在若干「做了一半」、跨端不一致与两处明显缺陷（长标题硬裁、移动日历丢信息）。
> 截图证据目录：`docs/design/ui-gap-audit-shots/`（本报告引用文件名即该目录下图片）。

## 0. 实测环境与方法

- 基线构建：`pnpm build`（`aea2435`）→ 独立实例 `PORT=3255 HOST=127.0.0.1 NODE_ENV=production SHIGUANG_DATA_DIR=E:\Project\ORCA\workspace\shiguang\.qa-gap-audit-3255`；
  不触碰 3000 与 `~/.shiguang/data`（审计结束关闭该实例）。
- 种子：`scripts/seed-item104-calendar.mjs` + `scripts/seed-board-demo.ts` + 审计补充种子（9 类对象、6 联系人含长机构名、跨月/跨年对象、逾期账单/逾期待办、自定义对象「书单」、4 个参与人关系、6 条日志等）。
- 浏览器：headless Chrome + 原生 CDP（零依赖，方式同 `scripts/verify-item*-cdp.mjs`）；
  视口 **1440×900（PC）** 与 **390×844（手机，mobile emulation）**；逐页巡检 + 交互实测 + computed style 采集。
- 采集范围：记录 / 待办（表格 + 看板）/ 笔记（表格 + 时间线）/ 视觉（网格 + 时间线）/ 灵感 / 任务 / 剪藏 / 账单 / 日程 / 联系人 / 对象总览 / 日历 / 待确认 / 设置 / 自定义书单 + 各对象右侧侧边栏（抽屉与移动 Sheet）+ 新建对象弹窗 / 新建待办 / 写自定义配方 / 筛选面板 / 看板配置。

---

## 1. 汇总表（9 条 + 总体）

| # | Owner 原话要点 | 判定 | 关键实测证据（摘要） | 主要缺口 |
| --- | --- | --- | --- | --- |
| 1 | 记录页看着有点乱 | **部分达成** | 一屏不滚动（1440×900 docH=900）、四块结构清晰；`desktop-记录.png` | ① 同一「今日结算」文案在页内出现两次（HomeDigestPanel「刚刚替你处理好的」+ ResultDock「今日推进」）；② 区块标题/行文字全落在 12–13px，层级平；③ 系统长句单行截断；④ 「今天要处理」行标题 13/20、区块标题 12/16 反差弱 |
| 2 | 日历：农历/节假日/图标/悬浮/一页/两级侧栏/返回/主视图留日历 | **部分达成**（桌面基本达成，移动缺项） | 桌面月历 42 格一页（grid 1280×717，底 884≤900，`main overflow hidden`）；42 格均有农历；12-22 冬至、12-25 圣诞节、01-01 元旦/休；`calendar-hover.png` 悬浮待办组列出 3 条；`calendar-sidebar-list.png`/`calendar-sidebar-detail.png` 两级侧栏 480px、网格让位到 788px 不遮挡；返回「返回待办」仍留日历；`+2` 溢出悬浮列全 8 条；跨月 01-01 可点；键盘 Tab 可达、Enter 触发 | ① **手机紧凑月历无农历/节气/节假日/类型图标**（`mobile-calendar.png`：只有 3px 彩色圆点，lunarCount=0、dayoff=0、legend=0、typeGroups=0）；② 点击主视图**不会关闭**日历侧边栏（点空白处无变化，点另一日期变成「12 月 10 日 · 全部条目」，见 §4.5）；③ 无方向键网格导航（仅 Tab 顺序，共 71 个可聚焦元素） |
| 3 | 侧边栏：字体/宽度/让位/点主视图关闭/三图标/参与者一行/两列/选完收起/描述定高/字段顺序/行距 | **部分达成** | 抽屉 480px；`main padding-right:480px`，内容不重叠（`contentFits=true`）；描述 13/20、高 92px、`overflow-y:auto`、`resize:none`、`scrollH 248 > clientH 90`；短字段两列 217.5×2（状态/优先级前置，截止/提醒并排）；参与者选择器单行（含「欧阳娜娜 合作伙伴 · 华东区域协同创新中心数字业务部」不溢出）、选完自动收起；`event-attendee-picker.png`；真实鼠标点主视图/切行前失焦均**先提交草稿**（无数据丢失）；900px 窄屏仍两列、无横向溢出；移动 Sheet 顶圆角 16、单列回落 | ① **三图标不一致**：任务/灵感抽屉仍是 `⋯` 菜单且只有「元数据」（无 AI 整理/删除，`task-drawer.png`/`idea-drawer.png`）；媒体详情**零操作图标**（`media-detail.png`）；`ObjectWorkspace` 的 AI 整理仅在 `raw_entry_ids` 非空时才出现（手工/普通对象只有 元数据+删除 两个图标）；② 日历侧边栏点击主视图不关闭（与对象抽屉行为不一致）；③ 事件字段顺序中「采集时间/回看时间」排在「描述/议程」之前（系统字段压过用户填写字段）；④ **移动端描述文本域 computed `16px/19px`**（行高 1.19，偏挤，规范输入档 16/24）；⑤ 移动端元数据图标 40×36（触控高 <40） |
| 4 | 待办表格：列界/底部输入框/字号/筛选/新建/去 lww/新建对象一行复合/对齐/全局字体 | **部分达成** | 表头/单元格列对齐一致（标题 left、状态/优先级 center、截止/子任务 right、重复规则 center），列间 `border-r border-line/40` 1px 分隔、6 个 8×28 `col-resize` 手柄；待办底部 dock `bottom 884`（距底 16px），textarea 13px；QuickAdd 一行输入 13px（手机 16px）；快捷筛选 chip（全部/未完成/进行中/已完成/已取消 + 优先级 + 清除全部）实测生效（点已完成→1 行）；新建对象弹窗 8 个控件全部 13/20、无 lww/内部 key；列对齐全对象表统一（含长文本列左对齐，见 `note-table.png`） | ① 列边界线颜色 `border-line/40` 实测 ≈ 5% 不透明度，**非 hover 几乎看不见**；② 底部输入框**只在待办贴底**（其他全部对象页 28px，见 §4.6）；③ 新建待办在**看板**仍弹「新建对象」弹窗（带 待办/笔记/…/书单 切换），且字段提示仍是技术文案「ISO 8601 带时区…」「RFC3339 间隔如 P1W」；④ 只有待办表格有「一行式复合输入」，其余对象页（笔记/账单/…）新建仍纯弹窗；⑤ 自定义配方表单字号游离：对象显示名 15/22、slug 与字段 12/16（全站其他表单 13/20）；⑥ lww 在表单/详情已无残留，但 `ObjectMetaPanel` 与 `HistoryView` 仍显示 `merge_hint||'lww'`（技术面板，属残留观察项）；⑦ 日期类列对齐小不一致：待办截止/更新时间右对齐，账单「扣款日」、剪藏「收藏于」居中；⑧ 联系人头像首字 computed 13/14（非 2xs 10/14） |
| 5 | 待办看板：内容拥挤/独立配置/Obsidian 参考/数据乱/checkbox 大 | **部分达成** | 看板独立偏好 `shiguang_board_todo`（与 `shiguang_columns_todo` 独立）：列显隐/顺序/WIP、卡片显示 5 字段、密度舒适/紧凑、恢复默认，实测写入/隐藏列/重置生效；`board-config.png`；4 列 319px 等宽无横向溢出；同列顺序与 `sortTodos(priority)` 一致（高→中→低、同优先级按截止）；checkbox 桌面 16×16、手机 20px 热区；`board-clean.png` | ① 卡片拥挤：每卡 5 行（标题/元信息/标签/描述/**底部快捷操作行 开始·完成·取消**），操作行常驻视线；② 列宽不可拖拽（仅 `min-w-272 max-w-420 flex-1`）；③ 列固定 4 个状态（无自定义列/列重命名/列色，属枚举约束；与 Obsidian Kanban 核心列管理有差距）；④ 折叠列不能接收拖入（已知）；⑤ WIP 只红字提示不拦截（已知，符合 Obsidian 默认，但需 Owner 认可）；⑥ 无空列占位实测样本（数据每列都有卡），空列仅 `emptyText:'暂无'` 未实测；⑦ 看板「新建待办」仍弹完整弹窗（见 item 4） |
| 6 | 笔记：去左侧选择键 / 流时间线复用视觉 | **已达成** | `note-table.png`：`data-table-selectable=null`、checkbox=0、无批量条；9 行、行高 40、列对齐一致；时间线为共享 `ObjectTimeline`（`data-object-timeline` + `layout=column`），与视觉同一时间解析/粒度（年/月/日，`TimelineGranularityControl` 位于筛选面板，实测切「月」→ 3 组），`note-timeline-top.png`；卡片形态（状态/分类/时间→标题→两行摘要→标签）合适 | 无阻断缺口；建议：桌面 1312px 全宽单列卡片信息密度偏低（可选 `max-w` 收窄），非缺陷 |
| 7 | 视觉时间线首条被日期遮挡 | **已达成** | 修正后 `data-timeline-header` 为 `sticky top-0`（相对 `[data-object-content]`）：桌面首屏 header bottom=95、首卡 top=103（8px 间隙，无重叠），`media-timeline-top.png`；滚动 260px 后仅正常吸顶（`media-timeline-scrolled.png`）；笔记时间线同步验证 top 103 vs 95；手机同（header 63–94 / item top 102） | 无（滚动中内容从 sticky 头下穿过属正常吸顶语义） |
| 8 | 设置重构、用户友好、不要多余说明 | **部分达成** | 默认只呈现 数据 / 自动化 / 高级（`高级` 折叠），顶部文案 479 字，控件收敛为 `.sg-settings-btn/.sg-settings-input/.sg-settings-row`（按钮 26px 桌面 / 38–40px 手机、输入 16px 手机、组间 16 手机）；卡片/分组清爽 | ① 「深色」主题切换放在「数据与存储」卡右上（分组语义错位）；② 「运行状态」默认暴露 `Blob local（本机数据目录）`、`数据目录 E:\…\qa-gap-audit-3255` 技术路径；③ 展开「高级」后仍是 7+ 开发者向面板堆叠（检索与语义召回 / 外部依赖检测 / AI 调试日志 / 偏好学习 / AI 引擎 / 意图规则库 / 多端同步未实现 / 设备标识 HLC 节点名），大量状态说明与内部术语；④ 自定义对象列表显示内部 `urn:shiguang:object:custom:booklist:1`；⑤ 自定义配方表单字号不统一（15px vs 12px vs 全站 13px）；⑥ 每日结算卡默认展示 5 条系统长句 |
| 9 | 待确认模块：功能/字号/交互 | **部分达成** | 功能实测：12 条待确认（8 条升级描边）、立即扫描、已完成/已处理（12→11 条）、撤销台账（6→5 条并回滚对象）、默认策略 select 可用；字号落 12/13/15/22 阶梯；手机按钮/选择器均 40px 热区；`pending-after-scan.png` | ① 撤销台账直接暴露内部标识：`event_ended_done · expiry:event_ended_done`、`urn:shiguang:object:event:1`；② 待确认列表按 `asked_at` 排序，**升级项未置顶**（实测顺序 true/true/false/true/…）；③ 手机操作行 `flex-wrap:nowrap` 横向滚动，后两个按钮默认被藏（`actionsOverflowX=true`）；④ **刷新后无法回到待确认**（`INITIAL_VIEW_IDS` 缺 `pending`，reload 回记录页，见 §4.3）；⑤ 文案偏系统化「问询于 … · 超时后自动归档（…）」 |
| 总体 | 字体大小统一 / 侧边栏功能 / 其他优化 | **部分达成** | 全站 20 个视图桌面+手机扫描：可见文本字号全部落在 10/11/12/13/14/15/16/17/18/22/28 阶梯内；行高违规仅 2 处（联系人头像 13/14、手机 Tab 12/14 属约定、移动侧栏描述 16/19）；`lww/crdt/merge hint` 在页面/弹窗/抽屉内容中零残留；侧边栏描述/参与者/两列/让位/关闭主视图等主体达成 | 见各条缺口：三图标跨组件不一致、移动日历丢信息、多处 16px vs 12/13px 字号游离（配置表单/移动描述行高）、底部输入框跨页 16 vs 28px、长标题硬裁、重复信息、内部 URN/规则 ID 残留 |

---

## 2. 逐条实测证据（关键 computed / 交互）

### 2.1 记录页（item 1）

- 视口 1440×900：`docW=1440 / docH=900`，无滚动；`[data-home-digest]` + composer 一屏。
- 层级：`今日已完成 0/13`（12/16）→ `今天要处理的 3`（H2 12/16 600）→ 行标题 13/20（「超长标题测试…」「逾期高优待办（审计）」…）→ `刚刚替你处理好的`（12/16 600）→ 行正文 13/20 → `你随时能问`（12/16 600）→ ResultDock `今日推进` 行 12/20 → 建议 chips 12/16 → composer 16/26。
- **重复**：`今日结算：已归档 2 个日程 · 11 个待办已逾期 · 2 个账单已过到期日 · 1 条剪藏待读` 在「刚刚替你处理好的」与「今日推进：…」各出现一次（`main.innerText` 中「今日结算」出现 2 次，`dup=2`）。
- 手机 390×844：`mobile-record.png`；结论同桌面（重复 + 长句截断 + 区块标题与正文反差仅 1px 字号）。
- 截图：`desktop-记录.png`、`mobile-record.png`。

### 2.2 日历（item 2）

| 检查 | 桌面 1440×900 | 手机 390×844 |
| --- | --- | --- |
| 一页不滚动 | ✓ `main overflow-y:hidden`，grid 1280×717，末格底 884 ≤ 900 | ✓ compact 42 格 ×44px + 当日议程，docH=844 |
| 农历 / 节气 / 节假日 | ✓ 42 格全有农历（`廿二…`）；12-22 冬至、12-25 圣诞节、12-07 大雪、01-05 小寒；01-01/02/03 元旦「休」 | ✗ `lunarCount=0`、`dayoff=0`（`mobile-calendar.png` 仅灰数字 + 圆点） |
| 对象类型图标聚合 | ✓ 14 个类型组按钮（`待办 3 条，点击查看当天全部；悬浮预览`），12-28 显示 4 组 + `+2` | ✗ `typeGroups=0`（只有 3px 色点，最多 4 个） |
| 悬浮预览该类型全部任务 | ✓ 悬浮 12-28 待办组：3 条全列（核对十二月…/续保车险…/整理报销…）；`+2` 悬浮列全 8 条 | 不适用（无悬浮；点日期 → 当日清单 Sheet 8 条，扁平不分组） |
| 点击图标 → 右侧一级列表 | ✓ 480px 侧栏「待办 · 12 月 28 日 / 周一 · 3 条 · 二十」，3 条；网格 1280→788 让位不遮挡；主视图仍日历 | — |
| 二级详情 + 返回 | ✓ 二级复用详情（`返回待办`、sticky footer、仍留日历）；返回一级 3 条 | — |
| 跨月/月份切换 | ✓ 上一月/下一月 → 2027 年 1 月；01-01 格可点并出「待办 · 1 月 1 日」1 条 | ✓ 邻月灰显；点 12-28 出 8 项清单 |
| 键盘可达 | ✓ 类型组/日期/图例均原生 `button`，aria-label 完整，聚焦 + Enter 打开侧栏；共 71 个可聚焦元素，无方向键网格导航 | 原生 button 可聚焦 |
| 点击主视图关闭 | ✗ 点空白不关；点另一日期切换成「12 月 10 日 · 全部条目」（行为与对象抽屉不一致，待 Owner 拍板） | MobileSheet 点遮罩关闭 |

截图：`calendar-month.png`、`calendar-hover.png`、`calendar-sidebar-list.png`、`calendar-sidebar-detail.png`、`mobile-calendar.png`、`mobile-calendar-day-sheet.png`。

### 2.3 侧边栏（item 3）

- 待办（gap_todo_3 长标题、长描述、2 子任务）：
  - 面板 `x=960 w=480`；`[data-detail-drawer-open=true]`，`.sg-app-main padding-right:480px`，`contentFits=true`；900px 视口仍 480px + 两列 217.5×2（无横向溢出，<1024 有 14% 遮罩 `gray-900` 实测 `drawer-900.png`）。
  - 顶栏高 44；`data-detail-action = metadata / delete`（**仅 2 个**，因该对象 `raw_entry_ids=[]`；补 `raw_entry_ids` 后变 3 个：metadata / reparse「用 AI 重新整理」/ delete，见 §4.1）。
  - 标题：`17/24 600`，但为 `<input>`，长标题 `scrollWidth 833 > clientWidth 431`、`overflow:clip`、不换行、**无省略号**（`todo-drawer-longtitle.png`）。
  - 字段序：状态（select+优先级旗，行高 39）→ 截止/提醒（并排 49）→ 补充备注（98）→ 子任务（95）；分组标题「状态与属性」「属性」；底部 sticky 唯一 primary「完成待办」。
  - 描述文本域：`h=92`、`fs=13px/20px`、`overflow-y:auto`、`resize:none`、`scrollH=248 / clientH=90`；字号分布 12/16、13/20、11/16.8（标签胶囊）。
  - 编辑安全：真实鼠标点击主视图空白 → 失焦先提交（`payload.notes` 落库含编辑标记）；点击 composer 区不关抽屉；点另一行先提交再切对象（markers 双落库）。
  - 参与者（event gap_event_1）：chips「林 林子萱 / 王 王小明 / 欧 欧阳娜娜」单行 26px；选择器 6 行，每行 `flex-wrap:nowrap`、高 40、长机构名不溢出；选中「陈一」后 `pickerOpen=false` 自动收起并加 chip；`event-attendee-picker.png`。
- 任务/灵感：`task-drawer.png` / `idea-drawer.png` — 顶栏只有「关闭 + `⋯`」，菜单仅 1 项「元数据」。
- 媒体：`media-detail.png` — 顶栏只有「关闭」，无任何 `data-detail-action`。
- 移动（390）：`mobile-todo-sheet.png` — Sheet 顶 60、高 743（88dvh）、圆角 16；`metadata/delete` 40×36；描述 `h=88`、`fs=16px`、**`lh=19px`**、`overflow-y:auto`；两列回落单列 `grid-template-columns: 366px`；底部「完成待办」40px。

### 2.4 待办表格 / 新建 / 字体（item 4）

- 表格（1440）：行高 40；表头 12/16 600、单元格 13/20；列对齐 标题 left / 执行状态 center / 优先级 center / 截止 right / 子任务 right / 重复规则 center；列间 `1px` `border-line/40`（实测 alpha≈0.0486）；6 个 resize 手柄 8×28 `col-resize`；`todo-table.png`。
- 底部：QuickAdd 高 46、输入 13px（手机 16px）；composer dock bottom 884（gap 16）；textarea 13px。
  其他对象页 dock gap 全部 **28px**（笔记/视觉/灵感/任务/剪藏/账单/日程/联系人/书单，见 §4.6）。
- 筛选：快捷条 5 状态 chip（含计数）+ `全部优先级` 下拉 + 生效条件 chip + `清除全部`；点「已完成」→ tbody 行 1 条；高级「筛选」面板保留条件构建器（中文标签，无内部 key）。
- 新建对象弹窗（看板/对象页/书单）：672×810，「新建对象」+ 规格 tabs；8 个输入控件全部 `13px/20px`（textarea `13px/21.125px`）；无 lww/merge hint/version_hlc；但含技术占位「截止时间（ISO 8601 带时区，如 2027-01-20T09:00:00+08:00）」「重复规则（RFC3339 间隔如 P1W…）」「更多字段（5）」；`board-new-todo-modal.png`。
- 全站表对齐（9 对象页）：长文本列（灵感摘要、剪藏摘录）均为 left；数值/日期多数 right；例外：账单「扣款日」、剪藏「收藏于」居中。
- lww：20 个视图 + 各弹窗 + 各抽屉正文扫描，`lww/crdt/schema_version/merge hint/已锁定/version_hlc` 命中 0；代码层仅 `ObjectMetaPanel.tsx:496`、`HistoryView.tsx:406/463` 显示 `merge_hint || 'lww'`（元数据/历史技术视图）。
- 字号游离：`CustomSpecForm.tsx:101` 显示名输入 15/22，slug/字段输入 12/16（其余表单 13/20）；见 `settings-custom-form.png`。

### 2.5 看板（item 5）

- 4 列 319px 等宽，`scrollWidth=1312=clientWidth`，无横向溢出、doc 1440；`board-clean.png`。
- 列顺序与 `sortTodos('priority')` 一致：未开始列 10 条（高→中，同优先级按 due 升序）；进行中 5 条（高/紧急→…按 due）；单卡勾选完成可移列。
- checkbox：桌面 16×16；手机外热区 20、内框 16（`mobile-todo-board.png`）。
- 配置面板（256×480，`board-config.png`）：`列（显隐 / 顺序 / WIP 上限）`（4 列：显示按钮、WIP input、上移/下移）、`卡片显示` 5 字段（优先级/截止时间/子任务进度/标签/描述摘要）、`卡片密度`（舒适/紧凑）、`恢复默认看板设置`；实测写 `shiguang_board_todo`、`hiddenColumns:['cancelled']`、重置回舒适；`shiguang_columns_todo` 始终 null（独立）。手机为底部 Sheet（390×629）。
- 卡片：标题行（checkbox+标题）→ 元信息（优先级/截止/子任务进度+进度条）→ 标签(≤2)→描述(1 行 truncate)→**底部快捷操作行（开始/完成/重开 + 取消图标）**；行数偏多。

### 2.6 笔记（item 6）与时间线（item 7）

- 笔记表格：`data-table-selectable=null`、`checkbox=0`、无批量条；列：标题/状态/分类/标签/更新时间，对齐 left/center/center/center/right，列界 1px，行高 40；`note-table.png`。
- 笔记时间线：`ObjectTimeline layout=column`，默认日粒度 7 组（今天 3 / 昨天 1 / …），筛选面板内 `TimelineGranularityControl` 年/月/日；切「月」→ 2026年12月 7 项 / 11月 1 项 / 10月 1 项；卡片 1312×145（状态/分类/时间→标题→两行摘要→标签）。
- 首条遮挡：媒体时间线首屏 header bottom 95 / 首项 top 103（无重叠）；滚动 260 后 header 正常吸顶；笔记时间线同（header 95 / first top 103）；手机同（94 / 102）。
- 截图：`note-table.png`、`note-timeline-top.png`、`media-timeline-top.png`、`media-timeline-scrolled.png`、`mobile-note-timeline.png`、`mobile-media-timeline.png`。

### 2.7 设置（item 8）

- 默认态：3 组 数据 / 自动化 / 高级；`sr` 文本 479 字；卡片 数据与存储 / 运行状态 / 每日结算 / 动效与反馈；按钮全部 `.sg-settings-btn`（桌面高 26、手机 38–40）；输入 手机 h40；`settings-custom-form.png`。
- 问题：见汇总表 item 8（主题按钮错位、运行状态路径、高级开发者面板、URN、配方表单字号、每日结算长句）。

### 2.8 待确认（item 9）

- 打开（侧栏 `待确认`）：12 条 / 8 条优先；`pending-after-scan.png`；`h2` 22/30；默认策略下拉 value=ask；条目：类型胶囊 + 标题 15/22 + copy 13/20 + 系统行 12/16；操作 12px/高 30（桌面），主按钮 `已完成 / 已处理`；点 accept → 12→11 条且条目移除；撤销台账点撤销 → 6→5 条且对象回滚；手机按钮/select/扫描全部 40px 高，操作行 nowrap 横向滚动（`actionsOverflowX=true`）。
- 问题：台账 `event_ended_done · expiry:event_ended_done 12-30 21:07 · urn:shiguang:object:event:1`；升级项未置顶；刷新回记录页。

---

## 3. 明显 bug（单独列出）

| # | Bug | 复现步骤 | 证据 | 根因/位置 |
| --- | --- | --- | --- | --- |
| B1 | **侧边栏长标题被硬裁且无省略号**（PC 与手机 Sheet 均中招） | 打开待办「超长标题测试：把侧边栏字段顺序、参与者选择器一行展示、描述定高滚动与三图标一致性逐项复核并记录证据」抽屉（或手机 Sheet） | `todo-drawer-longtitle.png`、`mobile-todo-sheet.png`：标题在「…一行展」「…一行」处被切断；`scrollWidth 833 > clientWidth 431`、`overflow:clip`、单行 `input` | `src/features/ObjectWorkspace.tsx:1556-1570` 抽屉标题用 `<input class="sg-detail-panel__title">`（单行输入不能换行/省略）；`src/index.css:3153` 未给 `text-overflow`/多行方案 |
| B2 | **手机日历丢失农历/节气/节假日/类型图标**（只显示圆点） | 390×844 进入日历 | `mobile-calendar.png`：12-22 冬至、12-25 圣诞节、01-01 元旦/休均无标注；`lunarCount=0, dayoff=0, typeGroups=0, legend=0` | `src/components/calendar/Calendar.tsx:259-319` 紧凑月历只渲染日期 + 3px dot；`GlobalCalendarView` 未给紧凑态注入 lunar/dayoff/type 聚合 |
| B3 | **刷新待确认页被踢回记录页** | 进入「待确认」→ F5 | 实测 `localStorage.last_view='pending'` 刷新后变 `'capture'`，`data-pending-review-view` 消失 | `src/App.tsx:387-396` `INITIAL_VIEW_IDS` 未包含 `'pending'` |
| B4 | **记录页「今日结算」重复显示** | 打开记录页 | `desktop-记录.png` / `mobile-record.png`：同屏「刚刚替你处理好的 → 今日结算：…」+「今日推进：今日结算：…」；innerText「今日结算」×2 | `src/features/home/HomeDigestPanel.tsx`（recentLines）与 `src/components/shared/ResultDock.tsx:55-110`（advanceFacts）同源重复，`src/App.tsx:6854` 在首页同时渲染 |
| B5 | **对象页底部输入框距底不统一**（待办 16px，其余 28px） | 对比待办页与笔记/视觉/…页 composer 底边 | 实测 dock gap：todo 16；note/media/idea/task/clip/bill/event/contact/custom 全 28；`window.innerHeight 900 → bottom 884 vs 872` | `src/App.tsx:6287` 仅待办 `desktopClassName="shrink-0 pb-0"`，其余对象 pane 走 `MobileComposerDock.tsx:56` 默认 `pb-3` |
| B6 | **侧边栏顶部操作图标跨组件不一致**（三图标只在部分抽屉、且 AI 整理按数据有无显隐） | 分别打开 待办/日程/任务/灵感/媒体 的侧边栏 | 待办(无 raw)=2 图标；给 `raw_entry_ids=['raw_x']` 后=3 图标；任务/灵感=`⋯` 仅「元数据」；媒体=0 图标 | `ObjectWorkspace.tsx:1248`（reparse 条件 `raw_entry_ids.length>0`）、`TaskDetailView.tsx:375`、`IdeaDetailView.tsx:271`（仅 meta 项）、`MediaView.tsx:166`（无 actions） |
| B7 | **手机侧边栏描述行高过挤 `16/19`** | 390×844 打开待办 Sheet，量补充备注 textarea | `fs=16px, lh=19px`（规范输入档 16/24；长文阅读 14/23） | `src/index.css` 移动端强制的 16px 命中文本域，但 line-height 被移动 body token（19）覆盖，未落到 `--sg-text-strong--line-height` |
| B8 | **日历侧边栏点击主视图不关闭**（与对象抽屉行为相反） | 打开日历侧栏 → 点日历空白区 / 另一日期 | 空白：侧栏保持；另一日期：侧栏变成「12 月 10 日 · 全部条目」；对比对象抽屉：点主视图空白即关 | `src/features/GlobalCalendarView.tsx` / `CalendarSidebar.tsx` 未接主视图点击关闭；Owner 原话「可商讨」→ 需拍板统一口径 |

> 说明：审计中另发现低层健壮性问题——`POST /api/repo/relations` 直接写入缺少 `created_at` 的 attendee relation 时，`listEventAttendeeIds` 的 `created_at.localeCompare` 会让**日程页整页进入错误边界**（正常 UI 路径创建的 relation 均带 `created_at`，非用户可达路径；建议 core 兜底 `?? ''`）。

---

## 4. 修复清单（按优先级，供后续 worker 直接执行）

### P0 · 直接违背 Owner 原话 / 明显缺陷

**P0-1 侧边栏顶部「三个图标」全对象统一**
- 目标行为：所有对象侧边栏（待办/日程/账单/联系人/自定义/任务/灵感/媒体）固定右上角 `元数据 / AI 整理 / 删除` 三个图标按钮（`data-detail-action=metadata|reparse|delete`，删除二次确认、danger 红字；无原始输入时 AI 整理按 Owner 口径「禁用 + title 说明」或统一隐藏，但不得与其他侧边栏形态分叉）；任务/灵感去掉 `⋯` 单菜单形态；媒体补操作组。
- 涉及：`src/features/ObjectWorkspace.tsx`、`src/components/task/TaskDetailView.tsx`、`src/components/idea/IdeaDetailView.tsx`、`src/features/media/MediaView.tsx`、`src/components/shared/DetailPanel.tsx`（抽共享三图标组）、`src/utils/uiItem105.test.ts`/`uiItem107.test.ts`/`uiItem89v3.test.ts`。
- 验收：逐一打开 待办/任务/灵感/日程/账单/联系人/自定义/媒体 的 PC 抽屉与手机 Sheet，均可见 3 个图标（或按拍板口径的稳定形态）；`⋯` 菜单不存在；delete 弹确认 popover；reparse 仅在具备原始输入时可点。

**P0-2 侧边栏长标题可读（不再硬裁）**
- 目标行为：抽屉/Sheet 标题支持 2 行换行或单行省略 + `title` 全量提示；编辑态不破坏提交（blur 提交保持）。
- 涉及：`src/features/ObjectWorkspace.tsx:1556-1570`、`src/index.css`（`.sg-detail-panel__title`）。
- 验收：长标题（≥40 字）在 480px 抽屉与 390px Sheet 中：`scrollWidth<=clientWidth`（换行）或出现省略号且 `title` 为全文；无横向溢出；编辑后 blur 保存仍生效。

**P0-3 手机日历补齐农历/节气/节假日/类型图标（且保持一页）**
- 目标行为：390×844 紧凑月历每格保留日期 + 小号农历/节日/节气文案（如「冬至」「元旦」「休」，可用 12px 或极短符，中文最小 12px 需按规范）+ 类型聚合图标（按类型色/图标 + 数量或 +n）；点日期/图标进入当日清单或类型清单 Sheet；整页仍不滚动。
- 涉及：`src/components/calendar/Calendar.tsx:259-319`（compact cell）、`src/features/GlobalCalendarView.tsx`、`src/features/calendar/CalendarCellGroups.tsx`。
- 验收：390×844 实测 12-22 显示「冬至」、12-25「圣诞节」、01-01「元旦/休」；`lunarCount>0`、`dayoff>0`、`typeGroups>0`；cell 高保持 ≤48、`docScrollH<=winH`；点 12-28 类型组能查看该类型全部（或保留当日清单 Sheet 且按类型分组）。

**P0-4 待确认页可刷新恢复**
- 目标行为：`last_view='pending'` reload 后仍停留待确认。
- 涉及：`src/App.tsx:387-396`（`INITIAL_VIEW_IDS` 加 `'pending'`）。
- 验收：进入待确认 → F5 → `[data-pending-review-view]` 仍在、`localStorage.last_view==='pending'`。

**P0-5 记录页去除重复「今日结算」**
- 目标行为：同一 daily sweep 摘要只出现一次（建议首页隐藏 ResultDock 的「今日推进」行，仅保留 Need-to-`HomeDigestPanel`「刚刚替你处理好的」，或反过来；提醒计数并入同一行）。
- 涉及：`src/App.tsx:6854-6866`、`src/components/shared/ResultDock.tsx:89-110`、`src/features/home/HomeDigestPanel.tsx`。
- 验收：记录页（桌面/手机）`main.innerText` 中「今日结算」出现 ≤1 次；无空槽；一屏不滚动。

**P0-6 所有对象页底部 composer 贴底一致**
- 目标行为：待办与笔记/视觉/灵感/任务/剪藏/账单/日程/联系人/自定义页 composer 距视口底一致（建议统一 16px = main `pb-4`，去掉 `pb-3` 额外叠高）。
- 涉及：`src/App.tsx:6249-6297`、`src/components/shared/MobileComposerDock.tsx:56`、`src/design/designTokens.ts`。
- 验收：逐页实测 `dock.bottom === innerHeight - 16`（桌面 1440×900 与各对象页一致）；不遮挡 QuickAdd / 表体。

### P1 · 体验与一致性

**P1-1 看板卡片去拥挤 + 配置补齐**
- 目标行为：卡片底部快捷操作行（开始/完成/重开/取消）收进 hover/`⋯` 或点击展开，卡面保持 标题/元信息/标签/描述 ≤4 行；看板配置新增列宽策略（每列可拖或预设 窄/中/宽）与空列占位；折叠列保留拖入热区或明确禁用提示；WIP 超限行为按 Owner 拍板（建议保留提示 + 可选「禁止」开关）；看板「新建待办」改用与表格一致的一行复合输入（`TodoQuickAdd`）或按拍板统一弹窗标题「新建待办」。
- 涉及：`src/components/todo/TodoBoardCard.tsx`、`src/components/shared/Board.tsx`、`src/components/todo/TodoBoardConfigControl.tsx`、`src/features/todo/todoBoardPrefs.ts`、`src/features/TodoView.tsx`、`src/utils/uiItem105.test.ts`。
- 验收：默认卡片高 ≤120px；配置面板覆盖 列/字段/密度/WIP/列宽（或预设）；空列显示占位；折叠列行为有明确态；`shiguang_board_todo` 与 `shiguang_columns_todo` 继续互不影响。

**P1-2 表格列边界可视线 + 日期对齐统一**
- 目标行为：列分隔线可读（对比度建议 ≥12–16%，或仅表头强边界 + hover 整列高亮）；拖拽手柄 hover 常显；「扣款日」「收藏于」等日期列与「截止/更新时间」统一 right + tabular-nums（或在 `columnAlignOf` 白名单补齐日期别名）。
- 涉及：`src/components/shared/ObjectTable.tsx:234/252/759/822`（`border-line/40`）、`src/components/shared/objectTableModel.ts:573-581`（`isNumericOrDateColumn`）。
- 验收：截图可见列间细线；9 对象页所有日期/金额列右对齐一致；`ObjectTable.test` 补对齐断言。

**P1-3 新建对象/新建待办统一为复合输入 + 去技术提示**
- 目标行为：`新建待办`（表格/看板）与各对象页新建统一到「一行式复合输入」（展开优先级/截止/标签/字段），保留高级字段弹窗为二级入口；弹窗字段提示改自然语言（去 ISO 8601/RFC3339 术语）；标题按规格显示「新建待办/新建笔记/…」而非一律「新建对象」。
- 涉及：`src/components/todo/TodoQuickAdd.tsx`、`src/features/ObjectFormModal.tsx`、`src/features/TodoView.tsx`、`src/utils/schemaForm.ts`（placeholder 文案）、各 `*View.tsx` create 入口。
- 验收：待办表格/看板点击新建均聚焦一行输入并可回车创建（含展开字段）；其他对象页至少同样具备一行入口或明确降级说明；弹窗无 ISO/RFC3339 术语；标题随规格。

**P1-4 设置页收口（用户友好 + 去内部标识 + 字号统一）**
- 目标行为：主题切换移出「数据与存储」到独立外观区/顶部；「运行状态」默认不展示数据目录绝对路径/Blob 后端（收进高级或「复制诊断信息」）；高级内开发者面板进一步折叠分组（检索/AI 调试/意图规则/同步），缩短说明文案；自定义对象列表隐藏 URN（显示名称 + 字段数 + 存量数，UR N 仅复制/高级）；`CustomSpecForm` 输入统一 13/20；每日结算结果默认折叠为一行摘要。
- 涉及：`src/features/SettingsView.tsx:359-565/917-922`、`src/features/custom/CustomObjectPanel.tsx:64`、`src/features/custom/CustomSpecForm.tsx:101/114/143/151`、`src/features/settings/DailySweepPanel.tsx`。
- 验收：默认设置页无绝对路径/`urn:`/HLC 文案；配方表单输入 13px；自定义对象列表无 URN；高级默认折叠且各组有标题；手机/桌面控件 token 一致。

**P1-5 待确认：去内部 ID、升级项置顶、移动操作行不藏按钮**
- 目标行为：撤销台账改显示中文规则名 + 对象标题/类型（不显示 `rule_id`、`expiry:`、`urn:`）；列表先按 `escalated` 再按 `asked_at` 排序；移动端操作行改 `flex-wrap:wrap`（主按钮 + 次按钮两行）或「更多」菜单，保证所有操作可见可点。
- 涉及：`src/features/PendingReviewView.tsx:117-250`、`src/utils/expiryPolicy.ts:376`（排序）、`src/index.css`（`[data-pending-actions] nowrap` 段）。
- 验收：台账文本无 `_` 规则 ID/`urn:`；升级项全部在未升级项之前；390×844 操作按钮全部在视口内且热区 ≥40；F5 仍停留（联动 P0-4）。

**P1-6 移动端侧边栏描述行高**
- 目标行为：`[data-object-detail-sheet] .sg-detail-prop textarea`（及长文文本域）`font-size:16px; line-height:24px`（或 reading 14/23）；不再被 body 行高覆盖。
- 涉及：`src/index.css:3840-3860` 移动端详情文本域规则（提高选择器权重/顺序，统一引用 `--sg-text-strong` 与 `--sg-text-strong--line-height`）。
- 验收：390×844 待办/日程 Sheet 描述 textarea computed `16/24`；仍 `height:88px`、内部滚动。

**P1-7 记录页层级与长句**
- 目标行为：区块标题保留 12/16 600，行标题升 `title`（15/22 或 13/20 加粗）；「刚刚替你处理好的」系统长句可两行或折叠；建议 chips 与 composer 间距收紧；与 P0-5 去重后整页最多 3 个信息块。
- 涉及：`src/features/home/HomeDigestPanel.tsx`、`src/features/home/homeDigestRows.ts`。
- 验收：记录页行标题 ≥14px（手机 ≥14）；系统行不出现单行截断（可换行或折叠展开）；无重复文案；桌面 1440×900 & 手机 390×844 一屏不滚。

### P2 · 细节

**P2-1 事件侧边栏字段顺序**：把「描述 / 议程」提到「提醒时间」之后、「采集时间/回看时间」之前；系统派生时间（采集/回看）收进属性区末尾或元数据。涉及 `src/features/ObjectWorkspace.tsx` 的 `drawerFields` 排序（给 `captured_at/reviewed_at` 降权）。验收：事件抽屉前 4 行为 状态/优先级、开始/结束、全天/地点、提醒，随后 描述/议程。

**P2-2 日历侧边栏「点主视图」口径统一**：与 Owner 确认——(A) 点主视图空白关闭侧栏（与对象抽屉一致），点其他日期切换内容；(B) 保持现状并在文档写明。涉及 `GlobalCalendarView.tsx`/`CalendarSidebar.tsx`。验收：按拍板结果在 PC/手机实测一致。

**P2-3 联系人头像首字字号**：`ContactAvatar` `xs`（h-5 w-5）首字 computed 13/14 与 2xs 10/14 不符（被单元格 `text-body`/`leading-none` 影响）；显式 `.sg-text-2xs` 优先级或写死 10px。涉及 `src/components/shared/ContactAvatar.tsx:13`、`src/index.css:230`。验收：computed `10px/14px`（或 Owner 认可的 11/12px）。

**P2-4 元数据/历史残留 `lww`**：`ObjectMetaPanel.tsx:496`、`HistoryView.tsx:406/463` 的 `merge_hint||'lww'` 若按 Owner「全站不要见 lww」口径，需改为「合并策略：最后写入生效」等中文或收进开发者详情。验收：全站可见文本零 `lww/crdt`。

**P2-5 关系健壮性**：`packages/core` 的 attendee relation 排序对缺失 `created_at` 兜底（`(a.created_at ?? '').localeCompare(b.created_at ?? '')`），避免非 UI 路径写入导致日程页整页错误边界。涉及 `packages/core/src/attendee-relations.ts`（生成 `src-DR5hB76E` 中 `listEventAttendeeIds` 对应源码）。验收：手动 POST 无 `created_at` 的 attendee relation 后日程页可渲染。

---

## 5. 已达成项（无需再改）

- **item 6 笔记**：表格无左侧选择键/批量条；时间线复用共享 `ObjectTimeline`（与视觉同组分/同粒度/同数据结构），卡片形态合理。
- **item 7 时间线首条遮挡**：视觉与笔记（PC + 手机）首屏均 `header bottom < firstItem top`（95 < 103 / 94 < 102），滚动后为正常 sticky。
- **item 4 / 3 的部分主体**：全站表格列对齐规则统一（含长文本列左对齐）；`lww` 在表单/详情/列表/弹窗零残留；侧边栏描述 13/20 定高滚动（PC）、参与者选择器单行 + 选完自动收起、短字段两列并排（PC）、抽屉让位 480px / 点主视图空白关闭且不丢编辑、移动 Sheet 结构与触控。
- **item 5 的部分主体**：看板独立配置（列显隐/顺序/WIP/卡片字段/密度/恢复默认）与表格配置完全独立、持久化生效；同列内排序稳定；checkbox 16px。

## 6. 非阻断观察 / 待 Owner 拍板

1. 侧边栏「AI 整理」图标仅对 `raw_entry_ids` 非空对象有意义（手工新建/种子对象无 raw）——Owner 需确认：无 raw 时禁用置灰还是隐藏（影响 P0-1 形态）。
2. 日历侧边栏点主视图是「关闭」还是「切换当日条目」（现状切换）——见 P2-2。
3. 看板固定 4 个状态列（枚举约束）：是否需要 Obsidian 式「自定义列/列重命名」超出当前 schema 语义？建议只补列宽与卡片精简。
4. 桌面记录页无页面标题（仅移动有「记录」Large Title），区块标题全 12px——是否要补桌面页标题/提升行标题层级（P1-7 已给建议）。
5. 设置「高级」目前聚合了 7 个开发者面板，是否拆到独立「开发者/诊断」入口或继续折叠收纳。
