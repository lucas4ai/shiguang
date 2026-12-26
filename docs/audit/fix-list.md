# 拾光后端硬伤清单（可直接施工）

> 基线提交：`e473567`（分支 `lucas4ai/fix-audit-doc-wrapup`，工作区干净）
> 已确认实测数据由 coordinator 统一提供，本清单不重跑长基准；代码证据均核自当前 worktree。
> 工程铁律：**零新依赖**；不改业务代码（本文件仅为施工清单）；服务端引用 `@shiguang/core` 必须用相对路径 `../../packages/core/src/index`；
> `ShiguangRepository` 接口变更必须同步三实现（`packages/core/src/repository.ts`、`src/adapters/indexeddb-repo.ts`、`src/adapters/http-repo.ts` + `server/repo/engine.ts`）、`server/repo/routes.ts` 与 `docs/api-contract.md` §5，并保持 `server/repo/engine.test.ts` 的 IndexedDB 行为对齐断言全绿。

## 排序总览

| 编号 | 标题 | 严重度 | 工作量 | 关键验收硬指标 |
| --- | --- | --- | --- | --- |
| F-01 | 倒排索引写入 O(N²) 放大 | P0 / 致命 | 12–16h | 5000 共享词写入 7.85s → <1s |
| F-02 | flush 全量重写与同步 fs | P0 / 致命 | 16–24h | 5000 对象单次 flush 305ms → <50ms |
| F-03 | 附件限制矛盾与 base64 膨胀 | P0 / 致命 | 16–24h | 5MB 走 raw，24MB 成功 / 25MB+ 413 |
| F-04 | 批量端点 `/api/repo/batch` | P1 / 高 | 8–12h | 1000 对象种子请求数 ~1000 → ≤3 |
| F-05 | 并发写版本冲突检测 | P1 / 高 | 12–16h | 双标签页覆盖 → 409 + 字段并集无丢失 |
| F-06 | 派生状态漂移检测与启动自愈 | P1 / 高 | 4–8h | 删除索引文件重启后召回 100% |
| F-07 | 认证 / CSRF / 限速与 HOST 防护 | P1 / 高 | 8–12h | `HOST=0.0.0.0` 无 token 拒绝启动 |
| F-08 | 测试与质量门禁补齐 | P2 / 中 | 12–16h | CI 含 audit + bench 阈值 + 覆盖率 |
| F-09 | App.tsx 单体拆分与耦合收敛 | P2 / 中 | 24–32h | `src/App.tsx` 5223 行 → ≤600 行 |
| F-10 | 可观测性与备份运维闭环 | P2 / 中 | 8–12h | health 含 flush/一致性指标 + 备份还原 100% |
| F-11 | 同步传输层空白（ADR-008 Phase 2/3） | P3 / 战略 | 40–64h | 双端离线合并无丢失，SSE <1s |
| F-12 | 静态加密与敏感字段保护 | P3 / 商业化 | 16–24h | 磁盘 JSON 不可直接还原正文 |

合计：约 **180–240 工时**（F-01~F-05 为 64–92h，是「企业级可用」的最小闭环）。

---

## F-01 · 倒排索引写入 O(N²) 放大

- **严重度**：P0 / 致命（数据规模上万即不可用）
- **根因（文件:行）**：
  - `server/repo/engine.ts:608-648` `writeDocWithIndex()`：对每个 touched token 先 `oldTokenRow.postings.filter((p) => p.object_id === doc.object_id)`（:615），再 `oldTokenRow.postings.filter((p) => p.object_id !== doc.object_id)`（:620）构造 `rest`，两次都是对整条 postings 数组全量线性扫描；`samePostingFields()`（`server/repo/engine.ts:113-125`）又复制字段集合做比较。
  - `server/repo/engine.ts:650-664` `removeDocWithIndex()` 同样全量 filter。
  - `packages/core/src/search-index.ts:103-119` 定义了 `InvertedPosting / InvertedTokenRow / DocTokenRow`，落盘布局以 `token` 为行键、postings 为数组，导致每个共享词的行长 ≈ 对象数 N。
  - `server/repo/engine.ts:231-239` `putObject()` 每次写入都调用 `writeDocWithIndex(buildSearchDoc(...))`。
