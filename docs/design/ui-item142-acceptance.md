# Item 142 验收报告 — shiguang v3.0 阶段 6A

> 记录页重构 + 左侧栏交互修正 + 对象总览密度（R31 **P0-4** / **P2-1** / **P2-5** / **P2-7 桌面部分**）
> 基线：`e41fd69`（v3.0 阶段 1–5）；规范：`docs/design/design.md` §26.2 / §26.3 / §27.2（本次先登记「Item 142 落地细化」）+ §31.4。
> 实测脚本：`scripts/verify-item142-cdp.mjs`（自包含：独立端口 + 临时 `SHIGUANG_DATA_DIR`，不触碰 3000 / `~/.shiguang/data`；seeded 与 empty 两个隔离实例）。
> 实测证据：`docs/design/ui-item142-shots/metrics.json`（43 断言全过）+ 12 张截图。

## 1. 交付改动清单

| 文件 | 改动 |
| --- | --- |
| `docs/design/design.md` | 规范先行：§26.2 新增「Item 142 落地细化」（度量锚点 / 移动端落底口径 / 空态 / 今日状态条 / 4 块来源与上限）；§26.3 增补标签并入 meta 行与 `ObjectOverviewCard` 落地参数；§27.2 细化 flyout `x = 当前可见侧栏右缘 + 4`、点击父项默认子项、固定展开态父项行为、`nav.scrollTop` nearest、数据锚点与 active 竖条；§31.4 登记阶段 6A 关闭项 |
| `src/features/home/useHomeFacts.ts` ★新建 | 纯函数 `buildHomeFacts()`（今日状态 / 待处理前 2+前 2 / AI 结果 ≤2 按时间倒序 / 最近活动 ≤4）+ `formatHomeRelativeTime()` + 薄 hook `useHomeFacts()` |
| `src/features/home/RecordPage.tsx` ★新建 | 记录页 4 块信息架构（`data-home-block=today/pending/ai/activity`）+ 空态块（16/600 标题 + 14/400 说明 + 3 chips）+ 布局铁律（`max-w-2xl` 列 / `flex-1 min-h-0 overflow-y-auto` 唯一滚动 / `data-home-composer` `shrink-0` 列最后成员 / `data-home-digest="facts\|empty"`） |
| `src/App.tsx` | 仅 capture/objects 两段：① capture `main` 去掉恒 `justify-center`（仍 `overflow-hidden`），改挂 `<RecordPage>`（传 `pendingReviews` / `ingestHistory` / `onNavigateView`）；② 对象总览列表 → `grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3` + `<ObjectOverviewCard>`；删去仅供旧首页用的 2 个回调与 `HomeDigestPanel` 引用（其余段 0 改动） |
| `src/features/home/HomeDigestPanel.tsx` | **保留不引用**（按任务约定：验收通过后可切换/清理；`uiR12HomeBreathing` 等旧断言不变） |
| `src/components/shared/SidebarFlyout.tsx` ★新建 | 折叠态子项 flyout：宽 180 / 项高 32 / `surface-1` + hairline + popover 投影 / 最多 8 项内部滚动 / active `surface-2` + 2px accent 竖条 h20 / `role=menu` + ↑↓ Home End + Esc 归还焦点 |
| `src/components/ProgressiveSidebar.tsx` | ① hover/focus-within 覆盖层不再 `.sg-material`，改不透明 `bg-surface`（surface-1）+ hairline + popover 阴影（P2-1）；② **hover 覆盖层不内联分组**（内联子项仅固定展开态 → 垂直位不变铁律）；③ 分组项折叠态走 `SidebarFlyout`（hover 120ms / 点击父项 → 默认子项 / 箭头开合 / `→` 打开且焦点进入）；④ Esc 收起 hover 展开（全局 + 面板）、`:focus-within` 展开、`↑/↓` roving、`title` 全量文案；⑤ active `surface-2` 底 + 左侧 2px accent 竖条（h20）；⑥ `data-sidebar-surface/expanded/overlay/nav` 锚点、`nav.scrollTop` 仅 nearest 调整（不重置/不用 `scrollIntoView`）、`prefers-reduced-motion` 关过渡 |
| `src/components/ObjectOverviewCard.tsx` ★新建 | 对象总览卡：`p-3` / meta 12/17（类型 · 状态 · 时间 + 标签并入右缘前 2 个）/ 标题 14/500 leading-5 单行截断 + `title` / 摘要 14/400 leading-5 单行截断；`surface-1` + hairline + 圆角 12；hover `surface-2` + hairline-strong；focus 2px 环；`role=button` + Enter/Space |
| `src/index.css` | **未改**（复用既有 `--sg-sidebar-*` / `--sg-shadow-popover` / `.sg-text-2xs` 等 token；`.sg-material` 保留给移动 Tab Bar） |
| `src/utils/uiItem142.test.ts` ★新建 | 9 个单测：规范落地 / 记录页 4 块与布局锚点 / 旧面板保留不引用 / `buildHomeFacts`（空态·今日·待处理·AI·活动）/ 侧栏垂直位与不透明 / flyout 与 active 竖条 / 对象总览密度 |
| `src/utils/uiR12HomeBreathing.test.ts` | 校准 App capture 分支断言（`'items-center overflow-hidden'`，列宽 `max-w-2xl` 移到 RecordPage）；R12 不变量（旧面板 `max-w-4xl` / 一页不滚动 / 空态居中·有事实顶排）保留 |
| `scripts/verify-item142-cdp.mjs` ★新建 | 43 条 CDP 实测断言 + metrics.json + 12 张截图 |

