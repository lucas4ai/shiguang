# ADR-008：本地部署的服务端持久化 —— 网页共享同一份数据

- 状态：Accepted（阶段 1 已实现，2026-12-25）
- 代码依据：
  - `server/repo/store.ts`（`PersistentStore`，JSON 文件落盘 + 原子写 + 防抖 + 损坏隔离）
  - `server/repo/engine.ts`（`ServerRepository`，`ShiguangRepository` 的服务端实现）
  - `server/repo/routes.ts`（`/api/repo/*` HTTP 数据面）
  - `server/ai/app.ts`（`createApp({ repository? })` + 挂载 `/api/repo`）、`server.ts`（启动加载 / 优雅退出刷盘 / `SHIGUANG_DATA_DIR`）
  - `src/adapters/http-repo.ts`（`HttpRepository`，浏览器端 `ShiguangRepository`）
  - `src/adapters/repository.ts`（仓储选择 + `VITE_USE_HTTP_REPO` 逃生阀）
  - `src/adapters/indexeddb-repo.ts`（保持不变：一次性迁移来源 + 逃生阀）
- 关联：`docs/adr/001-architecture.md`、`docs/adr/003-retrieval.md`（倒排/语义召回）、`docs/adr/005-final-plan.md`（Origin 白名单 / 本地信任模型）、`docs/api-contract.md`（§5 `/api/repo/*`）、`docs/schema-core.md`
- 日期：2026-12-25

---

## 0. 背景与 owner 决策

> 「目前先这样，按照本地部署的方式，网页上访问同一个服务，那么访问的数据都是一样的，这也方便我调试，至于后续多用户以及服务器集中管理数据我们后续再说」

阶段 1 之前的现状：

- 全部业务数据在浏览器 IndexedDB `shiguang_local_hub`（`src/adapters/indexeddb-repo.ts`，~1000 行）：`objects / raw_entries / blobs / object_relations / sync_ops / object_snapshots / search_docs / inverted_index / doc_tokens / run_contributions / embeddings / activity_log / custom_specs / meta`。
- `server.ts` / `server/ai/app.ts` 只做 AI 代理（`/api/ai/*` + `/api/health`），**没有任何数据 API**。
- 后果：换浏览器 / 无痕窗口 / 另一台设备 = 空库；清缓存即丢数据；调试时需要反复导出导入。

owner 决策把阶段 1 明确为：**本机起一个服务 → 任何浏览器 / 标签页 / 同网段设备访问同一服务的地址 → 读写同一份数据**；多用户、认证、离线同步、冲突合并留后续（§7）。

---

## 1. 方案对比

| 维度 | A. 保持纯 IndexedDB（现状） | B. 浏览器 IndexedDB 同步到服务端（双向同步） | **C. 服务端落盘 + 前端改走 HTTP 仓储（采纳）** | D. 服务端 SQLite（`node:sqlite`） |
| --- | --- | --- | --- | --- |
| 多端同数据 | ✗ 每浏览器一份 | 需实现双向同步/冲突合并 | ✓ 一份数据，一个真相 | ✓ |
| 实现复杂度 | 0 | 高（离线队列、冲突、快照、合并规则） | 中（数据面 API + 服务端引擎 + 薄客户端） | 同 C + SQL 映射 |
| 现有单测回归风险 | 0 | 高 | 中（核心算法复用 `@shiguang/core` 纯函数，行为对齐） | 中 |
| Node 版本要求 | — | — | ≥22（纯 JSON 文件，无 flag） | `node:sqlite` 在 Node 22 需 `--experimental-sqlite`，且是 experimental API |
| 数据可调试性 | 浏览器 DevTools | 两处 | 直接看 `SHIGUANG_DATA_DIR/*.json` | 需 sqlite3 CLI |
| 依赖 | — | — | **零新依赖** | 零新依赖但实验性 API |
| 离线可用 | ✓ | ✓ | ✗（阶段 1 明确不做，服务不可达则不可用） | ✗ |

