# shiguang v3 最终独立验收 + Owner 需求逐条对照（Item 138）

> **基线**：`main` `bf478f3`（= `02ac66a`「item 161 v3 DataView 全部修复 + 验收口径校准」+ `0c5a41d` / `bf478f3`「item 163 阶段 7 移动端收口」）。
> **两阶段执行**：① 在 `02ac66a` 上完成全部锁定复跑（run-all 493/493、item142 43/0、pnpm check 1901 tests）与桌面/数据/交互/v3 独立抽检；② 验收期间协调者通知阶段 7（item 163）已合入 main，本轮 `git merge main` 后在 `bf478f3` 上**独立复跑** run-all --strict（493/493）、verify-item142（43/0）、pnpm check，并对移动端项重新实测（`spot-mobile-163` / `spot-mobile-163b`，15 断言）+ 引用 `docs/design/ui-item162-acceptance.md`（item 163 交付报告）交叉核对。
> **角色**：独立验收方（只读）。**未改** `src/`、`server/`、脚本、单测、`design.md`；写域仅本文件 + `docs/design/owner-requirements-review-shots/`。
> **性质**：不采信 worker 报告，所有结论以本轮独立复跑 / 抽检实测为准；无法独立复测的项显式标注「借据」（引用既往验收脚本与报告）。
> **环境**：Windows 11 · Node v24.12.0 · pnpm 12.21.0 · Chrome (`C:/Program Files/Google/Chrome/Application/chrome.exe`) headless CDP · 视口 1440×900 / 1440×700 / 1024×640 / 390×844。
> **隔离**：所有实例均为 `server.js` 独立端口（4100–4699）+ `mkdtemp` 隔离 `SHIGUANG_DATA_DIR`，`TEMP/TMP = E:\ora-temp\tmpdir`；**未触碰 3000 预览与 `~/.shiguang/data`**；临时脚本写在仓库外 `E:\ora-temp`（不入库），跑完已清理（见 §10.4）。未 push；仅本地 commit（本报告 + 截图）。

---

## 0. 结论摘要（先给判定）

| 维度 | 判定（`bf478f3` 最终态） | `02ac66a` 阶段结果（本轮先行复跑） |
| --- | --- | --- |
| 锁定验收 `run-all.mjs --strict` | **493 / 493 pass，fail 0**（5 脚本全 exit=0，本轮**合并后复跑**，98 张截图，`run-all-163/`） ✅ | **493 / 493 pass，fail 0**（`run-all/`） ✅ |
| `verify-item142-cdp.mjs` | **43 passed / 0 failed**（`item142-163/`） ✅ | **43 passed / 0 failed**（`item142/`） ✅ |
| `pnpm check` | **exit 0**：`tsc --noEmit` 0 错 + **1908 tests / 1889 pass / 0 fail / 19 skipped**（AI 真端点不可达）+ `vite build` + `server.js` ✅ | **exit 0**：1901 tests / 1882 pass / 0 fail / 19 skipped ✅ |
| 独立抽检（自写脚本，ctd.） | 桌面/数据/交互/v3 主抽检 89 断言 + 复探 12 轮 + 空态 4 断言 + 移动端阶段 7 复核 15 断言（`spot-mobile-163` 12 + `spot-mobile-163b` 3） | 抽检发现：`02ac66a` 上**真实缺陷全部集中在阶段 7 移动端**（P0-3 / P1-3 / P1-6 / P2-7）；合并 item 163 后**逐项复测通过**（见 §3.10 改前/改后） |
| Owner 本轮需求逐条矩阵（§4，70 条） | **达成 60 · 部分 8 · 未做 2**（达成率 85.7%，达成+部分 97.1%） | — |
| R31 19 条关闭矩阵（§5） | **关闭 16 · 部分 1（P2-3）· 未达成 0**（84.2%） | `02ac66a` 时：关闭 12 · 部分 3 · 未达成 2 |
| **总判定** | **v3 可判发布候选（桌面 A / 移动端 A-）**：R31 19 条仅在 P2-3（文档/注释漂移）保留「部分」；所有 P0/P1 实测关闭。余项为 4 处规范↔实现口径差、阶段 8 文档收尾（AGENTS.md / CHANGELOG）、旧组件未删、P2 交互/字段遗留与 1 条手机 chips 视觉高（32 vs §22.5 24）。 | `02ac66a` 时移动端整体「未完成」；item 163 合入后该缺口已闭合（独立复核） |

**前 5 大差距**（详见 §7，均为非阻塞）：
1. **规范↔实现 4 处口径差**：① §24.6.1 #1「行选择列缺省关闭」未落地（`DataViewTable.tsx:182 useState(true)`，默认常显，`ViewConfig.selection` 未进类型/持久化）；② §21.3.1/§21.4「文档主标题 `.doc-title` 18/600」全仓无消费者（`__ga('.doc-title').length === 0`，笔记阅读页主标题实测落 16 档，18 档只剩日历用）；③ 手机推荐 chips 视觉高实测 32（§22.5 规范 24；热区 44 ≥ 40；横滑 + 右缘渐隐已达标）；④ §27.2 验收断言 flyout `x = 64 + 4` 与实测 220（悬停展开层 216 + 4）不符。
2. **阶段 8 文档收尾未做**：`AGENTS.md` 必读表仍写「design.md v2.1 / 表头 36 / 行高 40 / 13px 基准」（与 design.md v3.0 冲突）；`CHANGELOG.md` 停在 item 105；残余陈旧注释 4 处（`uiKit.ts:131/133`、`MarkdownRenderer.tsx:281`、`ObjectCheckbox.tsx:15`、`SchemaFieldEditor.tsx:307`）；`.doc-title` 死 CSS。
3. **旧实现文件全部未删**（13+ 个，合计 ~4,700 行）：`ObjectTable/Board/CardView/AppFlowy*/QuickAdd*/ObjectPageShell/ListTools/TableConfigControl/TaskBoard/BoardCard*/TodoBoardConfigControl/HomeDigestPanel` 等，多数零引用，少量仍被引用（`CalendarDayPanel→ObjectTable.StatusCell`、`App+对象 View→ObjectPageShell.objectCountText`、`BoardCard*→Board.BoardCardMeta`）；`App.tsx` 残留 `onQuickCreate` 传参。
4. **P2 交互/字段遗留**：`tags`/`subtasks` inline 编辑只读（`writableFields` 仅 `status`/`review`）；待办抽屉 hero（状态/截止/提醒）未纳入字段拖拽列表；`ContactAvatar xs` 11/600 vs fs-11 500；`data-field-affix` 双义；1024×640+400 面板周视图列宽 63.1px（<64）；移动卡片行选择态不持久化。
5. **借据 / 回归覆盖缺口**：本轮无法独立复测的项均标注借据——字段拖拽手势（item140）、<1280 覆盖层（item140）、日历 28px 选中圆（item141）、Sheet 长文本 placeholder 实测（item162；本轮 390×844 默认 Sheet 未渲染长文本 textarea，因 `notes/content` 在待办/账单/日程默认隐藏，仅做静态核验 `SchemaFieldEditor.tsx:363 placeholder="—"` + `index.css:5119-5120 ::placeholder`）；历史 17 个 `verify-item1xx` 脚本已陈旧（`verify-item140/141` 选择器失效，item161 §5 登记），DataView/排版以 `verify-v3-*` 为唯一验收口径。

---

## 1. 执行命令与环境（本轮独立复跑）

```bash
cd E:/Project/ORCA/workspace/shiguang/owner-review      # main 02ac66a
pnpm build                                             # vite build 10.59s + server.js 715.2kb → exit 0

# 隔离：TEMP/TMP 指向 E:\ora-temp\tmpdir（harness 的 mkdtemp 数据目录与 Chrome profile 均落在此）
TEMP=E:/ora-temp/tmpdir TMP=E:/ora-temp/tmpdir \
  node scripts/acceptance/run-all.mjs --strict --out docs/design/owner-requirements-review-shots/run-all

TEMP=E:/ora-temp/tmpdir TMP=E:/ora-temp/tmpdir \
  node scripts/verify-item142-cdp.mjs --out docs/design/owner-requirements-review-shots/item142

pnpm check                                             # tsc --noEmit + 全量单测 + vite build

# 独立抽检（临时脚本，仓库外，不入库）：E:\ora-temp\spot-check.mjs / spot-fix.mjs / spot-empty.mjs / spot2–12.mjs
TEMP=E:/ora-temp/tmpdir TMP=E:/ora-temp/tmpdir \
  node E:/ora-temp/spot-check.mjs --out docs/design/owner-requirements-review-shots/spot --fail-baseline
# …spot2 … spot12 / spot-empty（同一隔离方式）
```

- 每个 run-all 子脚本独立端口 + 独立隔离数据目录（如 `E:\ora-temp\tmpdir\shiguang-acc147-data-*`），Chrome headless 独立 profile（如 `shiguang-acc147-cdp-typography-*`）。
- 隔离数据目录、Chrome profile 已清理；`E:\ora-temp\tmpdir` 剩 2 个被进程占用的浏览器词典文件（484 KB，非数据文件），其余自建产物已删。

---

## 2. 锁定验收实测结果（不采信 worker 报告）

### 2.1 `run-all.mjs --strict`（本轮复跑，`summary.json` 时间 2027-01-01T06:00:20Z，mode strict）

| 脚本 | total | pass | fail | exit | 耗时 | 分组明细 | 截图 |
| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: |
| `verify-v3-viewset-cdp.mjs` | 81 | **81** | **0** | 0 | 140s | defaults 55 / manage 13 / migration 13 | 17 |
| `verify-v3-fields-cdp.mjs` | 52 | **52** | **0** | 0 | 229s | fields 27 / search 18 / aliases 7 | 12 |
| `verify-v3-group-cdp.mjs` | 65 | **65** | **0** | 0 | 141s | group 56 / collapse 5 / mobile 2 / unsupported 2 | 23 |
| `verify-v3-align-cdp.mjs` | 242 | **242** | **0** | 0 | 234s | 1440/1024 全对象 × 逐单元格 + 交互 | 28 |
| `verify-v3-typography-cdp.mjs` | 53 | **53** | **0** | 0 | 120s | 33 表面扫描 + composer/katex/占位符/同角色 | 18 |
| **合计** | **493** | **493** | **0** | 0 | 864s | — | **98** |

核对结论：**确为 493/493、fail = 0、5 脚本 exit=0（strict 模式无 `--fail-baseline`）**。产物：`docs/design/owner-requirements-review-shots/run-all/summary.json` + 各脚本 `metrics.json` + 98 张截图。

### 2.2 `verify-item142-cdp.mjs`（本轮复跑）

- **43 passed / 0 failed**，12 张截图；`docs/design/owner-requirements-review-shots/item142/metrics.json`。
- 覆盖：记录页 P0-4 四视口 + 空态、左侧栏垂直位/不透明/flyout/键盘、对象总览 1440 三列·1024 两列 / 卡高 61–87 / 标题 14·500·24。

### 2.3 `pnpm check`（本轮复跑）

| 门 | 结果 |
| --- | --- |
| `tsc --noEmit` | 0 错 |
| 全量单测 | `tests 1901 · pass 1882 · fail 0 · skipped 19`（skip = `server/ai/*.test.ts` 真实端点不可达，AGENTS.md 规定禁 mock） |
| `vite build` + `esbuild server.ts` | 成功（`server.js` 715.2kb） |
| 退出码 | **0** |

