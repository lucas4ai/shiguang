# ADR-008：AI 调试日志（用户输入 → AI 处理 → 用户反馈 → 可审计导出）

- 状态：Accepted（已实现；DB v6，本篇描述的契约与代码一致）
- 代码依据：`packages/core/src/{types,ai-debug-log,repository,spec-validation}.ts`、`src/adapters/indexeddb-repo.ts`、`src/utils/aiDebugLog.ts`、`src/components/shared/{Toast,DebugFeedbackPanel}.tsx`、`src/features/settings/AiDebugLogPanel.tsx`、`src/features/SettingsView.tsx`、`src/App.tsx`
- 关联：`docs/adr/004-ai-orchestration.md`（§6 30s 拒绝撤销、corrections 审计）、`docs/adr/006-assistant-multi-object.md`（候选注入）、`docs/adr/007-assistant-agent.md`（agent 执行链路）、`docs/api-contract.md`（导出形状）、`docs/schema-inventory.md`（store 清单）
- 日期：2026-12-25

---

## 0. 问题与目标（owner 原话）

> 「我希望先增加一个调试时候的日志情况；这些日志可以用来反馈问题所在；日志处理时候我可以做说明我发现的问题；后续上线了这个功能可以撤销掉或者直接关闭这个功能。我希望是我的输入、你的处理以及我的反馈，然后给我可以审计的地方」

即：AI 调试/反馈日志 = 一条「会话记录」：

```
用户输入（原文 + 作用域 + 上下文摘要）
  → 系统处理（意图/步骤/工具/写入对象/耗时/corrections/answer/错误）
    → 用户反馈（👍 还行 / 👎 不对 / 🤔 不确定 + 「我发现的问题…」）
      → 可查看 / 可导出（给开发或自己排查），且有开关（可关、上线可下线）
```

## 1. 决策

1. **独立 store，不入对象内核**：调试日志是旁路数据（可随时清空、可下线），不与
   七对象共享字段约束，因此单独建 `ai_debug_logs`（DB 版本 5 → **6**，
   `keyPath: 'log_id'`），类型放 `packages/core/src/types.ts`。
2. **一次提交 = 一条日志**：所有作用域提交路径（home/type/object/search、单轮
   triage、多步 agent、scope-command 命令处理器、本地确定性命令、历史重解析）
   结束时写一条 `AiDebugLog`；成功、失败、answer、corrections 都记录。
3. **反馈编辑即存**：三态 `verdict`（`ok`/`wrong`/`unsure`）+ `note` 文本域，
   点三态立即保存、说明文本随「保存反馈」保存；toast 与设置页共用同一个
   `DebugFeedbackPanel`，行为一致。
4. **拒绝 = 自动 wrong**：30s 撤销窗口内点「拒绝」时自动给该条日志写
   `feedback.verdict='wrong'`、`note='用户拒绝（30s 撤销）'`；用户已写 note 不覆盖。
5. **开关默认开**，双写持久化：localStorage（`shiguang_ai_debug_logs_enabled`，
   首屏同步读避免闪默认）+ IndexedDB meta `ai_debug_logs_enabled`（权威值）。
   关闭后**不写新日志，已有日志保留**（仍可查看/反馈/导出/清空）。
   上线要下线：把 `AI_DEBUG_LOGS_DEFAULT_ENABLED` 改 `false` 即可，零其它改动。
6. **导出两种通道**：设置页「导出 JSON」导出 `shiguang-ai-debug-log-v1` 专用包
   （含 schema 字段说明，方便开发直接读）；全量备份包（`ExportBundle`）可选带
   `ai_debug_logs?`（向后兼容，旧包缺失/空均合法）。
7. **体积可控**：`AI_DEBUG_LOG_LIMITS` —— input_text ≤ 4000、answer ≤ 2000、
   steps ≤ 40 条×160 字、corrections ≤ 20 条×160 字、note ≤ 2000；空集合一律
   丢弃（缺省 = 未记录，比空数组省字节）。

## 2. 数据模型

```ts
// packages/core/src/types.ts
export type DebugLogVerdict = 'ok' | 'wrong' | 'unsure';
export type AiDebugLogMode = 'triage' | 'agent' | 'scope-command' | 'local-command';

export interface AiDebugLog {
  log_id: string;
  created_at: string;
  mode: AiDebugLogMode;
  scope_kind: 'home' | 'type' | 'object' | 'search' | 'none';
  scope_label?: string;            // 「笔记 · 周会纪要」
  input_text: string;              // 截断 4000
  attachments?: number;
  context?: { candidates?: string[]; spec_urn?: string; object_id?: string };
  request?: { path: string; payload_chars?: number };
  response?: {
    provider?: string; model?: string; latency_ms?: number;
    answer?: string;               // 截断 2000
    steps?: string[];              // 摘要化 ≤40 条
    corrections?: string[];        // 客户端拒绝执行的 AI 声明（ADR-006 §2.5）
    error?: string;
  };
  result?: { created_ids?: string[]; updated_ids?: string[]; summary?: string };
  feedback?: { verdict?: DebugLogVerdict; note?: string; updated_at?: string };
  user_note_at_creation?: string;
}
```

Repository 接口新增（`packages/core/src/repository.ts`）：

- `putAiDebugLog(log)` / `listAiDebugLogs()`（时间倒序）/
  `deleteAiDebugLog(logId)` / `clearAiDebugLogs()`
