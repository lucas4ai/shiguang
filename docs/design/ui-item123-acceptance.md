# Item 123 验收报告：Linear 配色 + 正文 14px/6 档字号 + 表格紧凑·对齐·字体统一 + 右侧栏统一

> 规范权威：`docs/design/design.md` **v2.1（Item 123）** —— §3 字号 6 档 / §4 表格（§4.1 表头 34、§4.2 行 36·上下 6、§4.3 对齐规则矩阵、§4.4 字体统一、§4.5 手机卡片）/ §5 14 项语义表（meta 并入 12）/ §6 Markdown / §7 控件 / §8 Linear 调色板（§8.1 调色板 + AA、§8.2 新旧对照）/ §10.4 status-badge 12/600 / §10.8 右侧栏统一 / §20 与 v2.0 差异表（12 条）。
> 基线：本地 main `ad3729a`（item 122）→ **已 `git merge main`（`1bb4423`，合入 item 124 日历点击展开/圆形选中 + item 125 日历打磨）**，冲突解决与新实测见 §8。
> 浏览器实测：**3173/3174 端口生产构建** + 隔离数据副本 `C:\Users\zhangyj\.shiguang\data-item123-3173`（首轮）/ `data-item123-merge-3174`（合并后），均由 item122 副本复制，不碰 3000 预览与 `~/.shiguang/data`；PC 1440×900 + 手机 390×844，浅 + 深，**30 张截图 + metrics.json，0 console error**。

---

## 1. 结论摘要

| 项 | 结果（实测 after） |
| --- | --- |
| 规范先行 | **先改文档再改代码**：`baced09`（design.md v2.1 首版：Linear 配色 §8 / 表格 §4.3·§4.4·§4.5 / 右侧栏 §10.8 / §20 差异表）→ `a223600`（v2.1 追加：正文 14px / 6 档字号 / 表格 34·36·6 / 表格数字 14）→ 之后才是代码 `7548c79` + `46e09cd`。文档 ↔ 实测 computed 逐项对齐（见 §4 / §5 / §6） |
| Linear 配色 | 深色 = `DESIGN-linear.app.md` 原值（canvas `#010102` / surface-1 `#0f1011` / surface-2 `#141516` / surface-3 `#18191a` / surface-4 `#191a1b` / hairline `#23252a` · strong `#34343a` · tertiary `#3e3e44` / ink `#f7f8f8` / ink-secondary `#d0d6e0` / ink-muted `#8a8f98` / ink-tertiary `#62666d` / accent-solid `#5e6ad2` / hover `#828fff` / pressed `#5e69d1` / on-primary `#ffffff` / success `#27a644`）；浅色 = Linear inverse 体系 + AA 校准（canvas `#ffffff` / surface-1 `#f5f6f6` / surface-2 `#f6f7f7` / surface-3 `#f0f1f1` / surface-4 `#e9eaeb` / hairline `#e6e6e8` / accent（文字）`#3f4ab8` / accent-solid `#5e6ad2`）；**旧棕金 `#96681f` / `#e7b45d` 零残留**（`grep` + 单测断言） |
| 实测 token（computed） | 浅色：canvas `rgb(255,255,255)` · surface-1 `rgb(245,246,246)` · hairline `rgb(230,230,232)` · accent-solid `rgb(94,106,210)`；深色：canvas `rgb(1,1,2)` · surface-1 `rgb(15,16,17)` · hairline `rgb(35,37,42)` · accent-solid `rgb(94,106,210)`；两主题 `body` = **14px / 24px / 400 / Inter**；焦点环 2px accent 50%（浅 `color(srgb .247 .290 .722/.5)`、深 `color(srgb .420 .467 .878/.5)`） |
| 字号 6 档 | 内容档只允许 **12 / 14 / 16 / 18 / 20**（+ tag 胶囊 11 / 装饰 10）；`--fs-13` / `--fs-15` 删除；`--text-meta` 11→**12/17**、`--text-body/ui/reading` 13/22→**14/24**、`--text-title` 14/21→**16/24**、`--text-brand` 15/22→**16/24**；CSS 除 `.sg-tag 11px` / `.sg-tag__mark 9px` 外**零游离字号字面量**（单测 123-E） |
| 表格紧凑 | 表头 **34** / 行高 **36**（token ≤38）/ 左右 **12** / 单元格上下 **6**；实测 8 个对象页 `thead` 高 **34**、行高 **37**（36 + 1px 折叠边框）、`paddingLeft 12 / paddingTop 6 / paddingBottom 6`、`overflowX: false`（无横向溢出） |
| 表格字体统一 | 单一来源 `TABLE_TEXT` + `columnCellToneOf`：表头 12/600 `ink-muted`；主信息列 **14/500**；普通列 **14/400**；日期/时间/金额/计数/字数/进度/子任务/重复规则 **14/400 `tabular-nums`**（原 12）、行高 24；徽标（状态/优先级/分类 chip）**12/500**；标签胶囊 11/500；行内操作 12/500；空值占位 `—` 用 `text-ink-muted/70`。列 render 不再自写 `text-title` / `text-strong` / `leading-*` |
| 表格对齐矩阵 | 文本列左 / 枚举·状态·优先级·标签·分类·重复规则**左**（不再居中混杂）/ 数值·日期·金额·计数·字·进度·子任务·产物·日志**右 + tabular-nums** / 操作列（`key=actions` 或 label 含「操作」）**居中**；表头与单元格共用 `columnAlignOf`；实测 8 页逐列对齐见 §5.2 |
| 右侧栏统一 | `DetailPanel` 原语 + `--sg-detail-*` token：label 列 **76px**（手机 68）/ 行最小高 **32**（手机 **40**）/ label **12/17/500 `ink-muted`** + `padding-top 4px` 同基线 / value **14/24 `ink`** + `overflow-wrap: anywhere` / 整行 hover `surface-muted 62%` / 面板 padding 16（手机 12）· 分组 gap 24（手机 12）· 分区间隔 hairline + padding-top 8 / 两列并排 column-gap 12 + 窄面板与手机回落单列 / 描述文本域定高 108px（24×4+12）内滚 / chip 行 gap 6、按钮组 gap 8 / 焦点环 2px accent 50% |
| 回归 / 构建 | `pnpm check` 全绿：`tsc --noEmit` 通过；合并后 **1650 项单测 / 1631 pass · 0 fail**（19 skip：AI 端点不可达自动 skip）；`vite build` + `esbuild server` 通过。新增 `src/utils/uiItem123.test.ts`（6 组）、新增 `scripts/verify-item123-cdp.mjs`；合并后校准 `uiItem118` / `uiItem124`（选中圆前景 = `text-white`，无 `dark:text-slate-950`） |
| 合入 main（item 124 / 125） | `git merge main`（main = `1bb4423`）仅 2 处冲突：`design.md`（章节重编号 + 保留双方内容）与 `src/components/calendar/Calendar.tsx`（选中圆前景取 item 123 `on-primary` 白字）；`src/index.css` 自动合并（日历 CSS 用语义 token，随 Linear 配色 + 六档字阶）。合并后：右侧栏统一 **§10.8**、日历右侧面板 **§10.9**、日历打磨 **§10.10**；§0/§20/§10.7 + `ui-item124/125-acceptance` + `object-ui-contract` 交叉引用同步 |
| commit | 规范先行 `baced09`、`a223600`；代码 `7548c79`（配色 + 字号 6 档 + 表格 + 侧栏 token）、`46e09cd`（行高稳定 37 + body 14 基档 + 侧栏选中态 + CDP 脚本/截图）、`212b272`（首版验收）；合并 commit 见 §8（含章节重编号 + 测试校准 + 实测截图刷新，未 push） |

