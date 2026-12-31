# Item 133 验收报告 — shiguang v3.0 阶段 1（基础组件与 token · 共享层）

**基线**：本地 `main` `89d28ea`（design.md v3.0 + architecture-v3.md）
**范围**：`docs/design/architecture-v3.md` §5 阶段 1（只做共享层；**对象页布局不改**，日历不改，task/idea/media 抽屉重写留阶段 4）
**质量门**：`pnpm check`（tsc + 全量单测 + vite build）+ `pnpm build` + `scripts/verify-item133-cdp.mjs`（独立端口 + 隔离 `SHIGUANG_DATA_DIR`）全绿。

---

## 1. 交付物清单

### 1.1 新增共享原语 / 纯函数

| 文件 | 内容 |
| --- | --- |
| `src/design/v3Tokens.ts` | design.md §30 新增 token TS 镜像（字阶 / 间距 / chip / 右侧栏 / 拖拽 / 视图 / 侧栏 / 日历 / 移动 / 焦点环 / 表格终值） |
| `src/utils/fieldDisplay.ts` + `.test.ts` | 17 kind 显示格式化纯函数（中文枚举 + 语义色、日期短格式/今天明天昨天、金额千分位/万、计数、tags 胶囊、subtasks `2/5`、refs、url；永不输出 `[object Object]` / raw ISO / 英文枚举） |
| `src/utils/fieldOrder.ts` + `.test.ts` | 三级优先级字段顺序（view > `shiguang_field_order_v1` > 历史 `shiguang_columns_*.order` > schema）；未知 key 丢弃、新字段追加末尾、恢复默认删键、标题恒首位不可拖 |
| `src/utils/viewConfig.ts` + `.test.ts` | `ViewConfig` / `data_views_v2` 类型、默认值、校验归一化（types 6 类、grid→table 别名、排序 ≤3、列宽 56–480、manualOrder ≤200、pageSize 60） |
| `src/utils/viewConfigMigration.ts` + `.test.ts` | `appflowy_views_v1 → data_views_v2` 迁移（grid→table、字段派生过滤、历史 columns 种子、v1 键保留、内置 id 原样保留、`readViewsV2` 读路径写回 v2、幂等） |
| `src/components/dataview/DragHandle.tsx` | 唯一拖拽手柄：`GripVertical` 14px、命中 24（触控 40）、`aria-roledescription="拖拽手柄"`、grab/grabbing、hover/键盘聚焦/触控显隐 |
| `src/components/dataview/DropIndicator.tsx` | 横/竖 2px accent 插入线（两端 4px 圆点）+ `targetBorder` 目标容器高亮 |
| `src/components/dataview/useDataViewDrag.tsx` | 统一手势：6px 阈值、触控长按 220ms/8px 容差、60ms click 抑制、Esc 取消、rAF 边缘自动滚动（40px / ≤12px 帧）、键盘 Space/Enter + 方向键、`aria-live="polite"` 播报；纯函数 `computeAutoScrollStep` / `exceedsDragThreshold` / `isClickSuppressed` |
| `src/components/shared/DetailPanel.tsx` | `DetailPanelProp` 移除 `layout='stack'`；新增 `DetailPanelFieldList`（拖拽手柄 + 实时指示线 + 键盘 + `shiguang_field_order_v1` 持久化 + 恢复默认） |
| `scripts/verify-item133-cdp.mjs` | 自包含 CDP 实测（自启独立端口 + 临时 `SHIGUANG_DATA_DIR` + seed-item112，不触碰 3000 / `~/.shiguang/data`） |

### 1.2 修改共享文件

| 文件 | 改动 |
| --- | --- |
| `src/index.css` | token 纠正 + v3 新 token + 拖拽原语样式 + FieldList 行样式 + 圆角/图注/设置控件/详情行两列规则 + 陈旧注释清理 |
| `src/design/designTokens.ts` / `src/utils/typography.ts` | 字阶 6 档注释与 `tag` 11/14 档镜像、深色 accentHover `#4C57C4`、陈旧 13px 注释清理 |
| `src/utils/detailPanelWidth.ts` | `twoColumnMinWidth: 460 → 520`；新增 `isDetailPanelTwoColumn`；`isDetailPanelNarrow` 语义改为「非两列态」仅状态标记 |
| `src/components/shared/ObjectDetailDrawer.tsx` / `src/features/calendar/CalendarDayPanel.tsx` | 输出 `data-detail-panel-two-col`（≥520 两列由 `isDetailPanelNarrow` 驱动；窄面板仅标记不再切 stack） |
| `src/features/ObjectWorkspace.tsx` | `renderField` 去 `layout`；`renderDrawerFieldRows` 改单列 label 左置并接入 `DetailPanelFieldList`（`specUrn` 持久化；两列与 task/idea/media 抽屉留阶段 4）；待办 hero 截止/提醒去 `layout="stack"` |
| `src/components/shared/SearchInput.tsx` | 输入 `text-label`（12）→ `text-body`（14） |
| `src/components/shared/QuickAddShell.tsx` | 外壳 `focus-within` 2px 焦点环（`--sg-shadow-focus`），输入保持 14 |
| `src/components/SchemaFieldEditor.tsx` | 陈旧注释 `body 13/20` → `14/24` |
| `docs/design/design.md` | §8.1 / §15 / §17 / §29.1 / §31 P2-6 同步深色 CTA hover `#4c57c4`；§21 / §30 / §32 登记 Item 133 落库（含 `--text-tag` 说明） |
| `docs/object-ui-contract.md` | 两列阈值 460 → 520（默认 400 单列 label 左置、≥520 两列仍 label 左置） |
| 旧测试校准 | `uiItem81 / 89 / 89v2 / 89v3 / 89v4 / 107 / 109 / 117 / 122 / 123 / uiR17`（不变量保留，数值随 v3.0 规范校准） |
| 新增测试 | `uiV3Tokens.test.ts`（§30.8 同源校验）、`uiItem133.test.ts`（token/组件/交互/文档/陈旧注释回归） |

