# 任务 / 待办 / 事件 定位分析（对象 UI 反馈 R8 · 只出方案，不做 schema 合并）

> 结论日期：2026-12-28 · 状态：**待 owner 拍板**
> 触发：owner 第二轮界面反馈第 8 条——「任务，待办，事件 需要考虑下是否是类似的功能」。
> 依据：`packages/spec/schemas/*.v1.json`、`docs/schema-inventory.md`、`docs/object-api-contract.md`、
> 各对象 `scopeHandler.ts` / 视图实现（TodoView / TaskView / EventView）。
> **本文只做定位分析与收敛建议，不做任何破坏性 schema 合并**（阶段规则：上线后 schema 冻结为只增不减）。

## 1. 三个对象各自的定位（字段与能力矩阵）

| 维度 | 待办 todo | 任务 task | 日程 event |
| --- | --- | --- | --- |
| **一句话定位** | 我要做的私人事（截止 + 状态流转） | 派给 AI 执行的活（授权 + 产物 + 日志） | 要到场 / 要赴的约（起止时间 + 参与者） |
| 必填字段 | `title` `status` | `title` `content` `status` | `title` `start_at` |
| 状态枚举 | open / in_progress / done / cancelled | queued / **awaiting_approval** / running / completed / failed | scheduled / in_progress / done / cancelled |
| 时间语义 | `due_at`（截止，软性） | 无时间轴（`estimate_minutes` 估时） | `start_at` / `end_at`（**硬区间**）+ `all_day` |
| 执行主体 | 用户自己 | **AI**（`permission_scope` 声明权限边界） | 用户（要到场） |
| 专属字段 | `subtasks` `recurrence` `location` `priority` | `artifacts` `logs` `permission_scope` `requested_by` `summary` | `location` `priority` `recurrence` `attendee`（relations） |
| 核心动作 | 完成 / 重开 / 加子任务 | 授权执行 / 标记完成 / 取消 | 标记完成 / 加参与者 |
| 视图 | 列表(表格) / 看板 / 日历 | 列表(表格) / 看板 | 列表(表格) / 日历(月+周时间轴) |
| 市面对标 | Todoist / Things 3 | Linear / GitHub Issues / Plane | Google Calendar / Apple Calendar |

**关键区别（为什么现在是三个对象）**：

1. **执行主体不同**——todo 是人做的，task 是 AI 做的（`awaiting_approval` 授权门禁是 task 独有的安全边界），event 根本没有"执行"概念。
2. **时间语义不同**——todo 的 `due_at` 是软截止（逾期只是提示）；event 的 `start_at/end_at` 是硬区间（要占时间轴、算参与者冲突）；task 没有时间轴。
3. **产物与留痕不同**——task 有 `artifacts`/`logs`（可追溯产物），todo 只有 `subtasks`，event 只有 `key_points`。
4. **日历归属不同**——todo 日历是"按截止分布"，event 日历是"按占用时段铺开"（周视图 time-axis block）。R5 的全 app 日历正是按这两条不同语义整合的。

## 2. 重叠点（owner 疑惑的来源）

- **状态流转形似**：三者都有 `status` + lww，名字都是「进行中/完成/取消」一族（schema 统一重构的刻意产物，见 `docs/schema-core.md`）。
- **字段形似**：`location` / `recurrence` / `priority` / `reminder_at` 三者几乎同构。
- **UI 形似**：都是 列表 + 看板/日历 视图、同一套 StatusBadge / SectionGroup / composer。
- **边界场景真的模糊**：「明天下午 3 点开会」既可建成 todo（带 due_at）也可建成 event（带 start_at）；「让 AI 整理这批剪藏」是 task，但用户说"提醒我做"时 AI 可能误建 todo。

## 3. 三个方案

### 方案 A：保持现状（推荐）

- 三个对象**语义根基不同**（人做 / AI 做 / 要到场），合并任何两个都要牺牲一条核心能力：
  - todo+task 合并 → 待办要背 `awaiting_approval` 授权门禁与 `artifacts`/`logs`，普通用户面对一排无关字段；
  - todo+event 合并 → `due_at` 与 `start_at/end_at` 语义冲突（软截止 vs 硬占用），日历铺开逻辑要为所有待办造默认时长。
- 迁移成本高：三个 URN 的存量对象、检索索引、scope handler、提醒运行时（ADR-015）全部要迁移，且上线后 schema 已冻结，破坏性重构需主版本升级。
- **改进在 UI 层完成**（本轮已做）：三者视图骨架已统一（同一套表格/看板/日历），用户感知的"重复"主要来自视图形似——把表格列按各自字段差异化（本轮 R6 已做：todo 列=状态/优先级/截止/子任务；task 列=状态/权限/产物/日志；event 列=状态/时间/地点/参与者）后，差异自然可见。

### 方案 B：收窄「任务」的入口（低成本收敛）

- 不动 schema，只收 UI 入口与分流提示词：
  - 侧栏保留三者，但设置页可隐藏「任务」入口（对不用 AI 执行的用户减负）；
  - AI 分流提示词加边界规则：「凡 AI 需要执行/产出东西的 → task；人到场的 → event；其余自己做的 → todo」（`server/ai` 一处措辞）。
- 成本：半天；风险：低。

### 方案 C：合并为「活动 activity」+ 两个投影（不推荐，仅记录）

- 理论最优（一个对象 + `kind` 判别字段），但需要：新 URN v2、存量迁移、全链路（检索/提醒/relations/视图）改写，违反"上线后只增不减"；收益只是概念洁癖。owner 若将来重启 schema 大版本可再议。

## 4. 结论

**采用方案 A + 方案 B 的提示词部分**：三个对象保持独立；定位一句话写进各自页头 tooltip（todo=我自己要做的事、task=派给 AI 的活、event=要到场赴约）；AI 分流提示词补一条边界规则。schema 不动、迁移成本为零。

（本节结论待 owner 确认后，提示词措辞改动另行提交。）
