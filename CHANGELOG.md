# Changelog

本文件记录用户可见变更。格式参考 Keep a Changelog；版本随主应用 `package.json`。

## [Unreleased] — v3.0 阶段 8 收尾 + v3 用户可见变更摘要（item 164，2027-01-01）

### Added（v3 用户可见变更摘要 · 阶段 1–8）

- **Linear 风格统一**：线性调色板（浅/深 token）、四层表面阶梯、三级 hairline、统一 2px accent 50% 焦点环；全站正文基准 **14px**、严格 **6 档字阶（11/12/14/16/18/20）** 与行高唯一映射（§21）。
- **右侧栏统一与字段拖拽（§23）**：9 类对象抽屉 + 日历右栏同一 `DetailPanel` 组件族（label 76/32、label 12/17/500、value 14/24、默认 400 单列、≥520 两列）；字段拖拽排序手柄 + 实时落位指示 + 键盘 + `shiguang_field_order_v1` 持久化 + 恢复默认；<1280 抽屉改为覆盖层（不压缩主区）。
- **DataView 六视图基座（§24）**：9 类对象 + 自定义统一表格 / 看板 / 画廊 / 列表 / 动态 / 时间线；默认视图集（每对象 1–2 个，其余手动新增）；字段完整性 + 旧偏好幂等迁移（`data_views_v2`）；字段恢复（tags/progress/priority/start_at/生日/封面/勾选/徽标）；分组 + 折叠持久化（table/list/gallery/board，只读对象也可分组）；Notion 交互（行选择 / `+ 新建行` / 表头列菜单 / 右键菜单 / 单元格 inline 编辑 / 分组折叠）；四类拖拽（列重排 / 列宽 / 行排序 / 看板跨列）；逐单元格对齐矩阵（文本左 / 枚举左 / 数值日期右 tabular / bool·操作居中、同起点、占位符同档、日期不截、sticky 表头）；手机卡片降级。
- **记录页 4 块信息架构（§26）**：今日状态 / 待处理 / AI 结果 / 最近活动；有事实从顶排、空态垂直居中、composer 恒落底一屏不滚动；对象内联新建输入全量移除（仅保留 `+ 新建行` 弹窗 / 底部 AI composer）。
- **左侧栏（§27）**：折叠 rail 64 恒定、hover 展开覆盖层不透明、垂直位不变、flyout 子项、键盘可达；active 2px accent 竖条。
- **日历（§25）**：右上角对象图例移除；右栏与对象侧栏同源（400 / `DetailPanel`）；点击 / 右键 / 键盘开合；面板展开让位收缩 7 列零遮挡；周视图首屏工作时段 / 事件两行 / 金额缩写 / `<1280` 面板覆盖层（1024×640 列宽 ≥64）。
- **移动端（§28）**：设置页收口（每日结算单行、开关不溢出、读序「文案→状态→开关」、按钮 ≥40 / 输入 16·24 高 44）；FAB 右下且与 Tab 零相交 / Sheet 打开隐藏 FAB / Sheet ≤92dvh 内滚；推荐 chips 单行横滑 + 右缘 24px 渐隐 + 视觉高 **24** / 热区 40；详情 Sheet 长文本空值淡 placeholder；底部 Tab Bar 12/400。
- **设置页（§28.3 / §30）**：桌面按钮 {28,34}、输入 14/24 高 34 + 2px 焦点环、四组信息架构（外观 / 数据与存储 / 自动化 / 高级折叠）；无内部 URN / 绝对路径默认暴露。
- **笔记阅读页主标题 `.doc-title`**：笔记阅读态主标题 18/600/24（§21.3.1/§21.4）。

### Changed

- **行选择列缺省关闭（Item 164 · §24.6.1 #1）**：`ViewConfig.selection?: boolean` 缺省 `false`（持久化到 `data_views_v2`）；`DataViewTable`（含移动卡片）由原先常显改为选择工具条开关开启后显示，刷新保持；全选 / indeterminate / Ctrl·Cmd / Shift / 已选计数 / 清除能力保留。
- **手机推荐 chips 视觉高 32 → 24（Item 164 · §22.5）**：伪元素外扩改为 -10px 维持 44px 热区（≥40 下限），横滑 / 右缘 24px 渐隐保持。
- **`ContactAvatar` xs 字重 600 → 500**（对齐 §21 `--fs-11` 500）。
- **阶段 8 文档 / 注释收尾（Item 164）**：`AGENTS.md` 必读表升级 design.md v3.0（§21–§32 / DataView·Schema 规范 / run-all 验收命令）；design.md §27.2 flyout 取值（展开层右缘 + 4，实测 220）、§23.6 待办 hero 三行拖拽豁免、§25.6 / §24.15 变更记录；4 处陈旧注释清理（`uiKit.ts` / `MarkdownRenderer.tsx` / `ObjectCheckbox.tsx` / `SchemaFieldEditor.tsx`）。

