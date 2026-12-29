# 任务 → 可编排工作流（人工 + AI 搭建）与运行历史 · 设计调研

> 基线：`main` 派生 worktree，HEAD `3c883be`（与 `docs/design/task-execution-and-view-research.md` 同一基线）
> 触发：owner 方向更新（在既有调研上扩展，不重做 baseline）：
> 「确实应该是可以像 dify 那样搭建一些工作流，然后 ai 也可以直接搭建，而不需要像现在这样固定的视图。」
> 前置阅读：`docs/design/task-execution-and-view-research.md`（任务执行能力核查、现有 task 视图现状、结果/审计视图建议）
> 边界：**只调研出方案，不改业务代码、不 commit/push**；一切 schema 改动按「只增不减」的加固口径设计（新增可选字段 / 新 spec，不改名删除收紧）
> 既有红线：owner 已否决「任务执行过程可视化 / 实时围观 / 中断」（`docs/audit/roadmap-commercial.md:71`、`docs/frontend/experience-architecture.md:140`）——工作流**编辑器属于搭建态**，运行详情仍是**结果/审计导向**；本文不提议实时进度流、运行中中断、后台常驻定时器或系统通知。

---

## 0. 结论摘要（先看这段）

1. **用户的诉求不是「给 task 换一套固定列」，而是把 task 升级为可编排、可复用、可 AI 生成/修改的工作流**：定义（graph / 节点 / 变量 / 输入输出）与运行实例（run）分离；人工可在搭建视图里编辑，AI 可通过自然语言生成草稿并修改；运行结果进入可追溯的运行历史。
2. **现有 baseline 只够做「一次性内联 AI 执行 + 审批容器」**（详见 `task-execution-and-view-research.md` §3–§6）：
   - 执行仅发生在输入框提交时（`executeAgentLoop`，≤3 轮/5 步/90s，`src/App.tsx:3298`、`packages/core/src/agent-tools.ts:30-37`）；所有手动/triage/命令创建的 `queued` task 无执行器；
   - task 是固定 5 态对象 + 字符串 `logs` + `artifacts`，没有图/节点/变量/输入输出/版本概念（`packages/spec/schemas/task.v1.json:5-119`）；
   - 视图是固定列表/看板/详情（`src/features/task/TaskView.tsx:244-372`），没有搭建态视图，也没有 AI 生成/修改工作流的入口。
3. **推荐数据方案：新增 `workflow` 对象（定义）+ 扩展 `task` 作为运行记录（run）**（备选：新增 `workflow_run` 对象保持 task 干净；两者都接受，推荐前者以复用现有状态/日志/产物/审批/详情能力）。理由：
   - 走现有 `objects` 通用存储，**无需改 repository 接口 / 三实现 / `/api/repo` 路由 / ExportBundle**（`packages/core/src/repository.ts:59-70`、`packages/core/src/types.ts:426-448`）；
   - 新 `workflow` spec 需要按仓库既有注册流程补齐导航/搜索/状态语义/默认填充（`docs/schema-contract.md:37-44`、`docs/adr/005-object-recipes.md:206-209`），但都是加法；
   - task 已有 `status/summary/logs/artifacts/permission_scope/approval_reasons/error_message/completed_at/requested_by`，加可选字段 `workflow_id/workflow_version/workflow_inputs/node_runs/workflow_outputs/trigger/run_mode` 即可承载运行；不新增第二套「类 task 对象」。
   - 若 owner 要求 task 保持极简，可改用新 `workflow_run` 对象（成本约 +3–5 人天、需新视图/状态语义/导航，见 §3.1）。
4. **工作流 DSL 用 JSON 内嵌在 `workflow` 对象 payload（`definition` 字段）**，不引入 YAML 解析依赖，不走 meta 暗存：
   - `meta` 不在 `ExportBundle`（`packages/core/src/types.ts:426-448`），也不参与 OpLog/检索/软删/关系；对象存储天然备份、可导出、可版本 HLC（`packages/core/src/repository.ts:59-70`）；
   - 不新增服务端集合（否则要改 `ShiguangRepository` 三实现 + `server/repo/routes.ts` + `api-contract`，按 `AGENTS.md:58-63` 是重成本）。
5. **最小节点集（P0）**：`input`（手动触发+输入参数）、`llm`（提示词+变量，经服务端代理）、`tool`（映射现有 9 工具白名单中的本地 8 个工具，权限受控）、`condition`（if/else 分支）、`template`（变量拼接/格式化，不做任意代码）、`output`（最终输出）；节点间通过边和变量引用 `{{input.x}}` / `{{nodes.<id>.out}}` 传递。P1 再扩展 `agent`（复用现有 Plan→Act→Observe 回路）、`loop/iteration`、`parallel`、`human_input/approval`、`fetch_page`（受控联网+审批）；`schedule`/`webhook`/`code` 节点与子工作流放 P2 或明确不做。
6. **执行引擎：P0 客户端内联（复用 `executeAgentPlan`/工具写路径/UndoBatch/审批门禁），但每节点完成后把 `node_runs` 检查点写入运行记录**，刷新后能看到已完成节点与失败原因（不自动续跑；P1 做手动续跑/重试）；LLM 节点与 AI 搭建需要两个新的服务端 AI 代理端点（密钥不出后端），不改现有对象读写面。**真正的后台队列/服务端执行器放 P1/P2**，需 owner 拍板（见 §4.4）。
7. **AI 直接搭建**：
   - 新增服务端 `/api/ai/workflow/draft`（自然语言 + 节点目录/DSL 约束 → 返回 `{plan, definition 或 patch_ops, warnings, corrections}`），服务端形状清洗、客户端确定性校验；借用 Dify App Builder 的「先审计划 → 批准应用到草稿 → 试运行 → 发布」与 n8n Assistant 的「修改用结构化 patch + 审批卡 + 可 Review」模式；
   - **AI 只产出草稿/补丁，永不自动保存发布、永不自动运行**；只能使用节点注册表和 9 工具白名单（不含 C5 merge/delete/convert/purge、不含 exec/network；`packages/core/src/agent-tools.ts:54-64`）；不写入密钥；不在 P0 做「代码节点」；
   - 修改已有工作流返回 `operations[]`（add_node/update_node/remove_node/connect/disconnect/update_inputs）与 diff，保留人工编辑；应用前需用户确认；`base_version` 乐观校验。
8. **权限/审批与 owner 红线共存**：
   - 工作流静态分析推导最低 `permission_scope`（节点取最大：`local_read < local_write`；`network_read` 需审批；`network/exec` 不开放），运行前编译计划并做高影响评估；含写工具或命中高风险（如批量 ≥5）→ 运行记录先落 `awaiting_approval`（复用现有审批 UI/`approval_reasons`/`pending_plan` 语义），批准后才执行；执行中异常高影响沿用「事后回滚 + 转待授权」。
   - **搭建态编辑器不是实时围观**：允许画布/表单编辑、校验、试运行；运行详情只展示结果/节点摘要/日志/产物，不做实时步骤流/进度条/SSE/运行中暂停或终止；审批是执行前授权或 Human Input 暂停点，不是运行中中断。定时/事件触发因涉及「后台常驻/定时器」约束，明确列为需 owner 决策。
9. **工作量初估**：P0 最小可用约 **12–20 人天**（纯内核 3–4d、服务端 AI 端点 2–3d、数据契约 2–3d、客户端运行与审批/撤销 2–3d、工作流列表/搭建基础 UI/运行详情 4–7d）；P1 约 **10–18 人天**；P2（服务端队列/调度器/触发器/子工作流）约 **10–20+ 人天**且需 owner 决策。**先做 P0，且先补 `task-execution-and-view-research.md` 的 P0 可信度修复**（否则工作流运行会继承同一批审批/状态/撤销缺口）。
10. **需 owner 拍板的 8 项见 §4.4**：task 与 workflow/run 的数据模型、执行引擎位置、触发器/后台执行、工具节点边界（是否开放 fetch_page/网络）、AI 搭建的自动程度与入口、是否允许代码节点、预算/版本范围、导航位置与「实时围观」边界确认。

---

## 1. Baseline 差距：为什么现有 task 撑不起「工作流」

> 以下仅摘与工作流相关的差距；完整证据见 `docs/design/task-execution-and-view-research.md` §2–§7、§11。

