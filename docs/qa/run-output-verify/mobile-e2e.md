# 移动端适配 DOM 断言验证（D-mobile）

> 第二轮手机端打磨后：`verify-mobile-e2e.mjs` 已改为通过移动端原生「更多」页导航（不再使用侧栏抽屉），并新增 4 项断言，当前 **106 PASS / 0 FAIL**；第二轮专项断言（排版密度 / 空态遮挡 / 键盘 844→544 / 「+」附件菜单）见 `mobile-polish.md`（196 PASS）。

- 日期：2026-12-27
- 环境：本机 Chromium（`C:/Program Files/Google/Chrome/Application/chrome.exe`，headless，puppeteer-core）+ `pnpm dev`（`PORT=3300`，`SHIGUANG_DATA_DIR` 指向种子数据副本）
- 脚本：`docs/qa/run-output-verify/verify-mobile-e2e.mjs`（纯 DOM/JS 断言，**零截图**）
- 原始输出：`docs/qa/run-output-verify/mobile-e2e.txt`
- 结果：**106 PASS / 0 FAIL**（第二轮手机端打磨更新；原 102 项全部保留通过）

## 覆盖视口

| 视口 | 定位 | 结果 |
| --- | --- | --- |
| 375×667 | iPhone SE | 全项 PASS（含键盘模拟外全部断言） |
| 390×844 | iPhone 14 | 全项 PASS（含键盘 / visualViewport 模拟） |
| 768×1024 | iPad | 全项 PASS（侧栏可见、底部 Tab 隐藏、无横向溢出） |
| 1440×900 | 桌面 | 全项 PASS（无回归） |

## 关键断言摘要

### 1) 无横向溢出 & 骨架
- 四个视口首页 / 待办 / 看板 / 详情 / 回收站 / 设置 / 联系人列表：`documentElement.scrollWidth <= clientWidth`、`body` 与 `main` 同项均通过（`overflowX: none`）。
- `body` 锁定滚动：`getComputedStyle(document.body).overflow === 'hidden'`（四个视口一致）。
- 底部导航：375/390 可见，4 个 Tab 全部 `94×45` / `98×45`（≥44×44），当前项 `aria-selected=true` 高亮；768/1440 `display:none`（`tabbarVisible=false`），侧栏 `asideVisible=true`（768 收缩为 64px 图标栏）。
- 抽屉：`panelW=288`（≤85vw）、16 个条目最小高 44px、关闭按钮 44×44。

### 2) 触摸目标与列表行高
- 待办列表行：`[60,60,60,60,60,60]`（≥56px）；筛选条按钮 `[列表 68×44, 看板 68×44, 日历 68×44, 全部 60×44, 未完成 72×44, 进行中 71×44]`，tablist 可横向滚动。
- 联系人列表（手机两行卡片）：`rows=[60,60]`，无页面溢出。
- 回收站：行高 161（≥56），操作按钮高 44。
- 设置页：62 个输入控件最小 `font-size = 16px`（防 iOS 聚焦自动缩放）；`main button` 无 `<44px` 的按钮（`smallButtons: 0`）。
- 新建对象弹层：`343×600`（375）/ `358×760`（390），不超出视口，弹层内按钮最小高 44。

### 3) 各对象视图
- 看板横向滚动限制在容器内：375 `scrollW=995 / clientW=343`、390 `996 / 358`、768 `995 / 656`、1440 `1312 / 1312`，`overflow-x: auto`，页面本身无溢出。
- 历史页 `runs` / `oplog` 表格 ≤md 改为卡片行；自定义对象 `table` 视图 ≤md 改为卡片行（源码 + DOM 均无 `<table>` 横向撑破）。
- 搜索框 / 排序控件随筛选条 `rightSlot` 在手机上换行并横向滚动，输入框高 44、字号 16px。

### 4) 详情页与弹层
- 详情页（Todo / 笔记）：
  - `[data-detail-scaffold-header]` 存在；操作条 `overflow-x: auto`（≤md 单行横向滚动）。
  - 内容区 `[data-detail-scroll]` 是唯一滚动容器（`overflow-y: auto`）。390 笔记详情：`scrollHeight=1381 / clientHeight=475`，滚动 `200px` 生效，滚前/滚后 fixed header `top=80` 不变，composer 底边 `786 ≤ 844−46`。
- 元数据抽屉（≤md 底部抽屉）：375 `sheet 0..375 / bottom=667 / h=587`，390 `0..390 / bottom=844 / h=743`，关闭按钮 44×44；桌面端仍为右侧抽屉（w≤420，靠右）。
- 回收站「彻底删除」二次确认：`role=dialog`，底部整宽（375/390），三个按钮最小高 44；`Esc` 可关闭（`closed=true`）。
- `DocPreviewModal`（种子数据无文档附件，采用源码静态断言）：`p-0 sm:bg-black/55 sm:p-5` + `rounded-none border-0 sm:rounded-xl sm:border` + 关闭 44×44。
- 合并改判行（`CaptureRoutePrompt`）：≤md `.sg-route-prompt` 变为贴底 result sheet（位于底部 Tab 上方），关闭/操作按钮 ≥44。

