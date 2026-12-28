# 数据落盘与持久化（ADR-008）

> 权威源：`docs/adr/008-server-side-persistence.md`、`docs/api-contract.md` §5；代码依据：`server/repo/store.ts`（`PersistentStore`）、`server/repo/engine.ts`（`ServerRepository`）、`server/repo/routes.ts`、`server/service` 装配、`src/adapters/http-repo.ts`、`server.ts`。

---

## 1. 存储模型（阶段 1：单机单用户本地部署）

- 数据目录 `SHIGUANG_DATA_DIR`（默认 `~/.shiguang/data`，在仓库外）；**每集合一个 `*.json`**（`objects.json`、`search_docs.json`、`inverted_index.json`、`blobs.json` …共 15 个集合含 `meta` / `activity_log` / `custom_specs` / `embeddings`）。
- 内存 Map 是读写权威；写盘策略：**80ms 防抖 + WAL（`<collection>.wal.ndjson` 追加合并增量）+ 阈值触发压缩回 `*.json` 快照**。
- 原子写：`tmp + rename`（崩溃不会截断旧快照）；序列化异步分块让出事件循环，不阻塞读；未变脏的集合不重写。
- 生命周期：`server.ts` 启动加载；`SIGINT`/`SIGTERM` 调 `flushSync()` 同步 best-effort 刷盘；损坏文件隔离（corruption quarantine）不静默清零。
- 多用户 / 离线同步 / 冲突合并明确不在阶段 1（ADR-008 §7）。

## 2. 集合与派生状态

- 集合清单见 `docs/api-contract.md` §5 `GET /api/repo/health`（15 个集合计数）。
- **派生状态由服务端用 `@shiguang/core` 纯函数维护**：`search_docs`（`buildSearchDoc` 按 spec `search_index` 投影）、`inverted_index`（bigram 倒排 + 字段权重 + CJK 短语加分）、`doc_tokens`、`run_contributions`（由 `ProcessingRun` 维护）。
- 语义必须与 `server/repo/engine.test.ts` 的对齐断言一致（AGENTS.md 硬约束）：前端/IndexedDB 与 `ServerRepository` 的检索语义不允许漂移。
- `inverted_index` 另有二级映射 `token -> object_id -> InvertedPosting[]` 做 O(tokens×fields) 增量更新；落盘快照形状仍是 `InvertedTokenRow[]`（无迁移）。
- **F-06 漂移自检与自愈**：启动时抽检 `updated_at` 前 50 个活跃对象（比对 `search_docs` / `doc_tokens` / `inverted_index` postings / `run_contributions` 与 key 集），漂移则 `rebuildAll()` + `rebuildRunContributions()` 全量重建（`listen` 之后后台执行不阻塞端口；期间 `/query` 返回 `[]` + `X-Repo-Rebuilding: 1`）。手工修复 `POST /api/repo/search-docs/rebuild`（空体 = 服务端 objects 权威重建）。
- 重建**保留 history**（`history_text` 仅存被替换的用户原文）。

## 3. 写入路径与并发

- 所有写经 `ServerRepository` 单条方法（`putObject` / `putRawEntry` / `putProcessingRun` / `putRelation` / `appendOp` / `putActivityLog` / `putBlob` / `upsertDoc` …），保证派生索引与主数据同一次更新。
- 批量 `POST /api/repo/batch`：`ops ≤500`、JSON ≤5MB、串行执行、逐条结果、部分成功仍 200、整批结束 **显式 `store.flush()` 一次**；`putObject` 可带 `expected_version_hlc`，冲突按 per-op `code: 'version_conflict'`。
- **F-05 乐观并发 / HLC**：`version_hlc` 单调递增；`If-Match` / `expected_version_hlc` 不匹配 → 409 `version_conflict` + `details.current` + `details.current_version_hlc`；`mode: 'merge_ops'` + `ops: SyncOp[]` 由服务端逐条 `applySyncOp` 后只写一次（`op_id` 幂等去重）。
- 软删/墓碑语义与 `hardDeleteObject`（30s 撤销回滚专用）区分：`deleted_at`/`purged_at` 不等于物理删除。
- 提醒（ADR-015）与每日结算（ADR-012）**零新集合/零新路由**：提醒只写 meta `reminder_seen_v1` + `kind:'system'` ActivityLog；每日结算复用既有 ops / objects / activity-logs / meta（`daily_sweep_enabled`、`daily_sweep_last_at`、`daily_sweep_last_summary`），服务端不主动调度。

## 4. Blob 二进制后端（ADR-017 / F-03）

- 默认 `local`：`blobs.json` 行内 base64 `data_url`，字节级兼容现状。
- `SHIGUANG_BLOB_STORE=s3`：path-style S3/MinIO，**手写 SigV4、零新依赖**；`blobs.json` 只存元数据 + `local_state: 'remote_only'`；读路径两级回退（先本地 base64 再对象存储）；`purgeBlob` 两边都删。
- 大附件（>512KB）走 `POST /api/repo/blobs/raw` 原始字节流（≤25MB，服务端算 `blob:sha256:<hex>`）；`POST /api/repo/blobs` 仅元数据（内联 `data_url` ≤512KB，超限 413）。
- 启动日志打印 `blob_store: local|s3 (endpoint, bucket, prefix)`（**无密钥**）；迁移工具 `pnpm blob:migrate`（ADR-017 §6）。
- 对象存储 URL 不出后端：`GET /api/repo/blobs/:id/raw` 由服务端代理，`X-Blob-Source: local|blob_store`。

## 5. 新集合 / 新字段的检查清单

1. `PersistentStore` 集合名与 `HttpRepository` / `IndexedDBRepository` / `ServerRepository` / `routes.ts` / `docs/api-contract.md` §5 五处同步。
2. 是否是派生状态？是 → 只能由 `@shiguang/core` 纯函数在 `ServerRepository` 维护，别手写第二套逻辑。
3. 是否需要 rebuild/自愈覆盖？加进 F-06 抽检与 `rebuildAll`。
4. 写测试：`store.test.ts`（落盘/WAL/原子写/损坏隔离）、`engine.test.ts`（与 core 对齐）、`routes.test.ts`（HTTP 形状）。

## 6. 反模式

- ❌ 在路由层直接改 `store` 的集合 Map（绕过 `ServerRepository`）。
- ❌ 手写第二套索引逻辑（必须调用 `@shiguang/core` 纯函数）。
- ❌ 假设多写者/多进程并发安全（阶段 1 单实例单写者）。
- ❌ 把 `data_dir` / 绝对路径 / S3 配置暴露到匿名健康接口。
- ❌ 同步 `fs.writeFileSync` 全量重写热路径（用防抖 + 原子写/WAL 既有机制）。
