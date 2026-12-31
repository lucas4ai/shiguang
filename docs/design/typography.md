# 拾光字体系统与 Type Scale（R6 字体落地版 · Item 89 全站排版定稿）

> ⚠️ **本文已被 `docs/design/design.md` v2.1（Item 122 整合版 · Item 123 Linear 调色板/表格/右侧栏统一）取代——字号 / 行高 / 字重 / 字距 / 颜色一律以 `design.md` 为准。**
> 本文仅保留历史沿革与工程契约补充（自托管 Inter 字体、`.tabular-nums` / `.sg-calendar` 字体上下文、命名类与回归测试定位）；
> 下文 §0 / R13 / R14-R15 / R17 中的旧数值（10 / 12 / 13 / 15 / 17 / 22 / 28 阶梯、旧字体栈、旧 Apple HIG 色值）**均已失效**，仅供追溯。

> 适用：全 app（首页 / 对象列表与详情 / 平台日历 / 审计页 / 弹层 / toast / 设置 / 检索 / 移动端 4 Tab）。
> **Item 89 定稿 + v2 校准 + v3 专家团视觉重做 + v4 移动端再收紧（下方「§0 全项目字体与排版统一规范」）为全站唯一权威**；下文 R6–R19 为历史沿革，
> 数值与 §0 冲突时以 §0 为准。右侧详情侧栏/面板独立规范见 `docs/design/detail-panel.md`（Item 89 v3/v4 商业生产力详情面板）。
> 单一来源：`src/index.css`（`@font-face` + `@theme --text-*` + `:root --sg-*` 别名 + 基础层）、
> `src/design/designTokens.ts`（`UNIFIED_SIZE_TOKENS`）、`src/utils/typography.ts`（`TYPE_SCALE`）、
> `src/design/uiKit.ts`（`UI_TYPOGRAPHY`）。
> 自托管字体：`public/assets/fonts/inter-latin-var.woff2`（48KB）+ `inter-latin-ext-var.woff2`（84KB）+
> `OFL.txt`（SIL Open Font License 1.1）。

---

## 0. Item 89 全项目字体与排版统一规范（2026-12-30 · 权威）

### 0.1 审查发现的主要问题（审查前基线 → 收敛方案）

| # | 问题 | 具体位置 | 收敛方案 |
| --- | --- | --- | --- |
| 1 | **双源字号漂移**：`@theme --text-display/--text-hero`（22/28）与 `:root --sg-text-display/--sg-text-hero`（20/24）数值冲突；`UNIFIED_SIZE_TOKENS.typography` 又与 `:root` 同源 | `src/index.css @theme` / `:root`、`src/design/designTokens.ts`、`src/utils/uiMobile.test.ts` | `@theme --text-*` 作为唯一数值源；`:root --sg-text-*` / `--sg-leading-*` 全部改为 `var(--text-*)` 别名；手机断点只覆盖 `--text-*`；`UNIFIED_SIZE_TOKENS` 对齐（desktop display 22/30、hero 28/36） |
| 2 | **手机双套行高漂移**：手机断点分别覆写 `--text-*--line-height` 与 `--sg-leading-*`，strong 24 vs 22、reading 28 vs 26、ui 22 vs 18 等互不一致 | `src/index.css` R14/R15 段 | 删除手机端重复 `--sg-*` 数值；别名自动跟随，PC/手机 `.sg-*` 与 Tailwind `text-*` 逐像素同源 |
| 3 | **同号多档行高**：`text-meta` 搭配 `leading-4`（151）/ `leading-5`（16）/ `leading-relaxed`（26）/ `leading-tight`（3）；`text-title` 搭配 6 种行高；`text-display` 混用 `leading-tight` 与 `leading-[30px]` | 28 个页面/组件：`ObjectWorkspace`、`IdeaDetailView`、`TaskDetailView`、`SettingsView`、`SearchView`、`Toast`、`ArticleInfoPanel`、`CaptureComposer` 等 | 收敛为「字号档自带行高 + 两种显式变体（单行 meta `leading-4` / 多行说明 `leading-5`）」；清除 76 处冲突搭配 |
| 4 | **CSS 游离 px 字号**：移动端重复 `input/textarea font-size: 16px`、composer chips/settings 分组标题/分段/Tab/日历/结果摘要散落 `12px/13px/10px` 字面量；`.sg-kbd` 11px | `src/index.css` 多处 | 全部收口到 `--sg-text-*` / `--sg-leading-*` / `--sg-tracking-*`；仅保留 Item 81 锁定的 `.sg-tag` 11px、`.sg-tag__mark` 9px 与 KaTeX `1.06em` 例外 |
| 5 | **Markdown 相对 rem 脱离阶梯**：H1 `1.85rem`(29.6px)、H2 `1.4rem`(22.4px)、H3 `1.15rem`(18.4px)、H5 `0.82rem`(13.1px) + 固定 `leading-[1.75]`（手机仍 28px） | `src/components/MarkdownRenderer.tsx` | H1–H5 映射 `text-hero` / `text-display` / `text-section` / `text-strong` / `text-meta`；正文去掉 `leading-[1.75]`，跟随 `text-reading` 28/26 |
| 6 | **字重与字距碎片**：页面大标题混用 `font-bold`(700) 与 `font-semibold`(600)；`tracking-wide` 误用在中文字标题上；`letter-spacing` 字面量散落 | `IdeaDetailView`、`TaskDetailView`、`ObjectWorkspace`、`SettingsView`、`CaptureComposer`、`src/index.css` | 标题统一 `font-semibold`（品牌字标 / iOS Large Title 为唯一 700）；`@theme --tracking-*` 三档，仅大标题收紧、全角大写微标签放宽 |
| 7 | **Token 模块注释/别名过时**：`DESIGN_TYPE_SCALE` 注释仍写「13.5px」「11px mobile」「标题 20」；`UI_TYPOGRAPHY` 写「15/22」「17/24」硬编码行高 | `src/design/designTokens.ts`、`src/utils/typography.ts`、`src/design/uiKit.ts` | 三处只组合语义档位，数值与行高全部引用 CSS token；注释与 §0 同步 |