---

## 2. 规范先行 commit ↔ 代码实现对应关系

| 规范（commit） | 章节 | 代码落点（commit） |
| --- | --- | --- |
| `baced09` design.md v2.1 首版 | §4.1–4.5 表格紧凑 / 对齐矩阵 / 字体统一 / 手机卡片 | `7548c79`：`index.css` `--table-*` `.sg-table-*`；`designTokens.ts` `OBJECT_SPACING` / `TABLE_TEXT`；`objectTableModel.ts` `columnAlignOf` / `isActionColumn` / `TABLE_ALIGN_RULES`；`ObjectTable.tsx`（`StatusCell` / `CategoryChip` / `PriorityCell`）；`PriorityFlag.tsx` `size="sm"`；8 个 View 列 render |
| `baced09` | §8.1 调色板 + AA、§8.2 新旧对照、§9.1/§9.2 表面与 hairline、§10.1 button-primary | `7548c79`：`index.css` `:root` / `.dark` / `@theme`；`typography.ts` `DESIGN_LINEAR_PALETTE` / `DESIGN_SURFACE_LADDER` / `DESIGN_HAIRLINES`；`designTokens.ts` `DESIGN_PRIMITIVES.palette`；全仓 46 处 `dark:text-slate-950` 清除；`ProgressiveSidebar` 选中态改 `surface-2 + ink` |
| `baced09` | §10.8 右侧栏统一 | `7548c79` + `46e09cd`：`index.css` `--sg-detail-*` 段（label 4px 基线、值列 `overflow-wrap`、stack row-gap 4、`.sg-detail-chip-row`、`.sg-detail-btn-row`、焦点环 2px）；`EventAttendeeSection` chip 行；`DetailPanel.tsx` 复用既有原语 |
| `a223600` 追加（Owner 2026-12-31 二次要求） | §3 正文 14 / 6 档字号；§4.1 34 / §4.2 36·6·数字 14；§5 meta 并入 12；§6 Markdown；§7 控件 14；§10.4 status-badge 12/600；§11.3 手机；§12 平台例外 | `7548c79`：`@theme --text-*` / `--fs-*`；`typography.ts` `DESIGN_FONT_SIZES` / `DESIGN_MARKDOWN_SCALE` / `TYPE_SCALE`；`designTokens.ts` `UNIFIED_SIZE_TOKENS.typography`；`uiKit.ts` `UI_BUTTON/UI_INPUT/UI_TABS/UI_BADGE`；8 个 View 表格数字列 `text-label` → `text-body`；`CaptureComposer` 输入 14；`ProgressiveSidebar`/`ListTools`/`SearchView` 按钮 14；空态标题 14 |
| 实测回写 | §4.2 行高实测 37 备注 | `46e09cd`：`index.css` `[data-object-table] tbody td > div { line-height: 1; vertical-align: middle }` + `body { font-size: var(--sg-text-body); line-height: var(--sg-leading-body) }`（正文基档从 Tailwind 16 落到 14） |

---

## 3. 改动清单

**规范 / 文档**
- `docs/design/design.md`：**v2.0 → v2.1**。§0 追加 v2.1 变更摘要（两批）；§3 重写（正文 14 基准 / 6 档）；§4 重写（§4.1 表头 34/12/ink-muted、§4.2 行 36/上下 6/数字 14、**§4.3 对齐规则矩阵**、**§4.4 字体统一约定**、§4.5 手机卡片、§4.6 实测 37 备注）；§5 14 项全部 meta 并入 12（Badge 12/600）；§6 Markdown 14/24、h2 16、h4 14、caption 12；§7 按钮/Tab/输入 14；§8 重写（§8.1 Linear 调色板 + AA 规则 5 条、§8.2 新旧对照 22 行、§8.3 新 token `--sg-on-primary` / `--sg-ink-tertiary`）；§9.1/§9.2 表值；§10.1–10.7 组件 token 随档；**§10.8 右侧栏统一约定**（15 行 token 表）；§11.3 手机字阶；§12 平台例外（11 只留 tag 胶囊 / 装饰）；§13 Do/Don't；§15 Known Gaps 改「调色板已入应用内」+ 两条取舍；§17 CSS 可直接粘贴块；§18 验收清单；§19 第 14 条；**§20 v2.0→v2.1 差异表（12 条）**。
- `docs/design/typography.md` / `detail-panel.md`：顶部取代声明升到 v2.1。
- `AGENTS.md`：必读表指向 design.md v2.1 + 追加 v2.1 硬约束（Linear 调色板 / 表格 36·34 与对齐矩阵 / 字体单一来源 / 右侧栏 token）。

