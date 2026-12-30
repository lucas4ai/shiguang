# Item 117 验收报告：design.md v1.1 落库 + 全局 token / 基础层

> 规范权威：`docs/design/design.md`（Owner v1.1，13px 正文基准；字体栈按 Owner 落库校准）。
> 旧规范（`docs/design/typography.md` / `docs/design/detail-panel.md` / `docs/design/typography-inventory.md`）顶部均已加「已被 design.md 取代」提示，仅保留历史沿革与工程契约补充。
> 基线：本地 main `b26348d`；浏览器实测：独立端口 `3272` + 隔离数据副本 `../.qa-item117-data-3272`（未触碰 `3000` 与 `~/.shiguang/data`）。

---

## 1. 结论摘要

| 项 | 结果 |
| --- | --- |
| 规范落库 | `docs/design/design.md` = Owner v1.1 全文 + §11 平台例外 / 落库补充；三份旧文档加取代声明；`AGENTS.md` 必读表新增 design.md（UI 权威规范） |
| 字体栈 | `--font-sans` / `--font-display` = `Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`（Owner 指定顺序）；`--font-mono` = design.md；旧栈（SF Pro / Hiragino / Noto / HarmonyOS / ui-monospace / JetBrains Mono / system-ui）清零；自托管 Inter 仍 preload + swap，实测 `document.fonts.check('13px Inter') === true`（20 个场景全部 true） |
| Primitive token | `--fs-11..20`、`--weight-regular/medium/semibold`、`--space-1..8`(4/8/12/16/20/24/32)、`--radius-sm/md/lg/xl`(6/8/12/16)+`--radius-pill`(999)、`--control-height-sm/md/lg`(28/32/34)、`--table-header-height:38px` / `--table-header-px:13px` / `--table-row-height:46px` 落库 CSS；`src/utils/typography.ts`（`DESIGN_*`）与 `src/design/designTokens.ts`（`DESIGN_PRIMITIVES` / `UNIFIED_SIZE_TOKENS`）同源镜像 |
| 语义字号阶梯 | 全站（含手机）同一套：meta 11/16 · label 12/17 · body·ui·reading 13/22(1.7) · title 14/21 · brand 15/22 · strong·section 16/24 · display 18/24(1.35) · hero 20/28；旧 10/17/22/28 不再作为内容档（10 仅装饰：头像首字 / Tab 数字徽标） |
| 颜色与主题 | design.md §8 light/dark 调色板映射进 `--sg-*`（Tailwind `@theme` 同步；`.dark` + `[data-theme='dark']` 双入口）；文字色对 canvas/surface 与实心 CTA 白字全部 WCAG AA（浅 + 深） |
| Markdown（§6） | `.markdown-body` 系列 CSS 落 `src/index.css`，`MarkdownRenderer.tsx` 改语义结构（标题 / 段落 / 列表 / 引用 / code / pre / 表 / `.meta` 交给 CSS），`NoteBodyPanel` / `ClipDetailView` 自动生效 |
| 回归 | `pnpm check` 全绿（tsc + 1609 项单测 + vite build），新增 `src/utils/uiItem117.test.ts`（7 组锁定）；旧测试按新规范校准（不删断言，保留不变量精神） |
| 浏览器实测 | 20 张截图 + `metrics.json`（PC 1440×900 / 手机 390×844 / 浅+深），0 console error |

---

## 2. 改动清单

**规范文档**
- 新增 `docs/design/design.md`（Owner v1.1 全文；§2.1 / §9 字体栈按 Owner 指定替换；新增 §11 平台例外与落库补充 + 对比度校准登记）。
- `docs/design/typography.md`、`docs/design/detail-panel.md`、`docs/design/typography-inventory.md` 顶部加醒目取代声明。
- `AGENTS.md` 必读文档表新增 design.md 行（UI / 字号 / 间距 / 圆角 / 颜色 / 主题 / Markdown 渲染唯一权威）。

