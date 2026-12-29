# 拾光 · 前端体验架构方案（从「每天要做什么」重构）

- 作者：liferecords <yjmm10@yeah.net>
- 范围：体验方案文档，不改业务代码、不新增依赖。
- 方法：按 `design-taste-frontend` 的 Dashboard 方向执行——**命令与结果并置、答案配证据、分组标签可读尺寸、减少空槽、键盘与触屏原生、reduced motion 直给结果**，先批评最大问题。

---

## 0. 最大瓶颈：首页把「工具入口」当成了「产品首页」

**不是输入框不好看，而是首屏没有「今天」。** 打开拾光，`src/App.tsx:5005-5011` 的首页只渲染一个 `ScopeComposer`，外层 `main` 是 `items-center justify-center overflow-hidden`（`src/App.tsx:4992-4999`）；输入框闲置时由 `IdleDioramaOverlay` 的水面、小船、萤火虫与轮播邀请语占满（`src/features/CaptureComposer.tsx:970`、`src/components/IdleDioramaOverlay.tsx:16-20,26-60`）。用户每天打开应用，看不到「今天要处理的 / 刚刚替你处理好的 / 随时能问」，只看到一个空的、需要自己想该说什么的框。

第二个副作用是**结果用完即焚**：后端已经具备到点提醒、每日结算、AI 多对象写入与 30s 整批撤销，但全部只落到右下角 `fixed right-6 bottom-6 w-[360px]` 的 Toast 浮层（`src/components/shared/Toast.tsx:274-279`），分组标签 11px、倒计时 10px（`Toast.tsx:136,229`），最多 4 条 / 每组 4 行（`src/components/shared/toastState.ts:7,96`），30s 后自动消失且溢出即静默接受撤销批次（`src/App.tsx:798-803`）。更关键的是，ADR-011 的「依据」区块只挂在对象详情的 `scopeAnswer` 卡上（`src/App.tsx:4444-4445`），而 `setScopeAnswer` 仅在 `targetObjectId` 存在时调用（`src/App.tsx:2296,3047`）——**在首页问「这周要付哪些钱」，答案连 citations 都不会显示**。

一句话判断：**拾光已经会「替用户推进时间」，却还没有把「推进的结果」做成首页；用户感知不到系统在替他做事，于是每天都要从零开始输入。** 其余都是这个主问题的子树。

---

## 0a. 定位修正（owner 2026-12-29）：呈现是第二主线

定位从「输入漏斗 + 判断链」修正为**两层并列**：输入 → AI 自动化（少操作）+ **AI 处理结果的呈现**（让 AI 的理解被看见、可读、可校正）。呈现本身就是 AI 处理效果的体现，也是给用户更好体验感的地方。任何 UI 方案都必须同时回答「AI 处理的结果怎么呈现得让用户信任且好用」。

### UI 参考风格取舍（owner 2026-12-29 采纳，须结合现有规范）

以下参考按「取骨架、不搬皮肤」原则落地，全部不得违反 `object-ui-contract.md` §4.4 布局铁律、`visual-identity.md` 光格 token、`typography.md`、`mainstream-alignment.md` 总纲：

| 来源 | 采纳什么 | 因规范排除什么 |
| --- | --- | --- |
| Linear | 行 + 1px 分隔、页头固定、命令面板/键盘优先 | 无 |
| Things 3 | 单色、留白、详情字段折叠 | 无 |
| Raycast / Granola | 常驻捕获入口（一句话建对象） | 无 |
| Fantastical / Amie | 日历与待办同屏的干净排版 | 无 |
| Heptabase | 图谱视图克制用法（小簇、少连线） | 不做 Obsidian 式满屏力导向 |
| Notion | — | 白底大圆角卡片墙，与光格「行 + 分隔」冲突 |
| Tana | — | 超密双栏，违反 type scale 行宽与留白 |
| SaaS 渐变柔光 | — | 零阴影零渐变光晕禁则 |

