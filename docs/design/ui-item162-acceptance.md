# Item 162 验收报告 — shiguang v3 阶段 7（移动端收口 · R31 P0-3 / P1-3 / P1-6 / P2-7 手机）

**基线**：本地 `main` `02ac66a`（item 161）
**写域**：`src/index.css`（仅移动 `@media (max-width:767px)` 段及相关移动类；桌面 6 档 / 行高唯一映射未动）、`src/components/MobileTabBar.tsx`、`src/components/shared/MobileSheet.tsx`、`src/features/settings/{FeedbackPanel,DailySweepPanel}.tsx`、`src/features/CaptureComposer.tsx`（chips 渐隐状态）、`src/components/SchemaFieldEditor.tsx`（长文本空值 placeholder）、`src/App.tsx`（仅非 capture 底部 padding）、新增 `src/utils/uiItem162.test.ts`、新增 `scripts/verify-item162-cdp.mjs`、口径校准 `uiMobile` / `uiItem76` / `uiItem80` / `uiV3Tokens`、`docs/design/design.md` §28.2/§28.4/§28.5/§28.7/§28.8 + §31.4 + §32、本报告 + `docs/design/ui-item162-shots/`。
**未改**：DataView 逻辑 / 纯函数 / schema / 桌面组件 / 冻结 `scripts/verify-v3-*`；未 push。
**质量门**：`pnpm check`（tsc + 全量单测 + vite build）**全绿**；`pnpm build` 通过；`scripts/verify-item162-cdp.mjs` **316/316 PASS**；桌面 `scripts/verify-v3-typography-cdp.mjs` **53/53 PASS**（未改其口径）。

---

## 1. 改动清单

### 1.1 `src/index.css`（全部限定在 `<768px` 或移动专属元素）

| 问题（R31） | 改前 | 改后（规范值） |
| --- | --- | --- |
| P0-3 开关 label 撑满整行 → 「每日结算」被挤成 16×96 竖排、开关溢出卡片、动效/提示音错序 | `[data-settings-root] label:has(> input[type='checkbox']) { display:flex; flex-direction: row-reverse; justify-content: space-between; width:100%; gap:10px; min-height:44px }` | 按 §28.3 改为 `inline-flex / flex-direction: row / gap: var(--sg-space-2) / width: auto / margin-left: auto / min-height: 44px`（只包开关，不撑满行、不反转）；新增整行开关 `label.sg-settings-switch-row:has(> input[type='checkbox']) { display:flex; width:100%; margin-left:0; gap: var(--sg-space-3); min-height:44px }`（FeedbackPanel 两行） |
| P1-3 设置按钮 38 | `button { min-height: 38px }` + 主操作 40；另有 R16 段 `44px` 重复声明 | `button { min-height: var(--sg-settings-btn-min-h-mobile) }`（=40）+ `button.bg-accent-solid { min-height: 44px }`；删除 R16 段重复的 44px 声明（单一来源） |
| P1-3 / §28.2 设置输入 <44 | `.sg-settings-input` 手机 40；`[data-settings-root]` select/input 40 | `.sg-settings-input { min-height: 44px }`（16/24 例外保留）；设置页 `.sg-settings-field / select / input(text,url,number) { min-height: 44px }` |
| P1-6 FAB 居中压 Tab | `left: 50%; margin-left: -28px; bottom: calc(tabbar - 28px)` | `left: auto; right: 16px; margin-left: 0; bottom: calc(var(--sg-mobile-tabbar-h, 2.5625rem) + 16px)`，尺寸走 `var(--sg-mobile-fab-size)`（56）；新增 `html[data-overlay-open='true'] .sg-mobile-composer-fab { display:none !important }` |
| 详情 Sheet 高度 | `.sg-mobile-sheet.sg-detail-sheet { height/max-height: min(88dvh,100%) }` | `min(92dvh, 100%)`（§28.4 · 任务口径「Sheet 最高 92vh 内滚」） |
| P2-7 手机 chips 无渐隐 | 无遮罩 | 文件尾「Item 162」移动块：`[data-chips-fade-right='true']` → `mask-image: linear-gradient(to right, #000 calc(100% - 24px), transparent 100%)`；`[data-chips-fade-left='true']` 左缘 24px；两者同时 true 时两端渐隐 |
| P1-3 视图标签热区 38（inline `minHeight: 32` 压住全局 40 兜底） | — | 移动块 `[data-dataview-tab] { min-height: 40px !important }` |
| P2-7 空描述淡 placeholder | 无占位色 | 移动块 `[data-object-detail-drawer|sheet] .sg-detail-prop textarea::placeholder { color: var(--sg-ink-muted) }` |
| §28.4 Tab Bar 选中态 | `active: text-accent font-semibold`（强调色 + 600，图标空心） | 非断点规则 `[data-mobile-tabbar] button > span:last-child` 保留 12/17 + 新增 `[data-mobile-tabbar] button[aria-selected='true'] .sg-tab-icon { fill: currentColor }`（选中 ink + 图标实心，强调色不用于 Tab） |
| P0-3 兜底 | — | 移动块 `[data-settings-root] .sg-settings-card > * { min-width: 0 }` |

