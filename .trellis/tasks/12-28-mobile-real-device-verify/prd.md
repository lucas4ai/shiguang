# 手机端真机复验

## 状态

- **waiting** —— 对应 Orca Item **#34**，等 owner 在真机上执行/提供结果后再推进；实现侧（ADR-020 键盘适配）已落地，本任务是**真机验证与问题登记**。

## Goal

在真实手机（iOS Safari / Android Chrome，经线上实例或局域网可达服务）上复验拾光移动端核心链路与体验，确认桌面改动未引入移动端回归，并把发现的问题收敛成可执行修复项。

## 复验范围（对应既有契约与 ADR）

1. **骨架与滚动（布局铁律）**：`docs/object-ui-contract.md` §4.4 —— 视口外壳 `h-screen overflow-hidden`、滚动列每段 `min-h-0`、关键信息区（移动端唯一顶栏）固定、只有内容区滚动、底部 composer 完整落在视口底部且几何不随内容滚动。
2. **键盘适配（ADR-020）**：`docs/adr/020-mobile-keyboard-inset.md` —— `visualViewport` 键盘高度 + 底部 inset + 滚动容器 reveal；键盘弹起不抖动/不双重变换、不隐藏 composer chips、不强行 `scrollTo(0,0)`；实现与单测见 `src/utils/mobileKeyboard.ts` / `mobileKeyboard.test.ts`。
3. **移动端降级视图**：对象页表格在窄屏降级紧凑卡片（Todo / Contact / Idea / Clip / Bill 等），9 类对象双视图可达；顶部栏为唯一标题来源。
4. **触摸热区与控件**：移动 `h-11`、checkbox 44px 透明热区（`ObjectCheckbox`）、图标按钮 `aria-label`、hover 才可见的信息（日历图例）触屏可点（click/焦点可达）。
5. **字体与深浅色**：`docs/design/typography.md` 6 档 token；移动端浅/深色一致；Inter 加载与 `tabular-nums` 生效。
6. **关键流程**：首页 capture 提交（文字 / 图片 / 音频）→ AI 分流结果反馈；对象详情编辑与返回；日历/搜索；到点提醒 toast；离线/弱网失败降级提示。

## Acceptance Criteria

- [ ] 真机（至少 1 台 iOS + 1 台 Android）完成上述 1–6 项复验，逐项记录 通过 / 问题描述 / 截图。
- [ ] 无键盘弹起抖动或 composer 被遮挡；无整页双滚动条；关键信息区不随内容滚走。
- [ ] 发现的问题：能当场修的按 `pnpm check` 全绿 + 新增纯函数单测提交；不能当场修的登记为后续任务（附复现步骤与截图）。
- [ ] 复验记录文档化（建议 `docs/design/ui-mobile-acceptance.md` 或按 owner 口径归档），并附真机截图目录。

## 参考

- Orca Item #34（waiting 来源）。
- `docs/adr/020-mobile-keyboard-inset.md`、`docs/object-ui-contract.md` §4.4。
- `docs/design/ui-r1-acceptance.md`（移动端降级卡片 / 44px 热区等既有验收口径）、`docs/design/ui-r8-acceptance.md`（对象页统一与表格不变量）。
- 相关实现：`src/design/useMobileViewport.ts`、`src/utils/mobileKeyboard.ts`、`src/components/MobileTabBar.tsx`、`src/components/MobileMorePage.tsx`。

## Notes

- 本任务当前为 **waiting**：需要 owner 在真机环境提供验证结果（或授权在真机代理执行）后再更新状态与验收。
- 依赖前序：R8 UI（对象切换去闪烁 + Apple HIG，任务 `12-28-ui-r8-no-flicker-hig`）合并后再做真机复验，避免基于旧版本发现已修问题。
