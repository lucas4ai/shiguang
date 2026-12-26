# 拾光 · 与市面主流产品的操作对齐（9 对象 + 自定义）

- 作者：liferecords <yjmm10@yeah.net> · 方案文档，不改业务代码、零新依赖、不改 schema。
- 查证日期：2026-12-26（下表所有来源均当日抓取/检索；版本或平台写在来源表内）。
- 依据：[`00-synthesis-decisions.md`](00-synthesis-decisions.md) D1–D5 · [`object-view-matrix.md`](object-view-matrix.md)（1 骨架 + 专属槽）· [`object-ui-contract.md`](../object-ui-contract.md) §4.4 布局铁律 · [`object-api-contract.md`](../object-api-contract.md)。
- 事实来源：逐行核对 `src/App.tsx`、`src/features/*`、`src/components/**`、`src/utils/*`（文件:行写在各表内）。

---

## 0. 总纲（owner 2026-12-26 追加原则）

**对齐市面主流产品，目的是降低用户的学习成本（名词、位置、肌肉记忆一致）；但我们的产品目的始终是让用户操作更少——所有常规操作都应由 AI 协助自动完成。所以对齐的是「名词与位置」，不是「照抄操作步骤」。**

两条并列、分先后：

| 层 | 目的 | 做法 | 优先级 |
| --- | --- | --- | --- |
| ① 熟悉感 | 降低学习成本 | **对齐主流**：同一件事叫什么词、在哪个位置、用哪根手指（`⌘/Ctrl+K` 找、`Enter` 提交、`Esc` 退一级、删除进回收站、视图条在页头下、`?` 看全部快捷键） | 让位给 ② |
| ② 最少操作 | 让用户操作更少 | **AI 代劳**：常规动作（建对象、填字段、拆子任务、定提醒、建关系、批量改状态）由底部一句话完成；用户只做「拒绝 / 改判」 | 冲突时以 ② 优先 |

**做法**：凡是 ② 能代劳的，用 ① 的熟悉名词包装结果（「新建」「删除」「今天」「已付」「批量」），不把多步表单、多级确认当成对齐目标。主流每类对象是「打开弹窗 → 填 5 个字段 → 保存」；拾光是「底部一句话 → 自动分流/补字段/建关系 → 30s 可拒绝或改判，0 次表单填写」。

---

## 1. 调研来源表（全部查证于 2026-12-26）