### Removed

- **旧组件 / 死文件清理（Item 164 · Owner 批准）**：`ObjectTable.tsx` / `objectTableModel.ts` / `FieldConfigDialog.tsx` / `Board.tsx` / `boardUtils.ts` / `CardView.tsx` / `AppFlowyViewContent.tsx` / `AppFlowyViewControls.tsx` / `useAppFlowyViews.ts` / `appFlowyViewModel.ts` / `QuickAddShell.tsx` / `ObjectQuickAdd.tsx` / `TodoQuickAdd.tsx` / `ObjectPageShell.tsx` / `ListTools.tsx` / `TableConfigControl.tsx` / `TaskBoard.tsx` / `TodoBoardConfigControl.tsx` / `todoBoardPrefs.ts` / `TodoBoardCard.tsx` / `TaskBoardCard.tsx` / `IdeaBoardCard.tsx` / `HomeDigestPanel.tsx` / `homeDigestRows.ts` 及对应旧单测；`StatusCell` → `shared/statusCell.tsx`、`objectCountText` → `shared/objectMeta.ts`；清 `App.tsx` / 各 View 残留 `onQuickCreate` 与 `shared/index.ts` 旧导出。

### 验证

- `pnpm check` 全绿；`pnpm build` 后 `node scripts/acceptance/run-all.mjs --strict` fail=0；`verify-item162-cdp.mjs` / `verify-item142-cdp.mjs` / `verify-v3-typography-cdp.mjs`（含 `.doc-title` 存在性）全绿；`scripts/verify-item164-cdp.mjs` 实测通过；证据 `docs/design/ui-item164-acceptance.md` + `docs/design/ui-item164-shots/`。

## [Unreleased] — 待办看板独立配置 + 卡片规整；待办表格 / 新建对象残留修复（item 105，2026-12-30）

### Added

- **待办看板独立配置（`shiguang_board_todo`）**：`src/features/todo/todoBoardPrefs.ts` 纯函数偏好模型 + `TodoBoardConfigControl`（桌面共享 `Popover` / 手机共享 `MobileSheet`，仅看板视图渲染）：列顺序 / 显隐（至少留一列）/ 折叠 / 每列 WIP 上限（仅提示不阻止）、卡片显示字段（优先级 / 截止时间 / 子任务进度 / 标签 / 描述摘要）、卡片密度（舒适 / 紧凑）、恢复默认。与表格列偏好 `shiguang_columns_todo` 完全隔离，刷新 / 切表互不影响；`Board` 新增 opt-in props `collapsed` / `onToggleCollapse` / `cardDensity`；看板画布去掉 `-mx-1 px-1` 消除双横向滚动，待办列宽 `min-w-[272px] max-w-[420px] flex-1` 自适应填充。
- **待办表格底部一行式新建 `TodoQuickAdd`**：完整复合输入框（`buildTodoCreatePayload` + `PriorityFlagPicker`，桌面 13px / 手机 16px），聚焦展开优先级 / 截止时间 / 标签，Enter 创建不跳转（`handleCreateObject(..., { navigate: false })`），空态同样可达；表格视图「新建待办」聚焦该输入框，看板视图仍可走完整弹窗。
- **待办一行快捷筛选**：状态 chips（带各状态计数）+ 优先级下拉 + 生效条件 chips + 清除，保留 `ListTools` 折叠筛选与激活数量徽标。

### Changed

- **卡片层级统一**：看板卡片固定为「勾选框 + 标题 / 元信息一行 / 标签一行 / 描述摘要 1 行截断 / 常显快捷操作」；checkbox 沿用 `ObjectCheckbox`（视觉 16px、框→标题 6px、手机热区 20px）。
- **表格列对齐（共享 `ObjectTable` / `columnAlignOf`）**：主列与长文本列左对齐、数值/日期右对齐 + `tabular-nums`、其余居中；表头与单元格同一判定。列间常驻 hairline 列边界，拖拽手柄竖条 `h-full`，hover/拖拽加强（配合 item 95/96 列宽拖拽 / 双击重置 / 恢复默认列宽）。
- **新建对象弹窗 / 表单字段输入统一 body 13/20 档**（`ObjectFormModal` / `SchemaFieldEditor` / `SchemaPayloadForm`）；标题不再使用 15px 大号档；待办 composer 输入框桌面回落 `text-body`（手机仍 `text-strong` 16px）。
- **待办 composer 贴底**：`MobileComposerDock` 新增 `desktopClassName`，待办页去掉多余 `pb-3`，composer 底边距视口底 16px（= `main` padding-bottom，遵守 §4.4 `shrink-0` 末成员、无 sticky / `pb-28`）。

