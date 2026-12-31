# DataView 质量审计 v2（owner 5 类反馈定位 · item 144）

> **只读审计报告**。审计基线：`main e41fd69`（v3.0 阶段 1–5 已合并；阶段 6A/6B 并行改其它文件）。
> 本报告**不改源码 / 测试 / 规范 / 配置**；除本文件与截图目录 `docs/design/dataview-audit-v2-shots/` 外，跟踪文件 0 改动。
>
> 审计方法：静态读码（现实现 + `git show 1fa6bba:...` 对照 v3 之前实现）+ 独立端口 + 隔离 `SHIGUANG_DATA_DIR` 的 node/CDP 实测
> （1440×900 桌面 / 390×844 移动；headless Chrome；不碰 3000 预览与 `~/.shiguang/data`）。
> 实测数据：`docs/design/dataview-audit-v2-shots/metrics.json`、`metrics-extra.json`；截图 29 张（同目录）。
> 临时探针脚本写在仓库外 OS 临时目录（`%TEMP%/sg-dataview-audit.mjs`、`%TEMP%/sg-dataview-audit2.mjs`，未入库）；
> 为跑隔离实例执行过 `pnpm build`（产出 gitignored `dist/` 与 `server.js`，不产生跟踪文件改动）。

---

## 结论摘要：最关键的 10 条发现

| # | 发现 | 严重度 | 一句话证据 |
| --- | --- | --- | --- |
| 1 | **每对象默认强制 6 个内置视图 + 不可删除**；笔记默认也不是 `list+gallery`，而是 `table` + 6 标签 | **P0** | `dataViewModel.ts:738-800`、`857-870`；`useDataViewPrefs.ts:221`；10 对象实测 tabs = `table,board,gallery,list,feed,timeline`（灵感另加 `graph`）；截图 01/02/03；测试 `uiItem135.test.ts:376-378`、`uiItem139.test.ts:112-117` 把 6 内置锁死 |
| 2 | **字段被默认隐藏 / 语义降级 / 搜索收窄 / 旧列偏好键失配**：待办标签默认隐藏；联系人头像/「我」徽标/生日提示、笔记封面/置顶、待办行内勾选/子任务展开、灵感置顶、账单逾期/已付强调、视觉月份分组全部丢失；任务搜索产物名/日志 0 命中；筛选字段比 spec 字段少 6–12 个/对象；旧键 `permission/due/summary/trigger/cycle/site/captured/kind/reviewed/中文列键` 被 sanitize 静默丢弃 | **P0** | 实测 `fieldCfg/taskSearch/viewsByObject`；`dataViewModel.ts:293-303, 738-803, 805-833`；旧实现 `git 1fa6bba:src/features/*View.tsx`（见 §2 矩阵） |
| 3 | **分组全链路失效**：只读对象（账单/日程/联系人/自定义）分组下拉直接 `disabled`（`writable:false` 被误当「不可分组」）；`filterOnlyFields`（日程 `time_bucket`）永不进分组选项；列表/画廊/动态/时间线根本不消费 `view.groupBy`（视觉默认画廊、旧待办默认 `list` 都是死控件）；媒体看板下拉值与选项不匹配 | **P0** | `dataViewModel.ts:928-935`；`DataViewToolbar.tsx:89-92,169-196,296-304`；`DataViewList.tsx:64`（仅停用行拖）；`DataViewGallery/Feed/Timeline` 无 `groupBy`；实测 todo table 3 组 vs list/gallery 0 组、media gallery 0 组、event/bill/contact/custom `disabled=true`；截图 04/05/06/10/12 |
| 4 | **表头与单元格对齐不一致（根因=手柄占据布局流 + th 写死 text-left）**：非首列表头文字起点 41px vs 单元格 12px（+29px）；标题表头 12px vs 行内标题在有行手柄时 40px（无手柄 12px，随分组/排序跳动 28px）；`center` 分支未实现；`th` computed `text-align:left` 与单元格 `start` 不一致 | **P0** | 实测 `alignment.*.headers.btnLeftOffset=41` / `rows.cells.contentLeft=12/40`；`DataViewTable.tsx:486-497,603-627`；截图 04/13/14 |
| 5 | **表格行拖拽手柄 hover 不可见**：`<tr>` 缺 `data-drag-row`，CSS `[data-drag-row]:hover .sg-drag-handle` 不命中 → 实测行手柄常显 `opacity:0`（hover 后仍 0）；而测试只断言文件内存在 `data-drag-row`（实际命中表头 `th`），因此漏检 | **P0** | 实测 `metrics-extra.json:desktop.rowHandle/hoverHandle`；`DataViewTable.tsx:455-465` vs `:603`；`src/index.css:4761-4800`；`uiItem134.test.ts:148` |
| 6 | **日期列截断 + 表格宽度两头失控 + 无 sticky 表头**：待办截止列 `2026-12-29 18:00` 内容 135px 塞进 125px 被省略号裁掉；剪藏 8 列表宽 1238 > 容器 1158 横向溢出且无滚动提示；待办表宽 870 vs 容器 1158 右侧空 289px（外框仍满宽）；表头 `position: static` 滚动即走 | **P1** | 实测 `metrics-extra.json:desktop.wrap/tableW/blankRight/due.clipped`；截图 04/14；`DataViewTable.tsx:584-589,664-668`；`dataViewModel.ts:562-580`；`design.md:1787`（§24.5）禁 `2026-03...` 截断 |
| 7 | **Notion 风格交互大面积缺失**：无选择列/复选框/全选/计数/Ctrl-Cmd 多选；单元格双击不进入编辑；无右键菜单；无表头 hover 菜单（仅排序按钮 + 右侧 8px 列宽柄）；分组行不可折叠（无 button/aria-expanded，点击行数不变 3→3）；无「+ 新建行」；无 sticky 表头 | **P1** | 实测 `selectionCols=0`（9 对象）；`tableCellClick.afterDblclick.editable=false` / `contextMenu=false`；`groupRow={hasButton:false,ariaExpanded:null}`；`stickyHeader=false`；截图 04/13/14 |
| 8 | **字体「看起来不统一」的真因不是字号档位，而是行高/同角色档位/占位符**：实测页面字号集合全部 ⊆ {11,12,14,16,18,20}，但同字号行高碎裂 — 标签 11/16.8（移动 15.2，非规范 14）；12px 有 17 / 16.8 / 16.2 / 13.2 / 14 / 18 / 19.5 / 20 八种行高；14px 有 22.75（AI 输入框 `leading-relaxed`）/ 23.8 / 24；16px 有 21.6/22.4/23.2/24；18px 21.6；`.sg-md .katex` 1.06em（≈14.8px，越出 6 档）；`.sg-kbd` 11/15.4；空占位 `—` 忽略 `size`（在 meta/status/tag 里渲染 14px 而实值 11/12px） | **P0** | 实测 `typography.*.combos/lhBySize`；`DataViewFieldCells.tsx:83-85`；`index.css:882-913,1652-1653,3318-3319`；`CaptureComposer.tsx:1291,1403`；截图 17–22/27 |
| 9 | **同角色不同档**：对象总览卡标题 16/500（20 个元素）vs DataView 卡片/表格标题 14/500；按钮 12/500（工具条/面板/行内/移动 Tab/设置）与 14/500（页头 CTA/次按钮/弹窗主 CTA）按「高度」而非角色漂移；标签 11/500 vs 状态/徽标 12/500 vs 计数 11/500；笔记 Markdown h1 16/600 与文档标题 18/600 并存但尚在 §21.4 口径内 | **P1** | 实测 `objectsOverview.combos["16/24/500"]=20`；`roles`；`ObjectCard.tsx:243`；`DataViewTabs.tsx:218` vs `ObjectPage.tsx:83`；`design.md §21.3/§21.5` |
| 10 | **测试/验收只扫 fontSize 集合，拦不住以上问题**：CDP `FONT_SCAN` 只断言字号∈六档，不断言行高/字重/同角色/占位符/输入框；无默认视图集合断言（反向锁 6 内置）；无分组渲染断言（仅纯函数分桶）；无逐单元格对齐/CDP 行手柄可见性/表头-单元格同起点断言；`data-drag-row` 正则误命中表头；`uiV3Tokens` 显式 allowlist `1.06em` | **P1** | 见 §6；`scripts/verify-item13*-cdp.mjs` `FONT_SCAN`；`uiItem134.test.ts:148,323-329`；`uiV3Tokens.test.ts:72-83`；`dataViewModel.test.ts:124-181` |

---

## 1. 默认视图给多了

### 1.1 现象复现

1. 全新浏览器 profile（清空 localStorage / 服务端 `data_views_v2` 为空）打开任一类对象页（1440×900）。
2. 视图标签条固定出现 6 个内置标签：`表格 / 看板 / 画廊 / 列表 / 动态 / 时间线`（`data-dataview-tab` 的 `id` 即 `table|board|gallery|list|feed|timeline`）。
3. 右侧菜单 / 标签右键的「删除」对 6 个内置视图永久 `disabled`（title「内置视图不可删除」）；「+ 新增视图」创建的 `af_*` 视图可删除。
4. 笔记默认落在「表格」，视觉默认落在「画廊」；其余默认「表格」。
5. 灵感另有第 7 个不可删标签「图谱」（`extraViews`，例外）。

### 1.2 证据（实测 + 代码）

| 对象 | 实测标签（id） | 默认激活 | 字段配置默认隐/显（table） |
| --- | --- | --- | --- |
| 待办 | table,board,gallery,list,feed,timeline | table | +title,+status,+priority,+due_at,+subtasks,+recurrence / **-tags,-notes,-updated_at** |
| 笔记 | 同上 | **table** | -created_at,-pinned_at,-aliases |
| 视觉 | 同上 | **gallery** | （gallary 全部可见；table 时 -ocr_text,-location,-duration_s,-updated_at） |
| 灵感 | 同上 + **graph** | table | -created_at,-pinned_at,-next_question |
| 任务 | 6 | table | -created_at,-summary,-tags |
| 剪藏 | 6 | table | -progress,-content,-updated_at |
| 账单 | 6 | table | -auto_renew,-reminder_at,-notes,-updated_at |
| 日程 | 6 | table | -start_at,-priority,-all_day,-reminder_at,-content,-updated_at |
| 联系人 | 6 | table | -summary,-reminder_at,-updated_at |
| 自定义（书单） | 6 | table | -updated_at |

- 实测来源：`metrics.json → viewsByObject`（每对象 `tabs` 数组、`viewId`）与 `fieldCfg`（checkbox 态）；截图
  `01-todo-default-6-tabs.png`、`02-note-default-6-tabs.png`、`03-media-default-gallery-6-tabs.png`、`16-todo-field-config.png`。
- 删除实测（`metrics.json → deletions`）：
  - `builtinDelete = {disabled:true, title:"内置视图不可删除"}`
  - 新增后 `tabsCount=7, createdId=af_...`；`customDelete={disabled:false,title:"删除「审计临时视图」"}`；删除后恢复 6 标签。
- 代码证据：
  - `src/components/dataview/dataViewModel.ts:51` `BUILTIN_VIEW_IDS = BUILTIN_VIEW_TYPES`（6 个 id）；
  - `src/components/dataview/dataViewModel.ts:738-800` `defaultBuiltinViews()` 无条件构造 `[table, board, gallery, list, feed, timeline]` 六个 `ViewConfig`；
  - `src/components/dataview/dataViewModel.ts:857-870` `ensureBuiltinViews()` 每次读/写都把 6 个内置补齐并置前；
  - `src/components/dataview/useDataViewPrefs.ts:221` 缓存就绪即 `ensureBuiltinViews` 回写；`:331-339` `deleteView` 遇 `isBuiltinViewId` 直接 return；`:247-253` 回退优先 `isBuiltinViewId`；
  - `src/components/dataview/DataViewTabs.tsx:166-260` 渲染 `views` 全部标签；`:422-447` 内置删除按钮 `disabled={isBuiltinViewId(menuView.id)}`；
  - `src/components/dataview/dataViewModel.ts:123-131` 旧 `shiguang_view_<urn>` 仅做 `legacyViewAliases`（note `card→gallery`），`list` 等内置同名 id 不映射。
- 规范对照：
  - `docs/design/design.md:1704`（§24.3）：「每个对象**默认视图**仍按对象语义：title-first `table`（待办/账单/日程/联系人/自定义/灵感/任务/剪藏）/ `list`+`gallery`（笔记）/ `gallery`（视觉）」——**与现状直接冲突**；
  - `docs/design/design.md:1742`（§24.4）把「6 个内置视图 id=类型，不可删除」写成落库契约——这是 Item 134 实现侧的越权定稿，正是 owner 指出的「默认给多了」；`:1745` 还把旧待办 `shiguang_view=list` 直接命中原生「列表」视图（于是旧用户默认落到列表，而列表视图对 `groupBy` 无渲染 → 放大 §3 的「分组无效」体感）。
  - 测试反向锁死：`dataViewModel.test.ts:124-181`、`uiItem135.test.ts:376-378`、`uiItem139.test.ts:111-117`、`uiItem136/137` CDP 均断言「六内置视图齐全/内置不可删」；没有任何测试断言「默认视图集合 = §24.3」。

### 1.3 根因

1. Item 134 把「视图**类型目录**（6 种可创建类型）」直接等同于「每对象默认**视图实例**目录」，`defaultBuiltinViews` 与 `ensureBuiltinViews` 将 6 类型物化为 6 个不可删实例。
2. 视图身份模型只有「内置（id=类型，不可删） / 自定义（af_，可删）」二元，没有「对象默认视图集」概念；因此默认集无法按对象收敛，也无法接受「用户删除默认视图」。
3. 规范与实现反向漂移：§24.3 写对了默认语义（`list+gallery`、`gallery`），§24.4 落库时被实现改写成 6 内置不可删；随后 135/136/137/139 测试全部按后者写死，问题被制度化。
4. 旧 `shiguang_view_<urn>` 兼容只处理 `card`，未按新默认集处理 `list/grid/board/timeline/feed` 等旧值。

### 1.4 目标方案（对齐 §24.3 口径 + 必要规范修订）

**默认视图集合（唯一口径）**

