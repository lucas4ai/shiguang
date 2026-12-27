# 第二轮手机端 UI 打磨 DOM 断言验证（owner 真机反馈）

- 日期：2026-12-27
- 环境：本机 Chromium（`C:/Program Files/Google/Chrome/Application/chrome.exe`，headless，puppeteer-core）+ `pnpm dev`（`PORT=3300`，`SHIGUANG_DATA_DIR` 指向种子数据副本）
- 脚本：`docs/qa/run-output-verify/verify-mobile-polish.mjs`（纯 DOM/JS 断言，**零截图**）
- 原始输出：`docs/qa/run-output-verify/mobile-polish.txt`
- 结果：**196 PASS / 0 FAIL**

## 覆盖范围

| 视口 | 覆盖 |
| --- | --- |
| 375×667 | 15 页逐页排版（9 对象 + 首页 + 全部对象 + 检索 + 历史 + 回收站 + 设置）+ 更多页 + composer + 空态日程 |
| 390×844 | 同上 + 键盘 visualViewport 844→544 模拟 |
| 768×1024 | 平板无回归（侧栏 64px 可见 / 底部 Tab 隐藏 / 无「更多」挂载 / 无横向溢出） |
| 1440×900 | 桌面无回归（侧栏 64→216 悬浮展开 logo 零位移 / 描述行可见 / 19px 标题 / CTA 带文字 / 长占位 / 桌面附件按钮保留） |

## 关键断言与实测

### 1) 手机排版体系（≤md）

- 页头：`[data-page-header]` 高 44px（≤56）、标题 `18px`（≤20）、描述行 `display: none`（完整说明保留在标题 `title` tooltip）、meta 计数 `11px`、新建 CTA 收敛为 `44×44` 图标按钮（可见文字隐藏，`aria-label` 保留）。
- 全局文本节点扫描：15 个页面 × 2 档视口，`maxFont ≤ 16px`（列表页正文 13–16px），无任何 >20px 正文块。
- 手机摘要槽 `HeaderStrip` 三列单行 58px（hint 隐藏）；日程 / 待办在手机隐藏重复摘要槽（计数已在分组/筛选条），首屏可见完整条目：390×844 日程 **3 条**、375×667 日程 **1 条**、375×667 待办 **1 条**（均 ≥56px 行高）。
- 内容 padding 收紧为 `px-3 py-3`，section 间距 `space-y-3`；逐页可见按钮触摸目标全部 ≥44px（复选框走 44px 透明热区）。

### 2) 去重复 CTA + 空态不被遮挡

- 空态日程页（拦截 `GET /api/repo/objects` 返回 `[]` 模拟 0 日程）：
  - 卡片高 `208px`、`card.bottom=381 ≤ composer.top=632`（375×667 为 `381 ≤ 455`），卡片完全位于滚动容器内；
  - 空态只剩「去记录」文字链（`h=44`，无 accent 大按钮）；页头仅保留 44×44「新建日程」图标 CTA；composer 仍提供快捷 chip。
- 所有类型页滚动容器 `overflow-y: auto` 与 composer 不重叠（`scroller.bottom ≤ scope.top`），底部留 `pb-6` 安全间距；此前类型页 `overflow-hidden` 无滚动导致空态按钮被裁已修复。

### 3) 「更多」= 移动端原生全屏页

- 底部「更多」→ `[data-mobile-more]` 全屏 `role=dialog`（`0,0,390×844`），**不是**左侧 `[data-mobile-drawer]`，`aside` 不可见；
- 分组 `objects / tools / help`：全部对象 + 9 内置对象类型 + 检索 / 历史 / 回收站 / 设置 / 快捷键，共 15 项，每项 `min-height:56px`；顶部返回按钮 `44×44`，Esc / 返回可关闭；
- 顶部汉堡按钮（`aria-label="打开导航菜单"`）已从手机端移除；`ProgressiveSidebar` 的 mobile drawer 已删除，桌面侧栏 64→216 零位移断言仍通过。

### 4) 键盘展开不变形（390×844 → 544，ADR-020 Orca inset 模型）