- `updateAiDebugLogFeedback(logId, patch)`：read-modify-write，只合并本次给出的
  字段（`note: ''` = 用户主动清空说明；合并后为空则整块反馈删除）。

纯函数内核在 `packages/core/src/ai-debug-log.ts`：`buildAiDebugLog`（归一化 + 截断）、
`mergeFeedback` / `applyFeedbackToLog`（编辑即存）、`filterAiDebugLogs`（筛选）、
`summarizeAiDebugLog`（列表一行摘要）、`buildAiDebugLogExport`（带字段说明的导出包）。

## 3. 开关与生命周期

| 阶段 | 行为 |
| --- | --- |
| 开发/内测（现在） | 默认**开**；每次提交写一条 |
| 用户关闭 | 设置页开关即时生效；不写新行，旧行保留 |
| 清空 | 设置页「清空全部」（带确认）；行级删除按钮单删 |
| 上线下线 | `AI_DEBUG_LOGS_DEFAULT_ENABLED = false`（或发版 meta 覆盖），代码零改动 |
| 重新打开 | 旧行立即回到列表，不需要迁移 |

提交路径接入点（`src/App.tsx`）：

- `handleScopeSubmit`：入口创建 `createDebugLogRecorder({ enabled: debugLogsEnabled, ... })`，
  `notifyBatchOutcome` 先落日志（toast 需要日志 id 挂「反馈」按钮）再弹 toast；
  triage / agent / scope-command / local-command 四种模式分别 `setMode`；
  agent 端点不可用回退单轮 triage 时日志模式跟着改回；
  `catch` 里 `noteError` 保证失败也留痕。
- `handleReparseRaw`（历史重解析）：同样一个记录器，toast 带 `debugLogId`。
- `handleRejectToast`：写自动 `wrong` 反馈（不覆盖已写 note）。
- `handleSaveDebugFeedback` / `handleToastSaveFeedback`：编辑即存（共用
  `persistDebugFeedback`，保存后同步刷新设置页列表与已弹出 toast 的徽标）。

## 4. UI 入口

1. **toast「反馈」按钮**（`src/components/shared/Toast.tsx`）：AI 提交完成的 toast
   多一个「反馈」小按钮（`data-toast-feedback`），点开内嵌三态 + 说明面板；
   面板打开时倒计时暂停（不会写到一半被 30s 自动接受吃掉）。开关关闭时
   toast 不带 `debugLogId`，按钮不渲染。
2. **设置页 → AI 调试日志（开发/反馈）**（`src/features/settings/AiDebugLogPanel.tsx`）：
   开关 + 说明文案 + 导出 JSON / 刷新 / 清空全部（带确认）；筛选（全部 / 有反馈 /
   👎 不对 / 🤔 不确定 × 全部时间 / 今天 / 近 7 天）；列表（时间倒序：输入摘要 /
   处理摘要 / 反馈标记 / 单删）；点开详情四段：① 我的输入（作用域、附件、请求
   路径与体量、候选数）→ ② 系统处理（模式、provider/model/耗时、answer、steps、
   corrections、错误）→ ③ 写入对象（created/updated chips，点击跳对象详情，对象
   已删除时显示占位）→ ④ 我的反馈（三态 + 说明，编辑即存）。
3. **历史页**：重解析产生的日志同样进设置页列表（不单独加 tab，保持历史页轻）。

## 5. 反馈语义

- `ok` 还行：结果符合预期（快速正反馈，用于统计「AI 靠谱率」）。
- `wrong` 不对：结果有问题 —— 配合 note 说明「应该…」；拒绝撤销自动写入。
- `unsure` 不确定：说不清好坏（批量复盘时的「待定」桶）。
- 只写 note 不选态也合法（`describeFeedbackBadge` 显示「📝 有说明」）。

## 6. 导出与审计

- 设置页「导出 JSON」：

```jsonc
{
  "format": "shiguang-ai-debug-log-v1",
  "exported_at": "2026-12-25T00:00:00.000Z",
  "schema": {
    "store": "ai_debug_logs",
    "fields": { "input_text": "用户原始输入（截断 4000 字）", "…": "…" },
    "verdicts": { "ok": "还行", "wrong": "不对", "unsure": "不确定" },
    "limits": { "inputText": 4000, "answer": 2000, "steps": 40, "…": "…" }
  },
  "logs": [ /* 时间倒序，含 feedback */ ]
}
```

- 全量备份包 `ExportBundle.ai_debug_logs?`（可选）：`importBundle` 宽松校验 ——
  必须是数组（否则整包拒绝），行缺 `log_id` 时跳过该行不拖死导入；旧包无此
  字段完全兼容。

## 7. 隐私与边界

- 日志只存本机 IndexedDB，随导出动作离开设备；没有任何自动上报。
- `input_text` / `answer` 已截断；附件只记数量不记内容；候选只记 id。
- 清空是不可逆的（带确认文案「将删除 N 条日志」）。
- 与既有审计链路的关系：`RawEntry`（原文）/`ProcessingRun`（结构化产物）/
  `SyncOp`（字段级 OpLog）继续各司其职；`AiDebugLog` 是面向「用户看得懂、能写
  反馈、能一键导出」的会话级聚合视图，不替代它们。

## 8. 后续（非本期）

- 率先统计：按 verdict 聚合「AI 靠谱率」，按 mode/错误类型聚合失败分布。
- 反馈驱动回归集：`wrong` + note 的日志导出后可作为 triage prompt 改进的用例集。
- 日志上限与自动清理策略（例如保留最近 500 条）。
