# DataView 收尾补丁 · 剩余真实 fail 清零验收报告（item 159）

> 基线：`main` HEAD `795f4f5`（item 157 阶段 3 交互合并后）。
> 角色：item 159 实现 + 自验（工作区在本任务开始时已带前一 session 的 A/B/C 线部分改动，逐条核对后补完并一并提交）。
> 写域：`src/components/dataview/{dataViewModel,useDataViewPrefs,DataViewTable}.ts(x)`、`src/features/*/*Schema.ts` + `billSchema.test.ts` / `mediaSchema.test.ts`、
> `src/features/{ObjectPage,CaptureComposer}.tsx`、`src/components/{ObjectCard,ObjectOverviewCard}.tsx`、`src/utils/typography.ts`、
> `src/utils/{uiItem119,uiItem136,uiItem142,uiItem157}.test.ts`（校准）、新增 `src/utils/uiItem159.test.ts`。
> **未改**：冻结的 `scripts/verify-v3-*` / `scripts/acceptance/*`、`types.ts`、`viewConfig.ts`、`index.css`、其它视图组件；未 push；未触碰 3000 预览与 `~/.shiguang/data`。
> 产物：`docs/design/ui-item159-shots/run/`（run-all 5 脚本 metrics + 74 张截图 + summary.json）、`docs/design/ui-item159-shots/spot/`（独立证据探针 `evidence.json` + 3 张截图）。

---

## 1. 改动清单

### 1.1 A 线（迁移 / 偏好读写，3 条真实 fail → 0）

| 项 | 实现 |
| --- | --- |
| **首访迁移 UI 未同步**（viewset 2 条） | `useDataViewPrefs.ts`：`views` 改为**渲染期 useMemo 同步跑幂等 `ensureDefaultViews(schema, cachedViews, seed, { activeViewId: readSavedViewId(schema) })`**（此前收敛只在 ready 后 effect 跑 → 首访仍显示迁移前的 6 标签集）。持久化口径不变：`sameViews` 不等的写回仍由既有 effect 完成。`sameViews` 相等时零额外重渲染。 |
| **boot `last_view` 抢跑丢旧列种子**（fields 1 条） | `dataViewModel.ts`：`migrateViewsV2` 新增 `applyLegacySeedToPristineDefault` — 当 `shiguang_columns_*` / `shiguang_board_*` / `shiguang_todo_sort` 种子可读时，若某内置视图仍是**未改动的默认视图**（`isPristineDefaultView`：id/type/name/schemaUrn/sort/filter/groupBy/manualOrder/density/cardSize/dateField/pageSize/collapsed*/fields.order=[]/hidden==默认/widths 空），则用种子重建该视图（`buildDefaultViewFor`）；用户改过的视图一律不覆盖；幂等。 |

### 1.2 B 线（schema / 枚举口径，4 条 → 0）

| 项 | 实现 |
| --- | --- |
| 账单 status 派生 overdue 混入分组 | `billSchema.ts`：`status` 只展示/分组/筛选**存储态**（`unpaid/paid/cancelled`，`billStoredStatusOf`）；派生「已逾期」改为 `BILL_FILTER_ONLY_FIELDS.overdue`（kind `derived`，三态 `overdue/upcoming/none` → 已逾期/未逾期/无截止，`billOverdueStateOf`），只进筛选不进数据列（design §24.5.1 #5 / §24.8.1）；逾期/临近仍由 `due_at` affix tone 表达。 |
| 笔记 seed `published` 非 `NoteStatus` | `noteSchema.ts`：`NOTE_STATUS_ALIAS_OPTIONS` 把曾用别名 `published`（已发布）并入 `NOTE_STATUS_OPTIONS`（保留可读/可分组/可筛选，不再静默回退 draft）；`noteStatusOf()` 为状态展示唯一出口（规范枚举原样 / `published` 保留 / 其它非法值回退 `draft` = 原 `getNoteMeta` 口径）。 |
| `idea.reminder_at` / `media.reviewed_at` kind 缺口 | 两键均为 `kind: 'datetime'`，按 §24.5.1 #1「系统/次级字段 → filterOnlyFields」**移入 `IDEA_FILTER_ONLY_FIELDS` / `MEDIA_FILTER_ONLY_FIELDS`**（不进数据列 / 字段配置，与冻结 `contract.mjs` FIELD_CONTRACT 的数据列清单一致）→ align 8 条 kind 缺口消失，同时不违反「系统字段不得静默漏出口」。 |

