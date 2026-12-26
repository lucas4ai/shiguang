# 拾光 · 后端能力 ↔ 前端入口匹配度核查

> 基线：`7de591c`（本 worktree HEAD）。范围：`server/ai/*`、`server/repo/*`、`server/clip/*`、`server/doc/*`、`packages/core/src/*`、`src/**`。
> 口径：每条能力 = 一行；状态定义 ——
> ✅ 已接通（UI 入口 + 正确调用 + 状态反馈）｜⚠️ 部分接通（有调用但缺反馈/入口/作用域/字段）｜
> ❌ 未接通（后端有、前端无任何入口）｜🔁 失配（前端承诺/行为与后端契约不一致）。
> 计数：A8 + B13 + C16 + D6 + E17 + F5 = **65 行**；§6（68 findings 关联项 7 条：1✅ 6❌）单独核对、**不计入分母**。
> 复核：`grep -rn "repository.health\|\.health()" src --include=*.ts --include=*.tsx | grep -v test` → 0 命中；`grep -rn "onCancelTask" src/App.tsx` → 0 命中；`grep -rn "blob_store" src/adapters/http-repo.ts` → 0 命中。

## 1. 总览表（后端能力 → 前端状态 → 证据 → 结论）

### A. 输入管线（8 条：7✅ 1⚠️）

| # | 后端能力（证据） | 前端入口（证据） | 状态与结论 |
| --- | --- | --- | --- |
| A1 | `POST /api/ai/triage`（`server/ai/app.ts:380`） | `CaptureComposer` 提交 → `src/App.tsx:1548` | ✅ 文字输入 → triage 分流正常 |
| A2 | `POST /api/ai/transcribe/stream` SSE（`server/ai/app.ts:304`） | `src/services/aiClient.ts:157`；`CaptureComposer.tsx:536` 实时叠加 | ✅ 语音转文字已接通 |
| A3 | 录音 Blob 归档（`src/utils/crypto.ts:58`） | `CaptureComposer.tsx:551-603`（录像/录音 → 附件） | ✅ 录音作为音频附件归档 |
| A4 | `attachments[].data_url`（`server/ai/app.ts:380`；形状清洗 `server/ai/triage.ts:34-65`，JSON 10MB） | `CaptureComposer.tsx:408/424`；`MediaDetail.tsx:74` | ✅ 图片/视频/音频附件 + 预览 |
| A5 | `POST /api/doc/parse`（`server/doc/routes.ts:274`） | `CaptureComposer.tsx:448-456`（`void parseDoc().catch(()=>undefined)`） | ⚠️ 解析失败静默、无「未解析」徽标/重试 |
| A6 | `GET /api/doc/preview/:blob_id`（`server/doc/routes.ts:308`） | `docParseClient.ts:92` → `DocPreviewModal.tsx:20`；`CaptureComposer.tsx:1441`、`MediaDetail.tsx:278` | ✅ 在线阅读（全屏/新窗口/原件） |
| A7 | `POST /api/clip/capture`（`server/clip/routes.ts:57`） | `clip/scopeHandler.ts:102`；`ClipDetailView.tsx:112`；`App.tsx:3745`（AI 新建 clip 补抓） | ✅ 剪藏抓取 + 重新抓取 |
| A8 | 附件/URL 校验与降级（`src/utils/dropFormats.ts:104`） | `CaptureComposer.tsx:429-471` 拖拽 URL/文本 | ✅ 拖拽兜底已接通 |

### B. 九对象 + 自定义对象（13 条：13✅）

