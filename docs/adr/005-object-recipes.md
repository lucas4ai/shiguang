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
