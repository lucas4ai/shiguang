# 详情面板设计规范（Item 89 v2 · 商业生产力工具标准）

> 适用：任务 / 待办 / 灵感 / 日程 / 账单 / 联系人 / 媒体 / 剪藏 / 笔记等对象的详情侧栏
> （PC 右侧抽屉 `data-object-detail-drawer` 与移动端底部 Sheet `data-object-detail-sheet`）。
> 数值唯一来源：`src/index.css`（`@theme --text-*`、`:root --sg-space-*`、`--sg-detail-*`）；
> 共享原语：`src/components/shared/DetailPanel.tsx`；字体总规范：`docs/design/typography.md §0`。

## 0. 设计立场：从 Apple HIG 转向「自有生产力规范」

旧版全部套用 Apple HIG（iOS 卡片大圆角、display 22–28px 大标题、24px 大内边距、大触控间距），
在 PC 侧栏 520–560px 宽度里造成「大而无当的标题与空白」、技术字段堆叠、信息层级扁平。
Item 89 v2 明确取舍：

| 维度 | 保留（来自 Apple HIG / 通用无障碍） | 放弃 / 改写（按应用自身需求） |
| --- | --- | --- |
| 字体栈 | Apple 系统字体优先 + 自托管 Inter 回退（跨平台一致） | — |
| 颜色 | 语义色层级 + WCAG AA ≥ 4.5:1，亮暗自适应 | — |
| 标题字号 | — | PC 侧栏标题不再用 `display 22/30` / `hero 28/36`，统一 **`title` 15/22**（手机 14/20） |
| 内边距 / 留白 | — | 卡片内边距 24–28px → **面板 16px（手机 12px）**；分区间距 **12px（手机 8px）** |
| 圆角 | 控件 8px 连续圆角 | 不再给属性行 / 分区加 12–16px 卡片大圆角；属性区只留 hairline 分隔 |
| 控件 | 无障碍触控最小 40px（手机） | PC 面板按钮按压到 **28px 视觉**（2 行文字的密度），手机仍 ≥40px |
| 信息密度 | — | PC 效率优先：属性行 28px 最小行高、12px 标签 + 13px 值、行内可编辑；手机可读性优先：属性行 ≥36px、值 13–14px、按钮 ≥40px |

## 1. 面板骨架（统一分区顺序）

```
┌ 固定头部（DetailScaffold）：关闭　　　　　　　　　元数据 / AI 重新整理（次要操作）
├ 可滚动内容（DetailPanelBody · sg-detail-panel · 单一滚动容器）
│  1) Header  标题（sg-detail-panel__title）+ 类型/状态徽标 + 标签
│  2) 状态与属性  一行一个属性（DetailPanelProps / DetailPanelProp），可内联编辑
│  3) 属性 / 正文  补充备注、描述、执行目标/摘要、字段表单（label 左列 + 值右列）
│  4) 关联 / 子项  子任务、附件、参与日程、关联对象、执行产物/日志
│  5) 危险操作  删除（DetailPanelDangerZone），与内容用危险色 hairline 分隔
```

- **技术字段一律不进侧栏**：`schema_version`（`v1.2.1`）、`field.key`（`notes`/`content` 等内部键）、
  `crdt` 等 merge hint 徽标、只读协议字段（`recurrence`/`location` 空占位）、
  `创建于/更新于/条操作` 系统计数与时间戳 —— 均收进「元数据」抽屉或直接隐藏。
  非侧栏的整页详情保留只读协议字段与 key（供调试/核对），由 `useDetailPresentation()` 区分。
- **有值 / 空值 / 占位统一**：空值统一显示 `—`（`.sg-detail-empty`，`text-ink-muted`）；
  文本域空值给业务化占位（如「未填写执行目标」），不再渲染整块空卡片。
- **操作分区**：主操作（批准/完成/推进/孵化）在顶部或状态区；次要操作（元数据/AI 重新整理）在固定头部；
  破坏性操作（删除）固定在底部危险区，不与主操作混排。

## 2. 共享原语与 token（唯一复用入口）

`src/components/shared/DetailPanel.tsx`：

