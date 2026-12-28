import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  S3BlobStore,
  bytesToHex,
  createWebCryptoSigV4Provider,
  describeBlobStore,
  type BlobStoreEnv,
} from '../../packages/core/src/index';
import { ServerRepository, createStoreBlobRecordPort } from './engine';
import { PersistentStore } from './store';

/**
 * ADR-017 真机集成测试：S3BlobStore + ServerRepository 直连真实 MinIO
 * （endpoint 见 SHIGUANG_S3_ENDPOINT）。**不 mock**：endpoint 不可达或凭证
 * 缺失时整文件 skip（node:test 的 `test.skip` 语义），CI / 离线环境零影响。
 *
 * 凭证来源：进程 env 优先；缺失时尝试 dotenv.parse 主仓 .env
 * （`SHIGUANG_MAIN_ENV` 可覆盖，默认 E:/Project/OPC/shiguang/.env，该文件
 * gitignored，绝不提交）。所有对象写在 `it-test/` 前缀下，测试结束清理。
 */

const IT_PREFIX = 'it-test/';

interface S3TestConfig {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
}

function loadMainEnv(): Record<string, string> {
  const file = process.env.SHIGUANG_MAIN_ENV ?? 'E:/Project/OPC/shiguang/.env';
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const parsed: Record<string, string> = {};
    for (const line of raw.split(/\r?\n/)) {
      const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
      if (!match || line.trim().startsWith('#')) continue;
      parsed[match[1]!] = match[2]!.replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
    }
    return parsed;
  } catch {
    return {};
  }
}

function resolveS3Config(): S3TestConfig | null {
  const main = loadMainEnv();
  const env: BlobStoreEnv = { ...main, ...process.env };
  const endpoint = (env.SHIGUANG_S3_ENDPOINT ?? '').trim();
  const bucket = (env.SHIGUANG_S3_BUCKET ?? '').trim();
  const accessKeyId = (env.SHIGUANG_S3_ACCESS_KEY_ID ?? '').trim();
  const secretAccessKey = (env.SHIGUANG_S3_SECRET_ACCESS_KEY ?? '').trim();
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  return {
    endpoint,
    bucket,
    accessKeyId,
    secretAccessKey,
    region: (env.SHIGUANG_S3_REGION ?? '').trim() || 'us-east-1',
  };
}

const config = resolveS3Config();

async function endpointReachable(endpoint: string, bucket: string, accessKeyId: string, secretAccessKey: string, region: string): Promise<boolean> {
  try {
    // 用一次真实的 ListObjectsV2（max-keys=1）探测连通性 + 凭证有效性。
    const store = new S3BlobStore({ endpoint, bucket, accessKeyId, secretAccessKey, region, timeoutMs: 10_000, maxAttempts: 1 });
    await store.listKeys(IT_PREFIX);
    return true;
  } catch {
    return false;
  }
}

const shouldRun =
  config !== null &&
  (await endpointReachable(
    config.endpoint,
    config.bucket,
    config.accessKeyId,
    config.secretAccessKey,
    config.region
  ));

const options = { skip: shouldRun ? false : `S3 endpoint 不可达或 SHIGUANG_S3_* 凭证缺失，真机集成测试跳过。` } as const;

function makeStore(): S3BlobStore {
  if (!config) throw new Error('unreachable: makeStore is only called when config exists');
  return new S3BlobStore({
    ...config,
    prefix: IT_PREFIX,
    timeoutMs: 30_000,
  });
}

function makeRepo(store: S3BlobStore, dir: string): ServerRepository {
  const persistent = new PersistentStore({ dataDir: dir, debounceMs: 5 });
  return new ServerRepository(persistent, { blobStore: store });
}

const HEX_A = 'c'.repeat(64);
const BLOB_ID = `blob:sha256:${HEX_A}`;

async function cleanup(store: S3BlobStore, repo?: ServerRepository): Promise<void> {
  try {
    for (const key of await store.listKeys(IT_PREFIX)) {
      const hex = /it-test\/([0-9a-f]{64})\.bin$/.exec(key)?.[1];
      if (!hex) continue;
      await store.delete(`blob:sha256:${hex}`);
    }
    if (repo) {
      for (const row of await repo.listBlobs()) {
        await repo.purgeBlob(row.blob_id);
      }
    }
  } catch {
    // cleanup best effort
  }
}

