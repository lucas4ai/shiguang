# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# Shiguang (拾光) production image — multi-stage
#
# Stage 1 (build): install full deps and produce `dist/` (frontend) +
# `server.js` (esbuild-bundled server, ADR-008/017 backend).
# Stage 2 (runtime): production deps only + build artifacts. Runs as
# non-root `node` user; all configuration is injected via environment
# variables at `docker run` time — NO secrets are baked into the image
# (never COPY .env / keys here).
#
# Build:  docker build -t shiguang:<tag> .
# Run:    docker run -d --name shiguang \
#          -p 127.0.0.1:3000:3000 \
#          -v /opt/shiguang/data:/data \
#          -e SHIGUANG_DATA_DIR=/data \
#          -e AI_CHAT_API_KEY=... \
#          shiguang:<tag>
# ---------------------------------------------------------------------------

# ---------------------------- stage 1: build ----------------------------
FROM node:22-alpine AS build

# pnpm is pinned to the same version the repo declares in
# `packageManager` (installed via corepack, no extra npm packages).
RUN corepack enable && corepack prepare pnpm@12.21.0 --activate

WORKDIR /app

# Copy the whole workspace (packages/* are referenced through vite/tsconfig
# aliases — `@shiguang/core` -> packages/core/src/index.ts), so the build
# context must include them. .dockerignore keeps junk out.
COPY . .

RUN pnpm install --frozen-lockfile

# Fast-fail on type errors before the heavier bundle steps (same gate as CI).
RUN pnpm typecheck

RUN pnpm build

# --------------------------- stage 2: runtime ---------------------------
FROM node:22-alpine AS runtime

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    SHIGUANG_DATA_DIR=/data

WORKDIR /app

# Production dependencies only (express, dotenv, @google/genai, ...).
# pnpm-workspace.yaml must come along: it holds pnpm 12's `allowBuilds`
# approval for @google/genai / esbuild / protobufjs build scripts — without
# it a `pnpm install --prod --frozen-lockfile` hard-fails (ERR_PNPM_IGNORED_BUILDS).
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN corepack enable && corepack prepare pnpm@12.21.0 --activate
RUN pnpm install --prod --frozen-lockfile

# Build artifacts: frontend bundle + bundled server entry.
COPY --from=build /app/dist ./dist
COPY --from=build /app/server.js ./server.js

# Data volume (ADR-008): server-side persistence lands here.
RUN mkdir -p /data && chown -R node:node /data
VOLUME ["/data"]

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/repo/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
