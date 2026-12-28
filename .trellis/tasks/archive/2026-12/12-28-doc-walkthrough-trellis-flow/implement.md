# Implement — 文档走查（Trellis 流程样例）

## Phase 1 — Plan

- [x] 1.0 `task.py create "文档走查：按 Trellis 规范流程校验并补齐仓库文档" --slug doc-walkthrough-trellis-flow --description ...`
- [x] 1.1 写 `prd.md` / `design.md` / `implement.md`
- [x] 1.2 审计调研 → `research/doc-audit.md`
- [x] 1.3 整理 `implement.jsonl` / `check.jsonl`（经 `task.py add-context`）
- [x] 1.4 `task.py validate` 通过 → `task.py start 12-28-doc-walkthrough-trellis-flow`

## Phase 2 — Execute

- [x] 2.1 实施文档改动：
  - 新增 `docs/design/trellis-workflow.md`
  - `README.md` 追加 Trellis / 文档入口
  - 修正审计发现的问题（见 research/doc-audit.md）
- [x] 2.1 规范更新：`.trellis/spec/guides/shiguang-workflow-thinking-guide.md` 增补 Trellis 操作注意点（同时属于 3.3 spec update，与文档改动同批）
- [x] 2.2 质量检查：
  - `pnpm check` 全绿
  - 链接扫描 0 断链（25 文件）
  - `task.py validate 12-28-doc-walkthrough-trellis-flow` 通过（implement 4 条 / check 3 条）
  - 全量 spec index Quality Check 对照：`core/frontend`、`core/backend`、`spec/schema`、`guides`

## Phase 3 — Finish

- [x] 3.2 Debug retrospective：本轮无重复调试，跳过（在 journal 注明）
- [x] 3.3 Spec update：已完成（guides 注意点 + 审计结论）；判定无其他需回写项
- [ ] 3.4 Commit：`git status --porcelain` 快照 → 按提交规范拟计划 → 用户确认后 `git add` + `git commit`（不 amend、不 push 除外）
- [ ] 3.5 Wrap-up：`task.py finish` → `task.py archive 12-28-doc-walkthrough-trellis-flow` → `add_session.py` 记 Session 2 → 推送 origin main（按预算完成推送与 CI 确认）

## 验证命令

```bash
python ./.trellis/scripts/get_context.py --mode packages
python ./.trellis/scripts/task.py list
python ./.trellis/scripts/task.py validate 12-28-doc-walkthrough-trellis-flow
python ./.trellis/scripts/task.py validate 12-28-ui-r8-no-flicker-hig
python ./.trellis/scripts/task.py validate 12-28-mobile-real-device-verify
pnpm check
```

## 回滚点

- 每个文档文件独立小改动；整体可 `git revert` 单一提交回退。
