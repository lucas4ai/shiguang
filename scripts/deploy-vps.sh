#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# scripts/deploy-vps.sh — Shiguang (拾光) VPS 部署脚本（云服务器兜底路径）
#
# 在 VPS（115.159.34.20，Ubuntu + Docker 27 + Caddy）上部署 shiguang：
#   ① 拉取代码（或直接使用已构建镜像）
#   ② docker build -t shiguang:<tag> .
#   ③ docker run（数据卷 /opt/shiguang/data，端口 127.0.0.1:3000，仅本机
#      回环暴露，由 Caddy 反代对外；AI 密钥运行时注入，绝不写入镜像/脚本）
#   ④ 幂等更新 Caddy 站点块（tls 复用 certs-liferecords，大上传体放开）
#   ⑤ caddy reload
#   ⑥ 健康检查 https://<site>/api/repo/health，失败自动回滚
#
# 幂等：可重复执行；每次会重建镜像并替换容器，Caddy 块用标记段原位替换。
# 回滚：保留上一版镜像引用 + Caddyfile 时间戳备份；健康检查失败时
#       自动恢复旧容器与旧 Caddy 配置。
#
# 用法示例：
#   AI_CHAT_API_KEY=sk-xxx AI_VISION_API_KEY=sk-yyy \
#   ./scripts/deploy-vps.sh \
#     --repo https://github.com/lucas4ai/shiguang.git \
#     --tag latest --site shiguang.liferecords.top
#
# 若镜像已在 VPS 本地（docker load 或 VPS 上构建过），可跳过拉码/构建：
#   ./scripts/deploy-vps.sh --image shiguang:latest --site shiguang.liferecords.top
#
# 依赖：docker、git、curl、caddy CLI。需要 root 或能写 /etc/caddy 的权限。
# ---------------------------------------------------------------------------
set -euo pipefail

# ---- 默认参数 --------------------------------------------------------------
REPO_URL=""
IMAGE_REF=""
TAG="latest"
DATA_DIR="/opt/shiguang/data"
SRC_DIR="/opt/shiguang/src"
CADDYFILE="/etc/caddy/Caddyfile"
SITE="shiguang.liferecords.top"
BACKEND_HOST="127.0.0.1"
BACKEND_PORT="3000"
APP_URL="https://${SITE}"
ENV_FILE=""
RETRIES=6
RETRY_SLEEP=3

# 运行时透传到容器的环境变量（密钥不落盘、不入镜像；未设置则不传）。
# F-07：HOST=0.0.0.0 必须带 SHIGUANG_AUTH_TOKEN，否则服务启动即退出。
PASSTHROUGH_ENV_VARS=(
  SHIGUANG_AUTH_TOKEN SHIGUANG_AUTH_ENABLED AI_RATE_LIMIT_PER_MIN
  AI_CHAT_PROVIDER AI_CHAT_BASE_URL AI_CHAT_API_KEY AI_CHAT_MODEL
  AI_CHAT_LABEL AI_CHAT_VISION AI_CHAT_TIMEOUT_MS
  AI_CHAT_CANDIDATES AI_CHAT_MODELS AI_CHAT_COOLDOWN_MS
  AI_VISION_PROVIDER AI_VISION_BASE_URL AI_VISION_API_KEY AI_VISION_MODEL
  AI_VISION_API_STYLE AI_VISION_TIMEOUT_MS
  AI_EMBEDDING_PROVIDER AI_EMBEDDING_BASE_URL AI_EMBEDDING_API_KEY
  AI_EMBEDDING_MODEL AI_EMBEDDING_LABEL AI_EMBEDDING_DIMENSION
  AI_EMBEDDING_DIMENSION_PARAM AI_EMBEDDING_TIMEOUT_MS
  AI_ASR_BASE_URL AI_ASR_API_KEY AI_ASR_MODEL AI_ASR_LANGUAGE AI_ASR_TIMEOUT_MS
  GEMINI_API_KEY GOOGLE_API_KEY AI_GEMINI_API_KEY
  SHIGUANG_BLOB_STORE SHIGUANG_S3_ENDPOINT SHIGUANG_S3_BUCKET
  SHIGUANG_S3_ACCESS_KEY_ID SHIGUANG_S3_SECRET_ACCESS_KEY
  SHIGUANG_S3_REGION SHIGUANG_S3_PREFIX
  VITE_USE_HTTP_REPO
)

