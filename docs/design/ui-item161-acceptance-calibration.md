# 验收脚本口径校准 + 规范文案核对（item 161）

> 基线：`main` `adc8ff4`（含 item 159）。角色：**规范维护者 / 验收口径裁定方**（非实现方）。
> 写域：`scripts/acceptance/{harness,styleScan}.mjs`、`scripts/verify-v3-{align,typography}-cdp.mjs`、`scripts/verify-item142-cdp.mjs`、`docs/design/ui-item161-acceptance-calibration.md`（本文件）、`docs/design/ui-item147-baseline.md`（§6 校准记录）、`docs/design/design.md`（§21.3.1 / §22.13 / §26.3 / 待办·任务展示出口相关文案）。
> **未改**：`src/`、`*Schema.ts`、组件、既有单测断言、`scripts/acceptance/contract.mjs`（冻结契约未放宽）；未 push；未触碰 3000 预览与 `~/.shiguang/data`（临时数据均在 `E:\ora-temp`，跑完清理）。
> 产物：`docs/design/ui-item161-shots/run/`（run-all 5 脚本 metrics + 98 张截图 + summary.json）、`docs/design/ui-item161-shots/item142/`（item142 复跑 metrics + 12 张截图）。

---

## 1. 结果总览

| 验收 | item 159（基线 `adc8ff4`） | **item 161（本提交）** | 明细 |
| --- | --- | --- | --- |
| `run-all.mjs --strict` | 480 / 493，fail **13** | **493 / 493，fail 0**（5 脚本 exit=0） | viewset 81/0、fields 52/0、group 65/0、align 242/0、typography 53/0 |
| `verify-item142-cdp.mjs` | 40 passed / **3 failed** | **43 passed / 0 failed** | 总览卡标题/摘要 `14px/500/24px`、`14px/400/24px`；单卡高 61–**87**（≤88） |
| `pnpm check` | 全绿（1901 tests / 1882 pass / 0 fail / 19 skipped） | **全绿（同左，未改 src/单测）** | `tsc --noEmit` 0 错；`vite build` + `server.js` 通过 |

> 证据索引：`docs/design/ui-item161-shots/run/summary.json`（total 493 / pass 493 / fail 0，mode strict）、各脚本 `metrics.json` + 截图（viewset 17 / fields 12 / group 23 / align 28（含 20 张 hover 证据）/ typography 18）、`docs/design/ui-item161-shots/item142/metrics.json`。
> 断言总数保持 493 不变——本次仅校准探针落点 / 状态复位 / 选择器 / 角色识别口径，**未删断言、未降低断言语义强度**。

---

## 2. item 159 剩余 13 条逐条复核与裁定

### 2.1 align 8 条 · 行手柄 hover 探针坐标越界 —— 裁定：**脚本口径（探针落点在视口外），非实现缺陷**

- **复核实证**（item159 `spot/evidence.json > hoverProbe` + 本轮 `run/align/metrics.json > hoverEvidence`）：
  - item159 spot：1024×640 待办 `tableW 2464`，首行 `<tr>` rect `{x:97, w:2464, cx:1329}` → 行中心 x 在视口外；`mouseMoved(1329, 270)` 后页面 **`moves=[]`、手柄 `opacity=0`**；同一行可见点 `(317,270)` → `moves=[[317,270]]`、`opacity=1`；focus 路径 `opacity=1`；`tr[data-drag-row]` 与 CSS `[data-drag-row]:hover .sg-drag-handle{opacity:1}`（§22.14 / §24.7）在位。
  - 本轮复测：8 个失败组合的行矩形中心 x 确实越界——`1440×900` 笔记 1445 / 日程 1497（>1440）；`1024×640` 待办 1329 / 任务 1400 / 笔记 1445 / 日程 1497 / 联系人 1306 / 剪藏 1173（>1024）。改后可视落点 `766.5`（1440）/ `558.5`（1024），20/20 组合 `hover opacity=1`、`focus opacity=1`。
  - 落点不在视口内时浏览器不派发任何 mousemove 事件（`:hover` 物理不可达）；实现侧无论改表宽（违反 §24.8 表宽/渐隐契约）或把手柄改常显（违反 §22.14 / §24.7 + item151 断言）都不成立。