> 单测数 1901 与 item161 报告一致；本轮在 2027-01-01 系统日期下复跑无「时钟炸弹」失败（item141 时代的 `eventSchema.test.ts` 已校准）。

### 2.4 合并 item 163（`bf478f3`）后的独立复跑

| 门 | 结果 | 产物 |
| --- | --- | --- |
| `run-all.mjs --strict` | **493 / 493 pass，fail 0**；viewset 81、fields 52、group 65、align 242、typography 53；5 脚本 exit=0（129s/232s/143s/253s/120s） | `docs/design/owner-requirements-review-shots/run-all-163/summary.json` + 各 metrics + 98 截图 |
| `verify-item142-cdp.mjs` | **43 passed / 0 failed**（12 截图） | `docs/design/owner-requirements-review-shots/item142-163/` |
| `pnpm check` | **exit 0**：tsc 0 错 + **1908 tests / 1889 pass / 0 fail / 19 skipped** + build | 同上（本轮独立执行） |
| 移动端独立复核 | `spot-mobile-163.mjs` 12 断言（11 pass，1 条为探针未命中默认隐藏的长文本 textarea，非缺陷）+ `spot-mobile-163b.mjs` 3 断言（FAB 与 4 Tab 零相交 pass；另 2 条同为默认隐藏 textarea 探针未命中）→ **实测有效项全部通过**（§3.10） | `owner-requirements-review-shots/spot-mobile-163/metrics.json` + 8 截图 |
| `verify-item162-cdp.mjs`（item 163 自带，独立验收方另行执行） | **借据**：item 163 报告 316/316（390×844 / 375×812 / 412×915 × 浅深，`docs/design/ui-item162-acceptance.md`）；本轮未复跑该脚本（避免与自测重叠），以自写探针独立复核关键项 | — |

> 合并后桌面/数据面零回归：run-all 493/493 与 `02ac66a` 基线一致，`verify-v3-typography` 53/53（含移动表面扫描）未退化。

### 2.5 独立抽检（自写临时脚本，非 worker 报告复用）

| 轮次 | 断言 | pass | fail | 说明 |
| --- | ---: | ---: | ---: | --- |
| `spot-check.mjs`（主抽检：默认视图/字段/分组/对齐/Notion/排版/日历/记录页/侧栏/移动端） | 89 | 67 | 22 | 22 条失败经逐条复探（spot2–spot12）：**16 条为探针口径问题**（选择器作用域/整行归零比较/折叠行、相邻月日期、closed `<details>` 内输入不可聚焦等），**6 条为真实缺陷**（全在移动端 + sheet，见 §3.10） |
| `spot-fix.mjs`（复探：笔记 list、对齐同侧边、inline 编辑、9 类抽屉、设置输入、日历右键/键盘、块标题、手机设置、flyout） | 18 | 10 | 8 | 8 条中 5 条仍为探针问题（已由 spot3/spot12 关闭）；3 条真实（手机设置三项） |
| `spot3/4/5/6/7/8/9/10/11/12.mjs`（定向复探） | 12 | 2（其余 `ok` 为事实记录项） | — | 关闭：media 抽屉几何、日历键盘同步、设置输入 14/24·h34·2px 焦点环（`spot12` 实测 `box-shadow: color(srgb .247 .290 .722 / .5) 0 0 0 2px`）；确证：`.doc-title` 0 元素 |
| `spot-empty.mjs`（0 对象空态） | 4 | **4** | 0 | 先经 API 删除全部对象（含服务器 seed 的「我」联系人）→ 真空态 |

抽检原始 metrics：`docs/design/owner-requirements-review-shots/{spot,spot2,spot3,spot4,spot5,spot7,spot8,spot9,spot10,spot11,spot12,spot-empty}/metrics.json`；截图同目录（共 65 张，含 `spot/` 27 张 + 各复探）。

---

## 3. 独立抽检实测明细（关键数字）

### 3.1 默认视图集合（9 对象 + 自定义 + 纯文本自定义，11 页实测）

| 对象 | 实测标签 | 激活 | 判定 |
| --- | --- | --- | --- |
| 待办 / 任务 / 账单 / 日程 / 联系人 / 剪藏 / 书单 / 纯文本清单 | `["table"]` | `table` | ✅ |
| 灵感 | `["table","graph"]`（graph 为允许例外） | `table` | ✅ |
| 笔记 | `["list","gallery"]` | `list` | ✅（list 渲染 3 行含标题） |
| 视觉 | `["gallery"]` | `gallery` | ✅ |

### 3.2 字段完整性与 owner 点名可见字段

- 默认可见表头实测：待办 `title,status,priority,due_at,subtasks,recurrence,tags,location,notes,reminder_at,…,updated_at`（**tags 默认可见** ✅）；任务含 `updated_at`；剪藏 `progress`；日程 `priority/start_at`；账单 `money/due_at`；联系人 `birthday`；书单 `title,author,rating,price,read,genre,published_at,tags,numbers,notes`。
- 字段配置面板：待办 15 个数据字段全列（`title…updated_at`），**无 `overdue` 派生项**（面板仅含提示文案「派生筛选项（如「已逾期」）仅在筛选面板出现」）；`tags` 默认勾选 true。
- 搜索/别名/派生三态：由 `verify-v3-fields` 52/52 覆盖（任务 5 组查询、剪藏第 2 条 key_point、视觉 payload.text、自定义数字/枚举、`permission→permission_scope`、`overdue` 三态、`time_bucket` 三态）。

### 3.3 分组折叠 + reload 持久化（待办 table）

- `groupBy=status` → 8 个分组头（5 行数据）全部 `aria-expanded=true`；点第一组 → `false` 且行数 5→3；**reload 后 `aria-expanded=false` 与 `groupBy=status` 均保留** ✅。
- 分组矩阵（table/list/gallery/board 真渲染 + 只读对象可分组 + feed/timeline 禁用 + 移动卡片分组）：`verify-v3-group` 65/65（含 detail 见 `run-all/group/metrics.json`）。

### 3.4 表格逐单元格对齐 / gutter / sticky / 日期不截（待办 1440×900）

- 8 列 `th/td data-column-align` 全部一致：`title/status/priority/recurrence/tags/location = left`，`due_at/subtasks = right`。
- 按对齐方向比较同侧内容边：`th` 与 `td` 文本边差 **全部 ≤0.1px**（title 0 / status 0 / priority 0 / due_at 0 / subtasks 0 / recurrence 0 / tags 0.1 / location 0）。
- 表头 `position: sticky; top: 0px`；行高 37（36+1 底边）/ 表头 34；行首 gutter：手柄 x − 行 x = 37.8、标题列 x − 行 x = 37.3（gutter 24 + cell padding 12）。
- 日期列：`due_at` 单元格 `scrollWidth === clientWidth`（173/173），文本 `已逾期 1 天 / 明天 18:00 / 2026-12-27 10:00 / 01-07 09:00`，**无省略号截断**。
- 占位符 `—` 与实值同字号/行高：8 列 `mismatch=[]`；hairline 列线由 `verify-v3-align`（242/242）断言。

### 3.5 Notion 式交互六项（待办 table，实测）

| 项 | 实测 | 判定 |
| --- | --- | --- |
| 行选择 / 全选 | 选择列 1 + 行复选框 10；点全选 → `已选 5 / 共 5`、`checked 10/10`（含移动镜像）、`allChecked=true`；清除 → 0 | ✅（但默认开启，见 §4 6.15） |
| `+ 新建行` | 点 `[data-dataview-new-row]` → `role=dialog aria-modal` 打开；**对象页内联输入 0**；分组 status 下 `select value="open"`（预填 groupBy 值） | ✅ |
| 列头菜单 | `[data-column-menu-trigger="status"]` → `[data-column-menu]` 6 项：`sort-asc/sort-desc/hide/group/fields/autofit` 全 enabled | ✅ |
| 右键菜单 | 右键 `priority` 单元格 → `[data-dataview-context-menu]` 6 项：`open/copy/hide/group/sort/sort-desc` | ✅ |
| inline 编辑 | 双击 `status` 单元格（真实鼠标 clickCount 1→2）→ `[data-cell-editor]` = `<select value=open>`（4 选项）；选「进行中」+ Enter → 单元格 未开始 → **进行中** | ✅（tags/subtasks 只读，见 §8） |
| 分组折叠 + `aria-sort` | 见 §3.3；表头排序 `aria-sort` 循环 `none → ascending → descending → none` | ✅ |

### 3.6 排版与字体（computed 实测）

| 表面 | 实测 | 规范 | 判定 |
| --- | --- | --- | --- |
| 记录页 AI composer（桌面 full） | `14px / line-height 24px`（COMPOSER_PROBE） | §21.3.1 桌面 14/24 | ✅ |
| 移动 composer（bottom/Sheet） | `16px / 24px` | §21.3.1 手机 16/24 | ✅ |
| 账单右栏抽屉 | label box **76** / 行 `min-height: 32px` / label `12/17/500` / value `14/24/400` / 无 stack / propCount>0 / 面板宽 **400** | §23.4/23.5 | ✅ |
| 抽屉标题 / 分组标题 | `16/600/24` · `12/600/17`（bill/event/contact/task/idea/todo/custom + media 同值） | §21.3.1 | ✅ |
| 表格表头 / tag | 表头 `12/600/17`；tag `11px / 14px / 500` | §22.4/§22.7 | ✅ |
| 待办六视图表面扫描 | table/board/gallery/list/feed/timeline：元素 88/61/66/55/55/56；**badSize=0 badLineHeight=0 badWeight=0 badSpacing=0** | §21.6 | ✅ |
| 笔记内容页 Markdown | h1 `16/600/22.4`、h2 `16/600/23.2`、p `14/400/23.8`、code `12/400/18`；katex 3 个根均 `14px` | §21.4 | ✅（`.doc-title` 见下） |
| 笔记内容页文档主标题 | **`.doc-title` 元素数 = 0**；页面内 ≥17px 文本元素 **0 个**（无 18/20 档）；页面主标题实测落在 16 档 | §21.3.1/§21.4 文档标题 18/600 | ⚠️ 部分 |
| 设置页桌面 | 分组标题 `16/600/24`；按钮高 `{28,34}`；`.sg-settings-input` `14px/24px` 高 34，点击聚焦 `box-shadow: color(srgb 0.247 0.290 0.722 / 0.5) 0 0 0 2px`（accent 50% 2px 环） | §28.3/§22.3 | ✅ |
| 对象总览 | 卡数 33、单卡高 **87**（minH 87 maxH 87 ≤88）、首屏 24 张（≥8）、卡标题 `14/500/24` | §26.3 | ✅ |
| 左侧栏 | 一级项 `14/500/24`、高 44；active 竖条 宽 2 / 高 20 / `rgb(94,106,210)` | §27.2 | ✅ |
| 日历月视图 | 无 legend；日期数字 `18/600/21.6`；7 列可见；`scrollH === clientH === 900` | §25.5 | ✅ |
| 全站扫描 | `verify-v3-typography` 53/53（33 表面 + 字号/行高/字重/字距 + 占位符 0 mismatch + 同角色 + katex 绝对档） | §21.6 | ✅ |
| 源码字面量 | `grep -rE "text-\[[0-9]+px\]|text-\[[0-9.]+em\]|font-size:\s*[0-9]+px" src` → 仅 1 处测试文件；`font-bold` 全站仅侧栏品牌 1 处；`dark:text-slate-950` 业务代码 0 | §21.6 | ✅ |

