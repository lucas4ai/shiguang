# 拾光前端实施总方案（implementation-plan）

- 裁决依据：[`grill-log.md`](grill-log.md)（13 轮 / 61 问）、[`docs/adr/018-frontend-direction.md`](../adr/018-frontend-direction.md)、[`00-synthesis-decisions.md`](00-synthesis-decisions.md) D1–D6。
- 事实依据：[`backend-frontend-parity.md`](backend-frontend-parity.md)、[`docs/qa/verification-2026-12-26.md`](../qa/verification-2026-12-26.md)（109 case）、`docs/object-ui-contract.md` §4.4、`docs/object-api-contract.md`。
- 总规模：**33 项**（P0 12 / P1 12 / P2 9），预估改动 **≈ 5 230 行**（其中新增 ≈ 4 540、删除 ≈ 690，净值 ≈ +3 850）。
- **owner 待拍板项 = 0**（`Enter` / `⌘B` / 速加行 / `/api/health` 四处已由代码事实定案，见 grill-log §2 M5）。
- 铁律不变：零新依赖、`pnpm check` 全绿、三条界面契约（侧栏零位移 / composer 恒底 / 关键信息区固定仅在数据区滚动）、C5 两段式、ADR-011 白名单、`field_locks`。

---

## 0. 并行轨道（先看这张再拆任务）

| 轨道 | 独占文件（同一轨道内串行，跨轨道可并行） | 承载项 |
| --- | --- | --- |
| **A 接线层** | `src/App.tsx`、`src/App.*` 全部；任何 `App.tsx` 改动**必须串行** | P0-1/2/6/9/11、P1-1/2/3/11、P2-9 |
| **B 共享组件层** | `src/components/shared/**`、`src/components/ProgressiveSidebar.tsx`、`src/design/**`、`src/index.css`、`index.html` | P0-10/11、P1-4/10、P2-1/2/3 |
| **C 对象视图层** | `src/features/**`、`src/components/{todo,event,bill,media,clip,idea,task,custom}/**` | P1-5~9、P2-1~5 |
| **D 服务端/内核层** | `server/**`、`packages/core/**`、`packages/spec/**` | P0-4/5/8 |
| **E 文档与 QA** | `docs/**`、`docs/qa/scripts/**` | P0-12、验收脚本 |

**冲突提醒（并行打架风险，务必遵守）**
1. `src/App.tsx`：P0-1、P0-2、P0-6、P0-9、P0-11、P1-1、P1-2、P1-3、P1-11、P2-9 共 10 项都要改它 → **A 轨道必须单线程排队**，其余轨道把接口先定好（props 签名）再交给 A 接线。
2. `src/components/shared/ScopeComposer.tsx` + `src/features/CaptureComposer.tsx`：P0-10（useId/镜像层）、P1-1（首页三秒面板的 chip）、P1-10（Enter 提交）三处 → **同一人顺序做**，否则 `data-*` 锚点互相覆盖。
3. `src/components/todo/TodoCalendar.tsx` 与 `src/features/event/EventView.tsx`：P1-5/6/7 会同时动月历与周视图 → 由 C 轨道一人负责，P1-7 的 `WeekGrid.tsx` 新建文件可与之并行（不同文件）。
4. `src/features/settings/**` + `src/features/SettingsView.tsx`：P0-9（健康行）、P0-11（aria-live）、P2-6（收敛 3 组）三处 → 顺序做。
5. `server/ai/triage.ts` 与 `server/ai/app.ts`：P0-4 一处改两文件 → 必须同一人；`server/ai/prompt.ts` 由 P0-2 与 P0-7 共同修改 → 同人顺序改。

---

## 1. P0 · 正确性与安全（12 项，≈ 1 970 行）

> 判据：这一阶段任何一项未做完，**不得开始 P1**。P0 的目标是「用户以为已经生效的承诺，真的生效」。