- **修改点**：
  - `scripts/acceptance/harness.mjs` `hoverSelector`：落点改为「元素矩形 ∩ 视口」中心（4px 安全边距；元素完全可见时等价旧中心点），返回值附 `hover:{x,y,clamped,viewport}`。
  - `scripts/verify-v3-align-cdp.mjs`：仍 hover 整行 `<tr>`（断言 `hoverOpacity===1 && focusOpacity===1` 强度不变）；写入 `extra.hoverEvidence`（行/手柄 rect、行中心是否在视口、落点、opacity），并对发生 clamp 的组合截图。
- **证据**：`docs/design/ui-item161-shots/run/align/align-hover-<viewport>-<object>.png` **20 张**（含原 8 条失败组合），metrics `hoverEvidence` 20 项（8 项 `rowCenterInViewport=false`，全部 `handleOpacity="1"`）。
- **理由**：断言语义（hover 行 → 手柄可见）与 CSS 规则均正确，仅探针落点需要 clamp 到视口内；不修改实现。

### 2.2 align 2 条 · inline 编辑提交持久化 + Esc 取消 —— 裁定：**脚本口径（排序状态串扰 + 移动卡片选择器），非实现缺陷**

- **复核实证**（item159 `spot/evidence.json > sortCycle / inlineEditProbe / reloadRowProbe`）：
  - 排序三态循环：`initial none 首行 acc_todo_open` → `click1 ascending` → **`click2（脚本「复位」）descending，首行 acc_todo_done`**（持久化，reload 后仍 descending）→ `click3 none 首行回 acc_todo_open`。B4 打开待办表首行是已完成项，编辑它 status→done 是 no-op（`stored=open`），Esc 段读 `acc_todo_open` 期望 `done` 随之失败。
  - reload 后 `[data-object-row="acc_todo_open"]` 命中 **2 个**：移动卡片 `DIV`（`data-dataview-card-row`，无 `td`）在前、桌面 `TR`（`data-dataview-row`，有 `td`）在后 → `__q` 永远取到前者 → `cell=null`。
  - 实现侧独立探针：无排序初态首行 `acc_todo_open` 双击 → `<select value=open>` → 改 `done`+Enter → 仓库 `payload.status="done"`；再改 `cancelled`+Esc → 仍 `done`（撤销生效）。
- **修改点**（`scripts/verify-v3-align-cdp.mjs`）：
  - 新增 `resetTableSort()`：循环点当前排序列 `[data-column-sort]` 直到其 `th[aria-sort]="none"`（最多 6 次）；title-x 段「复位」与 B4 inline 编辑前置步骤均调用（不再依赖单次点击）。
  - reload 后单元格探针限定桌面行：`__q('[data-dataview-row][data-object-row="acc_todo_open"]')`（回退 `tr[data-object-row=…]`），断言 `stored==='done' && Boolean(cell) && cell!==beforeStatus` 不变。
- **复测明细**：`inline 编辑提交并持久化 | stored=done cell=已完成 before=未开始`；`inline 编辑 Esc 取消 | stored=done`；`Enter 进入 inline 编辑 | editor=true`。
- **理由**：两处均为脚本序列/选择器缺陷；实现持久化与 Esc 撤销实测正常。

### 2.3 typography 1 条 · `[roles] 表格主列标题 14/500` —— 裁定：**脚本口径（角色识别把标题 hooks 当主列标题），非实现缺陷**

- **复核实证**（item159 `run/typography/metrics.json > violations.tableTitle`）：仅剩 `object:contact:default` 3 个签名——
  1. 「我」徽标 `span[data-title-badge=self]` = **12/500**（§21.3.1 视图表格徽标 12/500）；
  2. 「已归档」徽标 `span[data-title-badge=archived]` = **12/500**；
  3. 头像首字 `ContactAvatar xs`（`sg-text-2xs`）= **11/600**（§21.1 fs-11 装饰档；`[data-title-badge="avatar"]` 内）。
  - 原 `SCAN_EXPR` 的 `tableTitle` 把标题 `td` 内**所有**非 card 文本（徽标/头像首字等 hooks 子树）一并按主列标题 14/500 判。本轮 todo/task 完成态标题已补 `font-medium`（真实部分清零）。
