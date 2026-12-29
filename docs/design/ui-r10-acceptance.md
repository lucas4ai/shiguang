# 拾光 R10 弹出层不被父容器裁剪（owner 第八轮反馈）· 验收记录

日期：2026-12-29 · 分支：`lucas4ai/ui-feedback-r1` → `main` · 基线：`3c883be`（R9 交付）
范围：仅前端共享弹层基座 + 8 处弹层接入 + 单测 / 浏览器回归 / 设计文档；不改 schema、API 契约、仓储与服务端逻辑。

> Owner 原话：「还是有问题啊，你看下任务时候，因为数据只有一条，我点击字段时候，字段正常显示的只有那个表格框内，但实际字段显示的内容会超过表格，这个需要优化，其他对象应该也有这个问题」

## 1. 根因（先定位，不加遮罩掩盖）

| # | 根因 | 证据 / 代码位置 |
| --- | --- | --- |
| A | **列配置 popover 用 `absolute right-0 top-full` 挂在表格容器里**，而表格容器为了圆角/零横滚带 `overflow-hidden`（`relative hidden min-w-0 overflow-hidden rounded-xl …`）。数据只有 1 行时表格总高仅 72px，弹层（自然高 ~171px）超出表格底部的部分被祖先直接裁掉 → owner 看到的「只有表格框内显示」。 | 原 `src/components/shared/ObjectTable.tsx` `ColumnConfigButton` 面板 `absolute right-0 top-full z-50 mt-1 w-56` + 外层 `overflow-hidden`。 |
| B | **同类写法遍布全站**：只要弹层是「绝对定位贴父容器」，就会被对象页 `main`（`overflow-hidden`）、数据区滚动容器（`overflow-y-auto`）或工具栏（`overflow-x-auto`）裁剪；筛选/排序/作用域/@ 引用/日历图例/移动端「+」菜单都是同一类问题，只是 1 行/短视口时最明显。 | 改造前全站 8 处 `absolute … top-full / bottom-full` 弹层（`ObjectTable` `ListTools` `FilterSelect` `ScopeSelector` `ScopeTargetSelector` `ObjectMentionPopover` `CaptureComposer` `GlobalCalendarView`）。 |
| C | 弹层挂在父容器时还带来次生问题：贴视口底部不会翻转、页面/内层滚动后位置漂移、嵌套弹层（筛选面板里的排序/筛选下拉）无法区分「点内层」与「点外层」、关闭后焦点落回 `body`。 | 原各组件各自写 `pointerdown/keydown` 监听 + 无定位修正。 |

## 2. 修复（通用，不是只补任务表）

### 2.1 共享弹层基座

- **`src/components/shared/popoverPosition.ts`**（纯函数内核，零依赖）：
  `computePopoverPosition({ anchor, panel, viewport, side, align, offset, viewportPadding, matchWidth, minWidth, maxHeight })`
  - 首选方向（bottom/top）放不下且另一侧空间更大 → **自动翻转**（`flipped`）；
  - 左右按 `start / end / center` 对齐后**钳制在视口内**（留 `viewportPadding`，默认 8px）；
  - 两侧都放不下 → 取空间更大的一侧并给出 `maxHeight`（`constrained` → 弹层内部滚动，不溢出视口）；
  - `matchWidth`（筛选下拉 / @ 引用）、`offscreen`（锚点滚出视口 → 隐藏而不是贴边）。
- **`src/components/shared/Popover.tsx`**（全站唯一弹层基座）：
  - `createPortal(…, document.body)` + `position: fixed`：**彻底脱离裁剪祖先**（表格 `overflow-hidden` / `main` / 滚动容器 / 工具栏都不再影响弹层）；
  - 同帧 `useLayoutEffect` 定位（首帧不闪），`ResizeObserver`（弹层内容/锚点尺寸变化）+ `document` capture `scroll`（内层滚动容器）+ `window`/`visualViewport` `resize|scroll` 跟随重算，按帧 rAF 节流；
  - **Esc / 点外关闭**：模块级弹层栈（后进先出）→ Esc 只关最上层；`isInsidePopoverChain` + `data-sg-popover-parent` 判断嵌套弹层链 → 点内层弹层不关外层；
  - **焦点管理**：`aria-controls` + 面板 `id`；打开时按 `autoFocus`（`panel` / `first` / `none`）落焦；关闭时若焦点曾在弹层内则归还触发按钮（`focus({preventScroll})`）；点外关闭不抢焦点；
  - 嵌套弹层 `z-index` 递增（55 + depth×5），低于 toast（70），高于正文层。
  - 全部经 `src/components/shared/index.ts` 导出；新增弹层必须复用（已写入 `docs/object-ui-contract.md` §4.4 浮层铁律 + §10.2 组件清单）。