| 对象 | 产品（平台） | 查到的事实（只列与操作有关的） | 文档 URL |
| --- | --- | --- | --- |
| todo | Todoist（Web/桌面，帮助页更新 2026-12-16/21） | `Q` 开 Quick Add；`/` 或 `F` 搜索；`⌘/Ctrl+K` Quick Find；`E` 完成；`⌘⌫` 删除；`1–4` 优先级；`T` 设日期；`⇧V` 切列表/看板/日历；`⌘Z` 撤销**只在带 Undo 的确认条还在屏上时生效**；Quick Add 自然语言（tomorrow at 4 PM、`@label`、`p1`、`!14:00`、`#project`） | https://www.todoist.com/help/todoist/features/use-keyboard-shortcuts-in-todoist-Wyovn2 · https://www.todoist.com/help/todoist/features/use-task-quick-add-in-todoist-va4Lhpzz |
| todo | Things 3（Mac） | `⌘N` 新建待办、`Space` 在选中项下方新建、`⌘K` 完成、`⌘T` Today、`⇧⌘D` Deadline、`⌃Space` Quick Entry（全局）、`⌘F` Quick Find（直接打字即出现搜索框）、`⇧⌘T` 标签 | https://culturedcode.com/things/support/articles/2785159/ · https://culturedcode.com/things/support/articles/2249437/ |
| todo | Microsoft To Do（Windows 10） | `Ctrl+N` 新任务、`Ctrl+L` 新列表、`Ctrl+T` 加入我的一天、`Ctrl+D` 完成、`Ctrl+F` 搜索 | https://support.microsoft.com/en-us/todo/using-keyboard-shortcuts-in-microsoft-to-do |
| note | Notion（Web/桌面） | `⌘/Ctrl+P` 或 `⌘/Ctrl+K` 打开搜索/跳最近页面；`⌘/Ctrl+N` 新建页面；`⌘/Ctrl+F` 页内搜索；`Esc` 选中当前块；斜杠命令；页面进 Trash 默认保留 30 天、可 Restore | https://www.notion.com/help/keyboard-shortcuts · https://www.notion.com/help/search · https://www.notion.com/help/duplicate-delete-and-restore-content |
| note | Obsidian（桌面） | `Ctrl/Cmd+O` Quick switcher（按标题）、`Ctrl/Cmd+P` 命令面板（可查全部命令与快捷键）、`Ctrl/Cmd+Shift+F` 全库搜索 | https://obsidian.md/help/plugins/quick-switcher · https://obsidian.md/help/plugins/command-palette · https://obsidian.md/help/plugins/search |
| note / idea | Apple Notes（macOS 27） | `⌘N` 新建、`⇧⌘N` 新建文件夹、`⌥⌘F` 搜索全部笔记、`Fn+Q` 快速备忘录（任意 App 呼出）、`⇧⌘L` 清单、`⇧⌘T` 标题 | https://support.apple.com/guide/notes/keyboard-shortcuts-and-gestures-apd46c25187e/mac |
| event | Google Calendar（Web） | 需在设置里勾选启用键盘快捷键；`1`/`d` 日、`2`/`w` 周、`3`/`m` 月、`4`/`x` 自定义、`5`/`a` 议程；`c` 创建日程、`/` 搜索、`t` 回到今天；`Shift+?` 弹出完整快捷键清单 | https://support.google.com/calendar/answer/37034 · https://support.google.com/a/users/answer/9298571 |
| event | Apple Calendar（macOS） | `⌘1–4` 日/周/月/年视图、`⌘N` 新建日程、`⌘F` 搜索 | https://support.apple.com/guide/calendar/keyboard-shortcuts-ical002/mac |
| event | Fantastical（Mac） | 全局 Mini Window 热键（默认 `⌃⌥Space`，可改）；自然语言「像说话一样」输入；按 `Return` 添加 | https://flexibits.com/fantastical/help/keyboard-shortcuts · https://flexibits.com/fantastical/help/adding-events-and-tasks |
| contact | Apple Contacts（macOS） | 官方快捷键页本次抓取被限流（429），二手来源记录：`⌘N` 新建名片、`⇧⌘N` 新建群组、`⌥⌘N` 新建智能列表、`⌘F` 查找 | https://support.apple.com/guide/contacts/keyboard-shortcuts-adrb3a846770/mac · https://keysi.io/shortcuts-contacts.html |
| contact | Google Contacts（Web） | 左上「Create contact」新建；左侧 Labels 分组；「Merge & fix → Merge duplicates」合并重复 | https://support.google.com/contacts/answer/1069522 · https://support.google.com/contacts/answer/30970 · https://support.google.com/contacts/answer/7078226 |
| bill | Copilot Money（Mac/Web） | Mac：`⌘1–8` 切 8 个页签、`⌘F` 全局快搜；交易列表：方向键上下、`X` 选中、`R` 标记已审阅、`C` 改分类、`⌘A` 全选，选中后底部出现批量编辑条 | https://help.copilot.money/en/articles/6778561-copilot-money-for-macos · https://help.copilot.money/en/articles/13157382-web-faq · https://help.copilot.money/en/articles/7668990-bulk-editing-transactions |
| bill | Rocket Money（移动端） | 底部 Recurring 页签，首屏 Upcoming 列出即将扣款；自动从银行流水识别订阅/账单；Premium 可提交代取消请求（**未查到公开快捷键文档**） | https://help.rocketmoney.com/en/articles/2185531-managing-your-bills-and-subscriptions · https://help.rocketmoney.com/en/articles/934402-how-do-i-cancel-a-subscription-on-rocket-money |
| bill | 鲨鱼记账（iOS，4.9/235 万评分） | 官方卖点「3 秒钟记账」（极简操作流程）、备注智能提示、自定义每日记账提醒、桌面小组件快速记账；Pro 页含记账日历补记、定时记账（**未查到公开快捷键文档**） | https://apps.apple.com/cn/app/id1079718756 · https://apps.apple.com/cn/app/id1163515895 |
| idea | flomo（全平台） | 「像聊天窗口一样的输入框」，无需标题排版；菜单栏/小组件呼出快捷输入窗；每日回顾、随机漫步（PRO）、多级标签 | https://help.flomoapp.com/basic/quick-input.html · https://help.flomoapp.com/advance/lucky.html |
| task | Linear（Web/桌面） | `/` 打开搜索、`⌘/Ctrl+F` 搜当前视图、`O` 再 `I` 按 ID/标题找、`⌘/Ctrl+B` 看板⇄列表、`X` 选中 / `Shift+X` 多选、`S` 移到新列、`G` 再 `I` 进 Inbox、`⌘/Ctrl+K` 命令菜单、`⌘/Ctrl+Z` 撤销 | https://linear.app/docs/search · https://linear.app/docs/board-layout · https://linear.app/docs/editor |
| task | Jira Software Cloud | `c` 创建工作项、`/` 快速搜索、`.` 快速操作、`?` 打开全部快捷键清单 | https://support.atlassian.com/jira-software-cloud/docs/navigate-to-your-work/ · https://support.atlassian.com/jira-software-cloud/docs/use-keyboard-shortcuts/ |
| clip | Readwise Reader（Web） | `⌘/Ctrl+K` 命令面板、`?` 快捷键参考、方向键逐段移动、`H` 高亮、`T` 打标签、`N` 加注释；浏览器扩展 `alt+R` 存到 Inbox；Library 分 Inbox / Later / Archive / Shortlist | https://docs.readwise.io/reader/docs/faqs/navigation · https://docs.readwise.io/reader/docs/faqs/highlights-tags-notes · https://docs.readwise.io/reader/docs/saving-content |
| clip | Obsidian Web Clipper | 浏览器扩展（工具栏图标 / 热键 / 右键菜单）剪藏；Highlighter 在网页与 Reader 视图上保存高亮 | https://obsidian.md/help/web-clipper/capture · https://obsidian.md/help/web-clipper/highlight |
| clip | Pocket | **已于 2025-07-08 关停**（2025-10-08 后删除数据），不再作为活跃对标 | https://blog.mozilla.org/en/mozilla/building-whats-next/ |
| media | Apple Photos（macOS 27） | `⌘1/2/3` 年/月/所有照片；`Delete` 删除、`⌘Delete` 不确认删除；删除项进「最近删除」保留 30 天；`⌘Z` 撤销、`⌘F` 查找、`⌘A` 全选、`Space` 快速查看、`.` 收藏 | https://support.apple.com/guide/photos/keyboard-shortcuts-and-gestures-pht9b4411b24/mac · https://support.apple.com/guide/photos/delete-photos-videos-recover-deleted-pht3bfab2f96/mac |
| media | Google Photos | 删除后进回收站保留 30 天可恢复；Archive 可移出主库 | https://support.google.com/photos/answer/6128858 · https://support.google.com/photos/answer/9343482 |
| media | Immich（自托管） | 归档从主时间线隐藏但仍可被搜索到；回收站默认 30 天（管理员可调）；`Ctrl+A` 全选 / `Ctrl+D` 取消全选、`Ctrl+Del` 永久删除；查看单张时 `f` 收藏、`Shift+A` 归档、`Shift+D` 下载；搜索支持自然语言与高级筛选 | https://docs.immich.app/FAQ/ · https://docs.immich.app/administration/system-settings/ · https://docs.immich.app/features/searching/ · https://github.com/immich-app/immich/pull/8105 |

