# ADR-003：检索架构与性能目标

- 状态：Accepted（第一阶段目标基线；本轮只定契约，不改检索实现）
- 代码依据：`packages/core/src/spec-registry.ts`、`packages/core/src/capture-router.ts`、`src/adapters/indexeddb-repo.ts`、`src/features/SearchView.tsx`、`src/App.tsx`
- 关联：`docs/adr/001-architecture.md`、`docs/adr/004-ai-orchestration.md`、`docs/api-contract.md`

## 1. 当前实现

- 投影：`buildSearchDoc(obj, { history })` 按 spec 的 `search_index` 把 `title_field`、`body_fields`、`facet_fields`、`media_refs_field` 与信封 `tags` 拼成 `SearchDoc`；`history_text` 只保存被替换掉的用户原始输入文本，不含 AI 派生结构化字段。
- 索引：`IndexedDBRepository` 的 `search_docs` store（keyPath `object_id`）只存整篇文档；`putObject` 在写入对象后 `getStoredDoc` + `collectHistoryEntries` + `upsertDoc`；`rebuildAll` 清空并全量重建。
- 查询：`repository.query(term, { specUrn, includeHistory })` 执行 `getAll()` → `searchDocMatches`（`haystack.includes` 子串匹配，多词 `every`）→ `updated_at` 降序；`SearchView` 再按 `specFilter`（含 `unknown`）、`includeHistory` 过滤，并用 `splitHighlightSegments` / `pickRecommendedDocs` 渲染。
- 路由侧：`routeCapture` 用 `tokenizeForRoute`（拉丁词 + CJK bigram）与 `containment`/`jaccard` 对全量对象打分，阈值 `append >= 0.36`、`confirm >= 0.2`。

## 2. 已知瓶颈

| 瓶颈 | 代码位置 | 影响 |
| --- | --- | --- |
| `getAll` 全表扫描 | `indexeddb-repo.ts:query` / `listObjects` / `listOps` / `listSnapshots` | 每次查询反序列化全部文档，随 N 线性增长 |
| `includes` 子串匹配 | `spec-registry.ts:searchDocMatches` | 无词项切分，英文词边界与中文短语精度差，且对每个词重复扫描拼接字符串 |
| 无权重与排序 | `SearchDoc` 无字段级打分 | 标题/tag 命中与正文长尾命中同序，仅按 `updated_at` 排 |
| 无中文分词 | `buildSearchDoc` / `searchDocMatches` | 中文只能靠用户完整子串输入，无法 bigram 召回 |
| 输入 O(K·N) history 扫描 | `putObject` → `collectHistoryEntries` → `listProcessingRuns()` + `listRawEntries()` | K 次对象写入重复全表扫描 runs/raws，复杂度 O(K·N) |
| `refreshState` 全量刷新 | `src/App.tsx:refreshState` 9 个 repo 查询 + 9 次 setState | 每次字段 patch 触发多次全量刷新，千级对象会明显卡顿 |
| 路由 O(K·N) | `routeCapture` 遍历全部对象并逐条 tokenize | 每次新捕获重复计算全部候选文本 token |

## 3. 目标架构（第一阶段）

保持零新依赖，在 `packages/core` 提供纯函数、在 `src/adapters` 落地索引存储：

