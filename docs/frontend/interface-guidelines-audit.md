# 拾光前端界面规范审查（Web Interface Guidelines）

审查依据：`web-design-guidelines`（vercel-labs/web-interface-guidelines @ 434b7f91），按 `references/command.md` 全部规则逐条比对。
审查范围：`src/App.tsx`、`src/features/CaptureComposer.tsx`、`src/components/shared/{Toast,ScopeComposer,DocPreviewModal,DebugFeedbackPanel}.tsx`、`src/features/{SearchView,HistoryView,SettingsView}.tsx`、`src/features/settings/*`（含被引用组件 `ObjectMentionPopover`、`ProgressiveSidebar` 的相关行）。
严重度：**阻塞**（键盘/屏幕阅读器彻底不可用或误用 ARIA）> **高**（失败静默、焦点丢失、破坏契约）> **中**（不一致/可感知但可绕行）> **低**（规范细节/文案）。
统计：阻塞 3 · 高 9 · 中 23 · 低 33（共 68 条）。

> 已通过项（正向确认，不列为 finding）：Toast `aria-live="polite"`（Toast.tsx:276）、关闭按钮 `aria-label`（Toast.tsx:252）、错误内联 `role="alert"`（CaptureComposer.tsx:1281 `errorMsg`）、submitting `role="status"` + `aria-busy`、答案卡 `role="status"` 与引用按钮 `aria-label`（App.tsx:4444-4495）、`prefers-reduced-motion` 已覆盖主要内容动画（index.css:1785）、流式 composer 骨架与 `h-screen overflow-hidden` + `min-h-0` 分层（App.tsx:4912/4992-5120）、`<button>/<a>` 语义（DocPreviewModal 工具栏、SearchView 结果行）、Toast 多行分组不溢出视口。

## 一、Findings

### src/components/shared/Toast.tsx
- Toast.tsx:229 [高] 倒计时文本位于卡片 `role="status"`（Toast.tsx:107）内，每 150ms 计时器驱动（Toast.tsx:75-97）导致屏幕阅读器每秒重复播报倒计时；倒计时应 `aria-live="off"` 并且不放进 live region。
- Toast.tsx:75-97 [中] `setInterval(…,150)` 每 150ms `setRemaining` 触发整卡重渲染；倒计时只需秒级更新（1000ms）且可用 CSS 动画替代。
- Toast.tsx:205 [高] 「拒绝」是 30s 撤销窗口的唯一入口，但 toast 出现时不移动焦点、无快捷键、无焦点提示；键盘用户 Tab 到按钮时可能已临近超时（悬停/聚焦暂停逻辑仅鼠标友好）。
- Toast.tsx:165/205 [低] 多行模式下每行与底部重复渲染同名「拒绝」按钮，缺少对象上下文（应 `aria-label` 带对象名）。
- Toast.tsx:276/107 [低] 外层 `aria-live="polite"` 与内层 `role="alert"/"status"` 嵌套 live region，部分 SR 会双重播报。
- Toast.tsx:270 [低] 提示无 Esc 卸载；键盘用户只能用 Tab 到关闭按钮。
- Toast.tsx:179 [中] 「拒绝」回滚失败/部分冲突（App.tsx:1117）只靠消息文案，无 `aria-live` 之外的持续可见状态；toast 消失后无痕迹。

### src/components/shared/DocPreviewModal.tsx
- DocPreviewModal.tsx:45 [高] `role="dialog" aria-modal="true"` 但无焦点陷阱、无初始焦点、背景未 `inert`、关闭不归还焦点；SR 与键盘用户打开后仍停留在背景页面。
- DocPreviewModal.tsx:28 [中] Esc 监听挂在 `window`，焦点落在 `<iframe>`（:96）内时按键事件不进主文档，Esc 失效。
- DocPreviewModal.tsx:101 [中] `sandbox="allow-same-origin allow-scripts"` 对服务端安全 HTML 赋予同源脚本执行，缺少告知；预览内容本身不需要脚本。
- DocPreviewModal.tsx:60 [低] 弹层无 `overscroll-behavior: contain`；背景文档未锁定滚动。

