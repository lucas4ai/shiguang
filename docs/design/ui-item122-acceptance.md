# Item 122 验收报告：design.md v2.0（整合 Linear DESIGN.md）落库 + 3000 端口展示

> 规范权威：`docs/design/design.md` **v2.0（整合版 · Item 122）** —— §0 来源与优先级（`[S]`/`[L]`/`[M]` 合并规则）、§2.1 mono 栈、§7 圆角 / 间距扩展、§8 调色板 + accent-pressed、**§9 层级与深度**（四层表面阶梯 + hairline 三级 + 2px accent 50% 焦点环）、**§10 组件规范**（button / text-input / pill toggle·tab / status-badge / 卡片 / 导航条 token 目录）、**§11 响应式断点与触控目标**、§13 Do's & Don'ts、§14 Iteration Guide、§15 Known Gaps、§16 落地页可选档、§19 与 v1.1 差异表。
> 基线：本地 main `98b2255`（含 item 117 / 118 / 119）；输入 B = `C:\Users\zhangyj\Downloads\DESIGN-linear.app.md`（Linear 营销站 DESIGN.md，仅作结构 / 层级 / 组件状态 / token 组织方式参考）。
> 浏览器实测：**3000 端口生产构建** + 隔离数据副本 `C:\Users\zhangyj\.shiguang\data-item122-3000`；PC 1440×900 + 手机 390×844，浅 + 深，**22 张截图 + metrics.json，0 console error**。

---

## 1. 结论摘要

