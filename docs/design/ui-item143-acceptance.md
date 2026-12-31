# Item 143 验收报告 — shiguang v3.0 阶段 6B（设置页桌面收口 + 样式/token 收口 + P1-1/P2-2/P2-4/陈旧清理）

**基线**：本地 `main` `e41fd69`（v3.0 阶段 1–5 已合入）
**范围**：只改 `src/features/SettingsView.tsx`、`src/features/settings/*`、`src/components/dataview/DataViewTabs.tsx` / `DataViewToolbar.tsx` / `DataViewFieldConfig.tsx`、`src/components/shared/popoverPosition.ts` + `Popover.tsx`（`minLeft` 透传）、`src/index.css`（设置段 + 清理）、`src/features/views/AppFlowyViewControls.tsx`（P1-1 清零）、`docs/`、相关测试/脚本。**未改** `App.tsx` 记录/侧栏/总览、日历、DetailPanel、移动端专属 `@media (max-width:767px)` 段。
**质量门**：`pnpm check`（tsc + 全量单测 + vite build）+ `pnpm build` + `scripts/verify-item143-cdp.mjs`（独立端口 + 隔离 `SHIGUANG_DATA_DIR`）全绿。

---

## 1. 交付物清单

### 1.1 设置页桌面收口（P2-2 / §10 / §22 / §21.3）

| 文件 | 改动 |
| --- | --- |
| `src/index.css`（设置段） | ① 桌面节奏：`--sg-settings-group-gap` / `--sg-settings-card-gap` = `--sg-space-3`（12，原 8）；`[data-settings-root] { gap: var(--sg-space-5) }`（区块间距 20，原 12）；卡片内边距保持 `--sg-card-pad` 12；手机断点的既有紧凑值（6 / 16）保持不动。② **桌面断点 `@media (min-width:768px)` 归一面板控件**：`[data-settings-root] button` 统一 `height/min-height: var(--control-height-sm)`（28）+ 上下 padding 0；`button.bg-accent-solid` 实心主操作 `34` / `14·24` 字号 / 左右 12；文本类 `input/select` 统一 `14/24 · min-h 34 · radius 8`，`textarea` 14/24；`focus` 统一 `border hairline-strong + --sg-shadow-focus`（2px accent 50% 环）。③ `.sg-settings-btn` / `.sg-settings-input` 既有 token 与手机 16/24 例外保留。 |
| `src/features/SettingsView.tsx` | 分组标题行 `pb-1.5 → pb-2`（8px）；回收站计数徽标改 `inline-flex h-4 min-w-4`（去掉 `py-px` 把按钮撑成 29px 的问题）；确认重置 / 取消补 `rounded-md text-label font-medium`。 |
| `src/features/settings/AiDebugLogPanel.tsx` / `PreferenceLearningPanel.tsx` | 卡片 `p-5 space-y-4`（20/16 漂移）→ `sg-settings-card`（padding 12 / gap 12，对齐 §10.5 / §22.13）。 |

### 1.2 P1-1 深色 CTA 对比度全站清零

| 文件 | 改动 |
| --- | --- |
| `src/features/views/AppFlowyViewControls.tsx` | 剩余 2 处 `bg-accent-solid text-white dark:text-slate-950` → `text-white`（on-primary `#ffffff`；该文件为阶段 8 待删旧组件，仍按要求清零）。 |
| `src/utils/uiItem123.test.ts` | `dark:text-slate-950` 断言从 `src/App.tsx` 扩为 **`src/**` 递归全仓扫描（测试文件除外）**，残留即失败。 |
| `src/utils/uiItem143.test.ts` | 新增同等全仓扫描 + `AppFlowyViewControls` 源码 + 运行时深色主操作白字断言。 |

### 1.3 P2-4 视图标签 / 弹层溢出