### Fixed

- **不再向用户展示内部协议字段**：新建/编辑表单与详情字段移除 merge hint（`lww` / `crdt` / `append`）与内部字段 key；缺失中文标签的内部 key 补齐（`recurrence_rule` / `duration_s` / `requested_by` / `estimate_minutes` / `runtime` / `approval_reasons` / `error_message` / `is_self` / `nicknames`）；`recurrence_rule` 归入默认隐藏的元字段。
- 文档与验收：`docs/object-ui-contract.md` §12.2、`docs/design/typography.md` §0.3、`docs/design/ui-item105-shots/`（`VERIFY.md` + `metrics.json` + 15 张截图，独立端口 3241 隔离数据目录）、`scripts/verify-item105-cdp.mjs`；回归测试 `src/utils/uiItem105.test.ts`（13 例）+ `src/utils/typography.test.ts`。

### 未做 / 风险

- 看板列宽不可手动拖拽（自适应 + 420px 上限）；折叠列列体不渲染、暂不接收拖入；WIP 仅提示不阻止新建/拖入。
- 表格列对齐/列间 hairline 为共享 `ObjectTable` 全局变化（所有对象页生效）；自定义配方表单 `CustomSpecForm` 输入仍为 15px。

## [Unreleased] — 日历类 agent 工具 + 长期循环归日程（item 100 / ADR-007 §9 / ADR-023 §1.6-1.7，2026-12-30）

### Added

- **应用内 AI Agent 的 4 个只读日历工具**（`packages/core/src/calendar-tools.ts`，`side_effect: none` / `permission: local_read`，注册进 `AGENT_TOOL_SPECS`，客户端编排器 `src/utils/agentOrchestrator.ts` 执行）：`holiday_calendar`（某天日历类型 + 假期名 / 某年法定节假日段 + 调休补班日）、`lunar_convert`（公历 ⇄ 农历含闰月与农历节日）、`lunar_info`（今天/指定日农历 + 当年闰月）、`recurrence_next`（结构化 `recurrence_rule` 或自然语言规则 → 未来 n 次触发，含 `parseRecurrenceText` 最小自然语言解析）。未覆盖年份（法定节假日 2004–2027 / 农历 1900–2100）返回 `ok:false` + correction，模型据此如实回答不猜。agent 系统指令新增第 11/12 条：日历事实必须走工具查；triage 注入追加「今天农历：…」一行。
- **Owner 澄清：长期循环提醒归日程 event，待办只短期** —— prompt 硬规则 10 / 14 / 18 + agent 指令改写；纯函数兜底 `packages/core/src/long-term-recurrence.ts`（`isLongTermRecurringRule` / `todoToEventPayload` / `reclassifyLongTermRecurringItem`：长期 = holiday/lunar/yearly 或无 endsAt/due_at 的定期循环；仅新建时把 todo 改判 event，object 作用域部分更新与「作用域硬锁到待办页」不改判），接入服务端 `sanitizeItems` 与客户端 `create_object`。
- **日程侧补齐循环能力**：`applyRecurrenceRuleToPayload({setStartAt})` 把 event 的 `start_at` 也钉到下一次触发；`daily-sweep` 同时派生 `start_at`（尊重 human field lock）且**长期循环日程不再被 `event_ended` 归档**；人改规则时 system op 同时派生 `start_at`；日程列表新增「重复规则」列（规则 + `· 下次 MM-DD HH:mm`）与移动端 chip；日程详情沿用 `RecurrenceSummary`（规则 + 下次触发 + 未来 3 次 + 结构化编辑）。
- 文档与验收：`docs/adr/007-assistant-agent.md` §9、`docs/adr/023-holiday-lunar-recurrence.md` §1.6/§1.7、`docs/api-contract.md`、`docs/design/ui-item100-shots/`（`VERIFY.md` + `metrics.json` + 7 张截图，独立端口 3242）、`scripts/verify-item100-cdp.mjs`。

### 未做 / 风险

- 「今天农历几号」在 **triage（单轮、无工具循环）** 靠注入的当天农历一行解答；复杂日历问答（某年调休、农历换算、假期前 N 天排期）仍需要走 agent 路径（多步/工具），triage 不调工具。
- todo → event 改判只在「新建 + 带结构化 `recurrence_rule`」时确定性生效：模型若只写自然语言 `recurrence` 或把长期循环塞进 `notes`，没有可靠兜底（不靠关键词猜，避免把「买生日礼物」这类短期待办误判成日程）。

## [Unreleased] — 节假日 / 工作日 / 农历感知的长期提醒（item 92 / ADR-023，2026-12-30）