- **修改点**（`scripts/acceptance/styleScan.mjs` `SCAN_EXPR`）：`tableTitle` 增加 hooks 子树排除——`el.closest('[data-title-badge],[data-title-leading],[data-title-leading-wrap],[data-title-check],[data-contact-avatar]')` 时 `tableTitle=false`；标题正文（含待办/任务完成态 `[data-field-affix="title-closed"]` 文本）仍由 `tableTitle` 覆盖。
- **强度保持**：仅调整角色上下文，不豁免全局断言——字号 ∈ 六档、字重 ∈ {400,500,600}、字距、行高登记表照旧对 hooks 生效。复测 `violations.tableTitle = []`，`表格主列标题 14/500 ok`，字号/字重/字距/行高 4 项全局断言均 ok。
- **理由**：徽标/头像首字按 §21.3.1 / §21.1 属独立角色，改实现会违反规范与 hooks 锚点（§24.5.1 #2 / item151/155）。

### 2.4 typography 2 条 · 笔记内容页探针点到行首拖拽手柄 —— 裁定：**脚本口径（探针命中拖拽手柄），非实现缺陷**

- **复核实证**（item159 `spot/evidence.json > noteContentProbe`）：笔记默认 list 视图首行第一个 `<button>` 是 `button.sg-drag-handle[aria-label="拖拽移动 行「验收排版样本笔记」"]`（`isDragHandle=true`）→ 点击不打开详情（`sgMd=false katex=0`）；点主按钮（含标题文本的 button）→ `sgMd=true`、`.katex` **3 个**、computed **14px**。
- **修改点**（`scripts/verify-v3-typography-cdp.mjs`）：探针过滤交互控件（`[data-drag-handle]` 自身或内部、`[data-row-select]`、`[data-title-check]`、`[role="checkbox"]`），优先点含标题文本的主按钮；仍完整扫描笔记内容页正文/标题与 katex 断言。

#### 2.4.1 由该修复新暴露的 2 条（重新裁定）—— 裁定：**脚本口径（扫描范围未登记 KaTeX 内部排版节点例外），非实现缺陷**

- **现象**：探针修好后 `note-content:desktop` 首次真正被扫描（63 elements / 37 items），连带 2 条断言转红：
  - `字号集合 ⊆ {11,12,14,16,18,20}`：`note-content:desktop` 命中 KaTeX 内部节点 `mn` **10.22px**、`mord mtight` **9.8px**；
  - `行高 ⊆ 规范登记表`：命中同一批 KaTeX 内部节点（`line-height: normal` / 16.8 / 11.76）。
  - 此前 item159 探针未打开内容页（surface 空扫描），故这两条违规从未被采集——**不是 item161 引入的实现回归**。
- **裁定依据**：KaTeX 内部排版节点（scriptlevel / 相对 em 字号 + 1.2 倍行高）不属于 UI 字阶体系；规范 C 线要求的「katex 绝对档」已由专用 `KATEX_PROBE` 断言「`.katex` 根 ∈ 六档」覆盖（实测 3 个 `.katex` 根均 `14px`，`bad=[]`）。不修改实现（`.katex` 内部是 KaTeX 渲染输出）。
- **修改点**（`scripts/acceptance/styleScan.mjs` `analyzeScan`）：`it.ctx?.katex` 的条目跳过字号/字重/字距/行高全站扫描并计入 `katexExempt`（本轮 10 条）；`KATEX_PROBE` 与 katex 断言原样保留；`verify-v3-typography-cdp.mjs` 将 `katexExempt` 写入 metrics。
- **改后实测**：`note-content:desktop 可达 clicked=true katex=3×14px`；`字号集合 ok / 行高 ok / katex 绝对档 ok`；正文/标题行高断言强度不变（其余 33 个表面全量扫描仍无违规）。

### 2.5 13 条裁定汇总