配色与形状沿用自家「光格」identity：冷矿青灰 `#EDF0EC`、拾光金 `#C07A24`、刻度青 `#2F5D6E`、暗色夜光靛 `#16202B`、圆角 2/6/12，零阴影零渐变光晕——不因参考产品改动 token。

---

## 1. 首页 / 首屏三秒法则

三秒内必须回答三件事，且都不要求用户先输入：
1. **今天要处理的**：来自确定性时间数据（`due_at` / `reminder_at` / `status`），限额 3 行，每行「类型 + 时间 + 对象 + 一个主动作」（完成 / 标记已付 / 查看）。数据源已存在：`loadDueReminders`（`src/utils/dueReminders.ts:62`，只读、不 ack——首页不得吞掉到点提醒）与 core 纯函数 `collectDueReminders`（`packages/core/src/due-reminders.ts:167`）、`buildDueReminderToast`（`:118`）、`todoUtils.buildTodoGroups`（`src/features/todo/todoUtils.ts:136`）、`BillView` 待扣横幅（`src/features/bill/BillView.tsx:134-141`）。
2. **刚刚替你处理好的**：来自 `dailySweepSummary`（`src/App.tsx:538,1190-1255`、`src/utils/dailySweep.ts:86-113`）与最近 `aiDebugLogs` / `activityLogs`，1–2 行「归档 2 个结束日程 · 1 条提醒已响 · 3 个待办逾期」，附「查看依据 / 30s 内拒绝」。没有结果时**不画空槽**，直接隐去此块。
3. **你随时能问**：`ScopeComposer` 留在同一 `max-w-2xl` 单列内，上方给 3 个可执行/可提问的 chip（如「记一笔账单」「明天提醒我」「这周花了多少？」），复用 `getComposerSuggestions`（`src/utils/composerSuggestions.ts`，`ScopeComposer.tsx:127`）。

信息密度与尺寸：分组标题 13px medium（对齐 `DESIGN_TYPE_SCALE.sectionTitle`，`src/design/designTokens.ts:18`），行内主文 13px、元数据 12px，不再把关键分组压成 11px。首页保持 `overflow-hidden` 一屏不滚动，各块行数封顶；`IdleDioramaOverlay` 降为输入聚焦前的安静背景，不再占据全部注意力。

---

## 2. 输入 → 结果闭环：无感串联，中间态收敛

现有链路已完整，无需改后端：`ScopeComposer`（home/type/object/search 四作用域，`src/components/shared/ScopeComposer.tsx:96-159`）→ `handleScopeSubmit` 建 `UndoBatch`（`src/App.tsx:3164-3180`）→ 确定性 `runScopeActionHandlers` / `parseLocalObjectCommand`（`:3328-3395`）→ 原件 `putRawEntry`（`:3400-3420`）→ `detectAgentIntent` 走 8 工具 Agent 或单轮 triage（`:3471-3525`）→ `resolveClientAnswer` 白名单（`src/utils/answerDisplay.ts:25-60`）→ `notifyBatchOutcome` 按 `新增/更新/删除/到点提醒` 分组（`src/App.tsx:3216-3298`、`src/components/shared/toastState.ts:23-96`）→ 每行「查看」、整批「拒绝」与 30s 撤销（`src/utils/undoBatch.ts:24`、`src/App.tsx:1099-1177`）。

