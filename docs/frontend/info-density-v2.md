# 拾光信息密度 v2 —— 内容优先 / 样式统一清单（PC + 手机）

> 基线：`main b4c25e5`。最高原则（owner）：**屏幕主体是内容与数据，而非视图、状态、说明文字**。
> 本文记录逐页删掉了什么、统一后的密度与字阶 token、改前/改后高度对照（静态解析口径，
> 最终以 `docs/qa/run-output-verify/verify-density.mjs` 浏览器 DOM 断言复测为准）。

## 1. 现状证据（基线 b4c25e5，file:line）

| 页面 | 冗余说明 / 重复计数 / 过大 chrome 证据 |
| --- | --- |
| `src/features/TodoView.tsx:433-461` | `ObjectPageHeader description="时间分组 / 优先级 / 三视图"` + 长 `descriptionTitle`；`HeaderStrip` 三条 `hint`（`共 N 条待办` / `按本地日期统计` / `建议先处理`/`没有逾期`）；`EMPTY_COPY` 49 字长说明；`ViewSwitcher` + `UnderlineTabBar` + `CountLine` 四行工具条 |
| `src/features/event/EventView.tsx:546-585` | `description="今天 / 即将 / 已过 · 月历"` + `descriptionTitle`；`meta="${events.length} 条日程"` 与 CountLine 重复；`HeaderStrip` 三条 `hint`（`今天要赴约` / `未来日程` / `历史归档`）与分组标题计数重复；空态说明 28 字 |
| `src/features/bill/BillView.tsx:99-144,268-294` | `description="扣款排序 · 待付高亮"` + `meta="${bills.length} 笔账单"`；`HeaderStrip` 3 行 hint；独立 `renderReminderBanner` 重复「未来 7 天待扣 N 笔」并附「建议尽快处理」；空态说明 47 字；`text-[10px]` 计费周期 |
| `src/features/contact/ContactView.tsx:288-321` | `description="人物档案 · 生日提醒"` + `meta`；空态说明 64 字；`ContactListRow` 桌面 `px-4 py-2.5`、手机 `text-[11px]` 混用 |
| `src/features/notes/../NotesView.tsx:83-92,184-256,272-313` | `EmptyFiltered` `py-12` 大块；7 处 `text-[10px]`；卡片 `p-4` / 列表 `px-4 py-3` 与共享行不统一；`CountLine extra` 重复分类/标签数 |
| `src/features/idea/IdeaView.tsx:287-336` | `description="火花 → 孵化中 → 可立项"` + `meta`；`HeaderStrip` 全部/待孵化/可立项三项与筛选 tab 计数完全重复 + 3 条 hint；空态 51 字 |
| `src/features/task/TaskView.tsx:321-375` | `description="异步执行 · 待授权可见"` + `meta="N 个任务 · M 个待授权 · V 切换列表 ⇄ 看板"`（快捷键说明塞进页面）；`HeaderStrip` 三项与状态 tab 重复 + 3 条 hint；空态 44 字；根 `space-y-5` |
| `src/features/clip/ClipView.tsx:247-300` | `description="链接收藏 · 高亮回看"` + `meta`；`HeaderStrip` 全部/未回看/已回看三项与筛选 tab 重复 + 3 条 hint；空态 44 字 |
| `src/features/media/MediaView.tsx:299-355` | `description="白板 / 票据 / 照片回看"` + `meta`；`HeaderStrip` 全部媒体/未回看/音视频与类型 tab + CountLine 重复 + 3 条 hint；空态 32 字 |
| `src/features/custom/GenericObjectView.tsx:208-255` | `description` + `descriptionTitle` + `meta="N 条X · M 个字段"`；`HeaderStrip` 重复总数与 CountLine + 2 条 hint；空态长引导；独立 facet 工具条 |
| `src/features/home/HomeDigestPanel.tsx:258,316,343` | 区块标题 13px（统一到 14px）；其余已是单行事实，无重复说明 |
| `src/features/SearchView.tsx:365-371,540,661-682` | 英雄区 `pt-[9vh]` + `h-14` 输入；空态 `py-16` / `py-14`；结果正文 `text-sm`；`text-[10px]` 命中字段 |
| `src/features/HistoryView.tsx:102-130` | 页头描述 54 字（两行）；按钮 `px-3 py-2` 与共享按钮档不统一 |
| `src/features/SettingsView.tsx:326-356,349-354,609-656` | 页头两行描述 + 三组副标题说明（同一信息说三遍）；卡片 `p-4 sm:p-5`、`text-base` 小标题偏大；`space-y-4 sm:space-y-8` |
| `src/features/CaptureComposer.tsx:974-1000,1045-1641` | 手机 chips `min-h-11`(44px) + `mb-1.5`；composer 卡 `px-4 pt-2` + 工具栏按钮全 44px，整卡约 110-130px，占手机屏底约 1/5 |
| 全仓字号 | 基线 `text-[10px]` 95 处、`text-[10.5px]` 多处、`text-[9px]` 多处；`DESIGN_TYPE_SCALE.detailTitle` 24px 偏大 |