| # | 条数 | 断言 | 裁定 | 修改点 |
| --- | ---: | --- | --- | --- |
| 1 | 8 | align 行手柄 hover opacity=1 | 脚本口径（探针落点越界） | `harness.hoverSelector` 视口内可视点 clamp；align 仍 hover 行并采集 `hoverEvidence` + 20 张截图 |
| 2 | 2 | align inline 编辑提交持久化 / Esc 取消 | 脚本口径（排序状态串扰 + 移动卡片选择器） | `resetTableSort()` 循环到 `aria-sort=none`；reload 单元格限定 `[data-dataview-row]` |
| 3 | 1 | typography `[roles]` 表格主列标题 14/500 | 脚本口径（title hooks 误判） | `styleScan.tableTitle` 排除 `data-title-badge/leading/check/contact-avatar` 子树 |
| 4 | 2 | typography 笔记内容页可达 + katex 绝对档 | 脚本口径（点到 drag handle） | 探针跳过交互控件，点含标题文本主按钮 |
| 5 | +2 | （新暴露）字号集合 / 行高 | 脚本口径（KaTeX 内部节点未登记例外） | `analyzeScan` 跳过 `ctx.katex`（`katexExempt=10`），katex 专用断言不变 |

**实现缺陷：0 条**（未改 `src/`）。

---

## 3. 脚本 diff 摘要

| 文件 | 改动 |
| --- | --- |
| `scripts/acceptance/harness.mjs` | `hoverSelector`：落点 =「元素矩形 ∩ 视口」中心（4px pad），返回 rect + `hover{x,y,clamped,viewport}`；元素完全可见时与旧中心点等价 |
| `scripts/acceptance/styleScan.mjs` | ① `SCAN_EXPR` `tableTitle` 排除标题 hooks 子树（`[data-title-badge]`/`[data-title-leading]`/`[data-title-leading-wrap]`/`[data-title-check]`/`[data-contact-avatar]`）；② `analyzeScan` 跳过 `ctx.katex` 条目并返回 `katexExempt` |
| `scripts/verify-v3-align-cdp.mjs` | ① 新增 `resetTableSort()`（title-x 复位 + B4 前置）；② 行手柄 hover 保持 hover 整行、写 `extra.hoverEvidence`、clamp 组合截图（`align-hover-<vp>-<obj>.png`）；③ reload 后单元格取 `[data-dataview-row][data-object-row=…]` |
| `scripts/verify-v3-typography-cdp.mjs` | 笔记内容页探针跳过拖拽手柄/勾选/行选择控件，点含标题文本主按钮；`katexExempt` 写入 metrics；头注释登记 katex 例外 |
| `scripts/verify-item142-cdp.mjs` | 对象总览卡断言：标题 `14px/500/20px → 14px/500/24px`、摘要 `14px/400/20px → 14px/400/24px`（断言名同步标注 `/24`）；其余 40 条不变 |

> `contract.mjs` 未改；断言总数 493 未变；新增产物仅 align hover 截图 20 张 + item142 复跑目录。

---

## 4. design.md 与 item142 脚本口径对齐（规范唯一事实源）

**裁定原则**：`design.md §21.1.1`（行高唯一映射：14→24，14/20 必须消失）与 `§21.3.1`（同角色唯一档位：卡/表标题 14/500/24；对象总览卡标题 14/500）为唯一事实源。item 159 实现已按 §21 落地（composer 14/24；总览卡 14/500/24 + `px-3 py-2` 实测最大卡高 **87 ≤ 88**；待办/任务完成态保留 `font-medium`），因此 **design.md 部分文案落后 → 更新 design.md；142 旧脚本期望随之同步**（不是反过来迁就旧文案）。