### 0.2 唯一来源与复用链路

```
src/index.css @theme --text-* / --text-*--line-height  (唯一数值源，PC 基准)
   ├─ Tailwind 工具类：text-2xs / text-meta / text-body / text-ui / text-title /
   │                   text-strong / text-reading / text-section / text-display / text-hero
   ├─ :root --sg-text-* / --sg-leading-* = var(--text-*)  (别名，零重复数值)
   │     └─ 基础工具类：.sg-meta / .sg-subtle / .sg-body / .sg-reading / .sg-field-label / .sg-text-2xs
   └─ @media (max-width: 767px) :root 仅覆盖 --text-* / --text-*--line-height
         └─ 所有别名与基础类自动降档（PC 与手机共用同一类名）
TS 侧同源：UNIFIED_SIZE_TOKENS.typography（断言与 CSS 双向一致）、
          TYPE_SCALE / DESIGN_TYPE_SCALE / UI_TYPOGRAPHY（只组合语义档，不写 px / 任意 leading）
```

### 0.3 字号阶梯（数值 / 行高 · 字重 · 用途）

| 档位 | PC（≥768px） | 手机（<768px） | 默认字重 | 用途 |
| --- | --- | --- | --- | --- |
| `2xs` | 10 / 14 | 10 / 14 | 400–600 | **仅装饰**：头像首字、数字徽标（中文不得使用） |
| `meta` | 12 / 16 | 12 / 16 | 400（表头/标签 500–600） | 元信息、时间戳、计数、表头、图例、工具条按钮、单行辅助说明；多行说明 `leading-5`（12/20） |
| `body` | 13 / 20 | **12 / 19** | 400–500 | 密度型正文：表格单元格、列表摘要、字段值、弹层说明、表单字段输入值（新建/编辑弹窗与详情字段框同档，Item 105）（**`ui` 并入 body**，不再保留 14px 档） |
| `title` | 15 / 22 | **14 / 20** | 500–600 | 行标题、卡片标题、区块标题、弹窗正文标题 |
| `reading` | 15 / 26 | **14 / 23** | 400 | 长文阅读（与 title 同字号、更大行高 26）：笔记 / 剪藏 / 灵感 / 侧栏备注摘要，限宽 `72ch` |
| `strong` | 16 / 24 | 16 / 24 | 400–600 | **仅输入 / 强调**：composer 主输入、手机全部输入控件（≥16px 防 iOS 缩放） |
| `section` | 17 / 24 | **15 / 22** | 600 | 面板 / 详情侧栏标题、小节标题、分组区标题、弹窗标题、Markdown H3 |
| `display` | 22 / 30 | **18 / 25** | 600 | 页面 / 详情标题、Markdown H2 |
| `hero` | 28 / 36 | **22 / 28** | 600–700 | 品牌字标、移动页头标题（`.sg-large-title`）、Markdown H1、头像大字 |

> **压缩原则（Item 89 v3）**：内容语义档收敛为 5 档（meta 12 / body 13 / title 15 / section 17 / display 22 + hero 28），
> 取消连续 14 / 16 中间档（`ui`→body 13、`reading` 复用 title 字号 + 26 行高、`strong` 16 仅作输入档）；
> **中文最小 12px**（`.sg-tag` 11px 为 Item 81 锁定例外；2xs / `.sg-kbd` / `.sg-tag__mark` / 数字徽标为装饰例外）。
> **手机行高保持舒适不压扁（v4）**：`body 12/19（1.58）· title 14/20（1.43）· reading 14/23（1.64）· section 15/22 · display 18/25 · hero 22/28`；
> PC 阶梯不变；输入控件 ≥16px（`strong 16/24`）防 iOS 聚焦缩放。

**锁定装饰例外（不新增正文档）**：`.sg-tag` 11px / `1.05rem`（手机 `0.95rem`，Item 81 验收）；
`.sg-tag__mark` 9px；`.sg-kbd` 11px；KaTeX 数学式 `1.06em`。

### 0.4 字重、行高、颜色与字距

- **字重四档**：`--sg-weight-regular` 400（正文/辅助）、`medium` 500（行标题/卡片标题/控件/表头强调）、
  `semibold` 600（页面/详情/小节标题、Markdown 标题）、`bold` 700（仅品牌字标 `ProgressiveSidebar` 与 `.sg-large-title`）。
  注意 Windows 中文回退雅黑仅 400/700，600 与 400 视觉差异有限：**标题层级主要靠字号 / 颜色 / 留白建立，不单靠字重**。
  `src/**/*.tsx` 禁止 `font-bold`。
- **行高规则**：优先省略 `leading-*` 使用字号档自带行高；仅允许两种显式变体：
  `leading-4`（16px，单行 `text-meta`）、`leading-5`（20px，多行辅助说明 / `text-body`）。
  **唯一例外**：`CaptureComposer` 输入框 / `@` 引用镜像层 / 光标镜像层 / 提示层四层共用 `leading-relaxed`（1.625），
  逐像素同档以保证 §4.5 度量铁律。
