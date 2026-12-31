# 详情面板设计规范（Item 89 v3 · 商业生产力工具标准）

> ⚠️ **本文已被 `docs/design/design.md` v2.1（Item 122 整合版 · Item 123 右侧栏统一 §10.8）取代——字号 / 行高 / 字重 / 字距 / 颜色 / 表面层级（§9 四层阶梯）/ 焦点环（2px accent 50%）一律以 `design.md` 为准。**
> 本文仅保留历史沿革与工程契约补充（详情面板骨架 / 共享原语 / 交互契约）；下文面板标题 17/24、长文 15/26、旧色值与旧阶梯等
> **数值均已失效**（面板标题现为 `--text-section` 16/24、长文与正文同为 13/22、属性值 13/22）。

> 适用：任务 / 待办 / 灵感 / 日程 / 账单 / 联系人 / 媒体等对象详情侧栏
> （PC 右侧抽屉 `data-object-detail-drawer`、移动端底部 Sheet `data-object-detail-sheet`）。
> 数值唯一来源：`src/index.css`（`@theme --text-*`、`:root --sg-space-*` / `--sg-*` / `--sg-detail-*`）；
> 共享原语：`src/components/shared/DetailPanel.tsx`；字体总规范：`docs/design/typography.md §0`。
> 背景：v2 被 Owner 否决「太丑了」；v3 由三位设计专家（商业生产力工具 / 移动端消费级 App / 设计系统与排版）
> 对照 Linear、Notion、Airtable、Things 3、TickTick、Todoist、iOS Inset Grouped、Bear/Craft 评审后重做。

## 0. 设计立场（v3 专家团结论）

v2 的问题不是 token 不统一，而是「**只是把字号调小，没建立视觉层级与质感；把 PC 原语等比放大到手机；
控件拼盘 / 灰底表单框 / 弱对比 / 无主次**」。v3 的取舍：

| 维度 | 保留 | 改写 / 放弃 |
| --- | --- | --- |
| 字体栈 / 无障碍 | Apple 系统字体优先 + Inter 回退；WCAG AA 对比度 | 放弃连续 12/13/14/15/16/17 六连档 → **5 个内容语义档**（12 / 13 / 15 / 17 / 22 + hero 28） |
| 标题层级 | — | 不单靠字重（Windows 雅黑仅 400/700）；用**字号 + 颜色 + 留白**建层级；侧栏标题 **17/24 600**（手机 15/22 600） |
| 表面 | canvas 浅灰分组底 | 三层表面：canvas `#F2F2F7` → surface `#FFFFFF`（轻阴影 `0 1px 3px rgba(0,0,0,.06)`）→ inset `#F8F8FB`；输入框不再整块灰底 |
| 对比度 | — | `ink-muted` 提到 **#5F5F64（5.69:1）**；`ink-subtle` **#6E6E73（4.54:1 AA）**；accent 去土黄 → `#A25700`（文字）/ `#9A5200`（实心 CTA，白字 5.86:1）+ accent-soft 12% |
| 主次 | — | 每屏**唯一实心主 CTA**；次要操作 ghost；顶栏右上角固定 `元数据 / AI 整理 / 删除` 三图标（Item 112）；每屏主操作放底部 sticky footer |
| 密度 | — | PC：抽屉默认 400px（Item 109 从 480px 收窄，可拖拽 320–640px）、顶栏 44、属性行 32、段间 24、长文 15/26；手机：属性行 40、单主按钮、输入 ≥16px、触控 ≥40/44 |

## 1. 面板骨架（统一分区顺序）

```
┌ 固定顶栏 44px（DetailScaffold）：关闭　　　　　　　元数据 / AI 整理 / 删除（三图标）
├ 可滚动内容（DetailPanelBody · .sg-detail-panel · padding 16 / 手机 12；分区 gap 24 / 手机 12）
│  1) Header：类型/状态徽标 + 标题（17/24 600 · 手机 15/22 600）+ Pinned 行（≤3 项：状态点+文字 / 优先级 / 截止，12/16 同基线）+ 标签另起一行
│  2) 状态与属性：属性行（label 76px 12/16 500 muted + 值 13/20），状态+优先级合并一行，截止/提醒各一行
│  3) 属性 / 内容分区：补充备注、执行目标/摘要、字段表单 —— 长文用 reading 15/26 无灰底（hover/focus 才现边界）
│  4) 关联 / 子项分区：子任务列表行、附件、参与人/参与日程、执行产物、执行日志
│  5) 底部 sticky 主操作（DetailPanelStickyFooter）：唯一实心主 CTA（完成待办 / 批准并继续 / 推进）
└ 顶栏右上角三图标（DetailPanelActions）：删除为 danger 红 + 二次确认 popover；无 raw_entry_ids 时 AI 整理禁用置灰并 title 说明原因
```

