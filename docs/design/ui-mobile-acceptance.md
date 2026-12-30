# 拾光 · 移动端适配验收（Apple HIG · R14 首版 → R15 → R16/R17 小屏原生尺寸 + 统一尺寸规范）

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
>
> **R16/R17（最新）前后对比与桌面截图目录**：`docs/design/ui-mobile-shots-r16/` —— 58 张：
> `before-390/360-*.png`（R15+bbeec2d 基线）与 `after-390/360-*.png`（R16+R17，11 页 + 键盘态），
> `after-390-home-keyboard.png` / `after-390-todo-keyboard.png` / `after-360-*-keyboard.png`（键盘态模拟），
> `after-390-result-card.png` / `after-390-result-card-expanded.png`（AI 结果卡片），
> `after-390-filter-sheet.png` / `after-390-calendar-sheet.png`，
> `desktop-1440-{home,search,calendar,settings,objects,result-error}.png`（桌面 1440×900 复核）。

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


---

# R16/R17 追加验收（Owner 2026-12-29 二次/三次反馈）

> 基线：`main = bbeec2d`（含 R15 + 完成反馈 r13，已 merge 进本分支）。
> 验收环境：独立 `tsx server.ts`（端口 3230，数据目录 `~/.shiguang/data` 副本）；`orca browser` 设备模拟
> 390×844 / 360×800（移动）与 1440×900（桌面）。`pnpm check` 全绿（1338 tests / 1319 pass / 0 fail / 19 skipped）。
> **R16/R17 前后对比截图**：`docs/design/ui-mobile-shots-r16/`（58 张，见上）。

## R16/R17-1. 尺寸变化（R15 → 当前）

| 项 | R15 | **R16/R17** | 说明 |
| --- | --- | --- | --- |
| 对象类型页页内标题 | Large Title「待办」等（28/34，滚动收 20/26） | **移除** | 固定区首行直接是紧凑工具栏（36 视觉）；对象名改由底部「对象」Tab 位置显示（如「待办」）并保持高亮，回对象总览恢复「对象」 |
| 底部 Tab Bar | 45px（按钮 44 + 图标 20 + 标签 10） | **41px**（按钮 40 + 图标 18 `--sg-icon-lg` + 标签 10） | 4 项等分；进入对象类型页时「对象」位置换成当前对象图标 + 名称；工具页仍显示「对象」 |
| 视图切换器（分段控件） | 44→40 高、左对齐占整行高 | **轨道 36（2px padding + 段高 32）/ 段 min-width 40 / 图标 12 / 字号 12** | 热区用 `::after` 扩到 40（`inset:-4px -1px`）；`UnderlineTabBar` 统一加 `.sg-segment` / `.sg-segment__item`，桌面仍 28 高不变 |
| 对象页工具栏按钮 / 新建 CTA / ListTools / 域筛选 trigger / 详情操作键 / 返回键 | 40 视觉 + 40 热区 | **36 视觉 + 40 热区**（`::after inset:-2px`） | 工具栏左侧占位 div 同步 36；工具栏 pb 6 |
| 列表行 | 待办 48–53；笔记/灵感 52 | **待办 48–54（min-h-11 + py-1）；笔记/灵感 48（min-h-[48px] + py-1.5）** | 分组头 12/16 pb 2；分组间距 6 |
| 标签 chip `.sg-tag` | 行高 20px | **行高 16px、padding 0 0.35rem、gap 0.2rem** | 12 号字保持不变 |
| 筛选 chip（已生效条件） | gap 6、px 8 | **gap 4、padding 0 6px**；chip 内关闭按钮 20×20 | 收窄高度不增加额外行 |
| 其他对象卡片（账单/日程/任务/剪藏/联系人/自定义） | py 6 | **py 4** | 卡片更薄 |
| Composer（首页 full） | 圆角 16 / textarea 3rem / 卡片 84 | **圆角 12 / textarea 2.5rem / textarea display:block** | 首页输入框高度约 −14px |
| Composer（类型/详情 bottom） | 圆角 14 / 卡片 76 / 输入区 py 4+2 | **圆角 12 / 卡片 64（实测 70）/ 输入区 pt 2 pb 0 / 工具栏 pb 2** | 输入 16px；发送/语音 44/40 → **34 视觉 + 40 热区（::after inset:-3px）**；工具条按钮 min 34 |
| Composer 与 Tab Bar 间距 | 18px（main pb-3 12 + safe-bottom 6） | **4px**（App main `max-md:pb-0`、`.sg-safe-bottom` 4、home composer 4） | 更贴近底部；搜索 fixed composer `bottom = Tab 41 + 4px` |
| 详情返回栏 / 滚动区 | 返回键 40 / 栏 pb 6 / 滚动 pt 6 pb 16 | **返回键 36 视觉 + 40 热区 / 栏 pb 4 / 滚动 pt 4 pb 16** | 正文起点更靠上 |
| 日历 | 格 46 / 色点 4px / 表头 20 / 月份 nav p 4 | **格 44 / 色点 3px / 表头 16 / nav p 2 / 网格 gap 0 / root space-y 8** | 默认紧凑月历；`今天` 按钮 40 触摸 |
| MobileSheet | 顶圆角 16 / 82dvh / 拖拽条 32×4 / 头部 px 12 py 0.5~1.5 / 底部 pt 8 | **顶圆角 14 / 78dvh / 拖拽条 28×3 / 头部 px 10 pb 4 / 内容 px 10 / 底部 pt 6** | 选项行 40 高；应用键 40（统一 ≥40） |
| 新建对象弹窗 | 90dvh / 顶圆角 16 / 头部 px 12 pt 6 pb 8 / 内容 px 12 py 12 | **88dvh / 顶圆角 14 / 头部 px 10 pt 4 pb 6 / 内容 px 10 py 10** | 输入仍 16px 防缩放 |
| 对象总览页行 | min-h 44 + py 6 ×14 行 | **min-h 40 + py 4**，分组间距 12→8、组标题 pb 2 | 一屏可容纳全部类型 + 收件箱 + 工具 |
| 首页 / 四页 Large Title | 28/34（对象页可收 20） | 保留 28/34（首页/检索/日历/设置/对象总览）；对象页标题已移除 | 与固定区铁律一致 |
| 设置页 | 卡片 p 12 / 分组间距 20 / 按钮 40 / 开关 44×26 | **卡片 `sg-card-pad`（PC 12 / 手机 10） / 分组栈 `--sg-section-gap`（PC 12 / 手机 8） / 卡片内按钮 36 视觉 + 40 热区 / 开关 44×26、开关行 36** | 深层面板功能不变 |
| 结果条（ToastCard，桌面+手机共用） | 多行排版：headline + 分组 + 每行「查看/拒绝」+ 两个「拒绝」+「剩余 Ns 可拒绝」+ 结果条内 30s 长提示（约 200–400px） | **默认一行摘要 12/16 + 行内 3 个小图标（30 视觉 + 40 热区：查看/撤销/反馈）+ 2px 细进度条 + `29s` 小字；卡片约 80px（含进度）**；点开展开详情（139px）+ 一行脚注「30s 内可整批撤销，过期自动接受；原件已保存，可回溯。」；全卡仅 1 个撤销入口 | 见 R17-A；错误/普通通知同样单行摘要 + 展开；桌面宽 380、手机左右 4px 边距 |

## R16/R17-2. 导航 / 对象名提示（Owner 反馈 2）

- 对象类型页（待办/笔记/视觉/灵感/任务/剪藏/账单/日程/联系人/自定义）**不再渲染 `[data-mobile-page-title]` / Large Title**：
  `ObjectPageShell` 移除移动端标题块与滚动收起逻辑，首行即固定工具栏（分段视图切换 + 筛选 + 新建）。
- 底部 `MobileTabBar` 的「对象」位置：进入对象类型页（`activeId` 命中 `objects` 的 children）时显示该子项图标 + 名称
  （如「待办」「笔记」），并保持 `aria-selected=true`；回到对象总览（`objects`）或工具页（待确认/历史/回收站/设置）显示「对象」。
  实测：`data-mobile-tab-label` = `记录/检索/日历/待办`，`objects` tab `aria-selected=true`，`[data-object-page-shell] [data-mobile-page-title]` 数量 0。
- 桌面端导航 / 对象浏览器不变（`data-desktop-objects-browser` 仍 `hidden md:block`；`MobileTabBar` 在桌面 `display:none`）。

## R16/R17-3. 键盘弹出 / 输入聚焦（Owner 追加 B）

- `useMobileKeyboard` 新增 `shouldKeyboardChromeCollapse({viewportWidth, editableFocused, keyboardInset})`：
  仅手机（<768）在「可输入焦点聚焦」或 `--keyboard-inset > 0` 时给 `<html>` 写 `data-keyboard-open="true"`；桌面永不设置；
  失焦 / 键盘收起即移除。键盘高度仍由 visualViewport 公式计算（`innerHeight − (vv.height + vv.offsetTop)`，iOS 减安全区）。
- `html[data-keyboard-open='true']` 手机断点 CSS：
  - 隐藏底部 Tab Bar（`display:none`）、完成反馈短条、composer 推荐 chips、首页事实卡片 / 「你随时能问」/ ResultDock / 页内 Large Title；
  - 首页 `main:has([data-home-digest])` 与 `[data-home-digest]` 改为 `justify-content:flex-end`，composer 压到底部；
  - app shell 过渡关闭（`transition:none`），`padding-bottom = --keyboard-inset`（100dvh 固定不重排、不 translate / 不 scrollTo）；
    `.sg-safe-bottom` padding 0 → 所有类型/详情页 composer 作为主列最后成员**紧贴键盘上沿**；
  - 搜索页 fixed composer：`.sg-fixed-bottom { bottom: var(--keyboard-inset) }`；composer 底部圆角 0。
