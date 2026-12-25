# Changelog

本文件记录用户可见变更。格式参考 Keep a Changelog；版本随主应用 `package.json`。

## [Unreleased] — ADR-005 定稿仲裁版（2026-12-24）

### Added（新增）

- **账单对象（第 7 个内置对象）**：列表视图 + 页头三行统计（本月已付 / 未来 7 天待扣 / 订阅年化，按币种分组）+ 快速添加（名称 + 金额）+「标记已付」自动推算下一扣款日 + 应用内待扣横幅（未来 7 天 + 逾期）。
- **自定义对象**：在设置页「新建对象 · 自定义对象配方」创建；六类字段（文本 / 数值 / 金额 / 日期 / 枚举 / 布尔），自动接入侧边栏「对象」二级菜单、作用域输入、检索与操作留痕；经输入框创建走通用 AI triage。
- **导出包**：JSON 全量包新增可选 `custom_specs`（自定义对象定义随包迁移，向后兼容旧包）。
- **设置页**：新增「自定义对象」管理面板（创建 + 删除，删除有存量的定义需二次确认）；规范浏览页含账单 spec。
- `README.md` 与 `CHANGELOG.md`（新建）。

### Changed（变更）

- 账单字段按仲裁收敛为 11 个属性：删除 `recurrence`（与计费周期重叠）、`merchant`（与 `account` 二选一）、`paid_at`（由操作留痕替代，本月已付从 OpLog 派生）；`billing_cycle` 枚举移除 `custom`。
- `next_due_at` 统一存无时区 `YYYY-MM-DD`；「标记已付」以上一次扣款日为锚点推算下次并单次原子写入，月末账单（如 1/31）不再漂移到 3/28。
- 逾期状态改为派生：payload 只存 unpaid / paid / cancelled，`overdue` 由 `next_due_at` 实时推导，不再落库。
- AI 分流允许清单补账单（bill）spec；作用域提示注入确切 `spec_urn`，自定义对象可经输入框直接创建。
- 服务端默认只绑定 `127.0.0.1`（`HOST` 可覆盖），并增加 Origin 白名单校验：跨站浏览器请求返回 403 `forbidden`。

### Security（安全）

- `importBundle` 全量校验后才写入：结构校验、`spec_urn` 合法性、逐对象必填字段校验、拒绝空对象集合（旧实现导入空包会清空检索索引）。
- 自定义对象定义注册前逐行校验（URN 形状 / 非内置冒用 / merge_rules 覆盖 / ≤32 字段 / 标题 ≤40 字），不合格定义隔离、不注册、不落库。

### Removed（移除）

- 账单日历视图（列表 + 页头统计已覆盖全部使用场景）。
- 未被消费的 `bill.paid` / `bill.due_approaching` 事件声明与 `resolveStatusField` 死代码；`src/components/modules/` 目录（模块并入 `src/features/bill/`）。

### 数据库

- IndexedDB `shiguang_local_hub` v4 → v5：新增 `custom_specs` store。升级无感；**回滚限制**见 README「数据库」一节（v5 库不能被 v4 代码打开，降级前请先导出 JSON 全量包）。