### 2.2 接入清单（同类组件一次查干净）

| 弹层 | 文件 | 定位参数 / 行为 |
| --- | --- | --- |
| 表格列配置（0/1/多行共用） | `ObjectTable.tsx` | `align=end side=bottom offset=4 maxHeight=320` + `sg-popover w-56 p-1`；锚点 = 触发按钮 |
| 筛选与排序面板 | `ListTools.tsx` | `align=end side=bottom offset=6`，`keepMounted` 保留搜索输入态；`[data-list-tools-panel]` 锚点保留 |
| 筛选 / 排序下拉（`SortSelect` 复用） | `FilterSelect.tsx` | `matchWidth align=start offset=4 maxHeight=240`；打开聚焦选中项，↑↓/Home/End 移动，Enter 选中，Tab/Esc 关闭并归还焦点 |
| 输入范围多选 | `ScopeSelector.tsx` | `align=start side=top offset=8`（底部 composer 向上） |
| 输入目标切换 | `ScopeTargetSelector.tsx` | `align=start side=top offset=8`；`[data-scope-target-panel]` 锚点保留 |
| `@` 对象引用 | `ObjectMentionPopover.tsx` | `matchWidth align=start side=top offset=8 maxHeight=288`，焦点留在 textarea（不抢输入），`onMouseDown preventDefault` |
| 移动端「+」附件菜单 | `CaptureComposer.tsx` | `align=start side=top offset=8`，`[data-mobile-add-menu]` 锚点保留，菜单 3 项完整可见 |
| 平台日历图例面板 | `GlobalCalendarView.tsx` | `align=start side=bottom offset=4 maxHeight=320`；hover 从 icon 移入面板保持打开，移出关闭；focus/click/Esc 保留 |

- **只裁表格本体**：`ObjectTable` 外层仍保留 `overflow-hidden rounded-xl` 做圆角裁剪；弹层已 portal，不再受它影响。
- **数据少时的高度**：空表沿用占位行 `px-3 py-6`（实测联系人 0 行表格高 99px：表头 + 空态行，不塌陷、无奇大空白）；1 行表格高 72px；**弹层打开前后表格矩形完全不变**（布局不被弹层改变，已断言）。

## 3. 验证结果

### 3.1 `pnpm check` 全绿

- `pnpm typecheck`：0 error。
- `pnpm test`：**1101 tests / 1085 pass / 0 fail / 16 skipped**（AI 真端点类按可达性自动 skip；新增 14 例）：
  - `src/components/shared/popoverPosition.test.ts`（10 例）：bottom/top 对齐、贴底翻转、空间不足限高、横向钳制、matchWidth、minWidth、maxHeight、offscreen。
  - `src/utils/uiR10.test.ts`（4 例）：基座 portal/fixed/滚动跟随/Esc 栈/嵌套链/焦点归还；列配置走 `Popover` 且无旧 `absolute top-full`；8 处同类弹层全部 portal 且残留旧写法为 0；表格容器只裁本体、空表占位保留。
- `pnpm build`：`vite build` + `esbuild server.ts` 成功。

### 3.2 真实浏览器回归（puppeteer-core + 本机 Chromium，零新依赖）

脚本：`docs/qa/scripts/verify-popover-layout.mjs`（对 `http://127.0.0.1:3110` 验证实例 reset + 播种，断言可复跑；报告 `docs/design/ui-r9-shots/popover-verify.json`）。

**结果：115 项断言全部通过（0 失败）**，关键结论：

