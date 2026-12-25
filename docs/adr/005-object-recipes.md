# ADR-005：对象内核、固定对象与用户自定义对象

- 状态：Accepted
- 日期：2026-12-24
- 关联：ADR-001（分层）、ADR-002（数据契约）、ADR-003（检索）、ADR-004（AI 接管）、`docs/schema-inventory.md`、`docs/object-ui-contract.md`

## 1. 决策

**不采用纯组合式，也不采用纯特例化；采用「统一内核 + 固定内置对象（共享模块拼装 + 少量专属交互）+ 用户自定义对象（声明式配方 + 通用对象页）」。**

- 固定内置对象：待办 / 笔记 / 视觉 / 灵感 / 任务 / 剪藏 / **账单（新增）**，共 7 个（第二波扩展 event / contact 至 9 个，见 §7），提供精心打磨的专属体验
- 用户自定义对象：用户选择字段类型、视图、能力后生成新 spec，存入本地 `custom_specs`，由通用对象页渲染，无需写代码

两者共享同一 envelope、SyncOp/HLC、作用域输入体系、倒排检索、操作留痕与引用关系。

## 2. 为什么这样决策（代码事实）

### 2.1 纯组合式不可行
六对象的交互差异是本质性的：待办的时间分组/自然语言改期、笔记的两态正文/悬浮目录/KaTeX+Mermaid、视觉的灯箱/OCR、灵感的卡片流/成熟度阶梯、任务的授权门禁/日志时间线、剪藏的摘录块/导出。强行塞入通用组合器会退化为大量条件分支且体验拉平。

### 2.2 纯特例化不必要
仓库已有通用底座：
- `SchemaPayloadForm` / `SchemaFieldEditor` / `schemaForm.ts`：按 schema 字段类型自动渲染的通用表单引擎
- `packages/core/src/spec-registry.ts`：`registerSpec()` 是运行时可注册的 Map（目前仅启动时导入 6 份 JSON）
- `src/components/shared/`：11 个共享视图组件；`DesignTypeScale` / `--sg-*` 设计令牌
- `search-config.ts`：per-object 权重覆盖 + 默认兜底，新 spec 无需配置即可检索
- `envelope.v1.json`：只增不减、未知字段透传、未知 spec 只读降级

### 2.3 当前阻碍自定义对象的硬编码
| 位置 | 现状 | 改造 |
|---|---|---|
| `src/App.tsx` `OBJECT_VIEW_SPEC` / `SPEC_FILTERS` / `NAV_ITEMS` | 6 类写死 | 从 `listSpecs()` 派生内置 + 自定义 |
| `src/components/shared/ScopeSelector.tsx` `SCOPE_SPEC_URNS` | 6 类写死 | 同上 |
| `src/design/statusSemantics.ts` `STATUS_SEMANTICS` | 6 类写死 | 自定义 spec 走默认中性语义 |
| IndexedDB | 无自定义 spec 存储 | 新增 `custom_specs` store（DB v5，向后兼容） |

## 3. 账单对象（bill.v1.json，第 7 个内置对象）

**定位**：记账与订阅账号付费提醒。

**字段配方**（只增不减、遵循 envelope 与 `title` 约定）：
| 字段 | 类型 | merge | 说明 |
|---|---|---|---|
| title | string | lww | 账单/订阅名称（必填） |
| amount | number | lww | 金额（必填，>=0） |
| currency | string | lww | 币种，默认 CNY |
| billing_cycle | enum(one_time,monthly,quarterly,yearly,custom) | lww | 计费周期 |
| due_at | string\|null | lww | 下次扣款日（无时区 `YYYY-MM-DD`，唯一 date-only 字段） |
| paid_at | string\|null | lww | 最近一次支付时间 |
| status | enum(unpaid,paid,overdue,cancelled) | lww | 状态 |
| category | string | lww | 分类（软件订阅/房租/会员…） |
| account | string | lww | 付费账号/支付方式 |
| merchant | string | lww | 商户 |
| auto_renew | boolean | lww | 自动续费 |
| recurrence | string\|null | lww | 重复规则（复用 todo 语义） |
| reminder_at | string\|null | lww | 付费提醒（复用时间调度能力） |
| notes | string | crdt | 备注 |