- **技术字段不进侧栏**：`schema_version`（`v1.2.1`）、`field.key`（`notes`/`content`）、`crdt` merge hint、
  `已锁定` 文字（改小锁图标）、只读协议字段（`recurrence`/`location` 空占位）、
  `创建于/更新于/条操作` 系统计数与时间戳 —— 均隐藏或收进「元数据」；整页详情保留只读协议字段。
- **有值 / 空值统一**：空值 `—`（`.sg-detail-empty`，`text-ink-muted`）；文本域业务化占位（如「未填写执行目标」）。
- **操作分区**：主操作 sticky 底部；次要与破坏性操作走顶栏三图标（二次确认）；移动端同一套语义（不做 PC 等比放大）。

## 2. 共享原语与 token（唯一复用入口）

`src/components/shared/DetailPanel.tsx`：

| 原语 | 用途 | 关键类 / token |
| --- | --- | --- |
| `DetailPanelBody` | 面板内容容器（含 `data-detail-content-card`；内部 `article` 自动 flex 分区 gap） | `.sg-detail-panel`：padding `--sg-detail-panel-pad`、gap `--sg-detail-panel-gap` |
| `DetailPanelSection` | 分区（`icon` + 标题 + `count` + 右操作 + `divided` hairline） | `.sg-detail-section`、`.sg-detail-section--divided`（padding-top 8）、`.sg-detail-section__head--icon`、`.sg-detail-section__title`、`.sg-detail-section__count` |
| `DetailPanelProps` / `DetailPanelProp` | 属性行网格（label 列 76px / 手机 68px + 值列；hover 整行浅底） | `.sg-detail-props`、`.sg-detail-prop`（min-h 32 / 手机 40）、`.sg-detail-prop__label`、`.sg-detail-prop__value` |
| `DetailPanelStickyFooter` | 底部 sticky 主操作栏（唯一实心主 CTA） | `.sg-detail-sticky-footer`（sticky bottom + 毛玻璃 + hairline） |
| `DetailPanelActions` | 顶栏右上角统一三图标：元数据 / AI 整理 / 删除（danger 红 + 二次确认 popover；无 raw_entry_ids 时 AI 整理禁用置灰 + title 原因） | `.sg-detail-icon-btn`（`--danger`）、`data-detail-action=metadata\|reparse\|delete`、`data-detail-delete-confirm` |
| `DetailTitleField` | 抽屉 / Sheet 标题：非聚焦 2 行截断 + `title` 全量提示，点击进入编辑态（blur 提交保持） | `.sg-detail-panel__title`、`.sg-detail-panel__title--read`（`-webkit-line-clamp: 2`）、`data-detail-title-display` |
| `DetailOverflowMenu` | 历史 `⋯` 溢出菜单（保留备用；Item 112 起对象侧栏不再使用） | `.sg-detail-menu-btn`、`.sg-detail-menu`、`.sg-detail-menu__item(--danger)` |
| `DetailPanelDangerZone` | 整页 / 非抽屉场景的底部危险区（可选） | `.sg-detail-danger-zone` |
| 输入 / 控件类 | 行内可编辑值 / 长文阅读字段 / 字段框 / 按钮 | `.sg-detail-inline-field`、`.sg-detail-prose-field`（15/26 无底）、`.sg-detail-field-box`（inset 面）、`.sg-detail-btn`（`--primary` / `--ghost` / `--danger`） |
| 标题 / 元信息 | 面板标题 / 次要说明 | `.sg-detail-panel__title`（17/24 手机 15/22 600）、`.sg-detail-panel__meta`（12/16） |

