# 产品级 / 企业级达标审查（Grill + 全仓审计）

> 日期：2026-12-24 · 分支 `lucas4ai/笔记对象优化` · 审查方式：按 `grill-with-docs` 逐条拷问「文档承诺 vs 代码事实」，按 `ponytail-audit` 分级输出
> 假设负载：单人本地优先应用（IndexedDB + 本机 Express AI 代理），目标支持万级对象与数百附件；非多租户 SaaS
> 关联：`docs/schema-inventory.md`、`docs/adr/001~004`、`docs/api-contract.md`、`docs/schema-contract.md`、`review-report-3c00005.md`

---

## 第一部分：拷问（逐条质问 + 证据 + 判定）

### Q1. Schema 是否完整、能否支撑后续扩展？
**判定：核心完整，扩展位已就位。**
- 证据：6 份对象 schema + 1 份信封；68 个 payload 字段 merge_rules 覆盖 68/68（0 漏）；`search_index` 六份齐全且与 `search-config.ts` 同源并单测强制；`validateObjectPayload` 只校 required、未知字段透传、未知 spec 只读降级；单测断言 properties ⊆ merge_rules。
- 拷问：「字段够不够？」→ 按第一性原理，核心字段（title/状态/时间/内容）齐全，其余靠 `additionalProperties: true` 生长，不预置大而全公共字段族，符合既定决策。
- 唯一瑕疵：`core.test.ts:271` 把 todo 的 `schema_version` 写死为 1.2.0，未来升版本会脆断。

### Q2. 文档承诺与代码事实是否一致？
**判定：基本一致，但有 3 处「文档超前于实现」。**
| 文档承诺 | 代码事实 | 结论 |
|---|---|---|
| ADR-004「trace(raw_id→run_id→object_id)」 | `x-request-id` 只在 HTTP 响应头；前端 `ProcessingRun` 有 run_id 但无贯穿 UI 的 trace 展示 | 部分兑现 |
| ADR-004「mock AI 端点 E2E 进 CI」 | CI 仅跑 `pnpm check`（typecheck/test/build），无 mock AI E2E | **未兑现** |
| ADR-003「CI 基准回归」 | `pnpm bench` 可手动跑，CI 未接入 | **未兑现** |
| ADR-003「语义召回预留」 | 已实现默认关闭 + 设置页开关 + RRF 融合 | 兑现 |
| api-contract「统一错误码」 | `server/ai/app.ts` 已统一 `{error,code,details}` + `x-request-id` | 兑现 |
| ADR-001「分层与依赖方向」 | core 无 UI/IDB 依赖；IDB 只在 adapters；server 与 client 共享 spec | 兑现 |

### Q3. 输入 → AI → 落库全过程是否可靠？
**判定：关键可靠性契约已实现，但缺端到端回归与监控。**
- 已兑现（代码逐条核对）：原件先行落库（RawEntry 在 AI 调用前）、幂等键 `buildIdempotencyKey` + ProcessingRun、作用域硬约束 `scopeHint/allowedSpecUrns/targetObjectId`、人工锁 `field_locks` 优先、`set` 不再被 spec append 回退（review must-fix #3 已修）、结果明细通知 `formatTriageOutputsNotice`、失败提示「原文已保存，可在历史重新解析」。
- 缺口：无 mock AI 的 E2E 常驻测试（ADR-004 自己列为 CI 目标）；AI 失败/超时依赖前端 notice 提示，无集中错误上报或重试队列。

### Q4. 检索在大数据量下是否快且召回有效？
**判定：达标（有基准数字）。**
- 1000 对象最差 p95 0.68ms（目标 <100ms）、5000 对象 2.83ms（目标 <300ms）；中文 2-gram + ≥3 字整词短语加分、per-object 字段权重、history 增量维护、DB v3 自愈升级、更新放大单测断言 K=50 次写入 runs/raws getAll=0。
- 缺口：基准为内存模拟行结构，未覆盖 IndexedDB 序列化常数；`routeCapture` 仍全量遍历（ADR-003 明示范围外）。

### Q5. 安全性是否达到企业级？
**判定：不达标（本地单人场景可接受，但企业要求下是 Must fix）。**
- 已修：Markdown 链接控制字符协议绕过、clip `source_url` 裸 href 两处 XSS（review must-fix #1/#2）；`safeExternalUrl` 白名单；外链 `rel=noopener`。
- **硬缺口**：
  1. `server.ts:41` `app.listen(PORT, '0.0.0.0')` **无任何鉴权**，同网段任何人都可直接调用 `/api/ai/*` 消耗你的 AI 额度（含 `AI_CHAT_API_KEY`）并读取本机数据代理；无 CORS 限制、无速率限制
  2. `importBundle()` **无输入校验**（直接 `putObject`/`putBlob` 并 `rebuildAll`），恶意/损坏 bundle 可污染或清空本地库；无测试
  3. 本地数据无静态加密（`privacy.local_only` 只是元数据标记，不阻止 IndexedDB 明文读取）
  4. 无备份/恢复自动化（`exportBundle` 存在但无 UI 入口、无测试）

### Q6. 可维护性 / 持续开发是否达标？
**判定：基本达标。**
- CI (`pnpm check` 全绿)、tsconfig strict + 4 项严格开关、`server.js` 已移出 git、36 个测试文件 237/237 通过、6 份文档 + 4 份 ADR、设计契约与文件所有权边界、零新依赖原则。
- 缺口：无 README（新开发者/接手者无入口）；`review-report-3c00005.md` 的 Should-fix 仍有 14 条未修（TodoRow 键盘不可达、提醒 chip 无文字、非法 ISO 日期滚动、日历「今天」冻结等）；存在跨对象重复 helper（约 150 行，review #20）。