**视图组合**（由共享模块拼装）：列表（按 due_at 排序、金额右对齐、即将扣款高亮）+ 日历（扣款日落格）+ 统计（本月支出、分类占比、未来 7 天待扣、订阅年化成本）。

**能力**：复用时间调度/提醒/周期、引用/双链、作用域输入、留痕；新增「标记已付 → 按 billing_cycle 推算下次 due_at」与金额聚合统计模块。

## 4. 用户自定义对象（最小闭环）

1. **创建向导**（设置页或对象管理）：输入对象名称、选择字段类型（文本/数值/金额/日期/枚举/布尔/列表/正文/附件引用）、选择视图（列表/日历/表格）、可选状态字段 → 生成 `SpecDefinition`（`urn:shiguang:object:custom:<id>:1`）并写入 `custom_specs`
2. **运行时注册**：启动时读取 `custom_specs` 调用 `registerSpec()`
3. **通用对象页**：`GenericObjectView` = `ObjectPageHeader` + `ViewSwitcher`（列表 / 表格 / 日历，按字段类型自动决定列）+ `ObjectCard` 通用卡片；详情复用 `SchemaPayloadForm`
4. **全链路等价**：自定义对象自动纳入左侧导航、ScopeSelector 多选范围、类型页作用域输入、倒排检索（默认权重）、操作留痕、备份导出

## 5. 约束

- 自定义 spec 只增不减、不得冒用内置 `spec_urn`、不引入新依赖
- 通用视图不追求内置对象的定制视觉；如需升级为内置对象，再按对象专属目录特例化
- 固定对象仍按 `docs/object-ui-contract.md` 的文件所有权开发；本 ADR 只要求把「清单派生」交点从硬编码迁到 registry

---

## 6. 实施状态（ADR-005 定稿仲裁版 · 2026-12-24）

> 本节记录三模型评审仲裁（glm-5.4 产品 / glm-5.3 企业质量 / sub-free 架构与数据契约）后的实施结果，取代前文与本节冲突的段落。

### 6.1 已实现

**P0 编译修复与接线**
- `App.tsx` 补齐 `handleMarkBillPaid` / `handleQuickCreateBill` 与 `SettingsView` 三 prop（customSpecs / onCreateCustomSpec / onDeleteCustomSpec）；删除未使用 import；`NavView` / `ObjectView` 恢复字面量联合类型（自定义视图用 `custom:${string}` 模板字面量保留补全；侧边栏命令 id `custom-create` 已随二级菜单改造删除，自定义对象创建入口移至设置页）

**P0 数据契约（账单）**
- `currency` 落 `default: "CNY"`；统计按币种分组（`billStats.ts`），禁止跨币种相加。
- `due_at` 统一存无时区 `YYYY-MM-DD`（schema `format: 'date'`），`parseBillDate` 将 date-only 解析为本地日期。
- `amount` 补 `minimum: 0`、`multipleOf: 0.01`；`SchemaFieldEditor` 数字/金额/日期清空一律写 `null` 不写 `undefined`。
- `mark_paid` 以上一次 `due_at` 为锚点推算下次；月末锚定（上月末→本月末）修复 1/31→2/28→3/28 漂移（现在为 1/31→2/28→**3/31**）；补记时逐周期追平到未来；单次 patch 原子写（新增 `ScopeActionContext.patchObjectFields`，合并原 scopeHandler 三次 patch 为一次读/写/刷新）。
- 删 `billing_cycle=custom` 枚举值；`schema_version` 保持 1.0.0（草案未发布）。
- 账单字段收敛：删 `recurrence` / `merchant` / `paid_at`（paid_at 由 OpLog 留痕替代，「本月已付」从 status=paid 操作派生）；`status` 只存 unpaid/paid/cancelled，**overdue 由 due_at 派生不落库**（已付的周期账单到期后重新派生为逾期）；`reminder_at` 为到期/续费提醒时刻（ISO 8601 带时区）；`due_at` 为无时区日期。