- **三层表面与文字对比度**（Item 89 v3 专家团定稿，WCAG AA ≥ 4.5:1，亮/暗自适应）：
  - 表面：canvas `#F2F2F7` → 白色卡片 surface `#FFFFFF`（0.5px 内描边 + `0 1px 3px rgba(0,0,0,.06)` 轻阴影）→ inset 输入/字段面 `#F8F8FB`（`--sg-surface-inset`）；
  - 文字：`text-ink #1C1C1E`（主标题/强调，15.25:1）→ `text-ink-secondary #3A3A3C`（正文，10.17:1）→
    `text-ink-muted #5F5F64`（元信息 `.sg-meta`，**5.69:1**）→ `text-ink-subtle #6E6E73`（ID/URN/协议 key/来源 `.sg-subtle`，**4.54:1 AA**）；
    暗色：ink `#FFFFFF` / secondary `#E5E5EA` / muted `#A1A1A6`（6.61:1）/ subtle `#8E8E93`（5.22:1）；
  - 品牌强调（去土黄感）：`--sg-accent #A25700`（文字/描边，4.83:1 canvas）· `--sg-accent-solid #9A5200`（实心 CTA 底，白字 **5.86:1**）·
    `--sg-accent-soft` = accent 12% 混 surface（选中/标签底）；暗色 accent `#F0B154`（实心 CTA 用深色字）。
  - 原生调色板（如 `text-red-600`）只允许在附件状态等细粒度语义提示中使用，不参与常规排版层级。
- **字距三档**（`@theme --tracking-*`）：`tight` -0.02em（仅 ≥22px 大标题）、`normal` 0em（默认，中文正文/标题一律）、
  `wide` +0.02em（仅 `uppercase` 全角大写微标签 ≤12px）。禁止在中文正文/中号标题上用 `tracking-wide`。

### 0.5 间距节奏（4px 基准）

| 维度 | Token / 类 | PC | 手机 | 用途 |
| --- | --- | --- | --- | --- |
| 间距尺度 | `--sg-space-1 / -1-5 / -2 / -3 / -4 / -5` | 4 / 6 / 8 / 12 / 16 / 24 | 同 | 全站唯一间距档（弃用 20 / 32 零散档） |
| 卡片内边距 | `--sg-card-pad` / `.sg-card-pad` | 12 | 10 | 设置 / OCR / 外部服务 / 反馈 / 对象卡片 |
| 区块间距 | `--sg-section-gap` / `.sg-section-stack` | 12 | 8 | 页面栈、对象页工具条、设置根 |
| 列表行高 | `--sg-list-row-h` | 44（待办 44–48） | 44–48 | `[data-object-row]` 与移动端卡片行 |
| 表格单元格 | `OBJECT_SPACING.tableCellX/Y` | `px-2 sm:px-3 py-1.5` | 同 | 表头 `py-1`，单元格 6px 垂直 / 8–12px 水平 |
| title-body-gap | `--sg-space-1..2` | 4–8 | 4–8 | 标题与紧随正文/说明之间；分组标题下方 `pb-0.5..1` |
| 阅读节奏 | `--sg-reading-width` / `--sg-reading-paragraph-gap` | 72ch / 0.9em | 同 | 长文 `.sg-reading` 段间距；Markdown 块间距 `space-y-6`(24px) |
| 控件/图标 | `--sg-control-h(-sm)` / `--sg-icon-*` | 32/28 · 12/14/16/20 | 36/32 · 12/12/14/18 | 触控最小 `--sg-touch-min` 40 |
| 设置页节奏（Item 89 v3） | `--sg-settings-group-gap` / `--sg-settings-card-gap` / `--sg-settings-btn-py/-px` / `--sg-settings-field-py/-px` | 8 / 8 / 4·8 / 4·8 | 组间 16 / 组内 8 / 6·10 / 6·8 | 共享类 `.sg-settings-group` / `.sg-settings-card`（padding `--sg-card-pad` 12/10）/ `.sg-settings-btn` / `.sg-settings-field`；手机 inset-grouped：组间 16、行 44、按钮 38/40、输入 40、toggle 44×26；不再全宽按钮堆叠 |
| 详情面板节奏（Item 89 v3） | `--sg-detail-panel-pad` / `--sg-detail-panel-gap` / `--sg-detail-prop-label-w` / `--sg-detail-row-min-h` | 16 / **24** / **76** / **32** | 12 / **12** / 68 / **40** | 共享原语 `DetailPanelBody` / `DetailPanelSection`(icon+count) / `DetailPanelProp` / `DetailPanelStickyFooter` / `DetailOverflowMenu`（`src/components/shared/DetailPanel.tsx`）；PC 抽屉 480px、顶栏 44、标题 17/24、长文 15/26 无灰底；详见 `docs/design/detail-panel.md` |

| 移动端内容区边距（Item 89 v4） | `OBJECT_SPACING.pagePaddingX` / 卡片行内边距 / checkbox | — | 页面左右 **12px（px-3）**；卡片行左右 **8px（px-2）**；checkbox 可见方框 **16px** + 20px 占位（40px 热区 `::after -10px` 溢出）；待办行 gap 4px（视觉 box→标题 6px） | 390px 下待办卡片宽 366px、标题可见内容更宽；中文最小 12px |

### 0.6 组件级排版规则

