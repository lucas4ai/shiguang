# 过期信息处理策略设计（expired-info-policy）

> 日期：2026-12-29 · 状态：**Owner 已拍板并落地**（5 个决策点全部采用推荐项，落地校准见 §11）
> 归属：**策略与配置 schema 由 AI 功能层（Worker C）设计；机制实现归 Worker A**。
> 本文只定义「什么算过期、过期后做什么、谁来问、怎么收敛、怎么撤销」，
> 以及 Worker A 的机制要**直接消费**的配置 schema；本文不含业务代码改动。
> 依据：`packages/core/src/daily-sweep.ts`（ADR-012）、`packages/core/src/due-reminders.ts`（ADR-015）、
> `packages/core/src/todo-transition.ts`、`packages/spec/schemas/*.v1.json`、`docs/schema-core.md`、
> `docs/adr/014-preference-learning.md`、`docs/design/task-todo-event-positioning.md`。

## 1. 问题与设计立场

时间会让对象「过期」，而现有 ADR-012 每日结算（daily sweep）只做**时间戳已经证明发生的事**
（日程结束→`done`、生日提醒重算），其余一律 notice，且**没有收敛机制**：

- 逾期待办永远飘着（默认只提示不完成）；
- 逾期账单只提示，只能靠用户想起来去标已付；
- 无截止日期的对象（`due_at=null` 的待办、没有时间轴的 task）永远不「过期」；
- 循环日程/循环待办没有「某一次过期」的概念，整条对象过期是错的；
- 每类对象都问一遍 → 通知疲劳 → 用户不再看 → 等于没有策略。

**本策略的核心目标**：**不依赖用户答复也能收敛**。任何过期对象在有限时间后都有确定归宿
（归档 / 关闭 / 降级 / 顺延），用户答复只是「提前改道」；沉默走默认路径，绝不无限挂着。

三条硬原则（与 ADR-012 一致）：

1. **保守写**：自动写入只用已有时间戳 + 配置阈值可证明的结论；「付没付」「去没去」这类只有人知道的事实
   **永远只能问**，沉默时走「归档/降级」而不是伪造完成（账单永不自动 `paid`）。
2. **可追溯可撤销**：每个自动动作落 `ActivityLog`（`kind:'system'`，`scope:'expiry_policy'`，
   `reason:'expiry:<rule_id>'`），写入前后快照与规则快照，提供撤销（§6）。
3. **配置化**：所有「类型 × 动作 × 阈值」进一份配置规则表（§5），Worker A 的机制内核只做
   「读配置 → 求状态 → 出 patch/ask/notice」，不硬编码任何类型或天数。

## 2. 对象生命周期状态机

### 2.1 状态定义（派生状态，**不落库**）

对象处于哪个状态是**纯函数派生**的（`now` + 对象字段 + 配置），不新增 payload 字段，避免 schema 膨胀与同步冲突：

| 状态 | 含义 | 进入条件（通用形） |
| --- | --- | --- |
| `active` | 未到关注窗口 | 无到期锚点，或 `now < due - lead_window` |
| `due` | 临近到期 | `due - lead_window ≤ now < due` |
| `overdue` | 已逾期（宽限内） | `due ≤ now < due + grace` |
| `pending_confirmation` | 待确认（已问过，等答复） | `now ≥ overdue_at + auto_delay` 且规则 `action='ask'`：发一次问，进入等答复 |
| `auto_handled` | 已自动处理（终态） | 问过无人答且超时 `confirm_timeout`，或规则 `action≠'ask'` 且阈值到点 |
| 终态（非过期态） | `done` / `cancelled` / `paid` / `archived` / `deleted` | 对象自身状态；任何过期规则都不再触碰 |

`due` 锚点按对象类型取（配置 `anchor` 字段，见 §5）：

- `due_at`（todo，ISO 带时区）
- `event_end`（event：`end_at`，缺省 `start_at + 2h`，与 ADR-012 `eventEndMs` 一致）
- `due_date_end`（bill：date-only `due_at` 当天本地 23:59:59）
- `reminder_at`（note / idea / task / contact：已到提醒时刻）
- `occurrence_start` / `occurrence_end`（循环对象：**只看当前这一次 occurrence**，见 §7.2）
- `created_at`（可选兜底：仅对 `stale_backlog` 型规则，如未读剪藏）