### 1.3 C 线（排版，6 条 → 真实项 0，剩 1 条脚本口径）

| 项 | 实现 |
| --- | --- |
| AI composer 22.75 | `CaptureComposer.tsx`：输入 / @ 镜像 / 光标镜像 / 提示四层删 `leading-relaxed` → 走 `text-body` 自带 14/24（手机断点平台例外 16/24 仍由既有规则接管）。 |
| 对象总览卡 14/20 + 越档行高 | `ObjectOverviewCard.tsx`：标题 `text-body font-medium`（14/500/24）、摘要 `text-body`（14/400/24），删 `leading-5`；**密度补偿**：内边距 `p-3` → `px-3 py-2`（12/8）——§21.1.1 14/24 下「p-3 + 3 行 + 2px hairline」最小 93px，超 §26.3 单卡 ≤88；改后实测最大卡高 **87**（详见 §5 设计文档口径冲突）。 |
| 卡片标题 token 16 → 14/500 | `typography.ts`：`TYPE_SCALE.cardTitle` `text-title font-medium` → `text-body font-medium`（§21.3.1 同角色唯一档位；ObjectCard / *ListRow / TodoRow / ContactListRow 公共 token）；`ObjectCard.tsx` compactBoard 标题同去 `text-title`。 |
| 按钮档位 28 / 32·34 | 全量实测已符合 §21.3.1（`designTokens.DENSITY.button` primary 34→14/500、secondary 32→14/500；28 高档 12/17/500：建议 chips（`font-normal`→`font-medium`）、FilterSelect、RecurrenceSummary / SettingsView / IntentRulePanel / OcrPanel / AiDebugLogPanel / ExternalServicesPanel / SemanticIndexPanel / CustomSpecForm 行内按钮）。`typography --strict` 的「按钮档位」断言由 fail 转 **ok**。 |
| 表格主列标题 14/500（完成态 + 新建行） | `todoSchema` / `taskSchema` 完成态标题补 `font-medium`（只弱化颜色 + 删除线，不改字重）；`DataViewTable` 表尾「+ 新建行」按钮 `h-7 text-meta` → `h-8 text-body font-medium`（32 高 → 14/24/500，同时满足按钮档位与主列 14/500）。**剩余 contact hooks（「我」/「已归档」12/500、头像首字 11/600）为脚本口径**（详见 §4.3）。 |
| `--text-tag` 11/14 | item 157 已修（`@theme static` 输出 `--text-tag: 11px/14px`）；本轮实测 tag 11/14（桌面 + 手机不被断点覆盖）**均 ok**，无需再改。 |

### 1.4 契约锚点（`contract.mjs DOM_CONTRACT`）

| 锚点 | 落地 |
| --- | --- |
| `[data-title-check]` | `todoSchema.renderTitleLeading` 勾选包一层 `<span data-title-check="true">`（保留 ObjectCheckbox / role=checkbox / 写回语义）。 |
| `[data-title-badge="avatar"]` | `contactSchema.renderTitleLeading` 头像前导包一层 `<span data-title-badge="avatar">`（仍产出 `ContactAvatar`，blob/isSelf/size 不变）。 |
| `[data-field-affix="<kind>"]` | schema affix 全部补 kind 锚点（不改既有 `data-*` 钩子）：`due-tone`（todo / bill）、`recurrence`（todo）、`title-closed`（todo / task）、`money-strike`（bill）、`priority`（event）、`media-kind`（media）、`celebration`（contact）。既有 `data-title-badge="pin|self|archived"`、`data-due-tone`、`data-money-strike`、`data-celebration-days`、`data-priority-affix`、`data-media-kind-affix`、`data-recurrence-cell`、`data-title-closed` 全部原样保留。 |

