# 拾光 v1 发版前商业级验收审计报告（release-gate-report）

- 基线：main `5d4b347`（工作区干净，本报告为只读审计 + 本文档，未改业务代码）
- 审计范围：`docs/audit/fix-list.md` F-07~F-12 现状盘点 + 发布工程门槛 + QA 结论复核
- 方法：代码证据逐条核对（file:line）+ 本机实测 `pnpm check` / `pnpm audit` + QA 证据链抽查
- 上游结论：`docs/qa/release-test-report-v1.md`（有条件发布，条件 D-1~D-5）、`docs/qa/verification-2026-12-26.md`（109 case，96.3%）

## 总判定：有条件发布

- **功能面已达标**：QA 报告的发布条件 D-1~D-5 已全部修复并有复跑证据（见 §2），HEAD 上 `pnpm check` 全绿（1062 tests / 1046 pass / 0 fail / 16 skip）。
- **唯一硬条件：公网部署前必须落地 F-07 最小认证**。当前信任模型（127.0.0.1 回环 + Origin 白名单）在 Caddy 反代 + 公网域名下对「无 Origin 头的任意公网 HTTP 客户端」完全放行——任何人可匿名读写全部个人数据、调用 AI（烧密钥）、`POST /api/repo/reset` 清库、`GET /api/repo/export` 拖库。
- **条件不阻塞「纯本机 v1」发布**：若 v1 仅按 README 定位以 `127.0.0.1` 本机运行，无需任何修复即可发布；条件只针对 `shiguang.liferecords.top` 公网部署（docs/deployment/README.md 的目标场景）。

## 1. 门槛表

| 维度 | 判定 | 关键证据 | 阻塞/建议 |
| --- | --- | --- | --- |
| 1a CI 工作流 | ✅ 达标 | `ci.yml`（push/PR 全量 `pnpm check`）；`deploy-image.yml`（check → docker build → GHCR + tar artifact 兜底） | 建议：CI 增 bench/audit（见 §6） |
| 1b Dockerfile | ✅ 达标 | 多阶段、`.dockerignore` 排除全部 `.env*`、非 root `USER node`（Dockerfile:68）、`HEALTHCHECK` 打 `/api/repo/health`（:72）、`VOLUME /data`（:66） | — |
| 1c 版本化 | ⚠️ 缺口 | `package.json:4` version `0.0.1`；CHANGELOG.md 全部为 `[Unreleased]`；**git tag 为空**（`git tag` 无输出），deploy-image.yml 的 `v*` 触发从未执行 | 建议：首次部署前打 `v0.1.0` tag + CHANGELOG 收敛（见 checklist） |
| 1d 回滚能力 | ✅ 可用 | `deploy-vps.sh`：`.prev-image` 记录旧镜像（:114-120）、Caddyfile 时间戳备份（:186）、健康检查 6 次失败自动回滚（rollback() :109-134） | 建议：rollback() 的 `docker run` 未透传 AI 密钥 env（:127-130），回滚后容器健康但 AI 功能降级 |
| 2a F-07 认证/防暴露 | ❌ **缺口（唯一阻塞）** | `server.ts:28` HOST 可无条件设 `0.0.0.0`；`server/ai/app.ts:156` 无 Origin 请求直接 `return true`；全仓库无 `SHIGUANG_AUTH_TOKEN` / `timingSafeEqual` / token 中间件（grep 零命中）；`routes.ts:1115` `/reset` 无二次确认；API 契约自述「加认证前不要 HOST=0.0.0.0」（api-contract.md:59） | **阻塞公网部署**，最小方案见 §3 |
| 2b CSRF | ✅ 既有第二道 | Origin 白名单在路由前 403（app.ts:194），跨站浏览器 POST 带 Origin 被拒 | token 落地后保留双层 |
| 2c 限流 | ❌ 缺口 | 全仓库无 429/rate-limit 逻辑；`/api/ai/*` 可被公网无限调用烧 `AI_CHAT_API_KEY` 额度 | 建议：随 F-07 一起做（最小令牌桶 ~2h） |
| 2d 上传大小限制 | ✅ 已做 | raw 25MB（routes.ts:33,604）、内联 data_url 512KB（:38）、batch 5MB/500 ops、triage 10MB、meta 2MB、在途 100MB 闸（:40）；F-raw-1/2、F-batch-1/2 实测通过 | — |
| 3 F-08 质量门禁 | ⚠️ 部分达标 | `pnpm check` 实测全绿（1062 tests，tsc 0 错，build 通过）；无覆盖率阈值/CI bench/CI audit；本机 `pnpm audit`：**1 high**（dompurify<3.5 经 mermaid 10.9.3，GHSA-hrxw-jjj6-2g2j，前端渲染面）+25 moderate+9 low | 建议补而不阻塞（见 §6） |
| 4 F-10 可观测与备份 | ⚠️ 部分达标 | stdout NDJSON 请求日志含 request_id（app.ts:114）；`/api/repo/health` 已含 `derived_consistent`/`drift_repaired_count`/`blob_store`（engine.ts:257-270，F-06 已落地）；WAL 增量落盘已实现（store.ts:20-22）；**无日志落盘/轮转、health 缺 flush/磁盘指标、无备份脚本、deploy 脚本不备份数据卷** | 公网部署后必须配 cron 备份（§5） |
| 5a 许可证 | ⚠️ 缺口 | 仓库**无 LICENSE 文件**；依赖均为宽松许可（MIT/Apache-2.0/ISC，katex 含 OFL 字体），无清单文件 | 不阻塞 VPS 部署；开源/商业化前必须补 |
| 5b 隐私说明 | ⚠️ 缺口 | README/ADR-008 均以「本机落盘」表述；公网部署后数据实际驻留 VPS `/opt/shiguang/data` 且 AI 内容经上游网关，无一处向最终用户说明 | 建议：部署 README 增「数据驻留与隐私」段（§5 checklist 第 8 步） |
| 5c 文档一致性 | ✅ 抽查通过 | README env 表与 `.env.example`/deploy 脚本一致；api-contract 信任模型注释与代码一致；F-06/F-03 行为与文档 §5/§98 一致 | — |
| 6 F-09 App.tsx | ⚠️ 未拆分 | `src/App.tsx` **6126 行**（较审计基线 5223 又增 D-6 UI 代码）；纯可维护性债务 | **不阻塞**，Phase 2（roadmap 1.10） |