### 2.2 状态流转

```
                lead_window 到          grace 到             auto_delay 到
  active ──────▶ due ─────────────▶ overdue ───────────▶ (ask?) pending_confirmation
    ▲              │                   │                       │ 用户答：改道（见 §2.3）
    │              │ 用户改 due/完成    │ 规则非 ask：直接       │
    │              ▼                   ▼ auto_handled          ▼ confirm_timeout 无人答
    │           终态/新 due          终态                    auto_handled（默认动作）
    └──── 用户顺延 / 撤销（defer 或 undo → 回 active，记新 due）
```

### 2.3 用户答复如何「改道」

`pending_confirmation` 只问一次，选项固定三选（+ 忽略）：

| 答复 | 写入 | 结果 |
| --- | --- | --- |
| 做完了 / 已处理 | `status=done/completed/paid` + 对应 `*_at`（现有 `buildTodoStatusPatch` 语义） | 终态 |
| 还没做（顺延） | 按 `defer` 参数重算 `due_at/start_at`（默认 +N 天），清 `pending_confirmation` 记录 | 回 `active`（新的 `due`） |
| 不再需要 | `status=archived/cancelled` | 终态 |
| 忽略（沉默） | 无写入 | 等 `confirm_timeout` 到点 → 执行默认自动动作 |

**关键**：`忽略`不是永久挂起。沉默超时后必走 `auto_handled`，这就是「不依赖用户答复也能收敛」。

### 2.4 每类对象的默认生命周期表（推荐默认值，全部可被配置覆盖）

| 对象 | 锚点 | `lead_window` | `grace` | `auto_delay`（何时问/做） | 默认动作（沉默时） | `confirm_timeout` | N 取值建议 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **todo**（open/in_progress） | `due_at` | 0 | 24h | 逾期 3 天后 | 先问（`ask`）→ 沉默 **归档**（`archived` 不写 done，不伪造完成） | 7 天 | 顺延 `defer_days=1`（≤3 次上限后改归档）/ 长线目标 `3` |
| **todo**（高优先级 high/urgent） | 同上 | 0 | 24h | 逾期 3 天 | 问 → 沉默 **降级** `priority→low` + 再等 7 天 → 归档 | 7 天（更久） | 同上 |
| **task**（queued / awaiting_approval / running） | `created_at` / `reminder_at` | — | 24h | `reminder_at` 过 24h 或 `created_at` 过 14 天仍非终态 | **关闭** `status=failed`（reason `expired_no_action`）或降级为 todo 候选；`awaiting_approval` 超过 7 天直接 `cancelled` | 不适用（AI 任务无人工完成语义，直接收敛） | 12 天 |
| **event**（scheduled） | `event_end` | — | 6h（沿用 ADR-012 `graceHours`） | `event_end + grace` | **沿用现有**：自动 `done` + `reviewed_at`（有效时间戳证明，无需问）；**跨天/全天** 用 `end_at`（缺省 `start_at+2h`） | 不适用 | — |
| **bill**（unpaid） | `due_date_end` | 3 天 | 0 | 逾期 30 天（沿用 ADR-012 `billLongOverdueDays`） | **问**「是否标记已付？」；沉默 **降级/归档** `status=archived` 但**保留 `due_at` 与金额**（永不 `paid`） | 14 天 | — |
| **note / idea**（draft/spark/growing） | `reminder_at` / `created_at` | — | 0 | `reminder_at` 过 3 天 或 `created_at` 过 90 天且从未编辑 | **归档**（`archived`），可撤销 | 30 天 | — |
| **clip**（未读） | `captured_at` | — | 7 天（沿用 ADR-012） | 7 天后 | **只提示**（保留现状），30 天后建议归档 | — | — |
| **contact** | `birthday` / `anniversaries` | 7 天（沿用 ADR-005） | — | — | **不适用过期策略**（生日每年重复，只重算 `reminder_at`） | — | — |

> 说明：`todo` 沉默归 `archived` 而非 `done`——「没做」≠「做完」（ADR-012 §2.2 的立场），
> 归档只是让它离开活跃列表，历史可查、可撤销、可重开。

## 3. AI 建议生成（何时问、频率上限、何时升级）

### 3.1 何时问（真正的决策点）