1. **中文 bigram 倒排索引**：复用并抽出 `tokenizeForRoute` 的拉丁词 + CJK bigram 规则，在 `search_docs` 旁新增 `inverted_index` store（`token → { object_id, field, weight }` 或每文档 token 集合 + 倒排表），写入时增量更新、删除时反查移除。
2. **字段加权**：`title` > `tags` / `facets` > `body` > `history_text`；默认检索不命中 `history_text`，`includeHistory` 时以最低权重参与，保证「最新内容优先」语义不变。
3. **输入防抖**：`SearchView` 查询输入 180–250ms 防抖 + 取消过期请求；`specFilter` 切换即时生效。
4. **history 增量维护**：按 `object_id` 维护 `raw_entry_ids` 与 `processing_runs.outputs` 的增量映射（或按 `raw_id` 建索引），把 `collectHistoryEntries` 从全表扫描降为按对象查；`rebuildAll` 保留为离线修复通道。
5. **refreshState 拆分**：按 store 粒度失效/订阅（objects / search_docs / ops / blobs / runs），字段 patch 只刷新受影响切片，避免 9 连全量查询。
6. **语义召回接口预留**：`POST /api/ai/embed`（`src/services/aiClient.ts:embedTexts`）已就绪，服务端默认 `AI_EMBEDDING_BASE_URL=http://localhost:7860/v1`、模型 `wemm-embedding-omni-0.9b`（WeMM，见 `.env.example` 与 `docs/local-ai-services.md`）。预留 `SemanticRetriever` 接口：`embedQuery(text) → number[]` + `rankByCosine(embedding, candidateIds)`； lexical 命中为空时作为可选召回通道，遵守 `privacy.allow_vector`。

## 4. 性能目标与验收方式

| 指标 | 目标 | 验收方式 |
| --- | --- | --- |
| 1000 对象检索 | p95 < 100ms | 注入 1000 条合成 `ShiguangObject`（6 类 spec 均匀分布 + 中英混合正文），浏览器 `performance.mark` 覆盖输入防抖后到结果渲染 |
| 5000 对象检索 | p95 < 300ms | 同上扩至 5000 条，分别测纯词、中文 bigram、多词、无命中与 `includeHistory` |
| 输入提交延迟 | < 1s（不含 AI 网络时间） | 从 `ScopeComposer` 提交到 `RawEntry` 落库 + `ProcessingRun(running)` 就绪；AI HTTP 耗时单列统计 |
| 更新放大 | `putObject` 不触发全表 runs/raws 扫描 | 单测/性能脚本计数 `getAll` 调用次数，随对象数不再线性增长 |

达成后在 CI 加入基准回归脚本并记录基线；实现落地前以当前 `pnpm test`（174 通过）与 `pnpm check` 作为不退化门槛。

## 5. 验收记录（第一阶段实施）

- 日期：2026-02（第一阶段核心落地，分支 `lucas4ai/笔记对象优化`，未提交 git）
- 结果：`pnpm check` 全绿（typecheck + 212 单测 + build；基线 174 → 212，新增 38 条）；`curl localhost:3001` 200；真实浏览器冒烟通过（见下）。

### 5.1 落地内容（对应 §3）

