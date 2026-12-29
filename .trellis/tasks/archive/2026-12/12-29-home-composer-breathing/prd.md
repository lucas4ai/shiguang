# PRD — 首页去拥挤（内容列/输入框加宽）+ 快捷推荐重设计（R12）

## 背景 / Owner 反馈（2026-12-29）

「主界面记录感觉目前有点拥挤，可能输入框的宽度可以调整一下，这样内容在高度上不会那么拥挤，另外推荐输入为啥有点过于普通了」

## 现状测量（改前基线，验证实例 127.0.0.1:3112 + seed-home-verify 真实内容）

| 指标 | 桌面 1440 | 桌面 1280 | 移动 390 |
| --- | --- | --- | --- |
| 首页内容列宽（`[data-home-digest]`） | 672px（`max-w-2xl`） | 672px | 358px |
| 「今天要处理的」行宽（2 列网格） | 334px（标题截断：169px 内容挤进 107px） | 334px | 334px |
| 快捷推荐区高度 | 58px（4 项折成 3+1 两行） | 58px | 44px（单行横滚） |
| composer 高度 / 宽度 | 168px / 672px | 168px / 672px | 168px / 358px |
| 首页总占用高度（facts+dock+推荐+composer） | 524px | 524px | 639px |

拥挤根因：
1. 内容列与 composer 共用一个 `max-w-2xl`（672px）窄列 —— 桌面 1440 下有 1312px 可用，列只用了 51%；「今天要处理的」双列网格每列仅 334px，标题被截断、时间/动作挤在一起。
2. 4 个推荐项总宽 768px（改前文案宽度）> 672px，桌面 `full` 变体 `sm:flex-wrap` 折成两行，白白多占 24px 高度。
3. 推荐区视觉过于「普通」：R10 去掉卡片后只剩一行灰字，缺对象语义与排版层级，辨识度低。

## 目标

### A. 首页宽松度（宽度换高度）
1. 首页内容列 + composer 共用的容器宽度从 `max-w-2xl`（672px）放宽到 `max-w-4xl`（896px）；桌面 1440/1280 下「今天要处理的」行不再截断标题，4 个推荐项单行排布（省 24px 高）。
2. 保持一页不滚动、composer 是输入列 `shrink-0` 最后成员、只有事实区内部滚动、空态居中 / 有事实顶排、移动端安全区与 44px 热区不变（`docs/object-ui-contract.md` §4.4 铁律零改动）。
3. 桌面 1440/1280、移动 390/375，浅/深色几何稳定：无横向溢出、无裁剪、composer 完整落视口内。

### B. 快捷推荐「不普通」但保持轻量
仍然成立：**不要回到大边框卡片/外框容器**、**字号保持 12/16 体系（不新增档位）**、**不抢输入框焦点**、**primary 不做重高亮按钮**。

升级手法（克制版）：
- chip 改为发丝线小胶囊：1px `border-line` hairline + `rounded-lg`，无常驻底色；hover/focus 才出现 `surface` 轻填充 + `line-strong` 描边；
- 对象语义小圆点（6px `rounded-full`）：颜色对齐平台日历对象色（todo/bill/note/idea/task/clip/media/contact/event），低饱和、`aria-hidden`；
- 双色调排版：`label：` + 说明分两段（`text-ink-secondary` + `text-ink-muted`），同 12px/400，靠色彩与结构做层级，不加粗不加大；
- 容器保持无框/无底色/无圆角（R10 铁律不变）。

保留全部测试钩子与可访问性：`data-composer-suggestions`、`data-suggestion`、`data-suggestion-template`、`data-suggestion-primary`、`role="group"`、`aria-label="快捷指令推荐"`、原生 button 键盘可达、移动端 32px 视觉 + `::before` 44px 热区、横向单行滚动隐藏滚动条、`prefers-reduced-motion`、点击只填模板不自动提交。

## 范围

只改：`src/features/home/HomeDigestPanel.tsx`、`src/App.tsx` 首页列容器、`src/features/CaptureComposer.tsx` 推荐区、`src/utils/composerSuggestions.ts`（语义色映射）、`src/index.css`（如需）、对应测试与文档（`docs/design/ui-r12-*`、`docs/object-ui-contract.md` §4.2.1/§4.4、`docs/design/typography.md`、`.trellis/spec/core/frontend/*`、`docs/qa/scripts/*`）。

不动：后端、AI 分流、schema、检索、灵感图谱/演示数据/列排序等其他 worker 改动。

## 验收标准

- [ ] 首页容器 672px → 896px（`max-w-4xl`），桌面「今天要处理的」标题不再被截断，推荐区 4 项单行（高度 58 → ≤36px）。
- [ ] 改前/改后截图 + 量化指标（`docs/design/ui-r11-shots/` 已被灵感图谱占用 → 本次用 `docs/design/ui-r12-shots/`）：1440/1280/390/375 × 浅/深。
- [ ] 无横向溢出（`scrollWidth === innerWidth`）、无一页滚动（`main` 无溢出）、composer 完整在视口内、事实区仍是唯一内部滚动容器。
- [ ] 推荐区：容器无 border/bg/rounded；chip 仅 hairline + 语义圆点 + 双色调 12/400；hover/focus 才出现轻填充；无位移动画。
- [ ] 钩子 / aria / 键盘 / 移动 44px 热区 / 点击填模板不提交 全部保留并有测试锁定。
- [ ] `pnpm check` 全绿（含 `typography.test.ts` 与新增/更新的推荐/首页测试）。
- [ ] 真实浏览器回归脚本通过并落验收记录 `docs/design/ui-r12-acceptance.md`。
- [ ] 推 `origin/main`、CI 绿、线上复核 https://shiguang.liferecords.top 200 且样式生效。