只在**状态进入 `pending_confirmation` 且规则 `action='ask'`** 时生成一次建议。判断「值不值得问」：

- **可逆低代价**（归档草稿笔记、归档剪藏）→ **不问，静默自动**（配置 `action='auto_archive'`），只在结算摘要里出现一行。
- **只有人知道的事实**（账单付没付、逾期待办做没做、日程去没去）→ **必须问**，但只问一次。
- **高代价/不可逆**（高优先级待办、金额账单）→ 问，且提示更醒目（升级为 `urgent` 卡片），但**仍受频率上限**。

### 3.2 频率上限（防通知疲劳）

- 每个对象**每次过期生命周期只问 1 次**（`asked` 记在 `pending_confirmation` 记录里），答过或忽略后不再重复问。
- 全局每天**汇总卡上限 1 次**：多条待确认聚合为一张「N 条待确认」卡片（与 ADR-012 notice 聚合一致），不逐条弹。
- 每条提醒有 `silence_window_hours`（沿用 ADR-015 的 24h）：过期超过 24h 的提醒不补爆，直接归入汇总卡。
- 每日结算内**自动动作总量上限** `max_auto_actions_per_run`（默认 50）：超过则当日只处理前 50 条，其余顺延到下一次结算（防首次启用时一次归档几百条）。

### 3.3 何时升级提醒

只有满足以下之一才从「汇总卡」升级为「单条醒目卡 + 可选 AI 建议文案」：

1. 逾期对象 `priority ∈ {high, urgent}`；
2. `bill` 逾期 > 30 天（沿用 ADR-012 `bill_due_long` 语义「是否标记已付？」）；
3. `task.awaiting_approval` 超过 7 天（授权门禁卡住 AI 工作流）；
4. 同一对象第 3 次被顺延（说明用户在回避，提示「是否放弃/删除」）。

其余一律走汇总卡。升级也**只问不改**，沉默仍走 §2 的默认收敛。

### 3.4 AI 建议文案（可选增强，非必需）

建议生成走现有服务端 AI 模块同层（`server/ai/`，与 triage 一致，可 mock LLM 单测），
**失败即降级为模板文案**（确定性，不依赖 LLM）。模板由配置 `ask_copy` 提供，
AI 只在 `escalation` 场景补充一句「为什么建议这样做」（如「这条已顺延 3 次」）。

## 4. 用户偏好项

存储：沿用 meta 表（与 `ai_settings` / `daily_sweep_enabled` 同层），key 见 §5.4。

| 偏好项 | 取值 | 默认（推荐） | 含义 |
| --- | --- | --- | --- |
| `enabled` | boolean | `true` | 过期策略总开关（沿用 `daily_sweep_enabled` 交互，关掉则只保留 ADR-012 现状） |
| `mode`（全局） | `auto` / `ask` / `off` | `ask` | 「自动收敛」时沉默超时后是否执行默认动作；`off` 只提示不动 |
| `per_type.<spec>.mode` | 同全局 | 见 §2.4 表 | 按对象类型覆盖：哪些类型自动、哪些必问 |
| `per_type.<spec>.action` | `archive` / `close` / `downgrade` / `defer` / `notify` | 见 §2.4 表 | 沉默走哪个默认动作 |
| `per_type.<spec>.thresholds` | `{grace_hours?, auto_delay_days?, confirm_timeout_days?, defer_days?}` | 见 §2.4 表 | 阈值覆写 |
| `max_auto_actions_per_run` | number | `50` | 单次结算自动动作上限 |
| `never_auto_types` | string[]（spec_urn） | `[]`（但 `bill` 永久禁止 `paid` 自动动作） | 永不自动处理的类型白名单（显式保护清单） |

> 默认超时策略（owner 可选）：`ask` 模式下，通知后 `confirm_timeout_days` 内无答复 →
> 执行该类型默认自动动作（§2.4）。即「**问是礼貌，收敛是默认**」。

## 5. 配置规则表 schema（Worker A 直接消费）

### 5.1 顶层配置