### 3.7 日历（交互实测）

- 图例：`[data-calendar-legend]` = false ✅。
- 右键今天日期格（避中央条目，点格角）→ 选中（`aria-pressed=true`）+ 右栏展开宽 **400** ✅。
- 面板展开态：7 列可见、`overlap=0`、`scrollH===clientH===900` ✅。
- 键盘：面板展开时聚焦日期格 → `ArrowRight` → 焦点 `2027-01-01 → 2027-01-02`、`aria-pressed=true`、选中日与面板日期同步（`panelDay` 含 `1 月 2 日 · 周六`）✅；闭态方向键仅移焦点不展开/不选中（符合 §25.3）。
- `Esc` 关闭面板；点击日期格展开；点主区空白关闭（三轮 `false → true → false`）✅。
- 周视图：`[data-calendar-week-scroll]` `scrollTop=415`、可见刻度 `08:00/09:00`（首屏工作时段）；事件块 `title="今天的设计评审 · 12:00–13:30 · 会议室 A"` 可读；一屏不滚动；月→周切换 `scrollTop 415 → 415` 保持 ✅。

### 3.8 记录页（4 块 + P0-4 + 空态）

| 视口 | state | digest.top | today 块 top | composer bottom | main scrollH/clientH | 块 |
| --- | --- | ---: | ---: | ---: | --- | --- |
| 1440×900 | facts | 16 | 16 | 884（−16） | 900/900 | today,pending,ai,activity |
| 1440×700 | facts | 16 | 16 | 684（−16） | 700/700 | 同上 |
| 1024×640 | facts | 16 | 16 | 624（−16） | 640/640 | 同上 |
| 390×844 | facts | 12 | — | 802（main.bottom 802） | 802/802 | 同上 |
| 1440×900（0 对象） | empty | 16 | — | 884 | 900/900 | []（空态块中心 335 vs 事实区中心 334.5，**垂直居中**） |

- 块标题 `h2` 实测 `12px/600/17px/uppercase`；行高 40、行标题 `14/500/24`；空态主标题 `16/600/24`。
- 空态对象页：内联新建输入 0、QuickAdd 锚点 0、空态引导可达（`text 含「还没有」`）。

### 3.9 左侧栏（1440×900 折叠 → hover 展开）

- 一级项 9 个，`rect.top` 最大位移 **0px** ✅；指针停在 `capture` 项中心 → 展开后 `elementFromPoint` 命中 `capture` ✅。
- 覆盖层 `[data-sidebar-surface]` 背景 `rgb(245,246,246)`（alpha 1）、`backdrop-filter: none` ✅。
- `main.left` 64→64、`aside` 恒 64（不推挤）✅；`nav.scrollTop` 0→0 ✅。
- flyout：`left=220`、`top=244`（= 父项 top 244，±0）、宽 180 —— **实测 220 = 展开覆盖层 216 + 4**；§27.2 断言表写 `x = 64 + 4`（见 §8 规范待修）。

### 3.10 移动端 390×844（阶段 7：`02ac66a` 改前 → `bf478f3` item 163 独立复核）

| 项 | `02ac66a` 实测（本轮，阶段 7 前） | `bf478f3` 实测（本轮独立复核，`spot-mobile-163`） / 规范 | 判定 |
| --- | --- | --- | --- |
| 记录页 composer 落底 / 一屏 | bottom 802、一屏 802/802 | bottom 802 = main.bottom 802、一屏 802/802 | ✅ 达成 |
| 对象页表格降级 | 卡片行 5、桌面表格 0 | 卡片 5、无桌面表格 | ✅ 达成 |
| 手机 FAB 几何 | 56×56、`x 167..223`（居中 `left:50%`）、`bottom: tabbar−28` | **`x 318 / y 731 / 56×56 / right 374 / bottom 787`**（= tabbarTop 803 − 16）；与 4 个 Tab（`capture/search/calendar/objects` 各 98×41, top 803）**矩形相交 0** | ✅ 达成（§28.4） |
| Sheet 打开 FAB | `fabVisible=true`、`data-overlay-open=null` | **`data-overlay-open="true"`、`fabVisible=false`**；关闭后 `overlayOpen=null`、FAB 恢复（`__vis=true`） | ✅ 达成（P1-6 关闭） |
| Sheet 顶栏关闭命中 | rect 60×36（高 36 <40） | rect 60×36 + `::after 64×40`（命中区 64×40）；item162 另测三操作 44×40 | ✅ 达成（P1-3 关闭） |
| Sheet 高度 | （未测） | `sheetH 776 ≤ 844×0.92 = 776.5`（92dvh 内滚） | ✅ 达成（§28.4） |
| 设置分组标题 | `16/600/24` | `16/600/24` | ✅ 达成 |
| 「每日结算」标题 | 16×96 竖排 | **`64×24` 单行** | ✅ 达成（P0-3 关闭） |
| 「每日结算」开关位置 | right 389 > 卡片 378（+11，pad 后 +21） | right **367** ≤ 卡片 378 − pad 10（overflow **−1**）；label 宽 88 | ✅ 达成（P0-3 关闭） |
| 「动效/提示音」读序 | x：状态 23 / 文案 167 / 开关 323（错序） | label = 标题 span(23) → 状态 span(299，「开/关」) → 开关 input(323)：**「动效 开 [开关]」「提示音 关 [开关]」** | ✅ 达成（P0-3 关闭） |
| 设置按钮高度 | 最小 **38** | **最小 40**（按钮 `{40}` / 主操作 44；50+ 按钮逐项） | ✅ 达成（P1-3 关闭） |
| 设置输入 | — | 16px（select）/ input `16px/24px`、**高 44**；`badInputs=[]` | ✅ 达成（§28.6/§28.2） |
| 设置页越界 | 57 元素越界视口，卡片外溢 0 | **`.sg-settings-card *` 越界 0**、`document.scrollWidth===clientWidth===390`（我的 `[data-settings-root] *` 全局越界计数 57 含 closed `<details>` 内不可见布局，非真实溢出） | ✅ 达成（P0-3 关闭） |
| 手机推荐 chips | CSS `height:32px !important`、无 mask | **`overflow-x:auto`、`scrollW 828 > clientW 366`、`mask-image: linear-gradient(90deg, #000 calc(100%-24px), transparent 100%)`、`data-chips-fade-right=true`**；chip 视觉高实测 **32**（§22.5 规范 24） | ⚠️ 部分：横滑/渐隐达成；视觉高 32 ≠ 规范 24（热区 44 ≥40） |
| 手机 composer 输入 | `16/24` | `16/24` | ✅ 达成 |
| Sheet 长文本空值 placeholder | — | **借据 item162**（实测「—」ink-muted 高 108）+ 本轮静态核验 `SchemaFieldEditor.tsx:363 placeholder="—"`、`index.css:5119-5120 ::placeholder`；本轮 390×844 待办/账单/日程默认 Sheet 未渲染长文本 textarea（`notes/content` 默认隐藏） | ✅ 达成（借据 + 静态核验） |
| 详情 Sheet 字段行/输入 | — | **借据 item162**：label 68 / 行 40 / label 12·17·500 / 输入 16·24；`spot-mobile-163b` 确认 4 Tab 98×41（≥44 宽）；`run-all-163/typography` 移动表面扫描 pass | ✅ 达成（借据 + 差分扫描） |

> 静态核验（`bf478f3`）：`index.css:3532 html[data-overlay-open='true'] .sg-mobile-composer-fab { display:none !important }`；`index.css:5094-5102` chips 左/右缘 24px `mask-image`；`FeedbackPanel.tsx` 新 anatomy（`span 文案 flex-1` → `span 状态` → `input`）；`DailySweepPanel.tsx` `h3 min-w-0 shrink-0 truncate` + 状态字 → 开关；`MobileSheet.tsx` open 写/删 `html[data-overlay-open]`；`index.css:2583` 手机 chips 仍 `height: 32px !important`（与 §22.5 24 不一致，见 §4 3.4）。

---

## 4. Owner 本轮需求逐条矩阵（规范 → 实现 → 实测 → 判定）

> 判定口径：**达成** = 规范条款有实现且本轮实测/独立脚本通过；**部分** = 主体达成但有明确缺口/口径差；**未做** = 规范条款在实现中缺失或实测不成立。
> 证据缩写：`run-all/<k>` = `docs/design/owner-requirements-review-shots/run-all/<k>/metrics.json`；`spot*` = 同目录各 `metrics.json`；`cfg=` = 截图名。

### 4.1 Linear 风格统一

| # | 需求条目 | 规范章节 | 实现位置 | 实测证据 | 判定 | 不足与建议 |
| --- | --- | --- | --- | --- | --- | --- |
| 1.1 | Linear 配色（浅/深 token）、表面阶梯、hairline、AA、on-primary | §8.1/§8.2/§9.1–9.3/§30.8 | `src/index.css` `:root/[data-theme]` token；`src/design/designTokens.ts`；Item 123 `7548c79` | `run-all/typography` 33 表面扫描 0 越档；`spot2` 焦点环 `accent/50 2px`；`grep dark:text-slate-950 src`（非测试）=0；`uiItem123` 全仓断言 | 达成 | 无 |
| 1.2 | 密度 / 控件 28·32·34 / 圆角档 / hover·pressed·focus-visible | §7/§9/§22.2/§30.2 | `src/design/v3Tokens.ts`；`index.css` `.sg-settings-btn/.sg-composer-card`；Item 133/143 | 设置按钮实测 `{28,34}`；表头 34 / 行 37 / tag 高 20；composer radius 12（`uiV3Tokens.test`） | 达成 | 无 |
| 1.3 | 全站无旧非 Linear 样式残留 | §32 全部 | 同上 + 阶段 6B `18bf3ce` + 阶段 7 `0c5a41d` | 字面量扫描仅测试文件 1 处；`font-bold` 仅侧栏品牌 1 处；手机 chips 已加渐隐（item163）但视觉高仍 32（旧「信息密度 v2」规则 `index.css:2583`）；`--sg-orb-*`/`--sg-drop-*` 旧色相保留（item143 §5.3 登记）；旧组件/死 CSS（含 `.doc-title`）未删 | **部分** | 阶段 8：清旧色相变量 + chips 32→24（或规范登记）+ 删旧组件/死 CSS |

### 4.2 排版与字体统一（全站）

