# 拾光 R10 输入框上方快捷推荐样式收敛（去框、小字、弱化）· 验收记录

> **后续（R12 / 2026-12-29）**：owner 反馈「推荐有点过于普通」后，chip 在「容器仍去框、文字仍 12/400」的基础上改为「发丝线小胶囊 + 对象语义小圆点 + 双色调文案」；见 [ui-r12-acceptance.md](./ui-r12-acceptance.md)。本文保留 R10 当时的收敛记录，其中「chip 无描边」一条已被 R12 取代（容器去框不变）。

日期：2026-12-29 · 分支：`lucas4ai/composer-suggestions-quiet` → `main` · 基线：`52c6661`
范围：仅 composer 推荐区组件/样式/测试/文档；不改后端、AI 分流、对象 schema、检索、灵感图谱。

> Owner 原话（2026-12-28）：「shiguang 输入框上面的输入有点奇怪，这个可以参考其他 ai 对话，就是给一些推荐，不需要推荐块再加框，且字体应该小一点，不能变成重点的」

## 1. 改了什么

| 文件 | 改动 |
| --- | --- |
| `src/features/CaptureComposer.tsx` | 推荐区容器去掉 `rounded-xl border border-line/70 bg-surface-muted/35 px-1.5 py-1.5` 卡片块；每个 chip 去掉 `rounded-lg border` 描边、常驻底色、首项 `accent` 高亮分支与彩色描边 icon 盒（含 `SUGGESTION_ICON_VISUAL` 映射及 16 个仅推荐区使用的 lucide 图标 import）；文案统一 `text-meta leading-4 font-normal text-ink-muted`；hover / focus-visible 只加 `bg-surface-muted/70` + `text-ink-secondary` 轻反馈（`transition-colors`，无位移动画）。位置、aria、`data-suggestion*` 钩子、点击只填模板并聚焦不提交全部保留。 |
| `src/utils/uiR10ComposerSuggestions.test.ts`（新增 4 例） | 锁定去框（容器/chip 无 border、无常驻 bg、无圆角卡片、无 icon 盒、primary 无单独样式分支）、`text-meta`/`font-normal`/`text-ink-muted`、位置与交互/测试钩子、R9 移动端 32px 视觉 + `::before` 44px 热区不变量。 |
| `docs/object-ui-contract.md` §4.2.1 | 同步推荐样式约定（去框弱化 + `text-meta`/400/弱化色 + hover/focus 反馈 + R9 热区）。 |
| `docs/design/typography.md` §8 | 记录 R10 推荐弱化未新增字号/字重/字体，沿用 `text-meta` 12/16。 |
| `.trellis/spec/core/frontend/styling-and-theme.md` §7 | 沉淀 composer 推荐区样式约定（禁止描边/卡片底/加粗高亮，保留 R9 热区）。 |
| `docs/qa/scripts/verify-composer-suggestions.mjs` | 真实浏览器（puppeteer-core + 本机 Chromium，零新依赖）截图与断言脚本，覆盖改前/改后、桌面 1440 + 移动 390/375、浅/深色、首页 `full` 与类型页 `bottom` 两种 composer 变体。 |
| `docs/design/ui-r10-shots/` | 改前/改后各 12 张截图（桌面 1440 / 移动 390 / 移动 375 × 浅/深 × 首页/待办页）+ 改前/改后指标 JSON。 |

## 2. 根因 / 取舍