**抉择**：

1. **C（服务端落盘 + HTTP 仓储）** —— 阶段 1 唯一能同时满足「多端共享」「零新依赖」「不引入同步冲突」的方案；owner 自己也把多用户/离线列为后续。
2. **存储用 JSON 文件而不是 `node:sqlite`** —— 本机实测 Node v24.12.0 的 `node:sqlite` 可用，但项目 `engines.node >= 22`，Node 22 上 `node:sqlite` 仍需 `--experimental-sqlite` 且常驻 `ExperimentalWarning`；个人级数据量（对象数百~数千）用「每集合一个 JSON 文件 + 原子写 + 防抖」足够。`PersistentStore` 是集合抽象（`get/put/delete/getAll/clear`），未来换 SQLite 只替换这一个类，不动 `ServerRepository` 与路由。
3. **派生检索索引放服务端**（`search_docs / inverted_index / doc_tokens / run_contributions`）—— 而不是每个标签页本地重建：
   - 这些索引本来就是既有 `IndexedDBRepository` 里维护的**派生状态**；把它挪到服务端后 `query()` 在同一份服务数据上执行，所有客户端天然一致，不用在每个标签页重复跑 rebuild；
   - 采用与 IndexedDB 路径**完全相同的 `@shiguang/core` 纯函数**（`buildSearchDoc / buildDocTokenFields / tokenPostingsForDoc / queryInvertedIndex / applyPhraseBonus / compareSearchResults / planHistoryEntries / diffRunOutputs`），语义（bigram AND、字段权重、CJK 短语加分、history 仅 `includeHistory` 可见）逐项对齐；
   - `server/repo/engine.test.ts` 把 `src/adapters/indexeddb-repo.test.ts` 的关键断言（排序、分值 3/1、history 分值 4、短语加分差 3、run 幂等、rebuild 修复等）原样压在 `ServerRepository` 上做行为对齐；
   - 代价：服务端打包进 `@shiguang/core`（`server.js` 133KB → ~229KB），以及 `query` 是一次本地 HTTP 往返（本机 < 1ms）。

---

## 2. 架构与数据流

```
┌─────────────────────────┐   ┌─────────────────────────┐   ┌─────────────────────────┐
│ 浏览器 A（普通/标签页 1）│   │ 无痕窗口 / 另一浏览器 B  │   │ 同网段设备 C（可选）      │
│  React App.tsx          │   │  React App.tsx          │   │  React App.tsx          │
│   └ repository          │   │   └ repository          │   │   └ repository          │
│     HttpRepository      │   │     HttpRepository      │   │     HttpRepository      │
└───────────┬─────────────┘   └───────────┬─────────────┘   └───────────┬─────────────┘
            │  fetch /api/repo/* (JSON)   │                             │
            └─────────────────────────────┼─────────────────────────────┘
                                          ▼
                     server.ts  (Express, 同端口 3000, 默认 127.0.0.1)
                     ├─ /api/health, /api/ai/*        （既有 AI 代理，未改）
                     └─ /api/repo/*  ← server/repo/routes.ts
                                          │
                            ServerRepository (server/repo/engine.ts)
                            ├─ 业务集合：objects / raw_entries / blobs / relations /
                            │            sync_ops / snapshots / activity_log / custom_specs /
                            │            meta / embeddings
                            └─ 派生集合：search_docs / inverted_index / doc_tokens /
                                         run_contributions（与 IndexedDB 版同一套 core 纯函数）
                                          │
                            PersistentStore (server/repo/store.ts)
                            内存 Map（读写权威）+ 脏集合防抖落盘
                                          │  atomic write: tmp + rename
                                          ▼
                     SHIGUANG_DATA_DIR（默认 ~/.shiguang/data）
                     objects.json · raw_entries.json · search_docs.json · inverted_index.json · …
```

写入链路（以「新建 / 更新对象」为例）：