| 文件 | 改动 |
| --- | --- |
| `src/components/shared/popoverPosition.ts` | 新增 `PopoverLeftClampInput` + `clampPopoverLeft(input)` 纯函数；`PopoverPositionInput` 新增 `minLeft?: number`（左边界下限，与 `viewportPadding` 取大）；`computePopoverPosition` 左缘改走 `clampPopoverLeft`。 |
| `src/components/shared/Popover.tsx` | 新增 `minLeft` prop 并透传到两次 `computePopoverPosition`（含依赖数组）。 |
| `src/components/shared/popoverPosition.test.ts` | 新增「Item 143 · 左边界约束 `minLeft`」用例：内容区左缘 72 钳制、`align=end` 越过左缘回退、窄视口优先保左界、`viewportPadding` 优先、右缘钳制。 |
| `src/components/dataview/DataViewTabs.tsx` | ① 标签滚动容器 `data-dataview-tabs-scroll` 外包 `relative` 层，滚动时输出 `data-dataview-tabs-fade="left|right"` 左右渐隐（`from-[var(--sg-canvas)]`）；② 激活标签切换 / 视图数量变化时自动滚入可视区；③ 标签 `minWidth: 64`（保留 `maxWidth: 160`，不裁单字）；④ 新增视图 / 全部视图 / 标签菜单统一走 `panelStyle()`（`clampPopoverLeft` 把左缘 clamp 到内容区，不压侧栏轨）+ 面板 `max-h-[80vh] overflow-y-auto`（去掉类型列表 280 固定上限）。 |
| `src/components/dataview/DataViewToolbar.tsx` | 工具栏弹层 `panelStyle(300)` 左缘 clamp 到内容区；面板 `max-h-[80vh] overflow-y-auto`（原 `overflow-hidden` 无高度上限）。 |
| `src/components/dataview/DataViewFieldConfig.tsx` | 根 `flex max-h-[80vh] w-[300px] flex-col`；字段列表 `data-dataview-field-list` `min-h-0 flex-1 overflow-y-auto`（移除 `max-h-[60vh]`），高度随视口自适应内滚。 |

### 1.4 P2-3 陈旧清理（不物理删旧组件）

| 文件 | 改动 |
| --- | --- |
| `src/index.css` | ① 删除死样式 `.sg-kbd`（tsx 0 引用）与仅其使用的 `--sg-leading-kbd`；② 删除旧版暖金 `sg-wake-ripple` / `sg-water-ring` / `sg-wake-sweep` / `sg-ripple-exit`（keyframes + 样式 + 各 `display:none`/reduced-motion 列表引用，tsx 0 引用）；③ 陈旧注释校准：表头 38/左右 13/行高 46 与 Markdown `13/1.7`、`h2 15 → h4 13`、图注 11 → 现行 34/12/36、14/24、16→16→14、12/1.5；顶部尺寸注释间距补 `20/24/32 + 半档 6`、版本注 v3.0 §7/§30。 |
| `docs/design/design.md` | §2.1 / §22.3 `.sg-kbd` 行改内联 `<kbd>` 并登记删除；§22.12 tabs 溢出补渐隐 +「更多」+ 最小宽 64；§22.13 menu-panel 补 `minLeft` 左界；§30.6 视图标签最小宽 64 + 弹层 80vh 内滚；§30.7 设置按钮 / 桌面节奏 / 桌面输入三行；§31.4 + §32 追加 Item 143 落库进度。 |
| `src/utils/uiItem119.test.ts` / `uiItem89v2.test.ts` | 校准：`.sg-kbd` 断言改为「死样式已删除 + ShortcutHelp 内联 `<kbd>` 12 mono」；设置节奏 token `space-2 → space-3`（不变量保留：仍走共享 token）。 |

### 1.5 测试与脚本

| 文件 | 内容 |
| --- | --- |
| `src/utils/uiItem143.test.ts` | 新增 5 组静态回归（P1-1 全仓扫描 / 设置页桌面 / P2-4 / P2-3 / 文档与产物）。 |
| `scripts/verify-item143-cdp.mjs` | 自包含 CDP 实测（自启隔离端口 + 临时 `SHIGUANG_DATA_DIR` + `seed-item112.mjs`；不碰 3000 / `~/.shiguang/data`），17 项检查 + 7 张截图 + `metrics.json`。 |

---

## 2. 实测证据（`scripts/verify-item143-cdp.mjs`）

运行方式：`pnpm build` → `node scripts/verify-item143-cdp.mjs --out docs/design/ui-item143-shots`
本次实测：**隔离端口 `127.0.0.1:3860` + 临时数据目录 + seed-item112**；1440×900（浅/深）、1024×640、1024×360；**console errors = 0，17/17 检查 PASS**。原始 metrics：`docs/design/ui-item143-shots/metrics.json`。

### 2.1 检查项汇总（17/17 PASS）

