# ADR-023：节假日 / 工作日 / 农历感知的长期提醒（结构化 `recurrence_rule` + 纯函数引擎 + 派生提醒）

- 状态：Accepted（已实现，item 92 / 调研 item 94）
- 日期：2026-12-30
- 关联：ADR-012（每日结算）、ADR-015（到点提醒运行时）、ADR-008（服务端持久化）、
  ADR-004 §2.2（新建对象全字段输出）、ADR-006（AI 编排硬规则）、
  `docs/schema-core.md`、`docs/schema-inventory.md`、`docs/api-contract.md` §3
- 代码依据（新增）：
  - `packages/core/src/data/cn-holidays.json` + `src/data/README.md`（内置节假日/调休数据，2004–2027，MIT）
  - `packages/core/src/holiday-calendar.ts` (+ 测试在 `recurrence.test.ts`)
  - `packages/core/src/lunar-calendar.ts`（农历 1900–2100，纯函数）
  - `packages/core/src/recurrence.ts` (+ `recurrence.test.ts`)：规则清洗 / 下一次触发 / 文案 / 数据警告 / 派生
  - `packages/core/src/daily-sweep.ts`（`recurrence_reminder_derived` 分支 + 测试）
  - `packages/core/src/expiry-policy.ts:320`（`isRecurring` 认结构化规则）
  - `packages/spec/schemas/todo.v1.json` / `event.v1.json`（`recurrence_rule` 字段 + LWW 合并）
  - `server/ai/prompt.ts`（硬规则 18 + response schema `recurrence_rule`）
  - `server/ai/triage.ts`（`buildHolidayContext` 注入 + `applyRecurrenceRuleToPayload` 确定性重写）
  - `src/App.tsx`（人改规则时以 system op 派生 `reminder_at` / `recurrence`）
  - `src/utils/recurrenceDisplay.ts` + `src/components/shared/RecurrenceSummary.tsx`（展示 + 结构化编辑）
  - `src/features/TodoView.tsx`（桌面「循环」列 + 移动端卡行 chip）
  - `scripts/verify-item92-cdp.mjs` + `docs/design/ui-item92-shots/`（实测截图与指标）

## 0. 问题

Owner 原话：**「每逢假期前2天的14：30提醒我国债逆回购，日常周末不算，但是日常周末包含节假日就算」**；
以及「长期提醒事件要有一个工作日、假期前 N 天的功能」「生日这种也要农历」。

调研（item 94）结论：三层同时断链 ——

1. 语言层：解析 100% 由 LLM 生成，注入上下文只有「当前时间 + 时区 + 星期」（无节假日/农历），
   所以「假期前 2 天」模型算不出；
2. 规则层：`payload.recurrence` 是**自由文本字符串**，全仓库**没有「算下一次触发时间」的引擎**，
   连「每天」都不会真的重复；
3. 数据层：零节假日 / 零农历数据与依赖。

## 1. 决策

### 1.1 铁律：模型只做语义分类，日期由纯函数算

LLM 背不出 2027 年的放假安排（更算不对调休与农历闰月）。因此：

- 新 schema 字段 `recurrence_rule` 只描述**语义**（频率 / 锚点 / 偏移 / 过滤 / 钟点 / 农历月日），
  不写具体日期；
- 服务端 `triage` 用 `@shiguang/core` 的 `applyRecurrenceRuleToPayload` **确定性重写
  `reminder_at`**（只保留模型给的钟点，日期以纯函数为准）——与 `time-normalize.ts` 对
  「口语钟点」的 D-3 归一完全同构；
- prompt 同时注入**紧凑的年度放假段摘要**（`buildHolidayContext`，如
  `2027-02-05~2027-02-13 春节；…`）让模型理解指代，但**明令禁止**它自己写假期日期。

### 1.2 规则 schema：新增 `payload.recurrence_rule`，`recurrence` 降级为文案

老数据零迁移：`recurrence`（string，LWW）保持原义，继续用于列表 chip / 检索；
新引擎**只认 `recurrence_rule`**（object|null，LWW，可空——**不进 `required`**），
不猜自然语言（老数据仍按既有语义：过期策略只 notify、不自动触发，UI 标注
「这是自然语言重复规则（老数据），暂不自动触发」）。