- **实测证据**：共享词（「工作」「周会」等所有对象都含）下 1000 对象 0.12ms/个 → 2000 对象 0.216ms/个 → 5000 对象 1.57ms/个（超线性）；独立词 5000 对象 1.875ms/个；1 万对象带 flush 约 66s（含 F-02 放大）。按 5000 对象 × 1.57ms ≈ 7.85s。
- **修法**：把倒排索引从「token → 扁平数组」改为「(token, object_id) → postings」的增量主键，写入复杂度由 O(tokens × N) 降为 O(tokens × fields)：
  1. 在 `PersistentStore`（`server/repo/store.ts`）保持对外集合语义不变，新增 `inverted_postings` 内存二级索引：`Map<token, Map<object_id, InvertedPosting[]>>`，由 `loadAll()` 从现有 `inverted_index.json` 一次性展开构建（向后兼容，无需数据迁移）。
  2. `writeDocWithIndex()` 改为按 `(token, doc.object_id)` 定位旧 postings，直接 `set/delete` 二级 Map；不再对 `oldTokenRow.postings` 做两次 `filter`。`removeDocWithIndex()` 同理按 `doc_tokens[objectId].tokens` 精确删除 O(tokens)。
  3. 落盘兼容二选一（推荐 A，零迁移）：
     - A：`inverted_index` 行在 `serialize()` 时按二级 Map 物化回 `InvertedTokenRow[]`，`query()` 继续调用 `packages/core/src/search-index.ts:153` `queryInvertedIndex()`，磁盘格式与 `engine.test.ts` 对齐断言逐字节不变；
     - B：新增 `inverted_postings.json` 集合并同步改 `REPO_COLLECTIONS`（`server/repo/store.ts:24-41`）与 `query()` 聚合路径。
  4. `samePostingFields()` 可替换为按 `(object_id, field[])` 的轻量数组比较，避免 Set 构造。
  ```ts
  // writeDocWithIndex 核心伪代码（O(K·F)，K=token 数，F=字段数）
  for (const [token, fields] of buildDocTokenFields(doc)) {
    const bucket = postingsByToken.get(token) ?? new Map();
    if (samePostingFields(bucket.get(doc.object_id), fields)) continue;
    const next = fields ? tokenPostingsForDoc(doc.spec_urn, doc.object_id, fields) : [];
    if (next.length === 0) bucket.delete(doc.object_id); else bucket.set(doc.object_id, next);
    if (bucket.size === 0) postingsByToken.delete(token); else postingsByToken.set(token, bucket);
    store.markDirty('inverted_index');
  }
  ```
- **验收标准**：
  - 5000 对象共享词批量写入总耗时 **7.85s → <1s**，单对象 `putObject` 在 1000 与 5000 对象规模下耗时比 <2× 且 <0.15ms/个；
  - `server/repo/engine.test.ts`（20/20）与 `queryInvertedIndex` 行为对齐断言全绿，`pnpm bench` 1000 对象 p95 <100ms / 5000 对象 p95 <300ms（ADR-003 §4）；
  - 删除/更新/软删后 `query()` 结果集合与全量 `rebuildAll()` 一致（等价性单测，随机 200 次写操作）。
- **不牺牲前提**：保持 `InvertedTokenRow` 落盘形状与 `queryInvertedIndex` 输入契约不变，检索语义（bigram AND、字段权重、history 过滤、CJK 短语加分）由 core 纯函数钉死，零算法分叉；`rebuildAll()` 仍作为唯一离线修复通道保留。
- **预估工作量**：12–16h（实现 8h + 等价性/规模单测 4–8h）。

---

## F-02 · flush 全量重写与同步 fs 阻塞

- **严重度**：P0 / 致命（并发写入与崩溃恢复风险）
- **根因（文件:行）**：
  - `server/repo/store.ts:210-219` `serialize()`：`Object.fromEntries(this.mapFor(collection))` + `JSON.stringify` 全量重建整个集合；
  - `server/repo/store.ts:221-236` `writeCollection()` / `writeCollectionSync()`：每次刷新对**每个脏集合**整文件 `writeFile(tmp)` + `rename`，同步 `fs.writeFileSync` 阻塞事件循环；
  - `server/repo/store.ts:169-181` `markDirty()` 80ms 防抖 + `drainDirty()` 先 `this.dirty.clear()` 后 `await writeCollection()` —— **写失败时脏标记已丢，除非下一次新写入否则永不重试**（:200-208）；
  - `server/repo/store.ts:242-253` `flushSync()` 在 `server.ts:60-64` 的 `exit` 事件里同步重写全部集合；
  - `blobs.json` 含 base64 `data_url`（`server/repo/engine.ts:347-377`、`docs/api-contract.md` §5），使全量序列化体积随附件线性膨胀。