| # | 后端能力（证据） | 前端入口（证据） | 状态与结论 |
| --- | --- | --- | --- |
| B1 | 9 内置 spec + 自定义契约（`packages/spec/schemas/*.json`） | `ObjectFormModal.tsx:24`；`SchemaPayloadForm.tsx:21`；`ObjectWorkspace.tsx:90-112` | ✅ 新建/编辑表单覆盖 9 类 + 自定义 |
| B2 | 软删墓碑（`server/repo/routes.ts:361` `include_deleted`） | `ObjectWorkspace.tsx:935-964`（`App.tsx:4531-4540` 传入 `onDelete`）；`ObjectCard.tsx:437-446`；`App.tsx:4235` | ✅ 删除（软删） |
| B3 | `buildRestoreOp` + `PUT /objects/:id` | `SettingsView.tsx:373-397`；`App.tsx:4242` | ✅ 回收站墓碑列表 + 恢复 |
| B4 | `purgeBlob` + `purged_at`（`App.tsx:4275-4297`） | `ObjectMetaPanel.tsx:541-593`（UI-only 彻底抹除） | ✅ 抹除（AI 不可调用） |
| B5 | 转类型（`objectCommands.ts:186-295` `parseConvertCommand`） | `scopeActions.ts:810`、`objectCommands.ts:585-599` | ✅ 确定性命令「转成 X」 |
| B6 | 合并/去重（`objectCommands.ts:320-455`） | `objectCommands.ts:545-567`；`App.tsx:4185` `mergeObjects` | ✅ 合并/去重命令 + 冲突提示 |
| B7 | 9 spec `scopeHandler` + `parseLocalObjectCommand` | `App.tsx:191-193`、`:3328`、`:3354`；`todo/note/media/idea/task/clip/bill/event/contact` scopeHandler | ✅ 确定性命令层已接通 |
| B8 | `field_locks`（`packages/core/src/sync-merge.ts`） | `ObjectMetaPanel.tsx:306-330`；`SchemaPayloadForm.tsx:86`；`ObjectCard.tsx:120-126`；`App.tsx:4030` | ✅ 字段锁展示 + 解锁 |
| B9 | `writeReferenceRelations`（`App.tsx:1043`） | `CaptureComposer.tsx:932`（@ 弹层）；`mentionSegments.ts` chip | ✅ @引用已接通 |
| B10 | `parseWikiLinks`/`matchWikiLinkToNotes`（`packages/core/src/object-references.ts:97,112`） | `App.tsx:3641-3660`；`ObjectMetaPanel.tsx:421-455` | ✅ `[[双链]]` 写 references + 引用区展示 |
| B11 | `relations` 路由（`server/repo/routes.ts:558-583`） | `ObjectMetaPanel.tsx:421-470`；`EventAttendeeSection.tsx:41`；`App.tsx:1347` | ✅ relations 展示 + attendee 增删 |
| B12 | `custom-specs`（`server/repo/routes.ts:957-975`） | `CustomObjectPanel.tsx:21`；`App.tsx:4392/4406`；`SchemaPayloadForm.tsx:47` | ✅ 自定义配方 CRUD + 未知 spec 只读降级 |
| B13 | `meta.intent_rules`（`App.tsx:4365`） | `IntentRulePanel.tsx:30`；`SettingsView.tsx:571` | ✅ 意图规则库 CRUD |

### C. AI 能力（16 条：8✅ 6⚠️ 2🔁）

| # | 后端能力（证据） | 前端入口（证据） | 状态与结论 |
| --- | --- | --- | --- |
| C1 | triage 分流/候选更新（`server/ai/triage.ts`；`app.ts:380`） | `App.tsx:1548-1690`；toast 摘要 `scopeActions.ts:718` | ✅ triage 落库 + 反馈 |
| C2 | Agent 观察回路（`server/ai/app.ts:434`；`agent-tools.ts:30-40`） | `App.tsx:2605`、`:2892`；`agentOrchestrator.ts:1087-1335` | ✅ 3 轮/5 步/90s 已执行 |
| C3 | 长任务对象化 + runtime（`App.tsx:2925-3040`；`taskRuntime.ts`） | `TaskView.tsx`；`TaskDetailView.tsx`；`App.tsx:3981-3991` | ✅ task 对象 + logs/artifacts |
| C4 | `awaiting_approval` 门禁（`taskRuntime.ts:101-147`） | `App.tsx:2876` 先 `executeAgentLoop` → `:2925` 才 `planTaskIntent`（`plannedSteps: []`）→ `:3001` 只跳过完成写回 | 🔁 计划已执行后才落待授权，「未授权不执行」不成立 |
| C5 | 批准后恢复执行（`docs/adr/007-assistant-agent.md:610`） | `App.tsx:3981-3991` 只改 `status:'running'` + 写日志，无任何恢复/续跑代码 | 🔁 文案「批准并继续执行」（`TaskDetailView.tsx:396`）无实现 |
| C6 | 取消授权（`taskRuntime.ts:426` `buildTaskCancelUpdate`） | `TaskDetailView.tsx:253-257` `handleCancel` 在无 `onCancelTask` 时直接 return；`App.tsx` 从未传 `onCancelTask`（0 命中） | ⚠️ 取消按钮可见但点击无效果；仅文本命令 `task/scopeHandler.ts:107-125` 可用 |
| C7 | `approval_reasons`（`taskRuntime.ts:221`） | `TaskDetailView.tsx:431-433` 只有一句通用文案，未展示 `payload.approval_reasons` | ⚠️ 为何待授权不可见 |
| C8 | citations 契约（`answer-citations.ts:118`；`App.tsx:2300`） | `App.tsx:4444-4515` `renderScopeAnswerCard` 仅在 `targetObjectId` 作用域渲染；非 object 作用域只 `message: resolvedAnswer.text`（`:2356`） | ⚠️ 依据区仅 object 作用域，citations 被丢弃 |
| C9 | 只读红线（`docs/adr/011-qa-citations.md` §4，prompt 层） | 无任何主流程提示/文案（仅调试日志记「只读回答」`App.tsx:2270/2675`） | ⚠️ 只读红线无可见告知 |
| C10 | 受控联网 `fetch_page`（`server/ai/fetch-page.ts:55`） | `App.tsx:2836` `fetchPageForAgent`；未授权/失败只写 `corrections`（`agentOrchestrator.ts:814-845`），仅在 `outputs==0` 时进 toast（`App.tsx:3089-3090`） | ⚠️ 抓取告知/跳过原因主流程不可见 |
| C11 | 步骤/observation/corrections 留痕（`App.tsx:2974-2998`） | 主流程仅 toast 摘要（`formatAgentOutcomeNotice` `agentOrchestrator.ts:935-964`）；步骤只在设置页调试日志 | ⚠️ 多步「做了什么/跳过什么」不可见 |
| C12 | 偏好注入（`preference-learning.ts:605`；`App.tsx:3445`） | `assistantPreferences.ts:78`；`AiDebugLogPanel.tsx:480-485` | ✅ 偏好注入 + preference_ids 追溯 |
| C13 | `POST /api/ai/preferences/distill`（`app.ts:531`；`server/ai/preferences.ts`） | `PreferenceLearningPanel.tsx:240/256/411`；`aiClient.ts:299`；`App.tsx:788` | ✅ 在线提炼 + 离线聚类 + 候选采纳 |
| C14 | `GET /api/ai/providers`（`app.ts:248`） | `SettingsView.tsx:175`；`aiClient.ts:55`；ASR/Embedding 探针 `SettingsView.tsx:210-241` | ✅ 引擎状态 + 自检 |
| C15 | `ai-debug-logs`（`server/repo/routes.ts:910-953`） | `AiDebugLogPanel.tsx`（开关 `:218`、筛选 `:305`、详情 `:425`、导出 `:231`、清空 `:249`）；`App.tsx:696-760` | ✅ 调试日志面板全套 |
| C16 | 反馈三态（`ai-debug-log.ts:321`） | `Toast.tsx:215-242`；`DebugFeedbackPanel.tsx:25`；拒绝自动 wrong `App.tsx:1135-1142` | ✅ toast 反馈 + 自动反馈 |