---

## 2. 跨对象行业共识清单（15 条）

| # | 共识（主流证据） | 拾光是否已有 | 对齐动作 | 文件:行落点 |
| --- | --- | --- | --- | --- |
| C1 | 一条 `⌘/Ctrl+K`（或 `⌘P`）打开全局搜索/跳转（Notion、Todoist、Linear、Reader、Obsidian 命令面板） | ✗ 只有侧栏「检索」页，页内 `/` 仅检索页有效 | 全局键 → 打开检索页并聚焦输入；同层列「新建 X / 今天」命令；**动作仍由 AI 执行** | 新建 `src/utils/globalShortcuts.ts`（建议）；`src/App.tsx:490`（navItems）；`src/features/SearchView.tsx:374` |
| C2 | `/` 让搜索框就位（Todoist、Jira、Linear、Google Calendar） | ◐ 仅检索页 | 每个对象页 S3 右侧加 `SearchInput`，`/` 聚焦、`Esc` 清空 | `src/features/SearchView.tsx:276`；matrix §4 #9（未落地） |
| C3 | `Enter` 提交、`Shift+Enter` 换行（Todoist Quick Add、Fantastical Return、flomo 聊天式输入框） | ◐ 契约 §4.2 写了 Enter 提交，代码只有 `⌘/Ctrl+Enter`（`CaptureComposer.tsx:1264`） | 底部单行变体 `Enter` 提交、`Shift+Enter` 换行；中文 IME 合成期不提交（已有 `isComposingRef`） | `src/features/CaptureComposer.tsx:1238-1268` |
| C4 | `Esc` 逐级退出：关弹层 → 清筛选 → 返回列表，焦点回触发行（Notion、Google Calendar、Photos） | ◐ 只有弹层/灯箱 | 详情返回栏与筛选态接 `Esc` | `src/components/shared/ScopeTargetSelector.tsx:57`、`src/components/media/MediaLightbox.tsx:46`、`src/features/ObjectWorkspace.tsx:900` |
| C5 | 撤销键与「可见撤销条」同一窗口（Todoist：`⌘Z` 只在带 Undo 的确认条在屏时有效） | ◐ 有 30s toast「拒绝」，无 `⌘Z` | `⌘/Ctrl+Z` 触发同一个 UndoBatch；窗口外 no-op + 轻提示 | `src/utils/undoBatch.ts:24`、`src/App.tsx:1116-1175` |
| C6 | 删除进回收站、30 天内可恢复（Notion Trash、Google/Apple Photos、Immich） | ◐ 软删可恢复，但入口在设置页 | 侧栏「工具」分组加「回收站」；删除改为立即执行 + toast「恢复」 | `src/features/SettingsView.tsx:373-379`、`src/App.tsx:4236-4272` |
| C7 | 批量：主流是「多选 + 底部批量条」（Linear `X`/`Shift+X`、Copilot `X`/`⌘A`、Immich `Ctrl+A`、Photos `⌘A`） | ◐ 列表 0/10 多选；批量语义只在命令层 | **第一路径是一句话批量（AI 代劳）**；多选栏只作 P2 锚点 | `src/features/bill/scopeHandler.ts:224`、`src/components/shared/objectCommands.ts` |
| C8 | 视图条在页头正下方，图标语义（列表/看板/日历/网格/时间线）一致，`←→` 可切（Google Calendar、Apple Calendar、Todoist、Immich、Photos） | ◐ 8/10 已用 `ViewSwitcher`；NotesView 自建；Event 塞在页头 actions | 按 matrix #1/#5 收敛；`UnderlineTabBar` 已有 roving tabindex + `←→/Home/End` | `src/components/shared/ViewSwitcher.tsx:20`、`src/components/UnderlineTabBar.tsx:61-93`（`getNextTabIndex` + roving `tabIndex`）、`src/features/event/EventView.tsx:422`、`src/features/NotesView.tsx:367-389` |
| C9 | 视图切换有一个键（Google Calendar `1/2/3`、Apple Calendar `⌘1–4`、Photos `⌘1/2/3`、Todoist `⇧V`、Linear `⌘B`） | ✗ 仅 Task 有 `⌘/Ctrl+B`，且与侧栏折叠同键互抢 | 改为 `V` 循环视图；`⌘/Ctrl+B` 只留给侧栏 | `src/features/task/TaskView.tsx:131-158` vs `src/components/ProgressiveSidebar.tsx:105-129` |
| C10 | 标题点击即改（Notion、Obsidian、Apple Notes） | ✓ 详情标题是常驻 input + blur 提交 | 补 `Enter` 保存 / `Esc` 撤回 提示 | `src/features/ObjectWorkspace.tsx:1011-1030` |
| C11 | `?` 打开完整快捷键总表（Jira、Reader、Google Calendar `Shift+?`） | ✗ | 新增共享快捷键浮层（只读，不做重绑定） | 新建 `src/components/shared/ShortcutHelp.tsx`（建议） |
| C12 | 一句话自然语言输入（Todoist 自然语言、Fantastical、Things Quick Entry、flomo） | ✓ 核心已有（composer + scopeHandler + triage） | 保留；补主流语法锚点提示（`@` 提及、`#` 标签、「明天下午 3 点」） | `server/ai/prompt.ts`、`src/utils/intentRules.ts`、`docs/object-api-contract.md` §2 |
| C13 | 空态/首屏给下一步（空列表给示例句 + 一键） | ✓ `EmptyState` + 建议 chips | 空态文案带示例句（不新增弹窗） | `src/components/shared/EmptyState.tsx`、`src/utils/composerSuggestions.ts`、`object-ui-contract.md` §4.2.1 |
| C14 | 提醒双通道：自然语言 + 结构化（Todoist `!14:00`、Google Calendar 提醒下拉） | ✓ 建议 chips「提醒我…」+ 到点提醒 toast（ADR-015） | Media/Clip 无 `reminder_at`，统一文案明确说明而非静默 | `src/utils/dueReminders.ts`、`src/App.tsx:1288-1340`、matrix §3.3 补 #3 |
| C15 | 「今天」是全产品的第一屏名词（Things `⌘T` Today、Google Calendar `t`、MS To Do 我的一天） | ✓ 待办时间分组 + 首页三区面板（D1） | 统一命名「今天」并加 `T` 快捷键；到点提醒归入「今天」 | `src/features/TodoView.tsx:317-325`（`buildTodoGroups` 时间分组）、`docs/frontend/00-synthesis-decisions.md` §1 |