- **实测证据**：5000 对象单次 flush **305ms / 约 10MB**（含 base64 blobs）；1 万对象带 flush 约 66s。
- **修法**：分两步落地（均为零新依赖，仅替换 `PersistentStore` 内部，不动 `ShiguangRepository`）：
  1. **短期（本清单验收基线）：增量 WAL + 快照压缩**
     - `put/delete/clear`（`server/repo/store.ts:133-153`）记录操作增量到 `pendingOps: Map<RepoCollection, DeltaOp[]>`；`markDirty` 不再代表「整集合重写」。
     - 新增 `<collection>.wal.ndjson` append-only 文件：`flush()` 仅 `fs.promises.appendFile` 增量行（`{ k, op: 'put'|'del', key, value }`），单对象写入 O(1) 字节；每累计 N 条或 WAL > 4MB 时压缩为新的 `*.json` 快照（`tmp + rename`）后清空 WAL。
     - `loadAll()`（`store.ts:97`）改为「读 `*.json` 快照 + 逐行重放 `*.wal.ndjson`」，损坏行隔离为 `*.corrupt-<ts>`。
     - `drainDirty()` 改为写成功后再清对应 delta，失败保留并退避重试；`flushSync()` 仅用于 `exit` 兜底，写增量而非全量。
  2. **中期（与上兼容）：`blobs` 二进制外置**（见 F-03）——把 base64 从 `blobs.json` 移出，进一步压缩快照体积。
  - 跨集合原子性：单次 HTTP 请求的多个集合 delta 打同一个 `batch_id`，WAL 重放按 batch 完整提交或整批丢弃，避免「objects 已落、inverted_index 未落」的半写状态（同时支撑 F-06）。
- **验收标准**：
  - 5000 对象单次增量 flush **305ms → <50ms**，WAL 追加字节数 ≤ 本次脏对象序列化大小 ×1.2；
  - 1 万对象带 flush **66s → <10s**；
  - 注入写失败（`writeFile` 抛错一次）后脏数据保留并在下一次 flush 成功落盘；强杀进程后重启，已返回 200 的写入 100% 可恢复；
  - `server/repo/store.test.ts` 与 `server/repo/engine.test.ts` 全绿，`/api/repo/health` `collections` 计数一致。
- **不牺牲前提**：保持 `*.json` 快照作为可读调试入口与 `loadAll()` 的两形态兼容；`flush()` 仍在响应前/优雅退出前保证持久；原子替换（tmp+rename）不变；只替换 `PersistentStore` 单类，符合 ADR-008 §1「未来换存储不动 `ServerRepository` 与路由」。
- **预估工作量**：16–24h（WAL 与重放 10h + 压缩/故障注入测试 6–14h）。

---

## F-03 · 附件限制矛盾与 base64 膨胀绕过上限

- **严重度**：P0 / 致命（内存峰值与容量契约失真）
- **根因（文件:行）**：
  - `server/ai/app.ts:55-57`：`MAX_JSON_BYTES = 10MB`、`MAX_TRANSCRIBE_BYTES = 25MB`；`server/ai/app.ts:190` 全局 `express.json({ limit: MAX_JSON_BYTES })`，限制作用于 **base64 编码后的 JSON 请求体**；
  - `src/utils/dropFormats.ts:4` `MAX_SINGLE_FILE_BYTES = 25MB`、`server/doc/parse.ts:27` `DOC_MAX_BYTES = 25MB`、`docs/adr/016-document-parsing.md:38` 均按**原始字节**声明 25MB；两者差 4/3 倍，实际可用上限约 7.5MB 原始字节；
  - `server/repo/routes.ts:303-311` `POST /api/repo/blobs` 只做 `requireEntity(..., 'blob_id')` 形状校验，**不校验 `size_bytes`、`data_url` 长度或 MIME**；
  - `server/repo/engine.ts:347-377` `putBlob()` 把 `data_url` 解码后交给 `LocalBlobStore`（默认），元数据行仍带 base64 落 `blobs.json`；
  - `server/ai/app.ts:630` 413 文案只提 JSON 10MB，与 25MB 附件承诺冲突。
- **实测证据**：5MB 文件 base64 后 JSON body **6.7MB 仍 HTTP 200（74ms）**；10MB body 上限与 25MB 附件约束名存实亡；并发大附件时 `express.json` 字符串 + `JSON.parse` 对象 + base64 解码 Buffer 造成约 3–4× 内存峰值。
- **修法**：
  1. 新增原始字节上传端点 `POST /api/repo/blobs/:id/raw`（`Content-Type: <mime>`、`Content-Length` 必填，Express `express.raw({ type: '*/*', limit: 25MB })` 或原生 stream 计数），校验解码后字节数 ≤25MB 与 MIME 白名单，直接写 `BlobStore`（ADR-017 已有 S3/Local 两后端），元数据行只写 `size_bytes / mime_type / local_state`，**不经过 JSON.parse**。
  2. 收紧 `POST /api/repo/blobs`（`routes.ts:303`）：仅接收元数据；若含 `data_url`，拒绝 >512KB 的内联 base64（413/400 `invalid_request`），避免大 base64 绕过；`engine.ts:347` 加 `size_bytes` 一致性校验（与解码字节数不符即拒绝）。
  3. 全局并发保护：在 `server/ai/app.ts` 加在途上传字节总闸（如 100MB）与单请求 60s 超时；超限返回 413 `payload_too_large` 并附 `limit_bytes`。
  4. `HttpRepository.putBlob()`（`src/adapters/http-repo.ts:199`）改走 raw 端点上传；`getBlobBytes()` / `GET /api/repo/blobs/:id/raw`（`routes.ts:276-301`）作为读取二进制的主路径；`GET /api/repo/blobs/:id` 的 `data_url` 保持向后兼容（小图按需回填）。
  5. 同步 `ShiguangRepository` 三实现 + `routes.ts` + `docs/api-contract.md` §5 + ADR-008/017 边界说明。