- 模拟验证（orca browser，无真实软键盘，用 focus 事件 + `--keyboard-inset:300px` 模拟；键盘上沿 = 844−300 = 544）：
  - 首页聚焦：`data-keyboard-open=true`、Tab Bar `display:none`、suggestions/title/facts/ResultDock 隐藏、**composer 底边 544 == 键盘上沿 544**（gap 0）；
  - 待办页聚焦：同上，Tab Bar 隐藏、列表区收缩、composer 底部贴 544；失焦后 Tab Bar 恢复 `flex`、composer 回到底部 4px 间隙、`data-keyboard-open` 移除；
  - 全程 `window.scrollY = 0`、shell 高度 844 不变（无整页上推）；输入文字由 React 受控 state 持有，失焦/恢复不清空。
- 截图：`after-390-home-keyboard.png`、`after-390-todo-keyboard.png`、`after-360-home-keyboard.png`、`after-360-todo-keyboard.png`。
- 真机提醒：Chromium 设备模拟无法产生 iOS 原生键盘视口变化；visualViewport 高度计算由既有 `mobileKeyboard.test.ts` 与本次
  `uiR17.test.ts`（纯函数）覆盖，真实键盘仍需 Owner 在 iPhone Safari 复核。

## R16/R17-4. AI 处理结果卡片精简（Owner 追加 A）

- 新增纯函数（`src/components/shared/toastState.ts`）：
  - `compactToastLineText(line)`：`论文查重（截止 12-30 23:59）` → `论文查重 · 截止 12-30 23:59`；
  - `buildToastSummary(toast)`：单对象 `已建待办：论文查重 · 截止 12-30 23:59`；多对象 `新增 2 · 更新 1：待办「论文查重」、账单「OpenAI」 等 3 项`；
    纯文本去掉「已完成 AI 处理：」「（原件已保存，可回溯）」套话、句号折成「 · 」、超 64 字截断。
- `ToastCard` 重排（桌面与手机共用）：默认一行摘要（图标 + 摘要 + 展开箭头 + 行内 3 个小图标 查看/撤销/反馈 + 关闭）+
  rejectable 时 2px 细进度条 + 小字 `Ns`；`data-toast-expand` 展开后才显示完整 headline、分组对象行（仅「查看」）、
  一行脚注与反馈面板。整卡**只有一个撤销入口**（`data-toast-reject` 出现 1 次），移除每行「拒绝」与「剩余 Ns 可拒绝」「结果条内 30s…可整批拒绝」。
  错误 / 普通通知同样单行摘要 + 展开（长文案不占半屏）。
- 无障碍保持：`data-toast-status-region` sr-only `role=status` 播报摘要；剩 5s `data-toast-deadline` 独立 live；
  `role=timer` 倒计时不进 live；Esc 关闭 / 悬浮聚焦暂停 / 反馈面板打开暂停倒计时 / 关闭视为接受保持不变。
- 实测（390×844）：折叠态（含进度条）高 **80px**；展开态 139px；摘要 12/16 单行完整显示「已新建待办「论文查重定稿」」（w=scroll=202px，无截断）；
  小图标 30×30 视觉 + `::after inset:-5px` → 40 热区；桌面 1440 错误提示单行 44px 高，位于右下（`desktop-1440-result-error.png`）。
- 截图：`after-390-result-card.png`（折叠）/ `after-390-result-card-expanded.png`（展开）/ `desktop-1440-result-error.png`。

## R16/R17-5. 统一尺寸规范（Owner 追加 C，桌面 + 手机同一套 token）

- `src/index.css :root` 新增唯一来源 token（与 `src/design/designTokens.ts` 的 `UNIFIED_SIZE_TOKENS` 对齐）：
  - 字重 `--sg-weight-{regular,medium,semibold,bold}` = 400/500/600/700；
  - 间距 `--sg-space-*` = **4 / 6 / 8 / 12 / 16 / 24**（新增 `--sg-space-1-5: 6px`，20/32 收敛进 24）；
  - 圆角 `--sg-radius-*` = 控件 8 / 卡片 12 / 弹层 14 / 胶囊 999；
  - 控件高度 `--sg-control-h: 32px`（PC）/ `--sg-control-h-sm: 28px` / `--sg-touch-min: 40px`；
  - 图标 `--sg-icon-xs/sm/md/lg` = 12/14/16/20（PC）→ 12/12/14/18（手机）；
  - 卡片内边距 `--sg-card-pad` = 12px（PC）/ 10px（手机）；区块间距 `--sg-section-gap` = 12px（PC）/ 8px（手机）；列表行高 `--sg-list-row-h: 44px`。
- 语义工具类：`.sg-card-pad` / `.sg-section-stack` / `.sg-section-gap` / `.sg-text-2xs` / `.sg-icon-xs|sm|md|lg` / `.sg-touch-min`。
- **PC 同步收紧**：App main 垂直内边距 `py-6 → py-4`（24→16）并改用 `OBJECT_SPACING.pagePaddingX/pagePaddingY`；表格单元格
  `px-3 py-2 → px-2 sm:px-3 py-1.5`（水平 12→8/12、垂直 8→6）；`OBJECT_SPACING.cardPadding = 'sg-card-pad'`（16→12）；
  `OBJECT_SPACING.sectionGap = 'sg-section-stack'`（Settings 根 20→12）；`DENSITY.rowPadding = 'px-3 py-2'`（桌面 16→12）；
  `DENSITY.empty` 统一 `px-4 py-6`（桌面 40→24）；`OBJECT_SPACING.headerGap` 12→8；
  Settings / OCR / ExternalServices / FeedbackPanel 共 14 处 `p-3 sm:p-4` 全部替换为 `sg-card-pad`；`text-[10px]` 两处替换为 `sg-text-2xs`。
- 测试/审计（`src/utils/uiR17.test.ts`）：锁定 token 定义与手机降档、`.sg-*` 工具类、`UNIFIED_SIZE_TOKENS` 与 CSS 对齐、
  关键组件（ObjectPageShell / SettingsView / ObjectTable / App / Toast）使用 token class，且关键文件零 `text-[Npx]` / 零 `p-3 sm:p-4` / 零 Tailwind 裸字号。
- 文档：`docs/design/typography.md` 新增「R17-C 统一尺寸规范」令牌表；`docs/object-ui-contract.md` 更新手机必备件描述。

## R16/R17-6. 密度实测与复核结果

### 390×844（移动）

| 页面 | 关键实测 | 相对 R15 变化 | 结论 |
| --- | --- | --- | --- |
| 首页 | Tab 41；composer 70 高、底边 799 vs Tab 顶 803（4px 间隙）；键盘态 composer 底 544 == 键盘上沿 544 | 标题移出后首屏 3 秒面板 + composer 更紧凑；键盘态只留 composer | 通过 |
| 对象总览 | 14 行全部一屏容纳（行 40 + py 4，分组间距 8） | 行高 44→40、组间距 12→8 | 通过 |
| 待办 | 工具栏首行即工具条（无标题）；分段轨道 36/段 32；7 条行高 48–54；首屏可用列表高度约 537→645（**+20%**），叠加行高 54→48–49 → 容量约 **+30%** | 首屏 7 条全部显示且余量更大（R15 已满屏） | 通过 |
| 笔记 | 工具栏 36；7 条行高 48（R15 52）；首屏留白显著 | 行高 −8%，可用高度 +约 20% | 通过 |
| 笔记详情 | 返回栏 36 视觉 + 40 热区；正文起点上移 | 更紧凑 | 通过 |
| 新建对象 | sheet 88dvh / 圆角 14 / 内容 px 10 py 10 | 一屏多露出约 0.5–1 字段 | 通过 |
| 检索 | 标题 28；搜索框 40；筛选按钮 36 视觉+40 热区；推荐卡 p 8 / gap 8；卡高约 −10px；首屏可见 5 张（R15 4.5） | 推荐卡 +约 10% | 通过 |
| 日历 | 格 44（6 行 264，R15 276）；色点 3px；表头 16；nav p 2 | 月网格下方留白更小，整月一屏更从容 | 通过 |
| 联系人 / 设置 / 灵感图谱 | 卡片 py 4；设置卡片 token pad 10、开关 44×26、行 36；灵感行 48 | 同 R16 表 | 通过 |
| 结果卡片 | 折叠 80px（含 2px 进度条 + 29s），展开 139px；1 个撤销入口；摘要 12/16 无截断 | 旧多行卡片约 200–400px → **−60%~−80%** | 通过 |

- 横向溢出：390 / 360 / 430 各页面 `document.documentElement.scrollWidth === innerWidth`（无溢出）。
- 固定区与 composer：类型/详情页 composer 底 799 / 785–799 ≤ Tab 顶 803（4px 间隙），不遮挡；详情返回栏滚动稳定；搜索滑到底最后一条不被 composer 遮挡（留白 pb-40）。
- 键盘态：见 R16/R17-3。

### 1440×900（桌面复核）

- `main` padding 24→16（实测 `padding-top/bottom: 16px`）；`MobileTabBar` `display:none`；`[data-mobile-page-title]` 不参与桌面布局；对象页桌面浏览器 `data-desktop-objects-browser` 为 `block`。
- 截图：`desktop-1440-home.png`、`desktop-1440-search.png`、`desktop-1440-calendar.png`、`desktop-1440-settings.png`、`desktop-1440-objects.png`、`desktop-1440-result-error.png`。
- 结果卡片桌面端与手机共用同一精简卡片（单行摘要 + 展开）；错误提示单行 44px 高。

### 自动化回归