---

## 3. 9 对象逐一对照

### 3.1 主流共识 → 拾光现状 → 对齐动作 → AI 代劳到什么程度

| 对象 | 主流共识（来源见 §1） | 拾光现状（文件:行） | 对齐动作（只搬名词与位置） | 拾光做法：AI 代劳到什么程度 |
| --- | --- | --- | --- | --- |
| todo | `Q`/`⌃Space` 速记 → Enter 添加；`E`/`⌘K` 完成；`⌘Z` 撤销；`⌘N` 新建；删除后确认条可撤 | 底部 composer + 时间分组 + 状态流转 ✓；「新建待办」打开多字段模态（`App.tsx:4599`）；页内速加行（`TodoView.tsx:531-727`）；无 `Q/E/N/⌘Z`、无页内搜索 | `Enter` 提交；`N` 聚焦 composer；删除可撤销；砍速加行只留 composer（matrix #4） | 主流＝弹 Quick Add 填标题/日期/优先级/标签 5 项保存；拾光＝一句话「明天下午 3 点交房租要提醒」→ 自动建 todo + `due_at` + `reminder_at`，30s 可拒绝/改判，**0 次表单填写** |
| note | `⌘K/P` 搜索跳转、`⌘O` 快速切换、`⌘N` 新建、`Fn+Q` 全局快速笔记、`Esc` 选块 | Markdown 两态编辑 + 悬浮目录 + 元数据面板 + 卡片/列表/表格 ✓；标题常驻 input（`ObjectWorkspace.tsx:1011-1030`）；`⌘/Ctrl+S` 保存（`NoteBodyPanel.tsx:323`）；无 `⌘K/O/N` | `⌘/Ctrl+K` 跳检索、`⌘/Ctrl+N` 新建（＝聚焦 composer，不开模态）、`/` 页内搜索 | 主流＝新建页后手写标题/正文/属性；拾光＝「把刚才的会议整理成纪要」→ 自动生成 Markdown 正文、`summary`、`key_points`、`word_count`、`references`（`object-api-contract.md` §4.2），用户只改不写 |
| event | `c` 新建、`/` 搜索、`t` 今天、`1/2/3` 切视图、`?` 快捷键表；Fantastical 自然语言 + `Return`；`⌘1–4` 切视图 | 列表/月历 2 视图（视图条在页头 actions，`EventView.tsx:422`）；参与者 `attendee` ✓（`EventAttendeeSection.tsx`）；**无 type 作用域新建命令**（`object-api-contract.md` §4.8 已知缺口） | 视图条移出页头（matrix #1）；`C` 聚焦 composer、`T` 今天、`1/2` 切视图、`/` 页内搜索；补 type 作用域确定性新建 | 主流＝打开事件表单填标题/起止/提醒/参与者 6 项；拾光＝「下周三下午 3 点评审会，提前 1 小时提醒，拉上张三」→ `start_at`/`end_at`/`reminder_at`/`attendee` 自动；结束 6h 后每日结算自动收口（`daily-sweep.ts`） |
| contact | `⌘N` 新建名片、`⇧⌘N` 新群组、`⌘F` 查找；左上新建 + Labels 分组 + Merge & fix 合并重复 | 单视图分类卡片 + 生日/纪念日倒计时 + 近期生日横幅（`ContactView.tsx:196`）；无 type 作用域新建；合并重复无 UI 入口（命令在 `objectCommands.ts:320-602`） | 补「新建 联系人 张三」；详情「更多」加「合并重复」（复用既有 merge 命令）；`N` 新建、`/` 过滤 | 主流＝新建名片逐项填 4–6 个字段；拾光＝「记一下张三，电话 138…，生日 3 月 5 号」→ 自动落字段并派生 `reminder_at`（`object-api-contract.md` §4.9）；重复名片一句话合并 |
| bill | `X` 选中、`R` 已审阅、`C` 改分类、`⌘A` 全选 → 底部批量条（Copilot）；Recurring 页签 + Upcoming + 代取消（Rocket）；3 秒记账 + 记账提醒（鲨鱼记账） | 到期排序单视图 + 三行统计 + 待扣横幅（`BillView.tsx:104-135`）✓；页内速加行（`BillView.tsx:310-352`）；确定性命令齐全（`bill/scopeHandler.ts`）；永不自动已付（ADR-012） | 保留批量条作锚点（P2）；第一路径仍是「一句话批量」；页内速加行去留按 matrix #4 待 owner 拍板 | 主流＝逐笔手输或连银行流水；拾光＝「新房租 3000 每月 1 号，提前 3 天提醒」→ 全字段 + 最近 `due_at`（月末锚定，`billingCycle.ts`）+ `reminder_at`；「把所有未付账单标记为已付」→ 一次原子 batch |
| idea | 聊天窗口式无标题输入框、菜单栏/小组件快捷输入（flomo）；`Fn+Q` 任意 App 快速笔记（Apple）；每日回顾 | 卡片流/列表 + 成熟度步进 `spark→growing→ready` + 置顶 + 孵化笔记 ✓（`IdeaDetailView.tsx:326`）；无全局热键、无每日回顾 | `N` 新建灵感（＝ composer）；卡片流首屏给「今天的一条」回顾位（复用活动日志，不加后端）；`/` 过滤 | 主流＝写在输入框里再手动打标签、手动归档；拾光＝一句话自动成卡片 + `status=spark` + `trigger_context` + `next_question`；「孵化为笔记」一句话建成 draft note（`idea/scopeHandler.ts`） |
| task | `/` 搜索、`⌘/Ctrl+F` 当前视图搜、`⌘/Ctrl+B` 看板⇄列表、`X` 选中、`Shift+X` 多选、`S` 移列、`?` 快捷键表 | 列表/看板 2 视图 + 五态状态机 + 待授权 + logs/artifacts ✓；唯一有 `⌘/Ctrl+B`（`TaskView.tsx:131-158`，与侧栏冲突）；无 `/` 页内搜索、无多选 | `V` 视图切换（把 `⌘/Ctrl+B` 还给侧栏）；`/`/`⌘F` 页内搜索；`?` 快捷键总表 | 主流＝建 issue 填标题/描述/优先级/负责人/sprint；拾光＝「帮我把上周纪要归档到笔记并核对遗漏」→ 自动建 task（`permission_scope=local_read`）+ 结构化 content；高影响先 `awaiting_approval`（`taskRuntime.ts:40`） |
| clip | `⌘K` 命令面板、`?` 快捷键、`H` 高亮、`T` 标签、`N` 注释、Inbox/Later/Archive 分区（Reader）；工具栏/热键/右键三种触发（Web Clipper）；Pocket 已关停 | 列表/卡片 + 已存档/仅链接徽标 + 查看原链接 + 重新抓取 + 导出 Markdown ✓（`ClipDetailView.tsx:229,278,403`、`ClipView.tsx:335-360`）；`key_points` / `reviewed_at`；无提醒字段、无快捷键 | `H` 对应「加摘录」、`E`/按钮「标记已回看」；`/` 页内搜索；「已回看/未回看/仅链接」tab 用既有 `UnderlineTabBar` | 主流＝粘贴链接 + 手动写摘要打标签；拾光＝贴 URL → 服务端抓正文 + 快照 + 标题/站点名自动（ADR-010），抓取失败明确降级「仅链接」；「加摘录 X」一句话 |
| media | 删除进回收站 30 天可恢复、`⌘1/2/3` 年/月/全部、`Space` 快看、`←/→` 上下张、`⌘F` 查找、`⌘A` 全选、Archive 移出主线（Photos/Immich） | 网格/时间线 + 年/月/日粒度（`shiguang_media_timeline_granularity`）+ 灯箱 `Esc`/`←→` ✓（`MediaLightbox.tsx:46-60`）；无页内搜索、无回收站入口、无 Archive | 灯箱 `Delete` + toast「撤销」；`1/2` 切网格/时间线；`/` 页内搜索（OCR/caption）；回收站入口与 C6 共用 | 主流＝手动建相册、打标签、翻时间线找图；拾光＝拍照/截图即写入 `ocr_text` + `caption` + `media_kind`（`object-api-contract.md` §4.3），「补充描述 X」一句话更新 |