| 项 | 结果（实测 after） |
| --- | --- |
| 规范 | `docs/design/design.md` 重写为 **v2.0**：§0 来源与优先级 + 全文 `[S]`/`[L]`/`[M]` 标注 + §19 与 v1.1 差异表（14 行）；`typography.md` / `detail-panel.md` 顶部指向 v2.0；`AGENTS.md` 必读表指向 v2.0 并列出 v2.0 新硬约束 |
| 四层表面阶梯 `[L][M]` | `canvas → surface-1..4`：浅 `#f7f7f5 → #ffffff → #ffffff → #f1f1ef → #ecece8`（计算值 rgb(247,247,245) / (255,255,255) / (255,255,255) / (241,241,239) / (236,236,232)）；深 `#111111 → #191919 → #222222 → #2a2a2a → #313131`。v1.1 的 `surface / surface-raised / surface-muted` 保留为 1/2/3 级别名；**新增 surface-4 补档**（中性灰，无 Linear 蓝调） |
| hairline 三级 `[L]` | `hairline` = `--sg-line`（light `#e6e6e2` / dark `#303030`）· `hairline-strong` = `--sg-line-strong`（`#d5d5d0` / `#414141`）· **新增 `hairline-tertiary`**（`#c4c4be` / `#4c4c4c`）；全部 1px solid |
| 焦点环 `[L][M]` | **统一 2px accent 50%**：`--sg-focus-ring: color-mix(in srgb, var(--sg-accent) 50%, transparent)`、`--sg-focus-ring-width: 2px`、`--sg-shadow-focus: 0 0 0 2px var(--sg-focus-ring)`；实测检索输入框 focused → `box-shadow: color(srgb 0.588 0.408 0.122 / 0.5) 0 0 0 2px` + 边框 accent；按钮 focus-visible → `ring 2px accent/50`（`oklab(…/0.5) 0px 0px 0px 2px`）；全仓 150 处 `focus-visible:ring-1` / `ring-accent/30` / `/40` 全部收敛为 ring-2 / 50%（单测断言零残留） |
| 表面层级落地 `[L]` | `.sg-card` = surface-1 + hairline + 圆角 12（实测 light rgb(255,255,255)+rgb(230,230,226)；dark rgb(25,25,25)+rgb(48,48,48)）；`.sg-popover`（菜单）= surface-menu（light 白 / dark surface-3 `#2a2a2a`）+ **hairline-strong** + `--sg-shadow-popover`（实测 light #fff + rgb(213,213,208) + 0 12px 32px 阴影）；弹窗 `[role=dialog]` = surface-1 + hairline + xl 16；`.sg-sheet` = surface-1 + 顶部 hairline；`.sg-surface-2` 深色带可选顶部高光 `inset 0 1px 0 rgba(255,255,255,0.04)`（浅色 `none`） |
| 组件 token `[L][M]` | **button-primary**：light `#96681f` 白字 / dark `#e7b45d` 深字 · 圆角 8 · 高 **34** · 左右 **12** · 13/500；**hover** `accent-hover` · **pressed** `accent-pressed`（light `#6b4a15` / dark `#c99b4c`）· **focus** 2px accent/50；**button-secondary**：surface-1 + hairline + 高 32，hover surface-3 + hairline-strong，pressed surface-4；**text-input**：表面 surface-1 + 左右 12（`px-3`）+ 高 34，focused 保持表面 + 2px 环；**status-badge**：pill + padding **2px 8px** + **11/600**（§5 Badge 档，按规则 2 保留 S，不用 Linear caption 12/400；实测 paddingTop/Bottom 2px、Right/Left 8px、fontSize 11px、fontWeight 600）；**pill toggle / tab**：选中 = **surface-2 抬升 + hairline-strong + ink 文字**（实测 light rgb(255,255,255)+rgb(213,213,208)、dark rgb(34,34,34)+rgb(65,65,65)，不再 accent-soft / accent），idle = hover surface-3 / active surface-4 |
| 扩展圆角 / 间距 `[L]` | `--radius-xs: 4px` · `--radius-xxl: 24px` · `--radius-full: 9999px`（`sm6/md8/lg12/xl16/pill999` 保留）；`--space-xxl: 48px` · `--space-section: 96px`（仅落地页 / 大区块可选，应用内仍 4..32）；TS 镜像 `DESIGN_RADII_EXT` / `DESIGN_SPACING_LAYOUT`，v1.1 的 `DESIGN_RADII` / `DESIGN_SPACING` / `UNIFIED_SIZE_TOKENS.spacingScale` 不变量未动 |
| mono 栈 `[M]` | `"SFMono-Regular", ui-monospace, Consolas, "Liberation Mono", Menlo, monospace`（并入 Linear 的 `ui-monospace` / `Menlo`）；`.sg-kbd` / 代码块 / ID 同源 |
| 手机端并入（原 item 121） | 390×844 实测：浅深两套 **token 与 PC 完全相同**（surface-1 `#fff`/`#191919`、surface-4 `#ecece8`/`#313131`、hairline `#e6e6e2`/`#303030`、焦点环 2px）；待办输入控件 **16px** 平台例外生效；分段选中 surface-2 + hairline-strong；触控 40/44（工具条 36 视觉 + 40 热区、主 CTA / 输入 44）；日历 item 113/118 Sheet 行为与双栏结构未变 |
| 回归 / commit | `pnpm check` 全绿（`tsc --noEmit` + **1631 项单测 / 1612 pass · 0 fail**（19 skip：AI 端点不可达自动 skip）+ `vite build`）；新增 `src/utils/uiItem122.test.ts`（5 组锁定）；校准 `uiItem117`（v2.0 版本 / 章节 / 平台例外 §12 / mono 栈）、`uiItem119`（UI_INPUT 左右 12）、`typography.test.ts`（mono 栈）；不删断言；本地 commit（未 push，`git log -1`：item122 整合提交） |
| 3000 端口 | 生产构建常驻运行：`http://127.0.0.1:3000`（PID **34420**、隔离数据目录 `C:\Users\zhangyj\.shiguang\data-item122-3000`；详见 §5） |

---

## 2. 改动清单

**规范文档**
- `docs/design/design.md`：重写为 **v2.0 整合版**（19 章 + §0）：保留 A（v1.1）全部特别处理条目 `[S]`，并入 B 的 §9 层级与深度 / §10 组件规范 / §11 响应式与触控 / §13 Do's & Don'ts / §14 Iteration Guide / §15 Known Gaps / §16 落地页可选档，§7 / §8 / §2.1 按规则 3 合并调整 `[M]`，末尾 §19 与 v1.1 差异表。
- `docs/design/typography.md` / `docs/design/detail-panel.md`：顶部取代声明升级为 **v2.0（整合版 · Item 122）**（detail-panel 补「表面层级 §9 / 焦点环 2px accent 50%」）。
- `AGENTS.md`：必读表 design.md 行改为 v2.0 口径，并追加 v2.0 硬约束摘要（表面不跳档 / hairline 三级 / 2px accent 50% 焦点环 / 强调色稀缺 / 主 CTA 非 pill / 禁渐变 spotlight / Linear 营销风格不进应用内）。

