# 拾光字体系统与 Type Scale（R6 字体落地版）

> 适用：全 app（首页 / 对象列表与详情 / 平台日历 / 审计页 / 弹层 / toast / 设置）。
> 单一来源：`src/index.css`（`@font-face` + `@theme` 变量与基础层）、
> `src/utils/typography.ts`（`TYPE_SCALE`）、`src/design/designTokens.ts`（`DESIGN_TYPE_SCALE`）。
> 自托管字体：`public/assets/fonts/inter-latin-var.woff2`（48KB）+ `inter-latin-ext-var.woff2`（84KB）+
> `OFL.txt`（SIL Open Font License 1.1）。

## 1. R6 决策：真正自托管 Inter（拉丁）+ 系统黑体（中文）

R3 文档写了 `"Inter", "SF Pro", "Segoe UI", ...`，但仓库里没有 Inter 字体文件，
Windows Edge 实际回退成 Segoe UI（拉丁/数字）+ Microsoft YaHei（中文）混排，不同字形宽度、
基线和高宽比让表格数字、日历与正文观感「奇怪」。R6 起把字体**真正落地**：

| 项 | 决策 | 体积 / 来源 |
| --- | --- | --- |
| 拉丁 / 数字 / 标点 | **自托管 Inter 可变字体**（wght 400–700），按 unicode-range 拆为 latin + latin-ext 两个 woff2 子集 | 48KB + 84KB = **132KB**（`public/assets/fonts/`，随 `/assets/fonts/` 发布） |
| 中文字形 | **系统 UI 黑体栈**，不自托管：Windows `Microsoft YaHei UI` / `Microsoft YaHei`；macOS `PingFang SC`；Linux `Noto Sans SC` / `Noto Sans CJK SC` | 0KB（思源/Inter CJK 全量需数 MB~10MB+，对本地优先首屏不划算） |
| 加载策略 | `@font-face` 声明 `font-weight: 400 700; font-display: swap`；`index.html` 只 preload latin 子集（`crossorigin`），latin-ext 由 unicode-range 按需加载 | 首屏阻塞 0，回退时短暂显示系统 sans 后切换 |
| 外链 | 无（不使用 Google Fonts / CDN，离线与服务端自托管一致） | — |

字体栈（`src/index.css @theme`，`--font-display` 与 `--font-sans` 同序）：

```css
"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI",
"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei",
"HarmonyOS Sans SC", "Noto Sans SC", "Noto Sans CJK SC", system-ui, sans-serif
```

- 拉丁/数字命中 `Inter`（woff2）；中文在该字体无字形时按顺序回退到平台系统黑体：
  Windows → Microsoft YaHei UI，macOS → PingFang SC，Linux → Noto Sans CJK SC。
- `--font-time: var(--font-sans)`；`.sg-time` 与 `.tabular-nums` 只加
  `font-variant-numeric: tabular-nums`，**不覆盖 font-family**（R3 之前的衬线根因已彻底移除）。
- `--font-mono` 只给 **ID / 对象 id / 路径 / 代码块 / JSON / 日志行 / 快捷键 kbd**；
  时间戳、日期、金额、计数、日历数字一律 sans + `tabular-nums`，禁止 mono/serif 数字混搭。
- 日历根节点带 `.sg-calendar`：统一 `font-family: var(--font-sans)` + `font-variant-numeric: tabular-nums` +
  `font-feature-settings: normal`，不混用 stylistic sets / mono / serif。

### Windows 实机渲染结论

在 Windows Edge/Chromium 上以真实页面（深浅色）核对首页、日历月/周、待办表格、审计页：
Inter 负责拉丁/数字、Microsoft YaHei UI 负责中文，同字号下不再出现 Segoe UI 与 YaHei 数字基线错位；
标题/正文/数字列层级由 6 档 token 统一，日历中日期数字、星期表头、日程条、当日清单同一字体栈、
同一 12/16px 微字号阶（仅月份/日期标题用 14/20px semibold）。若未来中文字重仍不满足品牌要求，
再评估只自托管一款 CJK 子集（成本约数 MB，需单独决策），不默认引入。

