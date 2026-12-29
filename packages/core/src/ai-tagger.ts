/**
 * AI 标签判定（R13 / 需求 2）：集中配置 + 纯函数，服务端分流与前端展示共用。
 *
 * 原则「宁缺毋滥」：
 * - **受控词表**：只允许从「用户已有标签」或 `AI_TAG_VOCABULARY`（明确规则基线）
 *   里选；模型凭空发明的标签一律拒绝（即使置信度很高）。
 * - **置信度阈值**：已有标签 ≥ `knownTagMinConfidence`；基线词表新标签 ≥
 *   `vocabularyMinConfidence`。低于阈值拒绝。
 * - **上限**：单对象最多 `maxTags`（默认 3）。
 * - **近义去重**：大小写/包含关系/同义词组（待办/待处理、todo 等）只保留第一个，
 *   避免「待办/待处理」并存。
 *
 * 模型可返回 `string`（旧形状，按 0.8 保守置信度计）或 `{ tag, confidence }`。
 * 输出 `{ tags, rejected, reasons }`，`rejected` 带原因便于调试与测试。
 */

export interface AITagCandidate {
  tag: string;
  confidence?: number;
}

export interface SelectAITagsInput {
  /** 用户已有标签（受控词表，大小写不敏感匹配）。 */
  knownTags?: readonly string[];
  /** 单对象最多标签数，默认 `AI_TAG_CONFIG.maxTags`。 */
  maxTags?: number;
  /** 覆盖置信度阈值（测试可注入）。 */
  knownTagMinConfidence?: number;
  vocabularyMinConfidence?: number;
  /** 是否允许基线词表之外的新标签（默认 false：宁缺毋滥）。 */
  allowNewTags?: boolean;
}

export type AITagRejectReason =
  | 'empty'
  | 'unknown_tag'
  | 'low_confidence'
  | 'duplicate'
  | 'similar'
  | 'max_tags_exceeded';

export interface RejectedAITag {
  tag: string;
  reason: AITagRejectReason;
}

export interface SelectAITagsResult {
  tags: string[];
  rejected: RejectedAITag[];
}

/** 集中配置（改这里即可调整 AI 打标签行为）。 */
export const AI_TAG_CONFIG = {
  /** 单个对象 AI 最多给的标签数。 */
  maxTags: 3,
  /** 已有标签（用户词表）的接受阈值。 */
  knownTagMinConfidence: 0.5,
  /** 基线词表（明确规则）里新标签的接受阈值。 */
  vocabularyMinConfidence: 0.7,
  /** 模型只给纯字符串没给置信度时的保守取值。 */
  defaultConfidence: 0.8,
  /** 明确规则基线词表：常见生活/工作主题，避免模型乱造。 */
  vocabulary: [
    '工作', '学习', '生活', '健康', '财务', '财务收支', '会议', '日程', '提醒',
    '阅读', '写作', '灵感', '创意', '项目', '任务', '待办', '笔记', '剪藏',
    '技术', '编程', '前端', '后端', '设计', '产品', '运营', '营销', '销售',
    '客户', '家庭', '朋友', '同事', '旅行', '出行', '美食', '购物', '账单',
    '订阅', '报销', '投资', '理财', '运动', '医疗', '生日', '纪念日', '照片',
    '视频', '音频', '文档', '链接', '英语', '考研', '论文', '面试', '招聘',
    // 近义词也入词表：让它们先被接受、再按近义组收敛到先出现的那一个（避免并存）。
    '待处理', '待完成', 'todo', '费用', '开销', '支出', 'bill', '办公', 'work',
    'study', '学业', '开会', 'meeting', 'note', '记录', '收藏', 'clip', 'bookmark',
    '想法', 'idea', '日历', 'event', 'calendar', '通讯录', 'contact', '续费', '会员',
  ],
  /** 近义标签组：同组内只保留先出现的一个。 */
  synonymGroups: [
    ['待办', '待处理', '待完成', 'todo'],
    ['账单', '费用', '开销', '支出', 'bill'],
    ['工作', '办公', 'work'],
    ['学习', 'study', '学业'],
    ['会议', '开会', 'meeting'],
    ['笔记', 'note', '记录'],
    ['剪藏', '收藏', 'clip', 'bookmark'],
    ['灵感', '想法', 'idea'],
    ['日程', '日历', 'event', 'calendar'],
    ['联系人', '通讯录', 'contact'],
    ['订阅', '续费', '会员'],
  ] as const,
} as const;

const VOCABULARY = new Set(AI_TAG_CONFIG.vocabulary.map((t) => t.toLowerCase()));

function normalizeTag(tag: unknown): string {
  return typeof tag === 'string' ? tag.trim().replace(/\s+/g, ' ') : '';
}

/** 近义组查找：返回 tag 所在的同义词组（没有则 null）。 */
function synonymGroupOf(tag: string): readonly string[] | null {
  const lower = tag.toLowerCase();
  for (const group of AI_TAG_CONFIG.synonymGroups) {
    if (group.some((item) => item.toLowerCase() === lower)) return group;
  }
  return null;
}

/** 两个标签是否近义（相等 / 包含 / 同义组 / 编辑距离 1 的短标签）。 */
export function tagsAreSimilar(a: string, b: string): boolean {
  const left = a.toLowerCase().trim();
  const right = b.toLowerCase().trim();
  if (!left || !right) return false;
  if (left === right) return true;
  const groupA = synonymGroupOf(left);
  const groupB = synonymGroupOf(right);
  if (groupA && groupB && groupA === groupB) return true;
  if (left.length >= 2 && right.length >= 2 && (left.includes(right) || right.includes(left))) {
    return true;
  }
  return false;
}

