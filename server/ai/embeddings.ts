/**
 * SiliconFlow embedding client for semantic (hybrid) search (requirement 8).
 *
 * OpenAI-compatible `POST {base_url}/embeddings` with `{ model, input: string[] }`
 * and `Authorization: Bearer <SILICONFLOW_API_KEY>`. Verified live against
 * `BAAI/bge-m3` on 2026-12-29 (1024-dim vectors, ~0.2s per small batch).
 *
 * Never throws: callers get `{ ok: true, vectors }` or a typed failure with an
 * actionable hint, so semantic recall can degrade to lexical without crashing.
 */
import type { SemanticSearchConfig } from './config';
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

export async function embedWithSemanticEngine(
  config: SemanticSearchConfig,
  texts: string[],
  options: { timeoutMs?: number } = {}
): Promise<EmbeddingOutcome> {
  if (!config.enabled || !config.base_url || !config.model) {
    return failure(
      'not_configured',
      '语义向量引擎尚未配置：需要服务端设置 SILICONFLOW_API_KEY。',
      '在服务端本地环境文件（.env）填写 SILICONFLOW_API_KEY 后重启服务。'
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
    if (config.dimension > 0) body.dimensions = config.dimension;

    let upstream: Response;
    try {
      upstream = await fetch(`${config.base_url}/embeddings`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.api_key}`,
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
            `向量服务超时（${timeoutMs}ms）。`,
            '稍后重试；语义召回本次自动退回关键词检索。'
          )
        : failure(
            'network_error',
            `无法连接向量服务：${truncate(raw, 200)}`,
            '检查服务器到 api.siliconflow.cn 的网络后重试。'
          );
    }

    if (!upstream.ok) {
      const rawBody = await upstream.text().catch(() => '');
      const snippet = truncate(rawBody, 320);
      if (upstream.status === 401 || upstream.status === 403) {
        return failure(
          'auth_failed',
          '向量服务密钥无效或无权限。',
          '核对服务端 SILICONFLOW_API_KEY 后重启服务。'
        );
      }
      if (upstream.status === 429) {
        return failure(
          'quota_exceeded',
          '向量服务限流或额度不足。',
          '稍后重试；或在 SiliconFlow 控制台检查额度。'
        );
      }
      if (/model.*(not\s*found|not\s*exist|invalid|unavailable)|model_not_found/i.test(rawBody)) {
        return failure(
          'model_unavailable',
          `向量模型不可用：${snippet || config.model}`,
          '核对 SILICONFLOW_EMBEDDING_MODEL（默认 BAAI/bge-m3）是否在 SiliconFlow 模型列表中。'
        );
      }
      return failure(
        'upstream_error',
        `向量服务返回 HTTP ${upstream.status}${snippet ? `：${snippet}` : ''}`,
        '稍后重试；本次语义召回已自动退回关键词检索。'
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
          '修正 AI_SEMANTIC_DIMENSION（bge-m3 为 1024）或设为 0 自动接受。'
        );
      }
      vectors.push(row.embedding);
    }
  }

  return {
    ok: true,
    vectors,
    model,
    dimension: vectors[0]?.length ?? 0,
    latency_ms: Date.now() - started,
  };
}