**CSS token 与工具类（`src/index.css`）**
- `@theme`：`--font-mono` 并入 ui-monospace / Menlo；新增 `--radius-xxl: 24px`、`--radius-full: 9999px`；新增 `--color-surface-1..4`、`--color-hairline` / `-strong` / `-tertiary`、`--color-accent-pressed`。
- `:root`：新增 `--space-xxl: 48px` / `--space-section: 96px`、`--radius-full`；新增 §9 一组：`--sg-surface-1..4`（1/2/3 为旧级别名，4 补档）、`--sg-surface-deep`、`--sg-surface-menu`、`--sg-hairline*`、`--sg-line-tertiary`、`--sg-focus-ring` / `-width` / `-offset` / `--sg-shadow-focus` / `--sg-focus-ring-danger`、`--sg-elevated-highlight: none`、`--sg-accent-pressed: #6b4a15`；`--sg-space-xxl/section`、`--sg-radius-xs/xxl/full`。
- `.dark, [data-theme='dark']`：`--sg-surface-4: #313131`、`--sg-surface-menu: var(--sg-surface-3)`、`--sg-hairline-tertiary: #4c4c4c`、`--sg-elevated-highlight: inset 0 1px 0 rgba(255,255,255,0.04)`、`--sg-accent-pressed: #c99b4c`。
- `@layer base`：全局 `:where(a, button, input, select, textarea, summary, [tabindex]:not([tabindex='-1'])):focus-visible { outline: 2px solid var(--sg-focus-ring); outline-offset: 1px }`（零特异度兜底，不压过 Tailwind 工具类）。
- 新工具类：`.sg-surface-1..4`、`.sg-hairline` / `-strong` / `-tertiary`、`.sg-focus-ring`、`.sg-focus-ring-box`。
- 组件接线：`.sg-card` → surface-1 + hairline + `--sg-radius-card`；`.sg-popover` → surface-menu + hairline-strong + `--sg-radius-popover`；`.sg-sheet` → surface-1 + 顶部 hairline；`.sg-composer-shell` → surface-1 + hairline-strong + `--radius-xl`，`:focus-within` → accent 边 + `--sg-shadow-focus`；`.sg-search-field:focus-within`、抽屉属性字段 `:focus`、`.sg-settings-btn:focus-visible`、`.sg-detail-btn:focus-visible`、`.sg-detail-icon-btn:focus-visible` 全部改 2px accent 50%；`.sg-detail-btn--primary:active` → accent-pressed，`.sg-detail-btn:active` → surface-4。

**TS 镜像（三向同源）**
- `src/utils/typography.ts`：`DESIGN_FONT_MONO_STACK` 并入 ui-monospace / Menlo；新增 `DESIGN_RADII_EXT`、`DESIGN_SPACING_LAYOUT`、`DESIGN_SURFACE_LADDER`（dark/light 5 档）、`DESIGN_HAIRLINES`（dark/light 3 级）、`DESIGN_FOCUS_RING`（2 / 1 / 0.5）。
- `src/design/designTokens.ts`：`DESIGN_PRIMITIVES` 增 `spacingLayout` / `radiiExt`；新增 `SURFACE_LADDER` / `HAIRLINE` / `FOCUS_RING`；`UNIFIED_SIZE_TOKENS.radiiExt`；`RADIUS` 注释 + `DESIGN_RADIUS` 增 `xxl: 24 / full: 9999`；`BORDER` 增 `tertiary`，`focusRing` 40%→**50%**；`COLOR_SEMANTICS` 增 surface1..4 / surfaceMenu / lineTertiary / hairline* / accentPressed / focusRing；`CONTROL_TOKENS.trigger` 增 active 态、`field` → surface-1 + ring 50%；`DENSITY.button.primary/secondary/icon` 增 active 态；`DESIGN_TOKENS` 挂 `surface` / `hairline` / `focusRing`。
- `src/design/uiKit.ts`：`UI_FOCUS` → `focus-visible:ring-2 focus-visible:ring-accent/50`；`UI_BUTTON.variant.primary` → `bg-accent-solid … hover:bg-accent-hover active:bg-accent-pressed`，secondary/ghost 增 hover surface-3 / active surface-4，danger 增 active；`UI_INPUT.base` → `bg-surface-1 px-3` + focused 2px accent/50，`invalid` ring 50%；`UI_BADGE.base` 注释登记 pill + 2px 8px + 11/600，tone 走 surface-3；`UI_TABS` list/trigger 表面 + **triggerActive = surface-2 抬升 + ink**、triggerIdle hover surface-3 / active surface-4；**新增 `UI_SURFACE`**（card / featured / menu / dialog / sheet / nested）。

