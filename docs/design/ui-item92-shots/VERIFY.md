# item 92 / ADR-023 实测验收：节假日 / 工作日 / 农历感知的长期提醒

- 环境：独立端口 **3242**（不触碰 3000 预览）、隔离数据目录 `SHIGUANG_DATA_DIR=%TEMP%/sg-item92-data5`、
  `NODE_ENV=production node server.js`（`pnpm build` 产物）+ headless Chrome（PC 1440×900 / 移动 390×844）
- 脚本：`scripts/verify-item92-cdp.mjs`（无依赖 CDP，`--base-url http://127.0.0.1:3242 --out docs/design/ui-item92-shots`）
- 指标：`docs/design/ui-item92-shots/metrics.json`
- 截图：本目录 8 张

## 为什么这样测

沙箱里没有 AI 密钥（`/api/health` → `hasBuiltinAI:false`、`hasCustomAIKey:false`），无法现场调真实
triage。因此采用**等价落库**：用 `POST /api/repo/objects` 播种「服务端 triage 落库后的形态」——
todo 带 `recurrence_rule` 与 `recurrence` 文案、`reminder_at: null`（等每日结算派生）。
这样验证的是**真实运行的应用**（每日结算 → 派生 `reminder_at` → 到点提醒 toast → UI 展示/编辑），
只是把「AI 语义分类」那一步用已通过单测的等价输出代替；triage 的确定性重写本身由
`server/ai/triage.test.ts` 的 4 个纯函数用例覆盖。

## 播种数据（5 条 todo）

| object_id | 规则 | 期望 |
| --- | --- | --- |
| `obj_item92_inverse_repo` | Owner 原句：`holiday` 前 2 天 14:30 + `skipWeekend` + `keepIfLegalHoliday` | 下次 2027-02-03 14:30（春节前 2 天），其后 清明前 2 天 / 劳动节前 2 天 |
| `obj_item92_lunar_birthday` | `lunar` 八月十五 09:00（`lunarLeap: skip`） | 2027-09-15 09:00 → 2028-10-03 → 2029-09-22 |
| `obj_item92_workday_standup` | `workday` 09:30 | 每个工作日 09:30（跳过元旦/周末，补班日算工作日） |
| `obj_item92_due_soon` | `daily` 当前时刻 +75s | 到点提醒 toast（验证「规则派生的提醒真的响」） |
| `obj_item92_legacy` | 老数据只有 `recurrence: "每天"` | 不自动触发，UI 标「老数据」并显示原文 |

## 实测结果（来自 `metrics.json`）

1. **启动每日结算派生 `reminder_at`（P1 端到端）** — 回查 `/api/repo/objects`：

   | object_id | 派生出的 `reminder_at` |
   | --- | --- |
   | `obj_item92_inverse_repo` | `2026-12-30T14:30:00+08:00`（元旦 2027-01-01 前 2 天） |
   | `obj_item92_lunar_birthday` | `2027-09-15T09:00:00+08:00`（农历八月十五） |
   | `obj_item92_workday_standup` | `2026-12-30T09:30:00+08:00` |
   | `obj_item92_due_soon` | `2026-12-30T15:57:00+08:00` |
   | `obj_item92_legacy` | `null`（老数据不猜） |

   同时弹「更新 4: 待办「循环提醒已重算到下一次」…」汇总 toast（见 `desktop-1440-todo-list.png` 右下）。

2. **到点提醒真的响一次**（`dueReminderToast`，`desktop-1440-due-reminder-toast.png`）：
   `提醒 2/3：待办「提醒：待办「每工作日站会复盘」已到提醒时间」、待办「提醒：待办「国债逆回购」已到提醒时间」…`
   — 即 24h 宽限内刚过去的 occurrence（国债逆回购 14:30、站会 09:30）与准点的 daily occurrence
   一起被 `due-reminders` 正常触发并 ack（`reminder_seen_v1` 记录三条 identity）。

