# ADR-005：对象内核、固定对象与用户自定义对象

- 状态：Accepted
- 日期：2026-12-24
- 关联：ADR-001（分层）、ADR-002（数据契约）、ADR-003（检索）、ADR-004（AI 接管）、`docs/schema-inventory.md`、`docs/object-ui-contract.md`

## 1. 决策

**不采用纯组合式，也不采用纯特例化；采用「统一内核 + 固定内置对象（共享模块拼装 + 少量专属交互）+ 用户自定义对象（声明式配方 + 通用对象页）」。**

- 固定内置对象：待办 / 笔记 / 视觉 / 灵感 / 任务 / 剪藏 / **账单（新增）**，共 7 个，提供精心打磨的专属体验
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
| next_due_at | string\|null | lww | 下次扣款日（ISO 8601） |
| paid_at | string\|null | lww | 最近一次支付时间 |
| status | enum(unpaid,paid,overdue,cancelled) | lww | 状态 |
| category | string | lww | 分类（软件订阅/房租/会员…） |
| account | string | lww | 付费账号/支付方式 |
| merchant | string | lww | 商户 |
| auto_renew | boolean | lww | 自动续费 |
| recurrence | string\|null | lww | 重复规则（复用 todo 语义） |
| reminder_at | string\|null | lww | 付费提醒（复用时间调度能力） |
| notes | string | crdt | 备注 |

**视图组合**（由共享模块拼装）：列表（按 next_due_at 排序、金额右对齐、即将扣款高亮）+ 日历（扣款日落格）+ 统计（本月支出、分类占比、未来 7 天待扣、订阅年化成本）。

**能力**：复用时间调度/提醒/周期、引用/双链、作用域输入、留痕；新增「标记已付 → 按 billing_cycle 推算下次 next_due_at」与金额聚合统计模块。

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
- `next_due_at` 统一存无时区 `YYYY-MM-DD`（schema `format: 'date'`），`parseBillDate` 将 date-only 解析为本地日期。
- `amount` 补 `minimum: 0`、`multipleOf: 0.01`；`SchemaFieldEditor` 数字/金额/日期清空一律写 `null` 不写 `undefined`。
- `mark_paid` 以上一次 `next_due_at` 为锚点推算下次；月末锚定（上月末→本月末）修复 1/31→2/28→3/28 漂移（现在为 1/31→2/28→**3/31**）；补记时逐周期追平到未来；单次 patch 原子写（新增 `ScopeActionContext.patchObjectFields`，合并原 scopeHandler 三次 patch 为一次读/写/刷新）。
- 删 `billing_cycle=custom` 枚举值；`schema_version` 保持 1.0.0（草案未发布）。
- 账单字段收敛：删 `recurrence` / `merchant` / `paid_at`（paid_at 由 OpLog 留痕替代，「本月已付」从 status=paid 操作派生）；`status` 只存 unpaid/paid/cancelled，**overdue 由 next_due_at 派生不落库**（已付的周期账单到期后重新派生为逾期）；`reminder_at` 保留但标注 v1 不生效。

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