## 2. QA 发布条件（D-1~D-6）复核 —— 全部关闭

| 缺陷 | 修复提交 | 复跑证据 |
| --- | --- | --- |
| D-1 转类型偷建对象 | `273017f` 服务端兜底（items 一律丢弃 + answer 锁定规范句式，`server/ai/triage.ts:637-660` parseConvertIntent） | `docs/qa/run-output-verify/rerun-d1-d3-3300.txt`：D1-todo/bill/event 5/5 PASS，items=0 无新建 |
| D-2 计数文案 | `42b48d0` 锚定实际规则卡数 | G-settings-1 复测 10 条规则 ✓ |
| D-3 口语钟点 | `d98ba74` 确定性归一应用局部更新路径 | rerun-d1-d3：D3 start_at=16:00 ✓ + 阴性用例不误伤 ✓ |
| D-4 未注册 spec 裁剪时序 | `60f699e` `cropPayloadForWrite` 写入兜底统一裁剪（含 unregisteredFallback 标记 + correction 审计） | 单测覆盖注册/未注册/时序自愈 |
| D-5 卡号复述 | `5addac6` 脱敏兜底升级 + 渲染路径复测 | D-agent-4 复测不复述 ✓ |
| D-6 环境/移动端 | `06d0bce`/`226c0ba`/`3bd7f16`/`9bffbe6`/`f24c791` | 双视口 16 项 DOM 审计全绿；ASR/embedding 2 项 skip 待隧道（非阻塞） |

HEAD 实测：`pnpm check` → tests 1062 / pass 1046 / fail 0 / skip 16（真实 AI 端点不可达自动 skip，契约内），tsc 0 错，`vite build` + esbuild 通过。**功能面满足 v1 发布。**

## 3. 阻塞项与最小修复方案（仅 1 项：F-07 最小认证）

现状：`docs/deployment/README.md` 的部署流程 `-e HOST=0.0.0.0` 起容器 → Caddy 反代 → 公网域名。任何能解析该域名的人：