1. **统一分词器**：`packages/core/src/search-index.ts` 导出 `tokenizeSearch(text)`（NFKC 折叠全角 + 小写 + 去重 + 拉丁词长度下限 2 + CJK bigram；孤立的单一 CJK 字保留为单字 token），拉丁词/CJK run 正则与 `tokenizeForRoute` 共享（`SEARCH_LATIN_WORD_RE` / `SEARCH_CJK_RUN_RE`），路由分词行为不变。
2. **倒排索引**：DB v1 → v2，新增 `inverted_index`（`token → postings[{object_id, field, weight}]`）、`doc_tokens`（每文档 token 表，O(tokens) 反查清理）、`run_contributions`（object_id → 曾贡献的 raw_ids）三个 store；`upsertDoc`/`removeDoc` 单事务增量 diff（先删旧 token 再写新 token，无变化的 (doc, token, fields) 跳过行写入）；`rebuildAll` 重建文档 + 倒排 + doc_tokens，保留为离线修复通道。
3. **自愈**：老库升级后首次打开按 `meta` 一次性标志自愈——倒排索引按 `search_docs` 重建一次、贡献映射按 `processing_runs` 重建一次（单测覆盖 v1 库 + 损坏索引两种场景）。
4. **字段加权**：`title 3 > tags/facets 2 > spec 1（spec_urn 元数据，保持按类型名检索的旧召回）> body 1 > history 0.5`；同文档多字段/多 token 命中累加，score 降序 + `updated_at` 降序；默认查询中 `history` postings 对 AND 交集不可见，`includeHistory` 时以最低权重参与。`repository.query` 返回 `SearchResult`（= SearchDoc + `score` + `matched_fields`），空 query 保持全量按 `updated_at` 降序；`searchDocMatches` 保留不变。
5. **输入防抖**：`SearchView` 查询 200ms 防抖（180–250ms 窗口中值）+ `createLatestOnly` 过期查询守卫（旧结果晚到一律丢弃）；`specFilter`/`includeHistory` 切换即时（过滤在客户端对当前结果集进行）；keep-alive 面板失活不查询、激活时自动重查。
6. **history 增量维护**：`putProcessingRun` 按 `diffRunOutputs` 增量维护 `run_contributions`；`collectHistoryEntries` 只点查本对象贡献行 + 对应 raw（纯函数 `planHistoryEntries` 收口）；单测以 getAll 计数 spy 断言 K 次写入 runs/raws 全表扫描为 0（随 K 增长不线性）。
7. **refreshState 拆分**：新增 `refreshObjectSlices(objectId, ops)`——单对象 patch（字段编辑、tags、todo 状态、子任务、锁、AI 合并模拟、软删/恢复/彻底删除、新建对象、灵感孵化）只刷新 objects/deletedObjects/searchDocs/ops 切片；全量 `refreshState` 保留给初始化、导入、重建索引、AI triage、写 relation 的路径；仅保存原件/快照的路径只刷新 raws/snapshots 单切片。未引入状态库。
8. **语义召回预留**：`packages/core/src/semantic-retriever.ts` 定义 `SemanticRetriever`（`embedQuery` / `rankByCosine`）+ 纯参考实现 `cosineSimilarity` / `rankByCosineSimilarity` / `vectorSearchAllowed`（强制 `privacy.allow_vector` 且禁止 `local_only`）；未接入任何查询路径（§3.6）。

### 5.2 基准实测（`pnpm bench` = `tsx scripts/bench-search.mjs`，node/tsx，rounds=30，取多次运行稳定值）

内存 Map 精确复刻 `IndexedDBRepository` 的倒排行结构与查询算法（AND 交集 + 加权 + 回表 + 排序）；合成语料刻意高重复，使常见 token 命中 65%+ 文档（比真实语料更苛刻的worst case）。不含 IndexedDB structured-clone/序列化开销，浏览器实测为同数量级、略高。

**N=1000**（索引构建 ~24ms，唯一 token 1197，postings 63732）：

| 场景 | 新路径 p95 | 旧路径（全表扫描+includes）p95 |
| --- | --- | --- |
| 纯英文词（652 命中） | 0.41–0.54ms | 1.19–1.26ms |
| 中文 bigram（706 命中） | 0.53–0.63ms | 0.79–0.91ms |
| 多词 AND（463 命中） | 0.53–0.55ms | 0.99–1.00ms |
| 无命中 | 0.002–0.003ms | 0.74–0.76ms |
| includeHistory（45 命中） | 0.03–0.04ms | 0.85–0.98ms |

目标 1000 对象 p95 < 100ms：最差场景 p95 ≈ **0.63ms** ✅（余量 ~160×）

**N=5000**（索引构建 ~81–84ms，唯一 token 5197，postings 318293）：

| 场景 | 新路径 p95 | 旧路径 p95 |
| --- | --- | --- |
| 纯英文词（3349 命中） | 1.68–1.83ms | 4.76–4.83ms |
| 中文 bigram（3484 命中） | 2.82–2.95ms | 4.86–4.94ms |
| 多词 AND（2319 命中） | 2.37–2.70ms | 5.43–6.50ms |
| 无命中 | 0.005–0.008ms | 3.91–4.41ms |
| includeHistory（240 命中） | 0.15ms | 4.26–4.55ms |

目标 5000 对象 p95 < 300ms：最差场景 p95 ≈ **2.9–3.2ms** ✅（余量 ~90×）

**更新放大**：单测计数 `getAll`——K=50 次对象写入期间 `processing_runs`/`raw_entries` 的 `getAll` 调用为 0（自愈期一次性构建除外）；带 token 的查询不再 `getAll(search_docs)`（空 query 的全量路径除外）。

