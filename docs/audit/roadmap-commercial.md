# 拾光商业化路线（阶段化）

> 基线：`e473567`；配套 `docs/audit/backend-architecture-audit.md`（现状/证据/风险）与 `docs/audit/fix-list.md`（F-01~F-12 施工清单）。
> 阶段划分与 ADR-008 §7、ADR-005 §3.1、ADR-017 对齐：**阶段 1 单人本机 → 阶段 2 多用户/认证 → 阶段 3 离线同步与生态**。
> 所有阶段遵守零新依赖、服务端 AI 密钥不出后端、`pnpm check` 全绿、三仓储实现与 `docs/api-contract.md` §5 同步。

---

## 阶段 1：收尾 —— 单人本机可长期可靠运行（目标 2–4 周）

**阶段目标**：在「一个本机服务、多浏览器共享同一份数据」的既有定位下，把写入性能、落盘可靠性、附件契约、并发与运维补齐到可持续使用；不引入多用户与登录复杂度。

| 序号 | 工作项（对应 fix-list） | 交付内容 | 验收标准（硬指标） | 预估 |
| --- | --- | --- | --- | --- |
| 1.1 | F-01 倒排索引增量维护 | `(token, object_id)` 二级索引，落盘物化为现有 `InvertedTokenRow[]` | 5000 对象共享词写入 7.85s → **<1s**；1000 vs 5000 对象单写耗时比 <2× 且 <0.15ms/个；`engine.test.ts` 20/20 + 200 次随机写等价 rebuild | 12–16h |
| 1.2 | F-02 增量 WAL + 快照 | `*.wal.ndjson` 追加、周期压缩、batch_id 跨集合、写成功才清脏 | 5000 对象 flush 305ms → **<50ms**；1 万对象带 flush 66s → **<10s**；强杀重启已 200 写入 100% 恢复 | 16–24h |
| 1.3 | F-03 附件 raw 上传与限额 | `POST /api/repo/blobs/:id/raw`、按解码后字节限 25MB、禁止大 `data_url`、在途字节闸 | 5MB 走 raw 且 JSON body <1KB；24MB 成功 / 25MB+ 413；10×10MB 并发 RSS 峰值 **<200MB** | 16–24h |
| 1.4 | F-04 批量写端点 | `POST /api/repo/batch` + `batchWrite` 三实现同步 | 1000 对象种子 HTTP 请求 ~1000 → **≤3**、耗时 ≤250ms；含非法项整批 400 零写入 | 8–12h |
| 1.5 | F-05 乐观并发 | `expected_version_hlc` → 409 + `applySyncOp` 合并模式 | 双标签页后写 409 且先写不丢；字段并集全保留、HLC 单调 | 12–16h |
| 1.6 | F-06 派生状态自愈 | 启动对账 + 自动 rebuild + `/health` 一致性 | 手工删索引文件重启后召回 **100%**；5000 对象校验/修复 <2s | 4–8h |
| 1.7 | F-07 本机暴露防护 | 非回环强制 `SHIGUANG_AUTH_TOKEN`、token 中间件、reset 二次确认、AI 限速 | `HOST=0.0.0.0` 无 token 拒绝启动；错误 token 全 401；100 次 triage 触发 429 | 8–12h |
| 1.8 | F-08 门禁补齐 | CI 增 bench 阈值、audit、内置覆盖率、`check-contracts.mjs`、Dockerfile | CI 全绿且含 5 项检查；核心包行覆盖率 ≥70%；Docker `/api/health` 200 + 数据卷持久 | 12–16h |
| 1.9 | F-10 可观测与备份 | ndjson 日志、`/health` 指标、`pnpm backup` + 恢复演练 | 故障注入可按 request_id 检索；备份→reset→导入对象/索引/附件 **100% 一致** | 8–12h |
| 1.10 | F-09 App.tsx 拆分（可后置） | `src/app/` 抽 `AppShell` + 4 hook | `src/App.tsx` 5223 行 → **≤600 行**；E2E 全 PASS；§4.4 布局无回归 | 24–32h |

**阶段 1 出口闸门（Go/No-Go）**：1.1–1.9 全绿；`pnpm check` 全绿；上述 9 项硬指标逐条实测达标；`pnpm bench` 1000 对象 p95 <100ms、5000 对象 p95 <300ms；`pnpm audit --audit-level=high` 零高危；Docker 镜像可独立启动并持久化。

---

## 阶段 2：多用户与服务化 —— 从个人本机到可托管服务（目标 4–8 周，阶段 1 出口后启动）

**阶段目标**：在阶段 1 的可靠单机内核之上引入身份、租户隔离与受控共享；保持核心内核纯函数不变，仅扩展仓储与 HTTP 边界。

