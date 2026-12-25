# ADR-013：受控联网 `fetch_page` —— 唯一联网工具与出站门禁

- 状态：Accepted（已实现，2026-12-25）
- 代码依据：
  - `packages/core/src/fetch-gate.ts`（`normalizeUrlForCompare` / `isUrlInSourceText` / `checkFetchPageRequest` / `buildFetchPageRequestBody` / `decideControlledFetch` / `summarizeFetchedPage`）
  - `packages/core/src/fetch-gate.test.ts`（原文比对、出站白名单、意图判定、摘要裁剪）
  - `packages/core/src/agent-tools.ts`（`fetch_page` 工具注册、`network_read` 权限档、`TOOLS_BY_PERMISSION`、`isToolAllowedForScopes`）
  - `server/ai/fetch-page.ts`（`POST /api/ai/fetch-page` 路由）、`server/ai/app.ts`（挂载）
  - `server/ai/fetch-page.test.ts`（HTTP 契约与出站断言）
  - `src/services/clipCaptureClient.ts`（`fetchPageForAgent`，请求体严格 `{ url, expected_text }`）
  - `src/utils/agentOrchestrator.ts`（`decideAgentFetchPermission` / `resolveAgentPermissionScopes` / `fetch_page` 执行器 / `applyFetchedContentFallback`）
  - `server/clip/{url-guard,capture,extract}.ts`（复用剪藏 SSRF / 超时 / 大小 / 解码 / 正文提取）
- 关联：`docs/adr/010-clip-capture.md`（同一套抓取实现与 SSRF 红线）、`docs/adr/007-assistant-agent.md`（工具白名单 / 权限档 / 观察回路）、`docs/adr/004-ai-orchestration.md`（AI 处理链）、`docs/api-contract.md`（`/api/ai/fetch-page`）
- 日期：2026-12-25

---

## 0. 问题与目标

需要让 agent 能在用户明确给出链接时「把网页内容拿进来」整理成笔记 / 剪藏，但必须满足：

1. **唯一联网出口**：agent 只有 `fetch_page` 一个联网工具；没有 curl / http_request / web_search / 通用 `network` / `exec` 能力；
2. **URL 只能来自用户原文**：模型不能自己拼 URL、补协议、换域名、凭标题猜链接或凭记忆补网址；
3. **不携带本地数据出站**：抓取请求只能带 URL，不得带本地对象字段、文件名、prompt、候选块或用户信息；
4. **本地数据处理禁止联网**：上传本地文件 / 图片 / 语音 / 文档，或对已有对象做整理、汇总、改写、检索、问答时，不得调用 `fetch_page`；
5. **复用剪藏的安全红线**：SSRF 防护（协议 / 回环 / 私网 / 云元数据）、逐跳重定向复验、15s 超时、2MB 截断、charset 解码、正文提取。

## 1. 决策

### 1.1 唯一联网工具 `fetch_page`

注册在 `AGENT_TOOL_SPECS`：

```json
{
  "name": "fetch_page",
  "args": { "url": "用户原文里原样出现的 http(s) URL", "purpose": "可选，仅本地日志" },
  "side_effect": "network_read",
  "permission": "network_read",
  "undoable": false
}
```

`AGENT_FORBIDDEN_TOOLS` 仍包含 `network` / `exec` / `http_request` / `run_command` / `fetch_url` 等；`TOOLS_BY_PERMISSION.network` 与 `.exec` 保持空数组（不开放通用网络 / 执行）。

### 1.2 权限档位 `network_read`

`AgentToolPermission` 新增 `'network_read'`：

| 档位 | 允许工具 | 说明 |
| --- | --- | --- |
| `local_read` | `side_effect === 'none'` | 只读本地 |
| `local_write` | `none + write` | 本地读写（**不含** `fetch_page`） |
| `network_read` | `none + network_read` | 只读 + `fetch_page`（受控抓取） |
| `network` / `exec` | 空 | v1 不开放 |

对话路径权限并集（`resolveAgentPermissionScopes`）：命中受控抓取条件时授予 `['local_write', 'network_read']`，单次计划可「抓取 → 写笔记」；长任务运行时（task runtime）**不**授予 `network_read`。

授予条件（`decideControlledFetch` 单一事实来源，客户端/服务端 prompt 共用）：