**CSS token 与样式（`src/index.css`）**
- `@theme`：`--fs-11/12/14/16/18/20`（删 13/15）；`--text-meta` 12/17、`--text-body·ui·reading` 14/24、`--text-title` 16/24、`--text-brand` 16/24。
- `:root`（浅色）：canvas `#ffffff`、surface-1 `#f5f6f6`、-2 `#f6f7f7`、-3 `#f0f1f1`、-4 `#e9eaeb`、line `#e6e6e8`、line-strong `#d5d6d9`、line-tertiary `#c4c6cc`、ink `#0e0e10`、ink-secondary `#4b4e57`、ink-muted `#63666f`、ink-subtle `#6b6f7a`、ink-tertiary `#9a9da6`、accent `#3f4ab8`、accent-solid `#5e6ad2`、accent-hover `#4c57c4`、accent-pressed `#3a44a0`、on-primary `#ffffff`、status success `#147d3a` / warning `#8f6000` / danger `#cf222e` / info `#1a6ac0` / neutral·muted `#63666f`。
- `.dark, [data-theme='dark']`：canvas `#010102`、surface `#0f1011`、raised `#141516`、muted `#18191a`、-4 `#191a1b`、line `#23252a`、strong `#34343a`、tertiary `#3e3e44`、ink `#f7f8f8`、secondary `#d0d6e0`、muted `#8a8f98`、subtle `#7a7f88`、tertiary `#62666d`、accent `#6b77e0`、accent-solid `#5e6ad2`、hover `#828fff`、pressed `#5e69d1`、on-primary `#ffffff`、success `#27a644` / warning `#f5b944` / danger `#f2555a` / info `#4ea7fc`。
- 表格：`--table-header-height: 34px` / `--table-header-px: 12px` / `--table-row-height: 36px`（`--sg-table-*` 同步）、`.sg-table-cell { padding: 6px var(--table-header-px) }`、`.sg-table-head-cell` 颜色 `--sg-ink-muted`、`[data-object-table] tbody td > div { line-height: 1 }`（行高稳定 37）、`.markdown-body` 表头/行/单元格同步。
- base：`body { font-size: var(--sg-text-body); line-height: var(--sg-leading-body) }`（正文基档 14/24）。
- 右侧栏：`--sg-detail-prop-label-w 76/68`、`--sg-detail-row-min-h 32/40`、`.sg-detail-prop__label { padding-top: 4px; overflow-wrap: anywhere }`、`.sg-detail-prop__value { overflow-wrap: anywhere }`、`--stack` row-gap 4、`.sg-detail-chip-row` / `.sg-detail-btn-row`、抽屉字段 / 标题 / 子任务焦点环统一 2px accent 50%（`--sg-shadow-focus`）、主按钮文字 `--sg-on-primary`。
- `.sg-tag` 11/500 保留（11 档唯一内容场景）；`.sg-tag__mark` 9px 保留。

**TS 镜像（同源三处）**
- `src/utils/typography.ts`：`DESIGN_FONT_SIZES {11,12,14,16,18,20}`；`DESIGN_LINEAR_PALETTE`（深/浅全量）；`DESIGN_SURFACE_LADDER` / `DESIGN_HAIRLINES` 改 Linear 值；`DESIGN_TABLE_METRICS {headerHeight:34, headerPx:12, rowHeight:36, cellPy:6}`；`DESIGN_MARKDOWN_SCALE`（h2 16 / h4 14 / body 14·1.7 / caption 12）；`TYPE_SCALE`（quickAddInput → `text-body`，rowMeta 12）。
- `src/design/designTokens.ts`：`DESIGN_PRIMITIVES.palette`；`UNIFIED_SIZE_TOKENS.typography`；`OBJECT_SPACING.tableCellY: 'py-[6px]'`；`TABLE_TEXT`（`header: text-label … text-ink-muted`、`meta: text-body tabular-nums`、`tag: text-meta font-medium`、`action: text-label font-medium`）。
- `src/design/uiKit.ts`：按钮/Tab/输入 14/500、徽标 12/600 注释与 token 对齐。
- `src/components/shared/objectTableModel.ts`：`TABLE_ALIGN_RULES`、`isActionColumn`、`columnAlignOf`（action > primary > numeric/date > long-text > 默认左）；`NUMERIC_OR_DATE_*` 补 `artifacts|logs|产物|日志`。
- `src/components/shared/ObjectTable.tsx`：`StatusCell` / `CategoryChip` 走 `TABLE_TEXT.tag`；`PriorityCell` → `PriorityFlagBadge size="sm"`；`PriorityFlag.tsx` 新增 `size?: 'md' | 'sm'`。

