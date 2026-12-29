# 样式与主题（浅色 / 深色）

> 单一来源：`src/index.css`（Tailwind 4 `@theme` + `@font-face` + 浅深色 CSS 变量）、`src/utils/typography.ts`（`TYPE_SCALE`）、`src/design/designTokens.ts`（`DESIGN_TOKENS` / `DESIGN_TYPE_SCALE`）；契约源文档 `docs/design/typography.md`。

---

## 1. 字体系统（R6 落地版）

- 拉丁/数字：**自托管 Inter 可变字体** `public/assets/fonts/inter-latin-var.woff2` + `inter-latin-ext-var.woff2`（`@font-face` 带 `unicode-range`、`font-display: swap`、`font-weight: 400 700`），`index.html` 仅 preload latin 子集；**禁止外链 CDN/Google Fonts**。
- 中文：系统 UI 黑体栈回退（Windows `Microsoft YaHei UI` / macOS `PingFang SC` / Linux `Noto Sans CJK SC`），不自托管 CJK。
- `--font-mono` **仅**用于 ID / 对象 id / 路径 / 代码块 / JSON / 日志行 / kbd；时间、日期、金额、计数、日历数字一律 sans + `tabular-nums`（`.sg-time` / `.tabular-nums` 只加 `font-variant-numeric`，不改 `font-family`）。
- 日历根节点带 `.sg-calendar`：统一 `font-family: var(--font-sans)` + `tabular-nums` + `font-feature-settings: normal`。
- 自动校验：`src/utils/typography.test.ts` 断言字体文件、`@font-face`/preload/无外链、fallback 顺序、`.tabular-nums` 不改字体族、`.sg-calendar` 上下文。

## 2. Type Scale（唯一 6 档：12 / 13 / 14 / 16 / 20 / 24）

| Tailwind token | px / line-height | 用途 |
| --- | --- | --- |
| `text-meta` | 12 / 16 | 计数、表头、徽章、日历微字、工具条控件 |
| `text-body` | 13 / 20 | 正文、表格单元格（默认 13px 泄漏点） |
| `text-title` | 14 / 20 | 小标题、字段名 |
| `text-strong` | 16 / 24 | 强调标题、区块标题 |
| `text-display` | 20 / 28 | 页面级展示标题 |
| `text-hero` | 24 / 32 | 首页 hero |

- 全站 `text-[Npx]` 硬编码已清零；`text-xs/sm/base/2xl` 统一映射到同名 token。
- 禁止新增任何字号/字重档位；改排版先更新 `docs/design/typography.md` 与 `typography.test.ts`。

## 3. 圆角与色彩 token

- 圆角三档（`src/index.css @theme`）：`--radius-xs: 2px`（格）/ `--radius-sm|md: 6px`（控件）/ `--radius-lg|xl|2xl|3xl: 12px`（输入框/卡片）；裸 `rounded` 钉为 6px；`rounded-full` 仅状态点。
- 语义色：`--color-canvas` / `--color-surface` / `--color-ink` / `--color-ink-muted` / `--color-accent` 等由 `var(--sg-*)` 驱动，浅/深色在 `:root` 与 `.dark` 切换；状态语义色走 `src/design/statusSemantics.ts:STATUS_SEMANTICS` + `resolveStatus`。
- 组件内颜色优先用 token 工具类（`bg-surface`、`text-ink-muted`、`border-...`）与需要时的 `dark:` 变体（`dark:bg-white/10`），不在 JSX 硬编码十六进制色。
- 对象专属色/日历视觉来自 `src/design/designTokens.ts`（如 `specCalendarVisual`），图例与事件条同源。

## 4. 深色模式

- 切换机制：`<html>` 上 `.dark` 类 + `@custom-variant dark (&:where(.dark, .dark *))`（见 `state-management.md`）。
- 每个新增/改动 UI 必须同时核对浅色与深色（验收截图规范：浅/深各一组）。
- tag chip / 语义徽章用 `xxx-500/10` 浅底 + `dark:` 变体类（见 `ObjectTable.tsx:TAG_CHIP_PALETTE`），避免只写浅色可读的实色。

## 5. Tailwind 4 使用约定

- 入口 `src/index.css` 用 `@import "tailwindcss"` + `@theme { ... }`；`@source not "../docs"` 防 docs 里历史类名生成死工具类。
- 禁止新增 CSS 文件/预处理器/样式库；少量全局基础样式写进 `src/index.css` 基础层。
- 交互过渡只用 `transition-colors`；不用 `transition: all`。

## 6. 反模式

- ❌ `text-[13px]`、新增第 7 档字号、用 `font-mono` 渲染时间/金额。
- ❌ 在 `docs/` 写会诱导 Tailwind 扫描的死类名（已在 `@source not` 规避，新文档同样避免）。
- ❌ 硬编码颜色/圆角/间距魔法数字而不用 token（`designTokens.ts` 已导出 `RADIUS`、`OBJECT_SPACING`、`CONTROL_TOKENS`、`DESIGN_TYPE_SCALE`）。
- ❌ 只做浅色截图就交付（深色回归必须覆盖）。

## 7. 输入框上方快捷推荐（suggestion chips）样式约定（R10）

`src/features/CaptureComposer.tsx` 的 `[data-composer-suggestions]` 是输入框上方的轻量推荐，视觉权重必须**低于**输入框本身（参考主流 AI 对话产品）：

- 容器与 chip **禁止描边 / 卡片底色 / 圆角卡片观感**（不要 `border`、常驻 `bg-*`、`rounded-xl` 卡片块）；需要点击反馈只用 `hover:` / `focus-visible:` 的轻微底色 + 字色变化（`transition-colors`，不写 `transition: all` / 位移动画）。
- 文字只用既有最小档 `text-meta leading-4`（12/16）+ `font-normal`（400）+ 弱化色 `text-ink-muted`；不要 `font-medium`/bold、不要主按钮式高亮，也不要彩色描边 icon 盒。
- 保留 `sg-composer-suggestions` 类、`role="group"`、`aria-label="快捷指令推荐"` 与 `data-suggestion` / `data-suggestion-template` / `data-suggestion-primary` 测试钩子；`onMouseDown preventDefault` + 点击只填模板并聚焦，不自动提交。
- 位置固定为 `.sg-composer-shell` 前一个兄弟（外部上方、`mb-1.5`、`full` 桌面可换行 / `bottom` 单行横向滚动并隐藏滚动条）。
- 移动端继续沿用 R9 口径：视觉高度 32px + `::before` 上下外扩 6px 形成 44px 热区（`src/index.css` 末尾紧凑档），视觉小字与触控热区解耦，不要改回 36/44px 视觉块。
- 回归锁定：`src/utils/uiR10ComposerSuggestions.test.ts`。