| 组件 | 字号 / 行高 | 字重 / 颜色 / 间距 |
| --- | --- | --- |
| 标签胶囊 / Chip | `.sg-tag` 11px（锁定）；`MetaChip` `text-meta leading-4` | 400–500；稳定色相淡底 + 边框；`gap-1`，水平 padding `.32rem` |
| 按钮 / 工具条控件 | `text-meta leading-4`；主 CTA 同档 | `font-medium`；`CONTROL_TOKENS.trigger` / `DENSITY.button`；PC 28–32px、手机 36–40 热区 |
| 表单 / 输入 | 标签 `.sg-field-label`（12/16 500）；字段/AI 指令/详情输入 `text-title`；composer 主输入 `text-strong`（镜像同档） | 400–500；`text-ink`，placeholder `text-ink-muted`；手机所有输入 ≥16px |
| 表头 / 单元格 | 表头 `text-meta leading-4 font-semibold text-ink-muted`；单元格 `text-body leading-5` | 日期/金额/计数 `tabular-nums`（`.sg-num`）；长文本 `truncate` + `title` |
| 卡片标题 / 正文 / 辅助 | `TYPE_SCALE.cardTitle`（15/22 500）、`DESIGN_TYPE_SCALE.body`（13/20）、`TYPE_SCALE.rowMeta`（12/16） | 标题 `text-ink`、正文 `text-ink-secondary`、元信息 `text-ink-muted`；卡片内 `.sg-card-pad` |
| 设置页 | 页标题 `text-display`；分组标题 PC `text-meta uppercase tracking-wide` / 手机 13/18 uppercase；卡片标题 `text-title`；说明 `text-meta leading-5` | 分组 `sg-settings-group`（gap 8/6）、卡片 `sg-settings-card`（padding 12/10、gap 8/6）、按钮 `sg-settings-btn`（padding 4·8 / 6·8，手机触控高 44）、输入 `sg-settings-field`；面板 `dt` 不换行 |
| 左侧导航栏 | 品牌字标 16px 700；导航项 `text-title`；计数 `text-meta tabular-nums`；分组标签 `text-meta uppercase tracking-wide` | 当前项 `text-accent font-semibold` + 3px 指示条；图标 16/18 |
| 右侧详情侧栏（Item 89 v2） | 标题 `--sg-detail-title-size`（`title` 15/22 · 手机 14/20）；属性标签 `--sg-detail-meta-size`（12/16 · 手机 11/15）；属性值 / 字段框 `--sg-detail-value-size`（`body` 13/20 · 手机 13/19） | 商业详情面板规范见 `docs/design/detail-panel.md`：属性行 72px 标签列 + hairline、无边框内联编辑、分组标题 uppercase、底部危险操作区；技术字段（版本/内部键/hint/只读协议/时间戳）不进侧栏 |
| 弹层 / Sheet / Toast / 菜单 | 弹层标题 `text-section`；选项与说明 `text-title` / `text-meta leading-5`；Toast 摘要 `text-meta` | `.sg-popover` / `.sg-mobile-sheet`；触控热区 ≥40 |
| Markdown / 长文 | H1 `text-hero` · H2 `text-display` · H3 `text-section` · H4 `text-strong` · H5/H6 `text-meta`；正文 `text-reading` | 大标题 `tracking-tight`；正文 `text-ink-secondary`、72ch、块间距 24px；代码 `font-mono text-body leading-5` |
| 日历 / 数字 | `.sg-calendar` 上下文 + `text-meta leading-4` + `tabular-nums`；月/周标题 `text-title` | 日期/星期/日程/图例同一字体栈，数字统一无衬线等宽 |

### 0.7 明确禁止项与回归锁定

1. **禁止**新增 `text-[Npx]`、`text-xs/sm/base/lg/xl/2xl` 等裸字号；**禁止**新增 `font-size: <字面量>` 规则（除 §0.3 锁定装饰例外，需注明 Item 与理由）。
2. **禁止**新增 `leading-[Npx]` / `leading-relaxed`（composer 四层例外除外）或任何与字号档冲突的 `leading-*`；
   一律走字号档自带行高或 `leading-4` / `leading-5`。
3. **禁止** `font-bold`（仅品牌字标 / CSS Large Title）；**禁止**中文正文/标题使用 `tracking-wide`。
4. **禁止**在组件中另起一套字号常量；统一复用 `@theme --text-*`、基础 `.sg-*` 类、`TYPE_SCALE` / `DESIGN_TYPE_SCALE` / `UI_TYPOGRAPHY`。
5. 回归测试：`src/utils/uiItem89.test.ts`（三向 token 一致性、零硬编码字号、行高搭配、字重字距、composer 度量与 Item 81 不变量）+
   `src/utils/typography.test.ts`、`src/utils/uiMobile.test.ts`、`src/utils/uiR17.test.ts`、`src/utils/uiItem81.test.ts` 全绿。
6. 实测：`scripts/verify-item89-cdp.mjs`（v1）与 `scripts/verify-item89v2-cdp.mjs`（v2，`docs/design/ui-item89-shots/v2/`）在
   `PORT=3241 NODE_ENV=production` 下采集 PC 1440×900 / 手机 390×844 截图与 `metrics.json`；
   手机断点 `--sg-text-display` = `var(--text-display)` = 20/26 与 `--sg-leading-display` 一致，`document.fonts.check('13px Inter') === true`。
7. **Item 89 v2（2026-12-30 返工）**：移动端字号整体下调一档（meta 11/15 · body 13/19 · ui 13/18 · title 14/20 · reading 15/23 · section 16/22 · display 20/26 · hero 24/30），
   仅 `strong` 保持 16/22（composer 输入 + §4.5 镜像同档）；手机非 composer 输入控件统一 `title` 档 14px；
   设置页控件/分组/卡片间距收紧并复用 `.sg-settings-*` 共享类；
   右侧栏按商业产品详情面板标准重做（见 `docs/design/detail-panel.md`），清理技术字段并统一降档；
   回归：`src/utils/uiItem89v2.test.ts`。


### 0.8 Item 89 v3 专家团评审视觉重做（2026-12-30）

> 背景：v2 被 Owner 评价「太丑了」；三位设计专家（商业生产力 / 移动消费级 / 设计系统与排版）对照 Linear、Notion、Airtable、
> Things 3、TickTick、Todoist、iOS Inset Grouped、Bear/Craft 评审，结论「v2 只是把字号调小，没建立视觉层级与质感」。

- **压缩阶梯**：内容语义档收敛为 meta 12/16 · body 13/20 · title 15/22（reading 15/26）· section 17/24 · display 22/30（手机 20/26）· hero 28/36（手机 24/30）；
  `ui` 并入 body，取消 14/16 中间档；`strong` 16/24 仅作 composer / 手机输入档（输入 ≥16px 防 iOS 缩放）；中文最小 12px。
- **三层表面与对比度**：canvas `#F2F2F7` → surface `#FFFFFF`（轻阴影 `0 1px 3px rgba(0,0,0,.06)`）→ inset `#F8F8FB`；
  `ink-muted #5F5F64`（5.69:1）、`ink-subtle #6E6E73`（4.54:1 AA）、`accent #A25700`、`accent-solid #9A5200`（白字 5.86:1）、`accent-soft` 12%。
