# ADR-015：提醒运行时（due reminders）—— 让 `reminder_at` 真正「响」一次

- 状态：Accepted（已实现）
- 代码依据：
  - `packages/core/src/due-reminders.ts`（纯函数内核：到点检测 + 幂等 seen 表 + ActivityLog 文案）
  - `packages/core/src/due-reminders.test.ts`（内核单测，28 例）
  - `server/repo/engine.ts`（`ServerRepository.listDueReminders` / `ackDueReminders`：meta `reminder_seen_v1` + 审计行）
  - `server/repo/routes.ts` + `server/repo/reminders-routes.test.ts`（`GET /api/repo/reminders/due`、`POST /api/repo/reminders/ack` 与 HTTP 契约测试）
  - `packages/core/src/repository.ts`（可选 `listDueReminders?` / `ackDueReminders?` 方法，三个实现同步落地）
  - `src/adapters/http-repo.ts`、`src/adapters/indexeddb-repo.ts`（HTTP 调路由；IndexedDB 逃生阀本地跑同一纯函数 + 同一 meta key）
  - `src/utils/dueReminders.ts` + `src/utils/dueReminders.test.ts`（客户端 runner：读 → ActivityLog → toast → ack，30s 冷却 / 失败静默）
  - `src/App.tsx`（启动 + `visibilitychange` 变可见时各尝试一次；ref 防重入；汇总 toast「到点提醒」）
  - `src/components/shared/toastState.ts`（`ToastLineAction` 增加 `'reminded'`，分组标题「到点提醒」）
- 关联：`docs/adr/012-daily-sweep.md`（每日结算：一天一次的状态推进与提醒的分工）、`docs/adr/008-server-side-persistence.md`（meta 表 / `/api/repo` 数据面）、`docs/adr/005-object-recipes.md` §7.4（contact `reminder_at` 派生）、`docs/api-contract.md` §5
- 日期：2026-12-25

---

## 0. 问题

全系统（todo / note / idea / task / clip / bill / event / contact）都在写 `payload.reminder_at`，
bill 还有 date-only 的 `due_at`，但**没有任何到点检测 / 触发机制**——提醒只是一条存着不响的数据：
用户设了「18:00 提醒我聚餐」，18:00 过去了什么也不会发生。

要补上这个运行时，最容易走两条歧路：

1. **常驻定时器 + 系统通知**：需要后台唤醒权限、每个平台一套 API，且打扰不可控；
2. **到点自动改对象**（把日程标 done、账单标已付）：ADR-012 已裁决这是错的——「付没付」「参没参加」
   是只有人知道的事实。

D3 裁决（本 ADR 采纳）：**主动提醒仅应用内 toast + ActivityLog**，不自动改对象，
不弹系统通知（系统通知留作可选且默认关，阶段 1 不做）。

## 1. 决策

### 1.1 数据模型：两个触发源，一个身份字段

| 源 | 触发条件 | 身份（`reminder_at` 字段值） |
| --- | --- | --- |
| `reminder_at`（所有对象） | 非空 ISO 时间，`reminder_at <= now` 且 `>= now − 24h` | 该 `reminder_at` 值逐字（ISO 字符串） |
| bill `due_at`（fallback） | date-only `due_at` == 今天（本地时区）且 `now >= 当天 09:00` 且**没有** `reminder_at` | date-only 字符串（如 `2026-12-25`） |

内核输出 `DueReminder`：

```ts
interface DueReminder {
  object_id: string;
  spec_urn: string;
  title: string;           // payload.title，缺省回退 object_id
  reminder_at: string;     // 触发身份（见上表）：幂等键
  kind: 'reminder_at' | 'due_at';
  label: string;           // 「已到提醒时间」/「今日到期」
  minutesLate: number;     // 整分钟迟到量（0 = 准点）
}
```

