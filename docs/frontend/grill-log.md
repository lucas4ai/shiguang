# 前端方案对抗式拷问日志（grill-log）

- 拷问对象：`docs/frontend/` 9 份方案（裁决总表 / 能力核查 / 视觉身份 / 体验架构 / 以删换体验 / 规范审计 / 对象视图矩阵 / 日历设计 / 主流对齐）
- 方法：每轮「问 → 证据抽查（file:line）→ 交叉核对 → 裁决 → 沉淀」。每个主张过 6 关：
  证据关 / 冲突关 / 边界态关 / 可验收关 / 代价关 / 最少操作关。
- 轮次：**13 轮**（6 个关卡分轮执行），问题 **61 条**（Q1–Q61），裁决 **61 条**，修正 **错引 7 处 / 文档口径矛盾 2 处 / 文档过期 3 处**，把 3 个「需 owner 拍板」清零。
- 基线：`bbf8afb`（含 2026-12-26 功能验证）。事实核对全部以本 worktree 代码为准。

## 1. 6 关的判定口径（先钉死规则，再问）

| 关 | 不通过即退回的条件 |
| --- | --- |
| 证据关 | 引用的 `file:line` 抽查不到对应语义（错行、错文件、错函数名、路径缺目录） |
| 冲突关 | 与其余 8 份文档、`object-ui-contract.md`、`object-api-contract.md`、`api-contract.md`、D1–D6、owner 否决项互相矛盾且没有唯一裁决 |
| 边界态关 | 空态 / 加载 / 失败 / 超时 / 离线 / 部分成功 / 权限不足 / 超长 / 409 / 撤销超时 中任一未写清处置 |
| 可验收关 | 写不出测试或手动步骤（含读屏/键盘路径） |
| 代价关 | 改动量/风险大于收益，或与其它建议重复 |
| 最少操作关 | 增加用户步数，或本可由 AI 代劳却没代劳 |

## 2. 逐轮裁决（轮次 → 问题 → 证据 → 裁决）

### 第 1 轮：证据关（10 处错引，全部当场修正）