| 维度 | 现有 task（main 代码事实） | 目标工作流所需 | 证据 |
| --- | --- | --- | --- |
| 定义与实例 | single object：task 同时像「任务定义」和「一次执行记录」，但长任务非门禁路径是执行后补建留痕 | workflow 定义（可复用/可编辑/可版本化）与 run 运行记录分离 | `src/App.tsx:3447-3484`；`packages/spec/schemas/task.v1.json:5-119` |
| 编排结构 | 无图/节点/边/变量/输入输出；只有一次性观察回路 ≤3 轮/5 步/90s | 节点注册表、边/分支、变量引用、输入/输出 schema、校验 | `packages/core/src/agent-tools.ts:30-37`；`src/utils/agentOrchestrator.ts:1087-1305`；`docs/design/task-execution-and-view-research.md` §3 |
| 执行入口 | 仅输入框 capture 内联 + 有 `pending_plan` 的批准重放；所有 `queued` task 无执行器 | 手动运行 / 触发运行；节点级执行与检查点；重试/恢复语义 | `src/App.tsx:3298,4425`；`src/App.tsx:4405-4413`；`docs/design/task-execution-and-view-research.md` §3.2、§5.3 |
| 编写方式 | 固定视图（列表/看板/详情），无搭建态；task 创建靠 AI 分流/命令/表单 | 人工画布/表单搭建 + AI 自然语言生成/修改；试运行/校验 | `src/features/task/TaskView.tsx:244-372`；`src/components/task/TaskDetailView.tsx:151-594` |
| 工具/权限 | 9 工具白名单；task.permission_scope 字段执行期从未被读取（重放甚至不传 scope） | 节点能力与权限绑定、工作流权限推导、每节点越权拦截、审批门禁 | `packages/core/src/agent-tools.ts:80-265`；`src/App.tsx:4557-4599`；`src/utils/agentOrchestrator.ts:547-568` |
| 运行历史 | `logs` 纯字符串数组、`artifacts` 只记 created 对象、`error_message` 不展示、无节点级输入/输出/耗时 | 结构化节点运行记录（node_runs）、版本锁定、输入/输出、失败节点定位、产物跳转 | `src/utils/taskRuntime.ts:428-519`；`src/components/task/TaskDetailView.tsx`（无 error_message 渲染）；`docs/design/task-execution-and-view-research.md` §7.2 |
| 可复用资产 | taskRuntime 纯函数、agentOrchestrator（工具执行/观察回路）、9 工具白名单、UndoBatch、审批 UI、服务端 AI provider 代理、AI 调试日志/偏好 | 这些是工作流执行与 AI 搭建的地基，不应另起炉灶 | `packages/core/src/task-fields.ts`、`src/utils/taskRuntime.ts`、`src/utils/undoBatch.ts`、`server/ai/registry.ts:1-12` |

**结论**：工作流不是「再加几个 task 字段」就能糊出来的固定视图——需要新增「定义层」（`workflow`）、把「执行层」升级成节点图执行器与结构化 run 记录、再配一个搭建态视图 + AI 生成/修改入口。现有 task 运行能力只能作为工作流的一个子节点（Agent 节点）或单步执行的兼容路径保留。

---

## 2. 开源参考：人工搭 + AI 搭 + 运行历史所需的最小能力集

### 2.1 横向对比（聚焦工作流编排维度，不重复视图调研）

| 维度 | **Dify**（开源 LLM 工作流平台） | **n8n**（开源工作流自动化） | **Temporal**（durable workflow） | **GitHub Actions**（CI run 历史） |
| --- | --- | --- | --- | --- |
| 定义形态 | Workflow/Chatflow 共用可视化画布 + 节点系统；Workflow 一次跑到尾、Chatflow 加对话层；支持导出 `.ifpkg`（本质 ZIP，含 `app.yaml` DSL） | 画布 + workflow JSON；另有 **Workflow SDK**（受限 TypeScript 子集，描述节点/连线/表达式，解释执行、不跑任意代码） | Workflow 代码定义 + 事件历史（约 40 种事件）；偏开发者 durable 语义 | YAML workflow 定义 + jobs/steps |
| 人工搭建 | 拖拽/连线/配置画布；节点：User Input/Trigger、LLM、Knowledge Retrieval、Tool、Agent、If-Else、Question Classifier、Template、HTTP Request、Code、Iteration、Loop、Variable Aggregator/Assigner、Human Input、Output/Answer、Document Extractor、Parameter Extractor、List Operator 等；单路径最多 50 节点，可改环境变量 | 节点画布 + 表达式（`{{ }}`）+ 子工作流 + 模板 + 触发器；节点生态/凭证/项目/RBAC 重 | 无面向业务的可视化搭建；Web UI 用于查看/调试 | YAML 手写；无低代码画布 |
| AI 搭建/修改 | **Point and Talk**（画布指点，自然语言/语音原地改节点/连线）；**App Builder**（侧栏对话：描述需求 → 推荐资源 → 生成**计划供审查** → 批准后应用到未发布草稿 → 测试/修复 → 发布/回退；alpha，默认关闭；权限 Editor+） | **n8n Assistant**（对话创建/修改/测试/排障；生成普通 workflow 可继续编辑；敏感动作弹审批卡/可选审批模式）；**Workflow SDK + MCP builder tools**：`get_workflow_sdk_reference`、`search_nodes`、`get_node_types`、`validate_node_config`、`validate_workflow`、`create_workflow_from_code`、`update_workflow`（结构化 operations）、运行后 `get_workflow_execution`；创建保存≠发布 | — | — |
| 校验/试运行 | 单节点运行、Variable Inspector、Test Run、Checklist 错误列表、「Fix with App Builder」；App Builder 提示测试会真实影响连接的外部服务 | `validate_node_config`/`validate_workflow` 先校验再保存；Debug in editor / Copy to editor（把历史执行数据 pin 到首节点）；发布前需发布 | 事件历史/JSON 调试；非业务试运行 | 失败步骤日志定位；re-run failed；无本地 dry-run 概念 |
| 版本/发布 | Current Draft / Latest Version / Previous Versions；Publish Update、命名、恢复、删除旧版本（非 current/latest）、按版本导出；发布前测试草稿 | 自动保存草稿、显式 **Publish** 锁定生产版本；每次编辑生成版本；版本历史/命名/恢复/取消发布；单编辑者锁 | 代码版本为外部事务，Temporal 记录每次 run | 提交 SHA 绑定 workflow 版本；re-run 引用的 workflow 版本可选（重跑用当前/原始版本） |
| 运行历史 | Run History：Result / Detail（输入输出/元数据）/ Tracing（节点顺序、耗时、数据流）；节点「Last run」；Logs 列表可搜索/CSV 导出/保留策略 | Executions 列表（按 workflow/状态/开始时间/custom data 过滤）；详情有节点输入输出/日志；失败可从保存状态 retry（保留已完成节点，失败节点重跑，每次 retry=新执行；可选原/当前 workflow；成功不能 retry）；Debug/Copy to editor | Workflows 表格 + 状态/ID/类型/时间/搜索属性过滤 + Saved Views + Task Failures 视图；详情：Input/Results、History Timeline/All/Compact/JSON、Pending Activities、Relationships、Workers、Metadata；可下载/导入事件历史 | Run → Jobs → Steps 层级；步骤耗时+展开日志/搜索/下载日志+下载 artifacts；run 结果（success/failure/canceled/neutral）；可 re-run failed；只读权限可看 |
| 权限/审批 | 工具节点授权/账号选择；Human Input 节点（发邮件/IM，表单+按钮分支+超时分支，首个响应生效；默认总超时 7 天）；导出/导入需 Editor+/Owner；App Builder 需 Editor+ | RBAC/项目/凭证/节点与凭证策略；n8n Assistant 审批卡/审批模式（「Ask for approval」/「Approve for me」）；工具审批（人工批准/拒绝敏感工具调用）；凭据密钥不进 AI | Namespace 权限/审计日志；Cancel/Signal/Update/Reset/Terminate 等运行中控制 | 仓库读权限看 run；环境审批/权限（本文不展开） |
| 对拾光适合 | **AI 工作流 + 人工搭建 + AI 搭建 + Run History 四件套最接近**；草稿/发布/版本、节点目录、变量、Human Input 暂停思路可借鉴 | **AI 修改用结构化 patch + 审批卡 + 校验先行**最值得学；执行重试语义（新 run、不重复已完成节点）可借鉴 | 只借鉴 durable/失败可查/状态迁移；**事件历史/实时 stack/运行中信号不适合** | 只借鉴 **run → job/step 层级 + 结果首屏 + 日志/产物可下载**；YAML/runner/CI 概念不适合 |
| 对拾光不适合 | 多租户/成员/知识库/IM 通知/Token BI/插件市场/代码节点/Workflow 编辑器全量照搬过重 | 节点/凭证生态、画布高级交互、项目/RBAC、队列模式、评估体系、虚拟浏览器等远超个人本地应用 | 开发者调试 UI（40 种事件/JSON/call stack/workers/pending activities）与实时取消/信号；过重 | YAML/CI/runner/checks API/实时日志流；不把工作流做成 DevOps 面板 |

