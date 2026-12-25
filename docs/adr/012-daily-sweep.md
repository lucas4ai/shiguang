# ADR-012：每日结算（daily sweep）—— 一天推进一次时间派生状态

- 状态：Accepted（已实现）
- 代码依据：
  - `packages/core/src/daily-sweep.ts`（纯函数内核：五条规则 + 幂等守卫 + notice 文案）
  - `packages/core/src/daily-sweep.test.ts`（内核单测，47 例）
  - `src/utils/dailySweep.ts`（客户端执行器：`shouldRunSweep` / `runDailySweep` / 摘要与元数据）
  - `src/utils/dailySweep.test.ts`（执行器单测，20 例：meta / UndoBatch / ActivityLog / 并发）
  - `src/App.tsx`（启动触发：`daily_sweep_enabled` + `shouldRunSweep` + ref 防双跑；`handleRunDailySweep` / `handleToggleDailySweep`）
  - `src/features/SettingsView.tsx` + `src/features/settings/DailySweepPanel.tsx`（设置页开关 / 上次摘要 /「立即扫描」）
  - `packages/core/src/types.ts`（`ActivityLog.kind: 'search' | 'system'`）、`packages/core/src/activity-timeline.ts`（`TimelineKind` 增加 `'system'`）
- 关联：`docs/adr/004-ai-orchestration.md`（§6 30s 拒绝撤销 / `UndoBatch`）、`docs/adr/008-server-side-persistence.md`（meta 表与仓储）、`docs/adr/009-ai-debug-log.md`（同类「可关闭的旁路功能」写法）、`docs/object-ui-contract.md`（设置页整页滚动 + 面板样式约定）、`docs/schema-core.md`（统一状态字段与生命周期时间戳）
- 日期：2026-12-25

---

## 0. 问题

时间会让对象的状态悄悄「过期」，但没有任何东西推动它：

- 昨天的会议还是 `scheduled`，「今天要做什么」的列表被历史噪音挤满；
- 逾期三个月的待办还在顶栏飘着，逾期账单没人提；
- 联系人的生日提醒 `reminder_at` 是去年算的，今年已经过期；
- 剪藏保存了两个月仍是 `progress: 0`，从没被提醒看一眼。

如果把这件事交给「常驻定时器 + AI」，会有两个更糟的后果：**状态被随意改写**（没参加的会议被标 done、没付的账单被标已付），以及**随时随地的后台写入**（不可预期、难撤销、难审计）。

## 1. 决策

### 1.1 时间派生状态只由纯函数推进（`packages/core/src/daily-sweep.ts`）

`sweepDaily({ now, objects, options })` 是**唯一**入口：无 DOM、无仓储、无 `Date.now()` 默认值——`now` 由调用方传入，所以每条规则可单测、可重放。对象按 `object_id` 排序处理，同输入同输出（determinism 单测覆盖）。

返回值三种：`patches`（可以落地的字段推进）、`notices`（只提示、绝不写字段）、`skipped`（`<object_id>:<reason>`，`human_lock` / `touched_since_last_sweep` / `deleted`——用于解释「为什么这条没动」）。

### 1.2 规则表（保守优先：只写时间戳已经证明发生的事）

| # | 对象 | 触发条件 | 动作 | 原因码 |
| --- | --- | --- | --- | --- |
| a | event | `status='scheduled'` 且 `end_at`（缺省 `start_at + 2h`）+ `graceHours`(6) 已过 | 写 `payload.status='done'` + `payload.reviewed_at=now` | `event_ended` |
| b | todo | `status ∈ {open, in_progress}` 且 `due_at + todoOverdueGraceHours`(24) 已过 | **默认只提示**（`todo_overdue` notice，多个聚合为「N 个待办已逾期」）；仅 `autoCompleteOverdueTodos: true` 才写 `status='done'` + `completed_at` | `todo_overdue_autocomplete` |
| c | bill | 未付（缺省 `status` 视为未付）且 `due_at`（date-only）已过本地零点 | **只提示，永不写字段**；> `billLongOverdueDays`(30) 天时文案改为「是否标记已付？」 | —（notice `bill_due` / `bill_due_long`） |
| d | contact | `deriveContactReminderAt()` 算出的 `reminder_at` 与存量不同 | 写 `payload.reminder_at`（生日 / 纪念日按今天重算到下一次） | `contact_reminder_derived` |
| e | clip | `reviewed_at` 空 / 空白、`progress` 为 0 或非数字、`captured_at`（缺省信封 `created_at`）+ `clipStaleDays`(7) 已过 | **只提示**（`clip_unread`），一条聚合 | — |