| 对象 | 默认视图集（只 seed 这些） | 默认激活 | 说明 |
| --- | --- | --- | --- |
| 待办 / 账单 / 日程 / 联系人 / 自定义 / 灵感 / 任务 / 剪藏 | `['table']` | `table` | 其余 5 类型只能通过「+ 新增视图」创建 |
| 笔记 | `['list', 'gallery']` | `list`（或按旧偏好保留最后选中） | `list` 主浏览；`gallery` 图文卡片 |
| 视觉 | `['gallery']` | `gallery` | 图片墙；`cardSize` 默认 `s` |
| 灵感 `graph` | 额外视图例外（`extraViews`） | 不默认激活 | 建议保留为只在「+ 新增视图」或独立入口出现（见规范修订 R1） |

**实现要点（建议写域：`dataViewModel.ts` + `useDataViewPrefs.ts` + 各 `*Schema.ts` + `DataViewTabs.tsx`）**

1. `ObjectViewSchema` 增加 `defaultViews?: DataViewType[]`（缺省 `['table']`）；`defaultViewId` 保留为默认激活；`defaultHidden` 改为对**该对象所有默认视图**生效（当前只有 table 吃到 `defaultHidden`，gallery/list 会把 `ocr_text` 等显示出来——`dataViewModel.ts:749-754` 只写进 table）。
2. `defaultBuiltinViews` 更名为 `defaultViewsFor(schema)`：只返回 `schema.defaultViews ?? ['table']` 对应配置；`ensureDefaultViews(schema, existing, seed)` 仅补齐默认集，不再强制 6 个。
3. **可删除性**：删除权限由「是否属于该对象默认视图集」决定，而不是 `id in BUILTIN_VIEW_IDS`；默认视图与自定义视图都可删，但 `views.length <= 1` 时拒绝删除（`deleteView` 守卫 + 菜单 `disabled` + title「至少保留 1 个视图」）。删除当前激活视图 → 回退 `defaultViewId` → 首个视图；若最后一个不可删则按钮禁用。
4. **标签条**：只渲染 `views`（默认 + 用户新增/迁移保留）；`+ 新增视图` 仍列 6 类型（不可用置灰原因保留）。默认集外的 5 类型不再占标签。
5. **旧数据迁移（不丢配置）**：读 `data_views_v2` 时按对象计算迁移结果：
   - 令 `D` = 新默认集；对旧 6 内置中每个 `v`：
     - `v.id ∈ D` → 保留（沿用其已保存配置）；
     - `v.id ∉ D` 且 **用户改过**（与 Item 134 原始默认配置 `sameView` 不等；或由旧 `shiguang_columns_*` / `shiguang_board_*` 种子生成；或 `v.sort/filter/manualOrder/collapsedColumns/fields.*` 非空）→ 保留为**可删除的迁移视图**（id 保持稳定，如 `board`/`timeline`，避免改写 localStorage；删除性由「是否属于 D」判定，不再看 id 前缀）；
     - `v.id ∉ D` 且未改过、且不是当前激活 → 从列表移除（用户仍可 + 新增同类型重建）。
   - `shiguang_view_<urn>` 兼容：
     - `note: card → gallery`（保留）；`media: grid → gallery`（新增）；`todo: list → table`（因为待办新默认集无 `list`；若旧 `list` 被上面规则保留为迁移视图则先命中它，保持可用）；
     - 旧值 `board/timeline/feed` 等：若迁移保留了对应视图 → 正常命中；否则回退 `defaultViewId` 并写回（不丢数据）；
     - 若旧值指向已删除的自定义视图 → 回退默认（现状逻辑保留）。
   - 旧筛选/排序：`sanitizeViewForSchema` 丢弃未知/改名键（见 §2.5）前先做别名映射，避免「迁移完配置空了」。
6. **数据不丢**：`data_views_v2` 只增不删；被移出默认集的未改内置视图可保留在存储但不渲染（或直接不写回）；绝不删除对象/视图配置字段数据；迁移函数为纯函数 + 单测（读 v2 含 6 内置 → 断言笔记只剩 list+gallery、待办只剩 table + 被改过的 board 等）。
7. **字段默认值**：每个默认视图统一按 schema `defaultHidden` 生成 `fields.hidden`；新增视图默认 `hidden: []` 还是继承 defaultHidden 需在规范明确（建议继承，字段配置中可恢复）。

**规范修订点（交由 owner/规范维护者落库，本报告不改 `design.md`）**

- `design.md §24.4:1742`「6 个内置视图不可删除」→ 改为：「默认视图由对象 schema `defaultViews` 决定（§24.3）；默认视图**可删除**但至少保留 1 个；非默认视图不再自动创建；旧 6 内置迁移按保留规则执行」。
- `design.md §24.4:1745` 旧待办 `list` 映射改为「旧 `list` 若为未修改默认 → 回退 `table`；若用户改过则保留为迁移视图」。
- `design.md §24.6` 标签条：默认标签数按对象（1–2 个）；删除确认文案/至少 1 个约束。
- `design.md §24.3` 明确 `graph` 是否占默认标签（建议不占，入口移入「+ 新增视图」或工具栏「图谱」按钮）。

### 1.5 修复拆分（与其它节并行写域无冲突）

1. **A1（纯函数层）**：`dataViewModel.ts` — `defaultViewsFor` / `ensureDefaultViews` / `migrateViewsV2` / 删除守卫纯函数 + `dataViewModel.test.ts` 改断言（默认集、迁移 6→1/2、旧键别名）。
2. **A2（状态层）**：`useDataViewPrefs.ts` — `deleteView` 守卫（至少 1 个）、激活回退、迁移接入；`readSavedViewId` 别名表。
3. **A3（Schema）**：`todo/task/idea/note/media/bill/event/contact/clip/customSchema.ts` 各加 `defaultViews`（note `['list','gallery']`、media `['gallery']`、其余缺省）；`defaultHidden` 统一进默认视图。
4. **A4（UI）**：`DataViewTabs.tsx` 删除禁用逻辑（按默认集/最少 1 个）；`DataView.tsx` 无改动或仅传参。
5. **A5（测试/验收）**：`uiItem134/135/136/137/139.test.ts` 默认视图断言反转 + 新增 `verify-item144-viewset-cdp` 断言标签集合/删除/迁移/reload 持久化；旧 `verify-item13*-cdp` 的 `builtinIds` 断言同步更新。

---

## 2. 字段丢了

> 先排除一个误判：**详情抽屉（ObjectWorkspace / TaskDetailView / IdeaDetailView / MediaDetail / ClipDetailView）字段仍由 `schemaForm` spec 全量生成**，实测待办抽屉可见状态/截止/提醒/补充备注/子任务等（截图 21/29），详情层字段没有整体丢失；丢失集中在 **DataView 视图层（默认隐藏/不渲染/搜索/筛选/排序）+ 各对象专属的「展示型字段/指示器」**。

### 2.1 现象复现

1. 待办表格默认只有 6 列：`标题/状态/优先级/截止时间/子任务/循环`；标签列不见了（旧表格有标签列）。打开「字段」面板：标签/备注/更新时间均未勾选（截图 16）。旧表格的标题列内「完成勾选」「子任务展开/重命名」「完成态删除线+弱化」「逾期红/临近 accent」「循环图标 + 下次时间」也全部消失。
2. 任务页页内搜索「设计稿输出-终版」（产物名）→ 0 行；搜「读取字段契约」（日志行）→ 0 行；搜 `local_write`（权限原值）→ 0 行；只有标题/正文有结果。
3. 联系人表格/列表/画廊：姓名列只剩纯文本（旧有头像、`我` 徽标、已归档徽标）；生日列只剩日期（旧有 🎂 + 「今天/还有 N 天」+ 7 天内 accent）。
4. 笔记画廊/列表：封面图、置顶 Pin 图标消失（旧卡片有 blob 封面 + Pin；新 schema 无 `cover_ref/media_refs`，`NotesView` 也不给 schema 传 `renderCover`）。
5. 视觉默认画廊：只有一个首字/封面卡片，旧网格的月份分组（`SectionGroup`）与类型 icon 占位、悬停标题/类型 overlay、未回看角标均无；时间线粒度保留。
6. 日程表格：状态/时间/循环/地点/参与者/标签可见，但「优先级/全天/开始时间/提醒/内容」默认隐藏；**表格分组无法按 `time_bucket` 或 `status` 分组**（见 §3）。
7. 账单：金额「已取消」删除线、扣款日「逾期红/临近 accent」丢失；自动续费/备注/提醒默认隐藏。
8. 灵感/笔记置顶字段变成 `defaultHidden` 的布尔列，标题不再有置顶图标。

### 2.2 逐对象字段对照（旧 `git 1fa6bba` vs 现实现）

> 旧列定义均在 `git show 1fa6bba:<file>`；行号为旧文件 grep 实测。新 schema 行号为当前 `src/features/*/*Schema.ts`。

| 对象 | 旧实现字段/呈现（旧文件:行） | 新 schema 字段（新文件:行） | 丢失/隐藏/降级 | 严重度 |
| --- | --- | --- | --- | --- |
| **待办** | 状态/优先级/标题/截止/子任务/循环/标签列（`TodoView.tsx:103,109,114,171,199,214,241`）；标题列内完成 checkbox + 子任务展开按钮 + 删除线（`:137-166`）；截止逾期红/临近 accent（`:176-195`）；循环 Repeat 图标 + 「下次」（`:221-235`） | title/status/priority/due_at/subtasks/recurrence/tags(**defaultHidden**)/notes(**hidden**)/updated_at(**hidden**)（`todoSchema.ts:24-76`）；无 checkbox/展开/图标/tone/closed 样式 | ① 标签列默认隐藏（旧默认可见）；② 行内勾选/子任务展开/重命名丢失；③ 完成态弱化/删除线丢失；④ 过期/临近 tone、循环下次信息丢失；⑤ 旧列键 `due` 不在新键 `due_at` → 旧 `shiguang_columns_todo` 里的 `due` 顺序/隐藏被 sanitize 丢弃 | **P0** |
| **任务** | 状态/标题/权限/产物/日志/更新时间（`task/TaskView.tsx:281,287,302,317,332,347`）；完成态标题弱化（`:289-296`）；页内搜索含 `permission_scope` 原值 + 产物名 + 日志行（`:201-217`） | title/status/permission_scope/artifacts/logs/content/updated_at + created_at/summary/tags(hidden)（`taskSchema.ts:46-86`） | ① `permission`→`permission_scope`、`updated`→`updated_at` 旧列键失配；② 搜索丢产物名/日志/权限（实测 0 命中）；③ 完成态标题视觉弱化丢失；④ `created_at/summary/tags` 默认隐藏 | **P0** |
| **灵感** | 成熟度/标题（含 **Pin**）/摘要/触发场景/标签/更新时间（`idea/IdeaView.tsx:245,253,266,284,294,301`，Pin 在 `:258`） | title/status/content/trigger_context/tags/updated_at + created_at/pinned_at(hidden)/next_question(hidden)（`ideaSchema.ts:34-77`） | ① 标题 Pin 图标丢失（`pinned_at` 仅隐藏 bool）；② 旧列键 `summary`/`trigger`/`updated` 与新键 `content`/`trigger_context`/`updated_at` 失配 → 旧列偏好丢；③ 搜索键 `summary` 改为 `content`（旧列偏好/筛选条件会失效） | **P1** |
| **笔记** | 状态/分类/标题(含 Pin)/摘要/标签/字数/更新时间（`NotesView.tsx:252-327`）；卡片 blob 封面（`:72,168-181`）；Pin（`:186,258`） | title/status/category/summary/tags/word_count/updated_at + created_at/pinned_at(hidden)/aliases(hidden)（`noteSchema.ts:27-76`）；无 cover 字段、无 `renderCover` | ① 封面图丢失（`cover_ref`/`media_refs` 不在 schema，`NotesView` 无 blob 注入）；② Pin 丢失；③ 旧 `shiguang_columns_note` 键是中文标签（旧 `ObjectTableColumn.key` = '标题'/'状态'…）→ 新键英文，种子全部失配丢弃；④ 默认视图原应为 list+gallery，现 table | **P0** |
| **视觉** | 网格（月份分组 `MediaView.tsx:283-315`）、`MediaTile` 封面/类型 icon/未回看角标/悬停标题（`MediaTile.tsx:38-114`）；搜索 title/caption/ocr_text/`payload.text`/tags（`MediaView.tsx:166-189`） | title/media_kind(只读)/review/caption/ocr_text(hidden)/captured_at/location(hidden)/duration_s(hidden)/tags/updated_at(hidden)（`mediaSchema.ts:41-113`） | ① 月份分组与类型 icon/overlay 丢失；② 搜索丢 `payload.text` 数组；③ `ocr_text/location/duration/updated` 默认隐藏（table；gallery 因 hidden 未继承 defaultHidden 反而全显，见 §1.4）；④ 旧筛选键 `kind`/`reviewed` → 新 `media_kind`/`review` 失配 | **P1** |
| **账单** | 状态/名称/金额(已取消删除线)/周期/分类/账户/扣款日(逾期红/临近 accent)/标签（`bill/BillView.tsx:235-332`） | title/status/amount/billing_cycle/category/account/due_at/tags + auto_renew/reminder_at/notes/updated_at(hidden)（`billSchema.ts:44-80`） | ① 金额/日期 tone 与删除线丢失（`fieldDisplay` 无 emphasis 出口）；② 旧列键 `cycle`/`due` → `billing_cycle`/`due_at` 失配；③ 旧筛选 `status` 派生覆盖保留但 `billing_cycle` 中文枚举搜索丢失；④ 4 字段默认隐藏 | **P1** |
| **日程** | 状态/标题/时间/循环/地点/参与者/标签（`event/EventView.tsx:159-253`）；看板按 `today/upcoming/past` 分桶（`:70-73,355-388`）；搜索含 `notes`（`:321-333`） | title/status/time/recurrence/location/attendees/tags + start_at/priority/all_day/reminder_at/content/updated_at(hidden)；`time_bucket` 仅 `filterOnlyFields`（`eventSchema.ts:101-143,182`） | ① `time_bucket` 只进筛选且 `writable:false` → **不能作为表格/列表/画廊分组字段**，仅只读看板可用；② `start_at/priority/all_day/reminder/content/updated` 默认隐藏；③ `end_at/key_points/media_refs/captured_at/reviewed_at/recurrence_rule` 不在筛选/搜索字段;④ 旧 `notes` 搜索键不存在（新 `content`） | **P0** |
| **联系人** | 姓名列头像 + 「我」+ 已归档徽标（`contact/ContactView.tsx:208-233`）；生日 🎂 今天/N 天 + accent（`:284-305`）；分类 CategoryChip；搜索 title/org/phone/category/tags（`:376-389`） | title/status/category/phone/email/organization/location/birthday/tags + summary/reminder_at/updated_at(hidden)（`contactSchema.ts:47-66`） | ① 头像列/「我」/归档徽标丢失（`ContactView` 仍收 `blobsById` 但 schema title 只有 `contactTitleOf`，`avatarBlobOf` 变死代码）；② 生日近期提示/表情丢失（derived `upcoming_celebration` 只在筛选）；③ `is_self/nicknames/anniversaries/content/avatar_ref` 不在 schema→搜索/筛选丢失；④ 分类/电话失去旧 CategoryChip / tabular 呈现 | **P0** |
| **剪藏** | 回看/标题/站点/摘录/存档/标签/收藏于（`clip/ClipView.tsx:202-279`）；搜索 title/site/content/key_points/tags（`:146-160`） | title/review/site_name/excerpt/archive/tags/captured_at/source_url + progress/content/updated_at(hidden)（`clipSchema.ts:26-106`） | ① 旧列键 `site`/`captured` → `site_name`/`captured_at` 失配；② `progress` 默认隐藏（旧表也无，但 spec 有）；③ 搜索只看到 `excerpt` 展示（key_points 第一项）→ 第 2–10 个高亮不可搜；`key_points/reviewed_at` 不在 schema 筛选；④ 收藏于列宽 140 截断 | **P1** |
| **自定义** | 由 `model.fields` 全字段生成列 + 标签（`GenericObjectView.tsx:182-231`）；搜索所有字段值（`:151-159`） | `buildCustomSchema` 映射 `customFieldFromProperty`（`customSchema.ts:92-151` 附近，`:139` enum `writable:false`）；仅 title + 可映射字段 + tags + updated_at(hidden) | ① 非 string 的 `array` 字段 `customFieldFromProperty` 返回 null → 整列丢失；② 数字/金额/布尔/枚举/日期字段不参与 `searchTextOf`（旧搜索全部值）；③ enum 被标 `writable:false` → 分组禁用（§3）；④ 旧列键与字段键一致，保留较好 | **P1** |
| **全部（筛选/排序）** | 旧筛选字段 = `buildSchemaFormModel` 全 spec 字段（可见 config）+ 派生（`objectFilterFields.ts:249-334`）；旧排序可选多字段 | 新筛选 = schema.fields + filterOnlyFields（`dataViewModel.ts:190-243`） | 实测 spec 字段未进新 schema/filter 的：**待办 6**（started_at/completed_at/cancelled_at/reminder_at/recurrence_rule/location）、**任务 7**（completed_at/reminder_at/requested_by/estimate_minutes/runtime/approval_reasons/error_message）、**灵感 1**、**笔记 9**（content/key_points/media_refs/cover_ref/render_mode/reviewed_at/reminder_at/reading_minutes/last_edited_at）、**视觉 4**、**账单 1**（currency）、**日程 6**、**联系人 7**（含 avatar_ref/is_self）、**剪藏 2**；待办 `overdue` 由旧 3 态（已逾期/未逾期/无截止）降为布尔「是/否」（`todoSchema.ts:97-100` + `dataViewModel.ts:218-225`） | **P0** |
| **搜索（全对象）** | 各旧页 `filterByQuery` 字段表（上表逐条引用） | 统一 `searchTextOf`（`dataViewModel.ts:293-303`）只拼 title/tags + kind ∈ {text,longtext,url,refs} 的字段值 | 任务丢产物名/日志/权限；剪藏丢全部 key_points；视觉丢 `payload.text`；自定义丢非文本字段；日程丢 notes；账单丢 billing_cycle；笔记丢 aliases?（tags 已含）；待办新增 notes/recurrence (部分扩大) | **P0**（任务为实测硬证据） |

