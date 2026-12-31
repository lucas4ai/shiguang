# DataView 阶段 2 · 独立复验报告（item 158，只读验收方）

> 角色：**独立验收方**（只读验收）。本文件与 `docs/design/ui-item158-shots/` 为唯一新增产物；**未改** `src/`、既有测试、`scripts/verify-v3-*`、`scripts/acceptance/*`、`design.md`、任何冻结契约；未 push。
> 被测基线：`main` = 当前 HEAD `6194234`（阶段 0/1/2 已合入 + item156 补丁；工作区干净，`lucas4ai/v3-verify-s2` worktree，`git rev-parse HEAD == main == 6194234`）。
> 对照基线：`docs/design/ui-item147-baseline.md`（`main beaa1b4`，475 断言 / 182 pass / 293 fail）。
> 独立抽检脚本均为 OS 临时目录下的临时脚本（`%TEMP%/item158probe/*.mjs`，**未入库**），运行完已删除临时数据目录与脚本。

---

## 1. 执行命令与环境隔离

### 1.1 命令

```bash
# 构建（HEAD 6194234）
pnpm build

# 5 份冻结验收脚本（--strict = 无 --fail-baseline，有失败非零）
node scripts/acceptance/run-all.mjs --strict --out docs/design/ui-item158-shots/run

# 首轮因 C 盘写满中断（viewset/fields 完成；group/align/typography 启动即 exit 3221225794）；
# 清理磁盘（释放约 5GB）后补跑后 3 份并合并 summary：
node scripts/acceptance/run-all.mjs --strict --only group,align,typography --out docs/design/ui-item158-shots/run

# 可复现性复跑（fields，输出到 %TEMP%）：
node scripts/verify-v3-fields-cdp.mjs --out %TEMP%/item158probe/fields-again   # 结果同为 51/1
```

合并汇总：`docs/design/ui-item158-shots/run/summary.json`（首轮 `summary-part1.json` 保留）。5 份脚本均以 `--strict` 执行（`exit=1` 表示有 fail，符合预期）。

### 1.2 环境隔离说明

| 项 | 实测 |
| --- | --- |
| 被测服务 | 每脚本独立 `node server.js`：**随机端口 4100–4699** + `mkdtemp` 隔离 `SHIGUANG_DATA_DIR`（`…\Temp\shiguang-acc147-data-*`），`NODE_ENV=production` |
| 浏览器 | 独立 headless Chrome profile（`…\Temp\shiguang-acc147-cdp-<key>-*`）+ 随机 CDP 端口 9250–9699 |
| 未触碰 | `localhost:3000` 预览服务、`~/.shiguang/data`（种子仅写入隔离实例 `seed created=33`） |
| 临时残留清理 | 运行后已删除所有 `shiguang-acc147-data-*` / `shiguang-acc147-cdp-*` 目录并结束残留 headless Chrome；仓库内只保留 `docs/design/ui-item158-shots/` 与本报告 |
| 工作区 | `git status` 仅 `?? docs/design/ui-item158-shots/`（+ 本报告待提交）；`pnpm build` 产物 `dist/` `server.js` 为 ignored 构建物 |

---

## 2. 逐脚本 metrics 摘要（HEAD 6194234，--strict）

| 脚本 | total | pass | fail | exit | 分组明细（pass/fail） | 截图 |
| --- | ---: | ---: | ---: | ---: | --- | ---: |
| viewset | 81 | **79** | **2** | 1 | defaults 55/0、manage 13/0、migration 11/2 | 17 |
| fields | 52 | **51** | **1** | 1 | fields 27/0、search 18/0、aliases 6/1 | 12 |
| group | 65 | **61** | **4** | 1 | group 52/4、collapse 5/0、mobile 2/0、unsupported 2/0 | 23 |
| align | 242 | **207** | **35** | 1 | 1440x900 104/6、1024x640 100/10、interaction 3/19 | 4 |
| typography | 53 | **45** | **8** | 1 | surfaces 37/1、typography 3/4、roles 3/2、composer 2/1 | 18 |
| **合计** | **493** | **443** | **50** | 1 | | 74 |

> 说明：`group` 的 `total` 从基线 47 变为 65，原因是脚本「分组控件可用 / 字段可达」失败时会跳过后续「组内行数/计数」断言；本轮控件全部可用后动态多出 18 条断言（非脚本改口径）。其余 4 份脚本 total 不变。

### 2.1 与基线 `ui-item147-baseline`（475 / 182 pass / 293 fail）对比

| 脚本 | 基线 pass/total | 本轮 pass/total | 净增通过 | 剩余 fail | 备注 |
| --- | ---: | ---: | ---: | ---: | --- |
| viewset | 36/81 | 79/81 | +43 | 2 | 默认集/新增删除守卫全绿；仅旧数据迁移 2 条（笔记/视觉） |
| fields | 22/52 | 51/52 | +29 | 1 | 字段完整性 27/27、搜索 18/18 全绿；仅任务旧列键别名 1 条 |
| group | 22/47 | 61/65 | +39 | 4 | table/list/gallery 分组+折叠+移动卡片+feed/timeline 提示全绿；仅 2 对象口径 4 条 |
| align | 57/242 | 207/242 | +150 | 35 | 表格核心（对齐/gutter/sticky/列线/日期宽/表宽/标题稳定/compact）20 组全绿；19 条为阶段 3 交互 |
| typography | 45/53 | 45/53 | 0 | 8 | 与基线同分但组成变化：katex 14.84px 已消失（详见 §4.5） |
| **合计** | **182/475** | **443/493** | **+261** | **50** | 红灯基线 293 fail → 50 fail（−83%） |