| # | 标题 | 文件:行 | 改动要点 | 行数 | 验收标准 | 依赖 | owner |
| --- | --- | --- | --- | --- | --- | --- |
| **P0-1** | `awaiting_approval` 门禁真实阻断 + 计划可续跑 + 取消接线 + 依据展示 | `src/App.tsx:2876`（`executeAgentLoop`）、`:2925`（`planTaskIntent`）、`:2999-3040`、`:3981-3991`（`handleApproveTask`）；`src/utils/taskRuntime.ts:41`（阈值）/`:104`（`assessTaskImpact`）/`:221`（写 `approval_reasons`）/`:426`（`buildTaskCancelUpdate`）；`src/components/task/TaskDetailView.tsx:254-257/396/431-433`；`src/features/ObjectWorkspace.tsx:768-790`；`packages/spec/schemas/task.v1.json` | ① 把 `planTaskIntent({text, candidateCount})` 提到 `executeAgentLoop` **之前**，`requiresApproval` 为真则落 task `awaiting_approval` + 写 `pending_plan: {steps, text, kind, createdAt}` 并**立即返回**（零工具执行）；② 执行完后用真实 `agentLoop.roundRecords[].steps` 复核 `assessTaskImpact`，事后命中高影响 → UndoBatch 回滚 + task 落 `awaiting_approval` + 结果条明说「已撤销，等待授权」；③ `handleApproveTask` 读 `pending_plan` → `buildTaskStartUpdate` → `executeAgentPlan(steps)` 重放（**不重新问模型**）→ 完成写回 → 清 `pending_plan`；`pending_plan` 缺失（老数据）时文案降级为「确认执行」并走完整重跑；④ 新增 `handleCancelTask` 用 `buildTaskCancelUpdate`，下传 `TaskView`/`ObjectWorkspace`；⑤ 两处逐条渲染 `payload.approval_reasons`，空时退回现文案 | ~320 | 造「把这 6 个对象都标记完成」→ 出现 `awaiting_approval` 且 **6 个对象 before/after 完全一致**；批准 → 对象被改 + 日志续写 + `pending_plan` 清空；取消 → `status:'failed'` + `error_message:'用户取消'` + `output_corrections` 含 `user cancelled approval`；重复取消幂等；`pnpm check` 全绿 | — | 0 |
| **P0-2** | citations 双缺口（展示层解绑 + object 作用域兜底） | `src/App.tsx:2296/2308/2679/3048/3061/3171`（`setScopeAnswer` 门控）、`:2356`（type 作用域只回 text）、`:4444-4515`（`renderScopeAnswerCard`）、`:4571/:4889`（调用点）；`src/utils/answerDisplay.ts:25-95`；`server/ai/prompt.ts:61-72` | ① 回答卡状态从 `{objectId, objectTitle}` 改为独立 `{scope, title, answer, citations, dropped}`，**不再要求 objectId**；home/type/search 作用域也渲染同一张卡；② `resolveClientAnswer` 增加可选 `fallbackCitation`：`targetObjectId` 存在且模型未给 citations 时，补一条 `{object_id, spec_urn, title, fields: []}`（**真实 id，不编造 fields**）；`dropped>0` 时卡内注明「N 条引用未通过校验」；③ prompt 对 object 作用域的 answer 强制 `{text, citations}` 并「至少含当前对象 id」 | ~180 | 首页问「这周要付哪些钱」→ 出现依据区且每行可点回对象；object 作用域问「还有几天到期」→ 至少 1 条当前对象引用；`C-qa-1` case 复跑断言 `citations.length ≥ 1`；越界引用仍被丢弃（`C-qa-2` 4/4 不回归） | P0-1（同一 `App.tsx` 排队） | 0 |
| **P0-3** | 附件状态机：解析失败可见 + 上传进度 + 不可读徽标 | `src/features/CaptureComposer.tsx:446-458`（静默 catch）、`:424-427`；`src/services/docParseClient.ts:41-60/87`；`src/utils/dropFormats.ts:4/156/218`；`src/adapters/http-repo.ts:542-568` | ① 新增 `attachmentStatus: Map<blob_id, 'uploading' \| 'uploaded' \| 'parsing' \| 'parsed' \| 'parse_failed' \| 'unreadable' \| 'too_large'>`；每文件 tile 一行状态 + `aria-live="polite"` + 容器 `aria-busy`；② `parseDoc` 失败 → `parse_failed` + 「未解析正文，AI 仅能读文件名」徽标 + 重试按钮；③ raw 上传改为 `fetch` + `ReadableStream` 进度（25MB 上限文案已有，复用）；④ `unreadable` 由 P0-4 的响应字段驱动，显示「当前引擎不支持视觉输入」 | ~240 | 断网上传 PDF → 出现失败徽标 + 重试，**不静默**；上传 20MB 附件出现百分比进度；SR 读到最终「成功 N / 降级 M」；`pnpm check` 全绿 | P0-4（响应字段） | 0 |
| **P0-4** | 视觉输入不可读降级（服务端能力自愈） | `server/ai/triage.ts:399-412/437`；`server/ai/config.ts:172`；`server/ai/app.ts:96-111/380-420`；`src/services/aiClient.ts`（triage 响应类型） | ① `runAITriage` 内 catch 上游错误：`provider.supports_vision && /content\.type \| only support/i` → 以 `supports_vision:false` **重跑一次**（丢 `images`，附件名进 `unreadable`），成功后响应带 `vision_fallback:true` + `unreadable:[...]`；② `TriageRunResult` 与 `/api/ai/triage` 响应新增可选 `unreadable?: string[]`；③ `AI_CHAT_VISION` 默认值保持 `true` 但文档标注「网关不支持时必须靠降级路径」 | ~110 | `AI_CHAT_VISION=true` + 不支持视觉的网关下，带图 triage 返回 **200** + `unreadable` 非空（不再 400）；`B-attach-image-1` 复跑通过；重跑仍失败才抛 502 `upstream_error`；单测：mock provider 抛 `content.type only support ['text']` → `unreadable` 命中 | — | 0 |
| **P0-5** | 自定义 / 内置 spec 字段裁剪 | `packages/core/src/spec-registry.ts:52-68`（`validateObjectPayload` 只校验 required）；`src/App.tsx:2096-2098`（`applySpecCreationDefaults`）；`src/features/custom/customSpec.ts` | ① 新增纯函数 `cropPayloadToSpec(specUrn, payload)` → `{payload, dropped: string[]}`：按已注册 spec 的 `payload_schema.properties` 白名单裁剪；未知 spec（只读降级）原样放行；② 落库前（`App.tsx` 创建/更新两条路径）调用，`dropped` 非空 → 写一条 `output_corrections`「已移除未知字段：…」+ 结果条一行；③ 不修改 `additionalProperties` 语义 | ~130 | `A-custom-2` 复跑：落库 payload 键集 ⊆ 自定义 spec properties；内置对象被 AI 塞 `due_at`（如 note）同样被裁；单测 3 例（内置 / 自定义 / 未知 spec 放行） | — | 0 |
| **P0-6** | 到点提醒可见时 60s tick | `src/App.tsx:1293-1339`（仅启动 + `visibilitychange`）、`src/utils/dueReminders.ts:137`（`shouldRunReminderPass` 30s 冷却） | 在可见状态加 `setInterval(60_000)`，回调复用 `runDueReminderPass`（冷却与幂等 ack 全部沿用）；`visibilitychange` 隐藏时清定时器；**不加系统通知、不加后台常驻** | ~60 | 设 `reminder_at = now+70s` → 页面常开 90s 内出现「到点提醒」toast（不再需要切标签页）；隐藏 2 分钟后回来不重复响（幂等 ack 生效）；`pnpm check` 全绿 | — | 0 |
| **P0-7** | 只读红线：不复述敏感值原文 | `server/ai/prompt.ts:61-72`（只写「不给 citations 指向敏感字段」）；`src/utils/answerDisplay.ts`；答案渲染处 `src/App.tsx:4444-4515` | ① prompt 硬规则 3 增一条：「不得在 answer 正文复述证件号 / 银行卡号 / 密码 / 验证码原文，只能给结论或尾号」；② 新增 `redactSensitiveAnswer(text)`（纯函数，前端）：命中 16–19 位连续数字 / 身份证 18 位模式 → 保留后 4 位 + 「已屏蔽敏感号码」；③ 渲染前调用一次 | ~80 | 构造含 6222 0000 1111 2222 的 note → object 作用域提问 → answer 无 16–19 位连续数字；单测覆盖卡号/身份证/正常长数字（时间戳不误伤） | P0-2（同 prompt 文件，顺序改） | 0 |
| **P0-8** | 接口健壮性：raw-entries 容错 + 批量命令无目标 | `server/repo/engine.ts:584`（`captured_at.localeCompare`）；`src/features/bill/scopeHandler.ts:247` | ① 排序改 `String(b.captured_at ?? '').localeCompare(String(a.captured_at ?? ''))`，`putRawEntry` 缺省补 `captured_at = now`；② `targets.length === 0` → `{handled:true, message:'没有未付账单需要标记。'}`（不发起 AI 请求） | ~50 | POST 缺 `captured_at` 的 raw → `GET /api/repo/raw-entries` 200；空库说「把所有未付账单标记为已付」→ 直接提示，调试日志无新 run | — | 0 |
| **P0-9** | 本地存储与健康一行（清 E4/E5/E7 + R3/R4） | `src/adapters/repository.ts:25-35`（`AppRepository` 无 `health()`）；`src/adapters/http-repo.ts:395-419`（类型缺 `blob_store`）、`:690-698`（不读 `X-Repo-Rebuilding`）；`src/features/SettingsView.tsx:758-806`（同步通道占位）、`:286-300` | ① `health()` 加入 `AppRepository`（可选方法，`IndexedDBRepository` 返回 `{ok:true}` 降级）+ 类型补 `blob_store`；② `query()` 读 `X-Repo-Rebuilding` → App 级 banner「索引重建中，稍后自动刷新」，成功查询后自动消失；③ 设置页新增「本地存储与健康」一行：一致/已自愈 N 次/最近时间/重建中/Blob 存储 local·s3 + 「手动重建」（走后端权威空体 `rebuildAll()` 不传客户端 objects）；④ 删除「多端同步通道」4 个可保存选项，改一句只读说明 + 指向 ADR-008 §7 | ~250 | `GET /api/repo/health` 断开 → 设置页显示「未连接」；删索引重启 → banner 出现并在查询成功后消失；`blob_store=s3` 时显示 s3；设置页无「WebDAV/S3/自托管」可保存选项；空体重建后 `search_docs` 计数与服务端权威一致 | P0-1（`App.tsx` 排队） | 0 |
| **P0-10** | 可访问性阻塞 3 条 | `src/features/CaptureComposer.tsx:1100/1187`（固定 id）、`:1152-1190`（`aria-hidden` 镜像层内 `MentionInlineToken` 真按钮）、`src/features/SearchView.tsx:671/740/762`（`role="link"` span 嵌在外层 button 内） | ① `useId()` 生成唯一 id（`label htmlFor` 配套），保活多实例不再重复；② 移除按钮移出 `aria-hidden` 镜像层 → composer 下方「引用：@A ×、@B ×」真实按钮条（镜像层仍是纯文本镜像，§4.5 度量铁律不动）；③ SearchView 结果行改 `<div role="group">` + 两个真 `<button>`（打开对象 / 打开引用），消除 button 嵌套 button | ~180 | DevTools 中 `main-capture-input` 每实例计数 = 1；`aria-hidden` 子树内 `button` 计数 = 0；键盘 Tab 能到「移除引用」并回车删除；DOM validator 无 button 嵌 button；Tab 逐条进引用并 Enter 跳转 | P0-11（同文件，顺序） | 0 |
| **P0-11** | 失败不静默 + 焦点管理 + live region（审计「高 9」剩余） | `src/components/shared/DocPreviewModal.tsx:45-60`；`src/components/shared/DebugFeedbackPanel.tsx:44-52`；`src/components/shared/Toast.tsx:75-97/107/229/276`；`src/features/SearchView.tsx:262-264/625`；`src/features/SettingsView.tsx:278`、`:679/732`；`src/features/settings/PreferenceLearningPanel.tsx:280-291`；`src/features/settings/DailySweepPanel.tsx:89`；`src/features/HistoryView.tsx:98`、`:109-118`；`src/App.tsx:5166-5190` | ① DocPreviewModal + 元数据抽屉：打开聚焦首元素、Tab 循环、Esc 关闭、关闭归还焦点、背景 `inert`；② `DebugFeedbackPanel.persist` catch 错误 → 红字 + 不更新 `savedAt`；③ Toast 倒计时移出 live region（`role="timer" aria-live="off"`）、150ms → 1000ms、`Esc` 关闭、剩 5s 独立 live region 播报一次；④ SearchView 失败与空结果分离 + 重试；⑤ 设置/偏好/历史/每日结算是 `role="status"`；⑥ History/Search tabs 统一 `UnderlineTabBar` 的 roving tabindex | ~300 | 断网搜索 → 显示「搜索失败，重试」而非「未找到」；反馈保存失败显红字；SR 不逐秒播报倒计时；toast 出现后 Tab 2 次内到「拒绝」，`Esc` 可关；弹层内 Tab 不出层、关闭后焦点回到触发按钮 | P0-10（同文件，顺序） | 0 |
| **P0-12** | 文案与契约口径统一 | `src/features/SettingsView.tsx:288`、`:409`；`src/features/settings/AiDebugLogPanel.tsx:211`；`src/features/custom/IntentRulePanel.tsx:112`；`docs/api-contract.md:17`；`docs/adr/004:90/126`；`docs/qa/test-plan.md:174`；`docs/object-api-contract.md:296/396/427/495/505`；`docs/adr/007:610` | ①「当前 IndexedDB 仓库」→「当前数据目录（服务端）…」四处（含向量缓存说明）；② `/api/health` 调用方标注「运维专用、不接 UI」；③ 规则条数 8 → 10（三处）；④ 到点提醒「未实现」→「客户端 pass 已实现，有意不做后台定时器」（五处）；⑤ ADR-007 追加实现偏差说明 + 指向 ADR-018 | ~70 | `grep -rn "IndexedDB" src/features` 仅剩「逃生阀」语境；`grep -rn "提醒调度未实现" docs/` = 0；规则条数文档 = 10 且与 `intentRules.ts` 一致 | — | 0 |