- `src/utils/uiMobile.test.ts`（10 条，R14–R16 手机断点/导航/工具栏/列表/Sheet/日历/开关/对象名提示）；
- `src/utils/uiR17.test.ts`（5 条，追加 A 结果卡片 / B 键盘行为 / C 统一 token 与审计）；
- `src/utils/mobileNav.test.ts`（2 条，4 Tab 顺序与父级归属）；
- `pnpm check`：`tsc --noEmit` + **1338 tests（1319 pass / 19 skipped / 0 fail）** + `vite build` 全绿。

## R16/R17-7. 遗留项 / 需 Owner 决定

1. **真实 iOS 键盘**：本次键盘态用 focus + `--keyboard-inset:300px` 模拟（Chromium 无软键盘）；visualViewport 公式纯函数已测，仍需 iPhone Safari 真机复核（含 `env(safe-area-inset-*)` 与 composer 贴键盘上沿）。
2. **结果卡片在非首页的可见性**：`ResultDock` 只在首页渲染，`ToastHost` 按 `dockToastIds` 隐藏全部 pinned 撤销批次——导致非首页提交产生的 undo 结果条当前不显示（R15 前既有行为，本次仅在首页验收结果卡片）。若希望任意页都可见，可让 `ToastHost` 仅在 `view==='capture'` 时过滤 docked，或全局挂载轻量 ResultDock，需 Owner 确认。
3. **对象页详情 meta / 卡片·看板视图**：仍保留精简后的元信息；卡片/看板视图未进一步裁剪（同 R15 遗留）。
4. **表格列配置**：`ObjectTable` 在 `<md` 隐藏，手机无列配置入口（同 R15 遗留）。
5. **快捷推荐 chips**：仍视觉 32 + 44 热区（未再缩）；如需更紧凑可降至 28/40。
6. **设置深层面面文案**：AI 调试日志 / 偏好 / 语义召回等长说明仍为 2 行 clamp，交互结构未变。
7. **首页留白**：首页 `main` 维持居中（空态/事实列居中）；键盘打开时改用 bottom 对齐，已符合 Orca 行为。

---

# R18 追加验收（接手续做：整理耗时 / Load failed 韧性 / 右侧折叠面板 / 紧凑组件）

> 基线：`main = 74f76d4`（含 r19/r20/r21 修复）已 merge 进分支 `lucas4ai/shiguang-mobile`，冲突保留双方功能。
> 验收环境：独立 `tsx server.ts`（端口 3230，数据为 `~/.shiguang/data` 一次性副本）；`orca browser` 设备模拟
> 390×844 / 360×800（mobile）与 1440×900（桌面）。
> 截图目录：`docs/design/ui-mobile-shots-ingest/`：
> - 改动前：`before-home.png`、`before-home-expanded.png`
> - 改动后：`after-390-home.png` / `after-390-home-expanded.png` / `after-390-home-keyboard.png`、
>   `after-360-home.png` / `after-360-home-expanded.png` / `after-360-home-keyboard.png`、
>   `after-390-todo.png` / `after-390-todo-filter-sheet.png`、
>   `after-desktop-todo-rail-collapsed.png` / `after-desktop-todo-rail-open.png` / `after-desktop-todo-filter-drawer.png`
> `pnpm check` 全绿（**1395 tests / 1376 pass / 19 skipped / 0 fail**）。

## R18-1. 手机端遮挡 / 组件过大（首页待办 + 整理面板）

| 项 | 改动前 | **R18** | 实测（390×844 / 360×800） |
| --- | --- | --- | --- |
| 首页待办行完成动作 | 行尾 `完成` 大文字按钮（min-h-7 + 图标 + 文字），吃掉标题宽度 | 行首紧凑**圆形勾选**：22 视觉 + 透明热区 40（`::after inset:-9px`）；`标记已付`/`查看` 也收为行尾 28 视觉小图标（热区 40） | 行高 44（`min-h-11`）、勾选 22、3 条待办标题完整不截断；`data-home-digest-action="complete"` 保留 |
| 整理指示条（折叠态） | 描边 + `明细` 文字按钮（约 44 高） | 单行：图标 + 摘要 + 右侧小图标展开（36 视觉 + 40 热区），实测高 38 | 390/360 均单行；无横向溢出（`scrollWidth === innerWidth`） |
| 整理面板（展开态） | 每条多行堆叠（预览 + 阶段 + 整段错误 + 大按钮重试/忽略），20 条把首页整屏顶掉（before 截图） | 每条紧凑单行：摘要（截断）· 阶段 · 耗时 + 行内小图标重试/忽略；错误原因弱化为次要小字（默认单行截断，超 24 字可点「详情」展开/收起） | 390：面板 `max-h: min(34dvh,300px)` → 高 287、内容 scrollH 1578 / clientH 286 内部滚动；指示条底 580 < composer 顶 667；事实区为独立滚动盒（底 222 = 指示条顶 222，互不遮挡） |
| 面板条目密度 | 20 条 × ~3 行 | 单行 28 最小高 + 错误弱化行（展开详情时才变 86 高）；`sg-ingest-btn` 28 视觉 + 热区 40 | 360 展开面板高 272、composer 底 755 ≤ 800，页面无横向溢出 |
| 面板自身 / 列表行 | `px-2.5 py-1.5` / `space-y-1` | `px-2 py-1` / `mb-1.5` / `space-y-0.5` / 行 `px-1 py-1` | 与 R17 紧凑 chrome 对齐 |
| 键盘态 | 指示条仍显示，挤占 composer 上方空间 | `<768px` 且 `html[data-keyboard-open='true']` 时 `[data-ingest-indicator]` 隐藏 | 390/360 键盘模拟：TabBar `none`、指示条 `none`、composer 底边 544 / 500 == 键盘上沿；`scrollY = 0` |

## R18-2. 整理耗时记录（每条任务 + 最近 20 条持久化）

- `IngestTask` 新增：`queuedAt`（入队 = `created_at`）、`startedAt`（`begin()` 执行体真正开始时写入）、
  `finishedAt`、`durationMs`、`failureReason`、`attempts`（`restart` +1）；
  同时 `ProcessingRun`（core types）新增 `started_at` / `duration_ms`，`App.tsx` 在 pending / done / failed 三种 run 上写入。
- 文案纯函数：`formatIngestDuration`（`12.4s` / `1m 05s` / `—`）、
  `describeIngestTaskTiming`（进行中 `已用 3.0s` / 失败 `失败 8.1s` / 中断 `中断 4.2s` / 成功 `整理耗时 12.4s`；旧任务无耗时记录时不重复状态词）、
  `describeIngestHistoryTiming`（`整理耗时 12.4s` / `失败 8.1s`）。
- 历史记录 `IngestHistoryEntry`（成功 + 失败均记：preview / scopeKind / status / queuedAt / startedAt / finishedAt /
  durationMs / error）持久化到 localStorage 同一 key（`shiguang_ingest_tasks_v1`，**version: 2** + `tasks` + `history`），
  上限 `MAX_INGEST_HISTORY = 20`；兼容旧版纯数组 / 无 history 数据；刷新 hydrate 后恢复。
- 面板展开态底部「最近整理 N」逐条显示 `preview · 完成/失败 · 整理耗时 12.4s / 失败 8.1s`（`data-ingest-history` /
  `data-ingest-history-timing`）。

## R18-3. Load failed 排查修复（移动网络韧性）

- 新增 `src/services/resilientFetch.ts`（+ 8 条单测）：
  - 超时：`AbortController` 单次尝试 40s（`TRIAGE_REQUEST_TIMEOUT_MS`），超时归一化为 `RequestTimeoutError`；
  - 重试：网络类失败（浏览器 `TypeError: Load failed` / `Failed to fetch` / offline / timeout）与网关 502/503/504
    最多 1 次 800ms 退避重试；外部 signal 取消不重试；`onRetry` 回调写调试日志（`整理请求重试 #N：…`）；
  - 网络切换：发起前 `navigator.onLine === false` 直接抛 `NetworkUnavailableError`（不空等 40s 超时）；
  - 可读错误 `describeRequestFailure`：`Load failed`/`Failed to fetch` → 「网络不稳定，已保留原件可重试」；
    离线 → 「当前无网络，已保留原件可重试」；超时 → 「网络超时，已保留原件可重试」；
    5xx → 「服务暂时不可用（HTTP 503），已保留原件可重试」；业务错误原样返回。
- 接线：`App.tsx` 两处 `/api/ai/triage`（`runAITriageForRaw` 主链路 + `buildScopeContext.triage` 作用域命令/追问链路）
  全部改走 `resilientFetch`（40s / retries=1 / 800ms）；失败时原件（`raw_id`）已在请求前落库，
  `ingestStore` 挂 `rawId` 可重试、不丢数据；失败 catch 也统一走 `describeRequestFailure`。
- 失败 run 记录 `started_at` / `finished_at` / `duration_ms` 与可读 `error_message`，可在历史 / 调试日志排查。

## R18-4. 待办表格右侧折叠（列配置 / 排序）+ 筛选右侧抽屉 + 紧凑控件

- **`ObjectTable` 右侧折叠侧栏（`TableSidePanel`）**：
  - 收起态入口 = 表格右缘窄竖条（`w-7` / 28px，`data-table-side-toggle`，`PanelRightOpen` 图标 + 竖排「表格设置」+ 有排序/隐藏列时显示小圆点）；
  - 展开态 = 表格同一 flex 行右侧侧栏（`w-52`，`data-table-side-panel` / `data-side-open="true"`），表格自动让宽（实测 1440 下侧栏 209px、表格 1101px、重叠 0，不遮表体）；
  - 内容：**排序**（当前规则 + 清除排序 `data-clear-sorting`）/ **列**（勾选显隐、上移/下移、编辑对象字段配置、恢复默认 `data-table-columns-reset`）；
    保留 `data-table-column-config` 锚点；移除旧表头右上角 absolute 控件与列配置 popover（不再依赖表格 `overflow-hidden` 裁剪边界）。
  - 不改表格数据逻辑（TanStack 列状态 / 排序 / 持久化键 `shiguang_columns_*` 不变）。