CSS token（`src/index.css` Item 89 v3 区段）：

| Token | PC | 手机（<768px） | 含义 |
| --- | --- | --- | --- |
| `--sg-detail-panel-pad` | 16px | 12px | 面板内边距 |
| `--sg-detail-panel-gap` | 24px | 12px | 分区间距（标题下 8px 由 section gap 提供） |
| `--sg-detail-prop-label-w` | 76px | 68px | 属性行标签列宽 |
| `--sg-detail-row-min-h` | 32px | 40px | 属性行最小行高 |
| `--sg-detail-title-size/leading` | `--text-section` 17/24 | `--text-title` 15/22 | 面板标题 |
| `--sg-detail-value-size/leading` | `--text-body` 13/20 | 13/20 | 属性值 / 正文 |
| `--sg-detail-meta-size/leading` | `--text-meta` 12/16 | 12/16 | 标签 / 分组标题 / 按钮 / 元信息 |
| `--sg-detail-reading-size/leading` | `--text-reading` 15/26 | 15/26 | 长文阅读字段（备注/摘要/执行目标） |
| `--sg-detail-radius` | 8px | 8px | 控件 / 字段圆角 |

> 侧栏内不新建字号：所有元素落在 `meta 12 / body 13 / title 15 / section 17` 四档内（`.sg-tag` 11px 为 Item 81 锁定例外）；
> 移动端输入控件（含面板内输入/文本域）遵循全局 ≥16px（`strong`）防 iOS 缩放，展示值为 13/20。

## 3. 组件级规则

| 元素 | 规格 |
| --- | --- |
| 顶栏 | 高 44px：关闭（12/16，hover 浅底）+ 右侧固定三图标（30px；手机 40px）`元数据 / AI 整理 / 删除`；删除 danger 红 + 二次确认 popover；无 raw_entry_ids 时 AI 整理可见但禁用置灰 + title 原因（Item 112 全对象统一） |
| 面板标题 | 17/24 600（手机 15/22 600）`text-ink`；非聚焦态最多 2 行截断（不再硬裁半截字）+ `title` 全量提示，点击进入编辑态（blur 提交）；不再是 display 大标题 |
| Pinned 行 | 标题下 ≤3 项（状态点+文字 / 优先级旗+文字 / 截止时间），12/16 同基线 `ink-secondary`；标签另起一行 |
| 标签 | `.sg-tag` 11px（Item 81 锁定），最多 8–12 个 |
| 分组标题 | `icon(14px) + 12/16 600 + tracking 0.02em + uppercase`（中文不变形）+ 计数 400 tabular-nums；`ink-muted`；全站 Task/Todo/Idea/Media 同一套 |
| 属性行 | 左 label 12/16 500 `ink-muted`（列宽 76/68），右值 13/20 PC · **12/19 手机** `ink`；最小行高 32 PC / 40 手机（状态+优先级合并行实测 39 / 55）；row hover 整行 `surface-muted 62%`；hairline 60% |
| 行内编辑 | 安静态无边框透明底；hover 浅底；focus accent 边框 + 3px 16% ring；select / datetime 按内容宽（min 96px） |
| 长文 (备注/摘要/执行目标) | `.sg-detail-prose-field`：15/26 reading、无灰底、transparent border；hover 浅底线、focus accent 边 + ring；只读用 `.sg-detail-prose` |
| 子任务 | `.sg-detail-subtask-row`：行高 32（手机 ≥40）、复选框 18px + 无边框文本输入 + hover/focus 才显现的删除图标；`+ 添加子任务` 文本按钮在最下；不再每行灰底输入框+垃圾桶 |
| 操作按钮 | `.sg-detail-btn` 12/16 500，高 30（手机 ≥40），padding 4/10（手机 6/10），圆角 8；`--primary` = accent-solid 实心底白字；`--ghost` 无边框；`--danger` 红字；150ms 过渡 |
| 底部 sticky 主操作 | `.sg-detail-sticky-footer`：sticky bottom，surface 94% + blur，hairline 上边，右侧唯一 primary；次要 ghost 在左 |
| 溢出菜单 | `.sg-detail-menu`：min-width 176px，项 6/8 padding，hover surface-muted，danger 红字 |
| 面板范围 | PC 抽屉 `max-w-[var(--sg-detail-drawer-w)]`（Item 109 默认 400px、拖拽 / 键盘 320–640px），遮罩 `bg-black/[0.14]`（无 blur），面板左 hairline + shadow-popover + 左缘 8px 拖拽手柄 |
| 移动 Sheet | `sg-detail-sheet`：88dvh、顶圆角 **16px**、拖拽条 **36×4**、顶栏 44px、属性行 40px、面板 padding 12 / 分区 gap 12、单主按钮 |

