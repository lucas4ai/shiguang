/**
 * 前端 AI 标签工具（R13 / 需求 2）：判定逻辑与阈值集中在 `@shiguang/core`
 * 的 `ai-tagger`，这里只做客户端适配（标签来源标记、建议标签拆分、兼容旧调用）。
 */
import {
  AI_TAG_CONFIG,
  aiTagsOf,
  mergeAITags,
  normalizeAITagCandidates,
  selectAITags,
  tagsAreSimilar,
} from '@shiguang/core';

export { AI_TAG_CONFIG, aiTagsOf, mergeAITags, normalizeAITagCandidates, selectAITags, tagsAreSimilar };

export interface TriageTagSource {
  known_tags?: readonly string[];
  max_tags?: number;
}

export interface SanitizedTagsResult {
  tags: string[];
  rejected: string[];
}

/** 兼容旧调用：客户端预览 AI 标签时的严格判定（与服务端同一套规则）。 */
export function sanitizeAITags(
  rawTags: readonly unknown[],
  source: TriageTagSource = {}
): SanitizedTagsResult {
  const result = selectAITags(rawTags, {
    knownTags: source.known_tags ?? [],
    ...(source.max_tags !== undefined ? { maxTags: source.max_tags } : {}),
  });
  return { tags: result.tags, rejected: result.rejected.map((item) => item.tag) };
}

/** 从对象读取 AI 打的标签（与用户手动标签区分显示）。 */
export function aiTagsOfObject(obj: {
  tags?: readonly string[];
  tag_sources?: unknown;
  field_locks?: Record<string, unknown>;
}): string[] {
  const tags = obj.tags ?? [];
  if (obj.tag_sources) return aiTagsOf(obj.tag_sources, tags);
  // 旧数据兜底：只有 field_locks.ai_tags 标记（整对象标签来自 AI）时全部视为 AI 标签。
  return obj.field_locks?.ai_tags ? [...tags] : [];
}

/** 生成新对象的 tag_sources：AI 打上的记 'ai'，其余 'user'。 */
export function buildTagSources(
  tags: readonly string[],
  aiTags: readonly string[]
): Record<string, 'ai' | 'user'> {
  const aiSet = new Set(aiTags);
  const out: Record<string, 'ai' | 'user'> = {};
  for (const tag of tags) out[tag] = aiSet.has(tag) ? 'ai' : 'user';
  return out;
}

/**
 * 用户确认/修改标签后的 tag_sources：
 * - 保留仍然存在的旧来源；
 * - 新加的标签记为 'user'（用户主动输入 = 已确认）；
 * - 被移除的标签不再保留来源。
 */
export function reconcileTagSources(
  nextTags: readonly string[],
  prevSources: unknown,
  prevAiTagsFallback: readonly string[] = []
): Record<string, 'ai' | 'user'> {
  const prev: Record<string, unknown> =
    prevSources && typeof prevSources === 'object' && !Array.isArray(prevSources)
      ? (prevSources as Record<string, unknown>)
      : {};
  const out: Record<string, 'ai' | 'user'> = {};
  for (const tag of nextTags) {
    if (prev[tag] === 'ai') out[tag] = 'ai';
    else if (prev[tag] === 'user') out[tag] = 'user';
    else out[tag] = prevAiTagsFallback.includes(tag) ? 'ai' : 'user';
  }
  return out;
}

/** 标签来源（缺省 user）。 */
export function tagSourceOf(
  tagSources: unknown,
  tag: string,
  aiTagsFallback: readonly string[] = []
): 'ai' | 'user' {
  if (tagSources && typeof tagSources === 'object' && !Array.isArray(tagSources)) {
    const map = tagSources as Record<string, unknown>;
    if (map[tag] === 'ai') return 'ai';
    if (map[tag] === 'user') return 'user';
  }
  return aiTagsFallback.includes(tag) ? 'ai' : 'user';
}