| 项 | 改前 | 改后 | 依据 |
| --- | --- | --- | --- |
| `design.md §26.3` 单卡行 | 内边距 **12** | 内边距 **12 / 8**（`px-3 py-2`，纵向密度补偿） | item159 C 线实测（14/24 较 14/20 每行 +4px，纵向 padding 12→8 抵消，卡高 87≤88） |
| `design.md §26.3` 落地实现行 | 行高 meta 12/17 + 标题 **14/20** + 摘要 **14/20** + `p-3` → ≈ **85** | meta 12/17 + 标题 **14/500/24** + 摘要 **14/400/24** + `px-3 py-2`（12/8）→ 实测最大 **87**（≤88） | §21.1.1（14/20 未登记必须消失）与旧 §26.3 自相矛盾；item159 实测 |
| `design.md §22.13` 对象总览卡行 | 内边距 12 | 内边距 **12 / 8**（`px-3 py-2`，纵向密度补偿，§26.3） | 同步 §26.3 |
| `design.md §21.3.1` 卡/表标题行备注 | 「对象总览卡标题 16/500 属待修缺陷（§26.3 同步）」 | 「已由 Item 159 收敛为 14/500（§26.3 同步）」 | item159 已修，旧备注过期 |
| `design.md §24`（§24.2 展示出口表）待办 / 任务 | 「完成态标题删除线 + 弱化（仅颜色/线，不改字号）」/「完成态标题弱化」 | 明示「字重保持表格主列 14/500 `font-medium`，仅颜色/线，不改字号/字重（Item 159）」 | §21.3.1 主列 14/500；todoSchema/taskSchema item159 实现 |
| `design.md §31.3` P2-5 行 | meta/title 14 500/摘要 14 1 行、padding 12 | meta 12/17 + title 14/500/24 + 摘要 14/400/24 1 行、padding `px-3 py-2` 12/8 | 同步 §26.3 |
| `design.md §26.2` 记录页 | 线框已写「composer…输入 **14/24** 最小高 88」、今日状态条 14/500 + 徽标 11/500 | **无需修改**（已与 item159 实现一致；复测桌面 full/bottom 均 14/24、手机 16/24） | 本轮实测 `composer` 3 条断言 ok |
| `scripts/verify-item142-cdp.mjs`（927-929） | `title.font === '14px/500/20px'`；`summary.font === '14px/400/20px'` | `14px/500/24px`；`14px/400/24px` | 规范唯一事实源；20px 为 item142（`e41fd69` 时期 `leading-5`）历史脚本口径，已被 §21.1.1/item159 取代 |

**item142 复跑结果**（`docs/design/ui-item161-shots/item142/metrics.json`）：**43 passed / 0 failed**（改前 40/3）；对象总览 `maxH=87 / minH=61 / count=14 / columns 3(1440)·2(1024)`，`title font=14px/500/24px lines=1`，浅/深色与 1024 一致；记录页/侧栏断言全部保持通过。

---

## 5. 历史脚本陈旧说明（不复跑、不修全部，避免误当回归）

> 依据：item159 §7 实测 + `docs/design/ui-item142-acceptance.md §4 #3`。以下脚本按各自基线冻结，其失败是**侧栏 IA / 抽屉 / Tabs 重构后的选择器陈旧**，与 item159/161 无关；**DataView/排版验收已由 `scripts/verify-v3-*` 5 脚本套件（`run-all.mjs`，493 断言）取代**。

| 旧脚本 | 失效原因（实测/契约） | 已由 verify-v3 套件取代 |
| --- | --- | --- |
| `verify-item135-cdp.mjs` / `verify-item136-cdp.mjs` / `verify-item137-cdp.mjs` | 启动即 `Error: nav missing: 任务`：首步 helper 取 `aside [role=tab][aria-label=对象类型]`，但侧栏 IA 自 item142 改为折叠 rail + `SidebarFlyout`（子项仅 pinned 展开态内联；design §27.2），分组子项不在初始 DOM；在任何 DataView 断言前中止 | `verify-v3-viewset-cdp.mjs`（默认视图集/迁移）、`verify-v3-fields-cdp.mjs`（字段出口/搜索/别名）、`verify-v3-align-cdp.mjs`（对齐+表格交互） |
| `verify-item140-cdp.mjs` | 抽屉类断言全 fail（`todo:found=false` … 9 对象）：对象详情抽屉选择器/结构改名（`DetailPanel` 家族 / `[data-detail-panel]` / `[data-object-detail-drawer]`），旧 `[role=dialog]` 类探测取不到 | `verify-v3-typography-cdp.mjs`（`drawer:todo:desktop` 表面扫描）、`verify-v3-align-cdp.mjs`（右键「打开详情」）、`verify-v3-group-cdp.mjs` |
| `verify-item141-cdp.mjs` | 43 passed / 1 failed：`object:null`（日历右栏与对象侧栏不再同源 / 旧选择器） | `verify-v3-typography-cdp.mjs`（`calendar:month/week/panel`）、`verify-v3-align-cdp.mjs` |
| `verify-item143-cdp.mjs` | 9 条 fail（`viewTabsScrollable` / `createPanelHeight80vh` / `fieldPanelClamped` 等）：item146/151 重构 `DataViewTabs` / `Toolbar` / 字段配置面板后旧几何/选择器失效 | `verify-v3-viewset-cdp.mjs`（tabs 新增/删除/重命名/迁移）、`verify-v3-align-cdp.mjs`（列菜单/字段配置）、`verify-v3-typography-cdp.mjs`（`overlays:field-config` / `overlays:tab-menu` 表面扫描） |
| `verify-item142-cdp.mjs` | **非陈旧**：仅 3 条总览卡行高旧期望（`20px`）随 item159 C 线失效 → 本轮已按 §21 校准并复跑 **43/0** | 继续作为记录页 P0-4 / 侧栏 P2-1 / 总览密度 P2-5 的专项实测；DataView/排版由 verify-v3 套件覆盖 |

