import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import type { ApiErrorCode } from '../ai/app';
import type { AuthRequest } from '../ai/auth';
import type { ServerRepository } from './engine';
import {
  parseBlobDataUrl,
  VersionConflictError,
  type BlobRecord,
  type ReminderAckInput,
  type ShiguangRepository,
} from '../../packages/core/src/index';

/**
 * `/api/repo/*` — data-plane HTTP API over the server-side repository (ADR-008).
 *
 * Trust model: single user. Loopback deployments (`HOST=127.0.0.1` without
 * `SHIGUANG_AUTH_TOKEN`) keep the legacy no-token behavior and rely on the
 * loopback bind + the global Origin allowlist in `server/ai/app.ts`.
 * Non-loopback deployments are forced to configure `SHIGUANG_AUTH_TOKEN` and
 * every `/api/*` request must present it as `Authorization: Bearer <token>`
 * (see `server/ai/auth.ts`; 401 `unauthorized`); only `GET /api/health` and
 * `GET /api/repo/health` are anonymously readable in a redacted shape.
 * `POST /reset` additionally requires `{ confirm: "RESET" }`.
 *
 * Every handler returns the bare domain entity / array (or `{ ok: true }` for
 * writes); errors use the unified `{ error, code, details? }` contract.
 */

export interface RepoRouterDeps {
  /** Lazily resolved repository so `createApp()` without a data dir never touches disk. */
  getRepository: () => ServerRepository;
}

/** Raw blob upload limit, measured in original (decoded) bytes. */
const MAX_BLOB_BYTES = 25 * 1024 * 1024;
/** Inline `data_url` cap on the metadata route; larger bytes must use raw upload. */
const MAX_INLINE_BLOB_BYTES = 512 * 1024;
/** Total declared raw upload bytes allowed in flight at once. */
const MAX_INFLIGHT_RAW_BYTES = 100 * 1024 * 1024;
/** Hard cap on one `/api/repo/batch` request. */
const MAX_BATCH_OPS = 500;

function validateInlineBlobDataUrl(dataUrl: unknown): string | null {
  if (typeof dataUrl !== 'string' || !dataUrl) return null;
  const parsed = parseBlobDataUrl(dataUrl);
  if (parsed) {
    if (parsed.bytes.byteLength > MAX_INLINE_BLOB_BYTES) {
      return `内联 data_url 解码后超过 ${MAX_INLINE_BLOB_BYTES / 1024}KB 上限；请改用 POST /api/repo/blobs/raw 上传原始字节。`;
    }
    return null;
  }
  const maxChars = Math.ceil(MAX_INLINE_BLOB_BYTES / 3) * 4 + 256;
  if (dataUrl.length > maxChars) {
    return `内联 data_url 超过 ${MAX_INLINE_BLOB_BYTES / 1024}KB 上限；请改用 POST /api/repo/blobs/raw 上传原始字节。`;
  }
  return null;
}

function batchEntity(args: Record<string, unknown>, idField: string, label: string): Record<string, unknown> {
  const entity = isPlainObject(args.entity) ? args.entity : args;
  if (!isPlainObject(entity)) throw new Error(`${label}必须是 JSON 对象。`);
  const id = entity[idField];
  if (typeof id !== 'string' || !id.trim()) throw new Error(`${label}缺少合法的 ${idField}。`);
  return entity;
}

