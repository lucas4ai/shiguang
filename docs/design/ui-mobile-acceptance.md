# 拾光 · 移动端适配验收（Apple HIG 风格，信息精简）

> 范围：`< 768px` 手机断点（主基准 iPhone 竖屏 **390×844**，兼顾 360–430 宽）。
> 基线：`main = 9db925e`（含 R1–R13 全部优化）。桌面端（≥1024）与平板中间档（768–1023）布局/行为保持不变。
> 零新依赖；无后端 / API 改动；`pnpm check` 全绿。
> 验收环境：独立 `tsx server.ts`（端口 3230，数据目录为 `~/.shiguang/data` 的一次性副本），
> `orca browser viewport --width 390 --height 844 --mobile` 设备模拟逐页截图（`docs/design/ui-mobile-shots/`）。

## 1. 移动端导航方案与取舍

底部 Tab Bar（Apple HIG Tab Bar，最多 5 项）：

| Tab | 目标视图 | 说明 |
| --- | --- | --- |
| 记录 | `capture` | 首页 / 三秒面板 + 底部输入框 |
| 待办 | `todo` | 最高频对象列表 |
| 日历 | `calendar` | 全 app 日历（月历紧凑档 + 日期底部 Sheet） |
| 检索 | `search` | Apple HIG Search 入口（搜索框常驻锚点） |
| 更多 | 全屏「更多」页 | 对象（全部对象 + 9 内置 + 自定义配方）、工具（待确认 / 历史 / 回收站 / 设置）、帮助（快捷键） |

取舍：

- **日历与检索从「更多」提升为一级 Tab**：owner 本次明确点名日历与检索的移动端体验，且两者是手机高频入口；
  同时修复了原实现中 **日历 / 待确认在手机上完全不可达**（旧 `MobileMorePage.toolIds` 只含 search/history/trash/settings）。
- **「日程」对象页不再占底部 Tab**：与「日历」语义重叠，收进 `更多 → 对象 → 日程`（对象类型页内容不变）；
  桌面侧栏 `对象` 二级菜单保持原样，不动导航骨架。
- **「更多」页维持 iOS 分组列表**（分组标题 + 圆角组卡片 + 分隔线内缩 + 行高 ≥56px），只是把日历/检索移出、补入待确认。
- 桌面 `ProgressiveSidebar` 与 `MobileTabBar`（`md:hidden`）互不干扰；移动端标题不再依赖桌面顶栏。

## 2. Apple HIG 落点

### 2.1 排版（`src/index.css` 仅 `<768px` 覆盖 token）

| Token | 桌面（不变） | 手机（R14） | HIG 语义 |
| --- | --- | --- | --- |
| `--text-meta` / `--sg-text-meta` | 12 / 16 | **13 / 18** | Footnote |
| `--text-body` / `--sg-text-body` | 13 / 20 | **15 / 22** | Subhead（列表正文） |
| `--text-title` / `--sg-text-title` | 15 / 22 | **17 / 24** | Headline（行标题） |
| `--text-strong` | 16 / 24 | **17 / 24** | Body（输入框 / 强调正文） |
| `--text-reading` | 16 / 28 | **17 / 29** | 长文阅读正文 |
| `--text-section` | 17 / 24 | **20 / 26** | Title 3 |
| `--text-display` | 22 / 30 | **28 / 34** | Title 1（详情 / 页面标题） |
| `--text-hero` / `.sg-large-title` | 28 / 36 | **34 / 40** | **Large Title**（对象页 / 首页 / 设置 / 日历 / 检索） |

- 输入控件（`input` / `textarea` / `select`，非 checkbox/radio/range/file）在手机断点统一 `font-size: 17px`，防止 iOS Safari 聚焦自动放大；
  `CaptureComposer` 的 textarea 与 `@` 引用镜像层共用 `text-strong`（17px），覆盖后仍逐像素同档，不破坏 `object-ui-contract §4.5` 度量铁律。
- 日期 / 金额 / 计数 / 日历数字继续 `tabular-nums`；字体栈与 Apple 系统字体优先（R9）不变。
- 大字标题在页面固定区（`ObjectPageShell` / `DetailScaffold` / 设置 / 日历 / 检索），与布局铁律「关键信息区固定、只有内容区滚动」一致：
  滚动时标题固定不滚走（不做会滚走的 collapse 大标题，避免与固定区铁律冲突）。

### 2.2 控件与交互

