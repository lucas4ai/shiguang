# 拾光 · 移动端适配验收（Apple HIG · R14 首版 + R15 再收紧一档）

> 范围：`< 768px` 手机断点（主基准 iPhone 竖屏 **390×844**，兼顾 360×800 / 430×932）。
> 基线：`main = 2b49768`（含 R1–R14）；本次 R15 = Owner 反馈「移动端组件整体还是偏大」→ 全站再收紧一档 +
> 底部导航改为 **记录 / 检索 / 日历 / 对象** 4 项（对象 Tab 进入对象类型总览页）。桌面端（≥1024）与平板中间档（768–1023）布局/行为不变。
> 零新依赖；无后端 / API 改动；`pnpm check` 全绿（1306 tests / 0 fail）。
> 验收环境：独立 `tsx server.ts`（端口 3230，数据目录为 `~/.shiguang/data` 的一次性副本），
> `orca browser viewport --width 390 --height 844 --mobile` 与 `--width 360 --height 800 --mobile` 设备模拟逐页截图。
>
> **R15 前后对比截图目录**：`docs/design/ui-mobile-shots-compact/`
> （`before-390-*.png` / `after-390-*.png` / `before-360-*.png` / `after-360-*.png`，共 42 张；
> R14 首版验收截图保留在 `docs/design/ui-mobile-shots/`）。

## 1. 移动端导航方案（Owner 2026-12-29 定稿）

底部 Tab Bar（Apple HIG Tab Bar）只保留 **4 项**，顺序固定：

| Tab | 目标视图 | 说明 |
| --- | --- | --- |
| 记录 | `capture` | 首页 / 三秒面板 + 底部输入框 |
| 检索 | `search` | Apple HIG Search 入口（搜索框常驻锚点） |
| 日历 | `calendar` | 全 app 日历（月历紧凑档 + 日期底部 Sheet） |
| 对象 | `objects` | **对象类型总览页**（取代旧「待办」Tab 与「更多」页） |

「对象」总览页（手机专属，`data-mobile-objects-overview`）：

- **对象类型**分组：待办 / 笔记 / 视觉 / 灵感 / 任务 / 剪藏 / 账单 / 日程 / 联系人 / 自定义配方（图标 + 名称 + 数量 + ›），点进去进入具体对象页；
  右上角 `+` 仍为新建对象入口。
- **收件箱**分组：待确认（`data-mobile-objects-tool="pending"`，带待处理数）—— 修复了旧版手机端日历 / 待确认不可达的问题。
- **工具**分组：历史 / 回收站（带数量）/ 设置 / 快捷键。
- 进入任意对象类型页或工具页时，底部「对象」Tab 保持高亮（父级归属）；底部 4 个 Tab 中「对象」不显示总对象数徽标（避免拥挤）。

导航取舍：

- 旧 `MobileMorePage` 已删除（`src/components/MobileMorePage.tsx` 移除）；原「更多」里的入口全部并入对象总览页，
  不再需要额外的全屏二级菜单；桌面 `ProgressiveSidebar` 与对象浏览器原样保留（`hidden md:block`）。
- 桌面端对象页（`data-desktop-objects-browser`）与移动端对象总览页并存、互不渲染（`md:hidden` / `hidden md:block`）。

## 2. R15 尺寸表（手机 vs 桌面 / R14 vs R15）

### 2.1 排版（`src/index.css` 仅 `<768px` 覆盖 token）

| Token | 桌面（不变） | R14 | **R15** | HIG 语义 |
| --- | --- | --- | --- | --- |
| `--text-meta` / `--sg-text-meta` | 12/16 | 13/18 | **12/16** | Footnote（辅助信息、时间戳） |
| `--text-body` / `--sg-text-body` | 13/20 | 15/22 | **14/20** | Subhead（列表正文 / 摘要） |
| `--text-title` / `--sg-text-title` | 15/22 | 17/24 | **15/21** | Headline（行标题） |
| `--text-strong` | 16/24 | 17/24 | **16/22** | Body（输入框 / 强调正文） |
| `--text-reading` | 16/28 | 17/29 | **16/26** | 长文阅读正文 |
| `--text-section` | 17/24 | 20/26 | **18/24** | Title 3 |
| `--text-display` | 22/30 | 28/34 | **24/30** | Title 1（详情标题） |
| `--text-hero` / `.sg-large-title` | 28/36 | 34/40 | **28/34**（滚动收起 **20/26**） | Large Title |
| 输入控件 `font-size` | 原样 | 17px | **16px** | 防 iOS 聚焦自动放大（≥16） |
| Tab Bar 标签 / 徽标 | 原样 | 11/13 | **10/12**（徽标 10/14） | Tab Bar 标签档 |