### src/components/shared/ScopeComposer.tsx
- ScopeComposer.tsx:166 [中] 搜索作用域 composer 用 `position: fixed` + 硬编码 `left: calc(50% + 32px)` / `calc(100vw - 96px)`；侧边栏折叠或拖宽后与内容列中心偏移，破坏「侧边栏折叠零位移」视觉契约，且 390px 视口两侧留白过大。
- ScopeComposer.tsx:150 [低] 「检索 / 新建」说明只放在 `title`，不可访问说明；应 `aria-label` 或可见副文案。

### src/features/CaptureComposer.tsx
- CaptureComposer.tsx:1187 [阻塞] `id="main-capture-input"` 固定常量，而 KeepAlivePane 保活导致同时存在多个 composer 实例（首页/类型页/对象页/搜索页），产生重复 id；:1100 `<label htmlFor="main-capture-input">` 绑定到 DOM 中首个实例（可能是 `hidden` 的保活面板）→ 标签关联错乱。应 `useId()` 生成唯一 id。
- CaptureComposer.tsx:1160-1170 [阻塞] `aria-hidden="true"` 的 @ 引用镜像层内渲染真实 `<button>`（MentionInlineToken，:176-188 移除引用 ×）；aria-hidden 容器内的可聚焦控件对 SR 不可见，且键盘无法到达以删除引用块。
- CaptureComposer.tsx:1385 [中] 转写录音时 textarea 被修改为受控只读（onChange 直接 return，:1220-1224），用户键入被静默丢弃且无「输入已锁定」提示。
- CaptureComposer.tsx:1189 [中] `@` 弹层 `role="listbox"` 与 textarea 无 `aria-activedescendant` / `aria-expanded` / `aria-controls` 关联（ObjectMentionPopover.tsx:45,57），SR 用户无法感知候选项与当前高亮项。
- CaptureComposer.tsx:1270 [中] textarea `focus:outline-none`，唯一的聚焦视觉是装饰性 caret 光晕（aria-hidden），键盘用户看不到稳定焦点环。
- CaptureComposer.tsx:446-458 [高] 添加文档附件后自动 `parseDoc`，失败 `.catch(() => undefined)` 静默降级：用户不知道正文未提取、该轮 triage 只看得到文件名。
- CaptureComposer.tsx:446-458 [高] 上传/解析大文件（服务端上限 25MB）期间无任何进度或「解析正文中…」状态，只有发送按钮禁用。
- CaptureComposer.tsx:760-790 [中] 录音时长计时（`recordSeconds`）与实时转写文本（`liveTranscript`）变化无 `role="status"`/`aria-live`，SR 无法感知录音进行态与转写结果。
- CaptureComposer.tsx:170-172 [低] 建议 chips 用 `onMouseDown={preventDefault}` 阻止聚焦，鼠标点击后焦点不在 chip（键盘 Tab 可达但双通道体验不一致）。

### src/features/SearchView.tsx
- SearchView.tsx:740/762 [阻塞] 结果行内的引用链接用 `<span role="link" onClick>`，无 `tabIndex`、无 Enter 键处理 → 键盘不可达；且嵌在外层 `<button>`（:684）里属于嵌套交互元素（非法 HTML 语义）。应改为真实 `<button>`/`<a>` 且不与行按钮嵌套。
- SearchView.tsx:216 [高] 查询失败（catch）与「未找到匹配的记录」走同一空状态：用户无法区分搜索服务出错 vs 确实无结果，且无重试入口。
- SearchView.tsx:687 [高] 结果行是外层 `<button>` 包裹内层 `role="link"` 的可交互 span（同上），点击引用会触发外层导航与内层 `stopPropagation` 互搏，键盘/触屏难以命中。
- SearchView.tsx:433-441 [中] `role="tablist"/"tab"` 无左右箭头键导航、无 `aria-controls`/`tabpanel`；不完整的 tabs 模式比不用 role 更糟。
- SearchView.tsx:361 [中] `transition-all duration-150` 应为具体属性列表（border/shadow）。
- SearchView.tsx:562/575 [中] 推荐卡片与结果缩略图 `<img>` 无 `width/height`（CLS）、无 `loading="lazy"`。
- SearchView.tsx:135-175 [低] `formatFacet` 手写日期拼接（`getMonth()+1` padStart）而非 `Intl.DateTimeFormat`，与 `formatShortTime` 并存两套格式。
- SearchView.tsx:612 [低] 文案「另有 N 条命中来自已改写的原始输入？」带问号语义不完整。
- SearchView.tsx:609 [低] 结果列表按 50 条分页但 `filtered.filter/map` 每次全量重算；>50 条场景无虚拟化（实际影响有限）。

