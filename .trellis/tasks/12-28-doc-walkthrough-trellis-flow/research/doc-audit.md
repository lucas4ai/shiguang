# 文档审计调研（Research）

> 任务：`12-28-doc-walkthrough-trellis-flow` · 时间：2026-12-28 · 方式：脚本扫描 + 抽读对照

## 1. 结构盘点

| 项 | 结果 |
|---|---|
| `.trellis/spec/` Markdown 文件数 | 23（core/frontend 8、core/backend 7、spec/schema 5、guides 4 含 index；以实际扫描为准） |
| spec 内 Markdown 相对链接断链 | 0 |
| `get_context.py --mode packages` | core(default)→backend/frontend；spec→schema；shared guides 正常 |
| `task.py list` | 3 个任务（doc-walkthrough 本任务 planning、ui-r8 in_progress、mobile-verify waiting） |
| 在途任务 `task.py validate` | 两个均 `All validations passed`，但有警告：`docs/object-ui-contract.md` 54237 bytes > `context_injection.max_file_bytes` 32768，注入会截断 |
| workspace | `lucas/index.md` 总 1 会话；`journal-1.md` Session 1（Trellis 接入）；`.developer` 已在主 checkout 生成（已 gitignore） |

## 2. 一致性抽读

- `.trellis/spec/core/frontend/styling-and-theme.md` 与 `docs/design/typography.md`：6 档字号 12/13/14/16/20/24、自托管 Inter、`tabular-nums` 一致。
- `.trellis/spec/guides/shiguang-workflow-thinking-guide.md` 与 `docs/object-ui-contract.md` §4.4、`docs/api-contract.md` §5、ADR-008 六处同步描述一致。
- `AGENTS.md` TRELLIS 块为 init 生成内容，指向 `.trellis/workflow.md`/`spec`/`workspace`/`tasks`，与真实结构一致；块外原文未被改动。

## 3. 缺口与发现问题

1. **README 无 Trellis 入口**：根 README 未提及 `.trellis/` 或 Trellis 使用文档，新人/新 worker 只能靠 AGENTS.md 的 TRELLIS 块发现。
2. **缺 Trellis 使用手册**：`docs/` 下无 Trellis 操作说明（目录/命令/流程/踩坑），已有信息散在 workflow.md 与 spec 里。
3. **`trellis init -y` 非交互坑（今日实测）**：在主 checkout 已有未跟踪 Trellis 文件的场景跑 `trellis init -u lucas -y --pi --codex`，重写了 `.trellis/config.yaml`（`default_package` 从 core 变回 `@shiguang/core`，注释丢失）并重新生成默认 spec 模板、覆盖已填实内容。处理：`git restore --source=HEAD --staged --worktree -- .` 恢复已提交版本 + 删生成的多余未跟踪目录；`.trellis/.developer`（gitignored）保留。正确做法：先确保 HEAD 与 origin/main 同步，交互式运行 `trellis init -u lucas` 仅生成 `.developer`，避免 `-y`。
4. **大文档注入截断警告**：在途任务 `implement.jsonl`/`check.jsonl` 引用 `docs/object-ui-contract.md`（54237B > 32768B 默认阈值）。选项：引用小节到更小的 spec 文件、或按需调大 `context_injection.max_file_bytes`；本轮不改阈值配置（避免影响全局注入预算），在指南写明处理方式。
5. **并行写入风险**：R9 worker 在主 checkout 共享目录工作并推送 `52bbb67`；收尾提交前必须 `git fetch && rebase origin/main`。
6. **spec 中的 Trellis 操作说明缺位**：`shiguang-workflow-thinking-guide.md` 第 4 节有任务与提交节奏，但缺 init/jsonl 阈值/commit 计划确认等操作注意点（本轮补）。

## 4. 结论

- 结构性一致性问题：0 断链，spec 与核心契约无冲突断言。
- 需落地修复/补齐：问题 1、2、3、4、6 → 写入 `docs/design/trellis-workflow.md`、README 入口行、guides 增补小节。
- 问题 5 为流程约束，已写入 design.md 与 implement.md。
