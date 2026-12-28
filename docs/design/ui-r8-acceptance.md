# 拾光 R6+R7 对象页统一与表格改造 · 验收记录（Item 49+51）

日期：2026-12-28 · 分支：`lucas4ai/ui-feedback-r1` → `main`

## 1. 交付内容

| # | owner 反馈 | 落地 |
| --- | --- | --- |
| 1 | 全对象页像素级对齐、统一 `ObjectPageShell`、删页面内对象名/说明、第二行工具条 | `ObjectPageShell` 两行骨架：Row1 对象专属 icon + 计数；Row2 左视图切换 / 右筛选排序搜索 + 新建；Row3 内容直接接上；对象名归侧边栏；单视图保留等高占位。全对象页（含 App 全部对象/兜底）接入；实测 9 个对象页 header/toolbar/content 坐标完全一致（`ui-r8-shots/metrics.json`） |
| 2 | 每对象 ≥2 视图、对象页无日历、列表统一 `ObjectTable` | 10 类对象全部双视图：todo/task/idea/bill/event 表格+看板；note/clip/contact/custom 表格+卡片；media 网格/时间线；所有列表视图均用 `ObjectTable`。全站其他列表例外及理由见 `docs/design/object-page-audit.md` §4 |
| 3 | 共享表格真实筛选 + 列配置持久化 + 不横向滚动 + 截断 hover + 次要列收进配置 | `useObjectFilters` 真实筛选（持久化 `shiguang_filters_<urn>`，含清除筛选/生效徽标）；`ObjectTable` 字段配置 popover（`ObjectCheckbox` 勾选显示/隐藏、上下重排、恢复默认，`shiguang_columns_<name>` 持久化；分组表共用 key）；`table-fixed` + `overflow-hidden` 实测 1310/1312 无横滚；`cellTitle` hover 全文；`secondary` 次要列默认隐藏 |
| 4 | checkbox 缩到与 13px 正文匹配并复用 | `ObjectCheckbox` 可见 12px 方框 + 20/16px 热区；Todo 表格/看板卡片、子任务树、列配置、`SubtaskList` 全部复用同一组件 |
| 5 | 平台日历图例：每对象仅专属 icon，hover/focus 展示当前月/周条目数与可点击标题列表，icon/色与事件条同源 | `GlobalCalendarView` 去掉「icon+对象名」静态图例；`CalendarLegend` icon-only 按钮，hover/focus/click 打开面板显示 `{对象名}·{范围}内 N 条` + 可点击条目标题直达详情；范围与格子同源（月 42 格 / 周 7 天），纯函数 `buildLegendRanges` 单测覆盖；视觉全部来自 `specCalendarVisual` |
| 6 | 设计审查 skill 一致性自查 | 按 `web-design-guidelines`（Vercel Web Interface Guidelines，snapshot SHA `d246b02…`）复核改动文件，见 §2 |
| 7 | 验收：全对象深浅色截图（含 hover）、typography 说明、`pnpm check`、CI 部署 + 线上 200/字体 | 截图 `docs/design/ui-r8-shots/`（9 对象 × 浅/深 + calendar/home + 4 张 hover/弹层态 + metrics.json）；typography 见 `docs/design/typography.md` §6；`pnpm check` 全绿；CI/部署见 §4 |

## 2. 设计审查（web-design-guidelines）结果

审查范围：`ObjectPageShell.tsx`、`ObjectTable.tsx`、`ObjectCheckbox.tsx`、`useObjectFilters.tsx`、
`GlobalCalendarView.tsx`、`Calendar.tsx`、`TodoView.tsx`、`TaskView.tsx`、`NotesView.tsx`、`MediaView.tsx`、
`IdeaView.tsx`、`ClipView.tsx`、`BillView.tsx`、`EventView.tsx`、`ContactView.tsx`、`GenericObjectView.tsx`。