## 4. 各对象侧栏统一映射

| 对象 | 标题区 | 属性 / 内容分区 | 底部主操作 |
| --- | --- | --- | --- |
| 待办（ObjectWorkspace drawer） | 标题 17/24 → 标签 → Pinned 行（状态点/优先级/截止） | 状态与属性（状态+优先级合并一行 / 截止 / 提醒）→ 属性（补充备注 15/26 无底 / 子任务列表行） | `完成待办` / `重新打开`（primary） |
| 任务（TaskDetailView） | 状态/权限徽标 → 标题 → 标签 → 待授权提示 | 执行目标（prose 15/26）→ 执行摘要（prose 15/26）→ 执行产物（count）→ 执行日志（count） | `批准并继续执行`（primary）/ `取消`（ghost） |
| 灵感（IdeaDetailView） | 状态/提醒 badge → 标题 → 标签 | 成熟度分段（选中 accent-soft）+ 归档 ghost → 正文（prose 15/26）→ 触发场景（inline）→ 下一步问题（accent 图标）→ 提醒 → 关联对象 | `推进至孵化中`（primary）/ `孵化为笔记`（ghost） |
| 日程 / 联系人 / 账单 / 自定义 | 标题 → 标签 → Pinned 行（如适用） | 状态与属性 hero → 属性行（字段）→ 参与日程 / 参与人（`.sg-detail-section`） | 按对象主操作（primary） |
| 媒体（MediaDetail） | 预览 → 标题（17/24）→ 类型/时间徽标 → 标签 | 画面描述 / OCR 文本（`.sg-detail-section`，prose）→ 附件列表 | 标记已回看（按钮） |
| 笔记 / 剪藏（整页路由） | 整页阅读排版（`text-display` + `text-reading` 72ch） | 不受抽屉规范约束 | — |

## 5. 移动端与 PC 差异

| 维度 | PC 1440×900 | 手机 390×844 |
| --- | --- | --- |
| 承载 | 右侧抽屉（`--sg-detail-drawer-w`，Item 109 默认 400px / 可调 320–640px），遮罩 14% | 底部 Sheet 88dvh，顶圆角 16，拖拽条 36×4 |
| 顶栏 / 面板 padding / 分区 gap | 44 / 16 / 24 | 44 / 12 / 12 |
| 标题 / 属性标签 / 属性值 | 17/24 600 · 12/16 · 13/20 | **14/20 600（输入 16）· 12/16 · 12/19（输入 16）**（Item 89 v4） |
| 属性行高 / label 列宽 | 32 / 76 | 40 / 68 |
| 长文 | 15/26 prose 无底 | 输入控件 16/24（iOS 防缩放），展示 14/23（Item 89 v4） |
| 按钮 / 触控 | 视觉 30px | 视觉 ≥40px（`--sg-touch-min`） |
| 状态+优先级 | 同一属性行（select + 三档旗） | 同一行横排（不出现空白圆角方块；完成动作在底部主按钮） |
| 字阶 | meta 12/16 · body 13/20 · title 15/22 · section 17/24 · display 22/30 · hero 28/36 | **meta 12/16 · body 12/19 · title 14/20 · reading 14/23 · section 15/22 · display 18/25 · hero 22/28**（Item 89 v4 移动端再收紧） |

## 6. 禁止项