### 5) 键盘交互（ADR-020 Orca inset 模型）
模拟注入可驱动 `visualViewport` 代理（默认透传真实值；测试用 iPhone UA，手动把高度 844 → 544、再设 offsetTop 折进高度公式）：

| 断言 | 实测 | 结果 |
| --- | --- | --- |
| 键盘前 `--keyboard-inset=0px`、shell 高=视口高、header top=0、文档无滚动 | shell h=844, headerTop=0, scrollTop/Y=0 | PASS |
| 键盘弹起（844→544）：shell 高度仍 844（未 resize），`padding-bottom=300px` 内容区变矮 | `--keyboard-inset: 300px`，shell `h=844 top=0`，header top=0 | PASS |
| header 仍贴顶、页面无滚动 | `headerTop=0`，`docScrollTop=0`，`winScrollY=0` | PASS |
| composer 不被键盘盖住 | composer `top=314 bottom=486`，tabbar `top=498 bottom=544` | PASS |
| 聚焦 textarea 后页面不跳动 | `headerTop=0`，`composerBottom=486`，`winScrollY=0`，`docScrollTop=0`，activeElement=TEXTAREA | PASS |
| offsetTop 折进键盘高度（464+80 → inset=300） | `--keyboard-inset: 300px`，无 `--app-offset-top`，transform=`none`，shellTop=0 | PASS |
| 键盘收起恢复 | shell h=844，padding-bottom=0，inset=0，无残留 offset | PASS |

实现（ADR-020）：`index.html` 去掉 `interactive-widget=resizes-content`（只留 `viewport-fit=cover`）；`src/utils/mobileKeyboard.ts` 按 Orca `pOe`/`vx` 语义计算 `--keyboard-inset`（visualViewport resize/scroll + window resize，rAF 合并；iOS 减 safe-area-bottom，Android 原值，桌面 0）；`.sg-app-shell` 保持 `height: 100dvh` 只对 `padding-bottom` 做 220ms 过渡；移除 `--app-height` / `--app-offset-top` / `body.sg-app-lock` / `html.sg-keyboard-open` / `window.scrollTo(0,0)` / `focusin` 延时；reveal 仅滚动焦点元素所在滚动容器（最小 delta，不碰 window）。专项断言见 `mobile-kb.md`（17 PASS）。

### 6) 性能 / PWA
- 移动端 header `backdropFilter = none`（桌面 768 保持 `blur(8px)`）；CSS 同时关闭移动端装饰性光晕/粒子动画，`prefers-reduced-motion` 规则保留。
- `viewport` meta：`width=device-width, initial-scale=1.0, viewport-fit=cover`（对齐 Orca，无 `interactive-widget`）。
- `GET /manifest.webmanifest` → 200，`display: "standalone"`，icons=2，`start_url: "/"`；`apple-mobile-web-app-capable=yes`；**无 Service Worker**。

## 原有验证脚本回归

`node docs/qa/run-output-verify/verify-d6-two-viewports.mjs`：
- 18 条记录全部 `overflowX: none`，页面滚动均为 `none (shell h-screen)`（现为固定 shell 高度，语义保持不变）。
- 仅「联系人·列表」首行文本因种子数据排序先后不同（`林依斯` vs 旧记录 `李雷`）与旧证据 txt 有文本差异；行数、溢出、布局断言均通过，桌面 1440×900 / 390×844 无回归。

## `pnpm check`

- `tsc --noEmit`：通过
- 单测：`tests 1081 / pass 1065 / fail 0 / skipped 16`（基线 1079 / 1063 / 0 / 16；新增 `src/utils/mobileNav.test.ts` 2 条）
- `vite build`：成功（无新增依赖）

## iOS / Android 兼容注意点

- **iOS Safari**：`100dvh` 不随键盘缩小，由 `visualViewport` `innerHeight − (height + offsetTop)` 算出键盘高并写 `--keyboard-inset`；iOS 减 `env(safe-area-inset-bottom)`（键盘高度含 home indicator），shell `padding-bottom` 220ms 过渡把内容与 composer 抬到键盘上沿；`offsetTop` 折进高度公式、不 translate（ADR-020），`window` 滚动全程 0；`viewport-fit=cover` + `env(safe-area-inset-*)` 覆盖刘海/home indicator。输入控件统一 16px 避免聚焦自动放大；`enterkeyhint=send` / `enter` 控制回车键文案。
- **Android Chrome**：不再用 `interactive-widget=resizes-content`（避免与 JS 双重缩放）；默认 `resizes-visual` 下 visualViewport 缩、`innerHeight` 不变，同一公式算 `--keyboard-inset`；`100dvh` 跟随地址栏收放；`touch-action: manipulation` 去双击缩放延迟；禁用 `backdrop-filter` 降低低端机 GPU 压力。
- **主屏 PWA**：`display=standalone` + apple meta 生效；未注册 Service Worker，避免缓存与服务端仓数据不一致。
- **桌面**：≥768 底部 Tab 隐藏、侧栏恢复；所有改动仅加 `max-md:` / `@media (max-width:767px)` 或全端无害的固定 shell，桌面 1440×900 / 768×1024 验证脚本与 DOM 断言均无回归。