**View / 组件**
- 8 个对象页表格数字列 `text-label` → `text-body`（Todo/Notes/Bill/Clip/Contact/Event/Idea/Task）；`TodoView`/`EventView` 重复规则 span 同步；Bill 金额去掉 `text-body font-semibold` 覆盖（回到 meta 档 14/400 tabular）；Clip「存档」→ 徽标 12/500；Contact「我」chip → 12/500；手机卡片标题 Notes/Idea/Todo 统一 `text-body font-medium`；空值占位统一 `text-ink-muted/70`（25 处）。
- 全仓 46 处 `dark:text-slate-950` 清除（深色 CTA 文字 = `on-primary #ffffff`）；`bg-accent-solid … px-1.5 py-px` chip 改 12/500。
- 14px 正文档连带修正：`CaptureComposer`（输入/镜像/Drop 标签 → `text-body`）、`designTokens.composerInput`、`ListTools`/`MobileComposerDock`/`SearchView`/`ProgressiveSidebar` 按钮与菜单项 → `text-body`；空态标题（Trash/PendingReview/Search）→ `text-body font-medium`；`ObjectWorkspace` 正文段落 → `text-body`；`App.tsx` 提示块与总览行 → `text-body`。
- `ProgressiveSidebar`：选中项 `bg-accent-soft text-accent` → `bg-surface-2 text-ink`（§10.6「选中 = surface-2 抬升 + ink」，强调色稀缺）；计数徽标 `bg-accent-solid/15 text-accent` → `bg-surface-3 text-ink`。
- `EventAttendeeSection`：参与者 chips 容器改 `.sg-detail-chip-row`。

**测试**
- 新增 `src/utils/uiItem123.test.ts`（6 组）：A 规范落库 / B Linear 配色 + AA + 旧棕金零残留 / C 表格紧凑与字体 / D 对齐矩阵 / E 字号 6 档与零游离字号 / F 右侧栏统一 + 8 类侧栏共用 DetailPanel。
- 校准既有断言（**不删断言**）：`uiItem105`（105-7 输入镜像 14、105-11 枚举列左 + 操作列居中）、`uiItem115`（枚举列左）、`uiItem117`（A 版本 v2.1、C 表格 34/12/36/6 与字号档、D 6 档、E Linear 调色板 + AA、F Markdown）、`uiItem119`（A 表格终值 + 数字 14、C 输入 14、E 徽标 12）、`uiItem122`（A v2.x、B/C 表面与 hairline 值、badge 12/600）、`uiItem89` / `uiItem89v2` / `uiItem89v3` / `uiItem89v4` / `uiMobile` / `uiR17` / `uiR9`（字号档、表格度量、canvas 值）。
- 新增 `scripts/verify-item123-cdp.mjs` + `docs/design/ui-item123-shots/`（28 张 PNG + `metrics.json`）。

---

## 4. 配色对照表（旧 shiguang → 新 Linear）

| Token | 旧 light | 新 light | 旧 dark | 新 dark | 实测（light / dark） |
|---|---|---|---|---|---|
| canvas | `#f7f7f5` | `#ffffff` | `#111111` | `#010102` | `rgb(255,255,255)` / `rgb(1,1,2)` |
| surface-1 | `#ffffff` | `#f5f6f6` | `#191919` | `#0f1011` | `rgb(245,246,246)` / `rgb(15,16,17)` |
| surface-2 | `#ffffff` | `#f6f7f7` | `#222222` | `#141516` | — |
| surface-3 | `#f1f1ef` | `#f0f1f1` | `#2a2a2a` | `#18191a` | — |
| surface-4 | `#ecece8` | `#e9eaeb` | `#313131` | `#191a1b` | — |
| hairline | `#e6e6e2` | `#e6e6e8` | `#303030` | `#23252a` | `rgb(230,230,232)` / `rgb(35,37,42)` |
| hairline-strong | `#d5d5d0` | `#d5d6d9` | `#414141` | `#34343a` | — |
| hairline-tertiary | `#c4c4be` | `#c4c6cc` | `#4c4c4c` | `#3e3e44` | — |
| ink（主文字） | `#222222` | `#0e0e10` | `#e8e8e8` | `#f7f8f8` | `#0e0e10` / `#f7f8f8` |
| ink-secondary | `#666666` | `#4b4e57` | `#a0a0a0` | `#d0d6e0` | — |
| ink-muted（表头 / 元信息） | `#6e6e6e` | `#63666f` | `#8a8a8a` | `#8a8f98` | AA 5.30 / 5.86 |
| ink-subtle | `#717171` | `#6b6f7a` | `#858585` | `#7a7f88` | AA 4.64 / 4.73 |
| ink-tertiary（新，仅装饰） | — | `#9a9da6` | — | `#62666d` | 2.50 / 3.30（不入正文 AA） |
| accent（文字 / 链接 / 焦点环） | `#96681f` | `#3f4ab8` | `#e7b45d` | `#6b77e0` | AA 6.73 / 4.89 |
| accent-solid（实心 CTA） | `#96681f` | `#5e6ad2` | `#e7b45d` | `#5e6ad2` | `rgb(94,106,210)` 白字 4.70 |
| accent-hover | `#7e5619` | `#4c57c4` | `#f2c377` | `#828fff` | — |
| accent-pressed | `#6b4a15` | `#3a44a0` | `#c99b4c` | `#5e69d1` | — |
| on-primary | `#ffffff` | `#ffffff` | `#0f0f0f`（暗字） | `#ffffff` | 46 处 `dark:text-slate-950` 已清除 |
| success | `#1f7a4d` | `#147d3a` | `#55c58a` | `#27a644` | AA 4.82 / 6.01 |
| warning | `#9c620e` | `#8f6000` | `#e8aa4d` | `#f5b944` | AA 5.05 / 10.80 |
| danger | `#c4454d` | `#cf222e` | `#e36b72` | `#f2555a` | AA 4.95 / 5.64 |
| info | `#247498` | `#1a6ac0` | `#63b9e8` | `#4ea7fc` | AA 5.02 / 7.49 |
| neutral / muted | `#666666` | `#63666f` | `#a0a0a0` | `#8a8f98` | — |