```bash
curl https://shiguang.liferecords.top/api/repo/export        # 拖走全部数据
curl -X POST https://shiguang.liferecords.top/api/repo/reset # 清库
curl -X POST https://shiguang.liferecords.top/api/ai/triage  # 无限烧 AI 密钥
```

最小实现（零新依赖，预估 6–10h，对齐 fix-list F-07 阶段 1）：

1. **启动闸**（`server.ts`，~10 行）：`HOST` 解析后非 `127.0.0.1/localhost/::1` 且无 `SHIGUANG_AUTH_TOKEN` → 打印原因并 `process.exit(1)`。
2. **token 中间件**（`server/ai/app.ts`，~40 行）：所有 `/api/*`（除 `/api/health`）校验 `Authorization: Bearer <t>` 或 `X-Shiguang-Token`，`crypto.timingSafeEqual` 比较，失败 401 `forbidden`。
3. **客户端透传**（`src/adapters/http-repo.ts`，~20 行）：请求头统一附 token（`localStorage`/env 注入）。
4. **reset 二次确认**（`routes.ts:1115`，~10 行）：要求 `X-Confirm-Reset: true`。
5. **AI 限流**（`app.ts`，~40 行）：`/api/ai/*` 内存令牌桶（如 30 req/min/IP），超限 429（`ApiErrorCode` 增 `rate_limited`）。
6. **部署接线**：`deploy-vps.sh` env 透传清单（:162）加 `SHIGUANG_AUTH_TOKEN`；`.env.example`、`docs/deployment/README.md`、`docs/api-contract.md` §1 同步；`server/ai/app.test.ts` + `routes.test.ts` 增 401/429 用例。

验收（对齐 fix-list F-07）：无 token 启动失败；错误 token 全 401；同源浏览器带 token 全功能可用；连续 triage 触发 429；`pnpm check` 全绿。

## 4. 建议补而不阻塞清单

| 项 | 现状/证据 | 建议 |
| --- | --- | --- |
| CI 增 `pnpm bench` + `pnpm audit --audit-level=high` | F-08 未落地；本机 audit 已有 1 high（mermaid→dompurify） | bench 阈值断言进 CI；audit 允许 mermaid 例外登记或升 mermaid 11（版本升级不算新依赖，需回归 MarkdownRenderer） |
| 覆盖率阈值 | 无采集 | Node 内置 `--experimental-test-coverage`，核心包 ≥70% |
| health 补 flush/磁盘指标 | stats() 无 `last_flush_ms/pending_dirty/data_dir_bytes` | F-10 剩余项，~4h |
| 日志落盘与轮转 | 仅 stdout | `SHIGUANG_DATA_DIR/logs/server.ndjson` + 7 天轮转 |
| 备份脚本 `pnpm backup` | 无（export 端点已备） | 调 `/api/repo/export` 落盘 + 保留 N 份 + 恢复演练单测 |
| rollback() 透传 AI env | `deploy-vps.sh:127-130` 回滚容器无 AI 密钥 | 回滚复用主路径 RUN_ARGS 构造 |
| LICENSE + 依赖许可清单 | 无文件 | 开源前补 LICENSE（商业化前确定闭源/开源边界）；`pnpm list --prod` 生成 NOTICE |
| 隐私说明 | 无公网场景说明 | 部署 README 增：数据驻留 VPS、AI 内容经上游网关、token 即数据全权凭证 |
| F-09 App.tsx 拆分 | 6126 行 | Phase 2（roadmap 1.10，24–32h） |
| F-11/F-12 | 未动（Phase 3 战略项） | 维持 roadmap 排期 |

## 5. 发布前 checklist（VPS 部署时必须逐步执行）