**应消失 / 后移的中间态：**
- 全屏合并确认模态 `CaptureRoutePrompt`（`src/App.tsx:2276-2285`、`src/features/CaptureRoutePrompt.tsx:29-36`）→ 改为结果行就地「合并到 X / 仍要新建」，**保留两段式确认语义与 C5 红线**，但不阻塞当前视图。
- 「已完成 AI 处理：…」与「已保存原件。」两套措辞（`src/App.tsx:3418`、`formatTriageOutputsNotice`）→ 统一为一条分组结果条，并置「命令回显 → 实际改动」（例：`把车辆保养改到明天 → 更新 待办「车辆保养」due_at=明天 09:00`），对应字段及前后值在「查看」时可见。
- 提交期的水波唤醒 / `正在整理…`（`src/features/CaptureComposer.tsx:1372`、`src/index.css:1087-1163`）→ 立即退场为静态文字，`prefers-reduced-motion` 直给结果（`src/index.css:272-273,1785-1815`）。
- 4 条 Toast 溢出静默接受撤销批次（`src/components/shared/toastState.ts:7` + `src/App.tsx:798-803`）→ 结果条按批次内嵌在内容区，撤销窗口内不被新通知挤掉。

**保留的既有决策**：提交后不自动跳转对象（`src/App.tsx:1094-1097` 注释「the ONLY automatic-result navigation, user-initiated」）、「查看」只关对应行（`src/App.tsx:1102-1113`）、「拒绝」自动写 `verdict:'wrong'` 反馈并恢复输入草稿（`:1117-1170`）。

---

## 3. 答案配证据：把「依据」做成产品记忆点

ADR-011 已打通 `{ text, citations? }` → `sanitizeAnswer` → 客户端白名单（候选 ∪ 当前对象 ∪ 本轮输出，`src/utils/answerDisplay.ts:27-60`、`docs/adr/011-qa-citations.md` §3）。方案把它从“对象详情附属卡”升格为**一级回答产物**：

1. **放开展示位置**：`setScopeAnswer` 不再由 `targetObjectId` 门控（`src/App.tsx:2296,3047,2684,3053`），home / type / search 的输入若返回 `answer.text`，展示同一张回答卡，保持「只读回答 · 未写对象」标记（`:2675` 已如此记日志）。
2. **依据可读可点**：沿用「依据」区块（`src/App.tsx:4467-4506`），把字段 chips 升级为「字段名 + 值」证据行（如 `due_at: 12-28 / amount: ¥20`），整行点击 `openObjectById` 并高亮命中字段；标注「依据 N 条，已过滤 M 条越界引用」（`answerDisplay.ts:41-59`），无依据时直说「无对象依据」，绝不伪造来源。
3. **与「整理/汇总不写对象」衔接**：只读回答（prompt 只读红线，`docs/adr/011-qa-citations.md` §4）与写操作分离呈现——回答卡在上、分组结果条在下；用户想留存时点「保存为笔记」显式发起写入，系统不擅自建对象。这样「问」与「记」的边界在三秒内可被用户验证。

---

## 4. 时间推进的日常呈现：不打扰，但让人安心

现有能力已齐且克制：到点提醒仅在启动与 `visibilitychange` 触发、30s 冷却、服务端权威 + ack 幂等、**零字段写**（`src/App.tsx:1297-1339`、`src/utils/dueReminders.ts:33,186`、`docs/adr/015-reminder-runtime.md` §1.5-1.7）；每日结算一天最多一次、整批 `UndoBatch` + 30s「拒绝」（`src/App.tsx:1190-1282`、`src/utils/dailySweep.ts:86-113`）；账单待扣与联系人生日应用内横幅（`src/features/bill/BillView.tsx:134`、`src/features/contact/ContactView.tsx:205`）。

呈现原则：**只在首页「今天要处理的 / 刚刚替你处理好的」汇总已发生的事实，不做进度、不做监督、不做倒计时动画**。提醒与结算合并为一条「今日推进」结果行，每行仍保留「查看」与整批「拒绝」；设置页继续提供开关与「上次扫描：时间 · 摘要」（`docs/object-ui-contract.md` §4.6、`src/features/settings/DailySweepPanel.tsx:41-46`），让用户随时能确认系统没有乱改东西。不新增定时器、不弹系统通知。

---

## 5. 信息架构与对象视图