> 桌面（≥768）零改动：新增/修改的重叠规则全部位于 `@media (max-width: 767px)` 或移动专属类；`verify-v3-typography-cdp.mjs`（桌面 + 移动表面扫描）保持 53/53。

### 1.2 组件

| 文件 | 改动 |
| --- | --- |
| `src/components/shared/MobileSheet.tsx` | open 时写 `html[data-overlay-open='true']`（模块级计数器保留多 Sheet 场景，全部关闭即 `delete`，关闭/卸载成对）→ FAB 隐藏 / 恢复（P1-6） |
| `src/features/settings/FeedbackPanel.tsx` | 两行 `sg-settings-row`；每行 `<label class="sg-settings-switch-row">`：`文案 14/500 flex-1 min-w-0 truncate` → `状态 12/400 ink-muted shrink-0` → `Switch 44×26 shrink-0`（读序「动效 开 [开关]」「提示音 关 [开关]」）；桌面同 DOM 顺序（更一致，无回归） |
| `src/features/settings/DailySweepPanel.tsx` | `h3` 加 `min-w-0 shrink-0 truncate`（单行 64×24）；开关 label `shrink-0`，内含「状态字（12/400 ink-muted）→ 开关」 |
| `src/components/MobileTabBar.tsx` | 文案 12/400（去 `font-medium` / `font-semibold`）；选中 `text-ink`（去 `text-accent`），图标实心态由 CSS `fill` 接管 |
| `src/features/CaptureComposer.tsx` | chips 容器挂 `data-chips-fade-left/right`：scroll / ResizeObserver / window resize 计算 `scrollLeft` 与 `scrollWidth − clientWidth` 溢出状态（不溢出则无遮罩；滑到末尾右缘渐隐自动关闭） |
| `src/components/SchemaFieldEditor.tsx` | 长文本 / markdown 文本域 `placeholder="—"`（空值淡 placeholder，高度 token 108 不变） |
| `src/App.tsx` | 非 capture 主列 `max-md:pb-8` → `max-md:pb-[4.5rem]`（72 = FAB 56 + 16，§28.4「滚动区底部 padding = FAB 高 + 16」） |

### 1.3 规范细化（`docs/design/design.md`）

