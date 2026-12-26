# 拾光后端架构审计（现状、证据、风险与修法）

> 审计基线：`e473567`（分支 `lucas4ai/fix-audit-doc-wrapup`），与 `docs/audit/fix-list.md`、`docs/audit/roadmap-commercial.md` 配套。
> 实测数据来自 coordinator 已确认的实测记录；本轮仅做代码证据核实、`pnpm typecheck` 与单文件计时核对，**未重跑长基准或完整测试套件**。
> 关联契约：`AGENTS.md`、`docs/adr/008-server-side-persistence.md`、`docs/adr/017-s3-blob-store.md`、`docs/api-contract.md`、`docs/object-ui-contract.md`、`docs/product-readiness-audit.md`。

---

## 0. 精炼摘要（≤80 行）

1. **架构现状**：单端口 Express 3000（`server.ts:14-22`），默认 `127.0.0.1`（`server.ts:26`）；数据面 `/api/repo/*` 由 `HttpRepository`（`src/adapters/http-repo.ts`）→ `ServerRepository`（`server/repo/engine.ts`）→ `PersistentStore`（`server/repo/store.ts`，16 个集合 JSON + 80ms 防抖 + tmp/rename）承载；AI 密钥不出后端（`server/ai/app.ts`）。零新依赖原则保持良好。
2. **P0 致命 ① 写入放大 O(N²)**：`server/repo/engine.ts:608-648` 对每个 token 两次全量 `filter` 操作 postings；共享词下实测 1000 对象 0.12ms/个 → 2000 0.216ms/个 → 5000 1.57ms/个（独立词 5000 为 1.875ms/个），1 万对象带 flush 约 66s。修法：按 `(token, object_id)` 增量维护倒排、落盘物化兼容（F-01，12–16h）。
3. **P0 致命 ② flush 全量重写**：`server/repo/store.ts:210-236` 每脏集合全量 `JSON.stringify` + 整文件重写，`drainDirty():200-208` 先清 dirty 再写盘；实测 5000 对象单次 flush 305ms / ~10MB（含 base64 blobs）。修法：增量 WAL + 快照压缩 + 写成功才清脏（F-02，16–24h）。
4. **P0 致命 ③ 附件限制矛盾**：`server/ai/app.ts:55-57,190` JSON 上限 10MB 作用于 base64 后体积，而 `src/utils/dropFormats.ts:4` / `server/doc/parse.ts:27` 声明 25MB 原始字节；`server/repo/routes.ts:303-311` 不校验附件大小。实测 5MB 文件 base64 6.7MB 仍 200（74ms），并发大附件内存峰值 3–4×。修法：raw 字节上传 + 服务端按解码后字节限 25MB（F-03，16–24h）。
5. **P1 高 ④ 批量写缺口**：`server/repo/routes.ts` 无批量写端点，`src/adapters/http-repo.ts:466-480` 种子/迁移逐条串行 HTTP；服务端 1000 对象 best case 120ms。修法：`POST /api/repo/batch` + `batchWrite`（F-04，8–12h）。
6. **P1 高 ⑤ 无并发版本冲突检测**：`server/repo/routes.ts:133-141` / `engine.ts:231-239` 无条件 LWW 覆盖；`SyncOp`/HLC（`packages/core/src/sync-merge.ts:47-222`）已就绪但未接写路径。修法：`expected_version_hlc` → 409 + `applySyncOp` 合并（F-05，12–16h）。
7. **派生状态无漂移检测**：`search_docs / inverted_index / doc_tokens / run_contributions` 由 `putObject` 同步维护（`engine.ts:51-56`），`store.ts:97-115` 只解析不核验，跨集合非原子；目前仅手工 rebuild（`engine.test.ts:346-353`）。修法：启动自愈 + health 一致性（F-06，4–8h）。
8. **安全**：已修历史两项（默认回环 `server.ts:26`；`importBundle` 已接 `validateImportBundle`，`engine.ts:894-916`）；仍无登录 / CSRF token / 限速，`HOST=0.0.0.0` 无额外条件，`POST /reset` 无保护（F-07）。
9. **测试与门禁**：`pnpm typecheck` EXIT=0；93 测试文件 / 891 `test(`；`.github/workflows/ci.yml` 仅跑 `pnpm check`；无 eslint / prettier / 覆盖率阈值 / Dockerfile / `pnpm audit` 记录（F-08）。单文件计时样本：core.test.ts 203ms、engine.test.ts 1328ms、routes.test.ts 12647ms、pipeline.test.ts 825ms（13 skip）——全量串行属分钟级，精确值待 coordinator 补录。
10. **分层与耦合**：`src/App.tsx` 实测 **5223 行**（248 行+import），违反 `docs/object-ui-contract.md` §6 的共享层低改写意图（F-09）；可观测性仅 stdout JSON 日志 + `x-request-id`（`server/ai/app.ts:104-118`），无持久化日志/备份（F-10）。
11. **同步与商业化**：HLC / SyncOp 已就绪但无传输层（ADR-008 Phase 2/3，`docs/adr/008-server-side-persistence.md:228-229`）；静态加密、多用户命名空间未做（F-11/F-12）。
12. **优先级与工作量**：P0 三件套 44–64h → P1 闭环 32–44h → P2 工程化 44–60h → P3 商业化 56–88h；详见 `docs/audit/fix-list.md`（12 项，按 F-01~F-12 排序）。