## 2. 自托管字体清单与校验

- `public/assets/fonts/inter-latin-var.woff2` — 48,368 B；unicode-range：拉丁基本区 + 数字 + 常用标点/货币（U+0000-00FF, U+2000-206F, U+20AC 等）。
- `public/assets/fonts/inter-latin-ext-var.woff2` — 85,164 B；unicode-range：Latin Extended（U+0100-02BA 等）。
- `public/assets/fonts/OFL.txt` — Inter 的 SIL OFL 1.1 授权文本。
- 自动校验：`src/utils/typography.test.ts` 断言字体文件存在与体积范围、`@font-face`/preload/无外链、
  fallback 顺序、`.tabular-nums` 不改字体族、`.sg-calendar` 三个根节点均带统一上下文。

## 3. Type Scale（唯一阶梯：12 / 13 / 14 / 16 / 20 / 24）

实现：`src/index.css @theme` 定义语义字号 token（Tailwind 工具类）：
`text-meta` 12/16 · `text-body` 13/20 · `text-title` 14/20 · `text-strong` 16/24 · `text-display` 20/28 · `text-hero` 24/32。
全站 `text-[Npx]` 硬编码已清零；`text-xs/sm/base/2xl` 也统一映射到同名 token。

| Token | 字号 / 行高 | 字重 | 用途 |
| --- | --- | --- | --- |
| `meta` | 12px / 16px | 400（标签 500） | 辅助说明、时间戳、计数、标签 chip、表头、日历星期/日期/日程条/当日清单 |
| `body` | 13px / 20px | 400 | 正文、列表摘要、字段值、弹层说明 |
| `title` | 14px / 20px | 500–600 | 行标题、区块标题、卡片标题、表单分组、日历月/周标题与当日清单标题 |
| `strong` | 16px / 24px | 500–600 | 强调数字、少量大号正文 |
| `display` | 20px / 28px | 600 | 页面标题 / 详情标题 |
| `hero` | 24px / 32px | 600–700 | 品牌字标等 |

规则：
- 禁止 <12px 正文/说明；字重只用 400 / 500 / 600 / 700（极少）。
- 数字列（金额、计数、时间戳、日期、HLC 展示值）必须 `tabular-nums`；日期/时间一律无衬线。
- 等宽只用于 ID / path / 代码 / JSON / 日志行（`font-mono`）。
- **日历规范（R6）**：星期表头、日期数字、事件 chip 文字、周视图小时尺、当日清单全部使用
  `sg-calendar` 上下文 + `text-meta leading-4`（12/16px）+ tabular-nums；日历内标题（月份/周范围/选定日标题）
  用 `text-title leading-5 font-semibold`（14/20px），不出现第三种字号或 mono 数字。
- **审计页规范（R6）**：时间列统一 `sg-time text-meta leading-4 tabular-nums`（无衬线）；
  run_id/raw_id/对象 id/路径/JSON 保留 `font-mono`；字段值中的裸 ISO 时间继续由
  `formatIsoTimestamps` 格式化为本地 `YYYY-MM-DD HH:mm`。

## 4. 变更落点（R5 → R6）

- `src/index.css`：新增 Inter `@font-face`（latin / latin-ext，swap）；重写 `--font-display/--font-sans`
  （Inter + 系统中文黑体 fallback）；新增 `.sg-calendar`；保持 `.tabular-nums` 只设 `font-variant-numeric`。
- `index.html`：preload `/assets/fonts/inter-latin-var.woff2`；移除过时的「仅系统字体栈」注释。
- `src/components/calendar/{Calendar,WeekGrid}.tsx` / `src/features/GlobalCalendarView.tsx`：
  `.sg-calendar` 根上下文；日历微字号统一 `text-meta leading-4`（含当日清单标题/时间/标签）；
  周视图全天/日程块/星期表头统一 sans + tabular-nums。
