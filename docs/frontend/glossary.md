# 拾光前端统一术语表（glossary）

> 由 `docs/frontend/grill-log.md` 拷问收敛后定稿；**所有前端文档、ADR、界面文案、代码标识符以本表为唯一拼写**。
> 规则：中文是界面文案（用户看到的词），英文是代码/契约标识符；两者冲突时以本表「界面文案」「代码标识符」两列为准。
> 基线：`src/features/*`、`src/components/**`、`packages/spec/schemas/*.v1.json`、`docs/object-ui-contract.md`、`docs/object-api-contract.md`。

## 1. 对象（Object）

| 英文标识符（`spec_urn`） | 界面文案（单数 / 复数） | 代码目录 | 禁用/别写 |
| --- | --- | --- | --- |
| `urn:shiguang:object:todo:1` | 待办 | `src/features/todo/**` | todo 对象、任务（与 task 混淆）、待办事项 |
| `urn:shiguang:object:note:1` | 笔记 | `src/features/note/**`、`NotesView.tsx` | note 对象、文档 |
| `urn:shiguang:object:media:1` | 视觉 | `src/features/media/**` | 媒体、图片（含音频/视频） |
| `urn:shiguang:object:idea:1` | 灵感 | `src/features/idea/**` | 想法、idea 卡片 |
| `urn:shiguang:object:task:1` | 任务 | `src/features/task/**` | 长任务、AI 任务（`tags:'AI 任务'` 是标签，不是类型名） |
| `urn:shiguang:object:clip:1` | 剪藏 | `src/features/clip/**` | 网页收藏、书签 |
| `urn:shiguang:object:bill:1` | 账单 | `src/features/bill/**` | 订阅、记账条目 |
| `urn:shiguang:object:event:1` | 日程 | `src/features/event/**` | 事件、日历项（「事件」只用于记录日历上的一条） |
| `urn:shiguang:object:contact:1` | 联系人 | `src/features/contact/**` | 名片、联络人 |
| 自定义 `custom_specs` | 自定义对象 | `src/features/custom/**` | 配方对象、Generic 对象 |

统一集合称谓：**9 内置对象 + 自定义对象**（共 10 类）。「对象」永远指 ShiguangObject，不指 DOM 对象。

## 2. 视图（View）

| 英文 id | 界面文案 | 图标语义 | 出现对象 |
| --- | --- | --- | --- |
| `list` | 列表 | 列表 | todo / note / idea / task / clip / event / custom |
| `board` | 看板 | 列 | todo / task |
| `calendar` | 日历 | 日历 | todo / event（共享 `Calendar`，内部「月 / 周」两档） |
| `grid` | 网格 | 网格 | media |
| `timeline` | 时间线 | 时间轴 | media |
| `cards` | 卡片 / 卡片流 | 卡片 | clip（卡片）/ idea（卡片流） |
| `table` | 表格 | 表格 | custom（note 表格视图已砍，见 matrix §3.3-1） |

- 持久化键：`shiguang_view_<specUrn>`；排序 `shiguang_sort_<specUrn>`；筛选 `shiguang_<spec>_*`。
- 「**视图条**」= `ViewSwitcher`；「**筛选条**」= `UnderlineTabBar`；二者不可互换称谓。
- 「**月 / 周**」是日历视图内部的**档**，不是视图（不占视图条，不进 URL/持久化）。

## 3. 槽位（Slot，列表页固定顺序 S1–S6）

| 编号 | 名称 | 组件 | 约束 |
| --- | --- | --- | --- |
| S1 | 页头 | `ObjectPageHeader` | 图标 + 标题 + 主维度一句 + 计数 + 右上「新建X」 |
| S1.5 | 摘要槽 | `HeaderStrip` | **只有非零事实才渲染**，不占位，`role="status"` |
| S2 | 视图条 | `ViewSwitcher`（+ `rightSlot` 排序） | 页头正下方，禁止塞进页头 `actions` |
| S3 | 筛选条 | `UnderlineTabBar`（+ `rightSlot` 搜索 / ≤1 旋钮） | 全产品唯一筛选控件形态 |
| S4 | 计数行 | 纯文本 | `共 N 条 · 当前显示 M 条` |
| S5 | 内容区 | `flex-1 min-h-0 overflow-y-auto` | **唯一滚动容器** |
| S6 | composer | `ScopeComposer`（`shrink-0`） | 恒底、不 sticky、不用 `pb-28` |