1. 用户原文里有安全 http(s) URL（`extractSourceUrl` + `isUrlInSourceText`，协议校验；完整 SSRF 在服务端）；
2. 用户明确表达获取 / 查看 / 总结 / 写笔记等意图（`looksLikeFetchIntent`）；
3. 不是长任务运行时（`longTask: true` 一律拒绝），也不是「本地数据 + 无链接」场景。

客户端 `executeAgentPlan` 还做两道二次校验：未注入 `fetchPage` 执行器（未授予 `network_read`）拒绝；`url` 必须逐字出现在 `networkSourceText`（用户原文）里，否则记 correction 跳过。

### 1.3 出站门禁（两层）

**第一层：客户端 → 服务端**（`POST /api/ai/fetch-page`）

- 请求体严格白名单 `buildFetchPageRequestBody(url, expectedText)` → `{ url, expected_text }`；
- `expected_text` 是用户原文，服务端**只在内存里**用来校验 URL 是否逐字出现，绝不随抓取请求外发；
- 请求体不含任何本地对象字段 / 文件名 / prompt / 候选块 / 用户信息；`purpose` 只进本地日志；
- 客户端 helper `fetchPageForAgent` 单测断言键集合恰为 `['expected_text', 'url']`。

**第二层：服务端 → 外部网页**（`server/ai/fetch-page.ts` → `server/clip/capture.ts`）

- 校验顺序：`checkFetchPageRequest`：
  - 空 URL → 400 `invalid_request` `details.reason = empty_url`；
  - 非 http(s) / 非法 URL → 400 `malformed_url`；
  - `isUrlInSourceText(url, expected_text)` 为假 → 400 `url_not_in_source`（error 文案包含 correction 提示）；
- 通过后调用 `captureClipContent(url)`：
  - URL 再过 `server/clip/url-guard.ts`（回环 / 私网 / 链路本地 / CGNAT / 云元数据 / `metadata.google.internal` 拒绝）；
  - `fetch` 只带 `url` 与固定 UA / Accept 头（`redirect: 'manual'`，≤5 跳逐跳复验 `Location`）；
  - 15s 超时、响应体 ≤2MB 截断、charset 解码、Readability 启发式正文提取为 Markdown；
- 不落 HTML Blob（与剪藏不同：抓取只是提供给 agent 的内容，不写 `blobs.json`）。

响应：

- 成功 `200 { ok: true, url, final_url, title, site_name, content_markdown, content_chars, fetched_at }`；
- 业务失败（网络 / 404 / 非 HTML / 重定向被拒 / 跳数超限）`200 { ok: false, url, reason, message, status? }`（前端记 correction，不中断回路）；
- SSRF / 非法协议 / URL 不在原文：`400 invalid_request`（`details.reason` 机器可读）→ 客户端 `ClipCaptureError`。

### 1.4 抓取结果的使用

- 观察摘要 `summarizeFetchedPage(...)` 压到 ≤600 字（与 `AGENT_MAX_OBSERVATION_CHARS` 一致）回传给下一轮规划，先给来源 URL + 标题，再给正文节选；
- 本轮抓取到完整 Markdown 存在本地 `fetchedPages`（跨轮共享），`create_object(note/clip)` 若模型未自己写 `content`，`applyFetchedContentFallback` 回填完整正文并在末尾标注 `来源：<final_url>`；模型已写正文则不覆盖；
- 抓取步骤单步超时放宽到 `AGENT_FETCH_STEP_TIMEOUT_MS`（40s，服务端 15s + 重定向余量）。

### 1.5 Prompt 硬规则

`TRIAGE_SYSTEM_INSTRUCTION` 与 `AGENT_SYSTEM_INSTRUCTION` 写死（与只读红线同级）：

1. `fetch_page` 是唯一能取网络数据的方式；没有通用网络能力；
2. 只有用户原文里逐字出现的 URL 才能抓取，不能拼 / 补 / 替换 / 猜 / 凭记忆；
3. 上传本地文件 / 图片 / 语音 / 文档，或处理已有对象（整理 / 汇总 / 改写 / 检索 / 问答）、纯文本规划写入时，**禁止** `fetch_page` 与任何联网；
4. 抓取只为「把网页内容拿进来」，不得把对象内容拼进出站请求；失败如实说明原因，不得假装抓到了或凭标题 / 链接编造正文；
5. 使用抓取结果的输出必须标注来源 URL，只写网页真实存在的内容；一次对话最多抓 2 个 URL。