1. 侧栏不得再新增独立字号 / `font-bold` / `text-[Npx]`；一律走 `--sg-detail-*` / `--text-*`。
2. 不得把 `field.key`、`schema_version`、merge hint、系统时间戳、空只读协议字段渲染进侧栏（整页详情除外）。
3. 不得出现两个同权重实心按钮；每屏唯一 primary，其余 ghost 或收进顶栏三图标；删除走 danger 红 + 二次确认 popover。
4. 不得用整块灰底全宽输入框承载备注/摘要（用 `.sg-detail-prose-field`）；子任务不得每行输入框+垃圾桶拼盘。
5. 不得为侧栏新造卡片圆角/内边距体系；统一 `.sg-detail-panel` / `.sg-detail-section` / `.sg-detail-prop` / `.sg-detail-sticky-footer`。
6. 移动端不得低于 12px 中文（`.sg-tag` 11px 除外）；输入控件不得低于 16px；行高不得比 PC 更紧。
7. 回归锁定：`src/utils/uiItem89v3.test.ts` + `uiItem89v2.test.ts` + `uiItem89.test.ts` + `uiItem109.test.ts` + `scripts/verify-item89v3-cdp.mjs` + `scripts/verify-item109-cdp.mjs`。

## 7. 验收实测（2026-12-30 · v3）

- 实测目录：`docs/design/ui-item89-shots/v3/`（PC 1440×900 8 张 + 手机 390×844 10 张，共 18 张 + `metrics.json`）。
- 任务右侧栏（PC）实测：面板 480px（v3 阶段值，Item 109 已收窄为 400px，见 §9）、顶栏 44px、`⋯` 溢出菜单、sticky footer、**primary 1 / ghost 1**、
  标题 17/24 600、分组标题 12/16 600、长文 15/26 `background: rgba(0,0,0,0)`、段间 24；
  `hasInternalKey=false`、`hasFooterTimestamps=false`。
- 待办侧栏（PC）实测：标题 17/24 600、属性标签 12/16 500、属性行 hover 浅底、子任务行高 32、段间 24、面板 480（v3 阶段值）；
  Pinned 行 `进行中 · 高 · 01-02 12:41`；primary 1（完成待办）。
- 待办详情 Sheet（手机）实测：顶圆角 16、拖拽条 36×4、顶栏 44px、属性行最小高 40（状态+优先级合并行 55）、sticky footer primary 1、输入 16px、prose 无底。
- 移动 token 实测（v4，`docs/design/ui-item89-shots/v4/metrics.json`）：meta 12/16 · body **12/19** · ui 12/19 · title **14/20** · strong 16/24 · reading **14/23** · section **15/22** · display **18/25** · hero **22/28**；输入控件 16px；Tab 标签 12px；
  颜色 `ink-muted #5f5f64`、`ink-subtle #6e6e73`、`accent #a25700`、`accent-solid #9a5200`、`surface-inset #f8f8fb`。
- 移动端详情 Sheet（v4 复测）：`mobile-390-todo-detail-sheet` 同 v3 结构（顶圆角 16 / 拖拽条 36×4 / 顶栏 44 / 属性行 40 / sticky primary 1），字号与间距随移动阶梯收紧；输入控件保持 16px。

## 8. Item 107（2026-12-30）：待确认 / 设置 / 记录 / 侧栏细节核查修复

- **让位式桌面抽屉**：`--sg-detail-drawer-w: 480px` 与抽屉 `max-w-[480px]` 同值（Item 109 已把默认值收窄为 400px、宽度改为可调，见 §9）；`≥1024px` 时
  `.sg-app-shell[data-detail-drawer-open='true'] .sg-app-main { padding-right: var(--sg-detail-drawer-w) }`
  主内容区收缩重排，不再被遮罩压暗/截断；`<1024px` 仍保留 14% 遮罩点遮罩关闭。
  桌面非模态（不再 `aria-modal`）：点击主视图空白 / 左侧导航关闭，捕获阶段监听（避免 React 重渲染
  卸载点击目标被误判为「点外面」）；主视图里的按钮、输入、对象行保留自身行为。移动端仍走 `MobileSheet`。
- **右上角三个独立图标**（`ObjectWorkspace` 抽屉）：`DataBase` 元数据 / `RefreshCw` AI 重新整理 /
  `Trash2` 删除（`.sg-detail-icon-btn--danger` 红字 + 二次确认 Popover `data-detail-delete-confirm`）；
  任务 / 灵感详情继续用 `DetailOverflowMenu`（`⋯` 菜单）不变（**Item 112 已改为统一的 `DetailPanelActions` 三图标**，见 §10）。