**token 与基础层（`src/index.css`）**
- `@theme`：字体族（sans/display/time/mono）、圆角阶梯（sm6/md8/lg12/xl16）、语义色新增 `--color-surface-raised`、Type scale 全量重定 + 新增 `--text-label` / `--text-brand`、tracking（tight/normal 0，wide 0.02em）。
- `:root`：design.md primitive token + 浅色主题调色板 + 语义排版别名（新增 `--sg-text-label` / `--sg-text-brand`）+ `--sg-table-*`；`.dark, [data-theme='dark']`：深色调色板。
- 基础工具类：`.sg-meta` / `.sg-subtle` → 11/16；新增 `.sg-label` 12/17；`.sg-field-label` → 12/17 500；`.sg-tag` 加 `font-weight: 500`（11/500 胶囊，`.sg-tag__mark` 9px 保留）；`.sg-kbd` 11。
- 新增 `.doc-title` + `.markdown-body` 系列（design.md §6 / §9 逐条）。
- 手机断点：删除 `--text-*` / 语义字号的整段降档覆盖（旧 Item 89 v4），仅保留**输入控件 ≥16px 平台例外**（`input/textarea/select` + composer 主输入 `--sg-text-strong` 16/24）；`.sg-large-title` 改 600 / 字距 0 / 紧凑态 16/24。

**TS 同源镜像**
- `src/utils/typography.ts`：新增 `DESIGN_FONT_STACK` / `DESIGN_FONT_MONO_STACK` / `DESIGN_FONT_SIZES` / `DESIGN_FONT_WEIGHTS` / `DESIGN_SPACING` / `DESIGN_RADII` / `DESIGN_CONTROL_HEIGHTS` / `DESIGN_TABLE_METRICS` / `DESIGN_MARKDOWN_SCALE`；`TYPE_SCALE` 档位改新阶梯（新增 `docTitle` / `brand`）。
- `src/design/designTokens.ts`：`DESIGN_PRIMITIVES` 镜像；`DESIGN_TYPE_SCALE` / `UNIFIED_SIZE_TOKENS`（typography 增 label/brand、手机=桌面、spacing/radii/controlHeights/table）/ `CONTROL_TOKENS` / `DENSITY.button`（控件字号走 12/17 label 档：小按钮 12px）/ `DESIGN_RADIUS` / `COLOR_SEMANTICS`（增 surfaceRaised / inkSubtle）。
- `src/design/uiKit.ts`：`UI_BUTTON` size / `UI_INPUT`（base 13/22）/ `UI_BADGE`（11/600）/ `UI_TOOLTIP` / `UI_DIALOG.title`（16/24 = section）/ `UI_TABS` / `UI_TYPOGRAPHY`（增 label）。

**组件层（只做与 token / 基础层绑定的收敛）**
- `src/components/MarkdownRenderer.tsx`：标题 / 段落 / 列表 / 引用 / 行内 code / 代码块 / 表格 / `.meta` 全部交 `.markdown-body` CSS；根节点挂 `sg-md markdown-body`；不再有 `text-[0.85em]`、`tracking-tight`、Tailwind 裸字号拼盘。
- `src/components/ProgressiveSidebar.tsx`：品牌字标 `text-brand font-bold`（15/22，全站唯一 `font-bold`）。
- 全站扫描收敛：`text-meta` 按 design.md §5 语义分流 —— 表头 / 次级说明 / 错误警告 / 面包屑 / 筛选标签 / 小按钮 / 输入 / 大写徽标签 → **`text-label`（12/17）**；metadata / time / count / badge / helper / tooltip / 快捷键 → **`text-meta`（11/16）**；删除了 232 处冗余 `leading-4`、43 处 `text-meta leading-5`、52 处 `text-body leading-5`、2 处 `text-reading leading-7`（改由字号档自带行高）；移除 20 处 `tracking-tight`。
- `src/components/NoteBodyPanel.tsx` / `SchemaFieldEditor.tsx`：Markdown 源码编辑器随 reading 档 13/22（等宽）。
- `src/features/ObjectWorkspace.tsx`（doc 标题）/ 详情面板等：`tracking-tight` 清零；标题类自动落新阶梯（doc title 18/24 600、抽屉标题 16/24 600）。