function batchArgId(args: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = args[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  throw new Error(`缺少合法的 ${keys[0]}。`);
}

async function applyBatchOp(
  repo: ServerRepository,
  opName: string,
  args: Record<string, unknown>
): Promise<void> {
  switch (opName) {
    case 'putObject': {
      const entity = batchEntity(args, 'object_id', '对象');
      const expected =
        typeof entity.expected_version_hlc === 'string' && entity.expected_version_hlc.trim()
          ? entity.expected_version_hlc.trim()
          : typeof args.expected_version_hlc === 'string' && args.expected_version_hlc.trim()
            ? args.expected_version_hlc.trim()
            : undefined;
      const mode = args.mode === 'merge_ops' || entity.mode === 'merge_ops' ? 'merge_ops' : 'replace';
      const rawOps = args.ops ?? entity.ops;
      if (mode === 'merge_ops' && !Array.isArray(rawOps)) {
        throw new Error('merge_ops 需要 ops 数组。');
      }
      await repo.putObject(stripObjectControlFields(entity) as never, {
        ...(expected ? { expectedVersionHlc: expected } : {}),
        ...(mode === 'merge_ops' ? { mode, ops: rawOps as never } : {}),
      });
      return;
    }
    case 'putRawEntry': {
      const entity = batchEntity(args, 'raw_id', '原始输入');
      await repo.putRawEntry(entity as never);
      return;
    }
    case 'putProcessingRun': {
      const entity = batchEntity(args, 'run_id', '处理记录');
      await repo.putProcessingRun(entity as never);
      return;
    }
    case 'putRelation': {
      const entity = isPlainObject(args.entity) ? args.entity : args;
      if (
        !isPlainObject(entity) ||
        typeof entity.src_id !== 'string' ||
        typeof entity.dst_id !== 'string' ||
        typeof entity.kind !== 'string'
      ) {
        throw new Error('关系必须包含 src_id / dst_id / kind。');
      }
      await repo.putRelation(entity as never);
      return;
    }
    case 'appendOp': {
      const entity = batchEntity(args, 'op_id', '操作记录');
      await repo.appendOp(entity as never);
      return;
    }
    case 'putActivityLog': {
      const entity = batchEntity(args, 'log_id', '活动日志');
      await repo.putActivityLog(entity as never);
      return;
    }
    case 'putBlob': {
      const entity = batchEntity(args, 'blob_id', '附件');
      const inlineError = validateInlineBlobDataUrl(entity.data_url);
      if (inlineError) throw new Error(inlineError);
      await repo.putBlob(entity as never);
      return;
    }
    case 'upsertDoc': {
      const entity = batchEntity(args, 'object_id', '检索文档');
      await repo.upsertDoc(entity as never);
      return;
    }
    case 'setMeta': {
      const key =
        typeof args.key === 'string' && args.key.trim()
          ? args.key
          : typeof args.meta_key === 'string' && args.meta_key.trim()
            ? args.meta_key
            : '';
      if (!key) throw new Error('缺少合法的 meta key。');
      if (!('value' in args)) throw new Error('setMeta 缺少 value。');
      await repo.setMeta(key, args.value);
      return;
    }
    case 'deleteRawEntry': {
      await repo.deleteRawEntry(batchArgId(args, 'raw_id', 'id'));
      return;
    }
    case 'deleteProcessingRun': {
      await repo.deleteProcessingRun(batchArgId(args, 'run_id', 'id'));
      return;
    }
    default:
      throw new Error(`未知批量操作：${opName}`);
  }
}

function sendApiError(
  res: Response,
  status: number,
  error: string,
  code: ApiErrorCode,
  details?: unknown
): void {
  res.status(status).json({ error, code, ...(details !== undefined ? { details } : {}) });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireEntity(res: Response, body: unknown, idField: string, label: string): Record<string, unknown> | null {
  if (!isPlainObject(body)) {
    sendApiError(res, 400, `${label}必须是 JSON 对象。`, 'invalid_request');
    return null;
  }
  const id = body[idField];
  if (typeof id !== 'string' || !id.trim()) {
    sendApiError(res, 400, `${label}缺少合法的 ${idField}。`, 'invalid_request');
    return null;
  }
  return body;
}

function queryString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function queryFlag(value: unknown): boolean {
  return value === '1' || value === 'true' || value === 'yes';
}

/** Optional `If-Match: <version_hlc>` (quoted or bare; `*` ignored). */
function ifMatchHeader(req: Request): string | undefined {
  const raw = req.headers['if-match'];
  if (typeof raw !== 'string') return undefined;
  let value = raw.trim();
  if (!value || value === '*') return undefined;
  if (value.startsWith('W/')) value = value.slice(2).trim();
  if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
  return value.trim() || undefined;
}

function expectedVersionFromRequest(req: Request, body: unknown): string | undefined {
  const header = ifMatchHeader(req);
  if (header) return header;
  if (!isPlainObject(body)) return undefined;
  for (const key of ['expected_version_hlc', 'expectedVersionHlc']) {
    const value = body[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

/** Control fields are transport metadata and must never pollute stored objects. */
function stripObjectControlFields(entity: Record<string, unknown>): Record<string, unknown> {
  const clone: Record<string, unknown> = { ...entity };
  delete clone.expected_version_hlc;
  delete clone.expectedVersionHlc;
  delete clone.mode;
  delete clone.ops;
  return clone;
}

function sendVersionConflict(res: Response, err: VersionConflictError): void {
  sendApiError(
    res,
    409,
    err.message,
    'version_conflict',
    {
      current: err.current,
      current_version_hlc: err.current?.version_hlc ?? null,
      ...(err.expectedVersionHlc ? { expected_version_hlc: err.expectedVersionHlc } : {}),
    }
  );
}

export function createRepoRouter(deps: RepoRouterDeps): Router {
  const router = express.Router();
  const repo = () => deps.getRepository();

  type Handler = (req: Request, res: Response) => Promise<void> | void;
  const wrap =
    (fn: Handler) =>
    (req: Request, res: Response, next: NextFunction): void => {
      Promise.resolve()
        .then(() => fn(req, res))
        .catch(next);
    };

  const ok = (res: Response): void => {
    res.json({ ok: true });
  };

  // ---- batch write (≤500 ops, partial-success per-op results) ----

  router.post(
    '/batch',
    wrap(async (req, res) => {
      const body = req.body;
      if (!isPlainObject(body) || !Array.isArray(body.ops)) {
        sendApiError(res, 400, '请求体必须为 { ops: [{ op, args }] } 形状。', 'invalid_request');
        return;
      }
      if (body.ops.length > MAX_BATCH_OPS) {
        sendApiError(res, 400, `ops 一次最多 ${MAX_BATCH_OPS} 条。`, 'invalid_request');
        return;
      }
      const results: Array<{
        ok: boolean;
        op_index: number;
        error?: string;
        code?: string;
        details?: unknown;
      }> = [];
      for (let index = 0; index < body.ops.length; index += 1) {
        const entry = body.ops[index];
        try {
          if (!isPlainObject(entry)) {
            throw new Error('批量项必须是 JSON 对象。');
          }
          const opName =
            typeof entry.op === 'string' ? entry.op : typeof entry.kind === 'string' ? entry.kind : '';
          if (!opName) throw new Error('批量项缺少 op。');
          const rawArgs = entry.args !== undefined ? entry.args : entry.entity;
          if (!isPlainObject(rawArgs)) throw new Error('批量项 args 必须是 JSON 对象。');
          await applyBatchOp(repo(), opName, rawArgs);
          results.push({ ok: true, op_index: index });
        } catch (err) {
          const conflict = err instanceof VersionConflictError;
          results.push({
            ok: false,
            op_index: index,
            error: err instanceof Error ? err.message : String(err),
            ...(conflict
              ? {
                  code: 'version_conflict',
                  details: {
                    current: err.current,
                    current_version_hlc: err.current?.version_hlc ?? null,
                    ...(err.expectedVersionHlc
                      ? { expected_version_hlc: err.expectedVersionHlc }
                      : {}),
                  },
                }
              : {}),
          });
        }
      }
      const applied = results.filter((item) => item.ok).length;
      // One debounce cycle for the whole batch: explicitly flush once at the end.
      if (applied > 0) await repo().flush();
      res.json({ ok: applied === results.length, applied, results });
    })
  );

  // ---- health / introspection ----

  router.get('/health', (req: Request, res: Response) => {
    const stats = repo().stats();
    const auth = (req as AuthRequest).auth;
    if (auth?.required && !auth.authenticated) {
      // 匿名运维探测（Docker HEALTHCHECK / 部署探针）：只暴露计数与派生状态，
      // 不暴露 data_dir 路径与 blob_store 端点/桶名等敏感字段。
      res.json({
        ok: true,
        backend: stats.backend,
        collections: stats.collections,
        derived_consistent: stats.derived_consistent,
        drift_repaired_count: stats.drift_repaired_count,
        rebuilding: stats.rebuilding,
      });
      return;
    }
    res.json({ ok: true, ...stats });
  });

  // ---- meta ----

  router.get(
    '/meta/:key',
    wrap(async (req, res) => {
      const value = await repo().getMeta<unknown>(String(req.params.key));
      res.json({ value });
    })
  );

  router.put(
    '/meta/:key',
    wrap(async (req, res) => {
      const body = req.body;
      if (!isPlainObject(body) || !('value' in body)) {
        sendApiError(res, 400, '请求体必须为 { value } 形状。', 'invalid_request');
        return;
      }
      await repo().setMeta(String(req.params.key), body.value);
      ok(res);
    })
  );

  // ---- objects ----

  router.get(
    '/objects',
    wrap(async (req, res) => {
      const objects = await repo().listObjects({
        ...(queryString(req.query.spec_urn) ? { specUrn: String(req.query.spec_urn) } : {}),
        ...(queryFlag(req.query.include_deleted) ? { includeDeleted: true } : {}),
      });
      res.json(objects);
    })
  );

  router.get(
    '/objects/:id',
    wrap(async (req, res) => {
      const object = await repo().getObject(String(req.params.id));
      if (!object) {
        sendApiError(res, 404, '对象不存在。', 'not_found');
        return;
      }
      res.json(object);
    })
  );

  router.post(
    '/objects',
    wrap(async (req, res) => {
      const entity = requireEntity(res, req.body, 'object_id', '对象');
      if (!entity) return;
      const expected = expectedVersionFromRequest(req, req.body);
      if (entity.mode === 'merge_ops') {
        if (!Array.isArray(entity.ops)) {
          sendApiError(res, 400, 'merge_ops 需要 { ops: SyncOp[] }。', 'invalid_request');
          return;
        }
        const existing = await repo().getObject(String(entity.object_id));
        if (!existing) {
          sendApiError(res, 404, '对象不存在。', 'not_found');
          return;
        }
        try {
          await repo().putObject(stripObjectControlFields(entity) as never, {
            mode: 'merge_ops',
            ops: entity.ops as never,
            ...(expected ? { expectedVersionHlc: expected } : {}),
          });
        } catch (err) {
          if (err instanceof VersionConflictError) return sendVersionConflict(res, err);
          sendApiError(res, 400, err instanceof Error ? err.message : String(err), 'invalid_request');
          return;
        }
        const current = await repo().getObject(String(entity.object_id));
        res.json({ ok: true, object: current });
        return;
      }
      try {
        await repo().putObject(
          stripObjectControlFields(entity) as never,
          expected ? { expectedVersionHlc: expected } : undefined
        );
      } catch (err) {
        if (err instanceof VersionConflictError) return sendVersionConflict(res, err);
        throw err;
      }
      ok(res);
    })
  );

  router.put(
    '/objects/:id',
    wrap(async (req, res) => {
      const id = String(req.params.id);
      if (!isPlainObject(req.body)) {
        sendApiError(res, 400, '对象必须是 JSON 对象。', 'invalid_request');
        return;
      }
      const bodyId = req.body.object_id;
      if (bodyId !== undefined && bodyId !== id) {
        sendApiError(res, 400, '路径中的对象 id 与请求体 object_id 不一致。', 'invalid_request');
        return;
      }
      const entity = stripObjectControlFields({ ...req.body, object_id: id });
      if (typeof entity.object_id !== 'string' || !String(entity.object_id).trim()) {
        sendApiError(res, 400, '对象缺少合法的 object_id。', 'invalid_request');
        return;
      }
      const expected = expectedVersionFromRequest(req, req.body);
      if (req.body.mode === 'merge_ops') {
        if (!Array.isArray(req.body.ops)) {
          sendApiError(res, 400, 'merge_ops 需要 { ops: SyncOp[] }。', 'invalid_request');
          return;
        }
        const existing = await repo().getObject(id);
        if (!existing) {
          sendApiError(res, 404, '对象不存在。', 'not_found');
          return;
        }
        try {
          await repo().putObject(entity as never, {
            mode: 'merge_ops',
            ops: req.body.ops as never,
            ...(expected ? { expectedVersionHlc: expected } : {}),
          });
        } catch (err) {
          if (err instanceof VersionConflictError) return sendVersionConflict(res, err);
          sendApiError(res, 400, err instanceof Error ? err.message : String(err), 'invalid_request');
          return;
        }
        res.json({ ok: true, object: await repo().getObject(id) });
        return;
      }
      try {
        await repo().putObject(
          entity as never,
          expected ? { expectedVersionHlc: expected } : undefined
        );
      } catch (err) {
        if (err instanceof VersionConflictError) return sendVersionConflict(res, err);
        throw err;
      }
      ok(res);
    })
  );

  router.delete(
    '/objects/:id',
    wrap(async (req, res) => {
      const expected = ifMatchHeader(req);
      if (expected) {
        const existing = await repo().getObject(String(req.params.id));
        if (existing && existing.version_hlc !== expected) {
          return sendVersionConflict(
            res,
            new VersionConflictError(existing, expected)
          );
        }
      }
      await repo().hardDeleteObject(String(req.params.id));
      ok(res);
    })
  );

  // ---- raw entries ----

  router.get(
    '/raw-entries',
    wrap(async (_req, res) => {
      res.json(await repo().listRawEntries());
    })
  );

  router.post(
    '/raw-entries',
    wrap(async (req, res) => {
      const entity = requireEntity(res, req.body, 'raw_id', '原始输入');
      if (!entity) return;
      await repo().putRawEntry(entity as never);
      ok(res);
    })
  );

  router.delete(
    '/raw-entries/:id',
    wrap(async (req, res) => {
      await repo().deleteRawEntry(String(req.params.id));
      ok(res);
    })
  );

  // ---- processing runs ----

  router.get(
    '/processing-runs',
    wrap(async (req, res) => {
      res.json(await repo().listProcessingRuns(queryString(req.query.raw_id)));
    })
  );

  router.post(
    '/processing-runs',
    wrap(async (req, res) => {
      const entity = requireEntity(res, req.body, 'run_id', '处理记录');
      if (!entity) return;
      await repo().putProcessingRun(entity as never);
      ok(res);
    })
  );

  router.delete(
    '/processing-runs/:id',
    wrap(async (req, res) => {
      await repo().deleteProcessingRun(String(req.params.id));
      ok(res);
    })
  );

  // ---- relations ----

  router.get(
    '/relations',
    wrap(async (req, res) => {
      res.json(await repo().listRelations(queryString(req.query.object_id)));
    })
  );

  router.post(
    '/relations',
    wrap(async (req, res) => {
      const body = req.body;
      if (
        !isPlainObject(body) ||
        typeof body.src_id !== 'string' ||
        typeof body.dst_id !== 'string' ||
        typeof body.kind !== 'string'
      ) {
        sendApiError(res, 400, '关系必须包含 src_id / dst_id / kind。', 'invalid_request');
        return;
      }
      await repo().putRelation(body as never);
      ok(res);
    })
  );

  router.delete(
    '/relations',
    wrap(async (req, res) => {
      const src_id = queryString(req.query.src_id);
      const dst_id = queryString(req.query.dst_id);
      const kind = queryString(req.query.kind);
      if (!src_id || !dst_id || !kind) {
        sendApiError(res, 400, '缺少查询参数 src_id / dst_id / kind。', 'invalid_request');
        return;
      }
      await repo().deleteRelation({
        src_id,
        dst_id,
        kind: kind as Parameters<ShiguangRepository['deleteRelation']>[0]['kind'],
      });
      ok(res);
    })
  );

  // ---- blobs (ADR-017: 元数据在 blobs 集合，二进制在 BlobStore) ----

  const rawBlobParser = express.raw({ type: () => true, limit: MAX_BLOB_BYTES });
  let inflightRawBytes = 0;

  /**
   * Raw byte upload channel (F-03): body is the original file bytes, not
   * base64 JSON. The server computes `blob:sha256:<hex>` and writes both the
   * BlobRecord metadata and the BlobStore payload (local or s3).
   */
  router.post(
    '/blobs/raw',
    (req: Request, res: Response, next: NextFunction) => {
      const declared = Number(req.headers['content-length'] ?? '');
      const hasDeclared = Number.isFinite(declared) && declared > 0;
      if (hasDeclared && declared > MAX_BLOB_BYTES) {
        sendApiError(res, 413, `附件原始字节超过 ${MAX_BLOB_BYTES / (1024 * 1024)}MB 上限。`, 'payload_too_large', {
          limit_bytes: MAX_BLOB_BYTES,
        });
        return;
      }
      if (hasDeclared && inflightRawBytes + declared > MAX_INFLIGHT_RAW_BYTES) {
        sendApiError(res, 413, '正在上传的附件总量超过并发上限，请稍后重试。', 'payload_too_large', {
          limit_bytes: MAX_INFLIGHT_RAW_BYTES,
        });
        return;
      }
      if (hasDeclared) {
        inflightRawBytes += declared;
        res.once('close', () => {
          inflightRawBytes = Math.max(0, inflightRawBytes - declared);
        });
      }
      next();
    },
    rawBlobParser,
    wrap(async (req, res) => {
      const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (bytes.byteLength === 0) {
        sendApiError(res, 400, '附件内容不能为空。', 'invalid_request');
        return;
      }
      if (bytes.byteLength > MAX_BLOB_BYTES) {
        sendApiError(res, 413, `附件原始字节超过 ${MAX_BLOB_BYTES / (1024 * 1024)}MB 上限。`, 'payload_too_large', {
          limit_bytes: MAX_BLOB_BYTES,
        });
        return;
      }
      const rawContentType = String(req.headers['content-type'] ?? '');
      const mimeType = rawContentType.split(';')[0]?.trim().toLowerCase() || 'application/octet-stream';
      const blobId = `blob:sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}`;
      const queryFilename = typeof req.query.filename === 'string' ? req.query.filename.trim() : '';
      const filename = queryFilename ? queryFilename.slice(0, 255) : undefined;
      const queryCreatedAt = typeof req.query.created_at === 'string' ? req.query.created_at.trim() : '';
      const createdAtMs = queryCreatedAt ? Date.parse(queryCreatedAt) : NaN;
      const createdAt = Number.isFinite(createdAtMs)
        ? new Date(createdAtMs).toISOString()
        : new Date().toISOString();
      const repository = repo();
      const s3Mode = repository.blob_store.describe?.().backend === 's3';
      const meta: BlobRecord = {
        blob_id: blobId,
        mime_type: mimeType,
        size_bytes: bytes.byteLength,
        ...(filename ? { filename } : {}),
        local_state: s3Mode ? 'remote_only' : 'present',
        created_at: createdAt,
      };
      // Metadata row first (preserves filename/created_at for LocalBlobStore),
      // then bytes through BlobStore (s3 uploads remote; local writes base64 row).
      await repository.putBlob(meta);
      await repository.blob_store.put(blobId, new Uint8Array(bytes), mimeType);
      res.json({
        ok: true,
        blob_id: blobId,
        mime_type: mimeType,
        size_bytes: bytes.byteLength,
        ...(filename ? { filename } : {}),
        local_state: meta.local_state,
        created_at: createdAt,
      });
    })
  );

  router.get(
    '/blobs',
    wrap(async (_req, res) => {
      res.json(await repo().listBlobs());
    })
  );

  router.get(
    '/blobs/:id',
    wrap(async (req, res) => {
      const blobId = String(req.params.id);
      const blob = await repo().getBlob(blobId);
      if (!blob) {
        sendApiError(res, 404, '附件不存在。', 'not_found');
        return;
      }
      // API 契约不变（ADR-008）：这里仍返回 BlobRecord JSON；s3 模式下 data_url
      // 由 engine 按需回填（服务端代理拉取，不暴露对象存储 URL）。
      // 需要原始字节（零 base64 开销）用 GET /blobs/:id/raw。
      res.json(blob);
    })
  );

  router.get(
    '/blobs/:id/raw',
    wrap(async (req, res) => {
      const blobId = String(req.params.id);
      const blob = await repo().getBlob(blobId);
      if (!blob) {
        sendApiError(res, 404, '附件不存在。', 'not_found');
        return;
      }
      const resolved = await repo().getBlobBytesWithFallback(blobId);
      if (!resolved) {
        // purged 墓碑 / 对象存储拉不回：明确的 404，不打半截流。
        sendApiError(res, 404, blob.local_state === 'purged' ? '附件原件已被清理。' : '附件原件不可用。', 'not_found');
        return;
      }
      res.setHeader('Content-Type', resolved.mime_type || 'application/octet-stream');
      res.setHeader('Content-Length', String(resolved.bytes.byteLength));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Blob-Source', resolved.source);
      res.setHeader(
        'Content-Disposition',
        `inline; filename="${encodeURIComponent(blob.filename || 'attachment')}"`
      );
      res.end(Buffer.from(resolved.bytes));
    })
  );

  router.post(
    '/blobs',
    wrap(async (req, res) => {
      const entity = requireEntity(res, req.body, 'blob_id', '附件');
      if (!entity) return;
      const inlineError = validateInlineBlobDataUrl(entity.data_url);
      if (inlineError) {
        sendApiError(res, 413, inlineError, 'payload_too_large', {
          limit_bytes: MAX_INLINE_BLOB_BYTES,
          hint: '/api/repo/blobs/raw',
        });
        return;
      }
      await repo().putBlob(entity as never);
      ok(res);
    })
  );

  router.post(
    '/blobs/:id/purge',
    wrap(async (req, res) => {
      await repo().purgeBlob(String(req.params.id));
      ok(res);
    })
  );

  // ---- sync ops / snapshots / activity log ----

  router.get(
    '/ops',
    wrap(async (req, res) => {
      res.json(await repo().listOps(queryString(req.query.object_id)));
    })
  );

  router.post(
    '/ops',
    wrap(async (req, res) => {
      const entity = requireEntity(res, req.body, 'op_id', '操作记录');
      if (!entity) return;
      await repo().appendOp(entity as never);
      ok(res);
    })
  );

  router.get(
    '/snapshots',
    wrap(async (req, res) => {
      res.json(await repo().listSnapshots(queryString(req.query.object_id)));
    })
  );

  router.post(
    '/snapshots',
    wrap(async (req, res) => {
      const entity = requireEntity(res, req.body, 'snapshot_id', '快照');
      if (!entity) return;
      await repo().putSnapshot(entity as never);
      ok(res);
    })
  );

  router.get(
    '/activity-logs',
    wrap(async (_req, res) => {
      res.json(await repo().listActivityLogs());
    })
  );

  router.post(
    '/activity-logs',
    wrap(async (req, res) => {
      const entity = requireEntity(res, req.body, 'log_id', '活动日志');
      if (!entity) return;
      await repo().putActivityLog(entity as never);
      ok(res);
    })
  );

  // ---- due reminders (ADR-015) ----

  /** Max ack items per request (a burst is capped; clients ack what they showed). */
  const REMINDER_ACK_LIMIT = 500;

  /**
   * Read-only: everything that should ring at `now` (default: server clock).
   * Never marks anything as seen — the client decides when to ack, so a
   * re-query (another tab / another device) still sees the same reminders.
   */
  router.get(
    '/reminders/due',
    wrap(async (req, res) => {
      const raw = queryString(req.query.now);
      let now = new Date();
      if (raw !== undefined) {
        const ms = Date.parse(raw.trim());
        if (!Number.isFinite(ms)) {
          sendApiError(res, 400, 'now 必须是合法的 ISO 8601 时间。', 'invalid_request');
          return;
        }
        now = new Date(ms);
      }
      // Client local offset (minutes east of UTC) decides the bill `due_at`
      // day boundary — the server machine's timezone (Docker = UTC) must not.
      const rawTz = queryString(req.query.tz_offset_minutes);
      let tzOffsetMinutes: number | undefined;
      if (rawTz !== undefined) {
        const parsedTz = Number(rawTz.trim());
        if (Number.isFinite(parsedTz) && parsedTz >= -840 && parsedTz <= 840) {
          tzOffsetMinutes = Math.round(parsedTz);
        }
      }
      res.json(await repo().listDueReminders(now, tzOffsetMinutes));
    })
  );

  /**
   * Acks reminders: `meta.reminder_seen_v1` + one `kind:'system'` ActivityLog
   * row per item. Objects are never written (ADR-015 §4).
   */
  router.post(
    '/reminders/ack',
    wrap(async (req, res) => {
      const body = req.body;
      if (!isPlainObject(body) || !Array.isArray(body.items)) {
        sendApiError(res, 400, '请求体必须为 { items: [{ object_id, reminder_at }] }。', 'invalid_request');
        return;
      }
      if (body.items.length > REMINDER_ACK_LIMIT) {
        sendApiError(
          res,
          400,
          `items 一次最多 ${REMINDER_ACK_LIMIT} 条。`,
          'invalid_request'
        );
        return;
      }
      // Optional `now` (ISO): lets the client ring time flow through so the
      // server's authoritative log row carries the same「已过 N 分钟」as the
      // client's own row. Absent → server clock.
      let now = new Date();
      if (body.now !== undefined) {
        if (typeof body.now !== 'string') {
          sendApiError(res, 400, 'now 必须是 ISO 8601 字符串。', 'invalid_request');
          return;
        }
        const ms = Date.parse(body.now);
        if (!Number.isFinite(ms)) {
          sendApiError(res, 400, 'now 必须是合法的 ISO 8601 时间。', 'invalid_request');
          return;
        }
        now = new Date(ms);
      }
      // Client local offset (see /reminders/due): date-only due_at ack rows
      // compute「已过 N 分钟」in the user's wall clock, not the server's.
      let ackTzOffsetMinutes: number | undefined;
      if (body.tz_offset_minutes !== undefined) {
        const parsedTz = Number(body.tz_offset_minutes);
        if (Number.isFinite(parsedTz) && parsedTz >= -840 && parsedTz <= 840) {
          ackTzOffsetMinutes = Math.round(parsedTz);
        }
      }
      const items: ReminderAckInput[] = [];
      for (const item of body.items) {
        if (!isPlainObject(item)) {
          sendApiError(res, 400, 'items 的每一项必须是 JSON 对象。', 'invalid_request');
          return;
        }
        const objectId = item.object_id;
        const reminderAt = item.reminder_at;
        if (
          typeof objectId !== 'string' ||
          !objectId.trim() ||
          typeof reminderAt !== 'string' ||
          !reminderAt.trim()
        ) {
          sendApiError(
            res,
            400,
            'items 的每一项必须包含非空的 object_id 与 reminder_at。',
            'invalid_request'
          );
          return;
        }
        items.push({ object_id: objectId, reminder_at: reminderAt });
      }
      await repo().ackDueReminders(items, now, ackTzOffsetMinutes);
      ok(res);
    })
  );

  // ---- AI debug logs (ADR-009) ----

  router.get(
    '/ai-debug-logs',
    wrap(async (_req, res) => {
      res.json(await repo().listAiDebugLogs());
    })
  );

  router.post(
    '/ai-debug-logs',
    wrap(async (req, res) => {
      const entity = requireEntity(res, req.body, 'log_id', 'AI 调试日志');
      if (!entity) return;
      await repo().putAiDebugLog(entity as never);
      ok(res);
    })
  );

  router.delete(
    '/ai-debug-logs',
    wrap(async (_req, res) => {
      await repo().clearAiDebugLogs();
      ok(res);
    })
  );

  router.delete(
    '/ai-debug-logs/:id',
    wrap(async (req, res) => {
      await repo().deleteAiDebugLog(String(req.params.id));
      ok(res);
    })
  );

  router.post(
    '/ai-debug-logs/:id/feedback',
    wrap(async (req, res) => {
      const body = (req.body ?? {}) as { verdict?: unknown; note?: unknown };
      const patch: { verdict?: 'ok' | 'wrong' | 'unsure'; note?: string } = {};
      if (body.verdict !== undefined) patch.verdict = body.verdict as never;
      if (body.note !== undefined) patch.note = String(body.note);
      const updated = await repo().updateAiDebugLogFeedback(String(req.params.id), patch);
      res.json(updated);
    })
  );

  // ---- custom specs ----

  router.get(
    '/custom-specs',
    wrap(async (_req, res) => {
      res.json(await repo().listCustomSpecs());
    })
  );

  router.post(
    '/custom-specs',
    wrap(async (req, res) => {
      const entity = requireEntity(res, req.body, 'spec_urn', '自定义对象定义');
      if (!entity) return;
      await repo().putCustomSpec(entity as never);
      ok(res);
    })
  );

  router.delete(
    '/custom-specs/:urn',
    wrap(async (req, res) => {
      await repo().removeCustomSpec(String(req.params.urn));
      ok(res);
    })
  );

  // ---- embeddings ----

  router.get(
    '/embeddings',
    wrap(async (_req, res) => {
      res.json(await repo().listEmbeddings());
    })
  );

  router.get(
    '/embeddings/:object_id',
    wrap(async (req, res) => {
      const row = await repo().getEmbedding(String(req.params.object_id));
      if (!row) {
        sendApiError(res, 404, '向量不存在。', 'not_found');
        return;
      }
      res.json(row);
    })
  );

  router.post(
    '/embeddings',
    wrap(async (req, res) => {
      const entity = requireEntity(res, req.body, 'object_id', '向量记录');
      if (!entity) return;
      if (!Array.isArray(entity.vector)) {
        sendApiError(res, 400, '向量记录缺少 vector 数组。', 'invalid_request');
        return;
      }
      await repo().putEmbedding(entity as never);
      ok(res);
    })
  );

  router.delete(
    '/embeddings/:object_id',
    wrap(async (req, res) => {
      await repo().deleteEmbedding(String(req.params.object_id));
      ok(res);
    })
  );

  // ---- search index ----

  router.get(
    '/search-docs/:object_id',
    wrap(async (req, res) => {
      const doc = await repo().getDoc(String(req.params.object_id));
      if (!doc) {
        sendApiError(res, 404, '检索文档不存在。', 'not_found');
        return;
      }
      res.json(doc);
    })
  );

  router.post(
    '/search-docs',
    wrap(async (req, res) => {
      const entity = requireEntity(res, req.body, 'object_id', '检索文档');
      if (!entity) return;
      await repo().upsertDoc(entity as never);
      ok(res);
    })
  );

  router.post(
    '/search-docs/rebuild',
    wrap(async (req, res) => {
      const body = req.body;
      // 手动全量重建：空请求体 / {} → 用服务端 objects 重建（含 history / run_contributions）。
      if (body === undefined || body === null || (isPlainObject(body) && Object.keys(body).length === 0)) {
        const count = await repo().rebuildDerivedState();
        res.json({ count });
        return;
      }
      if (!isPlainObject(body) || !Array.isArray(body.objects)) {
        sendApiError(res, 400, '请求体必须为 { objects: ShiguangObject[] }。', 'invalid_request');
        return;
      }
      const count = await repo().rebuildAll(body.objects as never);
      repo().rebuildRunContributions();
      res.json({ count });
    })
  );

  router.delete(
    '/search-docs/:object_id',
    wrap(async (req, res) => {
      await repo().removeDoc(String(req.params.object_id));
      ok(res);
    })
  );

  router.get(
    '/query',
    wrap(async (req, res) => {
      if (repo().isDerivedRebuilding()) {
        res.setHeader('X-Repo-Rebuilding', '1');
        res.json([]);
        return;
      }
      const term = queryString(req.query.term) ?? '';
      const results = await repo().query(term, {
        ...(queryString(req.query.spec_urn) ? { specUrn: String(req.query.spec_urn) } : {}),
        ...(queryFlag(req.query.include_history) ? { includeHistory: true } : {}),
      });
      res.json(results);
    })
  );

  // ---- export / import / reset ----

  router.get(
    '/export',
    wrap(async (req, res) => {
      const deviceId = queryString(req.query.device_id) ?? 'dev_unknown';
      res.json(await repo().exportBundle(deviceId));
    })
  );

  router.post(
    '/import',
    wrap(async (req, res) => {
      const body = req.body;
      if (!isPlainObject(body) || !isPlainObject(body.bundle)) {
        sendApiError(res, 400, '请求体必须为 { bundle: ExportBundle }。', 'invalid_request');
        return;
      }
      try {
        const result = await repo().importBundle(body.bundle as never);
        res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        sendApiError(res, 400, message, 'invalid_request');
      }
    })
  );

  router.post(
    '/reset',
    wrap(async (req, res) => {
      // F-07 二次确认：必须显式传 { confirm: "RESET" }，避免误触发清库。
      const body = req.body;
      const confirm =
        isPlainObject(body) && typeof body.confirm === 'string' ? body.confirm.trim() : '';
      if (confirm !== 'RESET') {
        sendApiError(
          res,
          400,
          '重置需要二次确认：请在请求体传 { "confirm": "RESET" }。',
          'invalid_request',
          { required: { confirm: 'RESET' } }
        );
        return;
      }
      await repo().resetAll();
      ok(res);
    })
  );

  return router;
}