> 若后续复跑旧脚本产生 `docs/design/ui-item14x-shots/` 覆盖，请用 `git checkout --` 还原，避免污染归档证据（item159 §7 同口径）。

---

## 6. 遗留（不阻塞验收）

1. **tags inline 编辑（P2）**：`DataViewCellEditor.EDITABLE_KINDS` 不含 tags，9 个 schema 的 `writableFields` 仅 `status`/`review` → 开放 tags 编辑需先扩写入口径（`writeField` + `writableFields`），超出脚本/文档写域，沿用 item159 登记。
2. **`ContactAvatar xs` 11/600 vs §21.1 fs-11 字重 500**：`src/components/shared/ContactAvatar.tsx`（装饰首字），非本轮写域；仅登记（若收口改 1 处 class `font-semibold`→`font-medium`，需同步 item155/徽标相关预览）。
3. **`data-field-affix` 双义**：item151 wrapper 值（`"true"|"title"|<fieldKey>`）vs item159 schema kind 值（`due-tone`/`title-closed`/…），值域不相交、无冲突，登记备查。
4. **移动卡片行选择本地态**：复用 `handleRowSelect`，选择开关/已选状态不跨刷新持久化（item157 原口径）。
5. **旧 `verify-item135/136/137/140/141/143`**：保留历史冻结，不修全部；替代关系见 §5。

---

## 7. 交付物与提交

| 路径 | 内容 |
| --- | --- |
| `docs/design/ui-item161-shots/run/summary.json` | run-all：total 493 / pass 493 / fail 0（strict，5 脚本 exit=0） |
| `docs/design/ui-item161-shots/run/{viewset,fields,group,align,typography}/` | 各脚本 `metrics.json` + 98 张截图；`align/metrics.json > extra.hoverEvidence`（20 项，8 项行中心越界实证） |
| `docs/design/ui-item161-shots/item142/` | item142 复跑 `metrics.json`（43/0）+ 12 张截图（含 `pc-*-objects.png`） |
| `scripts/acceptance/harness.mjs`、`styleScan.mjs`、`scripts/verify-v3-align-cdp.mjs`、`verify-v3-typography-cdp.mjs`、`verify-item142-cdp.mjs` | 口径校准 diff（§3） |
| `docs/design/design.md` | §21.3.1 / §22.13 / §24 展示出口 / §26.3 / §31.3 文案同步（§4） |
| `docs/design/ui-item147-baseline.md` | 新增 §6「Item 161 验收口径校准（脚本侧，非契约变更）」 |
| 本文件 | 13 条逐条裁定 + 新暴露 2 条复裁 + 口径对照 + 历史脚本说明 + 遗留 |

- 分支：`main` 本地提交（未 push）。
- 交付 commit：`bf57de2`（`bf57de29045abbefabc03d7209e970e017fdc171`，主提交：脚本校准 + design.md + 基线 §6 + 本报告 + `ui-item161-shots/`）；本 hash 行由随后 `docs(item161)` 小提交补充。