- **`ListTools` 桌面端筛选 = 右侧抽屉**：`Popover` 新增 `dock="right"` / `dockWidth`（fixed 贴视口右侧全高、内部滚动、保留 portal + Esc/点外关闭 + keepMounted 搜索输入态）；
  实测 1440×900：`data-docked=right`、top 0 / right 1440 / width 304 / height 900、含「收起筛选与排序」按钮（`data-list-tools-collapse`）；
  收起态入口仍是工具条右侧的「筛选」按钮；移动端仍为底部 Sheet（紧凑尺寸不变）。
- **紧凑控件（PC 与手机共用统一尺寸 token）**：
  - `CONTROL_TOKENS.trigger`：桌面仍 `h-7`(28) 对齐 `--sg-control-h-sm`，内边距 `px-2.5 → px-2`、gap `6/8 → 4/6`；
  - `CONTROL_TOKENS.field` `px-2.5 → px-2`；`option` 行高 `sm:h-8 → sm:h-7`、`px-2.5 → px-2`、gap 6；`popover` `p-2 → p-1.5`；
  - `OBJECT_SPACING`：`headerGap/actionGap → gap-1 sm:gap-1.5`（新增 `compactGap`）、`popoverPadding → p-1.5`、`popoverGap → gap-1.5`、`tableHeadY → py-1`；
  - `ObjectPageShell` 工具条 `pb-1.5 sm:pb-2.5 → pb-1 sm:pb-1.5`；筛选条件卡 `p-1.5 → p-1`、添加条件按钮 `px-1.5 py-0.5`；
  - 已生效筛选 chips：`gap-1.5 → gap-1`、chip `px-2 → px-1.5`；`FilterSelect` 标签 `w-10 → w-8`、chevron `14 → 12`；
  - `src/index.css` R18 区段用 `--sg-space-1 / 1-5 / 2` 写工具条 / chips / 抽屉的桌面紧凑规则，与手机断点已有 4/6px 收紧一致；
  - 新增 `.sg-dock-right`（右侧滑入 + 减少动效尊重）、`.sg-side-collapse`（24 视觉 + 40 热区）、`.sg-mini-btn`（20 列重排键）、`.sg-table-rail-label`（竖排）。

## R18-5. 自动化回归

- `src/utils/uiR18.test.ts`（5 条）：首页完成小按钮 + CSS 热区；整理面板紧凑单行 / 错误折叠 / 限高滚动 / 历史耗时 / 键盘隐藏；
  耗时字段 + v2 持久化 + 历史上限；resilientFetch 接线与可读错误；ObjectTable 右侧折叠面板 + ListTools 右侧抽屉 + 紧凑 token。
- `src/services/resilientFetch.test.ts`（8 条）：Load failed / 离线 / 超时 / 503 重试 / 外部 abort 不重试。
- `src/features/ingest/ingestStore.test.ts`：追加 3 条（耗时字段 + 历史 + 文案边界）。
- 更新锁定断言：`uiR10.test.ts` / `uiR12Table.test.ts`（列配置由 popover 改为右侧折叠侧栏，仍禁 absolute 浮层）、
  `uiMobile.test.ts`（工具条 `pb-1 sm:pb-1.5`）。
- `pnpm check`：`tsc --noEmit` + **1395 tests（1376 pass / 19 skipped / 0 fail）** + `vite build` 全绿。

## R18-6. 遗留项

1. **旧任务耗时缺失**：R18 之前已存在的「未完成整理」条目（含刷新中断）没有 `durationMs`，面板只显示阶段标签（不显示耗时）；
   新提交 / 重试后的任务会记录完整 `queued/started/finished/duration_ms`。
2. **真机键盘**：键盘态截图仍为设备模拟（focus + `--keyboard-inset:300px`），实体 iPhone Safari 的 `visualViewport` /
   安全区行为仍需 Owner 真机复核（同 R17 遗留）。
3. **右侧折叠面板范围**：`ObjectTable` 在 `<md` 隐藏（手机走卡片列表），右侧折叠侧栏为桌面端能力；手机端筛选仍为底部 Sheet，
   工具条 / 筛选条 / chips 紧凑尺寸 PC 与手机共用同一套 token。待办分组视图仅在首组表格显示列配置入口（沿用
   `configurable={group.key === firstGroupKey}` 单入口设计），如需每组都有侧栏可再开。
4. **右侧抽屉遮挡**：筛选右侧抽屉为 overlay（fixed right 304px 全高），展开时覆盖表格右缘，关闭（Esc / 点外 / 收起按钮）即恢复；
   列配置 / 排序侧栏是流内占宽不遮挡。若 Owner 希望筛选也改为推挤布局，需要调整对象页骨架列结构。

## 5. R19 / Item 76（移动端体验修复 + PC 端追加 4 项）

> 截图目录：`docs/design/ui-mobile-shots-item76/`（390×844 移动视口 + 1440×900 桌面视口）。
> 实测：`orca browser`（移动 390×844，桌面 1440×900）逐页 DOM 指标 + 截图；`pnpm check` 全绿。

### 5.1 仅移动端（<768px）

| 项 | 实现 | 实测结果 |
| --- | --- | --- |
| 日历当日清单 Sheet | 停在底部 Tab 之上（`--sg-mobile-tabbar-h`）；把手/标题/内容区（scrollTop=0）下滑跟手位移，过阈值或快速甩动关闭、否则回弹；保留右上「关闭」与遮罩点击；切页自动关闭 | 390：Sheet bottom 803 = Tab top 803，Tab 可见可点；下拉 36px 跟手位移随后回弹；下拉 140px 关闭；关闭/遮罩正常 |
| 当日清单明细 | 不分组、按时间平铺；只显示标题 + 状态/时间；去掉对象类型标签/字段标签胶囊 | 390 与 1440：`data-calendar-day-item` 文本仅「标题 / 状态 / 时间」，无「待办 · N」分组头 |
| 日历页头 | 去掉「日历」大字标题；月/周分段缩为 30px 视觉（40px 热区） | 390：无 `data-mobile-page-title`；分段按钮 40×30 |
| 周视图 | 固定完整 7 天（`minmax(0,1fr)` 自适应整周）；小时列高增加 `WEEK_MIN_BLOCK_PX` 冗余，滚到底 23:44 等事件不被裁切/不被 Tab 挡；删除底部输入提示 | 390：7 个列头、无横滑、main 可滚到底，卡片底 787 < Tab 顶 803，列高 1174px |
| 非「记录」页 AI 输入 | 非记录页签改为右下角「+」悬浮入口，点击展开 MobileSheet 输入并自动聚焦；检索 / 日历 / 对象总览 / 对象类型页 / 对象详情均接入；记录页保留原底部输入 | 390：灵感页无底部常驻 composer，FAB 48×48 位于 Tab 上方；展开 Sheet bottom 803，焦点在 textarea；桌面保持原底部 composer |
| 一屏宽度 | 移动 shell / main / 设置 / 对象总览 / 日历 `overflow-x: clip`；页面不横向滚动 | 390：检索 / 日历 / 对象 / 灵感看板 / 设置 `documentElement.scrollWidth=390` |
| 看板 | 灵感看板移动纵向堆叠（4 列 358px 全宽）；待办看板仅画布自身 `overflow-x-auto` | 390：灵感看板列宽 358、纵向排列；页面宽 390 |
| 推荐词间隔 | 去掉负 margin / 上下 padding 撑高；与输入框固定 10px 间隔 | 390：`suggestions.bottom + 10px = composer.top`（实测 gap=10px） |
| 设置页移动端 | 纵向单列（操作组 `flex-direction: column`）、按钮 44px、开关行 44px | 390：设置按钮高度均 44px，页面宽 390，无横滑 |

### 5.2 PC + 移动端两端

| 项 | 实现 | 实测结果 |
| --- | --- | --- |
| 设置页精简 | 删除标题副文案、健康/语义召回/提醒/同步/BYO/嵌入/ASR/OCR/偏好/意图规则等大段说明；只留标签、开关、状态与必要错误 | 1440 与 390：首屏保留导出/主题/回收站/动效/健康状态/语义状态，文案显著减少 |
| 标签 / chip / pill / 小按钮 | `.sg-tag` padding `0 .3rem`、行高 `1.15rem`；MetaChip `px-1.5`；推荐 chip `px-2 py-0.5`；按钮 token/日历「今天」/ 剪藏胶囊收窄 | 两端同一套共享样式 |
| 表格设置面板（PC 追加） | 重做右侧折叠面板：宽 192、头部 36 高、统一 6px 内边距 / 8px 区块间距、按钮式操作、去掉竖排文字 rail | 1440：面板紧凑对齐，表格与侧栏同一 flex 行 |
| 表格设置作用域（PC 追加） | 同一对象类型共用一份列/排序配置（待办 / 日程统一 `configStorageKey`）；自定义配方按 `specUrn` 独立 key；不再只作用于第一分组 | 待办 / 日程 / 其余 7 类均只渲染 1 张 ObjectTable |
| 表格视图单表（PC 追加） | `ObjectTable` 新增 `rowGroup`：待办（未来/今天…）、日程（今天/即将/已过）都在同一张表内用分组行分隔，分组可折叠/计数；手机卡片保留原分组标题 | 1440 待办：1 张表 `data-object-table="todo"` + 分组行「未来 1」；日程同理 |
| 元数据面板（PC 追加） | 焦点陷阱容器改挂 drawer 根节点，backdrop 不再被 inert 吞掉点击；保留 Esc 关闭 | 1440：点击遮罩关闭、Esc 关闭均通过；390 共用同一 drawer |