**P0 Must fix ×3**
1. `server.ts` 默认绑定 `127.0.0.1`（`HOST` 环境变量可覆盖）；`server/ai/app.ts` 增简单 Origin 白名单校验（本机回环 / 同 Host / `APP_URL`），跨站请求 403 `forbidden`，含单测。
2. `importBundle`：新增 `packages/core/src/spec-validation.ts` 的 `validateImportBundle`——结构校验 + `spec_urn` 形状合法性 + 逐对象 `validateObjectPayload` 必填校验 + **拒绝空 objects**（旧实现会经 `rebuildAll([])` 清空检索索引）；校验失败整体拒绝，绝不写 store；合法/畸形两单测齐全。
3. AI 接管 E2E（`server/ai/pipeline.test.ts`）：真实 AI 端点 + fixture 快照（不 mock AI 响应），端点不可达显式 `t.skip`；五场景齐全——① 原件落库 ② 幂等 ③ targetObjectId 合并 ④ 锁不覆盖 ⑤ 失败原文保留。

**P1 自定义对象收紧**
- 注册闸门 `validateCustomSpecRow`：URN `^urn:shiguang:object:custom:[a-z0-9-]+:1$`、非内置 URN、properties 与 merge_rules 双向全覆盖、字段数 ≤32、标题 ≤40 字；不合格行隔离记录（结构化 console.warn）不注册。
- `ExportBundle` 增 `custom_specs?`（向后兼容）；`importBundle` 校验后入库注册、`resetAll` 清空并同步注销；启动/导入/重置统一走 `syncCustomSpecsFromRepo`。
- spec 创建/删除后重建受影响对象 SearchDoc（未知 spec 只读降级投影）；删除有存量的定义需面板二次确认，删除后强制离开对应视图。
- 硬编码清单统一派生：`ActivityTimelineView` 类型筛选从 `listSpecs()` 派生；`shiguang_last_view` / `shiguang_spec_filter` 白名单改 registry 成员校验（`isValidSavedNavView` / `isValidSpecFilterValue` + 覆盖测试），失效视图自动回「全部对象」；custom spec 判断均要求 registry 成员资格。
- 自定义字段类型收敛为 text/number/money/date/enum/boolean 六类；文本/枚举进 body_fields，数值/金额/日期/布尔仅 facet_fields；生成器强制 ≤31 业务字段（+title=32）与 ≤40 字标题。
- AI prompt 允许清单补 bill（含账单字段约束与禁项）；自定义对象经输入框创建走通用 triage——`buildScopeHint` 注入确切 `spec_urn`，客户端按 schema 校验后写入。

**P1 产品收敛**
- 删 `BillView` 日历（约 180 行）；统计改页头三行（本月已付 / 未来 7 天待扣 / 年化）；第一版提醒为应用内待扣横幅（未来 7 天 + 逾期），不做系统推送；`now` 不冻结。
- 自定义创建入口：设置页「新建对象 · 自定义对象配方」面板（`CustomObjectPanel` 内嵌 `CustomSpecForm`，原侧边栏向导模态 `CustomSpecCreateModal` 已删除）；侧边栏改为二级菜单——一级「对象」（= 全部对象页，带 chevron 可展开/收起）+ 7 内置与自定义对象类型子项（结构由 `buildSidebarNavSkeleton` 纯函数派生）。
- 砍 `src/components/modules/` 反向依赖（模块迁入 `src/features/bill/`，目录删除）；砍未被消费的 bill events 声明（`events` 改为可选）；删 `resolveStatusField` 死代码。

**P2 技术文档**
- `README.md`（新建）、`CHANGELOG.md`（新建）、本节实施状态、`docs/schema-inventory.md`（bill 行 + custom spec 注册机制）、`docs/schema-contract.md`（自定义 spec 生成约束）、`docs/api-contract.md`（prompt 允许清单 + E2E 场景 + `forbidden` 码 + HOST）、`docs/object-ui-contract.md`（bill/custom/modules 所有权）、DB v4→v5 升级与回滚限制（见 README §数据库）。

### 6.2 已裁决砍除（不实现）

- 账单日历视图（180 行无增量价值）；`recurrence` / `merchant` / `paid_at` 字段；`billing_cycle=custom`；`bill.paid` / `bill.due_approaching` 事件声明（无消费者）；自定义向导的视图/能力选择；字段类型 textarea / markdown / stringList / blob_ref；系统级付费推送。

### 6.3 已知限制（记录，不阻塞）