```
App.tsx: repository.putObject(obj)
  → POST /api/repo/objects
    → ServerRepository.putObject
        store.put('objects', object_id, obj)
        deleted_at/purged_at ? removeDocWithIndex : collectHistoryEntries → buildSearchDoc → writeDocWithIndex
          （writeDocWithIndex 增量 diff inverted_index / doc_tokens / search_docs）
    → PersistentStore.markDirty('objects' | 'search_docs' | 'inverted_index' | 'doc_tokens')
    → 80ms 防抖后：Object.fromEntries(map) → JSON.stringify → 写 *.json.tmp → rename 替换
```

检索链路：

```
App.tsx: repository.query(term, { includeHistory })
  → GET /api/repo/query?term=…&spec_urn=…&include_history=1
    → tokenizeSearch → 查 inverted_index → queryInvertedIndex → 取 search_docs → applyPhraseBonus → compareSearchResults
  → SearchResult[]（字段与 IndexedDB 版完全一致：score / matched_fields / history_text）
```

启动与迁移链路（首次连接空服务端）：

```
App.tsx boot → repository.ensureSeeded()
  → GET /api/repo/meta/seeded_v1
  ├─ 已 seeded → 可选 seeded_notes_v2 演示笔记补齐 → 结束
  └─ 未 seeded：
       GET /api/repo/objects?include_deleted=1
       ├─ 服务端已有数据 → 直接置 seeded 标记
       └─ 服务端为空：
            本地 IndexedDB 有对象？
              ├─ 有 → exportBundle → POST /api/repo/import（幂等；本地 IndexedDB 保留不删）
              └─ 无 → 写入演示数据集（与 IndexedDB 版 ensureSeeded 相同的 createSeedDataset）
            置 meta: seeded_v1 / seeded_notes_v2（迁移过则另记 migrated_from_indexeddb_at / _objects）
```

---

## 3. 服务端落盘（`PersistentStore`）

| 项 | 设计 |
| --- | --- |
| 目录 | `SHIGUANG_DATA_DIR`（默认 `~/.shiguang/data`），启动时 `mkdir -p`；`/api/repo/health` 回显 `data_dir` |
| 文件布局 | 每集合一个 `*.json`：`{ version: 1, collection, saved_at, rows: { <key>: <value> } }`；键：`objects→object_id`、`meta→key`、`raw_entries→raw_id`、`processing_runs→run_id`、`object_relations→src::dst::kind`、`sync_ops→op_id`、`object_snapshots→snapshot_id`、`search_docs/doc_tokens/run_contributions→object_id`、`inverted_index→token`、`embeddings→object_id`、`activity_log→log_id`、`custom_specs→spec_urn`、`blobs→blob_id` |
| 写盘 | 内存 Map 是读写权威（请求自读自写立即可见）；脏集合 **80ms 防抖** 合并落盘，每次写 `*.json.<pid>.tmp` 后 `rename` 原子替换（崩溃不会截断旧快照） |
| 退出 | `server.ts` 监听 `SIGINT`/`SIGTERM` → `repository.close()`（flush 后退出）；`process.on('exit')` 兜底 `flushSync()` |
| 损坏恢复 | 无法解析的集合文件重命名为 `*.json.corrupt-<ts>` 并告警，以空集合启动（不会阻塞服务） |
| 写入失败 | 落盘失败只记结构化错误日志（`[repo] 数据落盘失败：…`），内存状态不丢，下一次写入重试 |
| 兼容加载 | 同时接受裸 `{ key: value }` 形态（无 `rows` 包装） |

> 边界说明：`putBlob` 的 `data_url`（base64 图片）随 `blobs.json` 一起落盘；个人规模（几十 MB 级）可接受，这是阶段 1 的已知限制。演示种子里的图片是 `/src/assets/...` 路径引用。

---

## 4. HTTP API 清单（`/api/repo/*`）

统一约定（沿用 `docs/api-contract.md` §1）：

