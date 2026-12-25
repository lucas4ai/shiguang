#!/usr/bin/env node
/**
 * 本地 blob → S3 一次性迁移脚本（ADR-017 §6）。
 *
 *   pnpm blob:migrate                      # dry-run：只打印迁移计划，不写任何东西
 *   pnpm blob:migrate -- --apply           # 真正迁移（写 S3 + 读回 sha256 校验），本地保留
 *   pnpm blob:migrate -- --apply --delete-local   # 迁移成功后再删本地 base64（需二次确认输入 YES）
 *
 * 行为：
 * - 只读本地 `SHIGUANG_DATA_DIR/blobs.json`，逐条解码 data_url；
 * - 已迁移的（S3 上同 key 已存在且 sha256 一致）自动跳过 → 支持断点续跑；
 * - 每条上传后 GET 回读并做 sha256 校验，与 `blob_id` 的 sha256 hex 比对；
 * - `--delete-local` 只在全部迁移成功后生效：删本地 data_url、
 *   `local_state` 置 `remote_only`，写回前先备份 `blobs.json.bak-<时间戳>`。
 *
 * 回滚（ADR-017 §7）：`SHIGUANG_BLOB_STORE` 切回 `local` 即回滚——
 * 只要没跑 `--delete-local`，本地 blobs.json 数据是完整的双份。
 *
 * 运行前必须停掉 shiguang 服务端（ PersistentStore 是内存权威，进程活着会
 * 用内存镜像覆盖本脚本对 blobs.json 的修改）。本脚本零新增依赖：
 * dotenv / packages/core 均为仓库现有依赖，用 tsx 运行。
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';
import 'dotenv/config';
import {
  S3BlobStore,
  createWebCryptoSigV4Provider,
  normalizeBlobPrefix,
  parseBlobDataUrl,
  readS3BlobStoreConfig,
} from '../packages/core/src/index.ts';

async function main() {

// ---- args ----

const args = process.argv.slice(2);
const hasFlag = (name) => args.includes(`--${name}`);
const valueOf = (name) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
};

if (hasFlag('help') || hasFlag('h')) {
  console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('/**')[1]?.split('*/')[0]);
  return 0;
}

const apply = hasFlag('apply');
const deleteLocal = hasFlag('delete-local');
if (deleteLocal && !apply) {
  console.error('--delete-local 必须与 --apply 同时使用。');
  return 1;
}

const dataDir = path.resolve(
  valueOf('data-dir') ?? process.env.SHIGUANG_DATA_DIR ?? path.join(os.homedir(), '.shiguang', 'data')
);
const blobsFile = path.join(dataDir, 'blobs.json');
if (!fs.existsSync(blobsFile)) {
  console.error(`找不到 ${blobsFile}（可用 --data-dir 指定数据目录）。`);
  return 1;
}

// ---- load blobs.json (PersistentStore CollectionFile v1 兼容裸 rows map) ----

const raw = JSON.parse(fs.readFileSync(blobsFile, 'utf8'));
const rows = (raw && typeof raw === 'object' && 'rows' in raw && raw.rows ? raw.rows : raw) ?? {};
const blobIds = Object.keys(rows);
const candidates = [];
for (const blobId of blobIds) {
  const row = rows[blobId];
  if (!row || typeof row !== 'object' || row.local_state === 'purged') continue;
  const parsed = parseBlobDataUrl(row.data_url);
  if (!parsed) continue;
  candidates.push({ blobId, row, bytes: parsed.bytes });
}

// ---- S3 client（凭证来自 env；SHIGUANG_BLOB_STORE 不影响本脚本——迁移目标永远是 s3） ----

let s3;
try {
  const config = readS3BlobStoreConfig(process.env);
  s3 = new S3BlobStore({
    ...config,
    prefix: normalizeBlobPrefix(valueOf('prefix') ?? config.prefix),
    timeoutMs: Number(valueOf('timeout-ms') ?? 60_000),
  });
} catch (err) {
  console.error(String(err instanceof Error ? err.message : err));
  return 1;
}

const provider = createWebCryptoSigV4Provider();
const sha256Of = (blobId) => /^blob:sha256:([0-9a-f]{64})$/.exec(blobId)?.[1] ?? null;

// ---- plan ----

let alreadyMigrated = 0;
let toMigrate = 0;
let invalid = 0;
let totalBytes = 0;
const plan = [];