> 未触碰：DataView 核心、日历、设置页、移动端专属 CSS/组件、仓库/服务端 API。

## 2. 实测证据（`verify-item142-cdp.mjs` · 43 passed / 0 failed）

### 2.1 记录页 P0-4（有事实 · 四视口）

| 视口 | `data-home-digest` | digest.top | 首块 top | composer bottom（gap） | `main.scrollH/clientH` | 块（顺序） | 行高 | 块标题 |
| --- | --- | ---: | ---: | --- | --- | --- | --- | --- |
| 1440×900 | `facts` | 16 | 16 | 884（视口底 −16） | 900 / 900 | today, pending, ai, activity | 40 ×7 | 12/600/uppercase |
| 1440×700 | `facts` | 16 | 16 | 684（−16） | 700 / 700 | 同上 | 40 ×7 | 12/600/uppercase |
| 1024×640 | `facts` | 16 | 16 | 624（−16） | 640 / 640 | 同上 | 40 ×7 | 12/600/uppercase |
| 390×844 | `facts` | 12 | 44（手机大标题在上） | 803（main 底 803，Tab Bar 41） | 803 / 803 | 同上 | 40 ×7 | 12/600/uppercase |

- 今日状态条高 40（日期 14/500 + `完成 1/3` + 11/500 徽标「已结算 / 待确认 1」）；摘要 3 条 badges `sg-text-2xs` = 11/500。
- 深色 1440×900：同上（digest 16 / 一屏 / 4 块）。
- 推荐 chips（桌面 1440×900 / 1440×700 / 1024×640）：`flex-wrap: wrap`、4 chips 占 2 行、`scrollWidth === clientWidth`（无横滑裁切）、每 chip 完整落在列内（P2-7 桌面部分）。
- 手机 chips 横滑（`flex-wrap: nowrap` + 内部横滚）留给阶段 6B/7（P2-7 手机部分）。

### 2.2 记录页空态（0 对象 · 独立 empty 实例）

- `data-home-digest="empty"`、`grid place-items-center`、内容区 `align-items: center`、空态块中心与内容区中心差值 ≤6px；
- 主标题 `16px/600`「今天想记点什么？」+ 说明 14/400 + 3 条 chips；
- composer 仍落底（1440×900 gap 16；390×844 `main.bottom − composer.bottom = 0`）、`main.scrollH === clientH`、一屏不滚动。

### 2.3 左侧栏（§27 · P2-1；1440×900 浅 / 深）

