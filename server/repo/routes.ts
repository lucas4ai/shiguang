import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import type { ApiErrorCode } from '../ai/app';
import type { ServerRepository } from './engine';
import type { ReminderAckInput, ShiguangRepository } from '../../packages/core/src/index';

/**
 * `/api/repo/*` — data-plane HTTP API over the server-side repository (ADR-008).
 *
 * Trust model (Phase 1): single user, local deployment. There is no token /
 * login; protection relies on (a) the server binding `127.0.0.1` by default
 * (`HOST` overrides) and (b) the global Origin allowlist in `server/ai/app.ts`
 * rejecting cross-site browser requests before any route runs. Anyone who can
 * reach the port and talk HTTP without an `Origin` header (curl, local
 * processes) is trusted by design — do not expose `HOST=0.0.0.0` to untrusted
 * networks until Phase 2 auth lands.
 *
 * Every handler returns the bare domain entity / array (or `{ ok: true }` for
 * writes); errors use the unified `{ error, code, details? }` contract.
 */

export interface RepoRouterDeps {
  /** Lazily resolved repository so `createApp()` without a data dir never touches disk. */
  getRepository: () => ServerRepository;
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

  // ---- health / introspection ----

  router.get('/health', (_req: Request, res: Response) => {
    const stats = repo().stats();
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
      await repo().putObject(entity as never);
      ok(res);
    })
  );

  router.delete(
    '/objects/:id',
    wrap(async (req, res) => {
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
      res.json(await repo().listDueReminders(now));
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
      await repo().ackDueReminders(items, now);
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
      if (!isPlainObject(body) || !Array.isArray(body.objects)) {
        sendApiError(res, 400, '请求体必须为 { objects: ShiguangObject[] }。', 'invalid_request');
        return;
      }
      const count = await repo().rebuildAll(body.objects as never);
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
    wrap(async (_req, res) => {
      await repo().resetAll();
      ok(res);
    })
  );

  return router;
}