- §28.2：表单输入行补「详情 Sheet / 抽屉字段行 inline 控件视觉 34 落在 40 行内（行即命中区），设置页 / Sheet 表单输入 44」；新增「日历格内类型图标行」例外（整格日期按钮 ≥44 承接主点击，图标行仅类型筛选，不另扩 40 以免相邻格误触 —— 沿用 Item 113 并登记）。
- §28.4：FAB 尺寸走 `--sg-mobile-fab-size`；overlay-open 以计数器保留多 Sheet（全部关闭即恢复）；Tab Bar 选中 = `ink` + `fill: currentColor` 实心态（Item 162 已移除 active `text-accent / font-semibold`）；详情 Sheet 明确 **最高 92dvh** + 空值淡 placeholder「—」；一屏不滚动行补「滚动区底部 padding = 72（`max-md:pb-[4.5rem]`）」。
- §28.5：记录页 chips 渐隐改为可测钩子描述（`data-chips-fade-left/right` 驱动 24px `mask-image`，滑到末尾自动关闭）。
- 新增 §28.8「实现落点与验收（Item 162 · 阶段 7 收口）」：CSS / 组件 / 单测 / CDP / 桌面不回归五列。
- §31.4 追加「整改状态（Item 162 · 阶段 7 移动端收口）」；§32 追加 Item 162 落库进度。
- 未改动桌面已锁定口径（6 档字阶、行高唯一映射、右侧栏 76/32/520、表格 34/36/12/6 等）。

### 1.4 测试与脚本

| 文件 | 内容 |
| --- | --- |
| `src/utils/uiItem162.test.ts`（新增） | 7 组静态回归：P0-3 开关规则/读序、P1-3 设置按钮 40·44 / 输入 44 / 16/24、热区（视图标签 40 / chips 伪元素外扩 / Tab）、P1-6 FAB 右下 + overlay-open 隐藏/恢复 + padding 72 + Tab 12/400 & ink、P2-7 chips 渐隐属性 + 长文本 placeholder 108、详情 Sheet 92dvh/44/命中 40/label 68·行 40·输入 16、规范与脚本存在性 |
| `src/utils/uiItem80.test.ts`（口径校准） | 原「居中凸起压 Tab」断言 → 按 §28.4 新规范替换：`left:auto / right:16 / bottom: tabbar+16`、`--sg-mobile-fab-size`、overlay-open 隐藏、`max-md:pb-[4.5rem]`（不放宽：新增 overlay-open 断言） |
| `src/utils/uiItem76.test.ts`（口径校准） | 76-7/8 设置按钮 44 / label 命中断言 → §28.2/§28.3 新值（按钮 40 token、label `width auto / margin-left auto / 44` + 断言无 `row-reverse`） |
| `src/utils/uiMobile.test.ts` | 无需改（开关 44×26、label 44、78dvh 基座 Sheet 等仍成立） |
| `src/utils/uiV3Tokens.test.ts` | `.sg-settings-input` 手机 `min-height` 40 → 44（§28.2 提高下限，非放宽） |
| `scripts/verify-item162-cdp.mjs`（新增，冻结由独立验收方另行执行） | 3 视口 × 浅/深色 316 项断言 + 36 张截图 + `metrics.json` |

---

## 2. 实测证据（`node scripts/verify-item162-cdp.mjs --out docs/design/ui-item162-shots`）

运行条件：`TEMP=E:\ora-temp`；独立端口 + 隔离 `SHIGUANG_DATA_DIR`（临时目录）；种子 `scripts/acceptance/seed.mjs`（33 对象）；headless Chrome + 原生 CDP；触摸视口（`Emulation.setDeviceMetricsOverride mobile:true`）。
结果：**total=316 pass=316 fail=0**（控制台无异常中断）；metrics → `docs/design/ui-item162-shots/metrics.json`；36 张截图（`m-{390x844,375x812,412x915}-{light,dark}-{objects,settings,todo-cards,detail-sheet,calendar,capture}.png`）。

### 2.1 关键实测（390×844 · 浅色；375 / 412 与深色同值区间，逐项断言同样全绿）