- `TaskDetailView` / `ActivityTimelineView` / `HistoryView` / `TrashView` / `SearchView`：
  时间/日期/计数展示去掉 `font-mono`，改 `sg-time` / sans + `tabular-nums`。
- `public/assets/fonts/`：新增 Inter 两个 woff2 子集 + OFL 授权。
- `src/utils/typography.test.ts`：字体落地与规则回归测试。

## 5. 截图对照（Windows Edge / Chromium 实测）

目录：`docs/design/ui-r6-shots/`

| 场景 | 改前 | 改后 |
| --- | --- | --- |
| 首页（浅） | `before-home-light.png` | `after-home-light.png` |
| 首页（深） | `before-home-dark.png` | `after-home-dark.png` |
| 日历月（浅） | `before-calendar-month-light.png` | `after-calendar-month-light.png` |
| 日历周（浅） | `before-calendar-week-light.png` | `after-calendar-week-light.png` |
| 日历月（深） | `before-calendar-month-dark.png` | `after-calendar-month-dark.png` |
| 待办表格（浅） | `before-todo-light.png` | `after-todo-light.png` |
| 待办表格（深） | `before-todo-dark.png` | `after-todo-dark.png` |
| 审计页（浅） | `before-audit-light.png` | `after-audit-light.png` |
| 审计页（深） | `before-audit-dark.png` | `after-audit-dark.png` |

> 改前为 R3/R5 线上/本地实测截图（Inter 未自托管，Windows 回退 Segoe UI + YaHei，审计/日历时间使用 mono）；
> 改后为 R6 自托管字体版本（含 R5 第五轮控件统一后的页面对照）。


## 6. R7 对象页一致性（2026-12-28）

R7 只复用既有 token，**未新增字号/字重/字体**：
- 对象页 Row1：专属 icon 18px + 计数 `text-meta leading-4 tabular-nums`（12/16）；对象名不在页面内渲染（归侧栏）。
- Row2 控件：`ViewSwitcher` / `ListTools` 触发 / `FilterSelect` / 新建按钮统一 `text-meta leading-4 font-medium`（12/16）+ `h-11 sm:h-7`。
- 表格：表头 `text-meta font-semibold text-ink-muted`（12/16），单元格 `text-body leading-5`（13/20）；
  数值列 `tabular-nums`；长文本 `truncate` + hover `title`；次要列默认隐藏（字段配置可开启）。
- 标签/状态/chip：`text-meta leading-4`；checkbox 可见方框 12px 与 13px 正文同量级。
- 日历图例：icon-only + 面板 `text-meta leading-4 tabular-nums`；与事件条共用 `specCalendarVisual` 的对象色。
- 回归：`src/utils/typography.test.ts` 继续断言自托管 Inter、`tabular-nums` 不改字体族与 `.sg-calendar` 上下文；
  实机 `metrics.json` 记录每页 `font: true`（`document.fonts.check('13px Inter')` 为真）。

## 7. R9 Apple HIG 字体栈（2026-12-28）

R9 按 Apple HIG Typography / Color 收敛字体与色彩，**未新增任何字号 / 字重 / 字体文件**，六档 type scale（12 / 13 / 14 / 16 / 20 / 24）与 `tabular-nums` 规则不变。

- 字体栈改为 **Apple 系统字体优先**（`src/index.css @theme`，`--font-display/--font-sans` 同序）：
  `-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "PingFang SC", "Hiragino Sans GB", "Inter", "Segoe UI Variable", "Segoe UI", "Microsoft YaHei UI", ...`
  - macOS / iOS：`-apple-system` 命中 SF Pro（HIG 系统字体，Dynamic Type 语义一致）；
  - Windows / Linux：回退自托管 Inter（R6 子集，`font-display: swap`，preload 不变）+ 系统中文黑体，保留既有可读性；
  - `--font-time: var(--font-sans)`、`.tabular-nums` 不改字体族、`.sg-calendar` 统一上下文均保持并通过 `src/utils/typography.test.ts`。