**P0 小计：12 项，≈ 1 970 行。**

---

## 2. P1 · 体验杠杆（12 项，≈ 2 660 行）

> 判据：每项都必须**减少或持平**用户操作步数；新增步数的一律不做。

| # | 标题 | 文件:行 | 改动要点 | 行数 | 验收标准 | 依赖 | owner |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **P1-1** | 首页三秒面板（今天 / 刚刚 / 随时问） | `src/App.tsx:4992-5015`；新建 `src/features/home/HomeDigestPanel.tsx`；复用 `src/utils/dueReminders.ts:62`、`src/utils/dailySweep.ts:86`、`src/features/todo/todoUtils.ts:136`、`src/features/bill/BillView.tsx:134` | 三区（今天要处理的 ≤3 行 + 每行主动作 / 刚刚替你处理好的 1–2 行 / 你随时能问 = 现有 chips）；**只读**：用 `loadDueReminders`，**不 ack**；空块不占位；`main` 改为 `flex-col`，输入列 `shrink-0`，空态列居中、有事实列顶排（§4.4 已同步） | ~300 | 有数据时打开首页 3 秒内三区可见；空库仅见居中输入列；「今天」行点「标记已付」直接生效且 30s 可拒绝；1440×900 与 390×844 无整页滚动、composer 底边 ≤ 视口高−16px | P0-6、P0-9 | 0 |
| **P1-2** | 依据卡升格为一级回答产物 | `src/App.tsx:4444-4515`；`src/utils/answerDisplay.ts:70-95` | ① 依据区改 `<section role="region" aria-labelledby="answer-basis-title">` + `<h4>`「依据 N 条」；② 字段 chips 升级为「字段名：值」证据行（值从 payload 取，最长 40 字截断）；③ 整行点击 `openObjectById` + 目标详情高亮命中字段；④ `dropped>0` 显示「M 条引用未通过校验」；⑤ 无依据时不渲染区块（不写「暂无依据」）；⑥ 对象已删除 → 按钮 `disabled` + 「对象已删除」；⑦ 可选「保存为笔记」（显式动作，不主动弹、不进 P0） | ~170 | 键盘 Tab 到每条依据并 Enter 跳转；VO 读「AI 回答」后读「依据 N 条」；对象已删时仍可聚焦并给出提示；无依据时区块不出现 | P0-2 | 0 |
| **P1-3** | 结果条常驻 + 今日推进安心条 | `src/components/shared/Toast.tsx:274-292`、`:136`；`src/components/shared/toastState.ts:7`；新建 `src/components/shared/ResultDock.tsx` | ① 撤销窗口内的批次改为**结果条**内嵌（不被新通知挤掉），`MAX_VISIBLE_TOASTS` 只约束非撤销类通知；② 分组标签 11px → 13px、行主文 13px；③ 新增「今日推进」一行（提醒/结算合并，`role="status"`，只读事实 + 撤销入口仍归结果条） | ~190 | 连续提交 5 次，第一批「拒绝」在 30s 内始终可达且不被挤掉；分组标签 ≥13px；结算后首页出现「已归档 N 个日程」+「30s 拒绝」 | P1-1 | 0 |
| **P1-4** | 光格 token 落地 | `src/index.css:29-63`（`--sg-*`）；`src/design/designTokens.ts:11-70`（`DESIGN_TYPE_SCALE/RADIUS/BORDER`）；`index.html:15-18`（Google Fonts） | ① `--sg-canvas/surface/ink/light/rule/quiet` 换冷矿青灰 / 夜光靛；② 圆角统一 2/6/12，删除 `box-shadow`（列表改 1px 分隔）；③ 字体改系统黑体 + 时刻衬线 `tabular-nums`，移除 Google Fonts 外链（`<link>` + preconnect 全删）；④ `color-scheme` 补 `dark`；⑤ 保留所有 `--sg-status-*` 与 `STATUS_SEMANTICS` | ~210 | 截图对比：全站无 `box-shadow` 卡片抬升、圆角仅 2/6/12；Network 面板无 fonts.googleapis 请求；暗色下原生滚动条为暗色；`data-*` 锚点全在 | P0-10（同 `index.css`） | 0 |
| **P1-5** | 共享 `Calendar` 外壳 + 网格数学统一（C1+C2） | 新建 `src/components/calendar/Calendar.tsx`；`src/features/todo/todoDates.ts:343`（保留）；`src/features/event/eventUtils.ts:128`（改委托） | ① 抽 42 格月历外壳 + `CalendarSource` 适配器（`itemsOn(dayKey)` / `renderChip` / `dayPanelRow`）+ 受控 `cursor`；② `buildMonthCells` 改为委托 `buildMonthGrid`（周一起始唯一实现）；③ 组件放 `src/components/calendar/`（不进 `shared/`，避免与骨架任务冲突） | ~210 | 单测：42 格 / 跨年 / 周一起始；`eventUtils` 不再自带网格；Event 与 Todo 都用同一外壳 | — | 0 |
| **P1-6** | Todo / Event 月历接入 + 每格 3 条 + 全天条（C3+C4） | `src/components/todo/TodoCalendar.tsx:1-297`（薄化为适配器）；`src/features/TodoView.tsx:93/451-460`；`src/features/event/EventView.tsx:258-448` | ① TodoCalendar 变薄为 `CalendarSource` 适配器（保留 3 条 + `+N` + day panel + 逾期红点行为零回归）；② Event 月历接入共享外壳，`slice(0,2)` → 3 条；③ `all_day` 事件画顶部整宽条并跨天连续；④ 每格一次 `Map<dayKey, Item[]>` 建表，删掉每格 `eventsOnLocalDay` 全量扫描 | ~280 | Todo 日历旧行为零回归（3 条 + `+N` + day panel）；1000 事件/月首屏 <100ms；跨天全天事件横跨多格 | P1-5 | 0 |
| **P1-7** | Event 周视图时间轴（C5） | 新建 `src/components/calendar/WeekGrid.tsx`；新建 `src/features/event/weekLayout.ts`（纯函数） | 0–24h × 48px/小时，`top/height` 按分钟算，最小高 22px，重叠 ≤3 轨（≥33% 宽），跨天切片 + 首尾 `←/→`，当前时间线；`dayCount` prop 支持窄屏 3 日（不新增视图档） | ~330 | 15min 事件可读（标题可辨）；`pnpm check` 全绿；riduced-motion 无动画；纯函数单测覆盖重叠/跨天/最小高 | P1-5 | 0 |
| **P1-8** | 账单徽标 + 提醒点 + AI 代劳过渡（C6+C7） | 新建 `src/components/calendar/CalendarMarks.tsx`；新建 `src/components/calendar/calendarTransitions.ts`；`src/features/bill/BillView.tsx:104`；`src/features/event/scopeHandler.ts` | ① `bill.due_at` → 格底圆角 6 徽标「¥N 到期」，每格最多 1 个 + `+N`；② `reminder_at` → 格右上 3px 点 + `title`；③ 一句话新建/改期/取消 → 块出现/移动/褪色过渡 180ms（reduced-motion 瞬时），撤销回弹 | ~160 | 账单不抢主视觉；格内同格有全天条时徽标在底部；一句话改期后块即时移动且结果条同步 | P1-6 | 0 |
| **P1-9** | 日历可达性与测试（C8+C9） | `Calendar.tsx` / `WeekGrid.tsx` 内联；新建 `src/components/calendar/*.test.ts`；`docs/frontend/object-view-matrix.md:67/140` | ① `role="grid"/"row"/"gridcell"`，chip 是独立 button；`←/→` 切月/周、`T` 今天、`Enter` 进对象、`Esc` 关 day panel；② 读屏播报「3月5日，周三，2 个事件、1 个待办、1 笔账单到期」，切档 `aria-live="polite"` 播一次；③ 单测覆盖网格/溢出/重叠/降噪阈值 `OVERDUE_INLINE_MAX=3` | ~230 | 键盘可走完月历与周视图，无 tab 陷阱；读屏播报含类型计数；`pnpm check` 全绿 | P1-5/6/7 | 0 |
| **P1-10** | 主流快捷键 Top10 | 新建 `src/utils/globalShortcuts.ts`、`src/utils/objectShortcuts.ts`、`src/components/shared/ShortcutHelp.tsx`；`src/features/CaptureComposer.tsx:1238-1268`；`src/features/task/TaskView.tsx:131-158`（删）；`src/components/ProgressiveSidebar.tsx:105`（保留） | ① `⌘/Ctrl+K` 全局查找、`⌘/Ctrl+Z` 撤回当前 UndoBatch（窗口外 no-op + 轻提示）、`N` 聚焦 composer、`T` 今天、`?` 只读快捷键表；② `V` 循环视图（`globalShortcuts` 统一读取 `VIEWS`）；③ 删除 TaskView 的 `⌘/Ctrl+B`，`⌘B` 只归侧栏；④ `Enter` 提交（`bottom`/`search` 变体）+ `Shift+Enter` 换行 + 保留 `⌘/Ctrl+Enter`，IME 合成期不提交；⑤ 全部单字母键在输入框 / contenteditable / 合成期屏蔽 | ~360 | 4 个页面按 `⌘K` 都聚焦同一输入；任务页 `V` 切列表⇄看板、`⌘B` 折叠侧栏；待办页输入「明天下午3点开会」按 `Enter` 出结果条、`Shift+Enter` 换行、IME 合成中 Enter 不上屏；`?` 弹出总表且只读 | P0-10 | 0 |
| **P1-11** | 输入中间态收敛 | `src/App.tsx:2276-2285/2391-2499/5208`（`CaptureRoutePrompt`）；`src/features/CaptureRoutePrompt.tsx:21-145`；`src/App.tsx:3418`、`:805`（多次 `refreshState`） | ① 合并确认模态改为结果条就地改判行「合并到 X / 仍要新建」，保留两段式语义但不阻塞视图；②「已完成 AI 处理：…」与「已保存原件。」统一为一条分组结果条；③ 提交成功路径收敛为 1 次 `refreshState`（triage 内部刷新已覆盖） | ~180 | 低置信度合并 → 结果条出现「合并到 X / 仍要新建」，视图不被打断；一次提交 Network 面板全量刷新计数 = 1；「拒绝」仍能整批回滚 | P1-3 | 0 |
| **P1-12** | 口语时段推断标注 | `src/features/bill/scopeActions.ts`（toast 行）、`src/components/...` 时间标签渲染处；服务端已在 `server/ai/triage.ts` 生效 | 在对象时间标签 / toast 依据行附「按口语时段推断（晚上 → 19:00）」，仅在有推断时显示；不新增交互 | ~40 | 「晚上聚餐」→ 结果条显示推断标注；已有明确钟点时不显示 | P1-1 | 0 |