**AA 规则（写进 design.md §8.1）**：正文/次级/元信息对 canvas + surface-1 均 ≥ 4.5:1；实心 CTA 白字 ≥ 4.5:1；`--sg-ink-tertiary` 仅装饰/空值占位不作正文；强调色两主题拆 `accent`（文字 AA variant）与 `accent-solid`（Linear primary `#5e6ad2`）；浅色语义色按 Linear 同色相降明度至 AA。

---

## 5. 表格对齐规则矩阵与逐页实测

### 5.1 对齐规则矩阵（design.md §4.3，单一实现 `columnAlignOf`）

| 列类型 | 判定（`objectTableModel.ts`） | 单元格 / 表头对齐 | 实测样例 |
| --- | --- | --- | --- |
| 文本列 | `isPrimary`（标题/名称/姓名/`primary`）或 `isLongContentColumn`（正文/摘要/描述/备注/转写） | **left** | 待办 标题·灵感 摘要·剪藏 摘录 |
| 枚举 / 状态 / 优先级 / 标签 / 分类 / 重复规则 | 默认分支 → `TABLE_ALIGN_RULES.enum` | **left** | 执行状态·优先级·重复规则·成熟度·分类·标签·回看·站点·权限 |
| 数值 / 日期 / 金额 / 计数 / 字数 / 进度 / 子任务 | `isNumericOrDateColumn`（key + label 双匹配，含 `artifacts|logs|产物|日志`、`*_at`、`*_ms`） | **right + `tabular-nums`** | 截止·子任务·金额·扣款日·收藏于·更新时间·生日·产物列表 |
| 操作列（若有） | `isActionColumn`（`actions` / label 含「操作」） | **center**（唯一居中列） | 单测 123-D 覆盖 |
| 显式 `col.align` | 优先于以上 | 同值 | 自定义对象 number/money/date/datetime → right |
| 优先级顺序 | explicit > action > primary > numeric/date > long-text > enum(left) | 表头与单元格共用 | `ObjectTable.tsx` `const align = columnAlignOf(col)` + `const headerAlign = columnAlignOf(col)` + `data-column-align` |

### 5.2 逐页实测（PC 1440×900，`metrics.json` → `tables`）

| 页面 | 行数 | 表头高 | 行高（实测） | 逐列对齐（表头 = 单元格） | 单元格字阶（computed） | 单元格内边距 | 横向溢出 |
| --- | ---: | ---: | --- | --- | --- | --- | --- |
| 待办 | 8 | 34 | 37（全行 37） | 标题 left · 执行状态 left · 优先级 left · 截止 **right** · 子任务 **right** · 重复规则 left | 14/500 ink · 14/400 · 14/400 tabular-nums · lh 24 | 12 / 6 / 6 | 无 |
| 笔记 | 7 | 34 | 37 | 标题 left · 状态 left · 分类 left · 标签 left · 更新时间 **right** | 14/500 · 14/400 · 14/400 tabular-nums | 12 / 6 / 6 | 无 |
| 灵感 | 30 | 34 | 37 | 标题 left · 成熟度 left · 摘要 left · 触发场景 left · 更新时间 **right** | 14/500 · 14/400 · 14/400 tabular-nums | 12 / 6 / 6 | 无 |
| 任务 | 1 | 34 | 37 | 标题 left · 任务状态 left · 权限 left · 产物列表 **right** · 更新时间 **right** | 14/500 · 14/400 · 14/400 tabular-nums | 12 / 6 / 6 | 无 |
| 剪藏 | 2 | 34 | 37 | 标题 left · 回看 left · 站点 left · 摘录 left · 收藏于 **right** | 14/500 · 14/400 · 14/400 tabular-nums | 12 / 6 / 6 | 无 |
| 账单 | 2 | 34 | 37 / 36 | 标题 left · 支付状态 left · 金额 **right** · 扣款日 **right** | 14/500 · 14/400 · 14/400 tabular-nums | 12 / 6 / 6 | 无 |
| 日程 | 5 | 34 | 37 | 标题 left · 日程状态 left · 时间 **right** · 重复规则 left | 14/500 · 14/400 · 14/400 tabular-nums | 12 / 6 / 6 | 无 |
| 联系人 | 3 | 34 | 37 | 标题 left · 关系分类 left · 电话 left（tabular） · 生日 **right** | 14/500 · 14/400 · 14/400 tabular-nums | 12 / 6 / 6 | 无 |
| 待办（深色） | 8 | 34 | 37 | 同上（token 同源，仅颜色变） | 同上 | 12 / 6 / 6 | 无 |
| 笔记（深色） | 7 | 34 | 37 | 同上 | 同上 | 12 / 6 / 6 | 无 |
| 自定义对象 | — | — | — | 共用 `ObjectTable` / `GenericObjectView`（隔离数据副本无已注册 `custom_specs`，见 §9 遗留 1） | — | — | — |

> 表头实测恒为 `12px / 600 / line-height 17px / paddingLeft 12px / textAlign = 对齐矩阵`；`thead` 高 34；行高 37 = token 36 + 1px 折叠边框（≤38）；个别多行/tag 行不再撑到 39（`td > div { line-height: 1 }` 后全行 37/36）。

### 5.3 表格字体审计（Owner 追加「表格字体五花八样」）

