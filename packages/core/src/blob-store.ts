/**
 * Blob 二进制存储（ADR-017）。
 *
 * 这一层只管「二进制字节」，不碰 `BlobRecord` 的业务语义：
 *
 * - `BlobStore`：`put / get / delete / exists` 四个基本操作，key 由
 *   `blobKeyOf(blob_id, prefix)` 从 `blob:sha256:<hex>` 直接映射；
 * - `LocalBlobStore`：沿用现状——二进制以 base64 `data_url` 存在
 *   `SHIGUANG_DATA_DIR/blobs.json` 的同一行里（零新文件、零新格式）；
 * - `S3BlobStore`：手写 AWS SigV4（零 npm 依赖），path-style 寻址，
 *   只实现 PUT / GET / DELETE / HEAD object（+ 可选 ListObjectsV2）；
 * - `createBlobStoreFromEnv`：按 `SHIGUANG_BLOB_STORE=local|s3` 选实现，
 *   s3 缺少必需 env 时抛出可读错误（启动即失败，不留半残状态）。
 *
 * **为什么用 WebCrypto 而不是 `node:crypto`**：`packages/core` 会被浏览器
 * 打包（`src/**` 直接 import `@shiguang/core`），顶层 `import 'node:crypto'`
 * 会让 `vite build` 外置化并在运行时炸掉。`globalThis.crypto.subtle` 在
 * Node 20+ 与浏览器里都是标准能力，同样是零依赖，因此这里用 WebCrypto
 * 抽象（`SigV4CryptoProvider`），调用方也可以注入自己的实现做确定性测试。
 * 该取舍记录在 `docs/adr/017-s3-blob-store.md` §3。
 */

import type { BlobRecord } from './types';

/** 二进制存储后端（与仓储层的 `BlobRecordStore` 不是一回事，见 ADR-017 §2）。 */
export interface BlobStore {
  /** 写入（覆盖）一个 blob 的二进制。 */
  put(blobId: string, data: Uint8Array, contentType: string): Promise<void>;
  /** 读回二进制；不存在返回 null。 */
  get(blobId: string): Promise<Uint8Array | null>;
  /** 删除二进制；不存在视为成功（幂等）。 */
  delete(blobId: string): Promise<void>;
  /** 二进制是否存在（S3 走 HEAD，不打全量下载）。 */
  exists(blobId: string): Promise<boolean>;
  /** 运维自述信息（启动日志 / health 用，**绝不含密钥**）。 */
  describe?(): BlobStoreInfo;
}

export interface BlobStoreInfo {
  backend: 'local' | 's3';
  endpoint?: string;
  bucket?: string;
  prefix?: string;
}

export const DEFAULT_BLOB_PREFIX = 'blobs/';

/** s3 模式必需的环境变量（缺一个就在启动时报错，见 `createBlobStoreFromEnv`）。 */
export const S3_REQUIRED_ENV_KEYS = [
  'SHIGUANG_S3_ENDPOINT',
  'SHIGUANG_S3_BUCKET',
  'SHIGUANG_S3_ACCESS_KEY_ID',
  'SHIGUANG_S3_SECRET_ACCESS_KEY',
] as const;

export const S3_DEFAULT_REGION = 'us-east-1';

export type BlobStoreMode = 'local' | 's3';

export type BlobStoreEnv = Record<string, string | undefined>;

/** `SHIGUANG_BLOB_STORE` 的解析结果；非法值直接报错，绝不静默降级。 */
export function blobStoreModeFromEnv(env: BlobStoreEnv): BlobStoreMode {
  const raw = (env.SHIGUANG_BLOB_STORE ?? '').trim().toLowerCase();
  if (!raw || raw === 'local') return 'local';
  if (raw === 's3') return 's3';
  throw new Error(
    `SHIGUANG_BLOB_STORE 取值非法：${env.SHIGUANG_BLOB_STORE}（只支持 local | s3，留空等于 local）。`
  );
}