模拟 `visualViewport.height 844→544`（键盘 300px，iPhone UA，无头环境 safe-area=0）：

| 断言 | 实测 |
| --- | --- |
| `--keyboard-inset=300px` / shell 高度仍 844（未改根高度）/ padding-bottom=300px / header top=0 | PASS |
| doc/body/main 无横向溢出、main 内无元素越界 | PASS |
| 标题 `日程` 18px、`h=20 w=36`、`white-space: nowrap`（不竖排） | PASS |
| composer bottom=486 ≤ tabbar.top=498，tabbar.bottom=544，位于 header 下方 | PASS |
| 键盘态 chips 保留（`display:flex`，不再隐藏内容）、输入框 `h=34 ≥28`、工具栏 `h=50`、「+」44×44 | PASS |
| 内容滚动区 `h=284`（= shell−header−composer−tabbar 剩余）、`scrollHeight 489 > 284`、滚动 120px 生效 | PASS |
| 键盘收起恢复 shell=844 / padding-bottom=0 / `--keyboard-inset=0px` / chips 仍在 | PASS |

实现（ADR-020）：`useMobileKeyboard()` 按 Orca `pOe`/`vx` 语义写 `--keyboard-inset`（iOS 减 safe-area-bottom，Android 原值，桌面 0）；`.sg-app-shell` 保持 `height: 100dvh`，只对 `padding-bottom: var(--keyboard-inset)` 做 220ms 过渡；移除 `--app-height` / `--app-offset-top` / `sg-app-lock` / `sg-keyboard-open` / `scrollTo(0,0)`；`index.html` 去掉 `interactive-widget=resizes-content`；reveal 只滚焦点元素所在滚动容器（ADR-020 §3.3）。专项断言见 `mobile-kb.md`（17 PASS）。

### 5) composer 手机精简

- 类型/对象占位文案：手机 `说点什么，AI 帮你处理`（12 字 ≤20）；检索 `搜一搜，或直接说`；桌面保留原长文案（`>20` 字回归断言通过）。
- 拍摄 / 音频 / 文件收进 44×44「+」菜单（`data-mobile-add` / `data-mobile-add-menu`，3 项各 `44px`，Esc 关闭）；桌面三按钮 `拍摄 / 音频 / 文件` 原样保留。
- chips 行手机端 `overflow-x: auto; flex-wrap: nowrap`、隐藏滚动条。

## 既有脚本回归

- `verify-mobile-kb.mjs`（新增）：390×844 / 375×667 / 1440×900，**17 PASS / 0 FAIL**（证据 `mobile-kb.txt` / `mobile-kb.md`）。
- `verify-mobile-e2e.mjs`：抽屉断言按新设计更新为「更多」原生页（新增 4 项），**106 PASS / 0 FAIL**（原 102 项全保留并全部 PASS；`mobile-e2e.txt` 已更新）。
- `verify-d6-two-viewports.mjs`：390×844 / 1440×900 全部 `overflowX: none`（联系人行数/布局一致，手机端导航改走「更多」页）。

## `pnpm check`

- `tsc --noEmit`：通过
- 单测：`tests 1088 / pass 1072 / fail 0 / skipped 16`（基线 1081 / 1065 / 0 / 16；新增 `buildScopePlaceholder` 1 条 + `mobileKeyboard` 6 条）
- `vite build`：成功（零新依赖）

## 真机观感改进点

- 打开日程页首屏：页头从 68+56 高降到 44+48，描述行不再占位，摘要槽在手机隐藏，390×844 一屏能看到 3 条完整日程（此前仅约 1 条且空态按钮被截）。
- 不再出现 3 个「新建日程」争抢视线：页头只留 44px 图标按钮，空态大按钮移除，composer 提供指令 chip + 短占位。
- 底部「更多」不再是桌面侧栏左滑，而是全屏原生列表（对象类型 / 工具 / 快捷键），单手 56px 行高。
- 键盘弹起后页面不再挤压变形：chips 自动收起、内容区独立滚动、标题与输入框保持原样，composer 稳定贴在底部 Tab 上方。
- 手机工具栏只保留「+」一个附件入口，输入框与发送按钮不再被横向挤走。