- 错误体 `{ error, code, details? }`；`code ∈ { invalid_request(400), not_found(404), forbidden(403), payload_too_large(413), internal_error(502), upstream_* }`；每个响应带 `x-request-id` 与结构化访问日志。
- 读接口返回裸实体 / 数组；写接口返回 `{ ok: true }`（`/search-docs/rebuild` 返回 `{ count }`，`/import` 返回 `{ objects, rawEntries, ops }`）。
- 单值读取（`GET /objects/:id`、`/blobs/:id`、`/search-docs/:object_id`、`/embeddings/:object_id`）不存在时 **404 `not_found`**，浏览器端映射为 `null`。

| 方法与路径 | 请求 | 响应 | 对应 `ShiguangRepository` 方法 |
| --- | --- | --- | --- |
| `GET /api/repo/health` | — | `{ ok, backend:'json', data_dir, collections: { <name>: <count> } }` | （连通性探测 / 运维） |
| `GET /api/repo/meta/:key` | — | `{ value: T \| null }` | `getMeta` |
| `PUT /api/repo/meta/:key` | `{ value }` | `{ ok: true }` | `setMeta` |
| `GET /api/repo/objects?spec_urn=&include_deleted=1` | — | `ShiguangObject[]`（`updated_at` desc） | `listObjects` |
| `GET /api/repo/objects/:id` | — | `ShiguangObject` / 404 | `getObject` |
| `POST /api/repo/objects` | `ShiguangObject` | `{ ok: true }` | `putObject` |
| `DELETE /api/repo/objects/:id` | — | `{ ok: true }` | `hardDeleteObject`（撤销回滚专用，非用户软删） |
| `GET /api/repo/raw-entries` / `POST /api/repo/raw-entries` / `DELETE /api/repo/raw-entries/:id` | `RawEntry` | 列表 / `{ ok: true }` | `listRawEntries` / `putRawEntry` / `deleteRawEntry` |
| `GET /api/repo/processing-runs?raw_id=` / `POST` / `DELETE /:id` | `ProcessingRun` | 列表 / `{ ok: true }` | `listProcessingRuns` / `putProcessingRun` / `deleteProcessingRun` |
| `GET /api/repo/relations?object_id=` | — | `ObjectRelation[]` | `listRelations` |
| `POST /api/repo/relations` | `ObjectRelation` | `{ ok: true }` | `putRelation` |
| `DELETE /api/repo/relations?src_id=&dst_id=&kind=` | — | `{ ok: true }` | `deleteRelation` |
| `GET /api/repo/blobs` / `GET /api/repo/blobs/:id` / `POST /api/repo/blobs` / `POST /api/repo/blobs/:id/purge` | `BlobRecord` | 列表 / 实体 / `{ ok: true }` | `listBlobs` / `getBlob` / `putBlob` / `purgeBlob` |
| `GET /api/repo/ops?object_id=` / `POST /api/repo/ops` | `SyncOp` | 列表 / `{ ok: true }` | `listOps` / `appendOp` |
| `GET /api/repo/snapshots?object_id=` / `POST /api/repo/snapshots` | `ObjectSnapshot` | 列表 / `{ ok: true }` | `listSnapshots` / `putSnapshot` |
| `GET /api/repo/activity-logs` / `POST /api/repo/activity-logs` | `ActivityLog` | 列表 / `{ ok: true }` | `listActivityLogs` / `putActivityLog` |
| `GET /api/repo/custom-specs` / `POST /api/repo/custom-specs` / `DELETE /api/repo/custom-specs/:urn` | `SpecDefinition` | 列表 / `{ ok: true }` | `listCustomSpecs` / `putCustomSpec` / `removeCustomSpec` |
| `GET /api/repo/embeddings` / `GET /api/repo/embeddings/:object_id` / `POST /api/repo/embeddings` | `ObjectEmbedding` | 列表 / 实体 / `{ ok: true }` | `listEmbeddings` / `getEmbedding` / `putEmbedding` |
| `GET /api/repo/search-docs/:object_id` | — | `SearchDoc` / 404 | `getDoc` |
| `POST /api/repo/search-docs` | `SearchDoc` | `{ ok: true }` | `upsertDoc` |
| `DELETE /api/repo/search-docs/:object_id` | — | `{ ok: true }` | `removeDoc` |
| `POST /api/repo/search-docs/rebuild` | `{ objects: ShiguangObject[] }` | `{ count }` | `rebuildAll` |
| `GET /api/repo/query?term=&spec_urn=&include_history=1` | — | `SearchResult[]` | `query` |
| `GET /api/repo/export?device_id=` | — | `ExportBundle` | `exportBundle` |
| `POST /api/repo/import` | `{ bundle: ExportBundle }` | `{ objects, rawEntries, ops }`（校验失败 400） | `importBundle` |
| `POST /api/repo/reset` | — | `{ ok: true }` | `resetAll`（清空所有集合；客户端随后重新播种演示数据） |