### D. 时间 · 提醒 · 每日结算（6 条：4✅ 2⚠️）

| # | 后端能力（证据） | 前端入口（证据） | 状态与结论 |
| --- | --- | --- | --- |
| D1 | `due-reminders.ts:167`；`server/repo/routes.ts:825/846` | `dueReminders.ts:62-230`；`App.tsx:1300-1339`；`http-repo.ts:731-750`；toast `reminded` 行 `App.tsx:1314` | ✅ due/ack + 汇总 toast + ActivityLog |
| D2 | `daily-sweep.ts:229`；meta 三键 | `App.tsx:1190-1275`；`DailySweepPanel.tsx:56/68/89` | ✅ 开关 + 上次摘要 + 立即扫描 |
| D3 | 整批 UndoBatch（`App.tsx:1230-1236`） | `Toast.tsx:206-227` 拒绝 → `rollbackUndoBatch`（`App.tsx:1117-1170`） | ✅ 结算可 30s 撤销 |
| D4 | `reminder_at` 字段 + 派生（`contact-reminder.ts`） | `ObjectWorkspace.tsx:671-675`；`App.tsx:3609-3636` | ✅ 字段编辑 + 生日/纪念日派生 |
| D5 | 口语时段解析（`server/ai/time-normalize.ts:119`；`time-of-day.ts:34-45`） | 结果只体现为对象的 `start_at`/toast（`scopeActions.ts:670`）；`src/utils/timeOfDay.ts` 仅被测试引用（0 生产消费） | ⚠️ 结果可见，但无「按口语时段解析」标注 |
| D6 | 触发点：启动/可见（`App.tsx:1331-1339`） | 无 `setInterval`（App 内仅有 140ms 动画定时器）；页面常开不响 | ⚠️ 到点时刻不主动检查，需切回标签页 |

### E. 数据面与可观测（17 条：12✅ 1⚠️ 4❌）