---

## 6. Item 79 · 表格视图整改（Owner 验收整改）

> 基线：分支 `lucas4ai/shiguang-mobile` `a7e5e3c`。整改目标：表格右侧不再有配置控件；
> 配置入口归位到与「筛选」同层级的工具条；表格只呈现字段数据（移除表内分组行/分组标题等非字段文字）；
> 全量排查所有表格视图并统一修复。截图目录：`docs/design/ui-item79-shots/`。

### 6.1 三条要求逐条落地

| Owner 要求 | 落地改动 | 文件 / 组件 |
| --- | --- | --- |
| 1. 表格右侧不应有配置控件；配置应与筛选同一层级 | 删除 `ObjectTable` 右侧折叠侧栏 `TableSidePanel`（竖条入口 / 右侧 aside / `data-table-side-panel` / `data-table-side-toggle`）与表格外层 flex 侧栏行；新增 `TableConfigProvider` + `TableConfigControl`（`data-table-config-trigger` / `data-table-config-panel`），在 `ObjectPageShell` 工具条中紧邻 `tools`（ListTools 筛选）渲染，与筛选同高同风格（`CONTROL_TOKENS.trigger`）；`ObjectTable` 通过 `useTableConfigRegistration` 向工具条注册当前表格的排序 / 列显隐与重排 / 编辑对象字段 / 恢复默认；桌面端走共享 `Popover`（portal 到 body，不被表格裁剪），移动端走 `MobileSheet`，PC 与移动端一致可用；配置弹层保留 `data-table-column-config` 锚点与排序清除 `data-clear-sorting`，无表格注册（如视觉网格 / 看板视图）时按钮不渲染 | `src/components/shared/TableConfigControl.tsx`（新增）、`src/components/shared/ObjectPageShell.tsx`、`src/components/shared/ObjectTable.tsx`、`src/components/shared/index.ts`、`src/index.css` |
| 2. 表格中不应有除数据外的文字（如「已完成」），状态由字段体现 | 移除 `ObjectTable` 的 `rowGroup` / `ObjectTableRowGroup` 能力与表内分组行 `data-table-group-row`；待办（`TodoView`）与日程（`EventView`）不再传 `rowGroup`，桌面表格直接渲染筛选/搜索/排序后的纯数据行；手机降级的表格视图卡片同样移除「已逾期 / 已完成 / 今天 / 即将 / 已过」分组标题，只保留行内字段（待办保留勾选 + 删除线 + 截止/标签，日程保留 `StatusCell` 状态字段）。「执行状态 / 日程状态」列中的「已完成」属于字段值，保留不动 | `src/components/shared/ObjectTable.tsx`、`src/features/TodoView.tsx`、`src/features/event/EventView.tsx` |
| 3. 排查其他表格视图 | 逐一核对 9 类对象页 + 自定义配方（均走 `ObjectPageShell` + `ListTools` + `ObjectTable`）+ 历史日志表格 + Markdown 正文表格，详见 6.2 | 见下表 |

### 6.2 全量表格视图排查清单

| 视图 | 表格形态 | 右缘配置控件 | 表内非字段分组/状态文字 | 处理 |
| --- | --- | --- | --- | --- |
| 待办 `TodoView` | 桌面 `ObjectTable` / 手机卡片降级 | 原 `TableSidePanel` → **已移除** | 原表内「已逾期/未来/已完成/已取消」分组行 + 手机分组标题 → **已移除** | 统一走工具条「表格设置」；表格/卡片只留字段数据（状态由执行状态列/勾选行体现） |
| 日程 `EventView` | 桌面 `ObjectTable` / 手机卡片降级 | 原 `TableSidePanel` → **已移除** | 原表内「今天/即将/已过」分组行 + 手机分组标题 → **已移除** | 同上；桌面状态由「日程状态」列呈现，手机卡片保留 `StatusCell` 字段 |
| 任务 `TaskView` | `ObjectTable` | 原右缘侧栏 → 已移除 | 无分组行；状态为「状态」字段列 | 自动获得工具条配置入口 |
| 笔记 `NotesView` | `ObjectTable`（行选择） | 同上 | 无 | 同上（选择条在表格外，保持既有功能） |
| 灵感 `IdeaView` | `ObjectTable` | 同上 | 无（成熟度为字段列） | 同上 |
| 剪藏 `ClipView` | `ObjectTable` | 同上 | 无（回看状态为字段列） | 同上 |
| 账单 `BillView` | `ObjectTable` | 同上 | 无（状态为字段列） | 同上 |
| 联系人 `ContactView` | `ObjectTable` | 同上 | 无 | 同上 |
| 自定义配方 `GenericObjectView` | `ObjectTable | 同上 | 无 | 同上（按 `specUrn` 独立列配置键不变） |
| 视觉 `MediaView` | 网格卡片（无表格） | 无 | 无 | 不注册表格配置，工具条不出现「表格设置」按钮（实测 `configInToolbar=false` / `table=0`） |
| 历史 `HistoryView` | 原生 `<table>`（AI 流水线 / OpLog 日志） | 无 | 无（状态列本身为字段值） | 数据展示表格，无需改动 |
| Markdown 正文 | `MarkdownRenderer` 原生 `<table>` | 无 | 无 | 渲染内容数据，无需改动 |

### 6.3 验证结果

- `pnpm typecheck`：通过；`pnpm check`（`tsc --noEmit` + 全量单测 + `vite build`）：**全绿**，`1409 tests / 1390 pass / 19 skipped / 0 fail`。
- 新增/更新回归锁定：`src/utils/uiItem79.test.ts`（新增，锁定三条要求与全量排查清单）；同步更新 `uiR10.test.ts` / `uiR12Table.test.ts` / `uiR18.test.ts` / `uiItem76.test.ts` / `uiMobile.test.ts` 中锁定旧右侧侧栏 / 表内分组行的断言。
- 实测（独立 `tsx server.ts`，端口 3239，数据目录为 `~/.shiguang/data` 副本；未触碰 3000 端口预览服务）：
  - 桌面 1440×900：待办 / 日程 / 任务 / 笔记 / 灵感 / 剪藏 / 账单 / 联系人 8 类对象页工具条均出现「表格设置」（与「筛选」并列），`data-table-side-panel=0`、`data-table-config-trigger=1`、`data-table-group-row=0`；视觉页无表格无配置入口。
  - 移动 390×844：待办 / 日程工具条同样有「表格设置」图标入口，点击弹出底部 `MobileSheet`（排序 / 列显隐与重排 / 编辑对象字段 / 恢复默认），列表无「已逾期/已完成/今天/即将/已过」等分组标题。
- 截图（`docs/design/ui-item79-shots/`）：
  - `desktop-1440-todo.png` — 待办表格：无右侧配置控件、无表内分组行、工具条「筛选 + 表格设置」并列；
  - `desktop-1440-todo-table-config.png` — 工具条「表格设置」Popover 展开；
  - `desktop-1440-event.png` — 日程表格：无表内分组行，状态仅由「日程状态」列呈现；
  - `mobile-390-todo.png` — 手机待办表格视图：无分组标题、工具条配置入口与筛选并列；
  - `mobile-390-todo-table-config-sheet.png` — 手机「表格设置」底部 Sheet；
  - `mobile-390-event.png` — 手机日程表格视图：无分组标题，状态在卡片字段中。

> **范围澄清（Owner 补充）**：Item 79 的三条意见以 **PC 端** 为主（右缘配置控件 / 表内非数据文字 / 其他 PC 表格视图）。
> 手机端待办 / 日程表格视图与 PC 共用 `TodoView` / `EventView` 同一份渲染源，因此**顺带保持一致**（同样移除分组标题），
> 未重新设计移动端表格布局，也未改动其他既有移动端布局。

---

## 7. Item 80 · 移动端非记录页「+」入口位置（底部导航居中凸起主按钮）

> 目标：非「记录」页签（检索 / 日历 / 对象 / 灵感 / 对象类型页 / 对象详情等）的 AI 输入入口，
> 从右下角悬浮按钮改为底部导航栏居中凸起主按钮；PC 端与「记录」tab 底栏输入框保持不变。
> 截图目录：`docs/design/ui-item80-shots/`（390×844 设备模拟）。

### 7.1 改动与实现

| 项 | 改动 | 文件 |
| --- | --- | --- |
| 居中凸起按钮 | `.sg-mobile-composer-fab`：`position: fixed; left: 50%; margin-left: -28px`（按 56px 宽度居中）；`bottom: calc(var(--sg-mobile-tabbar-h) - 28px)` → 按钮跨在导航栏上边缘，**一半凸出导航栏顶部、一半落在导航栏内**；56×56 大触控热区 + 3px 表面色描边环 + 既有 shadow；移除旧的 `right: 12px` 右下角定位 | `src/index.css` |
| 不遮挡内容与安全区 | 非 `capture` 视图的 `main` 在手机端增加 `max-md:pb-8`（32px）底部留白（`capture` 仍 `max-md:pb-0`，底栏输入框自己占位）；键盘打开时复位 `main { padding-bottom: 0 !important }` 并继续隐藏凸起按钮 | `src/App.tsx`、`src/index.css` |
| 组件语义 | `MobileComposerDock` 注释更新为居中凸起入口；仍仅在 `<768px` 显示、点击复用 `MobileSheet` 并自动聚焦 textarea；桌面端 `return desktop ? <div ...>{children}</div> : null` 原样不变；4 个 tab 的 `MobileTabBar` 结构不改 | `src/components/shared/MobileComposerDock.tsx` |
| 回归锁定 | 新增 2 条断言：居中/凸出位置 + 56px 触控热区 + 4-tab 结构不变；非 capture 的 `main` 底部 padding / 键盘态复位 / 桌面不受影响 | `src/utils/uiItem80.test.ts`（新增） |

### 7.2 实测（390×844 设备模拟）

- 底部导航 `[data-mobile-tabbar]`：top 803 / height 41 / bottom 844（4 个 tab 等分，未改结构）。
- 凸起按钮 `[data-mobile-composer-fab]`：rect `left 167 → right 223`（中心 x=195 = 视口中心），
  `top 775 → bottom 831`：**导航栏上边缘 803 以上凸出 28px、导航栏内 28px**，正好一半浮出；视觉尺寸 56×56，触控热区 56×56。
- 内容避让：非 capture 页面 `main` computed `padding-bottom: 32px`；待办页滚动容器底边 771 < 按钮顶 775（4px 余量），不遮挡内容与安全区。
- 点击验证：点击凸起按钮 → 底部 `MobileSheet` 展开（sheet 底边 803 停在 Tab 之上），焦点落在 textarea，展开期间凸起按钮隐藏。
- 记录 tab：仍保留底部 `ScopeComposer` 输入框（无凸起按钮），未改动。
- PC 端（1440×900）：所有新样式均位于 `@media (max-width: 767px)` 内，`MobileComposerDock` 在桌面走原分支，无影响。

### 7.3 截图

- `docs/design/ui-item80-shots/mobile-390-fab-objects.png` — 对象总览页：底部导航居中凸起「+」；
- `docs/design/ui-item80-shots/mobile-390-fab-event.png` — 日程对象页：内容底部留白 + 凸起按钮；
- `docs/design/ui-item80-shots/mobile-390-fab-idea.png` — 灵感页：凸起按钮位置与点击目标一致。

### 7.4 验证

- `pnpm typecheck`、`pnpm build`、`pnpm check` 全绿（含新增 `uiItem80.test.ts`）。

---

## 8. Item 81 · 移动端待办行折叠箭头右移 + 标签字号调小

> 基线：分支 `lucas4ai/shiguang-mobile` `34a8fbe`；Owner 附移动端 390×844 待办页截图反馈 3 条。
> 截图目录：`docs/design/ui-item81-shots/`；`pnpm check`（含 `pnpm build`）全绿。

### 8.1 三条要求逐条落地

| Owner 要求 | 落地改动 | 文件 |
| --- | --- | --- |
| 1. 待办行左侧折叠/展开箭头位置不对，应移到行右端（参考 Apple 手机提醒事项），同源移动端列表行一致 | 手机端待办行 `renderMobileTodoRow`：子任务展开/折叠按钮（`data-todo-subtask-toggle`）从行首（checkbox 之前）移到行尾（截止时间之后，`-mr-1` 贴右缘）；行内顺序改为「勾选 → 标题/标签 → 截止 → 右端 chevron」，左侧不再有 chevron。仅行内有子任务时渲染该入口（无子任务的待办保持无箭头）。同源移动端列表行复核：笔记手机行、检索结果手机端的 chevron 原本已在右端；账单/日程/剪藏/联系人/自定义/任务/灵感手机卡片行均无左侧 chevron（回归测试锁定） | `src/features/TodoView.tsx`、`src/utils/uiItem81.test.ts` |
| 2. 标签胶囊（`#同步内核` `#协议文档` 等）字号偏大，适当调小并微调 padding/行高，PC 与移动端一致 | `.sg-tag`：`font-size` 12px（`var(--sg-text-meta)`）→ **11px**，`line-height` 1.15rem → **1.05rem**，`padding` `0 .3rem` → **`0 .32rem`**；`<768px` 触摸屏再收一档 `line-height: 1rem` → **0.95rem**、`padding: 0 .32rem`；AI 标识 `.sg-tag__mark` 10px → 9px。共享类名，列表/表格/卡片/详情/搜索全站同一套（PC 看板实测 computed `11px / 16.8px`，移动端 `11px / 15.2px`） | `src/index.css`、`src/components/shared/Tag.tsx`（注释）、`docs/design/typography.md` |
| 3. 复核移动端待办是否残留「今天 3 / 已完成 1 / 已取消 1」分组标题与右下角「+」 | 当前工作树（含 `34a8fbe` Item 79/80）实测：手机端待办卡片列表 `data-todo-table-cards` 内无任何分组标题文字（逐行只有 标题 / 标签 / 截止）；表 `rowGroup` 已移除；「+」为底部导航居中凸起主按钮（中心 x=195=视口中心，top 775 → bottom 831，跨过 Tab 顶边 803 一半凸出）。**无残留，无需修正** | `src/features/TodoView.tsx`（现状复核）、`src/utils/uiItem81.test.ts` |