- `CaptureComposer` 的 textarea 与 `@` 引用镜像层共用 `text-strong`（16px），覆盖后仍逐像素同档，不破坏 `object-ui-contract §4.5` 度量铁律。
- 对象页大字标题在滚动内容 >8px 后切换为紧凑标题（`.sg-large-title--compact` 20/26 + icon 16px），标题始终留在固定区不滚走；
  首页 / 设置 / 日历 / 检索 / 对象总览为 28/34 Large Title（与固定区铁律兼容）。

### 2.2 控件 / 间距 / 组件尺寸（R14 → R15）

| 项 | R14 | **R15** |
| --- | --- | --- |
| 底部 Tab Bar | ~52px 高（56 最小 + 图标 22 + 标签 11） | **45px**（按钮 44 最小 + 图标 20 + 标签 10；CSS 浮层偏移 `3rem`） |
| Large Title（对象页 / 首页 / 设置 / 日历 / 检索） | 34/40 | **28/34**；对象页滚动收 **20/26** |
| 普通按钮 / 图标按钮最小触摸目标 | 44×44 | **40×40** |
| 关键操作触摸目标 | 44×44 | **44×44**（Tab Bar 项、发送键、Sheet「应用」、弹窗提交键） |
| 分段控件 / tablist / `aria-pressed` 最小宽 | 44 | **40**（`.h-11` 按钮高 44→40） |
| 列表行高（`[data-object-row]` 等） | 56 | **44**（待办 / 笔记 / 灵感实际 48–53） |
| 待办手机行 | min-h-14（56）+ py-2 | **min-h-12（48）+ py-1.5**；分组间距 12→8 |
| 笔记 / 灵感手机行 | min-h-[64px] + py-2.5 | **min-h-[52px] + py-2** |
| 账单 / 日程 / 任务 / 剪藏 / 联系人 / 自定义手机卡 | py-2 / py-2.5 | 上下内边距 **6px** |
| 卡片 / 分组卡片 | 圆角 12，内边距 12–16 | 圆角 12，内边距 **10–12**（设置卡片 10px 圆角 + 10/12 padding） |
| 搜索胶囊字段 `.sg-search-field` | 44px | **40px** |
| Composer 圆角 / 首页输入区 / 底部条 | 16 / 3.5rem / 84px | **14 / 3rem / 76px** |
| Composer 工具条按钮 | 44×44 | **40×40**（发送键仍 44×44） |
| 快捷推荐 chips | 视觉 32 + 44 热区 | 保持 32 + 44 热区（主快捷入口，未缩小热区） |
| 筛选 chip（已生效条件） | px-2 py-0.5 text 12 | 随 meta 12/16 自动收紧（未增高度） |
| MobileSheet | 顶圆角 20 / 86dvh / 拖拽条 36×5 / 头部 px-4 | **顶圆角 16 / 82dvh / 拖拽条 32×4 / 头部 px-3 py-0.5~1.5 / 底部安全区 8** |
| MobileSheet 选项行 | min-h-12（48）+ py-2 | **min-h-11 + py-1.5（实际 40 高，通用兜底）** |
| 设置页 iOS 开关 | 51×31（旋钮 27） | **44×26（旋钮 22）**；开关行 44→**40** 高 |
| 设置卡片操作按钮 | 圆角 10 | **圆角 8**（高 40） |
| 日历月历格 | min-h 54 / 日期按钮 36 / 色点 6px | **min-h 46 / 日期按钮 32（触摸 40）/ 色点 4px** |
| 日历网格间距 / 星期表头 | gap 2 / h-6 | **gap 0 / h-5**；月份「本月 N 项」手机隐藏 |
| 详情返回栏 | 返回按钮 44 / 底距 8 / 内容顶距 8 | **返回按钮 40 / 底距 6 / 内容顶距 6** |
| 新建对象弹窗（手机 page-sheet） | 92dvh / 顶圆角 20 / 头部 px-4 pt-2 pb-3 / 内容 px-4 py-4 | **90dvh / 顶圆角 16 / 头部 px-3 pt-1.5 pb-2 / 内容 px-3 py-3** |
| 检索页底部留白（fixed composer） | pb-32（128） | **手机 pb-44（176）** / 桌面 `md:pb-32` |

## 3. 逐页改动与前后对比（390×844 / 360×800）

截图：`docs/design/ui-mobile-shots-compact/{before,after}-{390,360}-*.png`（另：`after-390-objects.png` / `after-360-objects.png` 为新增对象总览页；
`after-390-filter-sheet.png` / `after-390-calendar-sheet.png` 为紧凑 Sheet）。

