# Design — 文档走查（Trellis 流程样例）

## 1. 背景与目标

- 仓库刚接入 mindfold Trellis（`05394ad`、`7656aa0`），尚无 Trellis 使用说明文档，README 无入口，且本地 checkout 补 `.developer` 时发现 `trellis init -y` 会重写 `config.yaml` 并重新生成模板文件，属于必须固化的坑。
- 本轮以「文档走查」为任务，完整走一遍 Trellis Plan/Execute/Finish，产出可复查的规划/研究/执行/检查/收尾证据。

## 2. 边界

- **只读/可写范围**：可新增/修改 `docs/design/trellis-workflow.md`、`README.md`（仅追加入口一行）、`.trellis/` 下 spec/tasks/workspace 文档与台账。
- **禁止**：`src/`、`server/`、`packages/`、`docs/design/ui-r9-*`（并行 R9 worker 产物）、`docs/adr/*` 既有决策正文、生产配置。
- **并行协调**：R9 worker（dispatch `ctx_d2d3b26de6cf`）已完成推送 `52bbb67` 并在做 VPS 部署验证；本任务提交前先 `git fetch && rebase origin/main`，避免分叉；若其再推新提交则顺序化处理。

## 3. 文档审计方法

1. 结构盘点：`.trellis/spec/` 全部 md 的 Markdown 相对链接存在性检查（脚本扫描）；`task.py validate` 校验在途任务 manifest；`task.py list` / `get_context.py --mode packages` 输出与文档描述对照。
2. 一致性对照：spec 关键断言（字号 6 档、布局铁律、API 形状、AI 端点约定、六处同步）与 `docs/design/typography.md`、`docs/object-ui-contract.md`、`docs/api-contract.md` 抽查一致。
3. 缺口清单：README 无 Trellis 入口；无 Trellis 使用文档；`implement.jsonl` 引用 `docs/object-ui-contract.md`（54237B > `context_injection.max_file_bytes=32768`）会截断，需在文档/指南写明处理方式（引用小节说明或调大阈值）；`trellis init -y` 重写模板坑。
4. 结论写入本任务 `research/doc-audit.md`，修复项按最小改动落地，不改契约正文。

## 4. 产出结构

- `docs/design/trellis-workflow.md`：面向后续 worker 与 owner 的使用手册（目录结构、平台文件、spec/任务/workspace、命令速查、开工/收尾清单、踩坑）。
- `README.md`：在「工程约束」前或文末追加一行 Trellis 文档入口（不改其他段落）。
- `.trellis/spec/guides/shiguang-workflow-thinking-guide.md`：新增「Trellis 操作注意点」小节（init 非交互坑、commit 前 rebase、jsonl 截断阈值、提交计划确认）。
- `.trellis/tasks/12-28-doc-walkthrough-trellis-flow/research/doc-audit.md`：审计证据与结论。
- `journal-1.md` Session 2：收尾记录。

## 5. 验证与回滚

- 验证：`pnpm check` 全绿；链接扫描 0 断链；`task.py validate` 通过；文档中命令逐条与 `.trellis/scripts/task.py --help` 对照。
- 回滚：文档与 `.trellis` 台账均为纯文本改动，出问题 `git revert <commit>` 即可；不涉及数据迁移与线上发布（deploy-image 由推送触发，仅静态文档变化）。