### 2.3 实测：任务搜索范围缩小（可复现）

- 复现：任务页 → 表格视图 → 在 `[data-dataview-search]` 依次输入；`metrics.json → interactions.taskSearch`：
  - `all=3`；`byTitle("产物与日志检索测试") → 1`；`byContent("产物名和日志行") → 1`；
  - `byArtifact("设计稿输出-终版") → 0`；`byLog("读取字段契约") → 0`；`byPerm("local_write") → 0`。
- 根因行号：`dataViewModel.ts:293-303`（仅 text/longtext/url/refs）；旧行为 `git 1fa6bba:src/features/task/TaskView.tsx:201-217`（显式拼 `payload.title`、`payload.permission_scope`、`taskArtifactsOf().name`、`taskLogsOf().slice(-20)`）。
- `artifacts`/`logs` 在 `taskSchema.ts:63-81` 是 `kind:'number'` + `display`（计数），被 `searchTextOf` 的 kind 白名单排除；`permission_scope` 是 `enum` 也被排除。

### 2.4 实测：默认隐藏字段与占位符表现

- 表格表头实测（`metrics.json → alignment.*.headers`）与字段配置一致：待办缺 `tags`；任务缺 `created_at/summary/tags`；日程缺 `start_at/priority/all_day/reminder_at/content/updated_at` 等（详见 §1.2 表）。
- 字段配置截图 `16-todo-field-config.png`：标题(260)/状态(112)/优先级(96)/截止时间(150)/子任务(92)/循环(160) 勾选；标签/备注/更新时间未勾选。
- `FieldDisplayBody` 空占位（`DataViewFieldCells.tsx:83-85`）直接 `<span class="text-ink-muted/70">—</span>` 不带 size/kind 字号类：实测待办子任务占位继承 `14/24/400`、标签占位 `14/24/400`，而同列非空值分别是 `14/400 tabular`（子任务）与 `11/500 .sg-tag`（标签）；列表/画廊 meta 中空值也会从 12/17 变 14/24。属于「字段看起来被降级/不齐」的直接来源。

### 2.5 实测/静态：旧偏好键失配导致配置丢失（迁移层）

`dataViewModel.ts:805-833 sanitizeViewForSchema` 与 `:698-733 readLegacyViewSeed` 只保留**当前 schema 键**，且无别名映射；旧 `shiguang_columns_*` / `shiguang_filters_*` / `filter` 条件里的旧键会被静默过滤：

| 旧键 → 新键 | 影响对象 | 证据 |
| --- | --- | --- |
| `due → due_at` | 待办 | 旧 `TodoView.tsx:171`；新 `todoSchema.ts:50` |
| `permission → permission_scope`、`updated → updated_at` | 任务 | 旧 `TaskView.tsx:302,347`；新 `taskSchema.ts:56,83`；旧筛选 `state/permission`（`objectFilterFields.ts` 旧版） |
| `summary → content`、`trigger → trigger_context`、`updated → updated_at` | 灵感 | 旧 `IdeaView.tsx:266,284,301`；新 `ideaSchema.ts:44,55,66` |
| `cycle → billing_cycle`、`due → due_at` | 账单 | 旧 `BillView.tsx:275,308`；新 `billSchema.ts:62,75` |
| `site → site_name`、`captured → captured_at` | 剪藏 | 旧 `ClipView.tsx:225,272`；新 `clipSchema.ts:40,76` |
| 中文列键 `'标题','状态','分类','摘要','标签','字数','更新时间'` → 英文键 | 笔记 | 旧 `NotesView.tsx:252-327`；新 `noteSchema.ts:27-65` |
| 筛选派生键 `kind/reviewed` → `media_kind/review`；`state/permission` → `status/permission_scope` | 视觉/任务 | 旧 `objectFilterFields.ts` `DERIVED_FIELDS`；新 `dataViewModel.ts:154-190,190-243` |

> 单测里用了**新键**造 `shiguang_columns_task`（`uiItem135.test.ts:395`）断言种子并入，因此漏掉了真实旧键失配。

### 2.6 根因归纳

1. **schema 字段白名单重写**：Item 135/136/137 为六视图重新设计 `*Schema.ts`，只保留「常用列」，把 spec 全量字段当作详情层职责；导致筛选/搜索/字段配置能力被同步裁掉（`filterOnlyFields` 本意是「派生只进筛选」，却连 `time_bucket` 这种旧可用分组维度也一起挤出数据字段）。
2. **defaultHidden 被当作「少显示」手段**：`defaultBuiltinViews` 把 `defaultHidden` 字段放进 table.hidden（`:749-754`），且只写 table；用户看到的就是「字段没了」。
3. **展示型字段没有 schema 出口**：`ObjectViewSchema` 只有 `renderCover` 和 `fieldDisplay` 文本出口，没有头像/徽标/Pin/勾选/子任务展开/强调色等「非文本附加视觉」的契约，对象页被迫在旧实现里写死、接入 DataView 后失传（如 `ContactView` 保留 `blobsById` 却无消费者）。
4. **搜索/筛选/迁移各自另起一套「键」**：`searchTextOf` 用 kind 白名单；`filterValueOf` 用 display/raw；旧列/筛选键没有 alias 表 → 旧偏好丢、搜索缩。
5. **「派生字段只进筛选」与「选项型派生」耦合**：待办 overdue 由旧 3 态派生改为 boolean display（`todoSchema.ts:97-100`），筛选项随之退化。

### 2.7 目标方案

**A. 字段补齐（按严重度）**

1. **取消静默隐藏**：
   - `defaultHidden` 只用于真正的次级字段（notes/updated_at 等），并统一应用到所有默认视图；对 owner 明确点名的字段恢复默认可见：待办 `tags`、任务 `updated_at`（现状可见）/`tags` 评估、联系人头像/生日提示、笔记封面/Pin、灵感 Pin、日程 `priority/start_at`（至少字段配置一眼可见，建议 priority 可见）。
   - 字段配置面板 origin 钩子：默认隐藏字段在列头/面板给出「默认隐藏」提示（可选）。
2. **给 schema 增加「展示扩展」最小接口**（避免对象页回流自写布局）：
   ```ts
   interface ObjectViewSchema<T> {
     /** 标题/单元格附加视觉（头像、Pin、勾选、徽标）——文本仍走 fieldDisplay */
     renderTitleLeading?: (obj: T, ctx: FieldDisplayContext) => ReactNode;
     renderTitleBadges?: (obj: T, ctx: FieldDisplayContext) => ReactNode;
     /** 字段级附加视觉（如生日🎂/金额删除线/tone）；返回 null 回退纯 fieldDisplay */
     renderFieldAffix?: (def: ViewFieldDef<T>, obj: T, ctx: FieldDisplayContext) => ReactNode | null;
     /** 搜索补充文本（产物名/日志/权限/key_points/payload.text 等） */
     searchText?: (obj: T) => string;
   }
   ```
   - 或等价的「`FieldDisplay` 扩 `emphasis?: 'danger'|'accent'|'muted'` / `strike?: boolean` / `prefixIcon?: 'cake'|'repeat'|'pin'`」，但对象专属视觉（头像 blob、封面）仍需 React 出口。正文渲染仍唯一走 `fieldDisplay`（不破坏 §24.5 铁律）。
3. **对象恢复清单（逐条）**：
   - 待办：标题前 checkbox（复用 `ObjectCheckbox`，调用既有 `onSetTodoStatus`，缺省只读）、子任务展开/重命名（复用旧 `SubtaskList`）、完成态标题弱化+删除线（仅颜色/线，不改字号）、due_at `emphasis`（逾期 danger / 临近 accent）、recurrence `Repeat` 图标 + 下次时间、tags 默认显示。
   - 任务：修复搜索（`searchText` 拼产物名/日志/权限）；完成态标题弱化；`completed_at/reminder_at/requested_by/estimate_minutes/runtime/approval_reasons/error_message` 至少进筛选（`filterOnlyFields` 或 schema 字段）。
   - 灵感/笔记：标题 Pin 指示；笔记 `cover_ref`/`media_refs` 作为 `coverField`，`NotesView` 注入 `renderCover`（按 blob data_url）；`renderCover` 回退首字；`aliases`/`next_question` 保留字段配置。
   - 视觉：画廊 `renderCover` 已有；补月份分组（画廊按 `captured_at` 月分组 or view.groupBy=month? 建议独立 `monthGroups` 选项进规范）与 `media_kind` 图标/角标；搜索补 `payload.text`。
   - 账单：`money` 在 `status=cancelled` 加删除线、`due_at` 逾期/临近 emphasis；`currency` 进 schema（金额展示已读币种，但字段配置/筛选无 currency）。
   - 日程：`time_bucket` 可分组（见 §3）且保留派生筛选；恢复 `priority/start_at` 可见或至少在字段配置显式；筛选补 `end_at/key_points/media_refs/reviewed_at` 或明确不进。
   - 联系人：标题前 `ContactAvatar`（blob）、`我` 徽标、归档徽标；生日 `upcoming_celebration` 作为 `renderFieldAffix` 显示 🎂+今天/N 天+accent（`ContactView` 已有 `nextByObject` 计算，重新注入）；`avatar_ref`/`is_self` 可进筛选（value 用布尔/是）。
   - 剪藏：`progress/content` 是否默认展示（建议 progress 可见）；`key_points` 进 `searchText`；`source_url` 已可见（但宽度/截断需修，见 §4）。
   - 自定义：`customFieldFromProperty` 对非 string 数组保留为 `tags`/`json`/`text`（至少显示可读 label）；搜索覆盖所有字段的 display 文本。
   - 待办 `overdue`：恢复 3 态选项（`overdue/upcoming/none`）作为 `filterOnlyFields` options，或保留 boolean + 新增 `due_state` 派生（按规范二选一并落测试）。
4. **筛选字段对齐**：把上表「spec 缺失字段」按「常用→schema 字段；系统/长文→filterOnlyFields」补齐；在 `dataViewModel.test.ts` 增加「每对象 filterFields ⊇ 旧 spec 可见字段（除明确排除 avatar_ref/media_refs/cover_ref）」断言（反向防再缩）。
5. **搜索唯一出口扩展**：`searchTextOf` 改为「标题+标签+所有数据字段的 `displayOf(...).text` + `schema.searchText?.(obj)`」，覆盖产物名/日志/key_points/permission 中文标签与 raw 值（可选同时保留 raw）。实测回归：任务 5 组查询（标题/正文/产物名/日志/权限）全命中；剪藏第 2 条 key_point 可搜；自定义数字/枚举可搜。
6. **旧键兼容别名表**：`LEGACY_KEY_ALIASES: Record<specUrn, Record<old, new>>` 在 `readLegacyViewSeed`、`sanitizeViewForSchema`、`normalizeFilter`（读旧 `shiguang_filters_*` / v1 migrated filters）统一应用；笔记中文列键映射；旧待办 `shiguang_filters_todo` 的 `overdue=overdue/upcoming/none` 映射成新 3 态或布尔。
7. **规范修订点**：
   - `design.md §24.5` 增加 `searchText` / `display` 扩展与「字段白名单不得裁掉 spec 筛选能力」条款；
   - `design.md §24.4` 规定 `defaultHidden` 的作用域（所有默认视图）与默认可见矩阵；
   - `design.md §4.4/§24.8` 允许「强调色/删除线/图标」作为 fieldDisplay 扩展（不新增字号）；
   - `architecture-v3 §3.2` 登记各对象丢失字段恢复清单（避免下一位 worker 再裁）。