- 月末锚定语义：非月末日期经短月钳制后会落在本月末（如 1/30 → 2/28 → 3/31）；若需严格保留「30 号」语义，需要 schema 增加原始日字段，本版不做。
- 「本月已付」按 OpLog 留痕派生，金额取对象当前值；若当月内改过金额，历史口径以当前金额计。
- `specFilter` 的自定义 URN 在启动时按形状乐观接受，registry 同步后失效即回「全部」——刷新后首次渲染瞬间可能出现一次筛选回落。

---

## 7. 新增内置对象（event / contact，已接入）

> 状态：**已接线（第二波，2026-12-25）**。`event.v1.json` / `contact.v1.json` 已注册进 `listSpecs()`（内置对象从 7 个扩到 9 个），并完成导航 / 专属视图（EventView / ContactView）/ 通用详情 / 作用域输入与确定性命令 / AI 分流 prompt / 检索权重 / 默认填充 / 状态语义 / 生日纪念日派生提醒（`deriveContactReminderAt`）接入。

### 7.1 定位与边界

| 对象 | 定位 | 与现有对象边界 |
|---|---|---|
| **日程 / 事件（event）** | 带时间区间（`start_at` / `end_at`，支持 `all_day`）、地点、重复规则、参与人与日历视图的日程 / 事件 | 不是 todo：todo 是「要完成的事」，只有一个 `due_at` 截止点；event 是「发生在一段时间里的事」，有区间 + 日历 + 参与人。不是 task：event 不是 AI 异步执行工作流。不是 bill：不负责扣款周期推算，仅复用 `recurrence` 语义 |
| **联系人（contact）** | 人物 / 机构档案：联系方式、关系分类、生日与纪念日 | 不是 task.requested_by（那只是发起人字符串）；event 的参与人通过 `relations` store 的 `attendee` 关系指向 contact 的 `object_id`，**不在 payload 存 `attendee_ids` 数组**。生日 / 纪念日不另建对象、不建 todo，只作为联系人属性 + 派生提醒（参考 bill 的 `due_at` / `reminder_at` 模式） |

两个对象共享统一内核：信封、`SyncOp`/HLC、作用域输入、倒排检索、操作留痕、引用关系；统一 `title`、`content`（crdt）、`status`（lww）、`*_at`、`reminder_at`、`location`、`key_points`、`media_refs`、`captured_at`、`reviewed_at`、`tags`（信封）、`relations`（store）。

### 7.2 日程 / 事件 `event.v1.json`

- `spec_urn`：`urn:shiguang:object:event:1`，`schema_version`：`1.0.0`，标题「日程」。
- 必填：`title`、`start_at`。
- 字段配方（14 属性，只增不减、遵循 envelope 与统一核心字段命名）：

| 字段 | 类型 | merge | 说明 |
|---|---|---|---|
| `title` | string（必填） | lww | 日程 / 事件名称 |
| `content` | string | crdt | 描述 / 议程（Markdown，可选） |
| `status` | enum(`scheduled`/`in_progress`/`done`/`cancelled`)，默认 `scheduled` | lww | 日程状态 |
| `priority` | enum(`low`/`normal`/`high`/`urgent`)，默认 `normal` | lww | 核心可选优先级 |
| `start_at` | string（必填，ISO 8601 带时区） | lww | 开始时间；`all_day=true` 时取开始日当地 00:00:00 |
| `end_at` | string\|null（ISO 8601 带时区） | lww | 结束时间；区间 `[start_at, end_at)`；`all_day=true` 时取结束日次日当地 00:00:00，`null` 表示同日结束 |
| `all_day` | boolean，默认 `false` | lww | 是否全天 |
| `location` | string\|null | lww | 地点（自由文本） |
| `reminder_at` | string\|null（ISO 8601 带时区） | lww | 提醒时间 |
| `recurrence` | string\|null | lww | 重复规则（复用 todo 语义：RFC3339 间隔如 `P1W`，或自然语言如 每天 / 每周一） |
| `captured_at` | string\|null（ISO 8601 带时区） | lww | 采集 / 创建时间；缺省回退信封 `created_at` |
| `reviewed_at` | string\|null（ISO 8601 带时区） | lww | 回看时间 |
| `key_points` | list\<string\> | append | 要点 / 议程条目 |
| `media_refs` | list\<string\>（blob_id） | append | 附件引用 |