| # | 需求条目 | 规范章节 | 实现位置 | 实测证据 | 判定 | 不足与建议 |
| --- | --- | --- | --- | --- | --- | --- |
| 2.1 | 正文 14 · 严格 6 档（11/12/14/16/18/20）· 字重 400/500/600 · 字距 0（uppercase +0.02em） | §21.1/§21.5/§21.6 | `src/index.css` `--fs-*`/`--text-*`；`src/utils/typography.ts`；`uiV3Tokens.test.ts` | `run-all/typography` 字号/字重/字距断言全 pass；`spot` 待办六视图 4 项 0 违规；`spot` 侧栏/表头/抽屉/tag 实测值 | 达成 | 无 |
| 2.2 | 行高唯一映射 + 登记例外（11/14、12/17、14/24、16/24、18/24、20/28） | §21.1.1/§21.2 | `index.css`（Item 150 `f2baac4`）；`styleScan.mjs` 登记表 | `run-all/typography` 行高断言 pass；抽屉 label `12/17` value `14/24`；markdown p `14/23.8`、h1 `16/22.4` 均在登记例外 | 达成 | 无 |
| 2.3 | AI 输入框：桌面 14/24、手机 16/24、full/bottom 一致 | §21.3.1/§21.6 | `ScopeComposer` / `CaptureComposer.tsx`；Item 159 | `spot` COMPOSER_PROBE：桌面 `14/24`、手机 Sheet `16/24`；`run-all/typography` composer 3 断言 pass | 达成 | 无 |
| 2.4 | 左侧栏 / 总览 / 六视图 / 右侧栏 / 日历 / 设置 / 浮层 / 移动端表面同档 | §21.3 全场景登记表 | 见各行实现 | 侧栏 `14/500/24` 高 44；总览卡 `14/500/24`；表头 `12/600/17`；抽屉 `16/600/24`+`12/600/17`；日历 `18/600/21.6`；设置分组 `16/600/24`；`run-all/typography` 33 表面 pass；合并 item163 后 `run-all-163/typography` 53/53 仍全绿（含移动表面） | 达成 | 无 |
| 2.5 | 内容页 Markdown 映射（h1/h2 16·600、h3/h4 14·600、p 14/400、code 12） | §21.4 | `src/components/MarkdownRenderer.tsx` + `index.css:1438-1520` | `spot`：h1 `16/600/22.4`、h2 `16/600/23.2`、p `14/400/23.8`、code `12/400/18` | 达成 | 无 |
| 2.6 | 内容页文档主标题 18/600（`.doc-title`） | §21.3.1「文档标题 18/600/24」/§21.4「`.doc-title` 18/600」 | `index.css:1446-1452` 有 CSS；**无组件引用**（`grep doc-title src/**/*.tsx` = 0） | `spot2/spot3/spot7`：`__ga('.doc-title').length = 0`；笔记阅读页 ≥17px 文本元素 0 个；页面标题实测落 16 档；18 档仅日历使用 | **部分** | 二选一：① 笔记阅读页主标题套 `.doc-title`（18/600/24）；② 规范收敛（文档标题与 h1 同档 16/600，删除 18 内容档登记）。建议 ①（保留页面级唯一大标题语义）并补「存在性」断言（现 typography 脚本不检存在性，故 53/53 未暴露） |
| 2.7 | 占位符 `—` 与实值同档 | §4.2/§4.3.1/§21.6 | `DataViewFieldCells.tsx` | `spot` PLACEHOLDER_PROBE：8 列 `mismatch=[]`；`run-all/typography` 占位符断言 pass | 达成 | 无 |
| 2.8 | katex 绝对档（∈ 6 档、无 `1.06em`） | §21.1.1 #3/§21.6 | `index.css` `.sg-md .katex`；Item 150；`uiV3Tokens.test` 移除 allowlist | `spot`：3 个 `.katex` 根均 `14px`（`lineHeight 16.8`）；`run-all/typography` katex 断言 pass | 达成 | 无 |

> 关于 KaTeX 内部节点（`mn` 10.22px 等）：`styleScan` 已登记例外（`ctx.katex` 跳过字号/行高扫描，`katexExempt=10`，item161 §2.4.1），`.katex` 根由专用断言覆盖——属合理口径，非漏检。

### 4.3 AI composer

| # | 需求条目 | 规范章节 | 实现位置 | 实测证据 | 判定 | 不足与建议 |
| --- | --- | --- | --- | --- | --- | --- |
| 3.1 | Linear 风格卡片（radius 12 / surface-1 / hairline / 2px 焦点环） | §22.13/§30.2 | `index.css` `.sg-composer-card`（Item 133 纠正 radius 15→12）；`ScopeComposer.tsx` | `uiV3Tokens.test` radius 12；`run-all/typography` composer 表面扫描 pass | 达成 | 无 |
| 3.2 | 尺寸/行高/按钮（输入 14/24、发送 34、手机 16/24） | §21.3/§22.3 | `CaptureComposer.tsx`；`ScopeComposer` 全站复用 | `spot` COMPOSER_PROBE 桌面 14/24、手机 16/24；`run-all/typography` pass | 达成 | 无 |
| 3.3 | 推荐 chips 桌面（12/500 · 高 24 · ≤3 条/换行不裁） | §22.5/§32-3 | `ScopeComposer` chips + `--chip-height: 24px` | item142 复跑 43/0（桌面 chips `flex-wrap` 4 chips 2 行、`scrollWidth===clientWidth`、完整在列内） | 达成 | 无 |
| 3.4 | 推荐 chips 手机（高 24 · 热区 40 · 单行横滑 + 右缘 24px 渐隐） | §22.5/§28.2/§31 P2-7 | `CaptureComposer.tsx` chips 溢出状态 + `index.css:5094-5102` 左/右缘 24px `mask-image`（item163 `0c5a41d`）；`index.css:2583` 仍 `height:32px !important` | `spot-mobile-163`：`overflow-x:auto`、`scrollW 828 > clientW 366`、`mask-image: linear-gradient(90deg,#000 calc(100%-24px), transparent 100%)`、`data-chips-fade-right=true`；chip 视觉高实测 **32** | **部分** | 横滑 + 右缘渐隐已达成（P2-7 手机关闭）；**视觉高 32 ≠ §22.5 规范 24**（热区 44 ≥40）→ 二选一：改 chips 手机 24 或修订 §22.5 登记手机 32 |
| 3.5 | 悬空问题修复（P0-4：有事实从顶排、composer 落底） | §26.2/§31 P0-4 | `src/features/home/RecordPage.tsx:276-285`；`src/App.tsx` capture 分支（Item 142 `b4f79e9`） | `spot` 四视口（见 §3.8）+ `item142` 43/0 | 达成 | 无 |
| 3.6 | 全站同源（记录页 / 对象页 / 搜索页 / 手机） | §26.1/§28.4 | `ScopeComposer.tsx` 单一组件；对象页 `<ObjectPage>` 末成员 `shrink-0` | `run-all/typography` composer 桌面+手机表面 pass；对象页 composer 底边 884/900（item142 复跑） | 达成 | 手机 FAB 叠压见 5/P1-6 |

### 4.4 右侧栏

| # | 需求条目 | 规范章节 | 实现位置 | 实测证据 | 判定 | 不足与建议 |
| --- | --- | --- | --- | --- | --- | --- |
| 4.1 | 统一组件族/外壳（DetailScaffold 44 顶栏 + Body/Section/Prop/FieldList）覆盖 9 类 + 日历右栏 | §23.1/§23.3/§10.8 | `src/components/shared/DetailPanel.tsx`；`DetailScaffold.tsx`；`DetailPanelResizer.tsx`；`src/features/calendar/CalendarDayPanel.tsx`；Item 140 `903be6a` | `spot2/spot3`：bill/event/contact/task/idea/media/todo/custom 8 类抽屉 + 日历右栏（`spot2` width 400）均走同族；note 详情为整页阅读态（无抽屉字段行，§23.1 #9 允许阅读态保留 Markdown） | 达成 | 笔记如需要抽屉形态，需另设入口；否则在规范回写「笔记详情 = 阅读页，不适用抽屉」 |
| 4.2 | label 76 / 行 32 / label 12·17·500 / value 14·24 / 无 stack 混排 / 默认 400 单列 | §23.4/§23.5 | `index.css` `--sg-detail-prop-label-w:76` / `--sg-detail-row-min-h:32`；`DetailPanel.tsx` | `spot2` 8 类 + `spot3` media：`labelBoxW=76`、`rowMinH=32px`、`labelFont=12/17/500`、`valueFont=14/24/400`、`stack=0`、`panelW=400`、`propCount 5+` | 达成 | 无 |
| 4.3 | ≥520 两列（label 仍左置 76）/ <520 单列 | §23.5/§30.4 | `src/utils/detailPanelWidth.ts:29` `twoColumnMinWidth: 520`；`DetailPanelFieldList` `data-field-span` | `detailPanelWidth.ts` 值核对；item140 实测两列 560（`ui-item140-acceptance.md`） | 达成 | 两列态跨列拖拽 v3.1 再开（§23.6 约束①） |
| 4.4 | Notion 式字段拖拽排序（手柄 / 落位指示 / 持久化 / 恢复默认 / 键盘） | §23.6/§22.14 | `DetailPanel.tsx:476 DetailPanelFieldList`、`:767 DetailPanelFieldSection`、`:738/:795 data-detail-field-reset`；`src/utils/fieldOrder.ts`（`shiguang_field_order_v1`）；`DragHandle/DropIndicator/useDataViewDrag` | 实现 + `fieldOrder.test.ts` + item140 实测（拖拽落位、`shiguang_field_order_v1` 持久化、恢复默认、Space/↑↓/Esc）；本轮未做真实手势拖拽，属**借据**（item140） | 达成 | 建议补一条 CDP 手势回归（防后续回归） |
| 4.5 | 全字段可拖（含待办 hero 状态/截止/提醒） | §23.6 约束 | `ObjectWorkspace.tsx` hero 保持固定 `DetailPanelProps` + `.sg-detail-prop-grid` | `ui-item140-acceptance.md` §4.3 自述「hero 三行未纳入 DetailPanelFieldList 拖拽」 | **部分** | 待办状态/截止/提醒三行不可拖；规范未显式豁免 hero → 建议规范登记豁免（如「主控件 hero 固定」）或 v3.1 纳入拖拽并同步 `uiItem107` 断言 |
| 4.6 | <1280 覆盖层（不压缩主区、40vw 夹持、14% 遮罩） | §23.2/§31 P1-5 | `index.css` `--sg-drawer-overlay-max:1279`、让位仅 `@media (min-width:1280px)`；`ObjectDetailDrawer` backdrop `xl:hidden` | `docs/object-ui-contract.md:178` + item140 实测（主区 960、表头无单字、chips 未裁） | 达成 | 借据 item140（本轮未复跑 `verify-item140-cdp.mjs`——该脚本已陈旧，item161 §5） |
| 4.7 | 与日历共享宽度偏好 / 右栏同源 | §23.2/§25.2 | `shiguang_detail_panel_width`；`CalendarDayPanel` `min(--sg-detail-drawer-w, 40vw)` | `spot2` 日历右栏宽 400；item141 44/44 | 达成 | 无 |

### 4.5 日历