### 5.3 真实浏览器冒烟

`http://localhost:3001`（vite middleware 实时源码）：应用正常启动，种子数据加载成功——v1 → v2 升级 + 自愈在真实 IndexedDB 上通过；检索页输入 `检索`（bigram）返回 3 条带类型 tab 计数的结果；`FTS5 方案` 多词 AND 正确收窄至 2 条；清空输入恢复推荐落地页。

### 5.4 遗留与后续

- `routeCapture` 仍为全量对象遍历打分（§2 表最后一行，属第一阶段范围外）。
- 语义召回通道仅接口与纯函数就绪，未接线（按 §3.6 留待 lexical 空召回时启用）。
- CI 基准回归脚本未接入（`pnpm bench` 可手动复跑，本节即基线）。
- 倒排单文档更新需读写该文档全部 token 行（已做 diff-skip：无变化 token 行跳过写）；若超长笔记编辑成为瓶颈，可切换 per-doc posting list 布局再评估。
- 基准为内存模拟，未覆盖 IndexedDB 序列化常数；如需浏览器内 `performance.mark` 精确口径，待接入 CI 后补浏览器侧采样。

### 5.5 追加决策落地与最终验收（检索字段/粒度 + 前后端完整实现）

- 单测：`pnpm check` 全绿，**236 单测通过**（基线 174 → 212 → 236，新增 62 条：同源配置、字段权重、短语加分、hyphen/纯数字分词、彻底抹除、向量缓存、RRF 语义合并 mock、后端逐路由错误契约）；build 通过；`curl localhost:3001` 200；未提交 git。
- **字段覆盖与权重**：`packages/core/src/search-config.ts` 声明 per-object 权重配置，以 `packages/spec/schemas/*.json` 的 `search_index` 为事实来源（`search-config.test.ts` 强制所有覆写字段 ⊆ schema 声明 ∪ envelope `tags`）。Schema 只增不减地补入 `media.body_fields += [location, extracted_meta]`、`task.body_fields += [logs]`；`buildSearchDoc` 同时产出 `fields: Record<path, text>`（对象字段如 `extracted_meta` 展平为文本），倒排 postings 的 `field` 从 6 个桶扩展为「桶 + payload 字段路径」，权重点查配置：title 3、tags 2.5、note aliases 2.5、todo subtasks[].text 1.2、task logs 0.8、clip content 0.8 / site_name 2 等；`history` 默认不参与、`includeHistory` 时 0.5。旧文档（无 `fields`）走桶级回退。
- **分词粒度**：CJK 2-gram 滑窗；≥3 连续汉字的整词短语作为附加精确匹配通道（命中加 `SEARCH_PHRASE_BONUS=3`，消除 bigram 伪命中）；拉丁/数字词 ≥2 字符并保留 `_` `-`（与 `tokenizeForRoute` 共享正则），纯数字串整体保留；查询侧/索引侧同一 tokenizer；空查询仍按 `updated_at` 降序。
- **排序与展示**：累加分 + `updated_at` tie-break；结果携带 `matched_fields`，SearchView 显示「命中：标题 / 标签 / …」徽标；结果区默认渲染前 50 条 +「加载更多」（每次 +50，切换查询即重置），1 万条不一次性渲染。
- **后端**（`server/ai/app.ts` 由 `server.ts` 引导）：所有 `/api/*` 错误统一 `{ error, code, details?, provider? }`（`invalid_request` / `payload_too_large` / `upstream_timeout` / `upstream_error` / `not_found` / `internal_error`）；每请求输出结构化日志 `method path status duration_ms request_id` 并回传 `x-request-id`；JSON 上限 10MB（413）、音频 multipart 25MB；chat/embedding 上游超时默认 120s（`AI_*_TIMEOUT_MS` 可配），超时统一 504 `upstream_timeout`；确认 `/api/ai/embed` 已按契约支持 `{ texts: string[] } → { vectors: number[][] }`（≤64 段、每段 ≤8000 字符）。未增加服务端检索端点。
- **前端混合检索**：`src/services/semanticRetriever.ts` 实现 `SemanticRetriever`（`embedQuery` → `/api/ai/embed`；文档向量懒建缓存于 IndexedDB `embeddings` store，DB v3，仅 `privacy.allow_vector && !local_only` 对象，失败静默跳过）；`src/utils/semanticRecall.ts` 提供可 mock 的语义召回 + `rrfMerge`（k=60）融合；**默认关闭**，设置页「语义召回（实验）」开关写 localStorage，并展示最近词法查询 p95/lastMs。作用域输入框的对象级合并经核对已复用 `mergeObjectScopedPayload` / `buildCaptureUpdateOps` / `routeCapture`（共享分词规则），保持一致，无需另起实现。
- **最终基准（`pnpm bench`，内存复刻 IDB 行结构与查询算法，rounds=30，多次运行稳定值）**：