边界一律写进单测：`end + grace` 恰好等于 `now` 算过期；`due_at + 24h` 恰好等于 `now` 算逾期；正好 30 天仍走短文案、31 天才问「是否标记已付」；`2026-02-30` / `2026-13-01` / `2026-12-20T09:00Z` 这类不是 date-only 的 `due_at` 直接忽略（不猜）。

### 1.3 为什么账单永不自动置已付

「付没付」不是时间函数——它是**一个只有人知道的事实**。自动 `paid` 会把真实欠款藏起来（最坏情况：错过还款、产生滞纳金），而漏报的代价（一条多余提醒）小得多。所以 bill 规则只有 notice：过了到期日就提一次，长期逾期才多问一句「是否标记已付？」，把判断权还给用户。

同理，**逾期待办默认不自动完成**：错过截止时间 ≠ 任务做完了。自动完成的后果是任务从视野里消失、`completed_at` 变成假数据。开关 `autoCompleteOverdueTodos` 默认 `false`，只作为将来「我确认我不要这些待办」的显式选项保留。

### 1.4 幂等：一天最多一次

两层守卫，缺一不可：

1. **调度层**（`src/utils/dailySweep.ts`）：meta `daily_sweep_last_at` 与 `shouldRunSweep()`——距上次不足 `DAILY_SWEEP_INTERVAL_MS`（20h，容忍时钟漂移）就不跑；时间戳在未来（时钟回拨）视为「现在就跑」，避免偶尔一次时钟错乱把功能永久关掉。
2. **对象层**（内核 `lastSweepAt`）：若上次扫描落在**同一个本地日**且对象 `updated_at >= lastSweepAt`（已被今天的扫描或用户改过）→ `skipped: touched_since_last_sweep`，宁可不动。这样即使手动「立即扫描」在一天里点三次，也不会重复推进同一个对象。

通知类的审计行同样一天一次：纯提醒（无写入）的 `ActivityLog` 只在「今天还没扫过」时写一条，避免开五次应用留五条一模一样的行。

### 1.5 为什么只在「启动 + 手动」触发，不常驻定时器

- **不做前台常驻 `setInterval`**：浏览器标签页可能挂几小时不动，定时器只会制造不可预期的后台写入；用户也说不清「应用刚才为什么自己改了东西」。
- **启动触发**是自然节拍：一天里第一次打开应用 → 距上次 ≥ 20h → 扫一次。够用，且时间点可解释。
- **手动「立即扫描」**兜住「我就是现在想看一下」的需求，也顺便成为开关关闭时的验证入口（开关只管自动扫描，手动按钮不受它拦住）。在同一会话里把开关重新打开且距上次满 20h 时，自动 effect 会补扫一次（`dailySweepBootRef` 仍保证一个会话最多一次）。
- 服务端不参与：ADMIN 侧的 `PersistentStore` 只保存浏览器写下来的结果，不做独立调度（ADR-008 §7 的多端/离线同步问题留后续）。

### 1.6 写入姿态：系统身份 + 整批一个 UndoBatch

所有 sweep 写入都是 `actor_kind: 'system'`、`op_type: 'set'`、`merge_hint: 'lww'`、`reason: 'daily_sweep'`、`app_id: 'shiguang-web'`，经 `applySyncOp` + `appendOp` 落地（与人工编辑同一套 CRDT 通道，因此 line 结构化合并规则照常生效）。

整批写入包在**一个** `UndoBatch` 里（`recordUndoObjectBefore` 逐个记录写入前的对象），复用现有 toast 的「拒绝」语义：30 秒内点「拒绝」= `rollbackUndoBatch` 把这一批全部还原（单测 `rejecting the batch restores every swept object` 覆盖）。批内没有任何对象落地（全被跳过）时 batch 作废，不会出现「点了拒绝但没东西可撤」的空按钮。

落盘前还要再确认一次：`getObject()` 拿到的实时对象若已被删除 / `purged_at` / `spec_urn` 变了，直接跳过该 patch——**绝不复活已删对象**（单测覆盖两种并发场景）。

### 1.7 审计与展示

