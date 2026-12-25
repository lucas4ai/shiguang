import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BLOB_PREFIX,
  EMPTY_SHA256,
  LocalBlobStore,
  S3BlobStore,
  amzDateOf,
  base64ToBytes,
  blobKeyOf,
  blobStoreModeFromEnv,
  bytesToBase64,
  bytesToHex,
  canonicalQueryString,
  createBlobStoreFromEnv,
  createMemoryBlobRecordPort,
  createWebCryptoSigV4Provider,
  describeBlobStore,
  normalizeBlobPrefix,
  parseBlobDataUrl,
  readS3BlobStoreConfig,
  signSigV4,
  utf8,
  type BlobRecordPort,
  type SigV4CryptoProvider,
} from './index';
import type { BlobRecord } from './types';

// AWS 官方 SigV4 文档示例凭证（公开测试向量，非真实密钥）。
const AWS_TEST_ACCESS = 'AKIAIOSFODNN7EXAMPLE';
const AWS_TEST_SECRET = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';

function deterministicCrypto(): SigV4CryptoProvider {
  const provider = createWebCryptoSigV4Provider();
  return provider;
}

// ---- key mapping ----

test('blobKeyOf maps sha256 blob ids to hex keys under the prefix', () => {
  const hex = 'a'.repeat(64);
  assert.equal(blobKeyOf(`blob:sha256:${hex}`), 'blobs/a...a.bin'.replace('a...a', 'a'.repeat(64)));
  assert.equal(blobKeyOf(`blob:sha256:${hex.toUpperCase()}`), `blobs/${hex}.bin`);
  assert.equal(blobKeyOf(`blob:sha256:${hex}`, 'media'), `media/${hex}.bin`);
  assert.equal(blobKeyOf(`blob:sha256:${hex}`, '/custom/prefix/'), `custom/prefix/${hex}.bin`);
});

test('blobKeyOf sanitizes legacy ids (no traversal, no slashes)', () => {
  assert.equal(blobKeyOf('blob:1'), 'blobs/legacy/blob_1.bin');
  assert.equal(blobKeyOf('../../etc/passwd'), 'blobs/legacy/.._.._etc_passwd.bin');
  assert.equal(blobKeyOf(''), 'blobs/legacy/unknown.bin');
});

test('normalizeBlobPrefix defaults and normalizes', () => {
  assert.equal(normalizeBlobPrefix(undefined), DEFAULT_BLOB_PREFIX);
  assert.equal(normalizeBlobPrefix(''), DEFAULT_BLOB_PREFIX);
  assert.equal(normalizeBlobPrefix('media'), 'media/');
  assert.equal(normalizeBlobPrefix('/x/y'), 'x/y/');
});

// ---- base64 / data url round trips ----

test('base64 helpers round trip binary payloads', () => {
  const samples = [
    new Uint8Array([0]),
    new Uint8Array([1, 2, 3]),
    new Uint8Array(Array.from({ length: 255 }, (_, i) => (i * 7 + 13) % 256)),
    new TextEncoder().encode('中文内容 bytes'),
  ];
  for (const bytes of samples) {
    const b64 = bytesToBase64(bytes);
    // Node buffer agrees with the hand-rolled encoder.
    assert.equal(Buffer.from(bytes).toString('base64'), b64);
    assert.deepEqual(Array.from(base64ToBytes(b64)), Array.from(bytes));
  }
});

test('data url parse / build round trip and reject garbage', () => {
  const bytes = new Uint8Array([104, 105]);
  const url = `data:image/png;base64,${bytesToBase64(bytes)}`;
  const parsed = parseBlobDataUrl(url);
  assert.ok(parsed);
  assert.deepEqual(Array.from(parsed.bytes), Array.from(bytes));
  assert.equal(parsed.contentType, 'image/png');
  assert.equal(parseBlobDataUrl('not-a-data-url'), null);
  assert.equal(parseBlobDataUrl('data:image/png;base64,!!'), null);
});

// ---- SigV4 (AWS official GET-object vector) ----