for (const entry of candidates) {
  const key = s3.keyOf(entry.blobId);
  const expectedHex = sha256Of(entry.blobId);
  const actualHex = await provider.sha256Hex(entry.bytes);
  const hashOk = expectedHex === null || expectedHex === actualHex;
  if (!hashOk) invalid += 1;
  const exists = hashOk ? await s3.exists(entry.blobId).catch(() => false) : false;
  const remoteMatches =
    exists && expectedHex !== null
      ? (await s3
          .get(entry.blobId)
          .then(async (bytes) => (bytes ? await provider.sha256Hex(bytes) : ''))
          .catch(() => '')) === expectedHex
      : exists;
  if (remoteMatches) alreadyMigrated += 1;
  else {
    toMigrate += 1;
    totalBytes += entry.bytes.byteLength;
  }
  plan.push({ ...entry, key, remoteMatches, hashOk });
}

console.log(`blobs.json：${blobIds.length} 行，可迁移 ${candidates.length} 条`);
console.log(`  已在 S3（跳过）：${alreadyMigrated}，待迁移：${toMigrate}（共 ${totalBytes} 字节），sha256 不匹配：${invalid}`);
console.log(`S3 目标：${describe()}`);

function describe() {
  const info = s3.describe?.();
  return `${info.backend} endpoint=${info.endpoint} bucket=${info.bucket} prefix=${info.prefix}`;
}

if (!apply) {
  for (const entry of plan.filter((p) => !p.remoteMatches).slice(0, 20)) {
    console.log(`  [dry-run] ${entry.blobId} → ${entry.key} (${entry.bytes.byteLength} bytes)`);
  }
  if (toMigrate > 20) console.log(`  … 其余 ${toMigrate - 20} 条省略`);
  console.log('dry-run 结束：未写入任何数据。确认无误后加 --apply 执行。');
  return 0;
}

if (toMigrate === 0) {
  console.log('没有需要迁移的 blob。');
  if (!deleteLocal) return 0;
}

// ---- apply ----

const failed = [];
let migrated = 0;
for (const entry of plan.filter((p) => !p.remoteMatches && p.hashOk)) {
  try {
    await s3.put(entry.blobId, entry.bytes, entry.row.mime_type || 'application/octet-stream');
    const back = await s3.get(entry.blobId);
    const backHex = back ? await provider.sha256Hex(back) : '';
    const sourceHex = await provider.sha256Hex(entry.bytes);
    if (backHex !== sourceHex) throw new Error(`读回校验失败（远端 sha256=${backHex}，本地 sha256=${sourceHex}）`);
    migrated += 1;
    console.log(`  [migrated] ${entry.blobId} → ${entry.key}`);
  } catch (err) {
    failed.push({ blobId: entry.blobId, message: err instanceof Error ? err.message : String(err) });
    console.error(`  [FAILED] ${entry.blobId}: ${failed.at(-1).message}`);
  }
}

console.log(`迁移完成：成功 ${migrated}，跳过（已在）${alreadyMigrated}，失败 ${failed.length}，sha256 不匹配 ${invalid}。`);

// ---- delete local（二次确认） ----

if (deleteLocal && failed.length === 0 && migrated > 0) {
  if (process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = await new Promise((resolve) => rl.question('确认删除本地 base64（S3 已为唯一副本）？输入 YES 继续：', resolve));
    rl.close();
    if (answer.trim() !== 'YES') {
      console.log('未输入 YES，保留本地副本。S3 与本地为双份，可随时切回 local。');
      process.exit(0);
    }
  } else if (!hasFlag('yes')) {
    console.error('非交互环境删除本地需显式 --yes（与 --delete-local 同用）。保留本地副本。');
    return 0;
  }

  const backup = `${blobsFile}.bak-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  fs.copyFileSync(blobsFile, backup);
  for (const entry of plan) {
    if (!entry.hashOk) continue;
    const row = rows[entry.blobId];
    if (!row || row.local_state === 'purged') continue;
    delete row.data_url;
    row.local_state = 'remote_only';
  }
  // 保持 CollectionFile 外壳（若原始文件带 version/collection/saved_at）。
  const payload =
    raw && typeof raw === 'object' && 'rows' in raw && raw.rows
      ? { ...raw, saved_at: new Date().toISOString(), rows }
      : rows;
  fs.writeFileSync(blobsFile, `${JSON.stringify(payload, null, 2)}\n`);
  console.log('已删除本地 data_url（local_state → remote_only）；原文件备份在 ' + backup + '。');
  console.log('注意：S3 现在是唯一副本，请确认服务端读取正常后再清理备份。');
} else if (deleteLocal && (failed.length > 0 || migrated === 0)) {
  console.log('存在失败项或没有新迁移，跳过删除本地。');
}

return 0;
}

process.exitCode = await main();