> 注：`DataViewGallery/List/Board/Feed/Timeline` 自 item 151 起用 `data-field-affix="true"|"title"|<fieldKey>` 作 **wrapper** 锚点，与本轮 schema 侧 kind 值（`due-tone` / `celebration` …）**同名不同义但不冲突**（值域不相交）；已在报告登记，后续如需统一可改 wrapper 名（需同步 item151/152 单测）。

### 1.5 item 157 遗留顺手项

| 项 | 处置 |
| --- | --- |
| 移动卡片行复选框 | `DataViewTable` `<md` 卡片行新增 `[data-row-select]`（+ `data-row-select-mobile` 区分）checkbox，复用同一 `handleRowSelect`（Shift 范围 / Ctrl·Cmd 追加 / 可见行语义），跟随 `[data-selection-toggle]`；选中卡片底色 `surface-muted/60`。桌面脚本 `__qa('[data-row-select]')` 索引仍等价（移动/桌面同一 orderedRows 顺序，align 行选择 6 条实测仍全绿）。 |
| `+ 新建行` 后 App objects 切片合并 | `ObjectPage.tsx`：创建成功后 `window.dispatchEvent(new CustomEvent('sg:object-created', { detail: { object, op } }))` + 导出 `OBJECT_CREATED_EVENT` / `ObjectCreatedDetail`；`App.tsx` 订阅该事件 → `refreshObjectSlices(objectId, [op])`（沿用既有单对象 patch 路径，objects / searchDocs / ops / relations 切片即时合并，会话内详情/搜索/其它页立即可见；不整表重读）。 |
| tags inline 编辑 | **P2 遗留**：`DataViewCellEditor.EDITABLE_KINDS` 不含 tags，且 9 个 schema 的 `writableFields` 仅 `status`/`review`（`boardDragWritable` 判定为不可写）→ 开放 tags 编辑须先扩各对象写入口径（`writeField` + `writableFields`），超出本补丁写域，未做。 |

---

## 2. `node scripts/acceptance/run-all.mjs --strict` 前后对比

| 脚本 | item158 基线（HEAD 6194234） | HEAD 795f4f5（本补丁前） | **item159（本提交）** | 明细（pass/fail） |
| --- | --- | --- | --- | --- |
| viewset | 79/2 | 79/2 | **81/0** | defaults 55/0、manage 13/0、migration 13/0 |
| fields | 51/1 | 51/1 | **52/0** | fields 27/0、search 18/0、aliases 7/0 |
| group | 61/4 | 61/4 | **65/0** | group 56/0、collapse 5/0、mobile 2/0、unsupported 2/0 |
| align | 207/35 | 223/19 | **232/10** | 1440 108/2、1024 104/6、interaction 20/2 |
| typography | 45/8 | 45/8 | **50/3** | surfaces 37/1、typography 6/1、roles 4/1、composer 3/0 |
| **合计** | 443/50 | 459/34 | **480/13** | 493 断言；fail −37（相对 item158） |

命令与产物：`node scripts/acceptance/run-all.mjs --strict --out docs/design/ui-item159-shots/run` → `summary.json`（total 493 / pass 480 / fail 13）。

**逐条 fail 清零对照（item158 的 50 条）**

| item158 归因组 | 条数 | 状态 |
| --- | ---: | --- |
| A 线 首访迁移 UI 未同步（viewset #1/#2） | 2 | ✅ 修（§1.1） |
| A 线 boot `last_view` 抢跑丢列序（fields #3） | 1 | ✅ 修（§1.1） |
| B 线 账单 status 派生 overdue（group #4/#5） | 2 | ✅ 修（§1.2） |
| B 线 笔记 published 非枚举（group #6/#7） | 2 | ✅ 修（§1.2） |
| align kind 缺口（idea.reminder_at / media.reviewed_at ×2 视口） | 8 | ✅ 修（移 filterOnlyFields） |
| align 阶段 3 交互 19 条 | 19 | item157 已转绿 17；余 2 条 inline 编辑见 §4.2（脚本序列） |
| align 宽表行手柄 hover 探针 8/9 条 | 8 | ⚠ 冻结脚本口径（§4.1，实测证据） |
| typography AI composer / 总览卡 / 联系人生日 / sg-tag(×3) | 6 | ✅ 修（§1.3；sg-tag 157 已修） |
| typography 按钮档位 | 1 | ✅ 修（§1.3） |
| typography tableTitle（todo/task 完成态 + contact hooks） | 1 | ✅ 完成态已修；**余 contact hooks 3 类 = 脚本口径**（§4.3） |
| typography 笔记内容页探针 + katex（连带） | 2 | ⚠ 冻结脚本口径（§4.4，实测证据） |