```jsonc
{
  "version": 1,
  "freq": "daily" | "workday" | "weekly" | "monthly" | "yearly" | "holiday" | "lunar",
  "interval": 1,                             // daily/weekly/monthly/yearly 的间隔
  "byWeekday": [1, 5],                       // weekly：0=周日…6=周六
  "byMonthDay": [15],                        // monthly/yearly（阳历）：1–31（超当月天数夹取到月末）
  "byMonth": 3,                              // yearly（阳历）：1–12
  "lunarMonth": 8, "lunarDay": 15,           // lunar：每年农历月日；lunarMonth 为空 = 每月农历日（初一/十五）
  "lunarLeap": "skip" | "keep",              // 闰月策略：闰月不算 / 该年有同名闰月也算一次
  "holidayAnchor": "before" | "after" | "on",// 法定假期前 / 后 / 当天
  "anchorPoint": "segmentStart" | "segmentEnd", // 以放假段首日/末日为锚（默认 before→首日、after→末日）
  "holidayNames": ["春节"],                  // null/省略 = 全部法定节假日段
  "offsetDays": 2,
  "offsetUnit": "day" | "workday",           // 自然日 / 工作日步进（补班日算工作日）
  "dayFilter": {                             // Owner 例外句的落点
    "skipWeekend": true,                     // 普通周末不算（跳过本次，不顺延）
    "keepIfLegalHoliday": true,              // 落点属法定节假日段 → 保留
    "skipMakeupWorkday": false,              // 调休补班日默认算工作日
    "workdayOnly": false                     // 只要工作日（含调休补班日）
  },
  "time": { "hour": 14, "minute": 30 },      // 本地钟点（触发 reminder_at 的时刻）
  "endsAt": "2027-12-31",                    // 或 null（不限）
  "text": "法定假期前2天 14:30（…）"          // 人类可读文案，由 describeRecurrenceRule 生成
}
```

**语义要点**

- 「假期前 N 天」默认**自然日**（`offsetUnit: "day"`）；Owner 要的「工作日」能力有两条路：
  `offsetUnit: "workday"`（从锚点按工作日步进，跳过周末与法定假日，**调休补班日算工作日**）
  或 `dayFilter.workdayOnly`（只保留落在工作日的结果）。`freq: "workday"` = 每个工作日都要。
- 落点被 `dayFilter` 排除 → **跳过本次**（不顺延），与「假期前 2 天」语义一致；下次再看下一个锚点。
- 多个假期段算出同一天 → 按日期**去重**，只触发一次。
- **未覆盖年份不静默**：`dayKind()` 对数据没覆盖的年份返回 `null`（不猜成普通周末）；
  `recurrenceDataWarning()` 给出「内置放假安排只覆盖 2004–2027 年…」，UI 用
  `data-recurrence-warning` 显式展示；`nextOccurrences` 只产出能算出的年份。

### 1.3 触发引擎：抄「联系人生日」范式，`due-reminders` 一行不改

```
daily-sweep（每日结算）
  └─ 对带 recurrence_rule 的 todo / event：
       derived = deriveRecurrenceReminderAt(payload, now, tz)
       （= nextOccurrence(rule, { now, graceMs: 24h }) → ISO 8601 带用户时区偏移）
       → 尊重 field_locks['payload.reminder_at']（human lock 不覆盖）
       → system op 写回 payload.reminder_at（reason: recurrence_reminder_derived）
due-reminders（ADR-015）
  └─ 照旧只看 reminder_at：到点响一次、`reminder_seen_v1` 幂等键 = reminder_at 逐字
     → 下一次 sweep 把 reminder_at 推到下一个 occurrence → 天然「每逢」且不重复响
```

- **24h 宽限（`RECURRENCE_REMINDER_GRACE_MS`）**：与 `due-reminders` 的 24h 静默窗口对齐。
  刚过去不到 24h 的 occurrence 仍算「这一次」，仍有机会补播；超过 24h → 推到下一次
  （旧 occurrence 彻底过期，ActivityLog 留痕 `recurrence_reminder_derived`）。
  **取舍**：不扩 `due-reminders` 的静默窗口（避免改动既有一次性提醒语义）；年度提醒若整整
  24h 都没打开应用会错过这一次，但详情页的「下次触发」始终显示正确值。
- **人改规则**：`src/App.tsx` 在 `applyHumanFieldPatch` 里对 `payload.recurrence_rule`
  用 **system op** 派生 `payload.reminder_at` 与 `payload.recurrence`（不给这两个字段加
  human lock，否则每日结算就不再滚动派生）。
- **兼容**：`expiry-policy.isRecurring` 判据扩为「`recurrence` 或 `recurrence_rule` 任一存在」；
  一次性待办/事件/账单提醒链路零改动。

### 1.4 数据源：方案 A（零新依赖，vendor 纯数据）

| 数据 | 来源 | 许可 | 体积 | 覆盖 |
| --- | --- | --- | --- | --- |
| 法定节假日 / 调休 / 补班 | `chinese-days@2.0.0` 的 `dist/chinese-days.json`（vendored 到 `packages/core/src/data/cn-holidays.json`） | MIT | 39KB（gzip ≈3.5KB） | **2004–2027**（上游 GitHub Action 每日抓官方公告自动 PR） |
| 农历（含闰月、缺日） | `solarlunar@3.1.0` 的 `lunarInfo` 表（1900–2100）内联进 `lunar-calendar.ts`，转换算法自写 | ISC | < 2KB（201 个 16 进制数） | **1900–2100** |

- 不加任何运行时依赖（`AGENTS.md` 零新依赖铁律），离线可用、可单测。
- **范围**：仅中国大陆法定节假日 + 调休（不含港澳台 / 节气）。
- 日历日按 Asia/Shanghai 的日历日理解（节假日是日历日概念，与用户时区无关）；
  触发钟点按**用户本地时区**落成 ISO 8601。