| # | 后端能力（证据） | 前端入口（证据） | 状态与结论 |
| --- | --- | --- | --- |
| E1 | `POST /api/repo/blobs/raw`（`server/repo/routes.ts:612`，25MB/100MB 闸） | `crypto.ts:7/65`；`http-repo.ts:525-568`；`CaptureComposer.tsx:424-427` | ⚠️ 自动走 raw，但无上传进度/逐文件状态 |
| E2 | `POST /api/repo/batch`（`routes.ts:269`，≤500/批） | `http-repo.ts:178-210` 同 tick 聚合；`:380-390` 显式 batch | ✅ 写路径自动聚合 |
| E3 | `expected_version_hlc` → 409（`routes.ts:384-482`） | `http-repo.ts:271-360` 冲突并集合并 + `If-Match` 重试一次 | ✅ 409 自动合并（二次冲突才抛错） |
| E4 | 漂移自愈指标（`engine.ts:257-269`；`routes.ts:331`；`server.ts:89-94`） | `AppRepository.health?()`（`src/adapters/repository.ts`）+ `HttpRepository.health()` → `App.tsx` 的 `repoHealth` → 设置页「本地存储与健康」一行 | ✅ 已接通（P0-9） |
| E5 | 后台重建中（`routes.ts:1073-1076` `X-Repo-Rebuilding`） | `HttpRepository.query()` 经 `onResponse` 钩子读响应头 → `subscribeRebuilding` → `App.tsx` 页头下 `role="status"` banner（下次成功查询自动熄灭） | ✅ 已接通（P0-9） |
| E6 | `POST /api/repo/search-docs/rebuild`（`routes.ts:1041`，空体用服务端 objects） | `SearchView.tsx:334-341` 按钮；但 `http-repo.ts:683-686` 总传客户端 `objects` | ✅ 手动重建（存在陈旧快照风险，见 §4 R6） |
| E7 | BlobStore local/s3（`blob-store.ts:63`；`engine.ts:265` `blob_store`；`X-Blob-Source` 头） | 设置页「本地存储与健康」一行显示 `blob_store`（local·s3 区分）；同步通道占位已删（R3） | ✅ 已接通（P0-9） |
| E8 | `GET /api/repo/export`（`routes.ts:1088`） | `SettingsView.tsx:304` → `App.tsx:4322` | ✅ 导出 JSON 全量包 |
| E9 | 同上（bundle → Markdown 归档） | `SettingsView.tsx:312` → `App.tsx:4333` | ✅ 导出 Markdown |
| E10 | `POST /api/repo/import`（`routes.ts:1096`） | `SettingsView.tsx:330/251-266` → `App.tsx:4344` | ✅ 导入 + 计数反馈 |
| E11 | `POST /api/repo/reset`（`routes.ts:1114`） | `SettingsView.tsx:337-365` 二次确认 → `App.tsx:4370` | ✅ 重置示例数据 |
| E12 | `POST /api/ai/triage` 重用 raw_id + `GET /raw-entries`（`routes.ts:504`） | `HistoryView.tsx:162`；`ObjectMetaPanel.tsx:384`；`App.tsx:4096` | ✅ 历史重解析（同一 raw 重新跑 triage） |
| E13 | `snapshots`（`routes.ts:781-796`） | `HistoryView.tsx:61-63`（创建并显示计数 `:108`） | ✅ 快照检查点 |
| E14 | `activity-logs`（`routes.ts:798-813`） | `ActivityTimelineView.tsx:27-84`（human/ai/system 筛选）；`App.tsx:816` | ✅ 活动时间线含系统行 |
| E15 | 对象血缘/OpLog/Run（`routes.ts:504-570`、`:764-780`） | `ObjectMetaPanel.tsx`（血缘 + 字段锁 + 关系图）；`App.tsx:812-813` | ✅ 元数据档案 |
| E16 | `POST /blobs/:id/purge`（`routes.ts:754`） | `App.tsx:4275-4297` 抹除时调用 `purgeBlob` | ✅ 附件二进制清理 |
| E17 | `GET /api/health`（`server/ai/app.ts:224`） | 无调用（前端用 `GET /api/ai/providers`，`SettingsView.tsx:175`） | ❌ 运维健康端点未接（低优先） |

### F. 检索（5 条：5✅）

| # | 后端能力（证据） | 前端入口（证据） | 状态与结论 |
| --- | --- | --- | --- |
| F1 | `GET /api/repo/query` 倒排+权重（`routes.ts:1069`） | `SearchView.tsx`；`http-repo.ts:690-698` | ✅ 倒排结果 |
| F2 | `SearchResult.matched_fields`（`search-index.ts:230-236`） | `SearchView.tsx:690-697` 徽标 | ✅ 命中字段徽标 |
| F3 | 本地检索历史（`searchHistory.ts:1-38`） | `SearchView.tsx:321`；`App.tsx:3320` | ✅ 历史检索/推荐词 |
| F4 | `/api/ai/embed` + `semanticRetriever.ts` | `SettingsView.tsx:406-424` 开关；`App.tsx:5048` 注入；`SearchView.tsx:229-267` RRF | ✅ 语义召回开关 |
| F5 | `include_history`（`routes.ts:1081`） | `SearchView.tsx:603-618`；`SearchView.tsx:713-718` | ✅ 含历史输入 |

## 2. ❌ 未接通清单（4 条，全部为可观测/运维面）

> **✅ 已按此口径落地（P0-9）**：E4 / E5 / E7 在 `src/adapters/repository.ts` / `http-repo.ts` / `App.tsx` / `SettingsView.tsx` 一次接入完成，「手动重建」固定发空体走后端权威。下文保留原始核查证据供追溯。
>
> **拷问后的收敛口径（2026-12-26）**：E4 / E5 / E7 三条合并为**一行「本地存储与健康」**（一次接入清掉 3 条）。E17 明确**不接 UI**（运维专用，归入「明确不做」），因此本期后 65 行口径下的 ❌ 计数归零、E17 转入 §5 新增的「明确不做」。