### Added

- **结构化循环规则 `recurrence_rule`（todo / event，object|null，LWW；ADR-023）**：`freq` = `daily` / `workday`（每个工作日，调休补班日算工作日）/ `weekly` / `monthly` / `yearly` / `holiday`（法定假期**前/后/当天 ± N 天**，`offsetUnit` 取自然日或工作日步进，`holidayNames` 可限定假期）/ `lunar`（农历月日逐年，或每月农历日如初一/十五；`lunarLeap: skip|keep` 闰月策略）；`dayFilter` 表达「日常周末不算，但落点在法定节假日内的周末算 / 只要工作日（含补班日）」；`time` 只给钟点；`endsAt` 失效日。老字段 `recurrence` 降级为人类可读文案，**老数据零迁移**（只显示，不自动触发，UI 明说）。
- **纯函数引擎（`packages/core/src/recurrence.ts`）**：`normalizeRecurrenceRule` / `nextOccurrences` / `nextOccurrence` / `describeRecurrenceRule` / `deriveRecurrenceReminderAt` / `applyRecurrenceRuleToPayload` / `recurrenceDataWarning`。**模型只做语义分类，日期一律由纯函数算**：服务端 triage 用 `applyRecurrenceRuleToPayload` 确定性重写 `reminder_at`（覆盖模型瞎猜的假期日期），prompt 新增硬规则 18 + 只允许用结构化字段，请求上下文注入紧凑年度放假段摘要（`buildHolidayContext`）。
- **内置离线数据（零新依赖）**：`packages/core/src/data/cn-holidays.json`（vendored `chinese-days@2.0.0`，MIT，中国大陆法定节假日/调休/补班日 2004–2027，39KB / gzip ≈3.5KB）+ `packages/core/src/holiday-calendar.ts`（`dayKind` / `holidaySegments` / `isWorkday` / 覆盖年份校验）；`packages/core/src/lunar-calendar.ts`（农历 ⇄ 公历 1900–2100，纯函数，`solarlunar` ISC 年表内联）。**未覆盖年份显式提示，不静默猜**。
- **长期提醒真的「每逢」**：`daily-sweep` 新增 `recurrence_reminder_derived` 分支（抄联系人生日范式：纯函数派生 + 尊重 `field_locks['payload.reminder_at']` + 幂等），把 `reminder_at` 滚到下一次 occurrence；`due-reminders`（ADR-015）一行未改就能反复提醒且同一次不重复响（幂等键仍是 `reminder_at` 逐字）。24h 宽限与 `due-reminders` 静默窗口对齐；过期策略 `isRecurring` 认 `recurrence_rule`。
- **人改规则即刻生效**：`src/App.tsx` 在 `applyHumanFieldPatch` 里对 `payload.recurrence_rule` 用 **system op** 派生 `payload.reminder_at` 与 `payload.recurrence`（不给 `reminder_at` 加 human lock，避免每日结算停止滚动）。
- **展示与编辑**：待办表格新增「循环」列（规则 + `· 下次 MM-DD HH:mm`）、移动端卡行 chip `下次 MM-DD HH:mm`（不再隐藏）；详情页 `RecurrenceSummary` 区块显示规则文案 / 下次触发 / 未来 3 次 / 数据覆盖提示 / 未覆盖年份警告，并可**结构化编辑**（频率 / 假期锚点 / 偏移单位 / 过滤开关 / 农历月日与闰月 / 钟点 / 停用循环）。
- 文档与验收：`docs/adr/023-holiday-lunar-recurrence.md`、`docs/design/ui-item92-shots/`（实测 8 图 + `VERIFY.md` + `metrics.json`，独立端口 3242）、`scripts/verify-item92-cdp.mjs`；schema 文档（`schema-core.md` / `schema-inventory.md` / `object-api-contract.md` / `api-contract.md`）同步。

### 未做 / 风险

- `count`（最多触发 N 次）未实现（只支持 `endsAt`）；不做系统推送（ADR-015 取向不变），超过 24h 宽限的 occurrence 会推到下一次；「国债逆回购」这类金融时点未接交易日历（调休补班日交易所不开市，与本规则「补班日算工作日」不同）。

## [Unreleased] — 修复笔记 Mermaid 流程图线上渲染失败（2026-12-29）

### Fixed

