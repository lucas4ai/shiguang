# PRD — 输入框上方快捷推荐样式收敛（去框、小字、弱化）

## 背景 / Owner 原话（2026-12-28）

「shiguang 输入框上面的输入有点奇怪，这个可以参考其他 ai 对话，就是给一些推荐，不需要推荐块再加框，且字体应该小一点，不能变成重点的」

现状：`CaptureComposer` 中 `[data-composer-suggestions]` 外层是 `rounded-xl border border-line/70 bg-surface-muted/35` 的卡片块，每个 chip 又带 `rounded-lg border`、首项 `accent` 高亮、彩色带框 icon 盒与 `font-medium` 文字；视觉权重超过输入框本身。

## 目标

把 composer 上方快捷推荐改成主流 AI 对话产品那种轻量推荐：**无边框、无卡片底、字体最小档、字重与颜色弱化，不再抢输入框焦点**。

## 需求与验收标准

1. **去框**：推荐区容器去掉 border / 背景块 / 圆角卡片观感；每个推荐项不描边、不卡片化；hover / focus 时才出现轻微底色或下划线反馈。
2. **小字**：只用既有 typography 最小档 `text-meta`（12/16，`docs/design/typography.md`），不新增字号档位、不使用 `text-[Npx]`；`src/utils/typography.test.ts` 通过。
3. **不抢焦点**：常规字重（400），次级/弱化色（`text-ink-muted` 等 token）；首项不再做主按钮式高亮；彩色 icon 盒去除或弱化为不可抢眼的元素。
4. **位置与交互不变**：紧贴输入框上沿、位于 `.sg-composer-shell` 外部上方；横向排布可滚动，移动端不换行、隐藏滚动条；点击只把模板写入输入框并聚焦，不自动提交。
5. **可达性与触控**：保留 `role=group` / `aria-label="快捷指令推荐"` / `data-composer-suggestions` / `data-suggestion` / `data-suggestion-template` / `data-suggestion-primary` 等测试钩子与键盘可达；移动端 32px 视觉 + `::before` 44px 热区（R9 口径）不变；浅/深色模式均正常，遵循 `prefers-reduced-motion`。
6. **不动范围**：不改后端、AI 分流/多供应商、对象 schema、检索、灵感图谱；只改推荐区相关组件/样式/测试/文档。

## 验证

- `pnpm check` 全绿（typecheck + tests + build），`typography.test.ts` 通过。
- 桌面 1440 + 移动 390/375 浅/深色改前/改后截图落 `docs/design/ui-r10-shots/`，写简短验收记录 `docs/design/ui-r10-composer-suggestions.md`，标注 R9 不变量未被破坏。
- 提交 rebase 后推 `origin/main`，核对 CI / 线上样式生效状态。