**item 151 声称的 align 207/35 复现性**：**完全可复现**。本轮独立跑得 207/35，分组拆分与 item151 §2.2 一致（1440 104/6、1024 100/10、interaction 3/19）；剩余 35 条内容也与 item151 §4 归因一致（kind 缺口 8、hover 探针越界 8、阶段 3 交互 19）。

---

## 3. 仍 fail 的断言逐条归因（50 条，未改任何脚本/实现）

分类图例：**A 线** = 迁移/偏好读写；**B 线** = schema/显示/枚举口径；**C 线** = CSS/排版；**D/E/F/G 线** = 视图/工具栏/交互实现遗漏；**脚本口径** = 冻结脚本自身探针问题（需 owner/规范维护者确认）；**deferred** = 阶段 3 交互（item157 正在另一 worktree 进行）。

### 3.1 viewset（2 条，A 线：读取时迁移结果未同步到首次渲染）

| # | 断言（file:line = 脚本断言位点） | 实测 | 归因 | 证据（file:line） |
| --- | --- | --- | --- | --- |
| 1 | 笔记：旧 6 内置收敛为 list+gallery（`scripts/verify-v3-viewset-cdp.mjs:452-460`） | `ids=[table, board, gallery, list, feed, timeline]`、`active=gallery` | **A 线真实缺陷**：读取时收敛**已写入 meta**，但「todo 之后再打开的第一个对象页」首次渲染仍是迁移前标签集；再次进入/刷新即正确。纯函数 `migrateViewsV2` 本身收敛正确 | `src/components/dataview/useDataViewPrefs.ts:210-223`（订阅/ready）、`:245-256`（ready 后收敛 effect 调 `setSpecViews`→`emit`）、`:258`（`views` 渲染取值）；`src/components/dataview/dataViewModel.ts:1168-1207`（migrateViewsV2）。独立探针：首次进入 note 前 1.2s 内 tab 恒为 6，`meta data_views_v2[note]=[gallery,list]`；切换一次 tab（触发重渲染）或二次进入后 tab 变为 `[gallery,list]` |
| 2 | 视觉：旧 6 内置收敛为 gallery 且旧 grid→gallery（`scripts/verify-v3-viewset-cdp.mjs:470-473`） | `ids=[table, board, gallery, list, feed, timeline] active=gallery` | 同上（同一缺陷：note 之后打开 media，meta 已收敛 `[gallery]`，首次渲染仍 6 标签） | 同上；独立探针：reload 后 `[gallery]` |

> 未见其他 viewset 回归：默认视图集 10 对象 + 纯文本自定义全绿（待办/任务/灵感/账单/日程/联系人/剪藏/书单/纯文本=`[table]`；笔记=`[list,gallery]` active list；视觉=`[gallery]`）；`+ 新增视图`、重命名/删除/仅剩 1 禁用+「至少保留 1 个视图」、board 置灰、默认视图可删、reload 持久化全绿；旧 `shiguang_view_todo=list` 回退 table、待办旧 6 内置收敛 + 被改 board 保留可删、旧筛选/排序/列宽保留、迁移幂等全绿。

### 3.2 fields（1 条，A 线：boot `last_view` 自动打开抢跑，旧列种子丢失）

| # | 断言 | 实测 | 归因 | 证据（file:line） |
| --- | --- | --- | --- | --- |
| 3 | 任务：旧列键别名迁移后列顺序保留（`shiguang_columns_task`）（`scripts/verify-v3-fields-cdp.mjs:350-358`） | `headers=[title,status,permission_scope,artifacts,logs,content,updated_at,tags]`（schema 默认序），`storedOrder=[]`；期望 `[title,permission_scope,artifacts,logs,content,updated_at]` | **A 线真实缺陷**：脚本在 `metaPut(data_views_v2,{views:{}})` 后页面仍保留 `shiguang_last_view=task`，重载时 App 立即自动打开任务页；该页在旧 `shiguang_columns_*` 尚未写入的窗口内（脚本随后才写 localStorage）用空 seed 落库默认 `table`（`order:[]`，`hidden`=schema defaultHidden）；之后写入的旧列种子对已存在视图不再生效 → 用户升级时若旧偏好键在首屏后写入/或首屏先于种子读到，任务列顺序丢失。bill/idea 因不是首屏恢复对象而通过 | `src/App.tsx:400-414`（`getInitialView` 恢复 `shiguang_last_view`）、`:749-752`（写 last_view）；`src/components/dataview/useDataViewPrefs.ts:232-256`（seed/memo + 收敛 effect）、`:287-293`（空集合直接 `ensureDefaultViews`）；`src/components/dataview/dataViewModel.ts:832-873`（`readLegacyViewSeed`）、`:1010`（`defaultViewsFor(schema, seed)` 仅空集合生效）。复现：临时探针先访问 task 页（制造 last_view=task）即稳定复现；不访问任何对象再重载则通过。脚本自身连续复跑 2 次同为 51/1 |

