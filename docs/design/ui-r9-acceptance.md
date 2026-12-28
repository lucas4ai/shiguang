# 拾光 R9 对象切换零闪烁 + Apple HIG 审美与内部布局改造 · 验收记录

日期：2026-12-28 · 分支：`main` · 基线：`2226ad4`（R7 交付）· 范围：仅前端样式/组件/设计文档，不改后端数据契约、schema、AI 分流逻辑。

> Owner 原话：「切换对象时候有点闪烁，能否不闪，另外前端以及组件可以采用 apple 的审美，内部布局也参考 apple 规范 如果有没有涉及的，
> https://developer.apple.com/design/human-interface-guidelines/search-fields」
>
> HIG 原文基线（2026 版，均以 `developer.apple.com/design/human-interface-guidelines/*.md` 原文核对）：
> Search fields · Layout · Typography · Color · Materials · Sidebars · Toolbars · Tab bars ·
> Lists and tables · Segmented controls · Sheets · Motion。

## 1. 闪烁根因与修复（先定位、不加动画掩盖）

### 1.1 根因（实测 DOM 观测 + 截图）

| # | 根因 | 证据 / 代码位置 |
| --- | --- | --- |
| A | **主因：`KeepAlivePane` 的切换动画晚一帧挂类**。`switching` 在 `useEffect` 里（已绘制之后）才置 true；pane 先以 `opacity:1` 画出一帧，再被加上 `sg-view-switch-enter`（`from { opacity: 0 }`，120ms 渐入）→ 用户看到「内容一闪 → 空白画布 → 渐显」。首次进入的 `EnterOnce` / `sg-view-enter` 同样从 `opacity:0` 起步。 | `docs/design/ui-r9-shots/before-flicker-dom.json`：切「待办→笔记→日程」时 MutationObserver 记录到 `class=... sg-view-switch-enter, animationName=sg-view-switch-enter, opacity=0`；冻结该帧截图 `before-switch-blank-frame.png`（整块内容区仅剩画布底色 + 半截残影）。原实现：`src/App.tsx` `KeepAlivePane` / `EnterOnce`。 |
| B | **对象详情切换整块 unmount/remount**：`<EnterOnce key={selectedObject.object_id}>` 在两对象详情之间切换时重建 DOM 并重放 120ms 透明渐入。 | 原 `src/App.tsx` `renderObjectPane` 详情分支。 |
| C | **内容视图高频入场动画**：`MOTION.viewEnterClass = 'sg-object-view-enter'`（`opacity 0 + translate3d(0,8px)`，340ms）被所有对象页挂在 `key={animationKey}` 上；TodoView 还有 `sg-todo-enter*`（340ms）。切换视图/筛选/排序即内容先消失再回落，产生闪烁与跳动。 | `src/design/designTokens.ts` 原 `MOTION`；`src/index.css` 原 `sg-object-view-enter` / `sg-todo-enter*`。 |
| D | **`main` 盒模型在视图间切换**：对象页 `main` 是 `overflow-hidden` 且无内边距（内层 pane 自带 `px-4 sm:px-6 lg:px-8 py-4 sm:py-6`），检索/历史/设置是 `main` 自带同款内边距且 pane 又再包一层 → 双内边距，且对象页↔整页滚动页切换时内容起点横/纵向跳动。 | 原 `src/App.tsx` `main` className 与 `renderObjectPane` / KeepAlivePane 内层 padding 重复。 |
| E | **React 重复 key `all`**：`TaskView` 的 `TASK_STATE_FILTERS` / `TASK_PERMISSION_FILTERS` 自带 `{id:'all'}`，`useObjectFilters` 又前置 `{value:'all'}` → 同一 `FilterSelect` 出现两个 `key="all"`，每次首次进入待办/任务触发 3 条 console error，并让 React 对子节点做不支持的重复 key 协调。 | 浏览器 console 实录：`Encountered two children with the same key, 'all'` ×3（进入待办时）；`src/components/shared/useObjectFilters.tsx` + `src/features/task/taskUtils.ts`。 |

### 1.2 修复