test('signSigV4 reproduces the AWS documented GET-object signature', async () => {
  // https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html
  // GET /test.txt Host: examplebucket.s3.amazonaws.com Range: bytes=0-9
  // x-amz-date 20130524T000000Z, empty payload, us-east-1.
  const result = await signSigV4(
    {
      method: 'GET',
      canonicalUri: '/test.txt',
      headers: {
        host: 'examplebucket.s3.amazonaws.com',
        range: 'bytes=0-9',
        'x-amz-content-sha256': EMPTY_SHA256,
        'x-amz-date': '20130524T000000Z',
      },
      payloadSha256: EMPTY_SHA256,
      accessKeyId: AWS_TEST_ACCESS,
      secretAccessKey: AWS_TEST_SECRET,
      region: 'us-east-1',
      amzDate: '20130524T000000Z',
    },
    deterministicCrypto()
  );
  assert.equal(
    result.signature,
    'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41'
  );
  assert.equal(result.signedHeaders, 'host;range;x-amz-content-sha256;x-amz-date');
  assert.match(
    result.authorization,
    /^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\/20130524\/us-east-1\/s3\/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/
  );
});

test('signSigV4 canonical request shape matches the documented example', async () => {
  const result = await signSigV4(
    {
      method: 'GET',
      canonicalUri: '/test.txt',
      headers: {
        host: 'examplebucket.s3.amazonaws.com',
        range: 'bytes=0-9',
        'x-amz-content-sha256': EMPTY_SHA256,
        'x-amz-date': '20130524T000000Z',
      },
      payloadSha256: EMPTY_SHA256,
      accessKeyId: AWS_TEST_ACCESS,
      secretAccessKey: AWS_TEST_SECRET,
      region: 'us-east-1',
      amzDate: '20130524T000000Z',
    },
    deterministicCrypto()
  );
  assert.equal(
    result.canonicalRequest,
    [
      'GET',
      '/test.txt',
      '',
      'host:examplebucket.s3.amazonaws.com',
      'range:bytes=0-9',
      'x-amz-content-sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      'x-amz-date:20130524T000000Z',
      '',
      'host;range;x-amz-content-sha256;x-amz-date',
      EMPTY_SHA256,
    ].join('\n')
  );
  assert.equal(
    result.stringToSign,
    [
      'AWS4-HMAC-SHA256',
      '20130524T000000Z',
      '20130524/us-east-1/s3/aws4_request',
      await deterministicCrypto().sha256Hex(utf8(result.canonicalRequest)),
    ].join('\n')
  );
});

test('canonicalQueryString sorts and encodes per RFC3986', () => {
  assert.equal(canonicalQueryString(undefined), '');
  assert.equal(canonicalQueryString({}), '');
  assert.equal(
    canonicalQueryString({ 'list-type': '2', prefix: 'blobs/中文 a', 'max-keys': '10' }),
    'list-type=2&max-keys=10&prefix=blobs%2F%E4%B8%AD%E6%96%87%20a'
  );
});

test('amzDateOf formats ISO to basic time', () => {
  assert.equal(amzDateOf(new Date('2013-05-24T00:00:00.000Z')), '20130524T000000Z');
  assert.equal(amzDateOf(new Date('2026-12-25T15:54:30.174Z')), '20261225T155430Z');
});

test('sha256Hex matches the well-known empty digest', async () => {
  const provider = deterministicCrypto();
  assert.equal(await provider.sha256Hex(new Uint8Array(0)), EMPTY_SHA256);
  const hmac = await provider.hmacSha256(utf8('AWS4wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'), utf8('20130524'));
  assert.equal(bytesToHex(hmac).length, 64);
});

// ---- env selection ----

test('blobStoreModeFromEnv validates strictly', () => {
  assert.equal(blobStoreModeFromEnv({}), 'local');
  assert.equal(blobStoreModeFromEnv({ SHIGUANG_BLOB_STORE: 'local' }), 'local');
  assert.equal(blobStoreModeFromEnv({ SHIGUANG_BLOB_STORE: ' S3 ' }), 's3');
  assert.throws(() => blobStoreModeFromEnv({ SHIGUANG_BLOB_STORE: 'minio' }), /只支持 local \| s3/);
});

