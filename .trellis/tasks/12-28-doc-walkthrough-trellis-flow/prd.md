# 文档走查：按 Trellis 规范流程校验并补齐仓库文档

## Goal

按 `.trellis/workflow.md` 完整走一遍（Plan → Execute → Finish），以「文档走查」为交付物：校验 `.trellis/spec/` 与 `docs/` 的一致性，补齐 Trellis 在本仓库的使用说明与文档入口，把本轮流程经验回写 spec，并按规范提交、归档、记 journal。

## Requirements

- R1 严格按 `workflow.md` 走：Phase 1 建任务 + `prd.md`/`design.md`/`implement.md` + 整理 `implement.jsonl`/`check.jsonl` + `task.py start`；Phase 2 实施 + 质量检查；Phase 3 spec 更新 + 提交 + 归档 + journal。
- R2 文档走查：核对 `.trellis/spec/`（frontend/backend/schema/guides）内部链接与既有 `docs/design/`、`docs/adr/`、`docs/*-contract.md` 的引用一致性，修复发现的问题或记录不改的理由。
- R3 新增 Trellis 使用文档 `docs/design/trellis-workflow.md`：目录结构、各平台文件、spec/任务/workspace 体系、常用命令、新 worker 开工与收尾流程、本轮踩坑。
- R4 README 增加 Trellis / 文档入口（一行链接即可），不改变现有内容结构。
- R5 把本轮真实经验回写 `.trellis/spec/`（至少：非交互 `trellis init -y` 会重写 `config.yaml` 与模板文件这一坑；`implement.jsonl` 引用超大文档会被截断的提示）。
- R6 只动文档与 `.trellis/` 配置/台账，不改 `src/`、`server/`、`packages/` 代码。

## Acceptance Criteria

- [ ] 任务目录含 `prd.md`、`design.md`、`implement.md`、`research/doc-audit.md`，`implement.jsonl`/`check.jsonl` 均有真实条目且 `task.py validate` 通过。
- [ ] 文档审计结论落盘（`research/doc-audit.md`），发现的链接/一致性问题清零或有明确不改理由。
- [ ] 新增 `docs/design/trellis-workflow.md` 内容与 `.trellis/` 实际结构一致（命令、路径、平台文件逐条可对照）。
- [ ] README 有 Trellis 文档入口；不破坏原有 README 结构。
- [ ] spec 更新落地（guides 至少一处，说明本仓库 Trellis 操作注意点）。
- [ ] `pnpm check` 全绿（文档改动不应破坏 typecheck/test/build）。
- [ ] 中文提交（docs/chore 前缀）推送 `origin main`；任务归档到 `.trellis/tasks/archive/2026-12/`；`add_session.py` 写入 journal-1.md（Session 2）。
- [ ] 按 3.4 规范提交前给出提交计划；3.5 提醒 `/finish-work` 等价收尾已完成。

## Constraints

- 遵循 `AGENTS.md`（含 TRELLIS 块）与 `.trellis/spec/guides/shiguang-workflow-thinking-guide.md`。
- 并行 R9 worker 在跑部署验证：不改 `src/`、`docs/design/ui-r9-*`，提交前先 `git fetch && git rebase origin/main`。
- 不新增依赖；不改生产配置与线上服务。

## Notes

- 本任务是 owner 2026-12-28 指令「根据 Trellis 规范流程走一遍文档」的落地，同时作为 Trellis 在本仓库的首次完整流程样例。