usage() {
  sed -n '2,30p' "$0"
  exit 1
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --repo)       REPO_URL="$2"; shift 2 ;;
    --image)      IMAGE_REF="$2"; shift 2 ;;
    --tag)        TAG="$2"; shift 2 ;;
    --site)       SITE="$2"; APP_URL="https://${SITE}"; shift 2 ;;
    --data-dir)   DATA_DIR="$2"; shift 2 ;;
    --src-dir)    SRC_DIR="$2"; shift 2 ;;
    --caddyfile)  CADDYFILE="$2"; shift 2 ;;
    --backend-port) BACKEND_PORT="$2"; shift 2 ;;
    --env-file)   ENV_FILE="$2"; shift 2 ;;
    -h|--help)    usage ;;
    *) echo "未知参数: $1" >&2; usage ;;
  esac
done

log()  { printf '\033[1;34m[deploy]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[warn]\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31m[error]\033[0m %s\n' "$*" >&2; exit 1; }

# ---- 前置检查 --------------------------------------------------------------
command -v docker >/dev/null || die "docker 不可用"
command -v caddy    >/dev/null || die "caddy CLI 不可用"
command -v curl     >/dev/null || die "curl 不可用"
command -v python3  >/dev/null || die "python3 不可用（Caddyfile 全局 HTTP/3 校验需要）"
command -v awk      >/dev/null || die "awk 不可用"
[[ "$SITE" != "" ]] || die "--site 不能为空"
[[ -w "$(dirname "$CADDYFILE")" || "$(id -u)" -eq 0 ]] \
  || die "无权限写 $CADDYFILE（请用 root 或 sudo 运行）"

# F-07 认证前置检查：容器固定以 HOST=0.0.0.0 启动，没有 SHIGUANG_AUTH_TOKEN 会被服务拒绝启动。
if [[ -n "$ENV_FILE" ]]; then
  [[ -f "$ENV_FILE" ]] || die "--env-file 不存在: $ENV_FILE"
  grep -qE '^[[:space:]]*SHIGUANG_AUTH_TOKEN=[^[:space:]]+' "$ENV_FILE" \
    || die "--env-file 缺少 SHIGUANG_AUTH_TOKEN（生成：openssl rand -hex 32 后写入 .env）"
else
  [[ -n "${SHIGUANG_AUTH_TOKEN:-}" ]] \
    || die "缺少 SHIGUANG_AUTH_TOKEN：公网部署必须提供（生成：openssl rand -hex 32），通过 --env-file 或环境变量注入"
fi

log "站点=$SITE  tag=$TAG  data=$DATA_DIR  caddyfile=$CADDYFILE"

# ---- ① 拉取代码（或使用既有镜像） ------------------------------------------
if [[ -z "$IMAGE_REF" ]]; then
  [[ -n "$REPO_URL" ]] || die "未指定 --repo（拉码构建）或 --image（使用既有镜像）"
  if [[ -d "$SRC_DIR/.git" ]]; then
    log "① 已有代码目录 $SRC_DIR，git fetch 更新"
    (cd "$SRC_DIR" && git fetch --all --tags --prune &&
       git reset --hard "origin/main" 2>/dev/null || git reset --hard HEAD)
  else
    log "① 克隆 $REPO_URL → $SRC_DIR"
    mkdir -p "$(dirname "$SRC_DIR")"
    git clone "$REPO_URL" "$SRC_DIR"
  fi
  # 在 VPS 上构建镜像（无需 VPS 安装 node：多阶段 Dockerfile 自带构建环境）
  log "② docker build -t shiguang:$TAG .（在 $SRC_DIR）"
  docker build -t "shiguang:$TAG" "$SRC_DIR"
  IMAGE_REF="shiguang:$TAG"
else
  log "① 使用既有镜像 $IMAGE_REF，跳过拉码与构建"
  docker image inspect "$IMAGE_REF" >/dev/null 2>&1 \
    || die "本地找不到镜像 $IMAGE_REF（先 docker pull / docker load）"
fi