**组件应用**
- `src/components/UnderlineTabBar.tsx`：分段控件选中态 → `border border-hairline-strong bg-surface-2 text-ink` + 顶部高光阴影；idle → hover surface-3 / active surface-4；选中计数 `text-accent` → `text-ink`（强调色稀缺）。
- `src/components/ui/Tabs.tsx`：Radix Tabs 选中态 `bg-accent-soft text-accent` → `border-hairline-strong bg-surface-2 text-ink`，idle hover surface-3。
- 全仓（`src/components` / `src/features` / `src/design`）焦点环统一：150 处 `focus-visible:ring-1` / `ring-accent/30` / `ring-accent/40` → `focus-visible:ring-2` / `ring-accent/50`（59 个文件）。
- 未改动：表格规范 §4、Markdown §6、控件高度 28/32/34、14 项语义表、`src/features/GlobalCalendarView.tsx` / `calendar/*`（item 118 行为零改动）、业务逻辑与数据 schema。

**测试**
- 新增 `src/utils/uiItem122.test.ts`（5 组）：A 规范落库与来源标注 / B CSS token / C TS 镜像 / D 应用与三态 / E 手机同 token。
- 校准（不删断言）：`uiItem117.test.ts`（v2.0 版本、19 章清单、§0 与来源标记、§12 平台例外、mono 栈）、`uiItem119.test.ts`（`UI_INPUT.base px-3`）、`typography.test.ts`（mono 栈）。
- 新增 `scripts/verify-item122-cdp.mjs`（无依赖 CDP 实测脚本）+ `docs/design/ui-item122-shots/`（22 张 PNG + `metrics.json`）。

---

## 3. 实测证据（3000 端口 · CDP，before/after）

**Token（`getComputedStyle(documentElement)`）**

| Token | v1.1（before） | v2.0 浅色（after） | v2.0 深色（after） |
| --- | --- | --- | --- |
| `--sg-surface-4` | —（缺档） | `#ecece8` → rgb(236,236,232) | `#313131` → rgb(49,49,49) |
| `--sg-surface-menu` | — | `#fff` | `#2a2a2a`（= surface-3） |
| `--sg-hairline-tertiary` | —（缺档） | `#c4c4be` → rgb(196,196,190) | `#4c4c4c` → rgb(76,76,76) |
| `--sg-focus-ring` | ring 1px accent/40 或 3px 18% 光晕 | `color-mix(in srgb, #96681f 50%, transparent)` | `color-mix(in srgb, #e7b45d 50%, transparent)` |
| `--sg-focus-ring-width` / `-offset` | — | `2px` / `1px` | `2px` / `1px` |
| `--sg-elevated-highlight` | — | `none` | `inset 0 1px 0 #ffffff0a` |
| `--sg-accent-pressed` | —（缺档） | `#6b4a15` | `#c99b4c` |
| `--radius-xs` / `-xxl` / `-full` | 4 / — / — | `4px` / `24px` / `9999px` | 同左 |
| `--space-xxl` / `--space-section` | — / — | `48px` / `96px` | 同左 |
| `--font-mono` | `"SFMono-Regular", Consolas, "Liberation Mono", monospace` | `"SFMono-Regular", ui-monospace, Consolas, "Liberation Mono", Menlo, monospace` | 同左 |

**表面 / 组件（实测 computed）**

| 探针 | 浅色 | 深色 |
| --- | --- | --- |
| `.sg-card` | bg rgb(255,255,255) · border 1px rgb(230,230,226) · radius 12px | bg rgb(25,25,25) · border rgb(48,48,48) · radius 12px |
| `.sg-popover`（菜单，PC 待办工具条实测） | bg rgb(255,255,255) · border rgb(213,213,208) · radius 16px · `0 12px 32px rgba(0,0,0,.14)` | bg rgb(42,42,42) · border rgb(65,65,65) |
| `.sg-surface-2` | bg rgb(255,255,255) · border rgb(213,213,208) · box-shadow none | bg rgb(34,34,34) · border rgb(65,65,65) · `inset 0 1px 0 rgba(255,255,255,0.04)` |
| `.sg-surface-4` | bg rgb(236,236,232) | bg rgb(49,49,49) |
| 弹窗 `[role=dialog]`（新建笔记） | bg rgb(255,255,255) · border 1px rgb(230,230,226) · radius 16px | — |
| Tab / pill toggle 选中 | bg rgb(255,255,255)（surface-2）· border rgb(213,213,208)（hairline-strong）· color rgb(34,34,34) · 13/500 · h32 | bg rgb(34,34,34) · border rgb(65,65,65) · color rgb(232,232,232) · 13/500 · h32 |
| Tab idle | 透明 · color rgb(102,102,102) | 透明 · color rgb(160,160,160) |
| button-primary（新建 CTA） | bg rgb(150,104,31) · color rgb(255,255,255) · radius 8px · h34 · 13/500 · px 12 | bg rgb(231,180,93) · 深色字 · h34 · 13/500 · px 12 |
| button-secondary | bg rgb(255,255,255) · border rgb(230,230,226) · h32 · 13/500 | bg rgb(25,25,25) · border rgb(48,48,48) · h32 |
| status-badge（`UI_BADGE` token 实测） | padding 2px 8px · 11px / 600 · radius 9999px | 同左（数值与主题无关） |
| 检索输入框 focused | border rgb(150,104,31)（accent）· `box-shadow: color(srgb .588 .408 .122 / .5) 0 0 0 2px` · h34 · 13px | 同形（accent #e7b45d 50%） |
| 按钮 focus-visible（键盘 Tab） | `ring 2px accent/50`（computed `oklab(…) 0 0 0 2px`）+ outline-width 2px | `ring 2px accent/50`（#e7b45d 50%） |
| 手机 390 待办输入控件 | fontSize **16px**（iOS 平台例外） | 16px |