- **维护**：次年安排每年 11 月国务院办公厅公布；覆盖 `cn-holidays.json` 重新 vendor 即可，
  测试里有年度不变量断言（每年 ≥11 天法定假、1/1 与 10/1 必在假日、段序合法）兜底。
  未覆盖年份走 1.2 的显式提示（不静默不响）。

### 1.5 展示与编辑

- 待办页：桌面表格新增**「循环」列**（规则短标签 + `· 下次 MM-DD HH:mm`，`title` 给全文），
  移动端卡行第二行显示 `下次 MM-DD HH:mm` chip（`data-recurrence-chip`，**不隐藏**）。
- 详情页（todo / event）：`RecurrenceSummary` 专属区块 —— 规则文案、`下次触发`、
  未来 3 次触发（`日期 钟点 · 说明`）、数据覆盖提示、未覆盖年份警告、以及**结构化编辑**
  （频率 / 假期范围与锚点 / 偏移与单位 / 3 个过滤开关 / 农历月日与闰月策略 / 钟点 /
  停用循环 / 保存规则）。通用字段栈不再把 `recurrence_rule` 渲染成裸 JSON。
- 老数据（只有 `recurrence` 文本）：显示原文 + 「暂不自动触发」提示 + 可一键改成结构化规则。

## 2. 备选与取舍

| 备选 | 为什么没选 |
| --- | --- |
| 直接把 `chinese-days` / `lunar-javascript` 加为依赖 | 破零新依赖铁律；`lunar-javascript` 438KB 单文件（含八字/宜忌表，不可 tree-shake） |
| 把 `recurrence` 升级为 `string \| object` 联合类型 | 破坏存量字段类型与合并语义；新增字段可老数据零迁移 |
| 让 LLM 直接写「下次假期前 2 天」的日期 | 幻觉 + 不可复现（ADR-006 对相对时间已踩过同类坑，才有 `time-normalize`） |
| 用 RRULE 字符串（RFC 5545） | 表达不了「法定假期锚点 / 调休 / 农历 / 落点过滤」；引入 RRULE 解析库违背零依赖 |
| 在 `due-reminders` 内加循环语义 | 内核只认一次性 `reminder_at` 的设计很干净；改成「每日 sweep 派生」零改动复用 |
| 住宅日不覆盖年份时当普通周末猜 | 会静默算错（比如把 2028 春节前 2 天算成普通周五）→ 必须显式提示 |

## 3. 风险与边界（已知、接受）

1. **「假期前 N 天」口径**默认自然日（可切工作日步进）；落点被过滤 → 跳过本次，不顺延。
2. **连休**：中秋 + 国庆若被官方分成两段，两段各自算锚点；同一天只触发一次（去重）。
3. **调休补班日**算工作日（`dayKind = makeup_workday`），不是「周末」。
4. **数据年份边界**：2027-11 之后到 2028 公告前，2028 的 occurrence 算不出 → UI 显式警告。
5. **提醒补偿**：24h 宽限，超过则推到下一次（见 1.3 取舍）；无系统推送（ADR-015 产品取舍不变）。
6. **金融时点**：「国债逆回购」实际的交易所交易日 ≠ 工作日（调休补班日交易所不开市）。
   本 ADR 只解决**提醒**；若要「能操作时提醒」，需要单独的交易日历（已列为后续可选，未做）。
7. **`count`（最多触发 N 次）未实现**：只支持 `endsAt`。理由：需要持久化已触发计数，
   与「sweep 只派生 reminder_at、不写对象状态」的极简设计冲突；需求出现再加。
8. **跨时区**：节假日判断固定按中国日历日；用户时区只影响触发钟点。

## 4. 测试与验收

- 纯函数单测：`packages/core/src/recurrence.test.ts`（22 例：数据覆盖边界、2026 春节段与
  补班日、农历换算与官方假日数据互证、规则清洗、workday/weekly/monthly/yearly/daily、
  Owner 原句规则 3 次触发、周末落点保留/跳过、工作日步进跨补班日、workdayOnly、
  未覆盖年份警告、农历生日跨年、闰月 skip/keep、每月初一、24h 宽限派生、
  `applyRecurrenceRuleToPayload`、同日去重、全量假日段年度自检）。
- `packages/core/src/daily-sweep.test.ts` 新增 5 例（派生 / 幂等 / human lock / 滚动到下一次 /
  农历派生 / event 同源）。
- `server/ai/triage.test.ts` 新增 4 例（假期规则确定性重写、农历派生、非法规则不静默改写、
  `buildHolidayContext` 覆盖与未覆盖提示）；`server/ai/prompt.test.ts` 硬规则 1–18 连续。
- `src/utils/recurrenceDisplay.test.ts`（4 例）+ `src/utils/uiItem92.test.ts`（7 例契约断言）。
- 实测：`scripts/verify-item92-cdp.mjs`（独立端口 3242 + 隔离数据目录，见
  `docs/design/ui-item92-shots/VERIFY.md`）。