详情页统一外壳：**`DetailScaffold`**（返回栏 + 标题 + 操作条固定 → 内容区滚动 → S6）。

## 4. 动词（Verb）

| 中文（界面） | 英文标识符/概念 | 位置 | 语义约束 |
| --- | --- | --- | --- |
| 记下 | `capture` / `submit` | S6 composer 提交键 | 提交中「记下中…」+ `aria-busy`；Enter 提交、Shift+Enter 换行 |
| 查看 | `view` / `openObjectById` | 结果条、依据行 | 只关本行、不自动跳转 |
| 拒绝 | `reject` / UndoBatch rollback | 结果条整批，30s 窗口 | 不叫「撤销」「取消」；键盘等价 `⌘/Ctrl+Z` |
| 撤回 | `rollback`（日志/文案） | 拒绝成功后的回执 | 「已撤回这一批，共 N 格」 |
| 设提醒 | `reminder_at` / `set_reminder` | 详情操作条 + composer | 无 `reminder_at` 类型（media/clip）必须显式说明不支持 |
| 改状态 | `setStatus` | 详情操作条 + composer | 各对象 enum 见 §5 |
| 转类型 | `convert` | 详情「更多」 | 目标限 9 内置 + 已注册自定义 spec（C5 两段式） |
| 合并 | `merge` | 命令层 + 详情「更多」 | AI 不可调用；两段式确认 |
| 删除 / 恢复 | `soft delete` / `restore` | 操作条 / 回收站 | 软删 = 墓碑；30 天内可恢复；彻底抹除需二次确认 |
| 授权 / 批准 | `approve` | 任务详情操作条 | 文案「批准并继续执行」（有可执行计划） |
| 取消授权 | `cancel` | 任务详情操作条 | 「取消」；写 `status:'failed'` + `error_message:'用户取消'` |
| 加摘录 / 标记已回看 / 标记已付 | 「标记…」 | 操作条 + composer | 名词取自主流，动作由 AI 或一句话完成 |

## 5. 状态（State）

| 对象 | 状态 enum（英） | 界面中文 |
| --- | --- | --- |
| 待办 todo | `open` / `in_progress` / `done` / `cancelled` | 未开始 / 进行中 / 已完成 / 已取消 |
| 笔记 note | `draft` / `writing` / `done` / `archived` | 草稿 / 撰写中 / 定稿 / 已归档 |
| 日程 event | `scheduled` / `in_progress` / `done` / `cancelled` | 已安排 / 进行中 / 已完成 / 已取消 |
| 灵感 idea | `spark` / `growing` / `ready` / `archived` | 火花 / 孵化中 / 可立项 / 已归档 |
| 任务 task | `queued` / `awaiting_approval` / `running` / `completed` / `failed` | 排队中 / 待授权 / 执行中 / 已完成 / 失败 |
| 账单 bill | `unpaid` / `paid` / `cancelled` | 未付 / 已付 / 已取消 |
| 联系人 contact | `active` / `archived` | 活跃 / 已归档 |
| 视觉 media / 剪藏 clip | 无 `status` 枚举 | 用 `reviewed_at` 派生「已回看 / 未回看」；clip 另有「已存档 / 仅链接」 |

任务权限 `permission_scope`：`local_read` 只读本机 / `local_write` 可写本机 / `network` 受控联网 / `exec`（Agent v1 不开放）。
撤销窗口：`UNDO_WINDOW_MS = 30_000`，界面文案「剩余 29s 可拒绝」。

## 6. 能力名（Capability）

