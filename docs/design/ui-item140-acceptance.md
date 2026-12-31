# Item 140 验收报告 — shiguang v3.0 阶段 4（右侧栏统一 + 字段拖拽 + 窄屏覆盖层与表格可读性）

**基线**：本地 `main` `fe038c9`（v3.0 阶段 1/2/3 已合入）
**范围**：R31 **P0-2 全关闭** + **P1-5 关闭** + 字段拖拽全对象；日历文件零改动（仅核对右栏共享宽度偏好）。
**质量门**：`pnpm check`（tsc + 全量单测 + vite build）+ `pnpm build` + `scripts/verify-item140-cdp.mjs`（独立端口 + 隔离 `SHIGUANG_DATA_DIR`）全绿。

---

## 1. 交付物清单

### 1.1 共享层（DetailPanel / 覆盖层）

| 文件 | 改动 |
| --- | --- |
| `src/components/shared/DetailPanel.tsx` | ① 新增 `DetailPanelFieldSection`（`DetailPanelSection` + `DetailPanelFieldList` + **分组标题右侧「恢复默认顺序」**，`[data-detail-field-reset]` 12/17/500 ghost，仅持久化顺序存在时显示；点击 = `clearFieldOrder(specUrn)` + 立即回退默认）。② `DetailPanelFieldItem.span?: 1\|2` → 行输出 `data-field-span="2"`（两列态长字段整行跨越）。③ `DetailPanelFieldList` 受控 `order` 变化（拖拽落库 / 恢复默认）时清空 `pendingOrder`，保证恢复默认即时生效。④ `DetailPanelProp` 保持恒 label 左置 76（无 stack） |
| `src/components/shared/ObjectDetailDrawer.tsx` | 遮罩 `lg:hidden` → **`xl:hidden`**：≤1279 抽屉为浮层覆盖（带 14% 遮罩、点遮罩 / Esc / 顶栏关闭）；≥1280 主区让位、无遮罩 |
| `src/index.css`（detail 段） | ① 主区让位规则 `@media (min-width: 1024px)` → **`@media (min-width: 1280px)`**（P1-5：≤1279 不压缩主区）；② `@media (min-width: 768px) and (max-width: 1279px) .sg-detail-drawer-panel { max-width: min(var(--sg-detail-drawer-w), 40vw) }`（覆盖层宽度夹持 1024→400 / 768→307）；③ `[data-detail-panel-two-col='true'] .sg-detail-field-list` 两列 grid（`repeat(2, minmax(0,1fr))` + gap 12），`[data-field-span='2'] { grid-column: 1 / -1 }`；手机断点强制单列 flex；④ `.sg-detail-field-reset`（12/17/500 ghost + hover/focus 环） |

> **规范先行 commit**：`4a69976`（design.md §23.2 / §23.5 / §23.6 / §23.6.1 / §11.1 / §31.4 + object-ui-contract §4.4 / §12）。

### 1.2 对象抽屉接入（9 类全覆盖）

| 抽屉 | 文件 | 落地 |
| --- | --- | --- |
| 待办 / 日程 / 账单 / 联系人 / 自定义书单 | `src/features/ObjectWorkspace.tsx` | `renderDrawerFieldRows` 改用 `DetailPanelFieldSection`（title 属性 · divided · `specUrn={obj.spec_urn}` · `span: isShortDrawerField(field) ? 1 : 2`）；待办 hero（状态 / 截止 / 提醒）沿用 `DetailPanelProp` label 左置；**笔记抽屉**：`isNote = NOTE && model.spec && !inDrawer` → 整页阅读态保留 Markdown 版式，抽屉（日历右栏二级详情）走同一 `DetailPanelFieldSection`（label 76 / 行 32） |
| 任务 | `src/components/task/TaskDetailView.tsx` | 新增「属性」`DetailPanelFieldSection`：状态 / 权限边界 / 发起人 / 预估时长（`DetailPanelProp` 行 + 拖拽手柄）；**保留** 执行目标 / 执行摘要 / 执行产物 / 执行日志特色分区 + sticky 主 CTA |
| 灵感 | `src/components/idea/IdeaDetailView.tsx` | 新增「属性」`DetailPanelFieldSection`：触发场景 / 下一步问题 / 提醒时间（原分散区块改为字段行）；**保留** 灵感正文 `DetailPanelSection`（大字正文）+ 成熟度控制 + 关联对象 + sticky 主 CTA |
| 媒体 | `src/components/media/MediaDetail.tsx` | 新增「属性」`DetailPanelFieldSection`：媒体类型 / 拍摄时间 / 时长 / 地点 / 回看状态（标记已回看按钮移入该行）；**保留** 画面描述 / OCR / 转写文本 / 附件（统一 `DetailPanelSection`） |

