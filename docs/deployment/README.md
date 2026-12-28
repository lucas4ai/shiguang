# 拾光 Shiguang — 外网部署指南

目标：让 `https://shiguang.liferecords.top`（VPS `115.159.34.20`）对外可访问。
服务为单端口架构（dev/prod 同源）：`node server.js` 提供前端静态资源 +
`/api/*`（含 `/api/repo/*` 数据面与 `/api/health`）。AI 密钥只存在于服务端，
浏览器只拿到 provider 元数据。

两条发布路径，**任选其一**，最终都在 VPS 上以 Docker 容器运行：

```
路径 A（GitHub Actions 优先）：push main / tag v* → CI 构建镜像并推 GHCR
   → VPS docker pull → scripts/deploy-vps.sh --image ghcr.io/...

路径 B（VPS 兜底）：GHCR 无推送权限 / Actions 不可用时
   → VPS 拉码本地构建：scripts/deploy-vps.sh --repo <git-url>
   或下载 CI 的 shiguang-image.tar artifact → docker load → --image 方式部署
```

## 1. 镜像构建

`Dockerfile` 为多阶段构建（官方 `node:22-alpine`，零新增依赖）：

| 阶段 | 内容 |
| --- | --- |
| build | `corepack` 启用 pnpm@12.21.0 → `pnpm install --frozen-lockfile` → `pnpm typecheck`（快速失败）→ `pnpm build`，产出 `dist/`（前端）与 `server.js`（esbuild 打包的服务端，`@shiguang/core` 经相对路径打进包内，运行时不需要） |
| runtime | 仅复制 `package.json` + `pnpm-lock.yaml` 并 `pnpm install --prod --frozen-lockfile`（运行时依赖：express / dotenv / @google/genai 等），再复制 `dist/`、`server.js`；非 root `node` 用户运行，`EXPOSE 3000`，`CMD ["node","server.js"]`，内置 `HEALTHCHECK`（打 `/api/repo/health`） |

要点：

- **密钥绝不进镜像**：`Dockerfile`/`.dockerignore` 排除全部 `.env*`，所有
  `AI_*` 配置在 `docker run` 时用 `-e` 或 `--env-file` 注入。
- 数据目录通过卷挂载：容器内 `SHIGUANG_DATA_DIR=/data` 对应宿主
  `/opt/shiguang/data`（ADR-008 服务端落盘，`objects.json` / `search_docs.json` /
  `blobs.json` 等一集合一文件）。
- 容器只监听 `127.0.0.1:3000`，对外由 Caddy 反代（AI 密钥不出反代链路）。

本地验证镜像（不连 VPS 也可做）：

```bash
docker build -t shiguang:local .
docker run -d --name sg-test -p 127.0.0.1:3100:3000 \
  -e SHIGUANG_DATA_DIR=/data -e HOST=0.0.0.0 -e PORT=3000 \
  -e SHIGUANG_AUTH_TOKEN="$(openssl rand -hex 32)" \
  -v "$HOME/.shiguang-docker-test":/data shiguang:local
# 匿名健康探测只返回存活/计数（不含 data_dir / blob_store 等敏感字段）
curl -s http://127.0.0.1:3100/api/repo/health
# 无 token 访问数据面应为 401 unauthorized
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3100/api/repo/objects
```

> 注意：`HOST=0.0.0.0`（非回环）时 `SHIGUANG_AUTH_TOKEN` 必填，缺失会直接
> 拒绝启动；仅本机 `127.0.0.1` / `localhost` / `::1` 可无 token 运行（见 §4.1）。

## 2. GitHub Actions（路径 A）

`.github/workflows/deploy-image.yml`：push `main` / tag `v*`（或手动
workflow_dispatch）触发。

- `build` job：`pnpm check`（typecheck + 单测 + build）→ `docker build` →
  `docker save` 产出 `shiguang-image.tar` artifact（兜底用）。
- `push-ghcr` job：`docker/build-push-action` 推送
  `ghcr.io/lucas4ai/shiguang:<sha|latest|tag>`，需要仓库 `packages: write`
  权限（workflow 已声明 `permissions: packages: write`）。