```jsonc
// meta key: expiry_policy_config_v1（默认值内置于 core，用户偏好合并其上）
{
  "version": 1,
  "enabled": true,
  "mode": "ask",                      // "auto" | "ask" | "off"
  "tz_offset_minutes": null,          // null = 取运行时客户端时区
  "max_auto_actions_per_run": 50,
  "global_ask_cap_per_day": 1,        // 每日汇总卡上限
  "silence_window_hours": 24,         // 沿用 ADR-015
  "rules": [ /* ExpiredRule[]，见 5.2 */ ]
}
```

### 5.2 规则 schema（对象类型 × 动作 × 阈值）

```ts
export type ExpiryAction =
  | 'notify'        // 只提示，不写字段（现状 ADR-012）
  | 'ask'           // 生成一次待确认（进入 pending_confirmation），超时走 fallback_action
  | 'archive'       // payload.status = 'archived'（note/idea/todo/clip/contact/bill 合法）
  | 'close'         // payload.status = 'done' | 'completed' | 'cancelled' | 'failed'（按 close_status）
  | 'downgrade'     // payload.priority 降一档（high→normal，urgent→high，normal→low）
  | 'defer';        // 按 defer_days 顺延锚点时间（due_at/start_at）

export interface ExpiredRule {
  id: string;                       // 稳定规则 id，写入 ActivityLog.reason = `expiry:<id>`
  spec_urn: string;                 // 'urn:shiguang:object:todo:1' … 或 '*'（通配）
  /** 哪些 status 进入本规则；省略 = 所有非终态。 */
  when_status?: string[];
  /** 锚点：取哪个字段算到期（见 §2.1）。 */
  anchor: 'due_at' | 'event_end' | 'due_date_end' | 'reminder_at' | 'created_at' | 'occurrence_end';
  /** 是否只在非循环对象上生效（循环对象走 occurrence 规则）。 */
  skip_recurring?: boolean;
  /** 进入 due 的提前量（小时/天）；0 = 到点才算。 */
  lead_window_hours?: number;
  /** 过期宽限（小时）：due ≤ now < due+grace 为 overdue。 */
  grace_hours?: number;
  /** 逾期多久后触发本规则（天/小时）。 */
  trigger_after_hours: number;      // 相对锚点，含 grace
  /** 动作。 */
  action: ExpiryAction;
  /** action='ask' 时：沉默超时后执行的动作 + 时长。 */
  confirm_timeout_days?: number;
  fallback_action?: Exclude<ExpiryAction, 'ask' | 'notify'>;
  fallback_params?: { close_status?: string; defer_days?: number };
  /** action='defer' / fallback defer 的顺延天数与次数上限。 */
  defer_days?: number;
  max_defers?: number;
  /** 单次动作的额外参数。 */
  params?: {
    close_status?: string;          // close 用：'done' | 'completed' | 'failed' | 'cancelled'
    downgrade_steps?: number;       // downgrade 用，默认 1
    keep_fields?: string[];         // archive 时保留字段（bill 必须保留 due_at/amount）
  };
  /** 是否需要升级为单条醒目卡。 */
  escalate_if?: Array<
    | 'priority_high'
    | 'bill_long_overdue'
    | 'awaiting_approval_stale'
    | 'deferred_too_many'
  >;
  /** 模板文案（不依赖 LLM）。 */
  ask_copy?: string;
  note_copy?: string;
  /** 永不自动写入的字段路径保护（如 bill 的 status='paid'）。 */
  forbid_writes?: string[];
}

export interface ExpiryPolicyConfig {
  version: 1;
  enabled: boolean;
  mode: 'auto' | 'ask' | 'off';
  tz_offset_minutes: number | null;
  max_auto_actions_per_run: number;
  global_ask_cap_per_day: number;
  silence_window_hours: number;
  rules: ExpiredRule[];
}
```

### 5.3 默认规则表（可执行样例，建议直接作为 core 内置默认）

