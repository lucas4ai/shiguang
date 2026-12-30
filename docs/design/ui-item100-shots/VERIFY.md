# item 100 + Owner 澄清实测验收：日历工具（in-app agent）+ 长期循环落日程 event

- 环境：独立端口 **3242**（不触碰 3000）、隔离数据目录 `SHIGUANG_DATA_DIR=%TEMP%/sg-item100-data2`、
  `NODE_ENV=production node server.js`（`pnpm build` 产物）+ headless Chrome（PC 1440×900 / 移动 390×844）
- 脚本：`npx tsx scripts/verify-item100-cdp.mjs --base-url http://127.0.0.1:3242 --out docs/design/ui-item100-shots`
- 证据：`docs/design/ui-item100-shots/metrics.json` + 本目录 7 张截图

## 为什么这样测

沙箱无 AI 密钥（`/api/health` → `hasBuiltinAI:false`），无法现场调真实 LLM。因此分两条：

1. **日历工具（item 100）**：脚本内直接 `import` `packages/core/src/calendar-tools.ts` 的
   `runCalendarTool` 跑真实入参 → 出参（与客户端编排器调用的是**同一个**函数），结果写进
   `metrics.json.checks.calendarTools`（见下）。
2. **长期循环落 event（Owner 澄清）**：用 `POST /api/repo/objects` 播种「triage/agent 落库后的形态」
   （2 条带 `recurrence_rule` 的 **event** + 1 条带 `due_at` 的短期 **todo**），打开真实应用验证
   每日结算派生、列表/详情展示、编辑派生、不归档。**没有 AI 密钥，因此「模型把长期循环错分到 todo →
   确定性改判 event」这条由纯函数测试覆盖**（`server/ai/triage.test.ts` 的 `sanitizeItems` 改判用例、
   `src/utils/agentOrchestrator.test.ts` 的 `create_object` 改判用例、`packages/core/src/long-term-recurrence.test.ts`）。

## 1. 日历工具调用示例（入参 → 出参，`metrics.json.checks.calendarTools`）

| 工具 | 入参 | ok | 摘要（observation，≤600 字） |
| --- | --- | --- | --- |
| `holiday_calendar` | `{date:'2026-02-17'}` | ✅ | 2026-02-17（星期二）是法定节假日；属于「春节」假期段 2026-02-15~2026-02-23；数据范围 2004–2027 |
| `holiday_calendar` | `{year:2027}` | ✅ | 2027 年法定节假日 7 段共 29 天：元旦 01-01~01-03…国庆节 10-01~10-07；调休补班日 3 天…（数据范围 2004–2027） |
| `lunar_info` | `{date:'2026-09-25'}` | ✅ | 2026-09-25 是 农历八月十五（中秋节）；农历 2026 年闰月：无 |
| `lunar_convert` | `{lunar_year:2027,lunar_month:8,lunar_day:15}` | ✅ | 农历八月十五（农历 2027 年）= 公历 2027-09-15（星期三），中秋节 |
| `recurrence_next` | `{rule: Owner 规则, count:3, now:'2026-12-30T01:00:00Z'}` | ✅ | 规则「法定假期前2天 14:30（跳过普通周末，落在法定节假日内的周末保留）」未来 3 次：2026-12-30 14:30 元旦前2天；2027-02-03 14:30 春节前2天；2027-04-01 14:30 清明前2天 |
| `recurrence_next` | `{text:'每年农历八月十五 9点', count:2, now:…}` | ✅ | 规则「农历八月十五 09:00」未来 2 次：2027-09-15 09:00 农历八月十五；2028-10-03 09:00 农历八月十五 |
| `holiday_calendar` | `{date:'2028-01-01'}` | ❌ | 2028-01-01：内置放假数据只覆盖 2004–2027 年，2028 年未收录（无法判断是否节假日/工作日）→ 编排器记 correction 并把该摘要回传模型（不猜） |

出参 `data` 里另含 `day_kind` / `holiday_segment` / `lunar{...}` / `occurrences[{at,date,label}]` /
`warning` / `data_range` 等结构化字段（由 `calendar-tools.test.ts` 12 例断言）。

## 2. 长期循环落日程 event（`metrics.json.checks.derivedObjects`）