3. **桌面待办表格新增「重复规则」列**（`desktop-1440-todo-list.png`，`desktopRowChips`）：
   `法定假期前2天 · 下次 2027-02-03 14:30` / `农历八月十五 · 下次 2027-09-15 09:00` /
   `每个工作日 · 下次 12-31 09:30` / `每天 · 下次 12-30 15:57` / `每天`（老数据）。
   hover 的 `title` 给完整文案 + `下次触发`。

4. **详情页 RecurrenceSummary**（`desktop-1440-detail-owner-rule.png` / `desktop-1440-detail-lunar-rule.png`）：

   ```
   法定假期前2天 14:30（跳过普通周末，落在法定节假日内的周末保留）
   下次触发：2027-02-03 14:30
   2027-02-03 14:30 · 春节前2天
   2027-04-01 14:30 · 清明前2天
   2027-04-29 14:30 · 劳动节前2天
   法定节假日数据：中国大陆 2004–2027 年（含调休补班日）
   ```
   农历那条：`农历八月十五 09:00` → `2027-09-15` / `2028-10-03` / `2029-09-22`（跨年 + 农历换算正确）。
   详情页的「提醒」字段也被每日结算填成了 `2026/12/30 14:30`。

5. **规则编辑器**（`desktop-1440-rule-editor.png`）：频率下拉（节假日锚点 / 工作日 / 农历 / 每周 /
   每月 / 每年 / 每天）+ 假期范围 + 前/后/当天 + 偏移 N + 自然日/工作日 + 3 个过滤开关 +
   农历月日与闰月策略 + 钟点 + 停用循环 / 保存规则。

6. **移动端（390×844）**（`mobile-390-todo-list.png` / `mobile-390-detail-owner-rule.png`，
   `mobileRowChips` / `mobileSummary`）：每张待办卡第二行都有 `下次 2027-02-03 14:30` chip
   （5 条全部 `visible: true`），详情 Sheet 完整显示规则文案 + 下次触发 + 未来 3 次 + 数据覆盖提示 + 「改规则」。

7. **结构化编辑 → system op 派生**（`desktop-1440-after-rule-edit.png`，`ruleEdit` / `ruleEditResult`）：
   在详情里点「改规则」→ 勾上「每月」→ 保存规则，回查对象得：

   ```json
   recurrence_rule = {"version":1,"freq":"lunar","interval":1,"time":{"hour":9,"minute":0},
                      "lunarMonth":null,"lunarDay":15,"lunarLeap":"skip"}
   recurrence      = "农历每月十五 09:00"
   reminder_at     = "2027-01-22T09:00:00+08:00"      // 下一个农历十五（2027-01-08 腊月初一 → 十五 = 01-22）
   field_locks     = ["payload.recurrence_rule"]        // 只有规则被 human lock；reminder_at 仍是 system 派生
   ```

   → 证明「人改规则 → `recurrence` 文案与 `reminder_at` 由 system op 派生、且不给 `reminder_at` 加
   human lock」这条链路真的通（否则每日结算就不会再滚动派生提醒）。本轮截图里该对象已从「每年农历八月十五」
   变成「农历每月十五」。

## 未在本次实测覆盖（由单测覆盖）

- 真实 LLM triage 端到端（无密钥；`server/ai/triage.test.ts` 覆盖 `sanitizeItems` 的确定性重写 +
  `buildHolidayContext`；`prompt.test.ts` 覆盖硬规则 1–18 连续与契约）。
- 2028+ 未覆盖年份的 UI 警告（单测 `recurrenceDisplay.test.ts` 断言 `warning` 文案；
  实测页面时间固定在 2026-12-30）。

## 观察到的小问题（非本任务引入）

- 多条 line 的**到点提醒 toast** 在 1440×900 底部会被视口下沿截掉一点（既有 toast 布局，
  ADR-015 引入）；单行 toast（每日结算汇总）不受影响。记录备查，未在本任务改动共享 toast 布局。