export function normalizeBlobPrefix(prefix?: string | null): string {
  const raw = (prefix ?? '').trim();
  if (!raw) return DEFAULT_BLOB_PREFIX;
  const trimmed = raw.replace(/^\/+/, '');
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

/**
 * `blob:sha256:<hex>` → `{prefix}{hex}.bin`（prefix 默认 `blobs/`）。
 *
 * 非 sha256 形状的历史 / 测试 id（如 `blob:1`）退化为
 * `{prefix}legacy/{safe}.bin`：`safe` 只保留 `[A-Za-z0-9._-]`，因此不可能
 * 出现 `..` 或 `/` 造成的路径穿越。
 */
export function blobKeyOf(blobId: string, prefix: string = DEFAULT_BLOB_PREFIX): string {
  const normalizedPrefix = normalizeBlobPrefix(prefix);
  const id = (blobId ?? '').trim();
  const sha = /^blob:sha256:([0-9a-fA-F]{64})$/.exec(id);
  if (sha) return `${normalizedPrefix}${sha[1]!.toLowerCase()}.bin`;
  const safe = id.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'unknown';
  return `${normalizedPrefix}legacy/${safe}.bin`;
}

// ---- base64 / data URL（零依赖、Node 与浏览器同一实现） --------------------

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP: Record<string, number> = (() => {
  const table: Record<string, number> = {};
  for (let i = 0; i < BASE64_ALPHABET.length; i += 1) table[BASE64_ALPHABET[i]!] = i;
  return table;
})();

interface NodeBufferShim {
  from(
    input: ArrayBuffer | ArrayBufferView | string,
    encodingOrOffset?: string | number,
    length?: number
  ): {
    buffer: ArrayBufferLike;
    byteOffset: number;
    byteLength: number;
    toString(encoding?: string): string;
  };
}

function getNodeBuffer(): NodeBufferShim | undefined {
  return (globalThis as { Buffer?: NodeBufferShim }).Buffer;
}

export function bytesToBase64(bytes: Uint8Array): string {
  // Node 22 path: native base64 avoids O(n) JS string-concat overhead and
  // keeps 24MB raw uploads from blowing the heap (F-03). Browser falls back
  // to the zero-dependency chunked encoder below.
  const nodeBuffer = getNodeBuffer();
  if (nodeBuffer) {
    return nodeBuffer
      .from(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength)
      .toString('base64');
  }
  const chunks: string[] = [];
  let chunk = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i]!;
    const hasB1 = i + 1 < bytes.length;
    const hasB2 = i + 2 < bytes.length;
    const b1 = hasB1 ? bytes[i + 1]! : 0;
    const b2 = hasB2 ? bytes[i + 2]! : 0;
    chunk +=
      BASE64_ALPHABET[b0 >> 2] +
      BASE64_ALPHABET[((b0 & 0x03) << 4) | (b1 >> 4)] +
      (hasB1 ? BASE64_ALPHABET[((b1 & 0x0f) << 2) | (b2 >> 6)] : '=') +
      (hasB2 ? BASE64_ALPHABET[b2 & 0x3f] : '=');
    if (chunk.length >= 8192) {
      chunks.push(chunk);
      chunk = '';
    }
  }
  if (chunk) chunks.push(chunk);
  return chunks.join('');
}