| # | 需求条目 | 规范章节 | 实现位置 | 实测证据 | 判定 | 不足与建议 |
| --- | --- | --- | --- | --- | --- | --- |
| 5.1 | 取消右上角对象图例（不回归） | §25.1/§10.10 | `GlobalCalendarView.tsx`（CalendarLegend/buildLegendRanges 已删） | `spot`：`[data-calendar-legend]` = false | 达成 | 无 |
| 5.2 | 右侧栏与对象侧栏同源（400/DetailScaffold/字阶） | §25.2/§23.1 | `src/features/calendar/CalendarDayPanel.tsx` + `DetailScaffold` | `spot` panel 宽 400；`run-all/typography` calendar:panel 表面 pass；item141 | 达成 | 无 |
| 5.3 | 点击日期/类型图标/条目展开与关闭（空白 / Esc / 按钮） | §25.3 | `GlobalCalendarView.tsx:1099`（空白关闭豁免日期格/按钮/面板）；`Calendar.tsx:461/562/621`（右键=点击）；`CalendarDayPanel` | `spot2`：点击展开 true → 空白关闭 false；Esc false→true→false；右键展开（5.6） | 达成 | 无 |
| 5.4 | 选中日 28px accent 圆（今天柔圆；手机 20） | §25.5/§10.9 | `Calendar.tsx` daynum + `index.css` | item141 44/44 + `run-all/typography` 日历表面（18/600/21.6） | 达成 | 借据 item141（我的 spot 选择器未命中 circle 节点，已记事实） |
| 5.5 | 展开让位收缩 7 列零遮挡 / 一屏不滚动 | §25.4/§10.10/§10.11 | `data-calendar-panel-slot` flex 让位；`--sg-calendar-day-panel-w` | `spot`：panel open 时 cols=7、overlap=0、scrollH=clientH=900 | 达成 | 无 |
| 5.6 | 右键 + 键盘（方向键移焦点 + 焦点环 + Esc 层级） | §25.3/§29.3 | `Calendar.tsx` keydown；`GlobalCalendarView.tsx`；`CalendarDayPanel` Esc | `spot2`：右键今天格 → pressed=true + panel 400；面板展开时 `ArrowRight` 焦点 `01-01→01-02`、pressed=true、panelDay 同步；Esc 关闭 | 达成 | 无 |
| 5.7 | 周视图：首屏工作时段 / 事件两行 / 金额缩写 / 月周切换保滚动 / 零遮挡 | §25.6/§31 P1-4 | `src/components/calendar/WeekGrid.tsx`；Item 141 `5cd7764` | `spot`：scrollTop 415、可见 08:00/09:00；事件 `title` 全量；一屏 900；切换 415→415。**残留**：1024×640+400 面板列宽 63.1px（<64），标题可辨 2–3 字（item141 §4.2 自登记） | **部分** | 1024 面板展开态列宽不足：面板在 <1280 也应走覆盖层（与 §23.2 同口径）或周视图最小列宽 64 + 横向滚动 |

### 4.6 视图（多维表格基座 DataView）

| # | 需求条目 | 规范章节 | 实现位置 | 实测证据 | 判定 | 不足与建议 |
| --- | --- | --- | --- | --- | --- | --- |
| 6.1 | 共享 `DataView` 基座被 9 类 + 自定义复用、无重复实现 | §24.1/§24.2 | `src/components/dataview/` 24 文件（7,037 行）；`src/features/ObjectPage.tsx`；10 个 `*Schema.ts` + `<ObjectPage/>`（grep 10 页） | `grep ObjectQuickAdd\|TodoQuickAdd\|QuickAddShell` 业务代码 = 0；对象页无 `<ObjectTable>`/`<Board>`/`AppFlowyView*` 引用；旧文件仅索引/测试引用 | 达成 | 旧文件未删（见 11.4） |
| 6.2 | 默认视图只给约定集合（每对象 1–2：笔记 list+gallery、视觉 gallery） | §24.3.1 | `defaultViewsFor` / `schema.defaultViews`；`dataViewModel.ts`；Item 148 `09f0588` | `spot`：11 页标签与激活全部匹配（§3.1）；`run-all/viewset` defaults 55/55 | 达成 | 无 |
| 6.3 | 其余类型用户手动新增 6 类型（无状态对象 board 置灰 + 原因） | §24.3/§24.6 | `DataViewTabs.tsx:567-611` 新增面板；`viewTypeAvailability` | `run-all/viewset` manage 13/13（含 board 置灰「该对象没有可作看板分组的字段」） | 达成 | 无 |
| 6.4 | 所有视图可删（至少留 1） | §24.3.1 规则 2/§24.4 | `DataViewTabs` 删除守卫 + `deleteView` | `run-all/viewset` manage 13/13（删除禁用 title「至少保留 1 个视图」） | 达成 | 无 |
| 6.5 | 旧偏好幂等迁移不丢配置 | §24.3.2/§24.4 | `src/utils/viewConfigMigration.ts`；`dataViewModel.ts migrateViewsV2`；`useDataViewPrefs.ts`（`data_views_v2`） | `run-all/viewset` migration 13/13；`run-all/fields` aliases 7/7 | 达成 | 无 |
| 6.6 | 字段完整性（spec 全字段有出口 · 别名 · 搜索全字段 · 筛选对齐） | §24.5.1/§31.5 | 10 个 `*Schema.ts`；`searchTextOf`；`fieldDisplay.ts`；`LEGACY_KEY_ALIASES` | `run-all/fields` 52/52（27 字段出口矩阵、18 搜索、7 别名；`overdue` 三态、`time_bucket`、非 string array 可读） | 达成 | 无 |
| 6.7 | owner 点名可见字段恢复（tags/progress/priority·start_at/生日/封面/勾选/徽标） | §24.5.1 #2 | `*Schema.ts` hooks（Item 155 `3e6c75b`）；`DataViewFieldCells.tsx` | `spot`：todo tags 默认可见/勾选；task updated_at；clip progress；event priority+start_at；bill money+due_at；contact birthday；`run-all/fields` 反向防缩断言 pass | 达成 | 无 |
| 6.8 | 排序 / 筛选 / 字段配置 | §24.6 | `DataViewToolbar.tsx`、`SortPanel`、`FilterPanel`、`FieldConfig.tsx` | `spot`：字段配置 15 字段、无 overhead 派生；`aria-sort` 循环三态；`run-all/align` 242/242 覆盖排序/筛选/字段面板 | 达成 | 无 |
| 6.9 | 分组（table/list/gallery/board 真渲染 + 折叠 + 持久化 + 只读可分组；feed/timeline 禁用说明；移动卡片分组） | §24.8.1 / §24.3 | `DataViewTable/List/Gallery/Board` 分组渲染；`collapsedGroups`；`groupableFieldsOf` | `spot`：分组 8 头、折叠 5→3、reload 保留、groupBy=status；`run-all/group` 65/65（含只读对象分组可用、feed/timeline 禁用文案、mobile cards 分组） | 达成 | 无 |
| 6.10 | Notion 对齐矩阵（th/td 同对齐 · 同起点 ≤1px · center · 占位符同档 · 日期不截 · sticky · hairline） | §4.3.1/§22.7/§24.8 | `DataViewTable.tsx` `getCellAlign` 单一出口；`DataViewFieldCells.tsx` | `spot2`：同侧边差全 ≤0.1px；sticky top 0；日期无省略号/scrollW≤clientW；占位符 0 mismatch；`run-all/align` 242/242 | 达成 | 无 |
| 6.11 | 紧凑行高（表头 34 / 行 36；compact 32/32） | §24.8/§4.2 | `DataViewTable.tsx` `--table-row-height`；`data-density` | `spot`：行 37（36+1 边框）/ 表头 34；`run-all/align` density 断言 | 达成 | 无 |
| 6.12 | 四类拖拽（列重排 / 列宽 / 行排序 / 看板跨列）+ 实时落位指示 + 手柄 + 键盘 + 持久化 | §24.7/§22.14 | `DataViewTable/Board/List/FieldConfig/Timeline` + `DragHandle.tsx`/`DropIndicator.tsx`/`useDataViewDrag.tsx`（6 处消费）；`DetailPanel` 同套 | `run-all/align` 242/242（含列重排/列宽/行排序/看板跨列/键盘/指示线/持久化）；`spot` 见 §3.5 | 达成 | 画廊/时间线卡片拖拽未做（§24.6.1 明示延后，非本轮），建议在 §24.3 标注状态 |
| 6.13 | 表格拖拽（表格也要能拖） | §24.7/§24.1 | `DataViewTable.tsx` 列/行/手柄；`DataViewFieldConfig` | `run-all/align` 242/242 | 达成 | 无 |
| 6.14 | Notion 交互六项（行选择 / +新建行 / 列头菜单 / 右键 / inline 编辑 / 分组折叠） | §24.6.1 | `DataViewTable.tsx`、`DataViewColumnMenu.tsx`、`DataViewContextMenu.tsx`、`DataViewCellEditor.tsx`；`ObjectPage.tsx` | `spot`/`spot2` 逐项实测（§3.5）：选择/全选/清除、+新建行弹窗预填 `open`、列头 6 项、右键 6 项、双击 status 写回「进行中」、折叠+aria-sort | 达成 | tags/subtasks 只读（见 6.19） |
| 6.15 | 行选择列**缺省关闭**（选择走 `ViewConfig.selection`） | §24.6.1 #1 | 未实现：`DataViewTable.tsx:182 useState(true)`（注释「缺省开启以配合冻结验收」）；`grep selection` 在 `viewConfig.ts`/`dataViewModel.ts` = 0 | `spot`：`data-selection-toggle aria-pressed=true`、`data-selection-col=1`、行复选框 10 个默认渲染 | **未做** | 与规范直接冲突：建议 ① 实现 `ViewConfig.selection`（缺省 false，字段配置/工具栏可开，持久化到 `data_views_v2`）；② 或规范修订为「缺省开启」并登记 §24.15。**不得由实现方自行改断言了事**（§31.5） |
| 6.16 | 可访问性（role=menu/menuitem · aria-expanded · aria-sort · aria-live 拖动播报 · 键盘） | §24.10/§29.3/§29.5 | 菜单/表格/手柄组件 | `run-all/align` interaction 断言（菜单 Esc 关闭焦点归还、aria-sort、拖动键盘/播报）；`spot2` 焦点归还 `TD` | 达成 | 借据 `run-all/align` 交互段（242/242） |
| 6.17 | `data_views_v2` 持久化（读兼容 v1，写只写 v2） | §24.4/架构 §4 | `useDataViewPrefs.ts`；`viewConfigMigration.ts` | `run-all/viewset` manage/migration；grep `data_views_v2` 写入；reload 保留（`spot` 分组/视图） | 达成 | 无 |
| 6.18 | 移动 390×844 卡片降级（行高 ≥44、meta ≤4、同 `fieldDisplay`） | §4.5/§28.5 | `DataViewTable.tsx:1089` `<md` 分支 `data-dataview-table-cards` | `spot`：cards=5、table=0；`run-all/group` mobile 2/2；`run-all/typography` 移动表面 pass | 达成 | 无 |
| 6.19 | inline 编辑覆盖面（status/enum/priority/bool/date/number/text；tags/subtasks） | §24.6.1 #5 | `DataViewCellEditor.tsx` `EDITABLE_KINDS`（无 tags/subtasks）；schema `writableFields` 仅 `status`/`review` | grep `EDITABLE_KINDS` 与 `writableFields`；item161 §6.1 登记 | **部分** | tags/subtasks 双击无编辑器（P2 遗留）；开放需先扩各对象 `writeField` + `writableFields` |

### 4.7 对象内内联新建输入移除

| # | 需求条目 | 规范章节 | 实现位置 | 实测证据 | 判定 | 不足与建议 |
| --- | --- | --- | --- | --- | --- | --- |
| 7.1 | 全对象「添加待办/新建」内联输入为 0（9 对象 + 自定义） | §26.1/§32-13 | Item 139 收口 `fe8347`；旧组件文件保留但无引用 | `grep -rn "data-object-quickadd\|data-todo-quickadd\|data-quick-add\|ObjectQuickAdd\|TodoQuickAdd" src --include=*.tsx`（排除组件自身/索引/测试）= **0**；`spot-empty` 空态对象页 `inlineInputs=0 quickAdd=0`；`run-all/viewset` 断言 | 达成 | 删除 3 个 QuickAdd 文件（见 11.4） |
| 7.2 | 仅保留 `+ 新建行`（开模态）/ 底部 AI composer / 空态引导 | §26.1 | `ObjectPage.tsx`（`+ 新建行` → `ObjectFormModal`）；空态「跳到输入框」 | `spot`：+新建行 → dialog，inlineInputs=0，预填 groupBy；空态引导可见 | 达成 | 无 |