```jsonc
[
  {
    "id": "todo_overdue_ask",
    "spec_urn": "urn:shiguang:object:todo:1",
    "when_status": ["open", "in_progress"],
    "anchor": "due_at",
    "skip_recurring": true,
    "grace_hours": 24,
    "trigger_after_hours": 72,        // = 逾期 3 天（grace 24h + 48h）
    "action": "ask",
    "confirm_timeout_days": 7,
    "fallback_action": "archive",
    "escalate_if": ["priority_high", "deferred_too_many"],
    "ask_copy": "待办「{title}」已逾期 {days} 天，做完了吗？"
  },
  {
    "id": "todo_high_priority_downgrade",
    "spec_urn": "urn:shiguang:object:todo:1",
    "when_status": ["open", "in_progress"],
    "anchor": "due_at",
    "skip_recurring": true,
    "grace_hours": 24,
    "trigger_after_hours": 72,
    "action": "ask",
    "confirm_timeout_days": 7,
    "fallback_action": "defer",
    "defer_days": 1,
    "max_defers": 3,
    "params": { "downgrade_steps": 1 },
    "escalate_if": ["priority_high"],
    "ask_copy": "高优待办「{title}」已逾期，顺延 1 天吗？"
  },
  {
    "id": "task_stale_close",
    "spec_urn": "urn:shiguang:object:task:1",
    "when_status": ["queued", "running"],
    "anchor": "created_at",
    "trigger_after_hours": 336,       // 14 天
    "action": "close",
    "params": { "close_status": "failed" },
    "note_copy": "任务「{title}」长期无进展，已关闭"
  },
  {
    "id": "task_awaiting_approval_expire",
    "spec_urn": "urn:shiguang:object:task:1",
    "when_status": ["awaiting_approval"],
    "anchor": "created_at",
    "trigger_after_hours": 168,       // 7 天
    "action": "ask",
    "confirm_timeout_days": 7,
    "fallback_action": "close",
    "fallback_params": { "close_status": "cancelled" },
    "escalate_if": ["awaiting_approval_stale"],
    "ask_copy": "任务「{title}」等待授权已超过 7 天，还执行吗？"
  },
  {
    "id": "event_ended_done",
    "spec_urn": "urn:shiguang:object:event:1",
    "when_status": ["scheduled"],
    "anchor": "event_end",
    "skip_recurring": true,
    "grace_hours": 6,
    "trigger_after_hours": 6,
    "action": "close",
    "params": { "close_status": "done" },
    "note_copy": "日程已结束，自动归档"
  },
  {
    "id": "bill_overdue_ask",
    "spec_urn": "urn:shiguang:object:bill:1",
    "when_status": ["unpaid"],
    "anchor": "due_date_end",
    "lead_window_hours": 72,
    "trigger_after_hours": 720,       // 逾期 30 天
    "action": "ask",
    "confirm_timeout_days": 14,
    "fallback_action": "archive",
    "params": { "keep_fields": ["due_at", "amount"] },
    "forbid_writes": ["payload.status:paid"],
    "escalate_if": ["bill_long_overdue"],
    "ask_copy": "账单「{title}」已逾期 {days} 天，是否已付？"
  },
  {
    "id": "note_stale_archive",
    "spec_urn": "urn:shiguang:object:note:1",
    "when_status": ["draft", "writing"],
    "anchor": "created_at",
    "trigger_after_hours": 2160,      // 90 天
    "action": "archive",
    "note_copy": "笔记「{title}」长期未更新，已归档"
  },
  {
    "id": "idea_stale_archive",
    "spec_urn": "urn:shiguang:object:idea:1",
    "when_status": ["spark", "growing"],
    "anchor": "created_at",
    "trigger_after_hours": 2160,
    "action": "archive",
    "note_copy": "灵感「{title}」长期未推进，已归档"
  },
  {
    "id": "clip_unread_notify",
    "spec_urn": "urn:shiguang:object:clip:1",
    "anchor": "created_at",
    "trigger_after_hours": 168,       // 7 天（沿用 ADR-012）
    "action": "notify",
    "note_copy": "剪藏「{title}」保存超过 7 天仍待读"
  }
]
```

### 5.4 持久化 key 与运行时接口（Worker A 消费点）

| key | 用途 | 形态 |
| --- | --- | --- |
| `expiry_policy_config_v1` | 用户偏好覆盖层（§4）；缺省用 core 内置默认规则表 | `Partial<ExpiryPolicyConfig>` |
| `expiry_policy_state_v1` | 待确认记录 + 已问次数 + 顺延次数（idempotency / 频率上限） | `{ pending: Record<object_id, { rule_id, asked_at, occurrence_key?, defer_count }> }` |
| `expiry_policy_undo_v1` | 撤销台账（§6） | `{ entries: ExpiryUndoEntry[] }`（上限 200 条 / 30 天 TTL） |

