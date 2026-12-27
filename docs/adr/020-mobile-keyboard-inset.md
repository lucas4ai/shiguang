# ADR-020 移动端键盘适配：visualViewport 键盘高度 + 底部 inset + 滚动容器 reveal

- 状态：已采纳（阶段 1）
- 日期：2026-12-27
- 相关：ADR-008（服务端持久化，无关数据面）、`docs/object-ui-contract.md` §4.4（布局铁律）
- 参考实现：Orca 桌面端内置 mobile-web（Expo / RN-web 构建产物，`a6cade058503f306.js.br`、
  `ae78f0e9c4eac0d5.js.br`、`316c4a391c74b21d.js.br`、`4c0f3f12015fbad4.js.br`）

## 1. 背景：上一版为什么「不好」

上一版键盘适配（`src/App.tsx` 旧 effect + `src/index.css`）把 `visualViewport.height`
写进 `--app-height` 直接改 app shell 高度，并在 `vv.offsetTop > 0` 时
`transform: translateY(var(--app-offset-top))`，同时：

- `index.html` viewport 带 `interactive-widget=resizes-content`；
- 每次 `vv.scroll` 都 `window.scrollTo(0, 0)`；
- 给 `body` 加 `sg-app-lock` 锁滚动；
- 键盘态给 `<html>` 加 `sg-keyboard-open` 直接 `display:none` 隐藏 composer chips；
- `focusin` 用 `setTimeout(apply, 60/300)` 延时校准。

问题：

1. 键盘动画期间每一帧都在改固定根容器高度 → 整棵布局反复 reflow，视觉上「内容变形 / 抖动」；
2. Android `interactive-widget=resizes-content` 又改一次 layout，与 JS 的高度改写叠加成双重变换；
3. `translateY` 与浏览器自身的 visualViewport 滚动叠加，且在「高度 = 原高 − 键盘高」模型下
   会把 composer 额外推下键盘遮住区域；
4. 每次 scroll 硬拉 `window.scrollTo(0, 0)` 与浏览器把焦点输入滚进视口的原生行为对抗；
5. 隐藏 chips 是「藏内容」而非「让内容可滚动」，键盘弹起后信息丢失。

## 2. 参考实现（Orca mobile-web）拆解

| Orca 符号 | 语义 |
| --- | --- |
| `pOe(e)` | `(e.scale ?? 1) !== 1 ? null : Math.max(0, innerHeight - (e.height + e.offsetTop))` |
| `vq / KZt` | 订阅 `visualViewport` 的 `resize` + `scroll`；`useSyncExternalStore` 暴露 `keyboardHeight` |
| `vx({keyboardHeight, bottomInset, fillAvailable, platform})` | iOS：`max(0, kb - bottomInset)`（键盘高度含 home indicator 安全区）；Android / `fillAvailable`：`max(0, kb + bottomInset)` |
| sheet / composer inset | 数值变化用动画过渡（`duration: 250ms`，`S.value = B(qa, {duration: As})`），不是改根容器高度 |
| `uf(t)` | 元素可视矩形 = 元素边框内 padding-box ∩ `visualViewport` 可视带（`offsetTop .. offsetTop + height`）∩ 所有滚动祖先 rect |
| `Dk(t,e,n)` | 最小滚动 delta：目标比容器高 → 0；已在可视区 → 0；否则只补 `bottom - container.bottom` 或 `top - container.top` |
| `Bk(...)` | 逐级趟过 `overflowY: auto\|scroll` 且可滚的祖先，最后才动根滚动容器 |
| `4c0f…` | `ResizeObserver` 观察元素祖先链 + `focusin/focusout` + `vv resize/scroll` + `window resize/scroll` 驱动重新测量 |

Orca 的 `index.html` **没有** `interactive-widget=resizes-content`，viewport 只有
`width=device-width, initial-scale=1`；它靠 `visualViewport` 自己量键盘高度，再给容器加底部 inset。

## 3. 决策

### 3.1 键盘高度 hook：`src/utils/mobileKeyboard.ts`

- `rawKeyboardHeight(innerHeight, vv) = max(0, round(innerHeight - (vv.height + vv.offsetTop)))`；
  `vv.scale > 1.05`（双指缩放）视为缩放 → 返回 0（Orca `pOe` 的缩放保护，阈值按产品要求放宽到 1.05）。