**GHCR 推送失败时的兜底**：下载 `build` job 的 `shiguang-image.tar` artifact，
`scp` 到 VPS 后 `docker load -i shiguang-image.tar`，再按路径 B 的 `--image`
方式部署；或直接在 VPS 上 `git clone` + `docker build`。

## 3. VPS 部署（路径 B，`scripts/deploy-vps.sh`）

VPS 前置：Ubuntu、Docker 27+、Caddy（`/etc/caddy/Caddyfile` 已有
`*.liferecords.top` 泛化块与 `certs-liferecords` 证书），`/opt/shiguang` 可写。

```bash
# 在 VPS 上（root 或可写 /etc/caddy 的账户）：
# SHIGUANG_AUTH_TOKEN 用 openssl rand -hex 32 生成，只存部署环境 / --env-file
AI_CHAT_API_KEY=sk-xxx \
AI_VISION_API_KEY=sk-yyy \
SHIGUANG_AUTH_TOKEN="$(openssl rand -hex 32)" \
./scripts/deploy-vps.sh \
  --repo https://github.com/lucas4ai/shiguang.git \
  --tag latest \
  --site shiguang.liferecords.top

# 或使用 .env 文件（推荐；token 与 AI 密钥都不进仓库/镜像）：
# ./scripts/deploy-vps.sh --image ghcr.io/lucas4ai/shiguang:latest \
#   --site shiguang.liferecords.top --env-file /opt/shiguang/.env
```

脚本执行序列：

1. **拉码**：`/opt/shiguang/src` 不存在则 `git clone`，存在则 `git fetch + reset --hard origin/main`（幂等）。
2. **构建**：`docker build -t shiguang:<tag> .`（多阶段 Dockerfile，VPS 无需装 node）。
3. **起容器**：`docker run -d --name shiguang -p 127.0.0.1:3000:3000
   --restart unless-stopped -v /opt/shiguang/data:/data -e SHIGUANG_DATA_DIR=/data
   -e HOST=0.0.0.0 -e PORT=3000 -e APP_URL=https://shiguang.liferecords.top
   shiguang:<tag>`；AI 密钥与 `SHIGUANG_AUTH_TOKEN` 从部署环境透传或用
   `--env-file` 注入（不落盘、不入库）。脚本在启动前强制检查 token，缺失直接退出。
4. **Caddy**：备份 `/etc/caddy/Caddyfile` 后，用标记段幂等写入站点块：
   `tls certs-liferecords` + `request_body max_size 0`（大体积上传不限体）+
   `reverse_proxy 127.0.0.1:3000`，然后 `caddy reload`。
5. **健康检查**：`curl -fsS https://shiguang.liferecords.top/api/repo/health`，
   重试 6 次；失败自动回滚（恢复旧容器镜像 + 还原 Caddyfile 备份）。

> **HTTP/3 注意**：若 VPS 网络对 UDP/443 QUIC 写大资源不稳定（表现为 Caddy 日志
> `HTTP/3.0 … writing: deadline exceeded`、Edge 打不开页面而 curl/HTTP2 正常），
> 在 `/etc/caddy/Caddyfile` 顶部加全局块 `{ servers { protocols h1 h2 } }` 关闭 HTTP/3，
> 脚本生成的站点块同时发送 `header Alt-Svc "clear"` 清掉浏览器缓存的 h3。

幂等与回滚：

- 重复执行：标记段原位替换站点块，容器/镜像按 `--tag` 重建，数据目录不动。
- 回滚：部署前自动记录上一版镜像到 `/opt/shiguang/.prev-image`，Caddyfile
  每次留 `Caddyfile.bak.<timestamp>` 备份；健康检查失败时脚本自动用旧镜像重启
  容器并还原 Caddy 配置（回滚容器复用同一份 env 透传清单，含认证 token 与 AI 密钥）。
  手动回滚即重新执行上一版 `--tag` 的脚本。

用既有镜像部署（路径 A 拉取 GHCR / artifact 加载后）：

```bash
./scripts/deploy-vps.sh \
  --image ghcr.io/lucas4ai/shiguang:latest \
  --site shiguang.liferecords.top
```