- **```mermaid 流程图生产构建渲染失败（`渲染失败：A is not a function`）**：根因不是 iOS Safari，而是 `vite.config.ts` 的全局 `codeSplitting.maxSize = 320KB` 把 mermaid.core 内部互相循环 import 的模块切成了多个彼此 import 的 chunk，模块顶层 `getConfig()` 在依赖 chunk 求值前被调用 → 生产构建下必崩（Chrome / Safari 一样；dev 预打包成单文件所以不复现）。新增 `vendor-mermaid` 分组（`maxSize: Infinity`、不递归吞依赖），mermaid 整包一个按需异步 chunk。
- **mermaid 10.9.3 → 11.17.2（exact 锁定）**：API 兼容（`initialize` / 异步 `render`）；同时把传递依赖 dompurify 从 3.1.6 带到 3.5.2，关闭 `pnpm audit` 之前那条 high（GHSA-hrxw-jjj6-2g2j）。
- **`MermaidBlock` 并发/主题健壮性**：`import('mermaid')` 只做一次（失败不缓存）、`initialize` 按主题只做一次、所有 `render` 进同一条串行队列、每次唯一渲染 id（同屏多张图不再互踩全局状态）；跟随 App 浅色/暗色主题切换换配色；手机 390px 保持自然尺寸 + 卡片内横向滚动（不再压到 ~6px 字高），≥640px 仍自适应收进卡片；语法错误仍降级为「错误文案 + 源码 + 查看/收起源码」，不阻断笔记编辑与滚动。
- 新增 `src/utils/mermaidDiagram.ts` + `src/utils/mermaidDiagram.test.ts`（主题变量 / 串行队列 / 唯一 id / 错误文案 / 拆包配置回归守卫）。

## [Unreleased] — 修复 iPhone Safari「整屏 / 大块黑屏」（2026-12-29）

### Fixed

- **移动端键盘态挂死（暗色主题整屏黑）**：`useMobileKeyboard` 旧判定 `editableFocused || keyboardInset > 0` 在 iOS Safari 收键盘但焦点仍留在 textarea（下滑 / 滚动收起键盘）时不清 `html[data-keyboard-open='true']`，Tab Bar / 首页卡片 / 标题被隐藏只剩 composer，暗色 canvas `#000000` 即整屏纯黑。改为：`inset > 0` 才持续收起；焦点刚落下只在宽限期（`KEYBOARD_CHROME_GRACE_MS`）内收起；键盘出现过又收起（`keyboardSeen`）立刻放回 chrome；可输入焦点只认会弹软键盘的控件（textarea / text-search-email-url-tel-password-number / contenteditable，排除 select / checkbox / radio / date）；`--keyboard-inset` 夹到视口 60% 防旋转瞬时错报压成 0 高内容区。
- **顶层渲染异常兜底**：`src/main.tsx` 挂 `AppErrorBoundary`（此前无 ErrorBoundary，任一组件渲染 throw 就卸载整棵树、暗色主题下整屏纯黑）；fallback 自带 canvas/ink 语义色 + 重新加载入口。

## [Unreleased] — AI 功能层：自我联系人（「我」）+ 日程参与者 AI 解析 + 过期信息策略设计（2026-12-29）

### Added

- **自我联系人（「我」）**：contact v1.1.0 新增 `is_self`（lww，全局唯一）与 `nicknames`（append，昵称/别名）；`packages/core/src/self-contact.ts` 提供 `planSelfContactSeed` / `findSelfContact` / `isSelfContactProtected` / `sanitizeSelfContactFlag` / 默认参与者助手。IndexedDB / HTTP 仓储 `ensureSeeded` 对既有数据集幂等补建一条固定 `obj_self_contact`（显示名「我」，资料留空可后补），写路径兜底单例，删除路径拒绝（`App.softDeleteObject` + `objectCommands`）。
- **日程参与者 AI 实体解析**：`server/ai/attendee-resolution.ts`（与 triage 同层）——中文模式 + 可注入 LLM 抽取，精确 → 昵称 → 同音 → 包含 → 模糊链接；阈值 / 同音字组 / 触发词 / 提示词集中在 `ATTENDEE_RESOLUTION_CONFIG`；唯一命中直接写 attendee 关系，多候选 `ambiguous` 交用户选择（不静默猜），无命中 `unmatched` 给一键「新建联系人并加入」载荷，默认加入「我」。`POST /api/ai/triage` 新增可选 `contacts` / `self_contact_id` 并在 event item 上返回 `attendees`；新增 `POST /api/ai/attendees/resolve` 独立端点。手动创建日程（`handleCreateObject` / `createScopedObject`）默认写入「我」参与者关系（可移除）。
- **过期信息策略设计**：`docs/design/expired-info-policy.md`（生命周期状态机、配置化规则表 schema、AI 建议时机与频率上限、用户偏好、撤销台账、边界情况、5 个 owner 决策点；机制实现归 worker A）。

## [Unreleased] — 对象 UI 整体整改（owner 第二轮界面反馈 R1–R10，2026-12-28）

### Changed