- **根因**：推荐区此前是「小卡片块里再放一排带框彩色小卡片」——容器有 1px 边框 + 圆角 + 半透明底，每个 chip 又有 1px 边框 + 白底 + 彩色描边 icon 盒，首项还用 `accent` 高亮，整体视觉权重与「主按钮」同级，和主输入框抢焦点；与主流 AI 对话产品「输入框上方只给几条轻量文字推荐」的观感不符。
- **取舍**：
  - 只去掉视觉装饰，不删任何推荐数据 / 作用域逻辑 / 测试钩子；`data-suggestion-primary` 仍按原规则输出（供测试与后续统计），但不再映射到高亮样式。
  - 不新增字号档位：既有 `text-meta` 本身就是 12/16，直接把 chip 文案从 `font-medium` 降到 `font-normal` + `text-ink-muted` 即达到「小字 + 不抢焦点」；`typography.test.ts` 六档 type scale 不动。
  - 移动端 R9 的「视觉 32px + `::before` 44px 热区」紧凑档 CSS 原样保留，视觉小字与触控热区解耦，不破坏已验收的 44pt 触控口径。
  - 桌面 `full` 变体保持可换行、`bottom` 变体保持单行横向滚动（隐藏滚动条），不改变既有布局铁律与 composer 高度。

## 3. 验证

### 3.1 `pnpm check` 全绿

- `pnpm typecheck`：0 error。
- `pnpm test`：**1130 tests / 1114 pass / 0 fail / 16 skipped**（rebase 到 `origin/main` 后含 AI 候选池等新用例；AI 真端点按可达性自动 skip；含新增 `uiR10ComposerSuggestions.test.ts` 4 例）；`src/utils/typography.test.ts` 通过。
- `pnpm build`：`vite build` + `esbuild server.ts` 成功。

### 3.2 真实浏览器回归（`docs/qa/scripts/verify-composer-suggestions.mjs`）

运行实例：`QA_PORT=3112 node scripts/run-verify.mjs --fresh`（回环验证数据目录，未触碰主工作区/线上数据）。
**改后 73 项断言全部通过（0 失败）**，代表性指标：

| 指标 | 改前 | 改后 |
| --- | --- | --- |
| 推荐区容器 border / bg / border-radius | `1px` / `surface-muted 35%` / 圆角卡片 | `0px` / 透明 / `0px` |
| chip border / bg | `1px` / 常驻浅底（首项 accent-soft 70%） | `0px` / 透明（仅 hover/focus-visible 出现 `surface-muted/70`） |
| chip 文案 | `12px / 500`（`font-medium`） | `12px / 400`（`font-normal`，`text-meta`） |
| chip 字色 | primary `text-ink`，其余 `text-ink-secondary` | 全部 `text-ink-muted`（亮 `rgb(110,110,115)` / 暗 `rgb(161,161,166)`） |
| primary 与其余项样式差异 | 有（accent 描边 + 浅底高亮） | 无（样式完全一致，仅保留 `data-suggestion-primary` 钩子） |
| 位置 | `.sg-composer-shell` 前一个兄弟、`mb-1.5` 紧贴上方 | 不变（间隙实测 6px，在输入框外部上方） |
| 移动端单行横滚 / 滚动条 | `nowrap` + 隐藏滚动条 | 不变（`flex-wrap: nowrap`、`scrollbar-width: none`） |
| 移动端 R9 热区 | 视觉 32px + `::before` 44px（`inset: -6px 0`） | 不变（实测 height 32px、`::before` top/bottom `-6px`、高度 44px） |
| 点击 chip | 写入模板 + 聚焦 + 不提交 | 不变（桌面与移动均实测通过） |
| 控件 aria / 钩子 | `role=group`、`aria-label="快捷指令推荐"`、`data-composer-suggestions` | 不变 |
| 控制台 | 0 页面错误（仅 HMR Noise 过滤） | 0 页面错误 |

- 覆盖场景：桌面 1440 / 移动 390 / 移动 375 × 浅色 / 深色 × 首页（`full` 变体）/ 待办类型页（`bottom` 变体）；改前/改后各 12 张截图。
- 报告文件：`docs/design/ui-r10-shots/composer-suggestions-verify-before.json` / `composer-suggestions-verify-after.json`。

### 3.3 R9 不变量未被破坏