---

## 2. Token 前后对照

| 项 | 变更前 | 变更后 | 落点 |
| --- | --- | --- | --- |
| `--sg-space-5 / 6 / 8` | 24 / 24 / 24px | **20 / 24 / 32px** | `index.css :root`（`--sg-detail-panel-gap` 改显式 24px，不借 space-5） |
| `--sg-space-1-5` | 6px（既有） | 6px（登记进 `v3Tokens.ts`） | `index.css` / `v3Tokens.ts` |
| `--chip-height` | — | **24px**（热区 40） | 新增 `index.css` / `V3_CHIP` |
| `--sg-detail-two-col-min` | —（TS 常量 460） | **520px** | 新增 `index.css` / `V3_DETAIL_PANEL` / `detailPanelWidth.ts` |
| `--sg-drawer-overlay-max` | — | **1279px**（阶段 4 消费） | 新增 `index.css` / `V3_DETAIL_PANEL` |
| 拖拽 token（§30.5） | — | handle 14 / hit 24 / touch 40 · indicator 2px accent-solid · target border accent 50% · source 0.38 · threshold 6px · longpress 220ms · tolerance 8px · click guard 60ms · autoscroll 40px / 12px | 新增 `index.css` / `V3_DRAG` |
| 视图 / 侧栏 / 日历 / 移动 token（§30.6–30.7） | — | toolbar 40 / control 28 / search 32 / tab 36 / panel 300 / list row 40·56；rail 64 / w 216 / item 44 / sub 32 / section 28 / header 56 / flyout 180 / cover opaque；fab 56 / switch 44×26 knob 22 row 44；calendar stage 1120 / row 124 / circle 28·20 | 新增 `index.css` / `v3Tokens.ts` |
| 装饰字阶 10 / 9 | `--text-2xs: 10px`；`--sg-text-tag-mark: 9px`；`.sg-tag__mark: 9px` | 删除 10 / 9；`--sg-text-2xs: var(--fs-11)` / `--sg-leading-2xs: 14px`；`--sg-text-tag-mark: 11px`；`.sg-tag__mark` 11；新增 `--text-tag: 11px/14` 语义档（等价 `--fs-11`） | `index.css` / `designTokens.ts` / `typography.ts` |
| 深色主 CTA hover `--sg-accent-hover` | `#828fff`（白字 2.87:1） | **`#4c57c4`**（白字 **6.06:1**，两主题同值） | `index.css` / `designTokens` / `DESIGN_LINEAR_PALETTE.dark.accentHover` / design.md §8.1·§15·§17 |
| `.sg-composer-card` 圆角 | 15px | **12px**（`var(--radius-lg)`） | `index.css` |
| `.markdown-body figcaption / .meta` | `--fs-11` | **`--fs-12`** | `index.css` |
| `.sg-settings-btn` 桌面 min-height | 无（实测 25–27px） | **28px**（`--sg-settings-btn-min-h`；手机 40 留阶段 7 收口） | `index.css` |
| `.sg-settings-input` | 12/17，聚焦仅边框变色 | **桌面 14/24 · min-h 34** + 聚焦即显示 2px accent 50% 环（`--sg-shadow-focus`）；**手机 16/24 · min-h 40** | `index.css` |
| `SearchInput` 输入 | `text-label`（12） | **`text-body`（14）** | `SearchInput.tsx` |
| `QuickAddShell` | 外壳无 focus-within 环 | `focus-within:shadow-[var(--sg-shadow-focus)]`（阶段 3 删除前先补规范） | `QuickAddShell.tsx` |
| `DetailPanelProp` | 支持 `layout='stack'`（窄面板 label 上置） | **移除 stack**；默认单列 label 左置 76 / 行 min-h 32；`data-detail-panel-two-col='true'`（≥520）两列仍 label 左置 | `DetailPanel.tsx` / `index.css` |
| 陈旧注释 | `designTokens.ts`「13px 正文基准 / body 13/22」、`SchemaFieldEditor`「body 13/20」、`index.css`「表头 38/左右 13/行高 46」「13px 正文匹配」「13/20 正文档」「15/26」等 | 全部校准为 v3.0 数值（14 基准 / 34·36·12·6 / 14·24） | 对应文件 |