- **参与人**：走 `relations` store，新增关系 `kind: 'attendee'`（**统一约定：`src_id` = event 的 `object_id`，`dst_id` = contact 的 `object_id`**；在接线阶段给 `RelationKind` 追加 `attendee` 为纯 additive 变更）；schema 不声明 `attendee_ids`，不写 payload。参与者增删由 human 写入 / `deleteRelation` 删除，UI 约定见 §7.7。
- `search_index`：`title_field: title`；`body_fields: [content, key_points, location, recurrence]`；`facet_fields: [status, priority, start_at, all_day]`；`media_refs_field: media_refs`。
- **差异化交互**：日历视图（按月/周网格落格，按 `start_at`/`end_at` 跨天铺条）+ 列表视图；**上午 / 下午时段**由 `start_at` 的本地时间派生分组（不落库）；**「全天」**由 `all_day` 标识并在日历顶部横条展示。
- `actions`：`mark_done`（标记完成，sync/local_write）、`reschedule`（改期，sync/local_write）；`events` 暂不声明（遵循 ADR-005 §6.2 未被消费的声明砍除）。

### 7.3 联系人 `contact.v1.json`

- `spec_urn`：`urn:shiguang:object:contact:1`，`schema_version`：`1.0.0`，标题「联系人」。
- 必填：`title`。
- 字段配方（14 属性）：

| 字段 | 类型 | merge | 说明 |
|---|---|---|---|
| `title` | string（必填） | lww | 姓名 / 称呼 |
| `summary` | string | lww | 一句话关系简介 / 摘要 |
| `content` | string | crdt | 备注 / 简介（Markdown，可选） |
| `status` | enum(`active`/`archived`)，默认 `active` | lww | 活跃 / 已归档（统一核心 `status`） |
| `category` | string | lww | 关系分类（自由文本：家人 / 朋友 / 同事 / 医生 / 服务商 …；可叠加信封 `tags`） |
| `phone` | string\|null | lww | 电话（主号码） |
| `email` | string\|null | lww | 邮箱 |
| `organization` | string\|null | lww | 公司 / 机构 / 组织 |
| `location` | string\|null | lww | 所在地 / 城市（自由文本） |
| `birthday` | string\|null，`format: date`（`YYYY-MM-DD`） | lww | 生日（date-only；每年按 `MM-DD` 重复） |
| `anniversaries` | array\<{label:string, date:string(format date)}\> | **lww** | 纪念日列表（结婚纪念日 / 相识纪念日等）；整组替换，避免 `append` 并集导致改日期重复或已删纪念日复活 |
| `reminder_at` | string\|null（ISO 8601 带时区） | lww | 生日 / 纪念日派生提醒时刻（最近一次的下一个未来 `MM-DD` 当地 09:00:00）或手工提醒 |
| `media_refs` | list\<string\>（blob_id） | append | 头像 / 名片附件引用 |
| `key_points` | list\<string\> | append | 关键信息 / 沟通要点 |

- `search_index`：`title_field: title`；`body_fields: [content, summary, key_points, category, organization, location, phone, email, anniversaries[].label]`；`facet_fields: [status, category, organization, birthday]`；`media_refs_field: media_refs`。
- `actions`：`set_status`（切换活跃/归档，sync/local_write）；`events` 暂不声明。

### 7.4 生日 / 纪念日派生提醒规则（移植到联系人）

- **数据**：`birthday`（单个 `YYYY-MM-DD`）与 `anniversaries[]`（`{label, date}`，`date` 为 `YYYY-MM-DD`）都是联系人属性，均为「每年重复」语义；**不新建对象、不生成 todo**。
- **date-only 契约**：两者使用无时区 `YYYY-MM-DD`（`format: 'date'`）；这是继 `bill.due_at` 之后新增的 date-only 字段，schema 文档中的「唯一 date-only 例外」改为「date-only 白名单：`bill.due_at`、`contact.birthday`、`contact.anniversaries[].date`」。年份未知时 UI 可存占位年份（如 `1900-MM-DD`）并在展示层标注「仅记月日」，schema 不放宽为 `--MM-DD`。平年遇到 `02-29` 时按当年 `02-28` 处理。
- **下一次发生日**：按本地时区取所有生日 / 纪念日的 `MM-DD`，计算「下一个未来日期」`next`：今年该月日的当地 09:00 > 当前时间则取今年，否则取明年；多项取最近的一项。
- **派生 `reminder_at`**：写入/刷新为 `next` 当天当地 `09:00:00` 的带时区 ISO 8601（如 `2027-03-08T09:00:00+08:00`），由提醒派生器以 lww 写入；当 `birthday` / `anniversaries` 变化、或旧值已过期时重新派生，不覆盖用户显式设置且尚未到期的提醒（手工提醒优先）。
- **展示**：应用内待办横幅在到期前 **7 天**（`[next - 7d, next]`，含当天）展示（文案「距离生日/纪念日还有 N 天」），沿用 bill「应用内待扣横幅」模式，不做系统推送（系统推送为后续能力）。
- **边界**：`overdue` / `approaching` 均由日期派生不落库；不向 todo/task 写入记录，不在 payload 存派生状态。