- `KeepAlivePane` 改为纯展示组件：**只切换 `hidden` 属性**（display:none），不挂任何 opacity/transform 动画、不在 effect 里二次改类；`EnterOnce` 删除，详情直接渲染 `ObjectWorkspace`（不再按 object_id remount）。
- `src/index.css` 删除 `.sg-view-enter` / `.sg-view-switch-enter` 及其 keyframes；`.sg-object-view-enter` / `.sg-todo-enter*` / `.sg-todo-stagger` / `.sg-todo-exit*` 统一为 `animation: none !important`；`MOTION.viewEnterClass` 置空。**遵循 HIG Motion：高频 UI 交互不加装饰动效**，保留用户主动触发的折叠（`sg-section-collapse`）、弹层（120ms opacity-only）、日历操作反馈（`sg-cal-*`）并全部受 `prefers-reduced-motion` 约束。
- `main` 统一为 `px-4 sm:px-6 lg:px-8 py-4 sm:py-6` + 仅按 §4.4 切换 `overflow-hidden` / `overflow-y-auto`；移除对象 pane 与整页滚动 pane 内层重复的 `px/py`，**15 个视图的 main 几何完全一致**（x=64 / padding 32/24），仅滚动容器归属不同。
- `useObjectFilters` 抽出纯函数 `withAllOption`，剔除字段选项里自带的 `all` 后再补「全部X」→ 重复 key 与 console error 归零。
- 保留既有策略：keep-alive 访问历史、`hidden` 隐藏、内部滚动容器 `scrollTop` 保留（实测 180 → 切走 → 切回仍 180）、`sg-view-pane--clip` 防幻影滚动条、§4.4 布局铁律（composer `shrink-0` 固定在底部、详情仅一个滚动容器、`objects/search/history/settings` 整页滚动）。

### 1.3 修复后证据

- `docs/design/ui-r9-shots/after-flicker-dom.json`：同一 MutationObserver 序列，pane 只有 `hidden` 切换，`opacity` 恒为 1、`animationName` 恒为 none、无任何 pane 入场动画类；console errors = 0。
- `before-flicker-dom.json` / `before-switch-blank-frame.png` 为改前对照；修复后实机切换无空白帧、无内容跳动、无滚动条闪现。
- 回归锁定：`src/utils/uiR9.test.ts`（4 个用例）断言无 `sg-view-enter`/`sg-view-switch-enter`、`KeepAlivePane` 仅 `hidden`、`viewEnterClass` 不含动画类、HIG 基础 token / 搜索框 / `withAllOption` 去重。

## 2. Apple HIG 对齐清单（逐项：改动组件/布局 ↔ HIG 条目）

