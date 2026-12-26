# ADR-019 视觉双通道：主 chat 纯文本 + 可选 `/v1/responses` 视觉引擎

- 状态：已采纳（阶段 1）
- 日期：2026-12-26
- 相关：ADR-004（AI 编排）、ADR-008（服务端持久化 / 密钥不出后端）、ADR-016（本地文档解析）

## 1. 背景：主 chat 引擎读不了图（实测）

现网 chat 引擎是 OpenAI 兼容网关 `https://llm-api.fuxinsoft.cn/v1`（LiteLLM 聚合），
模型组 `glm-5.x` / `glm-5.x-fx` / `glm-5.x-fx-backup`。实测结论：

| 端点 | 模型 | 图片输入 | 结果 |
| --- | --- | --- | --- |
| `POST /v1/chat/completions` | `glm-5.x-fx` | `image_url` | **400** `messages.content.type only support the value in ['text']`（并回退备份组，同错） |
| `POST /v1/chat/completions` | `glm-5.x` | `image_url` | 200（网关内部把请求落到一个支持视觉的上游，响应 `model` 字段会显示成别的模型） |
| `POST /v1/responses` | `glm-5.x-fx` | `input_image` | **400**，同一条 text-only 报错 |
| `POST /v1/responses` | `glm-5.x` | `input_image` | 200，`output[].type === "message"` → `content[].type === "output_text"` |

也就是说：

1. **生产 chat 默认档 `glm-5.x-fx` 是纯文本**，任何图片 content 都会被上游拒收；
2. 同一网关的 `glm-5.x` 在 **`/v1/responses`** 上确实能读图（网关内部 fallback 到
   一个多模态上游，对我们透明）；
3. 之前把图片直接塞进 `/api/ai/triage` 的唯一后果是**整个请求 400**，用户看到的是
   「AI 分流失败」，而原件其实已经存好了。

于是必须同时做两件事：**① 优雅降级（不再 400）**；**② 接上一条已验证可用的视觉通道**。

## 2. 决策

### 2.1 双通道：文本走 chat/completions，图片走可选视觉引擎

- **主通道**（`AI_CHAT_*` → `/v1/chat/completions`）继续只处理文本，行为完全不变。
- **视觉通道**（`AI_VISION_*` 全部留空 = 不启用）只在**本次请求带图片附件**时启用：

| env | 说明 | 示例 |
| --- | --- | --- |
| `AI_VISION_PROVIDER` | 目前只有 `openai_compatible`；留空 = 关闭 | `openai_compatible` |
| `AI_VISION_BASE_URL` | 视觉端点 | `https://llm-api.fuxinsoft.cn/v1` |
| `AI_VISION_API_KEY` | 留空则回退 `AI_CHAT_API_KEY` | `sk-...` |
| `AI_VISION_MODEL` | 视觉模型（**不要用 `-fx` 档，它只收 text**） | `glm-5.x` |
| `AI_VISION_API_STYLE` | `chat`（默认）或 `responses` | `responses` |
| `AI_VISION_TIMEOUT_MS` | 留空沿用 `AI_CHAT_TIMEOUT_MS`（默认 120s） | `120000` |

- `AI_VISION_API_STYLE=responses` 使用新增的适配器
  `server/ai/chat/openai-responses.ts`：请求体把 messages 映射成
  `input: [{role, content: [{type:"input_text"|"input_image"}]}]`，响应从
  `output[].type === "message"` 的 `content[].type === "output_text"` 取文本
  （`reasoning` 块被忽略，避免把思考链当答案）；`response_format: json_object`
  映射成 `text: { format: { type: 'json_object' } }`。
- 视觉通道**只由服务端 env 决定**，不读客户端 `settings`：视觉端点是部署细节，
  它的 key 永不出后端。

### 2.2 方案 C：优雅降级（绝不对客户端 400/500）

`runAITriage` 的图片处理有且只有三条路径，**全部返回 200**：

1. **视觉通道已配置且成功** → 图片随视觉通道发送；响应 `vision: {used:true, degraded:false}`。
2. **视觉通道已配置但失败**（上游 4xx/5xx/超时）→ 记 `unreadable`，**回退主 chat 做纯文本 triage**；
   `vision: {used:false, degraded:true, reason}`。
3. **视觉未配置**：
   - 主 chat 引擎 `supports_vision === true`（`AI_CHAT_VISION` 默认 `true`，Gemini 恒为 `true`）
     → 先按原样送一次；上游若用「只收 text」的 400 拒绝 → **降级重试一次纯文本**，
     记 `unreadable`；
   - 主 chat 引擎 `supports_vision === false` → 直接记 `unreadable` 走纯文本，不发图。

降级产生的文案统一为 **`图片不可读（当前模型不支持图片输入）`**（常量
`UNREADABLE_IMAGE_NOTE`），并在 prompt 里明确「无法读取的附件：…（不要杜撰其中内容）」。

**只有图片、没有文字**时：triage 仍返回 200；模型若既没给 `items` 也没给 `answer`，
服务端补一条说明性 `answer`（「图片不可读…附件原件已保存，可在『历史』里稍后重新解析」），
绝不返回空 body 或 400。原件保存不受影响（原件路径与 ADR-008 一致，本 ADR 不改存储）。