- **验收标准**：
  - 5MB 上传走 raw 端点返回 200，JSON body <1KB，无 6.7MB `JSON.stringify`；
  - 24MB 成功、25MB+ 明确返回 **413 `payload_too_large`**；`data_url` >512KB 的 `POST /blobs` 返回 400/413 且仓库零写入；
  - 10 并发 ×10MB 附件上传期间服务端常驻内存峰值 **<200MB**（当前 3–4× 膨胀即 300–400MB）；
  - `server/repo/blob-store.integration.test.ts` 与 `server/doc/routes.test.ts` 全绿，S3 与 local 两模式字节一致。
- **不牺牲前提**：`BlobRecord` 形状与 `GET /blobs/:id` JSON 响应契约不变（前端渲染零改动），ADR-017 的两级回退与 `purgeBlob` 语义不变；限制统一以**解码后字节数**为准，消除前端 25MB 与后端 10MB 的口径分裂。
- **预估工作量**：16–24h（raw 端点 + BlobStore + 客户端 10h，并发/限额/兼容测试 6–14h）。

---

## F-04 · 批量端点 `/api/repo/batch`（减少串行 HTTP 写）

- **严重度**：P1 / 高
- **根因（文件:行）**：
  - `src/adapters/http-repo.ts:466-480` `seedDemoDataset()`、`src/adapters/http-repo.ts:426-464` `ensureSeeded()` 对 blob/rawEntry/processingRun/object/relation/op/doc **逐条 `await this.write(...)`**，1000 对象即 1000+ 次顺序 HTTP 往返；
  - `src/adapters/http-repo.ts:482-500` `migrateFromLocalIndexedDb()` 虽走 `POST /import`，但常规多对象写路径（合并/撤销批处理 `src/utils/undoBatch.ts`、每日结算 ADR-012 的 ops+objects+activity_logs+meta）仍逐条请求；
  - `server/repo/routes.ts` 全表仅单实体写路由（`POST /objects:133`、`POST /raw-entries:160`、`POST /processing-runs:187`、`POST /relations:214`、`POST /blobs:303`、`POST /ops:330`、`POST /activity-logs:364` …），无批量写端点；
  - `docs/api-contract.md` §5 路由表同样无 batch 契约。
- **实测证据**：服务端批量导入 best case（1000 对象、无共享词）**120ms**；但客户端经 HTTP 逐条写时，耗时 = 120ms + N × 往返 + N × 请求头/日志开销。
- **修法**：
  1. 新增 `POST /api/repo/batch`：body `{ ops: Array<{ kind: 'putObject'|'putRawEntry'|'putProcessingRun'|'putRelation'|'putBlob'|'appendOp'|'putActivityLog'|'setMeta'|'putAiDebugLog', entity: unknown }> }`，硬上限 500 条 / 5MB；`server/repo/routes.ts` 先整批校验形状与主键，再按序调用 `ServerRepository` 对应方法（**保证派生索引、run_contributions 增量语义与单条路径完全一致**），末尾只触发一次 `store.flush()`；返回 `{ applied: number }`，失败返回 400 `invalid_request` + `{ failed_index }` 且整批不落库（先验证后应用）。
  2. `ShiguangRepository` 增可选方法 `batchWrite?(ops: RepoBatchOp[]): Promise<void>`（三实现同步：`IndexedDBRepository` 单事务、`ServerRepository` 顺序调用自身方法、`HttpRepository` 单次 `POST /batch`）；`docs/api-contract.md` §5 增契约行。
  3. `HttpRepository.seedDemoDataset()` / `ensureSeeded()` 的 v2 补齐分支、客户端 undo 批处理改走 `batchWrite`，按 500 条切片。
- **验收标准**：
  - 1000 对象种子写入 HTTP 请求数 **~1000 → ≤3**（含 health/meta）；
  - 1000 对象无共享词批量写总耗时 **≤250ms**（对照服务端 best case 120ms + 一次往返）；
  - 含 1 条非法实体的批次返回 400 且仓库零写入（原子性单测）；
  - `server/repo/routes.test.ts`、`server/repo/engine.test.ts` 与 `src/adapters/http-repo.test.ts` 全绿。
- **不牺牲前提**：批量端点只做「单条方法的编排」，不绕过 `putObject` → `writeDocWithIndex` / `putProcessingRun` → `run_contributions`，因此检索/历史语义与单条路径 100% 等价；整批校验 + 顺序执行避免部分成功造成不一致。
- **预估工作量**：8–12h。