**Worker A 机制内核的纯函数契约（建议签名，落在 `packages/core/src/expiry-policy.ts`）**：

```ts
export function evaluateExpiryPolicy(input: {
  now: Date;
  objects: readonly ShiguangObject[];
  config: ExpiryPolicyConfig;
  state: ExpiryPolicyState;          // expiry_policy_state_v1
  lastRunAt?: string | null;         // 幂等守卫（沿用 daily-sweep 的 touchedSinceLastSweep）
}): {
  patches: ExpiryPatch[];            // 可落地写入（含 reason/rule_id/ops/undo 前后快照）
  asks: ExpiryAsk[];                 // 待确认提议（受每日聚合上限约束）
  notices: ExpiryNotice[];           // 只提示
  skipped: string[];                 // '<object_id>:<reason>'（human_lock/deleted/touched/max_defer）
};
```

约束（沿用 ADR-012 的纯函数风格）：无 DOM / 无仓储 / 无 `Date.now()` 默认值；对象按 `object_id` 排序处理；
`human_lock`（`field_locks[path].locked_by === 'human'`）与「本轮已被用户改过」一律跳过；
所有写入走 `actor_kind:'system'`，且整批一个 `UndoBatch`（30s toast 内「拒绝」可整批回滚），
长期撤销走 §6 台账。

## 6. 可追溯与可撤销

- **可追溯**：每次自动动作写 `ActivityLog`（`kind:'system'`，`scope:'expiry_policy'`，`reason:'expiry:<rule_id>'`），
  记录 `{ rule_id, rule_snapshot, config_version, before, after, occurrence_key? }`，在时间线/对象详情可见。
- **短期撤销（30s）**：沿用 `UndoBatch`（ADR-012），toast「拒绝」整批回滚。
- **长期撤销（30 天）**：`expiry_policy_undo_v1` 存每条自动动作的**逆 patch**（`before` 快照 + `object_id` + `rule_id` + `at` + `expired_at`）；
  UI 在对象详情/结算摘要提供「撤销这条」，回滚时同样做 optimistic concurrency 守卫（对象被用户改过则跳过并提示）。
  台账上限 200 条 / 30 天 TTL，过期自然淘汰。
- **可解释**：每条 `skipped` 都带原因码，设置页「上次结算摘要」可展开看「为什么没动这条」。

## 7. 边界情况

1. **无截止日期**（`due_at=null` 的 todo、无 `reminder_at` 的 task/note/idea）：
   不进任何以 `due_at` 为锚点的规则；只可能命中 `created_at` 锚点的 `stale_backlog` 型规则（且默认 `notify`/宽松），
   绝不用「创建日期」冒充截止日来问「做完了吗」。
2. **循环任务/日程**（`recurrence` RFC3339，如 `P1W` / `FREQ=WEEKLY;BYDAY=MO`）：
   **只看当前 occurrence**，不整条归档。occurrence 键形如 `<object_id>#<occurrence_start ISO>`；
   `max_defers` 按 occurrence 计；顺延只移动该 occurrence 的 `due_at/start_at`（若机制不支持 occurrence 级写入，
   默认对循环对象**只 notify、不动整条对象**——稳妥优先，等 occurrence 支持后再开自动）。
3. **跨天/全天日程**：`all_day=true` 时 `start_at` 取当日 00:00、`end_at` 取结束日次日 00:00（半开区间 `[start_at, end_at)`）；
   `end_at=null` 视为 `start_at+2h`（沿用 ADR-012）。跨天日程以 `end_at` 为锚点，不因「起始日已过」误判过期。
4. **时区 / DST**：所有阈值基于 UTC 时间戳运算，日粒度（date-only、本地日界）用客户端 `tz_offset_minutes`（同 daily-sweep）；
   跨 DST 的「N 天」按本地日界重算，不做固定 24h 乘法。
5. **账单 date-only**：`due_at` 为无时区 `YYYY-MM-DD`，锚点取当天本地 23:59:59；非法日期直接忽略（不猜），沿用 ADR-012。
6. **人工改动优先**：用户本轮改过对象（`updated_at ≥ lastRunAt` 同本地日）跳过；`field_locks` 保护字段永不自动写。
7. **首次启用**：一次性可能命中大量历史对象 → `max_auto_actions_per_run`（50）分摊到多天；
   首次启用先跑一轮「只提示不写」的空跑（dry-run）给用户预览（设置页「立即扫描」）。