| 检查 | 实测值 |
| --- | --- |
| `settingsButtonsAllInSet` | 设置页默认 + 展开「高级」全部 5 个子分组：**50 个按钮**实测高度集合 **{28, 34}**（越档按钮 0；小按钮 28 / 实心主操作 34） |
| `settingsPrimary34` | 主操作「导出 JSON」computed **34px / 14px**（§21.3 主 14/500·34） |
| `settingsInput14Ring` | `.sg-settings-input` computed **14px/24px、高 34、min-height 34**；同类探针聚焦 `box-shadow = color(srgb 0.247 0.290 0.722 / 0.5) 0 0 0 2px`（2px accent 50% 环）、`active=true` |
| `settingsInputsNormalized14` | 展开高级后全部文本类 input/select/textarea computed **14px**（0 处 12px 输入） |
| `settingsSpacing` | root `gap 20px` · `.sg-settings-group` `gap 12px` · `.sg-settings-card` `gap 12px` / `padding 12px`；token `--sg-settings-group-gap/card-gap = 12px`、`--sg-settings-btn-min-h = 28px` |
| `darkSlateZero` | `src/**`（测试文件除外）`dark:text-slate-950` 扫描 **0** 处 |
| `darkPrimaryWhite` | 深色设置主操作 `color = rgb(255,255,255)` / `background = rgb(94,106,210)` / 高 34 / 14px（`#5e6ad2` + 白字 4.70 AA） |
| `deadStylesRemoved` | `.sg-kbd` / `--sg-leading-kbd` / `sg-wake-ripple` / `sg-water-ring` / `sg-wake-sweep` / `sg-ripple-exit` 源码 0；旧 Markdown 注释 0；新间距注释在位 |
| `viewTabsScrollable` | 1024×640 建 7 个自定义视图（合计 13 个标签）：`scrollWidth 1434 > clientWidth 778`、`overflow-x: auto`、`scrollLeft 642`（激活标签已滚入） |
| `viewTabsNoSingleCharClip` | 13 个标签 `min width = 64px`；可见标签最小文字长度 2；`clippedNames = []`（无单字/窄条裁切） |
| `viewTabsFadeVisible` | 左右渐隐元素同时出现：`[data-dataview-tabs-fade="right"]` = true（`left` 亦 true，因激活标签滚到末尾） |
| `viewTabsMoreMenuReachable` | 「更多」菜单 `13 items === 13 tabs`，点击末项「验收视图7」后 `aria-selected` 切到该标签（`activeAfter = 验收视图7`） |
| `createPanelClamped` | 新增视图面板 rect `left 692 / right 992`；`sidebarRight 64`（`left ≥ sidebarRight`，右缘 ≤ 1024−8） |
| `createPanelHeight80vh` | 面板高 470 ≤ 640×80% = 512；`max-h-[80vh] overflow-y-auto` |
| `fieldPanelClamped` | 字段面板 rect `left 692 / right 992` ≥ sidebarRight 64 |
| `fieldConfig80vh` | 1024×640 字段配置根高 392 / max-h 512 ≤ 80vh，列表 9 行 `overflow-y: auto` |
| `fieldConfigShortScrollable` | 1024×360：面板高 **288 = 80vh**；字段配置根高 288 / max-h 288px；列表 `clientHeight 196 < scrollHeight 300` 且 `overflow-y: auto`（矮视口内滚成立） |

### 2.2 截图存档（`docs/design/ui-item143-shots/`）

- `pc-1440-light-settings.png` — 设置页桌面（按钮 28/34 · 主操作 34/14 · 节奏 20/12/12 · 留白）
- `pc-1440-light-settings-advanced.png` — 展开「高级」（面板按钮统一 28 / 实心主操作 34 · 输入 14/34 + 聚焦环）
- `pc-1440-dark-settings.png` — 深色设置（主操作白字 34/14）
- `pc-1024x640-view-tabs.png` — 1024×640 多视图标签（13 标签横滚 + 左右渐隐 + 最小宽 64，无侧栏遮挡）
- `pc-1024x640-create-panel.png` — 新增视图面板（左缘 clamp 内容区 · 80vh 内滚）
- `pc-1024x640-field-config.png` — 字段配置面板（左缘 clamp · max-h 80vh）
- `pc-1024x360-field-config-scroll.png` — 1024×360 字段配置（≤80vh + 列表内滚）

---

## 3. 质量门

- `pnpm typecheck`：通过。
- `pnpm test`：全量单测通过（含新增 `uiItem143.test.ts`、校准 `uiItem123` 全仓扫描 / `uiItem119` / `uiItem89v2`、新增 `popoverPosition.test.ts` 左边界用例）。
- `pnpm build` / `pnpm check`：通过（无新依赖）。
- `node scripts/verify-item143-cdp.mjs`：17/17 PASS，console errors 0（见 §2）。

---

## 4. R31 关闭结论（本阶段 6B 范围）