> 其余 fields 全部通过：27/27 字段可达（config/table/filter 出口矩阵、defaultHidden 不隐藏 owner 点名字段、派生筛选 overdue 三态 / time_bucket today-upcoming-past / has_ocr / has_excerpt / has_tags / upcoming_celebration、自定义非 string array `numbers` 可读列）；搜索 18/18 全命中（含任务产物名/日志/权限、剪藏第 2/10 key_point、视觉 payload.text、账单「每月」、自定义数字/布尔/枚举/日期/数组元素、日程 notes、待办 notes、笔记 aliases、灵感 trigger_context、联系人组织）；旧筛选键 `permission→permission_scope` 保留且生效（badge=1、1 行）。

### 3.3 group（4 条，B 线 schema 显示/枚举口径 vs 冻结脚本期望）

| # | 断言 | 实测 | 归因 | 证据（file:line） |
| --- | --- | --- | --- | --- |
| 4 | 账单/table/status：出现分组头且分组齐全（`scripts/verify-v3-group-cdp.mjs:153-160`） | `groups=[unpaid, overdue, cancelled]`，期望 `[unpaid, paid, cancelled]` | **B 线口径冲突（需 owner 裁定）**：`billSchema.status.display = billStatusOf()` 把逾期未付派生为 `overdue` 状态（seed 中 `acc_bill_overdue` raw status=`unpaid`、`due_at` 过去）；分组按显示值 bucket → 出现 `overdue` 组、`paid` 组消失（`acc_bill_paid` 被正确归 paid 但脚本期望键集合不含 overdue）。实现非缺陷，属 schema 派生显示 vs 冻结 MATRIX 原始状态口径不一致 | `src/features/bill/billSchema.ts:5,30,58`（派生 `overdue` 选项与 display）；`scripts/acceptance/seed.mjs:426-432`（acc_bill_overdue status=unpaid/due=ymd(-3)）；`scripts/verify-v3-group-cdp.mjs:112`（expect {unpaid:2,paid:1,cancelled:1}） |
| 5 | 账单/table/status：组内行数（同上） | `unpaid: rows=1 expect=2`（1 行被派生到 overdue 组） | 同 #4 | 同上 |
| 6 | 笔记/list/status：出现分组头且分组齐全（`scripts/verify-v3-group-cdp.mjs:153-160` + `:122`） | `groups=[draft]`，期望 `[published, draft]` | **B 线/core 枚举口径冲突（需 owner 裁定）**：笔记规范状态枚举为 `draft/writing/done/archived`（`NoteStatus`）；冻结 seed 对两条笔记写 `status:'published'`（**不在枚举内**），`normalizeNoteStatus` 将非法值回退 `'draft'` → 3 行全部归 `draft`。属于 seed/脚本口径与 schema 枚举不一致，非 list 分组实现缺陷（list 分组/折叠本身实测通过，见 §5） | `packages/core/src/types.ts:328-330`（`NoteStatus = draft/writing/done/archived`）；`src/utils/noteViews.ts:90-93`（非法值回退 draft）；`src/features/note/noteSchema.ts:55-59`（status display=getNoteMeta.status）；`scripts/acceptance/seed.mjs:311,348`（`status:'published'`）；`scripts/verify-v3-group-cdp.mjs:122`（expect published:2/draft:1） |
| 7 | 笔记/list/status：组内行数（同上） | `draft: rows=3 expect=1` | 同 #6 | 同上 |

> 其余 group 全绿：矩阵共 19 个「对象×视图×字段」单元格（其中 18 格有精确行数断言）；除账单/table/status 与笔记/list/status 这 2 格外，其余 17 格（待办 table list gallery status/priority、账单 billing_cycle、视觉 gallery/table review·media_kind、联系人 category/status、自定义 genre、日程 time_bucket/status/priority、任务 status、灵感 status、剪藏 review）控件不被 writable:false 禁用、分组头/分组齐全、组内行数与组头计数一致；collapse 5/5（点击折叠 5→3 行、aria-expanded 翻转、reload 保持折叠、再展开恢复、原生 button 语义）；mobile 390×844 卡片分组 2/2；feed/timeline 禁用+可见说明 2/2。

### 3.4 align（35 条：8 契约 kind 缺口 + 8 行手柄 hover 探针越界 + 19 阶段 3 交互）