8. **禁用/回滚**：`enabled=false` 或 `mode='off'` 时退化为 ADR-012 现状（只做时间戳已证明的事 + notice）；
   已写入的 `auto_handled` 不回滚（除非用户手动撤销）。
9. **重复对象/合并**：`deleted_at`/`purged_at`/`merged_into` 一律跳过。
10. **AI 不可用**：建议生成失败不阻塞机制——降级为 `ask_copy` 模板文案，状态机与写入不受影响。

## 8. 需 Owner 拍板的决策点（含推荐）

| # | 决策点 | 选项 | 推荐（默认） | 理由 |
| --- | --- | --- | --- | --- |
| 1 | **沉默超时后是否自动执行默认动作** | (a) `ask` 未答超时 → 自动收敛（归档/关闭等）<br>(b) 永不自动，只一直提示 | **(a)** | 题目要求「不依赖用户答复也能收敛」；否则逾期噪音永远堆积。(b) 等于现状。 |
| 2 | **逾期待办的默认归宿** | (a) 归档 `archived`（不伪造完成）<br>(b) 自动 `done`(现有 opt-in 的 `autoCompleteOverdueTodos`)<br>(c) 删除 | **(a)**（`done` 仅保留为 opt-in） | 「没做≠做完」；归档可查可撤，删除太狠。 |
| 3 | **默认阈值 N 取值** | (a) 保守（todos 逾期 3 天问 → 沉默 7 天归档；bill 逾期 30 天问 → 沉默 14 天；note/idea 90 天）<br>(b) 激进（逾期 1 天就问，3 天归档；bill 逾期 7 天问） | **(a)** | 保守值误伤小、噪音低，后续可在设置页调小。 |
| 4 | **偏好默认模式** | (a) `ask`（问一次，沉默收敛）<br>(b) `auto`（不问直接收敛）<br>(c) `off`（只提示） | **(a)** | 兼顾不打扰与收敛；`bill` 永久禁止自动 `paid`。 |
| 5 | **循环对象的自动处理** | (a) 先只 notify 不动整条对象<br>(b) occurrence 级自动顺延/收敛 | **(a)**（先稳妥；occurrence 键已预留） | occurrence 级写入会改对象字段语义，需机制与 schema 仔细对齐，非本轮必需。 |

## 9. 与 Worker A 的接口约定（交付边界）

- **Worker C（本文）交付**：策略设计 + `ExpiryPolicyConfig` / `ExpiredRule` 配置 schema（§5）+ 默认规则表（§5.3）。
- **Worker A 交付**：`packages/core/src/expiry-policy.ts` 纯函数内核 `evaluateExpiryPolicy` + 执行器（meta/UndoBatch/ActivityLog/`
  expiry_policy_undo_v1`）+ 设置页偏好面板（消费 §4/§5.4）+ 撤销入口。
- **契约**：Worker A 的机制**不新增对象类型专属分支**，一律读 `config.rules`；新增对象类型/调整阈值只改配置表。
  规则 id 与 `ActivityLog.reason` 前缀 `expiry:` 稳定，作为 UI/审计/单测的锚点。
- **验收**：给定一组对象 + 一份 config + 固定 `now`，连续多轮 `evaluateExpiryPolicy` 应最终把所有过期对象推进到 `auto_handled`
  （无用户答复）；同输入同输出；`human_lock` / 人工改动 / 循环对象边界均有单测。

## 10. 关键不变量清单（给实现方自检）

- [ ] 沉默一定收敛：任何进入 `pending_confirmation` 的对象在 `confirm_timeout_days` 后必然 `auto_handled`。
- [ ] `bill` 永不自动 `paid`（`forbid_writes`）。
- [ ] 所有自动写入可追溯（ActivityLog）且可撤销（30s UndoBatch + 30 天台账）。
- [ ] 无截止日期 ≠ 过期；循环对象不整条归档。
- [ ] 每日聚合上限（1 张卡）与自动动作上限（50）生效，不刷屏不雪崩。
- [ ] `enabled=false` / `mode='off'` 完全退化为 ADR-012 现状。
- [ ] 内核纯函数：无 DOM/无仓储/无 `Date.now()` 默认值。

