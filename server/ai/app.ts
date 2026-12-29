import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { runAITriage, sanitizeTriageAttachments } from './triage';
import {
  ATTENDEE_RESOLUTION_CONFIG,
  resolveAttendeesWithLLM,
  sanitizeAttendeeContacts,
  type AttendeeLLMInvoke,
} from './attendee-resolution';
import { AGENT_MAX_ROUNDS } from '../../packages/core/src/agent-tools';
import { runAIAgent } from './agent';
import { readAIEngineConfig } from './config';
import {
  describeAIEngines,
  resolveChatProvider,
  resolveEmbeddingProvider,
  resolveTranscriptionProvider,
} from './registry';
import { isAllowedProxyUrl } from './net';
import { runPreferenceDistill } from './preferences';
import { decodeDataUrl, runOcrEngine, type OcrFailureReason } from './ocr';
import { attachSemanticIndex, SEMANTIC_PROVIDER_META_KEY } from './semantic-index';
import { normalizeSemanticProviderChoice } from './embedding-providers';
import { runExternalServicesHealth } from './services';
import { parseAudioMultipart } from './transcription/multipart';
import { streamTranscribeViaOpenAICompatible } from './transcription/openai-compatible';
import { AIProviderError } from './types';
import { ServerRepository, createStoreBlobRecordPort } from '../repo/engine';
import { PersistentStore, resolveDataDir } from '../repo/store';
import { createBlobStoreFromEnv } from '../../packages/core/src/index';
import { createRepoRouter } from '../repo/routes';
import { mountClipCaptureRoutes } from '../clip/routes';
import { mountFetchPageRoute } from './fetch-page';
import { mountDocRoutes } from '../doc/routes';
import {
  SlidingWindowRateLimiter,
  createAuthMiddleware,
  createRateLimitMiddleware,
  resolveAuthConfig,
  type AuthConfig,
  type AuthRequest,
} from './auth';

dotenv.config();

/**
 * HTTP API contract (docs/api-contract.md):
 * - every error response is `{ error, code, details?, provider? }`;
 * - every request logs `method path status duration_ms request_id` and echoes
 *   `x-request-id` in the response header;
 * - JSON metadata body cap 2MB; `/api/ai/triage` keeps a 10MB JSON cap for
 *   inline `data_url` attachments (oversized payloads are pointed at the raw
 *   blob channel); `/api/repo/batch` accepts up to 5MB; raw blob uploads cap
 *   at 25MB. Upstream AI timeout 120s (config, env-overridable).
 * Data persistence lives behind `/api/repo/*` (ADR-008): the browser uses the
 * server-side repository as its primary store for local deployments.
 */

export type ApiErrorCode =
  | 'invalid_request'
  | 'payload_too_large'
  | 'upstream_timeout'
  | 'upstream_error'
  | 'forbidden'
  | 'unauthorized'
  | 'rate_limited'
  | 'not_found'
  | 'version_conflict'
  | 'internal_error';

export interface ApiErrorBody {
  error: string;
  code: ApiErrorCode;
  details?: unknown;
  provider?: string;
}

type RequestWithId = Request & { requestId?: string };

const MAX_JSON_BYTES = 2 * 1024 * 1024;
/** Triage keeps the inline `data_url` attachment channel, capped at 10MB. */
const MAX_TRIAGE_JSON_BYTES = 10 * 1024 * 1024;
/** Batch write endpoint hard cap (≤500 ops / 5MB). */
const MAX_BATCH_JSON_BYTES = 5 * 1024 * 1024;
/** Raw blob upload hard cap measured in decoded/original bytes (ADR-017). */
const MAX_BLOB_BYTES = 25 * 1024 * 1024;
/** ~25 MB covers well over the 30 minute cap of the local ASR model. */
const MAX_TRANSCRIBE_BYTES = 25 * 1024 * 1024;
/** OCR upload cap (multipart); the engine enforces SILICONFLOW_OCR_MAX_BYTES (10MB default). */
const MAX_OCR_UPLOAD_BYTES = 12 * 1024 * 1024;
const MAX_EMBED_TEXTS = 64;
const MAX_EMBED_CHARS = 8000;

export function isTimeoutError(err: unknown): boolean {
  if (!err) return false;
  const name = (err as { name?: string }).name ?? '';
  const code = (err as { code?: string }).code ?? '';
  const message = err instanceof Error ? err.message : '';
  return name === 'TimeoutError' || code === 'ABORT_ERR' || /timeout|timed out|超时/i.test(message);
}

function sendApiError(
  res: Response,
  status: number,
  error: string,
  code: ApiErrorCode,
  extra?: { provider?: string; details?: unknown }
): void {
  const body: ApiErrorBody = {
    error,
    code,
    ...(extra?.provider ? { provider: extra.provider } : {}),
    ...(extra?.details !== undefined ? { details: extra.details } : {}),
  };
  res.status(status).json(body);
}