1. **E4 派生状态漂移自愈指标** — 后端：`/api/repo/health` 返回 `derived_consistent / last_drift_repair_at / drift_repaired_count / rebuilding`（`server/repo/routes.ts:331` → `engine.ts:257-269`），启动自检见 `server.ts:89-94`。为什么用户需要：多标签页/服务端重启后索引与对象可能不一致，静默自愈后用户不知道发生过。缺入口：`src/adapters/repository.ts:25-35` 的 `AppRepository` 未声明 `health()`，`HttpRepository.health()`（`http-repo.ts:397-419`）类型里也**没有** `blob_store` 字段；全仓 0 处调用。最小接入：① 把 `health()` 加进 `AppRepository` 并补 `blob_store` 类型；② 设置页「本地存储」区一行状态（一致/已自愈 N 次/最近时间 + 手动重建按钮）。工作量 ~2–4h。
2. **E5 后台重建中状态（`X-Repo-Rebuilding: 1`）** — 后端：`server/repo/routes.ts:1073-1076`，重建期间 `/query` 返回 `[]` 且带响应头。为什么需要：启动自愈重建期间搜索显示「无结果」，用户会误判数据丢失。缺入口：`HttpRepository.query`（`http-repo.ts:690-698`）不读响应头，无全局「重建中」提示。最小接入：解析响应头 → App 级 banner（自动消失/轮询）。～1–2h。
3. **E7 S3 BlobStore 状态可见性** — 后端：`blob-store.ts:63` 选择 local/s3、`engine.ts:265` `stats().blob_store`（`describeBlobStore`）、`GET /blobs/:id/raw` 的 `X-Blob-Source`（`routes.ts:709-733`）。为什么需要：管理员切到 S3 后要能确认「二进制到底写在哪、是否 remote_only」。缺入口：无任何面板；且 `SettingsView.tsx:780` 的「S3 对象存储（预留）」是**同步通道**占位，与 env 驱动的 BlobStore 同名异义（见 R3）。最小接入：复用 E4 的健康行展示 `blob_store`；文案区分「Blob 存储：local/s3」与「多端同步（未实现）」。～1h。
4. **E17 `GET /api/health` 运维健康端点** — 后端 `server/ai/app.ts:224-246`（`hasBuiltinAI`/`hasCustomAIKey`/三引擎 `engines`）。为什么需要：外部运维/部署自检脚本用。缺入口：前端改用 `/api/ai/providers`（`SettingsView.tsx:175`）。价值低：建议文档标注「运维专用、不接 UI」，或并入 E4 状态行。～0.5h（或明确不接）。→ **拷问定案：明确不接 UI**（它是部署自检端点，`/api/ai/providers` 已覆盖用户需要的引擎状态），在 `docs/api-contract.md:17` 标注「运维专用」即可，**不计入前端缺口**。

## 3. ⚠️ 部分接通清单（10 条）