字段顺序共享（§23.6 / §24.4）：抽屉拖拽写 spec 级 `shiguang_field_order_v1[urn]`，`dataViewModel.ts` 已按 `view.fields.order > shiguang_field_order_v1 > 历史 columns > schema` 解析（视图级覆盖保留，同一语义）。

### 1.3 测试 / 脚本 / 文档

| 文件 | 内容 |
| --- | --- |
| `src/utils/uiItem140.test.ts` | 新增回归（A DetailPanel FieldSection/span/undo；B 9 类抽屉接入 + 特色分区；C <1280 覆盖层；D 两列 + 字段顺序共享；E 规范/契约/脚本/报告同步） |
| `src/utils/uiItem107/133/89v2.test.ts` | 受影响断言校准（`lg:hidden`→`xl:hidden`；抽屉属性分组 `DetailPanelSection`→`DetailPanelFieldSection`；不变量保留、不删断言） |
| `src/features/event/eventSchema.test.ts` | 既有时钟炸弹校准（Item 136 派生时间桶按墙钟分桶，实测日 2027-01-01 后断言变「已过」）；该用例内 `t.mock.timers.enable({ apis: ['Date'], now: NOW })` 冻结时钟，不动业务代码 |
| `scripts/verify-item140-cdp.mjs` | 自包含 CDP 实测（独立端口 + 临时 `SHIGUANG_DATA_DIR` + `seed-item112` + `seed-item140`；不触碰 3000 / `~/.shiguang/data`） |
| `scripts/seed-item140.mjs` | 第 9 类「笔记」种子（`reminder_at` = 今天 12:00 → 日历今天格条目 → 右栏二级详情走抽屉态） |
| `docs/design/ui-item140-shots/` | 15 张截图 + `metrics.json` |
| `docs/design/design.md` / `docs/object-ui-contract.md` | §23.2 / §23.5 / §23.6 / §23.6.1 落地记录 / §11.1 / §31.4 + §4.4 / §12 |

---

## 2. 实测证据（`scripts/verify-item140-cdp.mjs`）

运行：`pnpm build` → `node scripts/verify-item140-cdp.mjs --out docs/design/ui-item140-shots`
本次：**自启隔离端口 `127.0.0.1:3666` + 临时 `SHIGUANG_DATA_DIR`（`%TEMP%/shiguang-item140-data-*`）+ seed-item112（9 对象）+ seed-item140（笔记）**；1440×900 / 1280×720 / 1024×640 / 390×844。**console errors = 0；全部 14 项检查 PASSED**。
原始 metrics：`docs/design/ui-item140-shots/metrics.json`；截图 15 张同目录。

### 2.1 九类对象抽屉（1440×900 · 默认 400px）— P0-2

| 对象 | 抽屉路径 | `propCount` | 字段行数 / 手柄 | `label.boxW` | `row.minHeight` | label / value 字阶 | stack / 54·56 行 / 混排 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 待办 | 侧栏 待办 → 超长标题行 | 5（hero 3 + 属性 2） | 2 / 2 | **76** | **32px** | 12/17/500 · 14/24 | 0 / 0 / 0 |
| 日程 | 侧栏 日程 → 和贝塔季度复盘 | 12 | 12 / 12 | **76** | **32px** | 12/17/500 · 14/24 | 0 / 0 / 0 |
| 账单 | 侧栏 账单 → 十二月房租 | 10 | 10 / 10 | **76** | **32px** | 12/17/500 · 14/24 | 0 / 0 / 0 |
| 联系人 | 侧栏 联系人 → 欧阳娜娜 | 13 | 13 / 13 | **76** | **32px** | 12/17/500 · 14/24 | 0 / 0 / 0 |
| 自定义书单 | 侧栏 书单 → 设计心理学 | 2 | 2 / 2 | **76** | **32px** | 12/17/500 · 14/24 | 0 / 0 / 0 |
| 任务 | 侧栏 任务 → 复核侧边栏三图标… | 4 | 4 / 4 | **76** | **32px** | 12/17/500 · 14/24 | 0 / 0 / 0 |
| 灵感 | 侧栏 灵感 → 把侧边栏三图标… | 3 | 3 / 3 | **76** | **32px** | 12/17/500 · 14/24 | 0 / 0 / 0 |
| 媒体 | 侧栏 视觉 → 架构评审玻璃白板拓扑 | 5 | 5 / 5 | **76** | **32px** | 12/17/500 · 14/24 | 0 / 0 / 0 |
| 笔记 | 日历 今天格 → 阶段 4 右侧栏巡检笔记（右栏二级详情） | 12 | 12 / 12 | **76** | **32px** | 12/17/500 · 14/24 | 0 / 0 / 0 |