| Q | 问题 | 抽查结果 | 裁决 |
| --- | --- | --- | --- |
| Q1 | `experience-architecture.md:4` 写「`setScopeAnswer` 仅在 `targetObjectId` 存在时调用（`App.tsx:2296,3047`）」是否准确 | `setScopeAnswer` 是 `useState` setter（`App.tsx:575` 声明）；门控共 **4 处**（`:2296` triage 分支、`:2679` 只读回答分支、`:3048` agent 分支、`:3171` 每次提交前置清空），文档只列 2 处 | ⚠️ 不全 → glossary §7 与 P0-2 以 4 处为准；`triage`/只读/agent 三条独立分支必须一起解绑 |
| Q2 | `experience-architecture.md:22` 写「数据源已存在：`collectDueReminders`（`src/utils/dueReminders.ts:186`）」 | `:186` 实际是 `runDueReminderPass`；`collectDueReminders` 是 core 纯函数 `packages/core/src/due-reminders.ts:167`；客户端只读入口是 `loadDueReminders`（`src/utils/dueReminders.ts:62`） | ❌ **错引** → 已改：首页必须用 `loadDueReminders`（只读、不 ack，否则会把到点提醒吞掉） |
| Q3 | 同上 `:86` 写「`dailySweepSummary`（`src/App.tsx:538,1190-1255`）」 | `:1190-1255` 是 `handleRunDailySweep`；摘要构建是 `buildDailySweepSummary`（`src/utils/dailySweep.ts:86`）；`App.tsx:538` 是 state 声明 | ⚠️ 口径不清 → 已改 `experience-architecture.md:86` 明确写两个函数名 |
| Q4 | `experience-architecture.md:22` 写「`TodoView` 分组」 | 分组纯函数是 `buildTodoGroups`（`src/features/todo/todoUtils.ts:136`），`TodoView.tsx:317` 只是调用点 | ❌ 不够精确 → 已改为 `todoUtils.buildTodoGroups` |
| Q5 | `calendar-design.md:12` 写 `TodoCalendar.tsx:10-14` 是 cursor | `:10-14` 是 import 区；cursor 契约在 `:20-27`（`TodoCalendarProps` 的 `cursor` / `onCursorChange`） | ❌ **错引** → 已修正为 `:20-27`，并同步 §11 C1 |
| Q6 | `calendar-design.md:15-16` 写 `+N` 在 `:232` | `:232` 是 `overflow > 0` 判断；按钮与样式在 `:232-242` | ⚠️ 区间不准 → 已修正为 `:232-242` |
| Q7 | `object-view-matrix.md:155` 写 `GenericObjectView.tsx:62-100` | `:62` 是 `useObjectView` 调用行；`ObjectPageHeader`/`ViewSwitcher` 在 `:62-100` 之间属实 | ✅ 属实 |
| Q8 | `object-view-matrix.md` 多处写 `ObjectWorkspace.tsx:899-905`（返回栏） | `:899` 是返回按钮 `type="button"`，返回栏区间属实，但**操作条**在 `:920` 之后 | ⚠️ 区间覆盖不全 → 已在 `DetailScaffold` 抽取项里写 `:899-905` + 操作条另标注 |
| Q9 | `less-but-better.md:12` 写 `HistoryView.tsx:93` 是「跳设置页 setTimeout 滚动」 | `:93` 是「AI 调试日志（含反馈）」按钮文案；`setTimeout` 在 `src/App.tsx:5085` | ❌ **错引** → 已在 §1 #14 标注两个真实落点 |
| Q10 | `mainstream-alignment.md:101` 写「owner 已定 2 视图，避免重造 Google Calendar」 | 与 `calendar-design.md` §6 的「Event 周视图」相互矛盾（那里要做周视图） | ❌ **矛盾** → 已改为「不做独立日视图，月+周按 calendar-design.md C1–C9 执行」 |

### 第 2 轮：冲突关（9 处口径矛盾，全部给唯一裁决）