- **A5 文档解析降级不可见**（`CaptureComposer.tsx:448-456` 静默 catch；审计 `interface-guidelines-audit.md:131-135`）。缺口：无「未解析正文，AI 仅能读文件名」徽标/重试，无逐文件状态；`extracted_text` 仅内存缓存（`docParseClient.ts:41-60`，刷新即失）。补全：附件 tile 状态机（解析中/成功/失败+重试），失败必显；≤1 天。
- **C6 取消授权按钮失效**（`TaskDetailView.tsx:253-257`、`:399-412`；`TaskView.tsx:346-348` 透传；`App.tsx` 0 处 `onCancelTask`）。缺口：按钮渲染条件含 `onSaveField`（已传），点击 `handleCancel` 无 `onCancelTask` 直接 return。补全：App 用 `buildTaskCancelUpdate`（`taskRuntime.ts:426`）实现 `handleCancelTask` 并下传。～1h。
- **C7 `approval_reasons` 未展示**（`taskRuntime.ts:221` 写入；`TaskDetailView.tsx:431-433` 仅通用文案）。补全：在待授权区逐条列出 reasons（审批依据）。～0.5h。
- **C8 citations 仅 object 作用域**（`App.tsx:2294-2305/2676-2690/3045-3060` 全部以 `input.targetObjectId` 为条件；`:2356` type 作用域只回 text；`renderScopeAnswerCard` 只在 `:4571/:4889` object 面板调用）。缺口：home/type/search 作用域的答案与「依据」丢失；`00-synthesis-decisions.md:14/:41` 已裁决「依据升格、解绑 targetObjectId」。补全：答案卡改为独立状态（不依赖 objectId），非 object 作用域仍走 `filterAnswerCitations` 白名单（`answerDisplay.ts:70-87`）。后端零改动。～0.5–1 天。**注意这是两个独立缺口**：① 展示层被 `targetObjectId` 门控；② **object 作用域本身也可能没有 citations** —— 功能验证 `C-qa-1`（`docs/qa/run-output-verify/C-qa-1.json`）里模型 `answer` 返回纯字符串、`filtered.dropped=0`（说明客户端根本没收到 citations，不是白名单误删，对照 `C-qa-2` 的 4/4 保留可证）。②需 prompt 正向约束 + 客户端兜底补「当前对象」引用，见 P0-2。
- **C9 只读红线无主流程告知**（`docs/adr/011-qa-citations.md` §4；`interface-guidelines-audit.md:136-139`）。缺口：用户说「只问我别记下来」后只得到一段文字，无「未写入任何对象」可见标注。补全：回答卡/toast 增加「只读回答（未写入）」徽标。～0.5h。
- **C10 fetch_page 告知缺失**（`agentOrchestrator.ts:814-845` 写 corrections；`App.tsx:3089-3090` 仅在无产出时取 `corrections[0]`）。补全：步骤列表/toast 行显示「受控抓取 <host>（只读）」与「未授权联网，已跳过」。与 C11 共用一个「步骤明细」区。～1 天。
- **C11 Agent 步骤/纠错不可见**（`App.tsx:2974-2998` 只写 `debugRecorder`；toast 摘要 `agentOrchestrator.ts:935-964`）。缺口：多步失败/跳过只有设置页调试日志可查（`AiDebugLogPanel` 详情）。补全：toast 可展开步骤明细（复用 `plan.corrections` / `roundRecords`）。～0.5–1 天。
- **D5 口语时段解析结果无显式标注**（server 生效：`server/ai/triage.ts:5`、`agent.ts:27` 调 `normalizeEventTimes`；客户端 `src/utils/timeOfDay.ts` 仅测试引用）。缺口：结果只体现为 `start_at`（toast `scopeActions.ts:670` / 表单），用户看不出「晚上→19:00 是系统按表定的」。补全：对象时间标签附「口语时段推断」或 toast 依据行。～1h。
- **D6 到点提醒无常驻触发**（`App.tsx:1300-1339` 仅启动 + `visibilitychange`，30s 冷却；无 `setInterval`；ADR-015 §1.5 为有意设计）。缺口：页面常开时到点不响。补全：可见时 60s tick（复用 `shouldRunReminderPass` 冷却），或在 D1 toast 常驻区显示「最近的提醒」。～1–2h。
- **E1 raw 上传无进度/逐文件状态**（`http-repo.ts:542-568` 单次 POST；`CaptureComposer.tsx:424-427` 仅放置 BlobRecord）。缺口：上传 25MB 附件时无进度/失败定位（25MB 上限文案已有：`dropFormats.ts:156/218`）。补全：逐文件状态行（与 A5 共享附件状态机）。～0.5–1 天。

## 4. 🔁 失配清单

**计入 65 行分母的失配（🔁 × 2：C4、C5，同属 R1）：**
- **R1 授权门禁与「批准并继续执行」名不副实**（C4+C5）。代码顺序：`App.tsx:2876` 先跑 `executeAgentLoop` → `:2925` 才 `planTaskIntent({plannedSteps: []})` → `:3001` 仅因 `requiresApproval` 跳过完成写回；`handleApproveTask`（`:3981-3991`）只改 `status:'running'` 并追加日志，无任何续跑/恢复观察回路代码；`docs/adr/007-assistant-agent.md:610` 声称有 `handleCancelTask` 与「批准 → running + 恢复观察回路」，与代码不符（ADR-007 描述的是**目标态**，实现偏差与收敛方案见 [`docs/adr/018-frontend-direction.md`](../adr/018-frontend-direction.md) 与 [`implementation-plan.md`](implementation-plan.md) P0-1）。用户承诺（`TaskDetailView.tsx:396`「批准并继续执行」/ `:433`「授权后方可进入执行队列」）不成立。补充两条比原描述更严重的证据：`planTaskIntent({plannedSteps: []})` 让 `assessTaskImpact` 的第二条判据（计划命中 ≥5 个已有对象）**永久失效**；`TaskDetailView.tsx:399` 的「取消」按钮渲染条件 `(onCancelTask || onSaveField)` 因 `onSaveField` 已传而**恒真** → 按钮可见、点击后 `handleCancel` 在 `:254-257` 直接 return（无任何反馈）。

