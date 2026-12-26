/**
 * 验证实例包装（QA 专用，不改业务代码）：
 *   node scripts/run-verify.mjs            # 启动独立验证实例（默认端口 3110）
 *   node scripts/run-verify.mjs --fresh    # 先清空临时数据目录再启动
 *
 * - 端口：PORT=3110（3100 已被其它 checkout 的进程占用，3000 是主工作区，均不触碰）
 * - 数据：SHIGUANG_DATA_DIR=<worktree>/../.qa-verify-data-<port>（临时目录，绝不动 ~/.shiguang/data）
 * - 凭证：从主工作区 .env 只读加载（AI 网关 / S3 / MarkItDown），不写入本仓库
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const args = process.argv.slice(2);
const PORT = Number(process.env.QA_PORT || 3110);
const DATA_DIR = process.env.QA_DATA_DIR || path.join(ROOT, '..', `.qa-verify-data-${PORT}`);
const MASTER_ENV = process.env.QA_MASTER_ENV || 'E:/Project/OPC/shiguang/.env';

function loadDotEnv(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

if (args.includes('--fresh') && fs.existsSync(DATA_DIR)) {
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
}
fs.mkdirSync(DATA_DIR, { recursive: true });

const env = {
  ...process.env,
  ...loadDotEnv(MASTER_ENV),
  PORT: String(PORT),
  SHIGUANG_DATA_DIR: DATA_DIR,
  HOST: '127.0.0.1',
  // 验证实例不覆盖主工作区来源
  APP_URL: `http://localhost:${PORT}`,
};
// QA 显式覆盖（如 S3 往返测试：QA_BLOB_STORE=s3 QA_S3_PREFIX=it-test/）
for (const [k, v] of Object.entries(process.env)) {
  if (k.startsWith('QA_OVERRIDE_')) env[k.slice('QA_OVERRIDE_'.length)] = v;
}
delete env.NGINX_PORT; // 避免 PORT==NGINX_PORT 分支改写端口

console.log(`[run-verify] port=${PORT} data_dir=${DATA_DIR}`);
const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
  cwd: ROOT,
  env,
  stdio: 'inherit',
});
const stop = (sig) => { try { child.kill(sig); } catch {} };
process.on('SIGINT', () => stop('SIGINT'));
process.on('SIGTERM', () => stop('SIGTERM'));
child.on('exit', (code) => process.exit(code ?? 0));