`runAIAgent`（`/api/ai/agent`）是纯文本规划器：收到图片附件时把
「图片不可读…」写进 `corrections` 并照常规划文本部分，**不 500/502**。

### 2.3 能力可见（不泄露 key）

- `GET /api/ai/providers` 新增顶层 `vision: { enabled, active_provider, api_style, providers[] }`，
  `providers[]` 沿用既有 `{ id, label, model, base_url, configured, has_api_key, key_source }`，
  `has_api_key` 只暴露布尔值。
- `GET /api/health` 的 `engines` 增加 `vision: { enabled, active_provider }`。
- 客户端 `fetchVisionAvailable()`（`src/services/aiClient.ts`）据此判断是否在附件 tile 上
  预先标出「图片不可读」（仅预标，提交后以服务端 `unreadable` / `vision` 为准）。

### 2.4 响应字段新增（`/api/ai/triage`）

```jsonc
{
  "items": [],
  "answer": { "text": "..." },
  "unreadable": ["图片不可读（当前模型不支持图片输入）：截图.png（image/png）"], // 有才出现
  "vision": { "used": false, "degraded": true, "reason": "主 chat 引擎上游拒绝图片输入",
              "provider_label": "...", "model_name": "..." }            // 有图片才出现
}
```

客户端把 `unreadable` 写进本次 `ProcessingRun.output_corrections` 与 AI 调试日志，
`vision.degraded` 时额外记一条 step，保证「这次为什么没读到图」可审计。

## 3. 为什么不是「本地 magpie 网关」

最初的候选方案是把图片发到本机 Magpie 网关（`http://127.0.0.1:3425/v1`，模型
`foxit/glm-5.x`，实测可读图）。它确实工作，但：

- 需要用户额外维护一个本地常驻服务，部署面变大；
- 官方网关的 `/v1/responses` 已经能读图，能力重复；
- 两套视觉端点会让「到底是谁在读我的图」变得不可预测。

因此**统一走官方网关的 `/v1/responses`**（`AI_VISION_*` 可按部署指向任何 OpenAI
兼容的 responses/chat 端点，包括本机端点——`http://127.0.0.1:3425/v1` 仍然可用，
只是不再是默认推荐）。

## 4. 隐私与出站边界

- 图片**只在服务端**从请求体的 `data_url` 解码后转发给视觉端点；浏览器不直连任何模型。
- 视觉端点的 key 只存在服务端 env；`/api/ai/providers` 只回布尔 `has_api_key`。
- 视觉通道**不引入任何联网抓取能力**：ADR-013 的 `fetch_page` 白名单与「本地数据不外发」
  红线不变——上传图片仍然禁止联网，只把图交给视觉模型。
- 若部署把 `AI_VISION_BASE_URL` 指向 `127.0.0.1`（本机视觉服务），则图片不出机器，
  符合本地优先；指向公网网关时，出站的只有用户自己的那张图与当次文本。

## 5. 验证

- 单测/集成（`server/ai/vision.test.ts`，全部用本地假上游复现真实 HTTP 行为，不 mock 模型输出）：
  1. `isVisionRejection` 认得真实网关文案、不吞无关 4xx/5xx；
  2. `AI_VISION_*` 留空 → `vision.enabled=false`、`resolveVisionProvider()===null`；
  3. 配置后 `/api/ai/providers` + `/api/health` 报可用且不含 key；
  4. 视觉未配置（`AI_CHAT_VISION=false`）+ 图片 → 200 + `unreadable`，主 chat 只收文本；
  5. 主 chat 自称支持视觉但上游 400 → 纯文本重试，200 + `unreadable`；
  6. 只有图片无文字 → 200，永不 400；
  7. 视觉已配置 → 图片走 `/v1/responses`（断言 `input_image` 与 `text.format`），主 chat 零请求；
  8. 视觉上游 503 → 回退主 chat，`vision.reason` 说明原因；
  9. 纯文本请求 → 视觉引擎零请求；
  10. `/api/ai/agent` 收到图片 → `corrections` 里有「图片不可读」，200 不 500。
- 真实端到端（2026-12-26，官方网关 `https://llm-api.fuxinsoft.cn/v1`）：
  - `AI_VISION_MODEL=glm-5.x` + `AI_VISION_API_STYLE=responses`：带图 triage →
    **200**，`vision.used=true`，读图后创建的 `media` 对象 caption 与实际画面一致；
  - `AI_CHAT_MODEL=glm-5.x-fx`（纯文本）+ 视觉关闭：带图 triage → **200**，
    `unreadable=[图片不可读…]`、`vision.degraded=true`、`reason=主 chat 引擎上游拒绝图片输入`，
    模型如实回答「这张截图像读不出来…不会凭空编造」；
  - 只有图片无文字 → 200 + 说明性 answer，无 400。

## 6. 回滚

- 只回滚视觉通道：清空 `AI_VISION_*` 即可（`vision.enabled=false`），系统回到
  「方案 C 优雅降级」，不 400。
- 只回滚优雅降级（不推荐）：把 `AI_CHAT_VISION=false` 且不配视觉通道会使图片直接进
  `unreadable`（仍然是 200）。真正的旧行为（图片 400）已不可达，这是有意的。