---

## F-05 · 并发写版本冲突检测（乐观并发 / HLC 单调）

- **严重度**：P1 / 高
- **根因（文件:行）**：
  - `server/repo/routes.ts:133-141` `POST /objects` 仅 `requireEntity('object_id')` 后直接 `await repo().putObject(entity)`，无 `expected_version_hlc`；
  - `server/repo/engine.ts:231-239` `putObject()` 直接 `store.put('objects', obj.object_id, obj)` —— **无条件 last-write-wins 覆盖**；
  - `packages/core/src/types.ts:81` `ShiguangObject.version_hlc`、`packages/core/src/types.ts:193` `SyncOp` 与 `packages/core/src/sync-merge.ts:47-222` `applySyncOp` / `compareHLC` 已就绪，但服务端写路径完全未使用；
  - `server/repo/routes.ts:330-338` `POST /ops` 只 `appendOp` 存储，不裁决、不广播；
  - ADR-008 §2 明确「任何浏览器 / 标签页 / 同网段设备访问同一服务」，因此多写者已是已支持场景。
- **修法**：
  1. `POST /api/repo/objects` 支持可选 `expected_version_hlc` 与 `mode: 'replace'|'merge_ops'`：
     - `replace`（默认兼容旧客户端）：读 `existing.version_hlc`，若 `expected` 存在且 `compareHLC(existing.version_hlc, expected) > 0` → **409 `version_conflict`**，响应带 `{ error, code: 'version_conflict', details: { current: existing } }`；
     - `merge_ops`：传入 `ops: SyncOp[]`，服务端调用 `applySyncOp(current, op)` 逐条合并并只写一次，HLC 由 `tickHLC` 保证单调（幂等 `op_id` 去重）。
  2. `HttpRepository.putObject()` 附带当前已知 `version_hlc`；收到 409 时用 `details.current` 提示冲突并按 `applySyncOp` 重放本地 ops（不静默覆盖）。
  3. `docs/api-contract.md` §1 增 `version_conflict(409)`，§5 补 `expected_version_hlc` 契约；`packages/core/src/repository.ts` 与三实现接口同步。
- **验收标准**：
  - 两标签页并发编辑同一对象，后写拿到 **409**，先写内容不被覆盖；
  - `merge_ops` 模式下两处不同字段修改经合并后**全部保留**，`version_hlc` 单调递增；
  - 重复提交同一 `op_id` 结果幂等；
  - `server/repo/routes.test.ts` 新增并发/冲突/合并单测全绿，`pnpm check` 全绿。
- **不牺牲前提**：`expected_version_hlc` 可选，旧客户端零破坏；冲突返回当前对象而非丢弃写入，客户端可据 core 纯函数确定性重试，不引入锁与死锁。
- **预估工作量**：12–16h。

---

## F-06 · 派生状态漂移检测与启动自愈

- **严重度**：P1 / 高
- **根因（文件:行）**：
  - `server/repo/engine.ts:51-56` 与 `docs/adr/008-server-side-persistence.md` §1：`search_docs / inverted_index / doc_tokens / run_contributions` 由 `putObject` / `putProcessingRun` / `deleteRawEntry` 同步维护，无后台对账；
  - `server/repo/store.ts:97-115` `loadAll()` 只做 JSON 解析与损坏文件隔离，不做跨集合一致性校验；
  - `server/repo/store.ts:200-208` 按脏集合逐个原子写，**跨集合非原子**（objects.json 与 inverted_index.json 可在 80ms 防抖窗口内落盘分离）；
  - `server/repo/engine.ts:673-695` `rebuildAll()` 与 `server/repo/engine.ts:973-985` `rebuildRunContributions()` 仅靠 `POST /api/repo/search-docs/rebuild`（`routes.ts:600-611`）手工触发；`engine.test.ts:346-353` 也是手工模拟漂移后 rebuild。
- **修法**：
  1. 与 F-02 的 batch_id WAL 配合减少半写窗口；`PersistentStore.loadAll()` 结束后调用 `ServerRepository.verifyDerivedState()`：
     - 比对 `objects`（非 `deleted_at`）与 `search_docs` 的 key 集；
     - 比对 `search_docs` 导出 token 集合与 `doc_tokens`、比对 `inverted_index` 中每个 `(token, object_id)` 与 `doc_tokens`；
     - 比对 `processing_runs` 推导贡献与 `run_contributions`（复用 `buildRunContributionRows`）。
  2. 漂移时自动执行 `rebuildAll(listObjects({ includeDeleted: true }))` + `rebuildRunContributions()` 并打结构化告警（含差异计数）；`/api/repo/health`（`routes.ts:80-84`）增 `derived_consistent`、`last_drift_repair_at`、`drift_repaired_count`。
  3. 启动全量校验 >5000 对象时改为抽样 + 计数签名（避免拖慢启动），签名由 `saved_at` 与集合计数构成并落 `meta`。