> **Tailwind v4 构建注意**：`@theme` 首个 `--text-*` 声明被删除时，实测会连带裁剪 `.text-meta` 工具类与 `--text-meta` 变量（导致 `--sg-detail-meta-size` 解析为空、label 退回继承 14px）。本任务保留 `--text-tag: 11px/14` 作为最低语义档（等价 `--fs-11`，非新字号），由 `uiV3Tokens.test.ts` 锁定；构建产物 `.text-meta` / `--text-meta` 恢复正常。

---

## 3. 实测证据（`scripts/verify-item133-cdp.mjs`）

运行方式：`pnpm build` → `node scripts/verify-item133-cdp.mjs --out docs/design/ui-item133-shots`
本次实测：**自启隔离端口 `127.0.0.1:3462` + 临时 `SHIGUANG_DATA_DIR`（`%TEMP%/shiguang-item133-data-*`）+ `seed-item112.mjs` 种子**；1440×900 桌面 + 390×844 手机；浅/深主题。**console errors = 0，全部 21 项检查 PASSED**。
原始 metrics：`docs/design/ui-item133-shots/metrics.json`；截图 8 张同目录。

### 3.1 检查项汇总（全部 PASS）

| 检查 | 实测值 |
| --- | --- |
| `fontScaleBadZero` / `fontScaleSixTiers` | 8 个页面/场景（记录 / 待办 / 抽屉 / 检索 / 日历 / 设置 / 深色设置 / 手机设置）逐文本节点扫描：**badCount = 0**；实测字号集合 ⊆ `{11,12,14,16,18,20}`（页面可见文本为 12/14/16/18/20，装饰探针 11） |
| `decorative11` | `.sg-text-2xs` computed `11px/14px`；`.sg-tag__mark` computed `11px`（含 `--sg-text-tag-mark: 11px`） |
| `spaceTokens` | `--sg-space-5 = 20px` · `6 = 24px` · `8 = 32px` · `1-5 = 6px`；`--sg-detail-panel-gap = 24px` |
| `chipHeight24` | `--chip-height = 24px` |
| `detailTwoCol520` | `--sg-detail-two-col-min = 520px` · `--sg-drawer-overlay-max = 1279px` · `detailGap = 24px` |
| `dragTokens` | handle 14 / hit 24 / drop indicator 2px（实测 `rgb(94,106,210)` = `#5e6ad2`）/ threshold 6px / click guard 60ms |
| `sidebarTokens` | flyout 180 / rail 64 / fab 56 |
| `composerRadius12` | `.sg-composer-card` computed `border-radius: 12px` |
| `figcaption12` | `.markdown-body figcaption` computed `12px`（`rgb(99,102,111)`） |
| `detailFieldRows` | 待办抽屉：`propCount = 5`、label `boxW = 76`、row `minHeight = 32px`、label `12px/17px/500`、value `14px/24px`、`stackRows = 0`、`fieldRowCount = 2`、`handleCount = 2`、`DetailPanelFieldList` 存在；字段行 grid = `76px 283px` |
| `dragIndicatorLive` | 拖拽中 `[data-drop-indicator]` 实时出现：axis `y`、height `2px`、背景 `#5e6ad2`、宽 367（outline 见截图） |
| `dragReorderPersisted` | 拖拽后顺序 `notes,subtasks → subtasks,notes`；`localStorage.shiguang_field_order_v1 = {"urn:shiguang:object:todo:1":["subtasks","notes"]}` |
| `dragOrderSurvivesReload` | 刷新后重新打开抽屉顺序仍为 `subtasks,notes`，恢复默认按钮可见 |
| `dragResetDefault` | 点击「恢复默认顺序」：storage 清空（`null`）、顺序回 `notes,subtasks` |
| `dragKeyboard` | 键盘 `Space` 拿起 → `ArrowDown` 移动（live 播报「补充备注 移动中」+ indicator 出现）→ `Enter` 放下：顺序 `subtasks,notes` 并落库（`{"urn:shiguang:object:todo:1":["subtasks","notes"]}`） |
| `settingsButtonsMin28` | 桌面设置页 16 个 `.sg-settings-btn` 高度 min **28**（实测 28–29px） |
| `settingsInput14Ring` | 设置输入 computed `14px/24px`、高 34；聚焦探针（同类 `.sg-settings-input`）`box-shadow: color(srgb 0.247 0.290 0.722 / 0.5) 0px 0px 0px 2px`（2px accent 50% 环）、outline none、active=true |
| `settingsInputMobile16` | 390×844 设置输入 computed `16px/24px`、高 40 |
| `searchInput14` | 检索页 `[data-search-input] input` computed `font-size: 14px` |
| `darkCtaHoverAA` | 深色 CTA hover token `#4c57c4`；实测 hover 后背景 `rgb(76,87,196)` + 白字，对比度 **6.06:1 ≥ 4.5**（基态 `#5e6ad2` 白字 4.70 不变） |

