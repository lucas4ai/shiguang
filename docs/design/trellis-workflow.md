# Trellis 使用手册（拾光仓库）

> 本仓库用 [mindfold-ai/Trellis](https://github.com/mindfold-ai/Trellis)（npm 包 `@mindfoldhq/trellis`，当前 CLI 0.6.17）管理 AI 协作流程：**spec 注入、任务台账、会话 journal** 都持久化在仓库里，任何 agent（Orca pi worker / Codex / 本地 pi 会话）按同一套规范干活。
> 规范正文在 `.trellis/workflow.md`；本手册是面向拾光仓库的落地速查，两者冲突时以 `workflow.md` 与 `.trellis/scripts/task.py --help` 为准。

---

## 1. 仓库里有哪些 Trellis 文件

| 路径 | 作用 | 是否提交 |
| --- | --- | --- |
| `.trellis/workflow.md` | 流程规范：Phase 1 Plan / Phase 2 Execute / Phase 3 Finish、每步必做项 | 提交 |
| `.trellis/config.yaml` | 项目配置：`default_package: core`、`packages`（core/spec）、`context_injection` 阈值 | 提交 |
| `.trellis/spec/` | 分层编码规范（见 §2） | 提交 |
| `.trellis/tasks/` | 任务目录：`prd.md` / `design.md` / `implement.md` / `research/` / `implement.jsonl` / `check.jsonl` / `task.json`；已完成移入 `archive/{YYYY-MM}/` | 提交 |
| `.trellis/workspace/lucas/` | 个人会话 journal（`index.md` + `journal-N.md`，每次收尾 `add_session.py` 追加） | 提交 |
| `.trellis/scripts/` | Python 自动化：`task.py`、`get_context.py`、`add_session.py` 等（Python 3.9+） | 提交 |
| `.trellis/.developer` | 本 checkout 的开发者身份（`name=lucas`），gitignored | 不提交 |
| `.trellis/.runtime/` | 会话级当前任务指针，gitignored | 不提交 |
| `.pi/` | Pi Agent 平台文件：`prompts/`、`skills/`、`agents/`、`extensions/trellis/`、`settings.json`（Orca pi worker 的入口） | 提交 |
| `.codex/` | Codex 平台文件（skills/hooks 等，AGENTS.md 有回退指引） | 提交 |
| `.agents/skills/` | 跨平台共享技能层（agentskills.io 标准） | 提交 |
| `AGENTS.md` 末尾 `<!-- TRELLIS:START -->` 块 | 告诉任何 agent：先读 `.trellis/workflow.md` 与对应 spec；块外正文不受影响 | 提交 |

首次在主 checkout 补本地身份（`.developer` 不提交，每个 checkout 各自一份）：

```bash
# 确保 HEAD 与 origin/main 同步后，交互式运行（不要 -y，见 §6 踩坑）
trellis init -u lucas
```

## 2. Spec 索引（写码前先读对应层）

```bash
python ./.trellis/scripts/get_context.py --mode packages
```

| 层 | 入口 | 内容 |
| --- | --- | --- |
| core / frontend | `.trellis/spec/core/frontend/index.md` | 目录结构、共享组件（ObjectPageShell/ObjectTable/GlobalCalendarView/ScopeComposer）、hooks、状态管理、样式主题（6 档字号/浅深色）、质量门禁、类型安全 |
| core / backend | `.trellis/spec/core/backend/index.md` | server 结构、`/api/repo` 与 `/api/ai` 路由形状、错误处理、JSON 落盘+WAL+HLC、结构化日志、真实端点测试、六处同步清单 |
| spec / schema | `.trellis/spec/spec/schema/index.md` | `packages/spec` JSON Schema 与 `packages/core/src` 模块地图、信封/必填/合并锁语义、纯函数测试 |
| guides | `.trellis/spec/guides/index.md` | 通用思考指南（code-reuse / cross-layer）+ 拾光专属 `shiguang-workflow-thinking-guide.md` |

**何时更新 spec**（Phase 3.3，必过一遍判断）：出现新约定/新模式、修 bug 挖出可复用的防坑规则、新的技术决策。更新与本次改动同批提交。

## 3. 任务体系与当前台账

```bash
python ./.trellis/scripts/task.py list                # 活跃任务
python ./.trellis/scripts/task.py list-archive        # 已归档
python ./.trellis/scripts/task.py current --source    # 当前活跃任务
python ./.trellis/scripts/task.py validate <task>     # 校验 prd/design/implement/jsonl
```

任务目录约定：

- `prd.md` — 需求、约束、验收标准（不放实现细节）
- `design.md` — 复杂任务的技术设计/边界/验证与回滚
- `implement.md` — 实施 checklist、验证命令、回滚点
- `research/` — 调研与审计证据（一个主题一个文件）
- `implement.jsonl` / `check.jsonl` — 给 implement / check 子代理注入的 spec + research 清单，每行 `{"file": "...", "reason": "..."}`；`task.py validate` 通过后 `task.py start` 才放行

当前任务台账（2026-12-28）：

| 任务目录 | 状态 | 说明 |
| --- | --- | --- |
| `12-28-ui-r8-no-flicker-hig/` | in_progress | 第八轮 UI：对象切换去闪烁 + Apple HIG；由 Orca worker `ctx_d2d3b26de6cf` 实施，已推 `52bbb67`；**其他 worker 勿重复实施** |
| `12-28-mobile-real-device-verify/` | waiting | 手机端真机复验（对应 Orca Item #34），等 owner 真机验证 |
| `12-28-doc-walkthrough-trellis-flow/` | 已完成（归档 `archive/2026-12/`） | 本手册与流程走查样例（Plan/Execute/Finish 全流程第一例） |

## 4. 标准流程速查（worker 开工 / 收尾）

**开工（Phase 1 Plan）**

```bash
python ./.trellis/scripts/task.py create "<标题>" --slug <name> --description "<交付物一句话>"
# 写 prd.md；复杂任务补 design.md / implement.md；调研写 research/
python ./.trellis/scripts/task.py add-context <task> implement <spec-or-research> "<为什么>"   # 3~6 条即可
python ./.trellis/scripts/task.py add-context <task> check <spec-or-research> "<为什么>"
python ./.trellis/scripts/task.py validate <task>
python ./.trellis/scripts/task.py start <task>                 # status: planning → in_progress
```

**执行（Phase 2 Execute）**：按 prd/design/implement 小步实现 → 质量检查（`pnpm check` + 本层 spec index 的 Quality Check 全量对照）。无 hook 的会话（如 bot 里直接跑 CLI/scripts）需指定会话身份：

```bash
export TRELLIS_CONTEXT_ID=tesx-home          # PowerShell: $env:TRELLIS_CONTEXT_ID='tesx-home'
```

**收尾（Phase 3 Finish）**

```bash
python ./.trellis/scripts/task.py set-branch <task> <feature-branch>   # archive 要求独立分支，不能为 main
python ./.trellis/scripts/task.py finish
python ./.trellis/scripts/task.py archive <task>                        # 移入 archive/YYYY-MM/，status=completed
python ./.trellis/scripts/add_session.py --title "<标题>" --commit "<hash>" --summary "<摘要>"
```

提交前：`git fetch origin && git rebase origin/main`（并行 worker 较多），按 3.4 先给提交计划再执行；推送 `git push origin HEAD:main`，直连失败走 Clash 代理 `-c http.proxy=http://127.0.0.1:7897 -c https.proxy=http://127.0.0.1:7897`。工作提交 → 归档/ journal 记账提交分两笔，不 amend。

## 5. 命令速查

| 命令 | 用途 |
| --- | --- |
| `python ./.trellis/scripts/get_context.py [--mode packages\|phase --step X.Y]` | 包/spec 清单、某流程步详细指引 |
| `python ./.trellis/scripts/task.py --help` | 权威命令列表（create/start/validate/add-context/set-branch/finish/archive/...） |
| `python ./.trellis/scripts/add_session.py --title ... --commit ... --summary ...` | 追加 journal 会话记录 |
| `trellis init ...` / `trellis update` / `trellis upgrade` | 初始化平台文件 / 同步项目内模板 / 升级全局 CLI（CLI 与项目模板分开升级） |

## 6. 本仓库踩坑（2026-12-28 实测）

1. **不要用 `trellis init -y` 给已有仓库补 `.developer`**：非交互模式会重写 `.trellis/config.yaml`（`default_package` 变回 `@shiguang/core`、注释丢失）并重新生成模板文件覆盖已填实规格。正确做法：先确认 HEAD 与 `origin/main` 同步，再交互式跑 `trellis init -u lucas`（已存在 `.trellis/` + 无 `.developer` 时只补身份与 join 指南）。若已误覆盖：`git restore --source=HEAD --staged --worktree -- .` 恢复已提交内容，`git clean -fd` 清掉生成的未跟踪模板（`git clean -fd` 不删 gitignored 的 `.developer`）。
2. **`implement.jsonl` 引用超大文档会被截断**：`context_injection.max_file_bytes` 默认 32768B，`docs/object-ui-contract.md` 约 54KB 会触发 validate 警告并截断注入。优先在 jsonl 里引用更小的 spec 摘要/小节文件；确需全文时在 `.trellis/config.yaml` 的 `context_injection.max_file_bytes` 显式调大（注意总预算 `max_total_bytes`）。
3. **archive 前置条件**：`task.py start` 会把当前分支记入 `task.branch`；若在 `main` 上直接 start，归档会被拒（branch 与 base_branch 相同 / 无独立分支）。开工前先切任务分支（或 worktree），再 `task.py set-branch <task> <branch>`。
4. **无 hook 会话要显式会话身份**：`TRELLIS_CONTEXT_ID` 未设时 `task.py start` 会报 session identity 错误；bot/脚本里统一设一个稳定值（如 `tesx-home`）。
5. **并行 worker 共用工作目录风险**：Orca 多 worker 时确认真的在各自 worktree 工作；主 checkout 若被多方写入，提交前 `git status` 核对并 `rebase origin/main`，不要覆盖别人已推的提交。

---

参考：[Trellis 官方文档](https://docs.trytrellis.app/) · [Quick Start](https://docs.trytrellis.app/start/install-and-first-task) · `.trellis/workflow.md` · `AGENTS.md`