## 2. 逐页「删了什么」清单（信息只说一次）

| 页面 | 删除 / 收起的可见文案与控件 |
| --- | --- |
| 待办 Todo | 删页头 `description` 行（原文移至标题 tooltip）；删页头 `meta`；删 `HeaderStrip` 整条（3 个 hint + 未完成/今天/逾期与 tab/CountLine 重复）；`ViewSwitcher` 内嵌页头一行；搜索+排序收进「筛选」弹层；空态说明缩为 ≤16 字；今天到期/已逾期只在 CountLine 说一次 |
| 日程 Event | 删页头 `description` 行与 `meta`；删 `HeaderStrip` 3 项 + 3 条 hint（分组标题已有计数）；`ViewSwitcher` 内嵌页头；搜索+排序收进「筛选」；空态缩为「点右上 + 新建或说一句话。」 |
| 账单 Bill | 删页头 `description` 行与 `meta`；删 `HeaderStrip` 3 条 hint（保留 label+value 两行金额事实）；删独立待扣横幅（与「未来 7 天待扣」重复）；逾期数只在 CountLine 说一次；搜索+排序收进「筛选」；空态缩为 13 字 |
| 联系人 Contact | 删页头 `description` 行与 `meta`；`ViewSwitcher` 内嵌页头；搜索+排序收进「筛选」；空态缩为 14 字；生日提醒横幅保留（唯一事实，非状态徽标） |
| 笔记 Note | 空态由 `py-12` 大块改为共享 `EmptyState`（`py-6 sm:py-10`、一行说明）；搜索+排序收进「筛选」；`text-[10px]` 全量升到 11px；卡片/行 padding 统一 |
| 灵感 Idea | 删页头 `description` 行与 `meta`；删 `HeaderStrip` 3 项 + 3 条 hint（与成熟度 tab 重复）；`ViewSwitcher` 内嵌页头；搜索+排序收进「筛选」；空态缩为一句话 |
| 任务 Task | 删页头 `description` 行与 `meta`（含快捷键解释）；删 `HeaderStrip` 3 项 + 3 条 hint（与状态 tab 重复）；`ViewSwitcher` 内嵌页头；搜索/排序/权限筛选收进「筛选」；空态缩为一句话 |
| 剪藏 Clip | 删页头 `description` 行与 `meta`；删 `HeaderStrip` 3 项 + 3 条 hint（与回看状态 tab 重复）；`ViewSwitcher` 内嵌页头；搜索/排序/导出收进「筛选」；空态缩为一句话 |
| 视觉 Media | 删页头 `description` 行与 `meta`；删 `HeaderStrip` 3 项 + 3 条 hint；时间线粒度收进「筛选」；`ViewSwitcher` 内嵌页头；空态缩为一句话 |
| 自定义对象 Custom | 删页头 `description` 行与 `meta`；删 `HeaderStrip`（与 CountLine 重复）；`ViewSwitcher` 内嵌页头；搜索/排序/枚举 facet 收进「筛选」；数值合计移到 CountLine `extra`；空态缩为一句话 |
| 首页 Home | 无冗余删除；三秒事实区区块标题 13→14px，正文维持 13px、meta 11-12px；composer/chips 按新密度收紧 |
| 检索 Search | 英雄区 `pt-[9vh]`→`pt-1 sm:pt-3`、标题 22→20px、输入 56→44/48px；空态 `py-16`→`py-6 sm:py-10`、两行说明缩为一行；结果正文 `text-sm`→13px |
| 历史 History | 页头两行 54 字描述缩为「输入、分流与操作统一留痕。」一行，全文移到标题 `title` tooltip；按钮统一 44/36 高 |
| 设置 Settings | 页头两行描述缩为「数据 · 自动化 · 高级，日常只需第一组。」，原文移到 tooltip；删三组副标题列表说明；卡片 `p-4 sm:p-5`→`p-3 sm:p-4`、小标题 `text-base`→14px；根间距 `sm:space-y-8`→`sm:space-y-5` |