`reminder_at` 与 `due_at` 两种身份形状不同（ISO vs date-only），在 `seen` 表里**永不碰撞**：
一个对象先响过 `reminder_at`，之后补上不同值的 `reminder_at` 会再响（提醒被用户改期 = 新提醒）。

### 1.2 规则与跳过条件（`collectDueReminders`，纯函数）

- **24h 静默窗口**：`reminder_at` 早于 `now − 24h` 的**不再补爆**。超过一天的错过提醒是噪音不是
  提醒，交由每日结算（ADR-012）的逾期 notice 承接。窗口边界：恰好 24h 迟仍在窗口内（`>=`），
  24h + 1 分钟出局。窗口大小是选项（`silenceWindowHours`），测试可钉死。
- **bill 当天一次**：`due_at` 只在**当天本地日**触发（昨天/明天都不响）；触发点是本地 09:00
  （`billDueHour` 选项）；过期账单的持续追问是每日结算 `bill_due` notice 的职责，这里不重复。
- **跳过**：`deleted_at` / `purged_at` 非空；`payload.status ∈ { done, completed, cancelled, paid,
  archived }`（未付账单 = `status` 缺省或 `unpaid`，照响）。
- **坏数据不猜**：解析不了的 `reminder_at` / `due_at`（含 `2026-02-30`）直接忽略。
- **排序**：触发时刻升序，同刻按 `object_id` 升序（同输入同输出，确定性）。
- **时钟非法**：`now` 不是合法 Date → 返回空数组，不抛错。

### 1.3 幂等：`seen` 表（meta `reminder_seen_v1`）

- 形状：`Record<object_id, reminder_at>` —— 每个对象最多记住**最后一次**响过的身份。
- 命中判定：`seen[object_id] === reminder_at` 则跳过；`collectDueReminders` 本身只读，
  **从不写 seen**（同一份数据查询多少次结果都一样，任意客户端可并发查）。
- `markReminderSeen(seen, reminders)` 返回**新** map（纯函数，不改入参）；同 key 重标会刷新位置；
  超过 **1000 条**上限时按插入序淘汰最旧的（近似 LRU，控制 meta 行体积）。上限也是选项。

### 1.4 服务端权威 + 只读查询 + ack 语义

服务端是**权威读者**（`SHIGUANG_DATA_DIR` 的 objects + meta 都在它手里，任意客户端查到同一答案）：

| 路由 | 语义 |
| --- | --- |
| `GET /api/repo/reminders/due?now=<ISO>` | **只读**。`now` 缺省 = 服务端时钟；非法 → 400。返回 `{ reminders, seen }`，不写任何集合、不写日志 |
| `POST /api/repo/reminders/ack` `{ items: [{ object_id, reminder_at }], now? }` | 幂等写。逐项校验（非空字符串，`items ≤ 500`），更新 meta `reminder_seen_v1` + 每项写一行 `kind:'system'` / `actor_kind:'system'` / `scope:'due_reminder'` / 文案「提醒：…」的 ActivityLog，返回 `{ ok: true }`。**不写任何对象字段** |

细节：

- `now` 可选随 ack 上送：客户端弹 toast 的同一时刻流到服务端，让服务端权威日志行的
  「已过 N 分钟」与客户端行**逐字节一致**（同一 `log_id`，重复 ack 是无害覆写不是堆叠）。
- ActivityLog 行 id 是**确定性**的（`log_reminder_<object_id>_<hash(reminder_at)>`）：
  客户端 runner 写一行（即时时间线反馈），服务端 ack 再写同 id 的一行（权威）——稳定 id 让它
  成为幂等覆写而非重复两行。
- 两路由挂在既有 `server/repo/routes.ts`，共享 `RepoCollection` / `wrap` 错误处理，
  **零新集合、零新依赖**（seen 就放在既有 `meta` 集合）。
- `ShiguangRepository` 增加的是**可选方法**（`listDueReminders?` / `ackDueReminders?`），
  三个实现（`ServerRepository` / `HttpRepository` / `IndexedDBRepository`）都实现了：
  HTTP 走路由；IndexedDB 逃生阀在本地跑同一纯函数 + 读写同一 meta key，
  切换仓储不会让已 ack 的提醒再响一遍。