### 2.8 修复拆分

- **B1（schema + 展示扩展）**：`types.ts` 扩接口、`DataViewFieldCells.tsx` 消费（与 §4 对齐改造同一写域，建议先做 §4 的表头/占位符/对齐框架再叠加 affix）；各 `*Schema.ts` 补字段/`defaultViews`/`render*`（与 A3 同一批 schema 修改，**A3 与 B1 合并为一个 schema worker 串行做**）。
- **B2（纯函数：搜索/筛选/迁移别名）**：`dataViewModel.ts`（searchTextOf、buildFilterFields、filterOnlyFields、LEGACY_KEY_ALIASES）→ 与 A1 同一文件，建议 **A1+B2 同一 worker 顺序完成**，避免并行冲突；测试 `dataViewModel.test.ts`。
- **B3（对象页注入）**：`ContactView.tsx`（blobs/celebration）、`NotesView.tsx`（cover/renderCover）、`MediaView.tsx`（month groups/图标）、`TodoView.tsx`（checkbox/subtask 回调）、`BillView/EventView/ClipView/GenericObjectView/TaskView/IdeaView` 小改（可并行，每文件独立）；它们依赖 B1 的新 schema 接口，需在 B1 接口签名冻结后开工。
- **B4（测试/验收）**：每对象字段完整性断言（schema+字段配置+表头集合）、搜索回归 9 对象、旧键迁移用例、`verify-item144-fields-cdp`。

---

## 3. 分组无效

### 3.1 现象复现（实测步骤 + 数据）

1. 待办页（表格视图）→ 工具条「分组」下拉选「状态」→ 表格出现 3 个分组行：`未开始 2 / 进行中 1 / 已完成 1`（行高 32，`surface-3`）。**表格分组本身有效**（截图 04）。
2. 同页切「列表」→ 分组下拉仍显示「状态」且可操作，但列表无任何分组头/分组行（截图 05）；切「画廊」「动态」「时间线」同样无分组。实测 `groupRows = []`，`groupValue='status'` 持久化保留（`metrics.json → group.todo.list/gallery/feed/timeline`）。
3. 视觉页默认「画廊」→ 选择「回看」→ 无任何变化（`groupRows=[]`，`groupValue='review'`；截图 10）；切到「表格」再选回看 → 出现 `未回看 1`（截图 11）。
4. 日程 / 账单 / 联系人 / 自定义（书单）→ 表格视图下分组下拉 **`disabled=true`**，options 只有「不分组」，title 仅 hover 显示「该对象无可用状态/分类字段」；页面无可见说明（仅看板视图才渲染 `[data-dataview-board-hint]`）。截图 12 日程。
5. 分组行不可折叠：实测 `groupRow = {text:'未开始2', ariaExpanded:null, hasButton:false, cursor:'auto', height:32}`；点击分组行后表格行数 3→3 不变。
6. 旧用户：待办旧 `shiguang_view_todo = 'list'` 命中内置「列表」视图（`dataViewModel.ts:123-131` 对内置同名 id 不做别名），列表视图不渲染 `groupBy` → 默认落点就是「分组无效」的视图。

### 3.2 代码证据与根因

| 层 | 代码 | 问题 |
| --- | --- | --- |
| 可分组字段 | `dataViewModel.ts:928-935` `groupableFieldsOf`：`dataFieldsOf(schema).filter(f => f.writable !== false && (enum/status/priority) && options.length>0)` | **三重误杀**：① `writable:false` 被当成「不能分组」（把「看板拖拽可写」耦合进「只读分组」）：账单 `status`（`billSchema.ts:49`）、日程 `status`/`priority`（`eventSchema.ts:106,135`）、联系人 `status`（`contactSchema.ts:52`）、自定义 enum（`customSchema.ts:139`）、视觉 `media_kind`（`mediaSchema.ts:46`）全部被排除；② `dataFieldsOf` 排除 `filterOnlyFields` → 日程 `time_bucket`（`eventSchema.ts:182`）永不可分组；③ 要求 `options.length>0`，联系人 `category` 自由文本（`contactSchema.ts:57`，`kind:'text'`）不进来，但看板又按它分列 → 表格/列表无法按分类分组。 |
| 工具条 | `DataViewToolbar.tsx:83,89-92,169-196,296-304` | 下拉 `groupable = groupableFieldsOf(schema)` 驱动 `disabled`；禁用理由只在 `<label title>`（hover 才见），table/list/gallery 无 `[data-dataview-board-hint]`；`groupValue = view.groupBy ?? (isBoard ? schema.boardField ?? '' : '')`：看板默认 `boardField` 不在 options 时（视觉 `media_kind`）`<select value="media_kind">` 无匹配 option → 显示「不分组」，但看板仍按 `media_kind` 分列（错觉/不可关闭分组）；且看板不传字段不落 `view.groupBy` 时永远回退 `boardField`（`DataViewBoard.tsx:73`）。 |
| 表格 | `DataViewTable.tsx:408-413`（消费 `view.groupBy`）、`:725-746` `FragmentGroup` | 唯一真正消费 `groupBy` 的视图；但分组行无折叠（无 button/aria-expanded）、分组行 `colSpan` 只跨表格自身宽度（表格不铺满时右侧留白，见 §4）；手机 `<md` 卡片分支 `:512-574` 直接 `orderedRows.map`，**忽略 groups**（移动端选了分组仍平铺）。 |
| 列表 | `DataViewList.tsx:64` | 只在 `!view.groupBy` 时允许行拖拽（canReorder），**从未渲染分组**；`groupBy` 对列表只产生「行顺序拖拽被禁用」的副作用。 |
| 画廊 | `DataViewGallery.tsx` 全文 | 组件 props 无 `onViewChange`、无 `groupBy`；分组下拉对画廊完全无效。 |
| 动态/时间线 | `DataViewFeed.tsx`、`DataViewTimeline.tsx` | 均无 `groupBy`；时间线只按日期桶（granularity），§24.3 的「可选泳道」未实现；工具条仍提供分组下拉 → 死控件。 |
| 看板 | `DataViewBoard.tsx:73-83,147-164` | `groupField = view.groupBy ?? schema.boardField ?? groupable[0]`；`writable = groupDef.writable !== false && onMutate/writeField`；只读对象（账单/日程/联系人/自定义）只读分列符合 §24.13；但 `todo` 的 `priority` `writable:true` 而 `writeField` 只处理 `status`（`todoSchema.ts:112-118`）→ 若把看板分组切到优先级，跨列拖拽调用 `writeField('priority')` 静默 no-op（可拖但无效果）。 |
| 持久化 | `useDataViewPrefs.ts` + `viewConfig.ts:275` | `groupBy` 已按视图持久化、未清洗，没问题；但 `sanitizeViewForSchema` 不校验 `groupBy` 字段是否仍可选（旧保存的 `groupBy` 指向已删字段时，表格 `findFieldDef` 找不到就静默 `groups=null`，下拉也显示该不可用值）。 |
| 测试 | `dataViewModel.test.ts:289-305` 仅测 `groupRowsByField` 纯函数；`uiItem136.test.ts:51-52`、`uiItem139.test.ts:98-106` 断言只读对象 `groupableFieldsOf === []`（**把禁用写进测试**） | 无任何「选择 groupBy 后各视图渲染分组」的组件/CDP 断言；只读禁用的测试反而锁死了 owner 反感的根因行为。 |

### 3.3 目标方案

1. **分离两个概念**（纯函数层）：
   - `groupableFieldsOf(schema)` = **分组能力**：`[...dataFieldsOf, ...filterOnlyFields]` 中 `kind ∈ {enum,status,priority}` 且 `options` 非空的字段（**不看 `writable`**）+ `schema.boardField`（即使 `kind:'text'` 如联系人 `category`，分组桶动态生成）+ 自定义 enum；**不依赖写入口**。
   - `boardDragWritable(schema, fieldKey, canMutate)` = **跨列拖拽能力**：`field.writable !== false && canMutate`，且 `writeField` 实际支持该字段（`schema.writableFields?: string[]` 或 `writeField` 返回 boolean/空实现检测；todo 仅 `status`、media/clip 仅 `review`、idea 仅 `status`、task 仅 `status`、bill 仅 status→paid toggle）。看板拖拽只在 `boardDragWritable` 为真时渲染手柄/允许改值；否则只读列。
2. **让所有声明支持分组的视图真正渲染**（§24.3 矩阵）：
   - table：已有分组行 → 增加折叠/展开（`FragmentGroup` 改为 button + `aria-expanded`，本地 state 或 `view.collapsedGroups?: string[]` 按值存；分组标题 12/600 + 计数 12/400 tabular，行高 32；折叠时显示计数）。
   - list：按分组渲染 `<section>` 标题（同 table 分组头 token）+ 条目；行拖拽在分组下禁用或改为组内手动排序（规范二选一；建议组内 manualOrder 以 `view.groupBy` 值分组后按组内 id 序列存）。
   - gallery：按分组渲染分节网格 + 分组头（12/600 + 计数）。
   - board：`groupField = view.groupBy ?? schema.boardField ?? groupable[0]`；只读对象允许只读列；可写对象仅在可写字段上允许拖拽；`view.groupBy=null` 时不回退 `boardField`（尊重显式「不分组」？但看板必须有分组字段——若 groupBy null 用 boardField 并让下拉显式展示 boardField 选中；把 `boardField` 并入 options，修复 media 看板 `value` 不匹配）。
   - feed：§24.3 分组维度 = 无 → **工具栏隐藏/禁用分组控件并给出可见提示**（或「动态不支持分组」）；不保留死控件。
   - timeline：可选泳道（§24.3）→ 要么实现按 `groupBy` 泳道（phase 2，可延后但必须禁用/提示而不是可点无效）。
   - 移动端 cards：table 分组时按组渲染组头+卡片（或写清移动端不支持分组并在控件提示），不能静默切平铺。
3. **工具条行为**：
   - `supportsGroupBy = view.type !== 'feed'` 且（timeline 视实现阶段而定）；不支持时隐藏控件或 `disabled + 可见说明`（不是只给 title）；
   - `options` = `groupableFieldsOf(schema)` ∪ {当前 `view.groupBy`/`boardField`}（防 value 不匹配）；选项 label 用 `def.label`；
   - 无可分组字段时（仅当真的无任何 enum/status/priority/boardField）在工具条下方显示 `meta` 说明「该对象没有可分组字段」（不只 title）；只读对象不再禁用下拉。
   - 分组选中即时写 `view.groupBy`，并清 `manualOrder`?（分组与手动行序互斥：与 `sort` 同样处理，或保留组内手动序；规范明确）。
4. **兼容**：旧 `trusted` 测试 `uiItem136/139` 改为断言「只读对象 groupable 非空但 boardDragWritable=false」；`dataViewModel.test.ts` 补 `groupableFieldsOf` 每对象集合快照；`verify-item144-group-cdp`：todo table/list/gallery 选状态均出 3 组；media gallery 选回看出 2 组；event table 可选时间分组/状态；bill/contact/custom 可选字段；board 不匹配修复；group 折叠/展开；移动端卡片分组；reload 保留 groupBy。
5. **规范修订点**：
   - `design.md §24.3/§24.13` 明确「分组能力 ≠ 可写能力」：只读对象亦可分组/只读看板只限制拖拽；`filterOnlyFields` 中 enum/status 派生字段（time_bucket）可作分组维度；
   - `design.md §24.8` 补分组行折叠交互与 `collapsedGroups` 持久化；`§24.6` 工具条分组控件对 feed/未实现泳道 timeline 的禁用提示；
   - `design.md §24.7` 看板跨列写回仅限 `writeField` 支持的字段（`writableFields` 契约）。

### 3.4 修复拆分

- **C1（纯函数）**：`dataViewModel.ts` groupable/boardWritable/collapsedGroups；`sanitizeViewForSchema` 校验 groupBy 可选性 + 保留；测试与 A1/B2 同文件 → **仍由同一纯函数 worker 串行完成**（A1+B2+C1）。
- **C2（视图渲染）**：`DataViewTable.tsx`（分组折叠/移动卡片分组）、`DataViewList.tsx`（分组渲染）、`DataViewGallery.tsx`（分组渲染 + 接收 onViewChange）、`DataViewBoard.tsx`（value 匹配/只读拖拽门禁）、`DataViewTimeline.tsx`（禁用或泳道）、`DataViewFeed.tsx`（不渲染分组）。**每个视图文件独立**，可 4 个 worker 并行（前提 C1 函数签名冻结）。
- **C3（Toolbar）**：`DataViewToolbar.tsx`（不支持分组时提示、options 合并、可见 hint）— 单文件，与 C2 可并行但需先定 props/签名。
- **C4（验收）**：`verify-item144-group-cdp.mjs` 全视图/全对象分组矩阵 + 折叠 + reload；更新 `uiItem136/139` 断言。

---

## 4. 单元格对齐 & Notion 风格交互

### 4.1 对齐矩阵实测（表格）

实测脚本 `metrics.json → alignment.*`（1440×900，待办/任务/剪藏/账单/日程/联系人/笔记/视觉/灵感；每对象首行 3 行/全部单元格）：

