# ADR-018 前端方向：先把真实缺陷修好，再谈体验与视觉

- 状态：已接受（2026-12-26，owner 结论并入 `docs/frontend/00-synthesis-decisions.md` §5）
- 决策依据：`docs/frontend/` 9 份方案文档经 6 轮对抗式拷问后的裁决（过程见 [`grill-log.md`](../frontend/grill-log.md)）、
  前后端能力核查 [`backend-frontend-parity.md`](../frontend/backend-frontend-parity.md)（65 条能力：✅49/⚠️10/❌4/🔁2）、
  2026-12-26 大规模功能验证 [`docs/qa/verification-2026-12-26.md`](../qa/verification-2026-12-26.md)（109 case：104✅/2⚠️/1❌/2⏭️）。
- 影响面：`src/**` 全部 UI、`server/ai/**`（仅错误映射与 prompt）、`server/repo/routes.ts`（仅容错），不改 schema、零新依赖。

## Context

九份前端方案（视觉身份、体验架构、以删换体验、规范审计、对象视图矩阵、日历设计、主流对齐、能力核查、裁决总表）
各自成立，但**合起来不自洽**：19 处事实错引或口径冲突（`grill-log.md` §2），3 个问题被标成「需 owner 拍板」却都有代码级唯一解，
4 条 ❌ 能力里 1 条（`/api/health`）根本不该接 UI，同时**两个真实功能缺陷**（`awaiting_approval` 门禁失真、citations 契约未兑现）
被埋在「体验方案」的二级条目里。而功能验证又暴露出 1 个真实失败（视觉输入链路 400 直接抛给用户）、2 个警告
（自定义 spec 脏字段落库、object 作用域问答丢 citations）与 4 个观察（敏感信息复述、raw-entries 502、批量命令无目标落 AI、规则条数文档漂移）。

若不先钉死「谁是真实缺陷、谁只是风格偏好」，实施阶段会出现三类浪费：
① 按视觉方案重排首页，把 composer 从「绝对居中」改动，与 `object-ui-contract.md` §4.4 铁律半句措辞冲突（实施者各改一半）；
② 按主流对齐方案把 `Enter` 改成提交，但真实输入框是 3 行 textarea（`CaptureComposer.tsx:1189` `rows={isBottom ? 1 : 3}`），
   3 行输入框的 `Enter` 提交会让长文输入无法换行；
③ 按「以删换体验」删掉 Toast 反馈与设置面板，切断 ADR-014 偏好学习与 ADR-009 调试日志的唯一证据源（D2 已否决删除）。

## Decision

### D-018.1 实施顺序按「真实缺陷 → 体验杠杆 → 一致性收敛」，且顺序不可交换

1. **P0 = 正确性与安全**（先修再谈好看）：可访问性 3 个阻塞项、`awaiting_approval` 门禁/取消/依据三处失真、
   citations 双缺口（展示门控 + object 作用域缺 citations）、视觉输入不可读降级、自定义 spec 字段裁剪、
   敏感信息复述防护、raw-entries 容错、批量命令无目标拒绝、接口健壮性（health/rebuild）。
2. **P1 = 体验杠杆**：首页三秒面板、依据卡升格、结果常驻、光格 token、共享日历 C1–C9、主流快捷键 Top10。
3. **P2 = 一致性收敛**：视图矩阵 12 条拉平、设置收敛、68 findings 剩余项、清理项（IdleDiorama、CaptureRoutePrompt 等）。

理由：P0 里的三项（门禁、citations、视觉降级）都是**用户以为已经生效、实际没有**的承诺；任何视觉/布局改动都会把这些承诺埋得更深。
P1 只在 P0 之后做，因为首页三秒面板的数据源（`loadDueReminders` / `buildDailySweepSummary`）依赖 P0-6 的提醒 tick 才不会「面板显示有提醒但到点不响」。

### D-018.2 交互与布局：只补措辞，不改结构

- **首页 `capture` 不引入第二套骨架**。保留「一页不滚动 + composer 是列的最后成员（`shrink-0`）」，只把「绝对垂直居中」改写为
  「空态列居中 / 有事实列顶排」（`object-ui-contract.md` §4.4 已同步）。三秒面板是**输入列内的 `shrink-0` 子块**，
  随列一起居中或顶排，composer 几何契约零变化。