- **Segmented Control**：`UnderlineTabBar` 既有 Apple HIG 分段控件（实心胶囊 + 轻阴影）继续用于视图切换 / 日历月·周 / 更多页内切换；手机段高 44px。
- **底部 Sheet（共享 `src/components/shared/MobileSheet.tsx`）**：
  - portal 到 body + `fixed` 贴底 + `sg-mobile-sheet`（20px 顶圆角、`max-height: 86dvh`、`env(safe-area-inset-bottom)`、Drag 指示条、340ms→降级 reduced-motion）；
  - Esc / 点背景关闭、打开聚焦面板、role=dialog + aria-modal；
  - **列表筛选（`ListTools`）**：手机点击筛选按钮从底部 Sheet 展示搜索 / 排序 / 筛选条件，底部固定「重置 / 应用」；桌面仍走 `Popover`（R10 契约保留）。
  - **检索类型筛选（`SearchView`）**：手机隐藏 scope bar，改为「全部类型 · 筛选」按钮 → 底部 Sheet 类型列表（选中态 ✓ + 命中数），底部「重置 / 应用」。
  - **日历当日清单（`Calendar`）**：手机点日期从底部 Sheet 展示当日全部条目（标题含日期/星期/项数 + 关闭按钮），不再把清单挤在 42 格网格下方。
- **触摸目标 ≥44×44**：沿用既有手机断点兜底（main/header/dialog 内 button、a、summary 最小 44；图标按钮 44 宽）；
  新增行内按钮/列表项均 ≥44（Sheet 选项卡 48、新建对象类型芯片横滚单行）。
- **iOS Settings 风格**：设置页 `data-settings-root` 在手机断点内：分组标题收成小号弱化大写标签、圆角组卡片 12px、
  行内 `dl` 分隔线内缩、**全部 checkbox 转 51×31 系统开关**（文字在左、开关在右，绿色开启态）、长说明段落 2 行 clamp；
  「更多」页维持分组圆角列表。

## 3. 逐页改动摘要

| 页面 | 手机端改动 | 截图 |
| --- | --- | --- |
| 首页 capture | 新增固定 Large Title「记录」；三秒面板沿用单列堆叠（今天要处理的 ≤3 行 / 刚刚替你处理好的 ≤2 行 / 你随时能问）；正文 15→17；composer 固定底部、不被 Tab Bar 遮挡（776 < 792） | `mobile-01-home.png` |
| 待办列表 | Large Title「待办」+ 计数；手机卡片升级为 **iOS inset grouped 分组**（已逾期 / 已完成 … 分组标题 + 圆角分组卡片 + 内缩分隔线）；每行只保留勾选 + 标题 + 截止/逾期 + **最多 2 个标签**（标签组件沿用 R13 稳定取色）；子任务就地折叠；工具栏保留分段视图切换 / 筛选 Sheet / 新建 | `mobile-02-todo.png` |
| 笔记列表 | Large Title「笔记」+ 计数；手机行精简为 **标题 + 摘要一行 + 更新时间**（状态 / 分类 / 标签 / 字数收进详情），inset grouped 圆角分组 + 右箭头；筛选 / 排序进底部 Sheet | `mobile-03-notes.png` |
| 笔记详情 | 固定「返回笔记 + 元数据 / 删除」栏不变；meta 行收敛：手机只留状态 + 标签（分类 / 别名 / 创建于 / 回看于 / 最近编辑移入桌面端）；标题走移动端 Title 1（28/34）；正文 17/29；底部 object 作用域 composer 固定 | `mobile-04-note-detail.png` |
| 新建对象弹窗 | 手机改为 **iOS 底部 page-sheet**：92dvh、20px 顶圆角、Drag 指示条、对象类型胶囊单行横滚（不再折 3–4 行）、AI 指令输入常驻、内容区唯一滚动、底部「取消 / 创建对象」固定并带安全区；输入框 17px | `mobile-05-create.png` |
| 检索 | Large Title「检索全部拾光」（手机左对齐、桌面仍居中）；胶囊搜索框 44px；类型筛选收进底部 Sheet；推荐卡 / 结果行精简为 **图标 + 类型·时间 + 标题 + 摘要一行**（facets / 命中字段 / 语义分 / 标签 / 引用行 / 大缩略图 / 打开文字按钮收进桌面或换箭头）；空态与结果态共址锚点保持不变 | `mobile-06-search.png` |
| 日历 | Large Title「日历」；手机默认 **月历紧凑档**：7 列等宽、日期数字居中、当日有对象显示最多 4 个**对象色点**（与日历对象色同源）、今日实心强调圆；点日期从**底部 Sheet** 看当日清单（分组 + 状态 + 时间 + 关闭）；图例与长说明手机隐藏；「周」保留 3 日时间轴次级档 | `mobile-07-calendar.png` / `mobile-07b-calendar-sheet.png` |
| 联系人 | Large Title「联系人」+ 计数；卡片行保留头像 + 姓名 + 生日倒计时 + 分类 / 电话 / 组织（字号跟随移动端 token） | `mobile-08-contact.png` |
| 设置 | Large Title「设置」；`data-settings-root` iOS 分组：小号分组标题 + 圆角卡片 + 内缩分隔线；所有开关转 iOS 51×31 开关；长说明 2 行 clamp；外部服务 / 语义召回 / OCR 面板保持功能完整、仅跟随手机样式（卡片圆角 + 10px 按钮圆角 + 44 高）；无 composer（main 级整页滚动） | `mobile-09-settings.png`（+ 参考滚动态 settings 局部） |
| 灵感图谱 | 手机选「图谱」**降级为精简列表**（标题 + 时间 + 成熟度 + 正文一行，附一行说明「移动端以列表呈现…」），不加载 Cytoscape canvas；桌面仍为完整图谱。列表视图同步精简（触发场景 / 标签收进详情） | `mobile-10-idea-graph.png` |
| 历史 / 更多 | 历史页跟随移动端字号与行距（main 级滚动）；「更多」页补齐待确认入口、Tab 文案 11px、安全区适配 | `mobile-11-history.png` / `mobile-12-more.png` |