### 3.2 截图存档（`docs/design/ui-item133-shots/`）

- `pc-1440-light-capture.png` — 记录页（composer 圆角 12 + 字阶扫描）
- `pc-1440-light-todo.png` — 待办表格（无 `[object Object]` / 6 档扫描）
- `pc-1440-light-detail-drawer.png` — 待办抽屉（label 76 / 行 32 / 手柄 / FieldList）
- `pc-1440-light-detail-drag-indicator.png` — 字段拖拽中实时 2px 落位指示线
- `pc-1440-light-search.png` — 检索（SearchInput 14）
- `pc-1440-light-settings.png` — 设置（按钮 ≥28 / 输入 14 + 34）
- `pc-1440-dark-settings.png` — 深色设置 / CTA hover AA 校准
- `mobile-390-light-settings.png` — 手机设置（输入 16/24 + 字阶扫描）

---

## 4. 质量门

- `pnpm check`：`tsc --noEmit` 通过；全量单测（`src/**` 1050+ + `packages/**` + `server/**`）通过；`vite build` + `esbuild server.ts` 通过。
- `pnpm build`：通过（无新依赖；打包体积不新增依赖）。
- 新增单测：`fieldDisplay.test.ts`（9 tests / 17 kind）、`fieldOrder.test.ts`（6）、`viewConfig.test.ts`（6）、`viewConfigMigration.test.ts`（6）、`uiV3Tokens.test.ts`（5）、`uiItem133.test.ts`（6）。
- CDP 实测：见 §3（21 项检查全 PASS，console errors 0）。

---

## 5. 遗留 / 阶段边界 / 需拍板点

1. **阶段 4 收口（未做，按计划）**：
   - `DetailPanelFieldList` 已接入 `ObjectWorkspace` 抽屉属性分组（`specUrn` 持久化 + 拖拽 + 恢复默认 + 键盘），但字段行在列表内恒单列；≥520 两列并排（仍 label 左置）目前仅覆盖待办 hero「截止 + 提醒」的 `.sg-detail-prop-grid`。阶段 4 把 FieldList 分组成对并接上 `data-detail-panel-two-col`，同时把「恢复默认顺序」按钮移到 `DetailPanelSection` 分组右缘（当前在列表末尾右对齐）。
   - `TaskDetailView` / `IdeaDetailView` / `MediaDetail` 仍是自写分区，阶段 4 接入 `DetailPanelBody/Section/FieldList`。
   - `<1280` 抽屉覆盖层行为（`--sg-drawer-overlay-max: 1279` token 已落库）与表头最小宽/列降级留阶段 4（P1-5）。
2. **阶段 7（未做，按计划）**：手机设置页按钮实际高度仍为 38px（`[data-settings-root] section button { min-height: 38px }`，P1-3 范围）；本任务只完成桌面 min-h 28，并已登记 `--sg-settings-btn-min-h-mobile: 40px` token。手机设置分组标题 12px 亦留阶段 7。
3. **Phase 3**：`QuickAddShell` 仍存在（阶段 3 删除）；本任务仅补上 `focus-within` 2px 环与 14px 输入，其删除与 9+1 接入点移除随阶段 3。
4. **Tailwind v4 主题首档 quirk（需知悉）**：删除 `@theme` 第一个 `--text-*` 声明（`--text-2xs`）会连带裁剪 `.text-meta` 工具类与 `--text-meta` 变量，导致 `--sg-detail-meta-size` 等引用失效（抽屉 label 退化为 14px）。现以 `--text-tag: 11px/14`（等价 `--fs-11`，非新增字号档）保留首档并锁定测试；如后续 Tailwind 升级修复，可再移除该别名（届时 `UNIFIED_SIZE_TOKENS.typography.tag` 与 `.sg-text-2xs` 仍指向 11）。
5. **需拍板点**：
   - `DetailPanelFieldList` 恢复默认按钮的最终位置（阶段 4 移到 Section 右缘，或保留列表底部）；
   - 手机设置按钮 38 → 40 是否提前到阶段 1（当前按 architecture-v3 §5 留给阶段 7）。