| # | 断言组 | 条数 | 实测 | 归因 | 证据（file:line） |
| --- | --- | ---: | --- | --- | --- |
| 8 | 灵感 `reminder_at` / 视觉 `reviewed_at` 逐列对齐矩阵 + th/td 起点（每对象 ×2 断言 ×2 视口） | 8 | 脚本按 kind=`text` 期望左对齐；实现按 `datetime` 右对齐 + tabular（`th/td text-align=right`、`data-column-align=right`、`justify=flow-end`；起点差 34 / 46px 为对齐方向差异而非错位） | **脚本口径/冻结契约缺口（需契约维护者确认）**：item149 新增 `idea.reminder_at`、`media.reviewed_at`（kind=datetime），冻结 `contract.mjs FIELD_CONTRACT` 未登记这两键，脚本 `kindsFor` 回退 `'text'` | `scripts/acceptance/contract.mjs:200-214`（idea.fields 无 reminder_at）、`:225-238`（media.fields 无 reviewed_at）；`src/features/idea/ideaSchema.ts:92`（reminder_at datetime）；`src/features/media/mediaSchema.ts:176`（reviewed_at）；`scripts/verify-v3-align-cdp.mjs:48-49`（kinds 回退 text） |
| 9 | 行手柄 hover/focus opacity=1（1440: 笔记/日程 2 条；1024: 待办/任务/笔记/日程/联系人/剪藏 6 条） | 8 | 全部 `hover=0 focus=1` | **脚本口径**：`enableAllFields` 全字段展开后表宽 1692–2764px，`hoverSelector('[data-dataview-row]')` 取整行矩形中心 x，中心落视口外 → CDP 鼠标未命中 `tr`；同一断言 focus 路径全部通过（`opacity=1`），实现 CSS `[data-drag-row]:hover .sg-drag-handle` 在位（见 §5 窄表实测与单测 151-C） | `scripts/verify-v3-align-cdp.mjs:214-230`（hoverSelector 取整行中心）、`:64-75`（enableAllFields 全展开）；`scripts/acceptance/harness.mjs:220-230`（hoverSelector）；`src/index.css`（`[data-drag-row]:hover .sg-drag-handle`）；实现见 `DataViewTable.tsx` `data-drag-row` 落 `tr` |
| 10 | `align:interaction`（选择列 6、表头菜单 3、右键菜单 3、inline 编辑 4、`+ 新建行` 3） | 19 | 全部缺失（`headerCell=false`、`columnMenu=false`、`contextMenu=false`、`hasEditorAttr=false`、`newRow=false`）；仅「只读账单字段双击不进入编辑」通过 | **deferred（阶段 3 交互，item157 正在另一 worktree 进行）**：HEAD 6194234 的 `DataViewTable.tsx` 尚无任何阶段 3 钩子（grep `data-selection-col|data-select-all|data-row-select|data-column-menu|data-context-menu|data-cell-editor|data-dataview-new-row` 计数 = 0）。非阶段 2 写域遗漏，按协调者要求标注 deferred | `src/components/dataview/DataViewTable.tsx`（0 处阶段 3 钩子）；`scripts/acceptance/contract.mjs:449-459`（DOM_CONTRACT 目标钩子）；`docs/design/ui-item151-acceptance.md §4.1`（19 条同口径） |

> 其余 align 全绿：20 组「对象×双视口」的对齐矩阵（除上述 2 列）、th/td 起点（除上述 2 列）、行高 36/表头 34、compact 32/32、占位符字号/行高 == 同列实值（20/20）、日期列不截断（20/20）、表宽==容器或渐隐提示（20/20）、列线 1px+alpha≥0.65（20/20）、`<tr data-drag-row>`（20/20）、sticky（20/20）、标题 x 稳定性（默认=排序=分组，差 0px，起点 179≥24）、分组折叠最小复查。

### 3.5 typography（8 条：6 真实 C 线 + 2 脚本口径）