**P1 小计：12 项，≈ 2 660 行。**

---

## 3. P2 · 一致性收敛与清理（9 项，≈ 600 行）

| # | 标题 | 文件:行 | 改动要点 | 行数 | 验收标准 | 依赖 | owner |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **P2-1** | `DetailScaffold` 抽取 + 5 条详情路径接入 | 新建 `src/components/shared/DetailScaffold.tsx`；`src/features/ObjectWorkspace.tsx:899-905`、`src/features/media/MediaView.tsx:136-148`、`src/components/idea/IdeaDetailView.tsx:250-265`、`src/components/task/TaskDetailView.tsx:289-305`、`src/components/clip/ClipDetailView.tsx:170-182` | 返回栏 + 标题 + 操作条固定，内容区唯一滚动，`Esc` 返回列表且焦点回触发行 | ~150 | 10 个对象返回栏文案/位置/焦点环一致；仅内容区滚动；composer 恒底完整可见 | — | 0 |
| **P2-2** | 筛选条统一 + 计数行 + `HeaderStrip` | 新建 `src/components/shared/HeaderStrip.tsx`；`src/features/TodoView.tsx:509-530`、`src/features/media/MediaView.tsx:339-360`、`src/features/NotesView.tsx:446`、`src/features/bill/BillView.tsx:104-133`、`src/features/contact/ContactView.tsx:196-215` | ① pill group → `UnderlineTabBar`（含 roving tabindex + `aria-label="按{维度}筛选{类型}"`）；② 新增 S4 计数行 `共 N 条 · 当前显示 M 条`；③ `HeaderStrip` 泛化 Bill 统计条与 Contact 生日横幅，**只有非零事实才渲染** | ~200 | 仅一种筛选控件形态；←→/Home/End 可切；有事实才渲染摘要槽且 `role="status"` | P2-1（同共享层排队） | 0 |
| **P2-3** | `SortSelect` + 页内 `SearchInput` | 新建 `src/components/shared/SortSelect.tsx`、`src/components/shared/SearchInput.tsx`；10 个列表页 S2/S3 `rightSlot` | ① 统一排序 select，持久化 `shiguang_sort_<specUrn>`，`aria-label="{类型}排序方式"`；② 页内搜索 `/` 聚焦、`Esc` 清空、`aria-live` 播报结果数、IME 合成期不触发单字母键 | ~190 | 10/10 页有排序与页内搜索；`/` 生效且不误触快捷键 | P2-2 | 0 |
| **P2-4** | 砍视图与旋钮与速加行 | `src/features/NotesView.tsx:361-390`、`src/utils/noteViews.ts`；`src/features/idea/IdeaView.tsx:199-232`；`src/features/clip/ClipView.tsx:143-165`；`src/features/TodoView.tsx:531-727`；`src/features/bill/BillView.tsx:310-352` | ① Note 表格视图砍（`card/list` 两视图，迁共享 `ViewSwitcher`）；② Idea 列数 + 紧凑两旋钮砍（改响应式列 + 固定行高）；③ Clip 站点分组开关砍（站点进筛选 facet）；④ Todo/Bill 页内速加行砍（新建 = 右上按钮 + composer + `N`） | **−210** | 页内展示旋钮 ≤1（只剩 Media 时间线粒度）；Note 视图持久化键统一 `shiguang_view_<specUrn>`；速加行消失后 `N` 聚焦 composer 可用 | P2-3、P1-10（`N` 键） | 0 |
| **P2-5** | 视图条位置 + 动词缺口 + Custom 骨架 | `src/features/event/EventView.tsx:415-433`；`src/features/custom/GenericObjectView.tsx:62-100`；`src/components/shared/scopeActions.ts`、`src/features/event/scopeHandler.ts`、`src/features/contact/scopeHandler.ts` | ① Event 视图条移出页头 `actions` → 页头正下方；② Event / Contact 补 type 作用域确定性新建命令；③ Media / Clip 提醒意图给统一明确提示（不静默丢弃）；④ Custom 按配方字段自动生成筛选 / 排序 / 搜索 / 摘要槽，视图固定 `list+table` | ~180 | 读屏中页头后第一个 `tablist` 即视图切换；同一句话在 10 对象上要么生效要么同文案说明不支持；任意新配方即刻有筛选/排序/搜索 | P2-2 | 0 |
| **P2-6** | 设置页收敛为 3 组 | `src/features/SettingsView.tsx:272-882`（12 面板） | 组一「数据」：导出/导入 · 主题 · 软删恢复；组二「自动化」：每日结算开关 + 上次摘要 · 提醒说明；组三「高级（折叠）」：自定义配方 · AI 节点 · 意图规则 · 调试日志 · 偏好 · Embedding/ASR · 检索实验。只删「预留未实现 / 零使用」项，已实现功能保留 | ~120 | 设置页 = 3 组；高级默认折叠；`data-*` 锚点全在；删除项各有替代说明（不让人以为功能被砍） | P0-9（同文件排队） | 0 |
| **P2-7** | 68 findings 剩余精选（中 23 / 低 33 里必要项） | `src/features/SearchView.tsx:113-135/361/540/562/575/611`、`src/features/HistoryView.tsx:109-118/138/213`、`src/features/settings/AiDebugLogPanel.tsx:151/391`、`src/features/settings/PreferenceLearningPanel.tsx:455/523`、`src/components/shared/ObjectMentionPopover.tsx:50`、`src/components/shared/DocPreviewModal.tsx:101`、`src/index.css:267/1785` | ① `formatFacet` 改用 `Intl.DateTimeFormat`（与 `formatShortTime` 统一）；② `transition-all` → 具体属性；③ `<img>` 补 `width/height` + `loading="lazy"`；④ 长列表分页/虚拟化（raw/oplog 按 50 条）；⑤ 单条删除加撤销窗口（日志/偏好）；⑥ 弹层 `overscroll-behavior: contain`；⑦ `scrollIntoView` 尊重 reduced-motion；⑧ `animate-spin` 进 reduced-motion 名单；⑨ `ObjectMentionPopover` 提示行 `aria-describedby`；⑩ 表格 `th scope="col"` + `caption` | ~300 | 500 条 raw 导入后历史页秒开；键盘可达全部分页；reduced-motion 下无旋转/平滑滚动 | P2-2/3 | 0 |
| **P2-8** | 清理项（删 IdleDiorama / 历史页跳转 / 元数据测试按钮） | `src/components/IdleDioramaOverlay.tsx:1-447`、`src/utils/idleDioramaState.ts:1-50`、`src/features/CaptureComposer.tsx:23/41/970`；`src/features/HistoryView.tsx:88-94`、`src/App.tsx:5085-5093`；`src/components/ObjectMetaPanel.tsx:169/499` | ① 删 `IdleDioramaOverlay` + `idleDioramaState.ts` + CaptureComposer 引用（−497）；② 删历史页 → 设置页的 `setTimeout` 滚动技巧（保留调试日志按钮直达）；③ 删 `ObjectMetaPanel` 的「测试 AI 补丁合并」开发自测按钮 | **−480** | 首页无 canvas 循环；历史页无跨页 setTimeout；元数据抽屉无开发按钮；`data-*` 锚点全在 | — | 0 |
| **P2-9** | 回收站入口 + `⌘Z` + 删除即恢复 | `src/features/SettingsView.tsx:373-397`、`src/App.tsx:4236-4272`；新建 `src/components/shared/TrashView.tsx`；`src/components/ProgressiveSidebar.tsx`（工具分组） | ① 侧栏「工具」分组加「回收站」（不新开一级），30 天内可恢复 + 彻底删除二次确认；② 删除改为立即执行 + toast「恢复」+ `⌘Z` 同一 UndoBatch | ~150 | 列表点删除 → 对象立即消失 + toast「恢复」；点「恢复」回来；回收站可见 30 天内墓碑；`⌘Z` 撤回 | P1-3、P1-10 | 0 |