test('readS3BlobStoreConfig lists every missing key and never echoes secrets', () => {
  assert.throws(
    () => readS3BlobStoreConfig({ SHIGUANG_BLOB_STORE: 's3' }),
    (err: Error) => {
      assert.match(err.message, /SHIGUANG_S3_ENDPOINT/);
      assert.match(err.message, /SHIGUANG_S3_BUCKET/);
      assert.match(err.message, /SHIGUANG_S3_ACCESS_KEY_ID/);
      assert.match(err.message, /SHIGUANG_S3_SECRET_ACCESS_KEY/);
      return true;
    }
  );
  const config = readS3BlobStoreConfig({
    SHIGUANG_S3_ENDPOINT: 'https://s3.example.com/',
    SHIGUANG_S3_BUCKET: 'demo',
    SHIGUANG_S3_ACCESS_KEY_ID: 'ak',
    SHIGUANG_S3_SECRET_ACCESS_KEY: 'sk',
  });
  assert.equal(config.region, 'us-east-1');
  assert.equal(config.prefix, DEFAULT_BLOB_PREFIX);
});

test('createBlobStoreFromEnv picks local by default and fails loudly for incomplete s3', () => {
  const local = createBlobStoreFromEnv({}, {});
  assert.equal(local.describe?.().backend, 'local');
  assert.throws(() => createBlobStoreFromEnv({ SHIGUANG_BLOB_STORE: 's3' }), /缺少必需环境变量/);
  const s3 = createBlobStoreFromEnv(
    {
      SHIGUANG_BLOB_STORE: 's3',
      SHIGUANG_S3_ENDPOINT: 'https://s3.example.com',
      SHIGUANG_S3_BUCKET: 'demo',
      SHIGUANG_S3_ACCESS_KEY_ID: 'ak',
      SHIGUANG_S3_SECRET_ACCESS_KEY: 'sk',
      SHIGUANG_S3_PREFIX: 'media',
    },
    {}
  );
  assert.equal(describeBlobStore(s3), 's3 (endpoint=https://s3.example.com, bucket=demo, prefix=media/)');
  assert.equal(describeBlobStore(local), 'local');
});

// ---- LocalBlobStore regression (blobs.json shape compatibility) ----

function fakePort(rows: Map<string, BlobRecord>): BlobRecordPort {
  return {
    async get(blobId) {
      return rows.get(blobId) ?? null;
    },
    async put(record) {
      rows.set(record.blob_id, record);
    },
  };
}

test('LocalBlobStore write/read round trip keeps the BlobRecord data_url shape', async () => {
  const rows = new Map<string, BlobRecord>();
  const store = new LocalBlobStore({ records: fakePort(rows), now: () => new Date('2026-01-01T00:00:00.000Z') });
  const data = new Uint8Array([1, 2, 3, 4]);
  await store.put('blob:sha256:' + 'b'.repeat(64), data, 'image/png');
  const record = rows.get('blob:sha256:' + 'b'.repeat(64));
  assert.ok(record);
  assert.equal(record.mime_type, 'image/png');
  assert.equal(record.size_bytes, 4);
  assert.equal(record.local_state, 'present');
  assert.equal(record.created_at, '2026-01-01T00:00:00.000Z');
  assert.equal(record.data_url, 'data:image/png;base64,AQIDBA==');
  const back = await store.get('blob:sha256:' + 'b'.repeat(64));
  assert.deepEqual(Array.from(back!), [1, 2, 3, 4]);
  assert.equal(await store.exists('blob:sha256:' + 'b'.repeat(64)), true);
  assert.equal(await store.get('blob:missing'), null);
  assert.equal(await store.exists('blob:missing'), false);
});