## 4. 环境变量清单（运行时注入，均不进镜像）

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `PORT` | 否 | 服务端口，默认 3000（容器内） |
| `HOST` | 否 | 容器内固定 `0.0.0.0`（脚本已注入），本地默认 127.0.0.1 |
| `NODE_ENV` | 否 | 生产设为 `production`（避免 dev 模式拉起 vite） |
| `SHIGUANG_AUTH_TOKEN` | **非回环必填** | 访问令牌（`openssl rand -hex 32`）。`HOST` 非回环且缺失 → 服务拒绝启动；回环默认无需 token |
| `SHIGUANG_AUTH_ENABLED` | 否 | 仅回环可设 `false` 显式关闭认证；非回环 + `false` 启动即拒绝 |
| `AI_RATE_LIMIT_PER_MIN` | 否 | `/api/ai/triage\|agent\|embed\|transcribe` 每设备/IP 每分钟限流次数，默认 10；超限 429 `rate_limited` |
| `APP_URL` | 建议 | 对外地址 `https://shiguang.liferecords.top`，同时加入 Origin 白名单（跨域放行） |
| `SHIGUANG_DATA_DIR` | 建议 | 容器内 `/data`，对应宿主卷 `/opt/shiguang/data` |
| `AI_CHAT_PROVIDER` / `AI_CHAT_BASE_URL` / `AI_CHAT_API_KEY` / `AI_CHAT_MODEL` | 对话必填 | OpenAI 兼容聊天网关（默认 `openai_compatible`） |
| `AI_CHAT_LABEL` / `AI_CHAT_VISION` / `AI_CHAT_TIMEOUT_MS` | 否 | 记录标签 / 聊天引擎是否收图 / 超时 |
| `AI_VISION_PROVIDER` / `AI_VISION_BASE_URL` / `AI_VISION_API_KEY` / `AI_VISION_MODEL` / `AI_VISION_API_STYLE` / `AI_VISION_TIMEOUT_MS` | 视觉可选 | ADR-019 独立视觉通道；不配置则图片降级为【不可读】通道（请求仍 200） |
| `AI_EMBBEDING_*` / `AI_ASR_*` | 可选 | 本地 embedding / ASR 端点（部署到 VPS 时按需指向可达地址） |
| `GEMINI_API_KEY` / `GOOGLE_API_KEY` | 可选 | Gemini 兜底（只读通道，切换引擎不要动它） |
| `SHIGUANG_BLOB_STORE` 等 `SHIGUANG_S3_*` | 可选 | blob 二进制外置 S3/MinIO；`local` 保持 base64 内嵌（默认） |

完整变量说明见仓库根目录 `.env.example`。

### 4.1 认证配置（F-07 最小认证）

公网部署必须完成以下三步；纯本机 `127.0.0.1` 使用可跳过（行为与历史版本一致）。

1. **生成令牌**（仅存部署环境，不入仓库 / 镜像 / 聊天记录）：

   ```bash
   openssl rand -hex 32
   ```

2. **注入 `.env` 或 `--env-file`**（容器内 `HOST=0.0.0.0`，无 token 启动即退出）：

   ```dotenv
   # /opt/shiguang/.env（chmod 600）
   SHIGUANG_AUTH_TOKEN=<上面生成的 64 位十六进制串>
   # 可选：AI 限流阈值（默认 10 次/分钟/设备或 IP）
   AI_RATE_LIMIT_PER_MIN=10
   ```

   启动日志会打印 `Shiguang auth: bearer token required; AI rate limit 10/min`
   （绝不打印 token 本身）。非回环地址下如果 `SHIGUANG_AUTH_TOKEN` 为空或
   `SHIGUANG_AUTH_ENABLED=false`，进程打印明确原因并以退出码 1 拒绝启动。

3. **浏览器首次登录**：打开 `https://shiguang.liferecords.top/` → 出现
   「拾光 · 需要访问令牌」卡片 → 粘贴 `SHIGUANG_AUTH_TOKEN` → 进入应用。
   令牌保存在当前浏览器的 `localStorage["shiguang_auth_token"]`，之后所有
   `/api/*` 请求自动附带 `Authorization: Bearer <token>`；任何请求返回 401
   时会清除本地 token 并重新弹出登录卡片。更换令牌只需更新 `.env` 并重启容器，
   再用新令牌重新登录一次。