**测试**
- 新增 `src/utils/uiItem117.test.ts`（7 组：规范落库 / 字体栈 / primitive token / 语义阶梯 + 行高与旧档退场 / 颜色 AA 双主题 / Markdown 规则与渲染点 / 手机平台例外）。
- 校准 `typography.test.ts`、`uiItem89.test.ts`、`uiItem89v2/v3/v4.test.ts`、`uiMobile.test.ts`、`uiR9.test.ts`、`uiItem105/107/113/114.test.ts`、`uiR10ComposerSuggestions.test.ts`、`uiR18.test.ts`（期望值改为新规范，保留原不变量精神：单一数值源、AA 对比度、手机不另起一套、composer 四层度量、tag 11px 等）。
- 新增实测脚本 `scripts/verify-item117-cdp.mjs` + 种子 `scripts/seed-item117.mjs`。

---

## 3. Token 映射表（旧 → 新）

### 3.1 语义字号阶梯（`@theme --text-*` / `:root --sg-text-*` / `UNIFIED_SIZE_TOKENS.typography`）

| 语义档 | 旧（PC / 手机） | 新（全站含手机） | 对应 design.md 用途 |
| --- | --- | --- | --- |
| `2xs` | 10/14 · 10/14 | 10/14（仅装饰） | 头像首字、Tab 数字徽标（不再作内容档） |
| `meta` | 12/16 · 12/16 | **11/16** | Tooltip / Helper Text / Metadata / Count / Badge / Keyboard Hint / Tag |
| `label`（新） | — | **12/17**（1.4） | 表头 / Description / Error·Warning / Breadcrumb / Filter Label / 代码 / 小按钮 |
| `body` | 13/20 · 12/19 | **13/22**（1.7 正文基准） | 全局正文、表格单元格、输入值、Placeholder、空状态 |
| `ui` | 13/20 · 12/19 | **13/22** | 同 body（控件 / 表单标签） |
| `reading` | 15/26 · 14/23 | **13/22** | 长文 / 笔记正文（与 body 同 13，1.7≈22px） |
| `title` | 15/22 · 14/20 | **14/21** | 卡片 / 行标题、重点正文、Markdown `###`、AI 输入区正文 |
| `brand`（新） | — | **15/22** | 品牌名（15/22 700）、Markdown `##` |
| `strong` | 16/24 · 16/24 | **16/24** | 输入控件（含**手机 16px 平台例外**）、强调 |
| `section` | 17/24 · 15/22 | **16/24** | 区块标题、弹窗标题、Markdown `#` |
| `display` | 22/30 · 18/25 | **18/24**（1.35） | 笔记 / 内容页主标题（doc title）、原 display 档 |
| `hero` | 28/36 · 22/28 | **20/28** | 后台 / 列表大页主标题、移动页头（紧凑态 16/24） |

> 行高规则：`p / ul / ol` 13/1.7（22px）；`leading-4` / `leading-5` 等显式行高仅在必要处保留（composer 四层 `leading-relaxed` 度量铁律例外不变）。
> 字距：中文正文 / 标题 / 英文 / 数字统一 `0`（`--tracking-tight: 0em`、`--sg-tracking-display: 0em`、`--sg-tracking-tab: 0em`）；仅 uppercase 英文微标签保留 `+0.02em`。

### 3.2 字体栈

| 项 | 旧 | 新 |
| --- | --- | --- |
| `--font-sans` / `--font-display` | `-apple-system, …, "SF Pro Text", … "PingFang SC", "Hiragino Sans GB", "Inter", … "Microsoft YaHei UI", "Microsoft YaHei", "HarmonyOS Sans SC", "Noto Sans SC", "Noto Sans CJK SC", system-ui, sans-serif` | `Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`（Owner 指定顺序） |
| `--font-mono` | `"SFMono-Regular", ui-monospace, Menlo, Consolas, "JetBrains Mono", "Liberation Mono", monospace` | `"SFMono-Regular", Consolas, "Liberation Mono", monospace`（design.md §2.1） |
| `--font-time` | `var(--font-sans)` | `var(--font-sans)`（不变） |

### 3.3 颜色与主题（design.md §8 → `--sg-*`）