| # | 断言 | 实测 | 归因 | 证据（file:line） |
| --- | --- | --- | --- | --- |
| 11 | `note-content:desktop：笔记内容页可达`（`scripts/verify-v3-typography-cdp.mjs:149-163`） | `clicked=true katex=[]` | **脚本口径**：笔记默认为 `list` 视图，行 DOM 中 `button[0]` 是行拖拽手柄 `button.sg-drag-handle[aria-label="拖拽移动 行「验收排版样本笔记」"]`，脚本 `row.querySelector('button')` 点到手柄而非打开按钮 → 未打开详情。独立探针点击主按钮（含标题文本的 button）后内容页可达、`.sg-md` 存在、`.katex` 3 个、computed 字号 **14px**（六档内） | `scripts/verify-v3-typography-cdp.mjs:154-156`；`src/components/dataview/DataViewList.tsx:235-247`（DragHandle 在行首，早于主 button `:281-291`）；独立证据 `docs/design/ui-item158-shots/spot/spot-note-detail-page.png`、`spot/follow-metrics.json` |
| 12 | `katex 绝对档 ∈ 六档` | `found=false` | 同上连带（探针未打开内容页）；实际渲染 katex 为 14px（绝对档），基线报告的 14.84px（em 相对）**已消失** | 同上；`scripts/verify-v3-typography-cdp.mjs:345-346` |
| 13 | 行高 ⊆ 规范登记表（`scripts/acceptance/styleScan.mjs:analyzeScan` 行高检查） | 4 组真实越档：`home 14/22.75`（CaptureComposer）、`overview 14/20`（总览卡标题/摘要）、`contact 近期生日 / 纪念日 12/20`、`drawer/sheet .sg-tag 14/14` | **C 线真实**：`leading-relaxed`（22.75）、`leading-5`（20）、联系人生日横幅父级 `leading-5`、全局 `.sg-tag` 因 `--text-tag` 未进构建回退 14px | `src/features/CaptureComposer.tsx:1265,1275,1291,1403`（`leading-relaxed`）；`src/components/ObjectOverviewCard.tsx:151,159`（`leading-5`）；`src/features/contact/ContactView.tsx:232`（HeaderStrip 内文案，父级 `leading-5` 见同文件 banner 容器）；`src/index.css:890-906`（`.sg-tag` `font-size: var(--text-tag)`）；构建产物 `dist/assets/index-DJ7vskJv.css` **只有 `--text-tag--line-height:14px`、无 `--text-tag:11px`**（Task 151 §4.3 已记录，item150 未修） |
| 14 | tag 11/14（桌面） | `drawer:todo:desktop` `.sg-tag` **14/14**（期望 11/14） | **C 线真实**（同 #13 根因）：全局 `.sg-tag` `font-size: var(--text-tag)` 因变量缺失回退 inherit 14px；DataView 作用域内由 `index.css:4957-4960` 绑 `--sg-text-tag/--sg-leading-tag` 兜底（未在本轮单独量测 DataView 内 tag，仅作实现依据） | `src/index.css:89-90`（`@theme --text-tag:11px` 被裁剪）、`:904`、`:4956-4960`；`docs/design/ui-item151-acceptance.md §4.3` |
| 15 | tag 11/14（手机不被断点覆盖） | `sheet:todo:mobile` `.sg-tag` **14/14** | **C 线真实**（同 #13/#14，移动同样回退 14px；本轮未见 15.2 断点覆盖行高，而是 fs 回退 14/14） | 同上 |
| 16 | 表格主列标题 14/500（`scripts/acceptance/styleScan.mjs:96,332-336`） | 9 组：todo/task 完成态标题删除线 span `14/400`；联系人标题单元格内 hooks：`「我」12/500`、`已归档 12/500`、头像首字 `11/600` | **混合：① 真实（C 线/待裁定）**：完成态标题（待办/任务已关闭）整段改用 `text-ink-muted line-through` 且丢 `font-medium` → computed 14/500 变 14/400（schema 的 `renderFieldAffix` 替换了主标题节点）；② **脚本口径**：`styleScan` 的 `tableTitle` 上下文把标题 `td` 内所有非 card 文本（hooks 徽标/头像首字）一并按「主列标题 14/500」判 | `src/features/todo/todoSchema.ts:246-258`（closed span 类名 `text-ink-muted line-through` 无 weight）；`src/features/task/taskSchema.ts:165-173`；hooks 徽标类 `src/features/contact/contactSchema.ts:225-238`、头像 `ContactAvatar` 11/600；`scripts/acceptance/styleScan.mjs:95-101,332-336` |
| 17 | 按钮档位 28→12/17/500、32/34→14/24/500（`styleScan.mjs:342-352`） | 60 组：`CaptureComposer` 建议 chips 28 高 **12/17/400**；`DataViewToolbar` 下拉/控件 32 高 **14/24/400**；34 高 **12/17/600**（图标/分段控件等） | **C 线真实**：字重/字阶与硬规则不符（与基线同量级，未随阶段 2 收敛） | `src/features/CaptureComposer.tsx`（建议 chip 类 `font-normal`/无 500，见 metrics `violations.buttonBad`）；`src/components/dataview/DataViewToolbar.tsx:47-50,256`（`text-label font-medium`→实测 14/24/400 处为 select/排序按钮类） |
| 18 | AI 输入框桌面 14/24 | `home 14/22.75`、`todo 14/22.75`（placeholder 14） | **C 线真实**：`leading-relaxed` 未换 `leading-6`（`--sg-leading-body` 24） | `src/features/CaptureComposer.tsx:1403`（textarea `leading-relaxed`），镜像层 `:1265-1291` 同 |

> 其余 typography 全绿：38 stop 可达 37/38（仅 #11 探针）、字号/字重/字距集合、卡片/列表/看板标题 14/500、总览卡不出现 16、占位符字号（待办/账单/日程）、AI 输入框手机 16/24（home 340px / todo 348px 均 16/24，本轮已通过，基线为 16/26）、AI 输入框 placeholder 字号 == 实值。

---

## 4. item155 hooks 实渲染核查（独立探针，非 item155 自证）

探针：`%TEMP%/item158probe/probe-hooks.mjs`（复用 `harness.mjs` + `seed.mjs`，独立端口/数据目录），度量与截图归档 `docs/design/ui-item158-shots/hooks/`（11 张 + `metrics.json`；`total=13 pass=12 fail=1`）。**结论：item155 报告列出的展示 hooks 在 HEAD 6194234 已真实渲染（item151 D 线消费生效）**，item155 §4 #1 的三个「待 D」FAIL 已转绿。

