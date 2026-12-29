# ADR-021 · 多模型聊天候选池（轮询 / 失败切换 / 冷却）

日期：2026-12-29 · 状态：已采纳 · 关联：ADR-005（服务端 AI 代理）、ADR-019（独立视觉通道）

## 1. 背景与决策

线上原有单端点聊天配置（`AI_CHAT_BASE_URL` + `AI_CHAT_API_KEY` + `AI_CHAT_MODEL`，当前是智谱官方 `open.bigmodel.cn` · `glm-4.5`；本地 `.env` 是福昕网关 `llm-api.fuxinsoft.cn` · `glm-5.x-fx`）。owner 要求线上改用 ModelScope 推理网关的 3 个模型轮询，同时保留原模型兼容：

- `https://api-inference.modelscope.cn/v1` + `deepseek-ai/DeepSeek-V4.1-Flash-1214:auto`
- `https://api-inference.modelscope.cn/v1` + `deepseek-ai/DeepSeek-V4.1-Flash-1017:auto`
- `https://api-inference.modelscope.cn/v1` + `ZhipuAI/GLM-5.3-Flash:auto`

> **ModelScope 路由实测**：上述裸模型 ID（不带 `:auto`）调用 `/v1/chat/completions` 返回 `401 Authentication failed`；带 `:auto` 后缀才路由到推理提供方（实测 200，响应 `model` 会规范化回裸 ID）。因此配置使用 `:auto` 形式，展示名与日志仍为 owner 指定的模型名。

决策：在服务端引入**统一的聊天候选池**，所有走 chat 的调用（triage / agent / preferences）共用同一份轮转状态；纯逻辑抽到 `server/ai/chatPool.ts`，适配器在 `server/ai/chat/rotating.ts`，由 `server/ai/registry.ts` 装配。**零新依赖，浏览器端零改动，API 契约向后兼容**（`/api/ai/providers` 仅增补只读 `chat.pool` 与 `chat.candidate_cooldown_ms` 字段）。

## 2. 配置格式（env 驱动，密钥绝不入 git）

### 2.1 `AI_CHAT_CANDIDATES`（推荐）

分号分隔 `base_url|model|api_key[|label]`，顺序即轮询顺序：

```dotenv
AI_CHAT_CANDIDATES="https://api-inference.modelscope.cn/v1|deepseek-ai/DeepSeek-V4.1-Flash-1214:auto|ms-REPLACE_ME|ModelScope DS-1214;https://api-inference.modelscope.cn/v1|deepseek-ai/DeepSeek-V4.1-Flash-1017:auto|ms-REPLACE_ME|ModelScope DS-1017;https://api-inference.modelscope.cn/v1|ZhipuAI/GLM-5.3-Flash:auto|ms-REPLACE_ME|ModelScope GLM-5.3"
AI_CHAT_COOLDOWN_MS=60000
```

也支持等价 JSON 数组（`label` / `supports_vision` / `timeout_ms` / `api_key` 可选；省略 `api_key` 且 `base_url` 等于 `AI_CHAT_BASE_URL` 时继承 `AI_CHAT_API_KEY`）：

```dotenv
AI_CHAT_CANDIDATES='[{"base_url":"https://api-inference.modelscope.cn/v1","model":"deepseek-ai/DeepSeek-V4.1-Flash-1214:auto","api_key":"ms-REPLACE_ME"}]'
```

### 2.2 `AI_CHAT_MODELS`（简写）

多个模型共用现有 `AI_CHAT_BASE_URL` / `AI_CHAT_API_KEY`，以 `;` 或 `,` 分隔：

```dotenv
AI_CHAT_MODELS="glm-4.5;glm-4.6"
```

### 2.3 兼容性与兜底顺序

- 未配置 `AI_CHAT_CANDIDATES` / `AI_CHAT_MODELS` → **完全沿用原有单引擎链路**（`AI_CHAT_PROVIDER=openai_compatible|gemini` + 原 fallback），本地福昕配置零改动。
- 候选池构建顺序：① `AI_CHAT_CANDIDATES` / `AI_CHAT_MODELS` 中的候选（按 env 顺序）；② 原有 `AI_CHAT_BASE_URL` + `AI_CHAT_MODEL`（若已配置且未重复）**自动作为兜底候选**；③ 原有 `GEMINI_API_KEY` / `GEMINI_CHAT_MODEL`（若已配置）作为最后兜底。
- 客户端自定义网关（`settings.mode === 'custom_openai'`）不受候选池影响，仍按原逻辑单点直连。
- `AI_CHAT_LABEL` 仍可覆盖展示名；`AI_CHAT_VISION` 仅作用于原主端点候选，显式候选默认 `supports_vision=false`。
- 密钥只写到部署机 `.env`（`/opt/shiguang/.env`、本地 `.env`，均被 `.gitignore` 排除）；`GET /api/ai/providers` 的 `chat.pool` 仅暴露 `has_api_key` / `key_source` 布尔与来源，服务端日志与聚合错误均通过 `scrubChatSecrets` 脱敏。

## 3. 轮询与冷却策略（`server/ai/chatPool.ts` 纯函数）

状态：`{ cursor: number; cooldowns: Record<candidateKey, expiryMs> }`，进程内共享（跨 HTTP 请求持久化冷却），`candidateKey = base_url::model`。