| 断言 | 浅色 | 深色 |
| --- | --- | --- |
| aside 恒 64 / main.left 不变（不推挤）；覆盖层展开 216 | ✅（64→64；main left 64→64；surface 216） | ✅ |
| 垂直位不变：一级项 / 分区标题 / 头部 top 最大差值 | **0px**（项 0 / 分区 0,0 / 头部 0） | **0px** |
| 原指针位置 `elementFromPoint` 命中同一项 | ✅ `pending → pending` | ✅ |
| 覆盖层不透明（背景 alpha = 1，`rgb(245,246,246)`，无 backdrop-filter，popover 阴影） | ✅ | ✅ |
| active 2px accent 竖条（w 2 / h 20）+ `surface-2` 底（`rgb(246,247,247)`） | ✅ | ✅ |
| Esc 收起 + `nav.scrollTop` 保持（0 → 0） | ✅ | ✅ |
| hover 离开收起（surface 64 / expanded=false）+ 项 top 不变 + scrollTop 保持 | ✅ | ✅ |

- 子项 flyout（折叠态，`view=todo`）：hover 分组项「对象」→ `left = 220`（可见右缘 216 + 4）、`top = 244`（= 父项 top ±0）、宽 180、高 268（≤8 项内部滚动）、项高 32、`rgb(245,246,246)` 不透明、圆角 8px、popover 阴影；
- active 子项「待办」：`surface-2` 底 + 2px accent 竖条（w2 / h20）；
- 指针进入 flyout 保持展开；点击子项「笔记」→ 导航成功（`shiguang_last_view=note`）并关闭 flyout；
- 键盘：聚焦「对象」→ 自动展开（`expanded=true`）→ `→` 打开 flyout 且焦点进入 active 子项 `todo` → `Esc` 关闭并归还焦点到父项 `objects`。

### 2.4 对象总览密度（§26.3 · P2-5）

| 视口 | 卡数 / 首屏完整可见 | 单卡高 | 列数 | 溢出 | 字体（标题 / 摘要 / meta） |
| --- | --- | --- | --- | --- | --- |
| 1440×900 浅色 | 14 / **14** | 65–**87**（≤88） | 3 | 无（页面 / main / 卡 均无横溢） | 14px/500/20px 单行；14px/400/20px 单行；12px/17px |
| 1440×900 深色 | 14 / **14** | 65–**87** | 3 | 无 | 同上 |
| 1024×640 浅色 | 14 / **10** | 65–**87** | 2 | 无 | 同上 |

## 3. 质量门

- `pnpm typecheck` ✅
- `pnpm test`（含新增 `uiItem142.test.ts` 9 用例 + 校准后 `uiR12HomeBreathing.test.ts`）✅
- `pnpm build`（vite + server.js）✅
- `pnpm check` ✅（见提交前实跑）

## 4. 遗留 / 说明

1. **旧 `HomeDigestPanel.tsx` 保留不引用**（任务约定「验收通过后可切换/不再引用」）：`HomeDigestPanel` + `homeDigestRows.ts` 仍在仓库，相关旧断言（`uiItem107` / `uiItem114` / `uiItem117` / `uiR18` 等）继续锁定其不变量；后续清理时一并退役。
2. **P2-7 手机部分**（chips 横滑 + 右缘渐隐 / 40 热区 / 详情空描述 placeholder）与设置页 P0-3 / P1-3 / P1-6 属阶段 6B/7，本 item 未改移动端专属段。
3. **历史 CDP 脚本口径**：`verify-item100…141` 等旧脚本的侧栏 helper 假设「hover 展开时分组子项内联在 DOM」；按 Item 142 §27.2 规格子项已改走 `SidebarFlyout`（hover/点击分组项或点箭头后子项才出现）。历史脚本按各自基线冻结未改；需要复跑时在 clickTab helper 里先点 `[aria-label="折叠对象"]`/`[aria-label="展开对象"]` 打开 flyout，或用 `verify-item142-cdp.mjs` 的侧栏断言。
4. **记录页 4 块数据上限**：待处理 = 待确认前 2 + 逾期待办前 2（≤4 行）；AI 结果 = 最近成功整理 + 每日结算（≤2）；最近活动 = `updated_at` 降序前 4；无内容块整块隐藏，今日状态始终显示。
5. **未改** `src/index.css`、DataView、日历、设置、服务端；`App.tsx` 仅 capture/objects 两段最小化改动。