服务端 `POST /api/repo/objects` 等写接口只做**形状校验**（必填主键字段），业务校验仍在客户端（`validateObjectPayload` / `validateCustomSpecRow` / `validateImportBundle` —— `importBundle` 在服务端同样执行 `@shiguang/core` 的校验，非法包不落任何一行）。

---

## 5. 前端 `HttpRepository` 与仓储选择

- `src/adapters/http-repo.ts`：`ShiguangRepository` 的薄 HTTP 实现（每个方法一次 JSON fetch，无客户端写缓存 → 多标签不会各自持有过期本地状态）；额外暴露 `getMeta/setMeta/getEmbedding/putEmbedding/listEmbeddings/putActivityLog/listActivityLogs/ensureSeeded`，与 `IndexedDBRepository` 的公共表面一致。
- `src/adapters/repository.ts`：
  - 默认 `HttpRepository`（同源 `/api/repo`，本地部署下 `tsx server.ts` / `node server.js` 一定同源）；
  - `VITE_USE_HTTP_REPO=0`（或 `false` / `indexeddb`）→ 回退 `IndexedDBRepository`（逃生阀 / 完全离线演示）；
  - App 启动时 `ensureSeeded()` 完成「迁移 or 播种」（§2 启动链路）。
- 改动面：`src/App.tsx` 仅改 1 行 import（`./adapters/indexeddb-repo` → `./adapters/repository`）、`src/services/semanticRetriever.ts` 同样 1 行；`IndexedDBRepository` 保留原样（迁移来源 + 测试基线）。
- 语义注意点：
  - `HttpRepository.resetAll()` = `POST /api/repo/reset` + 重新播种演示数据（对齐 `IndexedDBRepository.resetAll()` 清库后再 `ensureSeeded()` 的既有行为），不会重新触发 IndexedDB 迁移；
  - 迁移只在「服务端无对象且未 seeded」时发生一次，幂等；**不删除**浏览器本地 IndexedDB（保留为备份/逃生）；
  - 信任模型：回环本机（默认 `HOST=127.0.0.1` 且无 `SHIGUANG_AUTH_TOKEN`）无 token 兼容；**非回环 HOST 强制 `SHIGUANG_AUTH_TOKEN`**（缺失或 `SHIGUANG_AUTH_ENABLED=false` 启动即 `exit 1`），`/api/repo/*`、`/api/ai/*`、`/api/doc/*`、`/api/clip/*` 走 `Authorization: Bearer` 恒定时间校验（401 `unauthorized`），仅 `GET /api/health` / `GET /api/repo/health` 匿名放行且只暴露计数；`server/ai/app.ts` 的全局 Origin 白名单（跨站浏览器请求 403 `forbidden`）保留为第二道。`POST /api/repo/reset` 需 `{ confirm: "RESET" }`；`/api/ai/*` 有内存滑动窗口限流（默认 10 次/分钟/IP，429 `rate_limited`）。详见 `docs/deployment/README.md` §4.1。