1. [ ] **落地 §3 F-07 最小认证**（阻塞项，全部 6 子项 + 测试全绿）。
2. [ ] `openssl rand -hex 32` 生成 `SHIGUANG_AUTH_TOKEN`，仅存部署环境，不入仓库/镜像。
3. [ ] `git tag v0.1.0` + CHANGELOG 收敛首版内容（版本化缺口）→ 推 tag 触发 `deploy-image.yml` 镜像构建（或走路径 B VPS 构建）。
4. [ ] 部署：`deploy-vps.sh` 带 `--env-file`（含 AI 密钥 + token + `APP_URL=https://shiguang.liferecords.top`），确认容器 `HOST=0.0.0.0` 仅有 token 才能启动。
5. [ ] 部署后安全验证：无 token `curl /api/repo/objects` → 401；带 token 全功能可用；无 Origin 跨站 POST → 401（token 层）；连续 `/api/ai/triage` 101 次 → 429。
6. [ ] 验证 Origin 白名单对域名生效：浏览器登录后正常读写（`isAllowedOrigin` 经 `APP_URL`/Host 放行，app.ts:168/173）。
7. [ ] **配 cron 备份**（不实施则书面登记为已知风险）：`tar czf /opt/shiguang/backup/shiguang-$(date +%F).tar.gz /opt/shiguang/data` 每日 + 保留 ≥7 份；恢复演练一次（export → reset → import → 抽查）。
8. [ ] 部署 README 补「数据驻留与隐私」说明段；`/opt/shiguang/data` 目录权限收紧（600/700，含明文个人数据，F-12 加密前唯一的静态保护）。
9. [ ] 日志留存：容器 stdout → `docker logs` 轮转或 docker logging driver 落盘，保留 request_id 检索能力。
10. [ ] 记录 `.prev-image` 与 Caddyfile 备份路径，演练一次手动回滚（注意 AI env 透传缺口，见 §4）。

## 6. 精炼摘要

**拾光 v1 商业级验收结论：有条件发布。**

功能与质量面达标：QA 报告（117 项 + 109 case 复验）的发布条件 D-1~D-5 已在 `5d4b347` 全部修复，复跑证据齐全（转类型两段式 5/5 PASS、口语钟点 16:00 归一、未注册 spec 写入兜底裁剪、卡号脱敏复测通过）；HEAD 实测 `pnpm check` 全绿（1062 tests / 0 fail），CI/Docker 工程门槛健全（多阶段镜像、非 root、healthcheck、零密钥进镜像、tar artifact 兜底），deploy-vps.sh 的旧镜像记录 + Caddyfile 备份 + 健康检查失败自动回滚真实可用。F-01~F-06 的性能/落盘/并发/自愈修复均已在基线合入并有 QA F 组实测。

唯一硬缺口是安全（fix-list F-07 未实施）：服务端默认信任模型为「回环绑定 + Origin 白名单」，Origin 校验对无 Origin 头的请求（curl、任何公网 HTTP 客户端）直接放行（`server/ai/app.ts:156`），`HOST=0.0.0.0` 无条件可设（`server.ts:28`），全仓库无 token/认证/限流代码。部署文档的目标场景（Caddy 反代 + `shiguang.liferecords.top` 公网域名）一旦执行，任何人可匿名 `GET /api/repo/export` 拖库、`POST /api/repo/reset` 清库、无限调用 `/api/ai/*` 烧服务端 AI 密钥；CSRF 有 Origin 白名单兜底、上传大小限制完备（25MB raw/512KB 内联/5MB batch/100MB 在途闸），但认证与限流为零。**因此：纯本机 `127.0.0.1` 用途的 v1 可立即发布；公网 VPS 部署前必须落地 F-07 最小认证——非回环 HOST 无 `SHIGUANG_AUTH_TOKEN` 拒绝启动 + 全 `/api/*` bearer token 中间件（timingSafeEqual）+ reset 二次确认 + AI 路由令牌桶限流，预估 6–10h，方案见 §3。**

次要缺口均不阻塞：git tag 为空、CHANGELOG 全为 Unreleased（建议首版打 v0.1.0）；CI 无 bench/audit/coverage（`pnpm audit` 本机实测 1 high：mermaid 10.9.3 → dompurify<3.5，前端渲染面，建议登记例外或升 mermaid）；F-10 剩日志落盘/备份自动化（部署 checklist 已含 cron 备份步骤）；无 LICENSE 与隐私说明（开源/商业化前必须补；公网部署后数据驻留 VPS 需向用户明示）；App.tsx 已增至 6126 行（F-09 维持 Phase 2，不阻塞）；F-11/F-12 维持 Phase 3 排期。
