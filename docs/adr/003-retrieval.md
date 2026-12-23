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