- 平台判定 `detectMobilePlatform`：`/iP(ad|hone|od)/` 或 `MacIntel + maxTouchPoints > 1` → `ios`；
  `Android` → `android`；其余 `desktop`。
- `computeKeyboardInset`：
  - `ios`：`max(0, kb - env(safe-area-inset-bottom))`（用不可见探针读取 `env()` 计算值）；
  - `android`：`kb`；
  - `desktop`：`0`。
- `useMobileKeyboard()` 在 `visualViewport` `resize/scroll`、`window resize/orientationchange` 上
  用 `requestAnimationFrame` 合并后写 `--keyboard-inset: <n>px` 到 `<html>`。
- **移除** `--app-height`、`--app-offset-top`、`body.sg-app-lock`、`html.sg-keyboard-open`、
  每次 `vv.scroll` 的 `window.scrollTo(0, 0)`、以及 `focusin` 的 `setTimeout(60/300)` 延时滚动。

### 3.2 布局模型：shell 保持 100dvh，只过渡 `padding-bottom`

- `.sg-app-shell` 保持 `position: fixed; inset: 0; height: 100dvh`（不再有
  `height: var(--app-height)`，也没有 `transform`）。
- 改加 `padding-bottom: var(--keyboard-inset, 0px)` + `transition: padding-bottom 220ms ease-out`
  （`prefers-reduced-motion` 时关闭过渡），与 iOS/Android 键盘 ~250ms 动画同量级。
- `body` 基础样式常驻 `overflow: hidden; overscroll-behavior: none`（文档滚动只发生在内容容器，
  不靠键盘态临时 class）；`#root:has(> .sg-app-shell)` 继续 `height: 100%; overflow: hidden`。
- `index.html` 去掉 `interactive-widget=resizes-content`，只保留
  `width=device-width, initial-scale=1.0, viewport-fit=cover`：iOS 本来就不支持该提示；
  Android 默认 `resizes-visual` → `innerHeight` 不变、`vv.height` 缩，公式能算出键盘高度；
  旧版 `resizes-content` + JS 高度改写是双重变换。
- 关键几何结果：shell border-box 高度仍为视口高（测试 844 / 667），padding 占掉键盘高，
  主列（header → 内容区 → composer → MobileTabBar）可用高度 = 原高 − 键盘高：
  header `rect.top` 不动、composer 与 tabbar 底边落在键盘上沿、内容滚动区自然变矮。
- **`vv.offsetTop > 0` 的处理（实测选择：不 translate）**：
  `offsetTop` 已折进 `kb = innerHeight - (vv.height + offsetTop)`，因此 shell 内容底边
  `innerHeight - inset = vv.offsetTop + vv.height` 恰好对齐 visualViewport 可视带底边
  （键盘上沿）。若再 `translateY(offsetTop)`，在 shell 高度保持 100dvh 的模型下
  content 底边会被推到 `offsetTop + innerHeight - inset = vv.offsetTop*2 + vv.height`
  → composer 被压到键盘下方。故选择不 translate：iOS 若把 visualViewport 向下滚导致顶部
  header 部分离开可视带，这是系统自身滚动语义，但 composer 始终贴键盘上沿且不双补偿。
- `position: fixed` 的贴底元素不受 shell padding 影响（fixed 相对视口定位），
  因此 `.sg-fixed-bottom`（检索 composer）、`.sg-toast-host`、`.sg-route-prompt`
  的 `bottom` 公式加上 `+ var(--keyboard-inset, 0px)`。

### 3.3 Reveal：只滚焦点元素所在的滚动容器

- 事件源：`focusin`（输入 / textarea / select / contenteditable 及其他可聚焦元素）、
  `input`（捕获）、`visualViewport resize/scroll`、`window resize`、
  以及 `ResizeObserver` 观察焦点元素的祖先链（捕捉 shell padding 过渡 / 滚动区高度变化）。
  全部经 rAF 合并，**无 setTimeout 延时滚动**。