- **每屏唯一实心主 CTA**：任务侧栏 `批准并继续执行` primary、其余 `取消/标记失败` ghost 并收进底部 sticky 操作栏；
  待办 `完成待办` primary；灵感 `推进` primary；`元数据/AI 整理/删除` 收进顶栏 `⋯` 溢出菜单（`DetailOverflowMenu`）。
- **统一组件语言**：分组标题统一 `icon + 12/16 600 大写 tracking + 计数`；属性行 label 76px/12/16 500 muted、值 13/20、行高 32（手机 40）、hover 整行浅底；
  长文（备注/摘要/执行目标）使用 15/26 阅读档、无灰底、hover/focus 才现边界（`.sg-detail-prose-field`）；子任务改为列表行（`.sg-detail-subtask-row`），不再每行输入框+垃圾桶；
  hover=surface-muted、focus=accent ring、150ms 动效统一。
- **PC 列表 / 移动端**：表格行高 40、首列 500 ink、表头 12/600 muted；移动端输入 ≥16px、详情 Sheet 顶圆角 16 / 拖拽条 36×4 / 顶栏 44 / 属性行 40 / 单主按钮、
  状态+优先级合并一行、设置 inset-grouped（组间 16 / 行 44 / 按钮 38–40 / 无全宽堆叠）、列表卡片无阴影圆角 12、日历日期圆 30px + 下半屏「当日议程」。
- 回归：`src/utils/uiItem89v3.test.ts`；实测：`scripts/verify-item89v3-cdp.mjs` → `docs/design/ui-item89-shots/v3/`（18 张 + `metrics.json`）；
  完整面板规范见 `docs/design/detail-panel.md`。


### 0.9 Item 89 v4 移动端内容区边距 / checkbox 间距 / 字号再收紧（2026-12-30）

> Owner 针对 v3 移动端 390×844 反馈：「手机端表格跟页面边距还有那么大，内容不够放；checkbox 跟内容间隔很大；字体也有点大」。

- **页面/卡片边距**：`OBJECT_SPACING.pagePaddingX` 手机由 `px-4`(16) 收紧为 **`px-3`(12)**；待办/笔记/灵感/任务/账单/日程/剪藏/联系人/自定义移动卡片行左右由 `px-3`/`px-3.5` 收紧到 **`px-2`(8)**；待办展开子项 `px-2`；对象总览行 `gap-2 px-2`；390px 下待办卡片宽 358→**366px**，无嵌套多余缩进。
- **checkbox 间距**：`ObjectCheckbox` 可见方框 12→**16px**（外层 20px 占位）；手机全局 `main button[aria-label] min-width:40px` 不再挤压 checkbox（`main button[role='checkbox']` 覆写为 20px 占位 + `::after inset:-10px` 40px 热区，绝对定位不占布局）；待办行 gap 6→**4px**，视觉方框→标题间距由 ~20px 收到 **6px**。
- **字号再收一档**（断点唯一数值源 `@media (max-width:767px) :root --text-*`）：`meta 12/16`（不变）· `body 12/19` · `ui 12/19` · `title 14/20` · `reading 14/23` · `section 15/22` · `display 18/25` · `hero 22/28`；`strong 16/24` 仅输入档；中文最小 12px（`.sg-tag` 11px 锁定）；行高保持舒适比例；手机输入控件 16px。
- **PC 不劣化**：桌面阶梯 / 480 抽屉 / 24 段间 / 属性行 32 / 设置紧凑间距保持 v3。
- 回归：`src/utils/uiItem89v4.test.ts`；实测：`scripts/verify-item89v4-cdp.mjs` → `docs/design/ui-item89-shots/v4/`（18 张 + `metrics.json`）。

---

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

## 3. Type Scale（R12 笔记类应用基准：12 / 13 / 15 / 16 / 17 / 22 / 28）

> **R12 修订**：拾光定位是图文多媒体**记录类**应用，字号/行高/阅读列宽以 Notion、Obsidian、Craft、Bear、
> Apple Notes、Linear docs 为参照重定（正文不再用 13px 当全局正文）。实现：`src/index.css @theme` 语义字号
> token（Tailwind 工具类）+ `src/utils/typography.ts`（`TYPE_SCALE`）+ `src/design/designTokens.ts`
> （`DESIGN_TYPE_SCALE`）+ `src/design/uiKit.ts`（`UI_TYPOGRAPHY`）。R6 的 6 档阶梯并入本表，旧档名保留兼容。

| Token | 字号 / 行高 | 字重 | 用途（参考依据） |
| --- | --- | --- | --- |
| `text-meta` | 12px / 16px | 400（表头/标签 500） | 辅助元信息：时间戳、计数、标签 chip、表头、日历微字号、图例、卡片元信息行（Notion/Obsidian 的 UI meta ≈12–13px） |
| `text-body` | 13px / 20px | 400 | **密度型**正文：表格单元格、看板卡片文本、列表摘要、字段值、弹层说明（Linear 密度 ≈13–14px） |
| `text-title` | **15px / 22px** | 500–600 | 行标题、卡片标题、区块标题、分组条、表单分组、日历标题（Notion 行标题 ≈14–16px） |
| `text-strong` | 16px / 24px | 500–600 | 强调数字、少量大号正文 |
| `text-reading` | **16px / 28px（1.75）** | 400 | **长文阅读正文**：笔记 / 剪藏 / 灵感正文（Notion/Obsidian 阅读正文 16px / 1.6–1.75） |
| `text-section` | **17px / 24px** | 500–600 | 小节标题（分组区标题、Markdown H3、详情小节：Notion H2/H3 ≈16–18px） |
| `text-display` | **22px / 30px** | 600 | 页面标题 / 详情标题（Notion 页面标题 ≈20–24px） |
| `text-hero` | **28px / 36px** | 600–700 | 品牌字标 / 大标题（28–32px 档） |