- 判定口径：`labelWidths = [76]`（唯一值）、`minHeights = ['32px']`（全部字段行）、`labelFonts = ['12px/17px/500']`、`valueFonts = ['14px/24px']`、`stackRows = 0`、`rowHeights54or56 = 0`、`labelAboveValueCount = 0`、`labelNotLeftCount = 0`、`handleCount > 0`、抽屉 `overflowX = false`。
- 截图：`pc-1440-drawer-{todo,event,bill,contact,custom,task,idea,media}.png`、`pc-1440-calendar-panel-note-detail.png`。
- 待办 hero（状态 / 截止 / 提醒）与 属性（补充备注 / 子任务）同一 label 左置基线（`pc-1440-drawer-todo.png`），P0-2 的「状态 76 / 截止上置」混排消除。

### 2.2 两列并排（拖到 ≥520）与回落单列

| 面板宽 | `data-detail-panel-two-col` | `.sg-detail-field-list` 列 | 并排行（同 top） | 长字段 `data-field-span=2` | label |
| --- | --- | --- | --- | --- | --- |
| **560**（`shiguang_detail_panel_width=560`） | `true` | `257.5px 257.5px`（2 列） | `dupTops = 4`（4 对短字段并排） | `notes` 行宽 **527 = 列表宽 527**（整行跨越） | 仍 `[76]` |
| **400**（默认 / 还原） | `null`（`narrow=true`） | `none`（单列 flex） | `0` | — | `[76]` |

截图：`pc-1440-drawer-bill-two-col-560.png`（支付状态/金额 · 币种/计费周期 · 下次扣款日/分类 · 付费账号/自动续费 · 到期/续费提醒 两列并排，补充备注整行跨越）。

### 2.3 字段拖拽排序（账单抽屉 · 默认 400）

| 检查 | 实测 |
| --- | --- |
| 实时落位指示线 | 拖拽中 `[data-drop-indicator]` 存在：`axis=y`、`height=2px`、背景 `rgb(94,106,210)`（`--sg-accent-solid`）、宽 367（字段列宽）；截图 `pc-1440-drawer-field-drag-indicator.png` |
| 落位改序 + 持久化 | 首行 `status` 拖到末尾：`['amount','currency','billing_cycle','due_at','category','account','auto_renew','reminder_at','notes','status']`；`shiguang_field_order_v1` = `{ "urn:shiguang:object:bill:1": [...] }` |
| reload 保持 | reload 后重开账单抽屉：顺序同上、`[data-detail-field-reset]` 可见 |
| 恢复默认（分组标题右侧） | 点击 `.sg-detail-section__head [data-detail-field-reset]` → 顺序回默认 `['status','amount',...]`、`shiguang_field_order_v1` 移除该键（`null`）、按钮隐藏；列表内**无** reset（`resetInList=false`，入口位置 = §23.6 字段分区标题右侧） |
| 键盘可达 + 播报 | 手柄焦点 → `Space` 拿起（指示线出现）→ `ArrowDown`（`aria-live` 播报「支付状态 移动中」）→ `Enter` 放下：`['amount','status',...]` 并写回持久化 |

### 2.4 1024×640 抽屉覆盖层（P1-5）+ 表头可读性