## 4. 自查结果（390×844，实测）

| 页面 | 横向溢出 | 文档宽 / 视口宽 | composer 底 / Tab Bar 顶 | 固定区滚动稳定 | 结论 |
| --- | --- | --- | --- | --- | --- |
| 首页 | 无 | 390 / 390 | 776 / 792（不遮挡） | —（一页不滚动） | 通过 |
| 待办 | 无 | 390 / 390 | 764 / 792 | 标题 top=16 滚动后不变 | 通过 |
| 笔记 | 无 | 390 / 390 | 764 / 792 | 标题 top=16 不变 | 通过 |
| 笔记详情 | 无 | 390 / 390 | 764 / 792 | 返回栏 top=16，正文滚动 400px 后不变 | 通过 |
| 检索 | 无 | 390 / 390 | 776 / 792 | 标题 / 输入框 / 筛选按钮同址常驻 | 通过 |
| 日历 | 无 | 390 / 390 | 无 composer | 月份导航固定，Sheet 内滚动 | 通过 |
| 联系人 | 无 | 390 / 390 | 764 / 792 | 标题 top=16 不变 | 通过 |
| 设置 | 无 | 390 / 390 | 无 composer | main 级整页滚动（契约允许） | 通过 |
| 灵感图谱 | 无 | 390 / 390 | 764 / 792 | 标题 top=16 不变 | 通过 |

补充实测：

- **360×800 / 430×932**：待办 / 检索 / 日历 `document.documentElement.scrollWidth === innerWidth`（无横向溢出）。
- **触摸目标**：手机断点兜底规则 + 新增 Sheet 按钮/选项实测 ≥44 高；Tab Bar 每项约 78×52（5 等分）。
- **iOS 开关**：实测 `[data-settings-root] input[type=checkbox]` computed `51×31`、`appearance: none`。
- **桌面端回归**：1440×900 下首页 / 待办（表格 + 列配置）/ 检索（3 列推荐卡 + scope bar）与基线一致；
  `MobileTabBar` / `[data-mobile-page-title]` 在桌面 `display: none`，移动端样式全部位于 `@media (max-width: 767px)` 或 `md:hidden`。
- **表单输入**：手机断点下 `input/textarea/select` 统一 17px（防 iOS 聚焦放大）；CaptureComposer 镜像层同档。
- **自动化回归**：新增 `src/utils/uiMobile.test.ts`（9 条源码级不变量）；`pnpm check`（`tsc --noEmit` + 全量单测 + `vite build`）全绿。

## 5. 遗留项 / 需 Owner 决定

1. **表格列配置在手机端不可见**：`ObjectTable` 在 `<md` 隐藏，全部对象页默认走「精选卡片」方案（已默认隐藏非核心列）。
   若仍希望手机保留「列配置」入口（例如卡片字段开关），需要单独设计一个移动端字段配置入口。
2. **资料卡视图（笔记卡片 / 灵感看板 / 任务看板）**：本次只精简了默认的列表降级行；卡片 / 看板视图在手机端仍保留完整卡片信息，
   若要更彻底克制，可考虑手机端隐藏卡片视图或进一步裁剪卡片字段。
3. **周视图时间轴**：手机仍为 3 日时间轴（原有逻辑），本次只把默认档位改为月历并把月历做成紧凑色点 + 底部 Sheet；周视图本身未重做。
4. **设置深层面板**：外部服务 / 语义召回 / OCR / AI 调试日志的交互结构未变（仅手机样式与开关风格统一，长说明 2 行 clamp）；
   若要把设置页做到完全「普通用户向」，建议下一轮针对文案与面板信息架构单独收敛。
5. **首页「今天要处理的」长标题**：390 宽度下正文 17px + 类型徽标 + 截止 + 主动作按钮同排，超长标题会截断（保持单行不换行，避免撑高首屏）；
   如需完整标题可改为两行或去掉类型徽标，需 Owner 定。
6. **真机验证**：本次验收为 Chromium 设备模拟（390×844 / 360×800 / 430×932），未在实体 iPhone Safari 上验证
   `env(safe-area-inset-*)`、软键盘 `100dvh + --keyboard-inset` 与 `backdrop-filter` 的实际表现；建议 Owner 真机复核一次。
7. **灵感图谱降级形态**：手机端目前直接降级为列表（不加载 Cytoscape）；若 Owner 希望手机上仍有「简化图谱」，
   需另立任务（例如少量节点 + 无交互力导向 / 静态关系图）。