| hook | 断言锚点（实现实际产出） | 实测计数（含桌面表格 + 移动卡片 DOM） | 结果 |
| --- | --- | --- | --- |
| 待办标题勾选 | `[data-title-leading="todo"] [role="checkbox"]`（ObjectCheckbox） | 10（5 行 × 桌/移）；点击后 `aria-checked false→true`，状态写回后标题出现删除线（`[data-title-closed]` 6） | ✅ 渲染 + 交互生效 |
| 待办子任务展开钮 | `[data-title-leading="todo"] button[aria-expanded]` | 4；点击后 `aria-expanded false→true`，`[data-todo-subtask-panel]` 出现（headerStrip 过渡面板） | ✅ 渲染 + 展开生效 |
| 待办完成态删除线 / 逾期 tone / 循环 cell | `[data-title-closed="true"]` / `[data-due-tone]` / `[data-recurrence-cell]` | 4 / 2 / 1（初始）；勾选后 closed=6 | ✅ |
| 笔记 Pin 徽标 | `[data-title-badge="pin"]` | list 默认视图 2（1 行 × 桌/移）；gallery 视图 1（+ 3 张卡片） | ✅ |
| 联系人头像 /「我」/「已归档」/生日 affix | `.sg-dataview-title-leading`、`[data-title-badge="self\|archived"]`、`[data-celebration-days]` | avatarLeading 6、self 2、archived 2、celebration 2（缺省文字头像，`<img>` 0 因 seed 未挂真实 blob） | ✅ |
| 账单已付金额删除线 / 到期 tone | `[data-money-strike="true"]` / `[data-due-tone]` | 2 / 3 | ✅ |
| 灵感 Pin 徽标 | `[data-title-badge="pin"]` | 2 | ✅ |
| 任务完成态标题删除线 | `[data-title-closed="true"]` | 2 | ✅ |
| 日程 priority affix | `[data-priority-affix]` | 4 | ✅ |
| 媒体 gallery 默认封面/类型角标 | `[data-media-kind-affix]`（媒体单元格）/图 | 3 | ✅ |
| **冻结 DOM 契约钩子** | `[data-title-check]`（`contract.mjs:459`）、`[data-field-affix="<kind>"]` | `[data-title-check]` **0**（实现产出 `data-title-leading="todo"`/`role=checkbox`）；`[data-field-affix="celebration"]` 等 kind 值 **0**（gallery/list 的 `data-field-affix="title"` 是另一含义的 wrapper 锚点，非 kind） | ❌ **契约钩子缺口**（item155 §4 #2 未落：B/D 线未按 `DOM_CONTRACT` 命名补包装）。当前无冻结脚本断言此二键，但阶段 4 若接入将直接红 |

截图：`hooks/hooks-todo-after-check.png`、`hooks/hooks-todo-subtask-expanded.png`、`hooks/hooks-note-gallery.png`、`hooks/hooks-contact-default.png`、`hooks/hooks-bill-default.png`、`hooks/hooks-idea-default.png`、`hooks/hooks-task-default.png`、`hooks/hooks-media-default.png`、`hooks/hooks-event-default.png`。

---

## 5. 额外独立抽检结果（临时探针，不入库；产物 `docs/design/ui-item158-shots/spot/`）

探针：`%TEMP%/item158probe/probe-spot.mjs` + `probe-follow.mjs`（独立端口/数据目录，1440×900）；`spot/metrics.json`（total=27 pass=22 fail=5，5 个 fail 均为已知排版/探针项）+ `spot/follow-metrics.json`（2 项）。

| 抽检项 | 结果 | 关键度量 / 证据 |
| --- | --- | --- |
| 10 对象 + 纯文本自定义默认视图标签集/默认激活 | **11/11 通过** | 待办/任务/灵感/账单/日程/联系人/剪藏/书单/纯文本=`[table]`（灵感 extras=`graph`）；笔记=`[list,gallery]` active `list`；视觉=`[gallery]` active `gallery`（`spot/metrics.json > tabInfo`） |
| `+ 新增视图` 6 类型可选 | **通过** | 6 个 `[data-create-view-type]` 全可用：table/board/gallery/list/feed/timeline（`spot-todo-create-panel.png`） |
| 纯文本清单 `board` 置灰 + 原因 | **通过** | `disabled=true`，可见文案「看板（该对象没有可作看板分组的字段）」+ `title="该对象没有可作看板分组的字段"`（`spot-plaincustom-board-disabled.png`） |
| 分组折叠 + reload 持久化（table/list/gallery） | **3/3 通过** | 待办 table/status：`open:true→false`，可见行 10→6，reload 后仍 `open:false`/6；笔记 list/category：`设计:true→false`，行 3→1，reload 保持；视觉 gallery/review：`unreviewed:true→false`，行 3→1，reload 保持（`spot-*-grouped.png` / `spot-*-collapsed.png`） |
| 表格逐列对齐（默认字段待办） | **通过** | title/status/priority `left`、due_at/subtasks `right`（th/td `data-column-align` + `text-align` 一致）；`th` 文本起点 vs `td` 内容起点全部 ≤1px |
| gutter / 行手柄 / `tr[data-drag-row]` / focus | **通过** | 标题列内容起点 179（gutter 固定 ≥24）；`tr[data-drag-row]=true`；手柄 focus `opacity=1`（hover 见 §3.4 #9 探针越界说明） |
| sticky | **通过** | `th` `position: sticky`（表头可滚时贴 body top） |
| 日期列不截断 | **通过** | `due_at` / `updated_at` `scrollWidth ≤ clientWidth`（`trunc=false`） |
| 字体冒烟：AI composer 桌面 | **FAIL（真实，同 #18）** | 14/22.75/400，placeholder 14px |
| 字体冒烟：总览卡标题 | 字号/字重 **通过**（14/500），行高 **20px 未登记**（同 #13） | `spot-overview-card-titled.png`、`follow-metrics.json` |
| 字体冒烟：按钮档位（待办页 60 个 button） | **FAIL（真实，同 #17）** | 28 高 17 个中 mismatch：chips 12/17/**400**、空按钮 14/24/**400**；32 高 12 个：下拉 14/24/**400**、34 高 12/17/**600** |
| 字体冒烟：详情抽屉 `.sg-tag` | **FAIL（真实，同 #14）** | 14/14/500（应 11/14） |
| 字体冒烟：笔记详情页 + katex | **通过**（推翻脚本 #11/#12 的假红） | 点主按钮后进入内容页（`返回笔记` 页），`.katex` 3 个 computed **14px**（六档内），`.sg-md` 存在，含代码块/表格（`spot-note-detail-page.png`） |