---

## 3. 独立证据探针（`docs/design/ui-item159-shots/spot/evidence.json`）

临时探针（OS 临时目录，运行后删除；仅 `evidence.json` + 3 张截图入库）：独立端口 + 隔离 `SHIGUANG_DATA_DIR` + 独立 headless Chrome profile。

| 探针 | 实测 |
| --- | --- |
| **hover 坐标**（1024×640 待办全字段，tableW 2464） | 首行 `<tr>` rect `{x:97,w:2464,cx:1329}`，视口 `w=1024` → 行中心 x 在视口外；`Input.dispatchMouseEvent(mouseMoved, x=1329)` 后页面 **未收到任何 mousemove**（`moves=[]`、`opacity=0`）；同一行可见点 `(x=317)` hover → `moves=[[317,270]]`、**`opacity=1`**；focus 路径 `opacity=1`；`tr[data-drag-row]` 存在。 |
| **笔记内容页**（1440×900） | 笔记默认 list 视图首行第一个 `<button>` = `button.sg-drag-handle[aria-label="拖拽移动 行「验收排版样本笔记」"]`（`isDragHandle=true`）→ 脚本点它不打开详情（`sgMd=false katex=0`）；点主按钮（含标题文本的 button）→ `sgMd=true`、**`.katex` 3 个、computed fontSize 14px**。 |
| **inline 编辑**（待办，无排序初态） | 首行 = `acc_todo_open`（未开始）；双击 status → `<select value=open>`；改 `done` + Enter → `GET /api/repo/objects` 读回 **`acc_todo_open.payload.status = "done"`**；再次改 `cancelled` + Esc → 仍 `done`（撤销生效）。 |
| **title-x 三态循环** | `initial: aria-sort=none 首行=acc_todo_open` → `click1: ascending 首行仍 acc_todo_open` → **`click2（脚本「复位」）= descending 首行=acc_todo_done`**（排序持久化，reload 后仍 descending）→ `click3: none 首行回 acc_todo_open`。 |
| **reload 后单元格探针** | `[data-object-row="acc_todo_open"]` 命中 **2 个**：`DIV`（移动卡片，`hasStatusTd=false`）在前、`TR`（桌面行，`hasStatusTd=true`）在后 → `__q(...)` 永远返回前者 → `cell=null`。 |

---

## 4. 剩余 13 fail：逐条证据 + 建议文案（均为冻结脚本口径，实现未改脚本）

### 4.1 align 8 条 · 行手柄 hover 探针坐标越界（`align:1440x900` 笔记/日程；`align:1024x640` 待办/任务/笔记/日程/联系人/剪藏）

- **机制（§3 证据）**：`hoverSelector('[data-dataview-row]')` 取整行 `<tr>` 矩形中心 x；`enableAllFields` 全字段展开后 tableW 2152–2800px，中心 x = 97 + tableW/2（1173–1497）> 视口宽（1440 下 note 1445 / event 1497；1024 下 6 对象 1173–1497）→ **CDP 指针落点不在视口内，浏览器不派发任何 mousemove 事件**（实测 `moves=[]`），`:hover` 物理上无法触发；同一行任意**可见**点 hover 立即 `opacity=1`，focus 路径 20/20 全绿，`tr[data-drag-row]` + CSS `[data-drag-row]:hover .sg-drag-handle{opacity:1}`（§22.14 / §24.7）在位。
- **为什么不能实现侧修**：① 要让落点命中必须把整行宽降到 < 2×视口（违反表宽/横向渐隐契约 + 「不移动布局」）；② 或把行手柄改为**常显**（违反 design §22.14「出现规则：行/表头 hover 时 0→1，焦点进入始终可见」+ §24.7；且 item151 断言手势柄初始 0/禁用 0）；③ 事件侧无解（视口外无任何 DOM 事件可监听）。与基线一致（item151 §4.3 / item157 §3.2 / item158 §6.2 同判）。
- **建议（冻结脚本，需协调者/契约维护者执行）**：`scripts/verify-v3-align-cdp.mjs:312` `hoverSelector(firstRowSel)` → `hoverSelector('[data-dataview-row] td[data-cell-key]')`（或 `'[data-dataview-row] td[data-cell-key="title"]'`）；或 `scripts/acceptance/harness.mjs:220 hoverSelector` 将 `cx/cy` clamp 到视口内（`Math.min(cx, innerWidth-8)`）。改后这 8 条应转绿（同一断言 focus 路径已绿 / 可见点实测 1）。