### 4.8 记录页重构

| # | 需求条目 | 规范章节 | 实现位置 | 实测证据 | 判定 | 不足与建议 |
| --- | --- | --- | --- | --- | --- | --- |
| 8.1 | 4 块信息架构（今日状态 / 待处理 / AI 结果 / 最近活动）+ `useHomeFacts` | §26.2 | `src/features/home/RecordPage.tsx`（`data-home-block` today/pending/ai/activity）；`useHomeFacts.ts:143 buildHomeFacts`；`homeDigest.ts` | `spot`：块顺序 `[today,pending,ai,activity]`（≤4）；`useHomeFacts.test`/`homeDigest.test` 通过 | 达成 | 无 |
| 8.2 | P0-4 四视口（事实顶排 ≤24、composer 落底、一屏不滚动） | §26.2/§31 P0-4 | `RecordPage.tsx:276-285`（`data-home-digest`/`data-home-digest-facts`/`data-home-composer`）；Item 142 | `spot` + `item142` 43/0（§3.8：1440×900/700、1024×640、390×844 全过） | 达成 | 无 |
| 8.3 | 空态垂直居中 + composer 仍落底 + 主标题 16/600 | §26.2 | `RecordPage.tsx` `data-home-digest="empty"` | `spot-empty`：state=empty、空态块中心 335 vs 内容区中心 334.5、主标题 `16/600/24`、composer 884、一屏 | 达成 | 无 |
| 8.4 | 块标题 12/600 uppercase、行高 40、行标题 14/500 | §21.3/§26.2 | `RecordPage.tsx` `BLOCK_TITLE_CLASS` | `spot2`：h2 `12px/600/17px/uppercase`；行 40；行标题 `14/500/24` | 达成 | 无 |

### 4.9 左侧栏折叠 / 展开交互

| # | 需求条目 | 规范章节 | 实现位置 | 实测证据 | 判定 | 不足与建议 |
| --- | --- | --- | --- | --- | --- | --- |
| 9.1 | hover/flyout 展开垂直位移 ≤1px + 命中同一项 | §27.2 | `ProgressiveSidebar.tsx`（Item 142）；`SidebarFlyout.tsx` | `spot`：9 项 maxDy=**0px**；`capture`→`capture` 命中；`item142` 43/0 | 达成 | 无 |
| 9.2 | 覆盖层不透明无叠字（surface-1 alpha 1） | §27.2/§31 P2-1 | `ProgressiveSidebar.tsx:479 data-sidebar-surface`；`--sg-sidebar-cover-bg` | `spot`：`rgb(245,246,246)`、`backdrop-filter: none` | 达成 | 无 |
| 9.3 | 键盘可达 / 滚动保持 / active 2px accent 竖条 | §27.2/§29.3 | `ProgressiveSidebar.tsx:604/708 data-sidebar-active-bar`；roving+f lyout 键盘 | `spot`：bar 2×20 `rgb(94,106,210)`；`nav.scrollTop` 0→0；`item142` 键盘（→ 打开 flyout / Esc 归还）43/0 | 达成 | 无 |
| 9.4 | flyout 位置（规范 `x = 64 + 4`） | §27.2 验收断言表 | `SidebarFlyout.tsx` | `spot2`：flyout `left=220`（= 展开覆盖层 216+4）、`top=244`（父项 top 244 ±0）、宽 180 | **部分** | 实现合理（锚在悬停展开层右缘），**规范断言表取值落后**：改 §27.2 为「折叠 rail 展开层右缘 + 4（实测 220）」 |

### 4.10 对象总览密度

| # | 需求条目 | 规范章节 | 实现位置 | 实测证据 | 判定 | 不足与建议 |
| --- | --- | --- | --- | --- | --- | --- |
| 10.1 | 卡高 ≤88 / 首屏 ≥8（1440 三列·1024 两列）/ 卡标题 14·500 | §26.3/§31 P2-5 | `src/components/ObjectOverviewCard.tsx:108-125`；`App.tsx` 网格 `md:grid-cols-2 xl:grid-cols-3`；Item 142/159 | `spot`：33 卡、maxH **87**、首屏 24、title `14/500/24`；`item142` 43/0（1440 3 列 / 1024 2 列） | 达成 | 无 |

### 4.11 规范先行与复用 / 公共组件

| # | 需求条目 | 规范章节 | 实现位置（commit） | 实测证据 | 判定 | 不足与建议 |
| --- | --- | --- | --- | --- | --- | --- |
| 11.1 | design.md 版本/变更记录 + 文档章节 ↔ 代码 commit 对应 | §0.1/§0.2/§0.3/§32/§24.15 | design.md v3.0（`c13a30b` item132）→ 133(`5ac7a87`)→134(`ea0bb3a`)→135–139(`9682c38`/`a6c0aa2`/`bc29637`/`fe038c9`)→140(`903be6a`)→141(`5cd7764`)→142(`b4f79e9`)→143(`18bf3ce`)→146(`a3002e5`)→148/149(`09f0588`/`84ba2d7`)→150(`f2baac4`)→151(`4ac0647`)→152/153→154(`537ae9c`)→155(`3e6c75b`)→157(`6f6a206`)→159(`4c29542`)→161(`bf57de2`)→163(`0c5a41d`/`bf478f3`) | `git log --oneline` 逐条对应；design.md 2903 行含 §21–§32 + §24.12–24.15 + §28.8（item 162）+ 落地记录 | 达成 | 仅阶段 8（收尾：AGENTS.md/CHANGELOG/旧文件清理）无 commit → 见 11.2 / 11.4 |
| 11.2 | AGENTS.md / object-ui-contract / CHANGELOG 与规范同步 | §32-26/阶段 8 | AGENTS.md 未更新；object-ui-contract §12 已同步 item 146；CHANGELOG 停 item 105 | `AGENTS.md:29` 仍写「design.md v2.1（Item 123）… 13px 基准 … 表头 36 / 行高 40」；`CHANGELOG.md` 头部为 item 105 | **未做** | 阶段 8 必做：AGENTS.md 必读表升级 v3.0（6 档 / 34·36·12·6 / §21–§31）；CHANGELOG 补 v3 用户可见变更 |
| 11.3 | 共享组件清单与复用（DataView / DetailPanel / ObjectPage / Flyout / DragHandle / fieldDisplay / useHomeFacts） | architecture-v3.md §2 | `dataview/*` 24 文件 7,037 行；`DetailPanel.tsx`（FieldList/Section/Prop）；`ObjectPage.tsx`（10 页）；`SidebarFlyout.tsx`；`DragHandle/DropIndicator/useDataViewDrag`（DataViewTable/Board/List/FieldConfig/Timeline/DetailPanel 6 处）；`fieldDisplay.ts:496`（六视图 + schema + 右侧） | 引用清单见 §3 grep：`fieldDisplay` 24+ 文件；`useDataViewDrag` 6 处；`DragHandle` 6 处 | 达成 | 无 |
| 11.4 | 旧实现文件处置（ObjectTable / Board / CardView / AppFlowy* / QuickAdd* 等） | architecture-v3 §4.4/§5 阶段 8 | **全部未删**：`ObjectTable.tsx` 976 / `Board.tsx` 720 / `CardView.tsx` 190 / `AppFlowyViewContent.tsx` 443 / `AppFlowyViewControls.tsx` 849 / `useAppFlowyViews.ts` 243 / `appFlowyViewModel.ts` ~ / `QuickAddShell.tsx` 160 / `ObjectQuickAdd.tsx` 189 / `TodoQuickAdd.tsx` 120 / `ObjectPageShell.tsx` 89 / `ListTools.tsx` 140 / `TableConfigControl.tsx` 338 / `TaskBoard.tsx` 63 / `TodoBoardConfigControl.tsx` / `todoBoardPrefs.ts` / `TodoBoardCard.tsx` / `TaskBoardCard.tsx` / `IdeaBoardCard.tsx` / `HomeDigestPanel.tsx` 292 / `homeDigestRows.ts` | 引用扫描：多数仅自身/`shared/index.ts` 导出/测试；仍被业务引用 3 条：`CalendarDayPanel.tsx:31 → ObjectTable.StatusCell`、`App.tsx` + 各 `*View.tsx → ObjectPageShell.objectCountText`、`BoardCard* → Board.BoardCardMeta`（且 BoardCard 三件自身无消费者） | **部分** | 下一步（非阻塞）：① 抽出 `StatusCell` / `objectCountText` / `BoardCardMeta` 到小模块；② 删除 20 个死文件与对应旧断言；③ 顺带清 `App.tsx` 残留 `onQuickCreate` 传参（:6263/:6491/:6502）与 `RecordPage` 注释提及的 `HomeDigestPanel` |

### 4.12 移动端（阶段 7 · Item 163 合入后独立复核）

| # | 需求条目 | 规范章节 | 实现位置 | 实测证据 | 判定 | 不足与建议 |
| --- | --- | --- | --- | --- | --- | --- |
| 12.1 | 手机设置页（P0-3）：每日结算单行 / 开关不溢出 / 读序「文案→状态→开关」 / 分组 16 / 越界 0 | §28.3/§28.8 | `index.css` 移动段（开关 label `width auto / margin-left auto`、`label.sg-settings-switch-row`）；`DailySweepPanel.tsx` / `FeedbackPanel.tsx`（`0c5a41d`） | `spot-mobile-163`：分组标题 `16/600/24`；每日结算 `64×24` 单行；开关 right 367 ≤ 卡片 378−pad 10（overflow −1）；反馈行 x：标题 23 → 状态 299 → 开关 323（读序正确）；`doc.scrollWidth===clientWidth===390`、卡片内越界 0 | 达成 | 无（改前 `02ac66a` 实测 16×96 / 溢出 +11 / 错序，已闭合） |
| 12.2 | 手机触控与字阶（P1-3）：设置按钮 ≥40 / 输入 16·24 高≥44 / Sheet 关闭与三操作命中 ≥40 / 视图标签热区 40 / Tab Bar 12·400 | §28.2/§28.6/§28.8 | `index.css` 移动段（设置按钮 `var(--sg-settings-btn-min-h-mobile)` 40、主操作 44、输入 44）；`MobileTabBar.tsx`；`DetailScaffold` `::after` 热区 | `spot-mobile-163`：设置按钮最小 **40**；输入 `16px`（select）/`16/24` 高 44、`badInputs=[]`；Sheet 关闭 rect 60×36 + `::after 64×40`；`spot-mobile-163b`：4 Tab 各 98×41（≥44 宽） | 达成 | 借据 item162：三操作 `44×40`、视图标签 40 热区、Tab Bar 12/400；本轮未逐项复测 |
| 12.3 | 手机 FAB / Sheet（P1-6）：FAB 右下 16 / bottom=tabbar+16；Sheet 打开隐藏 FAB；92dvh 内滚 | §28.4/§28.8 | `index.css:3532` `html[data-overlay-open]` 隐藏 FAB、FAB 右下规则；`MobileSheet.tsx` 计数器写/删 `data-overlay-open` | `spot-mobile-163`：FAB `x318 y731 56×56 right374 bottom787`（= tabbarTop 803−16），与 4 Tab 矩形 **overlap 0**；Sheet 打开 `overlay-open="true"` + `fabVisible=false`；关闭后 `overlayOpen=null` + FAB 恢复；`sheetH 776 ≤ 844×0.92` | 达成 | 无（改前 `02ac66a`：FAB 居中、Sheet 打开 FAB 仍显示，已闭合） |
| 12.4 | 手机 chips / 空描述（P2-7 手机）：chips 单行横滑 + 右缘 24px 渐隐；长文本空值淡 placeholder「—」高 108 | §28.5/§23.7/§28.8 | `CaptureComposer.tsx` `data-chips-fade-left/right`；`index.css:5094-5102` mask；`SchemaFieldEditor.tsx:363 placeholder="—"`；`index.css:5119-5120 ::placeholder` | `spot-mobile-163`：`overflow-x:auto`、`scrollW 828 > clientW 366`、`mask-image ... calc(100% - 24px)`、`data-chips-fade-right=true`；placeholder 借据 item162（「—」ink-muted 高 108）+ 本轮静态核验（默认待办/账单/日程 Sheet 未渲染长文本 textarea，因 `notes/content` 默认隐藏） | 达成（placeholder 借据） | 本轮未实测到可见长文本 textarea；建议 item162 脚本保留一条可见路径或把该字段默认可见 |
| 12.5 | 移动端字阶/卡片降级/记录页一屏/总览/日历 Sheet 不回归 | §28.1/§28.5/§4.5 | 同上 + `DataViewTable` 移动卡片分支 `data-dataview-table-cards`；`RecordPage` | `spot`/`spot-mobile-163`：卡片 5、无桌面表格；记录页一屏 802/802、composer 802；`run-all-163/typography` 53/53（含移动表面）；`run-all-163/group` mobile 2/2 | 达成 | 借据 item162：日历 42 格 7 列 / 整格命中 52×44；总览无横溢 |