> 自定义对象同样套 S1–S6 骨架（matrix §3.4）：新建走同一 composer；无 `reminder_at` 就不渲染「设提醒」。

### 3.2 差异理由（刻意不同步的部分，逐对象一行）

| 对象 | 不同步 | 为什么不 | 给老用户的锚点 |
| --- | --- | --- | --- |
| todo | 不做 Quick Add 弹出模态 | 单一 composer 就是速记入口，多一层＝多一次操作 | 保留右上「新建待办」按钮与 `N` 键 |
| note | 不做 Notion 块编辑器 / 数据库属性面板 | D5 保留笔记 Markdown 成果，不重写 | 「标题 / 正文 / 元数据」名词与 Notion 一致 |
| event | 不做独立「日」视图（月历 + 周视图时间轴执行 `calendar-design.md` C1–C9，2026-12-26 定案） | 日视图唯一增量（看某天全文）已被月历 day panel 覆盖；时间是唯一不可替代的维度且已在周视图按 48px/小时展开。两档之外不再开第三档，避免视图条变长与 `object-view-matrix.md` 的「每页展示旋钮 ≤1」冲突 | `1/2` 视图键（月/周为日历内切换）、`T` 今天、`?` 快捷键表照搬 |
| contact | 不做通讯录同步、群组树 | local-first；`category` + `tags` 已能表达 | 「新建联系人 / 合并重复」沿用主流词 |
| bill | 不连银行、不代取消订阅、不做收支流水 | 受控联网红线；bill 是订阅合同不是流水（`paid_at` 已删） | 「标记已付 / 到期提醒 / 取消订阅」沿用主流词 |
| idea | 不做随机漫步/认知地图/热力图 | D4 只删未实现项、不新增后端 | 卡片流「一句话一条」与 `#` 标签语法与 flomo 一致 |
| task | 不做执行过程可视化/中断、不做 sprint | owner 已否决；schema 只有五态 + `permission_scope` | 状态列 + `/` 搜索 + `?` 三键锚点保留 |
| clip | 不加 `reminder_at`、不做 RSS Feed | 字段已定；受控联网 | 「已存档/仅链接」「重新抓取」是熟悉的失败语法 |
| media | 不做人脸/地图/可选同步盘 | local-first，零外部 ML 依赖 | `1/2/3` 视图键、`Delete` 进回收站、`⌘Z` 撤销照搬 |