| HIG 条目 | 落地内容 | 涉及文件 |
| --- | --- | --- |
| **Layout**（层级、对齐、分组、安全区、可适应性） | 8pt/4pt 间距网格贯穿：`px-4/6/8`（16/24/32）+ `py-4/6`（16/24）+ 4/8/12/16 档 gap；所有 `main` 统一几何（切换零跳动）；分组用卡片/分隔线表达层级；保留 `viewport-fit=cover` + 安全区（`env(safe-area-inset-*)`）；桌面 1440/1280、移动 390/375 全视图零横向溢出。 | `src/App.tsx`、`src/index.css`、`src/design/designTokens.ts` |
| **Typography**（系统字体栈、层级） | 字体栈改为 Apple 优先：`-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "PingFang SC", "Hiragino Sans GB", "Inter", ... "Microsoft YaHei UI"`——Apple 平台命中 SF Pro；非 Apple 平台/中文回退自托管 Inter + 系统黑体（保留 R6 可读性）；沿用 12/13/14/16/20/24 六档 + `tabular-nums`，未新增字号字重。 | `src/index.css`、`docs/design/typography.md` §7 |
| **Color**（语义色、深色模式、品牌强调色） | 中性色对齐 Apple 语义层级：亮 `canvas #F2F2F7` / `surface #FFFFFF` / `surface-muted #E9E9EE` / `separator rgba(60,60,67,.16)` / `label #1C1C1E`；暗 `canvas #000000` / `surface #1C1C1E` / `surface-muted #2C2C2E` / `label #FFFFFF`；品牌强调色沿用拾光金（HIG：accent color 贯穿全站），状态色改 Apple 系（蓝/绿/橙/红）。全部文字色实测 WCAG AA ≥ 4.5（最低 muted 4.54 / accent 4.66）。`color-scheme`、`theme-color`、manifest 背景色同步。 | `src/index.css`、`index.html`、`public/manifest.webmanifest` |
| **Materials / Vibrancy & Hairline** | 导航层（侧栏、移动底栏）用 `.sg-material`（半透明 surface + `backdrop-filter: blur(20px) saturate(180%)`）+ 1px hairline 边框；内容层保持实心（HIG：不在内容层堆玻璃材质）；全局细滚动条（透明 track + 半透明 thumb）避免切换时滚动条跳变。 | `src/index.css`、`ProgressiveSidebar.tsx`、`MobileTabBar.tsx` |
| **圆角与阴影层级** | 连续圆角阶梯：小格 4 / 控件 8 / 卡片 12 / 弹层 14 / 输入面 16 / sheet 20（`@theme --radius-*` + `DESIGN_RADIUS`）；阴影只给抬升层：卡片 `--sg-shadow-card`、弹层 `--sg-shadow-popover`、移动 sheet `--sg-shadow-sheet`。 | `src/index.css`、`src/design/designTokens.ts`、`ObjectTable.tsx`、`App.tsx` 元数据抽屉 |
| **Sidebars** | 侧栏玻璃材质 + hairline；选中态改圆角填充（`bg-accent-soft text-accent`），移除旧金色侧边竖条；分组标题取消全大写宽字距，改 12px semibold；两级层次、行高 44/40px；保留折叠/悬停展开/可拖宽/固定按钮。 | `ProgressiveSidebar.tsx` |
| **Tab bars** | 移动底栏玻璃材质 + hairline、无顶线装饰条；选中态用 accent 着色（icon 22px + 12px 标签）；每 tab 最小 56px 高、含底部安全区。 | `MobileTabBar.tsx` |
| **Toolbars** | 对象页两行骨架保留：Row1 icon+计数；Row2 左视图分段控件 / 右筛选排序 + 主操作，加 1px 底部 hairline 分区；`FilterSelect` / `ListTools` / 新建按钮统一 8px 圆角、hairline、hover surface-muted、focus ring accent/30；弹层改 14px 圆角 + material + popover 阴影。 | `ObjectPageShell.tsx`、`ListTools.tsx`、`FilterSelect.tsx`、`designTokens.ts` |
| **Lists and tables** | `ObjectTable` 改 Apple grouped 列表观感：12px 圆角白卡 + 轻阴影 + hairline 行分隔 + `surface-muted/50` 表头 + `surface-muted/45` 行 hover；保留 `table-fixed`/`overflow-hidden`（零横滚）、`cellTitle` 全文、列配置；移动端卡片行 12px 圆角 + 轻阴影，Todo 分组表头仅桌面显示（消除移动端空分组头）。 | `ObjectTable.tsx`、`TodoView.tsx`、`MobileMorePage.tsx` |
| **Search fields**（重点参考） | ① 外观：胶囊搜索框 `.sg-search-field`（`border-radius:999px`、tinted fill、前置 14px 放大镜、focus-within accent 环）；桌面 32px / 移动 44px。② 清除按钮：输入后出现 18px 圆形 `×`（`.sg-search-clear`），移动端保留 44×44 热区。③ 取消：移动端聚焦/有词时显示「取消」，清空并 blur 退出搜索（HIG iOS Cancel）；桌面无词聚焦显示 `Esc` 键提示。④ 占位文案：按 `ariaLabel` 派生范围化占位（如「搜索待办」）；检索页「搜索笔记、待办、视觉或剪藏…」。⑤ Scope bar：检索页类型筛选与对象页视图切换统一 Apple 分段控件轨道（`bg-surface-muted/80 p-0.5` + 白色选中胶囊 + 轻阴影），默认宽范围「全部」；移动端横向滚动不换行。⑥ 检索页：边输边搜（既有 debounce）不变；空结果展示当前查询「未找到与「{query}」匹配的记录」（HIG：blank view 显示当前搜索词）；建议词/常搜词 44px 触达。 | `SearchInput.tsx`、`SearchView.tsx`、`UnderlineTabBar.tsx`、`GlobalCalendarView.tsx` |
| **Segmented controls** | `UnderlineTabBar`（视图切换、搜索 scope bar、日历月/周、笔记阅读/编辑）改为 Apple 分段控件：同轨、等宽段、选中实心胶囊 + 轻阴影、无滑动下划线；移动 44px 热区；保留 roving tabindex / ←→/Home/End。 | `UnderlineTabBar.tsx`、`GlobalCalendarView.tsx` |
| **Controls 与触摸目标（44pt）** | 移动端 `main button / [role=dialog] button / tabbar button` 统一 `min-height:44px`，分段/`aria-pressed`/`role=tab` 控件补 `min-width:44px`；图标按钮 `aria-label` 44×44；列表行 ≥56px；composer 工具按钮视觉即 44。实测 390/375 六个主视图可见控件 <44px = 0（composer 推荐 chips 保留视觉 32px + `::before` 44px 热区既有方案）。 | `src/index.css`、`SearchView.tsx`、各列表页 |
| **Sheets / 弹层** | 弹层统一 `.sg-popover`（material + 14px 圆角 + popover 阴影）；元数据抽屉桌面右滑面板 + popover 阴影、移动端底部 sheet（20px 顶圆角 + sheet 阴影 + 安全区）；移动「更多」页改分组卡片 + 12px 圆角；模态 backdrop 保持 dimming。 | `ListTools.tsx`、`FilterSelect.tsx`、`App.tsx`、`MobileMorePage.tsx` |
| **Motion & prefers-reduced-motion** | 删除所有高频入场动画（见 §1）；移除 composer 呼吸金线/极光/水纹/轮换提示等装饰动效（HIG：不为动效而动效），闲置提示改静态文案、输入区 idle 不再变暗/平移；保留的 transition 仅 `transition-colors` 与 150ms 边框/阴影；`@media (prefers-reduced-motion: reduce)` 覆盖剩余动画与过渡。 | `src/index.css`、`CaptureComposer.tsx`、`designTokens.ts` |
| **未覆盖细节的依据** | ① 品牌强调色不用 systemBlue 而保留拾光金：HIG Color 明确 app accent color 应服务品牌并贯穿全站；亮/暗两档均校验 AA。② 44pt 触达：HIG Buttons/Accessibility 的 iOS 最小触达 44×44 pt，桌面保持 28/32px 紧凑指针密度。③ 侧栏 hover 展开浮层与 composer 推荐 chips 的 32px 视觉 + 44px 伪元素热区为既有 R1–R10 验收能力，保持不变。④ 表格桌面保留多列高密度（Apple macOS 表格模式），移动降级卡片行。 | — |

