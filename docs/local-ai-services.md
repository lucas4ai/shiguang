# 本地 AI 服务（Embedding / ASR）

拾光把向量化与语音转文字交给本机（Windows）上跑的两个 OpenAI 兼容服务。两者都通过
SSH 隧道 `dev-one-4090-tunnel` 从远端 4090 机器转发到本机回环地址，隧道断线会自动重连，
不需要在本项目里做任何额外代理。

## 1. Embedding

| 项 | 值 |
| --- | --- |
| Base URL | `http://localhost:7860/v1` |
| 模型 | `wemm-embedding-omni-0.9b` |
| 接口 | `POST /v1/embeddings`，体 `{"input": ["文本1","文本2"], "dimension": 1024}` |
| 维度 | 64 / 128 / 256 / 512 / 1024（MRL），默认 1024 |
| 输出 | 已 L2 归一化，点积即余弦相似度 |
| 调试页 | `http://localhost:7860/`（Gradio） |

单条文本也可以直接传 `"input": "一段文本"`。

## 2. 语音转文字（ASR）

| 项 | 值 |
| --- | --- |
| Base URL | `http://localhost:8000/v1` |
| 模型 | `qwen3-asr-1.7b`（Qwen3-ASR-1.7B，52 语种，中英最强） |
| 接口 | `POST /v1/audio/transcriptions`，multipart：`file=<音频>` + `model=qwen3-asr-1.7b` |
| 可选参数 | `language`、`response_format`、`temperature`（vLLM 支持范围以实测为准） |
| 备用接口 | `POST /v1/chat/completions`，content 内用 `{"type":"audio_url", "audio_url":{"url":"..."}}` |
| 时长上限 | `max_model_len=32768`，约半小时以内；客户端应做时长校验 |

## 3. 前提与冷启动

- 隧道 `dev-one-4090-tunnel` 必须处于运行状态，且同时转发 `7860` 与 `8000`；否则两个服务均不可达。
- 服务懒加载模型：冷启动后第一次请求会慢（数十秒到分钟级），热请求 Embedding 约 0.2s、ASR 约 0.1–0.2s。
- 两者都无需 API Key（回环地址免鉴权）。若将来指向远端需鉴权的网关，用 `AI_EMBEDDING_API_KEY` / `AI_ASR_API_KEY`。
- 健康探测：`GET http://localhost:7860/health`（含 `model_loaded` / `device`）、`GET http://localhost:8000/health`、`GET /v1/models`。

## 4. 本项目里的接入方式

全部走环境变量，不在代码里硬编码地址（见 `.env.example`）：

- Embedding：`AI_EMBEDDING_BASE_URL` / `AI_EMBEDDING_MODEL` / `AI_EMBEDDING_DIMENSION` / `AI_EMBEDDING_DIMENSION_PARAM`（WeMM 用 `dimension`）。
- ASR：`AI_ASR_BASE_URL` / `AI_ASR_MODEL` / `AI_ASR_LABEL` / `AI_ASR_LANGUAGE` / `AI_ASR_TIMEOUT_MS`。

服务端路由：

- `POST /api/ai/embed` —— 浏览器传文本，服务端适配层调 `/v1/embeddings`。
- `POST /api/ai/transcribe` —— multipart 上传音频，服务端转发到 `/v1/audio/transcriptions`，返回 `{ text, duration_ms, provider, model, latency_ms }`。
- `GET /api/ai/providers` —— 返回 chat / embedding / asr 三类引擎描述（不含密钥）。
- `GET /api/health` —— 汇总三者的默认与生效引擎。

设置页「Embedding 引擎适配」与「语音转文字（ASR）」两节各有一个测试按钮，可直接验证链路；
语音测试用一段 0.5s 静音 WAV 作探针，返回文本为空属于正常现象。