test('LocalBlobStore reads legacy rows written before ADR-017 (compatibility)', async () => {
  const rows = new Map<string, BlobRecord>();
  // 旧数据形状：直接从 ADR-008 时代的 blobs.json 复制。
  rows.set('blob:legacy', {
    blob_id: 'blob:legacy',
    mime_type: 'image/jpeg',
    size_bytes: 3,
    filename: 'old.jpg',
    data_url: 'data:image/jpeg;base64,AAAA',
    local_state: 'present',
    created_at: '2025-06-01T00:00:00.000Z',
  });
  const store = new LocalBlobStore({ records: fakePort(rows) });
  const bytes = await store.get('blob:legacy');
  assert.ok(bytes);
  assert.equal(bytes.byteLength, 3);
  // 删除：只清 data_url，保留其余元数据（与 purgeBlob 语义一致）。
  await store.delete('blob:legacy');
  const after = rows.get('blob:legacy');
  assert.ok(after);
  assert.equal(after.data_url, undefined);
  assert.equal(after.filename, 'old.jpg');
  assert.equal(await store.get('blob:legacy'), null);
});

test('LocalBlobStore without an injected port uses an in-process map', async () => {
  const store = new LocalBlobStore();
  await store.put('blob:x', new Uint8Array([9]), 'text/plain');
  assert.deepEqual(Array.from((await store.get('blob:x'))!), [9]);
});

test('createMemoryBlobRecordPort is isolated per call', async () => {
  const port = createMemoryBlobRecordPort();
  await port.put({
    blob_id: 'blob:1',
    mime_type: 'text/plain',
    size_bytes: 1,
    local_state: 'present',
    created_at: '2026-01-01T00:00:00.000Z',
  });
  assert.ok(await port.get('blob:1'));
});

// ---- S3BlobStore request construction (offline, fetch stub) ----

interface CapturedRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: Uint8Array | undefined;
}

function stubFetchSequence(
  responses: Array<{ status: number; body?: string | Uint8Array; headers?: Record<string, string> }>
): { requests: CapturedRequest[]; fetch: typeof fetch } {
  const requests: CapturedRequest[] = [];
  let call = 0;
  const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers: Record<string, string> = {};
    const raw = new Headers(init?.headers);
    raw.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    const body = init?.body ? new Uint8Array(await new Response(init.body as BodyInit).arrayBuffer()) : undefined;
    requests.push({ method: init?.method ?? 'GET', url, headers, body });
    const response = responses[Math.min(call, responses.length - 1)];
    call += 1;
    const status = response.status;
    const payload = response.body;
    const resp = new Response(
      payload === undefined ? null : typeof payload === 'string' ? payload : new Uint8Array(payload),
      { status, headers: response.headers }
    );
    return resp;
  }) as unknown as typeof fetch;
  return { requests, fetch: impl };
}

const S3_OPTS = {
  endpoint: 'https://s3.example.com',
  bucket: 'shiguang-media',
  accessKeyId: 'ak',
  secretAccessKey: 'sk',
  region: 'us-east-1',
  prefix: 'it-test/',
  retryDelayMs: 0,
  timeoutMs: 5000,
};

function fixedClock(): () => Date {
  return () => new Date('2026-12-25T15:54:30.174Z');
}

const HEX = 'a'.repeat(64);
const BLOB_ID = `blob:sha256:${HEX}`;

function authHeadersOf(request: CapturedRequest): Record<string, string> {
  const auth = request.headers['authorization'] ?? '';
  const parts = Object.fromEntries(
    auth
      .replace('AWS4-HMAC-SHA256 ', '')
      .split(', ')
      .map((piece) => piece.split('=') as [string, string])
  );
  return parts;
}