## 11. Owner 拍板与落地校准（2026-12-29）

§8 的 5 个决策点已由 Owner 拍板，全部采用推荐项（默认值）；同时把 R13 已落地的内核按拍板结果校准。
实现以 `packages/core/src/expiry-policy.ts`（纯函数内核）+ `src/utils/expiryPolicy.ts`（执行器）为准，
阈值/动作仍是配置化的 `ExpiryPolicyConfig`（内置默认表 + `expiry_policy_config_v1` 用户覆盖层）。

| # | 决策点 | 拍板（默认值） | 落地位置 / 校准 |
| --- | --- | --- | --- |
| 1 | 沉默超时后自动收敛 | 开启（`enabled: true`；`ask` 超时后执行 `fallback_action`） | 内核 `confirm_timeout_days` 到点路径；`loadExpiryState` 保留 `deferCounts`（顺延累计跨轮不丢） |
| 2 | 逾期待办沉默归 `archived` 而非 `done` | 归档（不伪造完成；`done` 仅保留为 opt-in） | `todo_overdue_ask` = `ask` → 沉默 `archive`；移除重复的 `todo_high_priority_downgrade` 默认规则（原第二条 todo 规则永不命中且会把沉默归宿变成顺延），高优只通过 `escalate_if: ['priority_high']` 升级提醒，归宿不变 |
| 3 | 保守阈值 | todo 逾期 3 天问 → 沉默 7 天归档；bill 逾期 30 天问 → 沉默 14 天归档（保留 `due_at`/`amount`，永不 `paid`）；note/idea 90 天；event 按结束时间（`end_at`，缺省 `start_at + 2h`，`grace 6h`） | 默认规则表：`trigger_after_hours: 72 / 720 / 2160`、`confirm_timeout_days: 7 / 14`、`anchor: 'event_end'`；`mergeExpiryPolicyConfig` 支持按 id 覆盖默认规则（数组或对象形态），未列出的默认规则保留 |
| 4 | 偏好默认 `mode=ask` | 先问一次，沉默超时后按默认动作收敛；`auto` = 不问直接执行 fallback；`off` = 只提示不写 | `DEFAULT_EXPIRY_POLICY_CONFIG.mode = 'ask'`；内核新增 `mode='auto'` 分支（直接落 `fallback_action`，reason `expiry:<rule_id>:auto`）；待确认页策略选择默认「问一次，沉默超时收敛」 |
| 5 | 循环对象本轮只 notify | 只提醒，不自动处理整条记录（不归档/不关闭/不询问） | 内核 `recurringNotifyOnly`：命中规则的循环对象一律降级为 `notify`（`note_copy ?? ask_copy` 渲染），不写 patch、不生成 ask、不进入 `pending_confirmation` |

附带校准（验收中发现）：
- `listPendingReviews` 的 `{days}` 之前按「问询时长」计算（当天永远 0 天），改为按锚点算**已逾期天数**，与内核 copy 同源；
  `bill_long_overdue`（账单逾期 > 30 天）升级提醒之前未在待确认视图生效，已补齐（warning 描边 + 「需要优先处理」）。
- 合计顺延次数（`state.deferCounts`）：`defer` 动作 / `fallback_action='defer'` 超时后累加，达到 `max_defers` 自动改为归档，不再无限顺延。

配置项（均可经 meta `expiry_policy_config_v1` 覆盖，缺省见 `DEFAULT_EXPIRY_POLICY_CONFIG`）：
`enabled`、`mode`、`tz_offset_minutes`、`max_auto_actions_per_run(50)`、`global_ask_cap_per_day(1)`、`silence_window_hours(24)`、`rules[]`（每条规则的 `anchor` / `when_status` / `skip_recurring` / `grace_hours` / `trigger_after_hours` / `action` / `confirm_timeout_days` / `fallback_action` / `fallback_params` / `defer_days` / `max_defers` / `params` / `escalate_if` / `forbid_writes` / `ask_copy` / `note_copy`）。

单测：`packages/core/src/expiry-policy.test.ts`（5 项默认值断言、`auto` 直接收敛、顺延累计 → 归档、循环对象 notify-only、配置按 id 合并、`bill` 永不 `paid`、`off` 退化、`max_auto_actions` 上限）。