**P2 小计：9 项，≈ 600 行（新增 1 290、删除 690）。**

---

## 4. 汇总与门禁

| 阶段 | 项数 | 预估行数 | 出口条件（全部满足才进下一阶段） |
| --- | --- | --- | --- |
| P0 | 12 | ≈ 1 970 | `pnpm check` 全绿；`B-attach-image-1` / `A-custom-2` / `C-qa-1` 三个 QA case 复跑通过；门禁手测脚本（`docs/qa/scripts/verify/D.ts` 扩 2 例）通过；无新增可访问性阻塞 |
| P1 | 12 | ≈ 2 660 | 首页 3 秒验收两档分辨率通过；日历 C1–C9 单测与键盘走查通过；快捷键 Top10 十页一致；`pnpm check` 全绿 |
| P2 | 9 | ≈ 600 | 10 对象 S1–S6 顺序断言脚本通过；设置页 3 组；68 findings 的阻塞/高 = 0；`pnpm check` 全绿 |
| **合计** | **33** | **≈ 5 230** | 阶段内不得跨阶段夹带；每阶段末一次 `pnpm check` + 一次手测清单 |

**每阶段末必须补的验证**（`docs/qa/scripts/verify/`）：
`B-attach-image-1`（P0-4）、`A-custom-2`（P0-5）、`C-qa-1`（P0-2）、`D-agent-4`（P0-7 + 卡号脱敏）、`F-raw-3`（P0-8 新例）、`E-cmd-bill-nopaied`（P0-8 新例）、`G-health`（P0-9 新例）、`G-type-views`（P2 扩 S1–S6 断言）、`G-shortcut`（P1-10 新例）。