发现 → 修复：
1. **列配置原用原生 `<input type=checkbox>`**（与自定义 checkbox 视觉/热区不一致）→ 改用 `ObjectCheckbox`（图标按钮/无 label 控件全部有 `aria-label`）。
2. **日历图例若仅 hover 会键盘/触屏不可达** → 改为 hover + focus + click 三路触发，`aria-haspopup="dialog"` / `aria-expanded` / `aria-controls`，面板条目使用真实 `<button>`，Esc 关闭、点击外部关闭、`focus-within` 不丢焦点。
3. **截断单元格缺全文** → `ObjectTable` 支持 `cellTitle(obj)` 作为 `title` tooltip，各对象关键文本列（标题/摘要/摘录/账户/地点）补全。
4. **图标装饰/焦点环**：新组件所有装饰 icon `aria-hidden="true"`；全部交互控件 `focus-visible:ring-*`（扫描无 `outline-none` 无替代）；仅用 `transition-colors`，无 `transition: all`；遵循 `prefers-reduced-motion`（沿用既有 CSS 规则）。
5. **语义标题**：按 owner 要求页面内不再渲染对象名大标题；`ObjectPageShell` 以 `<header aria-label={label}>` 保留页面语义，对象名由侧边栏/移动端顶栏承担（有意偏离「h1-h6 层级」的视觉重复禁令）。
6. **保留项（非本轮新增问题）**：`tr` 行点击沿用既有 `tabIndex=0 + Enter + focus-visible` 模式；`ObjectCheckbox` 按设计系统使用 `role="checkbox"` 自绘样式（原生 input 无法满足 12px 视觉/热区 token）。

Verdict（ponytail-review 口径）：**Ship** —— 无未测关键逻辑，新增纯函数均有单测；未引入新依赖；仅复用既有 shared 组件。

## 3. Typography 一致性说明

- 未新增任何 `text-[Npx]` 或新字号/字重/字体；全部沿用 `docs/design/typography.md` 6 档 token。
- 对象页：Row1 计数 `text-meta leading-4 tabular-nums`（12/16），icon 18px；
  Row2 控件统一 `text-meta leading-4 font-medium` + `h-11 sm:h-7`；表格表头 `text-meta font-semibold`（12/16），
  单元格 `text-body leading-5`（13/20），数值列 `tabular-nums`，长文本 `truncate + title`。
- 日历图例/面板：`text-meta leading-4 tabular-nums`；与事件条同用 `specCalendarVisual` 对象色。
- 自托管 Inter 已验证：实机 `document.fonts.check('13px Inter') === true`，`body font-family` 以 `Inter` 开头
  （`ui-r8-shots/metrics.json` 每页 `font: true`）。`src/utils/typography.test.ts` 继续通过。

## 4. 验证与部署

- `pnpm check`：**通过**（`tsc --noEmit` 0 error；1083 tests / 1067 pass / 0 fail / 16 skipped；`vite build` 成功）。
- 新增单测：`ObjectTable.test.ts`（主列排序 + checkbox 复用）、`useObjectFilters.test.ts`（真实筛选 + 派生字段）、
  `GlobalCalendarView.legend.test.ts`（月/周范围、条目聚合、专属 icon 唯一性）。
- 实机交互（1440×900）：列配置勾选「标签」→ 刷新后列仍在；筛选「已完成」→ `共 2 / 7 条`、2 行、徽标 `1`；控制台 0 错误。
- 截图：`docs/design/ui-r8-shots/` 共 28 张（9 对象 × 浅/深 18 张、calendar/home × 浅/深 4 张、hover/弹层 4 张、`metrics.json` 1 份、另含行 hover/筛选/字段面板）。
- 线上部署：见提交信息与 coordinator 汇报（push `main` → CI `deploy-image` 推 GHCR → VPS `docker pull` + `deploy-vps.sh`）；
  验证 `https://shiguang.liferecords.top/` 200、`Alt-Svc: clear`、字体 `/assets/fonts/inter-latin-var.woff2` 200 且首页引用新构建资源。