| 条目 | 结论 | 证据 |
| --- | --- | --- |
| **P1-1** 深色 AppFlowy 激活/创建按钮 `dark:text-slate-950` | **关闭（全站清零）** | 全仓扫描 0 处；`uiItem123` 全仓断言 + `uiItem143` 断言；深色设置主操作白字实测 |
| **P2-2** 设置页桌面小按钮 25–27 < 28 | **关闭（并扩到全部设置按钮/输入）** | 50 按钮 ∈ {28,34}；主操作 34/14；输入 14/34 + 2px 环；节奏 20/12/12（§2.1） |
| **P2-4**（本阶段范围：标签溢出 + popover 压导航轨 + 字段面板 80vh） | **关闭（桌面）** | 13 标签横滚 + 渐隐 +「更多」；create/field 面板 left 692 ≥ sidebarRight 64；1024×360 字段列表内滚（§2.1） |
| **P2-3**（本阶段范围：陈旧注释 + 死样式 `.sg-kbd` / 旧涟漪光扫） | **关闭（所列项）** | CSS 源码检查 + `uiItem143` 静态断言 + 文档 §2.1/§22/§30/§31.4/§32 校准 |

> 未在本任务范围：R31 其余 P0（记录页/侧栏/对象总览/移动设置等由阶段 6A / 阶段 7 承接）；Time-line 14/500 已在阶段 2 落库，本次未改。

---

## 5. 遗留清单（阶段 7 / 阶段 8 / 后续）

### 5.1 留给阶段 7（移动端专属 `@media (max-width:767px)`，本次未改）
1. 移动设置：`label:has(>input[type='checkbox'])` 的 `row-reverse + width:100%`（P0-3 根因）、分组标题 12px（声明 4499 段）、设置按钮 `min-height: 38px`（P1-3，本任务桌面规则限定 `min-width:768px` 不覆盖）、Sheet 顶栏 36 热区（P1-3）、FAB 叠压 / chips 渐隐（P1-6 / P2-7）。
2. 移动端通用输入 16px 例外全量核对（本任务桌面规则不触碰移动断点；`.sg-settings-input` 手机 16/24 已在阶段 1 落库）。

### 5.2 留给阶段 8 统一处理的旧组件 / 死代码（本任务**未物理删除**）
- 旧视图组件：`src/features/views/AppFlowyViewContent.tsx`、`AppFlowyViewControls.tsx`、`appFlowyViewModel.ts`、`useAppFlowyViews.ts`、`index.ts`、`appFlowyViewModel.test.ts`。
- 旧表格/看板/卡片：`src/components/shared/ObjectTable.tsx`、`Board.tsx`、`boardUtils.ts`、`CardView.tsx`、`TableConfigControl.tsx`、`src/components/todo/TodoBoardConfigControl.tsx`（先 grep 引用后删；当前保留可回退）。
- 旧内联创建：`src/components/shared/QuickAddShell.tsx`、`ObjectQuickAdd.tsx`、`src/components/todo/TodoQuickAdd.tsx`（架构阶段 3/8 下线）。
- 旧字阶 / 注释残留（**范围外文件未改**）：`src/design/uiKit.ts:131/133`（`13/22` 注释）、`src/components/MarkdownRenderer.tsx:281`（`18 → 16 → 15 → 14 → 13` 注释）、`src/components/shared/ObjectCheckbox.tsx:15`（`12–13px` 注释）、`src/components/SchemaFieldEditor.tsx:307`（`13/1.7` 注释）；`docs/design/typography-inventory.md` / `typography.md`（历史文档仍提 `.sg-kbd` 11px，已被设计 v3.1 取代）。
- 高级面板卡片内边距：`src/features/ocr/OcrPanel.tsx`、`src/features/custom/CustomObjectPanel.tsx`、`IntentRulePanel.tsx`、`CustomSpecForm.tsx` 仍用 `p-5` / `sg-card-pad space-y-3`（范围外文件；按钮/输入已由设置页桌面 CSS 归一为 28/34 与 14/34）。
- 旧 `appflowy_views_v1` 兼容读路径与 `grid` 别名按 v3.0 §24.4 约定保留。

### 5.3 其他
1. `scripts/verify-item133-cdp.mjs` 的 `dragKeyboard` 在本基线（e41fd69）即偶发 FAIL（与本次改动无关，阶段 4 遗留脚本时序问题），未修；不影响 `pnpm check`。
2. `index.css` 仍保留 `CaptureComposer` 现行使用的 `--sg-orb-*` / `--sg-drop-*` 旧色相数值（不在 P2-3 死样式范围），阶段 8 视觉总清时可评估是否迁到 v3 语义色。
3. 未 push；本地 commit。