- 算法落地 `revealElementInScrollContainers`（语义对齐 `uf` / `Dk` / `Bk`）：
  1. 可视带 = `[vv.offsetTop, vv.offsetTop + vv.height]`（无 vv 时退化为
     `[0, innerHeight]`）；
  2. 对每个可滚动祖先（`overflow-y: auto|scroll` 且 `scrollHeight > clientHeight`），
     把容器 rect 与外层所有 `overflow-y: auto|scroll|hidden|clip` 祖先 rect 求交；
  3. `computeRevealDelta(containerRect, targetRect, bandTop, bandBottom)`：
     目标高于可视带 → 0；已完整在带内 → 0；否则只取超出底/顶的最小 delta；
  4. 从内到外逐级 `scrollTop = clamp(scrollTop + delta, 0, scrollHeight - clientHeight)`；
  5. **绝不触碰 `window.scrollY` / `documentElement.scrollTop`，不调用 `scrollIntoView`**。
- 键盘收起（`kb → 0`）后：resize / ResizeObserver 触发的 reveal 直接跳过（避免多余滚动；
  容器变高后浏览器按新 `maxScroll` 自然钳制 `scrollTop`）；padding-bottom 过渡回 0。
- 去掉「键盘态隐藏 chips」：`.sg-composer-suggestions` 在键盘态保持可见，由内容区滚动容纳。

## 4. 验证

- 新增单测 `src/utils/mobileKeyboard.test.ts` 6 条：平台判定、`pOe` 公式含 offsetTop / 负数归零、
  缩放忽略、平台 inset（iOS 安全区 / Android / desktop）、reveal delta（在带内 / 超底 / 超顶 /
  高于可视带 / 无交集）。
- 新增 `docs/qa/run-output-verify/verify-mobile-kb.mjs`（DOM 断言，零截图）：
  390×844 / 375×667 模拟键盘 300px + 桌面 1440×900 → **17 PASS / 0 FAIL**
  （证据 `mobile-kb.txt` / `mobile-kb.md`）：
  - `--keyboard-inset=300px`、shell 高度仍 844 / 667、`padding-bottom=300px`、`transform: none`；
  - header top=0 不变、`window.scrollY=0` / `documentElement.scrollTop=0` 全程；
  - tabbar / composer 底边 ≤ 键盘上沿（544 / 367）；
  - 内容区可滚动，`focus({preventScroll:true})` 聚焦底部列表项后，仅其滚动容器 `scrollTop` 增加
    （390: 0→126；375: 0→303），目标底边进入滚动容器 / 可视带（332 / 155 ≤ 544 / 367）；
  - offsetTop=80 折进 kb（`844-(464+80)=300`）仍 inset=300 且不 translate；
  - 收起后 padding=0、inset=0、scrollTop 仅被浏览器按新 maxScroll 钳制；
  - 桌面 shell=900、padding=0、inset=0、侧栏 64、composer 在视口内。
- 既有脚本更新断言并全绿：`verify-mobile-e2e.mjs` **106 PASS / 0 FAIL**、
  `verify-mobile-polish.mjs` **196 PASS / 0 FAIL**（均去除 `--app-height` / `sg-keyboard-open` /
  `interactive-widget` 旧断言，改为 shell 高度不变 + padding-bottom + inset）。
- `pnpm check`：`tsc --noEmit` 通过；单测 `tests 1088 / pass 1072 / fail 0 / skipped 16`
  （基线 1082 / 1066 / 0 / 16，新增 6 条）；`vite build` 成功；零新依赖。

## 5. 后果与边界

- 优点：键盘动画只改一个 `padding-bottom`（配合过渡），根容器几何稳定、无 transform、
  无文档滚动对抗；内容区滚动 + reveal 保证焦点元素可见；Android 不再双重缩放。
- 固定全屏弹层（如移动端「更多」、设置里的底部抽屉）不在 shell padding 内：它们自身仍占满
  视口，内部滚动时会由 reveal 按 visualViewport 可视带把焦点元素带入可见区。
- iOS 真机 `env(safe-area-inset-bottom)` 非 0 时 inset 会减掉 home indicator 高度；
  无头验证环境该值为 0，因此脚本断言 300px；真机需人工确认键盘与 composer 间距。
- 桌面端 `platform=desktop` → inset 恒 0，shell 与旧版（去掉 transform 后为 none）一致，
  布局文档 §4.4 契约不变。
