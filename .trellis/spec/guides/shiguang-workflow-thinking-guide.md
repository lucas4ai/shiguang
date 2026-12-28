# 拾光工作流思考指南（Trellis 协作）

> 面向在本仓库工作的 AI worker / 开发者：动手前用这套问题清单校准方向，避免「没想到」类返工。
> 与 `AGENTS.md`、`docs/object-ui-contract.md`、`.trellis/workflow.md` 配套使用。

---

## 1. 开工前五问

1. **契约在哪？** 改代码前先定位权威文档：UI/布局 → `docs/object-ui-contract.md` §4.4；字段/schema → `docs/schema-core.md` + `docs/schema-contract.md`；HTTP/数据面 → `docs/api-contract.md`；架构决策 → `docs/adr/*`。文档与代码冲突时以文档为基线并同步修文档。
2. **哪一层拥有这段逻辑？** 纯函数逻辑 → `packages/core`（无 IO/无 DOM，可双端复用）；业务编排 → `src/` 或 `server/`；派生索引 → 只由服务端用 core 纯函数维护。**同一逻辑只能有一个归属**。
3. **改这一处要连带同步哪几处？** 用 `grep` 搜常量/键名/字段/枚举（Pre-Modification Rule）：例如改 repository 方法要同步三实现 + 路由 + api-contract §5；改字段要同步 schema + 三份 schema 文档 + prompt + 测试。
4. **这会破坏谁的工作区？** Orca 下常有并行 worker（不同 worktree）：明确写范围（只动自己任务相关文件）；共享层（`src/components/shared/`、`src/design/`、`src/App.tsx` 导航骨架）与非本任务对象页不随意改写。
5. **怎么证明它好了？** 先想验收口径：`pnpm check` 全绿、新增纯函数有单测、UI 改动浅/深色截图、服务端改动路由/对齐测试、线上验证（如适用）。

## 2. 本仓库特有的红线

- **零新依赖**：React 19 + Tailwind 4 + 现有 `lucide-react` + `@shiguang/core`；不引状态库/测试框架/日志库/SQLite/S3 SDK（S3 手写 SigV4）。
- **布局铁律**：页面骨架固定、只有内容区滚动、composer 是 `shrink-0` 成员、滚动列每段 `min-h-0`；不要复活已删的 `.sg-main-grid` / `--sg-composer-space`。
- **Typography 唯一 6 档（12/13/14/16/20/24）**：不加 `text-[Npx]`、不新增档位；时间/金额一律 sans + `tabular-nums`。
- **AI 边界**：服务端独占密钥、只做形状清洗；存在性/白名单校验在客户端；AI 输出必须先过 `validateObjectPayload` + 作用域过滤。
- **AI 测试禁 mock**：`server/ai/*.test.ts` 走真实端点（线上智谱官方；本地福昕网关 `llm-api.fuxinsoft.cn`），不可达自动 skip。
- **服务端引用 core 用相对路径** `../../packages/core/src/index`（裸包名会被 esbuild 漏打包）。
- **业务失败 ≠ 5xx**：剪藏抓取 / fetch-page / 文档解析业务失败是 HTTP 200 `{ ok:false, reason }`；只有入参非法/SSRF/超限才 4xx。
- **只读红线**：敏感内容或「只问我别记下来」→ 只回答、零写入（`items`/`steps` 为空）。
- **上线前允许破坏性重构**：阶段规则放宽字段/契约重排，但必须同步文档 + 测试 + 迁移路径（`payload-migration.ts`）。

## 3. 跨层思考触发点（本项目版）

- 改 `ShiguangRepository` 接口 / 集合 / 派生状态 → 读 `Cross-Layer Thinking Guide` + `database-guidelines.md`，核对六处同步清单。
- 改对象字段 / 合并规则 / 锁语义 → 同时想 `applySyncOp`、`field_locks`、检索投影、提醒派生、AI prompt/输出契约、UI 表单/表格列。
- 改 UI 共享组件 → 同时想 9 个对象页 + 首页 + 日历 + 移动端（`h-11 sm:h-7`、44px 热区）+ 浅/深色 + 键盘/触屏可达。
- 改 AI 分流 → 同时想 prompt 允许清单（9 内置 spec）、硬规则编号、object 作用域上下文注入、citation 白名单、只读红线、pipeline 快照测试。
- 新增定时/后台行为（提醒、每日结算、轮询）→ 明确谁调度（浏览器决定，服务端不主动调度）、失败是否静默、幂等键是否稳定。

## 4. 任务与提交节奏（Trellis）

1. 在 `.trellis/tasks/<MM-DD-slug>/` 有任务目录（`task.json` + `prd.md`，可选 `design.md` / `implement.md`）；开始工作用 `python ./.trellis/scripts/task.py start <name>`。
2. 规划阶段整理 `implement.jsonl` / `check.jsonl`（`task.py add-context <name> <action> <file> <reason>`），让子代理拿到本任务需要的 spec/research 上下文；`task.py validate <name>` 通过才能 `start`。
3. 一次任务一个目标、小步改；每次改完跑 `pnpm check`；提交信息用中文说明「为什么 + 改了什么」。
4. 收尾：`task.py finish` + `task.py archive <name>`（归档写 `status=completed`）；有新学到的模式回写 `.trellis/spec/`，用 `add_session.py` 记一条 workspace journal。
5. 并行在途工作（如 R8 UI 改造、手机端真机复验）在 `.trellis/tasks/` 里有登记，不要重复实施或抢改其文件。
6. **Trellis 操作注意点**：
   - 补本地 `.developer` 用交互式 `trellis init -u lucas`，**不要加 `-y`**（非交互会重写 `config.yaml` 与模板、覆盖已填实 spec）；误覆盖用 `git restore --source=HEAD --staged --worktree -- .` + `git clean -fd` 恢复。
   - `task.py start` / `archive` 要求任务有独立分支（`set-branch`，不能是 `main`）；无 hook 会话设 `TRELLIS_CONTEXT_ID`。
   - `implement.jsonl`/`check.jsonl` 引用文件受 `context_injection.max_file_bytes`（默认 32768B）限制，超大会截断（如 54KB 的 `docs/object-ui-contract.md`）——优先引用小 spec，或显式调大阈值。
   - 收尾：工作提交 → `finish` → `archive` → `add_session.py` 分步记账，不 amend；并行 worker 时先 `git fetch && rebase origin/main`。
   - 完整说明见 `docs/design/trellis-workflow.md`。

## 5. 验收前自检

- [ ] `pnpm check` 通过（typecheck / 全量测试 / build）。
- [ ] 新增或修改的纯函数有同目录 `*.test.ts`。
- [ ] 受影响的契约文档已同步（api-contract / schema-* / object-ui-contract / ADR）。
- [ ] 没有引入新依赖、没有 `any` 逃逸、没有 `TODO` 占位。
- [ ] UI：浅/深色 + 移动端 + 无障碍要点（aria-label / focus-visible / hover 补 focus+click）。
- [ ] 报告写清：做了什么、发现/验证了什么、还剩什么（含未推/未部署事项）。