Markdown 正文（`MarkdownRenderer`）相对 `text-reading` 的块级阶梯：H1 `1.85rem`（≈30px）、H2 `1.4rem`（≈22px，
带下划分隔）、H3 `1.15rem`（≈18px）、H4 `1rem`（16px）；段落块间距 `space-y-6`（24px），列表项行高 1.75，
引用块左 accent 竖线 + 内缩 16px，代码块 / 表格走 `rounded-xl` 容器。

### 3.1 布局与舒适度（R12）

- **阅读列宽**：长文正文用 `DETAIL_LAYOUT.readingWidth = max-w-[72ch]`（实测 16px 字体下 727px ≈ 65–75ch，居于 680–760px 区间），
  列内左对齐、居中摆放（`NoteBodyPanel` / 详情长文）。
- **段落间距**：Markdown 块间距 24px（`space-y-6`）、列表项间距 8px、引用块内缩 16px、标题上下留白
  （H1 `pt-3` / H2 `pt-4 pb-2` / H3 `pt-2`），参照 Notion block 间距节奏。
- **密度型视图例外**：表格 / 看板 / 卡片元信息保持 13px（`text-body`）/ 12px（`text-meta`），层级与阅读视图一致
  （`section 17 > title 15 > body 13 > meta 12`），避免「13px 当全局正文」与「表格被撑大」。
- **留白同步**：卡片内边距 12px（看板/卡片）、表格单元格 `px-3 py-2`、页面容器 `px-4 sm:px-6 lg:px-8` 未随字号放大而拥挤；
  行高上调（title 20→22、reading 20→28、display 28→30）承担舒适度。
- **字体栈不变**：自托管 Inter（拉丁）+ 系统中文黑体 + `tabular-nums`（金额/时间/计数），无外链 CDN；等宽只给 ID/代码/JSON。
- **禁止硬编码字号**：`src/**/*.tsx` 中 `text-[Npx]` 已清零（仅 Markdown 标题使用 `rem` 相对值）。

### 3.2 R6 日历 / 审计规范（沿用）

- 日历：`sg-calendar` 上下文 + `text-meta leading-4`（12/16）+ tabular-nums；月份/周/选定日标题 `text-title`。
- 审计页：时间列 `sg-time text-meta tabular-nums`；run_id/路径/JSON 保留 `font-mono`。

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


## 6. R12 落地与对照（2026-12-29）

- `src/index.css @theme`：新增 `--text-reading`（16/28）、`--text-section`（17/24）；`--text-title` 14/20 → 15/22；
  `--text-display` 20/28 → 22/30；`--text-hero` 24/32 → 28/36；`--text-meta`（12/16）/`--text-body`（13/20）不变。
- `src/components/MarkdownRenderer.tsx`：长文正文 `text-title leading-[1.75]` → `text-reading leading-[1.75]`，
  块间距 `space-y-5` → `space-y-6`；`src/features/NoteBodyPanel.tsx`：Markdown 源码编辑器同步 `text-reading`。
- `src/design/designTokens.ts` / `src/utils/typography.ts`：`detailTitle` / `pageTitle` / `sectionTitle` / `groupHeader` /
  `cardTitle` 对齐新阶梯；新增 `DESIGN_TYPE_SCALE.reading`；`src/design/uiKit.ts` 的 `UI_TYPOGRAPHY` 同源。
- 截图：`docs/design/ui-r12-shots/note-longform-light.png`（笔记长文 16px/1.75，727px 阅读列）、
  `todo-board-light-after.png` / `todo-board-dark-after.png`（密度看板 15px 标题 / 12px 元信息）。

## 6b. R7 对象页一致性（2026-12-28）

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


## R13 全局排版 / 间距 token 定稿（2026-12-29）

> 单一来源：`src/index.css` `:root` 的 `--sg-text-*` / `--sg-leading-*` / `--sg-space-*` / `--sg-ink-*` /
> `--sg-radius-*` / `--sg-reading-*`，以及基础层工具类 `.sg-meta` / `.sg-subtle` / `.sg-body` /
> `.sg-reading` / `.sg-num` / `.sg-tag` / `.sg-kbd` / `.sg-field-label`。
> `src/design/designTokens.ts`（`DESIGN_TYPE_SCALE` / `OBJECT_SPACING` / `CONTROL_TOKENS` / `DENSITY`）保持兼容，
> 新代码优先引用上述 CSS 变量或工具类，禁止再硬编码零散字号/间距。

### 字号阶梯（value / line-height）

| Token | 值 | 用途 |
| --- | --- | --- |
| `--sg-text-meta` / `--sg-leading-meta` | 12px / 16px | 元信息、表头、标签 chip、时间戳、辅助说明（`sg-meta`：12/16 + ink-muted + tabular-nums） |
| `--sg-text-body` / `--sg-leading-body` | 13px / 20px | 密度型正文：表格单元格、列表摘要、字段值 |
| `--sg-text-ui` / `--sg-leading-ui` | 14px / 22px | 表单标签、工具条按钮、次级标题 |
| `--sg-text-title` / `--sg-leading-title` | 15px / 22px | 行标题、卡片标题、区块标题 |
| `--sg-text-strong` / `--sg-leading-strong` | 16px / 24px | 强调正文、小节正文 |
| `--sg-text-reading` / `--sg-leading-reading` | 16px / 28px | 长文阅读正文（`.sg-reading` 限宽 72ch，段间距 0.9em） |
| `--sg-text-section` / `--sg-leading-section` | 17px / 24px | 小节标题、弹窗标题 |
| `--sg-text-display` / `--sg-leading-display` | 20px / 30px | 页面 / 详情标题 |
| `--sg-text-hero` / `--sg-leading-hero` | 24px / 32px | 品牌 / 头像大字（`ContactAvatar xl`） |

### 弱化文字四级（WCAG AA 已校验，见本文件 R9 色值表）