| 字段 kind（实例） | 期望（§4.3） | 单元格实际 | 表头实际 | 判定 |
| --- | --- | --- | --- | --- |
| text 主列（标题/名称/姓名） | 左 | `td text-align:start`；wrapper `justify-start`；span `text-align:left`；14/24/500 | `th text-align:left`；按钮 `text-left`；**按钮左缘 12（title）/41（其他）；title 行内标题左缘 12（无行手柄）或 40（有行手柄）** | 主列标题表头 12 vs 行内 40 → **左对齐错位 28px** |
| text 正文（分类/账户/站点/描述/地点/URL） | 左 | 14/24/400 left；URL 带 link 图标左 | 表头文字左缘 **41px** vs 单元格 12/13px | **表头比单元格右移 29px** |
| longtext（摘要/摘录/正文列） | 左 | 14/24/400 left，CSS 单行 truncate | 表头 41 vs 单元格 12 | 同上错位 |
| enum / status / priority（带点/旗标） | 左（徽标 12/500） | 12/17/500 left；dot 6px / Flag 14px + gap 1–1.5 | 表头 12/17/600 文字左缘 41 vs 单元格 13 | 字符合 §24.8；表头错位 28px |
| tags（胶囊） | 左（11/500） | `.sg-tag` 11/500，`line-height:16.8px`（实测 note 标签）；空占位 `—` 渲染 14/24/400 | 表头 41 | 胶囊左对齐 OK；行高/占位符异常（§5） |
| refs（参与者） | 左（旧可右/按 §24.3 枚举? §4.3 列 "参与者" 在枚举/标签组左） | 14/24/400 left；空 `—` 14/400 | 表头 41 | OK |
| number（产物/日志/字数） | 右 + tabular | 14/24/400 right；wrapper `justify-end`；span `text-align:right`；`font-variant-numeric:tabular-nums` | 按钮 `text-right` 右缘 13 vs 单元格右缘 13 | 数值对齐 OK（表头 th 根 `text-align:left` 但与视觉无关） |
| money（金额） | 右 + tabular | ¥4,200 右缘 13，tabular，14/400 | 右缘 13 | OK（丢失已取消删除线/强调色，见 §2） |
| date / datetime / time | 右 + tabular | 右缘 12–13，tabular，14/400；**待办截止内容 135px 被 125px 裁成 `2026-12-29 18…`**；剪藏收藏于同截断 | 右缘 13 | 对齐 OK；**日期截断 P1** |
| subtasks | 右 + tabular | 14/400 tabular 右；空占位 `—` 14/400/tabular（继承 FieldCell） | 右缘 13 | 对齐 OK；占位符字号同正文（见 §5） |
| progress/percent/bool | 右（progress）/未在 §4.3 列（bool） | 本审计主要页面未默认显示 progress（剪藏 hidden）；bool（灵感 pinned hidden）未渲染；`defaultAlignOf`：progress 右，bool 左 | — | 需补 kind 级快照测试 |
| 操作列 / 复选框 | 居中 | **不存在**（selectionCols=0；无 actions 列） | — | 交互缺失（§4.3） |
| `center` 显式 align | 居中 | 数据列无任何字段用 `align:'center'`；代码 `DataViewTable.tsx:625-627` 只处理 `right`，`center` 会把按钮留在 `text-left`；`alignClassOf` 支持 center | — | **潜在死分支/错误** |

其他表结构实测：

- 表头高 34px、`th` 12/17/600（`text-meta`，规范 12/600/1.4=16.8；现状 17px）；行高 style 36 → 实测含 1px 底线 37（compact 代码 32/33，`DataViewTable.tsx:398-403`）；单元格 padding `6px 12px`（compact 4/12）；`th` 左右 12。✔ 基本符合 §24.8。
- `th` 类名写死 `text-left`（`DataViewTable.tsx:606`）；`td` 无 text-align 类（computed `start`）；对齐全靠 `div flex justify-*` + 内层 span `text-right/tabular`（`DataViewFieldCells.tsx:29-35`）。语义不一致，且若将来在 cell 上加纯文本节点不会跟随。
- 列分隔线：`th` `border-r border-line/60`（computed 1px oklab /0.6）、`td` `border-r border-line/40`（1px /0.4）、行 `border-b border-line/70`；视觉极淡，部分截图列线几乎不可见（截图 12/14）；规范 hairline 为 1px 全色 `--sg-hairline`（§9 / §4）。
- 行 hover：`bgBefore rgba(0,0,0,0)` → hover 后 `oklab(... /0.4)`（`hover:bg-surface-muted/40`）✔；hover 无法触发 `data-drag-row`（见下）。
- 拖拽手柄：
  - 表头列手柄：24×24，常显 `opacity:0`，`th[data-drag-row]` hover 才显 1（代码上成立；实测采样时未 hover 表头故 0）。
  - 行首手柄：仅在首列标题格内 `index===0 && canReorderRows`（`DataViewTable.tsx:486-495`），按钮 24px `opacity:0`；**实测 hover 行后仍 `opacity:0`**（`metrics-extra.json`），因 `<tr>`（`:455-465`）没有 `data-drag-row`，CSS 规则 `[data-drag-row]:hover .sg-drag-handle`（`index.css:4792-4797`）只命中 `th`（`:603`）与列表行（`DataViewList.tsx:236`）。
  - 行手柄随 `canReorderRows`（`rows>1 && sort 空 && !groupBy`）出现/消失：分组截图 04 中待办行标题起点 12px，非分组任务行 40px（`alignment.task` L=40 vs `alignment.todo` 分组态 L=12）→ **切分组/排序时标题左缘跳动 28px**。
  - 列宽手柄：每个 `th` 右侧 8×34 竖条（实测 resizeHandles width 8 height 34），hover 才现 accent 细线，双击自适应/键盘 ←→ ±8/Shift 32/Enter ✔（`DataViewTable.tsx:640-654`）。
- 表格铺满/溢出：待办表 `tableW=870` vs 容器 `wrapClientW=1158` → `blankRight=289`（外框/表头底色满宽，列线/分组行止于 870，右侧空白），截图 13；剪藏 `tableW=1238 > 1158` → 横向溢出，`来源链接` 列被裁在容器外（截图 14），无渐隐/滚动提示；`DataViewTable.tsx:664-670` `style={{width: totalWidth, minWidth: totalWidth}}` 固定像素宽、无 `width:100%`。
- 日期截断：`metrics-extra.json → desktop.due = {text:"2026-12-29 18:00", clientW:125, scrollW:135, clipped:true}`；原因：`due_at` schema width 150（`todoSchema.ts:50`）− 左右 padding 24 = 126px，而 16 字符 tabular 14px 需 135px；`defaultColumnWidthOf` datetime 默认仅 128（`dataViewModel.ts:562-580`）；剪藏 `captured_at` width 140 同裁（截图 14）。违反 `design.md §24.5:1787`（date 禁止 `2026-03...` 截断）与 §4.3（长文本/日期需 tooltip；CSS 截断无 `title`，因 `fieldDisplay` 仅 JS 截断时给 `title`）。
- sticky 表头：`headers.position='static'`（实测 `stickyHeader=false`）；`[data-dataview-body]` 是唯一滚动容器（`DataView.tsx:219`），表头随内容滚走；Notion 数据库表 header 常驻。

### 4.2 与 Notion 数据库表的差距清单（交互 + 视觉）

| 约定（Notion 数据库表） | 现状 | 判定/根因 |
| --- | --- | --- |
| 文本/枚举/多选左对齐；数值/日期/金额/进度右对齐 tabular；复选框/操作居中；表头与单元格同对齐 | 单元格左右对齐基本正确（tabular 对）；表头因隐形手柄占位导致非首列 +29px，title 列 header 12 vs 行内 40（行手柄）；center 分支未实现；`th` 硬 text-left | **偏差**（P0，见 4.1） |
| 行高 32–36 紧凑；单元格左右 8–12 上下 6–8 | 36/34 header，6×12，compact 32/33 4×12 | ✔ 符合 |
| 列间 1px hairline | `border-line/40`、`/60` 半透明，截图几乎不可见 | **偏差**（弱化过甚，建议 `border-line/70` 或 hairline token） |
| 悬浮显示行手柄（左侧 gutter，不挤标题） | 行手柄在标题格内、hover 不显示（缺 `data-drag-row`）、仅首列且随分组/排序消失导致标题跳动 28px | **偏差**（P0） |
| 列头 hover 菜单（排序/筛选/隐藏/分组/字段配置入口） | 无；仅表头点击循环排序 + 右缘 8px 列宽柄；字段配置只在工具条 | **缺失**（P1） |
| 单元格单击/双击进入编辑（枚举/日期/文本） | 单击整行打开详情抽屉；双击单元格实测 `editable:false`，无 inline 编辑 | **缺失**（P1；若产品决定不做行内编辑需在规范写明） |
| 右键菜单（行/单元格：打开、复制、隐藏、分组、删除） | 无（实测 contextMenu=false）；仅视图标签支持右键 | **缺失**（P1） |
| 行选择复选框 + 全选 + 已选计数 + Ctrl/Cmd 多选 | 无（9 对象 `selectionCols=0`）；旧待办表的完成 checkbox 也已在 DataView 丢失 | **缺失**（P1，需与批量动作一起定 scope） |
| 「+ 新建行」行尾入口 | 无；仅页头「新建 → 模态」与底部 AI composer（§26.1 禁止页内内联输入） | **缺失**（P1，建议「+ 新建」行打开 ObjectFormModal，预填分组值，不违反 §26.1） |
| 分组折叠/展开 + 计数 | 分组行 32px 有计数，但无按钮/aria-expanded/点击无效 | **缺失**（P1） |
| 列排序入口 | 表头按钮点击循环（无→asc→desc→无）+ 排序面板；有 aria-sort ✔ | ✔（可加 hover 菜单入口） |
| 表头 sticky | `position: static`，滚动即走 | **缺失**（P1） |
| 密度切换 | 工具条 紧凑/标准，行高 32/36 ✔；移动端「标准」被裁（见 4.3） | ✔/移动端偏差 |
| 列宽拖拽 + 双击自适应 + 键盘 | 8px 手柄 + tooltip + 键盘/双击 ✔ | ✔ |
| 行/列拖拽实时落位 | 列重排/列宽/行排序/看板跨列均有 DropIndicator + 键盘 + aria-live ✔；**表格行拖拽因手柄不可见而实际不可发现**；画廊/时间线条目拖拽未实现（§24.12 遗留） | 部分缺失 |
| 搜索/筛选/排序/字段配置 | 工具条齐全；但筛选字段少（§2）、分组死（§3）、字段默认隐藏 | 部分缺失 |
| 列宽填满/超宽滚动提示 | 窄表右侧空白 289px；超宽无渐隐/提示 | **偏差**（P1） |
| 表头/单元格日期不截断 | 待办/剪藏日期列 ellipsis 截断 | **偏差**（P1） |
| 空值占位 `—` 同字号同对齐 | 占位符继承 14/400（忽略 size/kind），与 11/12 实值不一致 | **偏差**（P1） |

### 4.3 移动端表格降级实测

- `[data-dataview-table-cards]` 可见、`[data-dataview-table-grid]` 隐藏 ✔（`metrics.json → mobileTable`）；4 行卡片；卡片标题 14/500 + meta 12/400 + 右箭头（截图 25）。
- 工具条：`toolbarScrollW=384 > clientW=366`，`标准` 按钮右缘 393 > 390 被视口裁掉（`metrics-extra.json → mobileTodo.overflowControls`；截图 25/28 右侧「标…」截断）。
- 标签条：390px 下仅 `table/board` 完整可见，`gallery` 起被横向容器裁（`visibleInWrap:false`），需横滑或「全部视图」菜单（部分符合 §24.6 横滑，但无两端渐隐提示）。
- 分组：移动端表格卡片忽略 `view.groupBy`（分组下拉仍显示已选状态，卡片平铺）— 见 §3。
- 移动端抽屉 Sheet：labels 12/17/500、values 14/24/400、textarea 16/24（实测 `mobileSheet`，截图 29）✔；移动端全页 composer 16/26（见 §5）。

### 4.4 目标方案

**对齐与表格渲染（单一实现，建议在 `DataViewFieldCells.tsx` + `DataViewTable.tsx` 收敛）**

1. **统一对齐出口**：`FieldCell` 增加 `getCellAlign(def): { justify, textAlign, tabular }`（`left → justify-start/text-left`；`right → justify-end/text-right + tabular-nums`；`center → justify-center/text-center`）；`th` 去掉硬编码 `text-left`，表头 label 按钮用同一 `textAlign`（显式 `text-center` 分支）；`th` 根与 `td` 都设 `data-column-align`，`th` 不再以 `text-left` 覆盖。
2. **手柄不再挤占对齐流**：
   - 行首统一 **gutter**（24px，桌面；触控 40）：表头与每行同一列宽占位，用 `position:absolute` 悬在 gutter 内（`left:0`）或独立窄列；标题文本从统一起始位开始（表头与单元格 `contentLeft` 差值 ≤1px 作为验收断言）。
   - 行手柄恒可见于 hover/focus（`tr` 补 `data-drag-row`，或 CSS 改为 `[data-dataview-row]:hover .sg-drag-handle`）；且 `canReorderRows=false` 时 gutter 仍保留占位（不再让标题 x 在 12↔40 跳动），手柄仅置灰/隐藏。
   - 非首列表头：把列拖拽手柄从 `flex` 流移出为绝对定位（表头 hover gutter，不移动 label）；或统一预留 gutter，使 header label `left === cell content left`。
3. **占位符与字号**：`FieldDisplayBody` placeholder 分支按 `size` + `kind` 输出：title→`text-body font-medium`（占位符仅在空标题时降权）、cell 的 status/enum/priority→`text-meta font-medium`、tags→`text-tag`、numeric/date→`text-body tabular-nums`、meta→`text-meta`；占位色统一 `text-ink-muted/70`（或 token `--sg-ink-tertiary`），并跟随 wrapper 对齐。
4. **表宽与列宽**：
   - 表格 `width: max(100%, totalWidth)`（`minWidth: totalWidth`，`width: 100%`）让窄表铺满容器（标题/末列吃剩余宽度），或外框 `w-fit` 贴合表格；二选一（建议铺满，符合截图 01 视觉预期）。
   - 默认列宽：datetime/date 默认 ≥ `16 字符 × 8px + 24 padding + 8` ≈ 160–168（`defaultColumnWidthOf` 更新）；或 `white-space:nowrap` + 表头 disallow 截断 + `autoFit` 默认；日期禁止截断（`design.md §24.5`）；无法避免时加 `title={fullText}`（`fieldDisplay` 为 date/number 恒带 `title`）。
   - 超宽容器：显式渐隐/横向滚动提示（§24.8/P2-4 已有规范），或收紧默认列宽（例如 clip 8 列在 1440 可用 1158 内，需 ≤ 1158；可将 `source_url`/`site_name` 默认宽度/隐藏策略调整）。
   - 1px 列线用 `border-line/70` 或 `--sg-hairline`；行线 `border-line/70`。