> 合并后总移动端复核：`spot-mobile-163` 12 断言 + `spot-mobile-163b` 3 断言，**实测有效项 11/11 通过**；3 条「未命中」均为探针找不到默认隐藏的长文本 textarea（非实现缺陷，已静态/借据补证）。

---

## 5. R31 审计 19 条关闭矩阵（P0 × 4 · P1 × 6 · P2 × 7）

| 编号 | 问题 | 规范落点 | 本轮实测 / 证据 | 判定 | 差距 |
| --- | --- | --- | --- | --- | --- |
| **P0-1** | 六视图 raw 值 / `[object Object]` / 时间线 12px | §24.5/§24.8 | `run-all/fields` 52/52 + `run-all/align` 242/242（raw 值/枚举/ISO 零出现）；`spot` 六视图扫描 0 越档；时间线 14/500（`run-all/typography`） | **关闭** | 无 |
| **P0-2** | 右侧栏默认 400 全部 stack / label 351 / task·idea·media propCount 0 | §23.4/§23.5/§23.1 | `spot2`/`spot3`：8 类抽屉 + media `labelBoxW=76`、`rowMinH=32px`、无 stack、propCount>0、panelW 400；item140 43/0?（item140 报告） | **关闭** | 待办 hero 3 行未入拖拽列表（§4 4.5）；note 详情为阅读页非抽屉 |
| **P0-3** | 手机设置页破损（每日结算竖排 16×96 / 开关溢出 / 动效·提示音错序 / 分组标题 12） | §28.3/§28.2/§28.8 | `02ac66a` 实测：16×96 / 溢出 +11 / 错序 / 57 越界；**`bf478f3` 独立复核（`spot-mobile-163`）**：分组 16/600、标题 `64×24`、开关 right 367 ≤ 卡片 378−pad 10、读序「动效 开 [开关]」「提示音 关 [开关]」、卡片越界 0、`doc 390/390` | **关闭**（A 项） | 无（item162 另 3 视口 × 浅深 + 键盘焦点 316/316 借据） |
| **P0-4** | 记录页有事实仍居中 / composer 悬空 | §26.2 | `spot` 4 视口 + `spot-empty` + `item142` 43/0（§3.8） | **关闭** | 无 |
| **P1-1** | 深色 AppFlowy `dark:text-slate-950`（4.29:1） | §8.1/§22.2 | `grep dark:text-slate-950 src`（非测试）=0；`uiItem123` 全仓断言；`spot` 深色控件未复现暗字 | **关闭** | AppFlowy 组件本身已无引用（死文件，随 11.4 删） |
| **P1-2** | 输入字阶/焦点环（QuickAdd / 设置输入 12 / SearchInput 12） | §22.3 | `spot12`：设置输入 `14px/24px` 高 34，点击聚焦 `box-shadow: color(srgb .247 .290 .722 / .5) 0 0 0 2px`；`run-all/typography` SearchInput/设置输入表面 pass；QuickAdd 业务引用 0 | **关闭** | 无 |
| **P1-3** | 手机字阶降档（设置分组 12）+ 触控下限（设置按钮 38 / Sheet 顶栏 36） | §28.1–28.3/§28.8 | `02ac66a`：分组 16 达标、按钮 min 38、Sheet 关闭 60×36；**`bf478f3`**：分组 `16/600/24`；设置按钮最小 **40**（主操作 44）；输入 16·24 高 44；Sheet 关闭 rect 60×36 + `::after 64×40`；4 Tab 98×41 | **关闭**（A 项） | 借据 item162：三操作 44×40、视图标签 40 热区、Tab Bar 12/400、设置页 `badClicks=[]` |
| **P1-4** | 周视图首屏 00:00 / 事件被裁 / 窄列标题 | §25.6 | `spot`：scrollTop 415、08:00 可见、事件 title 全文、切换保滚动、一屏不滚；item141 44/44 | **关闭** | 残留：1024×640 + 400 面板列宽 63.1px（<64）标题 2–3 字（item141 §4.2 登记） |
| **P1-5** | 1024×640 + 400 抽屉表头截成单字 / chips 被裁 | §23.2/§22.7 | `docs/object-ui-contract.md:178` + item140 实测（主区 960、表头无单字、chips 未裁）；<1280 覆盖层规则在位（`@media (min-width:1280px)` 才让位） | **关闭** | 借据 item140（旧脚本陈旧未复跑） |
| **P1-6** | 手机 FAB 露蓝弧压 Tab / 覆盖 Tab 热区 | §28.4/§28.8 | `02ac66a`：Sheet 打开 `fabVisible=true`、`overlay-open=null`、FAB 居中 `left:50%`；**`bf478f3`**：FAB `right 374 = 390−16`、`bottom 787 = tabbarTop 803−16`、与 4 Tab 矩形 overlap 0；Sheet 打开 `overlay-open="true"` + FAB `display:none`，关闭恢复；Sheet 92dvh 内滚 | **关闭**（A 项） | 无 |
| **P2-1** | 侧栏 hover 展开半透明叠字 | §27.2/§31 P2-1 | `spot`：背景 `rgb(245,246,246)` alpha 1、`backdrop-filter: none`；`item142` 43/0 | **关闭** | 无 |
| **P2-2** | 设置页桌面小按钮 25–27 < 28 | §7/§28.3 | `spot`：设置页桌面按钮高实测 `{28,34}` | **关闭** | 无 |
| **P2-3** | 规范/实现/注释漂移 | §32-22/§31 P2-3 | 多数已清（design.md 数值自洽、figcaption 12、space 20/24/32、composer r12、陈旧注释 4 处已改、`.sg-kbd`/旧涟漪删除）；**残留**：`AGENTS.md` 仍 v2.1 旧值（36/40/13px）；`.doc-title` 死 CSS；`uiKit.ts:131/133`、`MarkdownRenderer.tsx:281`、`ObjectCheckbox.tsx:15`、`SchemaFieldEditor.tsx:307` 旧档注释；`CHANGELOG.md` 未更 | **部分** | 阶段 8 文档收口（AGENTS.md + CHANGELOG + 注释）；`.doc-title` 见 §4 2.6 |
| **P2-4** | 视图细节（时间线 12 / popover 压侧栏 / 标签被裁 / 面板 520 截断） | §24.6/§22.12 | `run-all/typography` bestow overlays 表面 pass；时间线 14/500（六视图扫描）；item143 验收（标签渐隐横滚 + min-width 64 + `clampPopoverLeft` + 字段面板 80vh 内滚）；`run-all/viewset` manage pass | **关闭** | 无 |
| **P2-5** | 对象总览密度低（108 高 / 首屏 6） | §31 P2-5/§26.3 | `spot`：maxH 87、首屏 24、title 14/500/24；`item142` 43/0（1440 3 列 / 1024 2 列） | **关闭** | 无 |
| **P2-6** | 深色主 CTA hover `#828fff` 白字 2.87 | §8.1 AA 规则 5/§29.1 | token `#4c57c4`（白字 6.06）；`uiItem123`/`uiItem117` 断言 pass（Item 133） | **关闭** | 无 |
| **P2-7** | 手机推荐 chips 被裁无提示 / Sheet 空描述占 108 | §22.5/§23.7/§28.5/§28.8 | 桌面：item142 复跑 43/0（chips 换行不裁）；**手机（`bf478f3`）**：`spot-mobile-163` `overflow-x:auto` + `mask-image ... calc(100%-24px)` + `data-chips-fade-right=true`（`scrollW 828 > clientW 366`）；长文本空值 placeholder「—」ink-muted 高 108（借据 item162 + 静态核验） | **关闭** | 遗留仅「手机 chips 视觉高 32 vs §22.5 24」的口径差（见 §4 3.4） |

> R31 合计（`bf478f3`）：**关闭 16 · 部分 1（P2-3 文档/注释漂移）· 未达成 0**，关闭率 84.2%（`02ac66a` 时：关闭 12 · 部分 3 · 未达成 2）。

---

## 6. 总判定与达成率

### 6.1 计数

| 口径（`bf478f3` 最终态） | 总条目 | 达成(关闭) | 部分 | 未做(未达成) | 达成率 | 达成+部分 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Owner 本轮需求矩阵（§4，70 条）** | 70 | **60** | **8** | **2** | 85.7% | 97.1% |
| **R31 审计矩阵（§5，19 条）** | 19 | **16** | **1** | **0** | 84.2% | 89.5% |

> 对比 `02ac66a`（item 163 合并前）：§4 为 65 条 55/7/3（84.6% / 95.4%），R31 为 12/3/2（63.2% / 78.9%）。

§4 的 8 条「部分」：1.3 旧样式残留、2.6 `.doc-title` 18 档、3.4 手机 chips 视觉高 32≠规范 24、4.5 待办 hero 拖拽、5.7 周视图 1024 窄列、6.19 tags/subtasks inline 编辑、9.4 flyout 规范取值、11.4 旧文件处置。
§4 的 2 条「未做」：6.15 行选择缺省关闭、11.2 AGENTS/CHANGELOG 同步。

### 6.2 分域总判定