test('S3BlobStore real MinIO round trip: put / exists / get / delete (sha256 verified)', options, async () => {
  const store = makeStore();
  try {
    const payload = new TextEncoder().encode('shiguang ADR-017 real MinIO round trip 中文内容');
    await store.put(BLOB_ID, payload, 'text/plain');

    assert.equal(await store.exists(BLOB_ID), true);
    const keys = await store.listKeys(IT_PREFIX);
    assert.ok(keys.includes(`it-test/${HEX_A}.bin`), `expected key in list: ${keys.join(', ')}`);

    const got = await store.get(BLOB_ID);
    assert.ok(got);
    assert.equal(new TextDecoder().decode(got), new TextDecoder().decode(payload));
    // sha256 往返校验：读回内容与写入内容逐字节一致
    const provider = createWebCryptoSigV4Provider();
    assert.equal(await provider.sha256Hex(got), await provider.sha256Hex(payload));

    await store.delete(BLOB_ID);
    assert.equal(await store.exists(BLOB_ID), false);
    assert.equal(await store.get(BLOB_ID), null);
  } finally {
    await cleanup(store);
  }
});

test('ServerRepository over S3: putBlob writes remote_only row + getBlob refills data_url + purge deletes both', options, async () => {
  const store = makeStore();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-s3-repo-'));
  const repo = makeRepo(store, dir);
  try {
    const payload = new TextEncoder().encode('repo-level s3 blob payload');
    const dataUrl = `data:text/plain;base64,${Buffer.from(payload).toString('base64')}`;
    const record = {
      blob_id: BLOB_ID,
      mime_type: 'text/plain',
      size_bytes: payload.byteLength,
      filename: 'it-test.txt',
      data_url: dataUrl,
      local_state: 'present' as const,
      created_at: new Date().toISOString(),
    };
    await repo.putBlob(record);

    // s3 模式：行内不保留 base64（JSON 只有元数据），二进制进对象存储。
    const row = await repo.getBlob(BLOB_ID);
    assert.ok(row);
    assert.equal(row.local_state, 'remote_only');
    assert.equal(row.filename, 'it-test.txt');
    assert.equal(row.size_bytes, payload.byteLength);

    // getBlob 按需回填 data_url（服务端代理拉取，前端形状不变）。
    const refilled = await repo.getBlob(BLOB_ID);
    assert.ok(refilled?.data_url);
    assert.ok(refilled.data_url.startsWith('data:text/plain;base64,'));
    assert.equal(
      bytesToHex(new TextEncoder().encode(new TextDecoder().decode(await repo.getBlobBytesWithFallback(BLOB_ID).then((r) => r!.bytes)))),
      bytesToHex(payload)
    );

    // 路由往返（真实 Express app + /api/repo/blobs）。
    const { createApp } = await import('../ai/app');
    const server = http.createServer(createApp({ repository: repo }));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');
      const base = `http://127.0.0.1:${addr.port}`;
      const meta = await fetch(`${base}/api/repo/blobs/${encodeURIComponent(BLOB_ID)}`);
      assert.equal(meta.status, 200);
      const metaJson = (await meta.json()) as { size_bytes: number; local_state: string };
      assert.equal(metaJson.size_bytes, payload.byteLength);

      const raw = await fetch(`${base}/api/repo/blobs/${encodeURIComponent(BLOB_ID)}/raw`);
      assert.equal(raw.status, 200);
      assert.match(raw.headers.get('content-type') ?? '', /text\/plain/);
      assert.equal(raw.headers.get('x-blob-source'), 'blob_store');
      const rawBytes = new Uint8Array(await raw.arrayBuffer());
      assert.equal(new TextDecoder().decode(rawBytes), 'repo-level s3 blob payload');

      const purge = await fetch(`${base}/api/repo/blobs/${encodeURIComponent(BLOB_ID)}/purge`, { method: 'POST' });
      assert.equal(purge.status, 200);
      const afterPurge = await fetch(`${base}/api/repo/blobs/${encodeURIComponent(BLOB_ID)}`);
      assert.equal(afterPurge.status, 200);
      const purged = (await afterPurge.json()) as { local_state: string; data_url?: string };
      assert.equal(purged.local_state, 'purged');
      assert.equal(purged.data_url, undefined);
      const rawAfter = await fetch(`${base}/api/repo/blobs/${encodeURIComponent(BLOB_ID)}/raw`);
      assert.equal(rawAfter.status, 404);
      assert.equal(await store.exists(BLOB_ID), false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  } finally {
    await cleanup(store, repo);
    await repo.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('describeBlobStore prints endpoint/bucket/prefix without secrets', options, async () => {
  const store = makeStore();
  const described = describeBlobStore(store);
  assert.match(described, /endpoint=https:\/\//);
  assert.match(described, /bucket=shiguang-media|bucket=[a-z0-9-]+/);
  assert.match(described, /prefix=it-test\//);
  assert.doesNotMatch(described, new RegExp(config!.secretAccessKey.slice(0, 4)));
  void createStoreBlobRecordPort; // referenced for parity with engine wiring
});