### src/features/HistoryView.tsx
- HistoryView.tsx:213-240 [中] AI 流水线 / OpLog 两张表全量 `.map` 渲染无分页/虚拟化；OpLog 长期使用后数千行会拖慢设置/历史页。
- HistoryView.tsx:178 [中] 原始输入列表 `rawEntries.map` 全量渲染，`processingRuns.filter` 内嵌 O(n×m)。
- HistoryView.tsx:96-99 [低] 子导航按钮未使用 `role="tab"/aria-selected`，与 SearchView 的 tablist 语义不一致（至少保持一致）。
- HistoryView.tsx:213 [低] 表格 `<th>` 无 `scope="col"` / `<caption>`。
- HistoryView.tsx:128 [低] `snapNote` 快照结果 `<p>` 无 `role="status"`，SR 不播报。

### src/features/SettingsView.tsx
- SettingsView.tsx:216 [中] `feedback` 保存/导入/重置结果条无 `role="status"`/`aria-live`，SR 不播报操作结果。
- SettingsView.tsx:322/637 [低] 向量/ASR 测试结果（`embeddingTest.message` / `asrTest.message`）无 live region。
- SettingsView.tsx:512/525/545 [低] 输入框 `focus:outline-none` 仅靠边框变色作为焦点指示，`focus-visible:ring` 缺失。
- SettingsView.tsx:505-545 [低] BYO 输入无 `autocomplete="off"`（密码管理器误填）、模型名无 `spellCheck={false}`。
- SettingsView.tsx:790 [低] 维度 `type="number"` 缺 `inputMode="numeric"`。
- SettingsView.tsx:290 [低] 重置示例数据的两步确认就地展开，焦点未移到「确认重置」/「取消」，键盘用户需重新寻找。

### src/components/shared/DebugFeedbackPanel.tsx
- DebugFeedbackPanel.tsx:77 [高] `persist` 未捕获 `onSave` 抛错：保存失败时无错误文案、`savedAt` 不更新，用户以为已保存。
- DebugFeedbackPanel.tsx:105 [中] 说明 textarea 仅有 placeholder，无 `<label>`/`aria-label`。
- DebugFeedbackPanel.tsx:112 [低] 三态按钮切换后「已保存」状态（:137）无 `aria-live`，选态结果不播报。
- DebugFeedbackPanel.tsx:77-90 [中] 切换 verdict 立即保存（`void persist`）无失败回滚：等保失败后本地 `verdict` 仍显示选中，与服务端不一致。

### src/features/settings/AiDebugLogPanel.tsx
- AiDebugLogPanel.tsx:395 [中] 单条删除日志图标按钮直接生效，无确认也无撤销窗口（同页「清空全部」有确认，破坏一致性）。
- AiDebugLogPanel.tsx:314 [低] `notice` 导出/清空结果条无 `aria-live`/`role="status"`。
- AiDebugLogPanel.tsx:173 [低] 展开定位 `scrollIntoView({ behavior: 'smooth' })` 未判断 `prefers-reduced-motion`。