### 5.1 部署方式

```bash
# 开发（Vite middleware，同端口 3000；/api/repo 与 /api/ai 同源可用）
pnpm dev
# 生产
pnpm build && pnpm start
# 自定义数据目录 / 局域网共享（非回环必须配置 SHIGUANG_AUTH_TOKEN，缺失拒绝启动）
SHIGUANG_DATA_DIR=./data pnpm dev
HOST=0.0.0.0 APP_URL=http://192.168.1.10:3000 SHIGUANG_AUTH_TOKEN=$(openssl rand -hex 32) pnpm dev
```

多端验证：浏览器 A 新建对象 → 无痕窗口 / 另一浏览器访问同一地址 → 同一份数据；重启服务后数据仍在（`*.json` 在 `SHIGUANG_DATA_DIR`）；`pnpm check` 后 `curl /api/repo/health` 可核对集合计数。

---

## 6. 测试

| 测试文件 | 覆盖 |
| --- | --- |
| `server/repo/store.test.ts` | 集合隔离、原子写（无残留 tmp）、debounce 自动落盘、重启重载、`flushSync`、损坏文件隔离、`resolveDataDir` |
| `server/repo/engine.test.ts` | `ServerRepository` 行为对齐 IndexedDB 版：倒排检索（CJK/latin/AND/空词/字段权重/短语加分）、history via `run_contributions`、增量索引维护、软删/恢复/硬删、`rebuildAll`、run 幂等与撤销回滚、relations 自然键、blobs purge、ops/snapshots/logs/embeddings/custom_specs、export/import 校验与 legacy 归一化、`resetAll`、**重启持久化（新存储实例 + 同一目录）** |
| `server/repo/routes.test.ts` | `/api/repo/*` 真实 Express + 临时数据目录：CRUD、列表过滤、404/400 统一错误体、query（含 CJK 与 history）、全部集合端点、search-docs、export/import/reset、Origin 403、未知路由 404、**懒加载默认仓储只在首个 `/api/repo` 请求时触碰磁盘** |
| `src/adapters/http-repo.test.ts` | `HttpRepository` 对真实本地服务跑完整契约：objects/query/meta/relations/blobs/ops/snapshots/logs/specs/embeddings、history 回滚通道、export/import、**`ensureSeeded` 播种幂等**、**IndexedDB→服务端一次性迁移（保留本地）**、`resetAll` 重播种、HTTP 失败 reject |
| 既有 470 个测试 | 全部保留不改（`IndexedDBRepository` 路径与核心纯函数零改动） |

---

## 7. 明确不做（后续阶段）

| 阶段 | 范围 |
| --- | --- |
| **Phase 2：多用户 / 认证** | 每用户命名空间（`SHIGUANG_DATA_DIR/users/<id>` 或多库）、会话/登录管理（替代 F-07 单 token）、按用户隔离 origin 策略、审计（F-07 已落地单 token 最小认证 + AI 限流，见 `docs/deployment/README.md` §4.1） |
| **Phase 3：离线与同步** | 浏览器本地缓存（IndexedDB / Cache API）+ 离线写入队列；`SyncOp`/HLC 驱动的多端合并（`packages/core/src/sync-merge.ts` 已有 `applySyncOp`/`compareHLC` 基础）；服务端冲突仲裁；SSE/WebSocket 变更推送（当前多端一致性 = 「刷新即最新」，无实时推送） |
| 其它 | 服务端集中备份/快照轮转、大附件对象存储（blobs 从 JSON 拆出）、SQLite/Postgres 存储后端（只替换 `PersistentStore`）、服务端检索（把 `query` 下沉到 SQL FTS，当前是内存倒排） |

已知限制（阶段 1 明确接受）：单进程单实例（无多实例写同一目录）；`query` 走 HTTP 往返；`blobs.json` 含 base64 体积；无实时跨端刷新；`/api/repo` 与 AI 代理共享同一信任边界。