# ---- 回滚准备：记录上一版，保留旧镜像 -----------------------------------------
STATE_DIR="/opt/shiguang"
mkdir -p "$STATE_DIR" "$DATA_DIR"
PREV_IMAGE_FILE="$STATE_DIR/.prev-image"
CADDY_BAK=""
rollback() {
  local reason="$1"
  warn "回滚：$reason"
  # 恢复旧 Caddy 配置
  if [[ -n "$CADDY_BAK" && -f "$CADDY_BAK" ]]; then
    log "  恢复 Caddyfile 备份 $CADDY_BAK"
    cp "$CADDY_BAK" "$CADDYFILE"
    caddy reload --config "$CADDYFILE" 2>/dev/null || caddy start --config "$CADDYFILE" 2>/dev/null || true
  fi
  # 恢复旧容器（若本次部署前存在）
  if [[ -f "$PREV_IMAGE_FILE" ]]; then
    local prev
    prev="$(cat "$PREV_IMAGE_FILE")"
    log "  用上一版镜像 $prev 重启容器"
    docker rm -f shiguang >/dev/null 2>&1 || true
    local rollback_args=(
      -d --name shiguang
      -p "${BACKEND_HOST}:${BACKEND_PORT}:${BACKEND_PORT}"
      --restart unless-stopped
      -v "${DATA_DIR}:/data"
      -e SHIGUANG_DATA_DIR=/data -e HOST=0.0.0.0 -e PORT="${BACKEND_PORT}"
      -e APP_URL="${APP_URL}" -e NODE_ENV=production
    )
    if [[ -n "$ENV_FILE" && -f "$ENV_FILE" ]]; then
      rollback_args+=(--env-file "$ENV_FILE")
    else
      # 与主路径同一份透传清单（含认证 token 与 AI 密钥），回滚后功能不降级。
      local var
      for var in "${PASSTHROUGH_ENV_VARS[@]}"; do
        if [[ -n "${!var:-}" ]]; then
          rollback_args+=(-e "$var=${!var}")
        fi
      done
    fi
    docker run "${rollback_args[@]}" "$prev" || warn "旧容器恢复失败，请人工检查"
  fi
  die "部署失败并已回滚：$reason"
}

# 若已有运行中的容器：记录其镜像（回滚用），随后停掉替换
if docker ps -a --format '{{.Names}}' | grep -qx 'shiguang'; then
  OLD_IMAGE="$(docker inspect shiguang --format '{{.Config.Image}}' 2>/dev/null || true)"
  [[ -n "$OLD_IMAGE" ]] && echo "$OLD_IMAGE" > "$PREV_IMAGE_FILE"
  log "检测到既有容器（镜像 $OLD_IMAGE），记录为回滚基线"
  docker stop shiguang >/dev/null
  docker rm shiguang >/dev/null
fi

# ---- ③ 启动容器（密钥运行时注入，绝不写死） ------------------------------------
log "③ docker run $IMAGE_REF"
RUN_ARGS=(
  -d --name shiguang
  -p "${BACKEND_HOST}:${BACKEND_PORT}:${BACKEND_PORT}"
  --restart unless-stopped
  -v "${DATA_DIR}:/data"
  -e SHIGUANG_DATA_DIR=/data
  -e HOST=0.0.0.0
  -e PORT="${BACKEND_PORT}"
  -e APP_URL="${APP_URL}"
  -e NODE_ENV=production
)
if [[ -n "$ENV_FILE" ]]; then
  [[ -f "$ENV_FILE" ]] || die "--env-file 不存在: $ENV_FILE"
  RUN_ARGS+=(--env-file "$ENV_FILE")
  log "  注入环境变量：env-file $ENV_FILE"
else
  # 从当前环境透传认证 / AI_* / 持久化相关变量（未设置则不传；密钥不落镜像）
  for var in "${PASSTHROUGH_ENV_VARS[@]}"; do
    if [[ -n "${!var:-}" ]]; then
      RUN_ARGS+=(-e "$var=${!var}")
    fi
  done
  log "  注入环境变量：从运行环境透传已设置的 AI_*/持久化变量（共 ${#RUN_ARGS[@]} 项参数）"
fi
docker run "${RUN_ARGS[@]}" "$IMAGE_REF" >/dev/null

# ---- ④ Caddy 配置：固化全局禁 HTTP/3 + 站点块（标记段幂等替换，先备份） -----------
# R6 起不再用 awk 拼块：由 Python 同时维护
#   1) 顶层全局 options 的 servers { protocols h1 h2; timeouts {...} }（即使 Caddyfile 原本没有
#      global block 或 block 被别的脚本改坏，也会补齐；每次 deploy 后校验 adapt JSON 无 h3）；
#   2) 站点块（标记段幂等替换 + 清理遗留未标记同名块）：Alt-Svc clear / encode zstd gzip / 长超时。
log "④ 更新 Caddy 配置 $CADDYFILE"
[[ -f "$CADDYFILE" ]] || die "Caddyfile 不存在: $CADDYFILE"
CADDY_BAK="$CADDYFILE.bak.$(date +%Y%m%d%H%M%S)"
cp "$CADDYFILE" "$CADDY_BAK"

MARK_BEGIN="### shiguang-managed:begin $SITE (scripts/deploy-vps.sh) ###"
MARK_END="### shiguang-managed:end $SITE ###"