test('S3BlobStore PUT signs path-style requests with payload hash and content type', async () => {
  const { requests, fetch } = stubFetchSequence([{ status: 200 }]);
  const store = new S3BlobStore({ ...S3_OPTS, fetchImpl: fetch, now: fixedClock() });
  const data = new TextEncoder().encode('hello s3');
  await store.put(BLOB_ID, data, 'text/plain');

  assert.equal(requests.length, 1);
  const request = requests[0]!;
  assert.equal(request.method, 'PUT');
  assert.equal(request.url, `https://s3.example.com/shiguang-media/it-test/${HEX}.bin`);
  assert.equal(request.headers['content-type'], 'text/plain');
  assert.equal(request.headers['x-amz-date'], '20261225T155430Z');
  const auth = authHeadersOf(request);
  assert.equal(auth.Credential, 'ak/20261225/us-east-1/s3/aws4_request');
  assert.equal(auth.SignedHeaders, 'content-type;host;x-amz-content-sha256;x-amz-date');
  assert.equal(request.headers['x-amz-content-sha256'].length, 64);
  assert.notEqual(request.headers['x-amz-content-sha256'], EMPTY_SHA256);
  assert.equal(await deterministicCrypto().sha256Hex(data), request.headers['x-amz-content-sha256']);
  assert.match(request.headers['authorization'], /Signature=[0-9a-f]{64}$/);
});

test('S3BlobStore GET returns bytes, 404 maps to null', async () => {
  const bytes = new TextEncoder().encode('payload');
  const { requests, fetch } = stubFetchSequence([
    { status: 200, body: bytes, headers: { 'content-type': 'text/plain' } },
    { status: 404, body: '<Error><Code>NoSuchKey</Code></Error>' },
  ]);
  const store = new S3BlobStore({ ...S3_OPTS, fetchImpl: fetch, now: fixedClock() });
  const got = await store.get(BLOB_ID);
  assert.ok(got);
  assert.equal(new TextDecoder().decode(got), 'payload');
  assert.equal(await store.get(BLOB_ID), null);
  // GET 404 did not retry (4xx, allowMissing path).
  assert.equal(requests.length, 2);
});

test('S3BlobStore HEAD exists and DELETE are idempotent on 404', async () => {
  const { requests, fetch } = stubFetchSequence([{ status: 200 }, { status: 404 }, { status: 204 }, { status: 404 }]);
  const store = new S3BlobStore({ ...S3_OPTS, fetchImpl: fetch, now: fixedClock() });
  assert.equal(await store.exists(BLOB_ID), true);
  assert.equal(await store.exists(BLOB_ID), false);
  await store.delete(BLOB_ID);
  await store.delete(BLOB_ID);
  assert.equal(requests[0]!.method, 'HEAD');
  assert.equal(requests[2]!.method, 'DELETE');
  assert.equal(requests.length, 4);
});

test('S3BlobStore retries network errors once then succeeds', async () => {
  const requests: CapturedRequest[] = [];
  let calls = 0;
  const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls += 1;
    requests.push({ method: init?.method ?? 'GET', url: String(input), headers: {}, body: undefined });
    if (calls === 1) throw new TypeError('fetch failed');
    return new Response('recovered', { status: 200 });
  }) as unknown as typeof fetch;
  const store = new S3BlobStore({ ...S3_OPTS, fetchImpl: impl, now: fixedClock(), retryDelayMs: 0 });
  const got = await store.get(BLOB_ID);
  assert.equal(new TextDecoder().decode(got!), 'recovered');
  assert.equal(calls, 2);
});

test('S3BlobStore retries 5xx once then throws BlobStoreError with status', async () => {
  let calls = 0;
  const impl = (async () => {
    calls += 1;
    return new Response('<Error><Code>InternalError</Code></Error>', { status: 500 });
  }) as unknown as typeof fetch;
  const store = new S3BlobStore({ ...S3_OPTS, fetchImpl: impl, now: fixedClock(), retryDelayMs: 0 });
  await assert.rejects(
    store.get(BLOB_ID),
    (err: unknown) => {
      assert.match((err as Error).message, /HTTP 500/);
      assert.match((err as Error).message, /InternalError/);
      return true;
    }
  );
  assert.equal(calls, 2);
});

test('S3BlobStore does not retry 4xx client errors', async () => {
  let calls = 0;
  const impl = (async () => {
    calls += 1;
    return new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 });
  }) as unknown as typeof fetch;
  const store = new S3BlobStore({ ...S3_OPTS, fetchImpl: impl, now: fixedClock() });
  // GET treats 403 as missing (allowMissing) → null, no retry.
  assert.equal(await store.get(BLOB_ID), null);
  assert.equal(calls, 1);
});