`ink`（主标题 / 正文强调）→ `ink-secondary`（正文）→ `ink-muted`（元信息，`sg-meta`）→
`ink-subtle`（ID / URN / 协议 key / 来源域名，`sg-subtle`；`color-mix(ink-muted 78%, canvas)`）。
所有日期 / 金额 / 计数 / 统计一律 `.sg-num` 或 `tabular-nums`（不改字体家族）。

### 间距 / 圆角 / 阅读

- 间距尺度：`--sg-space-1..8` = 4 / 8 / 12 / 16 / 20 / 24 / 32 px（4px 基准）；
- 圆角：`--sg-radius-control` 8 / `--sg-radius-card` 12 / `--sg-radius-popover` 14 / `--sg-radius-pill` 999；
- 阅读区块：`--sg-reading-width: 72ch`、`--sg-reading-paragraph-gap: 0.9em`（`.sg-reading` 内 `p + p` 生效）。

### R13 标签组件（`src/components/shared/Tag.tsx`）

- `TagChip` / `TagList` / `SuggestedTagList`：**11px 胶囊**（Item 81 从 12px 调小，行高 1.05rem，移动端 0.95rem；padding `0 .32rem`）+ 淡色底 + 边框，`--sg-tag-h` 按标签名 FNV 稳定散列取色，
  同一标签全站同色；超出 `max` 折叠 `+N`（tooltip 列全部）；AI 标签虚线描边 + `AI` 小标识（`tone="ai"`），
  建议态（`tone="suggested"`）带一键采纳 / 忽略按钮；工作台可「确认 AI 标签」转为普通标签。

## R13+ 输入框 / 内容 / 历史 / 设置 / 元数据 字体核查（2026-12-29）

逐面核查（代码 + 浏览器 computed style），全部沿用既有字号阶梯，**未新增字号 / 字重 / 字体**：

| 面 | 字号档位 | 说明 |
| --- | --- | --- |
| 首页 / 对象详情底部 composer 主输入 | `text-strong` 16/24（镜像层同档） | `CaptureComposer` 输入层与 `@` 引用镜像层同字体、同行高（§4.5 度量铁律） |
| 检索页主搜索框 | `text-body` 13 / `sm:text-title` 15 | 边输边搜，标题 / 输入框 / scope bar 常驻同址 |
| 新建对象弹窗输入框 | `text-title` 15/22（AI 指令输入、标签输入、字段输入同档） | R13+ 修正：AI 指令输入与标签输入曾是 13px `text-body`，与同弹窗字段输入 15px 混用 |
| 详情字段输入（ObjectWorkspace / SchemaFieldEditor） | `text-title` 15/22；`textarea` 同档 `leading-relaxed` | 表单字段值编辑档 |
| Markdown 内容源码编辑（笔记 / 自定义 markdown 字段） | `font-mono text-reading` 16/28 | R13+ 修正：`SchemaFieldEditor` markdown 字段曾回退 `font-mono text-meta` 12px，现与 `NoteBodyPanel` 源码编辑器同档 |
| 长文阅读正文（笔记 / 灵感 / 剪藏渲染） | `text-reading` 16/28（笔记 `MarkdownRenderer`）/ `text-strong leading-8`（灵感正文） | 阅读列宽 `72ch` |
| 对象页工具条搜索 / 筛选 / 设置项控件 / 元数据面板属性编辑 | `text-meta` 12/16（`CONTROL_TOKENS` / `UI_INPUT` 同源） | 紧凑控件密度档，输入框与标签同档不抢内容 |
| 历史记录 | 页标题 `text-display`；原始输入正文 `text-body` 13/20；时间 / run_id / 模型 / idempotency `text-meta` + `sg-time` / `font-mono` | `run_id`、`raw_id`、model、幂等键走 mono；时间走 `sg-time tabular-nums` |
| 设置页 | 页标题 `text-display`；分组 / 卡片标题 `text-title` 15；说明与状态行 `text-meta` 12/16 + `tabular-nums` | 面板内 `dt` 标签 `shrink-0 whitespace-nowrap`（不被长值挤换行） |
| 元数据档案抽屉（`ObjectMetaPanel` / `NotePropertiesEditor`） | 全面板 `text-meta` 12/16；`object_id` / 路径 / lock HLC / JSON / 原始 run 走 `font-mono`；数值 / 时间 `tabular-nums` | 与对象 id / 路径 / JSON 的 mono 规则一致，不改字体族 |

回归：`src/utils/typography.test.ts` 追加 3 条（输入框 / 内容 / 历史 / 设置 / 元数据 零裸字号、Markdown 源码编辑 reading 档、新建对象弹窗输入框同档）。


## R14/R15 移动端 iOS 字号收口（2026-12-29）

> 只在 `<768px` 断点覆盖语义字号 token（`src/index.css` 末尾 R14/R15 区段），**桌面端（≥768）全部原值不变**，
> 因此本文件 R13 的桌面阶梯仍是权威。R14 先按 Apple HIG 惯用值落地；**R15（Owner 反馈「整体偏大」）再收紧一档**：
> 辅助 12 / 列表正文 14 / 行标题 15 / 输入 16 / Large Title 28（滚动后收 20）。

| Token | 桌面 | 手机（<768px，R15） | HIG 语义 |
| --- | --- | --- | --- |
| `--text-meta` | 12/16 | **12/16** | Footnote（辅助信息、时间戳、表头） |
| `--text-body` | 13/20 | **14/20** | Subhead（列表正文 / 摘要） |
| `--text-title` | 15/22 | **15/21** | Headline（行标题） |
| `--text-strong` | 16/24 | **16/22** | Body（输入框 / 强调正文，与输入控件 16px 同档） |
| `--text-reading` | 16/28 | **16/26** | 长文阅读正文 |
| `--text-section` | 17/24 | **18/24** | Title 3 |
| `--text-display` | 22/30 | **24/30** | Title 1（详情标题） |
| `--text-hero` / `.sg-large-title` | 28/36 | **28/34**（滚动收起 20/26） | Large Title |

