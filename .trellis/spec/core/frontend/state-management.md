# 状态管理

> 代码依据：`src/App.tsx`、`src/adapters/repository.ts`、`src/utils/undoBatch.ts`、`src/utils/assistantPreferences.ts`、`docs/adr/004-ai-orchestration.md`、`docs/adr/008-server-side-persistence.md`。

---

## 1. 三层状态

| 层 | 载体 | 内容 |
| --- | --- | --- |
| 持久化业务数据 | `ShiguangRepository`（默认 `HttpRepository` → `/api/repo/*`；`VITE_USE_HTTP_REPO=0` 回退 IndexedDB） | objects / raw_entries / blobs / relations / ops / snapshots / search_docs / inverted_index / doc_tokens / run_contributions / embeddings / activity_log / custom_specs / meta |
| 页面/全局 UI 状态 | `src/App.tsx` 的 `useState` / context | 当前路由与视图、主题（`shiguang_theme`）、scope 作用域、回答卡 `scopeAnswer`、toast、撤销批次、对象列表与派生索引缓存 |
| 视图偏好 | `localStorage`（`shiguang_*` 键，见 `hook-guidelines.md`） | 视图切换、筛选、列配置（`shiguang_columns_<name>`：`{order, hidden}` + R12 可选 `widths` 百分比）、排序、侧栏宽度/折叠、搜索历史等 |

**没有全局状态库**（无 Redux/Zustand/Jotai），只用 React 19 内置能力；不要引入新依赖（表格库 `@tanstack/react-table` 为 ADR-022 唯一例外，仅 `ObjectTable` 使用）。

## 2. 写入路径（唯一权威）

- 用户核心字段直接编辑 → `applyHumanFieldPatch` / `applyHumanFieldPatchBatch`（`actor_kind: 'human'`，写入 `field_locks[path]`，后续 AI 写入命中锁返回 `blocked_by_human_lock`）。
- 字段级合并 → `SyncOp + tickHLC + applySyncOp + appendOp + putObject`（`packages/core/src/sync-merge.ts`；`set` 替换，`add`/`append` 去重并集）。
- AI 分流结果 → 先落 `RawEntry`（原件先行），再 `ProcessingRun`（幂等键 `buildIdempotencyKey`），按作用域过滤/校验后写对象，并写 `derived_from` 血缘关系；纯问答（`items` 空 + `answer` 非空）零写入。
- 乐观并发（F-05）：`HttpRepository` 自动带 `expected_version_hlc`，409 时用 `details.current` 合并重试一次，仍冲突才抛上层。
- 写操作同 tick 聚合为 `POST /api/repo/batch`（按 500 条切片）；客户端不直接改索引，检索派生状态由服务端 `@shiguang/core` 纯函数维护。

## 3. 主题与视图偏好

- 主题状态 `'light' | 'dark'`，初值读 `shiguang_theme`（缺失回退系统 `prefers-color-scheme`），切换写回并在 `<html>` 上增删 `.dark` 类（Tailwind `@custom-variant dark (&:where(.dark, .dark *))`）。
- 桌面主题切换固定在侧栏底部工具区（App 顶部条已移除）；移动端保留唯一顶栏。

## 4. 作用域（Scope）

- 三种 scope：`{ kind: 'home' }`（首页 CaptureComposer）、`{ kind: 'type', specUrn }`、`{ kind: 'object', specUrn, objectId }`。
- 后端无状态：`scopeHint` 只拼进发往 `/api/ai/triage` 的 `text`，`RawEntry.content_text` 保持用户原话（ADR-004）。
- object 作用域额外注入【当前对象完整信息】块（`buildObjectContextBlock`），输出 `answer` 在 `scopeAnswer` 里展示；换对象时清空，避免串台。
- 服务端只做形状清洗，**存在性/白名单校验在客户端**：`filterTriageItemsByScope`、`validateObjectPayload`、citation 白名单、`object_id` 候选校验。

## 5. 撤销与反馈

- 删除/批量操作用 `src/utils/undoBatch.ts` 包装（30s 撤销窗口，撤销走 `hardDeleteObject` 回滚语义，见 `docs/api-contract.md` §5）。
- 反馈统一 `showNotice` / Toast（`toastState.ts` 状态机），不可挤掉撤销批次。
- 错误静默原则：非关键后台任务（提醒轮询、每日结算、文档解析）失败不阻断主流程、不弹破坏性错误。

## 6. 反模式

- ❌ 绕过 repository 直接改派生索引或 localStorage 里的业务数据。
- ❌ 前端直连上游模型（密钥不出后端；AI 调用一律走 `src/services/aiClient.ts` → `/api/ai/*`）。
- ❌ 在服务端信任客户端传入的存在性（对象 id / citation 白名单校验必须在客户端）。
- ❌ 把 `scopeHint` / 注入块写回 `RawEntry`（污染原件）。
- ❌ 用 `field_locks` 标记系统派生写（合并/墓碑等用 `actor_kind: 'system'`，不新增 human 锁）。