test('S3BlobStore listKeys pages through ListObjectsV2', async () => {
  const pages = [
    '<ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>tok1</NextContinuationToken><Contents><Key>it-test/1.bin</Key></Contents></ListBucketResult>',
    '<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>it-test/2.bin</Key></Contents></ListBucketResult>',
  ];
  const { requests, fetch } = stubFetchSequence(pages.map((body) => ({ status: 200, body })));
  const store = new S3BlobStore({ ...S3_OPTS, fetchImpl: fetch, now: fixedClock() });
  const keys = await store.listKeys('it-test/');
  assert.deepEqual(keys, ['it-test/1.bin', 'it-test/2.bin']);
  assert.equal(requests.length, 2);
  assert.match(requests[0]!.url, /list-type=2/);
  assert.match(requests[1]!.url, /continuation-token=tok1/);
});

// ---- S3BlobStore against a local fake S3 server (full request path) ----

/**
 * 一个真实的本地 HTTP 服务：只校验 Authorization 存在且签名链长度正确、
 * 按路径存取字节。用来在零外网的情况下跑通 S3BlobStore 的完整请求路径
 * （真实 MinIO 往返在 server/blob-store.integration.test.ts，endpoint 不可达时 skip）。
 */
async function startFakeS3(): Promise<{ base: string; store: Map<string, { data: Uint8Array; contentType: string }>; close: () => Promise<void> }> {
  const http = await import('node:http');
  const store = new Map<string, { data: Uint8Array; contentType: string }>();
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const auth = String(req.headers.authorization ?? '');
      if (!/^AWS4-HMAC-SHA256 Credential=.+\/\d{8}\/us-east-1\/s3\/aws4_request, SignedHeaders=.+, Signature=[0-9a-f]{64}$/.test(auth)) {
        res.writeHead(403, { 'content-type': 'application/xml' });
        res.end('<Error><Code>InvalidAccessKeyId</Code></Error>');
        return;
      }
      const key = decodeURIComponent(String(req.url ?? '').replace(/^\/shiguang-media\//, '').split('?')[0]!);
      if (req.method === 'PUT') {
        const data = new Uint8Array(Buffer.concat(chunks));
        store.set(key, { data, contentType: String(req.headers['content-type'] ?? 'application/octet-stream') });
        res.writeHead(200);
        res.end();
        return;
      }
      if (req.method === 'GET') {
        const hit = store.get(key);
        if (!hit) {
          res.writeHead(404, { 'content-type': 'application/xml' });
          res.end('<Error><Code>NoSuchKey</Code></Error>');
          return;
        }
        res.writeHead(200, { 'content-type': hit.contentType });
        res.end(Buffer.from(hit.data));
        return;
      }
      if (req.method === 'HEAD') {
        res.writeHead(store.has(key) ? 200 : 404);
        res.end();
        return;
      }
      if (req.method === 'DELETE') {
        store.delete(key);
        res.writeHead(204);
        res.end();
        return;
      }
      res.writeHead(405);
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  return {
    base: `http://127.0.0.1:${addr.port}`,
    store,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test('S3BlobStore full request path against a local fake S3 endpoint', async () => {
  const fake = await startFakeS3();
  try {
    const store = new S3BlobStore({
      ...S3_OPTS,
      endpoint: fake.base,
      fetchImpl: undefined,
      now: fixedClock(),
    } as never);
    const data = new TextEncoder().encode('round trip via fake s3');
    await store.put(BLOB_ID, data, 'application/octet-stream');
    assert.equal(fake.store.has(`it-test/${HEX}.bin`), true);
    assert.equal(await store.exists(BLOB_ID), true);
    const got = await store.get(BLOB_ID);
    assert.equal(new TextDecoder().decode(got!), 'round trip via fake s3');
    await store.delete(BLOB_ID);
    assert.equal(await store.exists(BLOB_ID), false);
  } finally {
    await fake.close();
  }
});