| design.md token | light | dark | `--sg-*` | 落库值（light / dark） | 备注 |
| --- | --- | --- | --- | --- | --- |
| `--color-bg` | `#F7F7F5` | `#111111` | `--sg-canvas` | 同值 | 原 `#f2f2f7` / `#000000` |
| `--color-surface` | `#FFFFFF` | `#191919` | `--sg-surface` | 同值 | 原 `#ffffff` / `#1c1c1e` |
| `--color-surface-raised` | `#FFFFFF` | `#222222` | `--sg-surface-raised`（新） | 同值 | 代码块 / 抬升容器 |
| `--color-surface-hover` | `#F1F1EF` | `#2A2A2A` | `--sg-surface-muted` | 同值 | 原 `#ececf1` / `#2c2c2e` |
| —（派生） | — | — | `--sg-surface-inset` | `color-mix(surface-hover 55%, surface)` | 输入面（原 `#f8f8fb` / `#242426`） |
| `--color-border` | `#E6E6E2` | `#303030` | `--sg-line` | 同值 | 原半透明 rgba |
| `--color-border-strong` | `#D5D5D0` | `#414141` | `--sg-line-strong` | 同值 | |
| `--color-text-primary` | `#222222` | `#E8E8E8` | `--sg-ink` | 同值 | |
| `--color-text-secondary` | `#666666` | `#A0A0A0` | `--sg-ink-secondary` | 同值 | |
| `--color-text-tertiary` | `#888888` | `#777777` | `--sg-ink-muted` | **`#6E6E6E` / `#8A8A8A`** | AA 校准（见 §6） |
| —（派生态） | — | — | `--sg-ink-subtle` | `#717171` / `#858585` | ID / 来源等弱标识，AA |
| `--color-accent` | `#B9812F` | `#E7B45D` | `--sg-accent` / `--sg-accent-solid` | **`#96681F`** / `#E7B45D` | AA 校准（白字 / 白底） |
| — | — | — | `--sg-accent-hover` | `#7E5619` / `#F2C377` | |
| — | — | — | `--sg-accent-soft` | `color-mix(accent 12%, surface)` / 16% | |
| `--color-success` | `#258A58` | `#55C58A` | `--sg-status-success` | **`#1F7A4D`** / `#55C58A` | AA 校准 |
| `--color-warning` | `#A96B12` | `#E8AA4D` | `--sg-status-warning` | **`#9C620E`** / `#E8AA4D` | AA 校准 |
| `--color-danger` | `#C4454D` | `#E36B72` | `--sg-status-danger` | 同值 | |
| `--color-info` | `#287FA8` | `#63B9E8` | `--sg-status-info` | **`#247498`** / `#63B9E8` | AA 校准 |
| —（中性） | — | — | `--sg-status-neutral/muted` | `#666666` / `#A0A0A0` | 取 secondary 落档 |

### 3.4 尺寸 / 圆角 / 控件 / 表格

| 类别 | 旧 | 新（design.md §7 / §4） |
| --- | --- | --- |
| 间距 primitive | 无 `--space-*`（仅 `--sg-space-1..8`） | `--space-1..8` = 4/8/12/16/20/24/32（`--sg-space-*` 兼容保留） |
| 圆角 `@theme` | sm8 / md8 / lg12 / xl14 / 2xl16 / 3xl20 | **sm6 / md8 / lg12 / xl16** / 2xl16 / 3xl20 + `--radius-pill: 999px`（`--sg-radius-popover` 14→16） |
| 控件高度 | `--sg-control-h` 32 / `-sm` 28 | 保留；新增 `--control-height-sm/md/lg` = 28/32/34（+ `--sg-table-*`） |
| 表格 | 表头 py-1 / 单元格 `px-2 sm:px-3 py-2` / 行 40 | token 备好：`--table-header-height: 38px` / `--table-header-px: 13px` / `--table-row-height: 46px`（`--sg-table-header-h/px/row-h`）；ObjectTable 表头字号已随 `text-label` 落 12/600/1.4，其余逐组件落地留 item 118 |
| 字重 | `--sg-weight-regular/medium/semibold/bold` 400/500/600/700 | 新增 `--weight-regular/medium/semibold` 400/500/600；700 仅品牌字标 |

---

## 4. Markdown 渲染对照（design.md §6）