保留 9 内置对象 + 自定义配方（`src/utils/objectMenu.ts:14-31`）、侧边栏「对象」二级菜单与统一「页头固定 + 内容区 `flex-1 min-h-0 overflow-y-auto` + composer `shrink-0`」外壳（`docs/object-ui-contract.md` §4.4、`src/App.tsx:4517-4530,4884-4900`）。详情页延续「返回栏 + 标题固定、仅正文滚动」（`src/App.tsx:4522-4556`）。

| 对象 | 唯一主维度 | 次级信息（≤2 类） | 合并 / 简化 |
| --- | --- | --- | --- |
| 待办 todo | 时间分组（逾期/今天/明天/未来） | 状态、子任务 | 默认只留列表；看板/日历降为次要视图，减少空列 |
| 笔记 note | 正文与阅读态 | 目录、标签 | 保留既有优化，不动 |
| 视觉 media | 缩略图时间线 | OCR / caption、`media_kind` | 瀑布流与网格信息密度重叠，收敛为「网格 / 时间线」 |
| 灵感 idea | `content` + `trigger_context` | 成熟度 `status` | 紧凑/列数开关并入 `ViewSwitcher` |
| 任务 task | `status` + `permission_scope` | 产物 / 执行日志 | 默认列表；**不做执行过程可视化** |
| 剪藏 clip | `source_url` + 高亮摘录 | 已存档/仅链接、回看 | 列表/卡片二选一，保留按站点分组 |
| 账单 bill | 下次扣款日排序 | 页头三行统计、待扣横幅 | 日历已砍，勿复活（`docs/adr/005-object-recipes.md:109`） |
| 日程 event | 时间轴 | 参与者、提醒 | 列表/日历按周月切换 |
| 联系人 contact | 分类卡片 | 近期生日条、倒计时 | 与首页「今天」共用同一推导，不重复实现 |

**视图合并**：`objects` 页定位为 Schema 全字段与调试入口，不再承担日常主任务；`search` 的「检索 / 新建」composer 与首页「随时能问」语义对齐（保留 `src/components/shared/ScopeComposer.tsx:167-176` 契约），避免两套问法；空状态统一走 `EmptyState`，不为每个类型重复造空卡片。

---

## 6. Top5 杠杆点（按「用户感知收益 / 实施成本」排序）

| # | 杠杆点 | 感知收益 | 实施成本 | 主要落点 |
| --- | --- | --- | --- | --- |
| 1 | **首页三秒面板**（今天 / 刚刚 / 随时问） | 极高：打开即知今天要干嘛、系统做了什么 | 低-中：组合已有数据 | `src/App.tsx:5005-5011`、复用 `loadDueReminders`（`src/utils/dueReminders.ts:62`）/ `buildDailySweepSummary`（`src/utils/dailySweep.ts:86`） |
| 2 | **「依据」升格为一级只读回答卡** | 极高：差异化记忆点，答案可验证 | 低：解绑 `targetObjectId` 门控 | `src/App.tsx:2296,3047,4444-4506` |
| 3 | **结果条常驻化 + 分组标签可读尺寸** | 高：命令与结果并置、撤销不被挤掉 | 中：结果呈现层，不动 `undoBatch` | `src/components/shared/Toast.tsx:136,274-279` |
| 4 | **「今日推进」安心条统一入口** | 中-高：不打扰且可确认时间已推进 | 低：复用现有提醒/结算结果 | `src/App.tsx:1190-1339`、`BillView.tsx:134` |
| 5 | **输入中间态收敛 + 键盘/触屏原生** | 中：少一次模态打断、少一次等待 | 中：涉及 `pendingRoute` 与 composer | `src/App.tsx:2276`、`CaptureRoutePrompt.tsx` |

### 6.1 首页线框（一屏不滚动，`max-w-2xl`）