## 2. 数据流

```
用户原文含 URL + 明确获取意图（ADR-013 decideControlledFetch）
        │
        ▼
客户端 runAIAgentForRaw
  permissionScopes = ['local_write', 'network_read']
  注入 fetchPage = (url) => fetchPageForAgent(url, 用户原文)
        │
        ▼
executeAgentPlan: fetch_page step
  ① url 在用户原文？──否──▶ correction（跳过）
  ② fetchPage 注入？──否──▶ correction（未授予 network_read）
  ③ POST /api/ai/fetch-page { url, expected_text }
        │
        ▼
server/ai/fetch-page.ts
  checkFetchPageRequest（url 逐字在 expected_text）──否──▶ 400 invalid_request
        │
        ▼
server/clip/capture.ts（SSRF 守卫 / 15s / ≤2MB / 逐跳重定向复验 / Markdown）
        │
        ▼
本地 fetchedPages（完整正文）+ observation（≤600 字摘要）
        │
        ▼
下一轮 / 同轮 create_object(note/clip) → applyFetchedContentFallback 回填正文 + 来源 URL
```

## 3. 安全与边界

| 风险 | 缓解 |
| --- | --- |
| 模型编造 URL / 改写用户链接 | 客户端 `isUrlInSourceText` 二次校验 + 服务端 `checkFetchPageRequest` 400 `url_not_in_source`；规范化仅做 scheme/host 小写、末尾斜杠、百分号大小写，不做模糊匹配 |
| 本地数据被带出 | 请求体白名单仅 `{ url, expected_text }`；服务端抓取只带 URL + 固定头；prompt 硬规则禁止本地处理时联网；单测断言出站键集合 |
| SSRF / 内网探测 | 复用剪藏 `url-guard`（协议 / 回环 / 私网 / 链路本地 / CGNAT / 元数据）+ 逐跳重定向复验；拒绝原因映射 400 |
| 长任务偷偷联网 | `decideControlledFetch({ longTask: true })` 恒拒绝；task 运行时权限档只给 `local_write` / `local_read` |
| 通用网络 / 执行能力 | `TOOLS_BY_PERMISSION.network` / `.exec` 为空；`fetch_page` 不在 `local_read` / `local_write` 白名单 |
| 抓取失败模型幻觉 | 业务失败返回 200 `ok:false` → correction；prompt 要求如实说明失败原因 |
| 抓取内容过大 / 慢 | 15s 超时 + 2MB 截断（复用剪藏）；prompt 每对话最多 2 个 URL |
| 内容注入（网页 prompt injection） | 抓取内容仅作为本地数据 / 观察摘要；工具白名单与出站门禁不依赖模型自觉，破坏性动作仍走 C5 确定性命令 |

## 4. HTTP 契约

`POST /api/ai/fetch-page`（详见 `docs/api-contract.md` §2）：

- 请求：`{ url: string, expected_text: string }`（`expected_text` 必填，用于本地 URL 校验）；
- 响应：成功 / 业务失败 / 400 / 500 同上 §1.3。

## 5. 测试

- `packages/core/src/fetch-gate.test.ts`：原文比对（大小写 / 末尾斜杠 / 前缀不误命中 / 空原文）、出站白名单键集合、抓取意图与长任务拒绝、摘要裁剪；
- `packages/core/src/agent-tools.test.ts`：`fetch_page` 注册、`network_read` 档位、`network` / `exec` 仍空、forbidden 工具；
- `server/ai/fetch-page.test.ts`：URL 不在原文 400、SSRF/非法协议 400、业务失败 200 `ok:false`、成功响应、注入 capture 只收到 url；
- `src/utils/agentOrchestrator.test.ts`：权限档并集、`fetch_page` 客户端二次校验与未授权拒绝、`applyFetchedContentFallback`、出站请求体断言；
- `src/services/clipCaptureClient.test.ts`：`fetchPageForAgent` 请求体键集合 / 成功 / 业务失败 / 400 与网络错误；
- 真实端点（不可达 `t.skip`，不 mock）：见 `server/ai/fetch-page.test.ts` 真机用例。