| 项 | 无抽屉（基线） | 打开待办抽屉 | 判定 |
| --- | --- | --- | --- |
| `.sg-app-main` 内容宽 | **960**（x=64..1024） | **960**（`padding-right: 0`） | 不压缩主区 ✅ |
| 抽屉面板 | — | x=624..1024、宽 **400**（40vw 夹持 = 400） | 浮层覆盖右缘 ✅ |
| 遮罩 | — | `display:block`、`oklab(0 0 0 / 0.14)` 全屏 | 带遮罩，点遮罩 / Esc 关闭（Esc 实测关闭 ✅） |
| 表头 | 标题 260 / 状态 112 / 优先级 96 / 截止 150 / 子任务 92 / 循环 160 | 同上（未被压缩） | `singleCharTruncated = 0`、`narrowTruncated = 0`、最小表头宽 92、主信息列 260（≈19 字）✅ |
| 表格横向溢出 | false | `tableOverflow = false`、`docOverflowX = false` | ✅ |
| composer 推荐 chips | 3 条，scroller 宽 896（right 992 ≤ 1024），card bottom 623 ≤ 640 | 同上（`clipped = 0`、`withinViewport = true`） | chips 未被容器裁切 ✅（抽屉按 §23.2 浮层覆盖主区右 400，属既定形态） |

截图：`pc-1024x640-todo-no-drawer.png` / `pc-1024x640-todo-drawer-overlay.png`。

### 2.5 1280×720 让位（≥1280 保持现有行为）

- 无抽屉主区内容宽 **1216**；打开待办抽屉后 `padding-right = 400px` → 内容宽 **816**（收缩 400）；遮罩 `display: none`；抽屉内字段行仍 `label 76 / 行 32`。截图 `pc-1280x720-todo-drawer-letway.png`。

### 2.6 手机 390×844 Sheet

- Sheet 宽 390（x=0..390, y=60..803）；字段行 `label 68`（`labelWidths=[68]`）、`min-height 40px`（`minHeights=['40px']`）；label 12/17/500、value 14/24；无 stack / 无混排。截图 `mobile-390-todo-sheet.png`。

### 2.7 检查项汇总（14/14 PASS）

```
drawers9AllFields / drawers9PropCount / drawers9Handles
twoColAt560 / singleColAt400
dragIndicatorLive / dragReorderPersisted / dragOrderSurvivesReload / dragResetDefault / dragResetInSectionHead / dragKeyboard / dragAll
overlay1024 / letway1280 / mobileSheet
```

---

## 3. R31 关闭结论

| 条目 | 结论 | 证据 |
| --- | --- | --- |
| **P0-2**（右侧栏统一：默认 400 全部 stack / label 351 / task·idea·media propCount 0） | **关闭** | §2.1–§2.3（9 类抽屉 76/32、无 stack/混排、字段拖拽持久化；两列 520；`uiItem140.test.ts`） |
| **P1-5**（1024×640 + 400 抽屉表头单字截断 / chips 被裁） | **关闭** | §2.4（主区保持 960、表头无单字+省略号、主信息列 260、无横向溢出、chips 未裁；`uiItem123/uiItem140` 静态断言） |
| 日历文件 | **零改动** | 核对日历右栏宽度偏好已共享 `--sg-detail-drawer-w`（`CalendarDayPanel` `min(·, 40vw)`，与对象侧栏同键 `shiguang_detail_panel_width`）；本 item 仅改共享 `DetailPanel` token / 字段原语与对象抽屉 |

---

## 4. 遗留 / 注意

1. **1024 覆盖层形态**：抽屉浮层覆盖主区右 400（带 14% 遮罩）——主区右缘内容（含 composer 第 3 条 chip）在抽屉打开时位于遮罩之下属既定覆盖层语义（§23.2），非容器裁切（chips scroller 宽 896/right 992 完整在视口内）。
2. **两列下的拖拽落位**：两列 grid 中同排两行共享 top，落位指示线按行 top 绘制（跨列拖拽 v3.1 再开，§23.6 约束①同分组内排序）；单列（默认 400）行为与实测完全一致。
3. **待办 hero 三行（状态 / 截止 / 提醒）**：保持既有 `DetailPanelProps` + `sg-detail-prop-grid`（`uiItem107` 断言锁定），未纳入 `DetailPanelFieldList` 拖拽（字段顺序 `shiguang_field_order_v1` 覆盖 属性区字段；hero 为固定控件组）。如后续需把 hero 纳入拖拽，在 v3.1 统一（需同步 `uiItem107` 断言）。
4. 既有测试时钟炸弹：`src/features/event/eventSchema.test.ts` 的派生时间桶断言依赖墙钟（Item 136 既有），本次仅在该用例内 mock timers 冻结时钟校准（与 item140 业务改动无关）。
5. 未 push；仅本地 commit。