---

## 1. 数据一致性与持久化

### 1.1 倒排索引写入 O(N²) 放大 —— P0（F-01）
- **现状**：`ServerRepository.putObject()`（`server/repo/engine.ts:231-239`）每次写对象同步重建 `SearchDoc` 并增量 diff 倒排索引；`inverted_index` 行以 `token` 为键，postings 为平铺数组（`packages/core/src/search-index.ts:103-119`）。
- **证据**：`server/repo/engine.ts:608-648` `writeDocWithIndex()` 对每个 touched token 执行 `oldTokenRow.postings.filter(p => p.object_id === doc.object_id)`（:615）与 `oldTokenRow.postings.filter(p => p.object_id !== doc.object_id)`（:620）两次全表扫描，并用 `samePostingFields()`（`engine.ts:113-125`）构造 Set 比较；`server/repo/engine.ts:650-664` `removeDocWithIndex()` 同样全量 filter。
- **实测**：共享词下 1000 对象 0.12ms/个 → 2000 0.216ms/个 → 5000 1.57ms/个（超线性）；独立词 5000 对象 1.875ms/个；1 万对象带 flush 约 66s。
- **风险**：常见词（「工作」「周会」）postings 长度 ≈ N，写 N 个对象总耗时 O(N²)；5000 对象共享词约 7.85s，上万对象不可用，并放大 flush 脏数据量。
- **修法**：按 `(token, object_id)` 二级 Map 增量维护，写入 O(K·F)；落盘仍物化为现有 `InvertedTokenRow[]` 保持兼容（详见 F-01）。**优先级：P0，12–16h**。

### 1.2 flush 全量重写、同步 fs 与失败丢脏 —— P0（F-02）
- **现状**：内存 Map 权威 + 80ms 防抖 + `tmp + rename` 原子写（`server/repo/store.ts:169-181`、`docs/adr/008-server-side-persistence.md` §3）。
- **证据**：`server/repo/store.ts:210-219` `serialize()` 全量 `Object.fromEntries` + `JSON.stringify`；`store.ts:221-236` `writeCollection/writeCollectionSync` 整文件重写；`store.ts:200-208` `drainDirty()` 先 `this.dirty.clear()` 再逐集合 `await writeCollection()`，`store.ts:177-181` 写失败仅 `console.error`；`store.ts:242-253` `flushSync()` 被 `server.ts:60-64` 的 `exit` 事件调用；`blobs.json` 含 base64 `data_url`（`engine.ts:347-377`）。
- **实测**：5000 对象单次 flush 305ms / 约 10MB（含 base64 blobs）。
- **风险**：每次写入触发整集合序列化与同步 I/O，事件循环阻塞；跨集合非原子；落盘失败时脏集合已清空，数据可能静默丢失。
- **修法**：增量 WAL（`*.wal.ndjson`）+ 周期快照压缩、脏 delta 写成功后才清除、batch_id 跨集合原子重放（F-02）。**优先级：P0，16–24h**。

### 1.3 附件上限矛盾与 base64 内存膨胀 —— P0（F-03）
- **现状**：JSON 数据面与二进制附件共用 10MB JSON body 上限；ADR-017 已提供 S3/Local 两后端，但默认 `local` 仍把 base64 写入 `blobs.json`。
- **证据**：`server/ai/app.ts:55-57` `MAX_JSON_BYTES=10MB` / `MAX_TRANSCRIBE_BYTES=25MB`；`server/ai/app.ts:190` 全局 `express.json({ limit: MAX_JSON_BYTES })`；`src/utils/dropFormats.ts:4`、`server/doc/parse.ts:27`、`docs/adr/016-document-parsing.md:38` 统一 25MB 原始字节；`server/repo/routes.ts:303-311` 写 blob 仅校验 `blob_id`；`server/repo/engine.ts:347-377` `putBlob` 解码 `data_url` 落 `LocalBlobStore`。
- **实测**：5MB 文件 base64 后 6.7MB JSON body 仍 200（74ms）；实际原始字节上限约 7.5MB，25MB 承诺不可达。
- **风险**：10MB 与 25MB 两口径冲突；并发大附件 `JSON.parse` + base64 解码带来 3–4× 内存峰值；无 MIME/`size_bytes` 服务端校验。
- **修法**：新增 raw 字节上传端点、`POST /blobs` 禁止大 `data_url`、按解码后字节限 25MB + 全局在途字节闸（F-03）。**优先级：P0，16–24h**。