| 引列 | 审计前（偏离） | 审计后（单一来源） |
| --- | --- | --- |
| 表头 | 12/600 但颜色 `ink-secondary`（`#666` / `#a0a0a0` 非 AA 口径） | 12/600 `ink-muted`（浅 `#63666f` 5.30 / 深 `#8a8f98` 5.86） |
| 标题列 | 各页 `font-medium text-ink`（继承 td 13），无字号覆盖但依赖 td tone | 14/500 `TABLE_TEXT.primary`（单行省略 + title） |
| 日期 / 计数 / 金额 / 子任务 / 重复规则 | 各页 `text-label tabular-nums`（12/400）；账单金额 `text-body font-semibold`（13/600 例外） | 统一 **14/400 `tabular-nums`**（`TABLE_TEXT.meta`）；账单金额去 `font-semibold` 覆盖 |
| 状态 / 优先级 / 分类 / 站点 / 周期 | `StatusCell` 11/500、`CategoryChip` 11/500、`PriorityFlagBadge` **12/500**（三档不一致） | 全部 **12/500**（`text-meta` 档并入 12；`PriorityFlagBadge size="sm"`） |
| 标签 | `.sg-tag` 11/500 | 保持 11/500（11 档唯一内容场景） |
| 存档 / 回看（布尔文本） | 剪藏「存档」`text-label font-medium`（12/500） | 徽标档 12/500（与状态同档） |
| 空值占位 | `text-ink-muted/50`（25 处，散落） | 统一 `text-ink-muted/70` |
| 行内操作 / 操作列 | 无约定 | `TABLE_TEXT.action` 12/500（仅操作列，居中） |
| 手机卡片降级 | 笔记/灵感/待办卡片标题 `text-title`（14/500→与其余页 13/500 不一致） | 全对象页行标题 **14/500 `text-body`**；元信息 12/17；标签 11/500（实测 `mobileCards`: 14/500 + 14/400 + 11/500 + rowH 56） |
| CSS 游离字号 | `--fs-13` / `--fs-15` 档与正文 13 | 删除 13/15；除 `.sg-tag 11px` / `.sg-tag__mark 9px` 外零字面量（单测 123-E） |

---

## 6. 右侧栏统一（before → after）

### 6.1 before（item 122 基线 / `ui-gap-audit-r29.md` 记录）
- 字段行 label 列 76 / 行 32 已在 `DetailPanelProp`，但 **label 11/16**、value 13/22（与正文档 13 混用），label `padding-top: 2px` 与值列不同基线；长标签 / 值列无 `overflow-wrap`。
- 栈式两列（`--stack`）row-gap 只有 2px，label 贴值；chip 行各处自写 `gap-1.5` vs `gap-2`；按钮组散布 `gap-1.5` / `gap-2`。
- 抽屉字段 / 标题 / 子任务焦点环残留 `40% outline` / `3px 16% 光晕`（item 122 只改了按钮 / 输入框）。
- 日历右栏与对象侧栏共用 `DetailPanelBody`，但 `--sg-detail-*` 字阶仍 11/13；窄面板两列并排挤压（item 109 已回落，本次复核 400px 抽屉 grid 实为单列 367px）。
- 顶栏三图标 30×30 已统一（item 112）；`detail` 打字机 `--sg-detail-textarea-h` 按 13/22 算（100px）。

### 6.2 after（实测 `metrics.json` → `drawerPc` / `drawerMobile` / `calendarPanel`）

| 项 | 桌面抽屉（实测） | 手机 Sheet（实测） | 日历右栏（实测） |
| --- | --- | --- | --- |
| 面板内边距 / 分组 gap | `padding 16px` / `gap 24px` | `12px` / `12px` | `16px` / `24px` |
| 分组内 gap / 分区间隔 | 8px / hairline + padding-top 8 | 8px / 同 | 8px / 同 |
| label 列宽 | **76px**（`grid-template-columns: 76px 283px`） | **68px**（`68px 290px`） | **76px** |
| 行最小高 | **32px** | **40px** | **32px** |
| label 字阶 | **12px / 17px / 500** `rgb(99,102,111)` + `padding-top 4px` + `overflow-wrap: anywhere` | 同 | 同 |
| value 字阶 | **14px / 24px / 400** `rgb(14,14,16)` + `overflow-wrap: anywhere` | 输入 16/24 平台例外（实测 `inputFont 16px`） | **14px/24px** |
| 整行 hover | `color(srgb .941 .945 .945 / .62)`（`surface-muted 62%`） | 同 | 同 |
| 行内边距 | 4 / 8 | 4 / 8 | 4 / 8 |
| 两列并排 | 窄面板（400px）回落单列 `grid 367px`；拖宽 ≥460px 恢复两列，column-gap 12 | 单列 | 单列 |
| 描述文本域 | 高 **108px**（24×4+12）、`overflow-y: auto`、`resize: none`、14/24 | 108px、16/24 | — |
| 标题 | 16/24/600、`-webkit-line-clamp: 2` | 16/24/600 | 16/24 |
| 顶栏三图标 | 3 个 30×30（元数据 / AI 整理 / 删除） | 同（触控 ≥40） | — |
| chip 行 / 按钮组 | `.sg-detail-chip-row` gap 6、`.sg-detail-btn-row` gap 8 | 同 | — |
| 焦点环 | 2px accent 50%（`--sg-shadow-focus`） | 同 | 同 |
| 侧栏横向溢出 | 无 | 无 | 无（panel 320px） |

**逐侧栏实测（PC，`drawerPc_*`）**

| 侧栏 | 走 `DetailPanelProp` 字段行 | 实测 |
| --- | --- | --- |
| 待办 | ✓（5 行） | label 76 / 行 32 / 12·17 / 14·24 / hover 62% |
| 账单 | ✓（10 行，首行为 stack 两列） | 12·17 / 14·24 / 无溢出 |
| 日程 | ✓（12 行） | 同上（含参与者 chip 行 `.sg-detail-chip-row`） |
| 联系人 | ✓（13 行） | 同上 |
| 剪藏、自定义 | ✓ `ObjectWorkspace`（同一 `DetailPanelBody` + `DetailPanelProp`） | 同 bill 路径（同一组件） |
| 任务 | 分区式（`DetailPanelSection` + `DetailPanelTitleField` + prose field，无 label/value 字段行） | 标题 16/24、分区 token、无溢出 |
| 灵感 | 分区式（同上） | 同上 |
| 媒体 | Hero + `DetailPanelSection`（无字段行） | 面板 16/24、标题 16/24、三图标 30×30 |
| 日历右栏 | 二级详情 `DetailPanelBody`（5 行） | label 76 / 32 / 12·17 / 14·24（与对象侧栏同源） |