NEW_BLOCK="$MARK_BEGIN
$SITE {
    # R6 固化：HTTP/3(QUIC) 在本 VPS 网络写大静态资源会 deadline exceeded；
    # 全局 protocols h1 h2 + 本响应头清掉浏览器缓存的 h3 备选（Edge 下次直连 h2）。
    header Alt-Svc \"clear\"
    # 动态压缩：zstd 优先，gzip 回退（主包拆分后单文件更小，压缩后传输更稳）。
    encode zstd gzip
    # 复用 liferecords.top 泛化证书（证书文件路径由 VPS 既有部署提供）
    tls /etc/caddy/certs-liferecords/fullchain.pem /etc/caddy/certs-liferecords/privkey.pem
    # 大体积上传（图片/音频/视频）不限制请求体
    request_body max_size 0
    reverse_proxy ${BACKEND_HOST}:${BACKEND_PORT} {
        transport http {
            dial_timeout 10s
            response_header_timeout 120s
            read_timeout 300s
            write_timeout 300s
        }
    }
}
$MARK_END"

export SHIGUANG_CADDY_BEGIN="$MARK_BEGIN" SHIGUANG_CADDY_END="$MARK_END"
export SHIGUANG_CADDY_SITE="$SITE" SHIGUANG_CADDY_BLOCK="$NEW_BLOCK"
if ! python3 - "$CADDYFILE" <<'PY'
import os
import re
import sys

path = sys.argv[1]
site = os.environ["SHIGUANG_CADDY_SITE"]
begin = os.environ["SHIGUANG_CADDY_BEGIN"].strip()
end = os.environ["SHIGUANG_CADDY_END"].strip()
block = os.environ["SHIGUANG_CADDY_BLOCK"]

with open(path, encoding="utf-8") as fh:
    raw = fh.read()
lines = raw.splitlines(keepends=True)
lines = [line if line.endswith("\n") else line + "\n" for line in lines]


def code(line):
    return line.split("#", 1)[0]


def matching_close(items, start):
    depth = 0
    seen_open = False
    for j in range(start, len(items)):
        c = code(items[j])
        depth += c.count("{") - c.count("}")
        if "{" in c:
            seen_open = True
        if seen_open and depth <= 0:
            return j
    raise SystemExit("unbalanced braces starting at line %d" % (start + 1))


# 1) 删除既有 shiguang-managed 标记段（任意位置、支持多次重复执行）
out = []
i = 0
while i < len(lines):
    if lines[i].strip() == begin:
        i += 1
        while i < len(lines) and lines[i].strip() != end:
            i += 1
        if i >= len(lines):
            raise SystemExit("managed block missing end marker")
        i += 1
        continue
    out.append(lines[i])
    i += 1
lines = out

# 2) 清理历史遗留的未带标记同名站点块，避免重复定义
site_re = re.compile(r"^\s*" + re.escape(site) + r"\s*\{")
out = []
i = 0
while i < len(lines):
    if site_re.match(lines[i]):
        i = matching_close(lines, i) + 1
        continue
    out.append(lines[i])
    i += 1
lines = out

# 3) 全局 options：保证 servers { protocols h1 h2; timeouts ... }
servers_lines = [
    "\tservers {\n",
    "\t\tprotocols h1 h2\n",
    "\t\ttimeouts {\n",
    "\t\t\tread_header 15s\n",
    "\t\t\tread_body 120s\n",
    "\t\t\twrite 300s\n",
    "\t\t\tidle 300s\n",
    "\t\t}\n",
    "\t}\n",
]
i = 0
while i < len(lines) and (not lines[i].strip() or lines[i].lstrip().startswith("#")):
    i += 1
if i < len(lines) and lines[i].strip() == "{":
    end_idx = matching_close(lines, i)
    inner = lines[i + 1 : end_idx]
    kept = []
    k = 0
    while k < len(inner):
        if re.match(r"^\s*servers\s*\{", inner[k]):
            k = matching_close(inner, k) + 1
            continue
        kept.append(inner[k])
        k += 1
    # 去掉 global body 开头多余空行，保持干净
    while kept and not kept[0].strip():
        kept.pop(0)
    lines = lines[: i + 1] + servers_lines + kept + lines[end_idx:]
else:
    lines = ["{\n"] + servers_lines + ["}\n", "\n"] + lines

text = "".join(lines).rstrip() + "\n\n" + block.strip() + "\n"
with open(path, "w", encoding="utf-8", newline="\n") as fh:
    fh.write(text)
PY
then
  rollback "Caddyfile 同步失败（见上方错误）"
fi
log "  Caddy 文件已同步（全局 h1/h2 + 站点 Alt-Svc clear / encode / 长超时）"