### 4.2 align 2 条 · `align:interaction` inline 编辑提交持久化 + Esc 取消

- **机制（双重脚本状态依赖，§3 证据）**：
  1. title-x 段（`verify-v3-align-cdp.mjs:386-392`）：点 `[data-column-sort=priority]` 一次 → `ascending`；脚本注释「复位」**再点一次** → 三态循环（无→asc→desc→无）落到 `descending` 并持久化到 `data_views_v2`（reload 后仍 `descending`）→ B4 打开待办表首行是 `acc_todo_done`（low，已完成），脚本编辑首行 status→done 是 **no-op**，`acc_todo_open` 仍 `open` → `stored=open` 失败；Esc 段仍读 `acc_todo_open` 期望 `done` 随之失败。
  2. 即使排序复位正确，脚本 `afterReloadCell` 用 `__q('[data-object-row="acc_todo_open"]')` → 命中 **移动卡片 `DIV`**（`data-object-row` 自 item134 起在卡片行也在位，DOM 在桌面表之前）→ 无 `td` → `cell=null` → 断言 `Boolean(afterReloadCell)` 仍 false。
- **实现侧实测正常（§3 证据）**：清排序后首行即 `acc_todo_open`：双击 → `<select value=open>` → 改 done + Enter → 仓库 `acc_todo_open.payload.status="done"`；再改 cancelled + Esc → 仓库仍 `done`。
- **建议（冻结脚本）**：title-x 复位改为**点击两次**（desc→无），或直接 `localStorage/onViewChange` 清 `sort`；B4 选择器限定桌面行：`[data-dataview-row][data-object-row="acc_todo_open"] td[data-cell-key="status"]`（或 `tr[data-object-row="acc_todo_open"]`）。

### 4.3 typography 1 条 · `[roles] 表格主列标题 14/500` — 仅剩 contact hooks（3 个签名）

- 实测明细（`run/typography/metrics.json > violations.tableTitle`）：`object:contact:default` 三个签名
  1. 「我」徽标 `span[data-title-badge=self]` → `text-meta font-medium` = **12/500**（§21.3.1「视图·表格：徽标 12/500」）；
  2. 「已归档」徽标 `span[data-title-badge=archived]` → **12/500**（同上）；
  3. 头像首字 `ContactAvatar xs`（`sg-text-2xs`）→ **11/600**（§21.1 fs-11 档，装饰首字）。
- **归因**：`styleScan.SCAN_EXPR` 的 `tableTitle = Boolean(td && inDataviewTable && (td.dataset.cellKey === 'title' || td === row.firstElementChild) && !card)` 把标题 `td` 内**所有**非 card 文本（hooks 徽标 / 头像首字 / 完成态删除线附属节点）一并按「主列标题 14/500」判（item158 §6.2 已登记）。本轮 todo/task 完成态标题已补 `font-medium`（真实部分清零），「+ 新建行」按钮已提到 14/500（原 13 个 `新建` 签名消失）→ 只剩上述 3 个 hooks 签名。
- **为什么不能实现侧修**：改 14/500 会违反 §21.3.1 徽标 12/500 与 §21.1 11 档；把徽标/头像首字移出标题 `td` 会破坏 `renderTitleLeading/renderTitleBadges`（§24.5.1 #2 展示出口）与 item151/155 hooks 锚点。
- **建议（冻结脚本）**：`scripts/acceptance/styleScan.mjs` `SCAN_EXPR` 里把 `tableTitle` 排除 hooks 子树（`!el.closest('[data-title-badge],[data-title-leading-wrap],[data-title-check],[data-field-affix],[data-due-tone],[data-recurrence-cell],[data-celebration-days]')`）或单列白名单；或 `roleViolations` 对 `sourceGuess` 属 hooks 的签名豁免。