- **R3 顶栏**：桌面移除 App 顶部条（图标+标题+主题按钮）——消除「顶栏对象名 + 页面对象名」双标题；深浅色切换挪到侧边栏底部工具区；手机端保留顶栏作为唯一标题来源。
- **R5 全 app 日历**：日历升为独立视图（侧栏「视图 → 日历」），整合全部对象：日程按持续时长铺开（周时间轴 / 月整天条）、待办按截止落格、账单扣款徽标、提醒打点，点日期看当天全部条目（按类型分组、专属图标）；对象内日历保留为带该对象过滤的复用。
- **R4/R6/R7/R10 表格化**：待办 / 笔记 / 灵感 / 任务 / 剪藏 / 账单 / 日程 / 联系人列表视图统一为多列表格（新共享 `ObjectTable`，手机降级紧凑卡片）；灵感砍卡片流；字段视觉区分——标签彩色 chip（稳定散列 6 色相）、分类 / 周期 / 站点 soft 徽章、优先级色点、状态语义色点。
- **R1 首页**：composer 占位文案换成拾光定位句式并轮换；「今天要处理的」桌面双列网格（一行两条）。
- **R2 composer**：作用域选择器（全部 / 目标徽标）与工具条按钮收紧（高度、padding、字号一致），去掉「全部 |」竖分隔线。
- **R4 复选框**：待办行 / 卡片复选框统一 16px（手机保留 44px 透明热区）；看板卡片紧凑（列宽 210px、空列占位收紧）。
- **R6 笔记详情**：返回栏到标题的间距收紧（滚动区 py-4→py-3、正文间距 space-y-6→4）；剪藏 / 各详情正文卡片同步收紧。
- **R9 剪藏**：详情页原文快照升为主内容区（标题/元信息下直接呈现，去 720px 内滚上限），高亮摘录移到快照之后。
- **R10 弹层不被裁剪**（owner 第八轮）：表格列配置 / 筛选面板 / 筛选排序下拉 / 作用域选择 / `@` 引用 / 日历图例 / 移动端「+」菜单统一改用共享 `Popover`（portal 到 body + fixed 定位、视口钳制、贴底自动上翻、空间不足内部滚动、滚动/resize 跟随、嵌套弹层只关最上层、关闭归还焦点）；数据 0/1 行时列配置弹层不再被表格 `overflow-hidden` 裁切；空表保留占位行不塌陷、弹层不改变表格布局。
- **R8 定位分析**：任务 / 待办 / 事件三对象字段 / 视图 / 语义对照与收敛建议见 `docs/design/task-todo-event-positioning.md`（只出方案，schema 未动）。
- 新增 UI 自查截图 `docs/design/ui-r1-shots/`（首页 / 待办列表+看板 / 全 app 日历 / 联系人表格 / 灵感表格 / 剪藏表格+详情 / 笔记详情 / 账单表格 / 深色看板）。

## [Unreleased] — 多模型聊天候选池（ADR-021，2026-12-29）

### Added

- **聊天多模型轮询**：`AI_CHAT_CANDIDATES`（分号分隔 `base_url|model|api_key[|label]` 或 JSON 数组）与 `AI_CHAT_MODELS`（共享 base/key）驱动服务端候选池；按序轮转、429/5xx/超时/鉴权失败自动切换并冷却（默认 60s，恢复后重新参与），全失败聚合各候选原因（脱敏）。原有 `AI_CHAT_*` / Gemini 自动作为兜底候选，未配置候选时旧链路零变化。图片继续走 `AI_VISION_*`（ADR-019 不变）；纯逻辑与单测见 `server/ai/chatPool.ts` / `server/ai/chatPool.test.ts`。

## [Unreleased] — Blob 二进制存储分层（ADR-017，2026-12-25）

### Added

- **Blob 二进制可存 NAS MinIO（S3）**：默认仍是本地 `blobs.json`（行为字节级不变）；设置 `SHIGUANG_BLOB_STORE=s3` 即把二进制迁到 path-style S3/MinIO（手写 SigV4，零新依赖），`blobs.json` 只留元数据。读取两级回退（先本地后对象存储），服务端代理拉取，前端零改动；API 契约不变，另增运维路由 `GET /api/repo/blobs/:id/raw`。
- **迁移脚本** `pnpm blob:migrate`：默认 dry-run，`--apply` 写 S3 + sha256 校验 + 断点续跑，`--delete-local` 二次确认后才删本地（先自动备份）。回滚 = env 切回 `local`（未删本地时数据双份）。
- 真机集成测试（endpoint 不可达自动 skip）+ AWS 官方 SigV4 向量单测；`pnpm check` 全绿。

## [Unreleased] — 到点提醒 due reminders（ADR-015，2026-12-25）

### Added