---

## 6. 阶段 2 是否可进入阶段 4 终验 · 判断

**结论：阶段 2 成果显著但按 `ui-item147-baseline.md §4` 的「全绿」通过标准尚未达标，判定为「条件通过（需先修 P0 后可进入阶段 4 终验）」。** 数字：443/493（89.9%），相对基线 182/475 净增 261 通过；但 `run-all --strict` 仍 `exit=1`、50 fail。

### 6.1 必须先修（进入阶段 4 终验前的阻塞项，按优先级）

| 优先级 | 项 | 对应 fail | 责任线 | 说明 |
| --- | --- | --- | --- | --- |
| **P0-1** | 读取时收敛结果未同步到首次进入对象页的 UI（meta 已收敛、首访仍显示旧 6 标签，二次进入/刷新正确） | viewset 2 | A 线（`useDataViewPrefs` 订阅/收敛 ↔ 首访渲染同步） | 真实迁移体验缺陷；修后需重跑 viewset（79→81） |
| **P0-2** | 旧列偏好种子被 boot `shiguang_last_view` 自动打开抢先落库而丢失（任务列顺序） | fields 1 | A 线（`App.active` restore 与 `readLegacyViewSeed` 时序 / 空集合落库前补 seed） | 真实升级丢列序缺陷；修后 fields 51→52 |
| **P0-3** | 全局 `.sg-tag` 14/14：`--text-tag` 未进构建（`@theme` 被裁剪，仅 `--text-tag--line-height` 输出） | typography 2 + 行高组 1 | C 线（index.css `@theme static` 或 `.sg-tag` 改 `--sg-text-tag`/`--sg-leading-tag`） | 一行级修复；DataView 内已有作用域兜底 |
| **P0-4** | 排版真实越档：AI composer 桌面 14/22.75（`leading-relaxed`→24）、总览卡 `leading-5` 14/20、联系人生日横幅 12/20、按钮 28/32/34 档位（字重/字阶） | typography 行高组 + 按钮组 + 行 18 | C 线（`CaptureComposer` / `ObjectOverviewCard` / `ContactView` / 按钮 token 收口） | 均为阶段 2 F/150 遗留；按钮组量较大（60 组）需专项 |
| **P0-5** | 两个口径裁定（建议 owner 在阶段 4 前定案，避免脚本红）：① 账单 status 分组是否采用派生 `overdue`（现 schema）还是 raw status（冻结 MATRIX）；② 笔记 seed 写 `'published'`（非 `NoteStatus` 枚举）应改 seed 为 `done`/`draft` 还是扩展枚举 | group 4 | B 线 + 规范维护者 | 属冻结契约/seed 与 schema 口径冲突，**实现侧无 list 分组缺陷**；改动脚本/seed/枚举需按 baseline §4.4 由 owner 确认并同步 `contract.mjs` |
| **P0-6** | 冻结 `DOM_CONTRACT` 钩子未产出：`[data-title-check]`、`[data-field-affix="<kind>"]` | （当前无脚本断言，0 fail） | B/D 线 | item155 §4 #2 未落；阶段 4 终验脚本若接入将直接红，建议在阶段 3 合并前定案包装层 |

### 6.2 非阻塞但需同步冻结脚本口径（由 owner / 规范维护者确认）

| 项 | 对应 fail | 建议 |
| --- | --- | --- |
| `FIELD_CONTRACT` 补 `idea.reminder_at`、`media.reviewed_at`（kind=datetime） | align 8 | 契约维护者补两键即可转绿（实现按 design §4.3 datetime 右对齐正确） |
| 行手柄 hover 探针：`hoverSelector` 改为滚动到可见区/取单元格内坐标，或按 focus 路径判等价 | align 8 | 纯测量方式问题（focus 全绿） |
| typography 笔记内容页探针：`row.querySelector('button')` 改选主按钮（跳过 `.sg-drag-handle`） | typography 2（#11/#12） | 实测内容页可达、katex 14px |
| `styleScan` `tableTitle` 上下文排除标题 `td` 内 hooks 徽标/头像/删除线附属节点（或单列白名单） | typography 1 部分（#16） | 同时确认「完成态标题 14/400 删除线」是否保留（真实部分需实现或口径裁定） |