| 原语 | 用途 | 关键类 / token |
| --- | --- | --- |
| `DetailPanelBody` | 面板内容容器（含 `data-detail-content-card`） | `.sg-detail-panel`：`padding: var(--sg-detail-panel-pad)`、`gap: var(--sg-detail-panel-gap)` |
| `DetailPanelSection` | 分组（可选标题/计数/右操作/分隔线） | `.sg-detail-section`、`.sg-detail-section--divided`、`.sg-detail-section__title`、`.sg-detail-section__count` |
| `DetailPanelProps` / `DetailPanelProp` | 属性行网格（左标签列 72px / 手机 68px + 右值列） | `.sg-detail-props`、`.sg-detail-prop`、`.sg-detail-prop__label`、`.sg-detail-prop__value` |
| `DetailPanelDangerZone` | 底部破坏性操作区 | `.sg-detail-danger-zone`、`.sg-detail-btn--danger` |
| 输入 / 控件类 | 行内可编辑值 / 字段框 / 按钮 | `.sg-detail-inline-field`（无边框安静态，hover/focus 才现边界）、`.sg-detail-field-box`、`.sg-detail-btn`（`--primary` / `--danger`） |
| 标题 / 元信息 | 面板标题 / 次要说明 | `.sg-detail-panel__title`（`--text-title` 600）、`.sg-detail-panel__meta`（`--text-meta`） |

CSS token（`src/index.css` Item 89 v2 区段，PC / 手机同源）：

| Token | PC | 手机（<768px） | 含义 |
| --- | --- | --- | --- |
| `--sg-detail-panel-pad` | 16px | 12px | 面板内边距 |
| `--sg-detail-panel-gap` | 12px | 8px | 分区间距 |
| `--sg-detail-prop-label-w` | 72px | 68px | 属性行标签列宽 |
| `--sg-detail-row-min-h` | 28px | 36px | 属性行最小行高 |
| `--sg-detail-title-size/leading` | `--text-title` 15/22 | 随 `--text-title` 14/20 | 面板标题（比主内容 `display` 22 小两档） |
| `--sg-detail-value-size/leading` | `--text-body` 13/20 | 随 `--text-body` 13/19 | 属性值 / 正文 / 字段框文字 |
| `--sg-detail-meta-size/leading` | `--text-meta` 12/16 | 随 `--text-meta` 11/15 | 标签 / 分组标题 / 按钮 / 元信息 |
| `--sg-detail-radius` | 8px | 8px | 控件 / 字段圆角 |

> 侧栏内不新建字号：所有元素落在 `2xs / meta / body / title` 四档内；
> `[data-object-detail-drawer]` / `[data-object-detail-sheet]` 上的降档规则（`.text-display`→title、
> `.text-title`→body）兜底旧组件，新组件直接使用上表类名。

## 3. 组件级规则

| 元素 | 规格 |
| --- | --- |
| 面板标题 | `title` 15/22 PC · 14/20 手机，semibold 600，`text-ink`；单行/可换行，不再用 display 大标题 |
| 状态 / 类型徽标 | `meta` 12/16（手机 11/15），chip 包围 1px hairline，与标题同区一行内排布（业务信息，保留） |
| 标签 | `.sg-tag` 11px（Item 81 锁定），最多展示 8–12 个，与标题区紧邻 |
| 属性行 | 左标签 12/16 500 `ink-muted`；右值 13/20 `ink`；行高 28px PC / 36px 手机；行间 hairline（65% line） |
| 内联编辑值 | 选中/悬浮才出现底色，聚焦 accent 边框；无边框安静态；日期/枚举控件同高 28–32px（手机 ≥36/40） |
| 多行字段 | `.sg-detail-field-box`：13/20、canvas 底、8px 圆角、padding 4/8px（手机 6/8px），聚焦转 surface + accent 边 |
| 分组标题 | `meta` 12/16（手机 11/15）semibold 600、`tracking-label` 0.02em、大写（中文不变形）、`ink-muted`；计数 400 tabular-nums |
| 操作按钮 | `meta` 12/16 500，视觉高 28px（手机 ≥40px），padding 4/8px（手机 6/8px），圆角 8px；主按钮 accent，次按钮 hairline，危险按钮红字透明底 |
| 危险操作区 | 底部 `危险操作` 标签 + 右对齐危险按钮，上方 `status-danger 26%` hairline |
| 固定头部 | 关闭按钮 `meta` 12/16，右侧仅次要操作（元数据 / AI 重新整理），`padding-bottom: 4px`，不再放删除与时间戳 |
| 宽屏抽屉 | 宽度上限 520px（原 560px），内容 max-w 由 DetailScaffold 统一 |