- **验收标准**：
  - 手工删除 `inverted_index.json` 中一行、或删掉整个 `search_docs.json` 后重启，服务自动修复，`query()` 召回 100% 一致；
  - `/api/repo/health` 正确报告 `derived_consistent: true` 与修复计数；
  - 5000 对象启动校验/修复耗时 **<2s**；
  - `server/repo/engine.test.ts` 漂移修复断言全绿。
- **不牺牲前提**：只使用既有 core 纯函数与 `rebuildAll()`，不新增派生算法；无漂移时零额外写盘；自愈幂等，重复启动结果相同。
- **预估工作量**：4–8h。

---

## F-07 · 认证 / CSRF / 限速与 HOST 暴露防护

- **严重度**：P1 / 高（商业化前阻断项）
- **根因（文件:行）**：
  - `server.ts:26` `const HOST = process.env.HOST || '127.0.0.1'` 默认安全，但允许 `HOST=0.0.0.0` 无任何附加条件；
  - `server/ai/app.ts:136-175` `isAllowedOrigin()` 与 `server/ai/app.ts:183-190` 全局中间件：无 `Origin` 的请求（curl / 本机进程 / 反向代理）直接放行；
  - `server/ai/app.ts` 所有 `/api/ai/*`（:221-580）与 `server/repo/routes.ts` 全部 30+ 写路由（含 `POST /reset:661-668`）无 token、无登录、无限速；
  - `server/repo/routes.ts:10-18` 注释明确信任模型 = 回环绑定 + Origin 白名单。
- **修法**：
  1. **阶段 1 收尾最小闭环**：`server.ts` 启动时若 `HOST` 非 `127.0.0.1/localhost/::1`，强制要求 `SHIGUANG_AUTH_TOKEN`（缺失则拒绝启动并打印原因）；`server/ai/app.ts` 增 `requireLocalToken` 中间件，所有 `/api/*` 校验 `Authorization: Bearer <token>` 或 `X-Shiguang-Token`，使用 `crypto.timingSafeEqual` 比较，失败 401 `forbidden`。
  2. 保留 Origin 白名单作 CSRF 第二道；`POST /api/repo/reset` 额外要求 `X-Confirm-Reset: true`。
  3. 为 `/api/ai/*` 加内存令牌桶（如 30 请求 / 分钟 / 客户端），超限 429 `payload_too_large` 之外的 `rate_limited` 错误码（需扩展 `ApiErrorCode`），保护 `AI_CHAT_API_KEY` 额度。
  4. 阶段 2 再升级为多用户会话 / `SHIGUANG_DATA_DIR/users/<id>` 命名空间（见 roadmap）。
- **验收标准**：
  - `HOST=0.0.0.0` 且无 token 时启动失败，打印明确错误；
  - 错误/缺失 token 访问任意 `/api/repo/*`、`/api/ai/*` 均 401；同源浏览器带 token 全功能可用；
  - 无 `Origin` 的跨站 POST 无法写 `/api/repo/objects`；连续 100 次 `/api/ai/triage` 触发 429；
  - `server/ai/app.test.ts` 与 `server/repo/routes.test.ts` 全绿。
- **不牺牲前提**：本机 `127.0.0.1` 默认零配置体验不变（token 仅非回环强制）；不引入第三方 auth 依赖；与 ADR-008 §7、ADR-005 §3.1 的分阶段承诺一致。
- **预估工作量**：8–12h。

---

## F-08 · 测试与质量门禁补齐

- **严重度**：P2 / 中
- **根因（文件:行）**：
  - `package.json:14-16`：`"lint": "pnpm typecheck"` 只是类型检查别名，无 eslint / prettier；无覆盖率采集与阈值；
  - `package.json:17` `"test": "tsx --test --test-concurrency=1 ..."` 全量强制串行；
  - `.github/workflows/ci.yml:1-19`：仅 `pnpm install --frozen-lockfile` + `pnpm check`（typecheck + test + build），无 `pnpm bench`、无 `pnpm audit`、无 E2E、无覆盖率门禁；
  - 仓库无 `Dockerfile`、无 `pnpm audit` 记录（与 `docs/product-readiness-audit.md:107`「Not checked」一致）；
  - `scripts/bench-search.mjs` 手工可用但未接 CI，ADR-003 §5.5 / ADR-004 的 CI 承诺未兑现。
- **实测核对（本轮执行，未重跑完整套件）**：
  - `pnpm typecheck` → `EXIT=0`；
  - 93 个测试文件、891 个 `test(` 用例；单文件串行计时：`packages/core/src/core.test.ts` 203ms（墙钟 0.96s）、`server/repo/engine.test.ts` 1328ms、`server/repo/routes.test.ts` 12647ms、`server/ai/pipeline.test.ts` 825ms（13 skip / 17，真实端点不可达自动 skip）；据此全量串行属**分钟级**，精确全量秒数待 coordinator 既有实测补录。