来源（均为公开文档，按访问顺序核对）：
- Dify：[Workflow & Chatflow](https://docs.dify.ai/en/self-host/use-dify/build/workflow-chatflow)、[App Builder](https://docs.dify.ai/en/self-host/use-dify/build/app-builder)、[Point and Talk](https://docs.dify.ai/en/self-host/use-dify/build/point-and-talk)、[Orchestration Logic](https://docs.dify.ai/en/self-host/use-dify/build/orchestrate-node)、[Version Control](https://docs.dify.ai/en/self-host/use-dify/build/version-control)、[Run History](https://docs.dify.ai/en/self-host/use-dify/debug/history-and-logs)、[Logs](https://docs.dify.ai/en/self-host/use-dify/monitor/logs)、[Export/Import](https://docs.dify.ai/en/self-host/use-dify/workspace/export-import-apps)、[Human Input](https://docs.dify.ai/en/self-host/use-dify/nodes/human-input)
- n8n：[Workflow SDK](https://docs.n8n.io/connect/workflow-sdk)、[Build with AI](https://docs.n8n.io/connect/workflow-sdk/build-with-ai)、[n8n Assistant](https://docs.n8n.io/build/ways-of-building-workflows/n8n-assistant)、[Save and publish](https://docs.n8n.io/build/understand-workflows/save-and-publish-workflows)、[View all executions](https://docs.n8n.io/build/understand-workflows/understand-executions/view-all-executions)、[Debug executions](https://docs.n8n.io/build/understand-workflows/understand-executions/debug-executions)、[Key concepts](https://docs.n8n.io/key-concept-glossary)
- Temporal：[Temporal Web UI](https://docs.temporal.io/web-ui)
- GitHub Actions：[Using workflow run logs](https://docs.github.com/en/enterprise/2.22/user/actions/managing-workflow-runs/using-workflow-run-logs)、[Re-run workflows and jobs](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)

### 2.2 「人工搭 + AI 直接搭」所需的最小能力集（提取给拾光用）

| # | 能力 | 最小定义（P0 口径） | 借鉴来源 |
| --- | --- | --- | --- |
| 1 | **节点类型注册表（单一事实来源）** | 每个节点有 `type`、配置 JSON schema、输入/输出端口（类型化变量）、权限/副作用声明（read/write/network_read/external）、展示文案；校验器与 AI 提示词共用同一注册表 | Dify 节点系统；n8n `search_nodes/get_node_types` + 自述 SDK |
| 2 | **连线与 DAG/分支** | 节点 id 稳定；边 `{from,to,branch?}`；支持默认串联、if/else 分支；无环（Loop 节点除外）；P0 串行/分支按拓扑序执行，并行语义 P1 | Dify 串联/并联；n8n canvas/子工作流 |
| 3 | **变量与数据传递** | `inputs` schema + 节点输出 schema；模板引用 `{{input.x}}`、`{{nodes.<id>.out}}`；校验引用存在性与类型兼容；运行上下文按节点隔离/可追溯 | Dify 变量选择器/Variable Aggregator；n8n 表达式 |
| 4 | **输入/输出契约** | 工作流声明输入参数（文本/数字/布尔/枚举/对象引用）和最终输出；运行记录保存实际 inputs/outputs（截断上限） | Dify User Input/Output；Temporal Input/Results |
| 5 | **确定性校验** | 节点必填/枚举/范围、边合法性、变量引用、工具白名单、权限推导、步数/节点数/超时上限、URL 安全、禁止 C5/exec/network；错误定位到节点/字段；**校验不调用模型** | n8n `validate_workflow`；Dify Checklist；现有 `validateObjectPayload`/`sanitizeAgentSteps` 风格 |
| 6 | **试运行（dry-run）** | 用样例输入走通图与变量引用；**默认无副作用**（写工具返回模拟输出、不落库/不抓网页）；真实 Run 需显式点击；显示每节点输入/输出摘要与将写入对象预览 | Dify Test Run（但拾光默认更保守）；n8n Debug/Copy to editor（数据 pin） |
| 7 | **版本/发布** | 草稿/已发布/归档；发布锁定版本，运行记录绑定 `workflow_version`；P0 可用单 draft+published 字段，P1 补版本历史/恢复/导出 | Dify Current Draft/Latest/Previous；n8n Publish/版本历史 |
| 8 | **人工 + AI 双入口** | 人工：画布/步骤表单 + 检查器 + 变量选择器 + 校验错误 + 试运行；AI：自然语言→计划/草稿→用户审阅/修改→保存；修改已有用结构化 patch + diff/审批，不重写全图；AI 不自动发布/自动运行 | Dify App Builder/Point and Talk；n8n Assistant/Workflow SDK builder tools |
| 9 | **权限与审批门禁** | 节点能力→工作流权限推导；运行前高影响评估 + `awaiting_approval`（理由 + 计划摘要）；节点越权跳过并记 correction；P1 可加 Human Input/Approval 节点（暂停等待授权/输入，不是实时中断） | 现有 9 工具白名单/审批门禁（`agent-tools.ts:255-265`、`App.tsx:3225-3295`）；Dify Human Input；n8n Tool approval |
| 10 | **运行记录** | 每次运行一条 run：状态、workflow_id+version、trigger、inputs、outputs、node_runs（节点状态/耗时/输入输出摘要/错误）、logs、artifacts、permission_scope、requested_by、completed_at、error_message | Dify Run History（Result/Detail/Tracing）；n8n Executions；GitHub Actions run/job/step |
| 11 | **运行历史列表与重试** | 列表按工作流/状态/时间/触发筛选；详情看结果/失败节点/产物/日志；重试=新 run（P1），成功 run 不能重试；P0 失败可重新运行从起点 | n8n retry 语义；GitHub Actions re-run；Dify Logs/History |
| 12 | **触发与复用（后置）** | 手动运行 P0；输入框/AI 触发 P1；定时/对象事件/webhook 触发 P2（需 owner 决策）；模板/复制工作流 P1 | Dify Trigger/模板；n8n 触发器/模板；GitHub Actions workflow_dispatch（手动） |

---

## 3. 拾光落地方案与取舍

### 3.1 数据模型：四个选项对比（推荐 B1）

| 方案 | 形态 | 优点 | 缺点 / 风险 | 结论 |
| --- | --- | --- | --- | --- |
| **A. 只扩 task** | task.payload 加 `workflow_dsl` + 内嵌 `runs[]` 数组；无新对象 | 改动面最小；不用动菜单/导航/搜索 | 定义与运行实例混在一张表；`runs[]` append 会无限膨胀 payload/搜索/merge；无版本/复用；一个 task 既当定义又要被运行多次，语义拧巴；task schema 污染最重 | ❌ 仅可做一次性原型 |
| **B1. 新 `workflow` 对象 + 复用/扩展 `task` 作为 run** | `workflow` 对象存定义（草稿/发布/版本/DSL）；每次运行建一条 task，新增 `workflow_id/workflow_version/workflow_inputs/node_runs/workflow_outputs/trigger/run_mode` 等可选字段；现有 status/logs/artifacts/permission_scope/approval_reasons/error_message/completed_at 复用 | 对象存储零仓储/路由改动；复用现有 task 运行状态机/审批/产物/日志/详情与测试；运行历史天然可在任务列表/工作流详情按 `workflow_id` 过滤；ExportBundle 自动带出；符合现有 task 定位「AI 执行的活」 | task payload 多若干运行期字段；需在 task.v1.json 声明（否则 `cropPayloadForWrite` 会把未声明字段裁掉，`packages/core/src/spec-registry.ts:140-161`）；任务列表会混「一次性 task」与「工作流 run」，需筛选/标识；`node_runs` 需限长避免膨胀 | ✅ **推荐 P0** |
| **B2. 新 `workflow` + 新 `workflow_run`（两个新对象）** | workflow 管定义；workflow_run 专门存运行记录（状态/节点运行/产物/审批/输入输出） | 领域最干净；task 保持只做一次性 AI 跑腿；run 列表/字段可自由设计（如 `partial`、重试次数）；不污染 task schema | 要注册两个新内置 spec + 两套状态语义/标签/导航/搜索/默认填充/视图（按 `docs/adr/005-object-recipes.md:206-209` 清单，每个新对象都有一串接线）；状态/日志/产物/审批/详情 UI 需要泛化或复制；成本约 +3–5 人天；侧栏对象变多需收纳 | ⚠️ 备选（若 owner 要求 task 极简/或未来把 workflow 作为一等公民） |
| **C. 定义存 meta（`meta.workflows`），运行复用 task** | 定义走 `repository.getMeta/setMeta`（`src/adapters/repository.ts:63-65`，`server/repo/routes.ts:352-370`） | 原型最快；不动 schema/导航 | **不在 ExportBundle**（`packages/core/src/types.ts:426-448`；`server/repo/engine.ts:1225-1251` 只导出 custom_specs/ai_debug_logs/objects 等），备份会丢工作流；不写 OpLog/检索/关系/软删；无 LWW/HLC 版本；无 field_locks；不透明 | ❌ 不推荐（若要用必须扩 ExportBundle/导入校验/三实现，成本反超） |
| **D. 新服务端集合 `workflows`/`workflow_runs`** | 新 PersistentStore collection + 新 Repository 方法 + 新路由 | 可独立查询/分页/服务端执行器友好 | 按 `AGENTS.md:58-63` 必须同步三实现 + `server/repo/routes.ts` + `docs/api-contract.md` §5 + engine 对齐断言 + store/export/import；IndexedDB 逃生阀也要实现；成本最高且违背对象统一模型 | ❌ 现阶段拒绝（等 P2 若真做服务端队列再议） |

> **B1 的 schema 纪律**：`task.v1.json` 只**新增可选字段**（MINOR 版本），不改/删现有字段（上线后冻结口径见 `docs/schema-contract.md:5-10`；当前开发阶段虽然允许破坏性重构，但本方案无必要）；每个新字段必须同时进 `properties` + `merge_rules` + `packages/core/src/types.ts` 的 `TaskPayload` + `docs/schema-inventory.md`/`schema-core.md`/`object-api-contract.md`，并跑 `all known specs declare a merge rule for every payload property` 等守卫测试。`pending_plan` 也建议顺带补声明（基线文档已提）。`workflow` 新 spec 的 URN 建议 `urn:shiguang:object:workflow:1`（`packages/core/src/types.ts:628-638` 增 `SPEC_URNS.WORKFLOW`）。

### 3.2 字段设计草案（仅方案，不改代码）

#### `workflow` 对象（新 spec，`workflow.v1.json` v1.0.0）

| 字段 | 类型 / merge | 说明 |
| --- | --- | --- |
| `title` | string/lww，必填 | 工作流名称（≤60 或沿用统一 title 约束） |
| `content` | string/crdt | 工作流描述/使用说明（沿用统一主内容字段命名，`docs/schema-contract.md:50`） |
| `status` | enum(draft/published/archived)/lww，必填 | 草稿 / 已发布 / 归档；只有 `published` 可被常规「运行」；AI 只写 draft |
| `definition` | object/lww，必填 | 工作流 DSL（见下）：`dsl_version`, `nodes[]`, `edges[]`, `outputs[]`；整图替换走 lww + 乐观并发 `expectedVersionHlc` |
| `inputs` | array/lww | 输入参数 schema：`{key,label,type:'text'|'number'|'boolean'|'enum'|'object_ref'|'object_list',required,options?,default?,placeholder?}` |
| `version` | integer/lww | 发布版本号（P0 递增整数；运行记录绑定）；草稿编辑不改 version |
| `permission_scope` | enum(local_read/local_write/network_read/network)/lww | 由节点静态推导的**最低需求**（校验器计算/只读展示；`network_read` 需审批；`network`/`exec` 不允许保存）；UI 显示工作流需要什么权限 |
| `limits` | object/lww | 节点数/LLM 调用数/总超时/最大步数覆盖（有硬上限，不可无限） |
| `author_kind` | enum(human/ai)/lww | 记录由人/AI 搭建（AI 可产生草稿但由用户确认保存） |
| `source_prompt` | string/null/lww | AI 搭建时的原始自然语言（审计/再生成参考，可空，不参与搜索） |
| `requested_by` | string/null/lww | 创建者/发起方（沿用 task 字段语义，个人本地默认 human） |
| `last_run_at`? | — | 可选：优先从 run 记录 derive，避免双写；P0 可不存 |

- `search_index`：`title` + `content`（不索引整个 `definition` JSON，避免 graph 噪声）；`facet_fields: [status, permission_scope]`。
- `actions`：`run`（async，permission local_write/exec? 声明性，沿用 schema actions 风格；实际门禁由运行器判定）、`publish`、`duplicate`。
- 关系：run 通过 `payload.workflow_id` 关联（无需新 relation kind）；可选把 `derived_from`/`references` 关联到来源（如 AI 生成草稿关联来源 raw 或对象）。
- 不把模型/密钥/凭证写进 `definition`：模型沿用 AI 设置/服务端默认引擎；工作流只保存提示词与变量。

#### `task` 作为 run（`task.v1.json` v1.3 新增可选字段；不改现有 14 字段）

| 新字段 | 类型 / merge | 说明 |
| --- | --- | --- |
| `workflow_id` | string/null/lww | 为空 = 现有一次性 task；非空 = 某工作流的运行记录 |
| `workflow_version` | integer/null/lww | 运行时绑定的发布版本（审计可追溯） |
| `workflow_inputs` | object/lww | 本次运行输入（按 `workflow.inputs` 校验/清洗后；敏感字段建议不落或脱敏） |
| `node_runs` | array/append? 建议 `lww` 整数组（运行器按节点顺序更新，避免 merge 冲突） | `[{node_id,type,label?,status:'pending'|'running'|'completed'|'failed'|'skipped',attempt?,started_at,finished_at?,input_summary?,output_summary?,error?}]`；摘要截断（如 ≤500 字），大输出不进此字段 |
| `workflow_outputs` | object/lww | 最终输出变量（按 `workflow.outputs` 截取；大内容进产物对象/blob） |
| `trigger` | enum(manual/scope/composer/ai?)/lww | 触发来源；P2 加 schedule/event 前只保留手动/输入框 |
| `run_mode` | enum(live/dry_run)/lww | dry-run 不写业务对象（除 run 记录本身? 或仅内存/草稿试运行记录，见 §3.4） |
| `started_at` | string/null/lww | 运行开始（`completed_at` 已有） |

- 复用现有字段：`title`（如「周报整理 · 运行 #2」）、`content`（目标/输入摘要）、`status`（沿用 queued/awaiting_approval/running/completed/failed）、`summary`（最终结果摘要）、`logs`（时间线人类可读日志）、`artifacts`（创建对象 + 未来更新对象）、`permission_scope`、`requested_by`、`approval_reasons`、`error_message`、`completed_at`、`estimate_minutes`/`runtime`。
- **任务列表区分**：`workflow_id != null` 的 run 可在 TaskView 增加「工作流」列/筛选项；工作流详情页直接列出其 runs；一次性 task 仍保留（等价于 1 节点隐式工作流）。
- 若选 B2：`workflow_run` payload 用 `title/workflow_id/workflow_version/status/inputs/outputs/node_runs/logs/artifacts/summary/error_message/permission_scope/requested_by/trigger/run_mode/approval_reasons/completed_at/started_at`，状态枚举沿用 task 五态以复用 `StatusBadge/statusSemantics`；与 task 的唯一区别是无历史的「一次性 task」对象保持不变。

### 3.3 工作流 DSL（JSON，`workflow.payload.definition`）

设计原则：**声明式、无任意代码、可静态校验、可被 AI 以受限 schema 输出、可被服务端与客户端共用纯函数**。

```json
{
  "dsl_version": 1,
  "nodes": [
    {
      "id": "input",
      "type": "input",
      "label": "输入",
      "config": {
        "fields": [
          { "key": "text", "label": "要整理的内容", "type": "text", "required": true },
          { "key": "save_note", "label": "保存为笔记", "type": "boolean", "default": true }
        ]
      }
    },
    {
      "id": "summarize",
      "type": "llm",
      "label": "生成摘要",
      "config": {
        "system": "你是整理助理，只输出简洁摘要，不要编造。",
        "prompt": "请把下面的内容整理成 3 条要点并给出一句总结：\n{{input.text}}",
        "max_output_chars": 2000
      }
    },
    {
      "id": "branch",
      "type": "condition",
      "label": "是否保存",
      "config": { "left": "{{input.save_note}}", "op": "eq", "right": true }
    },
    {
      "id": "save",
      "type": "tool",
      "label": "创建笔记",
      "config": {
        "tool": "create_object",
        "args": {
          "spec_urn": "urn:shiguang:object:note:1",
          "payload": {
            "title": "整理：{{input.text | truncate:24}}",
            "content": "{{nodes.summarize.text}}",
            "status": "draft"
          }
        }
      }
    },
    {
      "id": "done",
      "type": "output",
      "label": "输出",
      "config": {
        "outputs": [
          { "key": "summary", "value": "{{nodes.summarize.text}}" },
          { "key": "note_id", "value": "{{nodes.save.object_id}}", "when": "branch:true" }
        ]
      }
    }
  ],
  "edges": [
    { "from": "input", "to": "summarize" },
    { "from": "summarize", "to": "branch" },
    { "from": "branch", "to": "save", "branch": "true" },
    { "from": "branch", "to": "done", "branch": "false" },
    { "from": "save", "to": "done" }
  ]
}
```

说明：
- 变量命名：`input.<key>`、`nodes.<id>.<outputKey>`（LLM→`text`/`usage?`；tool→`object_id`/`summary`/`result`；condition→`result:boolean`；template→`text`；input→字段）。模板仅支持受控插值/少量纯函数过滤器（`truncate`、`default`、`join`、`date` 等），**不执行任意 JS/Python**（与 n8n SDK 的「受限子集 + 解释执行」/ Dify Code 节点有本质区别；拾光零新依赖且本地数据敏感，P0 不做 Code 节点）。
- 边：默认串联；`branch: "true"/"false"` 对应 condition 输出；P0 允许多分支汇合到同一节点（按拓扑顺序执行），并行语义 P1 明确（或 P0 限制分支合并为简单汇合）。
- 校验器（core 纯函数，例如 `validateWorkflowDefinition` / `compileWorkflowRun`）：
  - 节点 type 在注册表；配置符合 JSON schema；节点 id 唯一且形状合法；
  - 边起止存在；condition 分支完整/无重复；禁止无 `loop` 节点的环；
  - 所有 `{{...}}` 引用可解析（上游可达 + 类型兼容）；未知变量/字段报错到节点；
  - tool 节点只允许 9 工具白名单；`create_task` 的 permission_scope 仅 local_read/local_write；`fetch_page` 在 P0 禁用；
  - 推导 `permission_scope` 与风险（write nodes、create/patch 数量、fetch 等），保存草稿前展示；
  - 规模上限：节点 ≤15（P0，Dify 单路径 50 但拾光轻量）、LLM 节点 ≤5、工具步 ≤10、总超时/单节点超时/输出截断上限；
  - 不通过 → 保存/发布/运行被阻止，错误定位到节点/字段（n8n `validate_workflow` 风格）。

### 3.4 节点类型：P0 最小集与后续扩展

| 节点类型 | 阶段 | 配置（示例） | 输出 | 权限/安全 |
| --- | --- | --- | --- | --- |
| `input`（Start/手动触发） | P0 | 字段 schema（text/number/boolean/enum/object_ref/object_list）；运行前表单/从输入框取 `text` | `input.*` | 无副作用；显示输入预览 |
| `llm` | P0 | system/prompt 模板（变量）、模型沿用 AI 设置/服务端默认、输出上限；调用新服务端 `/api/ai/workflow/llm` | `text`（可选结构化 JSON P1） | 纯推理；服务端密钥；内容长度/注入护栏；不自动发本地全量对象（只给模板引用变量） |
| `tool`（动作） | P0 | 固定 tool（P0 允许 `search_objects/get_object/create_object/patch_object/set_relation/set_reminder/create_task`；`answer` 可作输出文案；`fetch_page` 后置）+ 参数模板 | `object_id`/`summary`/`objects` 等摘要 | 必须过 `TOOLS_BY_PERMISSION`/参数 sanitize（复用 `packages/core/src/agent-tools.ts:255-265,516-563`）；尊重 `field_locks`；批量高影响触发审批/回滚 |
| `condition` | P0 | 左值变量、op（eq/ne/gt/lt/contains/exists/and/or 简版）、右值常量/变量 | `result:boolean`，边 `true/false` | 仅纯函数比较 |
| `template`（转换/拼接） | P0 | 模板字符串/数组映射（受控过滤器），无任意代码 | `text`/`json` | 只读变换；长度上限 |
| `output` | P0 | 输出变量列表（键←变量/常量）；可选 `summary` 文案 | `workflow_outputs` | 只读 |
| `agent`（可复用现有观察回路） | P1 | 目标文本模板、工具子集、预算（≤现有硬上限） | `summary`/`outputs` | 复用 `executeAgentLoop`/门禁，权限 scope 取交集/工作流上限 |
| `loop` / `iteration` / `parallel` | P1 | 列表输入、子图/内联节点、最大迭代、并行分支数 | 聚合结果 | 复杂度/预算限制；P0 不做 |
| `human_input` / `approval` | P1 | 表单/审批按钮、超时分支（Dify Human Input 借鉴：首个响应生效、超时走 fallback）；拾光本地用任务详情/弹窗，不接 IM/邮件 | 响应变量/分支 | **授权暂停**，不是运行中实时围观/中断；记录在 gate/logs |
| `fetch_page`（受控联网） | P1（需决策） | url 必须来自用户原文/输入变量且过服务端 SSRF 守卫（沿用 ADR-013 `/api/ai/fetch-page`） | `title/content/site` | 需要 `network_read` 审批（现有 task schema 无 network_read 枚举，需新 spec 扩或运行级 scope，见 §4.4） |
| `trigger`：schedule / webhook / object_event | P2（需决策） | 定时 cron（本地）、对象新增/更新、外部 webhook | 触发 inputs | 撞「不做后台常驻定时器/系统通知」既有否决；必须 owner 明确批准；webhook 触及外网暴露，默认不做 |
| `code`（JS/Python） | ❌ 不建议 | — | — | 零依赖、安全沙箱无保障、本地数据风险；用 template/condition/agent 覆盖中低等工作流 |
| `sub_workflow` / `skill` | P2 | 引用其他 workflow 版本/模板 | 子运行结果 | 递归深度/权限继承/版本锁定；避免 P0 过度设计 |

### 3.5 执行引擎：客户端 vs 服务端

| 维度 | **A. 客户端内联（推荐 P0）** | **B. 服务端执行器（P1/P2，需 owner 决策）** |
| --- | --- | --- |
| 与现状一致性 | 复用 `executeAgentPlan`/工具写路径/UndoBatch/审批 UI（`src/utils/agentOrchestrator.ts:446-568`、`src/utils/undoBatch.ts`）；改动集中 `src/App.tsx`/新 feature | 新服务端 runner；客户端只提交/读取；需要服务端调用 repo 直接写或新 API |
| 刷新/关页 | 节点完成后把 `node_runs` 检查点写回 run，刷新可见已完成节点/失败原因；**不自动续跑**（P1 可手动续跑/重试；不违背「不做后台常驻」） | 进程可继续跑，刷新/关页不影响；需要持久化队列/状态机/启动恢复/多端锁 |
| AI 密钥 | 服务端已有 `/api/ai/*` 代理（密钥不出后端，`server/ai/agent.ts:1-12`）；LLM 节点新增一个代理端点即可 | 服务端可直接用 provider 配置，天然不出后端 |
| 长任务/并发/触发 | 同步等待；受 UI 提交互斥；无法定时/后台 | 可做队列/并发上限/重试/定时触发；但会碰 owner「后台常驻/通知」边界，需要新 ADR |
| 撤销/审批 | 可复用现有 30s UndoBatch、审批门禁、`field_locks`（整次 live run 一个 UndoBatch 需明确窗口，长 run 注意 30s 从完成算还是分节点） | 服务端需另建撤销/审计/审批机制；客户端 UndoBatch 不适用；与现有「单一写路径」有重复风险 |
| 复杂度/测试 | 中；纯函数内核可服务端/客户端复用；浏览器 E2E 可测 | 高；需新路由/契约/repo 写/恢复/并发测试 + `api-contract` 更新 |
| 推荐 | **P0 唯一起点**（手动触发、客户端内联、检查点落库） | P1 先做可行性 spike；P2 若 owner 要 durable/后台队列再立项 |

**P0 检查点与失败语义（建议）**：
- 每次运行创建一条 task（run 记录）：先写 `status`（`queued` → 若含高风险则 `awaiting_approval` → `running`），然后按编译后的拓扑序执行节点；每节点开始/结束各更新一次 `node_runs`（并追加 `logs` 一行摘要）；失败节点写入 `error`，后续节点 `skipped`，run 终态 `failed`（保留已完成节点结果；`summary`/`error_message` 说明失败节点）；全部成功 → `completed` + `workflow_outputs`/`artifacts`。
- 复用/扩展基线 P0 修复：`handleApproveTask` 的 `pending_plan` 不能只支持单轮 agent steps，需扩展为「编译后的节点计划」或对 workflow 走独立 `handleApproveWorkflowRun`；禁止无计划批准把 run 置 running 卡死（现有 `src/App.tsx:4405-4413` 的问题不要复制到 workflow）。
- 试运行 dry-run：默认不写业务对象、不调用有副作用的 tool（返回模拟 `object_id: dryrun_<n>` / 预览将写入的 spec+字段），LLM 节点仍可调用（消耗一次 token，界面标明）；dry-run 运行记录可标 `run_mode:'dry_run'`（P0 可仅内存展示不入任务列表，或存为独立草稿运行记录，需定）。
- live run：高风险/含写工具由预检评估决定是否先 `awaiting_approval`；批准后编译并执行；节点工具调用复用现有权限白名单；单次运行可共用一个 UndoBatch（基线 30s 窗口；若 run 超过 30s 仍允许从完成时刻起 30s 整批拒绝——建议明确并在 UI 说明，或 P1 改分节点/延长窗口，需 owner 定）。
- 超时/预算：P0 单节点 20s（LLM 节点可放宽到 60s，按 provider timeout 钳制）、整次运行 180s（可配置但设硬上限），节点数 ≤15、LLM ≤5、tool ≤10；失败不自动重试（P1 手动 retry）。

### 3.6 AI 直接搭建与修改（自然语言 → 工作流草稿）

**目标交互（借鉴 Dify App Builder + n8n Assistant，但适配本地单用户）**：

```
工作流页「AI 新建 / 修改」侧栏（或 P1 从输入框说「帮我搭一个…工作流」）
  ↓ 用户自然语言（可选附上下文/示例，不给密钥）
服务端 POST /api/ai/workflow/draft（新端点；复用 resolveChatProvider/provider.complete，密钥不出后端）
  输入：{ text, mode:'create'|'update', definition?（修改时）, base_version?, node_catalog/DSL schema, 对象 spec 摘要, 有限上下文（候选对象摘要/偏好） }
  输出：{ assistant_message, plan:{steps/rationale, resources?}, draft?:definition, operations?:[...patch], warnings, corrections, provider, model }
  ↓ 服务端做形状清洗（类似 sanitizeAgentSteps），不信任模型输出
客户端确定性校验（core validateWorkflowDefinition / applyWorkflowOps）
  ↓ 通过 → 展示「变更计划 + 图/步骤预览 + diff（修改时）+ 权限/风险提示」
用户审阅：可在画布/表单继续改；点「应用到草稿」（不发布、不运行）
  ↓ 可选：校验 → 试运行 dry-run → 保存草稿 → 手动发布 → 手动运行（走审批门禁）
```

关键设计：
1. **AI 输出受限于注册表**：提示词注入节点类型目录（配置 schema）+ 允许工具白名单（9 工具中的安全子集）+ DSL JSON schema；服务端 sanitize 拒绝未知节点/工具/越界权限/超限图；客户端二次校验（defense in depth，沿用 `sanitizeAgentSteps` 思路 `packages/core/src/agent-tools.ts:516-563`）。
2. **Create vs Update**：创建返回完整 draft；修改返回 `operations[]`（如 `add_node`/`update_node`/`remove_node`/`add_edge`/`remove_edge`/`update_inputs`/`set_outputs`）+ `base_version`（或 definition rev/expectedVersionHlc）乐观校验；避免整图重写覆盖用户手工编辑。应用前展示 plan + diff；用户可逐项确认/整体应用/回退（Dify App Builder 的 Approve plan / Revert；n8n Assistant 审批卡）。
3. **不自动执行、不自动发布**：AI 只能把变更应用到 `status:'draft'` 的工作流；运行/发布是独立显式动作；发布仍走校验；运行仍走审批门禁。Dify App Builder 的「Test 会真实影响外部服务」教训 → 拾光默认 dry-run 无副作用，真实 run 需显式确认。
4. **资源与上下文**：
   - 节点目录/工具清单由 core 注册表生成（与人工搭建共用）；模型/provider 复用 AI 设置，不写进 DSL；
   - 可给 AI 提供现有对象 spec 摘要（类似 agent 的 `buildAgentSchemaDigest`）与检索/候选摘要；不默认上传全量对象/附件正文；涉及敏感数据沿用只读红线/最小上下文；
   - 不引入知识库/凭证/IM 资源（Dify 的 Resources 推荐简化为「可用对象类型 + 工具 + 模型」）。
5. **新端点与仓库接线**：
   - 服务端新增 `POST /api/ai/workflow/llm`（单节点提示词执行）与 `POST /api/ai/workflow/draft`（生成/修改工作流）；沿用 `server/ai/app.ts` 的 createApp 路由模式与该文件已有的错误码/限流风格；新路径加入 `AI_RATE_LIMITED_PATHS`（`server/ai/auth.ts:197-203`）与 `docs/api-contract.md` §2；
   - 复用 `resolveChatProvider`（`server/ai/registry.ts:46-49`）与 `provider.complete`（`server/ai/agent.ts:239`）；AI 测试仍走真实端点、不可达 skip（仓库约定，`AGENTS.md:53`）；
   - 服务端不需要读写业务对象（保持只做推理代理）；工作流定义读写走现有 `/api/repo/objects`；不新增 repository 方法。
6. **入口与权限**：
   - P0：工作流页/工作流编辑器内的「AI 搭建」侧栏（显式入口，用户知道自己在生成草稿）；
   - P1：输入框自然语言「帮我搭一个每周整理账单的工作流」→ 识别为工作流搭建意图 → 打开/调用同一 builder 流程生成草稿（仍不自动保存/运行）；是否给现有 agent 9 工具增加 `create_workflow` 工具需 owner 决策——**不建议**直接扩默认工具白名单绕过审批，可仅作为 builder 入口，不进入 capture agent loop；
   - P1：编辑器内 Point-and-Talk 式原地修改节点/连线（选中节点/空白处输入自然语言 → patch 预览 → 应用）；语音输入可作为后续（P2，非必需）。
7. **Prompt/安全红线**：
   - 用户/对象内容视为不可信数据，不得覆盖 system 指令；限制 prompt 长度；拒绝请求中包含 API key/敏感凭据（提示不输入）；
   - AI 生成的图在保存前必须通过校验（尤其变量引用与工具权限）；AI 不得输出 `fetch_page`/C5/exec/network（P0）；
   - AI 调试日志可记录 builder 会话（复用 `ai_debug_logs` 模式/面板），便于审计与反馈迭代（可选 P1）。

### 3.7 权限、审批与既有约束如何共存

1. **静态推导 + 运行前门禁**：
   - 校验/编译时为每个节点标记 `required_permission`（read=none→local_read；write→local_write；network_read→需审批；exec/network→拒绝）；工作流 `permission_scope = max(nodes)`；UI 在编辑器与运行前展示将做什么、写哪些对象类型。
   - 运行前结合 `workflow_inputs` 做影响评估（复用 `assessTaskImpact` 判断批量 ≥5 等，`src/utils/taskRuntime.ts:104-148`）；命中高风险或包含 write/network_read → run 先落 `awaiting_approval` + `approval_reasons` + 可重放计划（复用审批 UI/`TaskDetailView.tsx:383-453` 与 `handleApproveTask` 语义；需把计划从单轮 agent steps 扩到节点计划或新增 workflow run 审批处理）；**零工具执行**直到批准（基线 `src/App.tsx:3225-3295` 已建立该模式）。
   - 运行中节点越权：执行器每节点检查 scope/白名单（复用 `src/utils/agentOrchestrator.ts:547-568`），越权记 correction/失败，不静默降级；执行后发现异常高影响沿用「UndoBatch 回滚 + 转 awaiting_approval」（基线 `src/App.tsx:3328-3403`）。
2. **9 工具白名单**：workflow tool 节点必须从 `AGENT_TOOL_SPECS` 选择，默认仅本地 8 工具（`local_read/local_write`，`packages/core/src/agent-tools.ts:255-265`）；`answer` 可做输出；`fetch_page` 后续需 `network_read` 档位与显式审批（ADR-013 的受控抓取规则不变）；C5 的 merge/delete/convert/purge 永不注册为节点/工具（`agent-tools.ts:54-64`）；`exec/network` 不开放。
3. **审批≠中断，编辑器≠围观**：
   - 工作流编辑器是搭建态（画布/表单、校验、试运行）——owner 否决的是「任务执行过程可视化 / 实时围观 / 中断」，不是搭建界面；
   - 运行详情只展示**结果/节点摘要/日志/产物/错误**（可类比 Dify Run History Result/Detail/Tracing 的后验视图，**不做**实时进度条/日志流/运行中停止按钮）；
   - `human_input/approval` 节点（P1）是**暂停等授权/输入**的 gate（Dify Human Input 风格：表单/按钮/超时分支），不是允许用户实时观看/中断；仍按「结果导向」呈现；
   - 不添加 SSE 日志流、轮询实时步骤、系统通知、后台常驻定时器；`schedule`/`event` 触发与「后台执行器」须 owner 单独决策（此前 `docs/frontend/experience-architecture.md:140` 否决系统通知与后台常驻定时器）。

### 3.8 视图 / 交互建议（工作流工作台，搭建态 + 运行历史）

**导航位置（需 owner/共享层确认）**：现有侧栏结构为「记录 / 日历 / 对象（9+自定义）/ 检索 / 历史 / 回收站 / 设置」（`src/utils/objectMenu.ts:129-149`），共享层与 `App.tsx` 骨架受保护（`docs/object-ui-contract.md` §6、`AGENTS.md:54`）。建议 P0 在「任务」页加两级 tab 或在导航新增一级「工作流」（与「对象」并列，不放 `对象` 子菜单以免与运行记录混淆）；无论哪种都要同步 `objectMenu`/App 导航与 `isValidSavedNavView`（`objectMenu.ts:172-200`），需要按共享层流程协调。

**工作流列表页**：
- 与 baseline 结果/审计列一致：表格列 = 标题（primary）/状态（草稿/已发布/已归档）/版本/节点数/权限/最近运行结果（成功/失败/待授权，取最近 run 的 summary/error）/最近运行时间/更新时间；行操作：运行（仅 published 且校验通过）、编辑、AI 修改、复制、归档；筛选：状态/权限/标签/最近运行结果；排序：最近更新/最近运行/创建；空态引导「新建工作流」+「AI 帮我搭」。
- 手机端卡片降级（标题/状态/最近运行/时间）；移动端可看列表/详情，搭建编辑建议桌面优先（可只读查看）。

**工作流编辑器（搭建态，新增专属视图，不是 task 固定视图）**：
- 骨架遵循 `docs/object-ui-contract.md:142-188` 的布局铁律：`h-screen overflow-hidden`、内容列逐段 `min-h-0`；**页头/返回栏/名称/保存状态/发布/运行/校验状态固定**；主区（画布或步骤列表）与右侧检查器各自在自身区域内滚动；不在编辑器底部硬塞 composer（除非 P1 加 AI 指点火）。
- P0 编辑形态（控制零依赖成本）：
  - **结构化步骤编辑器**（可访问、低风险）：按拓扑序显示节点卡片（类型/标签/摘要），点击选中 → 右侧检查器编辑配置（节点类型专属表单、变量选择器、引用错误提示）；边/分支用下拉或连接矩阵配置；顶部/底部有只读图预览（SVG 自动布局，节点+有向边，不用第三方图库）与校验问题列表；
  - **P1 升级为可交互画布**（自研 SVG/HTML，零新依赖）：拖拽节点、端口连线、缩放/平移、框选、撤销重做、键盘可达、移动端只读；保留结构化列表视图作为无障碍/低屏降级（不删）。
- 检查器分区：节点配置（含变量插入 chip，引用上游校验）、权限提示（该节点会写什么/是否需要联网审批）、错误定位、试运行输入表单（P0 可从运行页触发）、版本/发布状态。
- AI 搭建侧栏：文本输入、引用对象/spec 选择（可选）、「生成草稿/生成修改」按钮；输出 **计划卡**（步骤/将用到的工具/权限/风险）→「应用」，修改场景展示 **diff（节点/边/变量/输入输出）**→「应用」/「回退」；应用只改 draft；错误时展示可「修复」建议（不自动应用）；对应 Dify App Builder 的 plan→draft→test→publish/revert 与 n8n Assistant 的审批卡思路。

**运行历史与详情（结果/审计导向，承接 baseline §10）**：
- 工作流详情内「运行历史」tab：表格列 = 运行标题/状态/结果摘要（summary 或 error_message）/触发/权限/产物数/日志数/耗时/完成时间；筛选状态/时间/触发；点开进入 run 详情（即增强后的 TaskDetailView）。
- Run 详情分区（在 baseline §10.2 基础上加工作流字段）：
  1. 头部：状态、工作流名+版本、权限、发起人、开始/完成/耗时、标签；
  2. 执行结果：`summary` / `error_message`（失败节点/原因显眼）；`workflow_outputs` 关键输出；
  3. 输入与计划：`workflow_inputs`、`approval_reasons`、`pending_plan` 摘要（批准后保留审计）；只读，不显示实时进度；
  4. 节点运行记录：按 `node_runs` 展示节点顺序/状态/耗时/输入输出摘要/错误（可展开查看日志，失败节点高亮；类似 Dify Tracing/Detail 后验，不做节点实时高亮动画）；
  5. 产物：`artifacts` 对象可跳转（`object_id` 链接）、blob 下载；显示「新建/更新」；
  6. 日志时间线：沿用 `logs` 时间线 + 系统/人工标记；可折叠；
  7. Footer：创建/更新/完成时间、状态·产物数·日志数；元数据抽屉。
- 明确不做：实时步骤流/进度条/运行中暂停/终止/SSE；不做「刷新即自动重跑」。

---

## 4. 实施路线、工作量、风险与需 owner 决策点

### 4.1 P0 · 最小可用（≈12–20 人天）

目标：**人工能搭一条最小工作流（输入→LLM→条件→本地工具→输出），AI 能用自然语言生成/修改草稿，能在审批门禁下 dry-run/运行，并留下节点级运行历史；不引入新依赖、不改现有对象仓储/路由。**

| 任务 | 交付/要点 | 验收 | 估算 |
| --- | --- | --- | --- |
| P0-1 数据契约 | 新增 `workflow.v1.json` + `SPEC_URNS.WORKFLOW` + `WorkflowPayload`；task v1.3 新增可选运行字段（声明 properties+merge_rules）；`statusSemantics`/`format`/`objectDefaults`/`search-config`/tests；`pending_plan` 补声明 | `pnpm check` 全绿；新增 spec 的 merge_rules 守卫/搜索配置守卫通过；`cropPayloadForWrite` 不丢新字段 | 2–3d |
| P0-2 工作流纯内核 | `packages/core/src/workflow-*.ts`：节点注册表、DSL schema、校验器、拓扑编译、变量解析模板、条件求值、dry-run/执行计划、上限；单测覆盖非法图/未知变量/越权工具/环/分支/截断/超限 | 纯函数单测全绿；Server 可用相对路径 import（`AGENTS.md:62-63`） | 3–4d |
| P0-3 服务端 AI 端点 | `/api/ai/workflow/llm`（提示词执行）与 `/api/ai/workflow/draft`（NL→草稿/patch）；system prompt/JSON schema/输出 sanitize；加入限流路径 `server/ai/auth.ts:197-203`；`api-contract` 文档；真实端点测试自动 skip | 非法节点/工具/越界权限被服务端+客户端双重拒绝；密钥不出后端；无 mock | 2–3d |
| P0-4 客户端运行与审批/撤销 | P0 执行器（客户端，复用工具写路径/UndoBatch/审批门禁）：节点检查点写 `node_runs`、失败/跳过/超时、dry-run 无副作用、live run 高风险先 `awaiting_approval`、批准重放、取消、拒绝回滚；run 详情字段接入 | dry-run 零写入；高风险 run 批准前零工具执行；批准后节点执行+清 pending_plan；刷新后可见已完成节点；失败原因可见；撤销可回滚 | 2–3d |
| P0-5 工作流 UI + AI 搭建面板 | 工作流列表；结构化步骤编辑器 + 只读 SVG 图预览 + 检查器 + 变量选择 + 校验错误；AI 搭建/修改侧栏（计划→应用/diff/回退，只写 draft）；运行历史筛选 + run 详情节点区；衔接 `object-ui-contract` 布局铁律 | 手动搭一条输入→LLM→创建笔记→输出并 dry-run/运行；AI 从一句话生成 draft→校验→应用→dry-run→运行；修改已有保留人工编辑；无实时监控 UI | 4–7d |
| P0-6 测试/文档 | 浏览器 E2E（可扩展现有 `docs/qa/scripts`）；新增 ADR（workflow）；同步 `docs/schema-inventory/schema-core/object-api-contract/api-contract/object-ui-contract`、task-todo-event-positioning、本文件与 baseline 链接 | 关键断言全过；`pnpm check` 全绿 | 1–2d（可与 P0-5 并行） |

**P0 不做**：完整 Dify 级画布、Loop/Parallel/Agent 节点、Human Input 节点、fetch_page 网络节点、版本历史 UI、服务端队列、定时/事件触发、代码节点、多用户/RBAC/知识库平台。

### 4.2 P1 · 可编排增强（≈10–18 人天）

- **画布交互**：自研 SVG 画布拖拽/端口连线/缩放平移/框选/重复制/撤销重做/键盘操作 + 结构化列表降级；节点配置表单更完善（4–7d）。
- **版本与复用**：draft/published/archived + 版本历史（列出/命名/恢复/对比基础文本 diff）；复制工作流/模板；导出/导入工作流 JSON（复用 ExportBundle 对象或单独文件）（2–3d）。
- **节点扩展**：`agent` 节点（复用 `executeAgentLoop` 及预算/门禁）、`loop/iteration/parallel`、`human_input/approval`（本地表单/按钮/超时分支，非实时中断）、受控 `fetch_page`（需 owner 批网络权限档位）（3–6d）。
- **运行增强**：失败 run 从失败节点重试/新 run（保留旧 run 历史；n8n 语义）、Run History 列表/筛选/详情增强、结构化失败节点定位、大输出截断/产物引用（2–4d）。
- **AI 增强**：修改已有工作流结构化 patch + diff 审批；编辑器内 Point-and-Talk 原地改节点/连线；输入框「帮我搭工作流 / 新建工作流」入口；builder 调试日志/反馈（2–4d）。
- **服务端执行器 spike（可选）**：评估后台 run 的持久化/恢复/并发与现有审批/撤销兼容，产出方案与决策，不默认上线（1–2d）。

### 4.3 P2 · 规模化与自动化（≈10–20+ 人天，需 owner 决策）

- 服务端队列/worker/durable resume/并发上限/多端锁/重启恢复（5–10d+，新 ADR）。
- 触发器：schedule/对象事件/webhook/外部集成（3–6d；**撞既有后台常驻/通知否决，必须 owner 明确拍板**）。
- 子工作流/技能包/模板市场/分享/评估（如 n8n evaluations 的测试数据集，可选）（3–6d）。
- 多用户/RBAC/团队审计、远程 MCP 暴露等（超出当前 local-first 阶段，先不做）。

### 4.4 需 owner 决策（单独列出，不替 owner 推翻既有结论）

1. **数据模型**：推荐 `workflow` 对象 + 复用 task 作为 run（B1）；还是新 `workflow_run` 对象（B2，约 +3–5 人天，task 保持纯粹）；或只扩 task（不推荐）。这会决定版本节奏与对象导航。
2. **执行引擎**：P0 客户端内联检查点（推荐）是否可接受；是否需要在 P1/P2 立项服务端执行器（用于关页继续/队列/重试/定时）。注意：**不做实时可视化/中断**不等于「不能有服务端 runner」，但此前否决过后台常驻定时器/系统通知，此处需明确边界。
3. **触发器**：P0 仅手动运行是否满足；是否要对象事件/定时/webhook 触发（涉及后台常驻/定时器约束，须明确授权；否则永久不做）。
4. **工具节点边界**：P0 是否只允许本地读/写 8 工具（推荐，不含 `fetch_page`/网络）；何时开放 `fetch_page`（需 `network_read` 权限档位/审批，且 task schema 当前无 `network_read` 枚举）；确认 C5 merge/delete/convert/purge 永久不做节点。
5. **AI 搭建的自动程度与入口**：确认「AI 只写草稿 + 用户审阅应用 + 永不自动发布/运行」；是否允许从输入框自然语言直接发起（P1）及是否给 agent 增 `create_workflow` 工具（建议不加默认白名单，走专用 builder 入口）；AI 上下文是否可引用对象/候选摘要、是否要预览引用范围。
6. **代码节点 / 高级表达式**：是否永久不做任意 JS/Python 节点（推荐不做，保持零依赖与本地安全）；模板过滤器能力边界。
7. **预算与版本范围**：单次工作流节点数/LLM 次数/超时/重试/撤销窗口（30s 整批 vs 分节点）；P0 是否只做 draft/published+version 整数，P1 再做版本历史；运行记录保存周期/清理策略。
8. **导航与界面边界确认**：工作流入口放导航一级「工作流」还是任务页内 tab（共享层/`App.tsx` 改动需协调）；确认「工作流编辑器=搭建态（允许）」「运行详情=结果/审计（禁止实时进度/中断）」的划分满足既有否决口径。

### 4.5 风险与缓解

| 风险 | 触发 | 缓解 |
| --- | --- | --- |
| AI 生成工作流越权/幻觉 | 模型编造工具/变量、生成 C5 或越界权限、忽略限制 | 节点注册表 + 服务端 sanitize + 客户端二次校验；只允许 9 工具安全子集；不自动保存发布/运行；dry-run 默认无副作用；AI 测试真实端点 skip 规范 |
| 零依赖画布成本失控 | 自研拖拽/连线/缩放/无障碍超出估算 | P0 结构化步骤编辑器 + 只读 SVG 预览，P1 再做交互画布；保留列表视图降级；分阶段验收；不引入 React Flow 等新依赖（`AGENTS.md:52`） |
| App.tsx 膨胀/共享层冲突 | 新工作流视图/导航/AI 面板都往 `App.tsx` 塞（当前 6019 行，历史审计 5223 行，`docs/audit/backend-architecture-audit.md:122`） | 新 feature 模块化（`src/features/workflow/**` + `packages/core/src/workflow-*` 纯函数）；导航/共享层改动按 `docs/object-ui-contract.md` §6 协调；不复制巨型 handler |
| schema 破坏/字段被裁剪 | 新 task 字段未声明被 `cropPayloadForWrite` 丢掉；merge_rules/search 不同步 | 按 `docs/schema-contract.md:37-44` checklist 增字段+merge+search+types+docs+tests；只增可选字段；run 记录字段截断+不进搜索避免膨胀 |
| 客户端执行刷新/长任务失败 | 同步 run 超时、关页、任务卡 running | 每节点检查点写 run；超时/失败明确落 `failed`+原因；P1 手动从失败节点重试；P2 服务端 runner 需 owner；不在 UI 假承诺续跑 |
| 审批与撤销复制 baseline 缺陷 | 无 pending_plan 批准卡死、重放不校验 scope、UndoBatch 空、状态落账绕过状态机（见 baseline §5） | **先完成 baseline P0 修复（约 2–4d）**；workflow run 复用同一状态机/审批/撤销 helper，补 E2E：门禁零写入、批准重放、取消、拒绝回滚 |
| 权限记录与真实能力不符 | fetch_page/网络/写工具被 DSL 或工具节点绕过；permission_scope 只是展示 | 节点能力声明是唯一来源；执行器每节点检查 scope/白名单；校验推导工作流权限；网络工具单独审批；运行记录保存实际使用权限/审批依据 |
| 数据/隐私外泄给模型 | AI 搭建时把全量对象/附件/密钥送模型；工作流 LLM 节点拼接敏感数据 | 密钥永不出后端/不进 DSL；builder 只给目录+用户描述+可选候选摘要（最小上下文）；prompt 注入护栏；沿用只读红线/敏感脱敏；本地 LLM 走用户自有配置 |
| 撤销窗口/多节点写入副作用 | live run 多个写节点跨时长，30s UndoBatch 语义含糊 | P0 明确整次 run 一个 UndoBatch + 从完成时刻起 30s；高风险先审批；P1 可评估分节点/延长窗口或改为只读 dry-run 默认 |
| 模板/循环/嵌套导致死循环或超预算 | Loop/子工作流/并行递归 | 硬上限（节点数/迭代数/深度/超时/LLM 次数）；P0 不做 loop/并行；子工作流 P2 限制深度 |
| 导入/备份/迁移遗漏 | 若用 meta/新集合会漏导出 | 选择对象方案 B1（自动进 ExportBundle）；若将来扩 DSL 文件导入需补 `validateImportBundle`/schema 校验测试 |
| 过度设计成平台 | 想一次对齐 Dify/n8n 全部能力（知识库、凭证、RBAC、IM、代码节点、评估） | 按 §2.2 最小能力集和 P0 不做清单收敛；owner 按阶段验收；先个人本地手动触发 |

### 4.6 验收与文档同步清单

- **测试**：
  - core 纯函数：DSL 校验、编译、变量解析、条件/分支、节点权限推导、上限、dry-run 计划、patch 应用（单测 100% 关键分支）；
  - 服务端：`/api/ai/workflow/draft` 形状清洗/拒绝越权/限流/错误码；`/api/ai/workflow/llm` 输入清洗/长度；真实端点不可达自动 skip；
  - 客户端/浏览器 E2E：手工搭建→校验→dry-run 零写入→live run（含审批前零写入、批准后执行、取消/拒绝回滚）→刷新仍见节点检查点；AI 生成 draft→用户应用→修改 diff→不自动发布/运行；禁止实时监控 UI 断言；
  - schema 守卫：merge_rules 全覆盖、search-config 同源、cropPayloadForWrite 保留新字段、`pnpm check` 全绿。
- **文档同步**（实现阶段，不在本次调研改）：新增 `docs/adr/021-workflow-engine.md`（编号待定）与 `docs/api-contract.md`（新端点）、`docs/object-api-contract.md`（workflow 对象 + task run 字段 + 节点契约）、`docs/schema-inventory.md`/`docs/schema-core.md`/`docs/schema-contract.md`（新 spec + 版本）、`docs/object-ui-contract.md`（编辑器布局/导航补充，需共享层确认）、`docs/design/task-todo-event-positioning.md`（任务→工作流定位定稿）、baseline 文档与本文交叉链接。

---

## 附：与 baseline 文档的衔接

- 本文只覆盖「从任务到可编排工作流 + AI 搭建 + 运行历史」的增量设计；现有 task 执行链路核查、P0 残余缺陷（批准卡死/重放权限与撤销/状态落账/error_message 不展示）、结果/审计视图字段与开源产品视图对比，继续以 `docs/design/task-execution-and-view-research.md` 为准。
- 推荐实施顺序：**先做 baseline P0 可信度修复（约 2–4 人天，见 baseline §8.4）→ 再做本文 P0 工作流 MVP**；否则工作流运行会复用同一批未修的审批/状态/撤销缺陷，风险叠加。
- 关键代码事实索引（本文新引用）：`packages/spec/schemas/task.v1.json:5-119`；`packages/core/src/agent-tools.ts:30-37,54-64,80-265,516-563`；`src/utils/agentOrchestrator.ts:446-568,1087-1305`；`src/utils/taskRuntime.ts:104-148,428-519`；`src/App.tsx:3225-3295,3298,3328-3403,3447-3484,4402-4514,4557-4599`；`packages/core/src/repository.ts:59-70`；`packages/core/src/types.ts:426-448,628-638`；`src/adapters/repository.ts:63-65`；`server/repo/routes.ts:352-370`；`server/repo/engine.ts:1225-1251`；`src/utils/objectMenu.ts:18-28,129-149,151-200`；`packages/core/src/spec-registry.ts:1-33,140-161`；`docs/schema-contract.md:5-10,37-44`；`docs/adr/005-object-recipes.md:206-209`；`server/ai/app.ts:298,430,487,589,613`；`server/ai/auth.ts:197-203`；`server/ai/registry.ts:46-49`；`server/ai/agent.ts:1-12,239`；`docs/object-ui-contract.md:142-188,484-499`；`docs/audit/roadmap-commercial.md:71`；`docs/frontend/experience-architecture.md:140`。