### 7.5 实施待办（第二波接线已全部完成，以下为原工单清单）

1. **注册与类型**：`packages/core/src/spec-registry.ts` 导入并 `registerSpec` 两个新 spec；`types.ts` 的 `SPEC_URNS` 增 `EVENT` / `CONTACT`，新增 `EventPayload` / `ContactPayload`，`RelationKind` 增 `attendee`（同步 `object-references` 校验与单测）。
2. **默认填充与状态语义**：`src/utils/schemaForm.ts`（`objectDefaults.ts` 的 `applySpecCreationDefaults`、`BUILTIN_SPEC_URNS`）补齐新对象默认值（event：`status=scheduled`、`priority=normal`、`all_day=false`、可空字段 null、数组 []；contact：`status=active`、可空字段 null、数组 []）；`src/design/statusSemantics.ts` 增 event/contact 中文标签与色调。
3. **检索**：`packages/core/src/search-config.ts` 增两对象字段权重/标签并同步 `search-config.test.ts` 守卫；确认 `anniversaries[].label` 数组投影与 `all_day` facet 落 SearchDoc。
4. **AI 与作用域**：`server/ai/prompt.ts` 允许清单与字段约束（event 时间区间/all_day/关系、contact 生日/纪念日 date-only）、`buildScopeHint`、`ScopeSelector` 的 `SCOPE_SPEC_URNS`、对应 `scopeHandler` 的创建/编辑/状态动作（event `mark_done`/`reschedule`、contact `set_status`）。
5. **视图与导航**：`src/App.tsx` 的 `NavView` / `ObjectView` / `OBJECT_VIEW_SPEC` / `SPEC_FILTERS` / `NAV_ITEMS` 增两对象；新建 `src/features/event/`（日历视图 + 列表视图：全天横条、上午/下午分组、跨天区间）与 `src/features/contact/`（列表 + 详情：联系方式、关系标签、生日/纪念日、参与日程时间线）。
6. **关系与派生提醒**：实现 event↔contact 的 `attendee` 关系写入与展示；实现 7.4 的生日/纪念日派生器 + 7 天待办横幅（可复用 bill 横幅位置与交互风格）。
7. **校验与文档**：补 `validateObjectPayload`/导入导出/单测；更新 `docs/schema-contract.md`、`docs/schema-inventory.md`、`docs/adr/002-data-contract.md` 版本与 date-only 白名单、`docs/api-contract.md` prompt 允许清单、`CHANGELOG.md`；`docs/schema-core.md` 覆盖表去掉「下一版」标注。


### 7.6 实施状态（第二波接线 · 2026-12-25）