| 场景 | N=1000 新 p95 | N=1000 旧 p95 | N=5000 新 p95 | N=5000 旧 p95 |
| --- | --- | --- | --- | --- |
| 纯英文词 | 0.61ms | 1.04ms | 2.55ms | 4.60ms |
| 中文 bigram | 0.57ms | 0.92ms | 2.66ms | 4.80ms |
| 多词 AND | 0.65ms | 1.31ms | 2.83ms | 5.32ms |
| 无命中 | 0.005ms | 0.81ms | 0.011ms | 3.95ms |
| includeHistory | 0.03ms | 0.96ms | 0.18ms | 4.73ms |
| 中文整词短语（新增） | 0.68ms | 1.31ms | 2.15ms | 4.84ms |

目标 1000 对象 p95 < 100ms（最差 0.68ms ✅），5000 对象 p95 < 300ms（最差 2.83ms ✅）；索引构建 26ms @1000（70649 postings）/ 97ms @5000（352922 postings）。

- **浏览器实测**（`http://localhost:3001`）：v1→v2→v3 升级 + 自愈正常；SearchView 的 bigram、整词短语、多词 AND、命中字段徽标、清空恢复均正确；设置页语义开关默认关闭且 p95 实时显示；对象详情页 ScopeComposer 本地「追加备注」走切片刷新成功；附件选择器与发送链路正常（原始输入+附件落库，AI 上游不可用按统一错误契约提示）。

## 6. 语义（混合）检索落地（2026-12-29，owner 需求 8）

### 6.1 现状核查结论（改动前）

- **检索此前是纯词法**：`ServerRepository.query()` / `IndexedDBRepository.query()` 只走 CJK bigram 倒排 `inverted_index`（AND 交集 + 字段权重 + 整词短语加分），代码见 `packages/core/src/search-index.ts:queryInvertedIndex`、`server/repo/engine.ts:query`。
- **语义通道此前只预留未接线**：`SemanticRetriever` / `ApiSemanticRetriever`（`src/services/semanticRetriever.ts`）只在设置页打开「语义召回（实验）」后才在浏览器端懒建向量（候选上限 `SEMANTIC_CANDIDATE_CAP=120`，写入 IndexedDB / 服务端 `embeddings` 集合，默认关闭）；没有索引增量维护、没有启动回填、没有降级提示；embedding 端点是本地 WeMM（`AI_EMBEDDING_*`，`localhost:7860`），不是 SiliconFlow。

### 6.2 选型与理由