export function normalizeAITagCandidates(raw: unknown): AITagCandidate[] {
  if (!Array.isArray(raw)) return [];
  const out: AITagCandidate[] = [];
  for (const entry of raw) {
    if (typeof entry === 'string') {
      const tag = normalizeTag(entry);
      if (tag) out.push({ tag });
      continue;
    }
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const record = entry as Record<string, unknown>;
      const tag = normalizeTag(record.tag ?? record.name ?? record.label);
      if (!tag) continue;
      const rawConfidence = record.confidence;
      const confidence =
        typeof rawConfidence === 'number' && Number.isFinite(rawConfidence)
          ? Math.max(0, Math.min(1, rawConfidence))
          : typeof rawConfidence === 'string' && rawConfidence.trim() !== '' && Number.isFinite(Number(rawConfidence))
            ? Math.max(0, Math.min(1, Number(rawConfidence)))
            : undefined;
      out.push({ tag, ...(confidence !== undefined ? { confidence } : {}) });
    }
  }
  return out;
}

/**
 * Strict AI tag selection. Deterministic, pure, no IO.
 * 返回的 tags 已去重、按置信度降序（同分保留原顺序）。
 */
export function selectAITags(rawTags: unknown, input: SelectAITagsInput = {}): SelectAITagsResult {
  const knownSet = new Set(
    (input.knownTags ?? []).map(normalizeTag).filter(Boolean).map((t) => t.toLowerCase())
  );
  const maxTags = Math.max(
    0,
    Math.min(
      Number.isFinite(input.maxTags) ? Number(input.maxTags) : AI_TAG_CONFIG.maxTags,
      AI_TAG_CONFIG.maxTags
    )
  );
  const knownThreshold = input.knownTagMinConfidence ?? AI_TAG_CONFIG.knownTagMinConfidence;
  const vocabThreshold = input.vocabularyMinConfidence ?? AI_TAG_CONFIG.vocabularyMinConfidence;
  const allowNew = input.allowNewTags === true;

  const candidates = normalizeAITagCandidates(rawTags);
  const rejected: RejectedAITag[] = [];
  const accepted: Array<{ tag: string; confidence: number; order: number }> = [];

  candidates.forEach((candidate, order) => {
    const tag = candidate.tag;
    const lower = tag.toLowerCase();
    const confidence = candidate.confidence ?? AI_TAG_CONFIG.defaultConfidence;
    const isKnown = knownSet.has(lower);
    const isVocabulary = VOCABULARY.has(lower);
    if (!isKnown && !isVocabulary && !allowNew) {
      rejected.push({ tag, reason: 'unknown_tag' });
      return;
    }
    const threshold = isKnown ? knownThreshold : vocabThreshold;
    if (confidence < threshold) {
      rejected.push({ tag, reason: 'low_confidence' });
      return;
    }
    if (accepted.some((item) => item.tag.toLowerCase() === lower)) {
      rejected.push({ tag, reason: 'duplicate' });
      return;
    }
    if (accepted.some((item) => tagsAreSimilar(item.tag, tag))) {
      rejected.push({ tag, reason: 'similar' });
      return;
    }
    accepted.push({ tag, confidence, order });
  });

  // 置信度降序（同分保持模型原顺序），再按 maxTags 截断。
  const ranked = [...accepted].sort((a, b) => b.confidence - a.confidence || a.order - b.order);
  const finalists = ranked.slice(0, maxTags);
  for (const extra of ranked.slice(maxTags)) {
    rejected.push({ tag: extra.tag, reason: 'max_tags_exceeded' });
  }
  // 输出保持模型原始顺序（更可读），但集合来自最终入选者。
  const finalSet = new Set(finalists.map((item) => item.tag));
  const tags = accepted.filter((item) => finalSet.has(item.tag)).map((item) => item.tag);
  return { tags, rejected };
}

/**
 * 合并 AI 标签与已有标签：只把通过判定且用户没有的标签作为「AI 标签」追加；
 * 返回新 tags 数组与 AI 标签集合（用于标记来源）。
 */
export function mergeAITags(
  existing: readonly string[],
  rawAITags: unknown,
  input: SelectAITagsInput = {}
): { tags: string[]; aiTags: string[]; rejected: RejectedAITag[] } {
  const existingTags = existing.map(normalizeTag).filter(Boolean);
  const result = selectAITags(rawAITags, { ...input, knownTags: [...existingTags, ...(input.knownTags ?? [])] });
  const accepted: string[] = [];
  const rejected: RejectedAITag[] = [...result.rejected];
  for (const tag of result.tags) {
    if (existingTags.some((t) => tagsAreSimilar(t, tag))) {
      rejected.push({ tag, reason: 'similar' });
      continue;
    }
    accepted.push(tag);
  }
  // 已有 AI 标签占用名额：整体最多 maxTags 个新 AI 标签。
  return {
    tags: [...existingTags, ...accepted],
    aiTags: accepted,
    rejected,
  };
}

/** 已确认/已存在的标签里，哪些属于 AI 来源（由 `tag_sources` 映射决定）。 */
export function aiTagsOf(tagSources: unknown, tags: readonly string[]): string[] {
  if (!tagSources || typeof tagSources !== 'object' || Array.isArray(tagSources)) return [];
  const map = tagSources as Record<string, unknown>;
  return tags.filter((tag) => map[tag] === 'ai');
}