| 序号 | 工作项 | 交付内容 | 验收标准（硬指标） | 预估 |
| --- | --- | --- | --- | --- |
| 2.1 | 用户身份与会话 | 本地账号表 + `crypto.scryptSync` 口令哈希 + `HttpOnly/SameSite=Lax` 会话 cookie（或 bearer token）替代 1.7 的单机 token；CSRF token + Origin 白名单双层 | 未登录访问 `/api/repo/*` 与 `/api/ai/*` 均 401；跨站 POST 403；口令不以明文存储；会话可注销且立即失效 | 16–24h |
| 2.2 | 每用户命名空间 | `SHIGUANG_DATA_DIR/users/<user_id>/`（沿用 `PersistentStore` 每集合 JSON + WAL），`getRepository(user)` 工厂绑定上下文 | 用户 A 的 `objects/search_docs/blobs` 与用户 B 完全隔离；并发 20 用户 CRUD 无串读；单用户配额（对象数 / 附件总字节）超限 413 | 16–24h |
| 2.3 | 访问控制与审计 | 每个写路由绑定 `user_id`；`activity_log` 增认证/授权/重置事件；速率限制按用户维度 | 越权读他人 `object_id` / `blob_id` 返回 404/403；审计日志可还原任意写操作的主体与时间；单用户限流互不影响 | 12–16h |
| 2.4 | 服务端授权与密钥边界 | 每用户可选 BYO AI key（`BYO_*` 已具备雏形，`server/ai/config.ts`），服务端加密托管，绝不回传前端 | 前端任意响应/日志不含 API key 明文；用户 A 的 key 不能用于用户 B 的请求 | 12–16h |
| 2.5 | 备份/恢复多租户化 | `pnpm backup` 支持按用户导出与整库导出，恢复前校验 `format: shiguang-export-v1` 与命名空间归属 | 单用户恢复不影响其他用户；导入恶意/畸形包 400 且零写入（复用 `validateImportBundle`） | 8–12h |
| 2.6 | 运维部署基线 | Dockerfile 非 root + 健康检查端点 + 环境变量清单（`docs/product-readiness-audit.md` 建议落地 README/运维手册） | `docker compose up` 启动后 `/api/health` 200；`SHIGUANG_DATA_DIR` 挂载重启数据保留；README 覆盖全部 env 与端口拓扑 | 8–12h |

**阶段 2 出口闸门**：2.1–2.6 全绿；OWASP 基线自检（认证绕过 / IDOR / CSRF / 密钥泄露 / 速率限制）零高危；`pnpm check` + CI 全绿；20 并发用户压测下 P95 写 <100ms（承接 F-01/F-02 增量路径）。

---

## 阶段 3：生态 —— 离线同步、实时协作与扩展能力（目标 6–12 周，阶段 2 出口后启动）

**阶段目标**：把已就绪的 HLC/SyncOp 内核接上真实传输层，实现多设备离线-在线合并，并开放自定义配方与开放接口生态。

| 序号 | 工作项 | 交付内容 | 验收标准（硬指标） | 预估 |
| --- | --- | --- | --- | --- |
| 3.1 | F-11 同步传输层 | `GET /api/repo/changes?since_hlc=`、`POST /api/repo/ops/batch`（`op_id` 幂等 + `applySyncOp` 消费）、Express 原生 SSE `GET /api/repo/events` | 双端离线编辑后合并字段全保留、HLC 单调；重复重放 `op_id` 幂等；SSE 推送端到端 <1s | 40–64h |
| 3.2 | 客户端离线写队列 | `IndexedDBRepository` 转为离线缓存 + 待同步 op 队列，在线时重放，冲突走 409 + 字段级合并 | 断网 30 分钟内创建/编辑的对象上线后 100% 同步；断网期间 UI 可读写；无重复对象 | 24–40h |
| 3.3 | F-12 静态加密与密钥管理 | `node:crypto` AES-256-GCM 集合级加密 + 密钥轮换流程 | 直接读取 `objects.json` 不可还原正文；错误密钥拒绝启动且不覆盖文件；flush 加解密 <10ms | 16–24h |
| 3.4 | 自定义配方与插件契约 | 固化 `custom_specs` + `SpecDefinition` 校验（`validateCustomSpecRow`），开放配方导入/导出与文档 | 第三方配方导入后对象可创建/检索/渲染，非法 spec 被隔离且不影响现有数据 | 16–24h |
| 3.5 | 开放 API 与 Webhook | 面向外部工具的只读 API key 与变更 webhook（基于 3.1 的变更流），不暴露 AI 代理 | 只读 key 无法写 `/api/repo/*`、无法调 `/api/ai/*`；webhook 重试与签名可验证 | 16–24h |
| 3.6 | 质量债务清零 | `docs/product-readiness-audit.md` 的 Should-fix 14 条、`review-report-3c00005.md` 剩余项、F-09 拆分收尾 | 全部条目逐项关闭并有回归单测；App.tsx ≤600 行；浏览器 E2E 全 PASS | 24–40h |

**阶段 3 出口闸门**：3.1–3.6 全绿；两设备离线冲突合并零数据丢失；所有数据在磁盘静态加密；核心包覆盖率 ≥75%；`pnpm check` + CI + bench + audit 全绿。

---

## 跨阶段不变量（任何阶段不得破坏）

1. **零新依赖**：仅 React 19、Tailwind CSS 4、现有 `lucide-react`、`@shiguang/core` 与 Node 内置模块。
2. **三实现同步**：`ShiguangRepository` 接口变更必须同步 `IndexedDBRepository` / `ServerRepository` / `HttpRepository` + `server/repo/routes.ts` + `docs/api-contract.md` §5，且 `server/repo/engine.test.ts` 的 core 行为对齐断言全绿。
3. **服务端打包**：`server/**` 引用 `@shiguang/core` 一律用相对路径 `../../packages/core/src/index`。
4. **AI 测试禁 mock**：`server/ai/*.test.ts` 走真实端点，不可达自动 skip。
5. **布局铁律**：`docs/object-ui-contract.md` §4.4（固定骨架、仅内容区滚动、composer 为 `shrink-0` flex 成员）；`@` mention chip 与 `parseObjectReferences / writeReferenceRelations` 链路不动。
6. **可追溯性**：不做任务执行过程可视化；每个阶段以文档 + 单测 + 硬指标实测留痕。