| 决策 | 选择 | 理由 |
| --- | --- | --- |
| 语义路径 | **服务端混合检索**：`POST /api/ai/search` = 关键词倒排召回 + 向量召回，`rrfMerge(k=60)` 融合 | 服务端独占 key 与数据目录，所有端共享同一索引；浏览器语义路径保留给 IndexedDB 逃生阀 |
| Embedding 模型 | SiliconFlow `BAAI/bge-m3`（OpenAI 兼容 `/embeddings`，1024 维） | 中文/英文/长文本均衡，SiliconFlow 免费/低价额度内即可用，与 OCR 共用 `SILICONFLOW_API_KEY`（实测可用，见 §6.5） |
| 文档嵌入文本 | `buildEmbeddingText(doc)` = 标题 + 摘要 + 标签 + 正文，截断 1200 字符（`EMBEDDING_TEXT_MAX_CHARS`） | 覆盖 owner 要求的四类字段；截断防止长笔记打爆上游输入 |
| 向量存储 | **复用现有 `embeddings` 集合**（`SHIGUANG_DATA_DIR/embeddings.json`，一行 `ObjectEmbedding` + `content_hash`）；查询时内存暴力 cosine | 零新依赖/零新存储引擎；bge-m3 1024 维、5k 对象 ≈ 5M 次乘加（毫秒级），JSON 存储 ≈ 60MB，规模上限估在 ~1 万对象内；超过后应换 sqlite-vec / pgvector（接口不变：`listEmbeddings` + 内存排序） |
| 增量维护 | `ServerRepository` 文档写入/删除钩子 `setSearchDocListener` → `SemanticSearchService.notify`；flush 队列对比 `content_hash` 只重算变化文档 | 新建/修改自动重嵌入，软删/彻底抹除清理向量；未变化文档完全跳过（单测断言上游请求数不增） |
| 回填 / 重建 | `attachSemanticIndex(repo)` 启动后台扫描（`server.ts` 显式调用）；`POST /api/ai/semantic/reindex` 手动全量 | 老数据升级后自动补齐向量；`/search-docs/rebuild` 触发 `reset` 事件重扫 |
| 隐私闸 | 仅 `vectorSearchAllowed(obj.privacy)`（`allow_vector && !local_only`）的对象入库与召回 | 与 ADR-003 §3.6 一致；`local_only` 对象永不流出 |
| 降级 | 向量服务任一失败（401/429/模型/超时/网络）→ HTTP 200 + `mode: "lexical"`, `degraded: true`, `semantic.status: "unavailable"` + `reason`/`hint`，30s 冷却 | 检索永不因向量服务挂掉而失败；检索页显示「语义召回暂不可用…已自动退回关键词检索」 |
| 无 key / 空索引 | `semantic.status: "disabled"` / `"empty_index"`（`degraded: false`） | 与「服务故障」区分，避免误报 |

### 6.3 契约与实现位置

- `packages/core/src/semantic-retriever.ts`：`buildEmbeddingText`、`rankByCosineSimilarity({ minSimilarity, limit })`、`rrfMerge` 保留 `match_source`（`lexical`/`semantic`/`hybrid`）与 `semantic_similarity`；`search-index.ts:SearchResultMeta` 增加两个可选字段；`types.ts:ObjectEmbedding.content_hash?`。
- `server/ai/config.ts`：`SemanticSearchConfig`（`SILICONFLOW_EMBEDDING_MODEL` / `AI_SEMANTIC_*`，见 `.env.example`）。
- `server/ai/embeddings.ts`：SiliconFlow `/embeddings` 客户端（批 ≤ `AI_SEMANTIC_BATCH_SIZE`，类型化失败 + 可操作 hint）。
- `server/ai/semantic-index.ts`：`SemanticSearchService`（增量队列 / 回填 / 状态 / 混合检索）与 `attachSemanticIndex`。
- `server/ai/app.ts`：`POST /api/ai/search`、`GET /api/ai/semantic/status`、`POST /api/ai/semantic/reindex`（不在 AI 限流集合内，检索输入即查）。
- `server/repo/engine.ts`：`setSearchDocListener` 钩子 + `deleteEmbedding`；`server/repo/routes.ts`：`DELETE /api/repo/embeddings/:object_id`；三处仓储实现同步（IndexedDB / Http / Server）。
- `src/services/hybridSearch.ts` → `src/features/SearchView.tsx`（服务端混合为默认路径，失败/非 HTTP 仓储自动回退 `repository.query`；显示降级与「关键词 + 语义混合检索」提示、语义命中徽标）；`src/features/settings/SemanticIndexPanel.tsx`（覆盖率 / 重建按钮）。