### 4.4 typography 2 条 · `[surfaces] note-content:desktop：笔记内容页可达` + `[typography] katex 绝对档 ∈ 六档`

- **机制（§3 证据）**：`verify-v3-typography-cdp.mjs:154-156` 点 `row.querySelector('button')` → 笔记默认 list 视图行首第一个 button 是 `button.sg-drag-handle[aria-label="拖拽移动 行「验收排版样本笔记」"]`（DragHandle 必须是原生 button，§22.14 / item133 断言）→ 未打开内容页 → `katex=[]` 连带 katex 断言 `found=false`。
- **实现侧实测正常**：点主按钮（含标题文本的 button）→ 内容页可达（`返回笔记`）、`.sg-md` 存在、`.katex` **3 个**、computed **14px**（六档内，旧 14.84px 已消失）。
- **建议（冻结脚本）**：`verify-v3-typography-cdp.mjs:154-156` 改选主按钮：`[...row.querySelectorAll('button')].find(b => !b.closest('[data-drag-handle]'))`（或 `row.querySelector('button:not(.sg-drag-handle)')`）。

---

## 5. 设计文档 / 脚本口径冲突（需协调者知悉，未改 owner 文档）

| 项 | 冲突 | 本轮处置 / 建议 |
| --- | --- | --- |
| `design.md §26.3` 落地实现行 | 仍写「行高：meta 12/17 + 标题 **14/20** + 摘要 **14/20** + `p-3` → 总高 ≈ 85」；与 §21.1.1（14/20 **未登记必须消失**、14/24 唯一）矛盾；且 14/24 + 3 行 + `p-3` + 1px hairline 最小 93 > 「单卡 ≤88」 | 实现按 §21.1.1 走 14/24，内边距 `px-3 py-2`（12/8）→ 实测最大卡高 **87**（≤88）；建议同步 §26.3 文案（标题/摘要 14/24、内边距 12/8、`p-3`→`px-3 py-2`）。 |
| `scripts/verify-item142-cdp.mjs:927-929`（非冻结 5 脚本） | 断言 `title.font === '14px/500/20px'` / `summary '14px/400/20px'` → 本补丁 C 线后为 24px，3 条断言由绿转红（同一脚本「单卡 ≤88」在补偿内边距后恢复全绿：40 passed / 3 failed） | 未改；建议把两处 `20px` 改 `24px`。 |
| `type: 'contact'` 头像首字 11/600 | `ContactAvatar xs` 11/600（§21.1 fs-11 字重 500） | 非本轮写域（`src/components/shared/ContactAvatar.tsx`），仅登记：如需收口改 500（1 处 class）。 |
| `data-field-affix` 双义 | item151 wrapper（`"true"|"title"|<fieldKey>`）vs 本轮 schema kind 值 | 值域不相交、无冲突；登记备查。 |

---

## 6. `pnpm check` / `pnpm build`

- `pnpm typecheck`：通过（`tsc --noEmit` 零错误）。
- `pnpm test`：**1901 tests / 1882 pass / 0 fail / 19 skipped**（skipped 为既有 AI 真实端点不可达）；新增 `src/utils/uiItem159.test.ts` **13/13**。
- 校准的既有断言（均为口径变更必有项，逐条登记）：`uiItem142`（总览卡 `leading-5`→`text-body`、`p-3`→`px-3 py-2`）、`uiItem157 157-G`（reminder_at/reviewed_at 改在 `filterOnlyFields` 且 kind=datetime）、`uiItem119 119-D`（`DESIGN_TYPE_SCALE.cardTitle` 14/500）、`uiItem136`（bill status 选项 3 值 + overdue 三态）、`billSchema.test`（逾期未付 status 显示「未支付」）、`mediaSchema.test`（`has_ocr` 按 key 取）；`uiItem135` / `uiItem89` / `uiR10ComposerSuggestions` 为前一 session 已同步。
- `pnpm build`：通过（`dist` + `server.js`）。