---

## 4. 迁移成本降低 Top10（按「从 Notion / Todoist / Google Calendar 转来第一天」感知排序）

每一项同时标两个收益：**A 降低学习成本**（名词/位置/肌肉记忆）、**B 减少操作步数**（AI 代劳后用户实际要做的动作）。**凡是会增加步数的对齐一律降级或删掉。**

| # | 动作（来自哪个主流产品） | A · 降低学习成本 | B · 减少操作步数 | 验收方法 |
| --- | --- | --- | --- | --- |
| 1 | `⌘/Ctrl+K` 全局查找/跳转（Notion `⌘P/K`、Linear、Reader、Obsidian、Todoist） | 一条键在所有对象、所有页面都通 | 省去「找侧栏 → 点对象 → 点搜索」3 步 → 1 步；命令「新建 X / 今天」直接落到 AI 处理 | 在 4 个页面（待办 / 笔记 / 详情 / 检索）按 `⌘K` 都聚焦同一输入；IME 合成期不误触发；`Esc` 关闭 |
| 2 | `Enter` 提交、`Shift+Enter` 换行（Todoist Q、Fantastical Return、flomo 聊天框、Things Quick Entry） | 「打完就发」是最低门槛的肌肉记忆 | 少按修饰键，不用瞄准发送按钮 | 待办页底部输入「明天下午 3 点开会」按 `Enter` → 出结果条；`Shift+Enter` 换行；合成中 `Enter` 不上屏 |
| 3 | 删除＝立即进回收站 + toast 可「恢复」（Notion Trash、Photos 最近删除、Immich） | 「删了去哪」有统一答案（回收站） | 去掉「删除 → 确认删除」2 次点击 → 1 次；恢复 1 次点击 | 列表行/详情点删除（或 `Delete`）→ 对象立刻消失 + toast；点「恢复」回来；回收站可恢复 30 天内项 |
| 4 | `Esc` 逐级退出（Notion `Esc` 选块、Google Calendar、Photos） | `Esc` 在哪儿都「退一步」 | 少点一次「返回」/「清空筛选」 | 详情页 `Esc` → 回列表且焦点落回触发行；筛选态 `Esc` → 清筛选并播报结果数 |
| 5 | `⌘/Ctrl+Z` = 撤销本次处理（Todoist：`⌘Z` 在带 Undo 的确认条在屏时有效） | 与主流「撤一下」直觉一致 | 不必瞄准 toast 小按钮；键盘 1 次 | 提交后 30s 内 `⌘Z` → 同一 UndoBatch 回滚（新建对象删除 / 字段恢复 / 草稿回来）；窗口外 no-op + 提示 |
| 6 | `N` 新建（＝把焦点交给 composer）（Things `⌘N`、MS To Do `Ctrl+N`、Apple Notes `⌘N`） | 「新建就是打一句话」 | 不开模态、不填表单 → **0 次字段填写** | 待办页按 `N` 焦点入 composer，打字按 `Enter` 即建成；不弹出 `ObjectFormModal` |
| 7 | `/` 页内搜索（Todoist `/`、Jira、Linear、Google Calendar） | 搜索键在所有对象页一致 | 不用滚回顶部找筛选框；1 键 | 待办页按 `/` 聚焦筛选/搜索框，输入即时过滤，`Esc` 清空 |
| 8 | 视图条位置 + 图标语义 + `V` 切换（Google Calendar `1/2/3`、Apple Calendar `⌘1–4`、Photos、Todoist `⇧V`、Linear `⌘B`、Immich） | 列表/看板/日历/网格/时间线同位置同图标 | 切视图 1 次点击 → 0 次（1 键）；不再与侧栏折叠打架 | 10 个对象页视图条都在页头正下方；按 `V` 顺序循环视图；`⌘/Ctrl+B` 只折叠侧栏 |
| 9 | 「今天」锚点（Things `⌘T` Today、Google Calendar `t`、MS To Do 我的一天） | 「今天」是待办/日程产品的第一屏名词 | 不用手动筛日期，一屏看「今天要处理的 + 刚刚替你处理好的」 | 待办/日程按 `T` 跳到今天；首页首屏三区可见；到点提醒汇入「今天」 |
| 10 | 一句话批量（替代多选栏：Linear `X`/`Shift+X`、Copilot `X`/`⌘A`、Immich `Ctrl+A`、Photos `⌘A`） | 保留「批量」「已付」这些熟悉名词 | 主流 5 步（多选 → 批量条 → 选字段 → 填值 → 确认）→ **1 句话**，全部落在一个 UndoBatch | 账单页输入「把所有未付账单标记为已付」→ 一次原子 batch + 一条带「拒绝」的 toast；30s 内 `⌘Z` 也能撤 |

