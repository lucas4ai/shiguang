/**
 * Semantic embedding provider abstraction (requirement 8 follow-up).
 *
 * Two adapters behind one interface:
 * - `local` — the existing `AI_EMBEDDING_*` service (WeMM Embedding Omni);
 * - `siliconflow` — SiliconFlow `BAAI/bge-m3`.
 *
 * `AI_SEMANTIC_EMBEDDING_PROVIDER=auto` (default) prefers the configured local
 * service and falls back to SiliconFlow; `local` / `siliconflow` put that one
 * first. The other configured provider stays in the chain as the query-time
 * fallback (local 失败 → siliconflow → 关键词). Vectors are never compared
 * across spaces: a query vector is only ranked against vectors produced by the
 * same provider + model (+ matching dimension).
 */
import type {
  SemanticEmbeddingProviderChoice,
  SemanticEmbeddingProviderId,
  SemanticProviderConfig,
  SemanticSearchConfig,
} from './config';
import { embedWithProviderConfig, type EmbeddingOutcome } from './embeddings';

export interface SemanticEmbeddingProvider {
  id: SemanticEmbeddingProviderId;
  label: string;
  model: string;
  base_url: string;
  /** Configured expected dimension (0 = derive from the endpoint). */
  dimension: number;
  /** Calibrated cosine floor for this provider's score distribution. */
  min_similarity: number;
  configured: boolean;
  /** Stable vector-space key; rows with a different key are never compared. */
  space: string;
  embed(texts: string[], options?: { timeoutMs?: number }): Promise<EmbeddingOutcome>;
}

export function buildProvider(config: SemanticProviderConfig): SemanticEmbeddingProvider {
  return {
    id: config.id,
    label: config.label,
    model: config.model,
    base_url: config.base_url,
    dimension: config.dimension,
    min_similarity: config.min_similarity,
    configured: config.configured,
    space: `${config.id}::${config.model}`,
    embed: (texts, options) => embedWithProviderConfig(config, texts, options),
  };
}

/** Validates a stored/UI provider choice; returns null for unknown values. */
export function normalizeSemanticProviderChoice(raw: unknown): SemanticEmbeddingProviderChoice | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().toLowerCase();
  if (value === 'auto' || value === 'local' || value === 'siliconflow') return value;
  return null;
}

export interface ResolvedSemanticProviders {
  /** Choice that actually drives ordering (meta override wins over env). */
  choice: SemanticEmbeddingProviderChoice;
  configured_choice: SemanticEmbeddingProviderChoice;
  override: SemanticEmbeddingProviderChoice | null;
  primary: SemanticEmbeddingProvider | null;
  fallback: SemanticEmbeddingProvider | null;
  /** Configured providers in attempt order (primary → fallback). */
  chain: SemanticEmbeddingProvider[];
}

export function resolveSemanticProviders(
  config: SemanticSearchConfig,
  override?: SemanticEmbeddingProviderChoice | null
): ResolvedSemanticProviders {
  const effective = override ?? config.provider;
  const local = buildProvider(config.local);
  const siliconflow = buildProvider(config.siliconflow);
  const order =
    effective === 'siliconflow' ? [siliconflow, local] : [local, siliconflow];
  const chain = order.filter((provider) => provider.configured);
  return {
    choice: effective,
    configured_choice: config.provider,
    override: override ?? null,
    primary: chain[0] ?? null,
    fallback: chain[1] ?? null,
    chain,
  };
}

/** True when `row` matches the provider's vector space (never compare across models). */
export function rowMatchesProvider(
  row: { provider?: string | null; model?: string | null; dimension?: number | null; vector?: number[] },
  provider: SemanticEmbeddingProvider,
  vectorLength?: number | null
): boolean {
  if ((row.provider ?? '') !== provider.id) return false;
  if ((row.model ?? '') !== provider.model) return false;
  const dim = vectorLength ?? row.dimension ?? row.vector?.length ?? 0;
  if (provider.dimension > 0 && dim !== provider.dimension) return false;
  if (vectorLength && row.vector && row.vector.length !== vectorLength) return false;
  return true;
}
