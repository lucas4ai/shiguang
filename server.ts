import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createApp } from './server/ai/app';
import { checkStartupAuth, resolveAuthConfig } from './server/ai/auth';
import { ServerRepository, createStoreBlobRecordPort } from './server/repo/engine';
import { attachSemanticIndex } from './server/ai/semantic-index';
import { PersistentStore, resolveDataDir } from './server/repo/store';
import { createBlobStoreFromEnv } from './packages/core/src/index';

dotenv.config();

// F-07 启动闸：非回环 HOST 必须配置 SHIGUANG_AUTH_TOKEN，否则拒绝启动（回环默认不变）。
const startupAuth = checkStartupAuth(process.env);
if (!startupAuth.ok) {
  console.error(startupAuth.message ?? '拒绝启动：认证配置缺失。');
  process.exit(1);
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isProduction = process.env.NODE_ENV === 'production';
const envPort = Number(process.env.PORT);
const nginxPort = Number(process.env.NGINX_PORT);
const PORT =
  !isProduction && envPort && nginxPort && envPort === nginxPort
    ? Number(process.env.DEFAULT_APP_PORT || 3000)
    : Number(process.env.PORT || 3000);
/**
 * 默认仅绑定本机回环地址（ADR-005 定稿 §3.1）：AI 代理持有上游密钥，
 * 不应默认暴露到局域网。部署方可用 HOST 显式覆盖（如 HOST=0.0.0.0），
 * F-07 起非回环 HOST 必须同时配置 SHIGUANG_AUTH_TOKEN（缺失启动即退出），
 * 并配合 APP_URL 放行跨域来源。
 */
const HOST = process.env.HOST || '127.0.0.1';

/**
 * 服务端持久化（ADR-008）：数据落盘在 SHIGUANG_DATA_DIR（默认 ~/.shiguang/data），
 * 单实例单用户。启动时创建目录并加载现有集合，进程退出前刷新到盘。
 */
const DATA_DIR = resolveDataDir();
const store = new PersistentStore({ dataDir: DATA_DIR });
/**
 * 二进制存储（ADR-017）：默认 local（`blobs.json` 内嵌 base64，行为不变）；
 * `SHIGUANG_BLOB_STORE=s3` 时切到对象存储——必需 env 缺失直接启动失败，
 * 绝不静默降级（凭证不出后端，也不回显密钥）。
 */
const blobStore = createBlobStoreFromEnv(process.env, {
  local_records: createStoreBlobRecordPort(store),
});
const repository = new ServerRepository(store, { blobStore, deferStartupCheck: true });
// 语义（混合）检索索引：启动时后台回填/补齐向量（仅在配置了 SILICONFLOW_API_KEY 时联网）。
attachSemanticIndex(repository);
const app = createApp({ repository });

async function shutdown(reason: string): Promise<void> {
  try {
    await repository.close();
  } catch (err) {
    console.error('Failed to flush repository before exit:', err);
  }
  console.log(`Shiguang server stopped (${reason}); data flushed to ${DATA_DIR}`);
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('exit', () => {
  try {
    repository.flushSync();
  } catch {
    // best effort on hard exit
  }
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      // R6 缓存策略：带内容 hash 的 Vite 产物（assets/*-<hash>.js|css）长缓存 immutable；
      // index.html 与公开字体不走 immutable，避免部署后旧 index 引用已删除的旧哈希 JS 白屏。
      app.use(
        express.static(distDir, {
          setHeaders(res, filePath) {
            const rel = path.relative(distDir, filePath).replace(/\\/g, '/');
            if (/^assets\/.+-[A-Za-z0-9_-]{8}\.(?:js|css|woff2?)$/.test(rel)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            } else if (rel === 'index.html') {
              res.setHeader('Cache-Control', 'no-cache');
            } else if (rel.startsWith('assets/fonts/')) {
              res.setHeader('Cache-Control', 'public, max-age=604800');
            }
          },
        })
      );
      app.get('*', (_req, res) => {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, HOST, () => {
    const stats = repository.stats();
    const auth = resolveAuthConfig(process.env);
    console.log(`Shiguang server listening on http://${HOST}:${PORT}`);
    console.log(
      `Shiguang auth: ${auth.enabled ? 'bearer token required' : 'disabled (loopback / no token)'}; AI rate limit ${auth.rateLimitPerMin}/min`
    );
    console.log(
      `Shiguang data dir: ${stats.data_dir} (objects=${stats.collections.objects}, search_docs=${stats.collections.search_docs})`
    );
    console.log(`Shiguang blob store: ${repository.describeBlobStore()}`);
    // F-06: 启动轻量派生状态自检 + 漂移后台重建（不阻塞端口监听）。
    void repository.runStartupSelfCheck().catch((err) => {
      console.error('Startup derived-state self-check failed:', err);
    });
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