| 页面 | 手机端 R15 改动 | 密度变化（390×844） | 对比截图 |
| --- | --- | --- | --- |
| 首页 capture | Large Title「记录」34→28；三秒面板行 py-1.5→py-1、间距收紧；composer 圆角 16→14、输入区 3.5rem→3rem（底部条 84→76）；Tab Bar 45px | 首屏多出约 14px 内容高度；Tab 区高度 −13% | `before/after-390-home`、`before/after-360-home` |
| 对象总览页（新） | 对象类型（待办/笔记/视觉/灵感/任务/剪藏/账单/日程/联系人/自定义）+ 收件箱（待确认）+ 工具（历史/回收站/设置/快捷键）；行 44 高、圆角分组列表；右上 `+` 新建；进入子页时「对象」Tab 保持高亮 | 一屏展示全部 9 内置类型 + 收件箱 + 4 工具行 | `after-390-objects`、`after-360-objects` |
| 待办列表 | 行 min-h 56→48、py-2→1.5；分组间距 12→8、分组标题 13→12；标签 mt-1→0.5；标题 17→15 | 完整行 **6 → 7 行**（全部 7 条一屏可见，+17%）；内容区可用高度约 +10% | `before/after-390-todo`、`before/after-360-todo` |
| 笔记列表 | 行 64→52、px-3.5→3、py-2.5→2；标题 17→15、摘要/时间 13→12；保留「标题 + 摘要一行 + 时间」 | 行高 **−19%**；同屏可多容纳约 2 行 | `before/after-390-notes`、`before/after-360-notes` |
| 笔记详情 | 标题 28→24；正文 17→16/26；返回栏按钮 44→40、底距 6；正文顶距 6；meta 仍只留状态 + 标签 + 字数/更新 | 首屏正文起点上移约 16px | `before/after-390-detail`、`before/after-360-detail` |
| 新建对象 | page-sheet 92→90dvh、顶圆角 20→16、头部/内容/底部内边距各收 4px；类型胶囊横滚单行、chip padding 收小；输入 16px | 同屏多露出字段约 1 行 | `before/after-390-create`、`before/after-360-create` |
| 检索 | 标题 34→28；搜索框 44→40；筛选按钮 40 高、筛选 Sheet 紧凑（圆角 16、选项行 44、应用键 44）；推荐卡 p-3→2.5、gap 3.5→2.5、图标 36→32；结果行 py-3→py-2.5、gap-3→2.5；底部留白 176 | 推荐卡可见 **3.5 → 4.5 张（约 +28%）** | `before/after-390-search`、`before/after-360-search`、`after-390-filter-sheet` |
| 日历 | 标题 34→28；月历格 54→46、日期按钮 36→32（触摸 40）、色点 6→4、网格 gap 2→0、星期表头 24→20；月份导航 padding 收小、手机隐藏「本月 N 项」；当日清单 Sheet 顶圆角 16 / 拖拽条 32×4 | 月网格高度 **324 → 276（−15%）**，月份切换与网格更贴紧凑 | `before/after-390-calendar`、`before/after-360-calendar`、`after-390-calendar-sheet` |
| 设置 | 标题 34→28；卡片圆角 12→10、padding 12→10/12；开关 51×31→44×26、开关行 44→40；按钮圆角 10→8、高 44→40 | 首屏由「已自愈」推进到「数据目录」行（多露出约 1.5 行健康指标） | `before/after-390-settings`、`before/after-360-settings` |
| 联系人 | 标题 34→28；卡片 py 6px、头像/姓名/电话跟随字号（14/12）；列表更紧凑 | 3 张联系卡高度约 −15% | `before/after-390-contact`、`before/after-360-contact` |
| 灵感图谱 | 手机仍降级为精简列表；行 64→52、标题 17→15、正文/成熟度 13→12 | 行高 −19%；同屏约多 1–2 行 | `before/after-390-idea-graph`、`before/after-360-idea-graph` |

## 4. 自查结果（实测）

### 4.1 390×844

| 页面 | 横向溢出 | 文档宽 / 视口宽 | Tab Bar 顶 / 高 | composer 底 → 顶（不遮挡） | 固定区 / 收起 | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| 首页 | 无 | 390 / 390 | 799 / 45 | 723 ≤ 799 | 一页不滚动 | 通过 |
| 对象总览 | 无 | 390 / 390 | 799 / 45 | 无 composer | main 级整页滚动 | 通过 |
| 待办 | 无 | 390 / 390 | 799 / 45 | 771 ≤ 799 | 滚动后标题 28→20（实测 compact `20px`，标题 top 固定 16） | 通过 |
| 笔记 | 无 | 390 / 390 | 799 / 45 | 764→771 ≤ 799 | 同左 | 通过 |
| 笔记详情 | 无 | 390 / 390 | 799 / 45 | 764→771 ≤ 799 | 返回栏 top=16，正文滚动 400px 不变 | 通过 |
| 检索 | 无 | 390 / 390 | 799 / 45 | 784 ≤ 799 | 标题 / 输入框 / 筛选按钮同址常驻；滑到底最后结果 623 < composer top 688（不遮挡） | 通过 |
| 日历 | 无 | 390 / 390 | 799 / 45 | 无 composer | 月份导航固定，Sheet 内滚动（Sheet 367px 高，top 477） | 通过 |
| 联系人 | 无 | 390 / 390 | 799 / 45 | 764→771 ≤ 799 | 标题 top=16 不变 | 通过 |
| 设置 | 无 | 390 / 390 | 799 / 45 | 无 composer | main 级整页滚动（契约允许） | 通过 |
| 灵感图谱 | 无 | 390 / 390 | 799 / 45 | 764→771 ≤ 799 | 标题 top=16 不变 | 通过 |