| 表面 | 断言 | 实测值 |
| --- | --- | --- |
| 设置（P0-3） | 无横向溢出 | `doc 390/390`、`settings-root 366/366`（375→351/351，412→388/388） |
| 设置 | 分组标题 | 外观 / 数据 / 自动化 = **16px / 24px / 600** |
| 设置 | 「每日结算」单行 | **w 64 · h 24 · 1 行**（改前 16×96） |
| 设置 | 开关 44×26 · label 命中 44 · 落卡片内 | 7 个卡片内开关 `right 367 ≤ cardRight 378 − pad 10`；`inCard=true` 全部 |
| 设置 | 读序 | `["动效 开 [switch]", "提示音 关 [switch]"]`（改前「开 动效 [switch]」） |
| 设置 | 全部可点元素命中 ≥40×40 | `badClicks = []` |
| 设置 | 按钮高（P1-3） | `{40, 44}`（改前 38；主操作 `bg-accent-solid` 44） |
| 设置 | 输入控件 16/24 且 ≥44 | 63 个控件 `badControls = []`（select 仅校字号 16，Chromium 对 select 报 `line-height: normal`） |
| 设置 | 卡片内越界元素 | `overflows = []` |
| 设置 | 键盘焦点（§29.2） | Tab 聚焦「导出 JSON」→ `outline: solid 2px accent/50` 可见 |
| 总览 | 标题 / 类型行 / 无横溢 | `20/28/600`；16 行 `minHit 40×364`；`doc 390/390` |
| Tab Bar（P1-6） | 4 项 · 命中 · 文案 | `98×41` ×4（≥44 宽、≥40 高）；文案 **12/400** |
| FAB（P1-6） | 几何 + 零重叠 | `x318 y731 56×56 right374 bottom787`；`tabbarTop 802` → `bottom = 802 − 16 + 1 = 787`；与 4 个 Tab **交集 0**（改前 `x167..223` 压 search / calendar） |
| 待办卡片（§4.5） | 降级 / 行高 / 标题 | 卡片可见、桌面表格隐藏；行高 85（button 命中 84）；标题 **14/24/500** |
| 待办卡片 | 视图标签热区 | `表格 64×40`（改前 38，inline minHeight 32 被 40 覆写） |
| 待办卡片 | 工具条按钮 | 筛选 / 排序 / 字段 60×40、紧凑 / 标准 40×40；`clipped = []` |
| 详情 Sheet（§28.4） | overlay-open + FAB | `overlayOpen="true"`、`fabVisible=false`；关闭后 `overlayOpen=null` 且 FAB 恢复（`318,731`） |
| 详情 Sheet | 高度 / 内滚 | `panel 390×776`（92dvh = 776.5）、`bottom 803 ≤ tabbarTop 802+1`、`overflow-y: auto` |
| 详情 Sheet | 顶栏 / 关闭 / 三操作 | 顶栏 44；关闭 rect 60×36 + `::after -2px` → 命中 **64×40**；三操作 rect 40×36 → 命中 **44×40** |
| 详情 Sheet | 字段行 | 5 个 `.sg-detail-prop`：`labelW 68`、`min-height 40px`、label **12/17/500** |
| 详情 Sheet | 输入 | `SELECT 16px`、`INPUT 16/24`、`TEXTAREA 16/24` |
| 详情 Sheet | 长文本空值（P2-7） | `placeholder「—」`、placeholder 色 `rgb(99,102,111)`（ink-muted）、高 **108** |
| 日历（§28.5） | 42 格 / 7 列 / 命中 | 42 格、7 个列 x、整格命中 `52×44`；日期数字 **12/17/600** |
| 日历 | 一屏 + 弹 Sheet | `main 802/802`、`doc 390/390`；点日期弹当日 Sheet：`overlayOpen=true`、FAB 隐藏、Sheet 停在 Tab 上沿、关闭键 48×40 |
| 记录页（§28.4/§28.5） | 一屏 + composer 落底 | `main 802/802`；composer `y630 bottom802`（= tabbarTop 802）；`composerOverlapsTab=false` |
| 记录页 | 块行高 | 6 行全 **40** |
| 记录页 | 输入 16/24 | `16px/24px` |
| 记录页 | chips（P2-7 手机） | `overflow-x auto`、`scrollW 828 > clientW 366`、`mask-image: linear-gradient(90deg, #000 calc(100%-24px), transparent 100%)`、`data-chips-fade-right=true`；滑到末尾后 `fadeRight=null`（右缘渐隐关闭）；chip 视觉 32 + 伪元素 ±6 → **命中 44** |
| 字体基线（§21.1.1 / §21.5） | 扫描 6 组×（记录页 / 设置 / 待办 / 日历 / 详情 Sheet） | `badSize / badLineHeight / badWeight / badSpacing = 0`；tag 11/14 `tagBad = 0`；`verify-v3-typography` 53/53（含移动表面） |

