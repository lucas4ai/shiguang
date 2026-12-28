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

# ---- ④ Caddy 站点块（标记段幂等替换，先备份） ---------------------------------
log "④ 更新 Caddy 配置 $CADDYFILE"
[[ -f "$CADDYFILE" ]] || die "Caddyfile 不存在: $CADDYFILE"
CADDY_BAK="$CADDYFILE.bak.$(date +%Y%m%d%H%M%S)"
cp "$CADDYFILE" "$CADDY_BAK"

MARK_BEGIN="### shiguang-managed:begin $SITE (scripts/deploy-vps.sh) ###"
MARK_END="### shiguang-managed:end $SITE ###"

NEW_BLOCK="$MARK_BEGIN
$SITE {
    # HTTP/3 (QUIC) 在本 VPS 网络上写大静态资源会 deadline exceeded（Edge 打不开页面），
    # 明确清掉浏览器缓存的 h3 备选服务；配合 Caddy 全局 servers proto h1 h2 一起生效。
    header Alt-Svc "clear"
    # 复用 liferecords.top 泛化证书（证书文件路径由 VPS 既有部署提供）
    tls /etc/caddy/certs-liferecords/fullchain.pem /etc/caddy/certs-liferecords/privkey.pem
    # 大体积上传（图片/音频/视频）不限制请求体
    request_body max_size 0
    reverse_proxy ${BACKEND_HOST}:${BACKEND_PORT}
}
$MARK_END"

# 原位替换标记段；无标记段则追加到文件末尾（Caddy 站点块顺序无关）。
# 清理早期手写、未带标记段的同名站点块，避免重复定义导致 reload 失败。
TMP_FILE="$CADDYFILE.tmp.$$"
CLEAN_FILE="$CADDYFILE.clean.$$"
awk -v begin="$MARK_BEGIN" -v end="$MARK_END" -v block="$NEW_BLOCK" -v site="$SITE" '
  $0 == begin { inblk = 1; print block; next }
  inblk && $0 == end { inblk = 0; next }
  inblk { next }
  $0 ~ "^[[:space:]]*" site "[[:space:]]*\\{" { legacy = 1; next }
  legacy { if ($0 ~ /^}/) { legacy = 0 }; next }
  { print }
' "$CADDYFILE" > "$CLEAN_FILE"
if ! grep -qF "$MARK_BEGIN" "$CLEAN_FILE"; then
  printf '\n%s\n' "$NEW_BLOCK" >> "$CLEAN_FILE"
fi
mv "$CLEAN_FILE" "$CADDYFILE"
rm -f "$TMP_FILE"
log "  Caddy 站点块已同步"

# ---- ⑤ reload ------------------------------------------------------------------
log "⑤ caddy reload"
if caddy reload --config "$CADDYFILE"; then
  :
else
  warn "caddy reload 失败，回退 caddy start"
  caddy start --config "$CADDYFILE"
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