## 4. 各对象侧栏统一映射

| 对象 | 标题区 | 属性 / 内容分区 |
| --- | --- | --- |
| 待办（ObjectWorkspace drawer） | 标题（title）→ 标签 | 状态与属性（状态/优先级/截止/提醒）→ 属性（补充备注/子任务…）→ 危险操作（删除待办） |
| 任务（TaskDetailView） | 状态/权限徽标 → 标题 → 标签 | 执行操作（批准/取消/完成/失败）→ 执行目标 → 执行摘要 → 执行产物 → 执行日志 |
| 灵感（IdeaDetailView） | 状态/提醒徽标 → 标题 → 标签 | 成熟度/推进/孵化操作 → 正文 → 触发场景 → 下一步问题 → 提醒 → 关联对象 |
| 日程 / 联系人 / 账单 / 自定义（ObjectWorkspace drawer） | 标题 → 标签 | 状态与属性（hero）→ 属性行（字段）→ 参与日程/参与人分区 → 危险操作 |
| 媒体（MediaDetail） | 媒体预览 → 标题（title 档）→ 类型/时间徽标 → 标签 | 画面描述 / OCR 文本 → 附件列表；不再显示创建/更新时间戳 |
| 笔记 / 剪藏（整页路由） | 沿用整页阅读排版（`text-display` + `text-reading` 72ch） | 侧栏抽屉规范不作用于整页详情 |

## 5. 移动端与 PC 差异

| 维度 | PC 1440×900 | 手机 390×844 |
| --- | --- | --- |
| 承载 | 右侧抽屉 520px | 底部 Sheet（88dvh，停在 Tab 之上） |
| 面板 padding / 分区 gap | 16 / 12 | 12 / 8 |
| 属性行 | 标签列 72px，行高 ≥28px，值 13px | 标签列 68px，行高 ≥36px，值 13px（表单输入 14px） |
| 按钮 / 触控 | 视觉 28px 边框按钮 | 视觉 ≥40px（`--sg-touch-min`），保留可点性 |
| 移动端字号阶梯 | 桌面阶梯不变 | `meta 11/15 · body 13/19 · title 14/20 · display 20/26 · hero 24/30`（详见 typography.md §0.3） |

## 6. 禁止项

1. 侧栏内不得再新增 `font-bold`、`text-display` 大标题、`text-[Npx]` 或独立字号常量；一律走 `--sg-detail-*` / `--text-*`。
2. 不得把 `field.key`、`schema_version`、merge hint、系统时间戳、空只读协议字段渲染进侧栏（整页详情除外）。
3. 不得把删除等破坏性操作与主操作混排在同一操作条；固定放底部 `DetailPanelDangerZone`。
4. 不得为侧栏新造卡片圆角/内边距体系；统一 `.sg-detail-panel` / `.sg-detail-section` / `.sg-detail-prop`。
5. 回归锁定：`src/utils/uiItem89v2.test.ts` + `src/utils/uiItem89.test.ts` + `scripts/verify-item89v2-cdp.mjs`（截图与 computed 实测）。

## 7. 验收实测（2026-12-30）

- 实测目录：`docs/design/ui-item89-shots/v2/`（PC 1440×900 8 张 + 手机 390×844 9 张，共 17 张 + `metrics.json`）。
- 任务右侧栏（PC）实测：标题 15/22 600、分组标题 12/16 600、字段框 13/20 padding 4/8、按钮 12/16 padding 4/8；
  `hasInternalKey=false`、`hasFooterTimestamps=false`、抽屉宽度 520px。
- 任务详情 Sheet（手机）实测：标题 14/20 600、分组标题 11/15 600、字段框 14/19 400；`hasInternalKey=false`。
- 待办侧栏（PC）：标题 15/22 600、属性标签 12/16 500、标签胶囊 11px、操作按钮 12/16 padding 4/8；
  协议版本 / 条操作 / 只读协议字段 / 内部键全部不渲染。