# 4) 校验 adapt 结果：所有 HTTP server 必须显式 protocols=[h1,h2]，绝不允许隐式 h3
CADDY_ERR_FILE="/tmp/shiguang-caddy-adapt.$$"
if ! CADDY_JSON="$(caddy adapt --config "$CADDYFILE" --adapter caddyfile 2>"$CADDY_ERR_FILE")"; then
  ADAPT_ERR="$(cat "$CADDY_ERR_FILE" 2>/dev/null || true)"
  rm -f "$CADDY_ERR_FILE"
  rollback "Caddyfile adapt 失败: $ADAPT_ERR"
fi
rm -f "$CADDY_ERR_FILE"
if ! printf '%s' "$CADDY_JSON" | python3 -c '
import json, sys
cfg = json.load(sys.stdin)
servers = cfg.get("apps", {}).get("http", {}).get("servers", {})
if not servers:
    raise SystemExit("no http servers in adapted config")
for name, srv in servers.items():
    protos = srv.get("protocols") or []
    if protos != ["h1", "h2"]:
        raise SystemExit(f"{name} protocols={protos}, expected [h1, h2]")
print(f"  protocols 校验通过：{len(servers)} 个 server 均为 h1 h2（无 h3）")
'; then
  rollback "Caddy 全局 protocols 校验失败（必须 h1 h2，禁 h3）"
fi

# ---- ⑤ reload ------------------------------------------------------------------
log "⑤ caddy reload"
if ! caddy reload --config "$CADDYFILE"; then
  rollback "caddy reload 失败"
fi
if ss -lunp 2>/dev/null | grep -E '[:.]443[[:space:]]' | grep -q caddy; then
  rollback "reload 后 Caddy 仍在监听 UDP/443（HTTP/3 未禁用）"
fi

# ---- ⑥ 健康检查（失败回滚） ----------------------------------------------------
log "⑥ 健康检查 https://$SITE/api/repo/health（重试 $RETRIES 次）"
HEALTH_OK=0
for i in $(seq 1 "$RETRIES"); do
  if curl -fsS --max-time 10 "https://$SITE/api/repo/health" >/dev/null 2>&1; then
    HEALTH_OK=1
    break
  fi
  warn "  第 $i 次健康检查未通过，${RETRY_SLEEP}s 后重试…"
  sleep "$RETRY_SLEEP"
done

if [[ "$HEALTH_OK" -ne 1 ]]; then
  rollback "健康检查 $RETRIES 次均未通过（https://$SITE/api/repo/health）"
fi
HOME_HEADERS="$(curl -sSI --max-time 10 "https://$SITE/" 2>/dev/null | tr -d '\r' || true)"
if ! printf '%s' "$HOME_HEADERS" | grep -qiE '^HTTP/(1\.1|2) 200'; then
  rollback "首页未返回 200: $(printf '%s' "$HOME_HEADERS" | head -1)"
fi
if ! printf '%s' "$HOME_HEADERS" | grep -qiE '^alt-svc:[[:space:]]*clear'; then
  rollback "首页缺少 Alt-Svc: clear 响应头"
fi

# 保存本次镜像为下一轮换滚基线（旧基线已被本次成功部署取代）
echo "$IMAGE_REF" > "$PREV_IMAGE_FILE"

log "✅ 部署完成：$SITE ← $IMAGE_REF"

# ---- 验证步骤（人工/自动化核对） ---------------------------------------------------
cat <<EOF

---------------------------------------------------------------
验证步骤：
  1. 外部访问：      curl -sI https://$SITE/        → 期望 HTTP/2 200
  2. 健康接口：      curl -s  https://$SITE/api/repo/health → 200 + JSON（匿名只返回计数）
  2b. 认证验证：     curl -s https://$SITE/api/repo/objects → 401 unauthorized；
                     带 -H "Authorization: Bearer \$SHIGUANG_AUTH_TOKEN" → 200
  3. 页面加载：      浏览器打开 https://$SITE/     → 显示访问令牌登录卡片，输入 token 后首页 composer 正常渲染
  4. 视觉上传：      在首页以「视觉」作用域上传图片  → 生成视觉对象（走 AI_VISION_*）
  5. 对话输入：      输入问题 → 结果条返回（走 AI_CHAT_*）
  6. 数据落盘：      ls $DATA_DIR                   → objects.json 等集合文件存在
  回滚（如需）：
    旧镜像基线：$(cat "$PREV_IMAGE_FILE" 2>/dev/null || echo '（无，首次部署）')
    Caddy 备份：$CADDY_BAK
---------------------------------------------------------------
EOF