### 4.2 360×800 / 430×932

- 360×800：首页 / 检索 / 日历 / 对象总览 / 待办 / 笔记 / 设置 `document.documentElement.scrollWidth === 360`（无横向溢出）；
  composer 底 701 / 740 / 727 ≤ Tab Bar 顶 755（不遮挡）。
- 430×932：检索 `scrollWidth === 430`；composer 底 872 ≤ Tab Bar 顶 887。

### 4.3 组件级

- **触摸目标**：普通按钮 / 图标按钮 / 分段控件 / 列表行 ≥40×40；Tab Bar 项 44 高（4 等分约 97×44）、发送键 44×44、
  Sheet「应用」44（实测 filter sheet applyH=40 → 补规则后实测 44）、弹窗提交键 44。
- **MobileSheet**：实测圆角 `16px 16px 0 0`、筛选 Sheet 高约 322px（R14 时为 448px）、应用键高 44（实测）、类型筛选选项行 40 高。
- **iOS 开关**：`[data-settings-root] input[type=checkbox]` computed `44×26`、`appearance: none`。
- **输入框**：手机断点下 `input/textarea/select` computed `16px`（CaptureComposer 镜像层同 16px）。
- **桌面端回归**：1440×900 下对象页 `data-desktop-objects-browser` 为 `block`、`data-mobile-objects-overview` 为 `none`、`MobileTabBar` 为 `none`；
  首页 / 待办 / 检索 / 设置与基线一致（移动端样式全部位于 `@media (max-width: 767px)` 或 `md:hidden`）。
- **自动化回归**：`src/utils/uiMobile.test.ts`（10 条源码级不变量，锁 R15 token / 触摸目标 / 4 Tab 导航 / 对象总览 /
  Large Title 收起 / 列表行高 / Sheet / 日历 / 开关 44×26）；`src/utils/mobileNav.test.ts` 更新为 4 Tab 顺序与父级归属；
  全量 `pnpm check`（`tsc --noEmit` + 1306 条单测 + `vite build`）全绿。

## 5. 遗留项 / 需 Owner 决定

1. **表格列配置在手机端不可见**：`ObjectTable` 在 `<md` 隐藏，全部对象页默认走「精选卡片」方案（已默认隐藏非核心列）。
   若仍希望手机保留「列配置」入口，需要单独设计一个移动端字段配置入口（属功能增量）。
2. **快捷推荐 chips 未缩小**：仍为视觉 32px + 44px 热区（主快捷入口，误触风险高）；若 Owner 希望视觉再小到 28px，
   可在保持 40+ 热区的前提下再收（需同步 R10/R12 回归断言）。
3. **资料卡视图 / 看板视图**：本次只进一步收紧了默认列表降级行；卡片 / 看板视图在手机端仍保留完整卡片信息。
4. **周视图时间轴**：手机仍为 3 日时间轴（默认档位为紧凑月历）；周视图本身未重做。
5. **设置深层面板**：外部服务 / 语义召回 / OCR / AI 调试日志的交互结构未变（仅手机样式与紧凑开关统一，长说明 2 行 clamp）；
   完全「普通用户向」的文案与信息架构收敛建议单列一轮。
6. **真机验证**：本次验收仍为 Chromium 设备模拟（390×844 / 360×800 / 430×932），未在实体 iPhone Safari 上验证
   `env(safe-area-inset-*)`、软键盘 `100dvh + --keyboard-inset` 与 `backdrop-filter` 的实际表现；建议 Owner 真机复核。
7. **灵感图谱降级形态**：手机端仍降级为列表（不加载 Cytoscape）；如需「简化图谱」需另立任务。
8. **首页空态居中 vs 收紧后留白**：首页 `main` 维持 `items-center justify-center`（契约：空态/事实列居中），
   内容收紧后上下留白变大；若希望首页标题更靠上可改 `justify-start`（涉及 §4.4 D1 措辞，需 Owner 确认）。
