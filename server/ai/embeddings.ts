/**
 * OpenAI-compatible embedding client shared by both semantic search providers
 * (requirement 8 follow-up):
 * - `local` — the deployment's existing `AI_EMBEDDING_*` service (WeMM), and
 * - `siliconflow` — SiliconFlow `BAAI/bge-m3`.
 *
 * Wire format: `POST {base_url}/embeddings` with `{ model, input: string[] }`
 * (+ optional dimension field) and `Authorization: Bearer <key>`. Verified live
 * against both endpoints on 2026-12-29 (both 1024-dim).
 *
 * Never throws: callers get `{ ok: true, vectors, provider, model, dimension }`
 * or a typed failure with an actionable hint, so semantic recall can degrade to
 * the next provider / lexical search without crashing.
 */
import type { SemanticProviderConfig } from './config';
import { truncate } from './net';

export type EmbeddingFailureReason =
  | 'not_configured'
  | 'auth_failed'
  | 'quota_exceeded'
  | 'model_unavailable'
  | 'upstream_timeout'
  | 'network_error'
  | 'upstream_error';

export interface EmbeddingSuccess {
  ok: true;
  vectors: number[][];
  /** Provider id that produced the vectors (`local` | `siliconflow`). */
  provider: string;
  model: string;
  dimension: number;
  latency_ms: number;
}

export interface EmbeddingFailure {
  ok: false;
  reason: EmbeddingFailureReason;
  message: string;
  hint: string;
}

export type EmbeddingOutcome = EmbeddingSuccess | EmbeddingFailure;

function failure(
  reason: EmbeddingFailureReason,
  message: string,
  hint: string
): EmbeddingFailure {
  return { ok: false, reason, message, hint };
}

function chunk<T>(items: T[], size: number): T[][] {
  const batches: T[][] = [];
  const step = Math.max(1, size);
  for (let i = 0; i < items.length; i += step) batches.push(items.slice(i, i + step));
  return batches;
}

function credentialHint(config: SemanticProviderConfig): string {
  return config.id === 'local'
    ? '核对服务端 AI_EMBEDDING_BASE_URL / AI_EMBEDDING_API_KEY / AI_EMBEDDING_MODEL（本地既有 embedding 服务）。'
    : '核对服务端 SILICONFLOW_API_KEY / SILICONFLOW_EMBEDDING_MODEL（默认 BAAI/bge-m3）。';
}

export async function embedWithProviderConfig(
  config: SemanticProviderConfig,
  texts: string[],
  options: { timeoutMs?: number } = {}
): Promise<EmbeddingOutcome> {
  if (!config.configured || !config.base_url || !config.model) {
    return failure(
      'not_configured',
      `语义向量引擎「${config.label}」尚未配置。`,
      credentialHint(config)
    );
  }
  const inputs = texts.map((text) => (text ?? '').trim()).filter(Boolean);
  if (inputs.length === 0) {
    return failure('upstream_error', '没有可向量化的文本。', '检查对象内容是否为空。');
  }

  const timeoutMs = options.timeoutMs ?? config.timeout_ms;
  const started = Date.now();
  const vectors: number[][] = [];
  let model = config.model;

  for (const batch of chunk(inputs, config.batch_size)) {
    const body: Record<string, unknown> = { model: config.model, input: batch };
    if (config.dimension > 0 && config.dimension_param !== 'off') {
      body[config.dimension_param] = config.dimension;
    }

    let upstream: Response;
    try {
      upstream = await fetch(`${config.base_url}/embeddings`, {
        method: 'POST',
        headers: {
          ...(config.api_key ? { Authorization: `Bearer ${config.api_key}` } : {}),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      const timedOut =
        err instanceof Error &&
        (err.name === 'TimeoutError' || /timeout|timed out|aborted/i.test(err.message));
      return timedOut
        ? failure(
            'upstream_timeout',
            `向量服务「${config.label}」超时（${timeoutMs}ms）。`,
            '稍后重试；语义召回本次自动退回下一个 provider / 关键词检索。'
          )
        : failure(
            'network_error',
            `无法连接向量服务「${config.label}」：${truncate(raw, 200)}`,
            '检查服务器到该端点的网络 / 隧道状态后重试。'
          );
    }

    if (!upstream.ok) {
      const rawBody = await upstream.text().catch(() => '');
      const snippet = truncate(rawBody, 320);
      if (upstream.status === 401 || upstream.status === 403) {
        return failure('auth_failed', `向量服务「${config.label}」密钥无效或无权限。`, credentialHint(config));
      }
      if (upstream.status === 429) {
        return failure(
          'quota_exceeded',
          `向量服务「${config.label}」限流或额度不足。`,
          '稍后重试；或检查该服务的额度 / 免费配额。'
        );
      }
      if (/model.*(not\s*found|not\s*exist|invalid|unavailable)|model_not_found/i.test(rawBody)) {
        return failure(
          'model_unavailable',
          `向量模型不可用：${snippet || config.model}`,
          credentialHint(config)
        );
      }
      return failure(
        'upstream_error',
        `向量服务「${config.label}」返回 HTTP ${upstream.status}${snippet ? `：${snippet}` : ''}`,
        '稍后重试；本次语义召回已自动退回下一个 provider / 关键词检索。'
      );
    }

    const payload = (await upstream.json().catch(() => null)) as {
      model?: string;
      data?: Array<{ index?: number; embedding?: number[] }>;
    } | null;
    const rows = payload?.data;
    if (!Array.isArray(rows) || rows.length === 0) {
      return failure('upstream_error', '向量服务未返回 embedding 数据。', '稍后重试。');
    }
    if (typeof payload?.model === 'string' && payload.model.trim()) model = payload.model;
    const ordered = [...rows].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    for (const row of ordered) {
      if (!Array.isArray(row.embedding) || row.embedding.length === 0) {
        return failure('upstream_error', '向量服务返回了空向量。', '稍后重试。');
      }
      if (config.dimension > 0 && row.embedding.length !== config.dimension) {
        return failure(
          'upstream_error',
          `向量维度不符：期望 ${config.dimension}，实际 ${row.embedding.length}。`,
          config.id === 'local'
            ? '修正 AI_EMBEDDING_DIMENSION（WeMM 为 1024）或设为 0 自动接受。'
            : '修正 AI_SEMANTIC_DIMENSION（bge-m3 为 1024）或设为 0 自动接受。'
        );
      }
      vectors.push(row.embedding);
    }
  }

  return {
    ok: true,
    vectors,
    provider: config.id,
    model,
    dimension: vectors[0]?.length ?? 0,
    latency_ms: Date.now() - started,
  };
}