1. **轮转**：从 `cursor` 起环形扫描，选第一个「已配置且不在冷却」的候选，选中后 `cursor = (index + 1) % N`。
2. **失败切换**：候选抛出任何异常 → 记录该候选失败原因并尝试下一个；仅当**所有候选都失败**才向客户端返回错误，错误信息保留每个候选的 `{label}（{model}）：{reason}`（密钥已脱敏）。
3. **冷却**：429 / 5xx / 超时 / 网络错误 / 401/403 触发 `AI_CHAT_COOLDOWN_MS`（默认 60s）短期冷却；400 请求错误仅切换、不冷却。冷却到期后自动重新参与轮转；任一候选成功立即清除其冷却。
4. **全冷却兜底**：若全部已配置候选均在冷却，取最早到期者尝试一次，避免短暂限流导致整体不可用。
5. **结果归属**：triage / agent / preferences 的结果报告使用实际胜出候选的 `provider_label` / `model_name`；服务端逐次打印 `[ai/chat-pool] #N ✓/✗ label · model <latency>ms` 日志（不含密钥），便于核对轮询顺序。

## 4. 视觉通道（ADR-019 不变）

ModelScope 这三个候选均为文本模型，显式候选默认 `supports_vision=false`；混合池（含视觉候选时）`supports_vision = 所有候选都支持视觉`，因此图片继续走 `AI_VISION_*` 独立视觉通道（线上智谱 `glm-4.5v` / `responses`，本地福昕 `glm-5.x`）；未配置视觉引擎时仍然按 ADR-019 记入 `unreadable` 并做文本 triage，与候选池完全兼容。

## 5. 验证与回滚

- 纯逻辑单测：`server/ai/chatPool.test.ts`（配置解析、轮询顺序、429 冷却与恢复、400 不冷却、全冷却兜底、全失败聚合与脱敏、注册表兼容性与无密钥泄漏）。
- 端到端：`pnpm check` 全绿；线上实测 `/api/ai/triage` 或等价文本调用日志可观察候选切换与旧智谱模型兜底。
- **回滚**：删除 VPS `/opt/shiguang/.env` 中的 `AI_CHAT_CANDIDATES`（或置空）并重启容器即回到原单引擎；容器镜像回滚用 `/opt/shiguang/.prev-image` 记录的上一版镜像重跑 `scripts/deploy-vps.sh --image <旧镜像>`。

## 6. 线上实机记录（2026-12-29）

- 部署提交 `81647f3`（含候选池 + `--env-file` 引号兼容修复）；CI 与 deploy-image 均 success；VPS 镜像 `shiguang:ai-pool-81647f3` 部署成功，回滚基线 `shiguang:ai-pool-68c0220`（再前为 `shiguang:r11-0087243`）。
- VPS `/opt/shiguang/.env` 配置（备份 `/opt/shiguang/.env.bak.20261229-pool`）：
  - `AI_CHAT_CANDIDATES`：ModelScope 3 个 `:auto` 模型（DS-1214 / DS-1017 / GLM-5.3-Flash）+ owner 提供的 ModelScope Token（仅落 VPS `.env`，不进 git、不出现在响应与日志）；
  - `AI_CHAT_COOLDOWN_MS=60000`、`AI_CHAT_TIMEOUT_MS=45000`；
  - 保留原线上 `AI_CHAT_BASE_URL=https://open.bigmodel.cn/api/coding/paas/v4` + `AI_CHAT_API_KEY` + `AI_CHAT_MODEL=glm-4.5`（自动追加为第 4 候选）与 `AI_VISION_*`（`glm-4.5v` / `responses`）。
- `GET /api/ai/providers` 实测：`chat.pool` 完整列出 3 个候选（`configured=true`、`supports_vision=false`、`key_source=server_env`），`chat.candidate_cooldown_ms=60000`，`vision.enabled=true`（`glm-4.5v`）；响应无密钥泄漏。
- 真实 `/api/ai/triage` 两次调用验证轮询与失败切换：
  1. 第一次：`#1 ModelScope DS-1214` 429（Throttling.ServiceOverloaded）→ 自动冷却并切到 `#2 ModelScope DS-1017` 成功（2358ms），响应 `provider="ModelScope DS-1017"`、`model_name="deepseek-ai/DeepSeek-V4.1-Flash-1017:auto"`；
  2. 第二次：轮转到 `#3 ModelScope GLM-5.3` 成功（14610ms），产出结构化 `event` 条目，响应 `provider="ModelScope GLM-5.3"`、`model_name="ZhipuAI/GLM-5.3-Flash:auto"`。
- 旧智谱 `glm-4.5` 直连测试当前返回配额 429（`code=1310`，限额 2027-01-01 重置），属上游配额状态而非兼容问题；其候选兜底配置由 `chatPool.test.ts` 的 `resolveChatProvider` 用例与 `/api/ai/providers` 描述符锁定，配额恢复后自动作为第 4 候选生效。
- 回滚：删除 `/opt/shiguang/.env` 的 `AI_CHAT_CANDIDATES` 并重启容器即回到原单引擎；或 `scripts/deploy-vps.sh --image shiguang:r11-0087243 --env-file /opt/shiguang/.env` 回滚整版。
