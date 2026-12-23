/**
 * Google (Gemini) embedding adapter.
 *
 * Uses `models.embedContent` from @google/genai. Result vectors can be
 * truncated through `outputDimensionality` for MRL-capable models.
 */
import { GoogleGenAI } from '@google/genai';
import {
  AIProviderError,
  type EmbeddingProvider,
  type EmbeddingRequest,
  type EmbeddingResult,
} from '../types';
import { truncate } from '../net';

export interface GoogleEmbeddingConfig {
  api_key: string;
  model: string;
  dimension: number;
  task_type?: string;
  label?: string;
  timeout_ms?: number;
}

const MAX_BATCH = 32;

function chunk<T>(items: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size) batches.push(items.slice(i, i + size));
  return batches;
}

export function createGoogleEmbeddingProvider(cfg: GoogleEmbeddingConfig): EmbeddingProvider {
  const defaultModel = cfg.model.trim();
  const defaultDimension = cfg.dimension > 0 ? cfg.dimension : 0;
  const taskType = cfg.task_type?.trim() || 'RETRIEVAL_DOCUMENT';
  const timeoutMs = cfg.timeout_ms && cfg.timeout_ms > 0 ? cfg.timeout_ms : 120_000;
  const label = cfg.label?.trim() || 'Google Gemini Embedding';

  return {
    id: 'google',
    label,
    model: defaultModel,
    base_url: 'https://generativelanguage.googleapis.com',
    dimension: defaultDimension,
    configured: Boolean(cfg.api_key && defaultModel),
    async embed(req: EmbeddingRequest): Promise<EmbeddingResult> {
      if (!cfg.api_key) {
        throw new AIProviderError('google', '服务端未配置 GEMINI_API_KEY，无法使用 Google 向量引擎。', 503);
      }
      const model = (req.model ?? defaultModel).trim();
      if (!model) {
        throw new AIProviderError('google', 'Google 向量引擎缺少模型名称。', 400);
      }

      const started = Date.now();
      const ai = new GoogleGenAI({
        apiKey: cfg.api_key,
        httpOptions: { headers: { 'User-Agent': 'shiguang-server' } },
      });
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      const vectors: number[][] = [];
      try {
        const dimension = req.dimension && req.dimension > 0 ? req.dimension : defaultDimension;
        for (const batch of chunk(req.texts, MAX_BATCH)) {
          if (batch.length === 0) continue;
          const response = await ai.models.embedContent({
            model,
            contents: batch,
            config: {
              taskType: req.task_type ?? taskType,
              abortSignal: controller.signal,
              ...(dimension > 0 ? { outputDimensionality: dimension } : {}),
            },
          });
          for (const embedding of response.embeddings ?? []) {
            const values = embedding.values ?? [];
            if (values.length === 0) {
              throw new AIProviderError('google', 'Google 向量引擎返回了空向量。', 502);
            }
            vectors.push(values);
          }
        }
      } catch (err) {
        if (err instanceof AIProviderError) throw err;
        const reason = err instanceof Error ? err.message : '未知错误';
        throw new AIProviderError('google', `Google 向量调用失败：${truncate(reason, 400)}`, 502);
      } finally {
        clearTimeout(timer);
      }

      if (vectors.length === 0) {
        throw new AIProviderError('google', 'Google 向量引擎未返回向量。', 502);
      }

      return {
        provider_id: 'google',
        provider_label: label,
        model,
        dimension: vectors[0].length,
        vectors,
        latency_ms: Date.now() - started,
      };
    },
  };
}