### src/features/settings/PreferenceLearningPanel.tsx
- PreferenceLearningPanel.tsx:344/461 [中] 手写偏好输入框与行内编辑输入框均无 `<label>`/`aria-label`（仅 placeholder / 裸 input）。
- PreferenceLearningPanel.tsx:523 [中] 删除偏好直接生效，无确认/撤销。
- PreferenceLearningPanel.tsx:280/288 [低] `notice`/`error` 无 `role="status"`/`role="alert"`。
- PreferenceLearningPanel.tsx:246 [低] 提炼中仅按钮 spinner，无「提炼中…」文案且按钮无 `aria-busy`。

### src/features/settings/DailySweepPanel.tsx
- DailySweepPanel.tsx:100 [低] 「上次扫描」摘要更新无 live region；`summary.text` 变化不播报。
- DailySweepPanel.tsx:68 [低] 开关标签 `<label>` 包 checkbox 没有问题（正向），但未提供可见/可读的「开启/关闭」状态变化播报。

### src/components/shared/ObjectMentionPopover.tsx
- ObjectMentionPopover.tsx:48 [低] 提示行「↑↓ 选择 · Enter 插入 · Esc 关闭」未与 listbox 建立 `aria-describedby`。

### src/App.tsx
- App.tsx:5166-5184 [高] 元数据抽屉 `role="dialog" aria-modal="true"` 无焦点陷阱、无初始焦点、背景未 `inert`、关闭（:5184 `onClose`）不归还焦点；键盘 Tab 会跑到抽屉后方的 composer。
- App.tsx:586 [中] metaOpen 的 Esc 监听只关闭该抽屉，若同时打开 ObjectFormModal/CaptureRoutePrompt 会串关；多层弹层无栈式 Esc。
- App.tsx:805 [中] `refreshState` 一次性 9 路仓储全量读；`handleScopeSubmit` 成功路径上 triage 内部已 `refreshState`，`enrichCreatedClipsWithCapture` 又逐字段 `applyHumanFieldPatch` → 每次提交刷新次数 ≥3，感知为提交后页面抖动。
- App.tsx:1117 [低] `handleRejectToast` 无忙碌态，连点「拒绝」可能重复回滚/重复 toast；`restoreDraft` 后未 `focus()` composer。
- App.tsx:4468 [低] 答案卡「依据」区的 `div aria-label="回答依据"` 无 `role="region"`，aria-label 在 div 上不生效。
- App.tsx:4912 [低] 无跳过导航链接（skip link）；主内容区 `<main>` 存在但周边导航/侧栏 Tab 序列长。
- App.tsx:3325 [低] 搜索作用域无命中时 `setSearchQuery('')` 清空用户输入，触发 AI 创建后用户丢失原检索词。
- App.tsx:5170 [低] 抽屉背景层用 `<div onClick>` 关闭（无键盘处理；close 按钮已存在，属可接受惯例但建议 `aria-hidden` 已具备则保留）。

### 全局（src/index.css / index.html）
- index.css [中] 缺少 `color-scheme: dark`（暗色主题下原生滚动条/表单控件仍亮色）。
- index.css:1785 [低] `prefers-reduced-motion` 列表未包含 Tailwind `animate-spin`（Loader2 仍旋转）。
- index.css:267 [低] `.sg-toast-enter` 未进 reduced-motion 名单。
- 全局 [低] `html` 无 `overscroll-behavior`（弹层内滚动穿透）。

## 二、后端新能力「界面规范接入建议」（只定规范，不设计新视觉）

1. **问答 citations 依据区**（App.tsx:4444 `renderScopeAnswerCard` 已具备基础）
   - 结构：`<section role="region" aria-labelledby="answer-basis-title">` + 标题 `<h4 id="answer-basis-title">依据（N 条）</h4>`；每条依据保持真实 `<button>`，`aria-label="查看引用对象：<标题>（<类型>）"`，字段标签作为可读文本而非纯装饰。
   - 键盘：依据列表不劫持焦点；Tab 可逐条进入，Enter 走已有 `openObjectById`；点击后目标详情页应有一次 `aria-live` 定位播报（「已打开引用对象 X」）。
   - SR：答案主文本 `role="status"`（已有），依据区用 `aria-describedby` 让回答与依据关联；引用被白名单过滤时在可见文案注明「N 条引用未通过校验」。
   - 验收：键盘 Tab 到每条依据并回车可跳转；VoiceOver 朗读「AI 回答」后读「依据 N 条」；对象缺失时按钮仍可聚焦并给出「对象已删除」提示。