- **已完成**：`SPEC_URNS.EVENT/CONTACT` 与 `EventPayload` / `ContactPayload` / `Anniversary` 类型，`RelationKind` 增 `attendee`；两份 schema 注册；`search-config` 权重/分面与标签；`contact-reminder.ts`（`deriveContactReminderAt` + `listUpcomingContactCelebrations`，含跨年/当天/2-29/多纪念日单测）；`objectMenu` 9 内置 + 侧边栏二级菜单；`App.tsx` 导航/图标/专属视图分支；`EventView`（今天/即将/已过 + 月历）与 `ContactView`（category 分组 + 近期生日/纪念日横幅 + 倒计时）；`statusSemantics` / `objectDefaults` / `schemaForm` / `format`；`parseConvertCommand` / `convertedPayload` 支持日程/联系人；`event/scopeHandler.ts`（完成/开始/取消/恢复安排）与 `contact/scopeHandler.ts`（生日/纪念日设日期并派生 reminder_at、归档/恢复）；联系人写入路径（AI 新建/合并/人工编辑/scope handler）自动派生 `reminder_at`（尊重人工锁）；`server/ai/prompt.ts` 允许清单/硬规则/响应 schema 增 event/contact；`intentRules` 预置规则 8 → 10 条；文档覆盖表去掉「下一版」。
- **第三波收尾（2026-12-25）**：event↔contact `attendee` 关系已接通 UI —— 事件详情「参与者」区块（搜索/多选添加、移除、点姓名跳转联系人）、`EventView` 列表与月历条目参与者姓名摘要 / 人数、联系人详情「参与日程」反查列表；新增 core 纯函数 `attendee-relations.ts`、repository `deleteRelation` 与对应单测。详见 §7.7。
- **未做 / 后续**：系统级推送（仍为应用内横幅）；`event` 复杂重复规则展开。

### 7.7 event ↔ contact `attendee` 关系约定与 UI（2026-12-25）

**唯一约定**：给定 event `object_id` 与 contact `object_id`，参与者关系固定为

| 字段 | 值 |
|---|---|
| `src_id` | event 的 `object_id` |
| `dst_id` | contact 的 `object_id` |
| `kind` | `'attendee'` |
| `actor_kind` | `'human'`（UI 添加/移除） |

- **只存 relations store**：event / contact 的 payload 都不存 `attendee_ids` 或 `event_ids`；不新增 payload 字段、不改 schema。自然键 `src_id::dst_id::kind` 由 `putRelation` 去重；移除使用 `ShiguangRepository.deleteRelation({ src_id, dst_id, kind })`（IndexedDB `object_relations` 删除对应键，不影响其他 kind / 其他对象）。
- **纯函数内核**（`packages/core/src/attendee-relations.ts`，经 `@shiguang/core` 导出）：`ATTENDEE_RELATION_KIND`、`buildAttendeeRelation`、`isAttendeeRelation`、`listEventAttendeeRelations` / `listEventAttendeeIds`（按 event 正查，去重、按 `created_at` 排序）、`listContactAttendeeRelations` / `listContactAttendeeEventIds`（按 contact 反查）、`diffAttendeeSelection`、`planAttendeeRelationSync`（比较当前关系与目标 contact 列表，产出待 `put` / 待 `delete` 关系）。
- **事件详情（`ObjectWorkspace` → `EventAttendeeSection`）**：`spec_urn === SPEC_URNS.EVENT` 时展示「参与者」区块。已有参与者以 chip 呈现（点击姓名跳转联系人详情，`×` 移除）；「添加参与者」展开选择器，可按姓名 / 分类 / 机构 / 电话搜索联系人，多选勾选即时写/删关系；选择集合在写入队列完成前做乐观展示。
- **EventView**：列表行展示参与者摘要 `MetaChip`（如「张三、李四 +1」，`title` 为完整姓名列表）；月历格子里的事件条目展示 `Users` 图标 + 人数。汇总逻辑在 `src/features/event/eventUtils.ts`：`summarizeEventAttendees` / `formatAttendeeSummary`。
- **联系人详情（`ObjectWorkspace` → `ContactEventsSection`）**：`spec_urn === SPEC_URNS.CONTACT` 时展示「参与日程」区块，从 `attendee` 关系反查 event 对象，按 `start_at` 升序排列，点条目跳转对应日程详情（`eventsForContact`）。
- **App 接线**：`handleSetEventAttendees(eventId, contactIds)` 串行队列中调用 `planAttendeeRelationSync` → 逐条 `putRelation` / `deleteRelation` → `setRelations(await listRelations())`；`ObjectWorkspace` 接收 `relations / contacts / events / onSetEventAttendees / onOpenObjectById`，`EventView` 接收 `relations / contacts`。
- **单测**：`packages/core/src/attendee-relations.test.ts`（约定构造、正/反查去重、计划增删/去重/清空、diff）；`src/adapters/indexeddb-repo.test.ts`（`putRelation` 自然键去重 + `deleteRelation` 只删目标 pair，不影响同 pair 其他 kind）；`src/features/event/eventUtils.test.ts`（参与者摘要格式与联系人参与日程排序/过滤）。
