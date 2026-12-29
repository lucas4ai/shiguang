# UI R12 验收记录：首页去拥挤（内容列/输入框加宽）+ 快捷推荐重设计

日期：2026-12-29 · 分支：`lucas4ai/home-composer-breathing` → `main` · 基线：`5979d6a`
范围：仅首页布局宽度（`HomeDigestPanel` / `App.tsx` 首页列）+ `CaptureComposer` 推荐区 + `composerSuggestions` 语义色工具 + `index.css` 移动端热区 + 测试/文档；不改后端、AI 分流、schema、检索、灵感图谱/演示数据/列排序。

> Owner 原话（2026-12-29）：「主界面记录感觉目前有点拥挤，可能输入框的宽度可以调整一下，这样内容在高度上不会那么拥挤，另外推荐输入为啥有点过于普通了」

## 1. 拥挤根因与宽度取舍

**量出来的根因**（改前，1440×900，`docs/design/ui-r12-shots/home-breathing-verify-before.json`）：

1. 首页内容列与 composer 共用 `max-w-2xl`（**672px**）——1440 视口下主列可用 1312px，列只用 51%；「今天要处理的」双列网格每列仅 334px，首行标题 169px 被截断到 107px。
2. 4 个推荐项文案合计 **768px**（改前约 762px + 间隙）> 672px，桌面 `full` 变体 `sm:flex-wrap` 折成 **3+1 两行**（推荐区 58px 高），白占 24px 纵向空间。
3. 推荐区在 R10「去框」后只剩一行灰色小字：无对象语义、无排版层级，辨识度低 → owner 觉得「过于普通」。

**宽度取舍**：内容列 + composer 一并放宽到 `max-w-4xl`（**896px**）。

| 选项 | 效果 | 结论 |
| --- | --- | --- |
| `max-w-3xl`（768px） | 改前文案 768px 已贴边；R12 加圆点 + 发丝线 + 内边距后约 852px，**仍会折行** | ✗ |
| **`max-w-4xl`（896px）** | 4 个推荐项单行（852px < 896）；双列网格每列 ~440px，标题不再截断；1440 占 68%、1280 可用 1152px、1024 恰 896px | **✓** |
| 输入框比内容列更宽 | 破坏首页单一输入列的左对齐视觉轴线（facts 与 composer 同属 `HomeDigestPanel` 一列），收益只是把折行挪个位置 | ✗ |

结构零改动：`main items-center justify-center overflow-hidden` → `HomeDigestPanel(max-w-4xl)` → 事实区（`min-h-0 overflow-y-auto` 唯一内部滚动）+ `shrink-0` 输入列；空态居中 / 有事实顶排、`pb-28` / `sticky` 不再出现（`docs/object-ui-contract.md` §4.4 铁律）。纵向舒展来自「换行减少」：推荐区 58 → **28px**，digest 总高 524 → **494px**，composer 高 168px 不变（只变宽，输入长句少折行）。

## 2. 快捷推荐新设计（不是卡片，也不是普通灰字）

| 组成 | R10（改前） | R12（改后） |
| --- | --- | --- |
| 容器 | 无 border / 无 bg / 无 rounded | **不变**（外层永远不做卡片块） |
| chip 形状 | 纯文字（无边框、无底色） | **发丝线小胶囊**：1px `border-line` hairline + 既有档位 `rounded-lg`（12px），`px-2.5 py-1`、桌面 `min-h-7`（28px）；常驻 `bg-transparent` |
| 交互反馈 | hover 仅 `bg-surface-muted/70` + 字色 | hover / focus-visible → `bg-surface` 轻填充 + `border-line-strong` 描边加深（浅 `rgba(60,60,67,.16)→.28`，深 `rgba(84,84,88,.62)` 提升）；`transition-colors`，**无位移 / 缩放 / 动画**（HIG Motion） |
| 对象语义 | 无（R10 去掉了彩色 icon 盒） | chip 左侧 **6px 语义小圆点**（`rounded-full bg-current`，`aria-hidden`）：颜色走 `suggestionAccentClass(icon)`，与 `GlobalCalendarView` 的 `SPEC_CALENDAR_VISUAL[*].accent` **同一对象色板**（bill 玫红 / note 紫 / idea 琥珀 / task 青 / clip 橙 / media 粉 / contact teal / event·reminder 拾光金），无专属语义的动作回落 `text-ink-muted` |
| 排版层级 | 整句 `text-ink-muted` | **双色调同档文字**：`splitSuggestionSentence` 按全角冒号拆 `head`（指令标签 `text-ink-secondary`）+ `tail`（说明 `text-ink-muted`），两段同为 `text-meta leading-4 font-normal`（12/400），`head + tail === sentence`（按钮 `textContent` 不变） |
| primary | 无高亮分支 | 不变（`data-suggestion-primary` 仅作钩子） |
| 可访问性 | role=group / aria-label / 键盘 / 44px 热区 | 不变；另加 `data-suggestion-icon` / `data-suggestion-dot` 钩子 |