### 6.3 阶段 3 交互（deferred，不阻塞阶段 2 收尾，但终验前必须交付）

- `align:interaction` 19 条：行选择列（全选 indeterminate/行勾选/已选计数/清除/Ctrl-Cmd/Shift）、表头 hover 菜单（排序/隐藏/按此列分组/字段/自适应）、单元格右键菜单（open/copy/hide/group/sort + Esc 还焦点）、inline 编辑（双击/Enter/Esc/持久化/只读不进编辑）、`+ 新建行`（弹窗 + 分组预填）。HEAD 上 `DataViewTable.tsx` 0 处相关钩子；item157 正在另一 worktree 修改 `DataViewTable/DataView`，合入后需重跑 align（目标 242/242）。

### 6.4 通过项（阶段 2 已实质完成的验收面）

- 阶段 1 纯函数 / 10 schema / 字段出口矩阵 / 搜索扩展 / 旧键别名（除 P0-2）：`fields` 27/27 + 18/18 全绿；`viewset` defaults 55/55 + manage 13/13 全绿。
- 阶段 2E/F 分组（`group` 矩阵 17/19 格全过 + collapse 5/5 + mobile 2/2 + unsupported 2/2）、阶段 2D 表格核心（`align` 非交互 220 断言中 204 pass / 16 fail，16 条全部为契约 kind 缺口 8 + hover 探针 8，非实现缺陷；interaction 22 中 3/19）、阶段 2G hooks 实渲染（§4 全部生效）。

---

## 7. 关键截图与度量索引（`docs/design/ui-item158-shots/`）

| 路径 | 内容 |
| --- | --- |
| `run/summary.json`（+ `summary-part1.json`） | 5 脚本合并汇总：total 493 / pass 443 / fail 50；各脚本 exit 与分组明细 |
| `run/viewset/metrics.json` + 17 张 | 默认视图集合（10 对象+纯文本）、`+ 新增视图`、board 置灰、删除守卫、旧迁移前后（`viewset-note-legacy-migrated.png`、`viewset-todo-legacy-migrated.png`、`viewset-plaincustom-board-disabled.png`、`viewset-todo-create-panel.png`） |
| `run/fields/metrics.json` + 12 张 | 每对象全字段表格（`fields-*-all-visible.png`）、任务搜索产物名、旧筛选别名生效（`fields-alias-filter.png`） |
| `run/group/metrics.json` + 23 张 | 对象×视图×字段分组（含 `group-todo-list-status.png`、`group-note-list-category.png`、`group-media-gallery-review.png`）、折叠/展开、移动卡片、feed/timeline 禁用说明 |
| `run/align/metrics.json` + 4 张 | `align-1440x900-last.png`、`align-1024x640-last.png`、`align-title-x-stable.png`、`align-inline-edit.png`（阶段 3 未实现态） |
| `run/typography/metrics.json` + 18 张 | `typo-home-desktop.png`、`typo-overview-desktop.png`、`typo-drawer-todo.png`、`typo-note-content-desktop.png`（探针未打开详情）、`typo-todo-table-desktop.png`、`typo-todo-gallery-desktop.png`、日历月/周/右栏、设置桌面/移动、移动卡片/Sheet/AI Sheet |
| `hooks/metrics.json` + 11 张 | item155 hooks 实渲染：`hooks-todo-default.png`、`hooks-todo-after-check.png`、`hooks-todo-subtask-expanded.png`、`hooks-note-default.png`、`hooks-note-gallery.png`、`hooks-contact-default.png`、`hooks-bill-default.png`、`hooks-idea-default.png`、`hooks-task-default.png`、`hooks-media-default.png`、`hooks-event-default.png` |
| `spot/metrics.json` + 16 张 + `follow-metrics.json` | 独立抽检：`spot-todo-default-table.png`、`spot-todo-create-panel.png`、`spot-plaincustom-board-disabled.png`、`spot-*-grouped/collapsed.png`（table/list/gallery）、`spot-todo-table-spot.png`、`spot-todo-drawer-tag.png`、`spot-note-detail-page.png`（笔记详情 + katex 14px）、`spot-overview-card-titled.png` |

---

## 8. 产物与写域声明

- 新增：本文件 `docs/design/ui-item158-stage2-verify.md` + `docs/design/ui-item158-shots/`（`run/` 74 张 + `hooks/` 11 张 + `spot/` 16 张 + 各 `metrics.json` / `summary.json`；总计约 8.3MB）。
- 未改：`src/`、`server/`、`packages/`、`scripts/verify-v3-*`、`scripts/acceptance/*`、既有测试、`design.md`、`docs/design/architecture-v3.md`、`ui-item147-baseline*`。
- 临时脚本（`probe-hooks.mjs` / `probe-spot.mjs` / `probe-follow.mjs` / `probe-note*.mjs` / `probe-alias*.mjs`）仅存于 OS 临时目录，未入库，运行后已清理；所有 `shiguang-acc147-data-*` / `shiguang-acc147-cdp-*` 临时目录与残留 headless Chrome 已清理。
- 未提交源码；仅在本地新分支/worktree `lucas4ai/v3-verify-s2` 提交本报告 + 截图（不 push）。