### Q7. 这是不是一个「产品」而不是 demo？
**判定：核心链路已达产品级，企业级还差安全与运维闭环。**
- 产品级证据：六对象完整视图与编辑、AI 个人助理分流、统一底部作用域输入体系（首页/类型/详情/检索）、可靠输入链路、倒排检索与基准、主题/键盘/动效/无障碍基线、空状态与错误文案。
- 企业级差距：访问控制与密钥边界、导入校验与备份恢复、E2E/基准进 CI、README 与运维手册、Should-fix 债务清零。

---

## 第二部分：分级发现（ponytail-audit）

**What this repo does:** 本地优先的个人全模态知识中枢（React + IndexedDB + Express AI 代理），六类结构化对象由 AI 分流创建/合并，统一倒排检索与作用域输入。假设负载：单人、万级对象、数百附件。

### Must fix（企业要求下必须先修）

1. **AI 代理无鉴权且监听 0.0.0.0**（`server.ts:41`、`server/ai/app.ts:130-329`）
   - What: Express 服务监听所有网卡，`/api/ai/*` 无鉴权、无 CORS/来源校验、无限速。
   - Problem: 同网段任何人可调用 `/api/ai/triage` / `/api/ai/embed` 消耗服务器配置的 `AI_CHAT_API_KEY` 额度，并借代理访问内网 `localhost:7860/8000` 的模型服务。
   - Fix: 默认绑定 `127.0.0.1`（需要局域网访问时再显式配置 host）；加一次性本地 token 校验或至少 Referer/Origin 白名单 + 简单限速。
   - If skip: 内网暴露 AI 凭据与算力，属真实安全事件。

2. **`importBundle` 无输入校验且无测试**（`src/adapters/indexeddb-repo.ts:803-815`）
   - What: 导入函数直接遍历 bundle 字段写入所有 store，然后 `rebuildAll(bundle.objects)`。
   - Problem: 传入 `{objects: []}` 会清空全部现有数据；传入畸形对象会绕过 `validateObjectPayload` 写入非法 payload；无任何结构/版本校验。
   - Fix: 导入前校验 bundle 结构、`spec_urn` 合法性、每对象 `validateObjectPayload`，并先做事务性备份或拒绝空/异常 bundle；补 2 个单测（合法导入、空/畸形拒绝）。
   - If skip: 一次误导入可造成不可逆数据丢失。

3. **AI 接管链路的 E2E 测试未进 CI**（`docs/adr/004-ai-orchestration.md` vs `.github/workflows/ci.yml`）
   - What: ADR-004 承诺「mock AI 端点 E2E 入 CI」，但 CI 只跑 `pnpm check`。
   - Problem: 原件→分流→作用域约束→人工锁→索引→通知这条核心链路只有一次性手工无头浏览器实测，任何后续改动都可能静默破坏可靠性契约而不被 CI 拦住。
   - Fix: 把已有 mock AI 的 E2E 场景固化为 node:test（原件落库、幂等、targetObjectId 合并不新建、field_locks 不覆盖、失败原文保留），加入 `pnpm test`。
   - If skip: 产品最核心的「AI 全过程接管且可靠」无自动回归保护。

### Should fix（产品打磨与文档兑现）

4. **缺 README**（仓库根无 README.md）— 新接手者/其他机器无法知道启动方式、环境变量、端口与契约入口。Fix: 一页 README 指向 `.env.example`、ADR、CI、3000/7860/8000 拓扑。
5. **review-report Should-fix 14 条未修**（`review-report-3c00005.md:32-65`）— 其中可访问性/正确性项影响产品感：TodoRow 无键盘打开（#4）、提醒 chip 无文字（#5）、`parseNaturalWhen` 非法 ISO 日期滚动（#7）、`TodoCalendar` 今天冻结（#8）、MetaChip aria-label 无效（#11）。Fix: 按编号逐条修 + 补测试。
6. **基准回归未进 CI**（`docs/adr/003-retrieval.md` §5.5）— `pnpm bench` 手工可跑但未自动防退化。Fix: CI 加 `pnpm bench` 并断言 p95 阈值。
7. **无备份恢复入口与测试**（`exportBundle`/`importBundle` 无 UI、无测试）— 企业要求本地数据可导出恢复。Fix: 设置页加导出/导入按钮 + 单测。
8. **无集中可观测性**（仅有 `x-request-id` 与 console 日志）— 无结构化日志落盘、无错误统计、无 trace 贯穿 UI。Fix: 最小结构化日志（request_id/method/path/status/duration_ms/error_code）+ 前端错误 notice 带 request_id。

### Nice to have

9. **重复 helper 约 150 行**（review #20：`toLocalInput`/`valuesEqual`/`formatDueMeta` 等在多文件重复）— 收敛到 `src/utils/`。
10. **`todo.schema_version` 写死断言**（`core.test.ts:271`）— 改为从 schema 动态读取，避免版本升级误报。
11. **本地数据静态加密** — 若未来涉及敏感数据，需评估 IndexedDB 加密或 WebCrypto 封装（当前 local_only 仅元数据标记）。

### Verdict

**核心产品级：达标（schema 完整、AI 接管与检索可靠、工程门禁与文档齐备、237/237 测试通过）。企业级：暂不达标 — 先修 1（AI 代理无鉴权）、2（导入无校验）、3（E2E 未进 CI），再补 README 与 Should-fix 债务。**

### Lean

约 -150 行（重复 helper 收敛）；无多余依赖可删（零新增依赖原则保持良好）。

### Not checked

- 未做真实浏览器 IndexedDB 序列化常数下的 p95 采样（bench 为内存模拟）。
- 未审计 `node_modules` 传递依赖的漏洞（`pnpm audit` 未运行）。
- 未验证多浏览器（Firefox/Safari）兼容性。