export function sendAIError(res: Response, err: unknown, fallbackMessage: string): void {
  const timeout = isTimeoutError(err);
  if (err instanceof AIProviderError) {
    const status = timeout ? 504 : err.status >= 400 && err.status <= 599 ? err.status : 502;
    const code: ApiErrorCode = timeout
      ? 'upstream_timeout'
      : status >= 400 && status < 500
        ? 'invalid_request'
        : 'upstream_error';
    sendApiError(res, status, err.message, code, {
      provider: err.provider,
      details: err.detail,
    });
    return;
  }
  const message = err instanceof Error ? err.message : fallbackMessage;
  sendApiError(res, timeout ? 504 : 502, message, timeout ? 'upstream_timeout' : 'upstream_error');
}

function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const requestId = crypto.randomUUID();
  (req as RequestWithId).requestId = requestId;
  res.setHeader('x-request-id', requestId);
  const started = Date.now();
  res.on('finish', () => {
    console.log(
      JSON.stringify({
        method: req.method,
        path: req.path,
        status: res.statusCode,
        duration_ms: Date.now() - started,
        request_id: requestId,
      })
    );
  });
  next();
}

function logError(req: Request, route: string, err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  console.error(
    JSON.stringify({
      method: req.method,
      path: req.path,
      route,
      request_id: (req as RequestWithId).requestId ?? '',
      error: message,
    })
  );
}

const ALLOWED_ORIGIN_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * Simple Origin allowlist (ADR-005 定稿 §3.1): the server holds the upstream
 * AI keys, so cross-site browser requests must never reach the AI routes.
 * Same-origin calls (browser same-origin POST still sends Origin), curl /
 * server-to-server calls (no Origin) and localhost dev origins all pass;
 * anything else is 403 `forbidden` before any route handler runs.
 */
export function isAllowedOrigin(origin: unknown, requestHost?: string): boolean {
  if (typeof origin !== 'string' || !origin.trim()) return true;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  const hostname = url.hostname.toLowerCase();
  if (ALLOWED_ORIGIN_HOSTNAMES.has(hostname) || hostname.endsWith('.localhost')) return true;
  if (typeof requestHost === 'string' && requestHost.trim()) {
    const requestHostname = requestHost.trim().toLowerCase().split(':')[0].replace(/^\[|\]$/g, '');
    if (hostname === requestHostname) return true;
  }
  const appUrl = process.env.APP_URL;
  if (appUrl) {
    try {
      if (new URL(appUrl).hostname.toLowerCase() === hostname) return true;
    } catch {
      // invalid APP_URL: ignore
    }
  }
  return false;
}