认证行为要点：

- **保护范围**：`/api/repo/*`、`/api/ai/*`、`/api/doc/*`、`/api/clip/*` 全部要求
  `Authorization: Bearer <SHIGUANG_AUTH_TOKEN>`（或 `X-Shiguang-Token` 头）；缺失/错误
  → 401 `{ error, code: "unauthorized" }`。文档预览 / 原始附件这类浏览器直接导航的
  只读 GET 也接受 `?token=` 查询参数。
- **匿名白名单**：仅 `GET /api/health`（只返回 `{ ok: true }`）与
  `GET /api/repo/health`（只返回集合计数 / 派生状态，不暴露 `data_dir` 与 `blob_store`），
  供 Docker `HEALTHCHECK` 与部署探针使用；静态资源不受影响。
- **Origin 白名单保留为第二道**：跨站浏览器请求仍先被 403 `forbidden` 拒绝。
- **重置二次确认**：`POST /api/repo/reset` 必须带 JSON body `{ "confirm": "RESET" }`，
  否则 400 `invalid_request` 且数据不变。
- **AI 限流**：`/api/ai/triage|agent|embed|transcribe`（含 `/transcribe/stream`）按
  来源 IP（可叠加 `X-Device-Id`）滑动窗口计数，默认 10 次/分钟，
  `AI_RATE_LIMIT_PER_MIN` 可调；超限返回 429 `{ code: "rate_limited", details: { retry_after, limit, window_ms } }`
  + `Retry-After` 响应头。
- **安全提醒**：`SHIGUANG_AUTH_TOKEN` 是全部个人数据的全权凭证，请始终通过 HTTPS
  访问，不要把 token 写进共享脚本或提交到 git；当前为单用户单 token，多用户/会话管理仍在
  ADR-008 Phase 2。

## 5. 部署后验证

1. `curl -sI https://shiguang.liferecords.top/` → HTTP/2 200
2. `curl -s https://shiguang.liferecords.top/api/repo/health` → 200 + JSON（匿名仅计数）
2. `curl -s -o /dev/null -w '%{http_code}\n' https://shiguang.liferecords.top/api/repo/objects` → `401`
   （带 `-H "Authorization: Bearer $SHIGUANG_AUTH_TOKEN"` → `200 []`）
3. 浏览器打开域名 → 出现访问令牌登录卡片，输入 token 后首页 composer 正常渲染（静态资源经 Caddy 反代）
4. 视觉作用域上传图片 → 生成视觉对象（走 `AI_VISION_*`）
5. 对话输入 → 结果条返回（走 `AI_CHAT_*`）
6. `ls /opt/shiguang/data` → `objects.json` 等集合文件落盘

## 6. 注意事项

- **密钥边界**：AI 密钥只经 `docker run -e` / `--env-file` 注入，镜像、脚本、
  仓库中均不得出现；浏览器端只读 `/api/ai/providers` 元数据。
- **数据卷**：`/opt/shiguang/data` 是全部业务数据，迁移/备份直接拷目录；
  容器重建不丢数据。
- **Caddy 反代**：站点块 `request_body max_size 0` 放开大体积上传；证书复用
  `certs-liferecords`（泛化块已含 `*.liferecords.top`）。
- **回滚**：镜像按 tag 保留，`/opt/shiguang/.prev-image` 记录上一版；Caddyfile
  备份在 `/etc/caddy/Caddyfile.bak.*`。回滚 = 用上一版 tag 重跑脚本。
- **多用户/离线同步**：阶段 1 为单实例单用户 + 单 token 最小认证（F-07）；
  多用户、会话过期、审计仍在 ADR-008 Phase 2。容器仍只监听 `127.0.0.1` 由
  Caddy 反代，不要把 3000 端口直接暴露公网。
- **数据驻留与隐私**：公网部署后个人数据驻留在 VPS `/opt/shiguang/data`
  （建议 `chmod 700` 目录、`600` 文件，并配置每日 cron 备份保留 ≥7 份）；
  AI 请求内容会经服务端转发到上游模型网关；浏览器只持有 `SHIGUANG_AUTH_TOKEN`
  这一把全权凭证。