5. **Sticky 表头**：`thead th { position: sticky; top: 0; z-index: 2; background: var(--sg-surface); }`（或 table 外层独立滚动容器）；确保阴影/底边 hairline；移动端不适用。
6. **交互补齐（按优先级）**：
   - **P0（本轮必修）**：行手柄 hover 可见 + gutter/表头对齐 + 分组折叠 + 日期不截断 + 移动端工具条不裁切（换行/横向滚动或隐藏密度到溢出菜单）。
   - **P1（本轮或下轮，需 owner 确认范围）**：
     - 单元格双击/单击进入 inline 编辑：对 `writable` 字段（enum/status/priority/date/text）弹出轻量编辑（复用 `ValueControl` / `DataViewFilterPanel` 控件），提交走 `schema.writeField` / `onMutate`；不可写字段单击仍打开详情；双击不触发 router/抽屉；键盘 Enter 编辑、Esc 取消。
     - 表头 hover 菜单：`列排序 ↑/↓`、`隐藏此列`、`按此列分组`、`字段配置…`、`自适应列宽`（复用现有回调，不新造状态）。
     - 右键菜单（`role="menu"`）：行/单元格/分组行/表头分别给「打开详情 / 复制值 / 隐藏列 / 按此列分组 / 排序 / 展开折叠分组」。
     - 行选择：新增可选 `selection` 复选框列（表头全选 indeterminate、行 checkbox、hover 显隐左侧 gutter、Shift 范围、Ctrl/Cmd 切换）；头部显示「已选 N / 共 M」+ 批量动作（先接现有删除/标签/状态动作；无批量动作时仅计数+清除）。是否默认开列由 §24.6/§31 规范定（建议默认关闭，字段配置/工具栏可开，避免再「默认给多」）。
     - 「+ 新建」行尾行：分组时带 `groupBy` 值预填；点击打开 `ObjectFormModal`（遵守 §26.1 不出现内联输入），空态已有引导。
   - **P2**：画廊/时间线卡片拖拽（§24.12 遗留）、时间线泳道、看板列拖拽重排。
7. **规范修订点**：
   - `design.md §4.3`：明确「表头 label 与单元格文字同起点（gutter 统一 24 / 表头手柄不占流）」「center 列（复选框/操作）实现」「空占位同字号」；
   - `design.md §4.2/§24.8`：列线透明度/sticky 表头/表宽铺满/日期列最小宽 160–168；
   - `design.md §24.6`：表头 hover 菜单、右键菜单、`+ 新建` 行（open modal）、选择列（可选模块）交互口径；
   - `design.md §24.7`：行/gutter 手柄显隐规则（`[data-dataview-row]:hover`）；分组/排序时 gutter 仍占位；
   - `design.md §24.8`：分组行折叠 `aria-expanded` + `collapsedGroups` 持久化；
   - `design.md §4.1`（Notion 对照）补齐「单元格 inline 编辑」「右键菜单」是否本产品采纳（若不采纳写明理由，避免下轮重复反馈）。

### 4.5 修复拆分

- **D1（单元格/表头对齐 + 占位符）**：`DataViewFieldCells.tsx`（FieldCell/align/placeholder/size）+ `DataViewTable.tsx`（th/td 对齐类、gutter、手柄显隐、sticky、宽度、日期列宽）— **与 B1（展示扩展）同文件，建议合并为一个表格核心 worker**。
- **D2（交互增强）**：`DataViewTable.tsx` + 新 `DataViewCellEditor.tsx` / `DataViewColumnMenu.tsx` / `DataViewContextMenu.tsx`（新增文件避免与 D1 冲突需 D1 先合并；或 D2 在 D1 之后串行）；`DataViewGroupRow` 折叠。
- **D3（移动端）**：`DataViewToolbar.tsx`（工具条 wrap/溢出菜单，与 C3 同文件 → C3+D3 由同一 worker）、`DataViewTable.tsx` 移动卡片分组（D1 之后）。
- **D4（验收）**：`verify-item144-align-cdp.mjs`：逐单元格（全对象全默认列+字段配置全开）断言 `header contentLeft === cell contentLeft`（≤1px）、`th/td` 同 align、全部字段 kind 的 align/text-align/tabular/placeholder 字号、行手柄 hover opacity=1、日期 `scrollWidth<=clientWidth`、表宽 `tableW===wrapClientW` 或可滚动提示、sticky header、行高/表头/padding/hairline；交互脚本覆盖 inline edit/右键/表头菜单/分组折叠/选择/新建行/移动端。

---

## 5. 字体统一未实现

> 口径：`design.md §21`（§21.1 六档 + 行高默认值、§21.2 行高规则、§21.3 场景登记、§21.4 Markdown、§21.5 跨场景统一、§21.6 复核、§21.7 禁止）。
> 实测方法：CDP 遍历可视页面全部含直接文本节点的元素，采集 `font-size/font-weight/line-height/letter-spacing/font-family`；结果 `metrics.json → typography.*`、`metrics-extra.json`。

### 5.1 现象复现与总体数据

- 实测 **没有** 任何页面的 computed `font-size` 越出 `{11,12,14,16,18,20}`（`badSize={}` 全页）；`font-weight` 全部 400/500/600（品牌 700 唯一，`badWeight={}`）；`letter-spacing` 除大写微标签 0.02em 外全 0（`badSpacing={}`）；字族统一 `Inter`（中文落系统黑体）✔。**所以字阶本身并非「不统一」的主要来源**。
- 但**行高与角色档位碎裂**（同一字号多种行高）：
  - 12px 实测行高出现：**17**（标准 meta/label）、**16.8**（日历星期 1.4 / 标签 1.05rem）、**16.2**（日历农历 1.35）、**14**（移动端 chip/badge，4 处）、**13.2**（日历休班 1.1）、**18**（Markdown 行内 code 1.5）、**19.5 / 20**（对象总览 2+2 处）、**17.6?** 不含（无）→ **7–8 种**；
  - 14px：**24**（标准）、**22.75**（AI 输入框 textarea `leading-relaxed`，桌面 full/bottom 实测 14/22.8/400）、**23.8**（Markdown p 1.7）；
  - 16px：**24**（标准）、**21.6**（日历年月 1.35）、**22.4**（Markdown h1 1.4）、**23.2**（h2 1.45）；
  - 18px：**24**（标准 token）、**21.6**（日历日期数字 1.2）；
  - 11px：**16.8**（`.sg-tag` 1.05rem，实测 note/抽屉/列表）、**15.2**（移动端 `.sg-tag` 0.95rem CSS）、**11**（`.sg-tag__mark` line-height 1）、**15.4**（`.sg-kbd` 1.4）——规范 11/14 一处未命中；
  - 20px：**28** ✔（页头）。
- 实测「同角色不同档」清单（`typography.*.roles/combos`）：
  - **卡片/条目标题**：对象总览卡标题实测 `16/24/500` ×20（`ObjectCard.tsx:243` `text-title font-medium`）vs DataView 表格/画廊/列表/看板标题 `14/24/500`（`DataViewFieldCells.tsx:146`）；旧笔记卡片 `16/600`（`NotesView` 旧）→ 新画廊 `14/500`；§21.3 对象总览规定「卡标题 14/500」→ 现状 16/500 违约。
  - **按钮**：页头主 CTA/次按钮 `14/24/500`（`designTokens.ts:237-244`）；工具条按钮 `12/17/500`（`DataViewToolbar.tsx:37,40`）；视图标签 `14/24/500`（`DataViewTabs.tsx:218`，标签高实测 38px 而非规范 36/40）；抽屉内次按钮/顶栏关闭 `12/17/500`；设置页按钮 `12/17/500`；移动底部 Tab `12/17/500` + label `leading-none`（`MobileTabBar.tsx:71`）；弹窗主 CTA `14`。同一「按钮」角色在 12 与 14 两档并存，且 12/500 不只用于 28px 紧凑按钮。
  - **标签/徽标/计数**：`.sg-tag` 11/500（行高 16.8）；状态/枚举/优先级单元格 12/500（`DataViewFieldCells.tsx:93,112`）；表头 12/600；计数 `sg-count` 12/17/500；工具条筛选徽标 11/500（`text-tag`）；表头标签 `text-meta` 12/600；同屏出现 11/12/14 三种且边界（哪些是 tag、哪些是 badge）不稳定。
  - **字段名/元信息**：右侧栏 label 12/17/500、value 14/24/400 ✔（实测 `drawerDetail`）；表格 meta 12/17/400 ✔；列表/画廊 meta 12/17；但 Markdown 代码 12/18、日历 meta 12/16.8/16.2/13.2、移动端 chip 12/14、对象总览 12/19.5/20。
  - **页面/文档标题**：对象页/设置/移动页头 `20/28/600` ✔；笔记内容页文档标题 input `text-display` 18/24/600（`ObjectWorkspace.tsx:1349`）✔；Markdown 内容 `h1` 16/22.4/600、`h2` 16/23.2/600、`h3/h4` 14/600（`index.css:1471-1490`）符合 §21.4 映射；但**同屏「文档主标题」16/22.4（若正文里写 `# 标题` 会与真正的 18/600 文档标题打架）**——实测 `noteContent.roles.pageTitle` 抓到的是 Markdown h1 16/22.4/600，见截图 22。
  - **AI 输入框**：桌面 `ScopeComposer` textarea `14px/22.75px/400`（`CaptureComposer.tsx:1403` `leading-relaxed`；镜像层 `:1265,1275,1291` 同）；移动端记录页 full 变体实测 `16/26/400`；而移动端搜索框 `16/24`、抽屉/Sheet textarea `16/24` → 同一「输入」角色三种行高（22.75 / 26 / 24）。
  - **日历**：`.sg-calendar__page-title 16/1.35(21.6)`、`daynum 18/1.2(21.6)`、`weekday 12/1.4(16.8)`、`lunar 12/1.35(16.2)`、`dayoff 12/1.1(13.2)`、`entry-title 14/1.5(21)`、`entry-meta 12/1.5(18)`（`index.css:639-670`、`Calendar.tsx`）；虽 §10.10 E 明确登记，但与 §21.1 行高默认值表冲突，且造成「12px 七八种行高」的观感。
- 静态/未覆盖页面残留（源码扫描 + 实测未命中的表面）：
  - `.sg-md .katex { font-size: 1.06em }`（`src/index.css:1652-1653`）→ 相对字号，违反 §21.5「禁止 em/rem」；14px 基准下 ≈14.84px，超出六档；`uiV3Tokens.test.ts:80-83` 显式 allowlist `'1.06em'` 放过；
  - `.sg-tag` 硬编码 `font-size: 11px; line-height: 1.05rem`（`index.css:898-913`，未走 `--text-tag` 11/14）与移动端媒体查询 `line-height: 0.95rem`（`:3318-3319`）→ **断点覆盖行高**（§21.5 #4 仅允许手机输入字号例外）；
  - `.sg-kbd` 11 / `--sg-leading-kbd:1.4` → 15.4px（`:882-895`、`:280`）；
  - `.sg-tag__mark` 11 / line-height 1（`:924-930`）；
  - `.markdown-body pre code` 12/1.6=19.2、`figcaption/.meta` 12/1.5=18、`h5/h6` 12/1.4=16.8 + uppercase（`:1526-1536,1560-1575`）；
  - 移动 `.sg-large-title--compact` 16/24（`:2829`）在滚动压缩时把页头 20 降为 16（与 §21.3「移动页头 20/600」并存；属既有设计，需在规范登记为唯一移动标题降档例外，否则验收冲突）；
  - 空占位 `—` 大小（`DataViewFieldCells.tsx:83-85`）使「值 11/12 / 空 14」在同一列跳动，是用户观感上「字段字体不一致」的直接来源之一。
  - 源码中还存在大量 `text-title`（16）用于列表行/卡片/弹层标题（`ObjectCard.tsx:243`、`ClipListRow.tsx:97`、`PendingReviewView.tsx:163`、`HomeDigestPanel.tsx:209`、`HeaderStrip.tsx:99`、`TrashView.tsx:148` 等），与 §21.3 列表/卡片标题 14/500 冲突；部分为旧组件/旧路径（ObjectTable/CardView/AppFlowyViewContent 等仍保留在仓库，虽不再被对象页引用，但测试/静态扫描/未来复用时是漂移源）。

### 5.2 为什么「看起来仍不统一」（根因）

1. **口径只约束字号，不约束行高**：§21.1 给每个字号一个默认行高，但各 CSS 模块（日历、Markdown、tag、kbd、composer）各自写 `line-height: 1.2/1.35/1.4/1.5/1.62`，同一字号在相邻区域视觉密度不同；验收 `FONT_SCAN` 只看 `fontSize`（见 §6），行高从未被断言。
2. **「同角色」没有落到组件 token**：卡片标题、按钮、标签/徽标、输入框在共享 token 表之外被各页面分别用 `text-title`/`text-body`/`text-label`/`text-meta` 拼装；例如对象总览卡标题 16/500，DataView 卡标题 14/500，弹窗/抽屉标题 16/600，列表行标题 14/500——在「列表→总览→看板/画廊」来回切换时同一语义角色跳档。
3. **断点/场景覆盖**：移动 `.sg-tag` 行高覆盖、移动 composer 与桌面不同行高、`.sg-large-title--compact` 标题降档；`text-strong sm:text-body`（16→14）类组合让同一输入框在不同视口/变体（full vs bottom）尺寸不同。
4. **占位符/空态未继承 token**：`FieldDisplayBody` 占位分支绕过 size 映射，导致 11/12/14 混排。
5. **硬编码/相对单位逃过测试 allowlist**：`.sg-tag` 11px、`.sg-kbd`、`.sg-md .katex 1.06em`、`.markdown-body` 自写行高。`uiV3Tokens.test.ts` 为这些留了白名单，于是违反 §21.5 的 em 字号从未被报。
6. **设计规范自身存在例外冲突**：§21.1 行高表 vs §10.10 E 日历行高表、§21.4 Markdown 行高/码/图注、§25 面板行高（12/17/1.4/1.5）三处并行；实现按章节各自为政；缺少「唯一行高映射表」和「例外白名单（按组件列出）」。
7. **字重语义粗**：全站 405 处 `font-medium`、129 处 `font-semibold`、25 处 `font-normal`；表头/分组标题 600、徽标 500、正文 400 基本对，但工具按钮（500）与表格主列（500）在 12/14 跨档时视觉重量不齐；`font-semibold` 与 `font-medium` 在「卡片标题」上并存（DataView 14/500 vs 旧卡片/对象总览 16/500/600）。

### 5.3 目标方案