- **修法**（零新依赖前提下）：
  1. CI 增 `pnpm audit --audit-level=high` 与 `pnpm bench`（脚本断言 1000 对象 p95 <100ms、5000 对象 p95 <300ms，失败即红）。
  2. 覆盖率用 Node 22 内置 `node --experimental-test-coverage`，CI 中导出 `coverage-summary.json` 并设核心包（`packages/core` + `server/repo`）行覆盖率 ≥70% 阈值。
  3. 仓库内写零依赖静态守卫脚本 `scripts/check-contracts.mjs`：检查 `server/**/*.ts` 不出现裸 `@shiguang/core` 引用（AGENTS.md）、不新增依赖、`docs/object-ui-contract.md` §4.4 关键布局类不被回退。
  4. 添加多阶段 `Dockerfile`（`node:22-alpine` + corepack pnpm + `pnpm install --frozen-lockfile` + `pnpm build` + `node server.js`，`SHIGUANG_DATA_DIR` volume，非 root 用户）与 `.dockerignore`。
  5. eslint / prettier 需 owner 批准「零新依赖」破例后再引入，列为可选项，不阻塞 1–4。
- **验收标准**：
  - `.github/workflows/ci.yml` 含 `typecheck + test + build + bench + audit + coverage` 且全绿；
  - 核心包行覆盖率 ≥70%；`pnpm audit --audit-level=high` 零高危；
  - `docker build` 成功，容器启动 `/api/health` 200，`SHIGUANG_DATA_DIR` 挂卷后重启数据保留；
  - `pnpm check` 全绿，AI 测试仍遵循「禁 mock，端点不可达自动 skip」。
- **不牺牲前提**：不引入任何新依赖；AI 测试契约不变；CI 时长增长主要来自 bench/audit，不改变本地 `pnpm check` 语义。
- **预估工作量**：12–16h。

---

## F-09 · App.tsx 单体拆分与耦合收敛

- **严重度**：P2 / 中（可维护性 / 合并冲突高发）
- **根因（文件:行）**：`src/App.tsx` 实测 **5223 行**（248 行+import，覆盖导航骨架、AI 分流编排、撤销批处理、提醒运行时、每日结算、自定义 spec 注册、全部对象视图切换与大量内联 handler）；违反 `docs/object-ui-contract.md` §6「共享层与 `src/App.tsx` 导航骨架不允许被对象 worker 随意改写」的边界意图，任一对象改动都触碰同一 5000 行文件。
- **修法**：按职责抽出 5 个 hook/组件到 `src/app/`：`AppShell`（仅导航骨架，严格遵守 §4.4 布局铁律）、`useCaptureOrchestrator`（routeCapture / AI / undoBatch）、`useReminderRuntime`、`useDailySweep`、`useCustomSpecs`；`src/App.tsx` 退化为 <600 行的纯装配层；`src/components/shared` 与导航骨架行为逐字保持。
- **验收标准**：
  - `src/App.tsx` **5223 行 → ≤600 行**，所有抽取模块无重复逻辑；
  - `pnpm check` 全绿；
  - `docs/qa/test-plan.md` 的浏览器 E2E 核心链路全 PASS；布局铁律（视口无双滚动条、composer 固定底部、详情页返回栏固定）回归检查通过。
- **不牺牲前提**：不改 `@` mention chip 与 `parseObjectReferences / writeReferenceRelations` 链路；不改 §4.4 布局铁律；纯结构重构，零行为变更，可分 5 个独立提交逐步落地。
- **预估工作量**：24–32h。

---

## F-10 · 可观测性与备份运维闭环

- **严重度**：P2 / 中
- **根因（文件:行）**：
  - `server/ai/app.ts:104-118` `requestLogger` 仅 stdout JSON 请求日志 + `x-request-id`，无落盘、无错误码统计；
  - `server/repo/store.ts:100-110` 损坏隔离与 `store.ts:177-181` 落盘失败只 `console.warn/error`；`server/repo/engine.ts:320-327` BlobStore 回退只告警；
  - `server/repo/routes.ts:80-84` `/health` 只回显集合计数与 `data_dir`，无 flush 耗时、磁盘占用、派生一致性指标；
  - `server/repo/engine.ts:864-892` `exportBundle` 已存在但无定时备份脚本、无恢复演练。
- **修法**：
  1. 结构化日志落盘 `SHIGUANG_DATA_DIR/logs/server.ndjson`（request_id、method、path、status、duration_ms、error_code、flush_ms、drift_repaired、blob_fallback），保留最近 7 天轮转。
  2. `/api/repo/health` 增 `last_flush_ms`、`last_flush_at`、`pending_dirty`、`data_dir_bytes`、`derived_consistent`（F-06）、`blob_store`（已有）。
  3. 新增 `pnpm backup` 脚本（零依赖，调用 `/api/repo/export` 写 `backup-<ISO>.json`，保留最近 N 份）与恢复演练单测（export → reset → import → 对象/索引/附件逐项比对）。