| 中文 | 英文/代码 | 文件落点 |
| --- | --- | --- |
| 分流 | triage | `server/ai/triage.ts`、`server/ai/app.ts:380` |
| 观察回路 | agent loop（Plan→Act→Observe） | `src/utils/agentOrchestrator.ts:1087`（3 轮 / 5 步 / 90s） |
| 依据 | citations | `src/utils/answerDisplay.ts:25`、`docs/adr/011-qa-citations.md` |
| 只读红线 | read-only red line（回答不写对象） | `docs/adr/011-qa-citations.md` §4 |
| 到点提醒 | due reminders | `src/utils/dueReminders.ts:186`（客户端 `runDueReminderPass`）、`packages/core/src/due-reminders.ts:167`（纯函数 `collectDueReminders`） |
| 每日结算 | daily sweep | `src/utils/dailySweep.ts:86`、`server/repo` 扫描 |
| 受控抓取 | controlled fetch（`fetch_page`） | `server/ai/fetch-page.ts:55`、`docs/adr/013-controlled-fetch.md` |
| 偏好学习 / 提炼 | preference learning / distill | `server/ai/preferences.ts:80`、`PreferenceLearningPanel.tsx` |
| AI 调试日志 | ai debug log | `src/components/settings/AiDebugLogPanel.tsx`、`server/repo/routes.ts:910` |
| 文档解析 | doc parse | `src/services/docParseClient.ts:43`、`POST /api/doc/parse` |
| 派生状态健康 | repo health | `GET /api/repo/health`（`server/repo/routes.ts:331`） |
| 重建中 | rebuilding | 响应头 `X-Repo-Rebuilding`（`server/repo/routes.ts:1073`） |
| 附件存储 | blob store（local / s3） | `server/repo/blob-store.ts:63`、`engine.ts:265` |
| 回收站 | trash / restore | `SettingsView.tsx:373`（P1 迁到侧栏「工具」） |

## 7. 首页与结果区术语

| 术语 | 含义 | 归属 |
| --- | --- | --- |
| 三秒面板 | 首页三区：**今天要处理的** / **刚刚替你处理好的** / **你随时能问** | D1、`experience-architecture.md` §1 |
| 今天要处理的 | 待办逾期·今日、当日日程、到点提醒、待扣账单，限额 3 行 | 首页三秒面板区 1 |
| 刚刚替你处理好的 | 每日结算摘要 + 最近结果（只展示已接受事实） | 区 2 |
| 你随时能问 | composer + ≤4 个 chip（`getComposerSuggestions`） | 区 3 |
| 今日推进 | 提醒/结算合并后的单一「可确认」结果行 | 结果区（P1-2） |
| 落点 | composer 当前作用域的**界面文案**（全部 / 当前类型 / 当前对象） | `ScopeComposer` 文案 |
| 作用域 scope | 代码与契约层概念：`home` / `type` / `object` / `search` | `ScopeComposerScope` |
| 结果条 | 一次提交的分组结果（新增 / 更新 / 删除 / 到点提醒） | `toastState.ts:23` |
| 依据卡 | 回答卡下半区「依据 N 条」+ 证据行 | `App.tsx:4467`（P0/P1 升级） |
| 空态 / 降级 / 静默失败 | 空态 = 无数据邀请句；降级 = 能力受损但可用（须可见）；静默失败 = **禁止** | 全局文案规范 |

## 8. 光格视觉 token 名

`canvas` 纸面 / `surface` 格纸 / `ink` 墨 / `light` 拾光金 / `rule` 灰线 / `quiet` 次墨；圆角三级 **格 2px / 控件 6px / 输入框 12px**；边界 `border 1px solid rule`；动效基调 `340ms cubic-bezier(0.16,1,0.3,1)`；语义动效三选一（新落格金边 1.2s / 回滚翻面 / 到期归档）。禁 `box-shadow` 抬升、禁渐变装饰、禁 ALL-CAPS eyebrow。

## 9. 文档间拼写一致性红线

1. `runDueReminderPass`（客户端）与 `collectDueReminders`（core 纯函数）**不可混写**；曾出现「`collectDueReminders`（`src/utils/dueReminders.ts:186`）」错引，已在 `experience-architecture.md:22` 修正。
2. 「依据」不写「引用」「来源」「证据区」；「拒绝」不写「撤销」（`⌘Z` 是键位，动作名仍叫「拒绝」）。
3. 「落点」（UI）与「作用域 scope」（代码）并存，禁止用「锁定」（契约已废止「作用域锁定」措辞）。
4. 快捷键写 `⌘/Ctrl+K`、`⌘/Ctrl+Z`、`⌘/Ctrl+B`（侧栏折叠专用）、`V`（视图切换）、`Enter`（提交）、`Shift+Enter`（换行）、`Esc`、`/`、`N`、`T`、`?`。
5. 文件落点必须带目录（`src/services/docParseClient.ts`，不是 `docParseClient.ts`）；行号以本表校验后的为准。