- 语义色同步迁移到 Apple 中性层（亮 `#F2F2F7` canvas / `#FFFFFF` surface / `#1C1C1E` ink；暗 `#000000` / `#1C1C1E` / `#FFFFFF`），品牌强调色保留拾光金，全部正文色实测 WCAG AA ≥ 4.5:1（明细见 `src/index.css` 注释与 `docs/design/ui-r9-acceptance.md` §2）。
- 新增回归：`src/utils/uiR9.test.ts` 断言 Apple 字体栈前缀、HIG token 与零闪烁约束。

## 8. R10 输入框快捷推荐弱化（2026-12-29）

composer 上方的快捷推荐（suggestion chips）按「参考主流 AI 对话、不抢输入框焦点」收敛，**未新增任何字号 / 字重 / 字体**：
- 推荐区容器与每个推荐项**去掉描边、卡片底色与圆角卡片观感**（`[data-composer-suggestions]` 不再有 `border` / `bg-*` / `rounded-*`），仅在 hover / focus-visible 时出现轻微底色（`bg-surface-muted/70`）与字色加深（`text-ink-secondary`）。
- chip 文案用既有最小档 **`text-meta leading-4`（12/16）** + **`font-normal`（400）** + 弱化色 **`text-ink-muted`**（暗色 `#a1a1a6` / 亮色 `#6e6e73`，两档均 ≥ AA）；首项（`data-suggestion-primary="true"` 仅作测试钩子保留）不再做主按钮式高亮，也不再渲染彩色描边 icon 盒。
- 位置 / aria / 测试钩子 / 点击只填模板不提交不变；移动端仍沿用 R9 紧凑档（视觉 32px + `::before` 44px 热区，字色与字号解耦）。
- 回归：`src/utils/uiR10ComposerSuggestions.test.ts` 锁定去框、`text-meta` / `font-normal` / `text-ink-muted`、测试钩子与 R9 热区不变量；`src/utils/typography.test.ts` 继续断言六档 type scale 与自托管 Inter。

## 9. R12 首页去拥挤 + 快捷推荐轻量升级（2026-12-29）

首页（`capture`）内容列 + composer 从 `max-w-2xl`（672px）放宽到 `max-w-4xl`（896px）；快捷推荐在 R10「去框」基础上做轻量设计升级。**仍未新增任何字号 / 字重 / 字体**：

- 推荐区容器继续保持**无 border / 无 bg / 无 rounded**（外层卡片块不回来）；chip 变为「发丝线小胶囊」：1px `border-line` hairline + 既有档位 `rounded-lg`（12px），常驻 `bg-transparent`，hover / focus-visible 才出现 `bg-surface` 轻填充与 `border-line-strong` 描边加深（`transition-colors`，无位移/缩放动画）。
- 文案仍是 **`text-meta leading-4`（12/16）+ `font-normal`（400）**，层级改由色彩承担：`splitSuggestionSentence` 按全角冒号拆成 `head`（指令标签，`text-ink-secondary`）+ `tail`（说明，`text-ink-muted`）两段同档文字，`head + tail` 与原句逐字符相等（按钮 `textContent` 不变）。
- chip 左侧 6px 语义小圆点（`rounded-full bg-current` + `suggestionAccentClass(icon)`，与 `GlobalCalendarView` 的 `SPEC_CALENDAR_VISUAL[*].accent` 同一对象色板）；没有专属对象语义的动作回落 `text-ink-muted`。首项仍不做主按钮式高亮（`data-suggestion-primary` 仅作钩子）。
- 移动端继续沿用 R9 紧凑档：视觉 32px；因 chip 带 1px 边框（border-box 下 padding-box 高 30px），`::before` 外扩改 7px、容器 padding/margin 同步 ±7px，实测热区仍为 44px。
- 回归：`src/utils/uiR10ComposerSuggestions.test.ts`（R12 修订：容器去框 + chip 发丝线/圆点/双色调/无位移/钩子）+ `src/utils/uiR12HomeBreathing.test.ts`（首页列宽 `max-w-4xl`、布局铁律、对象色同源、文案拆分不变式）；`src/utils/typography.test.ts` 继续断言六档 type scale 与自托管 Inter。