### 1.4 派生状态漂移与无自动对账 —— P1（F-06）
- **现状**：派生集合 `search_docs / inverted_index / doc_tokens / run_contributions` 在 `ServerRepository` 内同步维护（`server/repo/engine.ts:51-56`），与 `IndexedDBRepository` 语义通过 `server/repo/engine.test.ts` 对齐。
- **证据**：`server/repo/store.ts:97-115` `loadAll()` 仅做 JSON 解析与损坏隔离（`*.corrupt-<ts>`），无跨集合校验；`engine.ts:673-695` `rebuildAll()` 与 `engine.ts:973-985` `rebuildRunContributions()` 需手工调用（`routes.ts:600-611`）；`engine.test.ts:346-353` 手动模拟漂移后 rebuild。
- **风险**：80ms 防抖窗口内跨集合落盘分离 + 落盘失败（1.2）可导致对象与索引不一致，且服务不会自行发现或修复。
- **修法**：启动一致性校验 + 自动 `rebuildAll` / `rebuildRunContributions` + `/health` 一致性指标（F-06）。**优先级：P1，4–8h**。

### 1.5 并发写无版本冲突检测 —— P1（F-05）
- **现状**：多标签页/多设备共享同一服务端仓储（ADR-008 §2），但写对象是无条件覆盖。
- **证据**：`server/repo/routes.ts:133-141` 仅校验 `object_id`；`server/repo/engine.ts:231-239` 直接 `store.put('objects', ...)`；`packages/core/src/types.ts:81` `version_hlc`、`types.ts:193` `SyncOp`、`packages/core/src/sync-merge.ts:47-222` `applySyncOp/compareHLC` 均存在但写路径未调用；`routes.ts:330-338` `POST /ops` 只 append 不裁决。
- **风险**：两个标签页同时编辑同一对象时后写静默覆盖先写，用户内容丢失；HLC 形同虚设。
- **修法**：`expected_version_hlc` CAS → 409 `version_conflict` + `applySyncOp` 字段级合并模式（F-05）。**优先级：P1，12–16h**。

### 1.6 批量写与迁移效率 —— P1（F-04）
- **现状**：数据面全部单实体写路由（`server/repo/routes.ts` 共 30+ 路由）。
- **证据**：`src/adapters/http-repo.ts:466-480` `seedDemoDataset()`、`http-repo.ts:426-464` `ensureSeeded()` 逐条 `await write()`；`docs/api-contract.md` §5 无批量端契约；服务端批量导入 best case（1000 对象、无共享词）120ms。
- **风险**：1000 对象种子写入需要 ~1000 次串行 HTTP 往返与请求日志，放大启动/迁移/批处理耗时。
- **修法**：`POST /api/repo/batch`（整批校验 + 顺序执行单条方法 + 单次 flush）与 `batchWrite` 三实现同步（F-04）。**优先级：P1，8–12h**。

---

## 2. 安全

### 2.1 已兑现与未兑现的边界
- **已兑现（对比 `docs/product-readiness-audit.md` Q5 的旧结论）**：
  - 默认绑定 `127.0.0.1`：`server.ts:26` `const HOST = process.env.HOST || '127.0.0.1'`，`.env.example` 明示勿在加认证前暴露 LAN；
  - 全局 Origin 白名单：`server/ai/app.ts:136-175,183-190` 跨站浏览器请求在任何路由前 403 `forbidden`；
  - 导入校验：`server/repo/engine.ts:894-916` `importBundle()` 调用 `validateImportBundle` + `validateCustomSpecRow`，非法包 400 且零写入（`routes.ts:643-659`）。
  - SSRF/出站约束：`server/ai/app.ts:559-563` 调用 `isAllowedProxyUrl`（`server/ai/net.ts:8`）约束受控抓取；`server/clip/url-guard.ts` 剪藏 URL 守卫。