**范围说明**：本条以移动端列表/卡片行为准；PC 端待办表格的标题列展开器保持原有表格行首展开规范（不在本次移动端整改范围内），PC 端仅共享标签胶囊样式变更。

### 8.2 390×844 实测（当前工作树最新 build）

- 实测方式：`NODE_ENV=production node server.js`，独立端口 **3241**，数据目录为 `~/.shiguang/data` 副本（**未触碰 / 未重启 3000 预览服务**；3000 预览进程为 dev middleware 模式，读取的是其启动时快照，未热更新本次未提交的改动，仍运行 `34a8fbe` 状态，已验证其无分组标题 + 居中凸起「+」）。
- 待办表格视图（390×844，`data-todo-table-cards`）：
  - 7 行卡片；唯一带子任务的「补齐 OpLog 快照压缩与同步协议说明」行，其 `[data-todo-subtask-toggle]` rect `left 325 → right 365`（行 `17 → 373`），位于行**右端**；左侧行首无 chevron；
  - 点击该右端箭头 → `aria-expanded=true`，下方就地展开 3 条子任务（箭头 `rotate-90` 向下），截图见 `mobile-390-todo-subtasks-expanded.png`；
  - 分组标题检测：卡片 `innerText` 不含「今天 N / 已完成 N / 已取消 N」等分组文案（`hasGroupText=false`），只有字段数据；
  - 标签 `.sg-tag` computed：`font-size 11px`、`line-height 15.2px`、`padding 0 5.12px`、胶囊高 17px；
  - 凸起「+」`[data-mobile-composer-fab]`：`left 167 → right 223`（中心 195）、`top 775 → bottom 831`，Tab 顶边 803（凸出 28px / 栏内 28px）。
- PC 1440×900：待办表格无表内分组行、无右侧配置控件；看板卡片标签 computed `font-size 11px / line-height 16.8px / padding 0 5.12px`，胶囊高 19px，视觉与移动端协调一致。

### 8.3 截图（`docs/design/ui-item81-shots/`）

- `mobile-390-todo.png` — 390×844 待办列表：子任务展开箭头位于行右端、标签胶囊缩小、无分组标题、底部居中凸起「+」；
- `mobile-390-todo-subtasks-expanded.png` — 点击右端箭头后就地展开子任务（箭头旋转 90°）；
- `desktop-1440-todo-board.png` — PC 1440×900 待办看板：11px 标签胶囊在 PC 端同样协调；
- `desktop-1440-todo.png` — PC 1440×900 待办表格（无分组行 / 无右缘配置控件现状）。

### 8.4 验证

- `pnpm check`（`tsc --noEmit` + 全量单测 + `vite build`）：**全绿**；新增 `src/utils/uiItem81.test.ts`（4 条断言：移动端待办行 chevron 右端 + 同源列表行无左侧 chevron + 标签字号/行高/padding + 手机卡片无分组标题）；同步更新 `uiItem76.test.ts` / `uiMobile.test.ts` 中旧的 `.sg-tag` 样式断言。

---

## 9. Item 82 · 移动端日历页下拉/展开明细后底部导航栏消失

> 基线：分支 `lucas4ai/shiguang-mobile` `3868a86`；Owner 附 390×844 截图反馈「移动端日历页下拉时候底部导航栏不见了」
> （月视图 + 底部「12月30日·周三 4项」明细 Sheet 打开）。截图目录：`docs/design/ui-item82-shots/`。

### 9.1 根因定位（390×844 实测）

| 检查项 | 实测结论 |
| --- | --- |
| 底栏是否被条件隐藏 | **否**。`App.tsx` 的 `<MobileTabBar>` 唯一一处、无条件渲染在主列末尾，`md:hidden shrink-0`（`[data-mobile-tabbar]` rect `top 803 / bottom 844 / h 41`）；除既有键盘态 `html[data-keyboard-open='true'] [data-mobile-tabbar]{display:none}` 外，无任何按页面 / 滚动 / Sheet 状态隐藏的规则 |
| 页面滚动是否顶掉底栏 | **否**。`main` 是 `flex-1 min-w-0 overflow-y-auto` 的独立滚动容器，底栏是主列 `shrink-0` 成员：日历周视图滚到底（`main.scrollTop=551`）、检索页滚到底（`168`）、对象总览 / 待办 / 设置页滚动后，底栏始终 `top 803 / bottom 844`、`elementFromPoint(30,825)` 命中 `[data-mobile-tab=…]` |
| Sheet 打开静止态是否遮底栏 | **否**。`.sg-mobile-sheet-root` `bottom: var(--sg-mobile-tabbar-h)`（= 41px）→ root 底边 803 = Tab 顶边 803，面板静止 `bottom 803`，遮罩 `inset-0` 只覆盖 0–803，底栏可见可点 |
| **下拉手势（拖动 Sheet 下滑）** | **是——根因**。`MobileSheet` 面板是 root 的子元素，下滑跟手用 `transform: translateY(dragY)`：root 原本没有裁剪（无 `overflow: hidden`），而 root 是 portal 到 body 的 `fixed z-[70]` 覆盖层，底栏是流内元素（无 z-index）→ 面板一下滑就冲出 root 底边**盖在底部导航上**（拖 39px 时面板 bottom 842、拖 64px 时 bottom 867；`elementFromPoint` 在底栏区域命中 Sheet 面板而非 Tab），视觉上整条底栏消失。入场动画 `sg-sheet-rise`（`from { translateY(24px) }`）同理在展开瞬间也会压住底栏 24px。截图 `mobile-390-before-fix-drag-covers-tabbar.png` |