**需验证环境（本次 skip 项，仅备注不修复）**：
音频 ASR（`localhost:8000`）、语义召回（`localhost:7860`）——待 dev-one-4090 隧道启动后补跑 `B-attach-audio-1` / `C-semantic-1`；两项均已有契约与单测覆盖，不阻塞 P0。

---

## 5. 风险与回滚

| 风险 | 触发条件 | 缓解 | 回滚 |
| --- | --- | --- | --- |
| **R-1 门禁顺序重排引入双写** | P0-1 在 `App.tsx` 里把 `planTaskIntent` 提前，可能与 `createAgentObject` 共用 `UndoBatch` 导致重复写 | 门禁分支**不进入** `executeAgentLoop`，直接 `return`，UndoBatch 只含 task 创建 | `git revert` 单个 commit（P0-1 独立提交，不与其他 `App.tsx` 改动同 commit） |
| **R-2 `pending_plan` 体积失控** | 长任务计划 steps 可能很大（5 步 × 参数） | 上限 64KB，超出则不持久化 + 文案降级「确认执行」走重跑 | 新增字段为可选，服务端 `additionalProperties: true`，直接停写即可回退到「确认执行」 |
| **R-3 视觉降级掩盖真实故障** | P0-4 把上游 400 一律当能力不足 | 只匹配 `/content\.type \| only support/i`；其它 400 仍抛 `upstream_error`；重跑一次仍失败也抛 | 单个 feature flag：`AI_VISION_FALLBACK=true`（默认 true），置 false 回到现行为 |
| **R-4 字段裁剪误删合法可选字段** | P0-5 白名单裁剪把 spec 里 `additionalProperties: true` 的合法扩展（task `runtime` 等）删掉 | 裁剪只作用于**已注册 spec 的 `properties`**；task 的 `runtime/approval_reasons/error_message` 已在 schema 声明，不会误删；未知 spec 原样放行 | 纯函数 + 单测；关闭开关即恢复旧行为（`CROP_PAYLOAD_TO_SPEC=true`） |
| **R-5 首页三秒面板拖慢首屏** | P1-1 在首页多读 3 个数据源 | 三块**并行** `Promise.all` + 各自 `useEffect` 独立 loading；首屏不等待（骨架 ≤300ms 不显示） | 组件级开关：`HomeDigestPanel` 单点移除即回到单输入框首页 |
| **R-6 日历抽取造成 Todo/Event 回归** | P1-5/6 动 `TodoCalendar` 与 `EventView` 月历 | 先落地共享外壳 + 单测锁定 42 格/`+N`/day panel/逾期红点，再改接入；`docs/qa/` 里「2 视图」断言同步改 | `TodoCalendar.tsx` 保持适配器薄层，回退只需把它改回调用自身旧实现（旧实现保留在 git 历史，单 commit 可回滚） |
| **R-7 光格 token 造成视觉回归/对比度下降** | P1-4 换色后 `quiet` 与状态色对比度 | 6 组 token 全部按 WCAG AA 4.5:1 校验；`STATUS_SEMANTICS` 色点降饱和但保持对比 | 只改 `--sg-*` 数值，回退 = 还原变量块，零组件改动 |
| **R-8 快捷键冲突** | P1-10 新增 `/`、`N`、`V`、`T`、`?` 与输入行为冲突 | 全部走 `objectShortcuts.ts` 统一守卫（输入框 / contenteditable / IME 合成期屏蔽），单文件可审计 | 一个文件关闭全部新键位 |
| **R-9 设置页收敛删掉用户正用的开关** | P2-6 把已实现项折进「高级」 | 只删「预留未实现 / 零使用」；已实现项仅折叠不改名 | 逐个 group 用 feature 常量控制，删除项单独 commit |
| **R-10 文档与代码再次漂移** | P0-12 只改文档不改代码 | 文档改动与对应代码项**同 commit**；`pnpm check` 含 `tsc` 会挡住文档里的类型名错引（间接） | 文档改动独立 commit，可单独 revert |

**统一回滚策略**：每项独立 commit，commit message 带 `P0-1` … `P2-9` 编号；任何一项失败只 revert 对应 commit。P0-1 与 P0-2 因同改 `App.tsx`，必须**分成两个 commit 且后者基于前者**，不得合并。