移动端热区修正（R9 不变量）：chip 带 1px 边框后，border-box 的 padding-box 高 30px，`::before` 外扩按 **7px**（`inset: -7px -1px`）、容器 `padding-top/bottom: 7px` + `margin-top: -7px` 同步；实测 `::before` 高 **44px**（若沿用 -6px 会掉到 42px）。移动端容器净占高不变（39px）。

## 3. 验证

### 3.1 `pnpm check` 全绿

- `pnpm typecheck`：0 error。
- `pnpm test`：**1145 tests / 1129 pass / 0 fail / 16 skipped**（AI 真端点按可达性自动 skip）；含 `src/utils/typography.test.ts`（六档 type scale 未变）、`uiR10ComposerSuggestions.test.ts`（5 例，R12 修订）与新增 `uiR12HomeBreathing.test.ts`（4 例：首页列宽 `max-w-4xl`、布局铁律、圆点色板同源、文案拆分不变式）。
- `pnpm build`：`vite build` + `esbuild server.ts` 成功。

### 3.2 真实浏览器回归（`docs/qa/scripts/verify-home-breathing.mjs`）

运行实例：`QA_PORT=3112 node scripts/run-verify.mjs --fresh` + `node docs/qa/scripts/seed-home-verify.mjs`（回环临时数据目录，未触碰主工作区/线上数据；首页有「今天要处理的 3 条 + 刚刚替你处理好的 2 行」真实事实）。
**改后 165 项断言全部通过（0 失败）**，报告：`docs/design/ui-r12-shots/home-breathing-verify-{before,after}.json`。

| 指标 | 改前 | 改后 |
| --- | --- | --- |
| 首页内容列 / composer 宽度（1440 / 1280） | 672px / 672px | **896px / 896px** |
| 「今天要处理的」行宽 | 334px | ~440px |
| 双列网格标题截断数 | 1（朝「提交本周产品周报…」169→107） | **0** |
| 推荐区高度 / 行数 | 58px / 2 行（3+1） | **28px / 1 行** |
| 首页总占用高度（1440×900） | 524px | **494px** |
| composer 高 | 168px | 168px（仅变宽） |
| chip 边框 / 底色 | 0px / 透明 | **1px hairline**（浅 `rgba(60,60,67,.16)` / 深 `rgba(84,84,88,.62)`）/ 透明（仅 hover 出现 surface 填充） |
| chip 圆角 / 高度 | 6px / 28px（桌面） | 12px（`rounded-lg`）/ 28px |
| chip 文案 | 12px / 400 / 全 `text-ink-muted` | 12px / 400 / `head` `text-ink-secondary` + `tail` `text-ink-muted`（同档双色） |
| 语义圆点 | 无 | **6px**、`aria-hidden`、对象色（首页 4 项实测 3 种对象色） |
| primary 差异 | 无 | 无（仍仅钩子） |
| 移动 390/375 chip 视觉 / 热区 | 32px / 44px | **32px / 44px**（`::before` 高实测 44px） |
| 移动 390 推荐区高度 | 44px（容器 border-box） | 46px（padding ±7 补偿），净占高 39px 不变，composer 底边仍在 716px（Tab 栏之上） |
| 横向溢出 | 0（`docScrollWidth === innerWidth`） | 0 |
| 首页一页不滚动（`main` 不可滚动） | 是 | 是（`mainScroll=false`，事实区仍为唯一内部滚动） |
| composer 完整落视口内 | 是 | 是（1440：底 697/900；1280：647/800；390：716/844；375：700/812） |
| 点击 chip | 填模板 + 聚焦 + 不提交 | 不变（桌面 1440 / 移动 390 实测） |
| 控制台 | 0 页面错误 | 0 页面错误 |

- 覆盖：桌面 1440×900 / 1280×800、移动 390×844 / 375×812 × 浅 / 深 × 首页（`full`）+ 待办类型页（`bottom`）；改前/改后各 16 张截图（共 32 张）+ 2 份指标 JSON。
- hover 轻填充在浅 / 深两套下均实测（`desktop-1440-light/dark: hover 才出现轻填充 + 发丝线加深`）。

### 3.3 R9 / R10 / §4.4 不变量未被破坏

- R9：移动端 44px 热区（实测 `::before` 44px）、单行横滚隐藏滚动条、底部 composer 与安全区几何不变、浅/深两套 token（无硬编码十六进制色；圆点色走对象色板 class）。
- R10：**容器去框不变**（无 border/bg/rounded）；文案仍是 `text-meta` 12/16 + `font-normal` 400；不抢输入框焦点（`onMouseDown preventDefault`、常驻无底色、无高亮 primary）；F 位置仍是 `.sg-composer-shell` 前一个兄弟（实测 gap 6px）。
- §4.4：首页一页不滚动、空态居中/有事实顶排、composer 是 `shrink-0` 最后成员、事实区是唯一内部滚动、无 `sticky` / `pb-28` / `--sg-composer-space`。
- `prefers-reduced-motion`：chip 仅 `transition-colors`，无位移/动画，无需新增规则。