- **验收标准**：
  - 注入落盘失败、损坏文件、BlobStore 回退后，日志中可按 request_id 检索全部事件；
  - `/api/repo/health` 返回全部新增字段且数值准确；
  - 备份→reset→导入还原后对象/搜索结果/附件 **100% 一致**。
- **不牺牲前提**：仅增加旁路日志与只读指标，不改变写路径语义；日志/备份文件位于 `SHIGUANG_DATA_DIR` 之外不写仓库。
- **预估工作量**：8–12h。

---

## F-11 · 同步传输层空白（ADR-008 Phase 2/3）

- **严重度**：P3 / 战略（多端与离线商业化前置）
- **根因（文件:行）**：
  - 内核已就绪：`packages/core/src/sync-merge.ts:47-222`（`applySyncOp` / `compareHLC`）、`packages/core/src/types.ts:193`（`SyncOp`）、`packages/core/src/capture-merge.ts:58-139`；
  - 传输空白：`server/repo/routes.ts:330-338` `POST /ops` 仅 append，无 `GET /changes?since_hlc=`、无 SSE/WebSocket 广播、无服务端冲突仲裁；
  - `docs/adr/008-server-side-persistence.md:228-229` 明确 Phase 2（多用户/认证）、Phase 3（离线与同步）尚未实现，当前多端一致性 =「刷新即最新」。
- **修法**：
  1. 服务端 `GET /api/repo/changes?since_hlc=` + `POST /api/repo/ops/batch`，以 `op_id` 幂等去重、`compareHLC` 单调排序、通过 `applySyncOp` 在服务端消费。
  2. 客户端 IndexedDB 离线写队列 + 上线重放；Express 原生 SSE `GET /api/repo/events` 推送新 op 的 `hlc` / `op_id`，触发其他标签页刷新（零新依赖）。
  3. 与 F-05 的 409 `version_conflict` 共用冲突解决策略，阶段 2 叠加用户命名空间。
- **验收标准**：
  - 标签 A 离线编辑、标签 B 同时编辑，A 上线后两个字段修改**全部保留**，无覆盖丢失，`version_hlc` 单调；
  - SSE 变更推送端到端延迟 **<1s**；同一 `op_id` 重复重放结果幂等；
  - `packages/core/src/sync-merge.ts` 单测与 `server/repo/engine.test.ts` 全绿。
- **不牺牲前提**：全部复用 `@shiguang/core` 纯函数，不发明第二套合并语义；阶段 1 的单服务共享模型继续可用。
- **预估工作量**：40–64h。

---

## F-12 · 静态加密与敏感字段保护

- **严重度**：P3 / 商业化前必做
- **根因（文件:行）**：`server/repo/store.ts:210-236` 明文 JSON 落盘；`docs/product-readiness-audit.md:74` 指出 `privacy.local_only` 只是元数据标记；`objects` / `raw_entries` / `ai_debug_logs` / `blobs` 含个人敏感文本与原件。
- **修法**：基于 Node 内置 `node:crypto` AES-256-GCM，密钥由 `SHIGUANG_DATA_KEY`（或系统 keyring）注入，按集合文件加密（12B IV + 16B authTag + 密文），加载时校验 tag；禁止把密钥写入 `SHIGUANG_DATA_DIR` 或日志；对 `ai_debug_logs` 可选脱敏。
- **验收标准**：直接读取 `objects.json` 无法还原 title/content；错误密钥启动失败且不覆盖已有文件；单次 flush 加解密开销 <10ms；`store.test.ts` 加解密往返全绿。
- **不牺牲前提**：零新依赖；`PersistentStore` 集合 API 不变，业务层与路由零改动；与 F-02 的 WAL 同样按密文行落盘。
- **预估工作量**：16–24h。

---

## 施工顺序建议

1. **P0 三件套（F-01 → F-02 → F-03）**：分别消除写入超线性、落盘全量重写、附件内存/上限失真；三者相互放大（倒排越大 flush 越慢，base64 越大 flush 越慢），必须按此顺序先治本。
2. **P1 闭环（F-04 → F-05 → F-06 → F-07）**：批量端点降低 HTTP 放大，乐观并发保护多标签页，漂移自愈兜底崩溃窗口，认证与限速封住网络暴露。
3. **P2 工程化（F-08 → F-09 → F-10）**：门禁进 CI、拆 App.tsx、补齐可观测与备份。
4. **P3 商业化（F-11 → F-12）**：同步传输层与静态加密，对应 roadmap 阶段 2/3。