- **未兑现 / 硬缺口（P1，F-07）**：
  - 证据：`server.ts:26` 允许 `HOST=0.0.0.0` 且无附加鉴权条件；`server/ai/app.ts:145` 对无 `Origin` 的 curl/本机进程直接放行；`server/repo/routes.ts:661-668` `POST /reset` 清空所有集合无确认；全部 `/api/ai/*`（`app.ts:221-580`）无速率限制，持有后端 `AI_CHAT_API_KEY` 等密钥（`.env.example:20-23`）。
  - 风险：一旦把服务暴露到不可信网络或用反向代理放开 Host，任何人可读全量个人数据、消耗 AI 额度、重置数据；无 CSRF token 与审计认证事件。
  - 修法：非回环绑定强制 `SHIGUANG_AUTH_TOKEN` + 全 `/api/*` token 校验（`timingSafeEqual`）+ `/reset` 二次确认 + `/api/ai/*` 令牌桶限速；Origin 白名单保留作 CSRF 第二道。**优先级：P1，8–12h**。

### 2.2 静态加密缺失 —— P3（F-12）
- **证据**：`server/repo/store.ts:210-236` 明文 JSON 落 `~/.shiguang/data`；`docs/product-readiness-audit.md:74` 记录「`privacy.local_only` 只是元数据标记」；`ai_debug_logs` / `raw_entries` / `objects` 含原文与敏感信息。
- **风险**：磁盘失窃或备份外泄即全量明文泄露。
- **修法**：`node:crypto` AES-256-GCM 集合级加密，`SHIGUANG_DATA_KEY` 注入（F-12）。**优先级：P3，16–24h**。

---

## 3. 可观测性与运维

### 3.1 日志、指标与备份 —— P2（F-10）
- **现状**：统一错误契约 `{ error, code, details? }` + `x-request-id` + stdout 结构化请求日志（`server/ai/app.ts:32-50,104-118`）；`/api/repo/health` 返回集合计数（`server/repo/routes.ts:80-84`）；`GET /api/repo/blobs/:id/raw` 带 `X-Blob-Source`（`routes.ts:276-301`）。
- **证据**：落盘失败 `server/repo/store.ts:177-181`、损坏隔离 `store.ts:100-110`、BlobStore 回退 `engine.ts:320-327,410-425` 均只 `console.warn/error`；`engine.ts:864-892` `exportBundle` 存在但无备份脚本与恢复演练；仓库无 `Dockerfile`。
- **风险**：生产/长期本机运行无法追溯失败原因与性能退化；无自动备份与恢复验证，误 `reset` 或磁盘损坏不可恢复。
- **修法**：日志落 `SHIGUANG_DATA_DIR/logs/server.ndjson` + `/health` 增 flush 耗时/脏计数/磁盘占用/派生一致性 + `pnpm backup` 与恢复演练（F-10）。**优先级：P2，8–12h**。

---

## 4. 测试与质量门禁

### 4.1 门禁现状与实测核对 —— P2（F-08）
- **现状**：`pnpm check`（typecheck + test + build）全绿；`pnpm typecheck` 本轮复核 `EXIT=0`；93 个测试文件、891 个 `test(` 用例；AI 测试禁 mock，真实端点不可达自动 skip（`server/ai/pipeline.test.ts`）。
- **证据**：
  - `package.json:14-16` `"lint": "pnpm typecheck"`（无 eslint/prettier）、无覆盖率阈值；
  - `package.json:17` `test` 使用 `--test-concurrency=1` 强制串行；
  - `.github/workflows/ci.yml:1-19` 仅 `pnpm install --frozen-lockfile` + `pnpm check`；无 `pnpm bench` / `pnpm audit` / E2E / 覆盖率；
  - `scripts/bench-search.mjs`（ADR-003 §4/§5.5）与 `docs/api-contract.md` 的 mock AI E2E 承诺未进 CI（亦见 `docs/product-readiness-audit.md:28-30`）；
  - 仓库无 `Dockerfile`、无 `pnpm audit` 记录（`docs/product-readiness-audit.md:107`）。
- **实测核对（未重跑完整套件）**：单文件串行样本 `packages/core/src/core.test.ts` 203ms（墙钟 0.96s）、`server/repo/engine.test.ts` 1328ms、`server/repo/routes.test.ts` 12647ms、`server/ai/pipeline.test.ts` 825ms（13 skip / 17）；全量串行属分钟级，精确全量耗时待 coordinator 既有实测补录。
- **风险**：无静态规范与依赖漏洞扫描；检索性能退化无自动拦截；长串行测试拖慢迭代。
- **修法**：CI 增 `pnpm bench` 阈值、`pnpm audit --audit-level=high`、Node 内置 `--experimental-test-coverage` 阈值、`scripts/check-contracts.mjs` 守卫与多阶段 `Dockerfile`；eslint/prettier 需 owner 破例（F-08）。**优先级：P2，12–16h**。