**统一口径**：`ObjectPageHeader` 不再渲染 `data-page-desc` 与 `data-page-meta`；`HeaderStrip` 不再渲染 `stat.hint`；计数只由 `CountLine`（或筛选 tab）承担，页面级说明文字归零（长说明仅留在标题 `title` 属性供桌面 hover）。

## 3. 统一密度与字阶 token

来源：`src/utils/typography.ts`、`src/design/designTokens.ts`、`src/index.css` 末尾追加段。

| 层级 | 手机 | 桌面 |
| --- | --- | --- |
| 页面标题 | 18px / leading-5 | 20px / leading-7 |
| 区块标题 | 14px / leading-5 | 14px / leading-5 |
| 行标题 | 13px / leading-5 | 14px / leading-5 |
| 正文 | 13px | 13px |
| 辅助 meta | 11px | 11–12px（无 10px 正文） |

| 密度项 | 手机 | 桌面 |
| --- | --- | --- |
| chrome 行高（ViewSwitcher / UnderlineTabBar / 工具条） | 44px | 36px（页头内嵌视图档 32px） |
| 主按钮（`DENSITY.button.primary`） | 44×44 图标 CTA | 36px 高带文字 |
| 次按钮 / 图标按钮 | 44px（视觉 32px + 44px 热区仅限 composer） | 36px（≥32） |
| 列表行 / 卡片 padding | `px-3 py-2.5` | `px-4 py-3`（卡片 `p-3 sm:p-4`） |
| 区块间距 | `space-y-2`（8px） | `space-y-3`（12px） |
| EmptyState | 图标圈 32px、`py-6` | 图标圈 32px、`py-10` |
| 推荐 chips / composer 工具栏图标 | 视觉 30–32px、`::before/::after` 命中区 ≥44px | chips 11px、按钮 36px（保持原档） |

## 4. 改前 / 改后高度对照（静态 class 解析估算）

> 改前按 b4c25e5 的实际 Tailwind class 与 `docs/qa/run-output-verify/mobile-polish.md` 实测
> （页头 44、摘要槽 58、Tab 行 40–44）累加；改后按新 token 累加（页面内首个 chrome → 首条数据行）。
> 浏览器 DOM 精确值由 `verify-density.mjs` 输出（`DENSITY_SUMMARY`）。

### 4.1 页头顶 → 首条对象行 / chrome 垂直占比

| 页面 | 手机改前 px（占比） | 手机改后 px（占比） | 降幅 | 桌面改前 px（占比） | 桌面改后 px（占比） | 降幅 |
| --- | --- | --- | --- | --- | --- | --- |
| 待办 | 236 (28.0%) | 128 (15.2%) | −45.8% | 306 (34.0%) | 124 (13.8%) | −59.5% |
| 日程 | 162 (19.2%) | 96 (11.4%) | −40.7% | 306 (34.0%) | 84 (9.3%) | −72.5% |
| 账单 | 230 (27.3%) | 154 (18.2%) | −33.0% | 306 (34.0%) | 150 (16.7%) | −51.0% |
| 联系人 | 162 (19.2%) | 96 (11.4%) | −40.7% | 272 (30.2%) | 84 (9.3%) | −69.1% |
| 笔记 | 130 (15.4%) | 68 (8.1%) | −47.7% | 88 (9.8%) | 64 (7.1%) | −27.3% |
| 灵感 | 306 (36.3%) | 128 (15.2%) | −58.2% | 326 (36.2%) | 124 (13.8%) | −62.0% |
| 任务 | 306 (36.3%) | 128 (15.2%) | −58.2% | 326 (36.2%) | 124 (13.8%) | −62.0% |
| 剪藏 | 306 (36.3%) | 128 (15.2%) | −58.2% | 326 (36.2%) | 124 (13.8%) | −62.0% |
| 视觉 | 306 (36.3%) | 128 (15.2%) | −58.2% | 306 (34.0%) | 124 (13.8%) | −59.5% |
| 全部对象 | 162 (19.2%) | 96 (11.4%) | −40.7% | 272 (30.2%) | 84 (9.3%) | −69.1% |

