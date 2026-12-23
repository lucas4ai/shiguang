import {
  buildSearchDoc,
  rankByCosineSimilarity,
  vectorSearchAllowed,
  type ObjectEmbedding,
  type SemanticRetriever,
  type ShiguangObject,
} from '@shiguang/core';
import { embedTexts } from './aiClient';
import { repository } from '../adapters/indexeddb-repo';

/**
 * Browser SemanticRetriever implementation (ADR-003 §3.6 + 前端混合检索决策).
 *
 * NOT enabled by default. `embedQuery` calls the server's `/api/ai/embed`
 * batch endpoint; document vectors are lazily built and cached in the
 * IndexedDB `embeddings` store, ONLY for objects whose `privacy.allow_vector`
 * is true and `privacy.local_only` is false. All embedding failures are
 * swallowed by the caller so lexical search is never disrupted.
 */

/** `/api/ai/embed` accepts at most 64 texts per call. */
const MAX_EMBED_BATCH = 64;
const MAX_DOC_TEXT_CHARS = 1500;

export interface SemanticRetrieverDeps {
  embedTexts: (texts: string[]) => Promise<number[][]>;
  getObjects: (ids: string[]) => Promise<Array<ShiguangObject | null>>;
  getEmbedding: (objectId: string) => Promise<ObjectEmbedding | null>;
  putEmbedding: (record: ObjectEmbedding) => Promise<void>;
}

const defaultDeps: SemanticRetrieverDeps = {
  embedTexts: async (texts) => {
    const response = await embedTexts(texts);
    return response.vectors;
  },
  getObjects: (ids) => Promise.all(ids.map((id) => repository.getObject(id))),
  getEmbedding: (id) => repository.getEmbedding(id),
  putEmbedding: (record) => repository.putEmbedding(record),
};

function docEmbeddingText(obj: ShiguangObject): string {
  const doc = buildSearchDoc(obj);
  return `${doc.title} ${doc.body}`.slice(0, MAX_DOC_TEXT_CHARS);
}

export class ApiSemanticRetriever implements SemanticRetriever {
  constructor(private readonly deps: SemanticRetrieverDeps = defaultDeps) {}

  async embedQuery(text: string): Promise<number[]> {
    const vectors = await this.deps.embedTexts([text]);
    return vectors[0] ?? [];
  }

  async rankByCosine(
    embedding: number[],
    candidateIds: string[]
  ): Promise<Array<{ object_id: string; similarity: number }>> {
    if (embedding.length === 0 || candidateIds.length === 0) return [];

    const objects = await this.deps.getObjects(candidateIds);
    const allowed = objects.filter(
      (obj): obj is ShiguangObject => Boolean(obj) && vectorSearchAllowed(obj!.privacy)
    );
    if (allowed.length === 0) return [];

    const cached = new Map<string, ObjectEmbedding>();
    for (const obj of allowed) {
      const row = await this.deps.getEmbedding(obj.object_id);
      if (row && row.vector.length === embedding.length) cached.set(obj.object_id, row);
    }

    // Lazy cache fill: embed at most one batch of unseen docs per query, so
    // opting in never triggers a full-corpus embedding storm.
    const missing = allowed.filter((obj) => !cached.has(obj.object_id)).slice(0, MAX_EMBED_BATCH);
    if (missing.length > 0) {
      try {
        const vectors = await this.deps.embedTexts(missing.map(docEmbeddingText));
        for (let i = 0; i < missing.length; i += 1) {
          const vector = vectors[i];
          if (!vector || vector.length === 0) continue;
          const record: ObjectEmbedding = {
            object_id: missing[i]!.object_id,
            vector,
            model: 'local-embed',
            dimension: vector.length,
            updated_at: new Date().toISOString(),
          };
          await this.deps.putEmbedding(record);
          cached.set(record.object_id, record);
        }
      } catch {
        // silent skip: cached candidates are still ranked, lexical search unaffected
      }
    }

    return rankByCosineSimilarity(
      embedding,
      allowed.map((obj) => ({
        object_id: obj.object_id,
        embedding: cached.get(obj.object_id)?.vector,
      }))
    );
  }
}

export const semanticRetriever: SemanticRetriever = new ApiSemanticRetriever();