**A. 行高唯一映射（把 §21.1 变成可执行断言）**

| Token | 字号/行高 | 允许例外（需在 §21.1 表登记） |
| --- | --- | --- |
| `--fs-11` tag | **11/14** | `.sg-tag__mark` 可用 11/1（仅装饰标记）；`.sg-kbd` 改 11/14（或 11/16 若需帽高，须登记）；移动端 tag **不得**覆盖行高 |
| `--fs-12` meta/label/code | **12/17** | 日历 weekday 12/1.4(16.8)、lunar 12/1.35(16.2)、dayoff 12/1.1(13.2)、entry-meta 12/1.5(18)、Markdown code 12/1.5(18)/pre 1.6(19.2)/figcaption 1.5(18)、h5/h6 若要保留需登记；其余全部 17 |
| `--fs-14` body | **14/24** | Markdown p 1.7(23.8 ≈24 可改为 24)、h3/h4 1.5/1.55（登记）；**AI 输入框必须 14/24**（去 `leading-relaxed`，`text-body` 已带 24；镜像层同步） |
| `--fs-16` title/section | **16/24** | Markdown h1 1.4/22.4、h2 1.45/23.2（登记）；日历年月 1.35/21.6（登记或改 24） |
| `--fs-18` display | **18/24** | 日历日期数字若保留 1.2/21.6 必须登记（或统一 24；1.2 会挤压圆形日期格，建议登记为日历唯一例外） |
| `--fs-20` hero | **20/28** | 无 |

- 清理写死行高：`.sg-tag` 改 `font-size: var(--text-tag); line-height: var(--text-tag--line-height)`，删除 `@media` 的 `.sg-tag{line-height:.95rem}`；`.sg-kbd` 用 `--text-tag`；`.sg-tag__mark` 登记；`.sg-md .katex` 改 `font-size: 1em`（或删除，继承正文 14）并从 `uiV3Tokens.test.ts` allowlist 移除 `1.06em`；Markdown 行高按 §21.4 明确保留的在 §21.1 例外表列出。
- 若坚持「全站无例外」：把日历 12 行高统一 17、16 统一 24、18 统一 24；Markdown 按 §21.4 已登记即保留。建议：日历行高是 §10.10 明确设计值 → **登记为行高例外**，不强行改视觉；但把非登记值（对象总览 12/19.5/20、移动 12/14、composer 22.75/26）消灭。

**B. 同角色统一（§21.3/§21.5 落地表）**

| 角色 | 统一值（全站唯一） | 现状需改点 |
| --- | --- | --- |
| 卡片/列表/看板/画廊/表格标题 | 14/24/500 `text-body font-medium text-ink` | 对象总览卡标题 `ObjectCard.tsx:243` 16/500 → 14/500；旧保留组件（ClipListRow/PendingReviewView/HomeDigestPanel/TrashView/AppFlowyViewContent/ObjectTable）标明 legacy 或改 14/500（若仍可达） |
| 页头/页标题 | 20/28/600；内容页文档标题 18/24/600 | 保持；Markdown `#` 16/600 在 §21.4 内，需文档明确「文档标题字段 18 vs 文内 h1 16」 |
| 区块/弹层标题 | 16/24/600（右侧栏/Modal/设置分组） | 保持（实测设置 h3 16/24/600 ✔）；弹窗标题核对 |
| 字段名 / label | 12/17/500 | 保持 |
| 字段值 / 正文 | 14/24/400 | 保持；空占位按字段 kind 与实值同档（改 `DataViewFieldCells.tsx:83-85`） |
| 表格表头 | 12/17/600（或 12/600/1.4=16.8，规范统一选一个：建议用 token 17 或显式 1.4 并全局一致） | `DataViewTable.tsx:584/606` 用 `text-label`（12/17/600）✔；§4.4 写 1.4 与 token 17 不一致 → 规范统一 |
| 标签胶囊 `.sg-tag` | 11/14/500 | 行高改 14；移除移动覆盖 |
| 徽标/状态/枚举（表格/卡片） | 12/17/500（或 12/600 徽标：`StatusBadge` 统一 500/600 取一） | 目前 status cell 12/500、badge 12/600 → 规范选一 |
| 计数/元信息 | 12/17/400/500 tabular | 保持；修 19.5/20、14 |
| 按钮：页头 CTA/次按钮（34/32 高） | 14/24/500 | 保持 |
| 按钮：工具条/标签条/面板紧凑（28 高） | 12/17/500 | 保持（但需核对所有 28 高按钮都 12；DPanel 32/34 高按钮若 12 改 14） |
| 按钮：行内操作/顶栏关闭（12/17/500） | 12/17/500 | 保持；抽屉/表格行内操作统一 |
| AI 输入框 | 桌面 14/24；手机 16/24（`text-strong leading-strong`）；placeholder 同 | `CaptureComposer.tsx:1291,1265,1275,1403` 去掉 `leading-relaxed` 改 `leading-body` / `leading-[var(--sg-leading-body)]`，移动 `text-strong` 自带 24（勿用 `leading-relaxed`）；full 与 bottom 变体同规则；镜像层同步 |
| 日历 | 按 §10.10 E（在 §21.1 登记行高例外） | 保持视觉；文档登记 |
| Markdown | 按 §21.4（在 §21.1 登记行高例外） | 修 katex；核 h5/h6 是否保留（建议去 uppercase/登记） |
| 移动 Page 标题 | 20/28/600（`sg-large-title--compact` 16/24 需在 §21.3 登记为滚动压缩例外） | 文档登记 |

**C. 规范修订点**

- `design.md §21.1` 增补「行高唯一映射 + 例外登记表」（日历/Markdown/装饰 mark）；把「字重只允许 400/500/600」与「标签 11/14」写明；将 §4.4 表头 `1.4` 与 token `17` 统一（二选一）。
- `design.md §21.3` 对象总览卡标题 14/500 与实现（16/500）对齐——建议按规范改实现；补充「输入框（AI composer / 搜索 / 抽屉 textarea）统一 14/24（手机 16/24）」；补「空占位与实值同档」。
- `design.md §21.5` 明确「禁止断点覆盖行高（不只字号）」；`§21.6` 复核规则增加：行高集合断言、同角色对照表、占位符字号、输入框 line-height；`FONT_SCAN` 升级为 `STYLE_SCAN`（见 §6）。
- `design.md §4.4/§10.10/§21.4` 交叉引用行高例外，消除「章节各自定行高」冲突。

### 5.4 修复拆分

- **E1（CSS/token，单文件）**：`src/index.css` — tag/kbd/mark/katex/移动 tag 行高、日历行高（保留+注释）、对象总览相关若在 CSS；`designTokens.ts`/`typography.ts` 若同步注释/断言。
- **E2（组件类名）**：`CaptureComposer.tsx`（leading）、`ObjectCard.tsx`（overview 卡标题）、`DataViewFieldCells.tsx`（占位符字号，与 D1 同文件 → D1+E2 合并）、`ObjectWorkspace.tsx`/`NoteBodyPanel`（标题档位核对）、其余 `text-title` 旧/可达组件逐一核对（可并行列文件）。
- **E3（测试/验收）**：`uiV3Tokens.test.ts` 去 `1.06em` 白名单 + 新增 CSS 行高断言；`verify-item132` 模式升级为 `verify-item144-typography-cdp.mjs`：全页面（含 calendar/settings/capture/drawer/markdown/overview/mobile）扫描 `fontSize/lineHeight/fontWeight/letterSpacing`，断言行高集合 ∈ 登记表、同角色映射、输入框、占位符、tag；字体截图归档。

---

## 6. 测试缺口与建议断言矩阵

### 6.1 为什么现有测试没拦住

| 问题 | 现有断言 | 为什么拦不住 |
| --- | --- | --- |
| 默认 6 视图 + 不可删 | `dataViewModel.test.ts:124-181`、`uiItem135.test.ts:376-378`、`uiItem139.test.ts:111-117`、CDP `builtinIds` 检查（`verify-item136-cdp.mjs:964`） | 断言方向相反：把「6 内置齐全」「内置不可删」当正确；没有「默认视图集 == §24.3」「笔记默认 list+gallery」「标签条数量」；测试数据用新键造旧偏好（`uiItem135.test.ts:395`），掩盖旧键失配。 |
| 字段丢失/隐藏/降级 | `uiItem135/136/137` 只断言 schema **包含**若干字段与选项；`uiItem134.test.ts:96-123` 只查 raw 值与出口 | 不断言「spec 字段 ⊆ schema ∪ filterOnly」「默认可见列集合快照」「旧列/筛选键迁移」「搜索命中集合」；没有「字段配置默认勾选态」断言；图标/徽标/tone 无断言。 |
| 分组无效 | `dataViewModel.test.ts:289-305` 只测 `groupRowsByField` 纯函数；`uiItem136/139` 把只读对象 `groupableFieldsOf===[]` 写进断言 | 无组件/CDP 断言「选 groupBy 后 table/list/gallery/board 渲染分组行/列」「各视图都支持或都禁用」「折叠」「移动端卡片分组」；反而把禁用根因锁死。 |
| 对齐 | `uiItem134.test.ts:108` 仅正则 `tabular-nums`；`:327` 反查 `tabular-nums text-label`；CDP 无单元格对齐扫描 | 无逐单元格 computed 断言；无「表头 label 左缘 == 单元格内容左缘」；无 `text-align` 一致性、center 分支、占位符字号、日期截断、表宽/overflow、sticky、hairline、行手柄 hover 可见性；`uiItem134.test.ts:148` 的 `/data-drag-row/` 正则在 DataViewTable 全文匹配到表头 `th`，**没验证 `<tr>`**（行手柄 bug 直接逃逸）。 |
| 字体 | CDP `FONT_SCAN`（`verify-item134/135/136/137-cdp.mjs`）只遍历 `fontSize`，`badCount` 仅认 6 档；`typography.test.ts`/`uiItem134.test.ts:323` 只扫字面量；`uiV3Tokens.test.ts:72-83` allowlist `1.06em`；`uiItem89` 正则约束部分文件 | 不断言行高/字重/同角色/占位符/输入框/断点覆盖；不扫日历/对象总览/抽屉详情/弹层/Markdown katex；测试名/注释仍写「13/22」「15/16px」等陈旧叙述；字体扫描未覆盖 capturer/移动 composer。 |

### 6.2 建议新增的严谨断言矩阵（单测层，node:test）

| 编号 | 断言 | 覆盖对象/场景 | 防的问题 |
| --- | --- | --- | --- |
| T1 默认视图集 | 每对象 `defaultViewsFor(schema).map(id)` 快照：todo/bill/event/contact/custom/idea/task/clip=`['table']`；note=`['list','gallery']`；media=`['gallery']`；`DataViewTabs` 渲染标签数 = 视图数（无多余 6 内置）；idea `graph` 是否在默认集按规范 | 10 对象 | §1 |
| T2 删除守卫 | `deleteView`：删默认视图允许；`views.length===1` 拒绝；删激活回退；内置不再特殊；自定义可删；reload 持久化（纯函数/状态钩子） | all | §1 |
| T3 迁移 | 输入旧 `data_views_v2`（6 内置、部分被改、active=list/card/grid）、旧 `shiguang_columns_*`（**真实旧键**）、旧 `shiguang_filters_*`（state/permission/kind/reviewed、中文笔记键）→ 断言：默认集收敛、被改视图保留且可删、未改未激活删除、active 映射正确、旧键顺序/隐藏/筛选保留（别名表）、重复迁移幂等 | 10 对象 | §1/§2 迁移 |
| T4 字段完整性 | ① 每对象 `specFields(schemaForm) \ {排除白名单}` ⊆ `schema.fields ∪ filterOnlyFields`；② `defaultHidden` 仅允许白名单且默认可见列快照；③ 字段配置默认态快照 | 10 对象 | §2 |
| T5 展示/搜索/筛选 | ① `searchTextOf`：每对象构造含产物名/日志/权限/key_points[1]/payload.text/数值/枚举的样本 → 断言命中（期望列表）；② `buildFilterFields` 每对象字段 label/type/options 快照（含待办 overdue 3 态或合并方案、event time_bucket）；③ `filterValueOf` 与 `fieldDisplay` 一致 | 10 对象 | §2 |
| T6 分组纯函数 | `groupableFieldsOf` 每对象快照（bill/event/contact/custom 非空；event 含 time_bucket；media 含 media_kind/review）；`boardDragWritable` 仅真正可写字段（todo 仅 status、media/clip 仅 review、bill 只读）；`groupRowsByField` 自由文本/枚举/空值/未知值；collapsedGroups 持久化 | 10 对象 | §3 |
| T7 对齐纯函数 | `fieldAlignOf/defaultAlignOf` 每 kind 表（left/right/center）；`alignClassOf` 返回的三元组（justify/textAlign/tabular）；placeholder 字号映射；列宽默认/自适应（datetime≥168） | 所有 kind | §4/§5 |
| T8 排版 token | ① CSS：`--fs-*` 仍 6 个；`font-size` 字面量仅允许 `11px`（tag）与无 `em/rem`（**删除 1.06em 白名单**）；② 禁止 `@media` 内 `font-size`/`line-height` 覆盖（除登记例外）；③ `.sg-tag` 用 `--text-tag`，行高=14；④ `.sg-kbd`/`.sg-tag__mark` token 化；⑤ TSX 行高类扫描：禁止 `leading-relaxed` 用于 `.sg-composer-textarea`；⑥ 同角色对照表：`ObjectCard` 卡标题==`DataViewFieldCells` 卡标题（14/500）；⑦ 按钮档位映射（按高度类断言字号）。 | 全仓 | §5 |

### 6.3 建议 CDP 实测清单（`scripts/verify-item144-*.mjs`，沿用现有隔离端口+临时数据目录模式）