- **到点提醒真正触发**：全系统 `reminder_at`（待办 / 笔记 / 灵感 / 任务 / 剪藏 / 账单 / 日程 / 联系人）第一次有了运行时——打开应用或切回标签页时，服务端权威计算到点清单并弹一条「到点提醒」汇总 toast（每行「查看」跳对象），同时写入时间线（`kind:'system'` 活动日志）。超过 24h 的旧提醒不再补爆（交给每日结算的逾期提示）；同一提醒只响一次。
- **未设提醒的账单**：`due_at` 当天本地 09:00 自动补一条「今日到期」（已付 / 已取消的账单不响）。
- 不自动改对象字段（D3）、不弹系统通知；提醒失败全程静默，不影响应用启动。

## [Unreleased] — 每日结算 daily sweep（ADR-012，2026-12-25）

### Added

- **每日结算（daily sweep）**：一天最多跑一次的时间派生状态推进 —— 日程结束后自动归档（`status='done'` + `reviewed_at`，默认 6h 宽限，缺 `end_at` 时按 `start_at + 2h`）；逾期待办提示（默认 24h 宽限，**默认不自动完成**）；未付账单逾期提醒（**永不自动置已付**，>30 天时改问「是否标记已付？」）；联系人 `reminder_at` 按今天重算到下一次生日/纪念日；剪藏久拖未读提示（7 天）。
- **设置页「每日结算」区块**：开关（meta `daily_sweep_enabled`，默认开）+ 上次扫描时间 + 上次摘要 +「立即扫描」按钮 + 边界说明。
- **启动自动扫描**：一天里第一次打开应用且距上次 ≥20h（`shouldRunSweep`）时静默跑一次；无前台常驻定时器、无系统通知。
- **整批撤销 + 审计**：一项扫描的全部写入共用一个 `UndoBatch`（30s 内点「拒绝」整批还原），每个写入对象一条 `kind:'system'` `ActivityLog`（时间线渲染为「系统自动」行，不进倒排索引）。
- 单测：`packages/core/src/daily-sweep.test.ts`（47 例，逐条规则 + 边界 + 人工锁 + 删除 + 幂等 + 确定性）、`src/utils/dailySweep.test.ts`（20 例，调度窗口 / meta / ActivityLog 去重 / 整批撤销 / 并发删除与改类型）。

## [Unreleased] — 统一对象 Schema 重构（开发期破坏性，2026-12-24）

> 阶段规则：上线前允许破坏性 schema 重构（直接改名/删除/收紧，不保留旧字段）；上线后冻结为只增不减 + 新 URN 主版本（见 `docs/adr/002-data-contract.md` §0）。

### Changed（破坏性字段统一，不保留旧字段）

- **主内容统一为 `content`（merge `crdt`）**：`note.body_md` / `idea.body` / `task.goal` / `clip.snapshot_md` → `content`（note/idea/task 必填，clip 可选；task 由 lww 改为 crdt）；`todo.notes` / `bill.notes` 保留为补充备注。
- **状态统一为 `status`（merge `lww`）**：`note.note_status` / `idea.maturity` / `task.state` → `status`，枚举保留各类型语义；`STATUS_FIELD_BY_SPEC` 全部为 `status`，`STATUS_SEMANTICS` / `StatusBadge` / 筛选 / 统计 / search facet / prompt 同步。
- **置顶**：删除 `note.pinned`，只留 `pinned_at`（`pinned_at != null` 即置顶）；排序、卡片、筛选、属性编辑器、helpers、测试同步。
- **采集/保存时间**：`clip.saved_at` → `captured_at`（与 `media.captured_at` 统一，ISO 8601 带时区）。
- **进度**：`clip.reading_progress` → `progress`（0–1，预留 task 进度）。
- **截止/扣款日**：`bill.next_due_at` → `due_at`（bill 仍为无时区 `YYYY-MM-DD`，全库唯一 date-only 例外；todo.due_at 为带时区 datetime）。
- **要点/摘录**：`clip.highlights` → `key_points`（与 `note.key_points` 统一；UI 文案「高亮摘录」保留）。
- **触发场景/来源**：`idea.source_trigger` 并入 `trigger_context`（一个字段表达触发来源/场景）。
- **关联对象复用 relations store**：删除 `idea.linked_object_ids`，关系统一走 `relations`（`related_to` / `references` / `derived_from`）。
- **`*_at` 描述统一**：所有 `*_at` 标注 ISO 8601 带时区（唯一 date-only 例外 `bill.due_at`）；`bill.reminder_at` 移除「v1 不生效」过时文案。
- **schema 版本**：`note 1.3.0→1.4.0`、`idea 1.0.0→1.1.0`、`task 1.1.0→1.2.0`、`clip 1.1.0→1.2.0`、`bill 1.0.0→1.1.0`、`todo 1.2.0→1.2.1`、`media 1.1.0→1.1.1`、`envelope 1.0.0→1.0.1`（后三者仅描述/版本微调）。
- **文档**：新增 `docs/schema-core.md`（三层结构、核心字段表、类型调色板、对象×核心字段覆盖表、差异字段、自定义类型扩展计划）；同步 `schema-contract` / `schema-inventory` / `object-ui-contract` / ADR-002/003/004/005 / README。

