# Design — 首页去拥挤 + 快捷推荐重设计（R12）

## 1. 宽度取舍：为什么是 `max-w-4xl`（896px）而不是 3xl

- 1440 视口：主列 1376px（侧栏悬停收起 64px），`lg:px-8` 后可用 1312px；`max-w-4xl` 896px 占 68%，`max-w-3xl` 768px 占 59%。
- 关键量化约束：4 个首页推荐项在改前文案宽度 768px（含 gap 6px），R12 加语义圆点 + 发丝线 + 略宽内边距后预计 830px：
  - `max-w-3xl`（768）仍会折行（顶多回到 R10 的 3+1 两行）；
  - `max-w-4xl`（896）单行排布，直接省 24px 高度；1280 视口可用 1152px 同样成立；1024 视口恰 896px 贴合。
- 「今天要处理的」双列网格在 896 下每列 ~440px（原 334px），标题 169px 不再被截断到 107px；双列网格结构（R1）不动。
- 不采用「输入框略宽于内容列」：首页是单一输入列（`HomeDigestPanel` 包裹 facts + composer），列宽不一致会破坏左对齐视觉轴线，收益也只是把折行问题挪个位置。
- `src/App.tsx` 首页 loading 骨架（`max-w-2xl`）同步改 `max-w-4xl`，避免加载态→有内容时列宽跳动。

## 2. 首页纵向舒展（不打破铁律）

- 结构不变：`main items-center justify-center overflow-hidden` → `HomeDigestPanel(max-w-4xl) flex-col` → facts 区（`min-h-0 overflow-y-auto`，唯一滚动容器）+ `shrink-0` 输入列。
- 纵向收益来自「换行减少」而非压缩间距：
  1. 推荐区 4 项单行：58 → ~34px；
  2. 「今天要处理的」行高 38px 保持（不缩热区），但标题不截断；
  3. composer 高度 168px 不变（textarea 3.5rem + toolbar），仅变宽 → 输入长句时少折行。
- 空态（`data-home-digest="empty"`）仍整列垂直居中；有事实 `justify-start`。

## 3. 快捷推荐视觉（R12 重设计）

约束继承 R10：容器**无外框 / 无卡片底 / 无圆角**；文案 12px/16 + 400；不抢输入框焦点；primary 不做重高亮按钮。**唯一有意放宽**：chip 允许 1px hairline 描边（`border-line`），从「纯灰字」升级为「发丝线小胶囊」。

| 组成 | 方案 | 说明 |
| --- | --- | --- |
| 容器 | 不变：无 border / 无 bg / 无 rounded，`mb-1.5`，`flex-nowrap overflow-x-auto no-scrollbar` | 外层仍不做卡片 |
| chip 形状 | `rounded-lg`（12px，token 既有档位）+ `border border-line` 1px hairline + `px-2.5 py-1`、`min-h-7`（28px 桌面）；无常驻底色 | 28px 高 + 12px 圆角 ≈ 柔和胶囊，不是卡片 |
| 语义圆点 | 6px `rounded-full` `bg-current` + 对象色（与 `GlobalCalendarView.SPEC_CALENDAR_VISUAL.accent` 同色板）；`aria-hidden` | 低饱和、小尺寸；空语义动作（check/convert/archive…）回落 `text-ink-muted` |
| 排版层级 | 按全角冒号切分 `sentence`：`label：` → `text-ink-secondary`，说明 → `text-ink-muted`；两段同 12px/400 | 靠色彩与结构做层级，不加粗、不加字号；`textContent` 与 `sentence` 完全一致 |
| hover / focus | `hover:border-line-strong hover:bg-surface hover:text-ink-secondary`、`focus-visible:` 同款 + `outline-2 outline-accent` | 无位移、无 scale，`transition-colors` 仅颜色；`prefers-reduced-motion` 无需新增规则 |
| disabled | `opacity-45 cursor-not-allowed` | 不变 |
| 移动端 | 沿用 R9 紧凑档：视觉 32px + `::before inset -6px 0` 44px 热区；`padding: 0 8px` 保持 | 视觉与热区解耦 |

实现要点：
- `src/utils/composerSuggestions.ts` 新增 `suggestionAccentClass(icon)`（icon → 对象色 class）与 `splitSuggestionSentence(sentence)`（→ `{ head, tail }`，无冒号时 `head = sentence, tail = ''`）。
- `CaptureComposer.tsx` 推荐区 JSX：圆点 span + 两段文字 span，去掉 R10 的旧 checkpoint 注释里「无描边」措辞；`data-*` 钩子与 `title`/`onMouseDown`/`onClick` 不变。
- `uiR10ComposerSuggestions.test.ts` 更新为「容器去框不变 + chip 发丝线/语义圆点/双色调」；新增 `uiR12HomeBreathing.test.ts` 锁定首页列宽 token（`max-w-4xl`）、`suggestionAccentClass` 与日历对象色同源、`splitSuggestionSentence` 保 `textContent` 不变。

## 4. 兼容 / 风险

- 只改 Tailwind 类与推荐区 JSX，无数据/schema/接口变动。
- 首页 `main` 的 `overflow-hidden` 不变；896px 在 1024 视口下不超过可用宽（64 sidebar + 64 padding = 896）。
- 移动端宽度不变（`w-full`），仅 chip 增加圆点与描边 → 移动端推荐区视觉 32px 由 CSS `height:32px !important` 兜底，`box-sizing` 下 border 计入 32px，热区 `::before` 不受影响。
- 回滚：单 commit，回退 `max-w-4xl` → `max-w-2xl` 与推荐区 JSX 即可。