| 场景 | 断言结果 |
| --- | --- |
| 任务 1 行 · 列配置 popover | portal 到 `BODY`、`position: fixed`、不在表格容器内、rect `{top:142,bottom:313}` 完整落在 1440×900 视口、溢出表格底（表格 bottom=177）仍完整可见；四角+中心命中自身、子项无被裁；表格高度 72px 打开前后不变；勾选「日志」列生效、弹层保持打开；Esc 关闭并归还焦点到「配置表格字段」按钮；点外关闭 |
| 贴近视口底部 | 视口高 240 时自动翻转 `side=top`、`maxHeight=98px`、`overflow-y:auto` 内部滚动、rect `{top:8,bottom:106}` 完整在视口内；恢复 900 后回到 `side=bottom` |
| 内层滚动跟随 | 数据区滚动 36px：锚点 bottom 138→102、弹层 top 142→106（间距不变）；锚点滚出视口 → 弹层 `visibility:hidden`（不贴边）；滚回恢复可见 |
| 联系人 0 行 · 列配置 popover | 搜索无命中 → 表格 1 个占位行「没有匹配的联系人」高 99px 不塌陷；popover `{top:142,bottom:353}` 完整可见、溢出表格底、子项无裁切 |
| 任务多行（21 行） | 列配置 popover 完整可见、不被行区域遮挡；portal/fixed/命中自身全通过 |
| 筛选面板 + 嵌套排序下拉 | 两者均 portal 到 body、完整在视口；排序 listbox 宽度=触发按钮 222px、记录父弹层 id；打开焦点落选中项；Esc 先只关 listbox（ListTools 保持打开、焦点回排序按钮）、再 Esc 关 ListTools（焦点回「筛选与排序」）；点选项后 ListTools 保持打开且筛选真实生效（`共 N / M 条`） |
| 首页作用域弹层 · `@` 引用 | 作用域弹层 `side=top` 完整可见、Esc 关闭归还焦点；`@` 列表 `matchWidth` 672px、`side=top`、焦点留在 textarea、Esc 关闭后仍在 textarea |
| 日历图例面板 | hover 打开后 portal 到 body、完整在视口；鼠标移入面板保持打开、移出关闭 |
| 移动端 390×844 | 待办筛选面板 `{top:92,bottom:362}` 完整在视口；`+` 菜单 `{top:396,bottom:538}` 三项全部落在面板内、Esc 关闭 |
| 控制台 | 全程 0 页面错误 / 0 非 HMR console error |

### 3.3 验收截图（`docs/design/ui-r9-shots/`）

按任务要求放在 `ui-r9-shots/`（不覆盖 R9 既有截图，新增文件名前缀区分）：

| 文件 | 内容 |
| --- | --- |
| `task-column-config-1row-light.png` | **任务 1 行** · 列配置弹层（浅色）——完整展开、越过表格底边 |
| `task-column-config-1row-dark.png` | 任务 1 行 · 列配置弹层（深色） |
| `contact-column-config-0row-light.png` | **0 行**（联系人搜索无命中，空表占位行 + 弹层完整可见） |
| `task-column-config-many-light.png` | **多行**（任务 21 行 + 列配置弹层） |
| `task-column-config-flip-light.png` | 视口高 240 时自动向上翻转 + 内部滚动 |
| `task-filter-nested-light.png` | 筛选面板 + 嵌套排序下拉（两个 portal 弹层） |
| `calendar-legend-panel-light.png` | 日历图例面板（portal） |
| `mobile-390-composer-add-menu-light.png` | 移动端「+」附件菜单（portal 向上） |
| `popover-verify.json` | 上述 115 项断言与面板几何原始记录 |

## 4. 部署与线上复核

- 提交 `d2401a6` 推送 `origin/main` → CI `check`（typecheck + test + build）成功、`deploy-image`（docker build → 推送 GHCR）成功。
- VPS（115.159.34.20）以该提交源码 tar 构建镜像 `shiguang:r10-d2401a6`，`scripts/deploy-vps.sh --image shiguang:r10-d2401a6 --tag latest --env-file /opt/shiguang/.env` 部署成功（日志 `/opt/shiguang/deploy-r10.log`，回滚基线镜像 `shiguang:r9-52bbb67`）。
- 线上复核：
  - `curl -sI https://shiguang.liferecords.top/` → HTTP 200 + `Alt-Svc: clear`；
  - `GET /api/repo/health` → 200；容器 `shiguang` 状态 healthy（镜像 `shiguang:r10-d2401a6`）；
  - 线上 bundle `assets/index-JnEV5N4h.js` 含 `data-sg-popover` / `data-popover-side`（新弹层基座已生效）；
  - **生产环境实机回放 owner 场景**（真实线上数据，只读操作）：任务页点击「字段」→ 列配置弹层 `parent=BODY`、`position:fixed`、rect `{top:142,bottom:313,left:1175,right:1399}` 完整落在 1440×900 视口内、越过表格底边（表格 rect `top:105,bottom:177`）完整显示。
