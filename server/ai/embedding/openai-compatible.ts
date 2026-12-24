/**
 * OpenAI-compatible embedding adapter.
 *
 * Works with WeMM-Embedding-Omni (`/v1/embeddings`), OpenAI, vLLM, LM Studio
 * and Ollama. The dimension field name differs between servers, so it is
 * configurable: `dimension` (WeMM/vLLM), `dimensions` (OpenAI) or `off`.
 */
import {
  AIProviderError,
  type EmbeddingProvider,
  type EmbeddingRequest,
  type EmbeddingResult,
} from '../types';
import { isLocalEndpoint, truncate } from '../net';

export interface OpenAICompatibleEmbeddingConfig {
  base_url: string;
  api_key: string;
  model: string;
  dimension: number;
  dimension_param?: 'dimension' | 'dimensions' | 'off';
  label?: string;
  timeout_ms?: number;
}

const MAX_BATCH = 32;

function chunk<T>(items: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size) batches.push(items.slice(i, i + size));
  return batches;
}

export function createOpenAICompatibleEmbeddingProvider(
  cfg: OpenAICompatibleEmbeddingConfig
): EmbeddingProvider {
  const baseUrl = cfg.base_url.trim().replace(/\/+$/, '');
  const defaultModel = cfg.model.trim();
  const defaultDimension = cfg.dimension > 0 ? cfg.dimension : 0;
  const dimensionParam = cfg.dimension_param ?? 'dimension';
  const timeoutMs = cfg.timeout_ms && cfg.timeout_ms > 0 ? cfg.timeout_ms : 120_000;
  const label = cfg.label?.trim() || 'OpenAI 兼容向量端点';

  return {
    id: 'openai_compatible',
    label,
    model: defaultModel,
    base_url: baseUrl,
    dimension: defaultDimension,
    configured: Boolean(baseUrl && defaultModel && (cfg.api_key || isLocalEndpoint(baseUrl))),
    async embed(req: EmbeddingRequest): Promise<EmbeddingResult> {
      if (!baseUrl) {
        throw new AIProviderError('openai_compatible', '向量端点缺少 Base URL。', 400);
      }
      const model = (req.model ?? defaultModel).trim();
      if (!model) {
        throw new AIProviderError('openai_compatible', '向量端点缺少模型名称。', 400);
      }

      const started = Date.now();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (cfg.api_key) headers.Authorization = `Bearer ${cfg.api_key}`;

      const vectors: number[][] = [];
      for (const batch of chunk(req.texts, MAX_BATCH)) {
        if (batch.length === 0) continue;
        const body: Record<string, unknown> = { model, input: batch };
        const dimension = req.dimension && req.dimension > 0 ? req.dimension : defaultDimension;
        if (dimension > 0 && dimensionParam !== 'off') body[dimensionParam] = dimension;

        let upstream: Response;
        try {
          upstream = await fetch(`${baseUrl}/embeddings`, {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(timeoutMs),
          });
        } catch (err) {
          const reason = err instanceof Error ? err.message : '网络错误';
          const timedOut = err instanceof Error &&
            (err.name === 'TimeoutError' || /timeout|timed out|aborted/i.test(err.message));
          throw new AIProviderError(
            'openai_compatible',
            timedOut
              ? `向量端点请求超时（${timeoutMs}ms）：${baseUrl}`
              : `无法连接向量端点 ${baseUrl}：${truncate(reason, 200)}`,
            timedOut ? 504 : 502
          );
        }

        if (!upstream.ok) {
          const errorBody = truncate(await upstream.text().catch(() => ''), 400);
          throw new AIProviderError(
            'openai_compatible',
            `向量端点返回 HTTP ${upstream.status}${errorBody ? `：${errorBody}` : ''}`,
            upstream.status >= 500 ? 502 : upstream.status
          );
        }

        const payload = (await upstream.json().catch(() => null)) as {
          data?: Array<{ index?: number; embedding?: number[] }>;
        } | null;
        const rows = payload?.data;
        if (!Array.isArray(rows) || rows.length === 0) {
          throw new AIProviderError('openai_compatible', '向量端点未返回 embedding 数据。', 502);
        }

        const ordered = [...rows].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
        for (const row of ordered) {
          if (!Array.isArray(row.embedding) || row.embedding.length === 0) {
            throw new AIProviderError('openai_compatible', '向量端点返回了空向量。', 502);
          }
          vectors.push(row.embedding);
        }
      }

      return {
        provider_id: 'openai_compatible',
        provider_label: label,
        model,
        dimension: vectors[0]?.length ?? 0,
        vectors,
        latency_ms: Date.now() - started,
      };
    },
  };
}