```
┌ 侧栏(悬停就地变宽) ┬ 顶栏：记录 · 周三 12/26 · 主题 ────────────────┐
│ 记录              │ 今天要处理的 (3)                              │
│ 对象              │  ● 18:00 聚餐提醒          日程  [查看]       │
│  待办 3           │  ☐ 交周报 · 逾期 1 天       待办  [完成]       │
│  账单 2           │  ☐ OpenAI 续费 12/28       账单  [标记已付]   │
│  ...              │ 刚刚替你处理好的 · 今日结算  [依据] [30s 拒绝] │
│ 检索 / 历史 / 设置│  · 已归档 2 个日程 · 1 条提醒已响 · 3 项逾期   │
│                   │ 你随时能问                                   │
│                   │  记一笔账单 / 明天提醒我 / 这周花了多少？    │
│                   │ ┌ 全部 ▾  说一句，或拖入图片/语音/文档     ↑ ┐ │
│                   │ └──────────────────────────────────────────┘ │
└───────────────────┴──────────────────────────────────────────────┘
```

### 6.2 输入结果线框（命令与结果并置，13px 分组标签）

```
输入：把车辆保养改到明天 18:00，并设置提醒        [Enter 提交]
────────────────────────────────────────────────────────────────
结果 · 30s 内可整批拒绝
 更新 1
  待办  车辆保养 · due_at→明天 18:00 / reminder_at→明天 18:00  [查看] [拒绝]
 新增 1
  日程  车辆保养提醒 · 明日 18:00                            [查看] [拒绝]
 [反馈 👍 👎 🤔]                                      28s 后自动接受
```

### 6.3 问答证据线框（只读回答，答案与依据同位）

```
输入：这周要付哪些钱？                                [Enter 提交]
────────────────────────────────────────────────────────────────
AI 回答 · 只读回答（未写对象）
 这周待付 2 笔共 ¥148：OpenAI 会员续费 12/28 ¥20、房租 12/31 ¥128。
 依据 2（白名单已过滤）
  ▸ 账单  OpenAI 会员续费   due_at: 12-28 · amount: ¥20 · status: 未付
  ▸ 账单  房租              due_at: 12-31 · amount: ¥128 · status: 未付
  点击任一依据 → 打开对象并高亮上述字段
 [保存为笔记] [继续追问] [👍 👎 🤔]
```

---

## 7. 风险与不做什么

**Owner 已否决（不得复活）**：任务执行过程可视化 / 监督界面（`docs/audit/roadmap-commercial.md:71`）；系统通知与后台常驻定时器（`docs/adr/012-daily-sweep.md:108-114`、`docs/adr/015-reminder-runtime.md:119-135`）；自动画像与自动启用偏好（`docs/adr/014-preference-learning.md:31`）；自动把逾期账单置已付、自动完成逾期待办（`src/features/settings/DailySweepPanel.tsx:46`）；AI 跨对象 merge / delete / convert（`docs/adr/006-assistant-multi-object.md:26`）。

**不可破坏的契约**：侧边栏悬停就地变宽、不挤主列（`src/components/ProgressiveSidebar.tsx:246-265`）；composer 为 `shrink-0` flex 成员、内容区唯一滚动、不得回退 `.sg-main-grid` / `--sg-composer-space`（`docs/object-ui-contract.md` §4.4）；`@` mention 镜像层字符进深铁律（§4.5）；三仓储 + `server/repo/routes.ts` + `docs/api-contract.md` §5 同步；零新依赖、`pnpm check` 全绿。

**需 owner 裁决的风险**：首页加入三块后，`ScopeComposer` 会较当前「绝对垂直居中」（`src/App.tsx:4994`）下移，仍在一屏内且不滚动，但涉及 §4.4 半句措辞，落地前需确认；home 全局提问的候选对象注入少于对象详情，`citations` 可能为空，须诚实显示「无对象依据」而非放宽白名单（`src/utils/answerDisplay.ts:27-36`）；「今天」常驻摘要只展示已接受结果，撤销入口仍归结果条，二者时间窗语义需统一。