### 2.2 桌面不回归

- `node scripts/verify-v3-typography-cdp.mjs`：**53/53 PASS**（未改其口径；桌面 + 移动表面字体扫描全部达标）。
- `pnpm check`：**1908 tests / 1889 pass / 0 fail / 19 skipped（AI 端点不可达自动 skip）**；`tsc --noEmit` 通过；`vite build` + `esbuild server.js` 通过。
- 桌面设置页按钮 28 / 主操作 34、输入 14/34、`--sg-settings-btn-min-h: 28px` 未动（`uiItem133` / `uiItem143` / `uiV3Tokens` 现行断言全绿）；桌面 6 档字阶 / 行高唯一映射未动。

---

## 3. R31 关闭结论（本阶段范围）

| 条目 | 结论 | 证据 |
| --- | --- | --- |
| **P0-3** 手机设置页破损（每日结算竖排 16×96 / 开关溢出卡片 / 动效·提示音错序 / 分组 12） | **关闭** | 3 视口 × 浅深：每日结算 `64×24` 单行、开关 `right ≤ cardRight − pad`、读序「动效 开 [开关]」「提示音 关 [开关]」、分组 16/24/600、`doc/root` 同宽、卡片内越界 0、全部可点 ≥40 |
| **P1-3** 手机字阶降档 + 触控下限（设置按钮 38 / Sheet 顶栏 36） | **关闭** | 设置按钮 {40,44}、输入 44/16、视图标签 40 热区、Sheet 关闭 64×40 / 三操作 44×40、Tab Bar 12/400；断点内无 `font-size` 覆盖（`verify-v3-typography` 手机表面扫描 0 违规） |
| **P1-6** FAB 压 Tab / Sheet 下露蓝弧 | **关闭** | FAB `right 16 / bottom = tabbar + 16`（390：`318,731→374,787`）与 4 Tab 交集 0；Sheet open 写 `data-overlay-open` → FAB `display:none`，关闭恢复；滚动区底部 padding 72；键盘态隐藏保留 |
| **P2-7（手机部分）** chips 被裁无提示 / Sheet 空描述 108 全高 | **关闭** | chips 横滑 + 右缘 24px 渐隐（`mask-image` + `data-chips-fade-right`，滑到末尾自动关）；详情长文本空值淡 placeholder「—」（ink-muted）高 108 不变；详情 Sheet ≤92dvh 内滚 |
| 日历 / 记录 / 总览移动回归 | **通过** | 日历 42 格 7 列 + 整格命中 52×44 + 当日 Sheet；记录页一屏 + composer 落底 + chips 渐隐；总览无横溢、行 40、页头 20/28/600；待办卡片分组/行 checkbox 由 151/157 保持（本轮未改其逻辑） |

---

## 4. 遗留 / 说明

1. **日历格内类型图标行**（`[data-calendar-type-group]` 高 20）：沿用 Item 113 设计（整格日期按钮 ≥44 承接主点击、图标行仅类型筛选），已在 §28.2 登记为例外；未扩 40 热区以避免 52px 格宽下相邻格误触。
2. **详情 Sheet 内 inline 控件视觉高 34**（落在 40 行内，行即命中区）；已写入 §28.2 例外，未抬到 44（会破坏 §28.4「行 40」与表单密度）。
3. Chromium 对 `<select>` 的 `getComputedStyle().lineHeight` 恒报 `normal`（即使 CSS 明确 24px，内联 style 同样）；脚本对 select 仅断言字号 16，input / textarea 断言 16/24。
4. `pnpm check` 需在 `TEMP/TMP` 指向可用磁盘时运行（本机 C 盘空间紧张时默认 `os.tmpdir()` 会让 `server/repo/routes` 测试临时目录 ENOENT）；本次以 `TEMP=E:\ora-temp` 跑通。
5. 未 push；本地 commit（hash 见交付消息）。