### 3.4 截图对照（`docs/design/ui-r12-shots/`）

| 场景 | 改前 | 改后 |
| --- | --- | --- |
| 桌面 1440 · 首页（浅 / 深） | `before-desktop-1440-{light,dark}-home.png` | `after-desktop-1440-{light,dark}-home.png` |
| 桌面 1280 · 首页（浅 / 深） | `before-desktop-1280-{light,dark}-home.png` | `after-desktop-1280-{light,dark}-home.png` |
| 桌面 1440 / 1280 · 待办页 bottom composer（浅 / 深） | `before-desktop-{1440,1280}-{light,dark}-todo.png` | `after-desktop-{1440,1280}-{light,dark}-todo.png` |
| 移动 390 · 首页（浅 / 深） | `before-mobile-390-{light,dark}-home.png` | `after-mobile-390-{light,dark}-home.png` |
| 移动 375 · 首页（浅 / 深） | `before-mobile-375-{light,dark}-home.png` | `after-mobile-375-{light,dark}-home.png` |
| 移动 390 / 375 · 待办页（浅 / 深） | `before-mobile-{390,375}-{light,dark}-todo.png` | `after-mobile-{390,375}-{light,dark}-todo.png` |

## 4. 变更清单

| 文件 | 改动 |
| --- | --- |
| `src/features/home/HomeDigestPanel.tsx` | 首页输入列 `max-w-2xl` → `max-w-4xl`（896px） |
| `src/App.tsx` | 首页 loading 骨架 `max-w-2xl` → `max-w-4xl`（避免加载态→有内容列宽跳动） |
| `src/features/CaptureComposer.tsx` | 推荐 chip 改为发丝线小胶囊 + 语义圆点 + 双色调两段文案；新增 `data-suggestion-icon` / `data-suggestion-dot` 钩子 |
| `src/utils/composerSuggestions.ts` | 新增 `suggestionAccentClass(icon)`（对象色板，与 `GlobalCalendarView` 同源）与 `splitSuggestionSentence(sentence)` |
| `src/index.css` | 移动端紧凑档：`::before inset -7px -1px`、容器 padding/margin ±7（维持 44px 热区） |
| `src/utils/uiR10ComposerSuggestions.test.ts` | R12 修订：容器去框 + chip 发丝线/圆点/双色调/无位移/钩子/44px 热区 |
| `src/utils/uiR12HomeBreathing.test.ts`（新增） | 首页列宽 `max-w-4xl`、布局铁律、色板同源、文案拆分不变式 |
| `docs/object-ui-contract.md` §4.2.1 / §4.4 | 推荐样式约定升级 + 首页列宽 896px |
| `docs/design/typography.md` §9 | R12 未新增字号/字重（双色调同档） |
| `docs/design/ui-r10-composer-suggestions.md` | 顶部加 R12 后续说明（chip 无描边一条已被取代，容器去框不变） |
| `.trellis/spec/core/frontend/styling-and-theme.md` §7 / `component-guidelines.md` §5 | 沉淀 R12 约定（发丝线/圆点/双色调/热区 7px/首页列宽） |
| `docs/qa/scripts/seed-home-verify.mjs`（新增） | 给验证实例播首页真实内容（幂等，仅回环） |
| `docs/qa/scripts/verify-home-breathing.mjs`（新增） | 改前/改后截图 + 指标 + 165 项断言（桌面 1440/1280、移动 390/375、浅/深、首页 + 待办页） |
| `docs/design/ui-r12-shots/` | 32 张截图 + 2 份指标 JSON |

## 5. 部署与线上复核

- 提交 `9d16ce1`（`fix(ui): R12 首页去拥挤（内容列/composer 放宽到 896px）+ 快捷推荐重设计`）已推送 `origin/main`。
- VPS（`tenxuncloud`）以源码 tar 本地构建镜像 `shiguang:r12-9d16ce1`（`/opt/shiguang/build-r12.log`），
  经 `scripts/deploy-vps.sh` 上线（`/opt/shiguang/deploy-r12.log` exit=0，Caddy 备份
  `/etc/caddy/Caddyfile.bak.20261229113808`）；容器 `shiguang` 状态 `Up (healthy)`，运行镜像
  `shiguang:r12-9d16ce1`。
- 线上复核（2026-12-29）：`GET https://shiguang.liferecords.top/` → **200**；
  `GET /api/repo/health` → **200** `{"ok":true,"backend":"json","collections":{"objects":46,"object_relations":56,...}}`
  （演示数据 v2 基线保留，未触碰用户数据）。
- 线上 bundle 生效校验：`assets/index-C8mfQAsB.js` 含 `data-suggestion-dot` / `data-suggestion-icon` /
  `max-w-4xl`；`assets/index-wQxOx2Er.css` 含移动端热区补偿 `inset:-7px -1px` 与 `max-w-4xl`。
- 容器日志 0 错误，首页 `/` 与静态资源均 200。