### 6.4 测试

`server/ai/semantic-search.test.ts`（本地假 `/embeddings` 上游，真实 HTTP 协议 + 故障注入）：增量新建/修改/软删、`local_only` 不入库、双通道 RRF、纯语义召回、内容哈希去重、401/500 降级、无 key / 空索引状态、空查询不调上游、状态与手动重建端点。`packages/core/src/semantic-retriever.test.ts`、`src/services/hybridSearch.test.ts`、`http-repo.test.ts` / `indexeddb-repo.test.ts`（`deleteEmbedding` 对齐）。

### 6.5 真实端点验证（2026-12-29）

- `BAAI/bge-m3`：`POST https://api.siliconflow.cn/v1/embeddings` `{ model, input: string[] }` → 200，1024 维，两段中文 ~0.23s。
- 真实混合检索：`server.ts` 数据目录注入三条中文笔记后自动回填向量（3/3），查询「出差报销怎么处理」命中语义相关文档并标 `match_source`/`semantic_similarity`；停止上游（改错 key）时返回 `degraded: true` + 关键词结果。

## 7. 语义检索 provider 可切换（2026-12-29 追补，owner 反馈）

### 7.1 结论

Owner 要求「检索不要绑定 bge-m3，要能直接用已有的 embedding 服务（`AI_EMBEDDING_*`，WeMM / 微信侧）」。
已把语义索引的向量化层抽成 **EmbeddingProvider 适配层**（`server/ai/embedding-providers.ts`）：

| provider | 适配器 | 配置来源 | 默认模型 | 维度 |
| --- | --- | --- | --- | --- |
| `local` | `embedWithProviderConfig`（OpenAI 兼容 `/embeddings`） | 复用既有 `AI_EMBEDDING_BASE_URL / API_KEY / MODEL / DIMENSION / DIMENSION_PARAM / TIMEOUT_MS` | `wemm-embedding-omni-0.9b` | 1024 |
| `siliconflow` | 同上 | `SILICONFLOW_BASE_URL` + `SILICONFLOW_API_KEY` + `SILICONFLOW_EMBEDDING_MODEL` | `BAAI/bge-m3` | 1024 |

- 选择项 `AI_SEMANTIC_EMBEDDING_PROVIDER=auto|local|siliconflow`（默认 `auto`）。
  `auto` = **已配置的 local 优先，未配置再退 SiliconFlow**；`local` / `siliconflow` 把指定方放第一位。
  设置页可运行时切换（`POST /api/ai/semantic/provider`，写入 repo meta `semantic_provider_v1`，优先于 env）。
- **降级链**：主 provider 失败（或该向量空间还没有向量）→ 另一个已配置 provider → 关键词
  （全部失败时 `degraded: true` + `semantic.status: "unavailable"`；`fallback_used: true` 标明用了回退空间）。
  索引侧（flush）同样按链顺序尝试：主 provider 不可用时该批文档写入回退空间，查询时回退 provider 可用。
- **维度通用 + 空间隔离**：`ObjectEmbedding` 增 `provider` 元数据（已有 `model` / `dimension` / `content_hash`）。
  存储/余弦完全按实际向量长度通用处理；查询向量只与该 provider + model + 同维度的行排序，
  **不同 provider/model 的向量绝不混用比较**（`rowMatchesProvider`）。
- **切换即失效并重建**：provider/model 变更（env 改动或 UI 切换）后，旧空间的行不再匹配主空间
  → `syncProviderChoice` / `backfill(false)` 自动把全部对象排队重嵌入（`content_hash` 不变也重嵌入，
  因为空间变了）；也可手动 `POST /api/ai/semantic/reindex`。`content_hash` 只在同一空间内用于跳过未变文档。
- **健康检查纳入生效 provider**：`GET /api/ai/services/health` 增 `semantic { choice, provider, fallback, chain }`，
  逐项 `semantic_role: "active" | "fallback"` + `min_similarity`；`embedding_default`（本地 `AI_EMBEDDING_*`）
  与 `siliconflow_embedding` 都走 `GET {base}/models` 探测（模型名比对），`local` 端点不可达时给出
  「隧道 / 本机服务」提示。