### 6.3 手机（390×844，`drawerMobile`）
label 68 / 行最小高 40 / 面板 12 / 分组 12 / 字段 4·8 内边距 / 输入与文本域 16px 平台例外 / 描述 108px 内滚 / chip 行 gap 6 / 无横向溢出；对象卡片降级行（`mobileCards`）标题 14/500、元信息 14/400、标签 11/500、行高 56（含两行 tag）、深浅同源。

---

## 7. 构建与回归

| 命令 | 结果 |
| --- | --- |
| `pnpm typecheck` | `tsc --noEmit` 通过，无错误 |
| `pnpm test` | 合并前 1637 tests / 1618 pass / 0 fail；**合并后 1650 tests / 1631 pass / 0 fail / 19 skip**（含 main 的 item124/125/118/113 用例与 item123 的 6 组）；新增 `uiItem123.test.ts`（6/6 通过） |
| `pnpm build` | `vite build` ✓（构建 5.0s）+ `esbuild server` ✓（`server.js` 715.2kb） |
| CDP 实测 | 合并前 `--base-url http://127.0.0.1:3173` → 28 shots；**合并后 `--base-url http://127.0.0.1:3174` → 30 shots + metrics.json（含日历浅/深与右栏详情），console errors: 0** |

隔离运行环境：合并前 `PORT=3173 … SHIGUANG_DATA_DIR=C:/Users/zhangyj/.shiguang/data-item123-3173`；合并后 `PORT=3174 … SHIGUANG_DATA_DIR=C:/Users/zhangyj/.shiguang/data-item123-merge-3174`（均未触碰 3000 预览进程与 `~/.shiguang/data`）。

**截图目录** `docs/design/ui-item123-shots/`：
- PC 浅色：`pc-1440-light-capture` / `-table-todo|note|idea|task|clip|bill|event|contact` / `-detail-drawer` / `-detail-drawer-event|contact|media` / `-search` / `-calendar`（点击日期展开面板，列表层级）/ `-calendar-detail`（右栏二级详情 DetailPanelBody）/ `-settings`
- PC 深色：`pc-1440-dark-capture` / `-table-todo` / `-table-note` / `-detail-drawer` / `-calendar`
- 手机：`mobile-390-light-todo` / `-detail-sheet` / `-calendar`；`mobile-390-dark-todo`

---

## 8. 合并 main（item 124 / 125）追加复核（日历实测）

> 合并 commit：**`ec2bad8`**（`merge: item 124/125 日历…合入 item 123`，父提交 `212b272` + main `1bb4423`）；分支 `lucas4ai/linear-theme-table`，未 push。

### 8.1 冲突与处理

| 文件 | 冲突性质 | 解决 |
| --- | --- | --- |
| `docs/design/design.md` | 章节号撞车（我的 §10.8 右侧栏统一 vs main §10.8 日历面板 / §10.9 日历打磨）+ §10.7 同段 | **重编号**：右侧栏统一 **§10.8**（保留）· 日历右侧面板 **§10.9（Item 124）** · 日历打磨 **§10.10（Item 125）**；§10.7 合并为「Tooltip 12/400 · Toast 12/17（item 123）+ 日历模块 124/125 摘要（指向 §10.9 / §10.10）」；§0 变更摘要 + §20 差异表新增第 13 条；同步 `ui-item124-acceptance`（§10.8→§10.9）、`ui-item125-acceptance`（§10.9→§10.10）、`object-ui-contract`（§10.9/§10.10 指向）与代码注释（`GlobalCalendarView.tsx` / `uiItem118` / `uiItem125` / `index.css`） |
| `src/components/calendar/Calendar.tsx` | 移动端紧凑日期数字类（item 124 圆形选中 vs 我改的 6 档 token） | 取 main 的圆形选中结构（选中 20px 实心 accent 圆 / 今天 accent-soft 柔圆），前景改 `text-white`（item 123 `on-primary`；`dark:text-slate-950` 已全仓清除）；桌面 28px 圆同理 |
| `src/index.css` | 自动合并（无冲突） | 保留 item 123 的 Linear 调色板 / 语义 token / 表格 34·36·12·6 / 右侧栏 `--sg-detail-*`；保留 main 的日历几何与交互 CSS（边界卡、面板槽位绝对定位叠加、`--sg-calendar-main-shift`、矮窄视口分档），日历字阶全部走语义 token（无 13/15 残留） |
| 测试 | `uiItem118` / `uiItem124` 断言旧 `dark:text-slate-950` | 校准为 `bg-accent-solid text-white`，并加「不得残留 `dark:text-slate-950`」断言（不删断言） |

### 8.2 日历实测（PC 1440×900，`metrics.json` → `calendarClosed` / `calendarOpen` / `calendarDarkOpen` / `calendarPanel`）