export function base64ToBytes(base64: string): Uint8Array {
  const clean = (base64 ?? '').replace(/[\s=]+/g, '');
  const nodeBuffer = getNodeBuffer();
  if (nodeBuffer) {
    const buf = nodeBuffer.from(clean, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let length = 0;
  let buffer = 0;
  let bits = 0;
  for (const ch of clean) {
    const value = BASE64_LOOKUP[ch];
    if (value === undefined) continue;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[length] = (buffer >> bits) & 0xff;
      length += 1;
    }
  }
  return length === out.length ? out : out.subarray(0, length);
}

/** `data:<mime>;base64,<payload>`（现有 `BlobRecord.data_url` 契约）。 */
export function toBlobDataUrl(bytes: Uint8Array, contentType?: string | null): string {
  const mime = (contentType ?? '').trim() || 'application/octet-stream';
  return `data:${mime};base64,${bytesToBase64(bytes)}`;
}

/** 解析 `data:` URL；不是 base64 data URL 时返回 null。 */
export function parseBlobDataUrl(
  dataUrl: string | null | undefined
): { bytes: Uint8Array; contentType: string } | null {
  if (typeof dataUrl !== 'string') return null;
  const match = /^data:([^;,]*)(?:;[^,]*)?;base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const bytes = base64ToBytes(match[2]!);
  if (bytes.length === 0) return null;
  return { bytes, contentType: match[1] || 'application/octet-stream' };
}

// ---- LocalBlobStore ---------------------------------------------------------

/**
 * `LocalBlobStore` 只需要「按 id 读写一条 `BlobRecord`」，服务端用
 * `PersistentStore` 的 `blobs` 集合实现它（`createStoreBlobRecordPort`）。
 * 把这一层抽象出来，core 就不需要知道磁盘 / IndexedDB 的细节。
 */
export interface BlobRecordPort {
  get(blobId: string): Promise<BlobRecord | null>;
  put(record: BlobRecord): Promise<void>;
}

/** 进程内 Map 版端口：只适合测试 / CLI 探测，服务端必须注入持久化端口。 */
export function createMemoryBlobRecordPort(): BlobRecordPort {
  const rows = new Map<string, BlobRecord>();
  return {
    async get(blobId) {
      return rows.get(blobId) ?? null;
    },
    async put(record) {
      rows.set(record.blob_id, record);
    },
  };
}

export interface LocalBlobStoreOptions {
  records?: BlobRecordPort;
  /** 覆盖时钟（测试用；缺省用当前时间，`created_at` 取 ISO 字符串）。 */
  now?: () => Date;
}

/**
 * 本地实现：二进制仍是 `BlobRecord.data_url` 里的 base64，落在
 * `SHIGUANG_DATA_DIR/blobs.json` —— 与 ADR-008 阶段 1 的数据形状完全一致，
 * 升级不需要迁移旧数据（旧行 `get` 照样能读出来）。
 */
export class LocalBlobStore implements BlobStore {
  private readonly records: BlobRecordPort;
  private readonly now: () => Date;

  constructor(options: LocalBlobStoreOptions = {}) {
    this.records = options.records ?? createMemoryBlobRecordPort();
    this.now = options.now ?? (() => new Date());
  }

  async put(blobId: string, data: Uint8Array, contentType: string): Promise<void> {
    const existing = await this.records.get(blobId);
    const mime = contentType?.trim() || existing?.mime_type || 'application/octet-stream';
    const record: BlobRecord = {
      ...(existing ?? {
        blob_id: blobId,
        created_at: this.now().toISOString(),
      }),
      blob_id: blobId,
      mime_type: mime,
      size_bytes: data.byteLength,
      data_url: toBlobDataUrl(data, mime),
      local_state: 'present',
    } as BlobRecord;
    await this.records.put(record);
  }

  async get(blobId: string): Promise<Uint8Array | null> {
    const record = await this.records.get(blobId);
    const parsed = parseBlobDataUrl(record?.data_url);
    return parsed ? parsed.bytes : null;
  }

  async delete(blobId: string): Promise<void> {
    const record = await this.records.get(blobId);
    if (!record || record.data_url === undefined) return;
    const next: BlobRecord = { ...record };
    delete next.data_url;
    await this.records.put(next);
  }

  async exists(blobId: string): Promise<boolean> {
    return (await this.get(blobId)) !== null;
  }

  describe(): BlobStoreInfo {
    return { backend: 'local' };
  }
}

// ---- SigV4（手写，零依赖） ---------------------------------------------------

/** 签名所需的两个原语，默认用 WebCrypto（Node 20+ / 浏览器都有）。 */
export interface SigV4CryptoProvider {
  sha256Hex(data: Uint8Array): Promise<string>;
  hmacSha256(key: Uint8Array, data: Uint8Array): Promise<Uint8Array>;
}

function webCrypto(): Crypto {
  const impl = (globalThis as { crypto?: Crypto }).crypto;
  if (!impl?.subtle) {
    throw new Error('当前运行环境没有 WebCrypto（需要 Node 20+ 或现代浏览器），无法计算 SigV4 签名。');
  }
  return impl;
}

export function createWebCryptoSigV4Provider(): SigV4CryptoProvider {
  return {
    async sha256Hex(data) {
      const digest = await webCrypto().subtle.digest('SHA-256', toArrayBuffer(data));
      return bytesToHex(new Uint8Array(digest));
    },
    async hmacSha256(key, data) {
      const cryptoImpl = webCrypto();
      const imported = await cryptoImpl.subtle.importKey(
        'raw',
        toArrayBuffer(key),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
      );
      const signature = await cryptoImpl.subtle.sign('HMAC', imported, toArrayBuffer(data));
      return new Uint8Array(signature);
    },
  };
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

export function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/** RFC 3986 编码（SigV4 canonical request 要求，比 `encodeURIComponent` 更严）。 */
export function rfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

/** 逐段编码 path（保留 `/` 分隔，段内字符按 RFC 3986 转义）。 */
export function encodeS3Path(path: string): string {
  return path
    .split('/')
    .map((segment) => rfc3986(segment))
    .join('/');
}

export interface SigV4Input {
  method: string;
  /** 已编码的 canonical URI（path-style：`/bucket/key`）。 */
  canonicalUri: string;
  /** 未编码的 query 键值对。 */
  query?: Record<string, string | undefined> | Array<[string, string]>;
  /** 参与签名的 header（大小写不敏感，值会 trim）；`host` 必须提供。 */
  headers: Record<string, string>;
  /** 载荷 SHA-256 十六进制；空载荷用 `EMPTY_SHA256`。 */
  payloadSha256: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  service?: string;
  /** 签名时刻（`x-amz-date` 的 ISO basic 形式 `YYYYMMDDTHHMMSSZ`）。 */
  amzDate: string;
}

export interface SigV4Result {
  authorization: string;
  canonicalRequest: string;
  stringToSign: string;
  signature: string;
  signedHeaders: string;
}

export const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

/** AWS SigV4 canonical query string：按键排序、逐项 RFC3986。 */
export function canonicalQueryString(query: SigV4Input['query']): string {
  const pairs: Array<[string, string]> = Array.isArray(query)
    ? query
        .filter((pair): pair is [string, string] => typeof pair?.[1] === 'string')
        .map(([k, v]) => [k, v] as [string, string])
    : Object.entries(query ?? {}).filter((entry): entry is [string, string] => entry[1] !== undefined);
  return pairs
    .map(([k, v]) => [rfc3986(k), rfc3986(v)] as [string, string])
    .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
}

/** 纯函数版签名（单测直接对照 AWS 官方向量）。 */
export async function signSigV4(
  input: SigV4Input,
  cryptoProvider: SigV4CryptoProvider = createWebCryptoSigV4Provider()
): Promise<SigV4Result> {
  const service = input.service ?? 's3';
  const normalizedHeaders = new Map<string, string>();
  for (const [name, value] of Object.entries(input.headers)) {
    normalizedHeaders.set(name.trim().toLowerCase(), String(value ?? '').trim().replace(/\s+/g, ' '));
  }
  if (!normalizedHeaders.has('host')) {
    throw new Error('SigV4 需要 host header。');
  }
  const headerNames = Array.from(normalizedHeaders.keys()).sort();
  const canonicalHeaders = headerNames.map((name) => `${name}:${normalizedHeaders.get(name)}\n`).join('');
  const signedHeaders = headerNames.join(';');
  const canonicalRequest = [
    input.method.toUpperCase(),
    input.canonicalUri || '/',
    canonicalQueryString(input.query),
    canonicalHeaders,
    signedHeaders,
    input.payloadSha256,
  ].join('\n');

  const date = input.amzDate.slice(0, 8);
  const scope = `${date}/${input.region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    input.amzDate,
    scope,
    await cryptoProvider.sha256Hex(utf8(canonicalRequest)),
  ].join('\n');

  let key = utf8(`AWS4${input.secretAccessKey}`);
  for (const part of [date, input.region, service, 'aws4_request']) {
    key = await cryptoProvider.hmacSha256(key, utf8(part));
  }
  const signature = bytesToHex(await cryptoProvider.hmacSha256(key, utf8(stringToSign)));

  return {
    authorization: `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    canonicalRequest,
    stringToSign,
    signature,
    signedHeaders,
  };
}

/** `2026-12-25T15:54:30.174Z` → `20261225T155430Z`。 */
export function amzDateOf(date: Date): string {
  return `${date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`;
}

// ---- S3BlobStore ------------------------------------------------------------

export class BlobStoreError extends Error {
  constructor(
    message: string,
    readonly operation: string,
    readonly status?: number,
    readonly code?: string
  ) {
    super(message);
    this.name = 'BlobStoreError';
  }
}

export interface S3BlobStoreOptions {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region?: string;
  prefix?: string;
  /** 总尝试次数（默认 2 = 首次 + 网络错误 / 5xx 重试 1 次）。 */
  maxAttempts?: number;
  /** 单次请求超时（毫秒，默认 30s）。 */
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  cryptoProvider?: SigV4CryptoProvider;
  /** 注入时钟（测试用）。 */
  now?: () => Date;
  /** 重试退避基数（毫秒，默认 250ms；测试传 0）。 */
  retryDelayMs?: number;
}

function trimSlashes(value: string): string {
  return value.replace(/\/+$/, '');
}

function decodeXmlText(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function xmlErrorCode(body: string): string | undefined {
  return /<Code>([^<]*)<\/Code>/.exec(body)?.[1];
}

/**
 * S3 兼容对象存储（MinIO / AWS S3 / R2 均可）——只用 PUT / GET / DELETE /
 * HEAD object + 可选 ListObjectsV2，path-style 寻址（`{endpoint}/{bucket}/{key}`），
 * 手写 SigV4，零 npm 依赖。
 *
 * 读取语义：GET 404 → `null`（"不存在"不是错误）；DELETE 404 / HEAD 404 同理。
 * 网络异常 / 5xx / 429 重试 1 次后抛 `BlobStoreError`（4xx 立即抛，不重试）。
 */
export class S3BlobStore implements BlobStore {
  private readonly endpoint: string;
  private readonly bucket: string;
  private readonly accessKeyId: string;
  private readonly secretAccessKey: string;
  private readonly region: string;
  private readonly prefix: string;
  private readonly maxAttempts: number;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly cryptoProvider: SigV4CryptoProvider;
  private readonly now: () => Date;
  private readonly retryDelayMs: number;

  constructor(options: S3BlobStoreOptions) {
    if (!options.endpoint?.trim()) throw new Error('S3BlobStore 缺少 endpoint。');
    if (!options.bucket?.trim()) throw new Error('S3BlobStore 缺少 bucket。');
    if (!options.accessKeyId?.trim()) throw new Error('S3BlobStore 缺少 accessKeyId。');
    if (!options.secretAccessKey?.trim()) throw new Error('S3BlobStore 缺少 secretAccessKey。');
    this.endpoint = trimSlashes(options.endpoint.trim());
    this.bucket = options.bucket.trim();
    this.accessKeyId = options.accessKeyId;
    this.secretAccessKey = options.secretAccessKey;
    this.region = (options.region ?? S3_DEFAULT_REGION).trim() || S3_DEFAULT_REGION;
    this.prefix = normalizeBlobPrefix(options.prefix);
    this.maxAttempts = Math.max(1, options.maxAttempts ?? 2);
    this.timeoutMs = Math.max(1000, options.timeoutMs ?? 30_000);
    const fetchImpl = options.fetchImpl ?? (globalThis.fetch as typeof fetch | undefined);
    if (!fetchImpl) throw new Error('S3BlobStore 需要 fetch（Node 20+ 已内置）。');
    this.fetchImpl = fetchImpl;
    this.cryptoProvider = options.cryptoProvider ?? createWebCryptoSigV4Provider();
    this.now = options.now ?? (() => new Date());
    this.retryDelayMs = Math.max(0, options.retryDelayMs ?? 250);
  }

  describe(): BlobStoreInfo {
    return { backend: 's3', endpoint: this.endpoint, bucket: this.bucket, prefix: this.prefix };
  }

  keyOf(blobId: string): string {
    return blobKeyOf(blobId, this.prefix);
  }

  async put(blobId: string, data: Uint8Array, contentType: string): Promise<void> {
    const headers = await this.send('PUT', this.keyOf(blobId), {
      body: data,
      contentType: contentType?.trim() || 'application/octet-stream',
    });
    void headers;
  }

  async get(blobId: string): Promise<Uint8Array | null> {
    const response = await this.send('GET', this.keyOf(blobId));
    if (!response) return null;
    return new Uint8Array(await response.arrayBuffer());
  }

  async delete(blobId: string): Promise<void> {
    await this.send('DELETE', this.keyOf(blobId));
  }

  async exists(blobId: string): Promise<boolean> {
    const response = await this.send('HEAD', this.keyOf(blobId));
    return response !== null;
  }

  /** 可选：列出某个前缀下的对象 key（运维 / 迁移校验用）。 */
  async listKeys(prefix?: string): Promise<string[]> {
    const keys: string[] = [];
    let continuationToken: string | undefined;
    for (let page = 0; page < 50; page += 1) {
      const response = await this.send('GET', '', {
        query: {
          'list-type': '2',
          ...(prefix ? { prefix } : {}),
          ...(continuationToken ? { 'continuation-token': continuationToken } : {}),
        },
        allowMissing: false,
      });
      if (!response) break;
      const body = await response.text();
      for (const match of body.matchAll(/<Contents>[\s\S]*?<Key>([^<]*)<\/Key>/g)) {
        keys.push(decodeXmlText(match[1]!));
      }
      continuationToken = /<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(body)?.[1];
      const isTruncated = /<IsTruncated>\s*true\s*<\/IsTruncated>/.test(body);
      if (!isTruncated || !continuationToken) break;
    }
    return keys;
  }

  /**
   * 发一次签名请求。`allowMissing` 为 true 时 404/403 归为 null（GET/HEAD/DELETE）；
   * 「不存在」不是错误，「没权限」也不是二进制存储层要处理的语义。
   */
  private async send(
    method: string,
    key: string,
    options: {
      body?: Uint8Array;
      contentType?: string;
      query?: Record<string, string | undefined>;
      allowMissing?: boolean;
    } = {}
  ): Promise<Response | null> {
    const allowMissing = options.allowMissing ?? true;
    const encodedKey = encodeS3Path(key);
    const canonicalUri = encodeS3Path(`/${this.bucket}${key ? `/${key}` : '/'}`);
    const host = new URL(this.endpoint).host;
    const url = `${this.endpoint}${canonicalUri}${this.querySuffix(options.query)}`;
    const payload = options.body ?? new Uint8Array();
    const payloadSha256 = payload.byteLength
      ? await this.cryptoProvider.sha256Hex(payload)
      : EMPTY_SHA256;

    let lastError: unknown;
    for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
      const amzDate = amzDateOf(this.now());
      const headers: Record<string, string> = {
        host,
        'x-amz-content-sha256': payloadSha256,
        'x-amz-date': amzDate,
        ...(options.contentType ? { 'content-type': options.contentType } : {}),
      };
      const signed = await signSigV4(
        {
          method,
          canonicalUri,
          query: options.query,
          headers,
          payloadSha256,
          accessKeyId: this.accessKeyId,
          secretAccessKey: this.secretAccessKey,
          region: this.region,
          service: 's3',
          amzDate,
        },
        this.cryptoProvider
      );

      const requestHeaders: Record<string, string> = {
        Authorization: signed.authorization,
        'x-amz-content-sha256': payloadSha256,
        'x-amz-date': amzDate,
        ...(options.contentType ? { 'Content-Type': options.contentType } : {}),
      };

      try {
        const response = await this.fetchImpl(url, {
          method,
          headers: requestHeaders,
          ...(payload.byteLength && method !== 'HEAD' ? { body: payload as BodyInit } : {}),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (response.ok) return response;
        if (allowMissing && (response.status === 404 || response.status === 403)) {
          await response.body?.cancel().catch(() => undefined);
          return null;
        }
        const retryable = response.status >= 500 || response.status === 429;
        const detail = (await response.text().catch(() => '')).slice(0, 400);
        lastError = new BlobStoreError(
          `S3 ${method} ${encodedKey || '/'} 失败：HTTP ${response.status}${detail ? `（${xmlErrorCode(detail) ?? detail}）` : ''}`,
          `${method} ${key}`,
          response.status,
          xmlErrorCode(detail)
        );
        if (!retryable) throw lastError;
      } catch (err) {
        if (err instanceof BlobStoreError) {
          if ((err.status ?? 0) < 500 && err.status !== 429) throw err;
          lastError = err;
        } else {
          lastError = new BlobStoreError(
            `S3 ${method} ${encodedKey || '/'} 网络错误：${err instanceof Error ? err.message : String(err)}`,
            `${method} ${key}`
          );
        }
      }
      if (attempt < this.maxAttempts && this.retryDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs * attempt));
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new BlobStoreError(`S3 ${method} ${encodedKey || '/'} 失败`, `${method} ${key}`);
  }

  private querySuffix(query?: Record<string, string | undefined>): string {
    const canonical = canonicalQueryString(query);
    return canonical ? `?${canonical}` : '';
  }
}

// ---- env → 实现 -------------------------------------------------------------

export interface BlobStoreEnvDeps {
  /**
   * local 模式所需的元数据端口（服务端用 PersistentStore 的 `blobs` 集合实现）。
   * 缺省用进程内 Map，**仅适合测试 / CLI**：服务端必须显式注入持久化端口。
   */
  local_records?: BlobRecordPort;
  fetch_impl?: typeof fetch;
  crypto_provider?: SigV4CryptoProvider;
  now?: () => Date;
  max_attempts?: number;
  timeout_ms?: number;
  retry_delay_ms?: number;
}

export interface S3BlobStoreConfig {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  prefix: string;
}

/** 读出并校验 s3 配置；缺失项一次性列全，错误信息里绝不回显密钥值。 */
export function readS3BlobStoreConfig(env: BlobStoreEnv): S3BlobStoreConfig {
  const missing = S3_REQUIRED_ENV_KEYS.filter((key) => !(env[key] ?? '').trim());
  if (missing.length > 0) {
    throw new Error(
      `SHIGUANG_BLOB_STORE=s3 但缺少必需环境变量：${missing.join(', ')}（endpoint / bucket / access key / secret 缺一不可；改回 SHIGUANG_BLOB_STORE=local 即可用本地存储）。`
    );
  }
  return {
    endpoint: env.SHIGUANG_S3_ENDPOINT!.trim(),
    bucket: env.SHIGUANG_S3_BUCKET!.trim(),
    accessKeyId: env.SHIGUANG_S3_ACCESS_KEY_ID!.trim(),
    secretAccessKey: env.SHIGUANG_S3_SECRET_ACCESS_KEY!.trim(),
    region: (env.SHIGUANG_S3_REGION ?? '').trim() || S3_DEFAULT_REGION,
    prefix: normalizeBlobPrefix(env.SHIGUANG_S3_PREFIX),
  };
}

/**
 * 按 env 选 BlobStore：`local`（默认）→ `LocalBlobStore`，`s3` → `S3BlobStore`。
 * s3 必需 env 缺失时**抛错**（启动即失败，绝不静默降级成本地）。
 */
export function createBlobStoreFromEnv(
  env: BlobStoreEnv = process.env,
  deps: BlobStoreEnvDeps = {}
): BlobStore {
  const mode = blobStoreModeFromEnv(env);
  if (mode === 'local') {
    return new LocalBlobStore({
      records: deps.local_records ?? createMemoryBlobRecordPort(),
      ...(deps.now ? { now: deps.now } : {}),
    });
  }
  const config = readS3BlobStoreConfig(env);
  return new S3BlobStore({
    ...config,
    ...(deps.fetch_impl ? { fetchImpl: deps.fetch_impl } : {}),
    ...(deps.crypto_provider ? { cryptoProvider: deps.crypto_provider } : {}),
    ...(deps.now ? { now: deps.now } : {}),
    ...(deps.max_attempts !== undefined ? { maxAttempts: deps.max_attempts } : {}),
    ...(deps.timeout_ms !== undefined ? { timeoutMs: deps.timeout_ms } : {}),
    ...(deps.retry_delay_ms !== undefined ? { retryDelayMs: deps.retry_delay_ms } : {}),
  });
}

/** 启动日志用的一行摘要（不含任何密钥）。 */
export function describeBlobStore(store: BlobStore): string {
  const info = store.describe?.() ?? { backend: 'local' as const };
  if (info.backend === 'local') return 'local';
  return `s3 (endpoint=${info.endpoint ?? '?'}, bucket=${info.bucket ?? '?'}, prefix=${info.prefix ?? DEFAULT_BLOB_PREFIX})`;
}