- **`Enter` 提交只应用于单行变体（`type` / `object` / `search` 的 `bottom` 与 `search` 变体）**；首页 `full` 变体保留 3 行
  textarea 与 `⌘/Ctrl+Enter`（`Shift+Enter` 换行两种变体都支持，IME 合成期一律不提交）。
  这既满足主流肌肉记忆（Todoist / flomo 单行速记 Enter 提交），又不破坏「首页可以粘贴一段长文让 AI 整理」的主路径。

### D-018.3 快捷键归属唯一化

- `⌘/Ctrl+B` **只归侧栏折叠**（`ProgressiveSidebar.tsx:105`）。
- 视图切换统一为 **`V` 循环**（从 `TaskView.tsx:137` 的 `⌘/Ctrl+B` 迁移到共享 `objectShortcuts.ts`）。
- `⌘/Ctrl+K` 全局查找、`/` 页内搜索、`N` 新建（= 聚焦 composer，不开模态）、`T` 今天、`?` 快捷键总表、`Esc` 逐级退出、`⌘/Ctrl+Z` 撤回当前 UndoBatch。
- 单字母键在输入框聚焦 / IME 合成期一律屏蔽（复用 `isComposingRef`）。

### D-018.4 视图与删减：骨架统一，视图数封顶，入口只留一条

- 保留 `object-view-matrix.md` 的「1 骨架 + ≤2 视图 + ≤2 页内控件」。**Todo 日历按 D6 保留**，改为接入共享 `Calendar`（月 + 周），
  与 Event 共用一套网格数学与 cursor 契约；Note 表格视图砍除（与「全部对象」字段表重复）；Custom 固定 `list + table`。
- **Todo / Bill 页内速加行砍除**，新建只留「新建X」按钮 + 底部 composer + `N` 键。
- `IdleDioramaOverlay`（447 行 + `idleDioramaState.ts` 50 行）删除：零结构化产出、首页常驻双 canvas。
- `CaptureRoutePrompt` 阻断模态改为「结果条就地改判」（D3：高置信度自动、低置信度才问）。
- Toast 的「反馈」按钮**不删但降级**（D2：一键 👍/👎，说明框收起），并保留「拒绝」自动写 `verdict:'wrong'` 作为偏好证据。

### D-018.5 可观测面一次接齐，运维端点明确不接

- `health()` 提升进 `AppRepository` 接口（补 `blob_store` 字段），设置页「本地存储」用**一行状态**同时展示
  一致性 / 自愈次数 / 最近自愈时间 / 重建中 / blob 存储后端，手动重建改为**服务端权威空体重建**（不再传客户端快照）。
- `GET /api/health` 标注「运维专用、不接 UI」，前端引擎状态继续走 `GET /api/ai/providers`。
- 设置页「多端同步通道（Phase 2 预留）」从 4 个可保存选项收敛为一句只读说明（后端无传输层，ADR-008 §7 未实现）。

### D-018.6 真实缺陷的处理归属：后端修契约，前端修告知

| 缺陷 | 归属 | 实施项 | 不可妥协的约束 |
| --- | --- | --- | --- |
| 视觉输入上游 400 | 服务端 | P0-4 | 把「上游拒绝 image content」映射成**正常 200 + `unreadable` 附件说明**（而不是 400 `invalid_request`），前端 tile 显示「不可读」徽标；不得因模型能力不足而静默丢附件 |
| 自定义 spec 脏字段 | 客户端 + core | P0-5 | 落库前按 `payload_schema.properties` 裁剪并记 correction；不改 `additionalProperties` 语义 |
| 敏感信息复述 | prompt + 客户端 | P0-7 | prompt 增加「不复述敏感值原文」，客户端对 answer 做兜底脱敏（命中卡号/证件号模式时替换为尾号） |
| citations 缺失 | prompt + 客户端 | P0-2 | prompt 对 object 作用域强制 `{text, citations}`；客户端在 `targetObjectId` 存在且模型未给 citations 时补一条当前对象引用（真实 id，不编造 fields） |
| 到点提醒不主动 | 客户端 | P0-6 | 可见时 60s tick，复用现有 30s 冷却与幂等 ack；**不引入后台定时器 / 系统通知** |

### D-018.7 视觉方向：光格 token 是替换数值，不是新增层