2. **到点提醒汇总 toast + ActivityLog**
   - 一条汇总 toast（`role="status"` polite，不 `alert` 抢焦点），文案首行「有 N 条到期提醒」，逐行对象与时间；**不得自动导航**。
   - 每条提醒行保留「查看」按钮（`aria-label="查看提醒对象 <标题>"`），汇总同时写入 ActivityLog，历史页可回查 → 提供「到历史查看全部」入口。
   - 播报：仅播报汇总首行 + 条数；逐行内容不进 live region（避免刷屏）。12s 自动消失后内容仍在 ActivityLog 可查；不提供「拒绝」语义（提醒只读），如需静音用 ack 而非回滚。
   - 验收：SR 只听到一次汇总；键盘 Tab 可达每行「查看」；清空 toast 后历史页仍见 ActivityLog 记录。

3. **每日结算「拒绝 = 整批撤销」倒计时**
   - 倒计时元素 `role="timer" aria-live="off"`，不使用 `tabular-nums` 之外的实时播报；仅剩 5s 时由独立 live region 播报一次「5 秒后将自动接受」。
   - 禁止在倒计时期间抢占焦点；出现时应保证「拒绝」按钮可通过一次 Tab 或快捷键（如 toast 区域获焦后按 R）到达；「拒绝」与「查看」并列且顺序稳定。
   - 超时=接受后不移动焦点；拒绝成功回滚后 `restoreDraft` 必须 `focus()` 回原 composer（补齐 App.tsx:1117 现状）。
   - 验收：打开 SR 不逐秒播报；键盘 3 键内到达「拒绝」；拒绝后焦点回到输入框。

4. **raw 附件 24MB 上传与 MarkItDown 解析降级**
   - 上传前客户端校验大小（与服务端 25MB 上限一致），超限提示含具体数字与下一步（「≤24MB，请压缩或拆分」）；拖拽/选择后立即出现逐文件状态行。
   - 进度：单文件状态 `aria-live="polite"`（上传中… → 已上传 → 正文解析中… → 已解析/解析失败），容器 `aria-busy`；失败**不得静默**（当前 CaptureComposer.tsx:454 静默 catch 需修）。
   - 降级提示：解析失败时在附件 tile 上显示「未解析正文，AI 仅能读文件名」徽标 + 重试按钮；413/超限错误用 `role="alert"` 并给重试。
   - 验收：390px 与桌面选择 30MB 文件见明确超限文案；断网时解析失败可见；SR 听到最终汇总（成功 N / 降级 M）。

5. **受控联网 fetch_page 与只读红线告知**
   - 授权前告知：执行 fetch_page 步骤前在 toasts/步骤列表显示「将受控抓取 <host>（只读）」，不弹阻断式对话框；未授予 `network_read` 时步骤明确写「未授权联网，已跳过抓取」。
   - 只读红线：对只读展示的对象（未知 spec/降级只读卡片）编辑控件应 `disabled` + `aria-disabled`，并附「该对象为只读投影」说明；写入对象后 toast 标注「已写入（AI）」。
   - 告知不可只出现在调试日志；必须在主流程可见（toast 行或步骤列表）。
   - 验收：URL 输入触发抓取时用户可见 host；非授权路径用户可见「已跳过」；只读对象键盘无法触发编辑提交。

## 三、「百倍可用性」Top10 改造清单（不改后端 / 不加依赖 / 最小前端改动 / 感知收益最大）