- `--sg-text-*` / `--sg-leading-*` 同源同步覆盖（meta 12/16、body 14/20、ui 14/18、title 15/21、strong 16/22、
  reading 16/26、section 18/24、display 24/30、hero 28/34），`.sg-meta` / `.sg-body` / `.sg-reading` 等工具类随 token 生效。
- **输入控件 ≥16px**：手机断点下 `input / textarea / select` 统一 16px（防 iOS Safari 聚焦自动放大）；
  `CaptureComposer` textarea 与 `@` 引用镜像层共用 `text-strong`（16px），仍逐像素同档（§4.5 度量铁律）。
- Tab Bar 标签固定 **10/12**（CSS 钩子 `[data-mobile-tabbar] button > span:last-child`），数字徽标 `.sg-tab-badge` 10/14。
- 数字（日期 / 金额 / 计数 / 日历）继续 `.tabular-nums`；字体栈与 R9 Apple 系统字体优先不变，未新增字体文件或依赖。
- 回归：`src/utils/uiMobile.test.ts` 锁定手机断点 token 覆盖（12/14/15/16/28）、16px 输入规则、`.sg-large-title`（28 + compact 20）/
  `.sg-mobile-sheet` / iOS 开关 44×26 样式；`typography.test.ts` 继续断言桌面 @theme 原值（12 / 13 / 15 / 22 / 28）。


## R17-C 全站统一尺寸规范（PC + 手机同一套 token，2026-12-29）

> 唯一来源：`src/index.css :root` + `@media (max-width: 767px)` 的降档覆盖，以及
> `src/design/designTokens.ts` 的 `UNIFIED_SIZE_TOKENS`（测试 `src/utils/uiR17.test.ts` 断言双方一致）。
> 桌面与手机共用同一语义 token；**手机端只把对应 token 值降一档**，不另起一套类名。

| 维度 | Token | PC（默认） | 手机（<768px） | 语义工具类 / 用途 |
| --- | --- | --- | --- | --- |
| 字重 | `--sg-weight-*` | 400 / 500 / 600 / 700 | 同 | regular / medium / semibold / bold |
| 间距 | `--sg-space-1` / `-1-5` / `-2` / `-3` / `-4` / `-5` | **4 / 6 / 8 / 12 / 16 / 24** | 同 | 全站间距唯一尺度（弃用 20 / 32 零散档） |
| 圆角 | `--sg-radius-control` / `-card` / `-popover` / `-pill` | 8 / 12 / 14 / 999 | 同 | 控件 / 卡片 / 弹层 / 胶囊 |
| 控件高度 | `--sg-control-h` / `--sg-control-h-sm` | 32 / 28 | **36 / 32** | 紧凑分段 32、工具栏 36（视觉 36 + `::after` 热区 40）；桌面控件 28–32 |
| 触控最小 | `--sg-touch-min` | 40 | **40** | 所有可点目标 ≥40；关键操作（Tab、发送等）保持 40+ |
| 图标 | `--sg-icon-xs/sm/md/lg` | 12 / 14 / 16 / 20 | **12 / 12 / 14 / 18** | `.sg-icon-xs|sm|md|lg` |
| 卡片内边距 | `--sg-card-pad` | 12 | **10** | `.sg-card-pad`（Settings / OCR / 外部服务 / Feedback 卡片统一） |
| 区块间距 | `--sg-section-gap` | 12 | **8** | `.sg-section-stack` / `.sg-section-gap`（App 页面栈、ObjectPageShell、Settings 根） |
| 列表行高 | `--sg-list-row-h` | 44 | **44**（实际 44–48） | `[data-object-row]` / 待办 48、笔记·灵感 48 |
| 极小号文字 | `--sg-text-2xs` / `--sg-leading-2xs` | 10 / 14 | 同 | `.sg-text-2xs`（头像首字、表格行号） |

- **PC 同步收紧**（与手机同一 token）：`OBJECT_SPACING.pagePaddingY` 24→16（`py-3 sm:py-4`）、`cardPadding` 16→12（`sg-card-pad`）、
  `sectionGap` → `sg-section-stack`（Settings 根 20→12）、`headerGap` 12→8、表格单元格 `px-3 py-2 → px-2 sm:px-3 py-1.5`（水平 12→8/12、垂直 8→6）、
  `DENSITY.rowPadding` 桌面 16→12、`DENSITY.empty` 桌面 40→24。
- **审计**：Settings / OCR / ExternalServices / FeedbackPanel 的 14 处 `p-3 sm:p-4` 全部替换 `sg-card-pad`；`text-[10px]` 2 处替换 `sg-text-2xs`；
  关键共享组件（ObjectPageShell / ObjectTable / SettingsView / App / Toast / DetailScaffold / MobileSheet / MobileTabBar / ResultDock / SearchView / HomeDigestPanel）零 `text-[Npx]`、零 `p-3 sm:p-4`、零 Tailwind 裸字号 —— 由 `uiR17.test.ts` 静态断言守住。
- 移动端 R16/R17 关键尺寸：Tab Bar 41（按钮 40 + 图标 18 + 标签 10）；对象类型页**不再渲染页内对象名标题**（对象名显示在底部「对象」Tab 位置）；
  分段控件轨道 36（段 32 / 热区 40）；工具栏按钮 36 视觉 + 40 热区；Composer 圆角 12 / 底部条 64（实测 70）/ 发送·语音 34 视觉 + 40 热区 / 与 Tab 间隙 4px；
  Sheet 顶圆角 14 / 78dvh / 拖拽条 28×3；新建对象 sheet 88dvh；结果卡片折叠 80px（单行摘要 12/16 + 内联 3 图标 30 视觉 + 40 热区 + 2px 进度条）。
- 回归：`src/utils/uiR17.test.ts`（token 完整性与对齐、关键组件使用 token、硬编码审计）、`src/utils/uiMobile.test.ts`（手机断点行为）、
  `typography.test.ts`（桌面 @theme 原值不变）。