**文案/契约/字段/文档级失配（不计入 65 行分母，5 条：R2–R6）：**
- **R2 默认仓储文案仍写 IndexedDB**（**已修 P0-12**：四处改为「当前数据目录（服务端）」，`grep -rn "IndexedDB" src/features src/components` 仅剩「逃生阀」语境）（与 ADR-008 默认 `HttpRepository` 冲突：`src/adapters/repository.ts:38-51`）。`SettingsView.tsx:288`「当前 IndexedDB 仓库」、`AiDebugLogPanel.tsx:210-211`「数据只在本机 IndexedDB」、`IntentRulePanel.tsx:112`「保存到本地 IndexedDB」、`SettingsView.tsx:409`「缓存于本地 IndexedDB」（向量确实可存服务端 `embeddings`）。用户会误判数据落点/备份范围。
- **R3 同步通道 UI 承诺后端不存在的能力**（**已修 P0-9**：四个可保存选项删除，改只读说明 + 指向 ADR-008 §7）：`SettingsView.tsx:760-804` 有 `webdav / s3 / self_hosted` 选项并可保存（`App.tsx:4360-4363`），但 `syncSettings.channel` 存 meta 后无任何消费方（全仓仅 `indexeddb-repo.ts:102` 默认值），ADR-008 Phase 2/3 未实现；且「S3 对象存储（预留）」与真实 BlobStore S3（env 配置，`server.ts:37-44`）同名异义。
- **R4 `health()` 字段漂移**（**已修 P0-9**：`RepoHealth` 类型含 `blob_store`，`health()` 入 `AppRepository`）：`server/repo/routes.ts:331` 返回 `blob_store`（`engine.ts:265`），但 `http-repo.ts:397-419` 类型未声明、`AppRepository` 未声明 `health()`（`src/adapters/repository.ts:25-35`）→ 契约有、类型无。
- **R5 流式转写丢弃服务端字段**：`server/ai/app.ts:350-359` 的 done 事件含 `provider_id/latency_ms`，`aiClient.ts:225-262` 只读 `text/duration_ms/provider/model`，固定返回 `provider_id:''`、`latency_ms:0`（当前 UI 未展示，属潜在字段失配）。
- **R6 文档契约过期 + 重建快照风险**：~~`docs/object-api-contract.md:495-505`（`:296`、`:396`、`:427` 同）仍写「到点提醒调度未实现 / src/utils/* 无提醒调度模块」，与 `src/utils/dueReminders.ts:62-230`、`server/repo/routes.ts:825-870` 矛盾~~ → **已修（P0-12）**：五处口径统一为「客户端 pass 已实现（ADR-015），有意不做后台定时器 / 系统通知」，并补上 P0-6 的「可见时 60s tick」与 `src/utils/reminderTicker.ts`；`:403/434/508` 的「无 type 作用域命令（event/contact）」属实，不在此项范围。另 `http-repo.ts` 重建曾总传客户端 `objects`，绕开服务端权威空体重建（`routes.ts:1045-1049`），多端时可能用陈旧快照覆盖索引 → **已修（P0-9）**：设置页「手动重建」走新增的 `HttpRepository.rebuildDerivedState()`，固定发空体 `{}`。

**不计入 65 行的内部能力（无独立 UI 面）：** `mode:'merge_ops'`（服务端+三适配器支持，`http-repo.ts:467-472`；App 无调用方，写路径走 `applySyncOp` 本地合并后整对象 PUT）、`hardDeleteObject`（仅撤销回滚 `undoBatch.ts:231`）、`blobs` 列表/内联 ≤512KB（`http-repo.ts:525-540` 自动选择）、`embeddings` 增删查（`semanticRetriever.ts:70-95` 已用）。

## 5. 前端有而后端无的需求（3 条）

1. **「编辑修正」自动并入偏好证据**（`00-synthesis-decisions.md:26/:47` D2）：后端 distill 只接受 `verdict ∈ {wrong,unsure}` 且 `note` 非空（`server/ai/preferences.ts:91-94`）；拒绝/撤销已由 `REJECT_AUTO_NOTE` 包装为 wrong+note（`App.tsx:1135-1142`、`ai-debug-log.ts:318`）可被消费，但「人工编辑修正」无独立字段/来源，需前端把它包装成 note 或后端增加 `source` 字段。
2. **多端同步通道（WebDAV/S3/自托管）**：`SettingsView.tsx:760-804` 可选择并保存，后端无传输层（ADR-008 Phase 2/3）。按 `00-synthesis-decisions.md:28` D4「只删预留未实现项」，建议隐藏或标「未实现，仅占位」。
3. **任务「批准并继续执行」的续跑能力**：客户端未持久化待执行计划，服务端 `/api/ai/agent` 无状态（`server/ai/app.ts:434`）。要么客户端把计划存进 task 并在批准后重放，要么改文案为「确认结果」。

## 6. 68 findings 中与「后端能力可见性」相关项（cross-check，不计入分母）

| 审计项（`docs/frontend/interface-guidelines-audit.md`） | 现状证据 | 判定 |
| --- | --- | --- |
| §二.1 依据区语义结构（`:111-113`） | `App.tsx:4468` `<div aria-label="回答依据">` 无 `role="region"`/`aria-labelledby`/`aria-describedby`；无「N 条引用未通过校验」文案 | ❌ 未实施 |
| §二.2 提醒 toast「到历史查看全部」入口（`:115-121`） | `Toast.tsx` 提醒行只有「查看」；无跳历史/时间线入口（0 处「到历史」文案） | ❌ 未实施 |
| §二.3 每日结算倒计时 `role="timer" aria-live="off"`（`:123-129`） | `Toast.tsx:106` 整卡 `role=status`，倒计时 `:229` 在其内且每 150ms 刷新（`:89`），无独立 timer/5s 播报 | ❌ 未实施 |
| §二.4 文档解析失败不静默 + 徽标/重试（`:131-135`） | `CaptureComposer.tsx:448-456` 静默 catch；无解析状态行 | ❌ 未实施（Top10 #5 同项） |
| §二.4 上传前 25MB 校验（`:132`） | `dropFormats.ts:4/156/218` 已校验并给出 25MB 文案 | ✅ 已实施 |
| §二.5 受控联网/只读红线主流程告知（`:136-139`） | 仅 `corrections`/调试日志；`App.tsx:3089-3090` 仅无产出时取第一条 | ❌ 未实施 |
| §三 Top10 #7 状态反馈 `aria-live`（`:150`） | `SettingsView.tsx:279`、`PreferenceLearningPanel.tsx:281/289`、`HistoryView.tsx:98` 均无 `role`/`aria-live` | ❌ 未实施 |

## 7. 结论

- **能力条数**：65（A8/B13/C16/D6/E17/F5）。
- **状态分布**：✅ 49 · ⚠️ 10 · ❌ 4 · 🔁 2（49+10+4+2=65）；拷问后口径：E4/E5/E7 用**一条**设置页「本地存储与健康」行接入（3 条 ❌ → ✅）、E17 转「运维专用、明确不接 UI」（不再计为缺口）→ **❌ = 0**；🔁 2 与 10 条 ⚠️ 全部编入 implementation-plan P0。
- **匹配度**：严格接通率 **49/65 = 75.4%**；加权接通率 (49 + 0.5×10)/65 = **54/65 = 83.1%**；用户可感知「已接通或部分接通」**59/65 = 90.8%**。按拷问后的收敛口径（E4/E5/E7 合并接入、E17 转为「运维专用不接 UI」）「**❌ 缺口 = 0**」，⚠️ 10 条全部进 P0/P2 清零，目标严格接通率 **64/65 = 98.5%**（剩 E17 为明确不做）。
- **核心结论**：输入管线、9 对象、确定性命令、检索、调试/偏好/结算/提醒主链路都已接通；缺口集中在三处 —— ①可观测面完全无入口（health/漂移/S3/重建中，4 条 ❌ 全在这里）；②AI 安全/授权承诺与实际行为不一致（R1 门禁与取消按钮，最高风险）；③「告知类」反馈只在调试日志里（citations 作用域、联网、红线、步骤、解析失败）。

### Top10 必修（按 用户可感知价值 ÷ 接入成本 排序）

| # | 修什么 | 覆盖条目 | 成本 | 为什么排这里 |
| --- | --- | --- | --- | --- |
| 1 | 授权门禁真实阻断 + `onCancelTask` 接线 + `approval_reasons` 展示；未实现续跑就改文案 | R1/C4/C5/C6/C7 | 3–5h | 安全承诺失真，用户以为「已拦住」其实已执行 |
| 2 | citations 依据区解绑 `targetObjectId`（后端零改动） | C8/§二.1 | 4–8h | 裁决已定（`00-synthesis-decisions.md:41`），高感知、零后端 |
| 3 | 文档解析失败可见（徽标/重试/逐文件状态） | A5/§二.4 | 6–8h | 文档附件是主入口，失败静默=AI「看不见」 |
| 4 | 步骤/联网/只读红线告知（toast 可展开明细） | C9/C10/C11/§二.5 | 6–8h | 安全与可解释性；调试日志用户不会看 |
| 5 | `IndexedDB` 文案改为服务端数据目录（含调试日志/意图规则/向量） | R2 | 0.5h | 半小时消除「数据在哪」误解 |
| 6 | 到点提醒常驻 tick（可见时 60s 冷却扫描） | D6 | 1–2h | 页面常开不响是提醒功能的硬缺口 |
| 7 | 健康状态行（一致性/自愈/重建中/blob_store）+ `health()` 入 `AppRepository` + 清理同步通道占位 | E4/E5/E7/R3/R4 | 3–5h | 一次接入补齐 3 条 ❌（E17 明确不接 UI） |
| 8 | raw 上传进度/逐文件状态（与文档解析共用附件状态机） | E1/§二.4 | 4–8h | 大文件是当前唯一静默长操作 |
| 9 | 口语时段推断标注 | D5 | 1–2h | 让「晚上→19:00」可解释，低成本 |
| 10 | 手动重建走服务端权威（空体）+ 过期契约文档同步（提醒/取消任务） | R6 | 1h | 防多端重建写坏索引 + 拷问时文档不再自相矛盾 |

> 未计入本次打分但已记录：`merge_ops` 无业务调用方、流式转写字段丢弃（R5）、§二.2/§二.3 可访问性细节（属 spookfish 68 findings 主线，改 UI 时不改后端）。