### 9.2 修复

- **改动**：`src/index.css` → `.sg-mobile-sheet-root` 增加 `overflow: hidden;`（在既有 `bottom: var(--sg-mobile-tabbar-h, …)` 之后，附 Item 82 说明注释）。
  面板下滑 / 入场动画越出 root 底边（即 Tab 顶边）的部分被裁掉——sheet 像「滑到底栏后面」消失，底栏全程保持可见可点；
  静止态几何不变（Sheet 仍停在 Tab 之上），遮罩仍是 root 内的 `inset-0`（不遮底栏），`z-[70]` 层级不变（不调低，否则遮罩会漏到底栏）。
- **共享范围**：所有移动端底部 Sheet 都走同一 `MobileSheet`（日历当日清单 / 列表筛选 `ListTools` / 表格设置 `TableConfigControl` / 检索筛选 / AI 输入 `MobileComposerDock`），一处 CSS 修复同时覆盖所有同类页面，无需逐页打补丁。
- **保留行为**：下滑跟手位移、过阈值（`min(120, 30%)`）或快速甩动（`velocity > 0.55`）关闭、未过阈值回弹、右上「关闭」、遮罩点击、Esc、切页自动关闭、入场动画与 `prefers-reduced-motion` 全部不动；item 76/79/80/81 行为（Sheet 停在 Tab 之上、底部居中凸起「+」、无分组标题、标签字号、表格配置工具条）零改动。
- **改动文件**：`src/index.css`（修复）、`src/utils/uiItem82.test.ts`（新增 4 条回归锁定）、`docs/design/ui-mobile-acceptance.md`（本节）、`docs/design/ui-item82-shots/*`（实测截图）。

### 9.3 修复后 390×844 实测

实测方式（**未触碰 / 未重启 3000 预览服务**；3000 端口进程未动）：`NODE_ENV=production node server.js`，独立端口 **3241**，数据目录 `~/.shiguang/data` 副本；`orca browser` 390×844 移动视口。

- 日历页月视图 + 当日清单 Sheet（12月28日·2 项）：静止 `sheet bottom 803 = tab top 803`，`[data-mobile-tabbar]` `top 803 / bottom 844 / display flex`；`root overflow: hidden`。
- **下拉 64px 跟手拖动中**：面板布局 `bottom 867`（越出 root 底边 803），但被 root 裁掉 → `elementFromPoint(30,825)` 命中 `[data-mobile-tab=capture]`，底栏 4 个 Tab 与居中凸起「+」完整可见；截图 `mobile-390-calendar-day-sheet-dragging.png`。
- 继续下拖过阈值松手 → Sheet 关闭（`closedByDrag=true`），底栏 `803–844` 不变；小位移松手 → 回弹回 `bottom 803`。
- 右上「关闭」、遮罩点击（遮罩 rect `top 0 / bottom 803`）、Esc 均能关闭；打开期间底栏 Tab 可点。
- 同类页面 / 共享 Sheet：待办页「筛选与排序」Sheet 拖 70px 时 `root bottom 803 / overflow hidden`、面板布局 `bottom 867` 被裁，底栏可见（`hitAtTab=capture`），甩动关闭正常（截图 `mobile-390-todo-filter-sheet-dragging.png`）；AI 输入 Sheet（凸起「+」展开）同样裁在 803、底栏可见、下滑关闭正常。
- 页面滚动：日历周视图滚到底（`main.scrollTop 551`，截图 `mobile-390-calendar-week-scrolled.png`）、检索页滚到底（`168`）、对象总览 / 待办页滚动后，底栏均 `803–844`、命中 Tab，未消失。

### 9.4 截图（`docs/design/ui-item82-shots/`，390×844）

- `mobile-390-before-fix-drag-covers-tabbar.png` — **修复前**：Sheet 下拉 64px 冲出 root 底边，盖住整条底部导航（底栏消失）；
- `mobile-390-calendar-day-sheet.png` — 修复后静止态：当日清单 Sheet 停在 Tab 之上（bottom 803 = Tab top 803），底栏 + 居中凸起「+」可见；
- `mobile-390-calendar-day-sheet-dragging.png` — 修复后下拉 64px 拖动中：面板在 Tab 顶边被裁掉，底栏完整可见；
- `mobile-390-calendar-week-scrolled.png` — 周视图 `main` 滚到底（23:00 之后），底栏仍固定可见；
- `mobile-390-todo-filter-sheet-dragging.png` — 同类页面（待办「筛选与排序」共享 MobileSheet）下拉 70px：同样被裁，底栏可见。

> 说明：「修复前」截图在同一构建上仅把 `.sg-mobile-sheet-root` 临时改回 `overflow: visible` 后复现（其余条件一致），用于对照。

### 9.5 验证

- `pnpm check`（`tsc --noEmit` + 全量单测 + `vite build`）：**全绿**，`1419 tests / 1400 pass / 19 skipped / 0 fail`。
- 新增 `src/utils/uiItem82.test.ts`（4 条）：sheet root 停在底栏之上且 `overflow: hidden` 裁剪越界 + 面板拖拽/入场动画仍只位移面板；下滑关闭/回弹/遮罩/Esc/右上关闭保留；底栏唯一且无条件渲染、`shrink-0`、仅在键盘态按既有约定隐藏；5 个移动端 Sheet 调用点均走共享 `MobileSheet`（一处修复全站生效）。

---

## 10. Items 84–88 · 一批交互统一与简化改造（Owner 2026-12-30）

> 基线：分支 `lucas4ai/shiguang-mobile` `6ec40b4`（Item 82 已本地提交）。
> 总原则：优先复用共享件（`ObjectPageShell` / `ListTools` / `TableConfigControl` / 共享 `Popover` / `MobileSheet` / `DetailScaffold` / `PriorityFlag`），两端风格统一，不回退 Item 76/79/80/81/82。
> 截图目录：`docs/design/ui-item84-shots/`（390×844 移动 + 1440×900 桌面）。

### 10.1 Item 84 · 详情打开方式（右侧侧边栏 vs 整页）

| 项 | 落地 | 文件 / 复用点 |
| --- | --- | --- |
| 整页路由范围 | 仅 **笔记**、**剪藏** 保留整页详情（笔记走 `ObjectWorkspace` 整页分支，剪藏走 `ClipView` 内嵌 `ClipDetailView`），因为这两类以长文阅读/摘录编辑为中心 | `src/App.tsx`（`isFullPageDetailSpec`）、`src/features/ClipView.tsx`（现状保留） |
| 其余对象统一侧边栏 | 待办 / 视觉 / 灵感 / 任务 / 账单 / 日程 / 联系人 / 自定义配方的详情一律进共享 `ObjectDetailDrawer`；MediaView / IdeaView / TaskView 不再在页内内嵌详情（`selectedObject=null` / `selectedObjectId=null`），列表保持原位 | `src/components/shared/ObjectDetailDrawer.tsx`（新增）、`src/App.tsx` |
| 同一套详情容器与样式 | 抽屉内通过 `DetailPresentationProvider value="drawer"` 复用各详情组件的 `DetailScaffold`：抽屉模式返回栏自动切换为「关闭」+ X 图标，滚动容器唯一且不变；待办/账单/日程/联系人/自定义复用 `ObjectWorkspace`，灵感/任务/视觉复用 `IdeaDetailView` / `TaskDetailView` / `MediaDetail` | `src/components/shared/DetailScaffold.tsx`、`src/features/ObjectWorkspace.tsx` 等 |
| PC 右侧 drawer / 移动端 sheet | PC：`data-object-detail-drawer` 右侧 drawover（最大 560px 宽，遮罩点击 / Esc 关闭，打开聚焦面板、关闭归还焦点；不使用全局 inert 以免与元数据档案抽屉 / 嵌套弹层冲突）；移动端：复用共享 `MobileSheet`（`data-object-detail-sheet`，`sg-detail-sheet` 高度 88dvh，仍停在底部导航之上并遵循 Item 82 `overflow:hidden` 裁剪规则），内部滚动交给 `DetailScaffold` | `src/components/shared/ObjectDetailDrawer.tsx`、`src/index.css` |

**判断说明**：Owner「其他对象/条目」按「除笔记、剪藏外的全部对象类型（含待办/视觉/灵感/任务/账单/日程/联系人/自定义）」实现；移动端对应形态采用项目既有底部 `MobileSheet`（而非右侧滑出），与 Item 76–82 的移动端 Sheet 规范一致。

### 10.2 Item 85 · 表格所有字段可点击排序（长内容字段除外）

