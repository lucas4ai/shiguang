# ADR-005 定稿方案（三模型评审仲裁版）

> 评审模型：glm-5.4（产品）、glm-5.3（企业质量）、sub-free（架构与数据契约）
> 状态：Accepted · 定稿日期 2026-12-24 · 本文件取代 ADR-005 中与本定稿冲突的段落

## 0. 仲裁结论（三方共识 + 分歧裁决）

三方一致：**方向保留（统一内核 + 7 固定对象 + 自定义配方），当前草案不可合入**（8-9 处 TS 编译错误、AI spec 白名单未含 bill、Must fix 全未修）。

分歧裁决：
| 议题 | 裁决 |
|---|---|
| 账单视图 | **列表 + 页头三行统计**；日历删除（产品模型裁决，180 行无增量价值） |
| 账单字段 | **砍到 9 个**：删 `recurrence`（与 billing_cycle 重叠）、`merchant`（与 account 二选一）、`paid_at`（由留痕替代）；`status` 只存 unpaid/paid/cancelled，**overdue 由 next_due_at 派生不落库** |
| 提醒 | 第一版**应用内待扣横幅**（未来 7 天 + 逾期），不做系统推送；`reminder_at` 保留字段但标注 v1 不生效 |
| 自定义向导 | 字段类型 **6 种**（text/number/money/date/enum/boolean，砍 markdown/stringList/blob_ref）；**不做视图/能力选择**；入口在设置页「新建对象 · 自定义对象配方」（侧边栏不再有「+ 新建对象」项） |
| Must fix 顺序 | **先修 3 条 Must fix → 再收尾账单/自定义**（质量模型裁决，防止爆炸半径放大） |

## 1. P0 — 数据契约修正（账单）

1. `currency` schema 加 `default: "CNY"`；统计模块**按币种分组**，禁止跨币种相加（`AmountStatModule.tsx:90` 硬编码 ¥ 修复）
2. 扣款日统一存**无时区 `YYYY-MM-DD`**（`format: 'date'`），展示/提醒时转本地；schema field 用 date
3. `amount` 补 `minimum: 0`、`multipleOf: 0.01`；`SchemaFieldEditor.tsx:327` 清空时写 null 不写 undefined
4. `mark_paid` **以上一次 `next_due_at` 为锚点**推算下次（修 1/31→2/28→3/28 漂移），且单次 patch 原子写（合并 scopeHandler 三次 patch 为一次）
5. 删 `billing_cycle=custom` 枚举值；schema_version 1.0.0 保持（草案未发布）

## 2. P0 — 编译修复与接线

- 补 `App.tsx` 缺失的 `handleMarkBillPaid` / `handleQuickCreateBill` / `SettingsView` 三 prop（customSpecs/onCreateCustomSpec/onDeleteCustomSpec）
- 删除 5 处未使用 import；`NavView`/`ObjectView` 恢复字面量联合类型（勿退化为 string）

## 3. P0 — 三条 Must fix（与企业审计同源）

1. `server.ts:41` 改绑 `127.0.0.1` 默认（`.env` 可覆盖 host）+ 简单 Origin 校验
2. `importBundle`：结构校验 + spec_urn 合法性 + 逐对象 `validateObjectPayload` + 拒绝空 objects；补合法/畸形两单测
3. AI 接管 E2E：**真实 AI 端点 + fixture 快照**（不 mock AI 响应，owner 原则）；端点不可达显式 skip；五场景（原件落库/幂等/targetObjectId 合并/锁不覆盖/失败原文保留）

## 4. P1 — 自定义对象收紧

1. `custom_specs` 注册前逐行校验：URN `^urn:shiguang:object:custom:[a-z0-9-]+:1$`、非内置 URN、properties 与 merge_rules 全覆盖、字段数 ≤32、标题 ≤40 字；不合格行隔离记录不注册
2. `ExportBundle` 增 `custom_specs`（可选向后兼容）；`importBundle`/`resetAll` 同步处理
3. spec 创建/删除后重建受影响对象 SearchDoc；删除定义时若有存量对象需确认并强制离开视图
4. 硬编码清单统一派生：`ActivityTimelineView.SPEC_OPTIONS`、localStorage 白名单改 `listSpecs()` 派生 + 覆盖测试；`custom:` 前缀校验改 registry 成员校验
5. 自定义字段只允许 text/number/money/date/enum/boolean 六类；文本/枚举进 body_fields，其余仅 facet_fields
6. AI spec 白名单补 bill；自定义对象经输入框创建走通用 triage（AI 输出按 schema 校验后写入）

## 5. P1 — 产品收敛

- 删 `BillView` 日历（约 180 行）；统计改页头三行（本月已付/未来 7 天待扣/年化）
- 自定义创建入口：设置页「新建对象 · 自定义对象配方」（`CustomObjectPanel` 内嵌 `CustomSpecForm`）；侧边栏收敛为二级菜单（「对象」父项展开出 7 内置 + 自定义对象类型），不再有「+ 新建对象」项
- `BillView.tsx` 的 `now` 不冻结（去掉 `useMemo []`）
- 砍未被消费的 `components/modules/` 反向依赖、未被消费的 `actions/events` 声明、`resolveStatusField` 死代码

## 6. P2 — 技术文档（本轮必补）

1. `README.md`（新建）：启动/构建、`.env` 变量、3000/7860/8000 拓扑、契约文档索引
2. `CHANGELOG.md`（新建）：bill 对象、DB v5、custom_specs 用户可见变更
3. `docs/adr/005-object-recipes.md` 增「实施状态」节（已实现/未实现/已裁决砍除）
4. `docs/schema-inventory.md` 增 bill 行与 custom spec 注册机制说明
5. `docs/schema-contract.md` 增自定义 spec 生成约束（URN 规则、字段上限、merge_rules 派生）
6. `docs/api-contract.md` 同步 prompt 允许清单变更与 E2E 场景清单
7. `docs/object-ui-contract.md` 增 `src/features/bill|custom`、`src/components/modules/` 所有权
8. DB v4→v5 升级与回滚限制说明（并入 README 或 ADR-005）

## 7. 实施顺序（单一写 worker，P0→P1→P2 串行）

P0 编译修复 → P0 数据契约 → P0 Must fix ×3 → P1 自定义收紧 → P1 产品收敛 → P2 文档 → `pnpm check` 全绿 → 提交推送。