- **ActivityLog**：每个落地 patch 一条 `kind: 'system'`、`scope: 'daily_sweep'`、`text` 形如「每日结算：日程已结束，自动归档「周会」」；纯提醒扫描写一条汇总行。时间线（`buildTimelineEntries`）里 `system` 行渲染为「<结算文案>（N 个对象）」+ `details: 系统自动·daily_sweep`，**不带「命中 N 条」也不是检索**（`TimelineKind` 因此新增 `'system'`）。
- **D3 提示只在应用内**：一次扫描结束弹一条 toast（有 batch 时带「拒绝」，无 batch 时 8s 自动消失）。**不发系统通知、不做后台推送**——本地优先应用不该在用户没看的时候抢占桌面（浏览器通知权限也不该为这件事弹一次）。
- **设置页「每日结算」区块**（`src/features/settings/DailySweepPanel.tsx`）：开关 + 上次扫描时间 + 上次摘要（`meta.daily_sweep_last_summary`）+「立即扫描」+ 边界说明。摘要结构 `DailySweepSummary` 含 `patchCount / archivedEvents / completedTodos / derivedContactReminders / overdueTodos / dueBills / longOverdueBills / staleClips / skipped / notices / text`，一行文案由 `formatDailySweepSummaryText` 按固定顺序拼（「今日结算：已归档 2 个日程 · 3 个待办已逾期 · 1 个账单已过到期日」），无内容时「今日结算：没有需要推进的时间状态。」。

### 1.8 元数据（沿用现有 meta，不新增 store）

| key | 类型 | 含义 |
| --- | --- | --- |
| `daily_sweep_enabled` | boolean | 自动结算开关，默认 `true`（缺失时启动写入默认值） |
| `daily_sweep_last_at` | ISO string | 上次扫描时间（调度层 + 内核幂等的唯一依据） |
| `daily_sweep_last_summary` | `DailySweepSummary` | 设置页「上次摘要」 |

## 2. 启动链路

```
ensureSeeded → 读 meta（ai_settings / sync_settings / intent_rules / ai_debug_logs_enabled
                          / daily_sweep_enabled / daily_sweep_last_at / daily_sweep_last_summary）
  → 回填 state（dailySweepEnabled, dailySweepSummary）与 dailySweepLastAtRef
  → refreshState() → setLoading(false) → setDailySweepBootReady(true)

启动自动结算 effect（依赖 dailySweepBootReady / dailySweepEnabled）：
  if (enabled && !dailySweepBootRef.current && shouldRunSweep(lastAt, now))
        dailySweepBootRef.current = true
        handleRunDailySweep('scheduled')      // 失败静默，不影响启动
```

为什么拆成「init effect 置 bootReady + 独立 effect 跑扫描」而不是在 init 里直跑：handler（`handleRunDailySweep`）在 init effect 之后才定义，直接调用只能靠 ref 传递（在 render 期写 ref，违反 React 规则且让依赖图不可见）。独立 effect 让「何时扫」这一条规则集中在一处：`dailySweepBootRef` 保证 StrictMode 双挂载 / effect 重跑只扫一次，`dailySweepBusyRef` 保证启动扫描与「立即扫描」不并发，`dailySweepLastAtRef` 避免把不断变化的时间戳塞进依赖数组。

## 3. 不做什么

- 不做常驻定时器 / Service Worker 后台同步 / 系统通知（§1.5、§1.7）。
- 不写 AI 调用：整条链路零 AI 成本、零密钥、纯规则（`packages/core` 零运行时依赖）。
- 不动剪藏抓取（ADR-010）、调试日志（ADR-009）、偏好学习既有行为。
- 不新增 store：复用现有 meta，`ActivityLog` 只多一个 `kind` 枚举值。
- 不做「自动把逾期待办删掉 / 归档」——那是用户的决定（§1.3）。

## 4. 验收

- `pnpm check` 全绿（`tsc --noEmit` + 全部单测 + `vite build`）。
- 内核单测覆盖每条规则的触发 / 不触发 / 边界 / 人工锁 / 删除 / 幂等 / 确定性（47 例）。
- 执行器单测覆盖调度窗口、meta 落盘、`ActivityLog` 去重、整批撤销、并发删除与改类型（20 例）。
- 设置页开关写回 meta；关闭后启动不再自动扫，手动「立即扫描」仍可用。
- 布局：设置页仍是 `main` 级整页滚动（`docs/object-ui-contract.md` §4.4），新区块不引入固定层或 composer。