### Added（本地开发数据一次性迁移，不是保留旧 schema）

- `packages/core/src/payload-migration.ts`：`normalizeLegacyObject` / `normalizeLegacyBundle` —— 旧字段名归一化、`note.pinned===true` 且无 `pinned_at` 时以迁移时刻（`now`）写入 `pinned_at`、`idea.linked_object_ids` 转为 `relations` 记录、`field_locks` 键随字段改名。
- `IndexedDBRepository.ensurePayloadMigration`：启动首次打开库时一次性归一化旧对象写回、写入迁移出的 relations、重建 search_docs + 倒排索引，`meta.payload_schema_v2_ready` 标记只跑一次。
- `importBundle` 在校验前自动 `normalizeLegacyBundle`，旧导出包可直接导入；校验仍拒绝缺必填字段的非法包。
- 单测：`payload-migration.test.ts` + `indexeddb-repo.test.ts` 迁移/旧包导入用例。

### Fixed

- 同步 `search-config` 权重/标签与 schema `search_index` 同源；`applySpecCreationDefaults`、scope handlers（含转类型 payload 映射）、seed 数据、AI prompt（spec 清单 / TRIAGE_RESPONSE_SCHEMA / 默认值与禁用字段）全部跟进新字段。

## [Unreleased] — ADR-005 定稿仲裁版（2026-12-24）

### Added（新增）

- **账单对象（第 7 个内置对象）**：列表视图 + 页头三行统计（本月已付 / 未来 7 天待扣 / 订阅年化，按币种分组）+ 快速添加（名称 + 金额）+「标记已付」自动推算下一扣款日 + 应用内待扣横幅（未来 7 天 + 逾期）。
- **自定义对象**：在设置页「新建对象 · 自定义对象配方」创建；六类字段（文本 / 数值 / 金额 / 日期 / 枚举 / 布尔），自动接入侧边栏「对象」二级菜单、作用域输入、检索与操作留痕；经输入框创建走通用 AI triage。
- **导出包**：JSON 全量包新增可选 `custom_specs`（自定义对象定义随包迁移，向后兼容旧包）。
- **设置页**：新增「自定义对象」管理面板（创建 + 删除，删除有存量的定义需二次确认）；规范浏览页含账单 spec。
- `README.md` 与 `CHANGELOG.md`（新建）。

### Changed（变更）

- 账单字段按仲裁收敛为 11 个属性：删除 `recurrence`（与计费周期重叠）、`merchant`（与 `account` 二选一）、`paid_at`（由操作留痕替代，本月已付从 OpLog 派生）；`billing_cycle` 枚举移除 `custom`。
- `due_at` 统一存无时区 `YYYY-MM-DD`；「标记已付」以上一次扣款日为锚点推算下次并单次原子写入，月末账单（如 1/31）不再漂移到 3/28。
- 逾期状态改为派生：payload 只存 unpaid / paid / cancelled，`overdue` 由 `due_at` 实时推导，不再落库。
- AI 分流允许清单补账单（bill）spec；作用域提示注入确切 `spec_urn`，自定义对象可经输入框直接创建。
- 服务端默认只绑定 `127.0.0.1`（`HOST` 可覆盖），并增加 Origin 白名单校验：跨站浏览器请求返回 403 `forbidden`。

### Security（安全）

- `importBundle` 全量校验后才写入：结构校验、`spec_urn` 合法性、逐对象必填字段校验、拒绝空对象集合（旧实现导入空包会清空检索索引）。
- 自定义对象定义注册前逐行校验（URN 形状 / 非内置冒用 / merge_rules 覆盖 / ≤32 字段 / 标题 ≤40 字），不合格定义隔离、不注册、不落库。

### Removed（移除）

- 账单日历视图（列表 + 页头统计已覆盖全部使用场景）。
- 未被消费的 `bill.paid` / `bill.due_approaching` 事件声明与 `resolveStatusField` 死代码；`src/components/modules/` 目录（模块并入 `src/features/bill/`）。

### 数据库

- IndexedDB `shiguang_local_hub` v4 → v5：新增 `custom_specs` store。升级无感；**回滚限制**见 README「数据库」一节（v5 库不能被 v4 代码打开，降级前请先导出 JSON 全量包）。