**手机 390×844 一致性**：浅/深两套 token 与 PC 完全同值（surface-1 `#fff`/`#191919`、surface-4 `#ecece8`/`#313131`、hairline `#e6e6e2`/`#303030`、焦点环 2px）；分段选中 surface-2 + hairline-strong（h32 视觉 + 40 热区）；工具条按钮 36 视觉 / 40 热区；主 CTA / 输入 44；日历 Sheet 未改动。

**Console error**：0（`metrics.json` `consoleErrors: []`）。

---

## 4. 截图清单（`docs/design/ui-item122-shots/`）

| 文件 | 说明 |
| --- | --- |
| `pc-1440-light-capture.png` | PC 浅色 · 记录页（composer surface-1 + hairline-strong + 焦点环） |
| `pc-1440-light-todo-table.png` | PC 浅色 · 待办表格（Tab 选中 surface-2 + hairline-strong；表格规范未变） |
| `pc-1440-light-todo-board.png` | PC 浅色 · 待办看板（卡片 surface-1 + hairline） |
| `pc-1440-light-menu.png` | PC 浅色 · 列表工具菜单（surface-menu 白 + hairline-strong + shadow-popover） |
| `pc-1440-light-detail-drawer.png` | PC 浅色 · 待办详情抽屉（属性字段 focused 2px 环） |
| `pc-1440-light-search-focus.png` | PC 浅色 · 检索输入框 focused（2px accent 50% 环） |
| `pc-1440-light-note-table.png` | PC 浅色 · 笔记表格 |
| `pc-1440-light-note-detail.png` | PC 浅色 · 笔记详情（Markdown §6） |
| `pc-1440-light-object-form-modal.png` | PC 浅色 · 新建对象弹窗（dialog surface-1 + hairline + xl 16） |
| `pc-1440-light-calendar.png` | PC 浅色 · 日历（item 118 双栏 + v2.0 token） |
| `pc-1440-light-settings.png` | PC 浅色 · 设置（表面层级 + 分段选中态） |
| `pc-1440-light-pending.png` | PC 浅色 · 待确认 |
| `pc-1440-light-sidebar.png` | PC 浅色 · 侧边栏（导航选中态 + hairline 分隔） |
| `pc-1440-dark-todo-table.png` | PC 深色 · 待办表格（surface-4 / hairline-tertiary / 顶部高光） |
| `pc-1440-dark-calendar.png` | PC 深色 · 日历 |
| `pc-1440-dark-settings.png` | PC 深色 · 设置 |
| `mobile-390-light-capture.png` | 手机 390 浅色 · 记录页（输入 16 平台例外） |
| `mobile-390-light-todo.png` | 手机 390 浅色 · 待办（触控 40–44、分段选中 surface-2） |
| `mobile-390-light-calendar.png` | 手机 390 浅色 · 日历（item 113/118 Sheet 行为不劣化） |
| `mobile-390-light-settings.png` | 手机 390 浅色 · 设置 |
| `mobile-390-dark-capture.png` | 手机 390 深色 · 记录页 |
| `mobile-390-dark-todo.png` | 手机 390 深色 · 待办 |
| `metrics.json` | 每页 token / resolved / 表面 / 组件 / 焦点 / 合成 badge 实测值 + `consoleErrors` |