## 3. 验证结果

- **静态检查**：`pnpm typecheck` 通过（0 error）。
- **单测**：`pnpm test` → **1087 tests / 1086 pass / 0 fail / 1 skipped**（新增 `src/utils/uiR9.test.ts` 4 例；AI 真端点测试按可达性自动 skip，未改 mock 规则）。
- **构建**：`pnpm build` 通过（`vite build` + `esbuild server.ts`）。
- **`pnpm check`**：全绿。
- **零闪烁实测（1440×900）**：MutationObserver 序列见 `ui-r9-shots/after-flicker-dom.json`；15 个视图 `main` 几何坐标一致（x=64, padding 32/24）；待办内容 `scrollTop=180` 切走再切回仍 180；console 0 error。
- **视口验证**：
  - 1440×900 / 1280×900：15 个视图 `documentElement.scrollWidth - clientWidth = 0`、`main` 横向溢出 = 0。
  - 390×844 / 375×812：首页 / 待办 / 日历 / 笔记 / 检索 / 设置 文档与 main 横向溢出均 0；可见控件 <44px = 0。
- **浅/深色**：1440 下 9 对象 + 首页 + 日历 + 检索 浅/深各一套截图；移动 390 浅色 6 视图 + 375 浅/深。
- **截图目录**：`docs/design/ui-r9-shots/`
  - 改前：`before-switch-blank-frame.png`、`before-flicker-dom.json`
  - 改后证据：`after-flicker-dom.json`
  - 桌面浅色：`home / 待办 / 笔记 / 视觉 / 灵感 / 任务 / 剪藏 / 账单 / 日程 / 联系人 / 日历 / 检索` `-light.png`；`detail-note-light.png`、`search-field-inline-light.png`
  - 桌面深色：同名 `-dark.png`
  - 移动浅色：`m390-{home,todo,calendar,notes,search,settings}-light.png`、`m375-{home,todo}-light.png`
  - 移动深色：`m390-{home,todo,search}-dark.png`、`m375-home-dark.png`

## 4. 部署与线上复核

- 提交推送 `origin/main` → CI `deploy-image` 构建并推送 GHCR `latest` → VPS `/opt/shiguang` 拉取部署。
- 线上复核 `https://shiguang.liferecords.top/`：HTTP 200；构建资源为新版本；`theme-color`/字体/浅深色正常。（CI 与线上结果见最终汇报与提交记录。）
