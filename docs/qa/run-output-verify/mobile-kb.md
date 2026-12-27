# 移动端键盘适配（Orca inset 模型）DOM 断言验证

- 日期：2026-12-27
- 环境：本机 Chromium（`C:/Program Files/Google/Chrome/Application/chrome.exe`，headless，puppeteer-core）+ `pnpm dev`（`PORT=3310`，`SHIGUANG_DATA_DIR` 指向种子数据副本）
- 脚本：`docs/qa/run-output-verify/verify-mobile-kb.mjs`（纯 DOM/JS 断言，**零截图**）
- 原始输出：`docs/qa/run-output-verify/mobile-kb.txt`
- 结果：**17 PASS / 0 FAIL**
- 设计说明：[ADR-020](../adr/020-mobile-keyboard-inset.md)

## 模拟方式

- 移动端用 iPhone UA（`platform=ios`，无头环境 `env(safe-area-inset-bottom)=0` → inset = kb）；
- 注入可驱动 `visualViewport` 代理（默认透传真实尺寸；测试改 `height/offsetTop/scale` 并派发 `resize` + `scroll`）；
- `window.innerHeight` 保持 844 / 667（对齐 `resizes-visual`：键盘不缩 layout viewport，只缩 visualViewport）；
- 聚焦底部列表项时用 `focus({ preventScroll: true })` 屏蔽浏览器默认滚动，确保 `scrollTop` 变化来自我们的 reveal。

## 断言与实测

| 断言 | 实测 | 结果 |
| --- | --- | --- |
| 键盘前：shell=100dvh / padding-bottom=0 / `--keyboard-inset=0px` / header top=0 / 无文档滚动 | shellH 844 / 667，padding 0px，inset 0px，transform none，body overflow hidden | PASS |
| shell padding-bottom ~220ms 过渡（`padding-bottom` / `0.22s`） | transition `padding-bottom`，duration `0.22s` | PASS |
| 键盘弹起 300：`--keyboard-inset=300px`；shell 高度仍 844 / 667；padding-bottom=300px | inset 300px，shell h=844 / 667 top=0，padding 300px，无 `--app-height` / `--app-offset-top` | PASS |
| header 位置不动（top=0）且 `window.scrollY=0` / `documentElement.scrollTop=0` 全程 | header top 0，scrollY 0，docScrollTop 0 | PASS |
| 内容区 / composer / tabbar 被抬到键盘上方 | 390：tabbar.bottom=544，composer bottom=486；375：tabbar.bottom=367，composer bottom=309 | PASS |
| 内容区可滚动 + 聚焦底部列表项只滚其滚动容器 + 元素进入可视带 | 390：scrollTop 0→126，目标 bottom=332 ≤ 容器 bottom 332 ≤ 544；375：0→303，bottom=155 ≤ 容器 bottom 155 ≤ 367；window scrollY 0 | PASS |
| offsetTop=80 折进 kb（`844-(464+80)=300`）：inset=300，不 translate | inset 300px，padding 300px，transform none，shellTop 0 | PASS |
| 键盘收起：padding-bottom=0 / inset=0 / shell 仍=full / 不做多余滚动 | 390：scrollTop 126→0（新 maxScroll=0 浏览器钳制）；375：303→82（新 maxScroll=82）；window scrollY 0 | PASS |
| 桌面 1440×900 无回归 | shellH 900，padding 0，inset 0，transform none，header top 0，aside 64，composer bottom 744，无横向溢出 | PASS |

## 回归脚本

- `verify-mobile-e2e.mjs`：**106 PASS / 0 FAIL**（键盘段改为 shell 高度不变 + padding-bottom=300 + inset=300 + offsetTop 折进 kb；viewport meta 断言改为无 `interactive-widget`）
- `verify-mobile-polish.mjs`：**196 PASS / 0 FAIL**（键盘段改为 shell=844 + padding-bottom=300 + `--keyboard-inset=300px` + chips 保留可见；内容滚动区 h=284 ≥ 180 仍可滚 120px）
- `pnpm check`：`tsc --noEmit` 通过；单测 `tests 1088 / pass 1072 / fail 0 / skipped 16`；`vite build` 成功。