export interface CreateAppOptions {
  /**
   * Explicit repository instance (tests / server.ts shutdown flushing). When
   * omitted, the `/api/repo/*` router lazily opens `SHIGUANG_DATA_DIR` on the
   * first data-plane request so AI-only usage never touches disk.
   */
  repository?: ServerRepository;
  /**
   * 认证/限流配置覆盖（测试用）。缺省从 env 解析：`SHIGUANG_AUTH_TOKEN`、
   * `SHIGUANG_AUTH_ENABLED`、`AI_RATE_LIMIT_PER_MIN`。
   */
  auth?: Partial<AuthConfig>;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const envAuth = resolveAuthConfig(process.env);
  const authConfig: AuthConfig = {
    enabled: options.auth?.enabled ?? envAuth.enabled,
    token: options.auth?.token !== undefined ? options.auth.token.trim() : envAuth.token,
    rateLimitPerMin:
      options.auth?.rateLimitPerMin !== undefined && options.auth.rateLimitPerMin > 0
        ? options.auth.rateLimitPerMin
        : envAuth.rateLimitPerMin,
    rateLimitWindowMs:
      options.auth?.rateLimitWindowMs !== undefined && options.auth.rateLimitWindowMs > 0
        ? options.auth.rateLimitWindowMs
        : envAuth.rateLimitWindowMs,
  };
  // 显式传入 token 但未指定 enabled 时，按「有 token 即启用」处理（测试便利）。
  if (options.auth?.token !== undefined && options.auth.enabled === undefined) {
    authConfig.enabled = authConfig.token.length > 0;
  }
  const rateLimiter = new SlidingWindowRateLimiter(
    authConfig.rateLimitPerMin,
    authConfig.rateLimitWindowMs
  );
  const app = express();
  app.use(requestLogger);
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!isAllowedOrigin(req.headers.origin, req.headers.host)) {
      sendApiError(res, 403, '跨域来源被拒绝：仅允许本机或 APP_URL 配置的来源。', 'forbidden');
      return;
    }
    next();
  });
  // F-07：bearer token 认证（白名单仅 GET /api/health 与 /api/repo/health）+
  // AI 路由滑动窗口限流。回环无 token 场景 authConfig.enabled=false 直接放行。
  app.use(createAuthMiddleware(authConfig));
  app.use(createRateLimitMiddleware(rateLimiter));
  // Body-parser limits are route-aware: metadata writes stay at 2MB, while
  // triage (inline data_url) gets 10MB and batch writes get 5MB. Raw blob
  // uploads bypass JSON entirely (see routes.ts POST /blobs/raw).
  const jsonMetaParser = express.json({ limit: MAX_JSON_BYTES });
  const jsonTriageParser = express.json({ limit: MAX_TRIAGE_JSON_BYTES });
  const jsonBatchParser = express.json({ limit: MAX_BATCH_JSON_BYTES });
  app.use((req: Request, res: Response, next: NextFunction) => {
    // Raw blob uploads read the original byte stream with express.raw in
    // routes.ts; never let the JSON parser consume their body.
    if (req.path === '/api/repo/blobs/raw') {
      next();
      return;
    }
    if (req.path === '/api/ai/triage') {
      jsonTriageParser(req, res, next);
      return;
    }
    if (req.path === '/api/repo/batch') {
      jsonBatchParser(req, res, next);
      return;
    }
    jsonMetaParser(req, res, next);
  });

  app.get('/api/health', (req: Request, res: Response) => {
    const auth = (req as AuthRequest).auth;
    if (auth?.required && !auth.authenticated) {
      // 匿名运维探测只暴露存活状态，不暴露引擎/密钥配置。
      res.json({ ok: true });
      return;
    }
    const engines = describeAIEngines();
    res.json({
      ok: true,
      hasBuiltinAI: Boolean(process.env.GEMINI_API_KEY),
      hasCustomAIKey: Boolean(process.env.BYO_AI_API_KEY),
      engines: {
        chat: {
          default_provider: engines.chat.default_provider,
          active_provider: engines.chat.active_provider,
        },
        embedding: {
          default_provider: engines.embedding.default_provider,
          active_provider: engines.embedding.active_provider,
        },
        asr: {
          default_provider: engines.asr.default_provider,
          active_provider: engines.asr.active_provider,
        },
        vision: {
          enabled: engines.vision.enabled,
          active_provider: engines.vision.active_provider,
        },
      },
    });
  });

  /** Provider descriptors for the settings UI (no secrets). */
  app.get('/api/ai/providers', (_req: Request, res: Response) => {
    res.json(describeAIEngines());
  });

  // 外部服务健康检查（需求 10）：逐项轻量探测，5s 超时 + 并发 3 + 服务端 5 分钟缓存；
  // `?refresh=1` 强制重探，`?only=<id>` 只探单项（设置页行内「检测」按钮）。
  app.get('/api/ai/services/health', async (req: Request, res: Response) => {
    try {
      const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const only =
        typeof req.query.only === 'string' && req.query.only.trim()
          ? req.query.only.trim()
          : undefined;
      // 运行时 provider 切换（存在 repo meta）也会改变「当前生效 provider」列。
      let semanticChoice = null;
      const repoForMeta = repository;
      if (repoForMeta?.getMeta) {
        try {
          semanticChoice = normalizeSemanticProviderChoice(
            await repoForMeta.getMeta<string>(SEMANTIC_PROVIDER_META_KEY)
          );
        } catch {
          semanticChoice = null;
        }
      }
      const health = await runExternalServicesHealth({ refresh, only, semanticChoice });
      res.json(health);
    } catch (err) {
      logError(req, '/api/ai/services/health', err);
      sendApiError(res, 500, '外部服务检测失败。', 'internal_error');
    }
  });

  app.post(
    '/api/ai/transcribe',
    express.raw({ type: 'multipart/form-data', limit: MAX_TRANSCRIBE_BYTES }),
    async (req: Request, res: Response) => {
      try {
        const contentType = req.headers['content-type'] ?? '';
        const body = Buffer.isBuffer(req.body) ? req.body : null;
        if (!body || !contentType.toLowerCase().startsWith('multipart/form-data')) {
          sendApiError(res, 400, '请以 multipart/form-data 上传音频文件（字段名 file）。', 'invalid_request');
          return;
        }

        const form = parseAudioMultipart(body, contentType);
        if (!form || form.data.byteLength === 0) {
          sendApiError(res, 400, '缺少音频数据，请重新录音或上传音频文件。', 'invalid_request');
          return;
        }

        const mimeType = (form.mime_type || 'audio/webm').toLowerCase();
        if (!mimeType.startsWith('audio/')) {
          sendApiError(res, 400, '音频格式无效，请重新录音。', 'invalid_request');
          return;
        }

        const { provider, source } = resolveTranscriptionProvider({
          model_name: form.fields.model,
          language: form.fields.language,
        });

        const result = await provider.transcribe({
          audio: form.data,
          mime_type: mimeType,
          filename: form.filename,
        });

        res.json({
          text: result.text,
          duration_ms: result.duration_ms,
          provider: result.provider_label,
          provider_id: result.provider_id,
          model: result.model,
          source,
          latency_ms: result.latency_ms,
        });
      } catch (err) {
        logError(req, '/api/ai/transcribe', err);
        sendAIError(res, err, '语音转文字失败');
      }
    }
  );

  app.post(
    '/api/ai/transcribe/stream',
    express.raw({ type: 'multipart/form-data', limit: MAX_TRANSCRIBE_BYTES }),
    async (req: Request, res: Response) => {
      const contentType = req.headers['content-type'] ?? '';
      const body = Buffer.isBuffer(req.body) ? req.body : null;
      if (!body || !contentType.toLowerCase().startsWith('multipart/form-data')) {
        sendApiError(res, 400, '请以 multipart/form-data 上传音频文件（字段名 file）。', 'invalid_request');
        return;
      }
      const form = parseAudioMultipart(body, contentType);
      if (!form || form.data.byteLength === 0) {
        sendApiError(res, 400, '缺少音频数据，请重新录音或上传音频文件。', 'invalid_request');
        return;
      }
      const mimeType = (form.mime_type || 'audio/webm').toLowerCase();
      if (!mimeType.startsWith('audio/')) {
        sendApiError(res, 400, '音频格式无效，请重新录音。', 'invalid_request');
        return;
      }

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });

      try {
        const cfg = readAIEngineConfig().transcription;
        const result = await streamTranscribeViaOpenAICompatible(
          {
            base_url: cfg.base_url,
            api_key: cfg.api_key,
            model: cfg.model,
            label: cfg.label,
            language: cfg.language,
            timeout_ms: cfg.timeout_ms,
          },
          {
            audio: form.data,
            mime_type: mimeType,
            filename: form.filename,
            model: form.fields.model,
            language: form.fields.language,
          },
          {
            onPartial: (cumulativeText: string) => {
              res.write(`data: ${JSON.stringify({ text: cumulativeText })}\n\n`);
            },
          }
        );
        res.write(
          `data: ${JSON.stringify({
            done: true,
            text: result.text,
            duration_ms: result.duration_ms,
            provider: result.provider_label,
            provider_id: result.provider_id,
            model: result.model,
            latency_ms: result.latency_ms,
          })}\n\n`
        );
        res.write('data: [DONE]\n\n');
        res.end();
      } catch (err) {
        logError(req, '/api/ai/transcribe/stream', err);
        res.write(
          `data: ${JSON.stringify({
            error: err instanceof Error ? err.message : '未知服务端错误',
            code: isTimeoutError(err) ? 'upstream_timeout' : 'upstream_error',
          })}\n\n`
        );
        res.end();
      }
    }
  );

  app.post('/api/ai/triage', async (req: Request, res: Response) => {
    try {
      const {
        text = '',
        modality = 'text',
        attachments = [],
        settings = {},
        tz_offset_minutes,
        time_zone,
        known_tags,
        contacts = [],
        self_contact_id,
      } = req.body ?? {};

      const cleanText = typeof text === 'string' ? text.trim() : '';
      const safeAttachments = sanitizeTriageAttachments(attachments);
      const safeContacts = sanitizeAttendeeContacts(contacts);
      if (!cleanText && safeAttachments.length === 0) {
        sendApiError(res, 400, '输入内容与附件不能同时为空。', 'invalid_request');
        return;
      }

      const promptVersion =
        settings && typeof settings.prompt_version === 'string' && settings.prompt_version
          ? settings.prompt_version
          : 'v1.0';

      const result = await runAITriage({
        text: cleanText,
        modality: typeof modality === 'string' ? modality : 'text',
        attachments: safeAttachments,
        settings,
        // Client local timezone (ADR-004 §2 时间规划): keep the model's
        // relative-time math anchored on the user's wall clock, not server UTC.
        ...(typeof tz_offset_minutes === 'number' ? { tz_offset_minutes } : {}),
        ...(typeof time_zone === 'string' ? { time_zone } : {}),
        ...(Array.isArray(known_tags)
          ? { known_tags: known_tags.filter((t: unknown): t is string => typeof t === 'string') }
          : {}),
        contacts: safeContacts,
        self_contact_id:
          typeof self_contact_id === 'string' && self_contact_id.trim()
            ? self_contact_id.trim().slice(0, 64)
            : null,
      });

      res.json({
        provider: result.provider_label,
        provider_id: result.provider_id,
        model_name: result.model_name,
        prompt_version: promptVersion,
        source: result.source,
        latency_ms: result.latency_ms,
        items: result.items,
        ...(result.answer ? { answer: result.answer } : {}),
        // ADR-019：图片降级信息（附件名清单 + 视觉通道状态），永不抛 400。
        ...(result.unreadable.length > 0 ? { unreadable: result.unreadable } : {}),
        ...(result.vision ? { vision: result.vision } : {}),
      });
    } catch (err) {
      logError(req, '/api/ai/triage', err);
      sendAIError(res, err, 'AI 分流失败');
    }
  });

  /**
   * 日程参与者实体解析（独立端点；AI 功能层）。
   * 请求：{ text, contacts, settings?, include_self?, self_contact_id? }
   * 响应：{ resolution, prompt_version, source }；LLM 抽取失败自动降级为确定性抽取（仍 200）。
   */
  app.post('/api/ai/attendees/resolve', async (req: Request, res: Response) => {
    try {
      const {
        text = '',
        contacts = [],
        settings = {},
        include_self,
        self_contact_id,
      } = req.body ?? {};
      const cleanText = typeof text === 'string' ? text.trim() : '';
      if (!cleanText) {
        sendApiError(res, 400, '输入内容不能为空。', 'invalid_request');
        return;
      }
      const safeContacts = sanitizeAttendeeContacts(contacts);
      let invoke: AttendeeLLMInvoke | null = null;
      let source = 'deterministic';
      try {
        const resolved = resolveChatProvider(settings);
        source = resolved.source;
        const provider = resolved.provider;
        invoke = async (prompt, systemInstruction) => {
          const result = await provider.complete({
            messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
            system_instruction: systemInstruction,
            response_format: 'json_object',
            temperature: 0,
          });
          return result.text;
        };
      } catch {
        // 无可用引擎 / 配置无效：降级为确定性抽取，不报错。
        invoke = null;
      }
      const resolution = await resolveAttendeesWithLLM({
        text: cleanText,
        contacts: safeContacts,
        invoke,
        ...(typeof include_self === 'boolean' ? { includeSelf: include_self } : {}),
        selfContactId:
          typeof self_contact_id === 'string' && self_contact_id.trim()
            ? self_contact_id.trim().slice(0, 64)
            : null,
      });
      res.json({
        resolution,
        prompt_version: ATTENDEE_RESOLUTION_CONFIG.prompt_version,
        source,
      });
    } catch (err) {
      logError(req, '/api/ai/attendees/resolve', err);
      sendAIError(res, err, '参与者解析失败');
    }
  });

  /**
   * A1 最小 Agent（ADR-007 Phase A）：工具清单已注入模型 → 输出 steps[] →
   * 客户端 Orchestrator 顺序执行。服务端不存对象，只做推理与形状清洗。
   */
  app.post('/api/ai/agent', async (req: Request, res: Response) => {
    try {
      const {
        text = '',
        scope = '',
        candidates = '',
        schema_digest = '',
        rules_hint = '',
        settings = {},
        tz_offset_minutes,
        time_zone,
        allowed_spec_urns,
        target_object_id,
        observations,
        round,
        attachments = [],
      } = req.body ?? {};

      const cleanText = typeof text === 'string' ? text.trim() : '';
      if (!cleanText) {
        sendApiError(res, 400, '输入内容不能为空。', 'invalid_request');
        return;
      }

      let roundValue: number | undefined;
      if (round !== undefined && round !== null) {
        if (
          typeof round !== 'number' ||
          !Number.isInteger(round) ||
          round < 1 ||
          round > AGENT_MAX_ROUNDS
        ) {
          sendApiError(
            res,
            400,
            `round 必须是 1..${AGENT_MAX_ROUNDS} 的整数。`,
            'invalid_request',
            { details: { max_rounds: AGENT_MAX_ROUNDS } }
          );
          return;
        }
        roundValue = round;
      }

      const promptVersion =
        settings && typeof settings.prompt_version === 'string' && settings.prompt_version
          ? settings.prompt_version
          : 'v1.0';

      // ADR-019：agent 只接收形状清洗后的附件元数据（正文可注入，图片记 corrections）。
      const safeAgentAttachments = sanitizeTriageAttachments(attachments);

      const result = await runAIAgent({
        text: cleanText,
        scope: typeof scope === 'string' ? scope : '',
        candidates: typeof candidates === 'string' ? candidates : '',
        schema_digest: typeof schema_digest === 'string' ? schema_digest : '',
        rules_hint: typeof rules_hint === 'string' ? rules_hint : '',
        settings,
        ...(typeof tz_offset_minutes === 'number' ? { tz_offset_minutes } : {}),
        ...(typeof time_zone === 'string' ? { time_zone } : {}),
        ...(Array.isArray(allowed_spec_urns)
          ? {
              allowed_spec_urns: allowed_spec_urns.filter(
                (urn: unknown): urn is string => typeof urn === 'string' && Boolean(urn.trim())
              ),
            }
          : {}),
        ...(typeof target_object_id === 'string' && target_object_id.trim()
          ? { target_object_id: target_object_id.trim() }
          : {}),
        ...(observations !== undefined ? { observations } : {}),
        ...(roundValue !== undefined ? { round: roundValue } : {}),
        ...(safeAgentAttachments.length > 0 ? { attachments: safeAgentAttachments } : {}),
      });

      res.json({
        provider: result.provider_label,
        provider_id: result.provider_id,
        model_name: result.model_name,
        prompt_version: promptVersion,
        source: result.source,
        latency_ms: result.latency_ms,
        steps: result.steps,
        round: result.round,
        ...(result.done === true ? { done: true } : {}),
        ...(result.observations ? { observations: result.observations } : {}),
        ...(result.answer ? { answer: result.answer } : {}),
        ...(result.corrections.length > 0 ? { corrections: result.corrections } : {}),
      });
    } catch (err) {
      logError(req, '/api/ai/agent', err);
      sendAIError(res, err, 'AI 助理执行规划失败');
    }
  });

  /**
   * 反馈驱动的偏好提炼（ADR-014）：客户端把本地 AI 调试日志里**带反馈**的记录
   * 裁剪后传上来，由真实模型归纳候选偏好。服务端不存偏好、不写 system prompt；
   * `evidence_log_ids` 必须命中入参日志 id，上游不可达 → 502 `upstream_error`，
   * 绝不返回编造的偏好。
   */
  app.post('/api/ai/preferences/distill', async (req: Request, res: Response) => {
    try {
      const { feedback_logs = [], settings = {} } = req.body ?? {};
      const result = await runPreferenceDistill({
        feedbackLogs: feedback_logs,
        settings,
      });

      res.json({
        provider: result.provider_label,
        provider_id: result.provider_id,
        model_name: result.model_name,
        source: result.source,
        latency_ms: result.latency_ms,
        considered: result.considered,
        rejected: result.rejected,
        preferences: result.preferences,
      });
    } catch (err) {
      logError(req, '/api/ai/preferences/distill', err);
      sendAIError(res, err, '偏好提炼失败');
    }
  });

  // OCR（需求 7）：SiliconFlow PaddleOCR-VL。两条输入：multipart 上传新图片
  // （字段 file）或 JSON `{ blob_id }` 指已存在的附件。密钥只在服务端。
  const ocrFailureStatus = (reason: OcrFailureReason): number => {
    if (reason === 'invalid_request') return 400;
    if (reason === 'payload_too_large') return 413;
    if (reason === 'not_configured') return 503;
    if (reason === 'upstream_timeout') return 504;
    return 502;
  };
  const ocrFailureCode = (reason: OcrFailureReason): ApiErrorCode => {
    if (reason === 'invalid_request') return 'invalid_request';
    if (reason === 'payload_too_large') return 'payload_too_large';
    if (reason === 'upstream_timeout') return 'upstream_timeout';
    return 'upstream_error';
  };
  app.post(
    '/api/ai/ocr',
    express.raw({ type: 'multipart/form-data', limit: MAX_OCR_UPLOAD_BYTES }),
    async (req: Request, res: Response) => {
      try {
        const contentType = String(req.headers['content-type'] ?? '');
        const config = readAIEngineConfig().ocr;
        let input: { data: Buffer; mimeType: string } | null = null;

        if (contentType.toLowerCase().startsWith('multipart/form-data')) {
          const body = Buffer.isBuffer(req.body) ? req.body : null;
          const form = body ? parseAudioMultipart(body, contentType) : null;
          if (!form || form.data.byteLength === 0) {
            sendApiError(res, 400, '缺少图片数据（multipart 字段名 file）。', 'invalid_request');
            return;
          }
          input = {
            data: form.data,
            mimeType: (form.mime_type || 'application/octet-stream').toLowerCase(),
          };
        } else {
          const blobId =
            req.body && typeof req.body.blob_id === 'string' ? req.body.blob_id.trim() : '';
          if (!blobId) {
            sendApiError(
              res,
              400,
              '请以 multipart 上传图片（字段名 file），或传入已存附件的 {"blob_id": "…"}。',
              'invalid_request'
            );
            return;
          }
          const blob = await getRepository().getBlob(blobId);
          if (!blob) {
            sendApiError(res, 404, '附件不存在或已删除。', 'not_found');
            return;
          }
          if (!blob.data_url) {
            sendApiError(res, 400, '该附件没有可读取的图片数据（可能已被清理或仍在远端对象存储）。', 'invalid_request');
            return;
          }
          const decoded = decodeDataUrl(blob.data_url);
          if (!decoded) {
            sendApiError(res, 400, '附件不是可识别的图片（base64 data URL）。', 'invalid_request');
            return;
          }
          input = decoded;
        }

        const result = await runOcrEngine(config, input);
        if (!result.ok) {
          sendApiError(res, ocrFailureStatus(result.reason), result.message, ocrFailureCode(result.reason), {
            details: { reason: result.reason, hint: result.hint },
          });
          return;
        }
        res.json({
          ok: true,
          text: result.text,
          chars: result.chars,
          truncated: result.truncated,
          provider: result.provider,
          model: result.model,
          latency_ms: result.latency_ms,
        });
      } catch (err) {
        logError(req, '/api/ai/ocr', err);
        sendAIError(res, err, 'OCR 识别失败');
      }
    }
  );

  app.post('/api/ai/embed', async (req: Request, res: Response) => {
    try {
      const { texts, text, settings = {}, model, dimension } = req.body ?? {};

      // Batch contract: `{ texts: string[] }` -> `{ vectors: number[][] }`.
      const requested: string[] = Array.isArray(texts)
        ? texts.filter((item: unknown): item is string => typeof item === 'string')
        : typeof text === 'string'
          ? [text]
          : [];
      const cleaned = requested.map((item) => item.trim()).filter(Boolean);

      if (cleaned.length === 0) {
        sendApiError(res, 400, '请提供待向量化的文本（texts 数组或 text 字符串）。', 'invalid_request');
        return;
      }
      if (cleaned.length > MAX_EMBED_TEXTS) {
        sendApiError(
          res,
          400,
          `单次最多向量化 ${MAX_EMBED_TEXTS} 段文本。`,
          'invalid_request',
          { details: { max_texts: MAX_EMBED_TEXTS } }
        );
        return;
      }
      if (cleaned.some((item) => item.length > MAX_EMBED_CHARS)) {
        sendApiError(
          res,
          400,
          `单段文本不能超过 ${MAX_EMBED_CHARS} 字符。`,
          'invalid_request',
          { details: { max_chars: MAX_EMBED_CHARS } }
        );
        return;
      }

      if (settings && typeof settings.base_url === 'string' && settings.base_url.trim()) {
        if (!isAllowedProxyUrl(settings.base_url.trim())) {
          sendApiError(res, 400, '向量端点 Base URL 无效（需 http/https）。', 'invalid_request');
          return;
        }
      }

      const { provider, source } = resolveEmbeddingProvider(settings);
      const result = await provider.embed({
        texts: cleaned,
        ...(typeof model === 'string' && model.trim() ? { model: model.trim() } : {}),
        ...(Number.isFinite(Number(dimension)) && Number(dimension) > 0
          ? { dimension: Number(dimension) }
          : {}),
      });

      res.json({
        provider: result.provider_label,
        provider_id: result.provider_id,
        model: result.model,
        dimension: result.dimension,
        count: result.vectors.length,
        source,
        latency_ms: result.latency_ms,
        vectors: result.vectors,
      });
    } catch (err) {
      logError(req, '/api/ai/embed', err);
      sendAIError(res, err, '向量化失败');
    }
  });

  // Data-plane API (ADR-008): server-side persistence for objects / raw entries /
  // search index / meta … backed by JSON files under SHIGUANG_DATA_DIR.
  let repository = options.repository ?? null;
  const getRepository = (): ServerRepository => {
    if (!repository) {
      const store = new PersistentStore({ dataDir: resolveDataDir() });
      // 二进制后端按 env 选择（ADR-017：默认 local，SHIGUANG_BLOB_STORE=s3 切对象存储）。
      repository = new ServerRepository(store, {
        blobStore: createBlobStoreFromEnv(process.env, {
          local_records: createStoreBlobRecordPort(store),
        }),
        // 懒加载路径（无 server.ts 显式启动）默认仍做同步自检。
      });
    }
    return repository;
  };

  // 语义（混合）检索（需求 8）：首次请求时附着索引监听并启动回填（只在
  // 这里 / server.ts 显式附着，普通仓储测试永远不会联网）。
  const semantic = () => attachSemanticIndex(getRepository());

  app.post('/api/ai/search', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const term = typeof body.term === 'string' ? body.term : '';
      if (typeof body.term !== 'string') {
        sendApiError(res, 400, '请提供检索词 term（字符串）。', 'invalid_request');
        return;
      }
      const response = await semantic().search(term, {
        ...(body.include_history === true ? { includeHistory: true } : {}),
        ...(typeof body.spec_urn === 'string' && body.spec_urn.trim()
          ? { specUrn: body.spec_urn.trim() }
          : {}),
      });
      res.json(response);
    } catch (err) {
      logError(req, '/api/ai/search', err);
      sendApiError(
        res,
        500,
        `混合检索失败：${err instanceof Error ? err.message : '未知错误'}`,
        'internal_error'
      );
    }
  });

  app.get('/api/ai/semantic/status', async (req: Request, res: Response) => {
    try {
      res.json(await semantic().status());
    } catch (err) {
      logError(req, '/api/ai/semantic/status', err);
      sendApiError(res, 500, '读取语义索引状态失败。', 'internal_error');
    }
  });

  app.post('/api/ai/semantic/reindex', async (req: Request, res: Response) => {
    try {
      const force = (req.body ?? {}).force !== false;
      const queued = await semantic().reindex(force);
      res.json({ ok: true, queued, force, status: await semantic().status() });
    } catch (err) {
      logError(req, '/api/ai/semantic/reindex', err);
      sendApiError(res, 500, '重建语义索引失败。', 'internal_error');
    }
  });

  // 切换语义检索 embedding provider（auto / local / siliconflow）：写入 repo meta，
  // 旧空间的向量自动失效并排队重嵌入（不同模型向量绝不混用比较）。
  app.post('/api/ai/semantic/provider', async (req: Request, res: Response) => {
    try {
      const raw = ((req.body ?? {}) as Record<string, unknown>).provider;
      const choice = normalizeSemanticProviderChoice(raw);
      if (!choice) {
        sendApiError(res, 400, 'provider 只能是 auto / local / siliconflow。', 'invalid_request');
        return;
      }
      const result = await semantic().setProviderChoice(choice);
      res.json({ ok: true, ...result, status: await semantic().status() });
    } catch (err) {
      logError(req, '/api/ai/semantic/provider', err);
      sendApiError(
        res,
        500,
        `切换语义 provider 失败：${err instanceof Error ? err.message : '未知错误'}`,
        'internal_error'
      );
    }
  });

  app.use('/api/repo', createRepoRouter({ getRepository }));

  // 剪藏服务端抓取（ADR-010）：POST /api/clip/capture。与 /api/repo 共享
  // 同一 repository 实例，HTML 存档 Blob 落在同一个数据目录。
  mountClipCaptureRoutes(app, { getRepository: () => getRepository() });

  // Agent 受控联网抓取（ADR-013）：POST /api/ai/fetch-page。唯一联网出口；
  // URL 必须逐字出现在用户原文里，且出站只带 URL（不带任何本地数据）。
  mountFetchPageRoute(app, { sendApiError });

  // 本地文档解析与在线阅读（ADR-016）：POST /api/doc/parse、
  // GET /api/doc/preview/:blob_id；只碰本机 /api/repo Blob 与可选本机工具。
  mountDocRoutes(app, { getRepository: () => getRepository(), sendApiError });

  // Unknown API routes return the unified error contract (before SPA fallback).
  app.use('/api', (_req: Request, res: Response) => {
    sendApiError(res, 404, 'API 路由不存在。', 'not_found');
  });

  // Body-parser / unexpected errors -> unified contract.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const e = err as { type?: string; status?: number; message?: string; limit?: number };
    if (e?.type === 'entity.too.large' || e?.status === 413) {
      const limit =
        typeof e.limit === 'number' && e.limit > 0
          ? e.limit
          : MAX_JSON_BYTES;
      const limitMb = Math.max(1, Math.round(limit / (1024 * 1024)));
      let message = `请求体超过 ${limitMb}MB JSON 上限。`;
      let hint: string | undefined;
      if (limit === MAX_BLOB_BYTES) {
        message = `附件原始字节超过 ${limitMb}MB 上限。`;
      } else if (limit === MAX_TRIAGE_JSON_BYTES) {
        message = `请求体超过 ${limitMb}MB 上限；大附件请先通过 POST /api/repo/blobs/raw 上传原始字节，再以 blob_id 引用。`;
        hint = '/api/repo/blobs/raw';
      } else if (limit === MAX_BATCH_JSON_BYTES) {
        message = `批量请求体超过 ${limitMb}MB 上限。`;
      }
      sendApiError(res, 413, message, 'payload_too_large', {
        details: { limit_bytes: limit, ...(hint ? { hint } : {}) },
      });
      return;
    }
    if (e?.type === 'entity.parse.failed' || e?.status === 400) {
      sendApiError(res, 400, '请求体格式无效。', 'invalid_request');
      return;
    }
    sendApiError(res, 502, e?.message ?? '未知服务端错误', 'internal_error');
  });

  return app;
}