### 1.5 客户端接线（最小，不做 UI 设计）

`src/App.tsx` 三个触发点：应用启动完成（`loading` 结束）、`visibilitychange` 变可见、
以及**页面可见时每 60s 一次**（`src/utils/reminderTicker.ts`，P0-6 补齐；隐藏时清理定时器，
不会被浏览器压到 1 次/分钟以下地空转）。每次尝试 `runDueReminderPass`：

1. `repository.listDueReminders()` 读到非空清单；
2. 每条写一行 ActivityLog（失败不阻断）；
3. 弹**一条汇总 toast**（`到点提醒：N 条`，单条时直接是正文），每行「查看」跳对象
   （复用 `ToastItem.lines` / `handleToastViewObject`，新分组「到点提醒」）；
4. `repository.ackDueReminders(items, now)` 幂等确认；
5. 失败全程静默。

防护：`dueReminderBusyRef` 防重入；`shouldRunReminderPass` 30s 冷却（时钟回拨视为可跑，
不会被永久静音）。ack 失败时保留未 ack 状态——下次触发会再响一次（宁可重复不丢失）。

### 1.6 为什么不做系统通知、不自动改对象

- **系统通知**：需要 Notification API 权限询问 + 各 OS 后台唤醒，打扰模型完全不同；
  应用内的 toast + 时间线行在阶段 1 已覆盖「我打开了应用」的场景。留作将来可选开关（默认关）。
- **不自动改对象**（D3）：与 ADR-012 §1.3 同一逻辑——提醒是「请人来看」，不是「替人决定」。
  整条链路对 objects 集合零写入（契约测试断言 `updated_at` 不变）。

### 1.7 与每日结算的分工

| | 到点提醒（本 ADR） | 每日结算（ADR-012） |
| --- | --- | --- |
| 频率 | 启动 / 变可见 / 可见时每 60s（触发尝试 30s 冷却） | 一天最多一次（20h 窗口） |
| 写对象 | **永不** | 只写时间戳已证明的字段推进 |
| 职责 | `reminder_at` / 当天 bill `due_at` 的「准点响铃」 | 错过一天的收尾：日程归档、逾期 notice、contact 重算、剪藏久置 |
| >24h 的旧提醒 | 静默（不补爆） | 由逾期 notice 承接 |

两者互不替代：结算不知道「18:00 的聚餐提醒」该几点响；提醒不做「三天前的会该归档了」。

## 2. 备选与取舍

- **客户端各自定时扫描对象表**：每个标签页都建一份提醒状态，多标签会重复弹；
  服务端权威 + 幂等 seen 表让任意数量客户端看到同一答案。
- **seen 记 log 而不是 map**（追加式）：meta 行会无限膨胀；`Record` + 1000 上限把体积钉死。
- **ack 放进 GET**（查询即确认）：违反最小惊讶——tab A 查询会替 tab B 确认；分离读写让
  「查到但还没弹完 toast」的窗口天然安全。

## 3. 测试与验收

- 内核 28 例（`due-reminders.test.ts`）：到点 / 提前 / 超 24h / 已删 / 已完成 / 账单 due_at
  （当天 09:00 / 昨天 / 明天 / 已付）/ 同刻幂等 / 改期再响 / 排序与确定性 / seen 上限与刷新。
- 路由契约 5 例（`reminders-routes.test.ts`）：只读查询无副作用（seen/对象/日志三处断言）、
  ack 后重复查询为空、重复 ack 幂等、六种非法入参 400 且零写入、缺省 `now` 用服务端时钟。
- Runner 13 例（`dueReminders.test.ts`）：HTTP 仓储端到端（含对象零改动断言）、
  IndexedDB 兜底路径（与纯函数结果一致）、ack 失败保留待响、日志失败不阻断 ack。