`--sg-canvas/surface/ink/light/rule/quiet` 与圆角 2/6/12、零阴影、零渐变、系统字体（移除 Google Fonts 外链）、
时刻数字用衬线 + `tabular-nums`。只改 `src/index.css` 的 `--sg-*` 与 `src/design/designTokens.ts` 数值，
导出形状与所有 `data-*` 测试锚点不变。动效只保留三处语义动效，`prefers-reduced-motion` 全部降级为瞬时。

## Consequences

**正面**

- 顺序明确后，P0 的 12 项可以在一周内并行推进，且每项都有可执行验收（见 `implementation-plan.md`）。
- 「需 owner 拍板」清零：`Enter`、`⌘/Ctrl+B`、速加行、E17 四问全部由代码事实决定，不再阻塞实施。
- 契约措辞与代码对齐后，`object-ui-contract.md` §4.2/§4.4 不再与 `mainstream-alignment.md`、`experience-architecture.md` 互相矛盾。
- 65 条能力的口径从「75.4% 严格接通」变为可交付的「P0/P1/P2 清零路径」，而不是一份清单。

**负面 / 代价**

- 首页从「只有一个居中输入框」变成「输入列 + 三块面板」，视觉上不再极简；靠 `IdleDioramaOverlay` 删除与光格降噪抵消。
- 服务端把视觉输入的 400 改为 200 + `unreadable`，会改变 `/api/ai/triage` 的一个既有错误分支（`server/ai/app.ts:sendAIError` 保持不变，只在 `runAITriage` 内降级）。
- 自定义 spec 裁剪会改变「AI 写了什么就存什么」的现状，属于**收紧**行为，需在 `docs/object-api-contract.md` §5 记录 correction 语义。
- `V` 视图键是新增肌肉记忆，与 TaskView 既有 `⌘/Ctrl+B` 冲突期会短暂不适；保留 `⌘/Ctrl+B` 折叠侧栏作为补偿。

**不可回退项（红线）**

- 不做任务执行可视化 / 实时围观 / 中断（owner 否决，`docs/audit/roadmap-commercial.md:71`）。
- 不做系统通知、后台常驻定时器、自动画像 / 自动启用偏好、自动把账单置已付。
- AI 不可调用 merge / delete / convert / purge（C5 永久两段式）。
- 零新依赖；不恢复 `.sg-main-grid` / `--sg-composer-space`；不禁用「拒绝」30s 撤销。
- 依据白名单（ADR-011 §3）与 `field_locks` 一条不放松。

## Alternatives rejected

| 备选 | 为什么否决 |
| --- | --- |
| **先做视觉与首页重排，后修缺陷**（boxfish + selkie 的第一阶段顺序） | 会把「授权门禁」「依据丢失」藏到更深处；且首页重排会与 §4.4 半句措辞冲突，实施者各改一半 |
| **原样删除 14 项（damselfish 全量）** | 删 Toast 反馈切断 ADR-014 证据源（D2 否决）；删多视图旋钮切断刚建好的专属槽（D5 否决）；删同步占位后无替代说明会让用户以为「同步可用」 |
| **9 对象收敛为 1 个侧栏入口 + 页内筛选**（damselfish §2.1） | 与 D5「保留专属交互」冲突，且对象类型页是主要导航锚点；主流产品也都是每类一个入口（Notion / Todoist / Photos 一致） |
| **`Enter` 一刀切全变体提交** | 首页 3 行 textarea 无法换行，破坏「粘贴长文让 AI 整理」主路径（`visual-identity.md` §3 要求首页可写长句） |
| **`⌘/Ctrl+B` 保留给 TaskView 视图切换** | 侧栏折叠是跨全产品的既有习惯（`ProgressiveSidebar.tsx:105`），对象页局部抢键会导致「同一个键在不同页做不同事」 |
| **砍 Todo 日历（matrix 原建议）** | D6 已修订；抽共享 `Calendar` 后「与 Event 月历重复」的前提消失 |
| **把 `/api/health` 接入设置页** | 它是部署自检端点；`/api/ai/providers` 已覆盖用户需要的引擎状态，接进 UI 只会增加一个「运维面板」噪音 |
| **引入第三方日历/日期库解决周视图** | 零新依赖红线；纯 CSS grid + 纯函数可满足（`calendar-design.md` §9） |
| **为可访问性单开一次性「无障碍改造阶段」** | 无障碍问题必须跟随对应组件的第一次改动一起修，否则同一文件被改两次、`data-*` 锚点回归风险翻倍 |