| # | 改造 | 位置 | 验收检查方法 |
|---|---|---|---|
| 1 | composer 唯一 id（`useId()`），修 label 关联 | CaptureComposer.tsx:1100/1187 | 键盘 Tab：4 个视图各打开一次，Tab 到输入框读屏读到「输入内容」；DOM 中无重复 id（DevTools 查 `main-capture-input` 计数=1/实例） |
| 2 | 解除 aria-hidden 镜像层与移除按钮冲突（按钮移出 aria-hidden，或 token 内提供独立可聚焦删除控件） | CaptureComposer.tsx:1160-1170/176-188 | 键盘：输入 `@对象` 后 Tab 能到「移除引用」并回车删除；VoiceOver 读到该按钮名称 |
| 3 | SearchView 结果行内引用改为真实按钮/链接且不嵌套外层 button | SearchView.tsx:684/740/762 | 键盘：Tab 逐条进入引用并 Enter 跳转；DOM validator 无 button 内嵌 button |
| 4 | 对话/抽屉焦点管理：打开聚焦首元素、Tab 循环、Esc 关闭、关闭归还焦点 | DocPreviewModal.tsx:45、App.tsx:5166-5184 | 键盘：打开后 Tab 不出弹层；Esc 关闭后焦点回到触发按钮；SR 进入 dialog 角色 |
| 5 | 失败不静默：搜索失败态与空结果分离 + parseDoc 失败提示 + DebugFeedbackPanel 保存错误 | SearchView.tsx:216、CaptureComposer.tsx:454、DebugFeedbackPanel.tsx:77 | 断网实测：搜索显示「搜索失败，重试」；上传不可解析文档显示「未解析正文」；反馈保存失败显红字 |
| 6 | Toast 倒计时不进 live region + 1s 节流 + Esc 关闭 + 「拒绝」一次 Tab 可达 | Toast.tsx:75-97/229/276 | SR：toast 出现只播报一次文案不逐秒倒计时；键盘：toast 出现后 Tab 2 次内到「拒绝」；Esc 关闭 |
| 7 | 状态反馈补 `aria-live`（设置保存、测试结果、偏好 notice/error、历史快照） | SettingsView.tsx:216、PreferenceLearningPanel.tsx:280/288、HistoryView.tsx:128 | SR：点击保存后听到「已保存…」；不依赖视觉 |
| 8 | tabs 键盘规范统一（SearchView/HistoryView 筛选加 ←/→ 与 aria-controls，或去掉 role=tab 用 aria-pressed） | SearchView.tsx:433、HistoryView.tsx:96 | 键盘：聚焦 tab 后 ←/→ 切换；SR 报读「tab X of Y，已选中」 |
| 9 | 输入焦点环与 `color-scheme: dark`：textarea/设置输入用 `focus-visible:ring`，html 加 `color-scheme: dark` | CaptureComposer.tsx:1270、SettingsView.tsx:512 等、index.css | 键盘：Tab 到任一输入框可见 2px accent ring；暗色模式下原生滚动条/下拉为暗色（浏览器截图） |
| 10 | 长列表与提交刷新收敛：HistoryView raw/oplog 按 50 条分页；提交成功路径合并重复 `refreshState`；倒计时 150ms→1000ms | HistoryView.tsx:178/213、App.tsx:805/3156、Toast.tsx:75 | 浏览器实测：导入 500 条 raw 后历史页秒开；一次提交只触发 1 次全量刷新（Performance 面板 Network 计数）；CPU 占用下降且无 150ms 抖动 |

### 附：建议的后续小项（超出 Top10，改动同样小）
- `transition-all` → 具体属性（SearchView.tsx:361）。
- 图片补 `width/height` + `loading="lazy"`（SearchView.tsx:562/575）。
- 表格 `<th scope="col">` 与 `<caption>`（HistoryView.tsx）。
- 删除单条日志/偏好加确认或撤销（AiDebugLogPanel.tsx:395、PreferenceLearningPanel.tsx:523）。
- 转写锁定输入时加可见「语音输入中，暂不可编辑」提示（CaptureComposer.tsx:1220）。
- `scrollIntoView` 尊重 `prefers-reduced-motion`（AiDebugLogPanel.tsx:173）。