---

## 5. 刻意不对齐清单（差异化保留 + 熟悉锚点过渡）

> 原则（owner）：**我们不复制多步表单、不复制多级确认**；只保留主流的名词与位置作为锚点，并把「**默认做对 + 可改判**」作为对多步流程的替代。

| # | 主流做法 | 拾光的差异化保留 | 为什么（少操作） | 给老用户的熟悉锚点 |
| --- | --- | --- | --- | --- |
| 1 | 每类对象一个「新建」弹窗/表单（Notion 新页、Todoist Quick Add、Things Quick Entry） | 底部单一 `ScopeComposer` 承担全部新建；`ObjectFormModal` 只作「要填更多字段」的逃生口 | 一句话即可，AI 自动分流 + 补字段 + 建关系；不维护 9 个弹窗 | 右上「新建X」与 `N` 键保留；模态内字段名（标题/日期/提醒）与主流一致 |
| 2 | 用户先选类型再填表 | AI 自动分流（`server/ai/prompt.ts` 规则 1–17） | 用户不必先知道「该建成什么」 | 首页 `ScopeSelector`（可多选范围）+ 类型页默认范围徽标；结果条可改判（D3） |
| 3 | 单条撤销 / 逐条确认 | 30s **整批**拒绝与改判（`undoBatch.ts:24`） | AI 一次可能写多条，整批撤才安全；不堆确认弹窗 | 时间窗本身就是主流做法（Todoist `⌘Z` 仅在 Undo 条在屏时有效），我们只是把单条换成整批 + 同窗口 `⌘Z` |
| 4 | 删除前弹窗确认、批量前再确认 | 默认做对：先执行，给 30s「拒绝 / 改判」；只有高影响（批量 ≥5 / `network` / `exec`）才 `awaiting_approval`（`taskRuntime.ts:40`） | 少一次弹窗＝少一次操作 | 用主流词「撤销 / 拒绝 / 查看」包装；永久删除、清空回收站仍保留二次确认 |
| 5 | 银行流水聚合 / 自动识别订阅 / 代取消（Rocket Money、Copilot） | 不接银行、不代取消、**永不自动标已付**（ADR-012） | 受控联网 / 只读红线（owner 否决项） | 「标记已付 / 到期提醒 / 取消订阅」沿用主流词，迁移无需重学 |
| 6 | 全库后台抓取 / RSS / 多级标签树 | 不做 RSS；标签平铺；只对用户显式给出的 URL 抓正文（ADR-010/013） | 联网只由用户显式触发 | 剪藏「已存档 / 仅链接」+「重新抓取」是熟悉的失败处置语法 |
| 7 | 块编辑器 / 数据库属性面板 / 快捷键重绑定面板 | Markdown 两态编辑 + 悬浮目录 + 元数据面板；快捷键只做只读总表 `?` | D5 保留专属视图；不把学习成本转成配置成本 | 「标题 / 正文 / 元数据」名词与 Notion 一致；`?` 总表能查到每根键 |
| 8 | 随机漫步 / 认知地图 / 统计热力图 / 执行过程可视化 | 不做；只保留卡片流 + 成熟度步进 + 五态状态机 | D4 只删未实现项；owner 已否决执行可视化 | 卡片流「一句话一条」与 `#` 标签语法一致；看板列头 `+` 按列预填状态（已落地） |