- 移动端 390/375 实测：`[data-suggestion]` 视觉高度 32px、`::before` 上下外扩 6px 形成 44px 触控热区；容器 `padding-top/bottom: 6px` + `margin-top: -6px` 吸收热区且不撑高 composer，底部 composer 仍完整落在视口内（底边在 Tab 栏之上）。
- 推荐区仍是横向单行滚动（移动端）且隐藏滚动条，不换行、不挤占输入框。
- 键盘可达（原生 `<button>`）、`aria-label` / `role="group"` 与 `title="填入：…"` 保留；`prefers-reduced-motion` 下仅有 `transition-colors` 颜色过渡（无位移/动画），原有 reduced-motion 块无需新增规则。
- 浅/深色两套 token 均实测（详见截图与指标 JSON），未引入硬编码十六进制色。

### 3.4 截图对照（`docs/design/ui-r10-shots/`）

| 场景 | 改前 | 改后 |
| --- | --- | --- |
| 桌面 1440 · 首页（浅） | `before-desktop-1440-light-home.png` | `after-desktop-1440-light-home.png` |
| 桌面 1440 · 首页（深） | `before-desktop-1440-dark-home.png` | `after-desktop-1440-dark-home.png` |
| 桌面 1440 · 待办页 bottom composer（浅） | `before-desktop-1440-light-todo.png` | `after-desktop-1440-light-todo.png` |
| 桌面 1440 · 待办页 bottom composer（深） | `before-desktop-1440-dark-todo.png` | `after-desktop-1440-dark-todo.png` |
| 移动 390 · 首页（浅） | `before-mobile-390-light-home.png` | `after-mobile-390-light-home.png` |
| 移动 390 · 首页（深） | `before-mobile-390-dark-home.png` | `after-mobile-390-dark-home.png` |
| 移动 390 · 待办页（浅） | `before-mobile-390-light-todo.png` | `after-mobile-390-light-todo.png` |
| 移动 390 · 待办页（深） | `before-mobile-390-dark-todo.png` | `after-mobile-390-dark-todo.png` |
| 移动 375 · 首页（浅） | `before-mobile-375-light-home.png` | `after-mobile-375-light-home.png` |
| 移动 375 · 首页（深） | `before-mobile-375-dark-home.png` | `after-mobile-375-dark-home.png` |
| 移动 375 · 待办页（浅） | `before-mobile-375-light-todo.png` | `after-mobile-375-light-todo.png` |
| 移动 375 · 待办页（深） | `before-mobile-375-dark-todo.png` | `after-mobile-375-dark-todo.png` |

## 4. 部署与线上复核

- 提交 `8eb6357`（rebase 到 `origin/main`，包含 `68c0220` ADR-021 多模型候选池与 `81647f3` 及灵感图谱等同期变更）推送 `origin/main`。
- GitHub Actions：
  - `CI`（run `52436703943`）：typecheck + test + build **success**（1m2s）。
  - `deploy-image`（run `52436703949`）：docker build + 推送 GHCR **success**。
- VPS（115.159.34.20）兜底部署：VPS 直连 GitHub `git fetch` 因 TLS/HTTP2 网络失败，改用本机 `git archive origin/main` 生成源码 tar 上传 `/opt/shiguang/src` 后本地 `docker build -t shiguang:composer-quiet-8eb6357`，再 `scripts/deploy-vps.sh --image shiguang:composer-quiet-8eb6357 --tag latest --env-file /opt/shiguang/.env` 部署成功；
  - 日志：`/opt/shiguang/build-composer-quiet.log`、`/opt/shiguang/deploy-composer-quiet.log`；
  - 容器：`shiguang` → `shiguang:composer-quiet-8eb6357`，状态 `Up ... (healthy)`；上一版镜像 `shiguang:ai-pool-81647f3` 仍在 VPS 本地可回滚。
- 线上复核：
  - `curl -sI https://shiguang.liferecords.top/` → `HTTP/1.1 200 OK` + `Alt-Svc: clear`（Caddy h1/h2，无 h3）；
  - `GET https://shiguang.liferecords.top/api/repo/health` → 200；
  - 线上 bundle `assets/index-1KxqVjBD.js`：新样式字符串 `text-meta font-normal leading-4 text-ink-muted` 命中 1 处，旧样式 `border-accent/45 bg-accent-soft/70` 命中 0 处（推荐去框弱化已生效）。