目标达成：手机全部 ≤20%（最高 18.2%），桌面全部 ≤22%（最高 16.7%），页头→首行全部降幅 ≥25%。

### 4.2 内容区首屏可放数据条数（按行高 56px 静态估算）

按 `内容预算 = 视口高 − 全局头(48/56) − 底栏(56/0) − composer(改前172/改后133 手机，桌面156) − 页面内边距(24/48) − chrome` 估算；
手机行高 ≥56px（触摸目标），实际 DOM 计数见 `verify-density.mjs` 的 `visibleRows`。

| 页面 | 390×844 改前 → 改后 | 1440×900 改前 → 改后 |
| --- | --- | --- |
| 待办 | ≈5 → ≈8 条 | ≈5 → ≈9 条 |
| 日程 | ≈7 → ≈9 条 | ≈5 → ≈10 条 |
| 账单 | ≈4 → ≈7 条 | ≈5 → ≈9 条 |
| 联系人 | ≈7 → ≈9 条 | ≈5 → ≈10 条 |
| 笔记 | ≈7 → ≈9 条 | ≈9 → ≈10 条 |
| 灵感 / 任务 / 剪藏 / 视觉 | ≈3 → ≈8 条 | ≈4 → ≈9 条 |
| 全部对象 | ≈7 → ≈9 条 | ≈5 → ≈10 条 |

### 4.3 手机 composer 与推荐 chips（390×844）

| 指标 | 改前 | 改后 | 说明 |
| --- | --- | --- | --- |
| `data-suggestion` 视觉高度 | 44px | 30–32px | `h-8` + CSS 32px 上限，`text-[12px]`、`px-2` |
| chips 行占位高度 | 50px（44 + mb-1.5） | ≈39px | 容器 `py-1.5 -mt-1.5 mb-0.5`，保留单行横滚 |
| chips 触摸命中区 | 44px | ≥44px | `position:relative` + `::before{inset:-6px 0}` |
| composer 卡高度 | ≈110–130px | ≈80px | `px-3 pt-1.5 pb-0.5`、textarea `py-0.5`、工具栏 32px |
| composer 总高（含 chips） | ≈160–180px | ≈119px | 减少约 40–60px |
| 发送 / 语音 /「+」按钮 | 44×44 | 视觉 32×32 | `::after{inset:-6px}`，`elementFromPoint` 边缘 ±20px 命中 |
| 桌面 chips / composer | 11px / 36px 按钮 | 保持 | 仅微收紧间距，不变形 |

## 5. 日历手机端紧凑化

- `src/components/todo/TodoCalendar.tsx`：手机默认「周」档（未来 7 天紧凑日程，每天标题+当日 TodoRow），月历收在「月」档点击展开；桌面默认「月」档。
- `src/features/event/EventView.tsx`：已有窄屏默认「周」档（3 天 WeekGrid），档位按钮统一 44/32 高；月历点击「月」展开。

## 6. 验证

- `docs/qa/run-output-verify/verify-density.mjs`：1440×900 与 390×844 两档逐页断言 chrome 占比、页头→首行、首屏可见条数、说明文字归零、字号下限、触摸命中区、无横向溢出/整页滚动、composer 底边。
- 同步更新 `verify-mobile-polish.mjs` / `verify-mobile-e2e.mjs`：页头 CTA 选择器改 `.sg-page-cta`（页头内嵌视图切换不再占用第一个 button）；描述行断言改为「不存在」；composer chips/工具栏改断言「视觉 28–32px + 命中区 ≥44px」。
- 光格 token（零阴影 / 2-6-12 圆角）与桌面三条契约（侧栏零位移、composer 恒底、关键信息区固定）不变；键盘适配区段未改动。