播种 2 条 event（`start_at` 新鲜/过去）+ 1 条短期 todo，页面启动时每日结算派生：

| object_id | 期望落点 | 打开页面后（回查 API） |
| --- | --- | --- |
| `obj_item100_holiday_event`（节假日循环） | **event** | `spec_urn=event`, `status=scheduled`（**过去 start_at 2025-09-29 没被 event_ended 归档**）, `start_at` 与 `reminder_at` 都被滚到 `2026-12-30T14:30:00+08:00`（元旦前 2 天） |
| `obj_item100_lunar_event`（农历生日） | **event** | `spec_urn=event`, `status=scheduled`, `start_at` = `reminder_at` = `2027-09-15T09:00:00+08:00`（农历八月十五） |
| `obj_item100_short_todo`（每天 20:00 + `due_at`） | **todo** | `spec_urn=todo`, `status=open`, `reminder_at=2026-12-30T20:00:00+08:00`（短期循环留在待办） |

## 3. 界面证据（截图）

| 截图 | 看到什么 |
| --- | --- |
| `desktop-1440-event-list.png` | 日程表格：标题 / 日程状态（已安排）/ **时间**（14:30、09:00 —— 已钉到下一次触发）/ **重复规则列**：`法定假期前2天 · 下次 2027-02-03 14:30`、`农历八月十五 · 下次 2027-09-15 09:00`；右下 toast「更新 3: 日程「循环提醒已重算到下一次」…」 |
| `desktop-1440-event-detail-owner-rule.png` | 日程详情右侧栏：`RecurrenceSummary` 显示规则文案 + `下次触发：2027-02-03 14:30` + 未来 3 次（春节前2天 / 清明前2天 / 劳动节前2天）+ 数据覆盖提示 + 「改规则」；开始时间 / 提醒时间自动填 `2026/12/30 14:30` |
| `desktop-1440-event-detail-lunar-rule.png` | 农历生日日程：`农历八月十五 09:00` → 下次 `2027-09-15` / `2028-10-03` / `2029-09-22` |
| `desktop-1440-rule-editor.png` | 日程侧结构化编辑器（频率 / 假期范围与锚点 / 偏移单位 / 3 个过滤开关 / 农历月日与闰月 / 钟点 / 停用循环 / 保存规则） |
| `desktop-1440-after-rule-edit.png` | 编辑「改规则 → 勾上每月 → 保存规则」后：`recurrence_rule={freq:'lunar', lunarMonth:null, lunarDay:15}`、`recurrence=农历每月十五 09:00`、`reminder_at` 与 `start_at` 都变成 `2027-01-22T09:00:00+08:00`（下一个农历十五），`field_locks` 只有 `payload.recurrence_rule`（reminder_at/start_at 仍是 system 派生，每日结算能继续滚） |
| `mobile-390-event-list.png` | 移动端日程卡：每张都带 `下次 2027-02-03 14:30` / `下次 2027-09-15 09:00` chip（`mobileRowChips` 全部 `visible: true`） |
| `mobile-390-event-detail.png` | 移动端日程详情 Sheet 完整显示 RecurrenceSummary（规则 + 下次触发 + 未来 3 次 + 数据覆盖 + 改规则） |

`metrics.json.checks` 里对应的量化断言：`desktopEventRowChips`、`ownerRuleSummary`、`lunarRuleSummary`、
`editor.hasEditor=true`、`mobileRowChips`、`mobileSummary.found=true`、`ruleEdit={opened,toggled,saved:true}`、
`ruleEditResult`（见上）、`derivedObjects`。

## 4. 测试覆盖（`pnpm check` 全绿）

见 `docs/adr/023-holiday-lunar-recurrence.md` 末尾「测试与验收」与 `docs/adr/007-assistant-agent.md` §9。
本轮新增纯函数/结构测试：`calendar-tools.test.ts`(12)、`long-term-recurrence.test.ts`(5)、
`agent-tools.test.ts`(+2)、`triage.test.ts`(+3)、`prompt.test.ts`(+2)、`agent.test.ts`(+1)、
`agentOrchestrator.test.ts`(+3)、`uiItem100.test.ts`(4)、`daily-sweep.test.ts`(+2)。