| 元素 | 落库规则（`.markdown-body`） | 实测（pc-1440-light-note-markdown） |
| --- | --- | --- |
| doc title | 18 / 600 / 1.35 / mb16 | `18px/24px w600` |
| `h1` | 16 / 600 / 1.4 / `24px 0 10px` | `16px/22.4px w600` |
| `h2` | 15 / 600 / 1.45 / `20px 0 8px` | `15px/21.75px w600` |
| `h3` | 14 / 600 / 1.5 / `16px 0 6px` | `14px/21px w600` |
| `h4` | 13 / 600 / 1.55 / `14px 0 4px` | 13/600（CSS 断言） |
| `p` / `ul` / `ol` | 13 / 1.7 / mb10 | `13px/22.1px w400` |
| `blockquote` | 13/1.7 + 左侧 3px `--sg-line-strong` | ✓ |
| 行内 `code` | 12 mono / 1.5 / padding 1px 5px / 圆角 4 / `--sg-surface-raised` | `12px/18px mono`（light bg `#fff` / dark `#222`） |
| `pre code` | 12 mono / 1.6 / pre 圆角 8 / padding 12 | `12px/19.2px mono` |
| `.meta`（代码语言）/ figcaption | 11 / 1.5 / muted | `11px/16.5px`（uppercase +0.02em） |
| 文内表格 | 表头 12/600/1.4 高 38 左右 13；单元格 13/400 | th `12px/16.8px w600`，td `13px/22.1px w400` |

---

## 5. 实测证据（独立端口 3272 + 隔离数据目录）

目录：`docs/design/ui-item117-shots/`（20 张截图 + `metrics.json`，0 console error；`document.fonts.check('13px Inter') === true` 全场景）。
脚本：`scripts/verify-item117-cdp.mjs`；种子：`scripts/seed-item117.mjs`（新增 Markdown 规范样张笔记）。

**PC 1440×900（浅）**

| 页面 | 截图 | 关键实测 |
| --- | --- | --- |
| 记录（capture） | `pc-1440-light-capture.png` | body `13px/22px w400`；meta `11px/16px`；composer textarea `16px/26px`（16px 平台例外 + §4.5 四层同 `leading-relaxed`） |
| 待办表格 | `pc-1440-light-todo-table.png` | 表头 `12px/17px w600 color #6e6e6e`；单元格 `13px/22px w500`；meta/tag `11px/16px` |
| 待办看板 | `pc-1440-light-todo-board.png` | 卡片标题 `14px/21px w500` |
| 待办详情抽屉 | `pc-1440-light-detail-drawer.png` | 抽屉标题 `16px/24px w600`；属性标签 / meta `11px/16px` |
| 笔记 + Markdown | `pc-1440-light-note-markdown.png` | doc title `18px/24px w600`；`h1` 16 / `h2` 15 / `h3` 14；正文 `13px/22.1px`；code `12px mono`；表格 th `12/600` td `13/400` |
| 日历 | `pc-1440-light-calendar.png` | 同一字体栈 + `tabular-nums` |
| 设置 | `pc-1440-light-settings.png` | 页标题 `18px/24px w600`（display 档；20/28 逐页校准留 item 118）；分组标题 `12px/17px w600` |
| 待确认 | `pc-1440-light-pending.png` | meta `11/16`、分组标题 `12/17` |
| 侧边栏展开 | `pc-1440-light-sidebar.png` | 品牌字标 `15px/22px w700`；导航项 `14px/21px w500`；计数 `11px/16px` |

**PC 1440×900（深色）** — `--sg-canvas #111111` / surface `#191919` / raised `#222222` / ink `#E8E8E8` / secondary `#A0A0A0` / muted `#8A8A8A` / accent `#E7B45D` / danger `#E36B72`：
`pc-1440-dark-capture.png`、`pc-1440-dark-todo-table.png`、`pc-1440-dark-note-markdown.png`（代码块底色实测 `rgb(34,34,34)`，th `rgb(138,138,138)`，td `rgb(160,160,160)`）。

**手机 390×844** — 字号阶梯与桌面完全一致（不再降档），输入控件 16px 平台例外：
`mobile-390-light-capture.png`（页头 `20px/28px w600`；Tab 标签 `11px/14px`）、`mobile-390-light-todo.png`、`mobile-390-light-note.png`（正文 `13px/22.1px`、h1 16 / h2 15、源码/编辑控件 16px）、`mobile-390-light-calendar.png`、`mobile-390-light-settings.png`、`mobile-390-dark-capture.png`（`#111 / #E8E8E8 / #8A8A8A / #E7B45D`）、`mobile-390-dark-todo.png`。