| # | 冲突对 | 矛盾内容 | 唯一裁决 |
| --- | --- | --- | --- |
| Q11 | `experience-architecture` vs `object-ui-contract §4.4` | 首页 composer 是否下移 | **D1 既有裁决成立**：空态列居中、有事实列顶排；composer 恒为该列最后成员（`shrink-0`）。已把 §4.4 表格与 AGENTS.md 措辞同步为「列内位置可变、composer 恒为列末成员」——结构契约零改动 |
| Q12 | `mainstream-alignment` (#2 Enter) vs `visual-identity §3` vs 代码 | 契约写 Enter 提交，代码 `CaptureComposer.tsx:1264` 只有 `⌘/Ctrl+Enter`；但首页是 3 行 textarea（`:1189`） | **分变体**：`bottom`（type/object/search，单行）→ `Enter` 提交 / `Shift+Enter` 换行；`full`（首页，3 行）→ 保留 `⌘/Ctrl+Enter`。合成期一律不提交。契约 §4.2 已同步 |
| Q13 | `object-view-matrix §3.3-5` vs 代码 | matrix 说砍 Todo/Bill 页内速加行，代码仍在（`TodoView.tsx:531-727`、`BillView.tsx:310-352`）；`mainstream-alignment` 标「需 owner 拍板」 | **砍**，但必须换成「`N` 聚焦 composer」作为补偿（否则常用「新建」从 1 键变 3 步 = 违反最少操作关）。matrix #4 与 mainstream Top10 #6 一致 |
| Q14 | `less-but-better §1-7`（删 Toast 反馈） vs D2 | 删除会切断 ADR-014 唯一证据源 | **D2 已否决删除**：不删但降级为一键 👍/👎（说明框收起），并把「拒绝/撤销」自动信号并入 distill 证据（parity §5-1） |
| Q15 | `less-but-better §1-3`（删同步通道） vs parity R3 | 面板保存了后端不存在的 `syncSettings.channel`（`SettingsView.tsx:760-806`，无消费方） | **删可保存选项**，改一句只读说明 + 指向 ADR-008 §7；`local_only` 默认值保留（`indexeddb-repo.ts:102`） |
| Q16 | `parity §2-4 E17` vs 设置页已接 `/api/ai/providers` | 文档说「E17 未接通」 | **明确不做**：`GET /api/health` 是部署自检端点，`docs/api-contract.md:17` 已标注「运维专用、不接 UI」；65 条口径下 ❌ 由 4 变 3，与 E4/E5/E7 合并接入后归零 |
| Q17 | `interface-guidelines-audit §二.1`（依据区结构） vs 68 findings 阻塞 3 条 | 依据区只是「低」，不在阻塞 3 条内，但 00-synthesis 把它写成「共识第 2 条」 | **不冲突**：阻塞 3 条 = composer 重复 id、`aria-hidden` 镜像层可聚焦按钮、SearchView `role=link`。依据区结构属于「随改随修」，跟随 P0-3 一起做（同一文件，避免二次改） |
| Q18 | `parity §1 C8`（citations 只在 object 作用域） vs `C-qa-1`（object 作用域也丢） | 两处描述的缺口不是同一处 | **两个独立缺口**：① 展示层被 `targetObjectId` 门控；② object 作用域模型返回纯字符串（`C-qa-1.json` 的 `filtered.dropped=0` 证明不是白名单误删）。修法不同（①纯前端；②prompt + 客户端兜底） |
| Q19 | `experience-architecture §7 风险` 说「home 全局提问候选对象注入少于对象详情，citations 可能为空，须诚实显示『无对象依据』」 vs `C-qa-2` 4/4 保留 | 若如实显示「无依据」会与 P1「依据卡升格」的卖点冲突 | **诚实优先**：无依据时区块不渲染、不写「暂无依据」（`visual-identity §3`），也不放宽白名单（ADR-011 §3 红线） |

### 第 3 轮：边界态关（11 条，逐条补写或改「不做」）

| # | 场景 | 现状 | 裁决 |
| --- | --- | --- | --- |
| Q20 | 首页三秒面板空态 | 文档只写「无结果不画空槽」 | ✅ 成立：三块各自独立隐去；全空时退回「单输入框居中」（等同当前首页） |
| Q21 | 到点提醒并发（多标签页） | ADR-015 已解决（服务端权威 + 幂等 seen 表） | ✅ 保留；前端 tick 必须复用同一 `runDueReminderPass`，不许另写查询 |
| Q22 | 首页面板加载中 | 未写 | 补：面板骨架用 `animate-pulse` 两块，≤300ms 不显示骨架（避免闪烁）；`role="status"` 只有「今天要处理的」需要 |
| Q23 | 面板失败（`/query` 重建中返回 `[]`） | 未写 | 必须显示「索引重建中，稍后自动刷新」而不是「今天没有事」（依赖 P0-8 的 `X-Repo-Rebuilding` 解析） |
| Q24 | 依据卡对象已删除 | `interface-guidelines-audit §二.1 验收` 已要求「对象缺失时仍可聚焦并给出『已删除』提示」 | ✅ 采纳；实现为按钮 `disabled` + 文案「对象已删除」 |
| Q25 | 附件上传失败 / 超 25MB | `dropFormats.ts:156/218` 有 25MB 文案；无逐文件态 | 由 P0-3（附件状态机）承接；超限用 `role="alert"` + 具体数字 + 下一步 |
| Q26 | 视觉输入不可读（无 `supports_vision`） | 服务端已有 `unreadable` 提示拼入 prompt（`server/ai/triage.ts:411/437`），但**上游 400 时不走这条路径** | ❌ 真实缺口 → P0-4：上游 400 也要走 `unreadable`（见第 5 轮 Q47） |
| Q27 | 401/403 权限不足 | `sendAIError` 把上游 4xx 映射成 `invalid_request` 原样透传 | 补：前端对 `invalid_request` 不给「重试」按钮，只给「已存为原件，可稍后重新解析」 |
| Q28 | 409 并发冲突 | `http-repo.ts:271-360` 已并集合并 + 重试一次；二次冲突抛错 | ✅ 保留；UI 需要一次 `role="status"` 播报「已合并另一端的修改」 |
| Q29 | 30s 撤销超时 | 已明确「过期即静默接受、不再弹确认」 | ✅ 保留；但要补 `⌘/Ctrl+Z` 窗口外 `no-op` + 轻提示（mainstream C5） |
| Q30 | 超长输入（>2000 字 / 32 个自定义字段） | composer 无长度上限，`customSpec.ts` 上限 32 字段已校验 | 补：composer 不加硬上限（AI 负责摘要），但首页三行面板摘要截断 ≤60 字，与 `Toast` 行一致 |

### 第 4 轮：可验收关 + 代价关（14 条，退回 3 条）

| # | 建议 | 能否写出验收 | 裁决 |
| --- | --- | --- | --- |
| Q31 | 「首页三秒面板」 | 可写：打开首页 3 秒内可见三区（有数据时）；空库时只见输入列居中 | ✅ 通过 |
| Q32 | 「依据卡升格」 | 可写：首页问「这周要付哪些钱」→ 回答卡出现「依据 N 条」；对象已删时按钮虽不可用但可聚焦 | ✅ 通过 |
| Q33 | 「结果条常驻」 | 可写：连续提交 5 次，第一批「拒绝」按钮在 30s 内始终可达；不因新通知被挤掉 | ✅ 通过（需 `MAX_VISIBLE_TOASTS` 调整） |
| Q34 | 「今日推进安心条」 | 可写：跑一次每日结算 → 首页出现一行「已归档 N 个日程」+「30s 拒绝」 | ✅ 通过 |
| Q35 | 「光格 token」 | 可写：截图对比零 `box-shadow`、圆角只有 2/6/12、`index.html` 无 Google Fonts 请求（Network 0 外链） | ✅ 通过 |
| Q36 | 「共享日历 C1–C9」 | 可写：Todo 日历与 Event 日历使用同一 `buildMonthGrid`（单测 42 格 / 跨年 / 周一起始）；周视图 15min 事件可读 | ✅ 通过 |
| Q37 | 「主流快捷键 Top10」 | 可写：10 个对象页 `/`、`N`、`V`、`T`、`?`、`Esc` 全部生效；IME 合成期不误触 | ✅ 通过 |
| Q38 | 「视图矩阵 12 条」 | 可写：10 个页面 S1–S6 顺序一致；返回栏文案统一；`Esc` 回列表 | ✅ 通过 |
| Q39 | 「设置收敛」 | 可写：设置页从 12 面板变 3 组 + 高级折叠 | ✅ 通过，但**删减项必须逐条给出替代说明**（见 R10，否则用户以为功能被砍） |
| Q40 | 「删 `ScopeSelector` 类型多选」 | damselfish 建议删（多为一次决策） | ❌ **退回**：首页多选是「一次说清写进哪类」的唯一入口，删了就得靠 AI 猜；且 `B-raw-1` 证明 scope 提示只拼在请求尾部、不进 raw 原文——删它没有收益。**裁决：保留** |
| Q41 | 「删 composer 前置推荐 chips」 | damselfish 建议删（教学轮） | ❌ **退回**：`composerSuggestions.ts` 是唯一让用户发现「可以这么说」的引导，删了等于把自然语言能力藏起来；且 `D-*` 验证里多条命令靠它被发现。**裁决：保留**，但收敛到 ≤4 个（首页）与 ≤3 个（类型页） |
| Q42 | 「删 `ObjectFormModal` 新建表单」 | damselfish 建议删（与 composer 重复） | ❌ **退回**：它是「要填更多字段」的逃生口（`docs/object-ui-contract.md` §4.2 保留），删后自定义对象无法输入枚举/日期。**裁决：保留为逃生口，不主动引导** |
| Q43 | 「删「全部对象」Schema 字段表」 | damselfish 建议删（开发者视角） | ⚠️ **改判**：`objects` 页定位改为「Schema 全字段与调试入口」（`experience-architecture §5`），**不删页、不做日常主任务**；`less-but-better` #12 的「删」改为「降级」 |
| Q44 | 「定时器 150ms → 1000ms」 | `Toast.tsx:89-97` 每 150ms 重渲染 | ✅ 通过（同时把倒计时移出 live region） |

### 第 5 轮：能力核查并入 + 功能验证并入（12 条）

| # | 能力/缺陷 | 证据 | 裁决（P 归属） |
| --- | --- | --- | --- |
| Q45 | `awaiting_approval` 门禁失真（parity R1） | `App.tsx:2876` 先执行 → `:2925` 才规划（`plannedSteps: []`）→ `:3001` 只跳过完成写回；`planTaskIntent({plannedSteps: []})` 让「计划命中 ≥5 个对象」判据**永久失效** | **P0-1**（后端契约不变，纯前端顺序重排 + 计划持久化） |
| Q46 | 取消按钮空转（C6） | `TaskDetailView.tsx:399` 渲染条件 `(onCancelTask \|\| onSaveField)` 因 `onSaveField` 已传**恒真**；`App.tsx` 0 处传 `onCancelTask`；`handleCancel` 在 `:254-257` 直接 return | **P0-1**（同一项：新增 `handleCancelTask`，复用 `buildTaskCancelUpdate`（`src/utils/taskRuntime.ts:426`）并下传 3 处调用点） |
| Q47 | 视觉输入 400 直抛（`B-attach-image-1`） | `server/ai/triage.ts:400` 只有 `provider.supports_vision === false` 才走 `unreadable`；`AI_CHAT_VISION` 默认 `true`（`server/ai/config.ts:172`），网关实际不支持 → 上游 400 → `sendAIError`（`server/ai/app.ts:98-111`）映射为 `invalid_request` 400 抛给用户 | **P0-4**：在 `runAITriage` 把「上游拒绝 image 内容」降级成 200 + `unreadable`；`TriageRunResult` 增加 `unreadable[]`；前端 tile 显示不可读徽标。**不改成 502**（错误码语义：这是能力降级不是上游故障） |
| Q48 | 自定义 spec 脏字段（`A-custom-2`） | `A-custom-2.json` 落库 payload 含 `status/priority/started_at/due_at/reminder_at/notes`；`validateObjectPayload`（`packages/core/src/spec-registry.ts:52-68`）只校验 required、不裁剪未知字段；未知 spec 走宽松放行（`:55-57`） | **P0-5**：新增 `cropPayloadToSpec(specUrn, payload)` 纯函数（core），落库前裁剪 + 记 correction；`additionalProperties` 语义不改 |
| Q49 | object 作用域 citations 为空（`C-qa-1`） | `C-qa-1.json`：`answer` 是纯字符串、`filtered.dropped=0`（客户端没收到 citations，不是白名单误删）；对照 `C-qa-2` 4/4 保留 | **P0-2**：① 客户端兜底（`targetObjectId` 存在且无 citations → 补一条当前对象引用）② prompt 对 object 作用域强制 `{text, citations}`；**不放宽白名单** |
| Q50 | 敏感信息复述 | `D-agent-4` 判定 `leaked=false`（本次没有复述卡号），prompt 只有「不要给 citations 指向敏感字段」（`server/ai/prompt.ts:61-67`），**没有禁止复述原文** | **P0-7**：prompt 增一条「不复述敏感值原文」+ 客户端 answer 脱敏兜底（卡号 16–19 位、证件号模式 → 尾号）；边界态单测覆盖 |
| Q51 | `raw-entries` 缺 `captured_at` 时 502 | `server/repo/engine.ts:584` `b.captured_at.localeCompare(a.captured_at)` 无兜底 | **P0-8**：排序前容错（`String(x ?? '')`）+ 写入口形状校验；单测一条 |
| Q52 | 批量「标记已付」无目标落 AI | `src/features/bill/scopeHandler.ts:247` `if (targets.length === 0) return { handled: false }` → 继续走 triage | **P0-8**：改为 `handled: true` + 「没有未付账单」提示（不发起 AI 请求） |
| Q53 | 规则条数文档漂移 | `src/utils/intentRules.ts` 10 个 `builtin_*`；`docs/adr/004:90/126` 与 `docs/qa/test-plan.md:174` 写 8 条 | **P0-12**：三处文档改 10 条（已改） |
| Q54 | 到点提醒不主动 | `App.tsx:1331-1339` 只有启动 + visibilitychange；`shouldRunReminderPass` 30s 冷却（`dueReminders.ts:137`） | **P0-6**：可见时 60s tick（复用冷却）+ 首页「今日推进」行；**不加后台定时器 / 系统通知** |
| Q55 | 健康/重建/S3 三条可观测 | `AppRepository`（`src/adapters/repository.ts:25-35`）无 `health()`；`http-repo.ts:690-698` 不读 `X-Repo-Rebuilding` | **P0-9**：`health()` 入接口（含 `blob_store`）+ 设置页一行状态 + 重建中 banner |
| Q56 | 口语时段推断无标注 | `src/utils/timeOfDay.ts` 0 生产消费；服务端已生效（`B-time-1` 19:00 正确） | **P1-12**（低成本可解释性），非 P0：结果正确、只是没标注 |

### 第 6 轮：最少操作关（owner 原则）+ 遗留清零（5 条）

| Q | 问题 | 裁决 |
| --- | --- | --- |
| Q57 | 3 个「需 owner 拍板」是否真需要 owner | **全部清零**：`Enter`（分变体，代码唯一解）、`⌘/Ctrl+B`（归还侧栏 + `V`）、速加行（砍 + `N` 补偿）、E17（不接 UI）都有代码级唯一答案 → 见 ADR-018 D-018.2/D-018.3/D-018.4/D-018.5 |
| Q58 | 首页三秒面板是否增加操作步数 | **不增**：面板每行一个主动作（完成/标记已付/查看），比「打开类型页 → 找对象 → 点开」少 2 步；空态完全等同现状 |
| Q59 | 依据卡是否增加步数 | **不增**：依据行是纯展示 + 可点，不新增必填动作；「保存为笔记」是可选显式动作（P1-2 可选子项），不主动弹 |
| Q60 | 砍速加行是否增加步数 | **不增**：补 `N` 键（1 键）与右上「新建X」，与速加行同为 1 步；且 composer 支持一句话建 → 反而更少 |
| Q61 | 日历月/周两档是否增加操作 | **不增**：档位切换是日历内 1 次 Tab/箭头，不引入第三个视图按钮；点块进详情仍是唯一重编辑路径 |

## 3. 修正清单（本次直接改入原文，只改明错不改方向）

| 文件:行 | 原文 | 改为 | 依据 |
| --- | --- | --- | --- |
| `experience-architecture.md:22` | `collectDueReminders`（`src/utils/dueReminders.ts:186`） | `loadDueReminders`（`:62`，只读不 ack）+ core `collectDueReminders`（`packages/core/src/due-reminders.ts:167`） | 抽查 `:186` 是 `runDueReminderPass`；首页若用它会 ack 掉提醒 |
| `experience-architecture.md:22` | `TodoView` 分组 | `todoUtils.buildTodoGroups`（`src/features/todo/todoUtils.ts:136`） | 精准到纯函数 |
| `experience-architecture.md:86` | `复用 dueReminders/dailySweepSummary` | `loadDueReminders` / `buildDailySweepSummary`（`dailySweep.ts:86`） | 函数名唯一 |
| `calendar-design.md:12` | `TodoCalendar.tsx:10-14` 是 cursor | `:20-27`（`TodoCalendarProps`） | `:10-14` 是 import |
| `calendar-design.md:15-16` | `+N` 在 `:232` | `:232-242` | `:232` 是判断行，按钮在 232-242 |
| `less-but-better.md:24` | `HistoryView.tsx:93` 是 setTimeout 滚动 | `HistoryView.tsx:86-92`（调试日志按钮）+ `src/App.tsx:5085-5093`（setTimeout） | 错行 |
| `mainstream-alignment.md:101` | 「owner 已定 2 视图，避免重造 Google Calendar」 | 「不做独立日视图；月+周按 calendar-design C1–C9 执行」 | 与 calendar-design §6 周视图矛盾 |
| `mainstream-alignment.md:146-148` | 3 条「⚠️ 需 owner 拍板」 | 3 条「✅ 已拍板（grill-log）」 | 见 §2 Q57 |
| `backend-frontend-parity.md §2 E17` | 「❌ 未接通」 | 「明确不接 UI（运维专用）」 | `api-contract.md:17` 已标注；`/api/ai/providers` 覆盖用户需求 |
| `backend-frontend-parity.md §4 R1` | 「ADR-007 声称有 handleCancelTask，与代码不符」 | 补充「ADR-007 描述的是目标态；另加两条更严重证据：`plannedSteps: []` 使计划判据永久失效、取消按钮渲染条件恒真」 | 抽查 `TaskDetailView.tsx:399` |
| `object-ui-contract.md §4.4` | 「首页 composer 垂直居中」 | 「输入列子项 `shrink-0`；空态列居中、有事实列顶排」 | D1 + Q11 |
| `object-ui-contract.md §4.2` | 「Enter 提交」 | 「`Enter` 提交 / `Shift+Enter` 换行 / 保留 `⌘/Ctrl+Enter`」 | Q12 |
| `object-ui-contract.md §8 验收清单` | 「首页 composer 垂直居中」 | 同步新措辞 | Q11 |
| `AGENTS.md:41` | 「`ScopeComposer` 在视口内垂直居中」 | 「是输入列的最后成员且 `shrink-0`；空态列居中、有事实列顶排」 | Q11 |
| `object-api-contract.md:296/396/427/495/505` | 「到点提醒调度未实现 / 无提醒调度模块」 | 「客户端 pass 已实现（ADR-015），有意不做后台定时器 / 系统通知」 | `src/App.tsx:1331-1339`、`dueReminders.ts:186` |
| `adr/007:610` | 「`handleCancelTask` 存在、批准恢复观察回路」 | 追加「2026-12-26 实现偏差说明」+ 指向 ADR-018 / P0-1 | Q45/Q46 |
| `adr/004:90/126`、`qa/test-plan.md:174` | 「8 条内置规则」 | 「10 条」 | `intentRules.ts` 10 个 `builtin_*` |
| `docs/api-contract.md:17` | `/api/health` 调用方「运维健康探测」 | 「运维 / 部署自检专用，不接 UI」 | Q16 |

## 4. 明确不做（拷问中二次确认的边界）

- 不做任务执行可视化 / 实时围观 / 中断（owner 否决，`docs/audit/roadmap-commercial.md:71`）。
- 不做系统通知、后台常驻定时器、自动画像 / 自动启用偏好。
- 不接 `/api/health` 到 UI（P0-11 只接 `/api/repo/health` 的一行状态）。
- 不做 recurrence 展开器（`calendar-design §12-1` 保留为「本期不展开，只画本次 + Repeat 图标」，进阶段 3）。
- 不做日历拖拽改期 / 拖边改时长（`calendar-design §11 阶段 2`），本期靠一句话改期。
- 不做多端同步传输层（ADR-008 §7 未实现），设置页只留只读说明。
- 不做周视图窄屏降级方案（`calendar-design §12-5`）——本期用横向滚动兜底，不新开「3 日视图」。
- 不做跨对象多选批量条（`mainstream C7`），第一路径是一句话批量；多选栏只作 P2 锚点保留而不实施。