---

## 5. 架构分层与耦合

### 5.1 分层清晰处
- **证据**：`packages/core`（纯函数内核，无 UI/IDB/Express 依赖）→ `src/adapters`（`http-repo.ts` / `indexeddb-repo.ts` / `repository.ts` 逃生阀）→ `src/features` + `src/components` → `src/App.tsx`；服务端 `server/repo/{store,engine,routes}.ts` 三层，`server/ai/*` 代理；`docs/api-contract.md` §5 与 `docs/adr/008` 文档化三实现同步义务。
- **风险点**：服务端引用 `@shiguang/core` 若写成裸包名会被 `--packages=external` 漏打包（当前 `server/repo/engine.ts:1-55` 使用相对路径 `../../packages/core/src/index`，合规，需 CI 守卫）。

### 5.2 App.tsx 巨型单体 —— P2（F-09）
- **现状与证据**：`src/App.tsx` 实测 **5223 行**，前 248 行集中引入 React/lucide/@shiguang/core/各 view 与工具；导航骨架、AI 分流编排、撤销批处理、提醒运行时、每日结算、自定义 spec 注册、对象视图切换全部内联。
- **风险**：违反 `docs/object-ui-contract.md` §6「共享层与 `src/App.tsx` 导航骨架不允许被对象 worker 随意改写」的隔离意图；任意对象功能改动都造成同一文件高频冲突与大回归面。
- **修法**：按职责抽 `src/app/` 的 `AppShell` 与 4 个 hook，`App.tsx` 降至 ≤600 行纯装配，保持 §4.4 布局铁律与 `@` 引用链路不变（F-09）。**优先级：P2，24–32h**。

### 5.3 同步协议就绪但传输层空白 —— P3（F-11）
- **证据**：`packages/core/src/sync-merge.ts:47-222`、`packages/core/src/types.ts:193`（`SyncOp`）、`packages/core/src/capture-merge.ts:58-139` 已实现 HLC 与字段级合并；`server/repo/routes.ts:330-338` 只有 `POST /ops` 存储，无变更拉取/推送；`docs/adr/008-server-side-persistence.md:228-229` 明示 Phase 2/3 未实施，当前一致性为「刷新即最新」。
- **风险**：离线编辑、多端实时协同与冲突仲裁能力为零；无法支撑商业化多设备使用。
- **修法**：`GET /changes?since_hlc=` + `POST /ops/batch` + SSE 推送 + 客户端离线写队列（F-11）。**优先级：P3，40–64h**。

---

## 6. 商业化前必做（Go / No-Go 门槛）

| 项 | 对应编号 | 为什么是门槛 | 硬验收 |
| --- | --- | --- | --- |
| 万级对象写入与 flush 可用 | F-01 / F-02 | 5000 对象共享词 7.85s、flush 305ms 已达体验崩塌点 | 5000 共享词写入 <1s、flush <50ms、断电零丢失 |
| 附件契约统一与内存可控 | F-03 | 25MB 承诺不可达 + 并发大附件 OOM 风险 | raw 上传、25MB 原始字节硬限、10×10MB RSS <200MB |
| 网络暴露防护 | F-07 | 无认证/限速即暴露个人数据与 AI 密钥 | 非回环强制 token、401/429 生效、reset 二次确认 |
| 多写者一致性 | F-05 / F-06 | 多标签页覆盖与静默索引漂移属数据损坏 | 409 + 字段并集、启动自愈召回 100% |
| 质量与依赖安全门禁 | F-08 | 无 audit / bench / 覆盖率即无法保证持续交付 | CI 含 audit + bench 阈值 + 覆盖率 ≥70% |
| 备份与故障可追溯 | F-10 | 单机部署必须由自身保障数据可恢复 | 备份→还原 100% 一致、health 与日志可诊断 |
| 多用户 / 离线同步（阶段 2/3） | F-11 / F-12 | 商业化从「单人本机」到「多用户服务」的前置 | 命名空间隔离 + HLC 离线合并 + 静态加密 |

> 阶段化实施与逐项验收见 `docs/audit/roadmap-commercial.md`；逐项的根因、伪代码、工时与不牺牲正确性说明见 `docs/audit/fix-list.md`。