---

## 6. 与既有契约 / 裁决的冲突检查

| 检查项 | 本文动作 | 结论 |
| --- | --- | --- |
| 布局铁律 · 侧栏零位移（`object-ui-contract.md` §4.4） | 「回收站」放进侧栏已有「工具」分组（与检索/历史/设置同组），不加悬浮层；`⌘/Ctrl+B` 归还侧栏（`ProgressiveSidebar.tsx:105-129`） | ✅ 不破坏，且顺手修掉既有键位冲突 |
| 布局铁律 · composer 恒底 | 所有对齐动作都不新增模态；`Enter` 提交只改 `CaptureComposer` 键盘分支，不改 DOM 顺序与 flex 列；`ObjectFormModal` 仍为可选逃生口 | ✅ 不破坏 |
| 布局铁律 · 关键信息区固定、仅数据区滚动 | 回收站列表放设置页既有 `main` 级滚动区；快捷键总表用现有弹层模式（同 `DocPreviewModal`），不占 flex 列 | ✅ 不破坏 |
| D1（首页空态居中、有内容落底） | §4 #9 的首页三区面板沿用 D1 结论 | ✅ 一致 |
| D2（反馈按钮弱化不删） | 无涉及 | ✅ 一致 |
| D3（低置信度才问） | §5 #4「默认做对 + 可改判」与 D3 同义 | ✅ 一致 |
| D4（只删未实现/零使用项） | 不删已实现功能；快捷键重绑定、RSS、随机漫步列为「不做」 | ✅ 一致 |
| D5（1 骨架 + 专属槽，保留专属交互） | 对齐的是「同位置同名词同图标」，不改 9 个专属槽（月历/统计条/网格/成熟度/日志） | ✅ 一致 |
| owner 否决项（不做执行可视化、零新依赖、不破三条契约） | Top10 无一条引入依赖或新模态；「一句话批量」「AI 代劳」均为既有能力（scopeHandler + triage + UndoBatch） | ✅ 一致 |
| 与 `object-view-matrix.md` 的偏差 ① | 契约 §4.2 写「Enter 提交」，代码只有 `⌘/Ctrl+Enter`（`src/features/CaptureComposer.tsx:1264`） | ✅ 已拍板（grill-log #1）：**底部 composer 改为 Enter 提交 / Shift+Enter 换行**，合成期不提交（`isComposingRef` 已有）；首页 `full` 变体（3 行以上粘贴长文）仍保留 `⌘/Ctrl+Enter` |
| 与 `object-view-matrix.md` 的偏差 ② | `TaskView.tsx:137` 与 `ProgressiveSidebar.tsx:105` 双绑 `⌘/Ctrl+B`（靠捕获阶段抢） | ✅ 已拍板（grill-log #2）：视图键改 **`V`** 循环，`⌘/Ctrl+B` 只归侧栏折叠 |
| 与 `object-view-matrix.md` 的偏差 ③ | matrix §3.3 说砍 Todo/Bill 页内速加行，但代码仍在（`TodoView.tsx:531-727`、`BillView.tsx:310-352`） | ✅ 已拍板（grill-log #8）：**砍**，只留 composer 为唯一新建；但保留 `N` 键聚焦 composer |

**跳过了什么**：未改任何业务代码、未新增依赖、未跑 `pnpm check`、未做真机/读屏回归；Apple Contacts 官方快捷键页当日 429，仅取二手来源并在 §1 标注；Rocket Money 与鲨鱼记账未查到公开快捷键文档（已在 §1 标注）。

**风险**：改 `Enter` 提交会动共享 `CaptureComposer`，需同步 `object-ui-contract.md` §4.2 与相关单测（现存单测无 `Enter` 断言，需新增）；`⌘/Ctrl+B` 归还侧栏会改变 TaskView 既有行为，需同步 `TaskView.tsx:325` 的 meta 文案与 `docs/qa/` 断言；回收站入口若新增侧栏项，需按 D5 评估是否增加一列导航噪音（建议放进「工具」分组或设置页头部链接，不新开一级）。