### 7.2 阈值按各自分布校准（2026-12-29 实测，本地既有 `AI_EMBEDDING_*` + SiliconFlow bge-m3）

语料：6 条中文笔记（差旅报销 / 周末徒步 / 季度复盘 / 咖啡消费 / 租房合同 / 周会纪要），
8 条查询（7 条有预期目标 + 1 条无关「今天天气怎么样」），`buildEmbeddingText` 同一文本，纯 cosine：

| 指标 | local · WeMM `wemm-embedding-omni-0.9b` (1024d) | siliconflow · `BAAI/bge-m3` (1024d) |
| --- | --- | --- |
| 相关命中分数（min–max） | 0.423 – 0.673 | 0.479 – 0.734 |
| 噪声分数（max / p90） | 0.545 / 0.470 | 0.527 / 0.456 |
| Top-1 命中（7 条有目标查询） | 6/7（「工作总结怎么写」把报销置顶 0.454 > 目标 0.423） | 7/7 |
| 无关查询（今天天气怎么样）最高分 | 0.545（徒步笔记） | 0.527（徒步笔记） |
| 校准阈值 `*_MIN_SIMILARITY` | **0.50**（保留 6/7 相关命中；噪声 0.545 仍会透出 1 条） | **0.45**（保留 7/7 相关命中；噪声 p90 0.456 之上只透出极少数） |

- 结论：WeMM 分数分布更「压缩」（噪声地板更高、相关上限更低），**不能与 bge-m3 共用一套阈值**；
  故默认阈值按 provider 分开：`AI_SEMANTIC_LOCAL_MIN_SIMILARITY=0.50`、`AI_SEMANTIC_SILICONFLOW_MIN_SIMILARITY=0.45`
  （`AI_SEMANTIC_MIN_SIMILARITY` 仍可作全局覆盖）。两者均为 1024 维但不可互比（不同向量空间）。
- 效果对比：bge-m3 中文召回更稳（7/7 且相关分更高）；WeMM 可用且本地链路更快（实测 331ms vs 231ms 单批），
  适合作为 `auto` 首选，bge-m3 作为回退。
- 既有 `AI_EMBEDDING_*` 实测可用性：`GET {base}/models` 200（`wemm-embedding-omni-0.9b`），
  `POST {base}/embeddings` `{ model, input: string[], dimension: 1024 }` 200 / 1024 维 / ~330ms。

### 7.3 测试与实现位置

- `server/ai/embedding-providers.ts`（provider 抽象 / 链解析 / `rowMatchesProvider`）、`server/ai/embeddings.ts`（通用 `/embeddings` 客户端）、`server/ai/config.ts`（`SemanticProviderConfig` × 2 + `provider` 选择 + 各自阈值）、`server/ai/semantic-index.ts`（空间隔离 / 切换失效 / 链式降级 / meta override）、`server/ai/services.ts`（生效 provider + role + `semantic` 摘要）、`server/ai/app.ts`（`POST /api/ai/semantic/provider` + health 读取 override）。
- 客户端：`src/services/hybridSearch.ts`（status 扩展 + `setSemanticProvider`）、`src/features/settings/SemanticIndexPanel.tsx`（生效 provider / 模型 / 维度 / 阈值 / 覆盖率 / 降级链 + provider 选择与「应用并重建」提示）、`src/features/settings/ExternalServicesPanel.tsx`（语义生效 provider 行 + 行内 role/阈值）。
- 测试：`server/ai/semantic-search.test.ts`（siliconflow / auto-local 2 维 vs 3 维通用存储、切换 provider 失效重建、跨空间不混用、local→siliconflow→keyword 降级链、disabled/empty_index）、`server/ai/services.test.ts`（枚举 + semantic_role + override 使缓存失效）、`src/services/hybridSearch.test.ts`、`src/services/serviceHealthClient.test.ts`。