| 项 | 实测（浅色） | 实测（深色） | 规范 |
| --- | --- | --- | --- |
| 默认态 | `panelOpen: false`、槽位 `slotW 0`（`position: absolute`）、面板 `null`、舞台 1280、网格 **1254×752**、单元格 176×147、`mainShift 0`、无横向溢出 | 同 | §10.9 A（点击才展开） |
| 点击日期展开 | `slotW 320` / 面板宽 **320** / 网格仍 **1254×752**、单元格 176×147（**不压缩网格**）、`mainShift = -140px`（被选列最小左移，露出选中日）、无横向溢出 | 同 | §10.10 C（叠加 + 最小左移） |
| 选中日期标识 | 28×28 正圆 `border-radius 9999px`、`background rgb(94,106,210)`（accent-solid）、`color rgb(255,255,255)`（on-primary）、18/600/1.2 | 同（`rgb(94,106,210)` + 白字） | §10.9 B + Item 123 on-primary |
| 今天（未选中） | 28×28 柔圆 `bg-accent-soft` + `color rgb(63,74,184)`（浅 accent） | `color rgb(107,119,224)`（深 accent `#6b77e0`） | §10.9 B |
| 年月标题 | 16 / 600 / lh 21.6 | 同 | §10.10 E（`--sg-text-strong` 16） |
| 星期表头 | 12 / 600 / lh 16.8 · `rgb(99,102,111)` | `rgb(138,143,152)` | 12/600（六档内） |
| 公历日期数字 | **18 / 600 / lh 21.6** · 28×28 | 同 | 18/600（`--sg-text-display`） |
| 农历 / 节日 | **12 / 400 / lh 16.2** · `ink-muted` | 同 | 12/400（`--sg-text-label`） |
| 工具栏计数 `本月 13 项` | 12 / 400 · `tabular-nums` | 同 | 12/400 tabular |
| 面板日期标题 / 摘要 / 分组标题 | 16/600 · 12/400 · 12/600 | — | §10.10 E |
| 面板对象标题 / 元数据 | **14 / 500 / lh 21** · 12/400 tabular | — | 14/500 · 12/400（无 13/15） |
| 面板内二级详情（`DetailPanelBody`） | 面板 320 · padding 16 · gap 24 · 字段行 5 · label **76** / 行 **32** / label **12·17** / value **14·24**（与对象侧栏同源） | — | §10.8 右侧栏统一 |

> 结论：合并后日历交互/几何（点击才展开、圆形选中、去图例、面板叠加不压缩网格、最小左移、矮窄视口不重叠）**保持 item 124/125 实测值**；配色与字阶随 item 123 Linear 调色板 + 六档字阶（18/16/14/12），**无 13 / 15 残留**；右栏二级详情与对象侧栏同为 `DetailPanelBody` token。

---

## 9. 争议点与遗留

1. **自定义对象页未出实测截图**：隔离数据副本无已注册 `custom_specs`（`custom_specs.json` 不存在，侧栏无 custom spec 子项），无法打开自定义 spec 页。其表格 = 共享 `ObjectTable` + `GenericObjectView`（同一 `columnAlignOf` / `TABLE_TEXT`；`field.kind === 'date'` 等仍右对齐），由单测 123-C/D/E + 8 个内置页实测证据覆盖。下次有自定义配方数据时可直接补测。
2. **深色 CTA hover 对比度取舍（保留 Linear 原值）**：`--sg-accent-hover: #828fff` 配白字 = 2.87:1（Linear 官方 `button-primary-hover` 即 `#828fff` + `#ffffff`），属瞬时悬浮态；基态 `#5e6ad2` + 白字 4.70:1 达标。已在 design.md §8.1 AA 规则 5 / §15 登记；如要求 hover 也 AA，可改深色 hover 为 `#4c57c4`（白字 6.06）或 `#828fff` + 深字（7.27）。
3. **深色文字 accent 为 AA 校准 variant `#6b77e0`（非 Linear 原值 `#5e6ad2`）**：Linear primary 在深色 surface-1 仅 4.05:1；实心 CTA 仍用 `#5e6ad2`（`accent-solid`）。浅色同理（文字 `#3f4ab8` / 实心 `#5e6ad2`）。两主题「强调色拆两只 token」已写入 §8.1 AA 规则 3。
4. **Linear ink-tertiary `#62666d` / `#9a9da6` 低于 AA**：按 Linear 原值保留为 `--sg-ink-tertiary`，仅限装饰 / 空值占位（§8.1 AA 规则 2、§13 Don't）；正文 / 表头 / 按钮文字不得使用。
5. **表头颜色由 `ink-secondary` 改 `ink-muted`**：Linear 调色板下 `ink-secondary`（浅 `#4b4e57` / 深 `#d0d6e0`）作为表头过重；改 `ink-muted` 并同步 §4.1 与 `TABLE_TEXT.header`（AA 5.30 / 5.86）。
6. **行高实测 37 而非 36**：`tr { height: 36px }` + 折叠边框 1px；已把单元格包装层设为 `line-height: 1` + `align-middle`，确保徽标行不再涨到 39。已写入 §4.2 与 §20 第 9 条。
7. **笔记详情不是字段侧栏**：笔记打开后是内容页（`DetailScaffold` + Markdown 正文 14/24），不受 `DetailPanelProp` 约束；`markdown-body` 正文/标题已随 6 档收敛（18/16/16/14/14，caption 12）。
8. **任务 / 灵感 / 媒体侧栏为分区式**（无 label/value 字段行）：共用 `DetailPanelBody / DetailPanelSection / DetailPanelTitleField / .sg-detail-prose-field` + 同一套字阶、间距、按钮与焦点环；不再额外拆字段行（改动越界且无拥挤问题）。
9. **侧栏选中态改 `surface-2 + ink`**（原 `accent-soft + accent`）：按 §10.3 / §10.6「selected = 表面抬升 + ink」收紧强调色，属设计口径对齐；若 Owner 希望侧栏保留 accent 选中色需回退此一处（`ProgressiveSidebar` 2 行）。
10. **`.sg-tag` 彩色散列（hue）保留**：Linear 调色板下标签仍是稳定散列色相 11/500 胶囊（§15 已登记，不随主题改 hue 规则）。
11. **非对象表格**（历史 / 检索 / 设置内联表）：本次只统一对象表格与 `.markdown-body` 文内表格；`HistoryView` / 设置页的表格式列表沿用其原有 12/14 混合，未逐一改造（未在 Owner 本轮点名的对象表格内）。