- **描述文本域定高**：`--sg-detail-textarea-h: calc(var(--sg-detail-value-leading) * 4 + var(--sg-space-3))`
  （PC 92px / 手机 88px），内部滚动 `overflow-y: auto`、`resize: none`；PC 字号走 `--sg-detail-value-size`
  body 13/20（不再 15/26 撑高），手机保持 16px 输入档；固定高度 + 常驻 1px 边框，选中/未选中不跳动。
- **短字段两列并排**：`DetailPanelProp layout="stack"` + `.sg-detail-prop-grid`（`repeat(2, minmax(0,1fr))`），
  抽屉字段稳定分组：状态/优先级提前 → 其余短字段按原顺序两两成对（开始/结束、全天/地点、提醒/采集），
  长文（描述/要点）顺延其后；手机 `<768px` 回落单列（避免 datetime-local 值被截断）。
- **参与者选择器**（`EventAttendeeSection`）：姓名 + 分类/机构同一行展示；选中一位后自动收起（`checked=true`
  → `setPickerOpen(false)`）；事件抽屉中「参与者」分区排到关键字段之后。
- **待确认 / 设置 / 记录页**：待确认统一 `.sg-detail-btn` 控件语言与 `--sg-touch-min` 移动端热区、去顶部大段说明、
  分组标题走 `.sg-detail-section__title`；设置页新增 `.sg-settings-row` / `.sg-settings-input` 复用类，
  动效与反馈归入「自动化」组，说明文字精简；记录页事实分区 `space-y-3` + 分区标题统一 meta 600 档。

## 9. Item 109（2026-12-30）：侧栏收窄 + 宽度可调 + 允许上下滚动

Owner 反馈：「右侧边栏还是太宽了，实在不能一页展示，也是可以采用上下滚动，另外宽度可以调整」。

- **默认宽度收窄**：`--sg-detail-drawer-w` 480px → **400px**（唯一数值源；抽屉/日历侧边栏
  `max-w-[var(--sg-detail-drawer-w)]` 与主内容区让位 `padding-right: var(--sg-detail-drawer-w)` 共用同一变量）。
  宽度模型在 `src/utils/detailPanelWidth.ts`（纯函数 + localStorage），数值：
  默认 **400** / min **320** / max **640** / 键盘步长 8（Shift 32）/ 双击窗口 400ms /
  两列并排阈值 **460px**；CSS 默认值与 `DETAIL_PANEL_WIDTH.default` 由 `uiItem109.test.ts` 双向断言。
- **宽度可调**：左缘 8px 拖拽手柄（`DetailPanelResizer.tsx`，`detail-panel-resize` / `data-detail-panel-resize`），
  交互语汇对齐 item 95 表格列宽手柄：`role="separator"` + `aria-orientation="vertical"` +
  `aria-valuemin/max/now`（px）+ `aria-keyshortcuts="ArrowLeft ArrowRight"` + `tabIndex=0`；
  pointer capture 拖拽（**左缘左移 = 变宽**）、键盘 ←/→（Shift 加速）、二次按下 <400ms 视为**双击恢复默认 400px**；
  常驻静默竖条 → hover/focus 加强 → 拖拽时 `--sg-accent-solid`；拖拽期间全局 `col-resize` 光标 + 禁选文本。
  宽度写 localStorage `shiguang_detail_panel_width`（越界/非法值读回被夹或回落默认），
  并实时写 `:root --sg-detail-drawer-w`（主内容区让位实时跟随，不遮挡/不横向滚动）。
- **覆盖范围**：共享抽屉 `ObjectDetailDrawer`（日程/账单/联系人/自定义/任务/灵感/媒体 + 待办）
  与日历右侧栏 `CalendarSidebar`（同一 `useDetailPanelWidth` 钩子与 token，切换后自动跟随）。
- **窄面板自适应**：面板宽度 < 460px（含默认 400px）时 `data-detail-panel-narrow='true'` →
  `.sg-detail-prop-grid` 回落单列（避免 datetime-local / select 值被截断）；拖宽到 ≥460px 自动恢复两列并排。