- `objectTableModel.ts`：`ObjectTableColumn` 新增 `sortable?: boolean`；`isColumnSortable` 改为**默认可排序**，仅 `isLongContentColumn`（正文 / 内容 / 摘要 / 摘录 / 描述 / 备注 / 日志 / 转写 / 文本等 key 或标签）或显式 `sortable: false` 例外；`tableSortValue` 增加 payload 同名字段兜底（含中文列名别名映射、标签数组、优先级三档权重）。
- 各对象页列补充显式 `sortValue`（状态 / 优先级 / 日期 / 金额 / 字数 / 权限 / 产物数 / 参与者数 / 回看 / 存档 / 标签等派生列），表头统一走既有 `data-sort-button` 的三态排序按钮 + `SortIndicator` 图标（未排序 `ChevronsUpDown`、升/降箭头、Shift 多级排序序号），列显隐/拖拽重排/列宽拖拽不变。
- 表格设置面板删去「点击表头排序」提示；排序规则区保留清除入口与当前规则。
- 实测（1440×900）：待办表头 `标题 / 执行状态 / 优先级 / 截止 / 子任务` 均有 `data-sort-button`；点击「优先级」`aria-sort=ascending` 且高优先级行置顶；笔记表可见列全部可排，隐藏的「摘要」启用后仍保持不可排。

### 10.3 Item 86 · 筛选入口归位工具条 + 侧边栏文案精简

- **筛选不再出现在右侧侧边栏**：`ListTools` 桌面端删除 `dock="right"` / `data-list-tools-drawer`，改为与 `TableConfigControl` 同形态的工具条内锚定 `Popover`（`side="bottom" align="end"`、宽 288、`data-list-tools-popover`、portal 到 body 不被裁剪、`keepMounted` 保留搜索输入态）；移动端仍为共享底部 `MobileSheet`（实测 bottom 803 = 底栏顶边 803）。
- **清理侧边栏冗余文字**：筛选面板空态改为「暂无筛选条件」；详情抽屉 / 对象元数据面板清理空泛说明（如「未上传时按姓名首字生成文字头像」「改动失焦即写入人工 SyncOp…」「这些字段由 AI 分流…」「火花 → 孵化中 → 可立项」「暂无产物；执行完成后可在这里追溯…」「人工编辑某个字段后会自动加锁…」等），只留字段值、状态与必要操作。

### 10.4 Item 87 · 设置页内容继续简化（两端一致）

- 可见分组由 4 组收敛为 **3 组**：`data`（数据与存储 + 动效与庆祝 + 运行状态）、`automation`（每日结算）、`advanced`（折叠）。
- 删除只有标题的「到点提醒」空卡片与「多端同步（本版本未实现）」大卡片（保留 `data-sync-channel` 一行只读事实）；「检索与语义召回」「外部依赖检测 / OCR」从首屏移入「高级」折叠（与 AI 路由 / 意图规则 / Embedding / ASR / 调试日志 / 偏好 / 自定义对象 / 规范列表同层）。
- 「本地存储与无损导出」与重复的「本地存储与健康」标题合并为「数据与存储」+ 紧凑「运行状态」；健康状态文案与空态文案收短（如 `未连接` / `漂移待自愈` / `重建中` / `尚未扫描`）。
- 实测：1440×900 与 390×844 首屏均只呈现数据与存储、动效与庆祝、运行状态、每日结算入口与「高级」折叠标题；两端同一份 DOM 与样式 token。

### 10.5 Item 88 · 待办优先级三档旗标识（默认中档）

- 数据模型：`TodoPriority = 'low' | 'medium' | 'high'`；core 新增 `TODO_PRIORITIES` 与 `normalizeTodoPriority`——旧值 `urgent → high`、`normal / 缺省 → medium`、`low → low`，历史数据读取时平滑映射、再次编辑即落新值。
- 默认值：创建默认（`schemaForm` / `objectDefaults` / todo scope handler / event scope handler / objectCommands / 服务端 `triage.ts` 归一化与 `prompt.ts` 提示词）统一改为 `medium`；AI 提示词与取值校验同步为三档。
- 共享组件 `src/components/shared/PriorityFlag.tsx`：`PriorityFlagBadge`（旗子 + 高/中/低短标签；高=红实心旗、中=琥珀实心旗、低=灰描边旗）与 `PriorityFlagPicker`（三档并列可点选，`aria-pressed`，移动端 40px 触控热区）。
- 全站一致呈现：待办表格列（`PriorityCell`）、移动端待办行、待办看板卡、共享 `ObjectCard`、详情侧栏（`ObjectWorkspace` hero 与 `SchemaFieldEditor` 新建/编辑字段）全部改用旗标识；筛选/排序按三档归一化权重（高→0 / 中→1 / 低→2）。

**判断说明**：Owner 指定「三档（如 高/中/低），默认中档」，因此不再保留「无优先级 / 紧急 / 常规」四档；旧 `urgent` 并入高档、`normal` 并入中档、`low` 保留低档，避免历史数据丢失且无需迁移脚本。

### 10.6 改动文件清单（按项）

| Item | 主要文件 |
| --- | --- |
| 84 | `src/components/shared/ObjectDetailDrawer.tsx`（新增）、`src/components/shared/DetailScaffold.tsx`、`src/components/shared/index.ts`、`src/App.tsx`、`src/index.css` |
| 85 | `src/components/shared/objectTableModel.ts`、`src/components/shared/ObjectTable.tsx`、`src/features/{NotesView,TodoView,idea/IdeaView,task/TaskView,clip/ClipView,bill/BillView,event/EventView,contact/ContactView,custom/GenericObjectView}.tsx`、`src/components/shared/TableConfigControl.tsx` |
| 86 | `src/components/shared/ListTools.tsx`、`src/components/shared/useObjectFilters.tsx`、`src/components/shared/TableConfigControl.tsx`、详情/元数据文案清理（`ObjectWorkspace` / `IdeaDetailView` / `TaskDetailView` / `MediaDetail` / `ObjectMetaPanel`） |
| 87 | `src/features/SettingsView.tsx`、`src/features/settings/DailySweepPanel.tsx`、`src/features/settings/ExternalServicesPanel.tsx` |
| 88 | `packages/core/src/types.ts`、`packages/core/src/todo-transition.ts`、`packages/core/src/expiry-policy.ts`、`src/components/shared/PriorityFlag.tsx`（新增）、`ObjectTable` / `TodoRow` / `TodoBoardCard` / `ObjectCard` / `ObjectWorkspace` / `SchemaFieldEditor`、`todoUtils` / `todoViewHelpers` / `format` / `schemaForm` / `objectDefaults` / `scopeActions` / `objectCommands` / `objectFilterFields` / `SearchView` / `CaptureRoutePrompt` / `expiryPolicy` / `server/ai/{prompt,triage}.ts` |

### 10.7 实测与截图（`docs/design/ui-item84-shots/`）

| 视口 | 截图 | 说明 |
| --- | --- | --- |
| 1440×900 | `desktop-1440-todo-detail-drawer.png` | 待办行点击在右侧侧边栏展开详情（「关闭」替代返回；优先级三档旗选择器） |
| 1440×900 | `desktop-1440-filter-popover.png` | 筛选入口在工具条，向下锚定 Popover（不再占右侧侧边栏） |
| 1440×900 | `desktop-1440-todo-table-config.png` | 表格设置 Popover：当前排序规则 + 列显隐/重排（与筛选同层级） |
| 1440×900 | `desktop-1440-settings.png` | 设置页首屏：3 组结构 + 高级折叠，文案精简 |
| 390×844 | `mobile-390-todo.png` | 移动端待办列表：行内三档旗标识（高/中/低）+ 居中凸起「+」 |
| 390×844 | `mobile-390-filter-sheet.png` | 移动端筛选底部 Sheet（bottom 803 = Tab 顶边 803） |
| 390×844 | `mobile-390-todo-detail-sheet.png` | 移动端待办详情底部 Sheet（88dvh，停在底栏之上，内部滚动，含旗选择器） |
| 390×844 | `mobile-390-settings.png` | 移动端设置页：与桌面同一套精简结构与紧凑触控 |

实测核对（独立 `node server.js` 端口 3245，数据目录为 `~/.shiguang/data` 副本；未触碰 3000 预览）：
- 桌面：点待办/视觉/灵感/任务/账单/日程/联系人/自定义均打开 `[data-object-detail-drawer]`（560px 右侧栏、`[data-detail-close]` 存在、无整页 `data-object-frame` 抢占）；笔记与剪藏保持整页（`data-detail-scaffold-header` 返回文案「返回笔记」/剪藏页内详情）。
- 移动 390×844：待办行 → `[data-object-detail-sheet]` rect `top 60.3 / bottom 803`，`[data-mobile-tabbar]` `top 803 / bottom 844`（全程可见）；筛选 Sheet `bottom 803`；页面 `scrollWidth = 390` 无横向溢出。
- 优先级：详情旗选择器点击「低」→ `data-priority-picker="low"`、`aria-pressed="true"`，保存成功；旧 `urgent` 数据在列表/表格显示为「高」。
- 排序：待办「优先级」表头点击后 `aria-sort="ascending"` 且首行为高优先级；笔记表「摘要」列不可排。

### 10.8 验证

- 新增 `src/utils/uiItem84to88.test.ts`（5 条）：84 详情分流与共享抽屉/Sheet、85 全字段排序与长内容例外、86 筛选回工具条与文案精简、87 设置三组结构与删除空/未实现卡片、88 三档旗标识与旧值映射/默认中档。
- 更新既有回归断言：`ObjectTable.test.ts` / `uiR12Table.test.ts`（可排序策略）、`uiItem79.test.ts`（状态列 regex 兼容 `sortValue`）、`uiR18.test.ts`（筛选由右侧抽屉改工具条 Popover）、`objectDefaults.test.ts` / `todoViewHelpers.test.ts` / `scopeActions.test.ts` / `server/ai/triage.test.ts`（优先级三档与旧值映射）。
- `pnpm check`（`tsc --noEmit` + 全量单测 + `vite build`）：**全绿**（1424 tests / 1405 pass / 19 skipped / 0 fail）。
- 仅本地 git commit；未 push、未重启/改动 3000 预览。