复跑：`node scripts/verify-item122-cdp.mjs --base-url http://127.0.0.1:3000 --out docs/design/ui-item122-shots`。

---

## 5. 3000 端口运行信息（留给 Owner）

| 项 | 值 |
| --- | --- |
| 访问 URL | **http://127.0.0.1:3000** |
| PID | **34420**（`node server.js`，监听 `127.0.0.1:3000`；`netstat -ano` 已核） |
| 数据目录（隔离副本） | `C:\Users\zhangyj\.shiguang\data-item122-3000`（由 `C:\Users\zhangyj\.shiguang\data` 复制；主数据目录未被写入；副本内额外 seed 了一条 `i119_todo_table_spec`「表格规范样张」用于表格/Tab 实测） |
| 日志 | `C:\Users\zhangyj\.shiguang\item122-server.out.log` / `item122-server.err.log` |
| 构建 | `pnpm build`（vite build + esbuild server.js），`NODE_ENV=production` |
| 启动命令（PowerShell） | `$env:PORT='3000'; $env:NODE_ENV='production'; $env:HOST='127.0.0.1'; $env:SHIGUANG_DATA_DIR='C:\Users\zhangyj\.shiguang\data-item122-3000'; Start-Process node -ArgumentList 'server.js' -WorkingDirectory 'E:\Project\ORCA\workspace\shiguang\design-v2-merge' -WindowStyle Hidden` |
| 启动命令（bash） | `PORT=3000 NODE_ENV=production HOST=127.0.0.1 SHIGUANG_DATA_DIR=/c/Users/zhangyj/.shiguang/data-item122-3000 node server.js` |
| 查看是否在跑 | `netstat -ano \| findstr :3000`（应显示 PID 34420 LISTENING）或 `curl http://127.0.0.1:3000/api/health` → 200 |
| 停止（按端口 PID，不误杀其它 node） | PowerShell：`Get-NetTCPConnection -LocalPort 3000 -State Listen \| Select-Object -Expand OwningProcess \| ForEach-Object { Stop-Process -Id $_ }`；或 `taskkill /PID 34420 /F` |
| 重启 | 停掉后重跑上面的启动命令即可（`pnpm build` 后 `node server.js`） |

> 说明：进程为独立后台进程（隐藏窗口），本 worker 会话结束后继续运行；如需重新实测，先确认 3000 端口空闲再启动。

---

## 6. 待 Owner 拍板（按默认已执行，可回退）

1. **四层 surface 是否重排现有卡片**：默认只把 `.sg-card` / `.sg-popover` / `.sg-sheet` / 弹窗接线到新阶梯，并把 `.sg-surface-2/4` 作为可复用原语提供；页内散落的 `bg-surface / bg-surface-muted` 未逐一改写（避免视觉回归）。若要「全部列表卡统一 surface-1 + 分组头 surface-3」，需要一轮逐页重排。
2. **Tab / pill toggle 选中态从 accent-soft 改 surface-2 抬升**：按 Linear 规则 3 已改（强调色让给主 CTA / 焦点 / 链接）。若 Owner 更偏好「选中必须带品牌色」，可回退为 `accent-soft + accent` 并保留其余 v2.0 条目。
3. **菜单面在浅色取白（`--sg-surface-menu`）而非 surface-3 暖灰**：因浅色表面亮度到顶，取白 + hairline-strong + 投影观感最好；深色取 surface-3（Linear 语义）。若要浅色也严格走 `surface-3 #f1f1ef`，改一处变量即可。
4. **Linear 大 display 档（80/56/40/28/22 + 负字距）**：按默认**不进应用内**，仅写入 §16 落地页附录（含 `--space-section 96px` / `--radius-xxl 24px` / cta-banner 48px padding / footer 64×32）。
5. **status-badge 文字档**：按规则 2 保留 S 的 **11/600**（Linear 为 caption 12/400）；若 Owner 要 Linear 的轻量感，可改 12/400 并同步 §5 Badge 行。
6. **`.sg-popover` 去掉 `--sg-material-strong` 半透明换 `--sg-surface-menu` 实色**（保留 blur）：观感更「实」，若要保留原半透明材质感，可回退背景为 `--sg-material-strong` 并只改边框档位。
7. **`UI_BADGE` 目前无页面实例**（`src/components/ui/Badge.tsx` 存在但未被业务页面引用）：本次以 token + 合成 DOM 实测锁定几何；如要看到实物，需要在某页（如待确认 / 设置状态区）接入一个 badge 实例。