- **允许上下滚动**：外壳 `h-screen overflow-hidden` 不变，侧栏顶栏（关闭 + 右上三图标）与底部
  `DetailPanelStickyFooter`（`position: sticky` 吸底）固定，仅 `DetailScaffold` 的 `[data-detail-scroll]`
  （`min-h-0 flex-1 overflow-y-auto`）上下滚动；矮/窄视口一屏读不完自然滚动，不挤压字段。
- **移动端不劣化**：`<768px` 仍为底部 `MobileSheet`（`sg-detail-sheet` 88dvh），早返回分支不渲染手柄。
- **验收实测**：`docs/design/ui-item109-shots/`（截图 + `metrics.json`）+ `scripts/verify-item109-cdp.mjs`
  （默认 400 / 拖宽 520 / 拖窄 320 / 双击复原 / 键盘步进 / 长内容滚动 / 主视图让位 / 手机 Sheet）。

## 10. Item 112（2026-12-30）：侧边栏一致性修复（R29 gap audit P0-1/P0-2/P1-6/P2-1/P2-3/P2-4）

- **三图标全对象统一（P0-1）**：新增共享原语 `DetailPanelActions`（`src/components/shared/DetailPanel.tsx`），
  待办 / 日程 / 账单 / 联系人 / 自定义 / 任务 / 灵感 / 媒体 的侧边栏（PC 抽屉 + 手机 Sheet）右上角固定
  `元数据 / AI 整理 / 删除` 三图标（`data-detail-action=metadata|reparse|delete`）；删除为 danger 红
  （弹确认 popover 时保持红，`data-detail-delete-confirm`）+ 二次确认；`raw_entry_ids` 为空时 AI 整理
  **保持可见但禁用置灰**（opacity 0.5）并带 `title` 说明原因；任务 / 灵感移除 `⋯` 单菜单；媒体详情补操作组。
- **长标题可读（P0-2）**：新增共享原语 `DetailTitleField`：非聚焦态最多 2 行截断（`-webkit-line-clamp: 2`，
  不再硬裁半截字）+ `title` 全量提示，点击进入单行编辑态（Enter / blur 提交，Esc 只退出编辑不关侧栏）。
  PC 抽屉与手机 Sheet 同源；媒体 `h2` 标题补 `title` 全量。
- **移动端描述行高（P1-6）**：修正 `src/index.css` 手机详情规则里未定义的
  `--sg-text-strong--line-height`（计算期非法值回退成继承行高 19px），改用 `--sg-leading-strong` 别名；
  实测 390×844 待办/日程 Sheet 描述 textarea `16px/24px`，定高 88px + 内部滚动不变。
- **事件字段顺序（P2-1）**：`ObjectWorkspace` 的 `drawerFields` 把系统派生时间
  `captured_at / reviewed_at` 降权到用户填写字段之后；事件侧栏实测顺序：
  状态/优先级 → 开始/结束 → 全天/地点 → 提醒时间 → 描述/议程 → 要点 → 附件 → 采集时间/回看时间。
- **联系人头像 xs 字号（P2-3）**：桌面 `--text-2xs` 变量原先被 Tailwind 裁剪（未用 `text-2xs` 工具类），
  导致首字回退继承 13px；以 `@theme static` 强制输出 `--text-2xs: 10px / 14px`，并给头像加
  `[data-contact-avatar][data-contact-avatar-size='xs']` 显式规则；实测 computed **10px/14px**（20×20）。
- **lww/crdt 零残留（P2-4）**：新增 `src/utils/mergeHint.ts`（`mergeHintLabel`：lww→最后写入生效、
  crdt→文本合并、append→追加合并、未知值→自定义合并），`ObjectMetaPanel` / `HistoryView` 统一使用；
  演示种子笔记内的合并策略表也改为中文；实测侧边栏 / 元数据操作日志 / 历史 OpLog / 全站视图零 `lww`/`crdt`。
- **验收实测**：`docs/design/ui-item112-shots/`（PC 12 张 + 手机 8 张 + `metrics.json`）
  + `scripts/verify-item112-cdp.mjs` + `scripts/seed-item112.mjs`；回归锁定 `src/utils/uiItem112.test.ts`。