| 域 | 判定 | 说明 |
| --- | --- | --- |
| DataView / 六视图 / Notion 交互 | **A**（可发布） | `run-all-163` 493/493 + 独立抽检逐项实测；仅「选择列默认值」口径差（实现默认开 vs 规范默认关）与 tags 只读 |
| 右侧栏（9 类 + 日历） | **A-**（可发布） | 8 类抽屉 + media 实测 76/32/400/16-600-24/12-600-17；笔记为阅读页；待办 hero 不可拖 |
| 日历 | **A-**（可发布） | 图例 / 同源 / 开合 / 右键 / 键盘 / 周视图实测通过；1024+400 周列宽 63.1px 残留 |
| 记录页 / 左栏 / 总览 / 排版 / Linear | **A**（可发布） | 四视口 + 空态 + 垂直位 0px + 卡高 87 + 33 表面扫描 0 越档 |
| **移动端（阶段 7 · item 163）** | **A-**（可发布） | `bf478f3` 独立复核：P0-3 / P1-3 / P1-6 / P2-7 手机均实测闭合（设置单行 64×24 / 溢出 −1 / 读序正确 / 按钮 40 / Sheet 关闭 64×40 / FAB 右下且与 Tab 零相交 / Sheet 隐藏 FAB / chips 渐隐）；残：chips 视觉高 32≠§22.5 24 |
| 规范/文档收尾（阶段 8） | **C（未完成）** | AGENTS.md v2.1 旧值、CHANGELOG 停滞、§27.2 flyout 取值、`.doc-title` 无消费者/死 CSS、旧组件未删、4 处旧注释 |

---

## 7. 未达成项与差距（按优先级 · `bf478f3` 最终态）

> `02ac66a` 阶段的 2 条阻塞项（R31 P0-3 手机设置页、P1-6 FAB/Sheet）已由 item 163（`0c5a41d` / `bf478f3`）修复，并在本轮 `git merge main` 后独立复核通过（§3.10）；**本轮无 P0 未达成项**。

### P1（口径差 / 文档收尾，非阻塞发布）

1. **行选择列默认值**（§4 6.15）：`DataViewTable.tsx:182 useState(true)`；规范 §24.6.1 #1 要求「缺省关闭 + `ViewConfig.selection`」→ 二者二选一并登记（建议实现 selection 配置，缺省 false；或修订规范为缺省开启并记 §24.15）。
2. **`.doc-title` 18/600 无消费者**（§4 2.6）：`__ga('.doc-title')=0`，笔记阅读页标题落 16 档；18 档仅日历用。建议补元素或收敛规范，并在 `verify-v3-typography` 增加「关键元素存在性」断言。
3. **阶段 8 文档收尾**（§4 11.2）：`AGENTS.md:29` 仍写 v2.1 / 13px 基准 / 表头 36 / 行高 40；`CHANGELOG.md` 停 item 105；`.doc-title` 死 CSS；4 处旧档注释（`uiKit.ts:131/133`、`MarkdownRenderer.tsx:281`、`ObjectCheckbox.tsx:15`、`SchemaFieldEditor.tsx:307`）。
4. **规范取值落后**（§4 9.4）：§27.2 flyout `x = 64 + 4` 实测 220（216+4）；手机 chips §22.5 24 vs 实测 32（§4 3.4）。
5. **周视图 1024×640+400 列宽 63.1px**（§4 5.7）：事件标题可辨 2–3 字（有 title 全文）。
6. **待办 hero 不可拖 / 笔记无抽屉**（§4 4.5）：hero 三行（状态/截止/提醒）固定在 `DetailPanelProps`；笔记详情整页阅读态（§23.1 #9 允许）。

### P2（整理与打磨）

7. **旧组件/死文件未删**（§4 11.4）：~4,700 行；3 条仍被引用（StatusCell / objectCountText / BoardCardMeta）；`App.tsx` 残留 `onQuickCreate` 传参。
8. **tags/subtasks inline 编辑只读**（§4 6.19）。
9. **`ContactAvatar xs` 11/600** vs fs-11 字重 500（`src/components/shared/ContactAvatar.tsx:84` `font-semibold`）。
10. **`data-field-affix` 双义** 登记备查。
11. **移动卡片行选择态不持久化**。
12. **17 个历史 `verify-item1xx` 脚本陈旧**（不阻塞，DataView/排版验收由 `verify-v3-*` 取代；`verify-item140/141` 选择器已失效）。

---

## 8. 按优先级排序的剩余改进清单

| 优先级 | 项 | 落点 | 验收建议 |
| ---: | --- | --- | --- |
| 1 | 选择列默认值（§24.6.1 #1）：实现 `ViewConfig.selection`（缺省 false）或修订规范归档 | `DataViewTable.tsx:182`、`viewConfig.ts`、`dataViewModel.ts`、design.md | 缺省无 `[data-selection-col]`；字段配置/工具栏可开；reload 保留 |
| 2 | 文档收尾（阶段 8）：AGENTS.md 升 v3.0、CHANGELOG 补 v3、§27.2 flyout 取值、§22.5 chips 手机档、4 处旧注释、`.doc-title` 死 CSS | AGENTS.md、CHANGELOG.md、design.md §27.2/§22.5、4 个源文件注释 | grep 无旧值（13px/36/40/64+4）；docs 自洽 |
| 3 | `.doc-title` 18/600：笔记阅读页主标题套 `.doc-title`（或规范收敛 16）；typography 加存在性断言 | `NoteBodyPanel`/`MarkdownRenderer` 或 design.md §21.3.1/§21.4 | computed `18/600/24` + 18 档仅 1 处/页 |
| 4 | 旧文件清理：抽 StatusCell / objectCountText / BoardCardMeta → 删 20 个死文件 + 旧断言 + App `onQuickCreate` | `shared/*`、`features/views/*`、`features/home/HomeDigestPanel*`、`features/todo/TodoBoard*`、`components/{task,idea,todo}/*BoardCard*` | 删后 `pnpm check` 全绿 + run-all 493/493 |
| 5 | 字段/交互遗留：tags/subtasks inline 编辑、待办 hero 拖拽豁免或纳入、ContactAvatar 11/600→500 | `DataViewCellEditor.tsx`、schema `writableFields`/`writeField`、`ObjectWorkspace`、`ContactAvatar.tsx:84` | 单测 + CDP 各 1 条 |
| 6 | 手机 chips §22.5：视觉 24（或规范登记 32）；统一 chip token 使用 | `index.css:2583`、`ScopeComposer`、design.md §22.5/§28.2 | 390×844 chips 高与规范同值、hit ≥40、渐隐保留 |
| 7 | 周视图 1024 覆盖层或最小列宽 64 | `WeekGrid.tsx` / `GlobalCalendarView.tsx` | 1024×640 + 面板：列宽 ≥64 或横向可滚 |
| 8 | 长文本空值 placeholder 可见性：建议在移动 Sheet 补一条可见长文本字段路径（供独立验收实测） | 对象 schema `defaultHidden` / 验收脚本 | 390×844 可见 textarea placeholder「—」高 108（不借据） |
| 9 | 历史脚本归档说明（已由 item161 §5 登记）：`verify-item135/136/137/140/141/143` 陈旧 | `docs/design/ui-item147-baseline.md` | 维持冻结，不误当回归 |

---

## 9. 遗留清单（区分阻塞 / 非阻塞）

**阻塞项（`bf478f3`）**：无。

**非阻塞（已登记，可后续）**
- 行选择列默认值 vs §24.6.1 #1（口径差，2 行改动即可）。
- `.doc-title` 18 档无消费者（规范↔实现，1 处改动或收敛规范）。
- 阶段 8 收尾：AGENTS.md 升 v3.0、CHANGELOG 补 v3、§27.2 flyout 取值、§22.5 手机 chips 32 vs 24、4 处旧注释。
- 旧组件/死代码未删（3 条残余引用需先抽）。
- `tags` / `subtasks` inline 编辑只读（P2）。
- `ContactAvatar xs` 11/600 vs fs-11 500。
- `data-field-affix` 双义（值域不相交，登记备查）。
- 移动卡片行选择态不持久化。
- 1024×640 + 400 面板周视图列宽 63.1px。
- `--sg-orb-*`/`--sg-drop-*` 旧色相变量、4 处旧档注释、§27.2 flyout 取值、手机 chips 32 vs §22.5 24。
- 历史脚本 `verify-item135/136/137/140/141/143` 已陈旧（由 `verify-v3-*` 取代；item161 §5 已说明，勿误当回归）。

---

## 10. 交付物与证据索引

### 10.1 本报告
- `docs/design/owner-requirements-review.md`（本文件）。

### 10.2 截图与 metrics（`docs/design/owner-requirements-review-shots/`，共 280 PNG + 25 metrics.json）
| 目录 | 内容 | 数量 |
| --- | --- | --- |
| `run-all/`（`02ac66a`）+ `run-all-163/`（`bf478f3` 合并后复跑） | 两轮 5 脚本 metrics（各 493/493）+ 截图 | 各 98 PNG（合计 196） |
| `item142/`（`02ac66a`）+ `item142-163/`（`bf478f3`） | `verify-item142-cdp.mjs` 两轮复跑 metrics（各 43/0）+ 截图 | 各 12 PNG（合计 24） |
| `spot/` | 主抽检（89 断言 metrics + 27 截图：默认视图/字段配置/分组/对齐/选择/列菜单/右键/新建行/inline 编辑/六视图/内容页/抽屉/设置/总览/日历右键/周视图/记录页/侧栏/移动端 `02ac66a` 实测） | 27 PNG |
| `spot2/`、`spot3/`…`spot12/` | 定向复探（笔记 list、对齐同侧边、inline 编辑、9 类抽屉、media 抽屉、日历键盘同步、设置输入聚焦环等） | 24 PNG |
| `spot-empty/` | 0 对象空态记录页（垂直居中/落底/主标题 16·600）+ 空态对象页（无内联输入） | 2 PNG |
| `spot-mobile-163/` | item 163（`bf478f3`）移动端独立复核：`spot-mobile-163` 12 断言 + `spot-mobile-163b` 3 断言 metrics + 7 截图（记录页 chips、设置页、待办卡片+FAB、待办 Sheet、账单/日程 Sheet） | 7 PNG |

### 10.3 临时脚本（仓库外，未入库；已清理）
`E:\ora-temp\{spot-check,spot-fix,spot-empty,spot2..spot12,spot-mobile-163,spot-mobile-163b}.mjs` + 运行日志（已删）。

### 10.4 环境清理
- 隔离数据目录/Chrome profile（`E:\ora-temp\tmpdir\shiguang-acc147-*`、`shiguang-item142-*`、`shiguang-owner-*`）已删除；剩余 2 个被占用浏览器词典文件 484 KB（非数据）。
- 未触碰 3000 预览、`~/.shiguang/data`；未写 C 盘大文件；未 push。
- 仅新增 `docs/design/owner-requirements-review.md` 与 `docs/design/owner-requirements-review-shots/`（本地 commit）。

### 10.5 引用的既往交付（借据）
`docs/design/ui-item140-acceptance.md`（右侧栏 9 类 / 字段拖拽 / <1280 覆盖层）、`ui-item141-acceptance.md`（日历 44/44 / 周视图 / 1024 残留）、`ui-item142-acceptance.md`（记录页/侧栏/总览）、`ui-item143-acceptance.md`（设置桌面/样式/视图细节）、`ui-item147-baseline.md`、`ui-item151/154/155/157/158/159-acceptance.md`、`ui-item161-acceptance-calibration.md`、`dataview-quality-audit-v2.md`、`ui-audit-r31.md`、`architecture-v3.md`、`docs/object-ui-contract.md`。