1. **`verify-item144-viewset-cdp.mjs`**：清空态遍历 10 对象 → 断言标签集合快照、默认激活、标签高度 36–40、横向溢出与更多菜单；右键/菜单删除默认视图→至少 1 个守卫；新增 6 类型视图→删除；预置旧 `data_views_v2`（6 内置 + 改过的 board + active=list）与旧列/筛选键 → reload 断言迁移结果与 `shiguang_view_<urn>` 映射；截图默认集/删除禁用/迁移后。
2. **`verify-item144-fields-cdp.mjs`**：每对象断言（a）表格表头集合 == 期望默认可见列；（b）字段配置面板勾选态 == 期望；（c）开启全部字段后每字段 tier 渲染（无 `[object Object]`/raw/亿级截断）；（d）旧实现迁移的展示型字段：联系人 avatar/我/生日提示、笔记封面/Pin、待办 checkbox/子任务/删除线/逾期 tone、灵感 Pin、账单金额/日期、视觉月份分组/图标；（e）搜索矩阵：任务产物名/日志/权限、剪藏第 2 key_point、视觉 payload.text、自定义数值/枚举、各对象标题/正文全部命中；（f）筛选面板字段集合 ⊇ 旧 spec 可见字段（白名单除外）。
3. **`verify-item144-group-cdp.mjs`**：全对象×全视图（table/board/gallery/list/feed/timeline）分组矩阵：可用性/禁用态/可见说明/选项含 boardField；todo table/list/gallery 选状态 → 分组头+组数+计数；media gallery 选回看 → 2 组；event table 选时间分组/状态；bill/contact/custom 各分组字段；分组折叠/展开 + `aria-expanded` + reload；分组下移动卡片；看板只读不显手柄、可写字段跨列写回生效、todo 优先级拖拽无 effect（应禁用）；重载 `view.groupBy` 持久化；截图。
4. **`verify-item144-align-cdp.mjs`**：每对象默认视图逐单元格扫描（全字段开启后覆盖全 kind）：`th` 与对应 `td` 的 `data-column-align` 一致、`contentLeft` 差 ≤1px（左列）/右缘差 ≤1px（右列）、center 列居中；每 kind 的 fontSize/weight/lineHeight/tabular/placeholder 字号；行高 36/37、compact 32/33、表头 34、padding 6/12、hairline width/alpha、sticky header after scroll；表宽==容器宽（窄表）或出现滚动提示（宽表）；日期 `scrollWidth<=clientWidth` 与 `title`；行手柄 hover `opacity=1`、分组时 gutter 占位不跳动；交互：cell 双击 inline edit（或按规范确认不采纳）、右键菜单、表头 hover 菜单、group 折叠、选择列/全选/已选计数、+ 新建行打开 modal、移动端工具条无裁切/卡片分组。
5. **`verify-item144-typography-cdp.mjs`（升级 FONT_SCAN）**：遍历 10 对象页 + 抽屉 + 笔记内容页 + 日历 + 设置 + 记录页 + 全局面板/弹层 + 移动端（390）——断言：
   - `fontSize` ∈ {11,12,14,16,18,20}（保留）；
   - `fontWeight` ∈ {400,500,600}（品牌字标 700 白名单 1 处）；
   - `letterSpacing` ∈ {0, 0.02em 且 uppercase}；
   - **lineHeight** ∈ 按字号登记集合（11→14/11 mark；12→17 + 日历/Markdown 登记值；14→24 + Markdown 23.8；16→24 + Markdown/日历登记；18→24 + 日历 21.6；20→28）；任何未登记值 fail；
   - 同角色映射：卡标题=14/500、字段名=12/500、字段值=14/400、页标题 20/600、文档标题 18/600、按钮按高度档（28→12/500，32/34→14/500，40→12/500）、tag=11/14/500、输入框桌面 14/24 / 手机 16/24；
   - 占位符：空 `—` 与同列实值同 fontSize/lineHeight；
   - 扫描 `.sg-md .katex`（含数学样本）fontSize ∈ 六档；
   - 截图：各表面代表图（复用/补充 `docs/design/dataview-audit-v2-shots/`）。

### 6.4 测试基础设施建议

- 把 `FONT_SCAN` 抽为共享 `scripts/lib/styleScan.mjs`（不新依赖），供所有 verify 脚本复用，避免每份脚本复制导致只查 fontSize。
- 所有 CDP 探针必须**限定到可见的 `[data-dataview]` 根**（本次审计初版未限定被 App keep-alive 的隐藏对象页污染，出现跨对象表头串场；现有 verify 脚本用 `__q` 可见过滤，建议统一）。
- 单测使用**真实旧键/旧数据形态**构造迁移样例（禁止只造新键"理想数据"）；规范数值断言引用 `V3_*` token 双源校验。

---

## 7. 修复工作拆分与并行顺序（避免写域冲突）

```
阶段 0（先冻结契约，小步串行）
  0.1 设计规范修订文档（§4.3/§21/§24.3/§24.4/§24.6/§24.7/§24.8 行高例外/默认视图/搜索扩展/分组能力）
      —— 只改 docs/design/design.md（由规范 owner/单一 worker）
  0.2 types.ts 扩展冻结：ObjectViewSchema.defaultViews/defaultHidden 语义、
      renderTitleLeading/Badges/renderFieldAffix/searchText/writableFields、群组/折叠字段（如需）
      —— 单文件，纯函数 worker 与 schema worker 都依赖，必须先合

阶段 1（可并行 3 条线，写域互不重叠）
  线 A（纯函数）  dataViewModel.ts + viewConfig.ts + useDataViewPrefs.ts + dataViewModel.test.ts
                  = A1 默认集/迁移 + B2 搜索/筛选/别名 + C1 groupable/boardWritable/collapsedGroups + 纯函数测试
  线 B（Schema）  src/features/*/*Schema.ts（10 文件）+ 各 *Schema.test.ts
                  = A3 defaultViews/defaultHidden + B1 字段恢复/展示扩展注入（依赖 0.2）
  线 C（CSS/排版）src/index.css + designTokens.ts/typography.ts + 文本 token 测试
                  = E1 行高/tag/kbd/katex/媒体覆盖 + uiV3Tokens.test.ts
  ※ 线 A/B/C 文件零重叠，可同时开工；Lint/typecheck 以 0.2 冻结签名对齐。

阶段 2（UI 组件，按文件切分，依赖阶段 1 合并）
  线 D（表格核心）DataViewFieldCells.tsx + DataViewTable.tsx
                  = D1 对齐/gutter/占位符/表头同起点/手柄显隐/sticky/宽度/日期列宽 + E2 占位符 + B1 affix 消费
  线 E（分组视图）DataViewList.tsx / DataViewGallery.tsx / DataViewBoard.tsx / DataViewFeed.tsx / DataViewTimeline.tsx
                  = C2 分组渲染与折叠（每文件独立，可拆 3-4 个 worker 并行）
  线 F（工具条/标签/移动）DataViewToolbar.tsx + DataViewTabs.tsx
                  = A4 删除守卫 UI + C3 分组控件/提示 + D3 移动工具条溢出
  线 G（对象页注入）TodoView/NotesView/ContactView/MediaView/BillView/EventView/ClipView/GenericObjectView/TaskView/IdeaView
                  = B3 展示型字段/blobs/定制回调（依赖线 B 的 schema 字段与 0.2 接口）

阶段 3（交互增强 P1，依赖线 D 合并后）
  新文件：DataViewCellEditor.tsx / DataViewColumnMenu.tsx / DataViewContextMenu.tsx / DataViewSelection.tsx
  + DataViewTable.tsx 接线（单 worker 顺序做，避免与线 D 冲突）
  必要时拆：单元格编辑 / 表头菜单 / 右键菜单 / 选择列 四个独立小 PR（都改 DataViewTable 接线 → 串行合）

阶段 4（测试/验收，可与阶段 2/3 交错准备，最后统一跑）
  verify-item144-{viewset,fields,group,align,typography}-cdp.mjs + 共享 styleScan 库
  更新 uiItem134/135/136/137/139/140/141 旧断言（默认集/只读分组/表头枚举）与旧 metrics
  pnpm check 全绿 + 截图/metrics 归档
```

**冲突提示**：
- `dataViewModel.ts` 是 A/B/C 三块纯函数的公共写域，务必单 worker（或顺序 PR）完成，勿并行。
- `DataViewTable.tsx` 同时承接对齐、分组渲染、移动卡片、交互增强，建议「D1 表格核心」先合，D2/D3 后置串行。
- `captureComposer` / `index.css` 的排版修改与 DataView 无关，可最早开工（线 C）。
- 各对象页（线 G）只做薄注入，改动小；但它们依赖 schema 扩展签名与 B1 字段名，必须等 0.2/线 B 合并。

---

## 8. 附录

### 8.1 截图索引（`docs/design/dataview-audit-v2-shots/`）

| 文件 | 内容 |
| --- | --- |
| `01-todo-default-6-tabs.png` | 待办默认 6 标签（表格视图；标签/备注/更新时间不可见；日期列截断） |
| `02-note-default-6-tabs.png` | 笔记默认 6 标签（激活 table，非 list+gallery） |
| `03-media-default-gallery-6-tabs.png` | 视觉默认画廊 + 6 标签 |
| `04-todo-table-grouped-by-status.png` | 待办表格按状态分组成功（3 组）；分组行无折叠；表宽 870 留白；日期截断 |
| `05-todo-list-group-dead.png` | 待办列表：分组下拉仍为「状态」但无任何分组（死控件） |
| `06-todo-gallery-group-dead.png` | 待办画廊：同上 |
| `07-todo-board.png` / `08-todo-feed.png` / `09-todo-timeline.png` | 待办看板/动态/时间线（6 内置视图现状） |
| `10-media-gallery-group-dead.png` | 视觉默认画廊选「回看」无分组（死控件） |
| `11-media-table-grouped.png` | 视觉表格选回看才出现分组（对比） |
| `12-event-group-disabled.png` | 日程表格：分组下拉禁用（仅 hover title，无可见说明）；日期/列线淡；空占位列 |
| `13-todo-table-alignment.png` | 待办表格对齐/表头错位/表宽留白/日期截断 |
| `14-clip-table-alignment.png` | 剪藏 8 列横向溢出裁切（来源列被裁）+ 收藏于截断 |
| `15-bill-table-alignment.png` | 账单金额右对齐 tabular（对比） |
| `16-todo-field-config.png` | 字段配置：标签/备注/更新时间默认未勾选；字段宽输入；分组标记 |
| `17-todo-table-typography.png` | 待办表格字体（20/28/600 页头、12/17/600 表头、14/24/500 主列、12/17/500 状态） |
| `18-calendar-typography.png` | 日历（12px 多行高、18/21.6 日期数字、16/21.6 年月） |
| `19-settings-typography.png` | 设置页（20/28/600 页头、16/24/600 分组、12/17 按钮/描述） |
| `20-capture-composer.png` | 记录页 AI composer（14/22.75 输入框） |
| `21-todo-drawer-typography.png` | 待办详情抽屉（标签 11/16.8；字段名 12/17/500；值 14/24/400；title 16/24） |
| `22-note-content-markdown.png` | 笔记内容页 Markdown（h1 16/22.4、h2 16/23.2、p 14/23.8、code 12/18） |
| `23-objects-overview.png` | 对象总览（卡标题 16/24/500 与 DataView 14/500 不一致；12/19.5/20 行高） |
| `24-mobile-capture-composer.png` | 移动端旧记录页截图（对象总览；历史保留） |
| `25-mobile-todo-cards.png` | 移动待办卡片 + 工具条「标准」被裁 + 标签条仅前 2.5 可见 |
| `26-todo-table-no-group.png` | 待办表格清除分组（行手柄/对齐对比） |
| `27-mobile-capture-composer.png` | 移动端记录页 AI composer（16/26 输入框） |
| `28-mobile-todo-toolbar.png` | 移动端待办工具栏溢出（标准按钮右缘 393>390） |
| `29-mobile-drawer-sheet.png` | 移动 Sheet 字段行（label 12/17/500、value 14/24/400、textarea 16/24） |

> 实测原始数据：`metrics.json`（viewsByObject/group/deletions/alignment/typography/interactions/mobileTable）、`metrics-extra.json`（表宽/日期截断/行手柄/分组行/桌面与移动 composer/工具栏溢出/Sheet）。

### 8.2 规范修订点汇总（供后续落库，本报告不改）

1. §24.4/§24.6/§24.3：默认视图集按对象（note list+gallery、media gallery、其余 table）；默认视图可删且至少留 1；旧 6 内置迁移保留规则；旧 `shiguang_view` 映射；graph 是否占标签。
2. §24.5/§24.4：schema 展示扩展（`renderTitleLeading/Badges/renderFieldAffix/searchText` 或等价 `FieldDisplay` 扩展）；搜索覆盖全部字段+补充；`filterOnlyFields` 可作分组；`defaultHidden` 作用于所有默认视图。
3. §24.3/§24.13/§24.7：分组能力 ≠ 可写能力；只读对象可分组；`time_bucket` 等派生 enum 可分组；看板跨列仅限 `writeField` 支持字段（`writableFields`）；feed 不支持分组需隐藏/提示；timeline 泳道实现或禁用。
4. §4.3/§4.2/§24.8：表头/单元格同起点（gutter 统一 24、表头手柄不占流）；center 列实现；空占位同字号同对齐；列线透明度、sticky 表头、表宽铺满/超宽滚动提示、日期列最小宽 160–168 与禁止截断；分组行折叠 `aria-expanded` + `collapsedGroups`。
5. §24.6/§4.1：表头 hover 菜单、单元格 inline 编辑、右键菜单、选择列（可选）、`+ 新建` 行（open ObjectFormModal，不违反 §26.1）；明确是否采纳，避免再次反馈。
6. §21.1/§21.3/§21.4/§21.5/§21.6：行高唯一映射 + 例外登记表（日历/Markdown/mark）；标签 11/14 且禁断点覆盖行高；composer 14/24（手机 16/24）；占位符同档；对象总览卡标题 14/500；按钮按高度档统一；表头行高 17 vs 1.4 统一；`uiV3Tokens` 移除 `1.06em` 白名单；FONT_SCAN 升级为含行高/字重/字距/同角色的扫描。

### 8.3 复现脚本与数据说明

- 临时探针脚本位于 OS 临时目录（未提交）：`%TEMP%/sg-dataview-audit.mjs`（主探针，产出 `metrics.json` + 截图 01–25）、`%TEMP%/sg-dataview-audit2.mjs`（补充探针，产出 `metrics-extra.json` + 截图 26–29）。脚本内部自行 `spawn node server.js`（独立随机端口 + `mkdtemp` 数据目录 + `seed-item112/140` + 审计补充对象），不访问 3000 端口与 `~/.shiguang/data`。
- 为运行隔离实例执行 `pnpm build`（生成 gitignored `dist/` 与 `server.js`）；未修改任何跟踪源码/测试/规范/配置，未 commit/push。
- `data_views_v2` / `shiguang_columns_*` 迁移相关的旧键对照来自 `git show 1fa6bba:` 读取（非当前工作区）；切换其他基线时行号可能漂移。