---

## 7. 旧关键脚本回归（`verify-item135/136/137/140/141/142/143`）

| 脚本 | 本轮实测 | 判读 |
| --- | --- | --- |
| item135 / 136 / 137 | 启动即 `Error: nav missing: 任务`（首步 `aside [role=tab][aria-label=对象类型]`） | **既存陈旧**（ui-item142-acceptance §6 #3 已记录：侧栏 IA 改飞层后旧脚本 helper 冻结未改），在任何 DataView 断言前中止，与本补丁无关（ProgressiveSidebar / App 导航零改动，实测当前 rail 仅 8 项：记录/日历/待确认/对象/检索/历史/回收站/设置）。 |
| item140 | 抽屉类断言全 fail（`todo:found=false` … 9 对象） | **既存陈旧**（抽屉选择器更名），与本补丁无关。 |
| item141 | **43 passed / 1 failed**：`object:null`（日历右栏 vs 对象侧栏同源，对象侧栏元素取不到） | 既存陈旧（选择器）；与本补丁无关。 |
| item142 | **40 passed / 3 failed**：仅 3 条 `14px/500/20px` 行高期望（§5） | 本补丁 C 线**预期校准**；原「单卡 ≤88」在补偿内边距后恢复全绿（见 §5）。 |
| item143 | 9 条 fail（viewTabsScrollable / createPanelHeight80vh / fieldPanelClamped …） | **既存陈旧**（item146/151 DataViewTabs/Toolbar/字段配置重构后选择器失效）；本补丁未改 Tabs/Toolbar/FieldConfig。 |

> 运行这些脚本会在 `docs/design/ui-item14x-shots/` 覆盖归档截图/metrics —— 已 `git checkout --` 还原，未入库。

---

## 8. 交付物索引

| 路径 | 内容 |
| --- | --- |
| `docs/design/ui-item159-shots/run/summary.json` | run-all 汇总：total 493 / pass 480 / fail 13，各脚本 exit + 分组明细 |
| `docs/design/ui-item159-shots/run/{viewset,fields,group,align,typography}/` | 各脚本 `metrics.json` + 74 张截图（viewset 17 / fields 12 / group 23 / align 4 / typography 18） |
| `docs/design/ui-item159-shots/spot/evidence.json` | 独立证据探针：hover 坐标、笔记内容页 katex 14px、inline 编辑持久化/Esc、title-x 三态循环、reload 行探针 |
| `docs/design/ui-item159-shots/spot/*.png` | `159-hover-visible-point.png`、`159-note-content-katex14.png`、`159-sort-cycle-first-row.png` |
| `src/utils/uiItem159.test.ts` | 新增 13 项单测（A/B/C/D/E 线：种子并入幂等、首访同步、bill/note 口径、filterOnly kind、composer/总览卡/新建行档位、契约锚点、移动卡选择、App 合并） |

## 9. 遗留 / 待协调者决策

1. **冻结脚本 4 组口径（13 fail）**：§4.1 hover 坐标（8）、§4.2 inline 编辑序列 + 移动卡片匹配（2）、§4.3 styleScan tableTitle 排除 hooks（1）、§4.4 笔记内容页探针选主按钮（2）——建议文案已逐条给出，改后 `run-all --strict` 应达 493/493。
2. **文档/非冻结脚本校准**：`design.md §26.3` 落地实现行高/内边距文案；`scripts/verify-item142-cdp.mjs` 行高期望 `20px→24px`。
3. **P2 遗留**：tags inline 编辑（需先扩 schema 写入口径 `writableFields/writeField`）；`ContactAvatar xs` 11/600 vs §21.1 11/500；`data-field-affix` wrapper 双义。
4. 移动卡片行选择已补齐（同 `handleRowSelect`），但选择开关/已选状态仍为组件本地态（不跨刷新持久化，item157 原口径）。