**Before 对照引用**（117 之前基线截图，同页面旧 token）：
`docs/design/ui-item112-shots/`（PC/手机 全对象侧栏、待确认、设置、记录页、历史）、`docs/design/ui-item115-shots/`（待办表格/看板）、`docs/design/ui-item113-shots/`（手机日历）、`docs/design/ui-item89-shots/v4/`（旧阶梯 metrics）。
对照要点：旧正文 13/20（手机 12/19）、旧 meta 12/16、旧 title 15/22、旧 display 22/30、旧 hero 28/36、旧 canvas `#f2f2f7`、旧 accent `#a25700`、旧字体栈 `-apple-system` 起头。

---

## 6. 需 Owner 确认点

1. **AA 安全校准值（4 组，design.md primitive 值已记录在案）**：v1.1 §8 调色板中有 5 个值作为**文字 / 白字实心底**低于 WCAG AA 4.5:1，语义 token 取同色相安全值（已登记 `src/index.css :root` 注释与 design.md §11）：
   - light `text-tertiary #888888`（3.54）→ `--sg-ink-muted #6E6E6E`（4.75 canvas / 5.10 surface）；`ink-subtle #717171`（4.51）
   - light `accent #B9812F`（白字 / 白底 3.36）→ `--sg-accent/-solid #96681F`（白字 4.89、canvas 4.56）
   - light `success #258A58`（4.33）→ `#1F7A4D`；`warning #A96B12`（4.38）→ `#9C620E`；`info #287FA8`（4.48）→ `#247498`
   - dark `text-tertiary #777777`（3.93）→ `--sg-ink-muted #8A8A8A`（5.09 surface）
   → 若 Owner 要求 100% 原值，需要接受 tertiary / accent / success·warning·info 作为文字低于 AA（可改回，一行之差）。
2. **metadata 11px 中文**：新规范 metadata / helper / count / badge = 11px，中文随之到 11px（旧规「中文最小 12px」作废，仅 `.sg-tag__mark` 9px / Tab 数字徽标 10px 为装饰例外）。
3. **语义分流口径**：旧 `text-meta`（12/16）一档混用 metadata 与表头 / 控件 / 错误提示，本次按 design.md §5 拆为 `--text-meta`（11/16，metadata/time/count/badge/helper/tooltip/快捷键）与 `--text-label`（12/17，表头/次级说明/错误警告/面包屑/筛选标签/小按钮/输入/代码）。若 Owner 希望表头 / 控件保持 13px（§7「常规按钮/Tab 13/500」），可在 item 118 逐组件上调（当前控件仍 12，与旧版一致，未劣化）。
4. **`--text-brand` 15/22 档**：design.md 只有「品牌名 / Markdown `##`」用 15px，本次新增该语义档（`text-brand`）；品牌字标保留 700（全站唯一 `font-bold`）。
5. **`tracking-wide +0.02em` 保留范围**：design.md §2.2 只写「中文正文/标题/英文正文/数字统一 0」，未给正例；本次按旧契约**仅保留给 `uppercase` 英文微标签**（分组标题 / 代码语言标签 / 五级标题），其余（含页标题 `tracking-tight`）全部清零。
6. **移动页头 / 页面主标题落档**：`.sg-large-title` 已按 20/28（紧凑态 16/24）；`设置` / `待确认` 等页仍走 `text-display`（18/24），design.md 的「后台/列表大页面主标题 20/28」逐页校准按排期留 **item 118**。

---

## 7. 未做（按排期留 item 118 第二阶段）

- 对象表格表头高度 38px / 左右 13px / 行高 42–48 / 日期 12px / tag 11·500 的逐组件落地（token 已备好）。
- 控件高度 28/32/34 的全站按钮落地。
- 各页面标题 20/18 逐页校准。
- 图标 16/14 与热区 32 的逐组件核对；全站实测扫尾（125% 缩放、单行省略与表头对齐）。
